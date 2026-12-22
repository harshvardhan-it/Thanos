"""Phase 5 tests: real token streaming, partial recovery, conversations, health monitoring, concurrency, duplicates, and security."""

import asyncio
import json
from pathlib import Path

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.main import create_app
from app.orchestration.engine import DuplicateExecutionError, OrchestrationEngine
from app.orchestration.failover_manager import FailoverManager
from app.schemas.execution import ChatExecuteRequest


@pytest.fixture
def phase5_client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("THANOS_DB_PATH", str(tmp_path / "phase5_test.db"))
    monkeypatch.setenv("THANOS_SECRET_KEY", "phase5-secret-key-at-least-32-chars!!")
    monkeypatch.setenv("NVIDIA_NIM_API_KEY", "nvapi-phase5-key-123456")
    monkeypatch.setenv("OPENROUTER_API_KEY", "sk-or-v1-phase5-key-123456")
    monkeypatch.setenv("HUGGINGFACE_API_KEY", "")
    monkeypatch.setenv("THANOS_HEALTH_CHECK_INTERVAL_SECONDS", "0")
    monkeypatch.setenv("THANOS_RATE_LIMIT_PER_MINUTE", "60")
    monkeypatch.setenv("THANOS_ALLOW_ANONYMOUS_ADMIN", "true")  # test-only local dev
    get_settings.cache_clear()

    app = create_app()
    with TestClient(app) as client:
        yield client
    get_settings.cache_clear()


def _seed_models(client: TestClient) -> None:
    client.post(
        "/api/models",
        json={
            "model_id": "nim/llama-3.1-8b",
            "display_name": "NIM Llama 8B",
            "provider": "nvidia_nim",
            "capabilities": ["mind", "power"],
            "role_type": "primary",
            "priority": 10,
        },
    )
    client.post(
        "/api/models",
        json={
            "model_id": "openrouter/qwen-free",
            "display_name": "OpenRouter Qwen Free",
            "provider": "openrouter",
            "capabilities": ["mind", "power"],
            "role_type": "standby",
            "priority": 20,
        },
    )


@respx.mock
def test_real_incremental_token_streaming_and_conversation_persistence(
    phase5_client: TestClient,
):
    _seed_models(phase5_client)

    sse_body = (
        'data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n'
        'data: {"choices":[{"delta":{"content":" from"}}]}\n\n'
        'data: {"choices":[{"delta":{"content":" THANOS!"}}]}\n\n'
        "data: [DONE]\n\n"
    )
    respx.post("https://integrate.api.nvidia.com/v1/chat/completions").mock(
        return_value=httpx.Response(
            200,
            content=sse_body.encode("utf-8"),
            headers={"content-type": "text/event-stream"},
        )
    )

    res = phase5_client.post(
        "/api/chat/stream",
        json={"prompt": "Write a python greeting", "mode": "auto"},
    )
    assert res.status_code == 200
    events = [json.loads(line) for line in res.text.strip().splitlines() if line.strip()]

    chunk_events = [e for e in events if e["type"] == "chunk"]
    assert [e["chunk"] for e in chunk_events] == ["Hello", " from", " THANOS!"]

    complete = events[-1]
    assert complete["type"] == "complete"
    assert complete["content"] == "Hello from THANOS!"
    assert complete["telemetry"]["stage"] == "snap_success"
    conv_id = complete["telemetry"]["conversation_id"]
    assert conv_id

    # Verify SQLite persistence of conversation + ordered messages + execution metadata
    conv_res = phase5_client.get(f"/api/conversations/{conv_id}")
    assert conv_res.status_code == 200
    detail = conv_res.json()
    assert detail["message_count"] == 2
    assert detail["last_message_at"] is not None
    assert detail["messages"][0]["role"] == "user"
    assert detail["messages"][1]["role"] == "assistant"
    assert detail["messages"][1]["content"] == "Hello from THANOS!"
    assert detail["messages"][1]["actual_model"] == "nim/llama-3.1-8b"
    assert detail["messages"][1]["execution_id"] == complete["execution_id"]


@respx.mock
def test_partial_stream_interruption_preserves_partial_text_and_does_not_splice(
    phase5_client: TestClient,
):
    _seed_models(phase5_client)

    class BrokenMidStream(httpx.AsyncByteStream):
        async def __aiter__(self):
            yield b'data: {"choices":[{"delta":{"content":"Partial "}}]}\n\n'
            yield b'data: {"choices":[{"delta":{"content":"answer"}}]}\n\n'
            raise httpx.ReadError("connection dropped mid-stream")

    respx.post("https://integrate.api.nvidia.com/v1/chat/completions").mock(
        return_value=httpx.Response(200, stream=BrokenMidStream())
    )
    # Standby must NOT be invoked after partial chunks already reached user
    standby_route = respx.post("https://openrouter.ai/api/v1/chat/completions").mock(
        return_value=httpx.Response(200, json={"choices": [{"message": {"content": "Should not splice"}}]})
    )

    res = phase5_client.post(
        "/api/chat/stream",
        json={"prompt": "Explain Python async generators", "mode": "auto"},
    )
    events = [json.loads(line) for line in res.text.strip().splitlines() if line.strip()]
    assert [e["chunk"] for e in events if e["type"] == "chunk"] == ["Partial ", "answer"]
    err_ev = events[-1]
    assert err_ev["type"] == "error"
    assert err_ev["content"] == "Partial answer"
    assert err_ev["telemetry"]["stage"] == "failed"
    assert standby_route.call_count == 0


def test_conversation_crud_search_rename_and_cascade_delete(phase5_client: TestClient):
    c1 = phase5_client.post("/api/conversations", json={"title": "Alpha Python Thread"}).json()
    c2 = phase5_client.post("/api/conversations", json={"title": "Beta Math Analysis"}).json()

    list_all = phase5_client.get("/api/conversations").json()
    assert len(list_all) == 2

    search_res = phase5_client.get("/api/conversations", params={"q": "Alpha"}).json()
    assert len(search_res) == 1
    assert search_res[0]["id"] == c1["id"]

    renamed = phase5_client.patch(
        f"/api/conversations/{c1['id']}",
        json={"title": "Renamed Architecture Thread"},
    )
    assert renamed.status_code == 200
    assert renamed.json()["title"] == "Renamed Architecture Thread"

    del_res = phase5_client.delete(f"/api/conversations/{c2['id']}")
    assert del_res.status_code == 204
    missing = phase5_client.get(f"/api/conversations/{c2['id']}")
    assert missing.status_code == 404


@respx.mock
def test_health_monitoring_uses_metadata_only_and_reports_circuit_state(
    phase5_client: TestClient,
):
    _seed_models(phase5_client)

    respx.get("https://integrate.api.nvidia.com/v1/models").mock(
        return_value=httpx.Response(200, json={"data": [{"id": "nim/llama-3.1-8b"}]})
    )
    respx.get("https://openrouter.ai/api/v1/auth/key").mock(
        return_value=httpx.Response(429, json={"error": "Rate limited"})
    )
    chat_route = respx.post("https://integrate.api.nvidia.com/v1/chat/completions").mock(
        return_value=httpx.Response(200, json={})
    )

    check_res = phase5_client.post("/api/health/check")
    assert check_res.status_code == 200
    body = check_res.json()

    # Health check must NEVER call chat/completions inference endpoint
    assert chat_route.call_count == 0

    by_provider = {p["provider"]: p for p in body["providers"]}
    assert by_provider["nvidia_nim"]["status"] == "connected"
    assert by_provider["nvidia_nim"]["last_success_at"] is not None
    assert by_provider["openrouter"]["status"] == "rate_limited"
    assert by_provider["openrouter"]["rate_limited"] is True
    assert by_provider["openrouter"]["last_failure_at"] is not None
    assert len(body["models"]) == 2


@pytest.mark.asyncio
async def test_concurrent_execution_and_duplicate_request_guard(
    phase5_client: TestClient,
):
    _seed_models(phase5_client)

    class ConcurrentMockAdapter:
        async def stream_chat_completion(self, _cfg, req):
            await asyncio.sleep(0.05)
            yield f"Echo:{req.messages[-1].content}"

        async def chat_completion(self, _cfg, req):
            from app.providers.base import ChatCompletionResponse
            await asyncio.sleep(0.05)
            return ChatCompletionResponse(
                content=f"Echo:{req.messages[-1].content}",
                model_id=req.model_id,
                provider="nvidia_nim",  # type: ignore[arg-type]
                latency_ms=50.0,
            )

    engine = OrchestrationEngine(
        failover_manager=FailoverManager(
            adapter_resolver=lambda _p: ConcurrentMockAdapter(),  # type: ignore[arg-type]
        )
    )

    # 1. Duplicate client_request_id while in-flight raises DuplicateExecutionError
    async def run_first():
        out = []
        async for ev in engine.stream_events(
            ChatExecuteRequest(
                prompt="First request",
                client_request_id="dup-123",
                persist_conversation=False,
            )
        ):
            out.append(ev)
        return out

    async def run_duplicate():
        await asyncio.sleep(0.01)
        async for _ in engine.stream_events(
            ChatExecuteRequest(
                prompt="Duplicate request",
                client_request_id="dup-123",
                persist_conversation=False,
            )
        ):
            pass

    t1 = asyncio.create_task(run_first())
    with pytest.raises(DuplicateExecutionError):
        await run_duplicate()
    events = await t1
    assert events[-1].type == "complete"

    # 2. Distinct concurrent requests complete cleanly without mixing
    r1, r2 = await asyncio.gather(
        engine.execute(ChatExecuteRequest(prompt="Task One", persist_conversation=False)),
        engine.execute(ChatExecuteRequest(prompt="Task Two", persist_conversation=False)),
    )
    assert "Task One" in r1.content
    assert "Task Two" in r2.content


def test_security_request_size_limit_rate_limit_and_websocket_validation(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setenv("THANOS_DB_PATH", str(tmp_path / "sec.db"))
    monkeypatch.setenv("THANOS_SECRET_KEY", "phase5-security-test-key-32-chars!!")
    monkeypatch.setenv("THANOS_HEALTH_CHECK_INTERVAL_SECONDS", "0")
    monkeypatch.setenv("THANOS_MAX_REQUEST_BYTES", "512")
    monkeypatch.setenv("THANOS_RATE_LIMIT_PER_MINUTE", "2")
    get_settings.cache_clear()

    app = create_app()
    with TestClient(app) as client:
        # 1. Oversized request rejected with 413
        big_payload = {"prompt": "x" * 1000}
        res_413 = client.post("/api/chat/execute", json=big_payload)
        assert res_413.status_code == 413

        # 2. Rate limiting after 2 POSTs to /api/providers/openrouter/test -> 3rd gets 429
        assert client.post("/api/providers/openrouter/test").status_code == 200
        assert client.post("/api/providers/openrouter/test").status_code == 200
        res_429 = client.post("/api/providers/openrouter/test")
        assert res_429.status_code == 429

        # 3. WebSocket malformed JSON & invalid schema handled safely
        with client.websocket_connect("/api/ws/chat") as ws:
            ws.send_text("{not-valid-json")
            err1 = json.loads(ws.receive_text())
            assert err1["type"] == "error"

            ws.send_text(json.dumps({"mode": "invalid_mode"}))
            err2 = json.loads(ws.receive_text())
            assert err2["type"] == "error"

    get_settings.cache_clear()
