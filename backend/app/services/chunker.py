"""
Intelligent text chunker.

Strategy:
  1. Respect page/section boundaries from extraction (never split across pages).
  2. Within a page, split into sentence-aware chunks with overlap.
  3. Each chunk targets CHUNK_SIZE chars (≈ 200 tokens) with OVERLAP_SIZE overlap.

This gives precise citations: every chunk knows its source_page and char offsets.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Optional

from app.services.extractors.base import ExtractionResult, PageChunk

# ── Tuning parameters ─────────────────────────────────────────────────────────
CHUNK_SIZE = 900        # target characters per chunk (~220-250 tokens)
CHUNK_OVERLAP = 150     # overlap characters from previous chunk
MIN_CHUNK_SIZE = 80     # discard very tiny chunks

# Described lists (item + indented description pairs) are kept together even
# when they exceed CHUNK_SIZE. Splitting them made "list all 12 services"
# answers impossible: no single chunk contained the full list, so the model
# could only ever see half of it.
LIST_CHUNK_MAX = 2600

# Sentence boundary pattern. The second alternative handles extracted web text
# where the whitespace between sentences was lost ("…devices.- GameZone").
_SENTENCE_END = re.compile(
    r"(?<=[.!?])\s+(?=[A-Z\"])|(?<=[.!?])(?=[A-Z][a-z])"
)

# Websites are frequently extracted as one run-on line where every card is glued
# to the previous sentence:
#   "… technology and innovation.- Aura Retail  - Web Application A headless …"
# Downstream list detection is line-based, so a page like this reports zero list
# items and "list all projects" answers partially. These patterns rebuild the
# item / description structure before sentence splitting.
_RUN_ON_ITEM_RE = re.compile(r"(?<=[.!?])\s*-\s+(?=[A-Z0-9])")
_RUN_ON_DESC_RE = re.compile(r"[ \t]{2,}-\s+")

# A paragraph that starts a Markdown list item or heading should be split by
# lines (see _sentence_split).
_LIST_OR_HEADING_RE = re.compile(r"(?m)^\s*(?:[-*+•]|\d+[.)])\s+|^\s*#{1,6}\s+")

# A single list item line (used to decide whether a chunk should keep its line
# breaks instead of being joined into one paragraph).
_LIST_LINE_RE = re.compile(r"^\s*(?:[-*+•]|\d+[.)])\s+\S")


@dataclass
class TextChunk:
    """One chunk ready to be embedded and stored."""
    content: str
    chunk_index: int                 # global sequential index
    page_number: Optional[int]       # source page / section number
    char_start: int                  # relative to original document
    char_end: int
    section_title: Optional[str] = None
    metadata: dict = field(default_factory=dict)


def chunk_extraction_result(result: ExtractionResult) -> list[TextChunk]:
    """
    Split an ExtractionResult into TextChunks ready for embedding.
    Maintains page boundaries — chunks never cross page/section borders.
    """
    all_chunks: list[TextChunk] = []
    chunk_index = 0

    for page in result.pages:
        page_chunks = _chunk_page(
            page=page,
            start_index=chunk_index,
        )
        all_chunks.extend(page_chunks)
        chunk_index += len(page_chunks)

    return all_chunks


def _chunk_page(page: PageChunk, start_index: int) -> list[TextChunk]:
    """Split a single page into overlapping sentence-aware chunks."""
    text = page.text
    if not text.strip():
        return []

    text = _normalize_run_on_lists(text)

    # Split into sentences, then hard-wrap anything that is still oversized so a
    # flattened page can never become a single unusable chunk.
    sentences = [
        piece
        for sentence in _sentence_split(text)
        for piece in _split_oversized(sentence)
    ]
    if not sentences:
        return []

    chunks: list[TextChunk] = []
    idx = start_index
    current_sentences: list[str] = []
    current_len = 0
    doc_offset = page.char_start

    for sentence in sentences:
        sentence_len = len(sentence)

        # If adding this sentence exceeds target, flush current chunk
        if current_len + sentence_len > CHUNK_SIZE and current_sentences:
            list_lines = sum(1 for s in current_sentences if _LIST_LINE_RE.match(s))
            keep_together = (
                list_lines >= 3 and current_len + sentence_len <= LIST_CHUNK_MAX
            )
            if not keep_together:
                chunk_text = _join_sentences(current_sentences)
                if len(chunk_text) >= MIN_CHUNK_SIZE:
                    chunks.append(TextChunk(
                        content=chunk_text,
                        chunk_index=idx,
                        page_number=page.page_number,
                        char_start=doc_offset,
                        char_end=doc_offset + len(chunk_text),
                        section_title=page.section_title,
                    ))
                    idx += 1
                    doc_offset += len(chunk_text)

                # Overlap: keep last N chars worth of sentences
                current_sentences = _overlap_sentences(current_sentences, CHUNK_OVERLAP)
                current_len = sum(len(s) for s in current_sentences)

        current_sentences.append(sentence)
        current_len += sentence_len

    # Flush remaining
    if current_sentences:
        chunk_text = _join_sentences(current_sentences)
        # Keep the final leftover even when shorter than MIN_CHUNK_SIZE if it's
        # the page's only content — otherwise short documents (tables, OCR'd
        # images, small notes) produce zero chunks and ingestion fails.
        if len(chunk_text) >= MIN_CHUNK_SIZE or not chunks:
            chunks.append(TextChunk(
                content=chunk_text,
                chunk_index=idx,
                page_number=page.page_number,
                char_start=doc_offset,
                char_end=doc_offset + len(chunk_text),
                section_title=page.section_title,
            ))

    return chunks


def _join_sentences(sentences: list[str]) -> str:
    """
    Join chunk sentences, keeping line breaks for list chunks.

    List chunks use an item line followed by an indented description line
    (``- Website Development`` / ``  - Scalable, …``). Joining those with a
    space would destroy the indentation, and downstream list detection would no
    longer see complete item+description pairs.
    """
    if sum(1 for sentence in sentences if _LIST_LINE_RE.match(sentence)) >= 2:
        return "\n".join(sentences)
    return " ".join(sentences)


def _normalize_run_on_lists(text: str) -> str:
    """
    Restore line structure for pages extracted as a single run-on line.

    Turns ``"… innovation.- Aura Retail  - Web Application A headless …"`` into::

        …
        - Aura Retail
          - Web Application A headless …

    Without this, every downstream list detector (``_described_item_count``,
    ``extract_list_items``, ``find_best_list_chunk``) sees one paragraph and
    reports zero items, which is why "list all projects" answered partially.
    """
    if "-" not in text:
        return text
    normalized = _RUN_ON_ITEM_RE.sub("\n- ", text)
    normalized = _RUN_ON_DESC_RE.sub("\n  - ", normalized)
    return normalized


def _split_oversized(sentence: str, size: int = CHUNK_SIZE) -> list[str]:
    """Hard-wrap a sentence that is too long to embed as one unit."""
    if len(sentence) <= LIST_CHUNK_MAX:
        return [sentence]

    pieces: list[str] = []
    current: list[str] = []
    current_len = 0
    for word in sentence.split():
        addition = len(word) + (1 if current else 0)
        if current and current_len + addition > size:
            pieces.append(" ".join(current))
            current = []
            current_len = 0
            addition = len(word)
        current.append(word)
        current_len += addition
    if current:
        pieces.append(" ".join(current))
    return pieces


def _sentence_split(text: str) -> list[str]:
    """Split text into sentences, but split Markdown tables/lists by lines."""
    paragraphs = re.split(r"\n\n+", text)
    sentences: list[str] = []

    for para in paragraphs:
        para = para.strip()
        if not para:
            continue

        # Markdown table → split by rows so it is not one giant sentence.
        if para.startswith("|") or "| --- |" in para:
            lines = para.split("\n")
            sentences.extend(line.strip() for line in lines if line.strip())
            continue

        # Markdown list / heading block → split by lines. Without this a
        # 12-item service list becomes one 1600-character "sentence" that
        # exceeds CHUNK_SIZE and gets cut mid-item, which is exactly how
        # list answers end up incomplete.
        if _LIST_OR_HEADING_RE.search(para):
            lines = para.split("\n")
            for line in lines:
                if not line.strip():
                    continue
                # Keep the indentation of nested description lines.
                sentences.append(line.rstrip() if line[:1].isspace() else line.strip())
            continue

        # Normal text: split by sentences
        para_sentences = _SENTENCE_END.split(para)
        sentences.extend(s.strip() for s in para_sentences if s.strip())

    return sentences


def _overlap_sentences(sentences: list[str], overlap_chars: int) -> list[str]:
    """Return the tail of sentences that together cover at least overlap_chars."""
    overlap: list[str] = []
    total = 0
    for sentence in reversed(sentences):
        overlap.insert(0, sentence)
        total += len(sentence)
        if total >= overlap_chars:
            break
    return overlap
