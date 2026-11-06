"""
Hybrid retrieval service — combines dense (vector) and sparse (trigram) search.

Strategy:
  1. Dense retrieval: cosine similarity via pgvector (top K)
  2. Sparse retrieval: pg_trgm similarity on content (top K)
  3. Reciprocal Rank Fusion (RRF) to merge and re-rank results
  4. Optionally cross-encoder rerank (FlashRank) or a dependency-free fallback
  5. Expand the winning chunks with their neighbours so answers that span a
     chunk boundary (e.g. a long service list) are never cut in half
"""
from __future__ import annotations

import re
import uuid
from dataclasses import dataclass, field
from typing import Optional

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.logging import logger
from app.models.chunk import Chunk
from app.models.source import Source

# ── Tuning ────────────────────────────────────────────────────────────────────
DENSE_TOP_K = 50       # Search deeper: return top 50 vector matches
SPARSE_TOP_K = 50      #  Search deeper: return top 50 keyword matches
RRF_K = 60
# How many fused candidates to keep for reranking. This must be deep enough for
# semantic-only matches (the real "services" block ranks ~23 by cosine but not
# at all by trigram, so a shallow top-10 slice would throw it away).
FINAL_TOP_N = 30
MIN_DENSE_SCORE = 0.25
MIN_SPARSE_SCORE = 0.05
# Neighbour expansion: pull in chunk_index ± N around every winning chunk.
NEIGHBOR_RADIUS = 1
MAX_EXPANDED_CHUNKS = 40


@dataclass
class RetrievedChunk:
    """A chunk candidate with retrieval scores."""
    chunk_id: uuid.UUID
    source_id: uuid.UUID
    project_id: uuid.UUID
    content: str
    page_number: Optional[int]
    char_start: int
    char_end: int
    chunk_index: int = 0
    metadata: dict = field(default_factory=dict)
    section_title: Optional[str] = None
    # Source info (joined)
    source_name: str = ""
    source_type: str = ""
    # Scores
    dense_score: float = 0.0
    sparse_score: float = 0.0
    rrf_score: float = 0.0
    rerank_score: float = 0.0


async def hybrid_retrieve(
    query_embedding: list[float],
    query_text: str,
    project_id: uuid.UUID,
    source_ids: list[uuid.UUID],
    db: AsyncSession,
    top_n: int = FINAL_TOP_N,
) -> list[RetrievedChunk]:
    """
    Hybrid retrieval over chunks belonging to the given project/sources.

    Args:
        query_embedding: 768-dim embedding of the user's query.
        query_text: Raw query text for trigram search.
        project_id: Filter to this project.
        source_ids: Filter to these sources (empty = all project sources).
        db: Async DB session.
        top_n: Number of final results to return.
    """
    source_id_strs = [str(s) for s in source_ids] if source_ids else []

    # ── 1. Dense retrieval ────────────────────────────────────────────────────
    dense_results = await _dense_retrieve(
        query_embedding, project_id, source_id_strs, db, DENSE_TOP_K
    )
    logger.info("Dense retrieval", count=len(dense_results))

    # ── 2. Sparse retrieval ───────────────────────────────────────────────────
    sparse_results = await _sparse_retrieve(
        query_text, project_id, source_id_strs, db, SPARSE_TOP_K
    )
    logger.info("Sparse retrieval", count=len(sparse_results))

    # ── 3. RRF Fusion ─────────────────────────────────────────────────────────
    fused = _reciprocal_rank_fusion(dense_results, sparse_results)
    fused = _dedupe_identical(fused)
    fused = [
        c for c in fused
        if c.dense_score >= MIN_DENSE_SCORE or c.sparse_score >= MIN_SPARSE_SCORE
    ]
    # Keep this log cheap and encoding-safe: dumping content excerpts here
    # crashed the whole chat request when the console used a non-UTF-8 code
    # page and a chunk contained a character like "→".
    logger.info(
        "Retrieved chunks",
        chunks=len(fused[:top_n]),
        sources=len({c.source_name for c in fused[:top_n]}),
    )

    # ── 4. Slice top N ────────────────────────────────────────────────────────
    top = fused[:top_n]
    logger.info("After RRF fusion", top_n=len(top))
    return top


def _dedupe_identical(chunks: list[RetrievedChunk]) -> list[RetrievedChunk]:
    """
    Drop chunks whose *entire* content is identical.

    Uploading the same page several times (common with screenshots) otherwise
    spends most of the prompt budget repeating one document, while other
    relevant chunks never make the cut. We compare the full normalised text —
    not a prefix — because distinct pages share the same navigation header.
    """
    seen: set[str] = set()
    unique: list[RetrievedChunk] = []
    for chunk in chunks:
        fingerprint = re.sub(r"\s+", " ", chunk.content or "").strip().lower()
        if fingerprint in seen:
            continue
        seen.add(fingerprint)
        unique.append(chunk)
    return unique


_LIST_ITEM_RE = re.compile(r"(?m)^\s*(?:[-*+•]|\d+[.)])\s+\S")

# Menu/footer labels that are navigation, not content.
_NAV_ITEM_LABELS = {
    "home", "about", "about us", "services", "portfolio", "contact",
    "start project", "quick links", "explore services", "get started",
    "view more", "our services", "company", "resources", "blog",
    "view project", "view all projects", "search projects",
    "all categories", "all industries", "all technologies",
    "start a project", "let's create something extraordinary",
}

_ITEM_LINE_RE = re.compile(r"^\s*(?:[-*+•]|\d+[.)])\s+(.*\S)\s*$")

# Description lines under a list item are indented, e.g.
#   - Website Development
#    - Scalable, high-performance websites built with modern …
_INDENTED_DESC_RE = re.compile(r"^\s+[-*+•]\s+\S")


def _described_item_count(text: str) -> int:
    """Count list items that are followed by an indented description line."""
    lines = (text or "").splitlines()
    count = 0
    for i, line in enumerate(lines):
        match = _ITEM_LINE_RE.match(line)
        if not match:
            continue
        item = match.group(1).strip()
        if not item or len(item) > 64:
            continue
        for nxt in lines[i + 1:]:
            if not nxt.strip():
                continue
            if _INDENTED_DESC_RE.match(nxt):
                count += 1
            break
    return count


def extract_list_items(text: str) -> list[str]:
    """
    Pull short bullet labels out of a chunk.

    Descriptions (long bullet lines) are skipped, so a block like

        - Website Development
          - Scalable, high-performance websites built with modern …

    yields ``Website Development`` and not the description.

    Some extractions join the first item to the intro line
    (``… in the digital age. - Website Development``), so inline `` - Item``
    segments are handled too.
    """
    items: list[str] = []
    seen: set[str] = set()
    for line in (text or "").splitlines():
        candidates: list[str] = []
        match = _ITEM_LINE_RE.match(line)
        if match:
            candidates.append(match.group(1))
        else:
            candidates.extend(
                m.group(1)
                for m in re.finditer(r"\s-\s+(.+?)(?=\s+-\s+|$)", line)
            )

        for candidate in candidates:
            item = candidate.strip().rstrip(" .;:")
            if not item or len(item) > 64 or item.count(" ") > 8:
                continue
            # Process steps such as "01 Understand & Align" are section labels,
            # not list entries. "3D Modelling" is unaffected (digit + letter).
            if re.match(r"^\d{1,2}\s", item):
                continue
            # Duration labels like "6 Months" and tech stacks from project
            # cards are metadata, not enumerable list items.
            if re.match(r"^\d+\s+months?$", item, re.IGNORECASE):
                continue
            lowered = item.lower()
            if lowered in _NAV_ITEM_LABELS or lowered in seen:
                continue
            seen.add(lowered)
            items.append(item)
    return items


def extract_complete_list(
    chunks: list[RetrievedChunk],
    min_items: int = 5,
) -> list[str] | None:
    """
    The most complete list is in the first chunk after list prioritisation.
    Return its item names only when it really looks like a described content
    list (not a contact form or footer menu, which also contain many bullets).
    """
    if not chunks:
        return None
    described = _described_item_count(chunks[0].content)
    if described < min_items:
        return None
    items = extract_list_items(chunks[0].content)
    if len(items) < min_items:
        return None
    # A real content list is mostly "item + indented description" pairs. A block
    # with far more bullets than described items is a nav/process section and
    # must not become the authoritative checklist.
    if len(items) > described * 2 + 2:
        logger.info(
            "Ignoring noisy list chunk",
            described_items=described,
            extracted_items=len(items),
        )
        return None
    return items


async def find_best_list_chunk(
    project_id: uuid.UUID,
    source_ids: list[uuid.UUID],
    db: AsyncSession,
    min_items: int = 5,
) -> Optional[RetrievedChunk]:
    """
    Deterministically find the richest described list across the selected
    sources.

    Retrieval can miss the master list when many single-service pages are
    selected: those pages look almost identical to each other and fill the
    candidate pool, while the one real "all services" block never makes the
    top N. For "list all …" questions we therefore scan the selected sources
    directly and keep the chunk with the most item+description pairs.
    """
    if not source_ids:
        return None

    sql = text("""
        SELECT c.id, c.source_id, c.project_id, c.content, c.chunk_index,
               c.page_number, c.char_start, c.char_end, c.metadata,
               s.name AS source_name, s.type AS source_type
        FROM chunks c
        JOIN sources s ON s.id = c.source_id
        WHERE c.project_id = CAST(:project_id AS uuid)
          AND c.source_id = ANY(CAST(:source_ids AS uuid[]))
        LIMIT 1000
    """)
    rows = (
        await db.execute(
            sql,
            {
                "project_id": str(project_id),
                "source_ids": [str(sid) for sid in source_ids],
            },
        )
    ).fetchall()

    best_row = None
    best_score = (0, 0)
    best_content = ""
    best_chunk_index = 0

    def consider(row, content: str, last_index: int) -> None:
        nonlocal best_row, best_score, best_content, best_chunk_index
        described = _described_item_count(content)
        if described < min_items:
            return
        items = extract_list_items(content)
        if len(items) < min_items:
            return
        noisy = max(0, len(items) - described)
        score = (described, -noisy)
        if score > best_score:
            best_score = score
            best_row = row
            best_content = content
            best_chunk_index = last_index

    # 1. Single chunks are the preferred source of truth. They are coherent:
    #    one section, one list.
    for row in rows:
        consider(row, row.content, int(row.chunk_index or 0))

    # 2. Only when no single chunk holds a complete list do we look at windows
    #    of consecutive chunks from the same section (a list split by a page
    #    break). Merging eagerly is harmful: it can glue the service list to the
    #    process/project sections and produce a 15-item "complete list".
    if best_row is None:
        ordered = sorted(rows, key=lambda r: (str(r.source_id), int(r.chunk_index or 0)))
        for i, row in enumerate(ordered):
            merged = row.content
            last_index = int(row.chunk_index or 0)
            for j in range(i + 1, min(i + 3, len(ordered))):
                nxt = ordered[j]
                if str(nxt.source_id) != str(row.source_id):
                    break
                if int(nxt.chunk_index or 0) != last_index + 1:
                    break
                if (row.metadata or {}).get("section_title") != (nxt.metadata or {}).get("section_title"):
                    break
                merged = f"{merged}\n{nxt.content}"
                last_index = int(nxt.chunk_index or 0)
                consider(row, merged, last_index)

    if best_row is None:
        return None

    logger.info(
        "Best list chunk",
        source_name=best_row.source_name,
        chunk_index=best_chunk_index,
        described_items=best_score[0],
    )
    return RetrievedChunk(
        chunk_id=uuid.UUID(str(best_row.id)),
        source_id=uuid.UUID(str(best_row.source_id)),
        project_id=uuid.UUID(str(best_row.project_id)),
        content=best_content,
        page_number=best_row.page_number,
        char_start=best_row.char_start or 0,
        char_end=best_row.char_end or 0,
        chunk_index=best_chunk_index,
        metadata=best_row.metadata or {},
        section_title=(best_row.metadata or {}).get("section_title"),
        source_name=best_row.source_name,
        source_type=best_row.source_type,
    )


def drop_partial_lists(
    chunks: list[RetrievedChunk],
    reference_items: list[str],
) -> list[RetrievedChunk]:
    """
    Remove chunks that only repeat a *subset* of the complete list.

    The footer menu on every page repeats 6–9 service names. Keeping it next
    to the full 12-item list invites the model to answer from the shorter copy.
    """
    reference = {item.lower() for item in reference_items}
    kept: list[RetrievedChunk] = []
    for chunk in chunks:
        items = extract_list_items(chunk.content)
        if 3 <= len(items) < len(reference):
            if {item.lower() for item in items} <= reference:
                continue
        kept.append(chunk)
    return kept


def prioritize_list_chunks(chunks: list[RetrievedChunk]) -> list[RetrievedChunk]:
    """
    Put the chunk with the most complete bulleted list first.

    Small models (and long prompts in general) suffer from "lost in the
    middle": a full 12-item list placed in the centre of the context is often
    replaced by a shorter footer menu that appears earlier. For enumeration
    questions, surfacing the richest list first makes the complete version the
    one the model is most likely to copy.
    """
    def list_weight(chunk: RetrievedChunk) -> tuple[int, int, int]:
        content = chunk.content or ""
        return (
            _described_item_count(content),
            len(_LIST_ITEM_RE.findall(content)),
            len(content),
        )

    return sorted(chunks, key=list_weight, reverse=True)


# ── Dense retrieval ────────────────────────────────────────────────────────────

async def _dense_retrieve(
    query_embedding: list[float],
    project_id: uuid.UUID,
    source_ids: list[str],
    db: AsyncSession,
    limit: int,
) -> list[RetrievedChunk]:
    """Cosine similarity search via pgvector."""
    embedding_str = "[" + ",".join(str(x) for x in query_embedding) + "]"

    source_filter = (
        "AND c.source_id = ANY(CAST(:source_ids AS uuid[]))"
        if source_ids
        else ""
    )

    sql = text(f"""
        SELECT
            c.id,
            c.source_id,
            c.project_id,
            c.content,
            c.chunk_index,
            c.page_number,
            c.char_start,
            c.char_end,
            c.metadata,
            s.name     AS source_name,
            s.type     AS source_type,
            1 - (c.embedding <=> CAST(:embedding AS vector)) AS dense_score
        FROM chunks c
        JOIN sources s ON s.id = c.source_id
        WHERE c.project_id = CAST(:project_id AS uuid)
          AND c.embedding IS NOT NULL
          {source_filter}
          AND (1 - (c.embedding <=> CAST(:embedding AS vector))) >= :min_score
        ORDER BY c.embedding <=> CAST(:embedding AS vector)
        LIMIT :limit
    """)

    params: dict = {
        "embedding": embedding_str,
        "project_id": str(project_id),
        "min_score": MIN_DENSE_SCORE,
        "limit": limit,
    }
    if source_ids:
        params["source_ids"] = source_ids

    result = await db.execute(sql, params)
    rows = result.fetchall()

    return [
        RetrievedChunk(
            chunk_id=uuid.UUID(str(r.id)),
            source_id=uuid.UUID(str(r.source_id)),
            project_id=uuid.UUID(str(r.project_id)),
            content=r.content,
            page_number=r.page_number,
            char_start=r.char_start or 0,
            char_end=r.char_end or 0,
            chunk_index=r.chunk_index or 0,
            metadata=r.metadata or {},
            section_title=(r.metadata or {}).get("section_title"),
            source_name=r.source_name,
            source_type=r.source_type,
            dense_score=float(r.dense_score),
        )
        for r in rows
    ]


# ── Sparse retrieval ───────────────────────────────────────────────────────────

async def _sparse_retrieve(
    query_text: str,
    project_id: uuid.UUID,
    source_ids: list[str],
    db: AsyncSession,
    limit: int,
) -> list[RetrievedChunk]:
    """Trigram similarity search via pg_trgm."""
    # Sanitize query — remove special chars that break similarity()
    import re
    clean_query = re.sub(r"[^\w\s]", " ", query_text)[:500]
    if not clean_query.strip():
        return []

    source_filter = "AND c.source_id = ANY(CAST(:source_ids AS uuid[]))" if source_ids else ""

    sql = text(f"""
        SELECT
            c.id,
            c.source_id,
            c.project_id,
            c.content,
            c.chunk_index,
            c.page_number,
            c.char_start,
            c.char_end,
            c.metadata,
            s.name   AS source_name,
            s.type   AS source_type,
            similarity(c.content, :query) AS sparse_score
        FROM chunks c
        JOIN sources s ON s.id = c.source_id
        WHERE c.project_id = CAST(:project_id AS uuid)
          {source_filter}
          AND similarity(c.content, :query) > :min_score
        ORDER BY sparse_score DESC
        LIMIT :limit
    """)

    params: dict = {
        "query": clean_query,
        "project_id": str(project_id),
        "min_score": MIN_SPARSE_SCORE,
        "limit": limit,
    }
    if source_ids:
        params["source_ids"] = source_ids

    try:
        result = await db.execute(sql, params)
        rows = result.fetchall()
    except Exception as e:
        logger.warning("Sparse retrieval failed (pg_trgm may not be enabled)", error=str(e))
        return []

    return [
        RetrievedChunk(
            chunk_id=uuid.UUID(str(r.id)),
            source_id=uuid.UUID(str(r.source_id)),
            project_id=uuid.UUID(str(r.project_id)),
            content=r.content,
            page_number=r.page_number,
            char_start=r.char_start or 0,
            char_end=r.char_end or 0,
            chunk_index=r.chunk_index or 0,
            metadata=r.metadata or {},
            section_title=(r.metadata or {}).get("section_title"),
            source_name=r.source_name,
            source_type=r.source_type,
            sparse_score=float(r.sparse_score),
        )
        for r in rows
    ]


# ── Reciprocal Rank Fusion(RRF) ────────────────────────────────────────────────────

def _reciprocal_rank_fusion(
    dense: list[RetrievedChunk],
    sparse: list[RetrievedChunk],
    k: int = RRF_K,
) -> list[RetrievedChunk]:
    """
    Merge dense + sparse results using Reciprocal Rank Fusion.
    RRF(d) = Σ 1 / (k + rank_i(d))
    """
    scores: dict[uuid.UUID, float] = {}
    chunks: dict[uuid.UUID, RetrievedChunk] = {}

    for rank, chunk in enumerate(dense, start=1):
        scores[chunk.chunk_id] = scores.get(chunk.chunk_id, 0.0) + 1.0 / (k + rank)
        chunks[chunk.chunk_id] = chunk

    for rank, chunk in enumerate(sparse, start=1):
        scores[chunk.chunk_id] = scores.get(chunk.chunk_id, 0.0) + 1.0 / (k + rank)
        if chunk.chunk_id not in chunks:
            chunks[chunk.chunk_id] = chunk
        else:
            # Update sparse score on existing record
            chunks[chunk.chunk_id].sparse_score = chunk.sparse_score

    # Apply fused score and sort.
    # NOTE: dedupe by chunk_id only. The previous version dropped chunks that
    # shared their first 150 characters — on website screenshots every page
    # starts with the same navigation menu, so that silently deleted distinct,
    # relevant chunks.
    sorted_ids = sorted(scores, key=lambda cid: scores[cid], reverse=True)
    result = []
    for cid in sorted_ids:
        c = chunks[cid]
        c.rrf_score = scores[cid]
        result.append(c)

    return result

_ranker = None
_ranker_unavailable = False


def rerank_chunks(
    query: str,
    chunks: list[RetrievedChunk],
    top_n: int = 12,
) -> list[RetrievedChunk]:
    """
    Re-rank retrieved chunks.

    Uses FlashRank's local cross-encoder when it is installed. When it is not
    (it is an optional dependency), we do NOT silently return an arbitrary
    slice — we apply a dependency-free heuristic that rewards chunks which
    actually contain descriptive content over navigation/boilerplate blocks.
    """
    global _ranker, _ranker_unavailable
    if not chunks:
        return []

    if _ranker is None and not _ranker_unavailable:
        try:
            from importlib import import_module

            flashrank = import_module("flashrank")
            ranker_class = flashrank.Ranker
            rerank_request_class = flashrank.RerankRequest
            # Small cross-encoder (~34MB); much more accurate than Nano.
            _ranker = ranker_class(
                model_name="ms-marco-MiniLM-L-12-v2",
                cache_dir="./rerank_cache",
            )
        except Exception as exc:  # missing package, download failure, …
            _ranker_unavailable = True
            logger.warning(
                "FlashRank is unavailable; using heuristic reranker",
                error=str(exc)[:200],
            )

    if _ranker is None:
        return _heuristic_rerank(query, chunks, top_n)

    try:
        passages = [
            {"id": i, "text": chunk.content, "meta": chunk}
            for i, chunk in enumerate(chunks)
        ]
        results = _ranker.rerank(rerank_request_class(query=query, passages=passages))

        reordered: list[RetrievedChunk] = []
        for result in results:
            original = result["meta"]
            original.rerank_score = float(result["score"])
            reordered.append(original)

        return _keep_dense_anchors(reordered, chunks, top_n)
    except Exception as exc:  # a broken model download must not kill chat
        _ranker_unavailable = True
        logger.warning(
            "FlashRank rerank failed; using heuristic reranker",
            error=str(exc)[:200],
        )
        return _heuristic_rerank(query, chunks, top_n)


def _keep_dense_anchors(
    ordered: list[RetrievedChunk],
    all_candidates: list[RetrievedChunk],
    top_n: int,
) -> list[RetrievedChunk]:
    """
    Keep the strongest semantic hits in the final selection.

    A deeply-ranked chunk can be the *second half* of a list whose first half
    is a top dense hit. Because neighbour expansion runs after reranking, the
    anchors must survive even if a reranker score pushes them down.
    """
    guard = max(3, top_n // 2)
    dense_sorted = sorted(all_candidates, key=lambda c: c.dense_score, reverse=True)

    selected: list[RetrievedChunk] = []
    seen: set[uuid.UUID] = set()
    for chunk in dense_sorted[:guard] + ordered:
        if chunk.chunk_id in seen:
            continue
        seen.add(chunk.chunk_id)
        selected.append(chunk)
        if len(selected) >= top_n:
            break
    return selected


# ── Dependency-free reranker ──────────────────────────────────────────────────

_STOPWORDS = {
    "the", "a", "an", "of", "for", "to", "in", "on", "and", "or", "is", "are",
    "what", "which", "who", "how", "does", "do", "did", "with", "by", "from",
    "me", "my", "our", "your", "all", "any", "please", "tell", "give", "list",
    "show", "about", "can", "you", "it", "its", "this", "that", "these",
    "those", "i", "we", "they", "be", "was", "were", "has", "have", "had",
}

# Purely navigational labels found in website screenshots. A chunk made mostly
# of these carries almost no answer content.
_NAV_LABELS = {
    "home", "about us", "services", "portfolio", "contact", "start project",
    "quick links", "explore services", "get started", "view more",
}

_WORD_RE = re.compile(r"[a-z0-9]+")


def _query_terms(query: str) -> set[str]:
    return {
        token
        for token in _WORD_RE.findall(query.lower())
        if token not in _STOPWORDS and len(token) > 2
    }


def _heuristic_rerank(
    query: str,
    chunks: list[RetrievedChunk],
    top_n: int,
) -> list[RetrievedChunk]:
    """
    Score candidates without any ML model:

      * dense cosine similarity (semantic match)
      * trigram similarity (exact wording / names)
      * descriptive-list density — a real content list ("Website Development"
        followed by an explanation) beats a footer menu that only lists links
      * query-term coverage and heading matches
      * a penalty for navigation-only boilerplate
    """
    terms = _query_terms(query)
    scored: list[tuple[float, RetrievedChunk]] = []

    for chunk in chunks:
        content = chunk.content or ""
        lines = [line.strip(" -•\t") for line in content.splitlines() if line.strip()]

        # Lines that are more than a bare label → real explanatory content.
        descriptive = sum(1 for line in lines if len(line) >= 45)
        descriptive_ratio = descriptive / max(len(lines), 1)

        # Reward explicit bulleted lists that carry descriptions. Bare link
        # menus are bulleted too, so the descriptive ratio carries most of the
        # weight — a real content list explains each item.
        bullet_lines = sum(1 for line in content.splitlines() if line.lstrip().startswith(("-", "*", "•")))
        list_bonus = min(bullet_lines, 12) / 12.0
        structure = 0.75 * descriptive_ratio + 0.25 * list_bonus

        # Navigation / footer boilerplate penalty.
        nav_lines = sum(
            1
            for line in lines
            if line.lower().strip(":") in _NAV_LABELS
        )
        nav_ratio = nav_lines / max(len(lines), 1)
        boilerplate_penalty = 1.0 - nav_ratio

        # Query-term coverage (rare words are handled by the IDF-ish short
        # list of stopwords; coverage still helps exact names).
        lowered = content.lower()
        coverage = (
            sum(1 for term in terms if term in lowered) / len(terms)
            if terms
            else 0.0
        )

        score = (
            0.60 * max(chunk.dense_score, 0.0)
            + 0.15 * max(chunk.sparse_score, 0.0)
            + 0.20 * structure
            + 0.10 * coverage
        ) * (0.5 + 0.5 * boilerplate_penalty)

        chunk.rerank_score = score
        scored.append((score, chunk))

    scored.sort(key=lambda pair: pair[0], reverse=True)
    heuristic_top = [chunk for _score, chunk in scored]
    return _keep_dense_anchors(heuristic_top, chunks, top_n)


# ── Neighbour expansion ───────────────────────────────────────────────────────

async def expand_with_neighbors(
    chunks: list[RetrievedChunk],
    db: AsyncSession,
    radius: int = NEIGHBOR_RADIUS,
    max_chunks: int = MAX_EXPANDED_CHUNKS,
) -> list[RetrievedChunk]:
    """
    Add the chunks immediately before/after every winning chunk.

    A long list (services, features, requirements) is frequently split across
    chunk boundaries. Retrieving only one half makes the model answer with a
    partial list even though the other half exists in the same source.
    """
    if not chunks or radius < 1:
        return chunks

    wanted: set[tuple[uuid.UUID, int]] = {
        (c.source_id, c.chunk_index + delta)
        for c in chunks
        for delta in range(-radius, radius + 1)
        if c.chunk_index + delta >= 0
    }

    source_ids = {c.source_id for c in chunks}
    indexes = [idx for _sid, idx in wanted]
    if not indexes:
        return chunks

    sql = text("""
        SELECT
            c.id,
            c.source_id,
            c.project_id,
            c.content,
            c.chunk_index,
            c.page_number,
            c.char_start,
            c.char_end,
            c.metadata,
            s.name AS source_name,
            s.type AS source_type
        FROM chunks c
        JOIN sources s ON s.id = c.source_id
        WHERE c.source_id = ANY(CAST(:source_ids AS uuid[]))
          AND c.chunk_index BETWEEN :min_idx AND :max_idx
        ORDER BY c.source_id, c.chunk_index
    """)

    result_rows = await db.execute(
        sql,
        {
            "source_ids": [str(sid) for sid in source_ids],
            "min_idx": max(min(indexes) - radius, 0),
            "max_idx": max(indexes) + radius,
        },
    )

    by_key: dict[tuple[uuid.UUID, int], RetrievedChunk] = {}
    for row in result_rows.fetchall():
        key = (uuid.UUID(str(row.source_id)), int(row.chunk_index or 0))
        if key not in wanted:
            continue
        by_key[key] = RetrievedChunk(
            chunk_id=uuid.UUID(str(row.id)),
            source_id=key[0],
            project_id=uuid.UUID(str(row.project_id)),
            content=row.content,
            page_number=row.page_number,
            char_start=row.char_start or 0,
            char_end=row.char_end or 0,
            chunk_index=key[1],
            metadata=row.metadata or {},
            section_title=(row.metadata or {}).get("section_title"),
            source_name=row.source_name,
            source_type=row.source_type,
        )

    if not by_key:
        return chunks

    # Keep the winning chunk's rank, but read its neighbours in document order
    # so the LLM sees a contiguous, complete passage.
    expanded: list[RetrievedChunk] = []
    seen: set[uuid.UUID] = set()
    for anchor in chunks:
        group = [anchor]
        for delta in range(-radius, radius + 1):
            if delta == 0:
                continue
            neighbour = by_key.get((anchor.source_id, anchor.chunk_index + delta))
            if neighbour is not None:
                group.append(neighbour)
        group.sort(key=lambda c: c.chunk_index)
        for chunk in group:
            if chunk.chunk_id in seen:
                continue
            seen.add(chunk.chunk_id)
            expanded.append(chunk)
            if len(expanded) >= max_chunks:
                return expanded

    logger.info(
        "Neighbour expansion",
        anchors=len(chunks),
        expanded=len(expanded),
        radius=radius,
    )
    return expanded

