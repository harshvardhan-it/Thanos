"""Pydantic schemas for AI providers and connectivity status."""

from enum import Enum
from typing import List, Optional

from pydantic import BaseModel, Field


class ProviderId(str, Enum):
    NVIDIA_NIM = "nvidia_nim"
    OPENROUTER = "openrouter"
    HUGGINGFACE = "huggingface"


class ConnectivityStatus(str, Enum):
    CONNECTED = "connected"
    CONFIGURED = "configured"
    UNAVAILABLE = "unavailable"
    INVALID_CREDENTIALS = "invalid_credentials"
    RATE_LIMITED = "rate_limited"
    AWAITING_KEY = "awaiting_key"


class ProviderPublicView(BaseModel):
    provider: ProviderId
    display_name: str
    enabled: bool
    base_url: str
    configured: bool
    masked_key: str
    key_source: str  # "database" | "env" | "none"
    status: ConnectivityStatus
    last_message: Optional[str] = None
    encryption_configured: bool


class ProviderListResponse(BaseModel):
    encryption_configured: bool
    providers: List[ProviderPublicView]


class ProviderUpdateRequest(BaseModel):
    enabled: Optional[bool] = None
    base_url: Optional[str] = None
    api_key: Optional[str] = Field(
        default=None,
        description="Plaintext key submitted over local/TLS API to encrypt and store at rest. Never returned.",
    )
    clear_stored_key: bool = False


class DiscoveredModel(BaseModel):
    model_id: str
    display_name: str
    provider: ProviderId
    context_window: Optional[int] = None
    input_modalities: List[str] = Field(default_factory=lambda: ["text"])
    output_modalities: List[str] = Field(default_factory=lambda: ["text"])


class ProviderTestResponse(BaseModel):
    provider: ProviderId
    status: ConnectivityStatus
    message: str
    latency_ms: Optional[float] = None
    discovered_models_count: int = 0
    sample_models: List[DiscoveredModel] = Field(default_factory=list)
