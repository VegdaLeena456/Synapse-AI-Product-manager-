"""
RAG Orchestrator — the brain of Phase 3.

Pipeline per user query:
  1. Load session & validate sources
  2. Rewrite query (resolve pronouns, add context)
  3. Embed rewritten query (Gemini text-embedding-004)
  4. Hybrid retrieve chunks (dense + sparse + RRF)
  5. Build context block + citations
  6. Construct full system prompt (mode persona + grounded context)
  7. Stream DeepSeek response token-by-token
  8. Persist user message + assistant message (with citations) to DB
  9. Yield SSE events: text | citations | metadata | done
"""
from __future__ import annotations

import asyncio
import contextlib
import json
import re
import uuid
from typing import Any, AsyncGenerator, Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.logging import logger
from app.models.chat_session import ChatSession
from app.models.message import Message
from app.models.mode import Mode
from app.models.source import Source, SourceStatus
from app.schemas.chat import (
    ChatRequest,
    CitationOut,
    SSECitations,
    SSEDone,
    SSEError,
    SSEMetadata,
    SSETextChunk,
)
from app.services.context_builder import (
    AssembledContext,
    NOT_FOUND_MESSAGE,
    build_context,
    build_system_prompt,
)
from app.services.embedding_service import embed_single
from app.services.llm_service import (
    generate_session_title,
    rewrite_query,
    stream_completion,
)
from app.services.retrieval_service import (
    hybrid_retrieve,
    rerank_chunks,
    expand_with_neighbors,
    prioritize_list_chunks,
    extract_complete_list,
    find_best_list_chunk,
    drop_partial_lists,
)


async def rag_stream(
    request: ChatRequest,
    project_id: uuid.UUID,
    user_id: uuid.UUID,
    db: AsyncSession,
) -> AsyncGenerator[str, None]:
    """
    Main RAG streaming entry point. Yields raw SSE strings.

    Each event is a JSON line prefixed with `data: ` and terminated with `\n\n`.
    Final event is `data: [DONE]\n\n`.

    Two regimes:
      - Project has READY sources → grounded RAG with citations.
      - No READY sources → general chat (plain LLM, no retrieval), so the bot
        still answers normally until sources are uploaded.
    """
    # Send a byte immediately so proxies/browsers see a live connection while
    # the first LLM token is being produced (the fallback chain can be slow).
    yield ": connected\n\n"

    async def pipeline_events() -> AsyncGenerator[str, None]:
        async for event in _rag_pipeline(request, project_id, user_id, db):
            yield event

    try:
        async for chunk in _with_heartbeat(pipeline_events()):
            yield chunk
    except asyncio.CancelledError:
        # Client disconnected — do NOT yield anything from here.
        logger.info("Chat stream cancelled by client")
        raise
    except Exception as exc:
        logger.error("RAG pipeline error", error=str(exc), exc_info=True)
        # Never leak internal exception text (encoding errors, provider errors,
        # stack details) into the chat UI. The full details are in the server log.
        error_event = SSEError(
            message="Something went wrong while generating this answer. Please try again.",
        )
        yield f"data: {error_event.model_dump_json()}\n\n"

    yield "data: [DONE]\n\n"


async def _with_heartbeat(
    source: AsyncGenerator[str, None],
    interval: Optional[float] = None,
) -> AsyncGenerator[str, None]:
    """
    Relay SSE events from `source`, emitting a comment line whenever nothing
    has been written for `interval` seconds. Keeps long LLM fallbacks from
    being dropped by browsers / dev proxies as an idle connection.
    """
    interval = float(interval or settings.LLM_HEARTBEAT_INTERVAL or 10.0)
    queue: asyncio.Queue[tuple[str, Any]] = asyncio.Queue()

    async def pump() -> None:
        try:
            async for event in source:
                await queue.put(("data", event))
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # forwarded to the consumer
            await queue.put(("error", exc))
        finally:
            with contextlib.suppress(Exception):
                await queue.put(("end", None))

    task = asyncio.create_task(pump())
    try:
        while True:
            try:
                kind, payload = await asyncio.wait_for(queue.get(), timeout=interval)
            except asyncio.TimeoutError:
                yield ": keepalive\n\n"
                continue

            if kind == "data":
                yield f"data: {payload}\n\n"
            elif kind == "error":
                raise payload
            else:
                return
    finally:
        if not task.done():
            task.cancel()
        with contextlib.suppress(asyncio.CancelledError, Exception):
            await task


async def _general_chat_stream(
    request: ChatRequest,
    session: ChatSession,
    history: list[dict],
    mode: Optional[Mode],
    db: AsyncSession,
) -> AsyncGenerator[str, None]:
    """
    Plain chat (no sources uploaded/ready). Skips rewriting/embedding/retrieval
    and answers from the LLM's general knowledge. Same SSE events so the
    frontend needs no changes.
    """
    system_prompt = _general_system_prompt(
        mode.system_prompt if mode else _default_system_prompt()
    )
    messages = [{"role": "system", "content": system_prompt}]
    messages.extend(history)
    messages.append({"role": "user", "content": request.message})

    # Persist user message and COMMIT — no DB transaction stays open during
    # the slow, failure-prone LLM stream (otherwise row locks block later
    # writes/DELETEs and a dead LLM call rows the transaction forever).
    user_msg = Message(
        session_id=session.id,
        role="user",
        content=request.message,
        selected_source_ids=[],
        citations=[],
    )
    db.add(user_msg)
    session.title = session.title if session.title != "New Chat" else request.message[:60]
    await db.commit()

    full_response = ""
    async for token in stream_completion(
        messages,
        temperature=0.3,
        max_tokens=settings.LLM_CHAT_MAX_TOKENS,
    ):
        full_response += token
        yield SSETextChunk(content=token).model_dump_json()

    if not full_response.strip():
        raise RuntimeError("The LLM returned an empty response")

    from app.services.llm_service import current_provider, current_model

    provider = current_provider.get()
    model = current_model.get()

    # Short, fresh transaction for the assistant message
    assistant_msg = Message(
        session_id=session.id,
        role="assistant",
        content=full_response,
        selected_source_ids=[],
        citations=[],
        provider=provider,
        model=model,
    )
    db.add(assistant_msg)
    await db.commit()

    yield SSEMetadata(
        session_id=str(session.id),
        message_id=str(assistant_msg.id),
        mode=request.mode_slug,
        sources_searched=0,
        chunks_retrieved=0,
        provider=provider,
        model=model,
    ).model_dump_json()


async def _rag_pipeline(
    request: ChatRequest,
    project_id: uuid.UUID,
    user_id: uuid.UUID,
    db: AsyncSession,
) -> AsyncGenerator[str, None]:

    # ── 1. Resolve / create session ───────────────────────────────────────────
    session = await _resolve_session(
        request.session_id, project_id, user_id, db
    )

    # ── 2. Load mode ──────────────────────────────────────────────────────────
    mode = await _load_mode(request.mode_slug, db)

    # ── 3. Resolve source IDs ─────────────────────────────────────────────────
    source_ids = await _resolve_sources(
        request.selected_source_ids, project_id, user_id, db
    )

    # ── 4. Load conversation history for query rewriting ─────────────────────
    history = await _load_history(session.id, db, limit=6)

    # ── 4b. No sources uploaded/ready → plain general chat ───────────────────
    if not source_ids:
        logger.info(
            "No ready sources — using general chat mode",
            session_id=str(session.id),
        )
        async for event in _general_chat_stream(request, session, history, mode, db):
            yield event
        return

    # ── 5. Persist user message + COMMIT first (no locks across LLM calls) ────
    user_msg = Message(
        session_id=session.id,
        role="user",
        content=request.message,
        selected_source_ids=[str(s) for s in source_ids],
        citations=[],
    )
    db.add(user_msg)
    session.title = session.title if session.title != "New Chat" else request.message[:60]
    await db.commit()

    # ── 6. Rewrite query for better retrieval (LLM call, NO tx open) ──────────
    rewritten_query = await rewrite_query(request.message, history)

    # ── 7. Embed the query (external API call, NO tx open) ────────────────────
    query_embedding = await embed_single(rewritten_query)

    # ── 8. Hybrid retrieve (reads again — new short tx) ───────────────────────
    retrieved = await hybrid_retrieve(
        query_embedding=query_embedding,
        query_text=rewritten_query,
        project_id=project_id,
        source_ids=source_ids,
        db=db,
        top_n=settings.RAG_CANDIDATE_POOL,
    )

    # ── 8a. Log retrieval diagnostics ─────────────────────────────────────────
    if not retrieved:
        logger.warning(
            "Retrieval returned NO chunks",
            rewritten_query=rewritten_query[:120],
            source_count=len(source_ids),
        )
    else:
        logger.info(
            "Retrieval results",
            chunks=len(retrieved),
            top_dense=round(max(c.dense_score for c in retrieved), 3),
            top_sparse=round(max(c.sparse_score for c in retrieved), 3),
            sources=list({c.source_name for c in retrieved[:5]}),
        )

    # ── 8b. RE-RANK the retrieved chunks ──────────────────────────────────────
    if retrieved:
        retrieved = await asyncio.to_thread(
            rerank_chunks,
            rewritten_query,
            retrieved,
            settings.RAG_TOP_N,
        )
        logger.info("Re-ranking complete", top_chunks=len(retrieved))

     # ── 8c. Pull in neighbouring chunks ───────────────────────────────────────
    if retrieved and settings.RAG_NEIGHBOR_RADIUS > 0:
        retrieved = await expand_with_neighbors(
            retrieved,
            db,
            radius=settings.RAG_NEIGHBOR_RADIUS,
        )
        logger.info("Context chunks after expansion", chunks=len(retrieved))

    # ── 8d. For "list all …" questions, surface the richest list first ────────
    list_hint: list[str] | None = None
    if retrieved and _is_enumeration_query(request.message):
        # Retrieval may miss the master list when many near-identical service
        # pages are selected. Locate it deterministically across all selected
        # sources and force it into the context.
        best_list = await find_best_list_chunk(project_id, source_ids, db)
        if best_list is not None:
            retrieved = [best_list] + [
                chunk for chunk in retrieved if chunk.chunk_id != best_list.chunk_id
            ]

        retrieved = prioritize_list_chunks(retrieved)
        list_hint = extract_complete_list(retrieved)
        if list_hint:
            before = len(retrieved)
            retrieved = drop_partial_lists(retrieved, list_hint)
            logger.info(
                "List-priority ordering",
                chunks=len(retrieved),
                hint_items=len(list_hint),
                dropped_partial_lists=before - len(retrieved),
            )

    # FIX: Change this to "if not retrieved:" (notice the `not`)
    if not retrieved:
        yield SSETextChunk(content=NOT_FOUND_MESSAGE).model_dump_json()
        assistant_msg = Message(
            session_id=session.id,
            role="assistant",
            content=NOT_FOUND_MESSAGE,
            selected_source_ids=[str(s) for s in source_ids],
            citations=[],
        )
        db.add(assistant_msg)
        await db.commit()
        yield SSEMetadata(
            session_id=str(session.id),
            message_id=str(assistant_msg.id),
            mode=request.mode_slug,
            sources_searched=len(source_ids),
            chunks_retrieved=0,
        ).model_dump_json()
        return

    # ── 9. Build context + citations ──────────────────────────────────────────
    context: AssembledContext = build_context(retrieved)

    # ── 10. Construct system + conversation messages ───────────────────────────
    system_prompt = build_system_prompt(
        mode_system_prompt=mode.system_prompt if mode else _default_system_prompt(),
        context=context,
        source_count=len(set(c.source_id for c in retrieved)),
        list_items=list_hint,
        mode_slug=request.mode_slug,
        query=request.message,
    )

    messages = [{"role": "system", "content": system_prompt}]
    # Sanitize history to prevent anchoring on stale answers from prior turns.
    # Self-contained queries get assistant answers replaced with a placeholder;
    # follow-up queries keep full history for pronoun resolution.
    llm_history = _sanitize_history_for_freshness(history, request.message)
    messages.extend(llm_history)
    messages.append({"role": "user", "content": request.message})

    # Close the read transaction BEFORE streaming
    await db.commit()

    # ── 11. Stream LLM response (no transaction open) ─────────────────────────
    full_response = ""
    async for token in stream_completion(
        messages,
        temperature=0.0,
        max_tokens=settings.LLM_CHAT_MAX_TOKENS,
    ):
        full_response += token
        yield SSETextChunk(content=token).model_dump_json()

    if not full_response.strip():
        raise RuntimeError("The LLM returned an empty response")

    # ── 12. Extract citations from [N] markers in response ────────────────────
    active_citations = _extract_active_citations(full_response, context.citations)

    from app.services.llm_service import current_provider, current_model

    provider = current_provider.get()
    model = current_model.get()

    # ── 13. Persist assistant message (fresh short transaction) ───────────────
    assistant_msg = Message(
        session_id=session.id,
        role="assistant",
        content=full_response,
        selected_source_ids=[str(s) for s in source_ids],
        citations=[c.model_dump() for c in active_citations],
        provider=provider,
        model=model,
    )
    db.add(assistant_msg)
    await db.commit()

    # ── 14. Emit citations event ──────────────────────────────────────────────
    if active_citations:
        yield SSECitations(citations=active_citations).model_dump_json()

    # ── 15. Emit metadata event ───────────────────────────────────────────────
    yield SSEMetadata(
        session_id=str(session.id),
        message_id=str(assistant_msg.id),
        mode=request.mode_slug,
        sources_searched=len(source_ids),
        chunks_retrieved=len(retrieved),
        provider=provider,
        model=model,
    ).model_dump_json()


# ── Helpers ────────────────────────────────────────────────────────────────────

async def _resolve_session(
    session_id: Optional[uuid.UUID],
    project_id: uuid.UUID,
    user_id: uuid.UUID,
    db: AsyncSession,
) -> ChatSession:
    """Load existing session or create a new one."""
    if session_id:
        result = await db.execute(
            select(ChatSession).where(
                ChatSession.id == session_id,
                ChatSession.project_id == project_id,
                ChatSession.user_id == user_id,
            )
        )
        session = result.scalar_one_or_none()
        if session:
            return session

    # Create new session
    session = ChatSession(
        project_id=project_id,
        user_id=user_id,
        title="New Chat",
    )
    db.add(session)
    await db.flush()
    return session


async def _load_mode(slug: str, db: AsyncSession) -> Optional[Mode]:
    """Load mode by slug; fall back to 'general'."""
    result = await db.execute(select(Mode).where(Mode.slug == slug))
    mode = result.scalar_one_or_none()
    if not mode and slug != "general":
        result = await db.execute(select(Mode).where(Mode.slug == "general"))
        mode = result.scalar_one_or_none()
    return mode


async def _resolve_sources(
    selected_ids: list[uuid.UUID],
    project_id: uuid.UUID,
    user_id: uuid.UUID,
    db: AsyncSession,
) -> list[uuid.UUID]:
    """Return selected READY source IDs; if empty, use all project READY sources."""
    stmt = select(Source.id).where(
        Source.project_id == project_id,
        Source.user_id == user_id,
        Source.status == SourceStatus.READY,
    )
    if selected_ids:
        stmt = stmt.where(Source.id.in_(selected_ids))

    result = await db.execute(stmt)
    return [row[0] for row in result.fetchall()]


# Questions that ask for a set of items benefit from surfacing the most
# complete list chunk first (see find_best_list_chunk). Keep this deliberately
# narrow: words like "service" (singular) or a bare "what is …" must not turn a
# targeted question into a "list everything" answer.
_ENUMERABLE_NOUN_RE = re.compile(
    r"\b(services|offerings|products|solutions|features|capabilities|"
    r"projects?|portfolio|games?|applications?|tools|technologies|offices)\b",
    re.IGNORECASE,
)
_LIST_INTENT_RE = re.compile(
    r"\b(list|all|every|enumerate|complete|full|what|which)\b",
    re.IGNORECASE,
)


def _is_enumeration_query(query: str) -> bool:
    return bool(
        _ENUMERABLE_NOUN_RE.search(query) and _LIST_INTENT_RE.search(query)
    )


# ── History sanitization (prevents anchoring on stale answers) ────────────────

_FOLLOWUP_RE = re.compile(
    r"\b(it|its|it's|they|them|their|theirs|this|that|these|those|"
    r"he|she|him|her|his|same|above|former|latter|there|"
    r"also|and|but|so|then|next|another|other|more)\b",
    re.IGNORECASE,
)


def _is_followup_query(query: str) -> bool:
    """Check if a query is a follow-up that depends on conversation context.

    A short imperative such as "list all projects" is self-contained even
    though it is only three words, so length alone must not mark it as a
    follow-up — otherwise stale assistant answers are kept for exactly the
    queries that need to be re-derived from fresh sources.
    """
    return bool(_FOLLOWUP_RE.search(query))


def _sanitize_history_for_freshness(
    history: list[dict],
    current_query: str,
) -> list[dict]:
    """
    For self-contained queries (not follow-ups), replace old assistant answers
    with a placeholder to prevent the LLM from anchoring on stale responses
    instead of re-reading the fresh source excerpts.

    Follow-up queries (with pronouns like "it", "they", "this") keep full
    history so the LLM can resolve references correctly.
    """
    if not history:
        return history

    # Follow-up queries need full history for context resolution
    if _is_followup_query(current_query):
        return history

    # Self-contained query: keep user messages but replace assistant content
    # so the LLM re-reads the fresh excerpts instead of copying old answers
    sanitized = []
    for msg in history:
        if msg["role"] == "assistant":
            sanitized.append({
                "role": "assistant",
                "content": "(Previous response — answer the current question fresh from the source excerpts below.)",
            })
        else:
            sanitized.append(msg)

    logger.info(
        "History sanitized for self-contained query",
        query=current_query[:80],
        history_turns=len(history),
    )
    return sanitized


async def _load_history(
    session_id: uuid.UUID, db: AsyncSession, limit: int = 6
) -> list[dict]:
    """Load the last N messages as OpenAI-format history."""
    result = await db.execute(
        select(Message)
        .where(Message.session_id == session_id)
        .where(Message.role.in_(["user", "assistant"]))
        .order_by(Message.created_at.desc())
        .limit(limit)
    )
    msgs = list(reversed(result.scalars().all()))
    return [
        {
            "role": m.role,
            # Old answers cite [N] against *their* own excerpts. Reusing those
            # markers in a new turn makes the model copy stale, mismatched
            # citations — strip them; the current excerpts are numbered afresh.
            "content": re.sub(r"\s*\[\d+\]", "", m.content) if m.role == "assistant" else m.content,
        }
        for m in msgs
    ]


def _extract_active_citations(
    response_text: str,
    all_citations: list[CitationOut],
) -> list[CitationOut]:
    """
    Find all [N] markers actually used in the response and return
    the corresponding CitationOut objects (deduped, ordered by index).
    """
    used_indices = set(int(n) for n in re.findall(r"\[(\d+)\]", response_text))
    return [c for c in all_citations if c.citation_index in used_indices]


def _default_system_prompt() -> str:
    return (
        "You are Synapse AI, a precise research assistant. "
        "You answer questions strictly from the provided source documents. "
        "Be concise, accurate, and always cite your sources."
    )


def _general_system_prompt(mode_system_prompt: str) -> str:
    """
    System prompt for chatting when the project has no ready sources.
    Overrides the mode persona's source-grounding clauses so the model answers
    normally from general knowledge.
    """
    return f"""{mode_system_prompt}

## Important Notice — No Sources Uploaded
The user has NOT uploaded any sources in this project yet, so there is no
"provided source context" at all. Ignore every instruction above that tells you
to answer strictly from sources or to use [N] citations.

Answer the user's question normally and thoroughly from your own knowledge.
If the question depends on documents or data the user hasn't uploaded yet,
briefly suggest uploading a related source so you can answer from it.
"""
