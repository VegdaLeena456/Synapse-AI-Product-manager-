"""
Chat API endpoints — SSE streaming + session management.

Routes:
  POST /projects/{project_id}/chat/stream         → SSE streaming response
  GET  /projects/{project_id}/chat/sessions       → List sessions
  GET  /projects/{project_id}/chat/sessions/{id}  → Get session + messages
  DELETE /projects/{project_id}/chat/sessions/{id} → Delete session
"""
from __future__ import annotations

import uuid
from typing import List

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from sqlalchemy import select, func
from sqlalchemy.orm import selectinload
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_db
from app.api.v1.endpoints.projects import _get_owned_project
from app.models.chat_session import ChatSession
from app.models.message import Message
from app.models.user import User
from app.schemas.chat import ChatRequest, ChatSessionOut, ChatSessionSummaryOut, MessageOut
from app.schemas.common import APIResponse
from app.services.rag_service import rag_stream

router = APIRouter(prefix="/projects/{project_id}/chat", tags=["Chat"])


# ── Streaming chat ────────────────────────────────────────────────────────────

@router.post("/stream")
async def chat_stream(
    project_id: uuid.UUID,
    request_body: ChatRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> StreamingResponse:
    """
    Stream a grounded RAG response using Server-Sent Events.

    The client receives a series of events:
      data: {"type":"text","content":"..."}
      data: {"type":"text","content":"..."}
      ...
      data: {"type":"citations","citations":[...]}
      data: {"type":"metadata","session_id":"...","chunks_retrieved":8}
      data: [DONE]

    Set `Accept: text/event-stream` in request headers.
    """
    await _get_owned_project(project_id, current_user.id, db)

    async def generate():
        async for chunk in rag_stream(
            request=request_body,
            project_id=project_id,
            user_id=current_user.id,
            db=db,
        ):
            yield chunk


    return StreamingResponse(
        generate(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",  # Disable Nginx buffering
        },
    )


# ── Session management ────────────────────────────────────────────────────────

@router.get("/sessions", response_model=APIResponse[List[ChatSessionSummaryOut]])
async def list_sessions(
    project_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> APIResponse:
    """List all chat sessions for a project, newest first."""
    result = await db.execute(
        select(ChatSession, func.count(Message.id).label("message_count"))
        .outerjoin(Message, Message.session_id == ChatSession.id)
        .where(
            ChatSession.project_id == project_id,
            ChatSession.user_id == current_user.id,
        )
        .group_by(ChatSession.id)
        .order_by(ChatSession.updated_at.desc())
        .limit(50)
    )
    rows = result.all()
    return APIResponse(
        data=[
            ChatSessionSummaryOut(
                id=session.id,
                project_id=session.project_id,
                title=session.title,
                mode_id=session.mode_id,
                created_at=session.created_at,
                updated_at=session.updated_at,
                message_count=message_count,
            )
            for session, message_count in rows
        ]
    )


@router.get("/sessions/{session_id}", response_model=APIResponse[ChatSessionOut])
async def get_session(
    project_id: uuid.UUID,
    session_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> APIResponse:
    """Get a chat session with its full message history."""
    result = await db.execute(
        select(ChatSession)
        .options(selectinload(ChatSession.messages))
        .where(
            ChatSession.id == session_id,
            ChatSession.project_id == project_id,
            ChatSession.user_id == current_user.id,
        )
    )
    session = result.scalar_one_or_none()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    session_out = ChatSessionOut.model_validate(session)
    session_out.messages = [
        _message_to_out(m) for m in sorted(session.messages, key=lambda m: m.created_at)
    ]
    return APIResponse(data=session_out)


@router.delete("/sessions/{session_id}", response_model=APIResponse[None])
async def delete_session(
    project_id: uuid.UUID,
    session_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> APIResponse:
    """Delete a chat session and all its messages."""
    result = await db.execute(
        select(ChatSession).where(
            ChatSession.id == session_id,
            ChatSession.project_id == project_id,
            ChatSession.user_id == current_user.id,
        )
    )
    session = result.scalar_one_or_none()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    await db.delete(session)
    await db.commit()
    return APIResponse(message="Session deleted")


# ── Helper ────────────────────────────────────────────────────────────────────

def _message_to_out(m: Message) -> MessageOut:
    from app.schemas.chat import CitationOut
    citations = [CitationOut(**c) for c in (m.citations or [])]
    return MessageOut(
        id=m.id,
        session_id=m.session_id,
        role=m.role,
        content=m.content,
        citations=citations,
        selected_source_ids=m.selected_source_ids or [],
        provider=m.provider,
        model=m.model,
        created_at=m.created_at,
    )
