"""
Website URL extractor using requests + BeautifulSoup.
Strips navigation, ads, scripts — extracts main article content.
"""
import re
from urllib.parse import urlparse

from bs4 import BeautifulSoup, Tag

from app.services.extractors.base import ExtractionResult, PageChunk
from app.utils.url_safety import fetch_public_url

_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/120.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
}

# Tags to strip entirely
_STRIP_TAGS = {
    "script", "style", "nav", "footer", "header", "aside",
    "advertisement", "iframe", "noscript", "form", "button",
    "meta", "link", "svg", "figure",
}

# Candidate main content selectors (tried in order)
_MAIN_SELECTORS = [
    "article",
    "main",
    '[role="main"]',
    ".post-content",
    ".article-content",
    ".entry-content",
    ".content-body",
    "#content",
    ".prose",
]


def extract_url(url: str, timeout: int = 15) -> ExtractionResult:
    """
    Fetch a webpage and extract its main readable content.
    Returns one PageChunk per logical section (H2/H3 boundaries).
    """
    result = ExtractionResult()

    resp = fetch_public_url(url, headers=_HEADERS, timeout=timeout)
    soup = BeautifulSoup(resp.text, "html.parser")

    # Get page metadata
    title = _get_title(soup)
    description = _get_description(soup)

    # Capture the footer contact block before boilerplate removal.
    contact_section = _extract_contact_section(soup)

    # Remove boilerplate tags
    for tag in soup.find_all(_STRIP_TAGS):
        tag.decompose()

    # Find main content area
    content_el = _find_main_content(soup)

    # Extract structured sections
    sections = _extract_sections(content_el, title)

    if not sections:
        # Fallback: grab all text
        text = _clean_text(content_el.get_text(" ", strip=True))
        if text:
            sections = [{"title": title, "text": text}]

    # Append contact details only when they are not already in the main text.
    if contact_section:
        main_text = " ".join(section["text"] for section in sections)
        email = _EMAIL_RE.search(contact_section["text"])
        already_present = bool(email and email.group(0) in main_text)
        if not already_present:
            sections.append(contact_section)

    char_offset = 0
    for i, section in enumerate(sections, start=1):
        text = section["text"]
        if len(text) < 50:  # Skip very short sections
            continue
        chunk = PageChunk(
            text=text,
            page_number=i,
            section_title=section.get("title"),
            char_start=char_offset,
            char_end=char_offset + len(text),
        )
        result.pages.append(chunk)
        char_offset += len(text) + 2

    result.metadata = {
        "url": resp.url,
        "requested_url": url,
        "title": title,
        "description": description,
        "domain": urlparse(resp.url).netloc,
        "section_count": len(sections),
        "status_code": resp.status_code,
        "content_type": resp.headers.get("content-type", ""),
    }
    return result


# ── Helpers ────────────────────────────────────────────────────────────────────

def _get_title(soup: BeautifulSoup) -> str:
    og_title = soup.find("meta", property="og:title")
    if og_title and og_title.get("content"):
        return og_title["content"].strip()
    title_tag = soup.find("title")
    return title_tag.get_text(strip=True) if title_tag else "Untitled"


def _get_description(soup: BeautifulSoup) -> str:
    meta = soup.find("meta", attrs={"name": "description"})
    if meta and meta.get("content"):
        return meta["content"].strip()
    og = soup.find("meta", property="og:description")
    if og and og.get("content"):
        return og["content"].strip()
    return ""


def _find_main_content(soup: BeautifulSoup) -> Tag:
    """
    Pick the container with the most readable text.

    Sites often contain a small <article> card (e.g. one process step) before
    the real <main>. Returning the first selector match silently reduced a
    full page to ~120 characters, so every candidate is measured and the
    largest one wins.
    """
    candidates: list[Tag] = []
    for selector in _MAIN_SELECTORS:
        candidates.extend(soup.select(selector))
    if candidates:
        return max(candidates, key=lambda el: len(el.get_text(" ", strip=True)))
    # Fallback to body
    return soup.find("body") or soup


_CARD_MIN_ITEMS = 3
_BLOCK_TAGS = ["h1", "h2", "h3", "h4", "h5", "h6", "p", "li", "blockquote", "pre", "ul", "ol"]


def _card_parts(el: Tag) -> tuple[str, str] | None:
    """
    Return ``(title, description)`` when ``el`` looks like a feature/service card
    or a project/portfolio card.

    Captures ALL meaningful text from the card element (category labels,
    descriptions, durations, tech stacks) — only pure navigation link text
    like "View Project" is stripped.
    """
    headings = el.find_all(["h3", "h4", "h5", "h6"])
    if len(headings) != 1:
        return None
    title = _clean_text(headings[0].get_text(" ", strip=True))
    if not title or len(title) > 80:
        return None

    # Get ALL text from the card, then strip title and navigation noise.
    # This captures category labels, descriptions, durations, tech stacks —
    # everything a user might query about.
    full = _clean_text(el.get_text(" ", strip=True))
    desc = full.replace(title, "", 1).strip(" -–—:|")
    # Strip only pure navigation link text
    desc = re.sub(
        r"\b(View Project|View More|View Details|Learn More|Read More)\b",
        "", desc, flags=re.IGNORECASE,
    )
    desc = re.sub(r"\s{2,}", " ", desc).strip(" -–—:|,")

    if not desc or desc == title or len(desc) > 400:
        return None
    return title, desc


def _extract_sections(content: Tag, page_title: str) -> list[dict]:
    """
    Split content by H1/H2 headings into sections, preserving list structure.

    Repeated card grids become ``- Item`` lines followed by an indented
    ``- description`` line, so downstream list detection can count complete
    item+description pairs. ``<li>`` entries are preserved as bullets too.
    """
    sections: list[dict] = []
    state: dict = {"title": page_title, "blocks": []}

    def flush() -> None:
        text = "\n\n".join(state["blocks"]).strip()
        if text:
            sections.append({"title": state["title"], "text": text})
        state["blocks"] = []

    def emit(text: str) -> None:
        if text:
            state["blocks"].append(text)

    def walk(node: Tag) -> None:
        children = [child for child in node.children if isinstance(child, Tag)]
        card_children = [(child, _card_parts(child)) for child in children]
        cards = [parts for _, parts in card_children if parts]
        leftovers = [child for child, parts in card_children if not parts]

        # A grid of 3+ cards (service/feature tiles) is one list, not a set of
        # unrelated mini-sections. Decorative siblings (icon spans) are empty.
        if len(cards) >= _CARD_MIN_ITEMS and all(
            not _clean_text(child.get_text(" ", strip=True)) for child in leftovers
        ):
            lines: list[str] = []
            for title, desc in cards:
                lines.append(f"- {title}\n  - {desc}")
            emit("\n".join(lines))
            return

        for child in children:
            if child.name in _STRIP_TAGS:
                continue

            if child.name in ("h1", "h2"):
                heading = _clean_text(child.get_text(" ", strip=True))
                if heading:
                    # Only flush when there is real content (not just other
                    # headings) — consecutive H1/H2 like "Our Portfolio" then
                    # "Project That Deliver Impact" stay in the same section so
                    # neither is lost to the 50-char minimum filter.
                    has_content = any(
                        not block.startswith("# ") for block in state["blocks"]
                    )
                    if has_content:
                        flush()
                    state["title"] = heading
                    # Include heading in body text so it appears in chunks
                    emit(f"# {heading}")
            elif child.name in ("h3", "h4", "h5", "h6"):
                heading = _clean_text(child.get_text(" ", strip=True))
                if heading:
                    emit(f"## {heading}")
            elif child.name in ("p", "blockquote", "pre"):
                emit(_clean_text(child.get_text(" ", strip=True)))
            elif child.name == "li":
                text = _clean_text(child.get_text(" ", strip=True))
                if text:
                    emit(f"- {text}")
            elif child.name in ("ul", "ol"):
                for li in child.find_all("li"):
                    text = _clean_text(li.get_text(" ", strip=True))
                    if text:
                        emit(f"- {text}")
            elif child.find(_BLOCK_TAGS):
                walk(child)
            else:
                text = _clean_text(child.get_text(" ", strip=True))
                if len(text) > 2:
                    emit(text)

    walk(content)
    flush()
    return sections


def _clean_text(text: str) -> str:
    """Normalize whitespace."""
    return re.sub(r"\s+", " ", text).strip()


_EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
_PHONE_LINE_RE = re.compile(r"^\+?\d[\d\s\-().]{6,}\d$")
_ADDRESS_RE = re.compile(
    r"(?i)(\d+[^\n]{0,90}\b(street|st\.|road|rd\.|avenue|ave\.|tower|suite|floor|court|"
    r"park|building|boulevard|highway|lane|drive|campus)\b)"
    r"|(\b[A-Z][a-z]+,\s*[A-Z]{2}\s+\d{5}\b)"
)
_OFFICE_LABEL_RE = re.compile(
    r"(?i)(global offices?|head\s*office|headquarters|development cent(er|re)|"
    r"registered office|address|contact)"
)


def _extract_contact_section(soup: BeautifulSoup) -> dict | None:
    """
    Pull the contact/office block out of the page footer.

    Footers are stripped as boilerplate, but they are usually the only place
    that holds the company address, email and phone number. Only contact-like
    lines are kept (nav links and legal links are dropped) and the result is
    appended as its own "Contact & Offices" section.
    """
    footer = soup.find("footer")
    if footer is None:
        footer = soup.find(id=re.compile("footer", re.IGNORECASE))
    if footer is None:
        return None

    raw_lines = footer.get_text("\n", strip=True).splitlines()
    kept: list[str] = []
    for line in raw_lines:
        line = line.strip()
        if not line or len(line) > 220:
            continue
        if (
            _EMAIL_RE.search(line)
            or _ADDRESS_RE.search(line)
            or _PHONE_LINE_RE.match(line)
            or _OFFICE_LABEL_RE.search(line)
        ):
            if line not in kept:
                kept.append(line)

    # Require at least one real contact detail, not just an "Address" heading.
    if not any(_EMAIL_RE.search(line) or _PHONE_LINE_RE.match(line) for line in kept):
        return None
    return {"title": "Contact & Offices", "text": "\n".join(kept)}
