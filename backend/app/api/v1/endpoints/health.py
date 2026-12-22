"""
Diagnostics endpoints.

GET /api/v1/health/llm reports sanitized provider status for authenticated
users. It never returns API keys, provider base URLs, model lists, or raw
third-party error bodies.
"""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends

from app.api.deps import get_current_user
from app.models.user import User
from app.schemas.common import APIResponse
from app.services.llm_service import probe_providers

router = APIRouter(prefix="/health", tags=["Health"])


def _safe_status(info: Any) -> dict[str, Any]:
    if not isinstance(info, dict):
        return {}
    result: dict[str, Any] = {
        "configured": bool(info.get("configured", False)),
    }
    if "reachable" in info:
        result["reachable"] = bool(info.get("reachable"))
    if "blocked_for_seconds" in info:
        result["blocked_for_seconds"] = int(info.get("blocked_for_seconds") or 0)
    latency = info.get("latency_ms")
    if isinstance(latency, (int, float)):
        result["latency_ms"] = latency
    if info.get("error") or info.get("last_error"):
        result["error"] = "provider error"
    return result


@router.get("/llm", response_model=APIResponse[dict[str, Any]])
async def llm_health(
    _current_user: User = Depends(get_current_user),
) -> APIResponse:
    """Return sanitized provider reachability for the authenticated user."""
    raw = await probe_providers()
    safe: dict[str, Any] = {}
    for name, info in raw.items():
        if name == "order":
            safe["order"] = list(info) if isinstance(info, list) else []
        else:
            safe[name] = _safe_status(info)
    return APIResponse(data=safe)
