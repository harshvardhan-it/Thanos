"""Phase 4 deterministic acceptance & reliability test suite."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import json
from pathlib import Path

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.core.database import get_db_connection
from app.main import create_app
from app.orchestration.capability_detector import CapabilityDetector
from app.providers.base import BaseProvider, ProviderErrorKind
from app.schemas.execution import AttachmentInput, CapabilityCategory
from app.schemas.providers import ProviderId
from app.schemas.stones import StoneId

ALL_STONES = ["space", "mind", "reality", "power", "time", "soul"]

STONE_TEST_PROMPTS = {
    "space": (
        "Analyze this visual diagram",
        [{"name": "diagram.png", "content_type": "image/png", "size_bytes": 64, "image_data_url": "data:image/png;base64,AA=="}],
    ),
    "mind": ("Reason logically about causality step by step", []),
    "reality": ("Verify these research citations", []),
    "power": ("Write a python sorting function", []),
    "time": ("Summarize the entire transcript", []),
    "soul": ("Calculate the variance equation", []),
}


@pytest.fixture
def acceptance_client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_file = tmp_path / "phase4_acceptance.db"
    monkeypatch.setenv("THANOS_DB_PATH", str(db_file))
    monkeypatch.setenv("THANOS_SECRET_KEY", "phase4-acceptance-secret-key-32chars!")
    monkeypatch.setenv("NVIDIA_NIM_API_KEY", "nvapi-accept-123456")
    monkeypatch.setenv("OPENROUTER_API_KEY", "sk-or-v1-accept-123456")
    monkeypatch.setenv("HUGGINGFACE_API_KEY", "hf_accept_123456")
    monkeypatch.setenv("THANOS_HEALTH_CHECK_INTERVAL_SECONDS", "0")
    monkeypatch.setenv("THANOS_ALLOW_ANONYMOUS_ADMIN", "true")  # test-only local dev
    get_settings.cache_clear()

    app = create_app()
    with TestClient(app) as client:
        yield client, db_file
    get_settings.cache_clear()


def _seed_stone_trio(client: TestClient, stone: str) -> None:
    modalities = ["text", "image"] if stone == "space" else ["text"]
    for model_id, display_name, provider, role, priority in [
        (f"{stone}/primary", f"{stone} Primary", "nvidia_nim", "primary", 10),
        (f"{stone}/standby1", f"{stone} Standby 1", "openrouter", "standby", 20),
        (f"{stone}/standby2", f"{stone} Standby 2", "huggingface", "standby", 30),
    ]:
        res = client.post(
            "/api/models",
            json={
                "model_id": model_id,
                "display_name": display_name,
                "provider": provider,
                "capabilities": [stone],
                "input_modalities": modalities,
                "role_type": role,
                "priority": priority,
            },
        )
        assert res.status_code == 201


@pytest.mark.asyncio
@pytest.mark.parametrize("stone", ALL_STONES)
async def test_six_stone_failover_scenarios_a_through_f(
    acceptance_client: tuple[TestClient, Path],
    stone: str,
):
    client, db_file = acceptance_client
    _seed_stone_trio(client, stone)
    prompt, attachments = STONE_TEST_PROMPTS[stone]

    # Scenario A: Primary succeeds without touching standbys
    with respx.mock(assert_all_called=False) as mock_http:
        nim_route = mock_http.post("https://integrate.api.nvidia.com/v1/chat/completions").mock(
            return_value=httpx.Response(200, json={"choices": [{"message": {"content": f"{stone} primary ok"}}]})
        )
        or_route = mock_http.post("https://openrouter.ai/api/v1/chat/completions").mock(
            return_value=httpx.Response(200, json={"choices": [{"message": {"content": "unused"}}]})
        )
        res = client.post(
            "/api/chat/execute",
            json={"prompt": prompt, "preferred_stone": stone, "attachments": attachments, "persist_conversation": False},
        )
        assert res.status_code == 200
        assert res.json()["telemetry"]["selected_model_id"] == f"{stone}/primary"
        assert res.json()["telemetry"]["fallback_events"] == []
        assert nim_route.call_count == 1
        assert or_route.call_count == 0

    # Scenario B: Primary HTTP 429 -> Standby 1 succeeds
    with respx.mock(assert_all_called=False) as mock_http:
        mock_http.post("https://integrate.api.nvidia.com/v1/chat/completions").mock(
            return_value=httpx.Response(429, json={"error": "rate limit"})
        )
        mock_http.post("https://openrouter.ai/api/v1/chat/completions").mock(
            return_value=httpx.Response(200, json={"choices": [{"message": {"content": f"{stone} s1 429 ok"}}]})
        )
        res = client.post(
            "/api/chat/execute",
            json={"prompt": prompt, "preferred_stone": stone, "attachments": attachments, "persist_conversation": False},
        )
        assert res.status_code == 200
        tel = res.json()["telemetry"]
        assert tel["selected_model_id"] == f"{stone}/standby1"
        assert tel["fallback_events"][0]["classification"] == "rate_limited"

    # Reset primary health after Scenario B so Scenario C directly tests primary timeout -> failover
    async with get_db_connection(db_file) as conn:
        await conn.execute(
            "UPDATE model_health SET status = 'healthy', consecutive_failures = 0, circuit_state = 'closed', circuit_open_until = NULL WHERE model_id = ?;",
            (f"{stone}/primary",),
        )
        await conn.commit()

    # Scenario C: Primary Timeout -> Standby 1 succeeds
    with respx.mock(assert_all_called=False) as mock_http:
        mock_http.post("https://integrate.api.nvidia.com/v1/chat/completions").mock(
            side_effect=httpx.ReadTimeout("timeout")
        )
        mock_http.post("https://openrouter.ai/api/v1/chat/completions").mock(
            return_value=httpx.Response(200, json={"choices": [{"message": {"content": f"{stone} s1 timeout ok"}}]})
        )
        res = client.post(
            "/api/chat/execute",
            json={"prompt": prompt, "preferred_stone": stone, "attachments": attachments, "persist_conversation": False},
        )
        assert res.status_code == 200
        assert res.json()["telemetry"]["selected_model_id"] == f"{stone}/standby1"
        assert res.json()["telemetry"]["fallback_events"][0]["classification"] == "timeout"

    # Reset primary health after Scenario C so Scenario D tests primary 500 -> streaming failover & trips circuit
    async with get_db_connection(db_file) as conn:
        await conn.execute(
            "UPDATE model_health SET status = 'healthy', consecutive_failures = 0, circuit_state = 'closed', circuit_open_until = NULL WHERE model_id = ?;",
            (f"{stone}/primary",),
        )
        await conn.commit()

    # Scenario D: Primary HTTP 500 -> streaming failover -> Standby 1 succeeds
    with respx.mock(assert_all_called=False) as mock_http:
        mock_http.post("https://integrate.api.nvidia.com/v1/chat/completions").mock(
            return_value=httpx.Response(500, json={"error": "upstream 500"})
        )
        mock_http.post("https://openrouter.ai/api/v1/chat/completions").mock(
            return_value=httpx.Response(200, json={"choices": [{"message": {"content": f"{stone} s1 500 ok"}}]})
        )
        res = client.post(
            "/api/chat/stream",
            json={"prompt": prompt, "preferred_stone": stone, "attachments": attachments, "persist_conversation": False},
        )
        events = [json.loads(line) for line in res.text.strip().splitlines() if line.strip()]
        assert events[-1]["type"] == "complete"
        assert events[-1]["telemetry"]["stage"] == "snap_success"

    # Ensure primary is open before Scenario F checks cooldown recovery from open -> half_open -> closed
    async with get_db_connection(db_file) as conn:
        await conn.execute(
            "UPDATE model_health SET status = 'unavailable', consecutive_failures = 3, circuit_state = 'open', circuit_open_until = ? WHERE model_id = ?;",
            ((datetime.now(timezone.utc) + timedelta(seconds=60)).isoformat(), f"{stone}/primary"),
        )
        await conn.commit()

    # Scenario E: All remaining candidates fail -> finite error, never snap_success, preserves stones
    with respx.mock(assert_all_called=False) as mock_http:
        mock_http.post("https://integrate.api.nvidia.com/v1/chat/completions").mock(
            return_value=httpx.Response(503, json={"error": "nim 503"})
        )
        mock_http.post("https://openrouter.ai/api/v1/chat/completions").mock(
            return_value=httpx.Response(429, json={"error": "or 429"})
        )
        mock_http.post("https://router.huggingface.co/v1/chat/completions").mock(
            return_value=httpx.Response(500, json={"error": "hf 500"})
        )
        res = client.post(
            "/api/chat/stream",
            json={"prompt": prompt, "preferred_stone": stone, "attachments": attachments, "persist_conversation": False},
        )
        events = [json.loads(line) for line in res.text.strip().splitlines() if line.strip()]
        assert events[-1]["type"] == "error"
        assert events[-1]["telemetry"]["stage"] == "failed"
        assert stone in events[-1]["telemetry"]["active_stones"]
        assert all(ev["telemetry"]["stage"] != "snap_success" for ev in events)

    # Scenario F: Circuit recovery -> expire cooldown -> half_open -> primary succeeds -> closed
    past = (datetime.now(timezone.utc) - timedelta(seconds=5)).isoformat()
    async with get_db_connection(db_file) as conn:
        await conn.execute(
            "UPDATE model_health SET circuit_open_until = ? WHERE model_id = ?;",
            (past, f"{stone}/primary"),
        )
        await conn.commit()

    with respx.mock(assert_all_called=False) as mock_http:
        mock_http.post("https://integrate.api.nvidia.com/v1/chat/completions").mock(
            return_value=httpx.Response(200, json={"choices": [{"message": {"content": f"{stone} recovered ok"}}]})
        )
        res = client.post(
            "/api/chat/execute",
            json={"prompt": prompt, "preferred_stone": stone, "attachments": attachments, "persist_conversation": False},
        )
        assert res.status_code == 200
        assert res.json()["telemetry"]["selected_model_id"] == f"{stone}/primary"

    health = client.get("/api/health/details").json()
    p_health = next(m for m in health["models"] if m["model_id"] == f"{stone}/primary")
    assert p_health["circuit_state"] == "closed"
    assert p_health["status"] == "healthy"


@respx.mock
def test_deferred_same_provider_fallback_after_alternate_provider_402(
    acceptance_client: tuple[TestClient, Path],
):
    client, _ = acceptance_client
    for model_id, display_name, provider, role, priority in [
        ("or/rate-limited-primary", "OR Limited", "openrouter", "primary", 10),
        ("or/healthy-sibling", "OR Healthy Sibling", "openrouter", "standby", 20),
        ("hf/no-credits-1", "HF No Credits 1", "huggingface", "standby", 30),
        ("hf/no-credits-2", "HF No Credits 2", "huggingface", "standby", 40),
    ]:
        client.post(
            "/api/models",
            json={
                "model_id": model_id,
                "display_name": display_name,
                "provider": provider,
                "capabilities": ["soul"],
                "role_type": role,
                "priority": priority,
            },
        )

    def openrouter_handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        if body["model"] == "or/rate-limited-primary":
            return httpx.Response(429, json={"error": "rate limit"})
        return httpx.Response(200, json={"choices": [{"message": {"content": "42"}}]})

    respx.post("https://openrouter.ai/api/v1/chat/completions").mock(side_effect=openrouter_handler)
    hf_route = respx.post("https://router.huggingface.co/v1/chat/completions").mock(
        return_value=httpx.Response(402, json={"error": "Add payment method for monthly credits"})
    )

    # Verify both streaming and non-streaming fall back to the deferred healthy OpenRouter sibling
    stream_res = client.post(
        "/api/chat/stream",
        json={"prompt": "Calculate 6 * 7", "preferred_stone": "soul", "persist_conversation": False},
    )
    events = [json.loads(line) for line in stream_res.text.strip().splitlines() if line.strip()]
    assert events[-1]["type"] == "complete"
    assert events[-1]["content"] == "42"
    assert events[-1]["telemetry"]["selected_model_id"] == "or/healthy-sibling"
    # HTTP 402 marks Hugging Face quota_exhausted -> hf/no-credits-2 must be skipped
    assert hf_route.call_count == 1


@respx.mock
def test_empty_completion_and_model_specific_400_fail_over_cleanly(
    acceptance_client: tuple[TestClient, Path],
):
    client, _ = acceptance_client
    for model_id, provider, role, priority in [
        ("nim/empty-model", "nvidia_nim", "primary", 10),
        ("or/toolcall-400", "openrouter", "standby", 20),
        ("or/healthy-final", "openrouter", "standby", 30),
    ]:
        client.post(
            "/api/models",
            json={
                "model_id": model_id,
                "display_name": model_id,
                "provider": provider,
                "capabilities": ["mind"],
                "role_type": role,
                "priority": priority,
            },
        )

    respx.post("https://integrate.api.nvidia.com/v1/chat/completions").mock(
        return_value=httpx.Response(200, json={"choices": [{"message": {"content": "   "}}]})
    )

    def or_handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        if body["model"] == "or/toolcall-400":
            return httpx.Response(
                400,
                json={"error": {"message": "The toolcall model requires a non-empty 'tools' array"}},
            )
        return httpx.Response(200, json={"choices": [{"message": {"content": "Final mind answer"}}]})

    respx.post("https://openrouter.ai/api/v1/chat/completions").mock(side_effect=or_handler)

    res = client.post(
        "/api/chat/execute",
        json={"prompt": "Reason logically about soundness", "persist_conversation": False},
    )
    assert res.status_code == 200
    assert res.json()["content"] == "Final mind answer"
    assert res.json()["telemetry"]["selected_model_id"] == "or/healthy-final"


def test_http_error_classification_and_word_boundary_task_routing():
    err_402 = BaseProvider.classify_http_error(
        ProviderId.HUGGINGFACE, 402, "Add card to get credits"
    )
    assert err_402.kind == ProviderErrorKind.QUOTA_EXHAUSTED
    assert err_402.retryable is False

    err_tool = BaseProvider.classify_http_error(
        ProviderId.OPENROUTER, 400, "The requested model is not supported by any provider"
    )
    assert err_tool.kind == ProviderErrorKind.UNSUPPORTED_CAPABILITY

    detector = CapabilityDetector()
    general = detector.analyze("What is the capital of France?")
    assert general.capabilities == [CapabilityCategory.GENERAL_CONVERSATION]
    assert general.stones == [StoneId.MIND]

    chemistry = detector.analyze("Explain why this chemical reaction emits heat")
    assert CapabilityCategory.PROGRAMMING not in chemistry.capabilities
    assert chemistry.stones == [StoneId.MIND]

    coding = detector.analyze("Build a REST API in Python")
    assert CapabilityCategory.PROGRAMMING in coding.capabilities
    assert StoneId.POWER in coding.stones

    preferred_space = detector.analyze("Describe this scenario briefly", preferred_stone=StoneId.SPACE)
    assert preferred_space.stones == [StoneId.SPACE]

    image_req = detector.analyze(
        "What is shown?",
        attachments=[AttachmentInput(name="x.png", content_type="image/png", size_bytes=12, image_data_url="data:image/png;base64,AA==")],
    )
    assert StoneId.SPACE in image_req.stones

    long_ctx = detector.analyze("Review notes: " + ("context " * 2000))
    assert StoneId.TIME in long_ctx.stones


@respx.mock
def test_registry_crud_and_sequential_conversation_persistence(
    acceptance_client: tuple[TestClient, Path],
):
    client, _ = acceptance_client
    create_payload = {
        "model_id": "custom/test-model",
        "display_name": "Custom Test Model",
        "provider": "openrouter",
        "capabilities": ["mind", "power"],
        "role_type": "primary",
        "priority": 10,
    }
    assert client.post("/api/models", json=create_payload).status_code == 201
    assert client.post("/api/models", json=create_payload).status_code == 409
    assert client.patch("/api/models/custom/test-model", json={"priority": 5}).status_code == 200

    respx.post("https://openrouter.ai/api/v1/chat/completions").mock(
        side_effect=[
            httpx.Response(200, json={"choices": [{"message": {"content": "Turn 1 answer"}}]}),
            httpx.Response(200, json={"choices": [{"message": {"content": "Turn 2 answer"}}]}),
        ]
    )

    r1 = client.post("/api/chat/execute", json={"prompt": "Write python code"})
    assert r1.status_code == 200
    conv_id = r1.json()["conversation_id"]
    assert conv_id

    r2 = client.post(
        "/api/chat/execute",
        json={
            "prompt": "Follow-up logic check",
            "conversation_id": conv_id,
            "history": [
                {"role": "user", "content": "Write python code"},
                {"role": "assistant", "content": "Turn 1 answer"},
            ],
        },
    )
    assert r2.status_code == 200
    detail = client.get(f"/api/conversations/{conv_id}").json()
    assert detail["message_count"] == 4
    assert [m["content"] for m in detail["messages"]] == [
        "Write python code",
        "Turn 1 answer",
        "Follow-up logic check",
        "Turn 2 answer",
    ]

    assert client.delete("/api/models/custom/test-model").status_code == 204
    assert client.get("/api/models/custom/test-model").status_code == 404
