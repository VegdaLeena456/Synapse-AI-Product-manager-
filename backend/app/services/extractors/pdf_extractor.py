"""
PDF text extractor using pdfplumber.
Extracts text page-by-page, preserving page numbers.
"""
import io
import re
from app.core.logging import logger
from app.services.extractors.base import ExtractionResult, PageChunk
import pdfplumber

def extract_pdf(content: bytes, filename: str = "document.pdf") -> ExtractionResult:
    """
    Extract text from a PDF file byte string.
    Returns an ExtractionResult with one PageChunk per PDF page.
    """
    result = ExtractionResult()
    char_offset = 0

    try:
        with pdfplumber.open(io.BytesIO(content)) as pdf:
            page_count = len(pdf.pages)
            result.metadata = {
                "page_count": page_count,
                "filename": filename,
            }

            for page_num, page in enumerate(pdf.pages, start=1):
                # Removed strict x_tolerance/y_tolerance so it doesn't miss spaced text
                text = page.extract_text() or ""
                text = _clean_pdf_text(text)
                
                if not text.strip():
                    logger.warning(f"PDF Page {page_num} has no text layer (might be scanned).")
                    continue

                chunk = PageChunk(
                    text=text,
                    page_number=page_num,
                    char_start=char_offset,
                    char_end=char_offset + len(text),
                )
                result.pages.append(chunk)
                char_offset += len(text) + 2  # +2 for "\n\n"

    except Exception as e:
        logger.error("Failed to parse PDF", filename=filename, error=str(e))
        raise ValueError(f"Could not read PDF. The file may be corrupted or encrypted: {str(e)}")

    if not result.pages:
         raise ValueError("PDF extraction returned no text. It may be a scanned image PDF. Please upload it as an Image instead.")

    return result

def _clean_pdf_text(text: str) -> str:
    """Remove excessive whitespace while preserving paragraph structure."""
    # Collapse runs of spaces/tabs (but not newlines)
    text = re.sub(r"[ \t]+", " ", text)
    # Normalize multiple newlines to max two
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()