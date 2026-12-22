"""User registration, login, and session verification routes."""

from datetime import datetime, timezone
import re
import secrets
from typing import Any, Dict
import uuid

from fastapi import APIRouter, Depends, HTTPException, Request, status

from app.core.auth import (
    create_access_token,
    get_jwt_signing_secret,
    hash_password,
    require_authenticated_user,
    verify_password,
)
from app.core.config import get_settings
from app.core.database import get_db_connection
from app.core.usage import UsageLimitExceeded, get_limiter
from app.schemas.auth import AuthCredentialsRequest, AuthTokenResponse, UserPublicView

router = APIRouter(prefix="/api/auth", tags=["auth"])

_USERNAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._@-]{2,31}$")
TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7  # 7 days


def _normalize_username(raw: str) -> str:
    cleaned = (raw or "").strip().lower()
    if not _USERNAME_RE.match(cleaned):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Username must be 3-32 characters using letters, numbers, '.', '_', '@', or '-'.",
        )
    return cleaned


@router.post("/register", response_model=AuthTokenResponse, status_code=status.HTTP_201_CREATED)
async def register_user(payload: AuthCredentialsRequest, request: Request) -> AuthTokenResponse:
    """Create a standard-user account and issue a non-admin Bearer JWT."""
    try:
        get_limiter(request).check_registration(
            request.client.host if request.client else "unknown"
        )
    except UsageLimitExceeded as exc:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many registration attempts. Please wait before trying again.",
            headers={"Retry-After": str(exc.retry_after)},
        ) from exc

    expected_code = get_settings().thanos_registration_code.strip()
    supplied_code = (payload.registration_code or "").strip()
    if expected_code and not secrets.compare_digest(supplied_code, expected_code):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="A valid registration code is required.",
        )

    username = _normalize_username(payload.username)
    if len(payload.password) < 6:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Password must be at least 6 characters.",
        )

    user_id = f"usr-{uuid.uuid4().hex[:12]}"
    now = datetime.now(timezone.utc).isoformat()
    pw_hash = hash_password(payload.password)

    async with get_db_connection() as conn:
        existing_cursor = await conn.execute(
            "SELECT id FROM users WHERE username = ?;",
            (username,),
        )
        if await existing_cursor.fetchone() is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Username is already taken.",
            )
        await conn.execute(
            """
            INSERT INTO users (id, username, password_hash, created_at, is_admin)
            VALUES (?, ?, ?, ?, 0);
            """,
            (user_id, username, pw_hash, now),
        )
        await conn.commit()

    token = create_access_token(
        sub=user_id,
        secret=get_jwt_signing_secret(),
        scopes=("orchestrate",),
        expires_seconds=TOKEN_TTL_SECONDS,
    )
    return AuthTokenResponse(
        access_token=token,
        user=UserPublicView(id=user_id, username=username, created_at=now),
    )


@router.post("/login", response_model=AuthTokenResponse)
async def login_user(payload: AuthCredentialsRequest) -> AuthTokenResponse:
    """Authenticate an existing user and issue a signed Bearer JWT."""
    username = _normalize_username(payload.username)
    async with get_db_connection() as conn:
        cursor = await conn.execute(
            "SELECT id, username, password_hash, created_at, is_admin FROM users WHERE username = ?;",
            (username,),
        )
        row = await cursor.fetchone()

    if row is None or not verify_password(payload.password, str(row["password_hash"])):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password.",
        )

    user_id = str(row["id"])
    scopes = ("orchestrate", "admin") if bool(row["is_admin"]) else ("orchestrate",)
    token = create_access_token(
        sub=user_id,
        secret=get_jwt_signing_secret(),
        scopes=scopes,
        expires_seconds=TOKEN_TTL_SECONDS,
    )
    return AuthTokenResponse(
        access_token=token,
        user=UserPublicView(
            id=user_id,
            username=str(row["username"]),
            created_at=str(row["created_at"]),
        ),
    )


@router.get("/me", response_model=UserPublicView)
async def get_current_user(
    claims: Dict[str, Any] = Depends(require_authenticated_user),
) -> UserPublicView:
    """Return the currently authenticated user profile."""
    user_id = str(claims.get("sub") or "")
    async with get_db_connection() as conn:
        cursor = await conn.execute(
            "SELECT id, username, created_at FROM users WHERE id = ?;",
            (user_id,),
        )
        row = await cursor.fetchone()

    if row is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account not found.",
        )
    return UserPublicView(
        id=str(row["id"]),
        username=str(row["username"]),
        created_at=str(row["created_at"]),
    )
