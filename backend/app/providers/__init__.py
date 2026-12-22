"""Provider adapter registry."""

from typing import Dict

from app.providers.base import BaseProvider
from app.providers.huggingface import HuggingFaceProvider
from app.providers.nvidia_nim import NvidiaNimProvider
from app.providers.openrouter import OpenRouterProvider
from app.schemas.providers import ProviderId

_ADAPTERS: Dict[ProviderId, BaseProvider] = {
    ProviderId.NVIDIA_NIM: NvidiaNimProvider(),
    ProviderId.OPENROUTER: OpenRouterProvider(),
    ProviderId.HUGGINGFACE: HuggingFaceProvider(),
}


def get_provider_adapter(provider: ProviderId) -> BaseProvider:
    return _ADAPTERS[provider]
