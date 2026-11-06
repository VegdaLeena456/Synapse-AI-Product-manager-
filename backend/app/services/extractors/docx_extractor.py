"""
DOCX text extractor using python-docx.
Preserves heading structure as section titles.
"""
import io

import docx

from app.services.extractors.base import ExtractionResult, PageChunk


def extract_docx(content: bytes, filename: str = "document.docx") -> ExtractionResult:
    """
    Extract text from a DOCX file, grouping paragraphs into logical sections
    separated by heading-level paragraphs.
    """
    result = ExtractionResult()
    doc = docx.Document(io.BytesIO(content))

    sections: list[dict] = []
    current_section_title: str | None = None
    current_paragraphs: list[str] = []

    for para in doc.paragraphs:
        text = para.text.strip()
        if not text:
            continue

        # Headings → start a new section
        if para.style.name.startswith("Heading"):
            # Save current section if has content
            if current_paragraphs:
                sections.append({
                    "title": current_section_title,
                    "text": "\n\n".join(current_paragraphs),
                })
                current_paragraphs = []
            current_section_title = text
        else:
            current_paragraphs.append(text)

    # Flush last section
    if current_paragraphs:
        sections.append({
            "title": current_section_title,
            "text": "\n\n".join(current_paragraphs),
        })

    # If no headings found, treat entire doc as one section
    if not sections:
        full_text = "\n\n".join(
            p.text.strip()
            for p in doc.paragraphs
            if p.text.strip()
        )
        sections = [{"title": None, "text": full_text}]

    char_offset = 0
    for i, section in enumerate(sections, start=1):
        text = section["text"]
        if not text.strip():
            continue

        chunk = PageChunk(
            text=text,
            page_number=i,  # DOCX doesn't have real pages — use section index
            section_title=section["title"],
            char_start=char_offset,
            char_end=char_offset + len(text),
        )
        result.pages.append(chunk)
        char_offset += len(text) + 2

    result.metadata = {
        "section_count": len(sections),
        "filename": filename,
        "word_count": sum(len(s["text"].split()) for s in sections),
    }
    return result
