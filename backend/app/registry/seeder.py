"""Idempotent, verifiable Model Registry seed & catalog import utility.

Imports models only from verified live configured provider catalogs or explicit JSON files.
Never invents unverified model IDs and never overwrites user-configured models.
"""

from __future__ import annotations

import argparse
import asyncio
from dataclasses import dataclass, field
import json
from pathlib import Path
from typing import Callable, Dict, List, Optional, Sequence

from app.core.database import init_database
from app.naming import clean_display_name
from app.providers import get_provider_adapter
from app.providers.base import BaseProvider, ProviderExecutionError
from app.providers.config_manager import ProviderConfigManager
from app.registry.service import ModelAlreadyExistsError, ModelRegistryService
from app.schemas.models import ModelCreateRequest, RoleType
from app.schemas.providers import DiscoveredModel, ProviderId
from app.schemas.stones import StoneId


@dataclass
class SeedSummary:
    """Structured report of created, skipped, and failed model seed operations."""

    dry_run: bool
    created: List[str] = field(default_factory=list)
    skipped_existing: List[str] = field(default_factory=list)
    skipped_unconfigured_providers: List[str] = field(default_factory=list)
    provider_errors: Dict[str, str] = field(default_factory=dict)


_NON_CHAT_PATTERNS = (
    "embed",
    "rerank",
    "gliner",
    "nemoguard",
    "safety-guard",
    "detector",
    "nvclip",
    "translate",
    "starcoder2",
    "toolcall",
    "calibration",
)


def _is_chat_compatible_model(model_id: str) -> bool:
    lowered = model_id.lower()
    return not any(tok in lowered for tok in _NON_CHAT_PATTERNS)


def infer_capabilities_from_discovered(model: DiscoveredModel) -> List[StoneId]:
    """Conservatively map verified catalog metadata (modality, context, explicit family) to Stones."""
    caps: List[StoneId] = [StoneId.MIND]
    lowered = model.model_id.lower()
    modalities = {m.lower() for m in model.input_modalities}

    if "image" in modalities or "vision" in lowered or "-vl" in lowered or "-omni" in lowered:
        caps.append(StoneId.SPACE)
    if (model.context_window or 0) >= 65536:
        caps.append(StoneId.TIME)
    if any(tok in lowered for tok in ("coder", "codestral", "devstral", "code")):
        caps.append(StoneId.POWER)
    if any(tok in lowered for tok in ("math", "deepseek-r1", "qwq", "qwen")):
        caps.append(StoneId.SOUL)

    return list(dict.fromkeys(caps))


def _select_catalog_candidates(
    provider: ProviderId,
    discovered: Sequence[DiscoveredModel],
    limit: int,
) -> List[DiscoveredModel]:
    chat_compatible = [m for m in discovered if _is_chat_compatible_model(m.model_id)]
    pool_source = chat_compatible if chat_compatible else list(discovered)
    if provider == ProviderId.OPENROUTER:
        free_tagged = [m for m in pool_source if m.model_id.endswith(":free")]
        pool = free_tagged if free_tagged else pool_source
        return pool[:limit]
    return pool_source[:limit]


async def seed_models_from_file(
    json_path: Path,
    *,
    dry_run: bool = False,
    registry: Optional[ModelRegistryService] = None,
) -> SeedSummary:
    """Idempotently import models from a validated JSON array matching ModelCreateRequest."""
    reg = registry or ModelRegistryService()
    raw = json.loads(json_path.read_text(encoding="utf-8"))
    if not isinstance(raw, list):
        raise ValueError("Seed JSON file must contain a top-level array of model objects.")

    existing = {m.model_id for m in await reg.list_models()}
    summary = SeedSummary(dry_run=dry_run)

    for item in raw:
        req = ModelCreateRequest.model_validate(item)
        if req.model_id in existing:
            summary.skipped_existing.append(req.model_id)
            continue
        if dry_run:
            summary.created.append(req.model_id)
            existing.add(req.model_id)
            continue
        try:
            await reg.create_model(req)
            summary.created.append(req.model_id)
            existing.add(req.model_id)
        except ModelAlreadyExistsError:
            summary.skipped_existing.append(req.model_id)

    return summary


async def seed_models_from_configured_providers(
    *,
    dry_run: bool = False,
    per_provider_limit: int = 3,
    provider_manager: Optional[ProviderConfigManager] = None,
    registry: Optional[ModelRegistryService] = None,
    adapter_resolver: Callable[[ProviderId], BaseProvider] = get_provider_adapter,
) -> SeedSummary:
    """Seed verified catalog models from configured providers without overwriting existing models."""
    manager = provider_manager or ProviderConfigManager()
    reg = registry or ModelRegistryService(manager)
    existing_entries = await reg.list_models()
    existing_ids = {m.model_id for m in existing_entries}
    has_primary_mind = any(
        m.is_enabled and m.role_type == RoleType.PRIMARY and StoneId.MIND in m.capabilities
        for m in existing_entries
    )

    summary = SeedSummary(dry_run=dry_run)

    for provider in (ProviderId.NVIDIA_NIM, ProviderId.OPENROUTER, ProviderId.HUGGINGFACE):
        cfg = await manager.get_resolved_config(provider)
        if not cfg.enabled or not cfg.api_key:
            summary.skipped_unconfigured_providers.append(provider.value)
            continue

        adapter = adapter_resolver(provider)
        try:
            discovered = await adapter.list_models(cfg)
        except ProviderExecutionError as exc:
            summary.provider_errors[provider.value] = exc.message
            continue
        except Exception as exc:  # pragma: no cover - defensive guard
            summary.provider_errors[provider.value] = str(exc)
            continue

        candidates = _select_catalog_candidates(provider, discovered, per_provider_limit)
        for idx, item in enumerate(candidates):
            if item.model_id in existing_ids:
                summary.skipped_existing.append(item.model_id)
                continue

            role = RoleType.PRIMARY if not has_primary_mind and idx == 0 else RoleType.STANDBY
            priority = 10 if role == RoleType.PRIMARY else 30 + idx * 10
            payload = ModelCreateRequest(
                model_id=item.model_id,
                display_name=clean_display_name(item.display_name or item.model_id),
                provider=provider,
                capabilities=infer_capabilities_from_discovered(item),
                context_window=item.context_window,
                input_modalities=item.input_modalities or ["text"],
                output_modalities=item.output_modalities or ["text"],
                is_enabled=True,
                role_type=role,
                priority=priority,
            )

            if dry_run:
                summary.created.append(payload.model_id)
                existing_ids.add(payload.model_id)
                if role == RoleType.PRIMARY:
                    has_primary_mind = True
                continue

            try:
                await reg.create_model(payload)
                summary.created.append(payload.model_id)
                existing_ids.add(payload.model_id)
                if role == RoleType.PRIMARY:
                    has_primary_mind = True
            except ModelAlreadyExistsError:
                summary.skipped_existing.append(payload.model_id)

    return summary


async def _run_cli(args: argparse.Namespace) -> int:
    await init_database()
    if args.from_file:
        summary = await seed_models_from_file(Path(args.from_file), dry_run=args.dry_run)
    else:
        summary = await seed_models_from_configured_providers(
            dry_run=args.dry_run,
            per_provider_limit=args.limit,
        )

    print(
        json.dumps(
            {
                "dry_run": summary.dry_run,
                "created": summary.created,
                "skipped_existing": summary.skipped_existing,
                "skipped_unconfigured_providers": summary.skipped_unconfigured_providers,
                "provider_errors": summary.provider_errors,
            },
            indent=2,
        )
    )
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Idempotently seed Project THANOS Model Registry from configured providers or JSON."
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Preview additions/skips without modifying SQLite.",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=3,
        help="Maximum catalog models to seed per configured provider (default: 3).",
    )
    parser.add_argument(
        "--from-file",
        type=str,
        default="",
        help="Optional JSON file path containing an array of model definitions.",
    )
    args = parser.parse_args()
    return asyncio.run(_run_cli(args))


if __name__ == "__main__":
    raise SystemExit(main())
