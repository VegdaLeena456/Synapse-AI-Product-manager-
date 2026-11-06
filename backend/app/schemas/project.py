"""Pydantic schemas for Project CRUD."""
import uuid
from datetime import datetime
from typing import Optional

from pydantic import BaseModel, Field


class ProjectCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=256)
    description: Optional[str] = Field(None, max_length=2048)
    color: str = Field("#7C3AED", pattern=r"^#[0-9A-Fa-f]{6}$")
    icon: str = Field("BookOpen", max_length=64)


class ProjectUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=256)
    description: Optional[str] = Field(None, max_length=2048)
    color: Optional[str] = Field(None, pattern=r"^#[0-9A-Fa-f]{6}$")
    icon: Optional[str] = Field(None, max_length=64)


class ProjectOut(BaseModel):
    model_config = {"from_attributes": True}

    id: uuid.UUID
    user_id: uuid.UUID
    name: str
    description: Optional[str]
    color: str
    icon: str
    source_count: int
    chat_count: int
    created_at: datetime
    updated_at: datetime
