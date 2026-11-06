"""
Celery application factory.
"""
from celery import Celery

from app.core.config import settings

celery_app = Celery(
    "synapse_ai",
    broker=settings.CELERY_BROKER_URL,
    backend=settings.CELERY_RESULT_BACKEND,
    include=[
        "app.workers.tasks.ingestion",
    ],
)

celery_app.conf.update(
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    timezone="UTC",
    enable_utc=True,
    task_track_started=True,
    task_acks_late=True,
    worker_prefetch_multiplier=1,  # One task at a time per worker (CPU-bound)
    task_routes={
        "app.workers.tasks.ingestion.*": {"queue": "ingestion"},
    },
)
