"""Centralized Model Registry CRUD endpoints."""

from dataclasses import asdict
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.core.auth import require_authenticated, require_scope

from app.registry.seeder import seed_models_from_configured_providers
from app.registry.service import (
    ModelAlreadyExistsError,
    ModelNotFoundError,
    ModelRegistryService,
)
from app.schemas.models import ModelCreateRequest, ModelEntry, ModelUpdateRequest
from app.schemas.providers import ProviderId
from app.schemas.stones import StoneId

router = APIRouter(
    prefix="/api/models",
    tags=["models"],
    dependencies=[Depends(require_authenticated)],
)


@router.post("/seed", dependencies=[Depends(require_scope("admin"))])
async def seed_models_endpoint(
    dry_run: bool = Query(default=False),
    limit: int = Query(default=3, ge=1, le=20),
) -> Dict[str, Any]:
    """Idempotently seed models from configured provider catalogs without overwriting user models."""
    summary = await seed_models_from_configured_providers(
        dry_run=dry_run,
        per_provider_limit=limit,
    )
    return asdict(summary)


@router.get("", response_model=List[ModelEntry])
async def list_models(
    stone_id: Optional[StoneId] = Query(default=None),
    provider: Optional[ProviderId] = Query(default=None),
    enabled_only: bool = Query(default=False),
) -> List[ModelEntry]:
    """List registered models, optionally filtered by Stone capability, provider, or enabled state."""
    service = ModelRegistryService()
    return await service.list_models(
        stone_id=stone_id,
        provider=provider,
        enabled_only=enabled_only,
    )


@router.post(
    "",
    response_model=ModelEntry,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_scope("admin"))],
)
async def create_model(payload: ModelCreateRequest) -> ModelEntry:
    """Register a model in the SQLite Model Registry."""
    service = ModelRegistryService()
    try:
        return await service.create_model(payload)
    except ModelAlreadyExistsError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc


@router.get("/{model_id:path}", response_model=ModelEntry)
async def get_model(model_id: str) -> ModelEntry:
    """Fetch a single registered model by ID (supports slash-separated provider IDs)."""
    service = ModelRegistryService()
    try:
        return await service.get_model(model_id)
    except ModelNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.patch(
    "/{model_id:path}",
    response_model=ModelEntry,
    dependencies=[Depends(require_scope("admin"))],
)
async def update_model(model_id: str, payload: ModelUpdateRequest) -> ModelEntry:
    """Update model capabilities, priority, role (primary/standby), or enabled status."""
    service = ModelRegistryService()
    try:
        return await service.update_model(model_id, payload)
    except ModelNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.delete(
    "/{model_id:path}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_scope("admin"))],
)
async def delete_model(model_id: str) -> None:
    """Remove a model from the Model Registry."""
    service = ModelRegistryService()
    try:
        await service.delete_model(model_id)
    except ModelNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
