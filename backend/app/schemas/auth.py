"""Authentication request and response schemas."""

from typing import Optional

from pydantic import BaseModel, Field


class AuthCredentialsRequest(BaseModel):
    username: str = Field(..., min_length=3, max_length=32)
    password: str = Field(..., min_length=6, max_length=128)
    # Only used when THANOS_REGISTRATION_CODE is configured; ignored on login.
    registration_code: Optional[str] = None


class UserPublicView(BaseModel):
    id: str
    username: str
    created_at: str


class AuthTokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserPublicView
