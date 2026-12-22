"""Hugging Face Inference Providers router adapter."""

import time
from typing import List

from app.providers.base import BaseProvider, ProviderExecutionError
from app.providers.config_manager import ResolvedProviderConfig
from app.schemas.providers import (
    ConnectivityStatus,
    DiscoveredModel,
    ProviderId,
    ProviderTestResponse,
)


class HuggingFaceProvider(BaseProvider):
    provider_id = ProviderId.HUGGINGFACE

    async def test_connection(self, config: ResolvedProviderConfig) -> ProviderTestResponse:
        if not config.api_key:
            return ProviderTestResponse(
                provider=self.provider_id,
                status=ConnectivityStatus.AWAITING_KEY,
                message="Hugging Face API token is not configured.",
            )

        started = time.perf_counter()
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
        return ProviderTestResponse(
            provider=self.provider_id,
            status=ConnectivityStatus.CONNECTED,
            message=f"Connected to Hugging Face Router ({len(models)} models listed).",
            latency_ms=latency_ms,
            discovered_models_count=len(models),
            sample_models=models[:20],
        )

    async def list_models(self, config: ResolvedProviderConfig) -> List[DiscoveredModel]:
        headers = self._default_headers(config)
        return await self._fetch_openai_models(config, headers)
