"""SQLite-backed centralized Model Registry service."""

from datetime import datetime, timezone
import json
from typing import Any, List, Optional

from app.core.database import get_db_connection
from app.naming import clean_display_name
from app.providers.config_manager import ProviderConfigManager
from app.schemas.models import (
    AvailabilityStatus,
    ModelCreateRequest,
    ModelEntry,
    ModelUpdateRequest,
    RoleType,
)
from app.schemas.providers import ProviderId
from app.schemas.stones import StoneId


class ModelAlreadyExistsError(ValueError):
    """Raised when creating a model with a duplicate model_id."""


class ModelNotFoundError(LookupError):
    """Raised when a model_id is not found in the registry."""


class ModelRegistryService:
    """CRUD and capability-lookup operations for registered AI models."""

    def __init__(self, provider_manager: Optional[ProviderConfigManager] = None) -> None:
        self._provider_manager = provider_manager or ProviderConfigManager()

    @staticmethod
    def _parse_json_list(raw: Optional[str]) -> List[Any]:
        if not raw:
            return []
        try:
            data = json.loads(raw)
            return data if isinstance(data, list) else []
        except json.JSONDecodeError:
            return []

    @staticmethod
    def _parse_json_dict(raw: Optional[str]) -> dict[str, Any]:
        if not raw:
            return {}
        try:
            data = json.loads(raw)
            return data if isinstance(data, dict) else {}
        except json.JSONDecodeError:
            return {}

    async def _compute_availability(
        self,
        provider: ProviderId,
        health_status: Optional[str],
    ) -> AvailabilityStatus:
        cfg = await self._provider_manager.get_resolved_config(provider)
        if not cfg.api_key or not cfg.enabled:
            return AvailabilityStatus.AWAITING_KEY if not cfg.api_key else AvailabilityStatus.UNAVAILABLE
        if health_status == "healthy":
            return AvailabilityStatus.AVAILABLE
        if health_status == "degraded":
            return AvailabilityStatus.DEGRADED
        if health_status == "unavailable":
            return AvailabilityStatus.UNAVAILABLE
        return AvailabilityStatus.UNKNOWN

    async def _row_to_entry(self, row: Any) -> ModelEntry:
        provider = ProviderId(row["provider"])
        caps_raw = self._parse_json_list(row["capabilities_json"])
        capabilities = [StoneId(c) for c in caps_raw if c in {s.value for s in StoneId}]
        availability = await self._compute_availability(provider, row["health_status"])

        return ModelEntry(
            model_id=row["model_id"],
            display_name=clean_display_name(row["display_name"]),
            provider=provider,
            capabilities=capabilities,
            context_window=row["context_window"],
            input_modalities=[str(x) for x in self._parse_json_list(row["input_modalities_json"])] or ["text"],
            output_modalities=[str(x) for x in self._parse_json_list(row["output_modalities_json"])] or ["text"],
            api_config=self._parse_json_dict(row["api_config_json"]),
            supported_params=[str(x) for x in self._parse_json_list(row["supported_params_json"])],
            is_enabled=bool(row["is_enabled"]),
            role_type=RoleType(row["role_type"]),
            priority=int(row["priority"]),
            availability_status=availability,
            updated_at=row["updated_at"],
        )

    async def create_model(self, payload: ModelCreateRequest) -> ModelEntry:
        now = datetime.now(timezone.utc).isoformat()
        deduped_caps = list(dict.fromkeys(c.value for c in payload.capabilities))

        async with get_db_connection() as conn:
            existing = await conn.execute(
                "SELECT model_id FROM model_registry WHERE model_id = ?;",
                (payload.model_id,),
            )
            if await existing.fetchone():
                raise ModelAlreadyExistsError(f"Model '{payload.model_id}' already exists.")

            await conn.execute(
                """
                INSERT INTO model_registry (
                    model_id, display_name, provider, capabilities_json, context_window,
                    input_modalities_json, output_modalities_json, api_config_json,
                    supported_params_json, is_enabled, role_type, priority, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                """,
                (
                    payload.model_id.strip(),
                    clean_display_name(payload.display_name),
                    payload.provider.value,
                    json.dumps(deduped_caps),
                    payload.context_window,
                    json.dumps(payload.input_modalities or ["text"]),
                    json.dumps(payload.output_modalities or ["text"]),
                    json.dumps(payload.api_config or {}),
                    json.dumps(payload.supported_params or []),
                    1 if payload.is_enabled else 0,
                    payload.role_type.value,
                    payload.priority,
                    now,
                ),
            )
            await conn.execute(
                """
                INSERT OR IGNORE INTO model_health (model_id, status, consecutive_failures, circuit_state)
                VALUES (?, 'unknown', 0, 'closed');
                """,
                (payload.model_id.strip(),),
            )
            await conn.commit()

        return await self.get_model(payload.model_id.strip())

    async def get_model(self, model_id: str) -> ModelEntry:
        async with get_db_connection() as conn:
            cursor = await conn.execute(
                """
                SELECT m.*, h.status AS health_status
                FROM model_registry m
                LEFT JOIN model_health h ON m.model_id = h.model_id
                WHERE m.model_id = ?;
                """,
                (model_id,),
            )
            row = await cursor.fetchone()
        if not row:
            raise ModelNotFoundError(f"Model '{model_id}' not found.")
        return await self._row_to_entry(row)

    async def list_models(
        self,
        *,
        stone_id: Optional[StoneId] = None,
        provider: Optional[ProviderId] = None,
        enabled_only: bool = False,
    ) -> List[ModelEntry]:
        query = """
            SELECT m.*, h.status AS health_status
            FROM model_registry m
            LEFT JOIN model_health h ON m.model_id = h.model_id
        """
        clauses: List[str] = []
        params: List[Any] = []

        if provider is not None:
            clauses.append("m.provider = ?")
            params.append(provider.value)
        if enabled_only:
            clauses.append("m.is_enabled = 1")

        if clauses:
            query += " WHERE " + " AND ".join(clauses)

        query += " ORDER BY CASE WHEN m.role_type = 'primary' THEN 0 ELSE 1 END, m.priority ASC, m.display_name ASC;"

        async with get_db_connection() as conn:
            cursor = await conn.execute(query, params)
            rows = await cursor.fetchall()

        entries = [await self._row_to_entry(r) for r in rows]
        if stone_id is not None:
            entries = [e for e in entries if stone_id in e.capabilities]
        return entries

    async def update_model(self, model_id: str, patch: ModelUpdateRequest) -> ModelEntry:
        current = await self.get_model(model_id)
        now = datetime.now(timezone.utc).isoformat()

        capabilities = (
            list(dict.fromkeys(c.value for c in patch.capabilities))
            if patch.capabilities is not None
            else [c.value for c in current.capabilities]
        )

        # Preserve explicit context_window if provided; keep existing otherwise
        fields_set = patch.model_fields_set
        context_window = (
            patch.context_window if "context_window" in fields_set else current.context_window
        )

        async with get_db_connection() as conn:
            await conn.execute(
                """
                UPDATE model_registry SET
                    display_name = ?,
                    provider = ?,
                    capabilities_json = ?,
                    context_window = ?,
                    input_modalities_json = ?,
                    output_modalities_json = ?,
                    api_config_json = ?,
                    supported_params_json = ?,
                    is_enabled = ?,
                    role_type = ?,
                    priority = ?,
                    updated_at = ?
                WHERE model_id = ?;
                """,
                (
                    clean_display_name(
                        patch.display_name.strip()
                        if patch.display_name is not None
                        else current.display_name
                    ),
                    patch.provider.value if patch.provider is not None else current.provider.value,
                    json.dumps(capabilities),
                    context_window,
                    json.dumps(
                        patch.input_modalities
                        if patch.input_modalities is not None
                        else current.input_modalities
                    ),
                    json.dumps(
                        patch.output_modalities
                        if patch.output_modalities is not None
                        else current.output_modalities
                    ),
                    json.dumps(
                        patch.api_config if patch.api_config is not None else current.api_config
                    ),
                    json.dumps(
                        patch.supported_params
                        if patch.supported_params is not None
                        else current.supported_params
                    ),
                    1 if (patch.is_enabled if patch.is_enabled is not None else current.is_enabled) else 0,
                    (patch.role_type.value if patch.role_type is not None else current.role_type.value),
                    patch.priority if patch.priority is not None else current.priority,
                    now,
                    model_id,
                ),
            )
            await conn.commit()

        return await self.get_model(model_id)

    async def delete_model(self, model_id: str) -> None:
        async with get_db_connection() as conn:
            cursor = await conn.execute(
                "DELETE FROM model_registry WHERE model_id = ?;",
                (model_id,),
            )
            await conn.execute("DELETE FROM model_health WHERE model_id = ?;", (model_id,))
            await conn.commit()
        if cursor.rowcount == 0:
            raise ModelNotFoundError(f"Model '{model_id}' not found.")
