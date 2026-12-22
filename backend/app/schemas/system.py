"""System health and status response schemas."""

from typing import Dict, List
from pydantic import BaseModel


class ProviderStatusSummary(BaseModel):
    provider: str
    configured: bool
    status: str  # "configured" | "awaiting_key"


class HealthResponse(BaseModel):
    status: str
    service: str
    version: str
    database: str
    providers: Dict[str, ProviderStatusSummary]
    stones_count: int
    available_phases: List[str]
