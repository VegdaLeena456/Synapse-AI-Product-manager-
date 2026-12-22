"""Pydantic schemas for Chat — requests, streaming events, responses."""
from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Literal, Optional

from pydantic import BaseModel, Field


# ── Inbound request ────────────────────────────────────────────────────────────

class ChatRequest(BaseModel):
    """Single chat turn sent by the frontend."""
    message: str = Field(..., min_length=1, max_length=10_000)
    selected_source_ids: list[uuid.UUID] = Field(
        default_factory=list,
        description="Which sources to use. Empty = all project sources.",
    )
    mode_slug: str = Field(default="general", description="Active mode slug")
    session_id: Optional[uuid.UUID] = Field(
        default=None,
        description="Existing session to continue. None = create new.",
    )


# ── Citation data ──────────────────────────────────────────────────────────────

class CitationOut(BaseModel):
    citation_index: int          # [1], [2], ... as referenced in response
    chunk_id: str
    source_id: str
    source_name: str
    source_type: str
    page_number: Optional[int]
    excerpt: str                 # The chunk text (truncated to 400 chars)
    section_title: Optional[str] = None


# ── SSE event shapes (streamed as `data: {...}\n\n`) ───────────────────────────

class SSETextChunk(BaseModel):
    type: Literal["text"] = "text"
    content: str                 # Partial token text


class SSECitations(BaseModel):
    type: Literal["citations"] = "citations"
    citations: list[CitationOut]


class SSEMetadata(BaseModel):
    type: Literal["metadata"] = "metadata"
    session_id: str
    message_id: str
    mode: str
    sources_searched: int
    chunks_retrieved: int
    prompt_tokens: Optional[int] = None
    completion_tokens: Optional[int] = None
    provider: Optional[str] = None
    model: Optional[str] = None


class SSEError(BaseModel):
    type: Literal["error"] = "error"
    message: str


class SSEDone(BaseModel):
    type: Literal["done"] = "done"


# ── REST response (non-streaming) ─────────────────────────────────────────────

class MessageOut(BaseModel):
    model_config = {"from_attributes": True}

    id: uuid.UUID
    session_id: uuid.UUID
    role: str
    content: str
    citations: list[CitationOut]
    selected_source_ids: list[Any]
    provider: Optional[str] = None
    model: Optional[str] = None
    created_at: datetime


class ChatSessionSummaryOut(BaseModel):
    """Lightweight session info for the history sidebar (no messages)."""
    model_config = {"from_attributes": True}

    id: uuid.UUID
    project_id: uuid.UUID
    title: str
    mode_id: Optional[uuid.UUID]
    created_at: datetime
    updated_at: datetime
    message_count: int = 0


class ChatSessionOut(BaseModel):
    model_config = {"from_attributes": True}

    id: uuid.UUID
    project_id: uuid.UUID
    title: str
    mode_id: Optional[uuid.UUID]
    created_at: datetime
    updated_at: datetime
    messages: list[MessageOut] = []
