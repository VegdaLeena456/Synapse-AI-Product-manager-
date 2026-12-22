"""
Storage endpoint — serves uploaded files, snapshots, and media from local disk or MinIO.
All access is authenticated and restricted to objects owned by the current user.
"""
import re
from pathlib import Path
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_db
from app.models.source import Source, SourceType
from app.models.user import User
from app.services.storage_service import StorageService, LOCAL_STORAGE_DIR

router = APIRouter(prefix="/storage", tags=["Storage"])

MIME_TYPES = {
    "png": "image/png",
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "webp": "image/webp",
    "gif": "image/gif",
    "svg": "image/svg+xml",
    "pdf": "application/pdf",
    "txt": "text/plain; charset=utf-8",
    "json": "application/json",
}

_FIGMA_FILE_KEY_RE = re.compile(r"^[A-Za-z0-9]+$")


def _content_disposition(filename: str) -> str:
    safe_name = Path((filename or "download").replace("\\", "/")).name
    safe_name = safe_name.replace("\r", "").replace("\n", "").replace('"', "'") or "download"
    ascii_name = safe_name.encode("ascii", "ignore").decode("ascii") or "download"
    return f"inline; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(safe_name)}"


async def _assert_object_access(
    clean_key: str,
    user_id,
    db: AsyncSession,
) -> None:
    """Allow a user to read only objects tied to one of their sources."""
    result = await db.execute(
        select(Source.id)
        .where(Source.user_id == user_id, Source.storage_path == clean_key)
        .limit(1)
    )
    if result.scalar_one_or_none():
        return

    if clean_key.startswith("figma/"):
        parts = clean_key.split("/")
        if len(parts) >= 3 and _FIGMA_FILE_KEY_RE.fullmatch(parts[1]):
            file_key = parts[1]
            result = await db.execute(
                select(Source.id)
                .where(
                    Source.user_id == user_id,
                    Source.type == SourceType.FIGMA,
                    or_(
                        Source.storage_path == file_key,
                        Source.storage_path.like(f"{file_key}|%"),
                    ),
                )
                .limit(1)
            )
            if result.scalar_one_or_none():
                return

    raise HTTPException(status_code=404, detail="Storage object not found")


@router.get("/{object_key:path}")
async def get_storage_object(
    object_key: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Serve a stored object if the authenticated user owns it."""
    clean_key = object_key.strip().lstrip("/")
    if (
        not clean_key
        or "\\" in clean_key
        or any(part in ("", ".", "..") for part in clean_key.split("/"))
    ):
        raise HTTPException(status_code=400, detail="Invalid storage path")

    await _assert_object_access(clean_key, current_user.id, db)

    # 1. Try local disk storage
    storage_root = LOCAL_STORAGE_DIR.resolve()
    local_path = (storage_root / clean_key).resolve()
    # Security: prevent path traversal outside LOCAL_STORAGE_DIR
    if not local_path.is_relative_to(storage_root):
        raise HTTPException(status_code=400, detail="Invalid storage path")

    data = None
    if local_path.is_file():
        try:
            data = local_path.read_bytes()
        except Exception:
            pass

    # 2. Try MinIO storage service if not on local disk
    if data is None:
        storage = StorageService()
        try:
            data = await storage.download_bytes(clean_key)
        except Exception:
            raise HTTPException(status_code=404, detail="Storage object not found")

    ext = clean_key.rsplit(".", 1)[-1].lower() if "." in clean_key else ""
    media_type = MIME_TYPES.get(ext, "application/octet-stream")

    return Response(
        content=data,
        media_type=media_type,
        headers={
            "Cache-Control": "private, max-age=3600",
            "Content-Disposition": _content_disposition(local_path.name),
        },
    )
