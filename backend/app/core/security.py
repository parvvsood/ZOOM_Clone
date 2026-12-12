"""Host token generation, hashing, and constant-time comparison helpers."""

import hashlib
import hmac
import secrets


def generate_host_token() -> str:
    """Generate a cryptographically random URL-safe host authorization token."""
    return secrets.token_urlsafe(32)


def hash_host_token(raw_token: str) -> str:
    """Return the SHA-256 hex digest of a raw host token for database storage."""
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def verify_host_token(raw_token: str, stored_hash: str) -> bool:
    """Verify a submitted host token against a stored SHA-256 hash in constant time."""
    if not raw_token or not stored_hash:
        return False
    candidate_hash = hash_host_token(raw_token)
    return hmac.compare_digest(candidate_hash, stored_hash)
