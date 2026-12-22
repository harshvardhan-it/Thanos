"""HMAC-SHA256 JWT authentication and authorization dependencies for Project THANOS."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import time
from typing import Any, Callable, Dict, Iterable, Optional

from fastapi import Depends, HTTPException, Request, WebSocket, status

DEFAULT_LOCAL_USER_ID = "default-local"
USER_ID_HEADER = "x-thanos-user-id"
_USER_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{2,127}$")
_DEV_EPHEMERAL_JWT_SECRET: Optional[str] = None


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(segment: str) -> bytes:
    padding = "=" * (-len(segment) % 4)
    return base64.urlsafe_b64decode((segment + padding).encode("ascii"))


def get_jwt_signing_secret() -> str:
    """Return configured JWT secret, or a process-local random secret in non-production dev."""
    global _DEV_EPHEMERAL_JWT_SECRET
    from app.core.config import get_settings

    settings = get_settings()
    configured = settings.effective_jwt_secret
    if len(configured) >= 16:
        return configured
    if settings.is_production or settings.auth_required:
        return configured
    if _DEV_EPHEMERAL_JWT_SECRET is None:
        _DEV_EPHEMERAL_JWT_SECRET = secrets.token_hex(32)
    return _DEV_EPHEMERAL_JWT_SECRET


def hash_password(password: str) -> str:
    """Hash a plaintext password using scrypt with a random 16-byte salt."""
    salt = os.urandom(16)
    n, r, p = 16384, 8, 1
    derived = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=n, r=r, p=p, dklen=32)
    return f"scrypt${n}${r}${p}${salt.hex()}${derived.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    """Verify a plaintext password against a stored scrypt hash in constant time."""
    try:
        scheme, n_str, r_str, p_str, salt_hex, digest_hex = stored_hash.split("$", 5)
        if scheme != "scrypt":
            return False
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(digest_hex)
        actual = hashlib.scrypt(
            password.encode("utf-8"),
            salt=salt,
            n=int(n_str),
            r=int(r_str),
            p=int(p_str),
            dklen=len(expected),
        )
        return hmac.compare_digest(actual, expected)
    except Exception:
        return False


def create_access_token(
    *,
    sub: str,
    secret: str,
    scopes: Iterable[str] = ("orchestrate",),
    expires_seconds: int = 3600,
) -> str:
    """Create a signed HS256 JWT access token."""
    cleaned_secret = (secret or "").strip()
    if len(cleaned_secret) < 16:
        raise ValueError("JWT secret must be at least 16 characters.")
    if not sub or not sub.strip():
        raise ValueError("JWT subject must be non-empty.")

    now = int(time.time())
    header = {"alg": "HS256", "typ": "JWT"}
    payload = {
        "sub": sub.strip(),
        "scopes": list(dict.fromkeys(str(s) for s in scopes)),
        "iat": now,
        "exp": now + max(1, int(expires_seconds)),
    }
    encoded_header = _b64url_encode(
        json.dumps(header, separators=(",", ":"), sort_keys=True).encode("utf-8")
    )
    encoded_payload = _b64url_encode(
        json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    )
    signing_input = f"{encoded_header}.{encoded_payload}".encode("ascii")
    sig = hmac.new(cleaned_secret.encode("utf-8"), signing_input, hashlib.sha256).digest()
    return f"{encoded_header}.{encoded_payload}.{_b64url_encode(sig)}"


def verify_jwt_token(token: str, secret: str) -> Dict[str, Any]:
    """Validate HS256 JWT structure, algorithm, signature, expiration, and subject."""
    cleaned_secret = (secret or "").strip()
    if len(cleaned_secret) < 16:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication secret is not configured.",
        )

    parts = (token or "").strip().split(".")
    if len(parts) != 3 or not all(parts):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Malformed bearer token.",
        )

    header_b64, payload_b64, sig_b64 = parts
    try:
        header = json.loads(_b64url_decode(header_b64).decode("utf-8"))
        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
        sig_bytes = _b64url_decode(sig_b64)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid bearer token encoding.",
        ) from exc

    if not isinstance(header, dict) or header.get("alg") != "HS256":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unsupported or insecure JWT algorithm.",
        )

    signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
    expected_sig = hmac.new(
        cleaned_secret.encode("utf-8"), signing_input, hashlib.sha256
    ).digest()
    if not hmac.compare_digest(sig_bytes, expected_sig):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid bearer token signature.",
        )

    if not isinstance(payload, dict) or not str(payload.get("sub") or "").strip():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token missing valid subject claim.",
        )

    exp = payload.get("exp")
    if not isinstance(exp, (int, float)):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token missing expiration claim.",
        )
    if time.time() >= float(exp):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Bearer token has expired.",
        )

    return payload


def _extract_bearer_token(auth_header: Optional[str]) -> Optional[str]:
    if auth_header is None:
        return None
    raw = auth_header.strip()
    if not raw:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Empty Authorization header.",
        )
    scheme, _, token = raw.partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authorization header must use Bearer scheme.",
        )
    return token.strip()


def require_authenticated(request: Request) -> Optional[Dict[str, Any]]:
    """Require valid JWT in production/auth-enabled mode, or validate whenever supplied."""
    from app.core.config import get_settings

    settings = get_settings()
    token = _extract_bearer_token(request.headers.get("authorization"))
    if token is None:
        if settings.auth_required:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Authentication credentials are required.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        return None

    return verify_jwt_token(token, get_jwt_signing_secret())


def require_authenticated_user(request: Request) -> Dict[str, Any]:
    """Always require a valid Bearer JWT regardless of global auth_required setting."""
    token = _extract_bearer_token(request.headers.get("authorization"))
    if token is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication credentials are required.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return verify_jwt_token(token, get_jwt_signing_secret())


def normalize_user_id(raw: Optional[str]) -> str:
    """Validate and normalize an explicit local user identifier, or fall back to default-local."""
    if raw is None:
        return DEFAULT_LOCAL_USER_ID
    cleaned = raw.strip()
    if not cleaned:
        return DEFAULT_LOCAL_USER_ID
    if not _USER_ID_RE.match(cleaned):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid X-Thanos-User-Id header format.",
        )
    return cleaned


def resolve_user_id(
    request: Request,
    claims: Optional[Dict[str, Any]] = Depends(require_authenticated),
) -> str:
    """Resolve the owning user ID from verified JWT sub claims or local dev header."""
    if claims is not None and claims.get("sub"):
        return str(claims["sub"])
    return normalize_user_id(request.headers.get(USER_ID_HEADER))


def resolve_ws_user_id(websocket: WebSocket, claims: Optional[Dict[str, Any]]) -> str:
    """Resolve the owning user ID for a WebSocket connection."""
    if claims is not None and claims.get("sub"):
        return str(claims["sub"])
    header_val = websocket.headers.get(USER_ID_HEADER)
    query_val = websocket.query_params.get("user_id")
    return normalize_user_id(header_val if header_val is not None else query_val)


def require_scope(required_scope: str) -> Callable[[Optional[Dict[str, Any]]], Optional[Dict[str, Any]]]:
    """Enforce scope authorization when an authenticated principal or auth_required mode is active."""

    def _dependency(
        claims: Optional[Dict[str, Any]] = Depends(require_authenticated),
    ) -> Optional[Dict[str, Any]]:
        if claims is None:
            from app.core.config import get_settings

            # Test-only local-development convenience. Production/deployed
            # environments must leave this false; there is no anonymous admin.
            if get_settings().thanos_allow_anonymous_admin:
                return None
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Authentication credentials are required.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        scopes = claims.get("scopes")
        if isinstance(scopes, list) and required_scope in scopes:
            return claims
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Insufficient permissions: '{required_scope}' scope required.",
        )

    return _dependency


def authenticate_websocket(websocket: WebSocket) -> Optional[Dict[str, Any]]:
    """Validate WebSocket JWT credentials when auth is enabled or token is provided."""
    from app.core.config import get_settings

    settings = get_settings()
    auth_header = websocket.headers.get("authorization")
    token: Optional[str] = None
    if auth_header is not None:
        token = _extract_bearer_token(auth_header)
    elif "token" in websocket.query_params:
        token = (websocket.query_params.get("token") or "").strip() or None

    if token is None:
        if settings.auth_required:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Authentication credentials are required for WebSocket access.",
            )
        return None

    return verify_jwt_token(token, get_jwt_signing_secret())
