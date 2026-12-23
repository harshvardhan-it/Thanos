"""FastAPI application entrypoint for Project THANOS."""

from contextlib import asynccontextmanager
from pathlib import Path
from typing import AsyncIterator

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.routes.auth import router as auth_router
from app.api.routes.chat import router as chat_router
from app.api.routes.conversations import router as conversations_router
from app.api.routes.health import router as health_router
from app.api.routes.models import router as models_router
from app.api.routes.monitoring import router as monitoring_router
from app.api.routes.providers import router as providers_router
from app.api.routes.stones import router as stones_router
from app.core.config import APP_VERSION, get_settings
from app.core.database import init_database
from app.core.middleware import (
    RequestSizeLimitMiddleware,
    SlidingWindowRateLimitMiddleware,
)
from app.core.usage import UsageLimiter
from app.monitoring.health_monitor import HealthMonitorService
from app.registry.seeder import seed_models_from_configured_providers, seed_models_from_file
from app.registry.service import ModelRegistryService


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    await init_database()
    settings = get_settings()
    if settings.thanos_auto_seed_on_startup:
        try:
            registry = ModelRegistryService()
            if not await registry.list_models():
                roster = Path(__file__).resolve().parent.parent / "models" / "thanors_roster.json"
                if roster.exists():
                    await seed_models_from_file(roster)
                else:
                    await seed_models_from_configured_providers()
        except Exception:
            # Startup stays resilient even if an external catalog endpoint is unreachable.
            pass
    monitor = HealthMonitorService(
        interval_seconds=settings.thanos_health_check_interval_seconds
    )
    monitor.start_background_loop()
    app.state.health_monitor = monitor
    try:
        yield
    finally:
        await monitor.stop_background_loop()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="Project THANOS API",
        description="Multi-model AI orchestration engine — Harness Every Intelligence.",
        version=APP_VERSION,
        lifespan=lifespan,
    )
    app.state.usage_limiter = UsageLimiter(
        user_chat_per_minute=settings.thanos_chat_per_user_per_minute,
        user_chat_per_day=settings.thanos_chat_per_user_per_day,
        ip_chat_per_minute=settings.thanos_chat_per_ip_per_minute,
        global_chat_per_day=settings.thanos_global_chat_per_day,
        registration_per_ip_per_hour=settings.thanos_registration_per_ip_per_hour,
        registration_global_per_hour=settings.thanos_registration_global_per_hour,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "Authorization", "X-Thanos-User-Id"],
    )
    # Registered inner-to-outer: RequestSizeLimitMiddleware runs before rate limiting
    app.add_middleware(
        SlidingWindowRateLimitMiddleware,
        max_requests_per_minute=settings.thanos_rate_limit_per_minute,
    )
    app.add_middleware(
        RequestSizeLimitMiddleware,
        max_bytes=settings.thanos_max_request_bytes,
    )

    @app.exception_handler(Exception)
    async def sanitized_exception_handler(_: Request, __: Exception) -> JSONResponse:
        # Never expose internal stack traces or environment secrets
        return JSONResponse(
            status_code=500,
            content={"detail": "Internal orchestration error occurred."},
        )

    app.include_router(health_router)
    app.include_router(auth_router)
    app.include_router(monitoring_router)
    app.include_router(stones_router)
    app.include_router(providers_router)
    app.include_router(models_router)
    app.include_router(conversations_router)
    app.include_router(chat_router)
    return app


app = create_app()
