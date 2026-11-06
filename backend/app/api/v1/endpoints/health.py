"""
Diagnostics endpoints.

GET /api/v1/health/llm reports, for every configured LLM provider, whether it
is configured, reachable, which models it exposes, and whether it is currently
on cooldown after a permanent failure. It only calls model-listing endpoints,
so it consumes no tokens.
"""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from app.schemas.common import APIResponse
from app.services.llm_service import probe_providers

router = APIRouter(prefix="/health", tags=["Health"])


@router.get("/llm", response_model=APIResponse[dict[str, Any]])
async def llm_health() -> APIResponse:
    """Check DeepSeek / Gemini / Ollama connectivity in one request."""
    return APIResponse(data=await probe_providers())
