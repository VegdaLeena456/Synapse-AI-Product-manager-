"""
FastAPI dependencies: auth, db session, current user.
"""
from typing import Optional

from fastapi import Depends, Header, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import verify_clerk_token
from app.db.session import get_db
from app.models.user import User


async def get_current_user_payload(
    authorization: Optional[str] = Header(None),
) -> dict:
    """Extract and verify the Clerk JWT from the Authorization header."""
    from app.core.config import settings

    if settings.DEBUG and (not authorization or authorization in ["Bearer dev", "Bearer test"]):
        return {"sub": "dev_user_001", "email": "dev@synapse.ai", "name": "Developer"}

    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid Authorization header",
        )
    token = authorization.removeprefix("Bearer ")
    return await verify_clerk_token(token)


async def get_current_user(
    payload: dict = Depends(get_current_user_payload),
    db: AsyncSession = Depends(get_db),
) -> User:
    """
    Get or create the User record from the Clerk JWT payload.
    Auto-creates on first login.
    """
    clerk_id = payload.get("sub")
    if not clerk_id:
        raise HTTPException(status_code=401, detail="Invalid token payload")

    result = await db.execute(select(User).where(User.clerk_id == clerk_id))
    user = result.scalar_one_or_none()

    if not user:
        # Auto-provision user on first API call
        email = (
            payload.get("email")
            or payload.get("primary_email_address")
            or (
                payload.get("email_addresses", [{}])[0].get("email_address")
                if isinstance(payload.get("email_addresses"), list) and payload.get("email_addresses")
                else ""
            )
            or f"{clerk_id}@synapse.ai"
        )
        name = (
            payload.get("name")
            or payload.get("username")
            or (
                f"{payload.get('first_name', '')} {payload.get('last_name', '')}".strip()
                if payload.get("first_name")
                else "User"
            )
        )
        user = User(
            clerk_id=clerk_id,
            email=email,
            name=name,
        )
        db.add(user)
        await db.commit()
        await db.refresh(user)

    return user
