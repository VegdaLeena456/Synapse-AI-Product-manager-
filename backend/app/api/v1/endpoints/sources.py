"""
Sources API endpoints — upload files, add URLs/text, list, delete, status poll.
Phase 2: Fully integrated with Celery ingestion pipeline.
"""
import uuid
from pathlib import Path
from typing import List, Optional
from urllib.parse import quote, urlparse

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status, BackgroundTasks
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_db
from app.api.v1.endpoints.projects import _get_owned_project
from app.models.chunk import Chunk
from app.models.project import Project
from app.models.source import Source, SourceStatus, SourceType
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.source import SourceCreateText, SourceCreateURL, SourceOut
from app.services.storage_service import StorageService
from app.utils.figma_parser import parse_figma_url
from app.utils.url_safety import UrlSafetyError, is_youtube_url, validate_public_url
from pydantic import BaseModel
from app.services.ingestion_service import run_ingestion_pipeline


router = APIRouter(prefix="/projects/{project_id}/sources", tags=["Sources"])

# MIME types → source type. Unknown-but-seen browsers (Windows sometimes sends
# application/octet-stream) are recovered by the extension fallback below.
ALLOWED_MIME_TYPES: dict[str, SourceType] = {
    # Classic docs
    "application/pdf": SourceType.PDF,
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": SourceType.DOCX,
    "application/msword": SourceType.DOCX,
    "text/plain": SourceType.TEXT,
    # Images (OCR)
    "image/png": SourceType.IMAGE,
    "image/jpeg": SourceType.IMAGE,
    "image/webp": SourceType.IMAGE,
    "image/gif": SourceType.IMAGE,
    "image/bmp": SourceType.IMAGE,
    "image/tiff": SourceType.IMAGE,
    # Everything else handled by the `unstructured` library as DOCUMENT
    "application/vnd.openxmlformats-officedocument.presentationml.presentation": SourceType.DOCUMENT,  # pptx
    "application/vnd.ms-powerpoint": SourceType.DOCUMENT,    # ppt
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": SourceType.DOCUMENT,           # xlsx
    "application/vnd.ms-excel": SourceType.DOCUMENT,         # xls
    "application/vnd.oasis.opendocument.text": SourceType.DOCUMENT,  # odt
    "text/csv": SourceType.DOCUMENT,
    "text/html": SourceType.DOCUMENT,
    "application/rtf": SourceType.DOCUMENT,
    "application/epub+zip": SourceType.DOCUMENT,
    "message/rfc822": SourceType.DOCUMENT,                   # eml
    "application/json": SourceType.DOCUMENT,
}

# Extension fallback (used when the browser sends no/generic MIME type)
UPLOAD_EXT_MAP: dict[str, SourceType] = {
    "pdf": SourceType.PDF,
    "docx": SourceType.DOCX, "doc": SourceType.DOCX,
    "txt": SourceType.TEXT, "md": SourceType.TEXT, "markdown": SourceType.TEXT,
    "png": SourceType.IMAGE, "jpg": SourceType.IMAGE, "jpeg": SourceType.IMAGE,
    "webp": SourceType.IMAGE, "gif": SourceType.IMAGE, "bmp": SourceType.IMAGE, "tiff": SourceType.IMAGE,
    "pptx": SourceType.DOCUMENT, "ppt": SourceType.DOCUMENT,
    "xlsx": SourceType.DOCUMENT, "xls": SourceType.DOCUMENT, "xlsm": SourceType.DOCUMENT,
    "csv": SourceType.DOCUMENT, "tsv": SourceType.DOCUMENT,
    "html": SourceType.DOCUMENT, "htm": SourceType.DOCUMENT,
    "rtf": SourceType.DOCUMENT, "odt": SourceType.DOCUMENT, "epub": SourceType.DOCUMENT,
    "eml": SourceType.DOCUMENT, "json": SourceType.DOCUMENT,
}
MAX_FILE_SIZE = 50 * 1024 * 1024  # 50 MB


def _content_disposition(filename: str, disposition: str = "inline") -> str:
    safe_name = Path((filename or "download").replace("\\", "/")).name
    safe_name = safe_name.replace("\r", "").replace("\n", "").replace('"', "'") or "download"
    ascii_name = safe_name.encode("ascii", "ignore").decode("ascii") or "download"
    return f"{disposition}; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(safe_name)}"


class FigmaSourceRequest(BaseModel):
    url: str
    name: str

# ── List ──────────────────────────────────────────────────────────────────────

@router.get("", response_model=APIResponse[List[SourceOut]])
async def list_sources(
    project_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> APIResponse:
    """List all sources in a project, newest first."""
    await _get_owned_project(project_id, current_user.id, db)
    result = await db.execute(
        select(Source)
        .where(Source.project_id == project_id)
        .order_by(Source.created_at.desc())
    )
    return APIResponse(data=[SourceOut.model_validate(s) for s in result.scalars().all()])


# ── Upload file ───────────────────────────────────────────────────────────────

@router.post(
    "/upload",
    response_model=APIResponse[SourceOut],
    status_code=status.HTTP_201_CREATED,
)
async def upload_file_source(
    project_id: uuid.UUID,
    file: UploadFile = File(...),
    name: Optional[str] = Form(None),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> APIResponse:
    """Upload a file source — PDF, DOCX, TXT, MD, PPT/XLSX, HTML, CSV, EPUB, EML,
    JSON, images (OCR) and more. Triggers background ingestion."""
    project = await _get_owned_project(project_id, current_user.id, db)

    # Validate MIME type (also check extension as fallback — browsers on Windows
    # often send application/octet-stream)
    source_type = ALLOWED_MIME_TYPES.get(file.content_type or "")
    if not source_type and file.filename:
        ext = file.filename.rsplit(".", 1)[-1].lower()
        source_type = UPLOAD_EXT_MAP.get(ext)
    if not source_type:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Unsupported file type '{file.content_type}'. Allowed: PDF, DOCX, TXT/MD, "
                "PPT/PPTX, XLS/XLSX/CSV/TSV, HTML, RTF, ODT, EPUB, EML, JSON, and images "
                "PNG/JPG/JPEG/WEBP/GIF/BMP/TIFF"
            ),
        )

    content = await file.read()
    if len(content) > MAX_FILE_SIZE:
        raise HTTPException(status_code=413, detail="File exceeds 50 MB limit")
    if len(content) == 0:
        raise HTTPException(status_code=400, detail="File is empty")

    safe_filename = Path((file.filename or "upload").replace("\\", "/")).name or "upload"
    display_name = (name or safe_filename or "Untitled").strip()

    # Upload to MinIO
    storage = StorageService()
    object_key = f"{project_id}/{uuid.uuid4()}/{safe_filename}"
    await storage.upload_bytes(object_key, content, file.content_type or "application/octet-stream")

    # Create source record
    source = Source(
        project_id=project_id,
        user_id=current_user.id,
        name=display_name,
        type=source_type,
        status=SourceStatus.PENDING,
        storage_path=object_key,
        file_size_bytes=len(content),
        metadata_={"original_filename": safe_filename, "content_type": file.content_type},
    )
    db.add(source)
    project.source_count += 1
    # Commit BEFORE enqueueing: the fallback path runs ingestion in a separate
    # thread/session, which cannot see an uncommitted row (the source would
    # silently never be processed when Celery/Redis is unavailable).
    await db.commit()
    await db.refresh(source)

    # Enqueue Celery ingestion task
    task_id = _enqueue(str(source.id))
    if task_id:
        source.task_id = task_id
        await db.commit()
        await db.refresh(source)

    return APIResponse(data=SourceOut.model_validate(source), message="File uploaded — processing started")


# ── Add URL ───────────────────────────────────────────────────────────────────

@router.post(
    "/url",
    response_model=APIResponse[SourceOut],
    status_code=status.HTTP_201_CREATED,
)
async def add_url_source(
    project_id: uuid.UUID,
    payload: SourceCreateURL,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> APIResponse:
    """Add a web URL or YouTube URL as a source. Triggers background ingestion."""
    project = await _get_owned_project(project_id, current_user.id, db)

    clean_url = payload.url.strip()
    try:
        parsed = urlparse(clean_url)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid URL") from exc

    if is_youtube_url(clean_url):
        source_type = SourceType.YOUTUBE
    else:
        try:
            validate_public_url(clean_url)
        except UrlSafetyError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        source_type = SourceType.URL

    display_name = payload.name or parsed.netloc or clean_url[:80]

    source = Source(
        project_id=project_id,
        user_id=current_user.id,
        name=display_name,
        type=source_type,
        status=SourceStatus.PENDING,
        storage_path=clean_url,
        metadata_={"url": clean_url},
    )
    db.add(source)
    project.source_count += 1
    # See upload_file_source: commit before enqueueing so the background worker
    # session can see the row.
    await db.commit()
    await db.refresh(source)

    task_id = _enqueue(str(source.id))
    if task_id:
        source.task_id = task_id
        await db.commit()
        await db.refresh(source)

    return APIResponse(data=SourceOut.model_validate(source), message="URL added — processing started")


# ── Add text note ─────────────────────────────────────────────────────────────

@router.post(
    "/text",
    response_model=APIResponse[SourceOut],
    status_code=status.HTTP_201_CREATED,
)
async def add_text_source(
    project_id: uuid.UUID,
    payload: SourceCreateText,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> APIResponse:
    """Add a pasted text note as a source. Triggers background ingestion."""
    project = await _get_owned_project(project_id, current_user.id, db)

    storage = StorageService()
    encoded = payload.content.encode("utf-8")
    object_key = f"{project_id}/{uuid.uuid4()}/note.txt"
    await storage.upload_bytes(object_key, encoded, "text/plain")

    source = Source(
        project_id=project_id,
        user_id=current_user.id,
        name=payload.name,
        type=SourceType.TEXT,
        status=SourceStatus.PENDING,
        storage_path=object_key,
        file_size_bytes=len(encoded),
        metadata_={"word_count": len(payload.content.split())},
    )
    db.add(source)
    project.source_count += 1
    # Commit before enqueueing (background worker uses its own session).
    await db.commit()
    await db.refresh(source)

    task_id = _enqueue(str(source.id))
    if task_id:
        source.task_id = task_id
        await db.commit()
        await db.refresh(source)

    return APIResponse(data=SourceOut.model_validate(source), message="Text note added — processing started")


# ── Get single source ─────────────────────────────────────────────────────────

@router.get("/{source_id}", response_model=APIResponse[SourceOut])
async def get_source(
    project_id: uuid.UUID,
    source_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> APIResponse:
    """Get a single source — useful for polling status."""
    source = await _get_owned_source(source_id, project_id, current_user.id, db)
    return APIResponse(data=SourceOut.model_validate(source))


@router.get("/{source_id}/content")
async def get_source_content(
    project_id: uuid.UUID,
    source_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> APIResponse:
    """Get the parsed text content and extracted vector chunks of a source."""
    source = await _get_owned_source(source_id, project_id, current_user.id, db)

    result = await db.execute(
        select(Chunk)
        .where(Chunk.source_id == source_id)
        .order_by(Chunk.chunk_index.asc())
    )
    chunks = result.scalars().all()

    full_text = "\n\n".join(c.content for c in chunks)

    # Fallback to direct raw storage read if chunks not available (e.g. text notes)
    if not full_text and source.storage_path and not source.storage_path.startswith("http"):
        try:
            storage = StorageService()
            raw_bytes = await storage.download_bytes(source.storage_path)
            full_text = raw_bytes.decode("utf-8", errors="replace")[:100000]
        except Exception:
            pass

    return APIResponse(
        data={
            "source_id": str(source.id),
            "name": source.name,
            "type": source.type,
            "status": source.status,
            "chunk_count": len(chunks),
            "text_content": full_text,
            "chunks": [
                {
                    "id": str(c.id),
                    "chunk_index": c.chunk_index,
                    "page_number": c.page_number,
                    "content": c.content,
                    "metadata": c.metadata_ or {},
                }
                for c in chunks
            ],
            "storage_path": source.storage_path,
            "metadata": source.metadata_,
        }
    )


@router.get("/{source_id}/file")
async def get_source_file(
    project_id: uuid.UUID,
    source_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Download or view the raw uploaded document file."""
    source = await _get_owned_source(source_id, project_id, current_user.id, db)
    if not source.storage_path or source.storage_path.startswith("http"):
        raise HTTPException(status_code=400, detail="This source does not have a local stored file")

    storage = StorageService()
    try:
        data = await storage.download_bytes(source.storage_path)
    except Exception as e:
        raise HTTPException(status_code=404, detail=f"File not found in storage: {e}")

    content_type = source.metadata_.get("content_type")
    filename = source.metadata_.get("original_filename", source.name)

    # Derive accurate MIME type from filename extension if generic or missing
    if not content_type or content_type in ["application/octet-stream", ""]:
        ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
        ext_mime = {
            "pdf": "application/pdf",
            "png": "image/png",
            "jpg": "image/jpeg",
            "jpeg": "image/jpeg",
            "webp": "image/webp",
            "gif": "image/gif",
            "svg": "image/svg+xml",
            "txt": "text/plain; charset=utf-8",
            "md": "text/markdown; charset=utf-8",
            "html": "text/html; charset=utf-8",
            "csv": "text/csv; charset=utf-8",
            "json": "application/json",
            "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        }
        content_type = ext_mime.get(ext, "application/octet-stream")

    return Response(
        content=data,
        media_type=content_type,
        headers={
            "Content-Disposition": _content_disposition(str(filename)),
            "Cache-Control": "private, max-age=3600",
        }
    )



# ── Re-process ────────────────────────────────────────────────────────────────

@router.post("/{source_id}/reprocess", response_model=APIResponse[SourceOut])
async def reprocess_source(
    project_id: uuid.UUID,
    source_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> APIResponse:
    """Re-trigger ingestion for a FAILED source."""
    source = await _get_owned_source(source_id, project_id, current_user.id, db)

    if source.status not in (SourceStatus.FAILED, SourceStatus.READY):
        raise HTTPException(status_code=409, detail="Source is currently processing")

    source.status = SourceStatus.PENDING
    source.error_message = None
    # Commit the reset before enqueueing; the fallback worker thread opens its
    # own session and must see the PENDING state.
    await db.commit()

    task_id = _enqueue(str(source.id))
    if task_id:
        source.task_id = task_id
    await db.commit()
    await db.refresh(source)

    return APIResponse(data=SourceOut.model_validate(source), message="Re-processing started")


# ── Delete ────────────────────────────────────────────────────────────────────

@router.delete("/{source_id}", response_model=APIResponse[None])
async def delete_source(
    project_id: uuid.UUID,
    source_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> APIResponse:
    """Delete a source, its chunks, and its stored file."""
    project = await _get_owned_project(project_id, current_user.id, db)
    source = await _get_owned_source(source_id, project_id, current_user.id, db)

    # Remove from MinIO if it's an uploaded file (not a URL)
    if source.storage_path and not source.storage_path.startswith("http"):
        try:
            storage = StorageService()
            await storage.delete_object(source.storage_path)
        except Exception:
            pass  # Don't fail delete if storage cleanup fails

    await db.delete(source)
    if project.source_count > 0:
        project.source_count -= 1

    return APIResponse(message="Source deleted")


# ── Helpers ────────────────────────────────────────────────────────────────────

async def _get_owned_source(
    source_id: uuid.UUID,
    project_id: uuid.UUID,
    user_id: uuid.UUID,
    db: AsyncSession,
) -> Source:
    result = await db.execute(
        select(Source).where(
            Source.id == source_id,
            Source.project_id == project_id,
            Source.user_id == user_id,
        )
    )
    source = result.scalar_one_or_none()
    if not source:
        raise HTTPException(status_code=404, detail="Source not found")
    return source


def _is_redis_available() -> bool:
    import socket
    from urllib.parse import urlparse
    from app.core.config import settings
    try:
        parsed = urlparse(settings.REDIS_URL)
        host = parsed.hostname or "localhost"
        port = parsed.port or 6379
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.settimeout(0.2)
            return s.connect_ex((host, port)) == 0
    except Exception:
        return False


def _enqueue(source_id: str) -> Optional[str]:
    """Fire the Celery ingestion task; falls back instantly to background thread if Celery/Redis is down."""
    if _is_redis_available():
        try:
            from app.workers.tasks.ingestion import ingest_source
            task = ingest_source.delay(source_id)
            return task.id
        except Exception:
            pass

    import asyncio
    import logging
    import threading

    def _run_bg():
        from app.workers.tasks.ingestion import _run
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        try:
            loop.run_until_complete(_run(source_id))
        except Exception as err:
            logging.getLogger(__name__).error("Fallback background ingestion error: %s", err)
        finally:
            loop.close()

    thread = threading.Thread(target=_run_bg, daemon=True)
    thread.start()
    return "local_bg_worker"

# ── Figma ────────────────────────────────────────────────────────────────────
@router.post("/figma", response_model=APIResponse[SourceOut], status_code=status.HTTP_201_CREATED)
async def add_figma_source(
    project_id: uuid.UUID,
    body: FigmaSourceRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    # 1. Verify project ownership
    project = await _get_owned_project(project_id, current_user.id, db)

    # 2. Parse the URL
    try:
        file_key, node_id = parse_figma_url(body.url)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    # 3. Save to Database (WITH DEFAULTS TO PREVENT CRASHES)
    storage_path = f"{file_key}|{node_id}" if node_id else file_key
    
    new_source = Source(
        project_id=project_id,
        user_id=current_user.id,
        name=body.name,
        type=SourceType.FIGMA,
        status=SourceStatus.PENDING,
        storage_path=storage_path,
        metadata_={},            
        chunk_count=0,           
        file_size_bytes=0,       
    )
    db.add(new_source)
    project.source_count += 1
    await db.commit()
    await db.refresh(new_source)

    # 4. Enqueue Ingestion
    task_id = _enqueue(str(new_source.id))
    if task_id:
        new_source.task_id = task_id
        await db.commit()
        await db.refresh(new_source)
    
    return APIResponse(data=SourceOut.model_validate(new_source), message="Figma ingestion started")