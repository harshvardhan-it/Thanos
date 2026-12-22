"""Provider configuration, encrypted key storage, and live connectivity test endpoints."""

from typing import List

from fastapi import APIRouter, Depends, HTTPException, status

from app.core.auth import require_authenticated, require_scope
from app.core.security import ProviderUrlValidationError, SecretKeyNotConfiguredError
from app.providers import get_provider_adapter
from app.providers.base import ProviderExecutionError
from app.providers.config_manager import ProviderConfigManager
from app.schemas.providers import (
    ConnectivityStatus,
    DiscoveredModel,
    ProviderId,
    ProviderListResponse,
    ProviderPublicView,
    ProviderTestResponse,
    ProviderUpdateRequest,
)

router = APIRouter(
    prefix="/api/providers",
    tags=["providers"],
    dependencies=[Depends(require_authenticated)],
)


@router.get("", response_model=ProviderListResponse)
async def list_providers() -> ProviderListResponse:
    """List all supported AI providers with masked keys and status."""
    manager = ProviderConfigManager()
    views = await manager.list_public_views()
    return ProviderListResponse(
        encryption_configured=manager.encryption_configured,
        providers=views,
    )


@router.put(
    "/{provider}",
    response_model=ProviderPublicView,
    dependencies=[Depends(require_scope("admin"))],
)
async def update_provider_settings(
    provider: ProviderId,
    payload: ProviderUpdateRequest,
) -> ProviderPublicView:
    """Update provider settings and encrypt submitted API keys with THANOS_SECRET_KEY."""
    manager = ProviderConfigManager()
    try:
        return await manager.update_provider(
            provider,
            enabled=payload.enabled,
            base_url=payload.base_url,
            api_key=payload.api_key,
            clear_stored_key=payload.clear_stored_key,
        )
    except (SecretKeyNotConfiguredError, ProviderUrlValidationError) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc


@router.post("/{provider}/test", response_model=ProviderTestResponse)
async def test_provider_connection(provider: ProviderId) -> ProviderTestResponse:
    """Execute a real connectivity check against the provider API."""
    manager = ProviderConfigManager()
    config = await manager.get_resolved_config(provider)

    if config.last_status == ConnectivityStatus.INVALID_CREDENTIALS and not config.api_key:
        result = ProviderTestResponse(
            provider=provider,
            status=ConnectivityStatus.INVALID_CREDENTIALS,
            message=config.last_message or "Stored credentials could not be decrypted.",
        )
        await manager.record_connectivity_result(provider, result.status, result.message)
        return result

    adapter = get_provider_adapter(provider)
    result = await adapter.test_connection(config)
    await manager.record_connectivity_result(
        provider, result.status, result.message, latency_ms=result.latency_ms
    )
    return result


@router.get("/{provider}/catalog", response_model=List[DiscoveredModel])
async def fetch_provider_catalog(provider: ProviderId) -> List[DiscoveredModel]:
    """Retrieve live model catalog from the provider without inventing capabilities."""
    manager = ProviderConfigManager()
    config = await manager.get_resolved_config(provider)
    if not config.api_key:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"{config.display_name} API key is not configured.",
        )
    adapter = get_provider_adapter(provider)
    try:
        return await adapter.list_models(config)
    except ProviderExecutionError as exc:
        code = (
            status.HTTP_401_UNAUTHORIZED
            if exc.status_code in (401, 403)
            else status.HTTP_429_TOO_MANY_REQUESTS
            if exc.status_code == 429
            else status.HTTP_502_BAD_GATEWAY
        )
        raise HTTPException(status_code=code, detail=exc.message) from exc
