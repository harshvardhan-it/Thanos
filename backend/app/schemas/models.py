"""Pydantic schemas for the centralized Model Registry."""

from enum import Enum
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field

from app.schemas.providers import ProviderId
from app.schemas.stones import StoneId


class AvailabilityStatus(str, Enum):
    AVAILABLE = "available"
    DEGRADED = "degraded"
    UNAVAILABLE = "unavailable"
    AWAITING_KEY = "awaiting_key"
    UNKNOWN = "unknown"


class RoleType(str, Enum):
    PRIMARY = "primary"
    STANDBY = "standby"


class ModelEntry(BaseModel):
    model_id: str
    display_name: str
    provider: ProviderId
    capabilities: List[StoneId] = Field(default_factory=list)
    context_window: Optional[int] = None
    input_modalities: List[str] = Field(default_factory=lambda: ["text"])
    output_modalities: List[str] = Field(default_factory=lambda: ["text"])
    api_config: Dict[str, Any] = Field(default_factory=dict)
    supported_params: List[str] = Field(default_factory=list)
    is_enabled: bool = True
    role_type: RoleType = RoleType.STANDBY
    priority: int = 100
    availability_status: AvailabilityStatus = AvailabilityStatus.UNKNOWN
    updated_at: str


class ModelCreateRequest(BaseModel):
    model_id: str = Field(min_length=1)
    display_name: str = Field(min_length=1)
    provider: ProviderId
    capabilities: List[StoneId] = Field(default_factory=list)
    context_window: Optional[int] = Field(default=None, ge=1)
    input_modalities: List[str] = Field(default_factory=lambda: ["text"])
    output_modalities: List[str] = Field(default_factory=lambda: ["text"])
    api_config: Dict[str, Any] = Field(default_factory=dict)
    supported_params: List[str] = Field(default_factory=list)
    is_enabled: bool = True
    role_type: RoleType = RoleType.STANDBY
    priority: int = Field(default=100, ge=1, le=10000)


class ModelUpdateRequest(BaseModel):
    display_name: Optional[str] = Field(default=None, min_length=1)
    provider: Optional[ProviderId] = None
    capabilities: Optional[List[StoneId]] = None
    context_window: Optional[int] = Field(default=None, ge=1)
    input_modalities: Optional[List[str]] = None
    output_modalities: Optional[List[str]] = None
    api_config: Optional[Dict[str, Any]] = None
    supported_params: Optional[List[str]] = None
    is_enabled: Optional[bool] = None
    role_type: Optional[RoleType] = None
    priority: Optional[int] = Field(default=None, ge=1, le=10000)
