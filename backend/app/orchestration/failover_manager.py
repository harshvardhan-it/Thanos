"""FailoverManager handling primary/standby retries, real token streaming, backoff, and cancellation."""

import asyncio
from dataclasses import dataclass, field
from datetime import datetime, timezone
import random
import time
from typing import Awaitable, Callable, List, Optional, Set

from app.orchestration.circuit_breaker import CircuitBreakerManager
from app.orchestration.task_router import RoutedCandidate
from app.providers import get_provider_adapter
from app.providers.base import (
    BaseProvider,
    ChatCompletionRequest,
    ChatCompletionResponse,
    ProviderErrorKind,
    ProviderExecutionError,
)
from app.schemas.execution import FallbackEvent
from app.schemas.providers import ProviderId


class ExecutionCancelledError(RuntimeError):
    """Raised when an active execution is cancelled by user request or client disconnect."""


class PartialStreamInterruptedError(RuntimeError):
    """Raised when a streaming model fails after emitting partial tokens."""

    def __init__(
        self,
        message: str,
        *,
        partial_content: str,
        candidate: RoutedCandidate,
        models_attempted: List[str],
        fallback_events: List[FallbackEvent],
        retry_count: int,
        error_kind: ProviderErrorKind,
    ) -> None:
        super().__init__(message)
        self.partial_content = partial_content
        self.candidate = candidate
        self.models_attempted = models_attempted
        self.fallback_events = fallback_events
        self.retry_count = retry_count
        self.error_kind = error_kind


class AllCandidatesFailedError(RuntimeError):
    """Raised when primary and all compatible standby models fail."""

    def __init__(
        self,
        message: str,
        *,
        models_attempted: List[str],
        fallback_events: List[FallbackEvent],
        retry_count: int,
        last_error_kind: Optional[ProviderErrorKind] = None,
    ) -> None:
        super().__init__(message)
        self.models_attempted = models_attempted
        self.fallback_events = fallback_events
        self.retry_count = retry_count
        self.last_error_kind = last_error_kind


@dataclass
class FailoverExecutionResult:
    response: ChatCompletionResponse
    candidate: RoutedCandidate
    models_attempted: List[str] = field(default_factory=list)
    fallback_events: List[FallbackEvent] = field(default_factory=list)
    retry_count: int = 0


StageCallback = Callable[[str, RoutedCandidate, Optional[FallbackEvent], str], Awaitable[None]]
ChunkCallback = Callable[[str, RoutedCandidate], Awaitable[None]]


class FailoverManager:
    """Executes model requests with smart classification, jittered backoff, and standby failover."""

    def __init__(
        self,
        circuit_breaker: Optional[CircuitBreakerManager] = None,
        adapter_resolver: Callable[[ProviderId], BaseProvider] = get_provider_adapter,
        per_model_timeout_seconds: float = 35.0,
        max_same_model_retries: int = 1,
        base_backoff_seconds: float = 0.15,
    ) -> None:
        self._circuit_breaker = circuit_breaker or CircuitBreakerManager()
        self._adapter_resolver = adapter_resolver
        self._per_model_timeout = per_model_timeout_seconds
        self._max_same_model_retries = max_same_model_retries
        self._base_backoff = base_backoff_seconds

    async def _sleep_with_cancel(
        self, seconds: float, cancel_event: Optional[asyncio.Event]
    ) -> None:
        if seconds <= 0:
            return
        if cancel_event is None:
            await asyncio.sleep(seconds)
            return
        try:
            await asyncio.wait_for(cancel_event.wait(), timeout=seconds)
            raise ExecutionCancelledError("Execution cancelled during backoff.")
        except asyncio.TimeoutError:
            return

    def _compute_backoff(self, attempt_idx: int) -> float:
        exp = self._base_backoff * (2 ** attempt_idx)
        jitter = random.uniform(0.0, exp * 0.35)
        return min(exp + jitter, 2.5)

    @staticmethod
    def _next_eligible_candidate(
        remaining: List[RoutedCandidate],
        blocked_providers: Set[ProviderId],
        rate_limited_providers: Set[ProviderId],
        deferred: Optional[List[RoutedCandidate]] = None,
    ) -> Optional[RoutedCandidate]:
        for nxt in remaining:
            if nxt.model.provider in blocked_providers:
                continue
            if nxt.model.provider in rate_limited_providers and any(
                c.model.provider not in rate_limited_providers
                and c.model.provider not in blocked_providers
                for c in remaining
            ):
                continue
            return nxt
        for nxt in deferred or ():
            if nxt.model.provider not in blocked_providers:
                return nxt
        return None

    async def execute_with_failover(
        self,
        candidates: List[RoutedCandidate],
        base_request: ChatCompletionRequest,
        *,
        on_event: Optional[StageCallback] = None,
        cancel_event: Optional[asyncio.Event] = None,
    ) -> FailoverExecutionResult:
        if not candidates:
            raise AllCandidatesFailedError(
                "No candidate models provided.",
                models_attempted=[],
                fallback_events=[],
                retry_count=0,
            )

        models_attempted: List[str] = []
        fallback_events: List[FallbackEvent] = []
        retry_count = 0
        blocked_providers: Set[ProviderId] = set()
        rate_limited_providers: Set[ProviderId] = set()
        deferred_candidates: List[RoutedCandidate] = []
        last_error: Optional[ProviderExecutionError] = None

        async def _run_pass(
            pass_candidates: List[RoutedCandidate], *, allow_defer: bool
        ) -> Optional[FailoverExecutionResult]:
            nonlocal retry_count, last_error
            for idx, candidate in enumerate(pass_candidates):
                if cancel_event and cancel_event.is_set():
                    raise ExecutionCancelledError("Execution cancelled by user.")

                model_id = candidate.model.model_id
                provider = candidate.model.provider

                if provider in blocked_providers:
                    continue

                if allow_defer and provider in rate_limited_providers:
                    has_alt_provider = any(
                        c.model.provider not in rate_limited_providers
                        and c.model.provider not in blocked_providers
                        for c in pass_candidates[idx + 1 :]
                    )
                    if has_alt_provider:
                        deferred_candidates.append(candidate)
                        continue

                adapter = self._adapter_resolver(provider)
                req = ChatCompletionRequest(
                    model_id=model_id,
                    messages=base_request.messages,
                    temperature=base_request.temperature,
                    max_tokens=base_request.max_tokens,
                    extra_params={**candidate.model.api_config, **base_request.extra_params},
                )

                max_attempts = 1 + self._max_same_model_retries
                for same_model_try in range(max_attempts):
                    if cancel_event and cancel_event.is_set():
                        raise ExecutionCancelledError("Execution cancelled by user.")

                    if model_id not in models_attempted:
                        models_attempted.append(model_id)

                    if on_event:
                        await on_event(
                            "executing",
                            candidate,
                            None,
                            f"Executing {candidate.model.display_name} via {candidate.provider_config.display_name}…",
                        )

                    try:
                        task = asyncio.create_task(
                            adapter.chat_completion(candidate.provider_config, req)
                        )
                        if cancel_event:
                            cancel_waiter = asyncio.create_task(cancel_event.wait())
                            done, pending = await asyncio.wait(
                                {task, cancel_waiter},
                                timeout=self._per_model_timeout,
                                return_when=asyncio.FIRST_COMPLETED,
                            )
                            for p in pending:
                                p.cancel()
                            if cancel_waiter in done:
                                raise ExecutionCancelledError("Execution cancelled by user.")
                            if task not in done:
                                raise ProviderExecutionError(
                                    kind=ProviderErrorKind.TIMEOUT,
                                    provider=provider,
                                    retryable=True,
                                    message=f"{candidate.model.display_name} exceeded {self._per_model_timeout}s timeout.",
                                )
                            response = await task
                        else:
                            response = await asyncio.wait_for(
                                task, timeout=self._per_model_timeout
                            )

                        await self._circuit_breaker.record_success(
                            model_id, provider, response.latency_ms
                        )
                        return FailoverExecutionResult(
                            response=response,
                            candidate=candidate,
                            models_attempted=models_attempted,
                            fallback_events=fallback_events,
                            retry_count=retry_count,
                        )
                    except asyncio.TimeoutError:
                        exc = ProviderExecutionError(
                            kind=ProviderErrorKind.TIMEOUT,
                            provider=provider,
                            retryable=True,
                            message=f"{candidate.model.display_name} timed out after {self._per_model_timeout}s.",
                        )
                    except ProviderExecutionError as provider_exc:
                        exc = provider_exc

                    last_error = exc
                    await self._circuit_breaker.record_failure(
                        model_id, provider, exc.kind, exc.message
                    )

                    if exc.kind == ProviderErrorKind.BAD_REQUEST:
                        raise AllCandidatesFailedError(
                            exc.message,
                            models_attempted=models_attempted,
                            fallback_events=fallback_events,
                            retry_count=retry_count,
                            last_error_kind=exc.kind,
                        )

                    if exc.kind in (
                        ProviderErrorKind.INVALID_CREDENTIALS,
                        ProviderErrorKind.QUOTA_EXHAUSTED,
                    ):
                        blocked_providers.add(provider)
                        break

                    if exc.kind == ProviderErrorKind.RATE_LIMITED:
                        rate_limited_providers.add(provider)
                        break

                    if exc.retryable and same_model_try < self._max_same_model_retries:
                        retry_count += 1
                        await self._sleep_with_cancel(
                            self._compute_backoff(same_model_try), cancel_event
                        )
                        continue
                    break

                next_candidate = self._next_eligible_candidate(
                    pass_candidates[idx + 1 :],
                    blocked_providers,
                    rate_limited_providers,
                    deferred_candidates if allow_defer else None,
                )
                if next_candidate is not None and last_error is not None:
                    retry_count += 1
                    fb_event = FallbackEvent(
                        from_model_id=model_id,
                        to_model_id=next_candidate.model.model_id,
                        provider=provider.value,
                        reason=last_error.message,
                        classification=last_error.kind.value,
                        attempt=len(fallback_events) + 1,
                        timestamp=datetime.now(timezone.utc).isoformat(),
                    )
                    fallback_events.append(fb_event)
                    if on_event:
                        await on_event(
                            "failover",
                            next_candidate,
                            fb_event,
                            f"Failover from {candidate.model.display_name} to {next_candidate.model.display_name} ({last_error.kind.value}).",
                        )
            return None

        primary_result = await _run_pass(candidates, allow_defer=True)
        if primary_result is not None:
            return primary_result

        if deferred_candidates:
            deferred_result = await _run_pass(deferred_candidates, allow_defer=False)
            if deferred_result is not None:
                return deferred_result

        raise AllCandidatesFailedError(
            last_error.message if last_error else "All compatible models failed.",
            models_attempted=models_attempted,
            fallback_events=fallback_events,
            retry_count=retry_count,
            last_error_kind=last_error.kind if last_error else ProviderErrorKind.UNKNOWN,
        )

    async def stream_with_failover(
        self,
        candidates: List[RoutedCandidate],
        base_request: ChatCompletionRequest,
        *,
        on_chunk: ChunkCallback,
        on_event: Optional[StageCallback] = None,
        cancel_event: Optional[asyncio.Event] = None,
    ) -> FailoverExecutionResult:
        """Stream real incremental tokens with pre-token failover and partial-stream protection."""
        if not candidates:
            raise AllCandidatesFailedError(
                "No candidate models provided.",
                models_attempted=[],
                fallback_events=[],
                retry_count=0,
            )

        models_attempted: List[str] = []
        fallback_events: List[FallbackEvent] = []
        retry_count = 0
        blocked_providers: Set[ProviderId] = set()
        rate_limited_providers: Set[ProviderId] = set()
        deferred_candidates: List[RoutedCandidate] = []
        last_error: Optional[ProviderExecutionError] = None

        async def _run_stream_pass(
            pass_candidates: List[RoutedCandidate], *, allow_defer: bool
        ) -> Optional[FailoverExecutionResult]:
            nonlocal retry_count, last_error
            for idx, candidate in enumerate(pass_candidates):
                if cancel_event and cancel_event.is_set():
                    raise ExecutionCancelledError("Execution cancelled by user.")

                model_id = candidate.model.model_id
                provider = candidate.model.provider

                if provider in blocked_providers:
                    continue

                if allow_defer and provider in rate_limited_providers:
                    has_alt_provider = any(
                        c.model.provider not in rate_limited_providers
                        and c.model.provider not in blocked_providers
                        for c in pass_candidates[idx + 1 :]
                    )
                    if has_alt_provider:
                        deferred_candidates.append(candidate)
                        continue

                adapter = self._adapter_resolver(provider)
                req = ChatCompletionRequest(
                    model_id=model_id,
                    messages=base_request.messages,
                    temperature=base_request.temperature,
                    max_tokens=base_request.max_tokens,
                    extra_params={**candidate.model.api_config, **base_request.extra_params},
                )

                max_attempts = 1 + self._max_same_model_retries
                for same_model_try in range(max_attempts):
                    if cancel_event and cancel_event.is_set():
                        raise ExecutionCancelledError("Execution cancelled by user.")

                    if model_id not in models_attempted:
                        models_attempted.append(model_id)

                    if on_event:
                        await on_event(
                            "executing",
                            candidate,
                            None,
                            f"Streaming {candidate.model.display_name} via {candidate.provider_config.display_name}…",
                        )

                    emitted_chunks: List[str] = []
                    started = time.perf_counter()

                    try:
                        stream_iter = adapter.stream_chat_completion(
                            candidate.provider_config, req
                        ).__aiter__()
                        while True:
                            if cancel_event and cancel_event.is_set():
                                raise ExecutionCancelledError("Execution cancelled by user.")
                            try:
                                chunk = await asyncio.wait_for(
                                    stream_iter.__anext__(),
                                    timeout=self._per_model_timeout,
                                )
                            except StopAsyncIteration:
                                break

                            if cancel_event and cancel_event.is_set():
                                raise ExecutionCancelledError("Execution cancelled by user.")

                            if chunk:
                                emitted_chunks.append(chunk)
                                await on_chunk(chunk, candidate)

                        latency_ms = (time.perf_counter() - started) * 1000.0
                        full_text = "".join(emitted_chunks)
                        if not full_text:
                            raise ProviderExecutionError(
                                kind=ProviderErrorKind.UNAVAILABLE,
                                provider=provider,
                                retryable=True,
                                message=f"{candidate.model.display_name} stream returned empty output.",
                            )

                        await self._circuit_breaker.record_success(
                            model_id, provider, latency_ms
                        )
                        return FailoverExecutionResult(
                            response=ChatCompletionResponse(
                                content=full_text,
                                model_id=model_id,
                                provider=provider,
                                latency_ms=latency_ms,
                            ),
                            candidate=candidate,
                            models_attempted=models_attempted,
                            fallback_events=fallback_events,
                            retry_count=retry_count,
                        )
                    except asyncio.TimeoutError:
                        exc = ProviderExecutionError(
                            kind=ProviderErrorKind.TIMEOUT,
                            provider=provider,
                            retryable=True,
                            message=f"{candidate.model.display_name} stream timed out.",
                        )
                    except ProviderExecutionError as provider_exc:
                        exc = provider_exc

                    last_error = exc
                    await self._circuit_breaker.record_failure(
                        model_id, provider, exc.kind, exc.message
                    )

                    # If partial tokens were already sent to the user, do NOT splice another model's text
                    if emitted_chunks:
                        raise PartialStreamInterruptedError(
                            exc.message,
                            partial_content="".join(emitted_chunks),
                            candidate=candidate,
                            models_attempted=models_attempted,
                            fallback_events=fallback_events,
                            retry_count=retry_count,
                            error_kind=exc.kind,
                        )

                    if exc.kind == ProviderErrorKind.BAD_REQUEST:
                        raise AllCandidatesFailedError(
                            exc.message,
                            models_attempted=models_attempted,
                            fallback_events=fallback_events,
                            retry_count=retry_count,
                            last_error_kind=exc.kind,
                        )

                    if exc.kind in (
                        ProviderErrorKind.INVALID_CREDENTIALS,
                        ProviderErrorKind.QUOTA_EXHAUSTED,
                    ):
                        blocked_providers.add(provider)
                        break

                    if exc.kind == ProviderErrorKind.RATE_LIMITED:
                        rate_limited_providers.add(provider)
                        break

                    if exc.retryable and same_model_try < self._max_same_model_retries:
                        retry_count += 1
                        await self._sleep_with_cancel(
                            self._compute_backoff(same_model_try), cancel_event
                        )
                        continue
                    break

                next_candidate = self._next_eligible_candidate(
                    pass_candidates[idx + 1 :],
                    blocked_providers,
                    rate_limited_providers,
                    deferred_candidates if allow_defer else None,
                )
                if next_candidate is not None and last_error is not None:
                    retry_count += 1
                    fb_event = FallbackEvent(
                        from_model_id=model_id,
                        to_model_id=next_candidate.model.model_id,
                        provider=provider.value,
                        reason=last_error.message,
                        classification=last_error.kind.value,
                        attempt=len(fallback_events) + 1,
                        timestamp=datetime.now(timezone.utc).isoformat(),
                    )
                    fallback_events.append(fb_event)
                    if on_event:
                        await on_event(
                            "failover",
                            next_candidate,
                            fb_event,
                            f"Failover from {candidate.model.display_name} to {next_candidate.model.display_name} ({last_error.kind.value}).",
                        )
            return None

        primary_result = await _run_stream_pass(candidates, allow_defer=True)
        if primary_result is not None:
            return primary_result

        if deferred_candidates:
            deferred_result = await _run_stream_pass(deferred_candidates, allow_defer=False)
            if deferred_result is not None:
                return deferred_result

        raise AllCandidatesFailedError(
            last_error.message if last_error else "All compatible models failed.",
            models_attempted=models_attempted,
            fallback_events=fallback_events,
            retry_count=retry_count,
            last_error_kind=last_error.kind if last_error else ProviderErrorKind.UNKNOWN,
        )
