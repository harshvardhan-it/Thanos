"""Health check endpoint."""

from fastapi import APIRouter

from app.core.config import APP_VERSION
from app.core.database import get_db_connection
from app.providers.config_manager import ProviderConfigManager
from app.schemas.stones import INFINITY_STONES
from app.schemas.system import HealthResponse, ProviderStatusSummary

router = APIRouter(prefix="/api", tags=["system"])


@router.get("/health", response_model=HealthResponse)
async def health_check() -> HealthResponse:
    """Return service, database, and provider configuration status without exposing secrets."""
    db_status = "error"
    try:
        async with get_db_connection() as conn:
            cursor = await conn.execute("SELECT 1;")
            row = await cursor.fetchone()
            if row and row[0] == 1:
                db_status = "connected"
    except Exception:
        db_status = "error"

    manager = ProviderConfigManager()
    views = await manager.list_public_views()
    providers = {
        v.provider.value: ProviderStatusSummary(
            provider=v.provider.value,
            configured=v.configured,
            status=v.status.value,
        )
        for v in views
    }

    return HealthResponse(
        status="ok" if db_status == "connected" else "degraded",
        service="Project THANOS Orchestrator",
        version=APP_VERSION,
        database=db_status,
        providers=providers,
        stones_count=len(INFINITY_STONES),
        available_phases=[
            "phase_1_foundation",
            "phase_2_visual",
            "phase_3_ai_integration",
            "phase_4_orchestration",
            "phase_5_reliability",
            "phase_6_deploy_templates",
        ],
    )
