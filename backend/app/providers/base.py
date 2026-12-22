"""Provider abstraction and unified OpenAI-compatible HTTP transport helpers."""

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from enum import Enum
import json
import re
import time
from typing import Any, AsyncIterator, Dict, List, Optional

import httpx

from app.core.config import get_settings
from app.core.security import ProviderUrlValidationError, validate_provider_base_url
from app.providers.config_manager import ResolvedProviderConfig
from app.naming import clean_display_name
from app.schemas.providers import (
    ConnectivityStatus,
    DiscoveredModel,
    ProviderId,
    ProviderTestResponse,
)


class ProviderErrorKind(str, Enum):
    INVALID_CREDENTIALS = "invalid_credentials"
    RATE_LIMITED = "rate_limited"
    QUOTA_EXHAUSTED = "quota_exhausted"
    TIMEOUT = "timeout"
    UNAVAILABLE = "unavailable"
    UNSUPPORTED_CAPABILITY = "unsupported_capability"
    BAD_REQUEST = "bad_request"
    UNKNOWN = "unknown"


class ProviderExecutionError(RuntimeError):
    """Normalized provider failure carrying classification without exposing secrets."""

    def __init__(
        self,
        *,
        kind: ProviderErrorKind,
        provider: ProviderId,
        message: str,
        status_code: Optional[int] = None,
        retryable: bool = False,
    ) -> None:
        super().__init__(message)
        self.kind = kind
        self.provider = provider
        self.message = message
        self.status_code = status_code
        self.retryable = retryable


@dataclass
class ChatMessagePayload:
    role: str
    content: Any


@dataclass
class ChatCompletionRequest:
    model_id: str
    messages: List[ChatMessagePayload]
    temperature: Optional[float] = None
    max_tokens: Optional[int] = None
    extra_params: Dict[str, Any] = field(default_factory=dict)


@dataclass
class ChatCompletionResponse:
    content: str
    model_id: str
    provider: ProviderId
    latency_ms: float
    finish_reason: Optional[str] = None
    usage: Dict[str, Any] = field(default_factory=dict)


class BaseProvider(ABC):
    """Abstract base class for hosted AI provider adapters."""

    provider_id: ProviderId

    def __init__(self, timeout_seconds: float = 30.0) -> None:
        self._timeout = timeout_seconds

    def _default_headers(self, config: ResolvedProviderConfig) -> Dict[str, str]:
        return {
            "Authorization": f"Bearer {config.api_key}",
            "Content-Type": "application/json",
        }

    @staticmethod
    def classify_http_error(
        provider: ProviderId,
        status_code: int,
        detail: str = "",
    ) -> ProviderExecutionError:
        lower = detail.lower()
        if status_code in (401, 403):
            return ProviderExecutionError(
                kind=ProviderErrorKind.INVALID_CREDENTIALS,
                provider=provider,
                status_code=status_code,
                retryable=False,
                message=f"{provider.value} rejected credentials (HTTP {status_code}).",
            )
        if status_code == 402:
            return ProviderExecutionError(
                kind=ProviderErrorKind.QUOTA_EXHAUSTED,
                provider=provider,
                status_code=status_code,
                retryable=False,
                message=f"{provider.value} credits or billing quota exhausted (HTTP 402).",
            )
        if status_code == 429:
            is_quota = "quota" in lower or "insufficient_quota" in lower or "credit" in lower
            return ProviderExecutionError(
                kind=ProviderErrorKind.QUOTA_EXHAUSTED if is_quota else ProviderErrorKind.RATE_LIMITED,
                provider=provider,
                status_code=status_code,
                retryable=not is_quota,
                message=f"{provider.value} rate limit or quota reached (HTTP 429).",
            )
        if status_code == 400 or status_code == 422:
            unsupported = any(
                kw in lower
                for kw in (
                    "vision",
                    "image",
                    "modality",
                    "unsupported",
                    "parameter",
                    "not supported",
                    "tools",
                    "toolcall",
                    "model",
                )
            )
            return ProviderExecutionError(
                kind=(
                    ProviderErrorKind.UNSUPPORTED_CAPABILITY
                    if unsupported
                    else ProviderErrorKind.BAD_REQUEST
                ),
                provider=provider,
                status_code=status_code,
                retryable=False,
                message=detail or f"{provider.value} rejected request (HTTP {status_code}).",
            )
        if status_code >= 500:
            return ProviderExecutionError(
                kind=ProviderErrorKind.UNAVAILABLE,
                provider=provider,
                status_code=status_code,
                retryable=True,
                message=f"{provider.value} server error (HTTP {status_code}).",
            )
        return ProviderExecutionError(
            kind=ProviderErrorKind.UNKNOWN,
            provider=provider,
            status_code=status_code,
            retryable=False,
            message=detail or f"{provider.value} returned HTTP {status_code}.",
        )

    @staticmethod
    def map_error_to_connectivity_status(kind: ProviderErrorKind) -> ConnectivityStatus:
        if kind == ProviderErrorKind.INVALID_CREDENTIALS:
            return ConnectivityStatus.INVALID_CREDENTIALS
        if kind in (ProviderErrorKind.RATE_LIMITED, ProviderErrorKind.QUOTA_EXHAUSTED):
            return ConnectivityStatus.RATE_LIMITED
        return ConnectivityStatus.UNAVAILABLE

    @staticmethod
    def _validate_outbound_url(config: ResolvedProviderConfig) -> str:
        settings = get_settings()
        try:
            return validate_provider_base_url(
                config.base_url,
                config.provider.value,
                allow_local_mock=settings.allow_local_mock_providers,
                check_dns=True,
            )
        except ProviderUrlValidationError as exc:
            raise ProviderExecutionError(
                kind=ProviderErrorKind.BAD_REQUEST,
                provider=config.provider,
                retryable=False,
                message=str(exc),
            ) from exc

    @staticmethod
    def sanitize_error_detail(raw_text: str) -> str:
        """Redact API tokens, user/account identifiers, and noisy JSON fields from error messages."""
        cleaned = (raw_text or "").strip()
        cleaned = re.sub(r"Bearer\s+[A-Za-z0-9._\-]+", "Bearer [REDACTED]", cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r"\b(?:nvapi|sk-or-v1|sk|hf)_[A-Za-z0-9\-_]{6,}\b", "[REDACTED_KEY]", cleaned)
        cleaned = re.sub(r"\b(?:nvapi|sk-or-v1)-[A-Za-z0-9\-_]{6,}\b", "[REDACTED_KEY]", cleaned)
        cleaned = re.sub(r"account\s+'[^']+'", "account '[REDACTED]'", cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r'"user_id"\s*:\s*"[^"]+"', '"user_id":"[REDACTED]"', cleaned)
        return cleaned[:240]

    @staticmethod
    def extract_error_detail_from_bytes(raw: bytes) -> str:
        """Extract concise upstream error message without exposing account identifiers or tokens."""
        try:
            body = json.loads(raw.decode("utf-8", errors="ignore"))
            if isinstance(body, dict):
                err = body.get("error")
                if isinstance(err, dict):
                    return BaseProvider.sanitize_error_detail(str(err.get("message") or err))
                if err:
                    return BaseProvider.sanitize_error_detail(str(err))
                if "message" in body:
                    return BaseProvider.sanitize_error_detail(str(body["message"]))
                if "detail" in body:
                    return BaseProvider.sanitize_error_detail(str(body["detail"]))
        except Exception:
            pass
        return BaseProvider.sanitize_error_detail(raw.decode("utf-8", errors="ignore"))

    @staticmethod
    def extract_error_detail(response: httpx.Response) -> str:
        return BaseProvider.extract_error_detail_from_bytes(response.content)

    @abstractmethod
    async def test_connection(self, config: ResolvedProviderConfig) -> ProviderTestResponse:
        """Verify live API connectivity and distinguish credential/rate/network states."""

    @abstractmethod
    async def list_models(self, config: ResolvedProviderConfig) -> List[DiscoveredModel]:
        """Fetch models from the provider's catalog endpoint without inventing metadata."""

    async def _fetch_openai_models(
        self,
        config: ResolvedProviderConfig,
        headers: Dict[str, str],
    ) -> List[DiscoveredModel]:
        base_url = self._validate_outbound_url(config)
        url = f"{base_url}/models"
        try:
            async with httpx.AsyncClient(timeout=self._timeout, follow_redirects=False) as client:
                resp = await client.get(url, headers=headers)
        except httpx.TimeoutException as exc:
            raise ProviderExecutionError(
                kind=ProviderErrorKind.TIMEOUT,
                provider=self.provider_id,
                retryable=True,
                message=f"{self.provider_id.value} request timed out.",
            ) from exc
        except httpx.RequestError as exc:
            raise ProviderExecutionError(
                kind=ProviderErrorKind.UNAVAILABLE,
                provider=self.provider_id,
                retryable=True,
                message=f"Unable to reach {self.provider_id.value}: {type(exc).__name__}.",
            ) from exc

        if 300 <= resp.status_code < 400:
            raise ProviderExecutionError(
                kind=ProviderErrorKind.BAD_REQUEST,
                provider=self.provider_id,
                status_code=resp.status_code,
                retryable=False,
                message=f"{self.provider_id.value} blocked unsafe HTTP redirect ({resp.status_code}).",
            )
        if resp.status_code >= 400:
            raise self.classify_http_error(
                self.provider_id, resp.status_code, self.extract_error_detail(resp)
            )

        payload = resp.json()
        raw_items = payload.get("data", []) if isinstance(payload, dict) else []
        models: List[DiscoveredModel] = []
        for item in raw_items:
            if not isinstance(item, dict) or not item.get("id"):
                continue
            models.append(self._parse_model_item(item))
        return models

    def _parse_model_item(self, item: Dict[str, Any]) -> DiscoveredModel:
        model_id = str(item["id"])
        display_name = clean_display_name(str(item.get("name") or model_id))
        context_raw = item.get("context_length") or item.get("max_context_length")
        context_window = int(context_raw) if isinstance(context_raw, int) and context_raw > 0 else None

        input_mods = ["text"]
        output_mods = ["text"]
        arch = item.get("architecture")
        if isinstance(arch, dict):
            if isinstance(arch.get("input_modalities"), list) and arch["input_modalities"]:
                input_mods = [str(m) for m in arch["input_modalities"]]
            if isinstance(arch.get("output_modalities"), list) and arch["output_modalities"]:
                output_mods = [str(m) for m in arch["output_modalities"]]

        return DiscoveredModel(
            model_id=model_id,
            display_name=display_name,
            provider=self.provider_id,
            context_window=context_window,
            input_modalities=input_mods,
            output_modalities=output_mods,
        )

    def _build_chat_body(
        self, request: ChatCompletionRequest, *, stream: bool
    ) -> Dict[str, Any]:
        body: Dict[str, Any] = {
            "model": request.model_id,
            "messages": [{"role": m.role, "content": m.content} for m in request.messages],
            "stream": stream,
        }
        if request.temperature is not None:
            body["temperature"] = request.temperature
        if request.max_tokens is not None:
            body["max_tokens"] = request.max_tokens
        for key, value in request.extra_params.items():
            if key not in body and value is not None:
                body[key] = value
        return body

    async def chat_completion(
        self,
        config: ResolvedProviderConfig,
        request: ChatCompletionRequest,
    ) -> ChatCompletionResponse:
        if not config.api_key:
            raise ProviderExecutionError(
                kind=ProviderErrorKind.INVALID_CREDENTIALS,
                provider=self.provider_id,
                message=f"{self.provider_id.value} API key is not configured.",
            )

        base_url = self._validate_outbound_url(config)
        url = f"{base_url}/chat/completions"
        headers = self._default_headers(config)
        body = self._build_chat_body(request, stream=False)
        started = time.perf_counter()

        try:
            async with httpx.AsyncClient(timeout=self._timeout, follow_redirects=False) as client:
                resp = await client.post(url, headers=headers, json=body)
        except httpx.TimeoutException as exc:
            raise ProviderExecutionError(
                kind=ProviderErrorKind.TIMEOUT,
                provider=self.provider_id,
                retryable=True,
                message=f"{self.provider_id.value} inference timed out.",
            ) from exc
        except httpx.RequestError as exc:
            raise ProviderExecutionError(
                kind=ProviderErrorKind.UNAVAILABLE,
                provider=self.provider_id,
                retryable=True,
                message=f"{self.provider_id.value} connection error: {type(exc).__name__}.",
            ) from exc

        if 300 <= resp.status_code < 400:
            raise ProviderExecutionError(
                kind=ProviderErrorKind.BAD_REQUEST,
                provider=self.provider_id,
                status_code=resp.status_code,
                retryable=False,
                message=f"{self.provider_id.value} blocked unsafe HTTP redirect ({resp.status_code}).",
            )
        if resp.status_code >= 400:
            raise self.classify_http_error(
                self.provider_id, resp.status_code, self.extract_error_detail(resp)
            )

        latency_ms = (time.perf_counter() - started) * 1000.0
        data = resp.json()
        choices = data.get("choices") or []
        if not choices:
            raise ProviderExecutionError(
                kind=ProviderErrorKind.UNAVAILABLE,
                provider=self.provider_id,
                retryable=True,
                message=f"{self.provider_id.value} returned an empty response.",
            )

        first = choices[0]
        message = first.get("message") or {}
        content = str(message.get("content") or "")
        if not content.strip():
            raise ProviderExecutionError(
                kind=ProviderErrorKind.UNAVAILABLE,
                provider=self.provider_id,
                retryable=True,
                message=f"{self.provider_id.value} returned empty content.",
            )
        return ChatCompletionResponse(
            content=content,
            model_id=str(data.get("model") or request.model_id),
            provider=self.provider_id,
            latency_ms=latency_ms,
            finish_reason=first.get("finish_reason"),
            usage=data.get("usage") or {},
        )

    async def stream_chat_completion(
        self,
        config: ResolvedProviderConfig,
        request: ChatCompletionRequest,
    ) -> AsyncIterator[str]:
        if not config.api_key:
            raise ProviderExecutionError(
                kind=ProviderErrorKind.INVALID_CREDENTIALS,
                provider=self.provider_id,
                message=f"{self.provider_id.value} API key is not configured.",
            )

        base_url = self._validate_outbound_url(config)
        url = f"{base_url}/chat/completions"
        headers = self._default_headers(config)
        body = self._build_chat_body(request, stream=True)

        try:
            async with httpx.AsyncClient(timeout=self._timeout, follow_redirects=False) as client:
                async with client.stream("POST", url, headers=headers, json=body) as resp:
                    if 300 <= resp.status_code < 400:
                        raise ProviderExecutionError(
                            kind=ProviderErrorKind.BAD_REQUEST,
                            provider=self.provider_id,
                            status_code=resp.status_code,
                            retryable=False,
                            message=f"{self.provider_id.value} blocked unsafe HTTP redirect ({resp.status_code}).",
                        )
                    if resp.status_code >= 400:
                        raw = await resp.aread()
                        detail = self.extract_error_detail_from_bytes(raw)
                        raise self.classify_http_error(self.provider_id, resp.status_code, detail)

                    ctype = (resp.headers.get("content-type") or "").lower()
                    if "application/json" in ctype:
                        raw = await resp.aread()
                        data = json.loads(raw.decode("utf-8"))
                        choices = data.get("choices") or []
                        if choices:
                            content = (choices[0].get("message") or {}).get("content") or ""
                            if content:
                                yield str(content)
                        return

                    async for line in resp.aiter_lines():
                        if not line or not line.startswith("data:"):
                            continue
                        data_str = line[5:].strip()
                        if data_str == "[DONE]":
                            break
                        try:
                            chunk = json.loads(data_str)
                        except json.JSONDecodeError:
                            continue
                        choices = chunk.get("choices") or []
                        if not choices:
                            continue
                        delta = choices[0].get("delta") or {}
                        text = delta.get("content")
                        if text:
                            yield str(text)
        except httpx.TimeoutException as exc:
            raise ProviderExecutionError(
                kind=ProviderErrorKind.TIMEOUT,
                provider=self.provider_id,
                retryable=True,
                message=f"{self.provider_id.value} stream timed out.",
            ) from exc
        except httpx.RequestError as exc:
            raise ProviderExecutionError(
                kind=ProviderErrorKind.UNAVAILABLE,
                provider=self.provider_id,
                retryable=True,
                message=f"{self.provider_id.value} stream connection error: {type(exc).__name__}.",
            ) from exc
