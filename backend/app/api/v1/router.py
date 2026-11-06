"""V1 API router — mounts all endpoint sub-routers."""
from fastapi import APIRouter

from app.api.v1.endpoints import projects, sources, modes, chat, studio, health, storage

router = APIRouter(prefix="/api/v1")

router.include_router(health.router)
router.include_router(projects.router)
router.include_router(sources.router)
router.include_router(modes.router)
router.include_router(chat.router)
router.include_router(studio.router)
router.include_router(storage.router)
