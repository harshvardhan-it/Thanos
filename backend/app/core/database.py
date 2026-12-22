"""SQLite database connection, schema, and lightweight migrations."""

from contextlib import asynccontextmanager
from pathlib import Path
from typing import AsyncIterator

import aiosqlite

from app.core.config import get_settings

SCHEMA_SQL = """
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    is_admin INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL DEFAULT 'legacy-local',
    title TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'auto',
    selected_model_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    last_message_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_conversations_last_message
    ON conversations(last_message_at DESC, updated_at DESC);

CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
    content TEXT NOT NULL,
    attachments_json TEXT DEFAULT '[]',
    execution_meta_json TEXT DEFAULT '{}',
    selected_model TEXT,
    actual_model TEXT,
    provider TEXT,
    capabilities_json TEXT DEFAULT '[]',
    stones_json TEXT DEFAULT '[]',
    execution_id TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation_created
    ON messages(conversation_id, created_at);

CREATE TABLE IF NOT EXISTS provider_settings (
    provider TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 1,
    base_url TEXT NOT NULL,
    api_key_encrypted TEXT DEFAULT '',
    last_status TEXT NOT NULL DEFAULT 'awaiting_key',
    last_message TEXT DEFAULT '',
    last_latency_ms REAL,
    last_success_at TEXT,
    last_failure_at TEXT,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS model_registry (
    model_id TEXT PRIMARY KEY,
    display_name TEXT NOT NULL,
    provider TEXT NOT NULL,
    capabilities_json TEXT NOT NULL DEFAULT '[]',
    context_window INTEGER,
    input_modalities_json TEXT NOT NULL DEFAULT '["text"]',
    output_modalities_json TEXT NOT NULL DEFAULT '["text"]',
    api_config_json TEXT NOT NULL DEFAULT '{}',
    supported_params_json TEXT NOT NULL DEFAULT '[]',
    is_enabled INTEGER NOT NULL DEFAULT 1,
    role_type TEXT NOT NULL DEFAULT 'standby' CHECK (role_type IN ('primary', 'standby')),
    priority INTEGER NOT NULL DEFAULT 100,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS model_health (
    model_id TEXT PRIMARY KEY,
    status TEXT NOT NULL DEFAULT 'unknown' CHECK (status IN ('healthy', 'degraded', 'unavailable', 'awaiting_key', 'unknown')),
    consecutive_failures INTEGER NOT NULL DEFAULT 0,
    circuit_state TEXT NOT NULL DEFAULT 'closed' CHECK (circuit_state IN ('closed', 'open', 'half_open')),
    circuit_open_until TEXT,
    last_latency_ms REAL,
    last_error TEXT,
    last_success_at TEXT,
    last_failure_at TEXT,
    last_checked_at TEXT
);

CREATE TABLE IF NOT EXISTS execution_logs (
    id TEXT PRIMARY KEY,
    conversation_id TEXT,
    message_id TEXT,
    prompt_ref TEXT DEFAULT '',
    capabilities_json TEXT NOT NULL DEFAULT '[]',
    stones_json TEXT NOT NULL DEFAULT '[]',
    models_attempted_json TEXT NOT NULL DEFAULT '[]',
    selected_model_id TEXT,
    actual_model_id TEXT,
    provider TEXT,
    status TEXT NOT NULL,
    retry_count INTEGER NOT NULL DEFAULT 0,
    fallback_events_json TEXT NOT NULL DEFAULT '[]',
    synthesis_status TEXT DEFAULT 'not_applicable',
    error_classification TEXT,
    error_detail TEXT,
    latency_ms REAL,
    created_at TEXT NOT NULL
);
"""


async def _ensure_columns(
    db: aiosqlite.Connection, table: str, migrations: dict[str, str]
) -> None:
    cursor = await db.execute(f"PRAGMA table_info({table});")
    existing = {row[1] for row in await cursor.fetchall()}
    for col, ddl in migrations.items():
        if col not in existing:
            await db.execute(ddl)


async def init_database(db_path: Path | None = None) -> Path:
    """Create SQLite tables if they do not exist and apply lightweight migrations."""
    target = db_path or get_settings().resolved_db_path
    target.parent.mkdir(parents=True, exist_ok=True)
    async with aiosqlite.connect(target) as db:
        await db.executescript(SCHEMA_SQL)

        await _ensure_columns(
            db,
            "conversations",
            {
                "last_message_at": "ALTER TABLE conversations ADD COLUMN last_message_at TEXT;",
                "owner_id": "ALTER TABLE conversations ADD COLUMN owner_id TEXT NOT NULL DEFAULT 'legacy-local';",
            },
        )
        await _ensure_columns(
            db,
            "users",
            {
                "is_admin": "ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0;",
            },
        )
        await db.execute(
            """
            CREATE INDEX IF NOT EXISTS idx_conversations_owner_last_message
                ON conversations(owner_id, last_message_at DESC, updated_at DESC);
            """
        )
        await _ensure_columns(
            db,
            "messages",
            {
                "selected_model": "ALTER TABLE messages ADD COLUMN selected_model TEXT;",
                "actual_model": "ALTER TABLE messages ADD COLUMN actual_model TEXT;",
                "provider": "ALTER TABLE messages ADD COLUMN provider TEXT;",
                "capabilities_json": "ALTER TABLE messages ADD COLUMN capabilities_json TEXT DEFAULT '[]';",
                "stones_json": "ALTER TABLE messages ADD COLUMN stones_json TEXT DEFAULT '[]';",
                "execution_id": "ALTER TABLE messages ADD COLUMN execution_id TEXT;",
            },
        )
        await _ensure_columns(
            db,
            "provider_settings",
            {
                "last_status": "ALTER TABLE provider_settings ADD COLUMN last_status TEXT NOT NULL DEFAULT 'awaiting_key';",
                "last_message": "ALTER TABLE provider_settings ADD COLUMN last_message TEXT DEFAULT '';",
                "last_latency_ms": "ALTER TABLE provider_settings ADD COLUMN last_latency_ms REAL;",
                "last_success_at": "ALTER TABLE provider_settings ADD COLUMN last_success_at TEXT;",
                "last_failure_at": "ALTER TABLE provider_settings ADD COLUMN last_failure_at TEXT;",
            },
        )
        await _ensure_columns(
            db,
            "model_health",
            {
                "last_success_at": "ALTER TABLE model_health ADD COLUMN last_success_at TEXT;",
                "last_failure_at": "ALTER TABLE model_health ADD COLUMN last_failure_at TEXT;",
            },
        )
        await _ensure_columns(
            db,
            "execution_logs",
            {
                "prompt_ref": "ALTER TABLE execution_logs ADD COLUMN prompt_ref TEXT DEFAULT '';",
                "capabilities_json": "ALTER TABLE execution_logs ADD COLUMN capabilities_json TEXT NOT NULL DEFAULT '[]';",
                "models_attempted_json": "ALTER TABLE execution_logs ADD COLUMN models_attempted_json TEXT NOT NULL DEFAULT '[]';",
                "retry_count": "ALTER TABLE execution_logs ADD COLUMN retry_count INTEGER NOT NULL DEFAULT 0;",
                "synthesis_status": "ALTER TABLE execution_logs ADD COLUMN synthesis_status TEXT DEFAULT 'not_applicable';",
            },
        )
        await db.commit()
    return target


@asynccontextmanager
async def get_db_connection(db_path: Path | None = None) -> AsyncIterator[aiosqlite.Connection]:
    """Yield an async SQLite connection with Row factory and foreign keys enabled."""
    target = db_path or get_settings().resolved_db_path
    conn = await aiosqlite.connect(target)
    conn.row_factory = aiosqlite.Row
    await conn.execute("PRAGMA foreign_keys = ON;")
    try:
        yield conn
    finally:
        await conn.close()
