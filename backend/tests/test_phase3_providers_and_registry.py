"""Phase 3 tests: encryption, secret masking, provider adapters, connectivity, and Model Registry CRUD."""

from pathlib import Path

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.core.security import (
    KeyEncryptionService,
    SecretDecryptionError,
    SecretKeyNotConfiguredError,
)
from app.main import create_app


@pytest.fixture
def configured_client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("THANOS_DB_PATH", str(tmp_path / "phase3_test.db"))
    monkeypatch.setenv("THANOS_SECRET_KEY", "test-secret-key-at-least-32-chars!!")
    monkeypatch.setenv("NVIDIA_NIM_API_KEY", "")
    monkeypatch.setenv("OPENROUTER_API_KEY", "")
    monkeypatch.setenv("HUGGINGFACE_API_KEY", "")
    monkeypatch.setenv("THANOS_ALLOW_ANONYMOUS_ADMIN", "true")  # test-only local dev
    get_settings.cache_clear()

    app = create_app()
    with TestClient(app) as client:
        yield client
    get_settings.cache_clear()


def test_aes_gcm_encryption_roundtrip_and_strict_key_policy():
    missing_crypto = KeyEncryptionService("")
    assert missing_crypto.is_configured is False
    with pytest.raises(SecretKeyNotConfiguredError):
        missing_crypto.encrypt("nvapi-secret-key")

    short_crypto = KeyEncryptionService("short-key")
    assert short_crypto.is_configured is False
    with pytest.raises(SecretKeyNotConfiguredError):
        short_crypto.encrypt("nvapi-secret-key")

    crypto = KeyEncryptionService("strong-thanos-secret-key-2026-abc")
    assert crypto.is_configured is True
    token = crypto.encrypt("sk-or-v1-my-actual-key-123456")
    assert token.startswith("v1:")
    assert "sk-or-v1-my-actual-key-123456" not in token
    assert crypto.decrypt(token) == "sk-or-v1-my-actual-key-123456"

    # Tampered token must fail authentication
    tampered = token[:-4] + ("AAAA" if token[-4:] != "AAAA" else "BBBB")
    with pytest.raises(SecretDecryptionError):
        crypto.decrypt(tampered)

    # Wrong key must fail authentication
    wrong_crypto = KeyEncryptionService("different-secret-key-1234567890")
    with pytest.raises(SecretDecryptionError):
        wrong_crypto.decrypt(token)


def test_saving_provider_key_requires_secret_key(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setenv("THANOS_DB_PATH", str(tmp_path / "no_secret.db"))
    monkeypatch.setenv("THANOS_SECRET_KEY", "")
    monkeypatch.setenv("THANOS_ALLOW_ANONYMOUS_ADMIN", "true")  # test-only: reach secret check
    get_settings.cache_clear()

    app = create_app()
    with TestClient(app) as client:
        res = client.put(
            "/api/providers/openrouter",
            json={"api_key": "sk-or-v1-should-fail-without-secret"},
        )
        assert res.status_code == 400
        assert "THANOS_SECRET_KEY" in res.json()["detail"]

    get_settings.cache_clear()


@respx.mock
def test_provider_configuration_never_marks_connected_without_test_and_masks_secret(
    configured_client: TestClient,
):
    secret_key = "sk-or-v1-supersecret9876"
    save_res = configured_client.put(
        "/api/providers/openrouter",
        json={"api_key": secret_key, "enabled": True},
    )
    assert save_res.status_code == 200
    body = save_res.json()
    assert body["configured"] is True
    # Must be "configured", NEVER "connected" just because a key was saved
    assert body["status"] == "configured"
    assert secret_key not in str(body)
    assert body["masked_key"].startswith("sk-o")
    assert body["masked_key"].endswith("9876")
    assert body["key_source"] == "database"

    # Mock successful OpenRouter auth/key + models test
    respx.get("https://openrouter.ai/api/v1/auth/key").mock(
        return_value=httpx.Response(200, json={"data": {"label": "free-key"}})
    )
    respx.get("https://openrouter.ai/api/v1/models").mock(
        return_value=httpx.Response(
            200,
            json={
                "data": [
                    {
                        "id": "deepseek/deepseek-r1:free",
                        "name": "DeepSeek R1 (free)",
                        "context_length": 64000,
                        "architecture": {
                            "input_modalities": ["text"],
                            "output_modalities": ["text"],
                        },
                    }
                ]
            },
        )
    )

    test_res = configured_client.post("/api/providers/openrouter/test")
    assert test_res.status_code == 200
    test_body = test_res.json()
    assert test_body["status"] == "connected"
    assert test_body["discovered_models_count"] == 1
    assert test_body["sample_models"][0]["model_id"] == "deepseek/deepseek-r1:free"
    assert test_body["sample_models"][0]["context_window"] == 64000


@respx.mock
def test_provider_connectivity_handles_invalid_credentials_rate_limits_and_timeouts(
    configured_client: TestClient,
):
    configured_client.put(
        "/api/providers/nvidia_nim",
        json={"api_key": "nvapi-invalid-123456"},
    )
    configured_client.put(
        "/api/providers/huggingface",
        json={"api_key": "hf_ratelimit_123456"},
    )

    # 1. Invalid credentials (401)
    respx.get("https://integrate.api.nvidia.com/v1/models").mock(
        return_value=httpx.Response(401, json={"error": {"message": "Invalid API key"}})
    )
    nim_res = configured_client.post("/api/providers/nvidia_nim/test")
    assert nim_res.status_code == 200
    assert nim_res.json()["status"] == "invalid_credentials"

    # 2. Rate limited (429)
    respx.get("https://router.huggingface.co/v1/models").mock(
        return_value=httpx.Response(429, json={"error": "Rate limit exceeded"})
    )
    hf_rate = configured_client.post("/api/providers/huggingface/test")
    assert hf_rate.status_code == 200
    assert hf_rate.json()["status"] == "rate_limited"

    # 3. Timeout -> unavailable
    respx.get("https://router.huggingface.co/v1/models").mock(
        side_effect=httpx.ReadTimeout("timed out")
    )
    hf_timeout = configured_client.post("/api/providers/huggingface/test")
    assert hf_timeout.status_code == 200
    assert hf_timeout.json()["status"] == "unavailable"


def test_model_registry_crud_and_multi_stone_assignments(
    configured_client: TestClient,
):
    # Create a primary model supporting BOTH Mind and Power Stones
    create_1 = configured_client.post(
        "/api/models",
        json={
            "model_id": "deepseek/deepseek-r1:free",
            "display_name": "DeepSeek R1 Free",
            "provider": "openrouter",
            "capabilities": ["mind", "power"],
            "context_window": 64000,
            "role_type": "primary",
            "priority": 10,
            "is_enabled": True,
        },
    )
    assert create_1.status_code == 201
    m1 = create_1.json()
    assert m1["capabilities"] == ["mind", "power"]
    assert m1["role_type"] == "primary"
    assert m1["availability_status"] == "awaiting_key"

    # Create a standby model also supporting Power Stone
    create_2 = configured_client.post(
        "/api/models",
        json={
            "model_id": "Qwen/Qwen2.5-Coder-32B-Instruct",
            "display_name": "Qwen 2.5 Coder 32B",
            "provider": "huggingface",
            "capabilities": ["power"],
            "role_type": "standby",
            "priority": 20,
            "is_enabled": True,
        },
    )
    assert create_2.status_code == 201
    assert create_2.json()["context_window"] is None  # Never invented

    # Multiple models returned for Power Stone, ordered primary first then priority
    power_models = configured_client.get("/api/models", params={"stone_id": "power"})
    assert power_models.status_code == 200
    items = power_models.json()
    assert len(items) == 2
    assert items[0]["model_id"] == "deepseek/deepseek-r1:free"
    assert items[1]["model_id"] == "Qwen/Qwen2.5-Coder-32B-Instruct"

    # Update slash-containing model_id: add Soul Stone capability and disable
    patch_res = configured_client.patch(
        "/api/models/Qwen/Qwen2.5-Coder-32B-Instruct",
        json={"capabilities": ["power", "soul"], "is_enabled": False, "priority": 5},
    )
    assert patch_res.status_code == 200
    patched = patch_res.json()
    assert patched["capabilities"] == ["power", "soul"]
    assert patched["is_enabled"] is False
    assert patched["priority"] == 5

    # enabled_only filter excludes disabled model
    enabled_power = configured_client.get(
        "/api/models", params={"stone_id": "power", "enabled_only": True}
    )
    assert len(enabled_power.json()) == 1

    # Delete model
    del_res = configured_client.delete("/api/models/Qwen/Qwen2.5-Coder-32B-Instruct")
    assert del_res.status_code == 204
    missing_res = configured_client.get("/api/models/Qwen/Qwen2.5-Coder-32B-Instruct")
    assert missing_res.status_code == 404
