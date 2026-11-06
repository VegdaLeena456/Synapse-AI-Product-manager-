"""Import all models so Alembic can detect them via Base.metadata."""
from app.db.base import Base  # noqa: F401
from app.models.user import User  # noqa: F401
from app.models.project import Project  # noqa: F401
from app.models.source import Source  # noqa: F401
from app.models.chunk import Chunk  # noqa: F401
from app.models.chat_session import ChatSession  # noqa: F401
from app.models.message import Message  # noqa: F401
from app.models.mode import Mode  # noqa: F401

__all__ = ["Base", "User", "Project", "Source", "Chunk", "ChatSession", "Message", "Mode"]
