"""Conversation & message persistence API endpoints."""

from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.core.auth import require_authenticated, resolve_user_id
from app.conversations.service import ConversationNotFoundError, ConversationService
from app.schemas.conversations import (
    ConversationCreateRequest,
    ConversationDetail,
    ConversationSummary,
    ConversationUpdateRequest,
)

router = APIRouter(
    prefix="/api/conversations",
    tags=["conversations"],
    dependencies=[Depends(require_authenticated)],
)


@router.get("", response_model=List[ConversationSummary])
async def list_conversations(
    q: Optional[str] = Query(default=None, max_length=120),
    owner_id: str = Depends(resolve_user_id),
) -> List[ConversationSummary]:
    """List saved conversations ordered by recent activity, with optional title search."""
    service = ConversationService()
    return await service.list_conversations(query=q, owner_id=owner_id)


@router.post("", response_model=ConversationSummary, status_code=status.HTTP_201_CREATED)
async def create_conversation(
    payload: ConversationCreateRequest,
    owner_id: str = Depends(resolve_user_id),
) -> ConversationSummary:
    """Create a new conversation thread."""
    service = ConversationService()
    return await service.create_conversation(
        title=payload.title,
        mode=payload.mode,
        selected_model_id=payload.selected_model_id,
        owner_id=owner_id,
    )


@router.get("/{conversation_id}", response_model=ConversationDetail)
async def get_conversation(
    conversation_id: str,
    owner_id: str = Depends(resolve_user_id),
) -> ConversationDetail:
    """Retrieve a conversation and its ordered message history."""
    service = ConversationService()
    try:
        return await service.get_conversation(conversation_id, owner_id=owner_id)
    except ConversationNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.patch("/{conversation_id}", response_model=ConversationSummary)
async def update_conversation(
    conversation_id: str,
    payload: ConversationUpdateRequest,
    owner_id: str = Depends(resolve_user_id),
) -> ConversationSummary:
    """Rename or update conversation settings."""
    service = ConversationService()
    try:
        return await service.update_conversation(
            conversation_id,
            title=payload.title,
            mode=payload.mode,
            selected_model_id=payload.selected_model_id,
            owner_id=owner_id,
        )
    except ConversationNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.delete("/{conversation_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_conversation(
    conversation_id: str,
    owner_id: str = Depends(resolve_user_id),
) -> None:
    """Delete a conversation and cascade-delete its messages."""
    service = ConversationService()
    try:
        await service.delete_conversation(conversation_id, owner_id=owner_id)
    except ConversationNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
