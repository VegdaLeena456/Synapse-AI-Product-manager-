import asyncio
import os
import httpx
from typing import Optional
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client
from app.core.logging import logger
from app.services.extractors.base import ExtractionResult, PageChunk
from app.core.config import settings
from app.utils.figma_parser import parse_figma_url
from app.services.storage_service import StorageService


def _resolve_figma_identifiers(storage_path: str) -> tuple[str, str | None]:
    """Extracts file_key and optional node_id from storage_path or URL."""
    if not storage_path:
        raise ValueError("Figma storage_path is missing.")

    if "figma.com" in storage_path:
        return parse_figma_url(storage_path)

    if "|" in storage_path:
        parts = storage_path.split("|", 1)
        return parts[0], parts[1] if len(parts) > 1 and parts[1] else None

    return storage_path.strip(), None


def _check_figma_error_in_text(text: str) -> None:
    """Raises a clear ValueError if the text contains Figma API error signatures."""
    if not text:
        return
    lower = text.lower()
    if "rate limit exceeded" in lower or '"status":429' in lower or '"status": 429' in lower or "429 -" in lower:
        raise ValueError(
            "Figma API rate limit exceeded (HTTP 429). "
            "Your Figma Personal Access Token has been temporarily throttled by Figma. "
            "Please generate a new Personal Access Token in Figma (Settings > Security > Personal Access Tokens) "
            "and update FIGMA_ACCESS_TOKEN in backend/.env."
        )
    if "figma api error:" in lower:
        raise ValueError(f"Figma API Error: {text.strip()[:300]}")
    if "invalid token" in lower or '"status":403' in lower or '"status": 403' in lower:
        raise ValueError(
            "Figma API authentication failed (HTTP 403 Forbidden). "
            "Please check that FIGMA_ACCESS_TOKEN in backend/.env is valid and has read permissions."
        )
    if "not found" in lower and ('"status":404' in lower or '"status": 404' in lower):
        raise ValueError(
            "Figma design not found (HTTP 404). "
            "Please check that the file key / node ID in the URL is correct and accessible."
        )


async def _fetch_and_store_snapshot(
    file_key: str,
    node_id: Optional[str],
    token: str,
    thumbnail_url: Optional[str] = None
) -> Optional[str]:
    """
    Fetches a rendered PNG snapshot of the Figma file or frame,
    uploads it to storage, and returns the snapshot path/URL.
    """
    image_url = None
    headers = {"X-Figma-Token": token}

    async with httpx.AsyncClient(timeout=20.0) as client:
        # 1. If specific node requested, query Figma Images API
        if node_id:
            try:
                resp = await client.get(
                    f"https://api.figma.com/v1/images/{file_key}",
                    headers=headers,
                    params={"ids": node_id, "format": "png", "scale": 2.0}
                )
                if resp.status_code == 200:
                    images = resp.json().get("images", {})
                    image_url = images.get(node_id)
            except Exception as e:
                logger.warning("Failed to fetch node image snapshot", error=str(e))

        # 2. Fallback to file thumbnail URL
        if not image_url and thumbnail_url:
            image_url = thumbnail_url

        if not image_url:
            return None

        # 3. Download snapshot bytes and persist in MinIO / local storage
        try:
            img_resp = await client.get(image_url)
            if img_resp.status_code == 200 and img_resp.content:
                storage = StorageService()
                await storage.ensure_bucket()
                filename = f"snapshot_{node_id.replace(':', '_') if node_id else 'overview'}.png"
                object_key = f"figma/{file_key}/{filename}"
                stored_key = await storage.upload_bytes(object_key, img_resp.content, "image/png")
                logger.info("Saved Figma snapshot to storage", key=stored_key)
                return stored_key or image_url
        except Exception as e:
            logger.warning("Could not persist snapshot to storage, using direct URL", error=str(e))

    return image_url


async def _synthesize_figma_with_llm(
    file_name: str,
    file_key: str,
    node_id: Optional[str],
    raw_design_text: str,
    snapshot_url: Optional[str] = None
) -> str:
    """
    Uses LLM to transform raw, coordinate-heavy Figma hierarchy into structured,
    semantically rich design specifications for vector retrieval and RAG.
    """
    truncated_raw = raw_design_text[:30000]

    system_prompt = (
        "You are an expert UI/UX Engineer and Design Systems Architect. "
        "Your task is to analyze Figma design data and extract a detailed, clear, structured "
        "specification optimized for developer documentation, semantic search, and AI question-answering."
    )

    user_prompt = f"""Analyze this Figma design and produce a comprehensive, structured specification.

Figma File: {file_name} (Key: {file_key})
{"Target Frame / Node: " + node_id if node_id else "Full File Overview"}
{"Snapshot Reference: " + snapshot_url if snapshot_url else ""}

Extracted Design Elements & Hierarchy:
```yaml
{truncated_raw}
```

Format the output clearly in markdown with the following sections:
1. **Screen & Purpose Overview**: High-level purpose of this UI, target user, and primary goals.
2. **Layout & Component Hierarchy**: Breakdown of main regions (Header, Nav, Content, Sidebar, Modal, Footer) and their visual layout.
3. **Interactive Elements & Exact Copy**: List all buttons, inputs, links, badges, form labels, and placeholder texts exactly as shown.
4. **Design System & Visual Properties**: Key colors (primary, accent, background), typography hierarchy, spacing, icons, and components used.
5. **User Flows & Interaction States**: What happens when users interact with the components (hover, click, form submit, error states).

Be concise, clear, and ensure all key text labels and UI elements are explicitly documented so a developer or product manager can understand the entire design."""

    messages = [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": user_prompt},
    ]

    try:
        from app.services.llm_service import complete
        summary_text, _, _ = await complete(messages, temperature=0.1, max_tokens=2500)
        return summary_text.strip()
    except Exception as e:
        logger.warning("LLM synthesis for Figma design failed, falling back to structured raw text", error=str(e))
        return ""


async def extract_figma_direct(file_key: str, node_id: Optional[str] = None, token: str = "") -> dict:
    """Directly queries the Figma REST API with automatic retry on transient rate limits."""
    headers = {"X-Figma-Token": token}
    url = f"https://api.figma.com/v1/files/{file_key}"
    params = {}
    if node_id:
        params["ids"] = node_id

    max_retries = 3
    backoff = 2.0

    async with httpx.AsyncClient(timeout=45.0) as client:
        for attempt in range(max_retries):
            resp = await client.get(url, headers=headers, params=params)
            if resp.status_code == 200:
                return resp.json()

            if resp.status_code == 429:
                retry_after_str = resp.headers.get("Retry-After")
                retry_after = int(retry_after_str) if retry_after_str and retry_after_str.isdigit() else int(backoff)

                if retry_after > 30:
                    raise ValueError(
                        f"Figma API rate limit exceeded (HTTP 429). Token is throttled for {retry_after} seconds. "
                        "Please generate a fresh Personal Access Token in Figma (Settings > Security > Personal Access Tokens) "
                        "and update FIGMA_ACCESS_TOKEN in backend/.env."
                    )

                logger.warning(
                    f"Figma 429 received, waiting {retry_after}s before retry (attempt {attempt + 1}/{max_retries})"
                )
                await asyncio.sleep(retry_after)
                backoff *= 2
                continue

            if resp.status_code == 403:
                raise ValueError("Figma API 403 Forbidden: Invalid token or insufficient permissions.")
            if resp.status_code == 404:
                raise ValueError(f"Figma API 404 Not Found: File key '{file_key}' does not exist or is inaccessible.")

            raise ValueError(f"Figma API returned HTTP {resp.status_code}: {resp.text[:200]}")

    raise ValueError("Figma API request failed after retries (HTTP 429 Rate limit exceeded).")


def _format_figma_data_summary(data: dict, file_key: str, node_id: Optional[str]) -> tuple[str, str, Optional[str]]:
    """Builds a structured text summary from raw Figma API JSON."""
    name = data.get("name", "Untitled")
    last_modified = data.get("lastModified", "")
    document = data.get("document", {})
    thumbnail_url = data.get("thumbnailUrl")

    extracted_lines = [
        f"Figma File: {name}",
        f"File Key: {file_key}",
        f"Last Modified: {last_modified}",
    ]
    if node_id:
        extracted_lines.append(f"Target Node: {node_id}")

    def _extract_text_nodes(node: dict, depth: int = 0):
        node_name = node.get("name", "")
        node_type = node.get("type", "")
        indent = "  " * depth

        if "characters" in node:
            extracted_lines.append(f"{indent}- [{node_type}] {node_name}: \"{node['characters']}\"")
        elif node_name:
            extracted_lines.append(f"{indent}- [{node_type}] {node_name}")

        for child in node.get("children", []):
            _extract_text_nodes(child, depth + 1)

    if document:
        _extract_text_nodes(document)

    return name, "\n".join(extracted_lines), thumbnail_url


async def extract_figma_via_mcp(storage_path: str) -> ExtractionResult:
    """
    Primary Figma extractor:
    1. Resolves file_key & node_id.
    2. Validates Figma token.
    3. Fetches design snapshot image.
    4. Extracts design structure (via MCP server or direct Figma REST API).
    5. Synthesizes with LLM for clean, semantic vector retrieval.
    6. Ensures errors are never saved as valid chunks.
    """
    file_key, node_id = _resolve_figma_identifiers(storage_path)
    token = settings.FIGMA_ACCESS_TOKEN or os.getenv("FIGMA_API_KEY", "")
    if not token:
        raise ValueError("FIGMA_ACCESS_TOKEN is not configured in backend/.env.")

    file_name = "Figma Design"
    raw_design_text = ""
    thumbnail_url = None

    # Step A: Try MCP server extraction
    mcp_error = None
    try:
        env_vars = os.environ.copy()
        env_vars["FIGMA_API_KEY"] = token

        server_params = StdioServerParameters(
            command="figma-mcp-server",
            args=[],
            env=env_vars
        )

        async with stdio_client(server_params) as (read, write):
            async with ClientSession(read, write) as session:
                await session.initialize()

                tool_params: dict = {"fileKey": file_key}
                if node_id:
                    tool_params["nodeId"] = node_id

                result = await session.call_tool(
                    name="get_figma_data",
                    arguments={"params": tool_params},
                )

                # Check for MCP tool errors
                if getattr(result, "isError", False):
                    err_text = "".join(
                        c.text for c in result.content if getattr(c, "type", "") == "text"
                    )
                    _check_figma_error_in_text(err_text or "MCP error flag set")
                    raise ValueError(f"MCP error: {err_text[:300]}")

                for content in result.content:
                    if getattr(content, "type", "") == "text":
                        raw_design_text += content.text + "\n"

                # Check if text contains embedded API errors
                _check_figma_error_in_text(raw_design_text)

                if not raw_design_text.strip():
                    raise ValueError("MCP server returned empty content.")

    except Exception as e:
        mcp_error = str(e)
        logger.warning("MCP extraction failed or throttled, attempting direct Figma API fallback", error=mcp_error)
        raw_design_text = ""

    # Step B: Direct REST API Fallback
    if not raw_design_text.strip():
        try:
            figma_json = await extract_figma_direct(file_key, node_id, token)
            file_name, raw_design_text, thumbnail_url = _format_figma_data_summary(figma_json, file_key, node_id)
        except Exception as direct_err:
            logger.error("Direct Figma API extraction also failed", error=str(direct_err))
            # Raise the direct error so source status transitions to FAILED
            raise direct_err

    # Step C: Fetch Design Snapshot (Image)
    snapshot_url = None
    try:
        snapshot_url = await _fetch_and_store_snapshot(file_key, node_id, token, thumbnail_url)
    except Exception as snap_err:
        logger.warning("Snapshot generation skipped", error=str(snap_err))

    # Step D: LLM Synthesis for High-Quality Semantic Retrieval
    llm_spec = await _synthesize_figma_with_llm(
        file_name=file_name,
        file_key=file_key,
        node_id=node_id,
        raw_design_text=raw_design_text,
        snapshot_url=snapshot_url
    )

    # Combine LLM specification with structured node inventory
    final_content_parts = []
    if snapshot_url:
        final_content_parts.append(f"![Figma Snapshot: {file_name}]({snapshot_url})\n")

    if llm_spec:
        final_content_parts.append(f"## Design Specification\n{llm_spec}\n")

    final_content_parts.append(f"## Extracted Component & Text Inventory\n{raw_design_text}")
    final_text = "\n\n".join(final_content_parts)

    extraction_result = ExtractionResult()
    extraction_result.metadata = {
        "file_key": file_key,
        "node_id": node_id or "",
        "name": file_name,
        "snapshot_url": snapshot_url or "",
        "thumbnail_url": thumbnail_url or snapshot_url or "",
    }
    extraction_result.pages.append(
        PageChunk(
            text=final_text,
            page_number=1,
            section_title=f"Figma Design: {file_name} ({file_key})",
            metadata={
                "snapshot_url": snapshot_url or "",
                "node_id": node_id or "",
            }
        )
    )
    return extraction_result
