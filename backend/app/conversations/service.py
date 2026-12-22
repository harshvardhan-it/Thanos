"""SQLite-backed conversation and message persistence service."""

from datetime import datetime, timezone
import json
from typing import Any, Dict, List, Optional
import uuid

from app.core.auth import DEFAULT_LOCAL_USER_ID
from app.core.database import get_db_connection
from app.schemas.conversations import (
    ConversationDetail,
    ConversationSummary,
    MessageRecord,
)


class ConversationNotFoundError(LookupError):
    """Raised when a requested conversation ID does not exist."""


class ConversationService:
    """Manages conversations and ordered messages with transactional SQLite integrity."""

    @staticmethod
    def derive_title(prompt: str) -> str:
        clean = " ".join((prompt or "").strip().split())
        if not clean:
            return "New Orchestration"
        return clean[:64] + ("…" if len(clean) > 64 else "")

    async def create_conversation(
        self,
        *,
        title: str = "New Orchestration",
        mode: str = "auto",
        selected_model_id: Optional[str] = None,
        conversation_id: Optional[str] = None,
        owner_id: str = DEFAULT_LOCAL_USER_ID,
    ) -> ConversationSummary:
        conv_id = conversation_id or f"conv-{uuid.uuid4().hex[:12]}"
        now = datetime.now(timezone.utc).isoformat()
        async with get_db_connection() as conn:
            await conn.execute(
                """
                INSERT INTO conversations (
                    id, owner_id, title, mode, selected_model_id, created_at, updated_at, last_message_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL);
                """,
                (conv_id, owner_id, title.strip()[:160] or "New Orchestration", mode, selected_model_id, now, now),
            )
            await conn.commit()

        return ConversationSummary(
            id=conv_id,
            title=title.strip()[:160] or "New Orchestration",
            mode=mode,
            selected_model_id=selected_model_id,
            created_at=now,
            updated_at=now,
            last_message_at=None,
            message_count=0,
        )

    async def list_conversations(
        self,
        query: Optional[str] = None,
        *,
        owner_id: str = DEFAULT_LOCAL_USER_ID,
    ) -> List[ConversationSummary]:
        sql = """
            SELECT c.*, COUNT(m.id) AS message_count
            FROM conversations c
            LEFT JOIN messages m ON c.id = m.conversation_id
            WHERE c.owner_id = ?
        """
        params: List[Any] = [owner_id]
        if query and query.strip():
            sql += " AND LOWER(c.title) LIKE ?"
            params.append(f"%{query.strip().lower()}%")

        sql += """
            GROUP BY c.id
            ORDER BY COALESCE(c.last_message_at, c.updated_at) DESC, c.created_at DESC;
        """

        async with get_db_connection() as conn:
            cursor = await conn.execute(sql, params)
            rows = await cursor.fetchall()

        return [
            ConversationSummary(
                id=r["id"],
                title=r["title"],
                mode=r["mode"],
                selected_model_id=r["selected_model_id"],
                created_at=r["created_at"],
                updated_at=r["updated_at"],
                last_message_at=r["last_message_at"],
                message_count=int(r["message_count"] or 0),
            )
            for r in rows
        ]

    async def get_conversation(
        self,
        conversation_id: str,
        *,
        owner_id: str = DEFAULT_LOCAL_USER_ID,
    ) -> ConversationDetail:
        async with get_db_connection() as conn:
            cursor = await conn.execute(
                "SELECT * FROM conversations WHERE id = ? AND owner_id = ?;",
                (conversation_id, owner_id),
            )
            conv_row = await cursor.fetchone()
            if not conv_row:
                raise ConversationNotFoundError(f"Conversation '{conversation_id}' not found.")

            msg_cursor = await conn.execute(
                """
                SELECT * FROM messages
                WHERE conversation_id = ?
                ORDER BY created_at ASC, rowid ASC;
                """,
                (conversation_id,),
            )
            msg_rows = await msg_cursor.fetchall()

        messages = [
            MessageRecord(
                id=m["id"],
                conversation_id=m["conversation_id"],
                role=m["role"],
                content=m["content"],
                attachments=json.loads(m["attachments_json"] or "[]"),
                selected_model=m["selected_model"],
                actual_model=m["actual_model"],
                provider=m["provider"],
                capabilities=json.loads(m["capabilities_json"] or "[]"),
                stones=json.loads(m["stones_json"] or "[]"),
                execution_id=m["execution_id"],
                execution_meta=json.loads(m["execution_meta_json"] or "{}"),
                created_at=m["created_at"],
            )
            for m in msg_rows
        ]

        return ConversationDetail(
            id=conv_row["id"],
            title=conv_row["title"],
            mode=conv_row["mode"],
            selected_model_id=conv_row["selected_model_id"],
            created_at=conv_row["created_at"],
            updated_at=conv_row["updated_at"],
            last_message_at=conv_row["last_message_at"],
            message_count=len(messages),
            messages=messages,
        )

    async def update_conversation(
        self,
        conversation_id: str,
        *,
        title: Optional[str] = None,
        mode: Optional[str] = None,
        selected_model_id: Optional[str] = None,
        owner_id: str = DEFAULT_LOCAL_USER_ID,
    ) -> ConversationSummary:
        current = await self.get_conversation(conversation_id, owner_id=owner_id)
        now = datetime.now(timezone.utc).isoformat()
        new_title = title.strip()[:160] if title is not None else current.title
        new_mode = mode if mode is not None else current.mode
        new_model = selected_model_id if selected_model_id is not None else current.selected_model_id

        async with get_db_connection() as conn:
            await conn.execute(
                """
                UPDATE conversations
                SET title = ?, mode = ?, selected_model_id = ?, updated_at = ?
                WHERE id = ? AND owner_id = ?;
                """,
                (new_title, new_mode, new_model, now, conversation_id, owner_id),
            )
            await conn.commit()

        return ConversationSummary(
            id=current.id,
            title=new_title,
            mode=new_mode,
            selected_model_id=new_model,
            created_at=current.created_at,
            updated_at=now,
            last_message_at=current.last_message_at,
            message_count=current.message_count,
        )

    async def delete_conversation(
        self,
        conversation_id: str,
        *,
        owner_id: str = DEFAULT_LOCAL_USER_ID,
    ) -> None:
        async with get_db_connection() as conn:
            cursor = await conn.execute(
                "DELETE FROM conversations WHERE id = ? AND owner_id = ?;",
                (conversation_id, owner_id),
            )
            await conn.commit()
        if cursor.rowcount == 0:
            raise ConversationNotFoundError(f"Conversation '{conversation_id}' not found.")

    async def ensure_conversation(
        self,
        *,
        conversation_id: Optional[str],
        initial_prompt: str,
        mode: str = "auto",
        selected_model_id: Optional[str] = None,
        owner_id: str = DEFAULT_LOCAL_USER_ID,
    ) -> str:
        """Return existing owned conversation_id or create a new one atomically."""
        if conversation_id:
            async with get_db_connection() as conn:
                cursor = await conn.execute(
                    "SELECT id, owner_id FROM conversations WHERE id = ?;",
                    (conversation_id,),
                )
                row = await cursor.fetchone()
                if row:
                    if str(row["owner_id"]) != owner_id:
                        raise ConversationNotFoundError(
                            f"Conversation '{conversation_id}' not found."
                        )
                    return str(row["id"])
        created = await self.create_conversation(
            title=self.derive_title(initial_prompt),
            mode=mode,
            selected_model_id=selected_model_id,
            conversation_id=conversation_id,
            owner_id=owner_id,
        )
        return created.id

    async def append_message(
        self,
        *,
        conversation_id: str,
        role: str,
        content: str,
        attachments: Optional[List[Dict[str, Any]]] = None,
        selected_model: Optional[str] = None,
        actual_model: Optional[str] = None,
        provider: Optional[str] = None,
        capabilities: Optional[List[str]] = None,
        stones: Optional[List[str]] = None,
        execution_id: Optional[str] = None,
        execution_meta: Optional[Dict[str, Any]] = None,
    ) -> MessageRecord:
        msg_id = f"msg-{uuid.uuid4().hex[:12]}"
        now = datetime.now(timezone.utc).isoformat()
        safe_attachments = [
            {
                "name": str(a.get("name", "")),
                "content_type": str(a.get("content_type", "")),
                "size_bytes": int(a.get("size_bytes", 0)),
            }
            for a in (attachments or [])
        ]
        safe_meta = execution_meta or {}

        async with get_db_connection() as conn:
            await conn.execute(
                """
                INSERT INTO messages (
                    id, conversation_id, role, content, attachments_json,
                    execution_meta_json, selected_model, actual_model, provider,
                    capabilities_json, stones_json, execution_id, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                """,
                (
                    msg_id,
                    conversation_id,
                    role,
                    content,
                    json.dumps(safe_attachments),
                    json.dumps(safe_meta),
                    selected_model,
                    actual_model,
                    provider,
                    json.dumps(capabilities or []),
                    json.dumps(stones or []),
                    execution_id,
                    now,
                ),
            )
            await conn.execute(
                """
                UPDATE conversations
                SET updated_at = ?, last_message_at = ?
                WHERE id = ?;
                """,
                (now, now, conversation_id),
            )
            await conn.commit()

        return MessageRecord(
            id=msg_id,
            conversation_id=conversation_id,
            role=role,
            content=content,
            attachments=safe_attachments,
            selected_model=selected_model,
            actual_model=actual_model,
            provider=provider,
            capabilities=capabilities or [],
            stones=stones or [],
            execution_id=execution_id,
            execution_meta=safe_meta,
            created_at=now,
        )

    async def replace_assistant_message(
        self,
        *,
        conversation_id: str,
        target_message_id: str,
        content: str,
        selected_model: Optional[str] = None,
        actual_model: Optional[str] = None,
        provider: Optional[str] = None,
        capabilities: Optional[List[str]] = None,
        stones: Optional[List[str]] = None,
        execution_id: Optional[str] = None,
        execution_meta: Optional[Dict[str, Any]] = None,
    ) -> Optional[MessageRecord]:
        """Update an existing assistant message in-place when regenerating without duplicating user turns."""
        raw_target = (target_message_id or "").strip()
        if not raw_target:
            return None
        exec_lookup = raw_target[len("assistant-"):] if raw_target.startswith("assistant-") else raw_target
        now = datetime.now(timezone.utc).isoformat()
        safe_meta = execution_meta or {}

        async with get_db_connection() as conn:
            cursor = await conn.execute(
                """
                SELECT id FROM messages
                WHERE conversation_id = ?
                  AND role = 'assistant'
                  AND (id = ? OR execution_id = ?)
                ORDER BY created_at DESC, rowid DESC
                LIMIT 1;
                """,
                (conversation_id, raw_target, exec_lookup),
            )
            row = await cursor.fetchone()
            if not row:
                return None

            resolved_id = str(row["id"])
            await conn.execute(
                """
                UPDATE messages
                SET content = ?,
                    selected_model = ?,
                    actual_model = ?,
                    provider = ?,
                    capabilities_json = ?,
                    stones_json = ?,
                    execution_id = ?,
                    execution_meta_json = ?
                WHERE id = ?;
                """,
                (
                    content,
                    selected_model,
                    actual_model,
                    provider,
                    json.dumps(capabilities or []),
                    json.dumps(stones or []),
                    execution_id,
                    json.dumps(safe_meta),
                    resolved_id,
                ),
            )
            await conn.execute(
                """
                UPDATE conversations
                SET updated_at = ?, last_message_at = ?
                WHERE id = ?;
                """,
                (now, now, conversation_id),
            )
            await conn.commit()

            updated_cursor = await conn.execute(
                "SELECT * FROM messages WHERE id = ?;",
                (resolved_id,),
            )
            m = await updated_cursor.fetchone()

        if not m:
            return None
        return MessageRecord(
            id=m["id"],
            conversation_id=m["conversation_id"],
            role=m["role"],
            content=m["content"],
            attachments=json.loads(m["attachments_json"] or "[]"),
            selected_model=m["selected_model"],
            actual_model=m["actual_model"],
            provider=m["provider"],
            capabilities=json.loads(m["capabilities_json"] or "[]"),
            stones=json.loads(m["stones_json"] or "[]"),
            execution_id=m["execution_id"],
            execution_meta=json.loads(m["execution_meta_json"] or "{}"),
            created_at=m["created_at"],
        )
