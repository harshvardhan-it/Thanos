"""Provider & model health monitoring endpoints."""

from typing import Optional

from fastapi import APIRouter, Depends, Query

from app.core.auth import require_authenticated
from app.monitoring.health_monitor import HealthDetailsResponse, HealthMonitorService
from app.schemas.providers import ProviderId

router = APIRouter(
    prefix="/api/health",
    tags=["monitoring"],
    dependencies=[Depends(require_authenticated)],
)


@router.get("/details", response_model=HealthDetailsResponse)
async def get_health_details() -> HealthDetailsResponse:
    """Return provider, model, latency, rate-limit, and circuit breaker health telemetry."""
    service = HealthMonitorService()
    return await service.get_health_details()


@router.post("/check", response_model=HealthDetailsResponse)
async def trigger_health_check(
    provider: Optional[ProviderId] = Query(default=None),
) -> HealthDetailsResponse:
    """Manually run lightweight metadata health checks on configured providers."""
    service = HealthMonitorService()
    return await service.run_lightweight_checks(target_provider=provider)
