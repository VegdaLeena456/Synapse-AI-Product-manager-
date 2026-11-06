"""
SQLAlchemy async session factory.

Two engines are exposed:

* ``engine`` / ``AsyncSessionLocal`` — used by the FastAPI app. Connections are
  pooled and reused, so every request does not pay for a fresh TCP/TLS
  handshake to the database (this matters a lot with hosted Postgres such as
  Supabase).
* ``worker_engine`` / ``WorkerSessionLocal`` — used by Celery tasks. Celery
  runs each task in its own event loop (``asyncio.run``), and pooled asyncpg
  connections are bound to the loop that created them. ``NullPool`` avoids
  "Event loop is closed" errors across tasks.
"""
from typing import AsyncGenerator

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.core.config import settings

# ── FastAPI (pooled) ──────────────────────────────────────────────────────────
engine = create_async_engine(
    settings.DATABASE_URL,
    echo=settings.DEBUG,
    pool_pre_ping=True,
    pool_size=5,
    max_overflow=5,
    pool_timeout=30,
    pool_recycle=1800,  # recycle before hosted Postgres idle timeouts
)

AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autocommit=False,
    autoflush=False,
)

# ── Celery workers (per-use connections) ─────────────────────────────────────
worker_engine = create_async_engine(
    settings.DATABASE_URL,
    echo=settings.DEBUG,
    pool_pre_ping=True,
    poolclass=NullPool,
)

WorkerSessionLocal = async_sessionmaker(
    bind=worker_engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autocommit=False,
    autoflush=False,
)


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """FastAPI dependency that provides a database session."""
    async with AsyncSessionLocal() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
        finally:
            await session.close()
