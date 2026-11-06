"""Chunk model — stores text segments with their pgvector embeddings."""
import uuid
from typing import TYPE_CHECKING

from pgvector.sqlalchemy import Vector
from sqlalchemy import ForeignKey, Integer, JSON, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.config import settings
from app.db.base import Base, TimestampMixin, UUIDMixin

if TYPE_CHECKING:
    from app.models.source import Source


class Chunk(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "chunks"

    source_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("sources.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("projects.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    # Text content
    content: Mapped[str] = mapped_column(Text, nullable=False)

    # Dense vector embedding (Gemini text-embedding-004 = 768 dims)
    embedding: Mapped[list[float]] = mapped_column(
        Vector(settings.EMBEDDING_DIMENSION),
        nullable=True,  # Null while processing
    )

    # Position metadata for citations
    chunk_index: Mapped[int] = mapped_column(Integer, nullable=False)
    page_number: Mapped[int | None] = mapped_column(Integer, nullable=True)
    char_start: Mapped[int | None] = mapped_column(Integer, nullable=True)
    char_end: Mapped[int | None] = mapped_column(Integer, nullable=True)

    # Extra metadata: section title, heading level, etc.
    metadata_: Mapped[dict] = mapped_column("metadata", JSON, default=dict)

    # Relationships
    source: Mapped["Source"] = relationship("Source", back_populates="chunks")

    def __repr__(self) -> str:
        return f"<Chunk id={self.id!r} source_id={self.source_id!r} idx={self.chunk_index}>"
