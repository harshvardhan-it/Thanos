"""Chat orchestration REST, NDJSON streaming, WebSocket, cancellation, and observability endpoints."""

import asyncio
import json
import uuid

from fastapi import APIRouter, Depends, HTTPException, Request, WebSocket, WebSocketDisconnect, status
from fastapi.responses import StreamingResponse
from pydantic import ValidationError

from app.conversations.service import ConversationNotFoundError
from app.core.auth import (
    authenticate_websocket,
    require_authenticated,
    resolve_user_id,
    resolve_ws_user_id,
)
from app.core.usage import UsageLimitExceeded, get_limiter_from_scope
from app.orchestration.engine import (
    DuplicateExecutionError,
    OrchestrationEngine,
    get_active_executions,
)
from app.orchestration.failover_manager import ExecutionCancelledError
from app.orchestration.task_router import IncompatibleModelError, RoutingError
from app.schemas.execution import ChatExecuteRequest, ChatExecuteResponse

MAX_WS_PAYLOAD_BYTES = 512 * 1024

router = APIRouter(tags=["orchestration"])


def get_orchestration_engine() -> OrchestrationEngine:
    return OrchestrationEngine()


def enforce_chat_usage(
    request: Request,
    owner_id: str = Depends(resolve_user_id),
) -> None:
    """Enforce per-user/per-IP/global inference quotas before a chat starts."""
    try:
        get_limiter_from_scope(request.scope).check_chat(
            owner_id,
            request.client.host if request.client else "unknown",
        )
    except UsageLimitExceeded as exc:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Usage limit reached. Please wait before retrying.",
            headers={"Retry-After": str(exc.retry_after)},
        ) from exc


def _websocket_usage_error(
    websocket: WebSocket,
    owner_id: str,
) -> str | None:
    try:
        get_limiter_from_scope(websocket.scope).check_chat(
            owner_id,
            websocket.client.host if websocket.client else "unknown",
        )
    except UsageLimitExceeded as exc:
        return json.dumps(
            {
                "type": "error",
                "error": "Usage limit reached. Please wait before retrying.",
                "retry_after": exc.retry_after,
            }
        )
    return None


@router.post(
    "/api/chat/execute",
    response_model=ChatExecuteResponse,
    dependencies=[
        Depends(require_authenticated),
        Depends(enforce_chat_usage),
    ],
)
async def execute_chat(
    payload: ChatExecuteRequest,
    owner_id: str = Depends(resolve_user_id),
) -> ChatExecuteResponse:
    """Execute a chat request through the full orchestration engine."""
    engine = get_orchestration_engine()
    try:
        return await engine.execute(payload, owner_id=owner_id)
    except ConversationNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except DuplicateExecutionError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    except IncompatibleModelError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    except RoutingError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except ExecutionCancelledError as exc:
        raise HTTPException(status_code=499, detail=str(exc)) from exc


@router.post(
    "/api/chat/stream",
    dependencies=[
        Depends(require_authenticated),
        Depends(enforce_chat_usage),
    ],
)
async def stream_chat(
    payload: ChatExecuteRequest,
    http_request: Request,
    owner_id: str = Depends(resolve_user_id),
) -> StreamingResponse:
    """Stream structured ExecutionEvent NDJSON lines with incremental tokens and disconnect recovery."""
    engine = get_orchestration_engine()
    exec_id = f"exec-{uuid.uuid4().hex[:12]}"

    async def event_generator():
        try:
            async for event in engine.stream_events(
                payload, execution_id=exec_id, stream_tokens=True, owner_id=owner_id
            ):
                if await http_request.is_disconnected():
                    get_active_executions().cancel(exec_id)
                    break
                yield event.model_dump_json() + "\n"
        except (DuplicateExecutionError, ConversationNotFoundError) as exc:
            yield json.dumps(
                {
                    "type": "error",
                    "execution_id": exec_id,
                    "error": str(exc),
                    "telemetry": {
                        "execution_id": exec_id,
                        "stage": "failed",
                        "active_stones": [],
                        "fallback_events": [],
                        "status_message": str(exc),
                    },
                }
            ) + "\n"
        finally:
            if await http_request.is_disconnected():
                get_active_executions().cancel(exec_id)

    return StreamingResponse(event_generator(), media_type="application/x-ndjson")


@router.post(
    "/api/chat/stop/{execution_id}",
    dependencies=[Depends(require_authenticated)],
)
async def stop_execution(execution_id: str) -> dict[str, object]:
    """Cancel an in-flight execution by ID."""
    cancelled = get_active_executions().cancel(execution_id)
    return {"execution_id": execution_id, "cancelled": cancelled}


@router.websocket("/api/ws/chat")
async def websocket_chat(websocket: WebSocket) -> None:
    """WebSocket execution channel supporting incremental token streaming and cancellation."""
    try:
        claims = authenticate_websocket(websocket)
        owner_id = resolve_ws_user_id(websocket, claims)
    except HTTPException:
        await websocket.close(code=1008)
        return
    await websocket.accept()
    engine = get_orchestration_engine()
    active_task: asyncio.Task[None] | None = None
    active_exec_id: str | None = None

    try:
        while True:
            raw = await websocket.receive_text()
            if len(raw.encode("utf-8")) > MAX_WS_PAYLOAD_BYTES:
                await websocket.send_text(
                    json.dumps({"type": "error", "error": "Payload exceeds size limit."})
                )
                continue

            try:
                data = json.loads(raw)
            except json.JSONDecodeError:
                await websocket.send_text(
                    json.dumps({"type": "error", "error": "Malformed JSON frame."})
                )
                continue

            if not isinstance(data, dict):
                await websocket.send_text(
                    json.dumps({"type": "error", "error": "Expected JSON object payload."})
                )
                continue

            if data.get("action") == "stop":
                target_id = data.get("execution_id") or active_exec_id
                if target_id:
                    get_active_executions().cancel(str(target_id))
                continue

            try:
                req = ChatExecuteRequest(**data)
            except ValidationError:
                await websocket.send_text(
                    json.dumps({"type": "error", "error": "Invalid request schema."})
                )
                continue

            usage_error = _websocket_usage_error(websocket, owner_id)
            if usage_error:
                await websocket.send_text(usage_error)
                continue

            active_exec_id = str(data.get("execution_id") or f"exec-{uuid.uuid4().hex[:12]}")

            async def run_stream(bound_req: ChatExecuteRequest, bound_id: str) -> None:
                try:
                    async for ev in engine.stream_events(
                        bound_req, execution_id=bound_id, stream_tokens=True, owner_id=owner_id
                    ):
                        await websocket.send_text(ev.model_dump_json())
                except (DuplicateExecutionError, ConversationNotFoundError) as exc:
                    await websocket.send_text(
                        json.dumps({"type": "error", "execution_id": bound_id, "error": str(exc)})
                    )

            active_task = asyncio.create_task(run_stream(req, active_exec_id))
    except WebSocketDisconnect:
        if active_exec_id:
            get_active_executions().cancel(active_exec_id)
        if active_task and not active_task.done():
            active_task.cancel()
