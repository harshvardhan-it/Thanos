"""Regression tests for the showcase security fixes:

- self-registration/login never mint admin scopes;
- admin requires an explicit database-backed admin flag;
- /api/executions is disabled;
- chat requests are quota-protected per user/IP/global;
- registration can be invite-coded and is rate-limited.
"""

from __future__ import annotations

import asyncio
import base64
import json
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Dict

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from app.core.auth import hash_password, verify_password
from app.core.config import get_settings
from app.core.database import get_db_connection, init_database
from app.main import create_app


def _b64url_decode(segment: str) -> bytes:
    return base64.urlsafe_b64decode(segment + "=" * (-len(segment) % 4))


def _scopes(token: str) -> list[str]:
    payload = token.split(".")[1]
    return list(json.loads(_b64url_decode(payload))["scopes"])


def _auth(token: str) -> Dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _register(client: TestClient, username: str, password: str) -> str:
    resp = client.post(
        "/api/auth/register",
        json={"username": username, "password": password},
    )
    assert resp.status_code == 201, resp.text
    return resp.json()["access_token"]


def _login(client: TestClient, username: str, password: str) -> str:
    resp = client.post(
        "/api/auth/login",
        json={"username": username, "password": password},
    )
    assert resp.status_code == 200, resp.text
    return resp.json()["access_token"]


async def _insert_admin(username: str, password: str) -> None:
    await init_database()
    async with get_db_connection() as conn:
        await conn.execute(
            """
            INSERT INTO users (id, username, password_hash, created_at, is_admin)
            VALUES (?, ?, ?, ?, 1);
            """,
            (
                f"usr-{username}",
                username,
                hash_password(password),
                "2026-01-01T00:00:00+00:00",
            ),
        )
        await conn.commit()


@contextmanager
def _running_client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, **overrides: str):
    env = {
        "THANOS_DB_PATH": str(tmp_path / "security_fixes.db"),
        "THANOS_SECRET_KEY": "security-fixes-secret-key-32-chars!!",
        "THANOS_REQUIRE_AUTH": "true",
        "THANOS_HEALTH_CHECK_INTERVAL_SECONDS": "0",
        # Low per-user limit for the quota test; other tests make at most a few chats.
        "THANOS_CHAT_PER_USER_PER_MINUTE": "2",
        "THANOS_CHAT_PER_USER_PER_DAY": "100",
        "THANOS_CHAT_PER_IP_PER_MINUTE": "100",
        "THANOS_GLOBAL_CHAT_PER_DAY": "100",
        "THANOS_REGISTRATION_PER_IP_PER_HOUR": "5",
        "THANOS_REGISTRATION_GLOBAL_PER_HOUR": "50",
        "NVIDIA_NIM_API_KEY": "provider-test-key-000",
        "OPENROUTER_API_KEY": "provider-test-key-001",
        "HUGGINGFACE_API_KEY": "provider-test-key-002",
    }
    env.update(overrides)
    for key, value in env.items():
        monkeypatch.setenv(key, value)
    get_settings.cache_clear()
    app = create_app()
    with TestClient(app) as client:
        yield client
    get_settings.cache_clear()


@pytest.fixture
def secure_client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    with _running_client(tmp_path, monkeypatch) as client:
        yield client


def test_registration_and_login_are_never_admin(secure_client: TestClient) -> None:
    client = secure_client
    register_token = _register(client, "alice", "alice-password-123")
    assert "admin" not in _scopes(register_token)

    # Non-admin users cannot call admin-only registry/provider operations.
    assert (
        client.post("/api/models/seed", headers=_auth(register_token)).status_code
        == 403
    )
    assert (
        client.delete("/api/models/does-not-exist", headers=_auth(register_token)).status_code
        == 403
    )

    login_token = _login(client, "alice", "alice-password-123")
    assert "admin" not in _scopes(login_token)
    assert (
        client.delete("/api/models/does-not-exist", headers=_auth(login_token)).status_code
        == 403
    )

    # No token at all is anonymous, not admin.
    assert client.delete("/api/models/does-not-exist").status_code == 401


def test_database_admin_login_is_admin(secure_client: TestClient) -> None:
    client = secure_client
    asyncio.run(_insert_admin("rootadmin", "root-admin-password-123"))
    admin_token = _login(client, "rootadmin", "root-admin-password-123")
    assert "admin" in _scopes(admin_token)

    # Admin passes the scope check and reaches the handler (404 for a missing model).
    assert (
        client.delete(
            "/api/models/does-not-exist",
            headers=_auth(admin_token),
        ).status_code
        == 404
    )


def test_execution_logs_endpoint_is_disabled(secure_client: TestClient) -> None:
    client = secure_client
    token = _register(client, "logsuser", "logs-password-123")
    assert client.get("/api/executions", headers=_auth(token)).status_code == 404
    assert client.get("/api/executions").status_code == 404


@respx.mock
def test_chat_usage_limit_returns_429(secure_client: TestClient) -> None:
    client = secure_client
    asyncio.run(_insert_admin("rootadmin", "root-admin-password-123"))
    admin_token = _login(client, "rootadmin", "root-admin-password-123")

    created = client.post(
        "/api/models",
        json={
            "model_id": "or/quota-test",
            "display_name": "Quota Test",
            "provider": "openrouter",
            "capabilities": ["mind"],
            "input_modalities": ["text"],
            "role_type": "primary",
            "priority": 10,
        },
        headers=_auth(admin_token),
    )
    assert created.status_code == 201, created.text

    respx.post("https://openrouter.ai/api/v1/chat/completions").mock(
        return_value=httpx.Response(
            200,
            json={"choices": [{"message": {"content": "quota answer"}}]},
        )
    )

    user_token = _register(client, "quota-user", "quota-password-123")
    payload = {
        "prompt": "hello",
        "selected_model_id": "or/quota-test",
        "persist_conversation": False,
    }
    first = client.post(
        "/api/chat/execute",
        json=payload,
        headers=_auth(user_token),
    )
    second = client.post(
        "/api/chat/execute",
        json=payload,
        headers=_auth(user_token),
    )
    assert first.status_code == 200, first.text
    assert second.status_code == 200, second.text

    third = client.post(
        "/api/chat/execute",
        json=payload,
        headers=_auth(user_token),
    )
    assert third.status_code == 429
    assert "Retry-After" in third.headers


def test_legacy_db_migrates_and_existing_user_is_not_admin(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    db = tmp_path / "legacy.db"
    conn = sqlite3.connect(db)
    conn.execute(
        """
        CREATE TABLE users (
            id TEXT PRIMARY KEY,
            username TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            created_at TEXT NOT NULL
        );
        """,
    )
    conn.execute(
        "INSERT INTO users (id, username, password_hash, created_at) VALUES (?, ?, ?, ?);",
        ("usr-old", "olduser", hash_password("old-password-123"), "2026-01-01T00:00:00+00:00"),
    )
    conn.commit()
    conn.close()

    with _running_client(tmp_path, monkeypatch, THANOS_DB_PATH=str(db)) as client:
        token = _login(client, "olduser", "old-password-123")
        assert "admin" not in _scopes(token)
        assert (
            client.delete("/api/models/does-not-exist", headers=_auth(token)).status_code
            == 403
        )


def test_websocket_chat_is_quota_protected(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    with _running_client(
        tmp_path,
        monkeypatch,
        THANOS_CHAT_PER_USER_PER_MINUTE="1",
    ) as client:
        token = _register(client, "ws-user", "ws-password-123")
        with client.websocket_connect("/api/ws/chat", headers=_auth(token)) as ws:
            ws.send_text(json.dumps({"prompt": "hello", "selected_model_id": "or/missing"}))
            first_events = []
            for _ in range(20):
                event = json.loads(ws.receive_text())
                first_events.append(event)
                if event.get("type") in {"complete", "error", "cancelled"}:
                    break
            # The first execution should reach the engine (missing model), not the quota guard.
            assert not any("Usage limit reached" in str(e.get("error", "")) for e in first_events)

            ws.send_text(json.dumps({"prompt": "hello", "selected_model_id": "or/missing"}))
            limited = json.loads(ws.receive_text())
            assert limited["type"] == "error"
            assert "Usage limit reached" in limited["error"]


def test_registration_code_is_required_when_configured(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    with _running_client(
        tmp_path,
        monkeypatch,
        THANOS_REGISTRATION_CODE="showcase-code",
    ) as client:
        missing = client.post(
            "/api/auth/register",
            json={"username": "nocode", "password": "nocode-password-123"},
        )
        wrong = client.post(
            "/api/auth/register",
            json={
                "username": "wrongcode",
                "password": "wrong-password-123",
                "registration_code": "not-it",
            },
        )
        assert missing.status_code == 403
        assert wrong.status_code == 403

        ok = client.post(
            "/api/auth/register",
            json={
                "username": "goodcode",
                "password": "good-password-123",
                "registration_code": "showcase-code",
            },
        )
        assert ok.status_code == 201, ok.text
        assert "admin" not in _scopes(ok.json()["access_token"])


def test_registration_is_rate_limited_per_ip(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    with _running_client(
        tmp_path,
        monkeypatch,
        THANOS_REGISTRATION_PER_IP_PER_HOUR="2",
    ) as client:
        first = client.post(
            "/api/auth/register",
            json={"username": "first-user", "password": "first-password-123"},
        )
        second = client.post(
            "/api/auth/register",
            json={"username": "second-user", "password": "second-password-123"},
        )
        third = client.post(
            "/api/auth/register",
            json={"username": "third-user", "password": "third-password-123"},
        )
        assert first.status_code == 201
        assert second.status_code == 201
        assert third.status_code == 429


def test_anonymous_admin_rejected_when_test_hook_disabled(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The test-only bypass must be off by default even when auth is disabled."""
    monkeypatch.setenv("THANOS_DB_PATH", str(tmp_path / "anon_admin.db"))
    monkeypatch.setenv("THANOS_SECRET_KEY", "anon-admin-default-secret-key-32!")
    monkeypatch.setenv("THANOS_REQUIRE_AUTH", "false")
    monkeypatch.delenv("THANOS_ALLOW_ANONYMOUS_ADMIN", raising=False)
    get_settings.cache_clear()

    app = create_app()
    with TestClient(app) as client:
        assert client.post("/api/models/seed", json={}).status_code == 401
        assert client.delete("/api/models/nope").status_code == 401
    get_settings.cache_clear()


def test_create_admin_script_grants_admin_and_stores_password(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import importlib.util

    script_path = Path(__file__).resolve().parents[1] / "scripts" / "create_admin.py"
    spec = importlib.util.spec_from_file_location("create_admin_script", script_path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)

    monkeypatch.setenv("THANOS_DB_PATH", str(tmp_path / "admin_script.db"))
    monkeypatch.setenv("THANOS_SECRET_KEY", "admin-script-test-secret-key-32!")
    monkeypatch.setattr(module, "_new_password", lambda: "script-admin-password-123")

    asyncio.run(module._set_admin("scriptadmin", False))

    db_path = tmp_path / "admin_script.db"
    conn = sqlite3.connect(db_path)
    row = conn.execute(
        "SELECT username, password_hash, is_admin FROM users WHERE username = ?;",
        ("scriptadmin",),
    ).fetchone()
    conn.close()

    assert row is not None
    username, password_hash, is_admin = row
    assert username == "scriptadmin"
    assert is_admin == 1
    assert verify_password("script-admin-password-123", password_hash)


def test_chat_rejects_oversized_attachment_payload(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    with _running_client(
        tmp_path,
        monkeypatch,
        THANOS_CHAT_PER_USER_PER_MINUTE="100",
    ) as client:
        token = _register(client, "big-attach", "big-password-123")
        resp = client.post(
            "/api/chat/execute",
            headers=_auth(token),
            json={
                "prompt": "hello",
                "attachments": [
                    {
                        "name": "big.txt",
                        "content_type": "text/plain",
                        "size_bytes": 600_000,
                        "text_content": "A" * 600_000,
                    }
                ],
            },
        )
        assert resp.status_code == 422, resp.text
        assert "size limit" in resp.text.lower()