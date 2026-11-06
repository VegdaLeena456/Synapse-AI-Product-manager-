"""
Celery ingestion task — wraps the async ingestion pipeline.

Usage:
    ingest_source.delay(source_id)
    ingest_source.apply_async(args=[source_id], countdown=0)
"""
import asyncio
import uuid

from celery import Task

from app.workers.celery_app import celery_app
from app.core.logging import logger


class IngestionTask(Task):
    """Custom base task with per-worker async event loop."""
    abstract = True
    _loop: asyncio.AbstractEventLoop | None = None

    @property
    def loop(self) -> asyncio.AbstractEventLoop:
        if self._loop is None or self._loop.is_closed():
            self._loop = asyncio.new_event_loop()
            asyncio.set_event_loop(self._loop)
        return self._loop


@celery_app.task(
    base=IngestionTask,
    name="app.workers.tasks.ingestion.ingest_source",
    bind=True,
    max_retries=3,
    default_retry_delay=60,
    acks_late=True,
    track_started=True,
)
def ingest_source(self: IngestionTask, source_id: str) -> dict:
    """
    Celery task: download, extract, chunk, embed, and store a source.

    Args:
        source_id: UUID string of the Source record.

    Returns:
        dict with status and chunk count on success.
    """
    logger.info("Celery task started", task_id=self.request.id, source_id=source_id)

    try:
        result = self.loop.run_until_complete(_run(source_id))
        logger.info("Celery task finished", source_id=source_id, result=result)
        return result

    except Exception as exc:
        logger.error("Celery task failed", source_id=source_id, error=str(exc))
        # Retry with exponential back-off
        raise self.retry(
            exc=exc,
            countdown=min(60 * (2 ** self.request.retries), 600),  # max 10 min
        )


async def _run(source_id: str) -> dict:
    """Async entry point — creates its own DB session."""
    from app.db.session import WorkerSessionLocal
    from app.services.ingestion_service import run_ingestion_pipeline

    async with WorkerSessionLocal() as db:
        await run_ingestion_pipeline(source_id, db)

    # Return summary from DB
    from sqlalchemy import select
    from app.models.source import Source

    async with WorkerSessionLocal() as db:
        result = await db.execute(
            select(Source.status, Source.chunk_count)
            .where(Source.id == uuid.UUID(source_id))
        )
        row = result.first()
        return {
            "source_id": source_id,
            "status": row.status.value if row else "unknown",
            "chunk_count": row.chunk_count if row else 0,
        }
