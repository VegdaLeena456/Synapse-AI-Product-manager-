"""
Gemini embedding service using text-embedding-004.
Handles batching and retry with exponential backoff.
"""
from __future__ import annotations

import asyncio
import time
from typing import Optional

import google.generativeai as genai
from tenacity import (
    retry,
    retry_if_exception_type,
    stop_after_attempt,
    wait_exponential,
)

from app.core.config import settings
from app.core.logging import logger

# Gemini allows up to 100 texts per batch request
_BATCH_SIZE = 100
# Delay between batches to respect rate limits (requests/minute)
_BATCH_DELAY_SECONDS = 1.0

# Hard ceiling per Gemini embedding call. The SDK + tenacity retries on 429s
# can otherwise stall for many minutes; the timeout surfaces a clear error
# instead of a silent hang (a running thread is not cancellable, but the
# caller is unblocked immediately).
EMBED_CALL_TIMEOUT = 120.0

# Monotonic timestamp of the last Gemini embedding call, used to pace
# consecutive ingestions so the per-text quota is not exceeded.
_PACER: dict[str, float] = {"last_call_finished": 0.0}


def _configure_gemini() -> None:
    """Configure the Gemini client once."""
    genai.configure(api_key=settings.GEMINI_API_KEY)


@retry(
    retry=retry_if_exception_type(Exception),
    wait=wait_exponential(multiplier=5, min=5, max=90),
    stop=stop_after_attempt(6),
)
def _embed_batch_sync(texts: list[str]) -> list[list[float]]:
    """
    Embed a batch of texts synchronously.
    Retried automatically on transient errors.
    """
    model_name = settings.GEMINI_EMBEDDING_MODEL
    if not model_name.startswith("models/") and not model_name.startswith("tunedModels/"):
        model_name = f"models/{model_name}"
    kwargs = {
        "model": model_name,
        "content": texts,
        "task_type": "retrieval_document",
    }
    if "embedding-001" in model_name:
        kwargs["output_dimensionality"] = settings.EMBEDDING_DIMENSION
    result = genai.embed_content(**kwargs)
    raw = result["embedding"]
    if raw and isinstance(raw[0], list):
        return raw
    return [raw]


async def embed_texts(texts: list[str]) -> list[list[float]]:
    """
    Embed a list of texts using Gemini text-embedding-004.
    Processes in batches of 100 to respect API limits.

    Returns a list of float vectors, one per input text.
    Dimension = settings.EMBEDDING_DIMENSION (768 for text-embedding-004).
    """
    if not texts:
        return []

    _configure_gemini()
    loop = asyncio.get_event_loop()
    all_embeddings: list[list[float]] = []

    for i in range(0, len(texts), _BATCH_SIZE):
        batch = texts[i : i + _BATCH_SIZE]
        logger.info(
            "Embedding batch",
            batch_num=i // _BATCH_SIZE + 1,
            batch_size=len(batch),
            total=len(texts),
        )

        # Cross-call pacing: Gemini's quota is per *text*, not per request, and
        # every page is usually a single batch. Throttling inside one call is
        # therefore not enough — consecutive ingestions of separate sources
        # would still exceed the per-minute limit.
        per_text = 60.0 / max(1, settings.GEMINI_EMBEDDING_TEXTS_PER_MINUTE)
        required_gap = max(_BATCH_DELAY_SECONDS, len(batch) * per_text)
        elapsed = time.monotonic() - _PACER["last_call_finished"]
        if elapsed < required_gap:
            await asyncio.sleep(required_gap - elapsed)

        # Run synchronous Gemini call in thread pool (bounded)
        try:
            embeddings = await asyncio.wait_for(
                loop.run_in_executor(None, _embed_batch_sync, batch),
                timeout=EMBED_CALL_TIMEOUT,
            )
        except asyncio.TimeoutError:
            raise RuntimeError(
                "Gemini embedding call timed out — free-tier quota may be "
                "exhausted. Wait a minute and retry, or check billing."
            )
        finally:
            _PACER["last_call_finished"] = time.monotonic()
        all_embeddings.extend(embeddings)

    return all_embeddings


async def embed_single(text: str) -> list[float]:
    """Convenience wrapper for embedding a single text (e.g., a query)."""
    _configure_gemini()
    loop = asyncio.get_event_loop()

    model_name = settings.GEMINI_EMBEDDING_MODEL
    if not model_name.startswith("models/") and not model_name.startswith("tunedModels/"):
        model_name = f"models/{model_name}"

    kwargs = {
        "model": model_name,
        "content": text,
        "task_type": "retrieval_query",
    }
    if "embedding-001" in model_name:
        kwargs["output_dimensionality"] = settings.EMBEDDING_DIMENSION

    try:
        result = await asyncio.wait_for(
            loop.run_in_executor(
                None,
                lambda: genai.embed_content(**kwargs),
            ),
            timeout=EMBED_CALL_TIMEOUT,
        )
    except asyncio.TimeoutError:
        raise RuntimeError(
            "Gemini query-embedding timed out — free-tier quota may be "
            "exhausted. Wait a minute and retry, or top up DeepSeek."
        )
    return result["embedding"]
