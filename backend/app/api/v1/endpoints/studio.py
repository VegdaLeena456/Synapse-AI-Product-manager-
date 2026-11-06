"""Studio API endpoint — generate study materials from sources."""
import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_db
from app.api.v1.endpoints.projects import _get_owned_project
from app.models.user import User
from app.schemas.common import APIResponse
from app.schemas.studio import StudioRequest, StudioResult
from app.services.studio_service import generate_studio_artifact

router = APIRouter(prefix="/projects/{project_id}/studio", tags=["Studio"])


@router.post("", response_model=APIResponse[StudioResult])
async def generate_artifact(
    project_id: uuid.UUID,
    request_body: StudioRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> APIResponse:
    """Generate a studio artifact (study guide, quiz, etc.) from selected sources."""
    await _get_owned_project(project_id, current_user.id, db)
    try:
        result = await generate_studio_artifact(
            request=request_body,
            project_id=project_id,
            user_id=current_user.id,
            db=db,
        )
        return APIResponse(data=result)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Studio generation failed: {str(e)}")

