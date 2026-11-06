"""Pydantic schemas for Source CRUD."""
import uuid
from datetime import datetime
from typing import Any, Dict, Optional

from pydantic import BaseModel, Field, HttpUrl

from app.models.source import SourceStatus, SourceType


class SourceCreateURL(BaseModel):
    """Create a source from a URL (web page or YouTube)."""
    url: str = Field(..., description="Web URL or YouTube URL")
    name: Optional[str] = Field(None, max_length=512, description="Display name (auto-derived if omitted)")


class SourceCreateText(BaseModel):
    """Create a source from pasted text."""
    name: str = Field(..., min_length=1, max_length=512)
    content: str = Field(..., min_length=1)


class SourceOut(BaseModel):
    model_config = {"from_attributes": True}

    id: uuid.UUID
    project_id: uuid.UUID
    user_id: uuid.UUID
    name: str
    type: SourceType
    status: SourceStatus
    storage_path: Optional[str]
    file_size_bytes: Optional[int]
    chunk_count: int
    error_message: Optional[str]
    metadata_: Dict[str, Any] = Field(alias="metadata_", serialization_alias="metadata")
    task_id: Optional[str]
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True, "populate_by_name": True}
