"""
YouTube transcript extractor using youtube-transcript-api.
Groups transcript entries into ~60-second blocks for semantic coherence.
"""
import re
from urllib.parse import parse_qs, urlparse

from youtube_transcript_api import YouTubeTranscriptApi, NoTranscriptFound, TranscriptsDisabled

from app.services.extractors.base import ExtractionResult, PageChunk
from app.utils.url_safety import is_youtube_url

# Group transcript entries into blocks of this many seconds
_BLOCK_SECONDS = 60
_VIDEO_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")


def extract_youtube(url: str) -> ExtractionResult:
    """
    Extract transcript from a YouTube video URL.
    Groups transcript entries into 60-second blocks as separate pages.
    """
    result = ExtractionResult()
    video_id = _extract_video_id(url)

    if not video_id:
        raise ValueError(f"Could not extract YouTube video ID from URL: {url}")

    # Fetch transcript (prefer English, fall back to auto-generated)
    try:
        transcript_list = YouTubeTranscriptApi.list_transcripts(video_id)
        try:
            transcript = transcript_list.find_manually_created_transcript(["en", "en-US", "en-GB"])
        except Exception:
            transcript = transcript_list.find_generated_transcript(["en", "en-US", "en-GB"])
        entries = transcript.fetch()
    except (NoTranscriptFound, TranscriptsDisabled):
        # Try any available language
        entries = YouTubeTranscriptApi.get_transcript(video_id)

    if not entries:
        raise ValueError("No transcript available for this video")

    # Group entries into time blocks
    blocks = _group_into_blocks(entries, _BLOCK_SECONDS)
    total_duration = entries[-1]["start"] + entries[-1].get("duration", 0) if entries else 0

    char_offset = 0
    for i, block in enumerate(blocks, start=1):
        text = _clean_transcript_text(block["text"])
        if not text.strip():
            continue

        start_time = block["start"]
        mm, ss = divmod(int(start_time), 60)
        hh, mm = divmod(mm, 60)
        timestamp = f"{hh:02d}:{mm:02d}:{ss:02d}" if hh else f"{mm:02d}:{ss:02d}"

        chunk = PageChunk(
            text=f"[{timestamp}]\n{text}",
            page_number=i,
            section_title=f"Segment {i} ({timestamp})",
            char_start=char_offset,
            char_end=char_offset + len(text),
            metadata={"start_seconds": start_time},
        )
        result.pages.append(chunk)
        char_offset += len(text) + 2

    result.metadata = {
        "url": url,
        "video_id": video_id,
        "duration_seconds": round(total_duration),
        "segment_count": len(blocks),
        "entry_count": len(entries),
    }
    return result


# ── Helpers ────────────────────────────────────────────────────────────────────

def _extract_video_id(url: str) -> str | None:
    """Parse YouTube video ID from various URL formats."""
    if not is_youtube_url(url):
        return None
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower().rstrip(".")
    video_id: str | None = None
    if host == "youtu.be":
        video_id = parsed.path.lstrip("/").split("/")[0]
    else:
        qs = parse_qs(parsed.query)
        if "v" in qs:
            video_id = qs["v"][0]
        else:
            # Handle /embed/ or /shorts/ URLs
            path_parts = parsed.path.strip("/").split("/")
            if len(path_parts) >= 2 and path_parts[0] in ("embed", "shorts", "v"):
                video_id = path_parts[1]
    if video_id and _VIDEO_ID_RE.fullmatch(video_id):
        return video_id
    return None


def _group_into_blocks(entries: list[dict], block_seconds: int) -> list[dict]:
    """Merge transcript entries into blocks of ~block_seconds duration."""
    blocks: list[dict] = []
    current_block_start = entries[0]["start"] if entries else 0
    current_texts: list[str] = []

    for entry in entries:
        start = entry["start"]
        # Start a new block if we've exceeded block_seconds
        if start - current_block_start >= block_seconds and current_texts:
            blocks.append({"start": current_block_start, "text": " ".join(current_texts)})
            current_block_start = start
            current_texts = []
        current_texts.append(entry.get("text", "").strip())

    if current_texts:
        blocks.append({"start": current_block_start, "text": " ".join(current_texts)})

    return blocks


def _clean_transcript_text(text: str) -> str:
    """Remove transcript artifacts like [Music], [Applause], extra spaces."""
    text = re.sub(r"\[.*?\]", "", text)  # Remove [Music], [Applause], etc.
    text = re.sub(r"\s+", " ", text)
    return text.strip()
