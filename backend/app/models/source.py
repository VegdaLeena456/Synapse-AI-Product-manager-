"""Source model — represents one uploaded/ingested document."""
import enum
import uuid
from typing import TYPE_CHECKING

from sqlalchemy import BigInteger, Enum, ForeignKey, Integer, JSON, String, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, UUIDMixin

if TYPE_CHECKING:
    from app.models.project import Project
    from app.models.chunk import Chunk


class SourceType(str, enum.Enum):
    PDF = "pdf"
    DOCX = "docx"
    TEXT = "text"
    # Any other unstructured-supported format:
    # PPT/PPTX, XLSX/XLS/CSV/TSV, HTML, RTF, ODT, EPUB, EML/MSG, JSON, XML, MD …
    DOCUMENT = "document"
    # Images (PNG/JPG/WEBP/…) — text via OCR
    IMAGE = "image"
    URL = "url"
    YOUTUBE = "youtube"
    FIGMA = "figma"


class SourceStatus(str, enum.Enum):
    PENDING = "pending"         # Just uploaded, not yet queued
    PROCESSING = "processing"   # Worker is processing
    READY = "ready"             # Fully indexed, ready for RAG
    FAILED = "failed"           # Processing failed


class Source(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "sources"

    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("projects.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    name: Mapped[str] = mapped_column(String(512), nullable=False)
    type: Mapped[SourceType] = mapped_column(
        Enum(SourceType, name="source_type_enum", values_callable=lambda x: [e.value for e in x]),
        nullable=False,
    )
    status: Mapped[SourceStatus] = mapped_column(
        Enum(SourceStatus, name="source_status_enum", values_callable=lambda x: [e.value for e in x]),
        default=SourceStatus.PENDING,
        nullable=False,
        index=True,
    )

    # Storage reference (MinIO object key for files, URL for web/youtube)
    storage_path: Mapped[str | None] = mapped_column(String(2048), nullable=True)
    file_size_bytes: Mapped[int | None] = mapped_column(BigInteger, nullable=True)

    # Ingestion metadata
    chunk_count: Mapped[int] = mapped_column(Integer, default=0)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Extra metadata: page_count, duration, word_count, etc.
    metadata_: Mapped[dict] = mapped_column("metadata", JSON, default=dict)

    # Celery task ID for progress tracking
    task_id: Mapped[str | None] = mapped_column(String(256), nullable=True)

    # Relationships
    project: Mapped["Project"] = relationship("Project", back_populates="sources")
    chunks: Mapped[list["Chunk"]] = relationship(  # noqa: F821
        "Chunk", back_populates="source", cascade="all, delete-orphan"
    )

    def __repr__(self) -> str:
        return f"<Source id={self.id!r} name={self.name!r} type={self.type!r} status={self.status!r}>"
