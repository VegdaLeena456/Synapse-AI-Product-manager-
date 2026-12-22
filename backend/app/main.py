"""
FastAPI application entry point.
"""
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1.router import router as v1_router
from app.core.config import settings
from app.core.logging import configure_logging, logger
from app.db.session import engine
from app.services.storage_service import StorageService


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Startup and shutdown events."""
    configure_logging()
    logger.info("Starting Synapse AI backend", version=settings.APP_VERSION)

    # Ensure MinIO bucket exists
    import asyncio
    try:
        storage = StorageService()
        await asyncio.wait_for(storage.ensure_bucket(), timeout=1.0)
        logger.info("MinIO bucket ready", bucket=settings.MINIO_BUCKET_NAME)
    except Exception as e:
        logger.warning("MinIO not available (dev mode?)", error=str(e))

    # Seed default modes if not present
    await _seed_modes()

    yield

    # Shutdown
    await engine.dispose()
    logger.info("Synapse AI backend stopped")


async def _seed_modes() -> None:
    """Insert built-in modes on first run."""
    from sqlalchemy import select
    from app.db.session import AsyncSessionLocal
    from app.models.mode import Mode, DEFAULT_MODES

    async with AsyncSessionLocal() as db:
        result = await db.execute(select(Mode).where(Mode.is_default == True).limit(1))
        if result.scalar_one_or_none():
            return  # Already seeded

        for mode_data in DEFAULT_MODES:
            db.add(Mode(**mode_data))
        await db.commit()
        logger.info("Default modes seeded", count=len(DEFAULT_MODES))


def create_app() -> FastAPI:
    app = FastAPI(
        title=settings.APP_NAME,
        version=settings.APP_VERSION,
        docs_url="/docs" if settings.DEBUG else None,
        redoc_url="/redoc" if settings.DEBUG else None,
        lifespan=lifespan,
    )

    # CORS — localhost regex is for development only; production uses CORS_ORIGINS.
    cors_kwargs = {
        "allow_origins": settings.CORS_ORIGINS,
        "allow_credentials": True,
        "allow_methods": ["*"],
        "allow_headers": ["*"],
    }
    if settings.DEBUG:
        cors_kwargs["allow_origin_regex"] = r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$"
    app.add_middleware(CORSMiddleware, **cors_kwargs)

    # Security Headers
    @app.middleware("http")
    async def add_security_headers(request, call_next):
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["X-XSS-Protection"] = "1; mode=block"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        return response

    # Routers
    app.include_router(v1_router)

    @app.get("/")
    async def root():
        return {
            "app": settings.APP_NAME,
            "version": settings.APP_VERSION,
            "status": "online",
            "docs": "/docs" if settings.DEBUG else None,
            "api": settings.API_PREFIX,
        }

    @app.get("/health")
    async def health_check():
        return {"status": "ok", "version": settings.APP_VERSION}

    return app


app = create_app()
