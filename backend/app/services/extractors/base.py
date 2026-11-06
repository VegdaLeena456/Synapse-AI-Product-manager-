"""
Base extractor interface — all extractors return ExtractionResult.
"""
from dataclasses import dataclass, field
from typing import Optional


@dataclass
class PageChunk:
    """A block of text from a single page / section."""
    text: str
    page_number: Optional[int] = None
    section_title: Optional[str] = None
    char_start: int = 0
    char_end: int = 0
    metadata: dict = field(default_factory=dict)


@dataclass
class ExtractionResult:
    """
    Unified output from any extractor.
    `pages` contains ordered text blocks with position metadata.
    `full_text` is the concatenated text for quick access.
    `metadata` carries source-specific info (page_count, duration, title, etc.)
    """
    pages: list[PageChunk] = field(default_factory=list)
    metadata: dict = field(default_factory=dict)

    @property
    def full_text(self) -> str:
        return "\n\n".join(p.text for p in self.pages if p.text.strip())

    @property
    def total_chars(self) -> int:
        return sum(len(p.text) for p in self.pages)
