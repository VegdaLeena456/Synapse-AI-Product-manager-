"""
Extractor factory — returns the right extraction function for each SourceType.
"""
import asyncio
from app.models.source import SourceType
from app.services.extractors.base import ExtractionResult
from app.services.extractors.pdf_extractor import extract_pdf
from app.services.extractors.docx_extractor import extract_docx
from app.services.extractors.text_extractor import extract_text
from app.services.extractors.unstructured_extractor import extract_document, extract_image
from app.services.extractors.url_extractor import extract_url
from app.services.extractors.youtube_extractor import extract_youtube
from app.services.extractors.figma_extractor import extract_figma_via_mcp

__all__ = [
    "ExtractionResult",
    "extract_for_source_type",
    "extract_pdf",
    "extract_docx",
    "extract_text",
    "extract_document",
    "extract_image",
    "extract_url",
    "extract_youtube",
]


async def extract_for_source_type(
    source_type: SourceType,
    *,
    content: bytes | None = None,
    url: str | None = None,
    filename: str = "document",
) -> ExtractionResult:
    
    if source_type == SourceType.PDF:
        return await asyncio.to_thread(extract_pdf, content, filename)
    if source_type == SourceType.DOCX:
        return await asyncio.to_thread(extract_docx, content, filename)
    if source_type == SourceType.TEXT:
        return await asyncio.to_thread(extract_text, content, filename)
    if source_type == SourceType.DOCUMENT:
        return await asyncio.to_thread(extract_document, content, filename)
    
    if source_type == SourceType.IMAGE:
        return await asyncio.to_thread(extract_image, content, filename)

    if source_type == SourceType.URL:
        return await asyncio.to_thread(extract_url, url)
    if source_type == SourceType.YOUTUBE:
        return await asyncio.to_thread(extract_youtube, url)
    if source_type == SourceType.FIGMA:
        return await extract_figma_via_mcp(url)

    raise ValueError(f"Unsupported source type: {source_type}")