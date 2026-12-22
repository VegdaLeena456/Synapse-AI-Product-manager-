"""
Universal file-text extractor built on the `unstructured` library.

Handles every format the plain extractors do not cover:
  Documents : PPT/PPTX, XLSX/XLS, CSV/TSV, HTML, RTF, ODT, EPUB, EML, JSON, MD …
  Images    : PNG/JPG/WEBP/… (OCR — needs the Tesseract binary installed)

All output is normalised to `ExtractionResult` (list of PageChunk blocks),
so the rest of the ingestion pipeline (chunking → embedding) is unchanged.
"""
import io
import os
import re
import shutil
import tempfile

import base64
import io
from openai import OpenAI
from PIL import Image
from app.core.config import settings
from app.services.extractors.base import ExtractionResult, PageChunk
from collections.abc import Iterable
from openai import AsyncOpenAI 
import google.generativeai as genai

from app.core.logging import logger

# Max characters before we flush a block (mirrors text_extractor._BLOCK_SIZE)
_BLOCK_SIZE = 4000

# Element categories that start a new section (become the section title)
_TITLE_CATEGORIES = {"Title", "Header", "SectionHeader"}

# Windows Tesseract install locations to probe (shutil.which covers PATH)
# _TESSERACT_WINDOWS_PATHS = [
#     r"C:\Program Files\Tesseract-OCR\tesseract.exe",
#     r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe",
# ]


# ── Public API ────────────────────────────────────────────────────────────────

def extract_document(content: bytes, filename: str = "document") -> ExtractionResult:
    """
    Extract text from ANY supported file format using unstructured's
    auto-partitioner. The file is written to a temp file with its original
    extension because unstructured routes by file extension (no libmagic
    dependency on Windows).
    """
    ext = _file_ext(filename)
    result = ExtractionResult()

    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="wb", suffix=f".{ext}" if ext else ".bin", delete=False
        ) as tmp:
            tmp.write(content)
            tmp_path = tmp.name

        from unstructured.partition.auto import partition
        elements = partition(filename=tmp_path)
        _elements_to_result(elements, result)

        result.metadata = {
            "filename": filename,
            "format": ext or "unknown",
            "parser": "unstructured",
            "element_count": len(elements),
            **_block_stats(result),
        }
        return result
    finally:
        if tmp_path:
            try:
                os.unlink(tmp_path)
            except OSError:
                pass


# def extract_image(content: bytes, filename: str = "image.png") -> ExtractionResult:
#     """
#     OCR an image into text. Uses Tesseract directly (the same OCR engine the
#     unstructured image partitioner invokes internally) with the binary path
#     resolved explicitly — so a stale process PATH can never break it.
#     """
#     result = ExtractionResult()

#     # Resolve the Tesseract binary first and pin it explicitly
#     _ensure_tesseract()  # sets pytesseract.pytesseract.tesseract_cmd if needed
#     import io as _io

#     from PIL import Image
#     import pytesseract

#     img = Image.open(_io.BytesIO(content))
#     if img.mode not in ("L", "RGB", "RGBA"):
#         img = img.convert("RGB")
#     text = pytesseract.image_to_string(img, lang="eng")
#     if text.strip():
#         result.pages.append(PageChunk(text=_clean_text(text), page_number=1))

#     if not result.pages:
#         raise ValueError(
#             "No readable text found in image. Install Tesseract OCR and try again "
#             "(Windows: winget install UB-Mannheim.TesseractOCR)"
#         )

#     result.metadata = {
#         "filename": filename,
#         "format": (_file_ext(filename) or "image").lstrip("."),
#         "parser": "tesseract",
#         "ocr": True,
#         **_block_stats(result),
#     }
#     return result

# ── Image OCR (local engines, no cloud model) ─────────────────────────────────

# _SLICE_HEIGHT = 5000   # Increase to avoid cutting grids in half
# _SLICE_OVERLAP = 100   
# _TESS_CONFIG = "--oem 1 --psm 3"   # Fix column reading
# _MIN_TESS_CONF = 55    # Drop garbage text   # drop words Tesseract itself is unsure about

# _rapid_engine = None


# def _slice_image(img, max_height: int = _SLICE_HEIGHT, overlap: int = _SLICE_OVERLAP) -> list:
#     """Cut a tall screenshot into overlapping slices."""
#     width, height = img.size
#     if height <= max_height:
#         return [img]
#     slices = []
#     top = 0
#     while top < height:
#         bottom = min(top + max_height, height)
#         slices.append(img.crop((0, top, width, bottom)))
#         if bottom == height:
#             break
#         top = bottom - overlap
#     return slices


# def _enhance(img):
#     """Grayscale, upscale dynamically, sharpen, and binarize for tiny text."""
#     from PIL import Image, ImageOps, ImageFilter, ImageEnhance
    
#     # 1. Convert to grayscale
#     gray = ImageOps.grayscale(img)
    
#     # 2. Dynamic Upscaling (Target width of 3000px for screenshots)
#     target_width = 3000
#     if gray.width < target_width:
#         scale_factor = target_width / gray.width
#         new_size = (int(gray.width * scale_factor), int(gray.height * scale_factor))
#         # LANCZOS is the best for upscaling text without losing edge data
#         gray = gray.resize(new_size, Image.LANCZOS)
        
#     # 3. Sharpen the image (Fixes the blurriness from upscaling)
#     gray = gray.filter(ImageFilter.SHARPEN)
    
#     # 4. Increase contrast
#     gray = ImageOps.autocontrast(gray)
#     enhancer = ImageEnhance.Contrast(gray)
#     gray = enhancer.enhance(1.5) # Increase contrast by 50%
    
#     # 5. Binarization (Make it pure black and white)
#     # This is crucial for screenshots with grey backgrounds like your UI cards
#     threshold = 180
#     gray = gray.point(lambda p: 255 if p > threshold else 0)
    
#     return gray

# def _tesseract_pass(img) -> tuple[str, int]:
#     """One Tesseract pass. Returns (text, number of confident words)."""
#     import pytesseract

#     data = pytesseract.image_to_data(
#         img, lang="eng", config=_TESS_CONFIG, output_type=pytesseract.Output.DICT
#     )
#     lines: dict = {}
#     confident = 0
#     for i, word in enumerate(data["text"]):
#         if not word.strip():
#             continue
#         try:
#             conf = float(data["conf"][i])
#         except (TypeError, ValueError):
#             continue
#         if conf < _MIN_TESS_CONF:
#             continue
#         key = (data["block_num"][i], data["par_num"][i], data["line_num"][i])
#         lines.setdefault(key, []).append(word)
#         confident += 1
#     return "\n".join(" ".join(words) for words in lines.values()), confident


# def _tesseract_text(img) -> str:
#     """OCR normally and inverted (for dark sections); keep the pass with more good words."""
#     from PIL import ImageOps

#     _ensure_tesseract()
#     best_text, best_count = "", -1
#     for candidate in (img, ImageOps.invert(img)):
#         text, count = _tesseract_pass(candidate)
#         if count > best_count:
#             best_text, best_count = text, count
#     return best_text


# def _rapidocr_text(img) -> str | None:
#     """RapidOCR on one slice. Returns None if the package is not installed."""
#     global _rapid_engine
#     try:
#         from importlib import import_module

#         RapidOCR = import_module("rapidocr_onnxruntime").RapidOCR
#     except ImportError:
#         return None

#     import numpy as np

#     if _rapid_engine is None:
#         _rapid_engine = RapidOCR()
#     result, _ = _rapid_engine(np.array(img.convert("RGB")))
#     if not result:
#         return ""
#     # Each item is [box, text, score]; some versions return the score as a string.
#     return "\n".join(text for _box, text, score in result if float(score) >= 0.5)

# def _drop_noise_lines(text: str) -> str:
#     """Remove OCR fragments such as 'ee', '‘|', '<2' or '=m «YO'."""
#     kept = []
#     for line in text.splitlines():
#         stripped = line.strip()
#         if not stripped:
#             kept.append("")
#             continue
#         compact = stripped.replace(" ", "")
#         alnum = sum(ch.isalnum() for ch in compact)
#         if alnum >= 3 and alnum / len(compact) >= 0.6:
#             kept.append(line)
#     return "\n".join(kept)


# def _drop_repeated_edge_lines(previous: str, current: str, window: int = 6) -> str:
#     """Remove lines at the start of a slice that the previous slice already ended with."""
#     tail = {line.strip() for line in previous.splitlines()[-window:] if line.strip()}
#     lines = current.splitlines()
#     skip = 0
#     while skip < min(window, len(lines)) and lines[skip].strip() in tail:
#         skip += 1
#     return "\n".join(lines[skip:])


# def extract_image(content: bytes, filename: str = "image.png") -> ExtractionResult:
#     """Image to text with local OCR: RapidOCR if installed, otherwise preprocessed Tesseract."""
#     from PIL import Image

#     img = Image.open(io.BytesIO(content))
#     if img.mode != "RGB":
#         img = img.convert("RGB")

#     slices = _slice_image(img)
#     engine = "rapidocr"
#     texts: list[str] = []
#     for piece in slices:
#         text = _rapidocr_text(piece)
#         if text is None:
#             engine = "tesseract"
#             text = _tesseract_text(_enhance(piece))
#         texts.append(text)

#     logger.info("Image OCR finished", engine=engine, slices=len(slices))

#     result = ExtractionResult()
#     offset = 0
#     previous = ""
#     for number, text in enumerate(texts, start=1):
#         text = _drop_noise_lines(_drop_repeated_edge_lines(previous, text))
#         previous = text
#         cleaned = _clean_text(text)
#         if not cleaned:
#             continue
#         page = PageChunk(
#             text=cleaned,
#             page_number=number,
#             section_title=f"Section {number}" if len(texts) > 1 else None,
#         )
#         page.char_start = offset
#         page.char_end = offset + len(cleaned)
#         result.pages.append(page)
#         offset += len(cleaned) + 2

#     if not result.pages:
#         raise ValueError(
#             "No readable text found in image. Install RapidOCR "
#             "(pip install rapidocr-onnxruntime) or Tesseract OCR."
#         )

#     result.metadata = {
#         "filename": filename,
#         "format": (_file_ext(filename) or "image").lstrip("."),
#         "parser": engine,
#         "ocr": True,
#         "slices": len(slices),
#         **_block_stats(result),
#     }
#     return result

# Extract Image using LMstudio model
_VISION_MAX_WIDTH = 1400     # keep small text readable
_VISION_SLICE_HEIGHT = 600  # one screen-sized piece per request
_VISION_OVERLAP = 60
_VISION_SLICE_TIMEOUT = 240  # seconds per slice

_VISION_PROMPT ="""You are a strict OCR and Document Parsing engine. 
Extract ALL text from this image into clean Markdown. 
- Use headings (#) for titles.
- Use bullet points (-) for lists or grids. Do NOT use Markdown tables (no pipes `|`).
- Do not summarize or skip any text. Transcribe exactly what is written.
- Output the raw text only, no introductions or conclusions."""


def _vision_slices(img) -> list:
    width, height = img.size
    if width > _VISION_MAX_WIDTH:
        ratio = _VISION_MAX_WIDTH / width
        img = img.resize((_VISION_MAX_WIDTH, int(height * ratio)), Image.Resampling.LANCZOS)
        height = img.height
    if height <= _VISION_SLICE_HEIGHT:
        return [img]
    slices, top = [], 0
    while top < height:
        bottom = min(top + _VISION_SLICE_HEIGHT, height)
        slices.append(img.crop((0, top, img.width, bottom)))
        if bottom == height:
            break
        top = bottom - _VISION_OVERLAP
    return slices


# def extract_image(content: bytes, filename: str = "image.png") -> ExtractionResult:
#     """Image to text with a local vision model (LM Studio), one slice per request."""
#     from openai import OpenAI

#     img = Image.open(io.BytesIO(content)).convert("RGB")
#     slices = _vision_slices(img)

#     client = OpenAI(
#         base_url=settings.VISION_BASE_URL,
#         api_key="lm-studio",
#         timeout=_VISION_SLICE_TIMEOUT,
#         max_retries=0,  # a retry would queue a second generation behind the first
#     )

#     texts: list[str] = []
#     failures = 0
#     for number, piece in enumerate(slices, start=1):
#         buffer = io.BytesIO()
#         piece.save(buffer, format="JPEG", quality=75)
#         encoded = base64.b64encode(buffer.getvalue()).decode("utf-8")
#         logger.info("Vision OCR slice", slice=number, total=len(slices))
#         try:
#             response = client.chat.completions.create(
#                 model=settings.VISION_MODEL,
#                 messages=[{
#                     "role": "user",
#                     "content": [
#                         {"type": "text", "text": _VISION_PROMPT},
#                         {"type": "image_url",
#                          "image_url": {"url": f"data:image/jpeg;base64,{encoded}"}},
#                     ],
#                 }],
#                 temperature=0.0,
#                 max_tokens=2048,
#             )
#             text = (response.choices[0].message.content or "").strip()
#         except Exception as exc:
#             failures += 1
#             logger.warning("Vision OCR slice failed", slice=number, error=str(exc)[:200])
#             text = ""
#         texts.append("" if text == "NO_TEXT" else text)

#     if failures == len(slices):
#         raise ValueError(
#             "The vision model did not answer. Check that LM Studio is running with "
#             f"'{settings.VISION_MODEL}' loaded and its server enabled."
#         )

#     result = ExtractionResult()
#     offset = 0
#     previous_tail: set[str] = set()
#     for number, text in enumerate(texts, start=1):
#         lines = [
#             line for line in text.splitlines()
#             if line.strip() and line.strip() != "[unreadable]"
#         ]
#         # drop lines that the previous slice already ended with (the overlap)
#         while lines and lines[0].strip() in previous_tail:
#             lines.pop(0)
#         previous_tail = {line.strip() for line in lines[-6:]}

#         cleaned = _clean_text("\n".join(lines))
#         if not cleaned:
#             continue
#         page = PageChunk(
#             text=cleaned,
#             page_number=number,
#             section_title=f"Section {number}" if len(slices) > 1 else None,
#         )
#         page.char_start = offset
#         page.char_end = offset + len(cleaned)
#         result.pages.append(page)
#         offset += len(cleaned) + 2

#     if not result.pages:
#         raise ValueError("No readable text found in the image.")

#     result.metadata = {
#         "filename": filename,
#         "format": (_file_ext(filename) or "image").lstrip("."),
#         "parser": "vision-lmstudio",
#         "ocr": True,
#         "slices": len(slices),
#         "slices_failed": failures,
#         **_block_stats(result),
#     }
#     return result

# ── Vision providers ──────────────────────────────────────────────────────────

_IMAGE_OCR_PROMPT = """You are a strict OCR and Document Parsing engine. 
Extract ALL text from this image into clean Markdown. 

CRITICAL RULES:
- Use headings (#) for main titles.
- Use bullet points (-) for lists or grid items. Do NOT use Markdown tables (no pipes `|`).
- Do not summarize or skip any text. Transcribe exactly what is written.
- Output the raw text only, no introductions or conclusions.

SPACING AND NEWLINE RULES (STRICTLY ENFORCE):
- Titles, headings, subheadings, and descriptions MUST be on separate lines.
- If a title and description are visually grouped together (e.g., in a grid or list), put the title on one line and the description indented on the next line."""


def _extract_image_with_gemini(img, prompt: str) -> str:
    """OCR an image with Gemini Vision."""
    if not settings.GEMINI_API_KEY:
        raise ValueError("GEMINI_API_KEY is not configured.")

    genai.configure(api_key=settings.GEMINI_API_KEY)

    # Use the configured model (the old hard-coded gemini-2.5-flash is
    # retired for new API keys, which breaks re-processing of image sources)
    model = genai.GenerativeModel(settings.GEMINI_MODEL)

    response = model.generate_content([prompt, img])
    text = (response.text or "").strip()
    if not text:
        raise ValueError("Gemini returned an empty response.")
    return text


def _extract_image_with_deepseek(img, prompt: str) -> str:
    """OCR an image with DeepSeek's OpenAI-compatible vision endpoint."""
    if not settings.DEEPSEEK_API_KEY:
        raise ValueError("DEEPSEEK_API_KEY is not configured.")

    buffer = io.BytesIO()
    img.convert("RGB").save(buffer, format="JPEG", quality=85)
    encoded = base64.b64encode(buffer.getvalue()).decode("utf-8")

    client = OpenAI(
        api_key=settings.DEEPSEEK_API_KEY,
        base_url=settings.DEEPSEEK_BASE_URL or "https://api.deepseek.com",
        timeout=settings.DEEPSEEK_TIMEOUT,
        max_retries=0,
    )
    response = client.chat.completions.create(
        model=settings.DEEPSEEK_MODEL or "deepseek-chat",
        messages=[{
            "role": "user",
            "content": [
                {"type": "text", "text": prompt},
                {
                    "type": "image_url",
                    "image_url": {"url": f"data:image/jpeg;base64,{encoded}"},
                },
            ],
        }],
        temperature=0.0,
        max_tokens=4096,
    )
    text = (response.choices[0].message.content or "").strip()
    if not text:
        raise ValueError("DeepSeek returned an empty response.")
    return text


def _extract_image_with_openrouter(img, prompt: str) -> tuple[str, str]:
    """OCR an image with OpenRouter, trying vision models in configured order."""
    if not settings.OPENROUTER_API_KEY:
        raise ValueError("OPENROUTER_API_KEY is not configured.")

    from app.services.llm_service import openrouter_vision_models

    buffer = io.BytesIO()
    img.convert("RGB").save(buffer, format="JPEG", quality=85)
    encoded = base64.b64encode(buffer.getvalue()).decode("utf-8")

    client = OpenAI(
        api_key=settings.OPENROUTER_API_KEY,
        base_url=settings.OPENROUTER_BASE_URL or "https://openrouter.ai/api/v1",
        timeout=settings.OPENROUTER_TIMEOUT,
        max_retries=0,
        default_headers={
            "X-Title": settings.OPENROUTER_APP_NAME or "Synapse AI",
            **(
                {"HTTP-Referer": settings.OPENROUTER_SITE_URL}
                if settings.OPENROUTER_SITE_URL
                else {}
            ),
        },
    )

    errors: list[str] = []
    for model in openrouter_vision_models():
        try:
            response = client.chat.completions.create(
                model=model,
                messages=[{
                    "role": "user",
                    "content": [
                        {"type": "text", "text": prompt},
                        {
                            "type": "image_url",
                            "image_url": {"url": f"data:image/jpeg;base64,{encoded}"},
                        },
                    ],
                }],
                temperature=0.0,
                max_tokens=4096,
                extra_body={"reasoning": {"enabled": False}},
            )
            text = (response.choices[0].message.content or "").strip()
            if not text:
                raise ValueError("empty response")
            actual_model = getattr(response, "model", None) or model
            return text, actual_model
        except Exception as exc:
            errors.append(f"{model}: {str(exc)[:160]}")
            logger.warning(
                "OpenRouter vision model failed — trying next",
                model=model,
                error=str(exc)[:200],
            )

    raise ValueError("All OpenRouter vision models failed — " + " | ".join(errors))


def extract_image(content: bytes, filename: str = "image.png") -> ExtractionResult:
    """
    Extract text from an image using Gemini Vision, falling back to DeepSeek
    and then OpenRouter if earlier providers are unconfigured or fail.
    """
    img = Image.open(io.BytesIO(content))
    prompt = _IMAGE_OCR_PROMPT

    errors: dict[str, str] = {}
    extracted_text = ""
    parser = ""

    # 1. Try Gemini first.
    try:
        extracted_text = _extract_image_with_gemini(img, prompt)
        parser = settings.GEMINI_MODEL
    except Exception as e:
        errors["gemini"] = str(e)
        logger.warning("Gemini image extraction failed — trying DeepSeek", error=str(e)[:300])

    # 2. Fall back to DeepSeek.
    if not extracted_text:
        try:
            extracted_text = _extract_image_with_deepseek(img, prompt)
            parser = settings.DEEPSEEK_MODEL or "deepseek-chat"
        except Exception as e:
            errors["deepseek"] = str(e)
            logger.warning("DeepSeek image extraction failed — trying OpenRouter", error=str(e)[:300])

    # 3. Fall back to OpenRouter.
    if not extracted_text:
        try:
            extracted_text, parser = _extract_image_with_openrouter(img, prompt)
        except Exception as e:
            errors["openrouter"] = str(e)
            logger.warning("OpenRouter image extraction failed", error=str(e)[:300])

    if not extracted_text:
        detail = " | ".join(f"{name}: {message}" for name, message in errors.items())
        raise ValueError(f"Failed to extract image. All providers failed — {detail}")

    result = ExtractionResult()
    result.pages.append(PageChunk(
        text=_clean_text(extracted_text),
        page_number=1,
        section_title=filename
    ))

    result.metadata = {
        "filename": filename,
        "format": "image",
        "parser": parser,
        **_block_stats(result),
    }
    return result



# ── Helpers ───────────────────────────────────────────────────────────────────

def _elements_to_result(elements: Iterable, result: ExtractionResult) -> None:
    """Group unstructured elements into PageChunks (page/section/size aware)."""
    blocks: list[PageChunk] = []
    current_title: str | None = None
    current_lines: list[str] = []
    current_len = 0
    current_page: int | None = None

    def flush() -> None:
        nonlocal current_lines, current_len, current_title, current_page
        if not current_lines:
            return
        text = _clean_text("\n\n".join(current_lines))
        if text:
            blocks.append(PageChunk(text=text, page_number=current_page or len(blocks) + 1, section_title=current_title))
        current_lines, current_len = [], 0

    for el in elements:
        try:
            text = (getattr(el, "text", None) or "").strip()
        except Exception:  # noqa: BLE001 — partition can yield odd elements
            continue
        if not text:
            continue

        category = getattr(el, "category", "") or ""
        page = None
        meta = getattr(el, "metadata", None)
        if meta is not None:
            page = getattr(meta, "page_number", None)

        # Page changed → close the previous block
        if current_page is not None and page is not None and page != current_page and current_lines:
            flush()

        # Heading → new section
        if category in _TITLE_CATEGORIES:
            if current_lines:
                flush()
            current_title = text
            current_lines.append(text)
            current_len += len(text)
            current_page = page if page is not None else current_page
            continue

        # Regular content
        current_lines.append(text)
        current_len += len(text)
        if current_page is None:
            current_page = page
        if current_len >= _BLOCK_SIZE:
            flush()

    flush()

    char_offset = 0
    for i, b in enumerate(blocks, start=1):
        b.page_number = i
        b.char_start = char_offset
        b.char_end = char_offset + len(b.text)
        result.pages.append(b)
        char_offset += len(b.text) + 2


def _block_stats(result: ExtractionResult) -> dict:
    text = result.full_text
    return {
        "block_count": len(result.pages),
        "word_count": len(text.split()),
        "char_count": len(text),
    }


def _file_ext(filename: str) -> str:
    base = (filename or "").rsplit("?")[0].rsplit("/", 1)[-1]
    return base.rsplit(".", 1)[-1].lower() if "." in base else ""


# def _ensure_tesseract() -> None:
#     """Locate the Tesseract binary; raise a helpful error if missing."""
#     import pytesseract  # local import only when OCR is actually needed

#     if shutil.which("tesseract"):
#         return
#     for path in _TESSERACT_WINDOWS_PATHS:
#         if os.path.isfile(path):
#             pytesseract.pytesseract.tesseract_cmd = path
#             return
#     raise ValueError(
#         "Tesseract OCR not found. Install it to index images: "
#         "winget install UB-Mannheim.TesseractOCR (Windows) / apt install tesseract-ocr (Linux)"
#     )


def _clean_text(text: str) -> str:
    import re
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()
