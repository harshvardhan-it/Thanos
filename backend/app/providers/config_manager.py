"""Provider configuration manager combining environment variables and encrypted SQLite storage."""

from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Dict, List, Optional

from app.core.config import Settings, get_settings
from app.core.database import get_db_connection
from app.core.security import (
    KeyEncryptionService,
    ProviderUrlValidationError,
    SecretDecryptionError,
    validate_provider_base_url,
)
from app.schemas.providers import ConnectivityStatus, ProviderId, ProviderPublicView

PROVIDER_DEFAULTS: Dict[ProviderId, Dict[str, str]] = {
    ProviderId.NVIDIA_NIM: {
        "display_name": "NVIDIA NIM",
        "env_key_attr": "nvidia_nim_api_key",
        "env_url_attr": "nvidia_nim_base_url",
    },
    ProviderId.OPENROUTER: {
        "display_name": "OpenRouter",
        "env_key_attr": "openrouter_api_key",
        "env_url_attr": "openrouter_base_url",
    },
    ProviderId.HUGGINGFACE: {
        "display_name": "Hugging Face",
        "env_key_attr": "huggingface_api_key",
        "env_url_attr": "huggingface_base_url",
    },
}


@dataclass(frozen=True)
class ResolvedProviderConfig:
    """Backend-only resolved provider configuration (contains plaintext key strictly in memory)."""

    provider: ProviderId
    display_name: str
    enabled: bool
    base_url: str
    api_key: str
    key_source: str
    last_status: ConnectivityStatus
    last_message: str


class ProviderConfigManager:
    """Manages provider configuration, key encryption at rest, and masked public views."""

    def __init__(self, settings: Optional[Settings] = None) -> None:
        self._settings = settings or get_settings()
        self._crypto = KeyEncryptionService(self._settings.thanos_secret_key)

    @property
    def encryption_configured(self) -> bool:
        return self._crypto.is_configured

    def _default_base_url(self, provider: ProviderId) -> str:
        attr = PROVIDER_DEFAULTS[provider]["env_url_attr"]
        return str(getattr(self._settings, attr))

    def _env_api_key(self, provider: ProviderId) -> str:
        attr = PROVIDER_DEFAULTS[provider]["env_key_attr"]
        return str(getattr(self._settings, attr) or "").strip()

    async def get_resolved_config(self, provider: ProviderId) -> ResolvedProviderConfig:
        """Resolve effective backend configuration for a provider without logging secrets."""
        meta = PROVIDER_DEFAULTS[provider]
        env_key = self._env_api_key(provider)
        base_url = self._default_base_url(provider)
        enabled = True
        db_key = ""
        key_source = "none"
        last_status = ConnectivityStatus.CONFIGURED if env_key else ConnectivityStatus.AWAITING_KEY
        last_message = ""

        async with get_db_connection() as conn:
            cursor = await conn.execute(
                """
                SELECT enabled, base_url, api_key_encrypted, last_status, last_message
                FROM provider_settings
                WHERE provider = ?;
                """,
                (provider.value,),
            )
            row = await cursor.fetchone()

        if row:
            enabled = bool(row["enabled"])
            if row["base_url"]:
                base_url = row["base_url"]
            encrypted = row["api_key_encrypted"] or ""
            if encrypted:
                try:
                    db_key = self._crypto.decrypt(encrypted)
                    key_source = "database"
                except SecretDecryptionError as exc:
                    last_status = ConnectivityStatus.INVALID_CREDENTIALS
                    last_message = str(exc)
            elif env_key:
                key_source = "env"

            # Never preserve "connected" if no key exists; never mark "connected" just because key exists
            raw_status = row["last_status"] or ConnectivityStatus.AWAITING_KEY.value
            try:
                stored_status = ConnectivityStatus(raw_status)
            except ValueError:
                stored_status = ConnectivityStatus.CONFIGURED

            effective_key = db_key or env_key
            if not effective_key:
                last_status = ConnectivityStatus.AWAITING_KEY
            elif last_status != ConnectivityStatus.INVALID_CREDENTIALS:
                last_status = (
                    ConnectivityStatus.CONFIGURED
                    if stored_status == ConnectivityStatus.AWAITING_KEY
                    else stored_status
                )
            if not last_message:
                last_message = row["last_message"] or ""
        else:
            if env_key:
                key_source = "env"

        effective_key = db_key or env_key
        raw_url = base_url.rstrip("/")
        try:
            validated_url = validate_provider_base_url(
                raw_url,
                provider.value,
                allow_local_mock=self._settings.allow_local_mock_providers,
                check_dns=False,
            )
        except ProviderUrlValidationError:
            validated_url = self._default_base_url(provider).rstrip("/")
            if effective_key:
                last_status = ConnectivityStatus.UNAVAILABLE
                last_message = "Stored provider URL failed security validation; reverted to default URL."

        return ResolvedProviderConfig(
            provider=provider,
            display_name=meta["display_name"],
            enabled=enabled,
            base_url=validated_url,
            api_key=effective_key,
            key_source=key_source,
            last_status=last_status,
            last_message=last_message,
        )

    async def get_public_view(self, provider: ProviderId) -> ProviderPublicView:
        cfg = await self.get_resolved_config(provider)
        return ProviderPublicView(
            provider=cfg.provider,
            display_name=cfg.display_name,
            enabled=cfg.enabled,
            base_url=cfg.base_url,
            configured=bool(cfg.api_key),
            masked_key=Settings.mask_secret(cfg.api_key),
            key_source=cfg.key_source,
            status=cfg.last_status,
            last_message=cfg.last_message or None,
            encryption_configured=self.encryption_configured,
        )

    async def list_public_views(self) -> List[ProviderPublicView]:
        return [await self.get_public_view(pid) for pid in ProviderId]

    async def update_provider(
        self,
        provider: ProviderId,
        *,
        enabled: Optional[bool] = None,
        base_url: Optional[str] = None,
        api_key: Optional[str] = None,
        clear_stored_key: bool = False,
    ) -> ProviderPublicView:
        """Update provider settings, encrypting any newly submitted API key at rest."""
        now = datetime.now(timezone.utc).isoformat()
        existing = await self.get_resolved_config(provider)

        new_enabled = existing.enabled if enabled is None else enabled
        if base_url is not None and base_url.strip():
            new_base_url = validate_provider_base_url(
                base_url,
                provider.value,
                allow_local_mock=self._settings.allow_local_mock_providers,
                check_dns=True,
            )
        else:
            new_base_url = (
                existing.base_url
                if base_url is None
                else self._default_base_url(provider).rstrip("/")
            )

        async with get_db_connection() as conn:
            cursor = await conn.execute(
                "SELECT api_key_encrypted FROM provider_settings WHERE provider = ?;",
                (provider.value,),
            )
            row = await cursor.fetchone()
            encrypted_key = row["api_key_encrypted"] if row else ""

            status_to_store = existing.last_status
            message_to_store = existing.last_message

            if clear_stored_key:
                encrypted_key = ""
                env_key = self._env_api_key(provider)
                status_to_store = (
                    ConnectivityStatus.CONFIGURED
                    if env_key
                    else ConnectivityStatus.AWAITING_KEY
                )
                message_to_store = (
                    "Stored key cleared; using environment variable."
                    if env_key
                    else "Stored key cleared."
                )

            if api_key is not None and api_key.strip():
                # Strictly enforces THANOS_SECRET_KEY presence; never falls back insecurely.
                encrypted_key = self._crypto.encrypt(api_key.strip())
                # Mark as configured only — never mark connected until live test succeeds.
                status_to_store = ConnectivityStatus.CONFIGURED
                message_to_store = "API key saved encrypted. Run connection test to verify."

            await conn.execute(
                """
                INSERT INTO provider_settings (
                    provider, enabled, base_url, api_key_encrypted, last_status, last_message, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(provider) DO UPDATE SET
                    enabled = excluded.enabled,
                    base_url = excluded.base_url,
                    api_key_encrypted = excluded.api_key_encrypted,
                    last_status = excluded.last_status,
                    last_message = excluded.last_message,
                    updated_at = excluded.updated_at;
                """,
                (
                    provider.value,
                    1 if new_enabled else 0,
                    new_base_url,
                    encrypted_key,
                    status_to_store.value,
                    message_to_store,
                    now,
                ),
            )
            await conn.commit()

        return await self.get_public_view(provider)

    async def record_connectivity_result(
        self,
        provider: ProviderId,
        status: ConnectivityStatus,
        message: str,
        latency_ms: Optional[float] = None,
    ) -> None:
        """Persist the latest verified connectivity check result without leaking secrets."""
        now = datetime.now(timezone.utc).isoformat()
        existing = await self.get_resolved_config(provider)
        success_ts = now if status == ConnectivityStatus.CONNECTED else None
        failure_ts = (
            now
            if status
            in (
                ConnectivityStatus.INVALID_CREDENTIALS,
                ConnectivityStatus.RATE_LIMITED,
                ConnectivityStatus.UNAVAILABLE,
            )
            else None
        )

        async with get_db_connection() as conn:
            cursor = await conn.execute(
                "SELECT api_key_encrypted, last_success_at, last_failure_at FROM provider_settings WHERE provider = ?;",
                (provider.value,),
            )
            row = await cursor.fetchone()
            encrypted_key = row["api_key_encrypted"] if row else ""
            final_success = success_ts or (row["last_success_at"] if row else None)
            final_failure = failure_ts or (row["last_failure_at"] if row else None)

            await conn.execute(
                """
                INSERT INTO provider_settings (
                    provider, enabled, base_url, api_key_encrypted, last_status,
                    last_message, last_latency_ms, last_success_at, last_failure_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(provider) DO UPDATE SET
                    last_status = excluded.last_status,
                    last_message = excluded.last_message,
                    last_latency_ms = COALESCE(excluded.last_latency_ms, provider_settings.last_latency_ms),
                    last_success_at = excluded.last_success_at,
                    last_failure_at = excluded.last_failure_at,
                    updated_at = excluded.updated_at;
                """,
                (
                    provider.value,
                    1 if existing.enabled else 0,
                    existing.base_url,
                    encrypted_key,
                    status.value,
                    message,
                    latency_ms,
                    final_success,
                    final_failure,
                    now,
                ),
            )
            await conn.commit()
