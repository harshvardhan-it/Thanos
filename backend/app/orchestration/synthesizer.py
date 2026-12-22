"""ResponseSynthesizer combining parallel model outputs transparently."""

from dataclasses import dataclass
from typing import Callable, List, Optional

from app.orchestration.task_router import RoutedCandidate
from app.providers import get_provider_adapter
from app.providers.base import (
    BaseProvider,
    ChatCompletionRequest,
    ChatCompletionResponse,
    ChatMessagePayload,
    ProviderExecutionError,
)
from app.schemas.providers import ProviderId


@dataclass
class ParallelModelOutput:
    candidate: RoutedCandidate
    response: Optional[ChatCompletionResponse] = None
    error: Optional[str] = None


@dataclass
class SynthesisResult:
    content: str
    synthesis_status: str  # "not_applicable" | "synthesized" | "partial_fallback" | "fallback_best_response"
    primary_candidate: RoutedCandidate
    successful_models: List[str]
    failed_models: List[str]


class ResponseSynthesizer:
    """Combines multiple parallel model outputs or selects the best fallback response."""

    def __init__(
        self,
        adapter_resolver: Callable[[ProviderId], BaseProvider] = get_provider_adapter,
    ) -> None:
        self._adapter_resolver = adapter_resolver

    async def synthesize(
        self,
        user_prompt: str,
        outputs: List[ParallelModelOutput],
    ) -> SynthesisResult:
        successes = [o for o in outputs if o.response is not None]
        failures = [o for o in outputs if o.response is None]

        if not successes:
            raise ValueError("Cannot synthesize when zero models succeeded.")

        successful_names = [s.candidate.model.display_name for s in successes]
        failed_names = [f.candidate.model.display_name for f in failures]

        # Single model succeeded (either single-model route or partial parallel failure)
        if len(successes) == 1:
            sole = successes[0]
            assert sole.response is not None
            status = "partial_fallback" if failures else "not_applicable"
            content = sole.response.content
            if failures:
                content += (
                    f"\n\n> *Note: Parallel sibling model(s) unavailable ({', '.join(failed_names)}); "
                    f"response provided by {sole.candidate.model.display_name}.*"
                )
            return SynthesisResult(
                content=content,
                synthesis_status=status,
                primary_candidate=sole.candidate,
                successful_models=successful_names,
                failed_models=failed_names,
            )

        # Multiple models succeeded: run grounded synthesis pass
        primary = successes[0]
        sections = []
        for idx, item in enumerate(successes, start=1):
            assert item.response is not None
            sections.append(
                f"### Model {idx}: {item.candidate.model.display_name} ({item.candidate.model.provider.value})\n"
                f"{item.response.content}"
            )

        synthesis_prompt = (
            "You are THANOS Response Synthesizer. Below are independent responses from multiple AI models "
            "to the same user prompt.\n\n"
            f"User Prompt:\n{user_prompt}\n\n"
            + "\n\n".join(sections)
            + "\n\nInstructions:\n"
            "1. Synthesize a clear, cohesive, technically accurate final answer.\n"
            "2. Remove repetition while preserving useful concrete technical details.\n"
            "3. Only state that the models agree on a point if their actual text above agrees; "
            "explicitly note any contradictions or differing recommendations.\n"
            "4. Do not invent facts absent from the prompt or model outputs."
        )

        adapter = self._adapter_resolver(primary.candidate.model.provider)
        req = ChatCompletionRequest(
            model_id=primary.candidate.model.model_id,
            messages=[ChatMessagePayload(role="user", content=synthesis_prompt)],
            temperature=0.2,
        )

        try:
            synth_resp = await adapter.chat_completion(primary.candidate.provider_config, req)
            if synth_resp.content.strip():
                return SynthesisResult(
                    content=synth_resp.content,
                    synthesis_status="synthesized",
                    primary_candidate=primary.candidate,
                    successful_models=successful_names,
                    failed_models=failed_names,
                )
        except (ProviderExecutionError, Exception):
            pass

        # Graceful fallback if synthesis call fails: return best primary response transparently
        assert primary.response is not None
        fallback_content = primary.response.content
        fallback_content += (
            f"\n\n> *Synthesis fallback: Returned primary response from {primary.candidate.model.display_name}; "
            f"other successful perspectives: {', '.join(successful_names[1:])}.*"
        )
        return SynthesisResult(
            content=fallback_content,
            synthesis_status="fallback_best_response",
            primary_candidate=primary.candidate,
            successful_models=successful_names,
            failed_models=failed_names,
        )
