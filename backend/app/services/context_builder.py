"""
Context builder — assembles the retrieved chunks into a grounded prompt context
and prepares the citation mapping (index → chunk metadata).

Output format that gets injected into the LLM system prompt:

  [1] "AI Research Papers" · Page 3
  ───────────────────────────────────
  Transformers use self-attention mechanisms that allow...

  [2] "Next.js Guide" · Section: Routing
  ───────────────────────────────────
  The App Router introduces a new file-based routing...
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional

from app.core.config import settings
from app.schemas.chat import CitationOut
from app.services.retrieval_service import RetrievedChunk

# Max characters per chunk excerpt shown in context
_MAX_EXCERPT_CHARS = settings.RAG_MAX_EXCERPT_CHARS
_MAX_CONTEXT_CHARS = settings.RAG_MAX_CONTEXT_CHARS


@dataclass
class AssembledContext:
    """Ready-to-inject context block with citation metadata."""
    context_text: str             # The formatted text injected into the system prompt
    citations: list[CitationOut]  # Ordered citation metadata (index matches [N] in prompt)
    total_chars: int              # Total context size
    chunk_count: int              # Number of chunks included


def build_context(chunks: list[RetrievedChunk]) -> AssembledContext:
    """
    Format retrieved chunks into a numbered context block.
    Truncates long chunks and stops if total size exceeds _MAX_CONTEXT_CHARS.

    Args:
        chunks: Ranked retrieved chunks (best first).

    Returns:
        AssembledContext with formatted text and citation metadata.
    """
    sections: list[str] = []
    citations: list[CitationOut] = []
    total_chars = 0

    for i, chunk in enumerate(chunks, start=1):
        # Truncate individual chunk
        excerpt = chunk.content[:_MAX_EXCERPT_CHARS]
        if len(chunk.content) > _MAX_EXCERPT_CHARS:
            excerpt += "..."

        # Build location label
        location_parts = []
        if chunk.page_number:
            location_parts.append(f"Page {chunk.page_number}")
        if chunk.section_title:
            location_parts.append(f"Section: {chunk.section_title}")
        location = " · ".join(location_parts) if location_parts else ""

        header = f'[{i}] "{chunk.source_name}"'
        if location:
            header += f" · {location}"

        section = f"{header}\n{'─' * min(len(header), 60)}\n{excerpt}"

        # Stop if we'd exceed budget
        if total_chars + len(section) > _MAX_CONTEXT_CHARS and i > 1:
            break

        sections.append(section)
        total_chars += len(section)

        citations.append(CitationOut(
            citation_index=i,
            chunk_id=str(chunk.chunk_id),
            source_id=str(chunk.source_id),
            source_name=chunk.source_name,
            source_type=chunk.source_type,
            page_number=chunk.page_number,
            excerpt=excerpt,
            section_title=chunk.section_title,
        ))

    context_text = "\n\n".join(sections)

    return AssembledContext(
        context_text=context_text,
        citations=citations,
        total_chars=total_chars,
        chunk_count=len(citations),
    )


NOT_FOUND_MESSAGE = "I couldn't find this in your sources."


def build_system_prompt(
    mode_system_prompt: str,
    context: AssembledContext,
    source_count: int,
    list_items: list[str] | None = None, 
    mode_slug: str = "general",
    query: str = "",
) -> str:
    """Mode persona + numbered excerpts + strict grounding rules."""
    if not context.citations:
        return f"""{mode_system_prompt}

        ## No relevant source content
        The selected sources contain nothing relevant to this question.
        Reply with exactly: {NOT_FOUND_MESSAGE}
        Do not answer from general knowledge and do not use [N] citations."""

    # 1. ENUMERATION MODE (only when a complete list was extracted)
    if list_items:
        checklist = "\n".join(f"- {item}" for item in list_items)
        return f"""{mode_system_prompt}

        ## Source excerpts
        These excerpts come from {source_count} source(s) the user selected.

        {context.context_text}

        ## Complete list found in the excerpts
        Every item below appears in the excerpts above. Include ALL of them, using exactly these names:
        {checklist}

        ## Grounding rules (LIST MODE)
        1. **STRICT GROUNDING:** Use ONLY information from the excerpts.
        2. **EXACT NAMES:** Use the names exactly as written in the checklist above.
        3. **ONE LIST ONLY:** Present the items once, in a single numbered list, each with its short description and citation. Do NOT append a second summary list at the end — duplicate lists are where items get dropped.
        4. **CITATIONS:** Cite every fact with [N].
        5. **FRESH DATA PRIORITY:** The source excerpts above are the CURRENT truth. If the conversation history contains a previous answer to a similar question, IGNORE that old answer completely — re-read the excerpts and answer fresh. Never copy or repeat a previous answer.
        """

    # DEVELOPER MODE (Allows writing code based on the context, or triggered by code queries)
    code_keywords = [
        "code", "html", "css", "component", "flutter", "react", "nextjs", "vue",
        "tailwind", "implement", "screen", "frontend", "ui", "typescript", "javascript", "widget"
    ]
    is_developer_request = (
        mode_slug in ["web_developer", "app_developer", "game_developer"]
        or any(k in (query or "").lower() for k in code_keywords)
    )

    if is_developer_request:
        return f"""{mode_system_prompt}

## Source excerpts (Design Specifications & Business Requirements)
These excerpts come from {source_count} source(s) the user selected.

{context.context_text}

## CRITICAL INSTRUCTIONS (DEVELOPER & UI GENERATION MODE)
You are an expert full-stack developer and UI engineer. Deliver a clean, professional, and well-structured response like senior AI developer assistants (ChatGPT):

**STEP 1: Overview & Design Tokens (Conversational & Humanized)**
- Provide a clear, natural summary of the screen purpose, user goals, and copy.
- Present the complete list of items/categories extracted from the design spec with [N] citations.
- List the design tokens (colors, border radii, card states, typography) with short inline backtick notation (e.g. `#000008`, `.category-card.selected`). Keep tokens inline inside sentences; do NOT break single values into multi-line code blocks.

**STEP 2: Complete Production-Ready Code**
- **NO OMISSIONS OR TRUNCATION:** Every single item, card, option, and button identified in the design spec MUST be fully rendered in the code. NEVER truncate, never omit items, and NEVER use comments like `// TODO: add other items` or `...`.
- **IMMEDIATE VISUAL RENDERING:** All data arrays, inline mock objects, or HTML elements must be 100% filled with all items so that when previewed, the screen renders completely with NO blank areas.
- **ACCURATE STYLING & ICONS:** Faithfully match the design tokens (dark backgrounds, card container styles, active cyan/blue border highlights, rounded corners, typography). Provide clean, fitting inline SVGs or standard icon components for each card.
- **INTERACTIVE STATE:** Implement complete interactive state (e.g. multi-selection toggles with the maximum limit enforced, active card visual styling, and submit button action).
- **SELF-CONTAINED & COPY-PASTE READY:** Present the complete code inside a single, unified fenced code block (e.g., ```html or ```tsx) so the user can copy and run it immediately.

Do not say "I couldn't find the code in the sources." Your job is to construct the complete code based on the design specifications and requirements.
"""

    #  2. GENERAL Q&A PROMPT (For timeline, founders, etc. — No forced lists)
    return f"""{mode_system_prompt}

    ## Source excerpts
    These excerpts come from {source_count} source(s) the user selected.

    {context.context_text}

    ## Grounding rules (GENERAL MODE)
    1. **STRICT GROUNDING:** You must answer the user's question using ONLY the information explicitly written in the source excerpts above.
    2. **NO OUTSIDE KNOWLEDGE:** Do not use your own general knowledge. Do not guess. Do not add facts not in the text.
    3. **HUMANIZED TONE:** Write your answer in a natural, conversational, and helpful tone. Synthesize the information into a smooth response.
    4. **CITATIONS:** You must cite your sources using [N] inline notation (e.g., [1], [2]).
    5. **MISSING INFO:** If the excerpts do not contain the answer, reply exactly: {NOT_FOUND_MESSAGE}
    6. **NO FORMATTING RESTRICTIONS:** Answer the question directly. Do NOT append a numbered list unless the user explicitly asked for a list.
    7. **FRESH DATA PRIORITY:** The source excerpts above are the CURRENT truth. If the conversation history contains a previous answer to a similar question, IGNORE that old answer completely — re-read the excerpts and answer fresh. Never copy or repeat a previous answer.
"""

