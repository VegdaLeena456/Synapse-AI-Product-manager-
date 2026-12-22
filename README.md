# Synapse AI — Source-Grounded Research Assistant

A source-grounded research and product-management assistant built with **FastAPI** (Python) and **Next.js 16** (TypeScript). Upload documents, images, URLs, YouTube videos, or Figma designs, then chat with an AI that answers strictly from your sources with inline citations.

## Features

- **Multi-source ingestion** — PDF, DOCX, plain text, PPT/PPTX, XLSX/XLS, CSV/TSV, HTML, RTF, ODT, EPUB, EML, JSON, Markdown, images (OCR), web URLs, YouTube transcripts, and Figma designs.
- **Hybrid RAG pipeline** — query rewrite → Gemini embeddings → dense + sparse retrieval + RRF fusion → reranking → neighbor expansion → cited answer.
- **Streaming chat (SSE)** — token streaming with inline `[N]` citations, session history, and source selection.
- **Multiple AI providers with automatic fallback** — Ollama, DeepSeek, OpenRouter, and Gemini (`LLM_PROVIDER_ORDER`), with timeouts, cooldowns for permanently failing providers, and a `/health/llm` diagnostics endpoint.
- **Vision / OCR extraction** — Gemini Vision as primary provider with DeepSeek and OpenRouter fallbacks for images; Figma image nodes OCR'd via the configured Ollama vision model.
- **Modes** — built-in personas (General, Web Developer, App Developer, Game Developer, UI/UX Designer, and more) plus custom user modes.
- **Studio** — generate study materials from selected sources.
- **Auth & storage** — Clerk JWT authentication, MinIO object storage, PostgreSQL + pgvector, Celery + Redis background ingestion.
- **Modern frontend** — Next.js App Router, React 19, Tailwind CSS v4, dark/light theme, markdown rendering.

## Tech Stack

| Layer | Technology |
|-------|------------|
| Backend | FastAPI, Uvicorn, SQLAlchemy (async), Alembic, Pydantic v2 |
| Database | PostgreSQL 16 + pgvector |
| Queue | Celery + Redis |
| Object storage | MinIO |
| Embeddings | Gemini (`GEMINI_EMBEDDING_MODEL`) |
| LLM providers | Ollama, DeepSeek, OpenRouter, Gemini |
| Auth | Clerk |
| Parsing | `unstructured`, pdfplumber, python-docx, youtube-transcript-api, Pillow, pytesseract |
| Frontend | Next.js 16, React 19, TypeScript, Tailwind CSS v4, Clerk, react-markdown |

## Project Structure

```
synapse-ai/
├── backend/
│   ├── app/
│   │   ├── api/
│   │   │   ├── deps.py                 ← Auth + DB dependencies
│   │   │   └── v1/
│   │   │       ├── router.py           ← /api/v1 router
│   │   │       └── endpoints/          ← projects, sources, modes, chat, studio, health, storage
│   │   ├── core/                       ← config.py, logging.py, security.py
│   │   ├── db/                         ← async engine/session + declarative base
│   │   ├── models/                     ← users, projects, sources, chunks, modes, chat, messages
│   │   ├── schemas/                    ← Pydantic request/response schemas
│   │   ├── services/
│   │   │   ├── extractors/             ← pdf, docx, text, unstructured, url, youtube, figma
│   │   │   ├── chunker.py
│   │   │   ├── context_builder.py
│   │   │   ├── embedding_service.py
│   │   │   ├── ingestion_service.py
│   │   │   ├── llm_service.py          ← provider fallback, streaming, health probe
│   │   │   ├── rag_service.py          ← RAG orchestrator + SSE
│   │   │   ├── retrieval_service.py    ← hybrid retrieval + reranking
│   │   │   ├── storage_service.py      ← MinIO
│   │   │   └── studio_service.py
│   │   ├── utils/                      ← figma_parser.py
│   │   ├── workers/                    ← Celery app + ingestion tasks
│   │   └── main.py
│   ├── alembic/                        ← database migrations
│   ├── .env.example
│   └── requirements.txt
├── frontend/
│   └── src/
│       ├── app/
│       │   ├── (dashboard)/
│       │   │   ├── projects/           ← project list and detail (Research Hub)
│       │   │   └── knowledge/          ← knowledge base
│       │   ├── sign-in/ , sign-up/     ← Clerk auth pages
│       │   └── layout.tsx , page.tsx
│       ├── components/
│       │   ├── layout/                 ← AppShell, Sidebar, Header, mode selector
│       │   ├── projects/               ← project card, create modal
│       │   ├── research/               ← sources panel, add source, chat, studio
│       │   └── providers/              ← theme + Clerk token sync
│       ├── lib/                        ← api client, mode/session stores, utils
│       ├── types/
│       └── middleware.ts
├── docker-compose.yml                  ← PostgreSQL+pgvector, Redis, MinIO, Adminer
└── README.md
```

## Prerequisites

- Python 3.12+
- Node.js 20+ and npm
- Docker (for PostgreSQL + pgvector, Redis, MinIO) — or compatible services installed locally
- Tesseract OCR binary (optional; needed for local OCR fallback):
  - Windows: `winget install UB-Mannheim.TesseractOCR`
  - Linux: `sudo apt install tesseract-ocr`
- API keys: Clerk, Gemini, and optionally DeepSeek/OpenRouter; an Ollama server for local/fallback chat and vision.

## Quick Start

### 1. Start infrastructure

```bash
docker compose up -d
```

This starts PostgreSQL (with pgvector) on `5432`, Redis on `6379`, MinIO on `9000` (console `9001`), and Adminer on `8088`.

### 2. Backend

```bash
cd backend
python -m venv venv
venv\Scripts\activate            # Windows (Linux/macOS: source venv/bin/activate)
pip install -r requirements.txt

cp .env.example .env             # then fill in API keys and provider settings
alembic upgrade head             # create/update database schema
python -m uvicorn app.main:app --reload --port 8000
```

API: `http://localhost:8000` — Swagger docs at `/docs`, health check at `/health`.

### 3. Celery worker (background ingestion)

Run in a separate terminal from `backend/` with the same virtualenv active:

```bash
celery -A app.workers.celery_app.celery_app worker -Q ingestion -l info
```

### 4. Frontend

```bash
cd frontend
npm install
npm run dev                      # http://localhost:3000
```

Create `frontend/.env.local` with your Clerk keys (e.g. `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`) and point the API client at `http://localhost:8000`.

## Environment Variables (backend)

Key settings in `backend/.env` (see `.env.example` for the full list):

| Variable | Description |
|----------|-------------|
| `DATABASE_URL` | PostgreSQL async URL (`postgresql+asyncpg://...`) |
| `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY`, `CLERK_JWKS_URL` | Clerk authentication |
| `MINIO_*` | Object storage connection and bucket |
| `REDIS_URL`, `CELERY_BROKER_URL`, `CELERY_RESULT_BACKEND` | Celery/Redis |
| `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_EMBEDDING_MODEL` | Gemini chat/vision + embeddings |
| `DEEPSEEK_API_KEY`, `DEEPSEEK_BASE_URL`, `DEEPSEEK_MODEL`, `DEEPSEEK_TIMEOUT` | DeepSeek (OpenAI-compatible) |
| `OPENROUTER_API_KEY`, `OPENROUTER_BASE_URL`, `OPENROUTER_MODELS`, `OPENROUTER_TIMEOUT` | OpenRouter (OpenAI-compatible; ordered chat model fallback list, always ending with `openrouter/free`) |
| `OPENROUTER_VISION_MODELS` | Ordered vision-capable OpenRouter models for image OCR (ends with `openrouter/free`) |
| `OPENROUTER_SITE_URL`, `OPENROUTER_APP_NAME` | Optional OpenRouter attribution headers |
| `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, `OLLAMA_TIMEOUT`, `OLLAMA_NUM_CTX`, `OLLAMA_THINK` | Ollama chat |
| `LLM_PROVIDER_ORDER` | Provider failover order, e.g. `["deepseek","openrouter","gemini","ollama"]` |
| `LLM_PROVIDER_COOLDOWN` | Seconds to skip a provider after a permanent failure (default `300`) |
| `LLM_STREAM_DEADLINE`, `LLM_CHAT_MAX_TOKENS`, `LLM_HEARTBEAT_INTERVAL` | Streaming limits |
| `RAG_TOP_N`, `RAG_CANDIDATE_POOL`, `RAG_NEIGHBOR_RADIUS`, `RAG_MAX_CONTEXT_CHARS`, `RAG_MAX_EXCERPT_CHARS` | Retrieval tuning |
| `FIGMA_ACCESS_TOKEN` | Figma API token for Figma sources |
| `VISION_BASE_URL`, `VISION_MODEL` | Vision model used for Figma image-node OCR |

> **Important:** `.env` values override defaults in `app/core/config.py`. The backend reads `.env` only at startup, so **restart the server after editing `.env`**.

## AI Providers & Fallbacks

- **Chat streaming:** `stream_completion` tries providers in `LLM_PROVIDER_ORDER` order (default `deepseek → openrouter → gemini → ollama`). A provider returning a permanent error (401/402/403/429, invalid key, missing model) is put on cooldown for `LLM_PROVIDER_COOLDOWN` seconds. If all fail, `LLMUnavailableError` is surfaced as an SSE error with a per-provider summary.
- **OpenRouter:** OpenAI-compatible aggregator with an ordered model fallback list. `OPENROUTER_MODELS` (JSON list) is tried model-by-model until one returns content; rate-limited/unavailable/empty responses automatically advance to the next model, and `openrouter/free` is always tried last as the auto-routing catch-all. `OPENROUTER_VISION_MODELS` does the same for image OCR using vision-capable models only.
  - Default chat order: `meta/muse-ember-1.1:free` → `nvidia/nemotron-3.5-super-vl:free` → `nvidia/nemotron-3.5-lightning:free` → `nvidia/nemotron-3-ultra-550b-a55b:free` → `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free` → `google/gemma-4-26b-a4b-it:free` → `google/gemma-4-31b-it:free` → `openrouter/free`.
  - Default vision order: `nvidia/nemotron-3.5-super-vl:free` → `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free` → `google/gemma-4-26b-a4b-it:free` → `google/gemma-4-31b-it:free` → `openrouter/free`.
  - Chat messages include a badge showing the provider and model that actually answered, e.g. `openrouter - nvidia/nemotron-3.5-super-vl:free`. When the request falls through to `openrouter/free`, the concrete model OpenRouter routed it to is captured from the response and shown instead of the literal `openrouter/free`.
- **Image OCR (`extract_image`):** tries **Gemini Vision** first, then **DeepSeek**, then **OpenRouter** (iterating `OPENROUTER_VISION_MODELS`). If all fail, the error lists every provider failure.
- **Figma image nodes:** screenshots are OCR'd through the configured `VISION_BASE_URL` / `VISION_MODEL` Ollama endpoint.
- **Diagnostics:** `GET /api/v1/health/llm` reports each provider's configuration, reachability, available models, and cooldown state without spending tokens.

### Ollama model troubleshooting

If logs show `Ollama HTTP 404: model '<name>' not found`:

1. List the models actually available on your Ollama server: `GET <OLLAMA_BASE_URL without /v1>/api/tags` (or `ollama list` locally).
2. Make sure `OLLAMA_MODEL` in `backend/.env` matches one of those **exactly** (including the tag, e.g. `hf.co/unsloth/Qwen3-8B-GGUF:UD-Q4_K_XL`).
3. If no local model is desired, remove/ignore it and ensure another provider (DeepSeek/Gemini) is configured and funded.
4. Restart the backend after changing `.env` — `LLM_PROVIDER_ORDER` and model settings are loaded at process start.

## Figma MCP Plugin (zero rate-limit extraction)

Figma sources can be read through the **figma-mcp-rs** plugin bridge instead of the rate-limited REST API. The bridge runs locally over WebSocket and gives unlimited reads/writes plus screenshots. The extractor (`app/services/extractors/figma_extractor.py`) automatically tries the bridge first, then falls back to the REST API when `FIGMA_ACCESS_TOKEN` is set. The full bundled server documentation is in [`backend/package/README.md`](backend/package/README.md).

### 1. Start the MCP server

Requires Node.js/npm (uses `npx`). From any directory:

```bash
npx -y figma-mcp-rs
```

On first start the server writes its plugin files to `~/.figma-mcp-rs/plugin/` (Windows: `%USERPROFILE%\.figma-mcp-rs\plugin\`) and listens on `ws://127.0.0.1:1998`. Keep this process running.

> If a native binary exists at `~/.figma-mcp-rs/figma-mcp-rs.exe`, the backend uses it automatically; otherwise it launches `npx -y figma-mcp-rs` itself.

### 2. Import and run the plugin in Figma Desktop

1. Open **Figma Desktop** and open the file you want to ingest.
2. Go to **Plugins → Development → Import plugin from manifest…**
3. Select `~/.figma-mcp-rs/plugin/manifest.json`.
4. Run the imported **Figma MCP RS** plugin and keep its window open. It connects to the server at `ws://127.0.0.1:1998`.

### 3. Ingest a Figma source

Add a Figma URL (or file key/node ID) through the Sources panel. The backend calls `get_status` on the MCP server; when `pluginConnected` is true it extracts the design tree and snapshots directly from the open Figma file — no REST API calls and no rate limits.

If extraction reports `plugin not connected`, make sure the server process and the Figma plugin are both running, then retry. Without the bridge, set `FIGMA_ACCESS_TOKEN` in `backend/.env` to use the REST API (subject to Figma plan limits).

## Supported Source Types

| Type | How it is processed |
|------|---------------------|
| PDF | pdfplumber text extraction |
| DOCX | python-docx extraction |
| Text / Markdown | Direct text extraction |
| Images (PNG/JPG/WEBP/GIF/BMP/TIFF) | Vision OCR (Gemini → DeepSeek → OpenRouter fallback) |
| Other documents (PPT/PPTX, XLSX/XLS, CSV/TSV, HTML, RTF, ODT, EPUB, EML, JSON) | `unstructured` partitioner |
| URL | Web page fetch + text extraction |
| YouTube | Transcript extraction |
| Figma | Figma API design tree + image node OCR |

## API Overview (`/api/v1`)

- **Projects:** `GET/POST /projects`, `GET/PATCH/DELETE /projects/{project_id}`
- **Sources:** `GET/POST /projects/{project_id}/sources` (file upload, text, URL, YouTube), `POST /projects/{project_id}/sources/figma`, `GET/DELETE /projects/{project_id}/sources/{source_id}`, `POST .../reprocess`, `GET .../content`, `GET .../file`
- **Modes:** `GET /modes`
- **Chat:** `POST /chat/stream` (SSE), `GET /chat/sessions`, `GET /chat/sessions/{session_id}`, `DELETE /chat/sessions/{session_id}`
- **Studio:** `POST /projects/{project_id}/studio`
- **Health:** `GET /health/llm`
- **Storage:** `GET /storage/{object_key}`

All API responses use the `APIResponse` envelope (`{"data": ...}`).

## Development Notes

- Database migrations live in `backend/alembic/versions/`; run `alembic upgrade head` after pulling schema changes.
- Uploaded files are stored under `backend/uploads/` when using local storage fallback, and in MinIO when available.
- The backend seeds built-in modes at startup (`_seed_modes`).
- CORS allows localhost origins; update `CORS_ORIGINS` for other hosts.
- Frontend lint: `npm run lint`; build: `npm run build`.

## License

See [LICENSE](LICENSE).
