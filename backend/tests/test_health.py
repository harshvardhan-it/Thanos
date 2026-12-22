"""Tests for Phase 1 foundation: health, stones, config secret masking, and SQLite init."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.core.database import init_database
from app.main import create_app


def test_secret_masking():
    assert Settings.mask_secret("") == ""
    assert Settings.mask_secret("short") == "*****"
    assert Settings.mask_secret("nvapi-1234567890abcdef") == "nvapi-"[:4] + "*" * (22 - 8) + "cdef"


@pytest.mark.asyncio
async def test_database_initialization(tmp_path: Path):
    db_file = tmp_path / "test_thanos.db"
    initialized = await init_database(db_file)
    assert initialized.exists()


def test_health_and_stones_endpoints(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("THANOS_DB_PATH", str(tmp_path / "api_test.db"))
    from app.core.config import get_settings
    get_settings.cache_clear()

    app = create_app()
    with TestClient(app) as client:
        health_res = client.get("/api/health")
        assert health_res.status_code == 200
        data = health_res.json()
        assert data["status"] == "ok"
        assert data["database"] == "connected"
        assert data["stones_count"] == 6
        assert "nvidia_nim" in data["providers"]
        assert "openrouter" in data["providers"]
        assert "huggingface" in data["providers"]

        stones_res = client.get("/api/stones")
        assert stones_res.status_code == 200
        stones = stones_res.json()
        assert len(stones) == 6
        stone_ids = {s["id"] for s in stones}
        assert stone_ids == {"mind", "reality", "space", "soul", "time", "power"}

    get_settings.cache_clear()
