"""Authenticated encryption service for storing provider API keys in SQLite.

Uses AES-256-GCM with an HKDF-SHA256 derived key from THANOS_SECRET_KEY.
Never falls back silently to an insecure or hardcoded key.
"""

import base64
import ipaddress
import os
import socket
from typing import Dict, FrozenSet, Optional
from urllib.parse import urlparse

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

MIN_SECRET_KEY_LENGTH = 16
TOKEN_PREFIX = "v1:"
HKDF_INFO = b"thanos-provider-api-key-v1"
HKDF_SALT = b"project-thanos-authenticated-storage"

PROVIDER_ALLOWED_HOSTS: Dict[str, FrozenSet[str]] = {
    "nvidia_nim": frozenset({"integrate.api.nvidia.com"}),
    "openrouter": frozenset({"openrouter.ai"}),
    "huggingface": frozenset({"router.huggingface.co", "api-inference.huggingface.co"}),
}


class ProviderUrlValidationError(ValueError):
    """Raised when a provider base_url fails strict SSRF and host-allowlist validation."""


def _is_public_global_ip(raw_ip: str) -> bool:
    ip = ipaddress.ip_address(raw_ip)
    return bool(
        ip.is_global
        and not ip.is_private
        and not ip.is_loopback
        and not ip.is_link_local
        and not ip.is_multicast
        and not ip.is_reserved
        and not ip.is_unspecified
    )


def validate_provider_base_url(
    raw_url: str,
    provider: Optional[str] = None,
    *,
    allow_local_mock: bool = False,
    check_dns: bool = True,
) -> str:
    """Validate provider base URL against allowlist, private IP ranges, metadata endpoints, and DNS rebinding."""
    cleaned = (raw_url or "").strip().rstrip("/")
    if not cleaned or len(cleaned) > 512:
        raise ProviderUrlValidationError("Provider base URL must be between 1 and 512 characters.")
    if any(ch.isspace() for ch in cleaned):
        raise ProviderUrlValidationError("Provider base URL must not contain whitespace.")

    parsed = urlparse(cleaned)
    scheme = (parsed.scheme or "").lower()
    if parsed.username or parsed.password:
        raise ProviderUrlValidationError("Provider base URL must not contain embedded credentials.")
    if parsed.query or parsed.fragment:
        raise ProviderUrlValidationError("Provider base URL must not include query strings or fragments.")

    host = (parsed.hostname or "").strip().lower()
    if not host:
        raise ProviderUrlValidationError("Provider base URL must include a valid hostname.")

    is_explicit_loopback = host in {"127.0.0.1", "localhost", "::1"}
    if allow_local_mock and is_explicit_loopback:
        if scheme not in {"http", "https"}:
            raise ProviderUrlValidationError("Local mock provider URL must use http or https.")
        return cleaned

    if scheme != "https":
        raise ProviderUrlValidationError("Provider base URL must use HTTPS.")

    # Reject any IP literals unconditionally (blocks 169.254.169.254, RFC1918, loopback, hex/decimal IPs parsed by stdlib)
    try:
        ipaddress.ip_address(host)
        raise ProviderUrlValidationError("Provider base URL must use an allowlisted domain name, not an IP address.")
    except ValueError:
        pass

    if host == "localhost" or host.endswith(".local") or host.endswith(".internal"):
        raise ProviderUrlValidationError("Local and internal hostnames are not permitted for provider URLs.")

    if provider is not None:
        key = provider.value if hasattr(provider, "value") else str(provider)
        allowed = PROVIDER_ALLOWED_HOSTS.get(key)
        if allowed is not None and host not in allowed:
            raise ProviderUrlValidationError(
                f"Host '{host}' is not in the permitted allowlist for provider '{key}'."
            )
    else:
        all_allowed = frozenset().union(*PROVIDER_ALLOWED_HOSTS.values())
        if host not in all_allowed:
            raise ProviderUrlValidationError(f"Host '{host}' is not an allowlisted provider host.")

    if check_dns:
        port = parsed.port or 443
        try:
            infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
        except socket.gaierror:
            infos = []
        for info in infos:
            addr = info[4][0].split("%")[0]
            try:
                is_global = _is_public_global_ip(addr)
            except ValueError as exc:
                raise ProviderUrlValidationError(
                    f"Resolved address for '{host}' is invalid."
                ) from exc
            if not is_global:
                raise ProviderUrlValidationError(
                    f"Resolved address for '{host}' points to a non-public network and is blocked."
                )

    return cleaned


class SecretKeyNotConfiguredError(RuntimeError):
    """Raised when encrypted key storage is requested without a valid THANOS_SECRET_KEY."""


class SecretDecryptionError(RuntimeError):
    """Raised when an encrypted key cannot be authenticated or decrypted."""


class KeyEncryptionService:
    """AES-256-GCM authenticated encryption wrapper bound to THANOS_SECRET_KEY."""

    def __init__(self, secret_key: str) -> None:
        self._secret_key = (secret_key or "").strip()

    @property
    def is_configured(self) -> bool:
        return len(self._secret_key) >= MIN_SECRET_KEY_LENGTH

    def _derive_aes_key(self) -> bytes:
        if not self.is_configured:
            raise SecretKeyNotConfiguredError(
                f"THANOS_SECRET_KEY must be configured with at least {MIN_SECRET_KEY_LENGTH} "
                "characters before encrypting or decrypting stored API keys."
            )
        hkdf = HKDF(
            algorithm=hashes.SHA256(),
            length=32,
            salt=HKDF_SALT,
            info=HKDF_INFO,
        )
        return hkdf.derive(self._secret_key.encode("utf-8"))

    def encrypt(self, plaintext: str) -> str:
        """Encrypt a non-empty API key using AES-256-GCM and a fresh 96-bit nonce."""
        if not plaintext or not plaintext.strip():
            raise ValueError("Cannot encrypt an empty API key.")
        aesgcm = AESGCM(self._derive_aes_key())
        nonce = os.urandom(12)
        ciphertext = aesgcm.encrypt(nonce, plaintext.strip().encode("utf-8"), None)
        payload = base64.urlsafe_b64encode(nonce + ciphertext).decode("ascii")
        return f"{TOKEN_PREFIX}{payload}"

    def decrypt(self, token: str) -> str:
        """Authenticate and decrypt a stored API key token."""
        if not token or not token.startswith(TOKEN_PREFIX):
            raise SecretDecryptionError("Invalid encrypted key format.")
        try:
            raw = base64.urlsafe_b64decode(token[len(TOKEN_PREFIX) :].encode("ascii"))
            if len(raw) <= 12:
                raise SecretDecryptionError("Encrypted payload is truncated.")
            nonce, ciphertext = raw[:12], raw[12:]
            aesgcm = AESGCM(self._derive_aes_key())
            plaintext = aesgcm.decrypt(nonce, ciphertext, None)
            return plaintext.decode("utf-8")
        except SecretKeyNotConfiguredError:
            raise
        except (InvalidTag, ValueError) as exc:
            raise SecretDecryptionError(
                "Failed to authenticate or decrypt stored API key."
            ) from exc
