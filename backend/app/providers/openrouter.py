"""OpenRouter hosted provider adapter."""

import time
from typing import Dict, List

import httpx

from app.core.config import get_settings
from app.providers.base import BaseProvider, ProviderErrorKind, ProviderExecutionError
from app.providers.config_manager import ResolvedProviderConfig
from app.schemas.providers import (
    ConnectivityStatus,
    DiscoveredModel,
    ProviderId,
    ProviderTestResponse,
)


class OpenRouterProvider(BaseProvider):
    provider_id = ProviderId.OPENROUTER

    def _default_headers(self, config: ResolvedProviderConfig) -> Dict[str, str]:
        settings = get_settings()
        headers = super()._default_headers(config)
        if settings.openrouter_site_url:
            headers["HTTP-Referer"] = settings.openrouter_site_url
        if settings.openrouter_app_name:
            headers["X-Title"] = settings.openrouter_app_name
        return headers

    async def test_connection(self, config: ResolvedProviderConfig) -> ProviderTestResponse:
        if not config.api_key:
            return ProviderTestResponse(
                provider=self.provider_id,
                status=ConnectivityStatus.AWAITING_KEY,
                message="OpenRouter API key is not configured.",
            )

        started = time.perf_counter()
        headers = self._default_headers(config)
        try:
            base_url = self._validate_outbound_url(config)
        except ProviderExecutionError as exc:
            return ProviderTestResponse(
                provider=self.provider_id,
                status=ConnectivityStatus.UNAVAILABLE,
                message=exc.message,
                latency_ms=(time.perf_counter() - started) * 1000.0,
            )
        auth_url = f"{base_url}/auth/key"

        try:
            async with httpx.AsyncClient(timeout=self._timeout, follow_redirects=False) as client:
                auth_resp = await client.get(auth_url, headers=headers)
        except httpx.TimeoutException:
            return ProviderTestResponse(
                provider=self.provider_id,
                status=ConnectivityStatus.UNAVAILABLE,
                message="OpenRouter connectivity check timed out.",
                latency_ms=(time.perf_counter() - started) * 1000.0,
            )
        except httpx.RequestError as exc:
            return ProviderTestResponse(
                provider=self.provider_id,
                status=ConnectivityStatus.UNAVAILABLE,
                message=f"Unable to reach OpenRouter: {type(exc).__name__}.",
                latency_ms=(time.perf_counter() - started) * 1000.0,
            )

        if 300 <= auth_resp.status_code < 400:
            return ProviderTestResponse(
                provider=self.provider_id,
                status=ConnectivityStatus.UNAVAILABLE,
                message=f"OpenRouter blocked unsafe HTTP redirect ({auth_resp.status_code}).",
                latency_ms=(time.perf_counter() - started) * 1000.0,
            )
        if auth_resp.status_code >= 400:
            err = self.classify_http_error(
                self.provider_id, auth_resp.status_code, self.extract_error_detail(auth_resp)
            )
            return ProviderTestResponse(
                provider=self.provider_id,
                status=self.map_error_to_connectivity_status(err.kind),
                message=err.message,
                latency_ms=(time.perf_counter() - started) * 1000.0,
            )

        try:
            models = await self.list_models(config)
        except ProviderExecutionError as exc:
            return ProviderTestResponse(
                provider=self.provider_id,
                status=self.map_error_to_connectivity_status(exc.kind),
                message=exc.message,
                latency_ms=(time.perf_counter() - started) * 1000.0,
            )

        latency_ms = (time.perf_counter() - started) * 1000.0
        free_models = [m for m in models if m.model_id.endswith(":free")]
        sample = free_models[:20] if free_models else models[:20]
        return ProviderTestResponse(
            provider=self.provider_id,
            status=ConnectivityStatus.CONNECTED,
            message=f"Connected to OpenRouter ({len(models)} models listed).",
            latency_ms=latency_ms,
            discovered_models_count=len(models),
            sample_models=sample,
        )

    async def list_models(self, config: ResolvedProviderConfig) -> List[DiscoveredModel]:
        headers = self._default_headers(config)
        return await self._fetch_openai_models(config, headers)
