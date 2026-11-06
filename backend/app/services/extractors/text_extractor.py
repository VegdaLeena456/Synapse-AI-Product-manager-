"""
Plain text extractor — splits by blank lines into logical paragraphs.
"""
import re
from app.services.extractors.base import ExtractionResult, PageChunk

# Chunk plain text into ~4000-char logical blocks
_BLOCK_SIZE = 4000


def extract_text(content: bytes, filename: str = "note.txt") -> ExtractionResult:
    """Extract text from a UTF-8 plain text file."""
    result = ExtractionResult()

    try:
        text = content.decode("utf-8")
    except UnicodeDecodeError:
        text = content.decode("latin-1", errors="replace")

    # Split into paragraphs by blank lines
    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()]

    # Group paragraphs into page-sized blocks
    blocks: list[str] = []
    current_block: list[str] = []
    current_len = 0

    for para in paragraphs:
        if current_len + len(para) > _BLOCK_SIZE and current_block:
            blocks.append("\n\n".join(current_block))
            current_block = [para]
            current_len = len(para)
        else:
            current_block.append(para)
            current_len += len(para)

    if current_block:
        blocks.append("\n\n".join(current_block))

    char_offset = 0
    for i, block in enumerate(blocks, start=1):
        chunk = PageChunk(
            text=block,
            page_number=i,
            char_start=char_offset,
            char_end=char_offset + len(block),
        )
        result.pages.append(chunk)
        char_offset += len(block) + 2

    result.metadata = {
        "filename": filename,
        "paragraph_count": len(paragraphs),
        "word_count": len(text.split()),
        "char_count": len(text),
    }
    return result
