"""
Core ingestion service — orchestrates the full pipeline:

  Source (pending)
    → Download from MinIO (or fetch from URL)
    → Extract text (type-specific extractor)
    → Chunk text (sentence-aware, page-preserving)
    → Embed chunks (Gemini text-embedding-004, batched)
    → Bulk-insert Chunks into PostgreSQL (pgvector)
    → Update Source.status → READY
    → On failure → Source.status = FAILED + error_message
"""
from __future__ import annotations

import traceback
import uuid
from typing import Optional
import asyncio

# Reload marker: reviewed after adding universal-format ingestion support.

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.logging import logger
from app.models.chunk import Chunk
from app.models.source import Source, SourceStatus
from app.services.chunker import TextChunk, chunk_extraction_result
from app.services.embedding_service import embed_texts
from app.services.extractors import extract_for_source_type
from app.services.storage_service import StorageService


async def run_ingestion_pipeline(source_id: str, db: AsyncSession) -> None:
    """
    Full ingestion pipeline for a single Source record.
    Called from the Celery task inside an async context.

    Steps:
      1. Load source from DB
      2. Set status → PROCESSING
      3. Download/fetch content
      4. Extract text
      5. Chunk
      6. Embed
      7. Bulk insert chunks
      8. Update source → READY
    """
    source_uuid = uuid.UUID(source_id)

    # ── 1. Load source ────────────────────────────────────────────────────────
    result = await db.execute(select(Source).where(Source.id == source_uuid))
    source: Optional[Source] = result.scalar_one_or_none()

    if not source:
        logger.error("Ingestion: source not found", source_id=source_id)
        return

    logger.info("Ingestion started", source_id=source_id, type=source.type, name=source.name)

    # ── 2. Mark as processing ─────────────────────────────────────────────────
    source.status = SourceStatus.PROCESSING
    source.error_message = None
    await db.commit()

    try:
        # ── 3. Get content ────────────────────────────────────────────────────
        content: bytes | None = None
        url: str | None = None
        # Extension-aware filename wins: the display name (source.name) may have
        # been renamed and lose its extension, which unstructured needs for
        # format routing.
        filename = ((source.metadata_ or {}).get("original_filename")) or source.name

        from app.models.source import SourceType
        if source.type in (SourceType.PDF, SourceType.DOCX, SourceType.TEXT, SourceType.DOCUMENT, SourceType.IMAGE):
            if not source.storage_path:
                raise ValueError("No storage_path for file source")
            storage = StorageService()
            content = await storage.download_bytes(source.storage_path)
            logger.info("Downloaded from MinIO", key=source.storage_path, size=len(content))
        elif source.type in (SourceType.URL, SourceType.YOUTUBE, SourceType.FIGMA):
            url = source.storage_path  # URL or Figma Key stored as path
            if not url:
                raise ValueError("No URL for web/YouTube/Figma source")

        # ── 4. Extract text ───────────────────────────────────────────────────
        extraction = await extract_for_source_type(
            source.type,
            content=content,
            url=url,
            filename=filename,
        )

        if not extraction.pages:
            raise ValueError("Extraction returned no text content")

        # Update source metadata from extraction
        source.metadata_ = {**source.metadata_, **extraction.metadata}
        logger.info(
            "Extraction complete",
            pages=len(extraction.pages),
            total_chars=extraction.total_chars,
        )

        # ── 5. Chunk ──────────────────────────────────────────────────────────
        text_chunks: list[TextChunk] = chunk_extraction_result(extraction)
        if not text_chunks:
            raise ValueError("Chunking produced no chunks")

        logger.info("Chunking complete", chunk_count=len(text_chunks))

        # ── 6. Embed ──────────────────────────────────────────────────────────
        texts = [c.content for c in text_chunks]
        embeddings = await embed_texts(texts)

        if len(embeddings) != len(text_chunks):
            raise ValueError(
                f"Embedding count mismatch: {len(embeddings)} vs {len(text_chunks)} chunks"
            )

        logger.info("Embedding complete", chunk_count=len(embeddings))

        # ── 7. Bulk insert chunks ─────────────────────────────────────────────
        # Delete existing chunks for this source (re-ingestion support)
        from sqlalchemy import delete
        await db.execute(delete(Chunk).where(Chunk.source_id == source_uuid))

        chunk_records = [
            Chunk(
                source_id=source_uuid,
                project_id=source.project_id,
                content=tc.content,
                embedding=embeddings[i],
                chunk_index=tc.chunk_index,
                page_number=tc.page_number,
                char_start=tc.char_start,
                char_end=tc.char_end,
                metadata_={
                    "section_title": tc.section_title,
                    **tc.metadata, # parse the node image snapshot
                },
            )
            for i, tc in enumerate(text_chunks)
        ]

        db.add_all(chunk_records)

        # ── 8. Update source status ───────────────────────────────────────────
        source.status = SourceStatus.READY
        source.chunk_count = len(chunk_records)
        await db.commit()

        logger.info(
            "Ingestion complete",
            source_id=source_id,
            chunks=len(chunk_records),
        )

    except (Exception, asyncio.CancelledError) as exc:
        await db.rollback()
        logger.error(
            "Ingestion failed",
            source_id=source_id,
            error=str(exc),
            traceback=traceback.format_exc(),
        )
        # Update source to FAILED
        try:
            result = await db.execute(select(Source).where(Source.id == source_uuid))
            source = result.scalar_one_or_none()
            if source:
                source.status = SourceStatus.FAILED
                source.error_message = str(exc)[:2000]
                await db.commit()
        except Exception:
            pass
        raise
