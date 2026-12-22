"""Pydantic schemas for SQLite-persisted conversations and messages."""

from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


class ConversationSummary(BaseModel):
    id: str
    title: str
    mode: str = "auto"
    selected_model_id: Optional[str] = None
    created_at: str
    updated_at: str
    last_message_at: Optional[str] = None
    message_count: int = 0


class MessageRecord(BaseModel):
    id: str
    conversation_id: str
    role: str
    content: str
    attachments: List[Dict[str, Any]] = Field(default_factory=list)
    selected_model: Optional[str] = None
    actual_model: Optional[str] = None
    provider: Optional[str] = None
    capabilities: List[str] = Field(default_factory=list)
    stones: List[str] = Field(default_factory=list)
    execution_id: Optional[str] = None
    execution_meta: Dict[str, Any] = Field(default_factory=dict)
    created_at: str


class ConversationDetail(ConversationSummary):
    messages: List[MessageRecord] = Field(default_factory=list)


class ConversationCreateRequest(BaseModel):
    title: str = Field(default="New Orchestration", min_length=1, max_length=160)
    mode: str = Field(default="auto", pattern="^(auto|manual)$")
    selected_model_id: Optional[str] = None


class ConversationUpdateRequest(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=160)
    mode: Optional[str] = Field(default=None, pattern="^(auto|manual)$")
    selected_model_id: Optional[str] = None
