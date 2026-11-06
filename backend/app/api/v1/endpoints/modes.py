"""
Modes API — list built-in + custom modes.
"""
from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_db
from app.models.mode import Mode
from app.models.user import User
from app.schemas.common import APIResponse
from pydantic import BaseModel
from typing import Optional
import uuid
from datetime import datetime

router = APIRouter(prefix="/modes", tags=["Modes"])


class ModeOut(BaseModel):
    model_config = {"from_attributes": True}
    id: uuid.UUID
    name: str
    slug: str
    description: Optional[str]
    icon: str
    color: str
    is_default: bool
    created_at: datetime


@router.get("", response_model=APIResponse[list[ModeOut]])
async def list_modes(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> APIResponse:
    """Return all built-in modes plus user's custom modes."""
    result = await db.execute(
        select(Mode).order_by(Mode.is_default.desc(), Mode.name)
    )
    modes = result.scalars().all()
    return APIResponse(data=[ModeOut.model_validate(m) for m in modes])
