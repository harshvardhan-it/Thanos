"""Intelligent TaskRouter selecting compatible models from the Model Registry."""

from dataclasses import dataclass, field
from typing import List, Optional, Tuple

from app.orchestration.capability_detector import CapabilityAnalysisResult
from app.orchestration.circuit_breaker import CircuitBreakerManager
from app.providers.config_manager import ProviderConfigManager, ResolvedProviderConfig
from app.registry.service import ModelNotFoundError, ModelRegistryService
from app.schemas.models import ModelEntry, RoleType
from app.schemas.providers import ProviderId
from app.schemas.stones import StoneId


class RoutingError(RuntimeError):
    """Base error raised when no compatible model can be routed."""


class IncompatibleModelError(RoutingError):
    """Raised when a manually selected model does not support required capabilities."""


class NoCompatibleModelError(RoutingError):
    """Raised when the registry has no enabled/configured compatible models."""


@dataclass
class RoutedCandidate:
    model: ModelEntry
    provider_config: ResolvedProviderConfig
    stone_coverage: int


@dataclass
class RoutingPlan:
    candidates: List[RoutedCandidate]
    parallel_candidates: List[RoutedCandidate] = field(default_factory=list)
    mode: str = "auto"


class TaskRouter:
    """Selects primary, standby, and optional parallel models based on Stone capabilities."""

    def __init__(
        self,
        registry: Optional[ModelRegistryService] = None,
        provider_manager: Optional[ProviderConfigManager] = None,
        circuit_breaker: Optional[CircuitBreakerManager] = None,
    ) -> None:
        self._registry = registry or ModelRegistryService(provider_manager)
        self._provider_manager = provider_manager or ProviderConfigManager()
        self._circuit_breaker = circuit_breaker or CircuitBreakerManager()

    @staticmethod
    def _supports_modalities(model: ModelEntry, required_modalities: List[str]) -> bool:
        model_mods = {m.lower() for m in model.input_modalities}
        return all(req.lower() in model_mods for req in required_modalities)

    @staticmethod
    def _supports_context(model: ModelEntry, estimated_tokens: int) -> bool:
        if model.context_window is None:
            return True
        return model.context_window >= estimated_tokens

    async def route(
        self,
        analysis: CapabilityAnalysisResult,
        *,
        mode: str = "auto",
        selected_model_id: Optional[str] = None,
        use_all_stones: bool = False,
    ) -> RoutingPlan:
        """Build an ordered candidate routing plan (and parallel batch if warranted)."""
        provider_configs: dict[ProviderId, ResolvedProviderConfig] = {
            pid: await self._provider_manager.get_resolved_config(pid) for pid in ProviderId
        }

        if mode == "manual":
            return await self._route_manual(analysis, selected_model_id, provider_configs)
        return await self._route_auto(
            analysis,
            provider_configs,
            use_all_stones=use_all_stones,
        )

    async def _route_manual(
        self,
        analysis: CapabilityAnalysisResult,
        selected_model_id: Optional[str],
        provider_configs: dict[ProviderId, ResolvedProviderConfig],
    ) -> RoutingPlan:
        if not selected_model_id or not selected_model_id.strip():
            raise IncompatibleModelError("Manual mode requires a selected_model_id.")

        try:
            model = await self._registry.get_model(selected_model_id.strip())
        except ModelNotFoundError as exc:
            raise IncompatibleModelError(
                f"Selected model '{selected_model_id}' is not in the Model Registry."
            ) from exc

        if not model.is_enabled:
            raise IncompatibleModelError(f"Selected model '{model.display_name}' is disabled.")

        cfg = provider_configs[model.provider]
        if not cfg.enabled or not cfg.api_key:
            raise IncompatibleModelError(
                f"Provider '{cfg.display_name}' for '{model.display_name}' is disabled or missing an API key."
            )

        if not self._supports_modalities(model, analysis.required_modalities):
            raise IncompatibleModelError(
                f"Model '{model.display_name}' does not support required input modalities: {analysis.required_modalities}."
            )

        overlap = set(analysis.stones) & set(model.capabilities)
        if not overlap:
            raise IncompatibleModelError(
                f"Model '{model.display_name}' does not support required Stone capabilities: {[s.value for s in analysis.stones]}."
            )

        if not self._supports_context(model, analysis.estimated_input_tokens):
            raise IncompatibleModelError(
                f"Model '{model.display_name}' context window ({model.context_window}) is smaller than estimated prompt ({analysis.estimated_input_tokens} tokens)."
            )

        if not await self._circuit_breaker.is_model_available(model.model_id):
            raise NoCompatibleModelError(
                f"Circuit breaker is currently open for '{model.display_name}'."
            )

        candidate = RoutedCandidate(
            model=model,
            provider_config=cfg,
            stone_coverage=len(overlap),
        )
        return RoutingPlan(candidates=[candidate], parallel_candidates=[], mode="manual")

    async def _route_auto(
        self,
        analysis: CapabilityAnalysisResult,
        provider_configs: dict[ProviderId, ResolvedProviderConfig],
        *,
        use_all_stones: bool = False,
    ) -> RoutingPlan:
        enabled_models = await self._registry.list_models(enabled_only=True)
        required_stones = set(analysis.stones)
        health_map = await self._circuit_breaker.get_health_summary_map()

        scored: List[Tuple[Tuple[int, int, int, int, int, int, int], RoutedCandidate]] = []
        for model in enabled_models:
            cfg = provider_configs[model.provider]
            if not cfg.enabled or not cfg.api_key:
                continue
            if not self._supports_modalities(model, analysis.required_modalities):
                continue
            if not self._supports_context(model, analysis.estimated_input_tokens):
                continue

            overlap = required_stones & set(model.capabilities)
            if not overlap:
                continue

            if not await self._circuit_breaker.is_model_available(model.model_id):
                continue

            cooldown_penalty = 1 if self._circuit_breaker.is_provider_in_cooldown(model.provider) else 0
            circuit_state, consecutive_failures, health_status = health_map.get(
                model.model_id, ("closed", 0, "unknown")
            )
            if circuit_state == "half_open":
                health_tier = 2
            elif consecutive_failures > 0 or health_status == "degraded":
                health_tier = 1
            else:
                health_tier = 0

            # Prefer healthy closed models, higher Stone coverage, primary role, lower priority, and fewer historical failures
            role_rank = 0 if model.role_type == RoleType.PRIMARY else 1
            sort_key = (
                cooldown_penalty,
                health_tier,
                -len(overlap),
                role_rank,
                model.priority,
                min(consecutive_failures, 100),
                len(model.capabilities),
            )
            scored.append(
                (
                    sort_key,
                    RoutedCandidate(
                        model=model,
                        provider_config=cfg,
                        stone_coverage=len(overlap),
                    ),
                )
            )

        if not scored:
            raise NoCompatibleModelError(
                f"No enabled & configured model supports required Stones {[s.value for s in analysis.stones]} "
                f"and modalities {analysis.required_modalities}."
            )

        scored.sort(key=lambda item: item[0])
        ordered_candidates = [item[1] for item in scored]

        parallel_candidates: List[RoutedCandidate] = []
        if use_all_stones and len(ordered_candidates) >= 2:
            chosen_ids: set[str] = set()
            for stone in (
                StoneId.SPACE,
                StoneId.MIND,
                StoneId.REALITY,
                StoneId.POWER,
                StoneId.TIME,
                StoneId.SOUL,
            ):
                for cand in ordered_candidates:
                    if cand.model.model_id in chosen_ids:
                        continue
                    if stone in cand.model.capabilities:
                        chosen_ids.add(cand.model.model_id)
                        parallel_candidates.append(cand)
                        break
            for cand in ordered_candidates:
                if len(parallel_candidates) >= 6:
                    break
                if cand.model.model_id not in chosen_ids:
                    chosen_ids.add(cand.model.model_id)
                    parallel_candidates.append(cand)
            if len(parallel_candidates) < 2:
                parallel_candidates = []
        elif analysis.should_parallelize and len(ordered_candidates) >= 2:
            parallel_candidates = ordered_candidates[: min(3, len(ordered_candidates))]

        return RoutingPlan(
            candidates=ordered_candidates,
            parallel_candidates=parallel_candidates,
            mode="auto",
        )
