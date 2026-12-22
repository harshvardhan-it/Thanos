"""Phase 5 hardening tests: SSRF/DNS rebinding/redirects, JWT auth, chunked limits, regenerate integrity, and half-open ranking."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import socket
import time

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from app.core.auth import create_access_token
from app.core.config import get_settings
from app.core.database import get_db_connection
from app.core.security import ProviderUrlValidationError, validate_provider_base_url
from app.main import create_app
from app.orchestration.capability_detector import CapabilityDetector
from app.orchestration.circuit_breaker import CircuitBreakerManager
from app.orchestration.task_router import TaskRouter
from app.providers.base import BaseProvider, ProviderErrorKind
from app.registry.seeder import _select_catalog_candidates
from app.schemas.providers import ConnectivityStatus, DiscoveredModel, ProviderId


@pytest.fixture
def hardening_client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_file = tmp_path / "phase5_hardening.db"
    monkeypatch.setenv("THANOS_DB_PATH", str(db_file))
    monkeypatch.setenv("THANOS_SECRET_KEY", "phase5-hardening-secret-key-32-chars!")
    monkeypatch.setenv("NVIDIA_NIM_API_KEY", "nvapi-hardening-123456")
    monkeypatch.setenv("OPENROUTER_API_KEY", "sk-or-v1-hardening-123456")
    monkeypatch.setenv("HUGGINGFACE_API_KEY", "hf_hardening_123456")
    monkeypatch.setenv("THANOS_HEALTH_CHECK_INTERVAL_SECONDS", "0")
    monkeypatch.setenv("THANOS_ALLOW_ANONYMOUS_ADMIN", "true")  # test-only local dev
    get_settings.cache_clear()

    app = create_app()
    with TestClient(app) as client:
        yield client, db_file
    get_settings.cache_clear()


@pytest.mark.parametrize(
    "bad_url",
    [
        "http://169.254.169.254/latest/meta-data",
        "https://169.254.169.254/v1",
        "http://127.0.0.1:8000/v1",
        "http://localhost:9000/v1",
        "https://10.0.0.5/v1",
        "https://172.16.0.1/v1",
        "https://192.168.1.10/v1",
        "https://[::1]/v1",
        "https://attacker.example.com/v1",
        "http://openrouter.ai/api/v1",
        "ftp://openrouter.ai/api/v1",
        "https://user:pass@openrouter.ai/api/v1",
        "https://openrouter.ai/api/v1?redirect=evil",
    ],
)
def test_ssrf_blocks_untrusted_private_metadata_and_malformed_urls(
    hardening_client: tuple[TestClient, Path],
    bad_url: str,
) -> None:
    client, _ = hardening_client
    res = client.put(
        "/api/providers/openrouter",
        json={"base_url": bad_url},
    )
    assert res.status_code == 400


def test_dns_rebinding_blocked(monkeypatch: pytest.MonkeyPatch) -> None:
    def fake_getaddrinfo(*_args, **_kwargs):
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("169.254.169.254", 443))]

    monkeypatch.setattr(socket, "getaddrinfo", fake_getaddrinfo)
    with pytest.raises(ProviderUrlValidationError, match="non-public network"):
        validate_provider_base_url(
            "https://openrouter.ai/api/v1",
            ProviderId.OPENROUTER.value,
            allow_local_mock=False,
            check_dns=True,
        )


@respx.mock
def test_http_redirects_are_blocked_and_never_forward_api_keys(
    hardening_client: tuple[TestClient, Path],
) -> None:
    client, _ = hardening_client
    client.post(
        "/api/models",
        json={
            "model_id": "or/test-model",
            "display_name": "OR Test",
            "provider": "openrouter",
            "capabilities": ["mind"],
            "role_type": "primary",
            "priority": 10,
        },
    )

    redirect_route = respx.post("https://openrouter.ai/api/v1/chat/completions").mock(
        return_value=httpx.Response(
            302,
            headers={"Location": "http://169.254.169.254/latest/meta-data"},
        )
    )
    evil_target = respx.post("http://169.254.169.254/latest/meta-data").mock(
        return_value=httpx.Response(200, text="should never be reached")
    )

    res = client.post(
        "/api/chat/stream",
        json={"prompt": "Reason logically", "persist_conversation": False},
    )
    events = [json.loads(line) for line in res.text.strip().splitlines() if line.strip()]
    assert events[-1]["type"] == "error"
    assert "redirect" in (events[-1].get("error") or "").lower()
    assert redirect_route.call_count == 1
    assert evil_target.call_count == 0


def test_production_jwt_auth_and_scope_enforcement(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    secret = "prod-jwt-secret-key-at-least-32-chars!"
    monkeypatch.setenv("THANOS_ENV", "production")
    monkeypatch.setenv("THANOS_DB_PATH", str(tmp_path / "prod_auth.db"))
    monkeypatch.setenv("THANOS_SECRET_KEY", secret)
    monkeypatch.setenv("THANOS_HEALTH_CHECK_INTERVAL_SECONDS", "0")
    get_settings.cache_clear()

    app = create_app()
    with TestClient(app) as client:
        # Public endpoints remain reachable
        assert client.get("/api/health").status_code == 200
        assert client.get("/api/stones").status_code == 200

        # Sensitive routes reject missing auth
        assert client.get("/api/providers").status_code == 401
        assert client.get("/api/conversations").status_code == 401
        assert client.post("/api/chat/execute", json={"prompt": "hi"}).status_code == 401

        # Reject malformed, tampered, alg=none, and expired tokens
        assert client.get("/api/providers", headers={"Authorization": "Bearer not-a-jwt"}).status_code == 401
        alg_none = "eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0.eyJzdWIiOiJhdHRhY2tlciIsImV4cCI6OTk5OTk5OTk5OX0.sig"
        assert client.get("/api/providers", headers={"Authorization": f"Bearer {alg_none}"}).status_code == 401

        valid_read_only = create_access_token(sub="user-1", secret=secret, scopes=["orchestrate"], expires_seconds=300)
        assert client.get("/api/providers", headers={"Authorization": f"Bearer {valid_read_only}"}).status_code == 200
        # Read-only scope must receive 403 on admin mutation route
        assert (
            client.put(
                "/api/providers/openrouter",
                headers={"Authorization": f"Bearer {valid_read_only}"},
                json={"enabled": True},
            ).status_code
            == 403
        )

        # Tampered signature rejected
        parts = valid_read_only.split(".")
        tampered = f"{parts[0]}.{parts[1]}.{'A' * len(parts[2])}"
        assert client.get("/api/providers", headers={"Authorization": f"Bearer {tampered}"}).status_code == 401

        # Expired token rejected
        expired_tok = create_access_token(sub="user-1", secret=secret, scopes=["admin"], expires_seconds=1)
        time.sleep(1.1)
        assert client.get("/api/providers", headers={"Authorization": f"Bearer {expired_tok}"}).status_code == 401

        # Valid admin token succeeds & masks secret
        admin_tok = create_access_token(sub="admin-1", secret=secret, scopes=["orchestrate", "admin"], expires_seconds=300)
        put_res = client.put(
            "/api/providers/openrouter",
            headers={"Authorization": f"Bearer {admin_tok}"},
            json={"api_key": "sk-or-v1-super-secret-value-9999"},
        )
        assert put_res.status_code == 200
        assert "super-secret-value" not in json.dumps(put_res.json())

        # Local mock URLs are ALWAYS forbidden in production
        local_ssrf = client.put(
            "/api/providers/openrouter",
            headers={"Authorization": f"Bearer {admin_tok}"},
            json={"base_url": "http://127.0.0.1:8080/v1"},
        )
        assert local_ssrf.status_code == 400

        # WebSocket rejects unauthenticated connections cleanly
        from starlette.websockets import WebSocketDisconnect
        with pytest.raises(WebSocketDisconnect):
            with client.websocket_connect("/api/ws/chat"):
                pass

    get_settings.cache_clear()


def test_chunked_body_size_limit_content_type_and_error_sanitization(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("THANOS_DB_PATH", str(tmp_path / "mw.db"))
    monkeypatch.setenv("THANOS_SECRET_KEY", "phase5-mw-secret-key-at-least-32-chars!")
    monkeypatch.setenv("THANOS_MAX_REQUEST_BYTES", "256")
    monkeypatch.setenv("THANOS_HEALTH_CHECK_INTERVAL_SECONDS", "0")
    get_settings.cache_clear()

    app = create_app()
    with TestClient(app) as client:
        # Chunked transfer encoding without Content-Length must still be capped at 413
        def oversized_chunks():
            yield b'{"prompt":"'
            yield b"a" * 300
            yield b'"}'

        chunk_res = client.post(
            "/api/conversations",
            content=oversized_chunks(),
            headers={"Content-Type": "application/json"},
        )
        assert chunk_res.status_code == 413

        # Unsupported Content-Type rejected with 415
        bad_ctype = client.post(
            "/api/conversations",
            content=b"title=hello",
            headers={"Content-Type": "application/x-www-form-urlencoded"},
        )
        assert bad_ctype.status_code == 415

        # Negative Content-Length rejected with 400
        bad_len = client.post(
            "/api/conversations",
            content=b"{}",
            headers={"Content-Type": "application/json", "Content-Length": "-5"},
        )
        assert bad_len.status_code == 400

    sanitized = BaseProvider.sanitize_error_detail(
        '{"error":{"message":"Function not found for account \'acct_secret_999\' Bearer sk-or-v1-abc123456789"},"user_id":"user_private_123"}'
    )
    assert "acct_secret_999" not in sanitized
    assert "sk-or-v1-abc123456789" not in sanitized
    assert "user_private_123" not in sanitized
    get_settings.cache_clear()


@respx.mock
def test_regenerate_reuses_user_turn_across_repeated_regenerations(
    hardening_client: tuple[TestClient, Path],
) -> None:
    client, _ = hardening_client
    client.post(
        "/api/models",
        json={
            "model_id": "or/mind-primary",
            "display_name": "Mind Primary",
            "provider": "openrouter",
            "capabilities": ["mind"],
            "role_type": "primary",
            "priority": 10,
        },
    )

    respx.post("https://openrouter.ai/api/v1/chat/completions").mock(
        side_effect=[
            httpx.Response(200, json={"choices": [{"message": {"content": "Answer v1"}}]}),
            httpx.Response(200, json={"choices": [{"message": {"content": "Answer v2"}}]}),
            httpx.Response(200, json={"choices": [{"message": {"content": "Answer v3"}}]}),
        ]
    )

    # 1. Initial prompt
    s1 = client.post("/api/chat/stream", json={"prompt": "Explain deductive logic", "mode": "auto"})
    ev1 = [json.loads(line) for line in s1.text.strip().splitlines() if line.strip()][-1]
    assert ev1["type"] == "complete"
    conv_id = ev1["telemetry"]["conversation_id"]
    exec1_id = ev1["execution_id"]

    # 2. First regenerate using frontend-style assistant-<exec_id> identifier
    s2 = client.post(
        "/api/chat/stream",
        json={
            "prompt": "Explain deductive logic",
            "mode": "auto",
            "conversation_id": conv_id,
            "replace_assistant_message_id": f"assistant-{exec1_id}",
            "history": [],
        },
    )
    ev2 = [json.loads(line) for line in s2.text.strip().splitlines() if line.strip()][-1]
    assert ev2["content"] == "Answer v2"
    exec2_id = ev2["execution_id"]

    detail_after_r1 = client.get(f"/api/conversations/{conv_id}").json()
    assert detail_after_r1["message_count"] == 2
    assert [m["content"] for m in detail_after_r1["messages"]] == [
        "Explain deductive logic",
        "Answer v2",
    ]

    # 3. Second regenerate using newly updated execution ID (pre-reload behavior)
    s3 = client.post(
        "/api/chat/stream",
        json={
            "prompt": "Explain deductive logic",
            "mode": "auto",
            "conversation_id": conv_id,
            "replace_assistant_message_id": f"assistant-{exec2_id}",
            "history": [],
        },
    )
    ev3 = [json.loads(line) for line in s3.text.strip().splitlines() if line.strip()][-1]
    assert ev3["content"] == "Answer v3"

    detail_after_r2 = client.get(f"/api/conversations/{conv_id}").json()
    assert detail_after_r2["message_count"] == 2
    assert [m["role"] for m in detail_after_r2["messages"]] == ["user", "assistant"]
    assert [m["content"] for m in detail_after_r2["messages"]] == [
        "Explain deductive logic",
        "Answer v3",
    ]


@pytest.mark.asyncio
async def test_half_open_model_demoted_behind_healthy_models_and_recovers_on_success(
    hardening_client: tuple[TestClient, Path],
) -> None:
    client, db_file = hardening_client
    client.post(
        "/api/models",
        json={
            "model_id": "nim/flaky-primary",
            "display_name": "Flaky Primary",
            "provider": "nvidia_nim",
            "capabilities": ["mind"],
            "role_type": "primary",
            "priority": 10,
        },
    )
    client.post(
        "/api/models",
        json={
            "model_id": "or/healthy-standby",
            "display_name": "Healthy Standby",
            "provider": "openrouter",
            "capabilities": ["mind"],
            "role_type": "standby",
            "priority": 20,
        },
    )

    cb = CircuitBreakerManager(failure_threshold=2, cooldown_seconds=30)
    await cb.record_failure("nim/flaky-primary", ProviderId.NVIDIA_NIM, ProviderErrorKind.TIMEOUT, "timeout 1")
    state = await cb.record_failure("nim/flaky-primary", ProviderId.NVIDIA_NIM, ProviderErrorKind.TIMEOUT, "timeout 2")
    assert state == "open"

    # Expire cooldown so circuit enters half_open
    past = (datetime.now(timezone.utc) - timedelta(seconds=5)).isoformat()
    async with get_db_connection(db_file) as conn:
        await conn.execute(
            "UPDATE model_health SET circuit_open_until = ? WHERE model_id = ?;",
            (past, "nim/flaky-primary"),
        )
        await conn.commit()

    router = TaskRouter(circuit_breaker=cb)
    analysis = CapabilityDetector().analyze("Reason logically about inference")
    plan = await router.route(analysis, mode="auto")
    # Healthy standby must outrank half-open primary even though primary has priority=10
    assert [c.model.model_id for c in plan.candidates] == [
        "or/healthy-standby",
        "nim/flaky-primary",
    ]

    # Single failed probe keeps circuit open cleanly, never disables permanently; subsequent success restores primary rank
    await cb.record_failure("nim/flaky-primary", ProviderId.NVIDIA_NIM, ProviderErrorKind.TIMEOUT, "probe failed")
    async with get_db_connection(db_file) as conn:
        await conn.execute(
            "UPDATE model_health SET circuit_open_until = ? WHERE model_id = ?;",
            (past, "nim/flaky-primary"),
        )
        await conn.commit()
    assert await cb.is_model_available("nim/flaky-primary") is True

    await cb.record_success("nim/flaky-primary", ProviderId.NVIDIA_NIM, 180.0)
    plan_recovered = await router.route(analysis, mode="auto")
    assert plan_recovered.candidates[0].model.model_id == "nim/flaky-primary"


def test_seeder_skips_non_chat_models_and_health_monitor_reflects_model_failures(
    hardening_client: tuple[TestClient, Path],
) -> None:
    client, db_file = hardening_client
    candidates = _select_catalog_candidates(
        ProviderId.NVIDIA_NIM,
        [
            DiscoveredModel(model_id="bigcode/starcoder2-15b", display_name="Starcoder", provider=ProviderId.NVIDIA_NIM),
            DiscoveredModel(model_id="fastino/gliner2-pii", display_name="Gliner", provider=ProviderId.NVIDIA_NIM),
            DiscoveredModel(model_id="nvidia/nemotron-3-ultra-550b-a55b", display_name="Nemotron Ultra", provider=ProviderId.NVIDIA_NIM),
        ],
        limit=2,
    )
    assert [c.model_id for c in candidates] == ["nvidia/nemotron-3-ultra-550b-a55b"]

    # Register one HF model marked unavailable with 402 error -> /api/health/details should flag HF as rate_limited (not falsely connected)
    client.post(
        "/api/models",
        json={
            "model_id": "hf/test-402",
            "display_name": "HF 402",
            "provider": "huggingface",
            "capabilities": ["mind"],
            "role_type": "primary",
            "priority": 10,
        },
    )

    import asyncio
    async def mark_provider_and_model():
        async with get_db_connection(db_file) as conn:
            await conn.execute(
                """
                INSERT INTO provider_settings (provider, enabled, base_url, api_key_encrypted, last_status, last_message, updated_at)
                VALUES ('huggingface', 1, 'https://router.huggingface.co/v1', '', 'connected', 'Connected (109 models)', '2026-12-22T00:00:00Z')
                ON CONFLICT(provider) DO UPDATE SET last_status = 'connected', last_message = 'Connected (109 models)';
                """
            )
            await conn.execute(
                "UPDATE model_health SET status = 'unavailable', circuit_state = 'open', last_error = 'huggingface credits exhausted (HTTP 402).' WHERE model_id = 'hf/test-402';"
            )
            await conn.commit()
    asyncio.run(mark_provider_and_model())

    details = client.get("/api/health/details").json()
    hf_snap = next(p for p in details["providers"] if p["provider"] == "huggingface")
    assert hf_snap["status"] == "rate_limited"
    assert hf_snap["rate_limited"] is True
    assert "quota/rate" in (hf_snap["last_message"] or "").lower()


@respx.mock
def test_per_user_conversation_isolation_dev_headers(
    hardening_client: tuple[TestClient, Path],
) -> None:
    client, db_file = hardening_client
    client.post(
        "/api/models",
        json={
            "model_id": "or/isolation-mind",
            "display_name": "Isolation Mind",
            "provider": "openrouter",
            "capabilities": ["mind"],
            "role_type": "primary",
            "priority": 10,
        },
    )
    respx.post("https://openrouter.ai/api/v1/chat/completions").mock(
        return_value=httpx.Response(200, json={"choices": [{"message": {"content": "Isolated OK"}}]})
    )

    headers_a = {"X-Thanos-User-Id": "usr-alpha123456"}
    headers_b = {"X-Thanos-User-Id": "usr-beta987654"}

    # Seed a legacy migrated row to verify new users never inherit historical rows
    import asyncio
    async def seed_legacy_row() -> None:
        async with get_db_connection(db_file) as conn:
            await conn.execute(
                """
                INSERT INTO conversations (id, owner_id, title, mode, created_at, updated_at)
                VALUES ('conv-legacy-01', 'legacy-local', 'Legacy Shared Thread', 'auto', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
                """
            )
            await conn.commit()
    asyncio.run(seed_legacy_row())

    # User A creates a thread via chat stream
    s_a = client.post(
        "/api/chat/stream",
        headers=headers_a,
        json={"prompt": "User A secret prompt", "mode": "auto"},
    )
    assert s_a.status_code == 200
    ev_a = [json.loads(line) for line in s_a.text.strip().splitlines() if line.strip()][-1]
    assert ev_a["type"] == "complete"
    conv_a = ev_a["telemetry"]["conversation_id"]

    # User A sees only their thread (not legacy-local)
    list_a = client.get("/api/conversations", headers=headers_a).json()
    assert [c["id"] for c in list_a] == [conv_a]

    # User B starts completely empty and cannot access/rename/delete/append to User A's thread
    assert client.get("/api/conversations", headers=headers_b).json() == []
    assert client.get(f"/api/conversations/{conv_a}", headers=headers_b).status_code == 404
    assert client.patch(f"/api/conversations/{conv_a}", headers=headers_b, json={"title": "Hijacked"}).status_code == 404
    assert client.delete(f"/api/conversations/{conv_a}", headers=headers_b).status_code == 404

    cross_stream = client.post(
        "/api/chat/stream",
        headers=headers_b,
        json={"prompt": "Cross-user append", "mode": "auto", "conversation_id": conv_a},
    )
    assert cross_stream.status_code == 200
    cross_ev = [json.loads(line) for line in cross_stream.text.strip().splitlines() if line.strip()][-1]
    assert cross_ev["type"] == "error"
    assert "not found" in cross_ev["error"].lower()

    # Invalid header format is rejected cleanly
    assert client.get("/api/conversations", headers={"X-Thanos-User-Id": "bad header !!"}).status_code == 400

    # User A's conversation remains completely intact with 2 messages (user + assistant)
    detail_a = client.get(f"/api/conversations/{conv_a}", headers=headers_a).json()
    assert detail_a["message_count"] == 2
    assert detail_a["title"].startswith("User A secret prompt")


def test_per_user_conversation_isolation_jwt_sub_ignores_spoofed_header(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    db_file = tmp_path / "phase5_jwt_isolation.db"
    secret = "phase5-jwt-isolation-secret-key-32c!"
    monkeypatch.setenv("THANOS_DB_PATH", str(db_file))
    monkeypatch.setenv("THANOS_ENV", "production")
    monkeypatch.setenv("THANOS_AUTH_REQUIRED", "true")
    monkeypatch.setenv("THANOS_SECRET_KEY", secret)
    monkeypatch.setenv("THANOS_CORS_ORIGINS", "https://thanos.example.com")
    monkeypatch.setenv("THANOS_HEALTH_CHECK_INTERVAL_SECONDS", "0")
    get_settings.cache_clear()

    alice_token = create_access_token(sub="alice-jwt-1", secret=secret, scopes=["orchestrate"])
    bob_token = create_access_token(sub="bob-jwt-2", secret=secret, scopes=["orchestrate"])

    app = create_app()
    with TestClient(app) as client:
        # Even if Alice supplies a spoofed X-Thanos-User-Id header claiming to be Bob, JWT sub wins
        created = client.post(
            "/api/conversations",
            headers={
                "Authorization": f"Bearer {alice_token}",
                "X-Thanos-User-Id": "bob-jwt-2",
            },
            json={"title": "Alice Private Strategy"},
        )
        assert created.status_code == 201
        conv_alice = created.json()["id"]

        # Bob cannot see Alice's conversation even if spoofing X-Thanos-User-Id: alice-jwt-1
        bob_list = client.get(
            "/api/conversations",
            headers={
                "Authorization": f"Bearer {bob_token}",
                "X-Thanos-User-Id": "alice-jwt-1",
            },
        )
        assert bob_list.status_code == 200
        assert bob_list.json() == []
        assert (
            client.get(
                f"/api/conversations/{conv_alice}",
                headers={
                    "Authorization": f"Bearer {bob_token}",
                    "X-Thanos-User-Id": "alice-jwt-1",
                },
            ).status_code
            == 404
        )

        # Alice sees only her own thread
        alice_list = client.get(
            "/api/conversations",
            headers={"Authorization": f"Bearer {alice_token}"},
        )
        assert [c["id"] for c in alice_list.json()] == [conv_alice]
    get_settings.cache_clear()


@respx.mock
def test_user_registration_login_and_per_user_history_isolation(
    hardening_client: tuple[TestClient, Path],
) -> None:
    client, _ = hardening_client
    client.post(
        "/api/models",
        json={
            "model_id": "or/auth-mind",
            "display_name": "Auth Mind",
            "provider": "openrouter",
            "capabilities": ["mind"],
            "role_type": "primary",
            "priority": 10,
        },
    )
    respx.post("https://openrouter.ai/api/v1/chat/completions").mock(
        return_value=httpx.Response(200, json={"choices": [{"message": {"content": "Vault answer"}}]})
    )

    # /api/auth/me rejects unauthenticated requests
    assert client.get("/api/auth/me").status_code == 401

    # Register Tony & Steve
    reg_tony = client.post(
        "/api/auth/register",
        json={"username": "Tony.Stark", "password": "ironman-password"},
    )
    assert reg_tony.status_code == 201
    tony_body = reg_tony.json()
    assert tony_body["user"]["username"] == "tony.stark"
    tony_token = tony_body["access_token"]

    # Duplicate registration (case-insensitive) fails with 409
    dup = client.post(
        "/api/auth/register",
        json={"username": "tony.stark", "password": "another-password"},
    )
    assert dup.status_code == 409

    # Wrong password rejected with 401
    bad_login = client.post(
        "/api/auth/login",
        json={"username": "tony.stark", "password": "wrong-password"},
    )
    assert bad_login.status_code == 401

    # Valid login returns Bearer JWT & /api/auth/me resolves profile
    ok_login = client.post(
        "/api/auth/login",
        json={"username": "tony.stark", "password": "ironman-password"},
    )
    assert ok_login.status_code == 200
    me_res = client.get("/api/auth/me", headers={"Authorization": f"Bearer {ok_login.json()['access_token']}"})
    assert me_res.status_code == 200
    assert me_res.json()["username"] == "tony.stark"

    reg_steve = client.post(
        "/api/auth/register",
        json={"username": "steve.rogers", "password": "captain-password"},
    )
    assert reg_steve.status_code == 201
    steve_token = reg_steve.json()["access_token"]

    # Tony executes a chat -> thread belongs exclusively to Tony
    stream_tony = client.post(
        "/api/chat/stream",
        headers={"Authorization": f"Bearer {tony_token}"},
        json={"prompt": "Analyze Mark 85 armor", "mode": "auto"},
    )
    assert stream_tony.status_code == 200
    ev = [json.loads(line) for line in stream_tony.text.strip().splitlines() if line.strip()][-1]
    assert ev["type"] == "complete"
    tony_conv_id = ev["telemetry"]["conversation_id"]

    tony_list = client.get("/api/conversations", headers={"Authorization": f"Bearer {tony_token}"}).json()
    assert [c["id"] for c in tony_list] == [tony_conv_id]

    # Steve sees completely empty history and cannot access or mutate Tony's conversation
    assert client.get("/api/conversations", headers={"Authorization": f"Bearer {steve_token}"}).json() == []
    assert client.get(f"/api/conversations/{tony_conv_id}", headers={"Authorization": f"Bearer {steve_token}"}).status_code == 404
    assert client.delete(f"/api/conversations/{tony_conv_id}", headers={"Authorization": f"Bearer {steve_token}"}).status_code == 404


@respx.mock
def test_use_all_stones_engages_all_six_stones_and_parallel_synthesis(
    hardening_client: tuple[TestClient, Path],
) -> None:
    client, _ = hardening_client
    for stone, model_id, display in [
        ("space", "or/space-model", "Space Vision"),
        ("mind", "or/mind-model", "Mind Reasoner"),
        ("reality", "or/reality-model", "Reality Research"),
        ("power", "or/power-model", "Power Coder"),
        ("time", "or/time-model", "Time Context"),
        ("soul", "or/soul-model", "Soul Math"),
    ]:
        client.post(
            "/api/models",
            json={
                "model_id": model_id,
                "display_name": display,
                "provider": "openrouter",
                "capabilities": [stone],
                "role_type": "primary",
                "priority": 10,
            },
        )

    respx.post("https://openrouter.ai/api/v1/chat/completions").mock(
        side_effect=[
            httpx.Response(200, json={"choices": [{"message": {"content": "Perspective A"}}]}),
            httpx.Response(200, json={"choices": [{"message": {"content": "Perspective B"}}]}),
            httpx.Response(200, json={"choices": [{"message": {"content": "Perspective C"}}]}),
            httpx.Response(200, json={"choices": [{"message": {"content": "Perspective D"}}]}),
            httpx.Response(200, json={"choices": [{"message": {"content": "Perspective E"}}]}),
            httpx.Response(200, json={"choices": [{"message": {"content": "Perspective F"}}]}),
            httpx.Response(200, json={"choices": [{"message": {"content": "Unified Six-Stone Synthesis"}}]}),
        ]
    )

    resp = client.post(
        "/api/chat/stream",
        json={"prompt": "Simple hello", "mode": "auto", "use_all_stones": True},
    )
    assert resp.status_code == 200
    events = [json.loads(line) for line in resp.text.strip().splitlines() if line.strip()]
    final = events[-1]
    assert final["type"] == "complete"
    assert set(final["telemetry"]["active_stones"]) == {
        "space",
        "mind",
        "reality",
        "power",
        "time",
        "soul",
    }
    assert len(final["telemetry"]["parallel_models"]) == 6
    assert final["telemetry"]["synthesis_status"] == "synthesized"
    assert final["content"] == "Unified Six-Stone Synthesis"
