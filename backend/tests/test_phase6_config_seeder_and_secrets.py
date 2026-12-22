"""Phase 6 tests covering env aliases, secret policy, APP_VERSION sync, seeder, and secret hygiene."""

import importlib.util
import json
from pathlib import Path
from typing import Any, List

import pytest
from fastapi.testclient import TestClient

from app.core.config import APP_VERSION, Settings, get_settings
from app.core.database import init_database
from app.core.security import KeyEncryptionService, SecretKeyNotConfiguredError
from app.main import app, create_app
from app.providers.base import BaseProvider
from app.providers.config_manager import ProviderConfigManager, ResolvedProviderConfig
from app.registry.seeder import (
    infer_capabilities_from_discovered,
    seed_models_from_configured_providers,
    seed_models_from_file,
)
from app.registry.service import ModelRegistryService
from app.schemas.models import ModelCreateRequest, RoleType
from app.schemas.providers import ConnectivityStatus, DiscoveredModel, ProviderId, ProviderTestResponse
from app.schemas.stones import StoneId


def test_settings_supports_canonical_and_legacy_env_aliases() -> None:
    canonical = Settings(
        _env_file=None,
        THANOS_SECRET_KEY="canonical-secret-key-12345",
        NVIDIA_NIM_API_KEY="nv-canonical",
        NVIDIA_NIM_BASE_URL="https://nim.canonical.example/v1",
        HUGGINGFACE_API_KEY="hf-canonical",
    )
    assert canonical.thanos_secret_key == "canonical-secret-key-12345"
    assert canonical.nvidia_nim_api_key == "nv-canonical"
    assert canonical.nvidia_nim_base_url == "https://nim.canonical.example/v1"
    assert canonical.huggingface_api_key == "hf-canonical"

    legacy = Settings(
        _env_file=None,
        SECRET_KEY="legacy-secret-key-123456",
        NVIDIA_API_KEY="nv-legacy",
        NVIDIA_BASE_URL="https://nim.legacy.example/v1",
        HUGGINGFACE_API_TOKEN="hf-legacy",
    )
    assert legacy.thanos_secret_key == "legacy-secret-key-123456"
    assert legacy.nvidia_nim_api_key == "nv-legacy"
    assert legacy.nvidia_nim_base_url == "https://nim.legacy.example/v1"
    assert legacy.huggingface_api_key == "hf-legacy"


def test_secret_key_min_length_and_no_silent_fallback() -> None:
    with pytest.raises(ValueError, match="at least 16 characters"):
        Settings(_env_file=None, THANOS_SECRET_KEY="too-short")

    with pytest.raises(ValueError, match="production"):
        Settings(_env_file=None, THANOS_ENV="production", THANOS_SECRET_KEY="")

    crypto = KeyEncryptionService("")
    assert crypto.is_configured is False
    with pytest.raises(SecretKeyNotConfiguredError):
        crypto.encrypt("dummy-provider-token-value")


def test_health_version_matches_single_app_version_source(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    db_file = tmp_path / "version_check.db"
    monkeypatch.setenv("THANOS_DB_PATH", str(db_file))
    monkeypatch.setenv("THANOS_SECRET_KEY", "unit-test-secret-key-32-chars!!")
    get_settings.cache_clear()

    with TestClient(app) as client:
        resp = client.get("/api/health")
        assert resp.status_code == 200
        payload = resp.json()
        assert payload["version"] == APP_VERSION
        assert app.version == APP_VERSION

    get_settings.cache_clear()


@pytest.mark.asyncio
async def test_idempotent_seeder_respects_dry_run_and_never_overwrites_user_models(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    db_file = tmp_path / "seed_test.db"
    monkeypatch.setenv("THANOS_DB_PATH", str(db_file))
    monkeypatch.setenv("THANOS_SECRET_KEY", "seeder-secret-key-32-characters!")
    monkeypatch.setenv("OPENROUTER_API_KEY", "dummy-openrouter-seed-key")
    monkeypatch.delenv("NVIDIA_NIM_API_KEY", raising=False)
    monkeypatch.delenv("NVIDIA_API_KEY", raising=False)
    monkeypatch.delenv("HUGGINGFACE_API_KEY", raising=False)
    monkeypatch.delenv("HUGGINGFACE_API_TOKEN", raising=False)
    get_settings.cache_clear()
    await init_database()

    settings = Settings(
        _env_file=None,
        THANOS_DB_PATH=str(db_file),
        THANOS_SECRET_KEY="seeder-secret-key-32-characters!",
        OPENROUTER_API_KEY="dummy-openrouter-seed-key",
    )
    manager = ProviderConfigManager(settings)
    registry = ModelRegistryService(manager)

    # Pre-existing user model must never be overwritten
    await registry.create_model(
        ModelCreateRequest(
            model_id="vendor/model-alpha:free",
            display_name="User Custom Alpha",
            provider=ProviderId.OPENROUTER,
            capabilities=[StoneId.POWER],
            is_enabled=True,
            role_type=RoleType.PRIMARY,
            priority=5,
        )
    )

    class FakeCatalogAdapter(BaseProvider):
        provider_id = ProviderId.OPENROUTER

        async def test_connection(self, config: ResolvedProviderConfig) -> ProviderTestResponse:
            return ProviderTestResponse(
                provider=self.provider_id,
                status=ConnectivityStatus.CONNECTED,
                message="ok",
            )

        async def list_models(self, config: ResolvedProviderConfig) -> List[DiscoveredModel]:
            return [
                DiscoveredModel(
                    model_id="vendor/model-alpha:free",
                    display_name="Upstream Alpha",
                    provider=ProviderId.OPENROUTER,
                    context_window=32000,
                    input_modalities=["text"],
                ),
                DiscoveredModel(
                    model_id="vendor/vision-coder:free",
                    display_name="Vision Coder",
                    provider=ProviderId.OPENROUTER,
                    context_window=131072,
                    input_modalities=["text", "image"],
                ),
            ]

    # Dry-run reports pending addition + skipped existing without writing
    dry = await seed_models_from_configured_providers(
        dry_run=True,
        provider_manager=manager,
        registry=registry,
        adapter_resolver=lambda _: FakeCatalogAdapter(),
    )
    assert dry.dry_run is True
    assert dry.created == ["vendor/vision-coder:free"]
    assert dry.skipped_existing == ["vendor/model-alpha:free"]
    assert set(dry.skipped_unconfigured_providers) == {"nvidia_nim", "huggingface"}
    assert len(await registry.list_models()) == 1

    # Real run inserts new model and preserves user customizations
    live = await seed_models_from_configured_providers(
        dry_run=False,
        provider_manager=manager,
        registry=registry,
        adapter_resolver=lambda _: FakeCatalogAdapter(),
    )
    assert live.created == ["vendor/vision-coder:free"]
    assert live.skipped_existing == ["vendor/model-alpha:free"]

    user_model = await registry.get_model("vendor/model-alpha:free")
    assert user_model.display_name == "User Custom Alpha"
    assert user_model.capabilities == [StoneId.POWER]

    seeded = await registry.get_model("vendor/vision-coder:free")
    assert StoneId.SPACE in seeded.capabilities
    assert StoneId.TIME in seeded.capabilities
    assert StoneId.POWER in seeded.capabilities

    # File import test + capability inference sanity
    seed_json = tmp_path / "models_seed.json"
    seed_json.write_text(
        json.dumps(
            [
                {
                    "model_id": "vendor/vision-coder:free",
                    "display_name": "Should Not Overwrite",
                    "provider": "openrouter",
                    "capabilities": ["mind"],
                },
                {
                    "model_id": "vendor/file-added-model",
                    "display_name": "File Added Model",
                    "provider": "huggingface",
                    "capabilities": ["mind", "reality"],
                },
            ]
        ),
        encoding="utf-8",
    )
    file_summary = await seed_models_from_file(seed_json, dry_run=False, registry=registry)
    assert file_summary.created == ["vendor/file-added-model"]
    assert file_summary.skipped_existing == ["vendor/vision-coder:free"]
    assert infer_capabilities_from_discovered(
        DiscoveredModel(model_id="qwen-coder-vl", display_name="Q", provider=ProviderId.OPENROUTER, input_modalities=["image"])
    ) == [StoneId.MIND, StoneId.SPACE, StoneId.POWER, StoneId.SOUL]

    get_settings.cache_clear()


def test_env_example_and_repo_pass_secret_hygiene_scan() -> None:
    repo_root = Path(__file__).resolve().parents[2]
    scanner_path = repo_root / "scripts" / "check_secrets.py"
    spec = importlib.util.spec_from_file_location("check_secrets", scanner_path)
    assert spec and spec.loader
    module: Any = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    findings = module.scan_repository()
    assert findings == []


@pytest.mark.asyncio
async def test_mock_openai_compatible_server_end_to_end_stream_and_masked_provider_save(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Spins up a real temporary HTTP OpenAI-compatible server to verify full /api/chat/stream execution."""
    import json as py_json
    import threading
    from http.server import BaseHTTPRequestHandler, HTTPServer

    class MockOpenAIHandler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            return

        def do_GET(self) -> None:  # noqa: N802
            if self.path.endswith("/models"):
                body = py_json.dumps(
                    {
                        "data": [
                            {
                                "id": "mock/orchestrator-test",
                                "name": "Mock Orchestrator Model",
                                "context_length": 32768,
                            }
                        ]
                    }
                ).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(body)
                return
            self.send_response(404)
            self.end_headers()

        def do_POST(self) -> None:  # noqa: N802
            length = int(self.headers.get("Content-Length", "0"))
            _ = self.rfile.read(length)
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()
            chunks = [
                'data: {"choices":[{"delta":{"content":"Verified "}}]}\n\n',
                'data: {"choices":[{"delta":{"content":"Gauntlet flow."}}]}\n\n',
                "data: [DONE]\n\n",
            ]
            for c in chunks:
                self.wfile.write(c.encode("utf-8"))
                self.wfile.flush()

    server = HTTPServer(("127.0.0.1", 0), MockOpenAIHandler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()

    try:
        db_file = tmp_path / "e2e_mock.db"
        monkeypatch.setenv("THANOS_DB_PATH", str(db_file))
        monkeypatch.setenv("THANOS_SECRET_KEY", "e2e-integration-secret-key-32ch!")
        monkeypatch.setenv("THANOS_ALLOW_LOCAL_MOCK_PROVIDERS", "true")
        monkeypatch.setenv("THANOS_ALLOW_ANONYMOUS_ADMIN", "true")  # test-only local dev
        get_settings.cache_clear()

        with TestClient(create_app()) as client:
            save_resp = client.put(
                "/api/providers/nvidia_nim",
                json={
                    "enabled": True,
                    "base_url": f"http://127.0.0.1:{port}/v1",
                    "api_key": "dummy-temp-test-key-1234",
                },
            )
            assert save_resp.status_code == 200
            saved = save_resp.json()
            assert saved["configured"] is True
            assert "dummy-temp-test-key-1234" not in py_json.dumps(saved)
            assert saved["masked_key"].endswith("1234")

            seed_resp = client.post("/api/models/seed")
            assert seed_resp.status_code == 200
            assert "mock/orchestrator-test" in seed_resp.json()["created"]

            stream_resp = client.post(
                "/api/chat/stream",
                json={"prompt": "Analyze architectural planning strategies", "mode": "auto"},
            )
            assert stream_resp.status_code == 200
            events = [py_json.loads(line) for line in stream_resp.text.splitlines() if line.strip()]
            stages = [e["telemetry"]["stage"] for e in events]
            assert "analyzing" in stages
            assert "executing" in stages
            assert stages[-1] == "snap_success"
            complete_events = [e for e in events if e["type"] == "complete"]
            assert len(complete_events) == 1
            assert complete_events[0]["content"] == "Verified Gauntlet flow."
    finally:
        server.shutdown()
        server.server_close()
        get_settings.cache_clear()
