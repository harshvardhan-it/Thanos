"""Phase 4 tests: capability detection, routing, failover, circuit breaker, parallel execution, synthesis, cancellation, and Gauntlet stream."""

import asyncio
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
from typing import List

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.core.database import get_db_connection, init_database
from app.main import create_app
from app.orchestration.capability_detector import CapabilityDetector
from app.orchestration.circuit_breaker import CircuitBreakerManager
from app.orchestration.engine import OrchestrationEngine, get_active_executions
from app.orchestration.failover_manager import FailoverManager
from app.orchestration.synthesizer import ParallelModelOutput, ResponseSynthesizer
from app.orchestration.task_router import IncompatibleModelError, TaskRouter
from app.providers.base import ProviderErrorKind
from app.schemas.execution import AttachmentInput, ChatExecuteRequest
from app.schemas.providers import ProviderId
from app.schemas.stones import StoneId


@pytest.fixture
def phase4_client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("THANOS_DB_PATH", str(tmp_path / "phase4_test.db"))
    monkeypatch.setenv("THANOS_SECRET_KEY", "phase4-secret-key-at-least-32-chars!!")
    monkeypatch.setenv("NVIDIA_NIM_API_KEY", "nvapi-test-key-123456")
    monkeypatch.setenv("OPENROUTER_API_KEY", "sk-or-v1-test-key-123456")
    monkeypatch.setenv("HUGGINGFACE_API_KEY", "hf_test_key_123456")
    monkeypatch.setenv("THANOS_ALLOW_ANONYMOUS_ADMIN", "true")  # test-only local dev
    get_settings.cache_clear()

    app = create_app()
    with TestClient(app) as client:
        yield client
    get_settings.cache_clear()


def _register_sample_models(client: TestClient) -> None:
    models = [
        {
            "model_id": "nim/llama-3.1-70b",
            "display_name": "NIM Llama 70B",
            "provider": "nvidia_nim",
            "capabilities": ["mind", "power"],
            "input_modalities": ["text"],
            "role_type": "primary",
            "priority": 10,
        },
        {
            "model_id": "openrouter/deepseek-r1:free",
            "display_name": "DeepSeek R1 Free",
            "provider": "openrouter",
            "capabilities": ["mind", "power", "soul"],
            "input_modalities": ["text"],
            "role_type": "standby",
            "priority": 20,
        },
        {
            "model_id": "hf/qwen-vl-7b",
            "display_name": "Qwen VL Vision",
            "provider": "huggingface",
            "capabilities": ["space", "mind"],
            "input_modalities": ["text", "image"],
            "role_type": "primary",
            "priority": 10,
        },
    ]
    for m in models:
        res = client.post("/api/models", json=m)
        assert res.status_code == 201


def test_1_and_2_capability_detector_single_and_multi_stone():
    detector = CapabilityDetector()

    # Single capability: coding -> Power Stone
    code_res = detector.analyze("Write a Python function to reverse a linked list")
    assert StoneId.POWER in code_res.stones
    assert code_res.should_parallelize is False

    # Multi-Stone: image + math + comparison -> Space + Soul + parallel trigger
    multi_res = detector.analyze(
        "Compare the statistical distribution in this screenshot and calculate the variance",
        attachments=[
            AttachmentInput(
                name="chart.png",
                content_type="image/png",
                size_bytes=1024,
                image_data_url="data:image/png;base64,AAAA",
            )
        ],
    )
    assert StoneId.SPACE in multi_res.stones
    assert StoneId.SOUL in multi_res.stones
    assert "image" in multi_res.required_modalities
    assert multi_res.should_parallelize is True


@pytest.mark.asyncio
async def test_3_and_4_manual_routing_and_unsupported_model_rejection(phase4_client: TestClient):
    _register_sample_models(phase4_client)
    detector = CapabilityDetector()
    router = TaskRouter()

    # Valid manual selection: Qwen VL for Space Stone image prompt
    vision_analysis = detector.analyze(
        "Describe this image",
        attachments=[
            AttachmentInput(
                name="photo.png",
                content_type="image/png",
                size_bytes=512,
                image_data_url="data:image/png;base64,BBBB",
            )
        ],
    )
    plan = await router.route(
        vision_analysis, mode="manual", selected_model_id="hf/qwen-vl-7b"
    )
    assert plan.candidates[0].model.model_id == "hf/qwen-vl-7b"

    # Unsupported model rejection: text-only NIM Llama for image prompt
    with pytest.raises(IncompatibleModelError):
        await router.route(
            vision_analysis, mode="manual", selected_model_id="nim/llama-3.1-70b"
        )


@respx.mock
def test_5_primary_model_success_and_observability_log(phase4_client: TestClient):
    _register_sample_models(phase4_client)

    respx.post("https://integrate.api.nvidia.com/v1/chat/completions").mock(
        return_value=httpx.Response(
            200,
            json={
                "model": "nim/llama-3.1-70b",
                "choices": [{"message": {"content": "def add(a, b): return a + b"}}],
            },
        )
    )

    res = phase4_client.post(
        "/api/chat/execute",
        json={"prompt": "Write a Python add function", "mode": "auto"},
    )
    assert res.status_code == 200
    body = res.json()
    assert "def add" in body["content"]
    assert body["telemetry"]["stage"] == "snap_success"
    assert body["telemetry"]["selected_model_id"] == "nim/llama-3.1-70b"
    assert body["telemetry"]["fallback_events"] == []

    # The public execution-log endpoint is intentionally disabled; logs remain
    # internal server-side diagnostics only.
    logs_res = phase4_client.get("/api/executions")
    assert logs_res.status_code == 404


@respx.mock
def test_6_and_7_primary_rate_limit_failover_to_standby_success(phase4_client: TestClient):
    _register_sample_models(phase4_client)

    # Primary NIM hits 429 rate limit; Standby OpenRouter succeeds
    respx.post("https://integrate.api.nvidia.com/v1/chat/completions").mock(
        return_value=httpx.Response(429, json={"error": "Rate limit exceeded"})
    )
    respx.post("https://openrouter.ai/api/v1/chat/completions").mock(
        return_value=httpx.Response(
            200,
            json={
                "model": "openrouter/deepseek-r1:free",
                "choices": [{"message": {"content": "Standby solution verified."}}],
            },
        )
    )

    res = phase4_client.post(
        "/api/chat/execute",
        json={"prompt": "Write a Python sort helper", "mode": "auto"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["content"] == "Standby solution verified."
    assert body["telemetry"]["selected_model_id"] == "openrouter/deepseek-r1:free"
    assert len(body["telemetry"]["fallback_events"]) == 1
    assert body["telemetry"]["fallback_events"][0]["classification"] == "rate_limited"


@respx.mock
def test_8_invalid_credentials_skips_same_provider_standby_and_falls_back(
    phase4_client: TestClient,
):
    _register_sample_models(phase4_client)
    # Add a second NVIDIA NIM standby model to ensure 401 skips it instead of retrying same bad key
    phase4_client.post(
        "/api/models",
        json={
            "model_id": "nim/mistral-7b",
            "display_name": "NIM Mistral 7B",
            "provider": "nvidia_nim",
            "capabilities": ["power"],
            "role_type": "standby",
            "priority": 15,
        },
    )

    nim_route = respx.post("https://integrate.api.nvidia.com/v1/chat/completions").mock(
        return_value=httpx.Response(401, json={"error": {"message": "Invalid key"}})
    )
    respx.post("https://openrouter.ai/api/v1/chat/completions").mock(
        return_value=httpx.Response(
            200,
            json={
                "model": "openrouter/deepseek-r1:free",
                "choices": [{"message": {"content": "Recovered on OpenRouter"}}],
            },
        )
    )

    res = phase4_client.post(
        "/api/chat/execute",
        json={"prompt": "Debug this Python loop", "mode": "auto"},
    )
    assert res.status_code == 200
    assert res.json()["content"] == "Recovered on OpenRouter"
    # NIM should only have been called ONCE (for primary), skipping nim/mistral-7b on 401
    assert nim_route.call_count == 1


@pytest.mark.asyncio
async def test_9_circuit_breaker_open_half_open_and_recovery(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setenv("THANOS_DB_PATH", str(tmp_path / "cb.db"))
    get_settings.cache_clear()
    await init_database()

    cb = CircuitBreakerManager(failure_threshold=2, cooldown_seconds=30)
    assert await cb.is_model_available("m1") is True

    state1 = await cb.record_failure("m1", ProviderId.NVIDIA_NIM, ProviderErrorKind.TIMEOUT, "timeout 1")
    assert state1 == "closed"
    assert await cb.is_model_available("m1") is True

    state2 = await cb.record_failure("m1", ProviderId.NVIDIA_NIM, ProviderErrorKind.TIMEOUT, "timeout 2")
    assert state2 == "open"
    assert await cb.is_model_available("m1") is False

    # Simulate cooldown expiry in DB -> transitions to half_open
    past = (datetime.now(timezone.utc) - timedelta(seconds=5)).isoformat()
    async with get_db_connection() as conn:
        await conn.execute(
            "UPDATE model_health SET circuit_open_until = ? WHERE model_id = ?;",
            (past, "m1"),
        )
        await conn.commit()

    assert await cb.is_model_available("m1") is True
    await cb.record_success("m1", ProviderId.NVIDIA_NIM, 110.0)
    assert await cb.is_model_available("m1") is True
    get_settings.cache_clear()


@respx.mock
def test_10_and_12_parallel_execution_and_response_synthesis(phase4_client: TestClient):
    _register_sample_models(phase4_client)

    respx.post("https://integrate.api.nvidia.com/v1/chat/completions").mock(
        side_effect=[
            httpx.Response(
                200,
                json={"choices": [{"message": {"content": "Perspective A: FastAPI is async."}}]},
            ),
            httpx.Response(
                200,
                json={"choices": [{"message": {"content": "Synthesized: Both approaches work."}}]},
            ),
        ]
    )
    respx.post("https://openrouter.ai/api/v1/chat/completions").mock(
        return_value=httpx.Response(
            200,
            json={"choices": [{"message": {"content": "Perspective B: Django has batteries."}}]},
        )
    )
    respx.post("https://router.huggingface.co/v1/chat/completions").mock(
        return_value=httpx.Response(
            200,
            json={"choices": [{"message": {"content": "Perspective C: Both scale well."}}]},
        )
    )

    res = phase4_client.post(
        "/api/chat/execute",
        json={
            "prompt": "Compare FastAPI vs Django pros and cons for building a Python API",
            "mode": "auto",
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert "Synthesized:" in body["content"]
    assert body["telemetry"]["synthesis_status"] == "synthesized"
    assert len(body["telemetry"]["parallel_models"]) >= 2


@respx.mock
def test_11_partial_model_failure_in_parallel_execution(phase4_client: TestClient):
    _register_sample_models(phase4_client)

    respx.post("https://integrate.api.nvidia.com/v1/chat/completions").mock(
        return_value=httpx.Response(503, json={"error": "Service overloaded"})
    )
    respx.post("https://router.huggingface.co/v1/chat/completions").mock(
        return_value=httpx.Response(503, json={"error": "HF model loading"})
    )
    respx.post("https://openrouter.ai/api/v1/chat/completions").mock(
        return_value=httpx.Response(
            200,
            json={"choices": [{"message": {"content": "Valid response from OpenRouter"}}]},
        )
    )

    res = phase4_client.post(
        "/api/chat/execute",
        json={
            "prompt": "Compare tradeoffs between REST and GraphQL in Python",
            "mode": "auto",
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert "Valid response from OpenRouter" in body["content"]
    assert body["telemetry"]["synthesis_status"] == "partial_fallback"


@pytest.mark.asyncio
async def test_12b_synthesizer_fallback_when_synthesis_llm_fails(
    phase4_client: TestClient,
):
    _register_sample_models(phase4_client)
    router = TaskRouter()
    detector = CapabilityDetector()
    plan = await router.route(detector.analyze("Compare Python and Go"))

    class BrokenSynthAdapter:
        async def chat_completion(self, *_args, **_kwargs):
            raise RuntimeError("synthesis offline")

    from app.providers.base import ChatCompletionResponse

    outputs = [
        ParallelModelOutput(
            candidate=plan.candidates[0],
            response=ChatCompletionResponse(
                content="Primary perspective content",
                model_id=plan.candidates[0].model.model_id,
                provider=plan.candidates[0].model.provider,
                latency_ms=50.0,
            ),
        ),
        ParallelModelOutput(
            candidate=plan.candidates[1],
            response=ChatCompletionResponse(
                content="Secondary perspective content",
                model_id=plan.candidates[1].model.model_id,
                provider=plan.candidates[1].model.provider,
                latency_ms=60.0,
            ),
        ),
    ]
    synthesizer = ResponseSynthesizer(adapter_resolver=lambda _p: BrokenSynthAdapter())  # type: ignore[arg-type]
    result = await synthesizer.synthesize("Compare Python and Go", outputs)
    assert result.synthesis_status == "fallback_best_response"
    assert "Primary perspective content" in result.content


@pytest.mark.asyncio
async def test_13_execution_cancellation(phase4_client: TestClient):
    _register_sample_models(phase4_client)

    class SlowAdapter:
        async def chat_completion(self, *_args, **_kwargs):
            await asyncio.sleep(5)

        async def stream_chat_completion(self, *_args, **_kwargs):
            await asyncio.sleep(5)
            yield "never"

    engine = OrchestrationEngine(
        failover_manager=FailoverManager(
            adapter_resolver=lambda _p: SlowAdapter(),  # type: ignore[arg-type]
            per_model_timeout_seconds=10.0,
        )
    )
    exec_id = "exec-cancel-test"
    events: List[str] = []

    async def consume():
        async for ev in engine.stream_events(
            ChatExecuteRequest(prompt="Write a python script"),
            execution_id=exec_id,
        ):
            events.append(ev.type)

    task = asyncio.create_task(consume())
    await asyncio.sleep(0.08)
    assert get_active_executions().cancel(exec_id) is True
    await task
    assert "cancelled" in events
    assert "complete" not in events


@respx.mock
def test_14_gauntlet_stream_state_transitions_success_and_failure(
    phase4_client: TestClient,
):
    _register_sample_models(phase4_client)

    # A) Primary fails 500 -> failover -> Standby succeeds -> snap_success
    respx.post("https://integrate.api.nvidia.com/v1/chat/completions").mock(
        return_value=httpx.Response(500, json={"error": "Internal error"})
    )
    respx.post("https://openrouter.ai/api/v1/chat/completions").mock(
        return_value=httpx.Response(
            200,
            json={"choices": [{"message": {"content": "Streamed answer"}}]},
        )
    )

    stream_res = phase4_client.post(
        "/api/chat/stream",
        json={"prompt": "Write a python class", "mode": "auto"},
    )
    assert stream_res.status_code == 200
    events = [
        json.loads(line)
        for line in stream_res.text.strip().splitlines()
        if line.strip()
    ]
    stages = [e["telemetry"]["stage"] for e in events]
    assert stages[0] == "analyzing"
    assert "channeling" in stages
    assert "executing" in stages
    assert "failover" in stages
    assert stages[-1] == "snap_success"
    assert events[-1]["content"] == "Streamed answer"

    # B) All models fail -> permanent failed state, NEVER snap_success
    respx.post("https://openrouter.ai/api/v1/chat/completions").mock(
        return_value=httpx.Response(503, json={"error": "Down"})
    )
    fail_res = phase4_client.post(
        "/api/chat/stream",
        json={"prompt": "Write a python decorator", "mode": "auto"},
    )
    fail_events = [
        json.loads(line)
        for line in fail_res.text.strip().splitlines()
        if line.strip()
    ]
    fail_stages = [e["telemetry"]["stage"] for e in fail_events]
    assert "snap_success" not in fail_stages
    assert fail_stages[-1] == "failed"
