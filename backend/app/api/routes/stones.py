"""Infinity Stones capability catalog endpoint."""

from typing import List

from fastapi import APIRouter

from app.schemas.stones import INFINITY_STONES, InfinityStone

router = APIRouter(prefix="/api", tags=["stones"])


@router.get("/stones", response_model=List[InfinityStone])
async def list_stones() -> List[InfinityStone]:
    """Return all six Infinity Stones and their capability metadata."""
    return INFINITY_STONES
