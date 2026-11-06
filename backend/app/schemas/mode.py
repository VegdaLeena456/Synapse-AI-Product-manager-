"""Pydantic schemas for Mode."""
import uuid
from datetime import datetime
from typing import Optional

from pydantic import BaseModel


class ModeOut(BaseModel):
    model_config = {"from_attributes": True}

    id: uuid.UUID
    name: str
    slug: str
    description: Optional[str]
    icon: str
    color: str
    system_prompt: str
    is_default: bool
    created_at: datetime
