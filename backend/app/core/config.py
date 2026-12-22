"""Application configuration and environment management."""

from functools import lru_cache
from pathlib import Path
from typing import List, Optional

from pydantic import AliasChoices, Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

APP_VERSION = "0.5.0"
MIN_SECRET_KEY_LENGTH = 16


class Settings(BaseSettings):
    """Runtime settings loaded from environment variables and .env files."""

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env", "backend/.env"),
        env_file_encoding="utf-8",
        extra="ignore",
        populate_by_name=True,
    )

    thanos_env: str = Field(
        default="development",
        validation_alias=AliasChoices("THANOS_ENV", "APP_ENV"),
    )
    thanos_host: str = Field(
        default="0.0.0.0",
        validation_alias=AliasChoices("THANOS_HOST", "HOST"),
    )
    thanos_port: int = Field(
        default=8000,
        validation_alias=AliasChoices("THANOS_PORT", "PORT"),
    )
    thanos_db_path: str = "./data/thanos.db"
    thanos_cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    thanos_secret_key: str = Field(
        default="",
        validation_alias=AliasChoices("THANOS_SECRET_KEY", "SECRET_KEY"),
    )
    thanos_health_check_interval_seconds: int = Field(
        default=300,
        validation_alias=AliasChoices(
            "THANOS_HEALTH_CHECK_INTERVAL_SECONDS",
            "MODEL_HEALTH_CHECK_INTERVAL_SECONDS",
        ),
    )
    thanos_max_request_bytes: int = 10 * 1024 * 1024
    thanos_rate_limit_per_minute: int = 120
    thanos_auto_seed_on_startup: bool = False
    thanos_require_auth: Optional[bool] = Field(
        default=None,
        validation_alias=AliasChoices("THANOS_REQUIRE_AUTH"),
    )
    thanos_jwt_secret: str = Field(
        default="",
        validation_alias=AliasChoices("THANOS_JWT_SECRET", "JWT_SECRET"),
    )
    thanos_allow_local_mock_providers: bool = Field(
        default=False,
        validation_alias=AliasChoices("THANOS_ALLOW_LOCAL_MOCK_PROVIDERS"),
    )
    # Abuse/inference-cost controls. These are per-process counters; see
    # app/core/usage.py. Keep a single worker or externalize them when scaling.
    thanos_chat_per_user_per_minute: int = 20
    thanos_chat_per_user_per_day: int = 100
    thanos_chat_per_ip_per_minute: int = 30
    thanos_global_chat_per_day: int = 200
    thanos_registration_per_ip_per_hour: int = 5
    thanos_registration_global_per_hour: int = 50
    # Optional invite code for self-registration. Empty means open (but rate-limited).
    thanos_registration_code: str = ""
    # TEST/DEV ONLY: allows admin routes to accept an unauthenticated local
    # development client. Never enable this in a deployed environment.
    thanos_allow_anonymous_admin: bool = False

    # Provider API keys (stored exclusively on backend; never returned unmasked)
    nvidia_nim_api_key: str = Field(
        default="",
        validation_alias=AliasChoices("NVIDIA_NIM_API_KEY", "NVIDIA_API_KEY"),
    )
    nvidia_nim_base_url: str = Field(
        default="https://integrate.api.nvidia.com/v1",
        validation_alias=AliasChoices("NVIDIA_NIM_BASE_URL", "NVIDIA_BASE_URL"),
    )

    openrouter_api_key: str = Field(
        default="",
        validation_alias=AliasChoices("OPENROUTER_API_KEY"),
    )
    openrouter_base_url: str = Field(
        default="https://openrouter.ai/api/v1",
        validation_alias=AliasChoices("OPENROUTER_BASE_URL"),
    )
    openrouter_site_url: str = "http://localhost:5173"
    openrouter_app_name: str = "Project THANOS"

    huggingface_api_key: str = Field(
        default="",
        validation_alias=AliasChoices("HUGGINGFACE_API_KEY", "HUGGINGFACE_API_TOKEN"),
    )
    huggingface_base_url: str = Field(
        default="https://router.huggingface.co/v1",
        validation_alias=AliasChoices("HUGGINGFACE_BASE_URL"),
    )

    @model_validator(mode="after")
    def validate_secret_key_policy(self) -> "Settings":
        """Enforce 16+ char secret key when provided, or always in production; no insecure fallback."""
        cleaned = (self.thanos_secret_key or "").strip()
        self.thanos_secret_key = cleaned
        jwt_cleaned = (self.thanos_jwt_secret or "").strip()
        self.thanos_jwt_secret = jwt_cleaned
        if cleaned and len(cleaned) < MIN_SECRET_KEY_LENGTH:
            raise ValueError(
                f"THANOS_SECRET_KEY (or SECRET_KEY) must be at least {MIN_SECRET_KEY_LENGTH} characters."
            )
        if jwt_cleaned and len(jwt_cleaned) < MIN_SECRET_KEY_LENGTH:
            raise ValueError(
                f"THANOS_JWT_SECRET must be at least {MIN_SECRET_KEY_LENGTH} characters."
            )
        if self.is_production and len(cleaned) < MIN_SECRET_KEY_LENGTH:
            raise ValueError(
                f"THANOS_SECRET_KEY must be configured with at least {MIN_SECRET_KEY_LENGTH} characters in production."
            )
        if self.auth_required and len(self.effective_jwt_secret) < MIN_SECRET_KEY_LENGTH:
            raise ValueError(
                f"Authentication requires THANOS_JWT_SECRET or THANOS_SECRET_KEY with at least {MIN_SECRET_KEY_LENGTH} characters."
            )
        return self

    @property
    def is_production(self) -> bool:
        return self.thanos_env.strip().lower() == "production"

    @property
    def auth_required(self) -> bool:
        if self.is_production:
            return True
        if self.thanos_require_auth is not None:
            return bool(self.thanos_require_auth)
        return False

    @property
    def effective_jwt_secret(self) -> str:
        return (self.thanos_jwt_secret or self.thanos_secret_key or "").strip()

    @property
    def allow_local_mock_providers(self) -> bool:
        return bool(self.thanos_allow_local_mock_providers and not self.is_production)

    @property
    def cors_origins_list(self) -> List[str]:
        return [
            origin.strip()
            for origin in self.thanos_cors_origins.split(",")
            if origin.strip()
        ]

    @property
    def resolved_db_path(self) -> Path:
        path = Path(self.thanos_db_path)
        if not path.is_absolute():
            backend_root = Path(__file__).resolve().parents[2]
            path = backend_root / path
        path.parent.mkdir(parents=True, exist_ok=True)
        return path

    @staticmethod
    def mask_secret(value: str) -> str:
        """Return a masked representation of an API key for safe UI display."""
        if not value:
            return ""
        if len(value) <= 8:
            return "*" * len(value)
        return f"{value[:4]}{'*' * (len(value) - 8)}{value[-4:]}"


@lru_cache
def get_settings() -> Settings:
    return Settings()
