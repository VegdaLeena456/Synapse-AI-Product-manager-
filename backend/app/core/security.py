"""
Clerk JWT verification.
Verifies the Authorization: Bearer <token> header against Clerk's JWKS endpoint.
"""
from typing import Optional

import httpx
from fastapi import HTTPException, status
from jose import JWTError, jwt

from app.core.config import settings

# Cached JWKS keys
_jwks_cache: Optional[dict] = None


async def _get_jwks() -> dict:
    """Fetch and cache Clerk's JWKS public keys."""
    global _jwks_cache
    if _jwks_cache is None:
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                resp = await client.get(settings.CLERK_JWKS_URL)
                resp.raise_for_status()
        except httpx.HTTPError as exc:
            # A network/JWKS problem is not a bad token: return 503 so the
            # client knows it can retry instead of being silently signed out.
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Auth provider unreachable — check CLERK_JWKS_URL / network",
            ) from exc
        _jwks_cache = resp.json()
    return _jwks_cache


async def verify_clerk_token(token: str) -> dict:
    """
    Verify a Clerk JWT token and return the decoded payload.
    Raises HTTPException(401) on failure.
    """
    # In development without Clerk configured, skip verification. Never allow
    # an auth bypass in production: fail closed if the JWKS URL is missing.
    if not settings.CLERK_JWKS_URL:
        if settings.DEBUG:
            return {"sub": "dev_user_001", "email": "dev@synapse.ai"}
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Authentication is not configured (CLERK_JWKS_URL missing)",
        )

    try:
        jwks = await _get_jwks()
        # Decode without verification first to get the kid
        unverified_header = jwt.get_unverified_header(token)
        kid = unverified_header.get("kid")

        # Find matching key
        key = next(
            (k for k in jwks.get("keys", []) if k.get("kid") == kid), None
        )
        if not key:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Public key not found",
            )

        payload = jwt.decode(
            token,
            key,
            algorithms=["RS256"],
            options={"verify_aud": False},
        )
        return payload

    except JWTError as e:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Invalid token: {e}",
        )
