"""
Storage endpoint — serves uploaded files, snapshots, and media from local disk or MinIO.
"""
from pathlib import Path
from fastapi import APIRouter, HTTPException, Response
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


@router.get("/{object_key:path}")
async def get_storage_object(object_key: str):
    """Serve any stored object by object_key from local disk or MinIO."""
    clean_key = object_key.strip().lstrip("/")
    
    # 1. Try local disk storage
    local_path = (LOCAL_STORAGE_DIR / clean_key).resolve()
    # Security: prevent path traversal outside LOCAL_STORAGE_DIR
    if not str(local_path).startswith(str(LOCAL_STORAGE_DIR.resolve())):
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
            raise HTTPException(status_code=404, detail=f"Storage object not found: {clean_key}")

    ext = clean_key.rsplit(".", 1)[-1].lower() if "." in clean_key else ""
    media_type = MIME_TYPES.get(ext, "application/octet-stream")

    return Response(
        content=data,
        media_type=media_type,
        headers={
            "Cache-Control": "public, max-age=86400",
            "Content-Disposition": f'inline; filename="{local_path.name}"',
        },
    )

