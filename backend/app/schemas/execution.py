"""Execution lifecycle event contracts and chat orchestration schemas."""

from enum import Enum
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field, field_validator

from app.schemas.stones import StoneId


class ExecutionStage(str, Enum):
    IDLE = "idle"
    ANALYZING = "analyzing"
    CHANNELING = "channeling"
    EXECUTING = "executing"
    FAILOVER = "failover"
    SNAP_SUCCESS = "snap_success"
    FAILED = "failed"


class CapabilityCategory(str, Enum):
    REASONING = "reasoning"
    RESEARCH = "research"
    IMAGE_UNDERSTANDING = "image_understanding"
    MATHEMATICAL_REASONING = "mathematical_reasoning"
    LONG_CONTEXT = "long_context"
    PROGRAMMING = "programming"
    DATA_ANALYSIS = "data_analysis"
    DOCUMENT_ANALYSIS = "document_analysis"
    GENERAL_CONVERSATION = "general_conversation"


class AttachmentInput(BaseModel):
    name: str
    content_type: str = "text/plain"
    size_bytes: int = 0
    text_content: Optional[str] = None
    image_data_url: Optional[str] = None


class HistoryTurn(BaseModel):
    role: str
    content: str = Field(max_length=100_000)


class ChatExecuteRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=100000)
    mode: str = Field(default="auto", pattern="^(auto|manual)$")
    selected_model_id: Optional[str] = Field(default=None, max_length=256)
    preferred_stone: Optional[StoneId] = None
    use_all_stones: bool = False
    conversation_id: Optional[str] = Field(default=None, max_length=64)
    replace_assistant_message_id: Optional[str] = Field(default=None, max_length=64)
    client_request_id: Optional[str] = Field(default=None, max_length=64)
    persist_conversation: bool = True
    history: List[HistoryTurn] = Field(default_factory=list, max_length=50)
    attachments: List[AttachmentInput] = Field(default_factory=list, max_length=10)
    temperature: Optional[float] = Field(default=None, ge=0.0, le=2.0)
    max_tokens: Optional[int] = Field(default=None, ge=1, le=32768)

    @field_validator("attachments")
    @classmethod
    def _validate_attachment_sizes(cls, value: List[AttachmentInput]) -> List[AttachmentInput]:
        # Bound actual attachment payloads (not the client-supplied size_bytes)
        # so one request cannot burn a large share of inference credits.
        max_text_chars = 512_000
        max_image_chars = 2_000_000
        max_total_chars = 1_000_000
        total = 0
        for attachment in value:
            text_len = len(attachment.text_content or "")
            image_len = len(attachment.image_data_url or "")
            if text_len > max_text_chars:
                raise ValueError("attachment text_content exceeds the size limit")
            if image_len > max_image_chars:
                raise ValueError("attachment image_data_url exceeds the size limit")
            total += text_len + image_len
        if total > max_total_chars:
            raise ValueError("attachments exceed the total size limit")
        return value

    @field_validator("history")
    @classmethod
    def _validate_history_size(cls, value: List[HistoryTurn]) -> List[HistoryTurn]:
        if sum(len(turn.content) for turn in value) > 1_500_000:
            raise ValueError("history exceeds the total size limit")
        return value


class FallbackEvent(BaseModel):
    from_model_id: str
    to_model_id: Optional[str] = None
    provider: str
    reason: str
    classification: str
    attempt: int
    timestamp: str


class ExecutionTelemetry(BaseModel):
    execution_id: Optional[str] = None
    conversation_id: Optional[str] = None
    stage: ExecutionStage
    capabilities: List[CapabilityCategory] = Field(default_factory=list)
    active_stones: List[StoneId] = Field(default_factory=list)
    selected_model_id: Optional[str] = None
    selected_model_name: Optional[str] = None
    provider: Optional[str] = None
    parallel_models: List[str] = Field(default_factory=list)
    fallback_events: List[FallbackEvent] = Field(default_factory=list)
    synthesis_status: str = "not_applicable"
    status_message: str = ""
    latency_ms: Optional[float] = None


class ExecutionEvent(BaseModel):
    """Structured event emitted by backend orchestration stream."""

    type: str  # "stage" | "chunk" | "complete" | "error" | "cancelled"
    execution_id: str
    telemetry: ExecutionTelemetry
    chunk: Optional[str] = None
    content: Optional[str] = None
    error: Optional[str] = None


class ChatExecuteResponse(BaseModel):
    execution_id: str
    conversation_id: Optional[str] = None
    content: str
    telemetry: ExecutionTelemetry
    models_attempted: List[str] = Field(default_factory=list)
    retry_count: int = 0
    metadata: Dict[str, Any] = Field(default_factory=dict)


class ExecutionLogRecord(BaseModel):
    id: str
    conversation_id: Optional[str] = None
    message_id: Optional[str] = None
    prompt_ref: str
    capabilities: List[str]
    stones: List[str]
    models_attempted: List[str]
    selected_model_id: Optional[str] = None
    actual_model_id: Optional[str] = None
    provider: Optional[str] = None
    status: str
    retry_count: int
    fallback_events: List[FallbackEvent]
    synthesis_status: str
    error_classification: Optional[str] = None
    error_detail: Optional[str] = None
    latency_ms: Optional[float] = None
    created_at: str
