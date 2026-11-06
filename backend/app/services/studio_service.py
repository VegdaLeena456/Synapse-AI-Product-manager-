"""
Studio service — generates structured study materials from source context.

Each tool has a specialized system prompt that produces well-formatted Markdown.
All outputs are grounded in the selected sources (no hallucination).
"""
from __future__ import annotations

import uuid
from typing import Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.logging import logger
from app.models.source import Source, SourceStatus
from app.schemas.studio import StudioRequest, StudioResult, StudioToolType
from app.services.context_builder import build_context
from app.services.embedding_service import embed_single
from app.services.llm_service import complete
from app.services.retrieval_service import hybrid_retrieve


# ── Tool-specific system prompts ──────────────────────────────────────────────

TOOL_PROMPTS: dict[StudioToolType, str] = {
    "study_guide": """You are an expert educator creating a comprehensive Study Guide.

Using ONLY the provided source excerpts, generate a well-structured study guide with:
- **Overview** — 2-3 sentence summary of the topic
- **Key Concepts** — numbered list of core ideas with explanations
- **Important Terms & Definitions** — glossary of key terms
- **Key Relationships** — how concepts connect to each other
- **Common Misconceptions** — what learners often get wrong
- **Summary** — concise takeaways

Format everything in clean Markdown. Cite sources with [N] notation.
If information is insufficient, note gaps explicitly.""",

    "quiz": """You are an expert test creator generating a Quiz / Test.

Using ONLY the provided source excerpts, generate a quiz with:
- **10-15 questions** mixing:
  - Multiple choice (4 options, mark correct with ✓)
  - True/False
  - Short answer
- Questions should progress from basic recall to critical thinking
- Each question must cite its source with [N]
- After all questions, provide an **Answer Key** section

Format in clean Markdown. Number all questions sequentially.""",

    "mind_map": """You are a knowledge architect creating a Mind Map.

Using ONLY the provided source excerpts, generate a text-based mind map with:
- **Central Topic** at the top
- **Main Branches** (3-6 major themes)
- **Sub-branches** under each main branch
- **Leaf nodes** with specific details

Use this indented format:
```
🎯 Central Topic
├── 🔵 Main Branch 1
│   ├── Sub-topic A [1]
│   │   ├── Detail 1
│   │   └── Detail 2
│   └── Sub-topic B [2]
├── 🟢 Main Branch 2
│   ├── Sub-topic C [1][3]
│   └── Sub-topic D [2]
└── 🟣 Main Branch 3
    └── Sub-topic E [3]
```

Cite sources with [N]. Include cross-references between branches where relevant.""",

    "architecture_doc": """You are a senior technical architect creating an Architecture Document.

Using ONLY the provided source excerpts, generate a technical architecture document with:
- **System Overview** — high-level description
- **Architecture Diagram** (text/ASCII representation)
- **Component Breakdown** — each major component with:
  - Purpose
  - Responsibilities
  - Interfaces / APIs
- **Data Flow** — how data moves through the system
- **Technology Stack** — languages, frameworks, tools
- **Design Decisions** — key architectural choices and trade-offs
- **Security Considerations** — if applicable
- **Scalability Notes** — if applicable

Format in technical Markdown. Cite sources with [N].""",

    "flashcards": """You are a learning specialist creating Flashcards.

Using ONLY the provided source excerpts, generate 15-20 flashcards with:

For each flashcard use this format:
---
**Card N** [source]
**Front:** [Question or prompt]
**Back:** [Answer or explanation]
---

Guidelines:
- Mix question types: definitions, concepts, comparisons, applications
- Keep fronts concise (1-2 sentences)
- Keep backs detailed but focused (2-4 sentences)
- Progress from fundamental to advanced
- Cite the source for each card with [N]""",

    "briefing": """You are an executive communications expert creating a Briefing Document.

Using ONLY the provided source excerpts, generate a professional briefing with:
- **Executive Summary** — 3-5 sentences covering the essentials
- **Background** — context and why this matters
- **Key Findings** — numbered list of the most important points
- **Analysis** — deeper examination of findings and implications
- **Recommendations** — actionable next steps (if applicable)
- **Open Questions** — unresolved issues or areas needing more research

Format as a polished, executive-ready Markdown document. Cite with [N].
Use a professional, concise tone throughout.""",
}

TOOL_TITLES: dict[StudioToolType, str] = {
    "study_guide": "📚 Study Guide",
    "quiz": "📝 Quiz & Test",
    "mind_map": "🧠 Mind Map",
    "architecture_doc": "🏗️ Architecture Document",
    "flashcards": "🃏 Flashcards",
    "briefing": "📋 Briefing Document",
}


async def generate_studio_artifact(
    request: StudioRequest,
    project_id: uuid.UUID,
    user_id: uuid.UUID,
    db: AsyncSession,
) -> StudioResult:
    """
    Generate a studio artifact using the RAG pipeline.

    Steps:
      1. Resolve source IDs
      2. Build a broad query from topic or "summarize all"
      3. Embed query + hybrid retrieve
      4. Build context from retrieved chunks
      5. Call LLM with tool-specific prompt
      6. Return structured result
    """
    # 1. Resolve sources
    source_ids = await _resolve_sources(
        request.selected_source_ids, project_id, user_id, db
    )
    if not source_ids:
        return StudioResult(
            tool=request.tool,
            title=TOOL_TITLES[request.tool],
            content="⚠️ No ready sources found. Please upload and process sources first.",
            source_count=0,
            chunk_count=0,
        )

    # 2. Build retrieval query
    query = request.topic or f"comprehensive overview of all content for {request.tool}"

    # 3. Embed + retrieve (get more chunks for studio — up to 15)
    query_embedding = await embed_single(query)
    retrieved = await hybrid_retrieve(
        query_embedding=query_embedding,
        query_text=query,
        project_id=project_id,
        source_ids=source_ids,
        db=db,
        top_n=15,
    )

    if not retrieved:
        return StudioResult(
            tool=request.tool,
            title=TOOL_TITLES[request.tool],
            content="⚠️ No relevant content found in the selected sources for this topic.",
            source_count=len(source_ids),
            chunk_count=0,
        )

    # 4. Build context
    context = build_context(retrieved)

    # 5. Build system prompt
    tool_prompt = TOOL_PROMPTS[request.tool]
    topic_instruction = f"\n\nFocus specifically on: **{request.topic}**" if request.topic else ""

    system_prompt = f"""{tool_prompt}
{topic_instruction}

## Source Context

The following excerpts come from {len(set(c.source_id for c in retrieved))} source(s).

{context.context_text}

## Rules
- Use ONLY the information provided above.
- Cite every fact with [N] inline.
- If information is insufficient for a section, note it explicitly.
"""

    # 6. Generate
    messages = [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": f"Generate a {request.tool.replace('_', ' ')} based on the provided sources."},
    ]

    logger.info("Studio generation", tool=request.tool, chunks=len(retrieved))

    content, prompt_tokens, completion_tokens = await complete(
        messages,
        temperature=0.2,
        max_tokens=4000,
    )

    return StudioResult(
        tool=request.tool,
        title=TOOL_TITLES[request.tool],
        content=content,
        source_count=len(set(c.source_id for c in retrieved)),
        chunk_count=len(retrieved),
    )


async def _resolve_sources(
    selected_ids: list[uuid.UUID],
    project_id: uuid.UUID,
    user_id: uuid.UUID,
    db: AsyncSession,
) -> list[uuid.UUID]:
    stmt = select(Source.id).where(
        Source.project_id == project_id,
        Source.user_id == user_id,
        Source.status == SourceStatus.READY,
    )
    if selected_ids:
        stmt = stmt.where(Source.id.in_(selected_ids))
    result = await db.execute(stmt)
    return [row[0] for row in result.fetchall()]
