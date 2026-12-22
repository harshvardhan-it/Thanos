"""Lightweight provider and model health monitoring without consuming inference quotas."""

import asyncio
from datetime import datetime, timezone
from typing import Dict, List, Optional

from pydantic import BaseModel

from app.core.database import get_db_connection
from app.orchestration.circuit_breaker import CircuitBreakerManager
from app.providers import get_provider_adapter
from app.providers.config_manager import ProviderConfigManager
from app.schemas.providers import ConnectivityStatus, ProviderId


class ProviderHealthSnapshot(BaseModel):
    provider: ProviderId
    display_name: str
    enabled: bool
    configured: bool
    status: ConnectivityStatus
    rate_limited: bool = False
    last_latency_ms: Optional[float] = None
    last_success_at: Optional[str] = None
    last_failure_at: Optional[str] = None
    last_message: Optional[str] = None


class ModelHealthSnapshot(BaseModel):
    model_id: str
    display_name: str
    provider: ProviderId
    status: str
    circuit_state: str
    consecutive_failures: int
    circuit_open_until: Optional[str] = None
    last_latency_ms: Optional[float] = None
    last_error: Optional[str] = None
    last_success_at: Optional[str] = None
    last_failure_at: Optional[str] = None
    last_checked_at: Optional[str] = None


class HealthDetailsResponse(BaseModel):
    checked_at: str
    scheduled_interval_seconds: int
    providers: List[ProviderHealthSnapshot]
    models: List[ModelHealthSnapshot]


class HealthMonitorService:
    """Runs non-inference metadata checks and aggregates provider/model/circuit-breaker health."""

    def __init__(
        self,
        *,
        provider_manager: Optional[ProviderConfigManager] = None,
        circuit_breaker: Optional[CircuitBreakerManager] = None,
        interval_seconds: int = 300,
    ) -> None:
        self._provider_manager = provider_manager or ProviderConfigManager()
        self._circuit_breaker = circuit_breaker or CircuitBreakerManager()
        self._interval_seconds = interval_seconds
        self._task: Optional[asyncio.Task[None]] = None

    async def run_lightweight_checks(
        self, target_provider: Optional[ProviderId] = None
    ) -> HealthDetailsResponse:
        """Probe configured & enabled providers via lightweight metadata endpoints (no inference calls)."""
        targets = [target_provider] if target_provider else list(ProviderId)
        for pid in targets:
            cfg = await self._provider_manager.get_resolved_config(pid)
            if not cfg.enabled or not cfg.api_key:
                continue
            adapter = get_provider_adapter(pid)
            res = await adapter.test_connection(cfg)
            await self._provider_manager.record_connectivity_result(
                pid, res.status, res.message, latency_ms=res.latency_ms
            )
        return await self.get_health_details()

    async def get_health_details(self) -> HealthDetailsResponse:
        views = await self._provider_manager.list_public_views()
        async with get_db_connection() as conn:
            p_cursor = await conn.execute(
                "SELECT provider, last_latency_ms, last_success_at, last_failure_at FROM provider_settings;"
            )
            p_rows = {r["provider"]: r for r in await p_cursor.fetchall()}

            m_cursor = await conn.execute(
                """
                SELECT m.model_id, m.display_name, m.provider, m.is_enabled,
                       COALESCE(h.status, 'unknown') AS status,
                       COALESCE(h.circuit_state, 'closed') AS circuit_state,
                       COALESCE(h.consecutive_failures, 0) AS consecutive_failures,
                       h.circuit_open_until, h.last_latency_ms, h.last_error,
                       h.last_success_at, h.last_failure_at, h.last_checked_at
                FROM model_registry m
                LEFT JOIN model_health h ON m.model_id = h.model_id
                ORDER BY m.display_name ASC;
                """
            )
            m_rows = await m_cursor.fetchall()

        by_provider_models: Dict[str, List[object]] = {p.value: [] for p in ProviderId}
        for r in m_rows:
            if bool(r["is_enabled"]):
                by_provider_models.setdefault(str(r["provider"]), []).append(r)

        provider_snapshots: List[ProviderHealthSnapshot] = []
        for view in views:
            extra: Dict[str, object] = dict(p_rows.get(view.provider.value) or {})
            in_cooldown = self._circuit_breaker.is_provider_in_cooldown(view.provider)
            effective_status = view.status
            effective_msg = view.last_message or ""
            rate_limited = view.status == ConnectivityStatus.RATE_LIMITED or in_cooldown

            enabled_rows = by_provider_models.get(view.provider.value, [])
            if (
                view.status == ConnectivityStatus.CONNECTED
                and enabled_rows
                and all(str(r["status"]) == "unavailable" for r in enabled_rows)
            ):
                joined_errors = " ".join(str(r["last_error"] or "").lower() for r in enabled_rows)
                if any(tok in joined_errors for tok in ("402", "quota", "credit", "billing", "429", "rate")):
                    effective_status = ConnectivityStatus.RATE_LIMITED
                    rate_limited = True
                    effective_msg = (
                        f"{effective_msg} (All {len(enabled_rows)} enabled model(s) failing quota/rate checks)"
                    ).strip()
                else:
                    effective_status = ConnectivityStatus.UNAVAILABLE
                    effective_msg = (
                        f"{effective_msg} (Metadata reachable, but all {len(enabled_rows)} enabled model(s) unavailable)"
                    ).strip()

            provider_snapshots.append(
                ProviderHealthSnapshot(
                    provider=view.provider,
                    display_name=view.display_name,
                    enabled=view.enabled,
                    configured=view.configured,
                    status=effective_status,
                    rate_limited=rate_limited,
                    last_latency_ms=extra.get("last_latency_ms") if isinstance(extra.get("last_latency_ms"), (int, float)) else None,
                    last_success_at=str(extra["last_success_at"]) if extra.get("last_success_at") else None,
                    last_failure_at=str(extra["last_failure_at"]) if extra.get("last_failure_at") else None,
                    last_message=effective_msg or None,
                )
            )

        model_snapshots = [
            ModelHealthSnapshot(
                model_id=r["model_id"],
                display_name=r["display_name"],
                provider=ProviderId(r["provider"]),
                status=r["status"],
                circuit_state=r["circuit_state"],
                consecutive_failures=int(r["consecutive_failures"] or 0),
                circuit_open_until=r["circuit_open_until"],
                last_latency_ms=r["last_latency_ms"],
                last_error=r["last_error"],
                last_success_at=r["last_success_at"],
                last_failure_at=r["last_failure_at"],
                last_checked_at=r["last_checked_at"],
            )
            for r in m_rows
        ]

        return HealthDetailsResponse(
            checked_at=datetime.now(timezone.utc).isoformat(),
            scheduled_interval_seconds=self._interval_seconds,
            providers=provider_snapshots,
            models=model_snapshots,
        )

    def start_background_loop(self) -> None:
        if self._interval_seconds <= 0 or self._task is not None:
            return

        async def _loop() -> None:
            while True:
                try:
                    await asyncio.sleep(self._interval_seconds)
                    await self.run_lightweight_checks()
                except asyncio.CancelledError:
                    break
                except Exception:
                    continue

        self._task = asyncio.create_task(_loop())

    async def stop_background_loop(self) -> None:
        if self._task is not None:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None
