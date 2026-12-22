"""Circuit breaker and provider cooldown tracking backed by SQLite model_health."""

from datetime import datetime, timedelta, timezone
from typing import Dict, Optional, Tuple

from app.core.database import get_db_connection
from app.providers.base import ProviderErrorKind
from app.schemas.providers import ProviderId


class CircuitBreakerManager:
    """Manages per-model circuit breakers and per-provider short cooldowns."""

    def __init__(
        self,
        failure_threshold: int = 3,
        cooldown_seconds: int = 60,
        rate_limit_provider_cooldown_seconds: int = 15,
    ) -> None:
        self._failure_threshold = failure_threshold
        self._cooldown_seconds = cooldown_seconds
        self._rate_limit_provider_cooldown_seconds = rate_limit_provider_cooldown_seconds
        self._provider_cooldowns: Dict[ProviderId, datetime] = {}

    async def is_model_available(self, model_id: str) -> bool:
        """Return True if circuit is closed or cooldown elapsed (transitioning to half_open)."""
        async with get_db_connection() as conn:
            cursor = await conn.execute(
                """
                SELECT circuit_state, circuit_open_until
                FROM model_health
                WHERE model_id = ?;
                """,
                (model_id,),
            )
            row = await cursor.fetchone()

        if not row:
            return True

        state = row["circuit_state"]
        if state == "closed" or state == "half_open":
            return True

        if state == "open":
            open_until_raw = row["circuit_open_until"]
            if not open_until_raw:
                return False
            try:
                open_until = datetime.fromisoformat(open_until_raw)
            except ValueError:
                return False
            if datetime.now(timezone.utc) >= open_until:
                async with get_db_connection() as conn:
                    await conn.execute(
                        "UPDATE model_health SET circuit_state = 'half_open' WHERE model_id = ?;",
                        (model_id,),
                    )
                    await conn.commit()
                return True
            return False

        return True

    async def get_health_summary_map(self) -> Dict[str, Tuple[str, int, str]]:
        """Return {model_id: (circuit_state, consecutive_failures, status)} from SQLite."""
        async with get_db_connection() as conn:
            cursor = await conn.execute(
                "SELECT model_id, circuit_state, consecutive_failures, status FROM model_health;"
            )
            rows = await cursor.fetchall()
        return {
            str(r["model_id"]): (
                str(r["circuit_state"] or "closed"),
                int(r["consecutive_failures"] or 0),
                str(r["status"] or "unknown"),
            )
            for r in rows
        }
    def is_provider_in_cooldown(self, provider: ProviderId) -> bool:
        until = self._provider_cooldowns.get(provider)
        if not until:
            return False
        if datetime.now(timezone.utc) >= until:
            self._provider_cooldowns.pop(provider, None)
            return False
        return True

    async def record_success(
        self, model_id: str, provider: ProviderId, latency_ms: float
    ) -> None:
        now = datetime.now(timezone.utc).isoformat()
        self._provider_cooldowns.pop(provider, None)
        async with get_db_connection() as conn:
            await conn.execute(
                """
                INSERT INTO model_health (
                    model_id, status, consecutive_failures, circuit_state,
                    circuit_open_until, last_latency_ms, last_error,
                    last_success_at, last_checked_at
                ) VALUES (?, 'healthy', 0, 'closed', NULL, ?, NULL, ?, ?)
                ON CONFLICT(model_id) DO UPDATE SET
                    status = 'healthy',
                    consecutive_failures = 0,
                    circuit_state = 'closed',
                    circuit_open_until = NULL,
                    last_latency_ms = excluded.last_latency_ms,
                    last_error = NULL,
                    last_success_at = excluded.last_success_at,
                    last_checked_at = excluded.last_checked_at;
                """,
                (model_id, latency_ms, now, now),
            )
            await conn.commit()

    async def record_failure(
        self,
        model_id: str,
        provider: ProviderId,
        error_kind: ProviderErrorKind,
        error_message: str,
    ) -> str:
        """Record failure and return resulting circuit state ('closed' or 'open')."""
        now_dt = datetime.now(timezone.utc)
        now = now_dt.isoformat()

        if error_kind in (ProviderErrorKind.RATE_LIMITED, ProviderErrorKind.QUOTA_EXHAUSTED):
            self._provider_cooldowns[provider] = now_dt + timedelta(
                seconds=self._rate_limit_provider_cooldown_seconds
            )

        async with get_db_connection() as conn:
            cursor = await conn.execute(
                "SELECT consecutive_failures, circuit_state FROM model_health WHERE model_id = ?;",
                (model_id,),
            )
            row = await cursor.fetchone()
            prev_failures = int(row["consecutive_failures"]) if row else 0
            was_half_open = row["circuit_state"] == "half_open" if row else False

            failures = prev_failures + 1
            immediate_trip = error_kind in (
                ProviderErrorKind.QUOTA_EXHAUSTED,
                ProviderErrorKind.INVALID_CREDENTIALS,
            )
            should_open = was_half_open or immediate_trip or failures >= self._failure_threshold

            circuit_state = "open" if should_open else "closed"
            backoff_exponent = max(0, failures - self._failure_threshold) if was_half_open else 0
            effective_cooldown = min(
                self._cooldown_seconds * (2 ** min(backoff_exponent, 4)),
                self._cooldown_seconds * 16,
            )
            open_until: Optional[str] = (
                (now_dt + timedelta(seconds=effective_cooldown)).isoformat()
                if should_open
                else None
            )
            health_status = "unavailable" if should_open else "degraded"

            await conn.execute(
                """
                INSERT INTO model_health (
                    model_id, status, consecutive_failures, circuit_state,
                    circuit_open_until, last_error, last_failure_at, last_checked_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(model_id) DO UPDATE SET
                    status = excluded.status,
                    consecutive_failures = excluded.consecutive_failures,
                    circuit_state = excluded.circuit_state,
                    circuit_open_until = excluded.circuit_open_until,
                    last_error = excluded.last_error,
                    last_failure_at = excluded.last_failure_at,
                    last_checked_at = excluded.last_checked_at;
                """,
                (
                    model_id,
                    health_status,
                    failures,
                    circuit_state,
                    open_until,
                    error_message[:300],
                    now,
                    now,
                ),
            )
            await conn.commit()
        return circuit_state
