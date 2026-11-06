<<<<<<< HEAD
# Synapse-AI-Product-manager-
=======
# Synapse AI — Source-Grounded Research Assistant

A high-accuracy Product management alternative built with FastAPI + Next.js 15.

## Project Structure

```
synapse-ai/
├── backend/          ← FastAPI Python backend
│   ├── app/
│   │   ├── api/v1/endpoints/    ← CRUD endpoints
│   │   ├── core/                ← Config, auth, logging
│   │   ├── db/                  ← SQLAlchemy session + base
│   │   ├── models/              ← ORM models (pgvector)
│   │   ├── schemas/             ← Pydantic schemas
│   │   ├── services/            ← MinIO, RAG, embeddings
│   │   └── workers/             ← Celery tasks
│   ├── alembic/                 ← Database migrations
│   └── requirements.txt
└── frontend/         ← Next.js 15 frontend
    └── src/
        ├── app/
        │   ├── (dashboard)/     ← Protected dashboard routes
        │   │   ├── projects/    ← Project list page
        │   │   └── projects/[id]/ ← Research Hub (Phase 4)
        │   └── layout.tsx
        ├── components/
        │   ├── layout/          ← Sidebar + Header
        │   ├── projects/        ← ProjectCard + modals
        │   └── providers/       ← ThemeProvider
        ├── lib/                 ← utils, api client
        └── types/               ← TypeScript interfaces
```

## Quick Start

### Backend

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate          # Windows
pip install -r requirements.txt
cp .env.example .env            # Fill in your API keys

# Run migrations (requires PostgreSQL running)
alembic upgrade head

# Start API server
uvicorn app.main:app --reload --port 8000
```

### Frontend

```bash
cd frontend
npm install
npm run dev                     # http://localhost:3000
```

### Services (Docker)

```bash
# PostgreSQL with pgvector
docker run -d --name synapse-postgres \
  -e POSTGRES_DB=synapse_ai \
  -e POSTGRES_PASSWORD=postgres \
  -p 5432:5432 \
  pgvector/pgvector:pg16

# Redis
docker run -d --name synapse-redis -p 6379:6379 redis:7-alpine

# MinIO
docker run -d --name synapse-minio \
  -e MINIO_ROOT_USER=minioadmin \
  -e MINIO_ROOT_PASSWORD=minioadmin \
  -p 9000:9000 -p 9001:9001 \
  minio/minio server /data --console-address ":9001"
```

>>>>>>> a958830 (first commit)
