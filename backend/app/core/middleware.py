"""Security middleware: body/chunked size limits, content-type enforcement, and bounded rate limiting."""

from collections import defaultdict, deque
import time
from typing import Deque, Dict, Tuple

from fastapi import Request, Response
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.types import ASGIApp, Message, Receive, Scope, Send


class _PayloadTooLargeError(Exception):
    pass


class RequestSizeLimitMiddleware:
    """Pure ASGI middleware rejecting oversized Content-Length, chunked streams, and non-JSON API mutations."""

    def __init__(self, app: ASGIApp, max_bytes: int = 10 * 1024 * 1024) -> None:
        self.app = app
        self._max_bytes = max_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        headers = {k.lower(): v.decode("latin-1") for k, v in scope.get("headers", [])}
        method = str(scope.get("method", "GET")).upper()
        path = str(scope.get("path", ""))

        content_length_raw = headers.get(b"content-length")
        declared_length: int | None = None
        if content_length_raw is not None:
            try:
                declared_length = int(content_length_raw)
            except ValueError:
                resp = JSONResponse(status_code=400, content={"detail": "Invalid Content-Length header."})
                await resp(scope, receive, send)
                return
            if declared_length < 0:
                resp = JSONResponse(status_code=400, content={"detail": "Invalid negative Content-Length header."})
                await resp(scope, receive, send)
                return
            if declared_length > self._max_bytes:
                resp = JSONResponse(
                    status_code=413,
                    content={"detail": f"Request payload exceeds {self._max_bytes} bytes limit."},
                )
                await resp(scope, receive, send)
                return

        transfer_encoding = (headers.get(b"transfer-encoding") or "").lower()
        has_body = (declared_length is not None and declared_length > 0) or ("chunked" in transfer_encoding)
        if method in {"POST", "PUT", "PATCH"} and path.startswith("/api/") and has_body:
            ctype = (headers.get(b"content-type") or "").split(";")[0].strip().lower()
            if ctype and ctype != "application/json":
                resp = JSONResponse(
                    status_code=415,
                    content={"detail": "Unsupported Content-Type: expected application/json."},
                )
                await resp(scope, receive, send)
                return

        chunks: list[bytes] = []
        total_received = 0
        while True:
            message = await receive()
            if message["type"] == "http.request":
                body = message.get("body", b"")
                total_received += len(body)
                if total_received > self._max_bytes:
                    resp = JSONResponse(
                        status_code=413,
                        content={"detail": f"Request payload exceeds {self._max_bytes} bytes limit."},
                    )
                    await resp(scope, receive, send)
                    return
                if body:
                    chunks.append(body)
                if not message.get("more_body", False):
                    break
            elif message["type"] == "http.disconnect":
                break
            else:
                break

        full_body = b"".join(chunks)
        sent_body = False

        async def replay_receive() -> Message:
            nonlocal sent_body
            if not sent_body:
                sent_body = True
                return {"type": "http.request", "body": full_body, "more_body": False}
            return await receive()

        await self.app(scope, replay_receive, send)


class SlidingWindowRateLimitMiddleware(BaseHTTPMiddleware):
    """Protects execution and provider-test endpoints from accidental loops or abuse."""

    def __init__(
        self, app: ASGIApp, max_requests_per_minute: int = 120, max_tracked_clients: int = 4096
    ) -> None:
        super().__init__(app)
        self._limit = max_requests_per_minute
        self._max_clients = max_tracked_clients
        self._hits: Dict[str, Deque[float]] = defaultdict(deque)

    def _is_rate_limited_path(self, path: str, method: str) -> bool:
        if method != "POST":
            return False
        return (
            path.startswith("/api/chat/execute")
            or path.startswith("/api/chat/stream")
            or path.endswith("/test")
        )

    def _prune_stale_clients(self, cutoff: float) -> None:
        if len(self._hits) <= self._max_clients:
            return
        empty_keys = [k for k, q in self._hits.items() if not q or q[-1] < cutoff]
        for k in empty_keys:
            self._hits.pop(k, None)
        while len(self._hits) > self._max_clients:
            oldest_key = next(iter(self._hits))
            self._hits.pop(oldest_key, None)

    async def dispatch(
        self, request: Request, call_next: RequestResponseEndpoint
    ) -> Response:
        if self._limit <= 0 or not self._is_rate_limited_path(request.url.path, request.method):
            return await call_next(request)

        client_ip = request.client.host if request.client else "unknown"
        now = time.monotonic()
        cutoff = now - 60.0
        self._prune_stale_clients(cutoff)
        bucket = self._hits[client_ip]
        while bucket and bucket[0] < cutoff:
            bucket.popleft()

        if len(bucket) >= self._limit:
            return JSONResponse(
                status_code=429,
                content={"detail": "Too many requests. Please wait before retrying."},
            )

        bucket.append(now)
        return await call_next(request)
