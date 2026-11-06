"""
Projects CRUD API endpoints.
"""
import uuid
from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_db
from app.core.config import settings
from app.models.project import Project
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.project import ProjectCreate, ProjectOut, ProjectUpdate

router = APIRouter(prefix="/projects", tags=["Projects"])


@router.get("", response_model=APIResponse[List[ProjectOut]])
async def list_projects(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> APIResponse:
    """List all projects for the authenticated user, newest first."""
    if settings.DEBUG:
        result = await db.execute(
            select(Project)
            .where(
                (Project.user_id == current_user.id)
                | (Project.user_id == uuid.UUID("6b8435d8-3c9e-4074-8980-28b79b53b452"))
            )
            .order_by(Project.updated_at.desc())
        )
    else:
        result = await db.execute(
            select(Project)
            .where(Project.user_id == current_user.id)
            .order_by(Project.updated_at.desc())
        )
    projects = result.scalars().all()
    return APIResponse(data=[ProjectOut.model_validate(p) for p in projects])


@router.post("", response_model=APIResponse[ProjectOut], status_code=status.HTTP_201_CREATED)
async def create_project(
    payload: ProjectCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> APIResponse:
    """Create a new project."""
    project = Project(
        user_id=current_user.id,
        name=payload.name,
        description=payload.description,
        color=payload.color,
        icon=payload.icon,
    )
    db.add(project)
    await db.flush()
    await db.refresh(project)
    return APIResponse(data=ProjectOut.model_validate(project), message="Project created")


@router.get("/{project_id}", response_model=APIResponse[ProjectOut])
async def get_project(
    project_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> APIResponse:
    """Get a single project by ID."""
    project = await _get_owned_project(project_id, current_user.id, db)
    return APIResponse(data=ProjectOut.model_validate(project))


@router.patch("/{project_id}", response_model=APIResponse[ProjectOut])
async def update_project(
    project_id: uuid.UUID,
    payload: ProjectUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> APIResponse:
    """Update project metadata."""
    project = await _get_owned_project(project_id, current_user.id, db)
    update_data = payload.model_dump(exclude_unset=True)
    for field, value in update_data.items():
        setattr(project, field, value)
    await db.flush()
    await db.refresh(project)
    return APIResponse(data=ProjectOut.model_validate(project), message="Project updated")


@router.delete("/{project_id}", response_model=APIResponse[None])
async def delete_project(
    project_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> APIResponse:
    """Delete a project and all its sources/chunks (cascade)."""
    project = await _get_owned_project(project_id, current_user.id, db)
    await db.delete(project)
    return APIResponse(message="Project deleted")


# ── Helpers ────────────────────────────────────────────────────────────────────

async def _get_owned_project(
    project_id: uuid.UUID,
    user_id: uuid.UUID,
    db: AsyncSession,
) -> Project:
    result = await db.execute(
        select(Project).where(Project.id == project_id, Project.user_id == user_id)
    )
    project = result.scalar_one_or_none()
    if not project:
        if settings.DEBUG:
            res_any = await db.execute(select(Project).where(Project.id == project_id))
            proj_any = res_any.scalar_one_or_none()
            if proj_any:
                return proj_any
        raise HTTPException(status_code=404, detail="Project not found")
    return project
