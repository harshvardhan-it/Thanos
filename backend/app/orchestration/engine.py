"""OrchestrationEngine coordinating detection, routing, streaming, failover, synthesis, persistence, and logs."""

import asyncio
from datetime import datetime, timezone
import hashlib
import json
import time
from typing import Any, AsyncIterator, Callable, Dict, List, Optional
import uuid

from app.conversations.service import ConversationService
from app.core.auth import DEFAULT_LOCAL_USER_ID
from app.core.database import get_db_connection
from app.orchestration.capability_detector import CapabilityDetector
from app.orchestration.circuit_breaker import CircuitBreakerManager
from app.orchestration.failover_manager import (
    AllCandidatesFailedError,
    ExecutionCancelledError,
    FailoverManager,
    PartialStreamInterruptedError,
)
from app.orchestration.synthesizer import ParallelModelOutput, ResponseSynthesizer
from app.orchestration.task_router import RoutedCandidate, RoutingError, TaskRouter
from app.providers import get_provider_adapter
from app.providers.base import (
    BaseProvider,
    ChatCompletionRequest,
    ChatMessagePayload,
    ProviderErrorKind,
    ProviderExecutionError,
)
from app.providers.config_manager import ProviderConfigManager
from app.registry.service import ModelRegistryService
from app.schemas.execution import (
    ChatExecuteRequest,
    ChatExecuteResponse,
    ExecutionEvent,
    ExecutionLogRecord,
    ExecutionStage,
    ExecutionTelemetry,
    FallbackEvent,
)
from app.schemas.providers import ProviderId


class DuplicateExecutionError(RuntimeError):
    """Raised when an identical client_request_id is already active or recently completed."""


class ActiveExecutionRegistry:
    """Tracks in-flight execution cancellation events and duplicate request guards."""

    def __init__(self) -> None:
        self._cancel_events: Dict[str, asyncio.Event] = {}
        self._active_client_requests: Dict[str, str] = {}

    def register(
        self, execution_id: str, client_request_id: Optional[str] = None
    ) -> asyncio.Event:
        if client_request_id:
            if client_request_id in self._active_client_requests:
                raise DuplicateExecutionError(
                    f"Duplicate submission ignored: request '{client_request_id}' is already executing."
                )
            self._active_client_requests[client_request_id] = execution_id
        event = asyncio.Event()
        self._cancel_events[execution_id] = event
        return event

    def cancel(self, execution_id: str) -> bool:
        event = self._cancel_events.get(execution_id)
        if not event:
            return False
        event.set()
        return True

    def unregister(
        self, execution_id: str, client_request_id: Optional[str] = None
    ) -> None:
        self._cancel_events.pop(execution_id, None)
        if client_request_id and self._active_client_requests.get(client_request_id) == execution_id:
            self._active_client_requests.pop(client_request_id, None)


_ACTIVE_EXECUTIONS = ActiveExecutionRegistry()


def get_active_executions() -> ActiveExecutionRegistry:
    return _ACTIVE_EXECUTIONS


class OrchestrationEngine:
    """End-to-end backend orchestrator driving real execution states, streaming, and persistence."""

    def __init__(
        self,
        *,
        detector: Optional[CapabilityDetector] = None,
        circuit_breaker: Optional[CircuitBreakerManager] = None,
        provider_manager: Optional[ProviderConfigManager] = None,
        registry: Optional[ModelRegistryService] = None,
        router: Optional[TaskRouter] = None,
        failover_manager: Optional[FailoverManager] = None,
        synthesizer: Optional[ResponseSynthesizer] = None,
        conversation_service: Optional[ConversationService] = None,
        adapter_resolver: Callable[[ProviderId], BaseProvider] = get_provider_adapter,
    ) -> None:
        self._provider_manager = provider_manager or ProviderConfigManager()
        self._registry = registry or ModelRegistryService(self._provider_manager)
        self._circuit_breaker = circuit_breaker or CircuitBreakerManager()
        self._detector = detector or CapabilityDetector()
        self._router = router or TaskRouter(
            self._registry, self._provider_manager, self._circuit_breaker
        )
        self._adapter_resolver = adapter_resolver
        self._failover = failover_manager or FailoverManager(
            self._circuit_breaker, adapter_resolver=adapter_resolver
        )
        self._synthesizer = synthesizer or ResponseSynthesizer(
            adapter_resolver=adapter_resolver
        )
        self._conversations = conversation_service or ConversationService()

    @staticmethod
    def _prompt_reference(prompt: str) -> str:
        digest = hashlib.sha256(prompt.encode("utf-8")).hexdigest()[:12]
        return f"sha256:{digest} (chars={len(prompt)})"

    @staticmethod
    def _build_messages(request: ChatExecuteRequest) -> List[ChatMessagePayload]:
        messages: List[ChatMessagePayload] = [
            ChatMessagePayload(role=turn.role, content=turn.content)
            for turn in request.history
            if turn.content.strip()
        ]

        text_parts = [request.prompt]
        image_urls: List[str] = []
        for att in request.attachments:
            if att.image_data_url:
                image_urls.append(att.image_data_url)
            elif att.text_content:
                text_parts.append(f"\n[Attached file: {att.name}]\n{att.text_content}")
            else:
                text_parts.append(f"\n[Attached file: {att.name} ({att.size_bytes} bytes)]")

        combined_text = "\n".join(text_parts)
        if image_urls:
            content_blocks: List[Dict[str, Any]] = [{"type": "text", "text": combined_text}]
            for url in image_urls:
                content_blocks.append({"type": "image_url", "image_url": {"url": url}})
            messages.append(ChatMessagePayload(role="user", content=content_blocks))
        else:
            messages.append(ChatMessagePayload(role="user", content=combined_text))

        return messages

    async def _log_execution(
        self,
        *,
        execution_id: str,
        conversation_id: Optional[str],
        message_id: Optional[str],
        request: ChatExecuteRequest,
        capabilities: List[str],
        stones: List[str],
        models_attempted: List[str],
        selected_model_id: Optional[str],
        actual_model_id: Optional[str],
        provider: Optional[str],
        status: str,
        retry_count: int,
        fallback_events: List[FallbackEvent],
        synthesis_status: str,
        error_classification: Optional[str],
        error_detail: Optional[str],
        latency_ms: float,
    ) -> None:
        now = datetime.now(timezone.utc).isoformat()
        async with get_db_connection() as conn:
            await conn.execute(
                """
                INSERT INTO execution_logs (
                    id, conversation_id, message_id, prompt_ref, capabilities_json,
                    stones_json, models_attempted_json, selected_model_id, actual_model_id,
                    provider, status, retry_count, fallback_events_json, synthesis_status,
                    error_classification, error_detail, latency_ms, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                """,
                (
                    execution_id,
                    conversation_id,
                    message_id,
                    self._prompt_reference(request.prompt),
                    json.dumps(capabilities),
                    json.dumps(stones),
                    json.dumps(models_attempted),
                    selected_model_id,
                    actual_model_id,
                    provider,
                    status,
                    retry_count,
                    json.dumps([e.model_dump() for e in fallback_events]),
                    synthesis_status,
                    error_classification,
                    (error_detail or "")[:400] if error_detail else None,
                    latency_ms,
                    now,
                ),
            )
            await conn.commit()

    async def stream_events(
        self,
        request: ChatExecuteRequest,
        *,
        execution_id: Optional[str] = None,
        stream_tokens: bool = True,
        owner_id: str = DEFAULT_LOCAL_USER_ID,
    ) -> AsyncIterator[ExecutionEvent]:
        exec_id = execution_id or f"exec-{uuid.uuid4().hex[:12]}"
        cancel_event = _ACTIVE_EXECUTIONS.register(exec_id, request.client_request_id)
        started = time.perf_counter()

        models_attempted: List[str] = []
        fallback_events: List[FallbackEvent] = []
        retry_count = 0
        selected_model_id: Optional[str] = None
        actual_model_id: Optional[str] = None
        actual_provider: Optional[str] = None
        synthesis_status = "not_applicable"
        capabilities_str: List[str] = []
        stones_str: List[str] = []
        analysis_capabilities: List[Any] = []
        analysis_stones: List[Any] = []
        conv_id: Optional[str] = request.conversation_id
        assistant_msg_id: Optional[str] = None
        exec_task: Optional[asyncio.Task[Any]] = None

        try:
            is_regenerate = bool(request.replace_assistant_message_id and request.conversation_id)
            if request.persist_conversation:
                conv_id = await self._conversations.ensure_conversation(
                    conversation_id=request.conversation_id,
                    initial_prompt=request.prompt,
                    mode=request.mode,
                    selected_model_id=request.selected_model_id,
                    owner_id=owner_id,
                )
                if not is_regenerate:
                    await self._conversations.append_message(
                        conversation_id=conv_id,
                        role="user",
                        content=request.prompt,
                        attachments=[a.model_dump(exclude={"text_content", "image_data_url"}) for a in request.attachments],
                        execution_id=exec_id,
                    )

            # 1. Analyzing
            history_chars = sum(len(t.content) for t in request.history)
            analysis = self._detector.analyze(
                request.prompt,
                attachments=request.attachments,
                preferred_stone=None if request.use_all_stones else request.preferred_stone,
                history_chars=history_chars,
                use_all_stones=request.use_all_stones,
            )
            analysis_capabilities = list(analysis.capabilities)
            analysis_stones = list(analysis.stones)
            capabilities_str = [c.value for c in analysis.capabilities]
            stones_str = [s.value for s in analysis.stones]

            yield ExecutionEvent(
                type="stage",
                execution_id=exec_id,
                telemetry=ExecutionTelemetry(
                    execution_id=exec_id,
                    conversation_id=conv_id,
                    stage=ExecutionStage.ANALYZING,
                    capabilities=analysis.capabilities,
                    active_stones=analysis.stones,
                    status_message=(
                        analysis.parallel_reason
                        if request.use_all_stones and analysis.parallel_reason
                        else f"Detected capabilities: {', '.join(capabilities_str)}."
                    ),
                ),
            )

            if cancel_event.is_set():
                raise ExecutionCancelledError("Execution cancelled by user.")

            # 2. Routing & Channeling
            plan = await self._router.route(
                analysis,
                mode=request.mode,
                selected_model_id=request.selected_model_id,
                use_all_stones=request.use_all_stones,
            )
            primary = plan.candidates[0]
            selected_model_id = primary.model.model_id
            parallel_names = [c.model.display_name for c in plan.parallel_candidates]

            yield ExecutionEvent(
                type="stage",
                execution_id=exec_id,
                telemetry=ExecutionTelemetry(
                    execution_id=exec_id,
                    conversation_id=conv_id,
                    stage=ExecutionStage.CHANNELING,
                    capabilities=analysis.capabilities,
                    active_stones=analysis.stones,
                    selected_model_id=primary.model.model_id,
                    selected_model_name=primary.model.display_name,
                    provider=primary.model.provider.value,
                    parallel_models=parallel_names,
                    status_message=(
                        f"Channeling {len(plan.parallel_candidates)} models in parallel…"
                        if plan.parallel_candidates
                        else f"Channeling {primary.model.display_name} ({primary.model.provider.value})…"
                    ),
                ),
            )

            if cancel_event.is_set():
                raise ExecutionCancelledError("Execution cancelled by user.")

            base_req = ChatCompletionRequest(
                model_id=primary.model.model_id,
                messages=self._build_messages(request),
                temperature=request.temperature,
                max_tokens=request.max_tokens,
            )

            # 3. Execute (Parallel multi-model OR Single/Failover chain)
            if plan.parallel_candidates:
                yield ExecutionEvent(
                    type="stage",
                    execution_id=exec_id,
                    telemetry=ExecutionTelemetry(
                        execution_id=exec_id,
                        conversation_id=conv_id,
                        stage=ExecutionStage.EXECUTING,
                        capabilities=analysis.capabilities,
                        active_stones=analysis.stones,
                        selected_model_id=primary.model.model_id,
                        selected_model_name=primary.model.display_name,
                        provider=primary.model.provider.value,
                        parallel_models=parallel_names,
                        status_message=f"Running {len(plan.parallel_candidates)} models concurrently…",
                    ),
                )

                outputs = await self._execute_parallel(
                    plan.parallel_candidates, base_req, cancel_event
                )
                models_attempted = [c.model.model_id for c in plan.parallel_candidates]
                successes = [o for o in outputs if o.response is not None]

                if not successes:
                    remaining = [
                        c for c in plan.candidates if c not in plan.parallel_candidates
                    ]
                    if remaining:
                        queue: asyncio.Queue[ExecutionEvent] = asyncio.Queue()

                        async def on_fb_event(
                            stage_name: str,
                            cand: RoutedCandidate,
                            fb: Optional[FallbackEvent],
                            msg: str,
                        ) -> None:
                            if fb:
                                fallback_events.append(fb)
                            await queue.put(
                                ExecutionEvent(
                                    type="stage",
                                    execution_id=exec_id,
                                    telemetry=ExecutionTelemetry(
                                        execution_id=exec_id,
                                        conversation_id=conv_id,
                                        stage=ExecutionStage(stage_name),
                                        capabilities=analysis.capabilities,
                                        active_stones=analysis.stones,
                                        selected_model_id=cand.model.model_id,
                                        selected_model_name=cand.model.display_name,
                                        provider=cand.model.provider.value,
                                        fallback_events=list(fallback_events),
                                        status_message=msg,
                                    ),
                                )
                            )

                        fb_result = await self._failover.execute_with_failover(
                            remaining,
                            base_req,
                            on_event=on_fb_event,
                            cancel_event=cancel_event,
                        )
                        while not queue.empty():
                            yield await queue.get()

                        final_content = fb_result.response.content
                        actual_model_id = fb_result.candidate.model.model_id
                        actual_provider = fb_result.candidate.model.provider.value
                        models_attempted.extend(fb_result.models_attempted)
                        retry_count = fb_result.retry_count
                        synthesis_status = "fallback_single_model"
                        chosen_candidate = fb_result.candidate
                    else:
                        first_err = outputs[0].error if outputs else "All parallel models failed."
                        raise AllCandidatesFailedError(
                            first_err or "All parallel models failed.",
                            models_attempted=models_attempted,
                            fallback_events=fallback_events,
                            retry_count=0,
                            last_error_kind=ProviderErrorKind.UNAVAILABLE,
                        )
                else:
                    synth = await self._synthesizer.synthesize(request.prompt, outputs)
                    final_content = synth.content
                    synthesis_status = synth.synthesis_status
                    chosen_candidate = synth.primary_candidate
                    actual_model_id = chosen_candidate.model.model_id
                    actual_provider = chosen_candidate.model.provider.value
                    parallel_names = synth.successful_models
            else:
                queue = asyncio.Queue()

                async def on_stage_event(
                    stage_name: str,
                    cand: RoutedCandidate,
                    fb: Optional[FallbackEvent],
                    msg: str,
                ) -> None:
                    if fb and fb not in fallback_events:
                        fallback_events.append(fb)
                    await queue.put(
                        ExecutionEvent(
                            type="stage",
                            execution_id=exec_id,
                            telemetry=ExecutionTelemetry(
                                execution_id=exec_id,
                                conversation_id=conv_id,
                                stage=ExecutionStage(stage_name),
                                capabilities=analysis.capabilities,
                                active_stones=analysis.stones,
                                selected_model_id=cand.model.model_id,
                                selected_model_name=cand.model.display_name,
                                provider=cand.model.provider.value,
                                fallback_events=list(fallback_events),
                                status_message=msg,
                            ),
                        )
                    )

                async def on_chunk(text: str, cand: RoutedCandidate) -> None:
                    await queue.put(
                        ExecutionEvent(
                            type="chunk",
                            execution_id=exec_id,
                            chunk=text,
                            telemetry=ExecutionTelemetry(
                                execution_id=exec_id,
                                conversation_id=conv_id,
                                stage=ExecutionStage.EXECUTING,
                                capabilities=analysis.capabilities,
                                active_stones=analysis.stones,
                                selected_model_id=cand.model.model_id,
                                selected_model_name=cand.model.display_name,
                                provider=cand.model.provider.value,
                                fallback_events=list(fallback_events),
                                status_message=f"Streaming from {cand.model.display_name}…",
                            ),
                        )
                    )

                if stream_tokens:
                    exec_task = asyncio.create_task(
                        self._failover.stream_with_failover(
                            plan.candidates,
                            base_req,
                            on_chunk=on_chunk,
                            on_event=on_stage_event,
                            cancel_event=cancel_event,
                        )
                    )
                else:
                    exec_task = asyncio.create_task(
                        self._failover.execute_with_failover(
                            plan.candidates,
                            base_req,
                            on_event=on_stage_event,
                            cancel_event=cancel_event,
                        )
                    )

                exec_task.add_done_callback(
                    lambda t: None if t.cancelled() else t.exception()
                )

                while not exec_task.done():
                    try:
                        ev = await asyncio.wait_for(queue.get(), timeout=0.05)
                        yield ev
                    except asyncio.TimeoutError:
                        continue

                while not queue.empty():
                    yield await queue.get()

                fb_result = await exec_task
                final_content = fb_result.response.content
                chosen_candidate = fb_result.candidate
                actual_model_id = chosen_candidate.model.model_id
                actual_provider = chosen_candidate.model.provider.value
                models_attempted = fb_result.models_attempted
                fallback_events = fb_result.fallback_events
                retry_count = fb_result.retry_count
                synthesis_status = "not_applicable"

            latency_ms = (time.perf_counter() - started) * 1000.0

            if request.persist_conversation and conv_id:
                meta_payload = {
                    "model_name": chosen_candidate.model.display_name,
                    "parallel_models": parallel_names,
                    "fallback_events": [e.model_dump() for e in fallback_events],
                    "synthesis_status": synthesis_status,
                    "latency_ms": latency_ms,
                }
                saved_msg = None
                if request.replace_assistant_message_id:
                    saved_msg = await self._conversations.replace_assistant_message(
                        conversation_id=conv_id,
                        target_message_id=request.replace_assistant_message_id,
                        content=final_content,
                        selected_model=selected_model_id,
                        actual_model=actual_model_id,
                        provider=actual_provider,
                        capabilities=capabilities_str,
                        stones=stones_str,
                        execution_id=exec_id,
                        execution_meta=meta_payload,
                    )
                if saved_msg is None:
                    saved_msg = await self._conversations.append_message(
                        conversation_id=conv_id,
                        role="assistant",
                        content=final_content,
                        selected_model=selected_model_id,
                        actual_model=actual_model_id,
                        provider=actual_provider,
                        capabilities=capabilities_str,
                        stones=stones_str,
                        execution_id=exec_id,
                        execution_meta=meta_payload,
                    )
                assistant_msg_id = saved_msg.id

            await self._log_execution(
                execution_id=exec_id,
                conversation_id=conv_id,
                message_id=assistant_msg_id,
                request=request,
                capabilities=capabilities_str,
                stones=stones_str,
                models_attempted=models_attempted,
                selected_model_id=selected_model_id,
                actual_model_id=actual_model_id,
                provider=actual_provider,
                status="snap_success",
                retry_count=retry_count,
                fallback_events=fallback_events,
                synthesis_status=synthesis_status,
                error_classification=None,
                error_detail=None,
                latency_ms=latency_ms,
            )

            # 4. Snap Success ONLY after verified backend completion
            yield ExecutionEvent(
                type="complete",
                execution_id=exec_id,
                content=final_content,
                telemetry=ExecutionTelemetry(
                    execution_id=exec_id,
                    conversation_id=conv_id,
                    stage=ExecutionStage.SNAP_SUCCESS,
                    capabilities=analysis.capabilities,
                    active_stones=analysis.stones,
                    selected_model_id=actual_model_id,
                    selected_model_name=chosen_candidate.model.display_name,
                    provider=actual_provider,
                    parallel_models=parallel_names,
                    fallback_events=fallback_events,
                    synthesis_status=synthesis_status,
                    status_message=f"Completed via {chosen_candidate.model.display_name}.",
                    latency_ms=latency_ms,
                ),
            )

        except PartialStreamInterruptedError as exc:
            latency_ms = (time.perf_counter() - started) * 1000.0
            if request.persist_conversation and conv_id:
                err_meta = {
                    "model_name": exc.candidate.model.display_name,
                    "fallback_events": [e.model_dump() for e in exc.fallback_events],
                    "partial_interrupted": True,
                    "error": str(exc),
                }
                saved_msg = None
                if request.replace_assistant_message_id:
                    saved_msg = await self._conversations.replace_assistant_message(
                        conversation_id=conv_id,
                        target_message_id=request.replace_assistant_message_id,
                        content=exc.partial_content,
                        selected_model=selected_model_id,
                        actual_model=exc.candidate.model.model_id,
                        provider=exc.candidate.model.provider.value,
                        capabilities=capabilities_str,
                        stones=stones_str,
                        execution_id=exec_id,
                        execution_meta=err_meta,
                    )
                if saved_msg is None:
                    saved_msg = await self._conversations.append_message(
                        conversation_id=conv_id,
                        role="assistant",
                        content=exc.partial_content,
                        selected_model=selected_model_id,
                        actual_model=exc.candidate.model.model_id,
                        provider=exc.candidate.model.provider.value,
                        capabilities=capabilities_str,
                        stones=stones_str,
                        execution_id=exec_id,
                        execution_meta=err_meta,
                    )
                assistant_msg_id = saved_msg.id

            await self._log_execution(
                execution_id=exec_id,
                conversation_id=conv_id,
                message_id=assistant_msg_id,
                request=request,
                capabilities=capabilities_str,
                stones=stones_str,
                models_attempted=exc.models_attempted,
                selected_model_id=selected_model_id,
                actual_model_id=exc.candidate.model.model_id,
                provider=exc.candidate.model.provider.value,
                status="partial_interrupted",
                retry_count=exc.retry_count,
                fallback_events=exc.fallback_events,
                synthesis_status="partial_interrupted",
                error_classification=exc.error_kind.value,
                error_detail=str(exc),
                latency_ms=latency_ms,
            )
            yield ExecutionEvent(
                type="error",
                execution_id=exec_id,
                content=exc.partial_content,
                error=f"Stream interrupted after partial response: {exc}",
                telemetry=ExecutionTelemetry(
                    execution_id=exec_id,
                    conversation_id=conv_id,
                    stage=ExecutionStage.FAILED,
                    selected_model_id=exc.candidate.model.model_id,
                    selected_model_name=exc.candidate.model.display_name,
                    provider=exc.candidate.model.provider.value,
                    fallback_events=exc.fallback_events,
                    status_message=f"Stream interrupted: {exc}",
                    latency_ms=latency_ms,
                ),
            )

        except ExecutionCancelledError as exc:
            latency_ms = (time.perf_counter() - started) * 1000.0
            await self._log_execution(
                execution_id=exec_id,
                conversation_id=conv_id,
                message_id=None,
                request=request,
                capabilities=capabilities_str,
                stones=stones_str,
                models_attempted=models_attempted,
                selected_model_id=selected_model_id,
                actual_model_id=None,
                provider=None,
                status="cancelled",
                retry_count=retry_count,
                fallback_events=fallback_events,
                synthesis_status=synthesis_status,
                error_classification="cancelled",
                error_detail=str(exc),
                latency_ms=latency_ms,
            )
            yield ExecutionEvent(
                type="cancelled",
                execution_id=exec_id,
                error=str(exc),
                telemetry=ExecutionTelemetry(
                    execution_id=exec_id,
                    conversation_id=conv_id,
                    stage=ExecutionStage.IDLE,
                    active_stones=[],
                    fallback_events=fallback_events,
                    status_message="Execution stopped.",
                    latency_ms=latency_ms,
                ),
            )

        except (RoutingError, AllCandidatesFailedError) as exc:
            latency_ms = (time.perf_counter() - started) * 1000.0
            err_kind = "routing_error"
            if isinstance(exc, AllCandidatesFailedError):
                models_attempted = exc.models_attempted
                fallback_events = exc.fallback_events
                retry_count = exc.retry_count
                err_kind = exc.last_error_kind.value if exc.last_error_kind else "execution_failed"

            if request.persist_conversation and conv_id:
                fail_meta = {
                    "fallback_events": [e.model_dump() for e in fallback_events],
                    "error": str(exc),
                }
                saved_msg = None
                if request.replace_assistant_message_id:
                    saved_msg = await self._conversations.replace_assistant_message(
                        conversation_id=conv_id,
                        target_message_id=request.replace_assistant_message_id,
                        content="",
                        selected_model=selected_model_id,
                        capabilities=capabilities_str,
                        stones=stones_str,
                        execution_id=exec_id,
                        execution_meta=fail_meta,
                    )
                if saved_msg is None:
                    saved_msg = await self._conversations.append_message(
                        conversation_id=conv_id,
                        role="assistant",
                        content="",
                        selected_model=selected_model_id,
                        capabilities=capabilities_str,
                        stones=stones_str,
                        execution_id=exec_id,
                        execution_meta=fail_meta,
                    )
                assistant_msg_id = saved_msg.id

            await self._log_execution(
                execution_id=exec_id,
                conversation_id=conv_id,
                message_id=assistant_msg_id,
                request=request,
                capabilities=capabilities_str,
                stones=stones_str,
                models_attempted=models_attempted,
                selected_model_id=selected_model_id,
                actual_model_id=None,
                provider=None,
                status="failed",
                retry_count=retry_count,
                fallback_events=fallback_events,
                synthesis_status=synthesis_status,
                error_classification=err_kind,
                error_detail=str(exc),
                latency_ms=latency_ms,
            )
            yield ExecutionEvent(
                type="error",
                execution_id=exec_id,
                error=str(exc),
                telemetry=ExecutionTelemetry(
                    execution_id=exec_id,
                    conversation_id=conv_id,
                    stage=ExecutionStage.FAILED,
                    capabilities=analysis_capabilities,
                    active_stones=analysis_stones,
                    fallback_events=fallback_events,
                    status_message=str(exc),
                    latency_ms=latency_ms,
                ),
            )
        finally:
            if exec_task is not None and not exec_task.done():
                exec_task.cancel()
            _ACTIVE_EXECUTIONS.unregister(exec_id, request.client_request_id)

    async def _execute_parallel(
        self,
        candidates: List[RoutedCandidate],
        base_request: ChatCompletionRequest,
        cancel_event: asyncio.Event,
    ) -> List[ParallelModelOutput]:
        async def run_one(candidate: RoutedCandidate) -> ParallelModelOutput:
            if cancel_event.is_set():
                return ParallelModelOutput(candidate=candidate, error="Cancelled")
            adapter = self._adapter_resolver(candidate.model.provider)
            req = ChatCompletionRequest(
                model_id=candidate.model.model_id,
                messages=base_request.messages,
                temperature=base_request.temperature,
                max_tokens=base_request.max_tokens,
                extra_params={**candidate.model.api_config, **base_request.extra_params},
            )
            try:
                resp = await asyncio.wait_for(
                    adapter.chat_completion(candidate.provider_config, req),
                    timeout=35.0,
                )
                await self._circuit_breaker.record_success(
                    candidate.model.model_id, candidate.model.provider, resp.latency_ms
                )
                return ParallelModelOutput(candidate=candidate, response=resp)
            except asyncio.TimeoutError:
                await self._circuit_breaker.record_failure(
                    candidate.model.model_id,
                    candidate.model.provider,
                    ProviderErrorKind.TIMEOUT,
                    "Parallel execution timed out",
                )
                return ParallelModelOutput(candidate=candidate, error="Timeout")
            except ProviderExecutionError as exc:
                await self._circuit_breaker.record_failure(
                    candidate.model.model_id,
                    candidate.model.provider,
                    exc.kind,
                    exc.message,
                )
                return ParallelModelOutput(candidate=candidate, error=exc.message)

        tasks = [asyncio.create_task(run_one(c)) for c in candidates]
        cancel_task = asyncio.create_task(cancel_event.wait())
        gather_task = asyncio.gather(*tasks, return_exceptions=False)

        done, _pending = await asyncio.wait(
            {gather_task, cancel_task},
            return_when=asyncio.FIRST_COMPLETED,
        )
        if cancel_task in done:
            for t in tasks:
                t.cancel()
            gather_task.cancel()
            raise ExecutionCancelledError("Parallel execution cancelled by user.")
        cancel_task.cancel()
        return await gather_task

    async def execute(
        self,
        request: ChatExecuteRequest,
        *,
        owner_id: str = DEFAULT_LOCAL_USER_ID,
    ) -> ChatExecuteResponse:
        final_event: Optional[ExecutionEvent] = None
        async for ev in self.stream_events(request, stream_tokens=False, owner_id=owner_id):
            final_event = ev

        if final_event is None or final_event.type == "error":
            detail = final_event.error if final_event else "Execution failed."
            raise RoutingError(detail or "Execution failed.")
        if final_event.type == "cancelled":
            raise ExecutionCancelledError(final_event.error or "Cancelled")

        return ChatExecuteResponse(
            execution_id=final_event.execution_id,
            conversation_id=final_event.telemetry.conversation_id,
            content=final_event.content or "",
            telemetry=final_event.telemetry,
        )


async def list_execution_logs(limit: int = 25) -> List[ExecutionLogRecord]:
    async with get_db_connection() as conn:
        cursor = await conn.execute(
            """
            SELECT * FROM execution_logs
            ORDER BY created_at DESC
            LIMIT ?;
            """,
            (limit,),
        )
        rows = await cursor.fetchall()

    records: List[ExecutionLogRecord] = []
    for r in rows:
        fb_raw = json.loads(r["fallback_events_json"] or "[]")
        records.append(
            ExecutionLogRecord(
                id=r["id"],
                conversation_id=r["conversation_id"],
                message_id=r["message_id"],
                prompt_ref=r["prompt_ref"] or "",
                capabilities=json.loads(r["capabilities_json"] or "[]"),
                stones=json.loads(r["stones_json"] or "[]"),
                models_attempted=json.loads(r["models_attempted_json"] or "[]"),
                selected_model_id=r["selected_model_id"],
                actual_model_id=r["actual_model_id"],
                provider=r["provider"],
                status=r["status"],
                retry_count=int(r["retry_count"] or 0),
                fallback_events=[FallbackEvent(**item) for item in fb_raw],
                synthesis_status=r["synthesis_status"] or "not_applicable",
                error_classification=r["error_classification"],
                error_detail=r["error_detail"],
                latency_ms=r["latency_ms"],
                created_at=r["created_at"],
            )
        )
    return records
