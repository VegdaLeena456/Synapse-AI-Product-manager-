"""Pydantic schemas for Studio tools."""
from __future__ import annotations

import uuid
from typing import Literal, Optional

from pydantic import BaseModel, Field


StudioToolType = Literal[
    "study_guide", "quiz", "mind_map",
    "architecture_doc", "flashcards", "briefing",
]


class StudioRequest(BaseModel):
    """Request to generate a studio artifact."""
    tool: StudioToolType
    selected_source_ids: list[uuid.UUID] = Field(
        default_factory=list,
        description="Sources to use. Empty = all project sources.",
    )
    topic: Optional[str] = Field(
        None,
        description="Optional topic focus. If omitted, covers all source content.",
    )
    options: dict = Field(
        default_factory=dict,
        description="Tool-specific options (e.g. quiz_count, difficulty).",
    )


class StudioResult(BaseModel):
    """Generated studio artifact."""
    tool: StudioToolType
    title: str
    content: str          # Markdown-formatted output
    source_count: int
    chunk_count: int
