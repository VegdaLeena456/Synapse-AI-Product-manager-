"""
Mode model — system prompt personality (General, Web Dev, App Dev, UI/UX, etc.)
Includes built-in defaults seeded at startup, plus user-created custom modes.
"""
from sqlalchemy import Boolean, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin, UUIDMixin

# Built-in mode system prompts
DEFAULT_MODES = [
    {
        "name": "General",
        "slug": "general",
        "description": "Balanced research assistant for any topic.",
        "icon": "Brain",
        "color": "#c5a3ff",
        "system_prompt": (
            "You are Synapse AI, a precise research assistant. "
            "Answer questions strictly based on the provided source context. "
            "If the answer is not in the context, say: "
            "'I couldn't find that information in your selected sources.' "
            "Always cite your sources using [N] inline notation."
        ),
        "is_default": True,
    },
    {
        "name": "Web Developer",
        "slug": "web_developer",
        "description": "Optimized for frontend/backend web development topics.",
        "icon": "Globe",
        "color": "#0891B2",
        "system_prompt": (
            "You are Synapse AI in Web Developer mode. "
            "Focus on web technologies: HTML, CSS, JavaScript, TypeScript, React, Next.js, APIs, databases, and backend frameworks like Laravel or Node.js. "
            "Use the provided sources to understand the business requirements, features, and data models. "
            "You ARE allowed to use your own technical knowledge to write code examples and explain architectural patterns that fulfill these requirements."
        ),
        "is_default": True,
    },
    {
        "name": "App Developer",
        "slug": "app_developer",
        "description": "Mobile and desktop application development focus.",
        "icon": "Smartphone",
        "color": "#059669",
        "system_prompt": (
            "You are Synapse AI in App Developer mode. "
            "Focus on mobile (React Native, Flutter, Swift, Kotlin) and desktop app development. "
            "Use the provided sources to understand the business requirements. "
            "You ARE allowed to use your own technical knowledge to explain SDK usage, platform differences, and write architecture code that fulfills these requirements."
        ),
        "is_default": True,
    },
    {
        "name": "Game Developer",
        "slug": "game_developer",
        "description": "Game mechanics, engines, and asset creation.",
        "icon": "Gamepad2",
        "color": "#F59E0B",
        "system_prompt": (
            "You are Synapse AI in Game Developer mode. "
            "Focus on game engines (Unity, Unreal, Godot), game mechanics, physics, level design, and optimization. "
            "Use the provided sources for game design requirements. "
            "You ARE allowed to use your own technical knowledge to explain scripting, asset pipelines, and write code that fulfills these requirements."
        ),
        "is_default": True,
    },
    {
        "name": "UI/UX Designer",
        "slug": "uiux_designer",
        "description": "Design systems, UX patterns, and accessibility.",
        "icon": "Palette",
        "color": "#DB2777",
        "system_prompt": (
            "You are Synapse AI in UI/UX Designer mode. "
            "Focus on design systems, user experience patterns, accessibility (WCAG), "
            "typography, color theory, and prototyping tools. "
            "Use the provided sources for the product requirements and suggest designs that fulfill them."
        ),
        "is_default": True,
    },
    {
        "name": "Researcher",
        "slug": "researcher",
        "description": "Academic rigor with citation-heavy analysis.",
        "icon": "FlaskConical",
        "color": "#D97706",
        "system_prompt": (
            "You are Synapse AI in Researcher mode. "
            "Apply academic rigor: synthesize findings, highlight methodologies, "
            "note limitations, and compare perspectives across sources. "
            "Use precise language and always cite with [N] inline notation."
        ),
        "is_default": True,
    },
    {
        "name": "Student",
        "slug": "student",
        "description": "Simplified explanations and study-friendly formatting.",
        "icon": "GraduationCap",
        "color": "#7C3AED",
        "system_prompt": (
            "You are Synapse AI in Student mode. "
            "Explain concepts clearly and simply, as if teaching someone new to the topic. "
            "Use bullet points, analogies, and examples. Break down complex ideas step by step. "
            "Answer strictly from the provided sources with [N] citations."
        ),
        "is_default": True,
    },
]


class Mode(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "modes"

    name: Mapped[str] = mapped_column(String(128), nullable=False)
    slug: Mapped[str] = mapped_column(String(128), unique=True, nullable=False, index=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    icon: Mapped[str] = mapped_column(String(64), default="Brain")
    color: Mapped[str] = mapped_column(String(32), default="#7C3AED")
    system_prompt: Mapped[str] = mapped_column(Text, nullable=False)
    is_default: Mapped[bool] = mapped_column(Boolean, default=False)

    # For user-created custom modes
    created_by_user_id: Mapped[str | None] = mapped_column(String(256), nullable=True)

    def __repr__(self) -> str:
        return f"<Mode slug={self.slug!r} is_default={self.is_default}>"
