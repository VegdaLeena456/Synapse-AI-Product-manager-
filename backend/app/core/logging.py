"""Structured logging configuration."""
import logging
import sys

import structlog

from app.core.config import settings


class _SafeStream:
    """
    Never let an encoding error inside a log record break a request.

    On Windows, redirected stdout/stderr default to the ANSI code page
    (cp1252). Logging a chunk or answer that contains "→", "—", "•", CJK, etc.
    raised ``UnicodeEncodeError`` inside the RAG stream, which surfaced in the
    chat UI as "An error occurred: 'charmap' codec can't encode character …".
    """

    def __init__(self, stream):
        self._stream = stream

    def write(self, data: str):
        try:
            return self._stream.write(data)
        except (UnicodeEncodeError, UnicodeDecodeError):
            encoding = getattr(self._stream, "encoding", None) or "ascii"
            safe = str(data).encode(encoding, "replace").decode(encoding, "replace")
            return self._stream.write(safe)

    def flush(self) -> None:
        try:
            self._stream.flush()
        except Exception:
            pass

    def __getattr__(self, item):
        return getattr(self._stream, item)


def _ensure_utf8_streams() -> None:
    """Reconfigure stdout/stderr to UTF-8 with replacement instead of crashing."""
    for name in ("stdout", "stderr"):
        stream = getattr(sys, name, None)
        reconfigure = getattr(stream, "reconfigure", None)
        if reconfigure is None:
            continue
        try:
            reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass


def configure_logging() -> None:
    """Configure structlog for structured JSON logging."""
    log_level = logging.DEBUG if settings.DEBUG else logging.INFO

    _ensure_utf8_streams()

    structlog.configure(
        processors=[
            structlog.contextvars.merge_contextvars,
            structlog.processors.add_log_level,
            structlog.processors.TimeStamper(fmt="iso"),
            structlog.dev.ConsoleRenderer() if settings.DEBUG else structlog.processors.JSONRenderer(),
        ],
        wrapper_class=structlog.make_filtering_bound_logger(log_level),
        context_class=dict,
        logger_factory=structlog.PrintLoggerFactory(_SafeStream(sys.stdout)),
    )


# Apply UTF-8 streams on import too: Celery workers and scripts that only import
# ``logger`` never call configure_logging(), yet they also log extracted content.
_ensure_utf8_streams()

logger = structlog.get_logger("synapse_ai")
