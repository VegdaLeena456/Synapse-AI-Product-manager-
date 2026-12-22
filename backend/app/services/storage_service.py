"""
MinIO object storage service with local disk fallback for high resilience.
"""
import asyncio
import io
import os
from functools import partial
from pathlib import Path
from typing import Optional

from minio import Minio
from minio.error import S3Error

from app.core.config import settings
from app.core.logging import logger

LOCAL_STORAGE_DIR = Path("uploads")


def _local_path(object_key: str) -> Path:
    root = LOCAL_STORAGE_DIR.resolve()
    path = (root / object_key).resolve()
    if not path.is_relative_to(root):
        raise ValueError("Invalid storage path")
    return path


class StorageService:
    """Async storage wrapper with automatic local file fallback."""

    def __init__(self) -> None:
        self._client = Minio(
            settings.MINIO_ENDPOINT,
            access_key=settings.MINIO_ACCESS_KEY,
            secret_key=settings.MINIO_SECRET_KEY,
            secure=settings.MINIO_SECURE,
        )
        self._bucket = settings.MINIO_BUCKET_NAME
        LOCAL_STORAGE_DIR.mkdir(parents=True, exist_ok=True)

    # ── Lifecycle ─────────────────────────────────────────────────────────────

    async def ensure_bucket(self) -> None:
        """Create the default bucket if it doesn't exist."""
        try:
            loop = asyncio.get_event_loop()
            exists = await loop.run_in_executor(
                None, self._client.bucket_exists, self._bucket
            )
            if not exists:
                await loop.run_in_executor(None, self._client.make_bucket, self._bucket)
                logger.info("MinIO bucket created", bucket=self._bucket)
        except Exception as e:
            logger.warning("MinIO unavailable, using local disk storage", error=str(e))

    # ── Upload ────────────────────────────────────────────────────────────────

    async def upload_bytes(
        self,
        object_key: str,
        data: bytes,
        content_type: str = "application/octet-stream",
    ) -> str:
        """Upload raw bytes to MinIO (or fallback to local disk) and return the object key."""
        local_path = _local_path(object_key)
        try:
            loop = asyncio.get_event_loop()
            stream = io.BytesIO(data)
            fn = partial(
                self._client.put_object,
                self._bucket,
                object_key,
                stream,
                len(data),
                content_type=content_type,
            )
            await asyncio.wait_for(loop.run_in_executor(None, fn), timeout=1.0)
            logger.info("Uploaded object to MinIO", key=object_key, size=len(data))
        except Exception as e:
            # Fallback to local disk storage
            logger.info("MinIO unavailable, saving locally", key=object_key, error=str(e))
            local_path.parent.mkdir(parents=True, exist_ok=True)
            local_path.write_bytes(data)

        return object_key

    # ── Download ──────────────────────────────────────────────────────────────

    async def download_bytes(self, object_key: str) -> bytes:
        """Download an object from local disk or MinIO."""
        local_path = _local_path(object_key)
        if local_path.exists():
            return local_path.read_bytes()

        loop = asyncio.get_event_loop()
        fn = partial(self._client.get_object, self._bucket, object_key)
        response = await asyncio.wait_for(loop.run_in_executor(None, fn), timeout=2.0)
        try:
            data = response.read()
        finally:
            response.close()
            response.release_conn()
        return data

    async def get_presigned_url(
        self, object_key: str, expires_seconds: int = 3600
    ) -> str:
        """Generate a presigned GET URL for temporary access."""
        local_path = _local_path(object_key)
        if local_path.exists():
            return f"/api/v1/storage/{object_key}"

        from datetime import timedelta
        loop = asyncio.get_event_loop()
        fn = partial(
            self._client.presigned_get_object,
            self._bucket,
            object_key,
            expires=timedelta(seconds=expires_seconds),
        )
        try:
            return await asyncio.wait_for(loop.run_in_executor(None, fn), timeout=1.5)
        except Exception:
            return f"/api/v1/storage/{object_key}"

    # ── Delete ────────────────────────────────────────────────────────────────

    async def delete_object(self, object_key: str) -> None:
        """Delete an object from local storage and MinIO."""
        local_path = _local_path(object_key)
        if local_path.exists():
            try:
                local_path.unlink()
            except Exception:
                pass

        try:
            loop = asyncio.get_event_loop()
            fn = partial(self._client.remove_object, self._bucket, object_key)
            await asyncio.wait_for(loop.run_in_executor(None, fn), timeout=1.0)
            logger.info("Deleted object from MinIO", key=object_key)
        except Exception:
            pass
