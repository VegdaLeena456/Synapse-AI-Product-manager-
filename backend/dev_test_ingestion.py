#!/usr/bin/env python3
"""
dev_test_ingestion.py — Manual ingestion test script.
Runs the full pipeline synchronously WITHOUT Celery (for local development).

Usage:
    cd backend
    python dev_test_ingestion.py --type pdf --file /path/to/document.pdf
    python dev_test_ingestion.py --type url --url https://example.com
    python dev_test_ingestion.py --type youtube --url https://youtube.com/watch?v=xxx
    python dev_test_ingestion.py --type text --text "Hello world..."
"""
import asyncio
import argparse
import uuid
import sys
import os

# Add backend to path
sys.path.insert(0, os.path.dirname(__file__))

from dotenv import load_dotenv
load_dotenv()


async def test_extraction_only(args):
    """Test extraction + chunking without DB or embedding."""
    from app.services.extractors import extract_for_source_type
    from app.services.chunker import chunk_extraction_result
    from app.models.source import SourceType

    type_map = {
        "pdf": SourceType.PDF,
        "docx": SourceType.DOCX,
        "txt": SourceType.TEXT,
        "text": SourceType.TEXT,
        "url": SourceType.URL,
        "youtube": SourceType.YOUTUBE,
    }

    source_type = type_map.get(args.type)
    if not source_type:
        print(f"Unknown type: {args.type}")
        return

    content = None
    url = None

    if args.file:
        with open(args.file, "rb") as f:
            content = f.read()
        print(f"✓ Loaded {len(content):,} bytes from {args.file}")
    elif args.url:
        url = args.url
        print(f"✓ URL: {url}")
    elif args.text:
        content = args.text.encode()
        print(f"✓ Text: {len(content)} bytes")
    else:
        print("Provide --file, --url, or --text")
        return

    print(f"\n[1/3] Extracting ({args.type})...")
    extraction = extract_for_source_type(source_type, content=content, url=url)
    print(f"      Pages: {len(extraction.pages)}, Chars: {extraction.total_chars:,}")
    print(f"      Metadata: {extraction.metadata}")

    print(f"\n[2/3] Chunking...")
    chunks = chunk_extraction_result(extraction)
    print(f"      Chunks: {len(chunks)}")
    for i, c in enumerate(chunks[:3]):
        print(f"      Chunk {i}: {len(c.content)} chars, page={c.page_number}")
        print(f"        Preview: {c.content[:100]}...")

    if not args.skip_embed:
        print(f"\n[3/3] Embedding first 3 chunks (Gemini)...")
        from app.services.embedding_service import embed_texts
        sample_texts = [c.content for c in chunks[:3]]
        embeddings = await embed_texts(sample_texts)
        print(f"      Embedded {len(embeddings)} chunks")
        print(f"      Dimension: {len(embeddings[0])}")
    else:
        print("\n[3/3] Skipping embedding (--skip-embed)")

    print(f"\n✅ Extraction pipeline test complete!")
    print(f"   Total chunks that would be stored: {len(chunks)}")


def main():
    parser = argparse.ArgumentParser(description="Test Synapse AI ingestion pipeline")
    parser.add_argument("--type", required=True, choices=["pdf", "docx", "txt", "text", "url", "youtube"])
    parser.add_argument("--file", help="Path to local file")
    parser.add_argument("--url", help="URL to fetch")
    parser.add_argument("--text", help="Raw text content")
    parser.add_argument("--skip-embed", action="store_true", help="Skip embedding step (no API key needed)")
    args = parser.parse_args()

    asyncio.run(test_extraction_only(args))


if __name__ == "__main__":
    main()
