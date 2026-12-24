import asyncio
import os
import json
import base64
import httpx
from typing import Optional
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client
from app.core.logging import logger
from app.services.extractors.base import ExtractionResult, PageChunk
from app.core.config import settings
from app.utils.figma_parser import parse_figma_url
from app.utils.url_safety import UrlSafetyError, validate_public_url
from app.services.storage_service import StorageService

MANIFEST_PATH = os.path.expanduser(r"~\.figma-mcp-rs\plugin\manifest.json")
BIN_PATH = os.path.expanduser(r"~\.figma-mcp-rs\figma-mcp-rs.exe")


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


def _safe_json_loads(text: any, default=None):
    """Safely parse JSON without throwing Expecting value: line 1 column 1 (char 0)."""
    if not text or not isinstance(text, str):
        return default
    text = text.strip()
    if not (text.startswith("{") or text.startswith("[")):
        return default
    try:
        return json.loads(text)
    except Exception:
        return default



    """
    Walk the Figma design tree and return all nodes that contain image content.
    Detects both pure IMAGE type nodes and rectangles/frames with image fills.
    Returns list of dicts with keys: id, name, type
    """
    results = []

    def walk(node):
        if not isinstance(node, dict):
            return
        node_type = node.get("type", "")
        fills = node.get("fills", [])
        has_image_fill = any(
            isinstance(f, dict) and f.get("type") == "IMAGE"
            for f in fills
        )
        node_id = node.get("id", "")
        if node_id and (node_type == "IMAGE" or has_image_fill):
            results.append({
                "id": node_id,
                "name": node.get("name", "unknown"),
                "type": node_type,
            })
        for child in node.get("children", []):
            walk(child)

    walk(design_context_json)
    return results


async def _ocr_image_nodes(
    session,
    image_nodes: list[dict],
    file_key: str,
) -> list[str]:
    """
    For each IMAGE node: capture screenshot → send to vision model → return OCR text.
    Uses Ollama's native /api/chat endpoint with the `images` field for multimodal input.
    Returns a list of markdown strings, one per successfully OCR'd image node.
    Capped at 8 nodes per call to avoid runaway API usage.
    """
    import base64 as b64mod

    ocr_results = []
    vision_base = (settings.VISION_BASE_URL or "").strip().rstrip("/")
    if not vision_base:
        logger.info("VISION_BASE_URL not configured — skipping Figma image-node OCR")
        return ocr_results
    # Ollama native API lives at /api/chat (not /v1/chat/completions)
    if vision_base.endswith("/v1"):
        vision_base = vision_base[:-3]

    for img_node in image_nodes[:8]:
        node_id = img_node["id"]
        node_name = img_node["name"]
        if not node_id:
            continue

        try:
            # 1. Screenshot this specific image node at 2× scale
            shot_res = await session.call_tool(
                name="get_screenshot",
                arguments={"nodeIds": [node_id], "scale": 2.0, "format": "PNG"},
            )
            img_data = None
            for c in shot_res.content:
                if hasattr(c, "text") and c.text:
                    try:
                        parsed = json.loads(c.text)
                        exports = parsed.get("exports", [])
                        if exports and "base64" in exports[0]:
                            img_data = base64.b64decode(exports[0]["base64"])
                    except Exception:
                        pass
                if not img_data and getattr(c, "type", "") == "image":
                    raw = getattr(c, "data", None)
                    if raw:
                        img_data = base64.b64decode(raw) if isinstance(raw, str) else raw
                if img_data:
                    break

            if not img_data:
                logger.warning("No image data returned for IMAGE node", node_id=node_id, node_name=node_name)
                continue

            # 2. Send to vision model via Ollama native /api/chat with base64 image
            img_b64 = b64mod.b64encode(img_data).decode("utf-8")
            payload = {
                "model": settings.VISION_MODEL,
                "messages": [{
                    "role": "user",
                    "content": (
                        "This is a screenshot embedded inside a Figma design file. "
                        "Extract ALL readable text content you can see: table names, "
                        "column names, data types, field names, values, labels, "
                        "headings, and any other text. "
                        "Format the output as a structured list. Be thorough and precise."
                    ),
                    "images": [img_b64],
                }],
                "stream": False,
                "options": {"temperature": 0.1, "num_predict": 1024},
            }

            async with httpx.AsyncClient(trust_env=False, timeout=120.0) as client:
                resp = await client.post(f"{vision_base}/api/chat", json=payload)

            if resp.status_code == 200:
                resp_data = resp.json()
                ocr_text = ((resp_data.get("message") or {}).get("content") or "").strip()
                if ocr_text:
                    ocr_results.append(
                        f"### Image Node: {node_name} (ID: {node_id})\n{ocr_text}"
                    )
                    logger.info(
                        "Vision OCR succeeded for IMAGE node",
                        node_name=node_name,
                        chars=len(ocr_text),
                    )
            else:
                logger.warning(
                    "Vision OCR HTTP error for IMAGE node",
                    node_id=node_id,
                    status=resp.status_code,
                    body=resp.text[:300],
                )

        except Exception as ocr_err:
            logger.warning(
                "Could not OCR image node — skipping",
                node_id=node_id,
                node_name=node_name,
                error=str(ocr_err),
            )

    return ocr_results


async def _synthesize_figma_with_llm(
    file_name: str,
    file_key: str,
    node_id: Optional[str],
    raw_design_text: str,
    snapshot_url: Optional[str] = None,
    exact_text_labels: str = "",
    color_palette_text: str = "",
) -> str:
    """
    Uses LLM to transform raw Figma tree hierarchy and extracted text into
    structured, semantically rich design specifications for vector retrieval and RAG.
    """
    # Guard against bridge timeouts leaking into LLM prompt
    if "request timed out" in raw_design_text.lower():
        raw_design_text = "Figma design context extracted from live canvas nodes and tokens."

    truncated_raw = raw_design_text[:25000]

    system_prompt = (
        "You are an expert UI/UX Engineer and Design Systems Architect. "
        "Your task is to analyze Figma design data and produce an exhaustive, structured "
        "specification optimized for developers, semantic search, and AI question-answering. "
        "You MUST explicitly include all category names, options, copy, and layout measurements."
    )

    user_prompt = f"""Analyze this Figma design and produce a comprehensive, structured specification.

Figma File: {file_name} (Key: {file_key})
{"Target Frame / Node: " + node_id if node_id else "Full File Overview"}
{"Snapshot Reference: " + snapshot_url if snapshot_url else ""}

{f"### Complete Verified Text Nodes & Copy Found on this Screen:\n{exact_text_labels}\n" if exact_text_labels else ""}

{f"### Verified Design Tokens & Color Palette (Hex Codes):\n{color_palette_text}\n" if color_palette_text else ""}

### Extracted Design Elements & Hierarchy:
```yaml
{truncated_raw}
```

Format the output clearly in markdown with the following sections:
1. **Screen & Purpose Overview**: High-level purpose of this UI, target user persona, and primary objectives.
2. **Category / Content Inventory**: EXHAUSTIVELY list every single category, option, item, or card shown on this screen. Clearly state which ones are currently selected/active vs unselected.
3. **Layout & Component Hierarchy**: Breakdown of main regions (Header, Nav, Category Grid, Buttons, Footer) and their visual layout (number of columns, card dimensions, margins, gaps, scroll behavior).
4. **Interactive Elements & Exact Copy**: List all buttons, inputs, links, badges, form labels, and instructions exactly as shown.
5. **Design System & Visual Properties**: Key colors (background, card fill, active/selected stroke colors, text colors) with EXACT hex codes (#HEX), typography hierarchy (font family, weight, sizes), spacing, and corner radiuses.
6. **User Flows & Interaction Rules**: Selection limit (e.g., maximum 3 categories), toggle behavior, submit action, error states.

Make sure EVERY category name, text label, and color hex code is explicitly documented."""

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


async def _extract_design_tokens_via_bridge(session, clean_node_id: str) -> dict:
    """
    Extracts complete color palette (solid fills, strokes, gradients),
    typography elements, and layer bounds directly from the Figma canvas via use_figma.
    """
    js_code = f"""
    const targetId = '{clean_node_id}';
    let root = null;
    if (targetId) {{
        root = await figma.getNodeByIdAsync(targetId);
    }}
    if (!root) {{
        const sel = figma.currentPage.selection;
        root = sel.length > 0 ? sel[0] : figma.currentPage;
    }}
    if (!root) return {{ error: 'No node found' }};

    function hex(c) {{
        const r = Math.round(c.r * 255).toString(16).padStart(2, '0');
        const g = Math.round(c.g * 255).toString(16).padStart(2, '0');
        const b = Math.round(c.b * 255).toString(16).padStart(2, '0');
        return ('#' + r + g + b).toUpperCase();
    }}

    const colorMap = new Map();
    const gradients = [];
    const typography = [];
    const textSeen = new Set();

    function recordColor(hexColor, role, nodeName, opacity = 1) {{
        if (!colorMap.has(hexColor)) {{
            colorMap.set(hexColor, {{
                color: hexColor,
                roles: new Set(),
                usages: [],
                opacity: opacity !== 1 ? Math.round(opacity * 100) + '%' : '100%'
            }});
        }}
        const entry = colorMap.get(hexColor);
        entry.roles.add(role);
        if (entry.usages.length < 5) {{
            entry.usages.push(role + ' on \"' + nodeName + '\"' + (opacity !== 1 ? ' (' + Math.round(opacity * 100) + '%)' : ''));
        }}
    }}

    function walk(n) {{
        if (n.type === 'TEXT' && n.characters) {{
            const chars = n.characters.trim();
            if (chars && !textSeen.has(chars)) {{
                textSeen.add(chars);
                const font = n.fontName ? (n.fontName.family + ' ' + n.fontName.style) : 'Default';
                const size = n.fontSize || 14;
                let textColor = '#FFFFFF';
                if (Array.isArray(n.fills) && n.fills.length > 0 && n.fills[0].color) {{
                    textColor = hex(n.fills[0].color);
                }}
                typography.push({{ text: chars, font, size, color: textColor }});
            }}
        }}

        if (Array.isArray(n.fills)) {{
            for (const f of n.fills) {{
                if (f.type === 'SOLID' && f.color) {{
                    const h = hex(f.color);
                    const role = n.type === 'TEXT' ? 'Text Color' : 'Fill / Background';
                    recordColor(h, role, n.name, f.opacity !== undefined ? f.opacity : 1);
                }} else if (f.type && f.type.startsWith('GRADIENT')) {{
                    const stops = (f.gradientStops || []).map(s => hex(s.color));
                    gradients.push({{ name: n.name, type: f.type, stops }});
                }}
            }}
        }}

        if (Array.isArray(n.strokes)) {{
            for (const s of n.strokes) {{
                if (s.type === 'SOLID' && s.color) {{
                    const h = hex(s.color);
                    recordColor(h, 'Border / Stroke', n.name, s.opacity !== undefined ? s.opacity : 1);
                }}
            }}
        }}

        for (const child of (n.children || [])) {{
            walk(child);
        }}
    }}

    walk(root);

    const palette = [];
    for (const [col, info] of colorMap.entries()) {{
        palette.push({{
            hex: col,
            roles: Array.from(info.roles),
            usages: info.usages,
            opacity: info.opacity
        }});
    }}

    return {{
        screenName: root.name,
        width: root.width,
        height: root.height,
        palette,
        gradients,
        typography
    }};
    """
    try:
        res = await session.call_tool(name="use_figma", arguments={"code": js_code})
        for c in res.content:
            raw_text = getattr(c, "text", "")
            parsed = _safe_json_loads(raw_text)
            if parsed and isinstance(parsed, dict) and "result" in parsed:
                return parsed["result"]
    except Exception as e:
        logger.warning("Could not extract design tokens via use_figma", error=str(e))
    return {}


def _format_design_tokens_markdown(tokens: dict) -> str:
    """Formats design tokens and color palette into human- and RAG-friendly markdown."""
    lines = []
    palette = tokens.get("palette", [])
    if palette:
        lines.append("### Color Palette Tokens (Fills, Strokes & Accents):")
        for item in palette:
            color = item.get("hex", "")
            roles = ", ".join(item.get("roles", []))
            usages = "; ".join(item.get("usages", []))
            lines.append(f"- **`{color}`** ({roles}) — Usages: {usages}")

    gradients = tokens.get("gradients", [])
    if gradients:
        lines.append("\n### Linear & Radial Gradients:")
        for grad in gradients:
            name = grad.get("name", "Gradient")
            gtype = grad.get("type", "GRADIENT")
            stops = " → ".join(f"`{s}`" for s in grad.get("stops", []))
            lines.append(f"- **{name}** ({gtype}): {stops}")

    typography = tokens.get("typography", [])
    if typography:
        lines.append("\n### Typography & Text Elements:")
        for t in typography:
            lines.append(f"- \"{t.get('text')}\" | Font: `{t.get('font')}` | Size: `{t.get('size')}px` | Color: **`{t.get('color')}`**")

    return "\n".join(lines)


# ─────────────────────────────────────────────────────────────────────────────
# 1. Plugin-Bridge Approach (Unlimited, Zero Rate Limits, Direct from Desktop)
# ─────────────────────────────────────────────────────────────────────────────

async def _extract_via_plugin_bridge(file_key: str, node_id: Optional[str]) -> Optional[ExtractionResult]:
    """
    Attempts extraction via figma-mcp-rs plugin bridge.
    Connects to the local Figma Desktop plugin over WebSocket.
    Zero REST API calls, zero rate limits, full design data + screenshots.
    """
    if os.path.exists(BIN_PATH):
        params = StdioServerParameters(command=BIN_PATH, args=[])
    else:
        params = StdioServerParameters(command="npx", args=["-y", "figma-mcp-rs"])
    try:
        async with stdio_client(params) as (read, write):
            async with ClientSession(read, write) as session:
                await session.initialize()

                # Check if Figma Desktop plugin is connected
                status_res = await session.call_tool(name="get_status", arguments={})
                status_text = "".join(c.text for c in status_res.content if getattr(c, "type", "") == "text")
                try:
                    status_json = json.loads(status_text)
                except Exception:
                    status_json = {}

                if not status_json.get("pluginConnected"):
                    logger.info("figma-mcp-rs server running, but Figma Desktop plugin is not connected yet")
                    return None

                logger.info("Figma Desktop plugin connected! Extracting design via Plugin Bridge...")

                # 1. Resolve and navigate to target node if specified
                clean_node_id = (node_id or "").replace("-", ":").strip()
                if clean_node_id:
                    try:
                        # Automatically switch active page and selection in Figma Desktop to target node
                        switch_page_js = f"""
                        const targetId = '{clean_node_id}';
                        const node = await figma.getNodeByIdAsync(targetId);
                        if (node) {{
                            let p = node;
                            while (p.parent && p.parent.type !== 'DOCUMENT') p = p.parent;
                            if (p && p.type === 'PAGE' && figma.currentPage.id !== p.id) {{
                                await figma.setCurrentPageAsync(p);
                            }}
                            figma.currentPage.selection = [node];
                            return {{ success: true, pageId: figma.currentPage.id, pageName: figma.currentPage.name, nodeName: node.name }};
                        }}
                        return {{ success: false, error: 'Node not found' }};
                        """
                        await session.call_tool(name="use_figma", arguments={"code": switch_page_js})
                    except Exception as switch_err:
                        logger.warning("Could not auto-navigate Figma page to target node", error=str(switch_err))
                else:
                    try:
                        sel_res = await session.call_tool(
                            name="use_figma",
                            arguments={"code": "const s = figma.currentPage.selection; return s.length ? s[0].id : figma.currentPage.id;"}
                        )
                        for c in sel_res.content:
                            if hasattr(c, "text") and c.text:
                                raw_val = getattr(c, "text", "").strip()
                                val = json.loads(raw_val) if raw_val.startswith('"') else raw_val.strip('"')
                                if val:
                                    clean_node_id = str(val)
                                    break
                    except Exception as sel_err:
                        logger.warning("Could not resolve selection via use_figma", error=str(sel_err))

                # 2. Get deep design context (full tree down to cards and elements)
                context_args = {"depth": 8, "detail": "full", "dedupe_components": True}
                context_res = await session.call_tool(name="get_design_context", arguments=context_args)
                raw_design_text = "".join(c.text for c in context_res.content if getattr(c, "type", "") == "text")
                if "request timed out" in raw_design_text.lower():
                    raw_design_text = ""

                # 2b. Detect IMAGE nodes in the design tree for later OCR
                image_nodes = []
                try:
                    design_json = _safe_json_loads(raw_design_text, default={})
                    if isinstance(design_json, dict):
                        image_nodes = _find_image_nodes(design_json)
                        if image_nodes:
                            logger.info(
                                "Found embedded IMAGE nodes in Figma design — will OCR after snapshot",
                                count=len(image_nodes),
                                nodes=[n["name"] for n in image_nodes[:10]],
                            )
                except Exception as img_detect_err:
                    logger.warning("Could not parse design context for image node detection", error=str(img_detect_err))

                # 3. Scan all text nodes explicitly to ensure zero omitted labels, numbers, or buttons
                text_lines = []
                try:
                    if clean_node_id:
                        text_res = await session.call_tool(name="scan_text_nodes", arguments={"nodeId": clean_node_id})
                        for c in text_res.content:
                            raw_str = getattr(c, "text", "")
                            if raw_str:
                                text_json = _safe_json_loads(raw_str)
                                if isinstance(text_json, dict):
                                    for item in text_json.get("textNodes", []):
                                        chars = (item.get("characters") or "").strip()
                                        if chars:
                                            font = (item.get("fontName") or {}).get("family", "")
                                            style = (item.get("fontName") or {}).get("style", "")
                                            size = item.get("fontSize", "")
                                            text_lines.append(f'- "{chars}" (Font: {font} {style}, Size: {size}px)')
                except Exception as text_err:
                    logger.warning("Could not scan text nodes", error=str(text_err))

                exact_text_labels = "\n".join(text_lines)

                # 4. Get file metadata
                file_name = "Figma Design"
                try:
                    meta_res = await session.call_tool(name="get_metadata", arguments={})
                    meta_text = "".join(c.text for c in meta_res.content if getattr(c, "type", "") == "text")
                    meta_json = json.loads(meta_text)
                    file_name = meta_json.get("name") or meta_json.get("fileName") or file_name
                except Exception:
                    pass

                # 3. Capture design snapshot via get_screenshot
                snapshot_url = None
                try:
                    shot_args = {"scale": 2.0, "format": "PNG"}
                    if node_id:
                        shot_args["nodeIds"] = [node_id]
                    shot_res = await session.call_tool(name="get_screenshot", arguments=shot_args)
                    for c in shot_res.content:
                        img_data = None
                        if hasattr(c, "text") and c.text:
                            try:
                                parsed = json.loads(c.text)
                                exports = parsed.get("exports", [])
                                if exports and "base64" in exports[0]:
                                    raw_b64 = exports[0]["base64"]
                                    img_data = base64.b64decode(raw_b64)
                            except Exception:
                                pass

                        if not img_data and getattr(c, "type", "") == "image" and getattr(c, "data", None):
                            raw_b64 = getattr(c, "data")
                            img_data = base64.b64decode(raw_b64) if isinstance(raw_b64, str) else raw_b64

                        if img_data:
                            storage = StorageService()
                            await storage.ensure_bucket()
                            filename = f"snapshot_{node_id.replace(':', '_') if node_id else 'canvas'}.png"
                            object_key = f"figma/{file_key}/{filename}"
                            saved_key = await storage.upload_bytes(object_key, img_data, "image/png")
                            snapshot_url = f"/api/v1/storage/{saved_key}"
                            logger.info("Saved bridge screenshot snapshot to storage", url=snapshot_url)
                            break
                except Exception as shot_err:
                    logger.warning("Could not capture screenshot via bridge", error=str(shot_err))

                # 3b. Extract full design tokens, color palette & typography via use_figma
                color_tokens_data = {}
                color_palette_md = ""
                try:
                    color_tokens_data = await _extract_design_tokens_via_bridge(session, clean_node_id)
                    color_palette_md = _format_design_tokens_markdown(color_tokens_data)
                except Exception as col_err:
                    logger.warning("Could not extract design color tokens", error=str(col_err))

                # 4. LLM synthesis with verified text + color palette
                llm_spec = await _synthesize_figma_with_llm(
                    file_name=file_name,
                    file_key=file_key,
                    node_id=node_id,
                    raw_design_text=raw_design_text,
                    snapshot_url=snapshot_url,
                    exact_text_labels=exact_text_labels,
                    color_palette_text=color_palette_md,
                )

                final_content_parts = []
                if snapshot_url:
                    final_content_parts.append(f"![Figma Snapshot: {file_name}]({snapshot_url})\n")
                if color_palette_md:
                    final_content_parts.append(
                        f"## Design System & Color Tokens (Verified Hex Codes)\n"
                        f"{color_palette_md}\n"
                    )
                if exact_text_labels:
                    final_content_parts.append(
                        f"## Verified Design Canvas Content & Copy\n"
                        f"The following labels, metrics, copy, and numbers appear directly on this Figma canvas and MUST be used verbatim:\n"
                        f"{exact_text_labels}\n"
                    )
                if llm_spec:
                    final_content_parts.append(f"## Design Specification\n{llm_spec}\n")

                final_text = "\n\n".join(final_content_parts)

                res = ExtractionResult()
                res.metadata = {
                    "file_key": file_key,
                    "node_id": node_id or "",
                    "name": file_name,
                    "snapshot_url": snapshot_url or "",
                    "source_method": "plugin_bridge"
                }
                res.pages.append(
                    PageChunk(
                        text=final_text,
                        page_number=1,
                        section_title=f"Figma Design: {file_name} ({file_key})",
                        metadata={"snapshot_url": snapshot_url or "", "source_method": "plugin_bridge"}
                    )
                )
                return res

    except Exception as bridge_err:
        logger.warning("Plugin bridge extraction encountered error", error=str(bridge_err))
        return None


# ─────────────────────────────────────────────────────────────────────────────
# 2. REST API Fallback (Subject to Figma Token Rate Limits)
# ─────────────────────────────────────────────────────────────────────────────

async def _fetch_and_store_rest_snapshot(
    file_key: str,
    node_id: Optional[str],
    token: str,
    thumbnail_url: Optional[str] = None
) -> Optional[str]:
    """Fetches a rendered PNG snapshot via Figma REST API and stores in MinIO."""
    image_url = None
    headers = {"X-Figma-Token": token}

    async with httpx.AsyncClient(timeout=20.0) as client:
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

        if not image_url and thumbnail_url:
            image_url = thumbnail_url

        if not image_url:
            return None

        try:
            validate_public_url(image_url)
            img_resp = await client.get(image_url)
            if img_resp.status_code == 200 and img_resp.content:
                storage = StorageService()
                await storage.ensure_bucket()
                filename = f"snapshot_{node_id.replace(':', '_') if node_id else 'overview'}.png"
                object_key = f"figma/{file_key}/{filename}"
                stored_key = await storage.upload_bytes(object_key, img_resp.content, "image/png")
                return f"/api/v1/storage/{stored_key}" if stored_key else image_url
        except UrlSafetyError as e:
            logger.warning("Refusing unsafe Figma snapshot image URL", error=str(e))
            return None
        except Exception as e:
            logger.warning("Could not persist snapshot to storage", error=str(e))

    return image_url


async def _extract_via_rest_api(file_key: str, node_id: Optional[str], token: str) -> ExtractionResult:
    """Queries Figma REST API with exponential backoff on transient rate limits."""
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
                data = resp.json()
                break

            if resp.status_code == 429:
                retry_after_str = resp.headers.get("Retry-After")
                retry_after = int(retry_after_str) if retry_after_str and retry_after_str.isdigit() else int(backoff)

                if retry_after > 30:
                    raise ValueError(
                        f"Figma API rate limit exceeded (HTTP 429). Token is throttled for {retry_after} seconds."
                    )

                await asyncio.sleep(retry_after)
                backoff *= 2
                continue

            if resp.status_code == 403:
                raise ValueError("Figma API 403 Forbidden: Invalid token or insufficient permissions.")
            if resp.status_code == 404:
                raise ValueError(f"Figma API 404 Not Found: File key '{file_key}' does not exist or is inaccessible.")

            raise ValueError(f"Figma API returned HTTP {resp.status_code}: {resp.text[:200]}")
        else:
            raise ValueError("Figma API request failed after retries (HTTP 429 Rate limit exceeded).")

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

    raw_design_text = "\n".join(extracted_lines)

    snapshot_url = await _fetch_and_store_rest_snapshot(file_key, node_id, token, thumbnail_url)

    llm_spec = await _synthesize_figma_with_llm(
        file_name=name,
        file_key=file_key,
        node_id=node_id,
        raw_design_text=raw_design_text,
        snapshot_url=snapshot_url
    )

    final_content_parts = []
    if snapshot_url:
        final_content_parts.append(f"![Figma Snapshot: {name}]({snapshot_url})\n")
    if llm_spec:
        final_content_parts.append(f"## Design Specification\n{llm_spec}\n")
    final_content_parts.append(f"## Extracted Component & Text Inventory\n{raw_design_text}")

    extraction_result = ExtractionResult()
    extraction_result.metadata = {
        "file_key": file_key,
        "node_id": node_id or "",
        "name": name,
        "snapshot_url": snapshot_url or "",
        "thumbnail_url": thumbnail_url or snapshot_url or "",
        "source_method": "rest_api"
    }
    extraction_result.pages.append(
        PageChunk(
            text="\n\n".join(final_content_parts),
            page_number=1,
            section_title=f"Figma Design: {name} ({file_key})",
            metadata={"snapshot_url": snapshot_url or "", "source_method": "rest_api"}
        )
    )
    return extraction_result


# ─────────────────────────────────────────────────────────────────────────────
# Main Unified Entry Point
# ─────────────────────────────────────────────────────────────────────────────

async def extract_figma_via_mcp(storage_path: str) -> ExtractionResult:
    """
    Unified Figma extractor:
    1. Tries the zero-quota Plugin Bridge (figma-mcp-rs) if Figma Desktop is connected.
    2. Falls back to Figma REST API if token is configured.
    3. If REST API hits 429 rate limit, gives instructions to open the plugin bridge.
    """
    file_key, node_id = _resolve_figma_identifiers(storage_path)

    # 1. Try Plugin Bridge (unlimited, zero REST rate limits)
    bridge_result = await _extract_via_plugin_bridge(file_key, node_id)
    if bridge_result:
        logger.info("Successfully extracted Figma data via local Plugin Bridge (zero REST calls)")
        return bridge_result

    # 2. Fallback to REST API
    token = settings.FIGMA_ACCESS_TOKEN or os.getenv("FIGMA_API_KEY", "")
    if token:
        try:
            return await _extract_via_rest_api(file_key, node_id, token)
        except Exception as rest_err:
            err_str = str(rest_err).lower()
            if "rate limit exceeded" in err_str or "429" in err_str:
                raise ValueError(
                    f"Figma REST API rate limit exceeded (HTTP 429).\n\n"
                    f"🚀 UNLIMITED SOLUTION (No Rate Limits):\n"
                    f"Use the Figma Desktop Plugin Bridge:\n"
                    f"1. Open Figma Desktop and open your file.\n"
                    f"2. Go to Plugins > Development > Import plugin from manifest...\n"
                    f"3. Select: {MANIFEST_PATH}\n"
                    f"4. Run 'Figma MCP RS' and keep its window open.\n"
                    f"5. Re-ingest this URL — it will extract unlimited design data & snapshots directly from Figma Desktop without touching the REST API!"
                )
            raise

    raise ValueError(
        f"Figma extraction failed: No Figma Desktop plugin connection and no valid token.\n"
        f"To use the zero-limit Plugin Bridge:\n"
        f"1. Open Figma Desktop and open your file.\n"
        f"2. Go to Plugins > Development > Import plugin from manifest...\n"
        f"3. Select: {MANIFEST_PATH}\n"
        f"4. Run 'Figma MCP RS' and retry."
    )
