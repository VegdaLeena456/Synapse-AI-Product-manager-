"""
Application configuration — loaded from environment variables / .env file.
"""
from functools import lru_cache
from typing import List

from pydantic import AnyHttpUrl, field_validator
# pyrefly: ignore[missing-import]
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # ── App ───────────────────────────────────────────────────────────────────
    APP_NAME: str = "Synapse AI"
    APP_VERSION: str = "0.1.0"
    DEBUG: bool = False
    API_PREFIX: str = "/api/v1"
    CORS_ORIGINS: List[str] = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:3001",
        "http://127.0.0.1:3001",
        "http://127.0.0.1:8000",
        "http://localhost:8001",
    ]

    # ── Database ──────────────────────────────────────────────────────────────
    DATABASE_URL: str = "postgresql+asyncpg://postgres:postgres@localhost:5432/synapse_ai"

    @field_validator("DATABASE_URL", mode="before")
    @classmethod
    def assemble_db_connection(cls, v: str) -> str:
        if not v:
            return v
        import re
        from urllib.parse import quote_plus, unquote
        # Fix accidental brackets around passwords, e.g. postgres:[password]@...
        match = re.match(r"^(postgresql(?:\+asyncpg)?://)([^:]+):(\[?)(.*?)(\]?)(@.*)$", v)
        if match:
            proto, user, _, raw_pwd, _, rest = match.groups()
            encoded_pwd = quote_plus(unquote(raw_pwd))
            v = f"{proto}{user}:{encoded_pwd}{rest}"
        if v.startswith("postgresql://"):
            v = "postgresql+asyncpg://" + v[len("postgresql://"):]
        return v

    # ── Auth (Clerk) ──────────────────────────────────────────────────────────
    CLERK_SECRET_KEY: str = ""
    CLERK_PUBLISHABLE_KEY: str = ""
    CLERK_JWKS_URL: str = ""

    # ── Object Storage (MinIO) ────────────────────────────────────────────────
    MINIO_ENDPOINT: str = "localhost:9000"
    MINIO_ACCESS_KEY: str = "minioadmin"
    MINIO_SECRET_KEY: str = "minioadmin"
    MINIO_BUCKET_NAME: str = "synapse-sources"
    MINIO_SECURE: bool = False

    # ── Task Queue ────────────────────────────────────────────────────────────
    REDIS_URL: str = "redis://localhost:6379/0"
    CELERY_BROKER_URL: str = "redis://localhost:6379/0"
    CELERY_RESULT_BACKEND: str = "redis://localhost:6379/0"

    # ── AI Providers ──────────────────────────────────────────────────────────
    DEEPSEEK_API_KEY: str = ""
    DEEPSEEK_BASE_URL: str = "https://api.deepseek.com"
    DEEPSEEK_MODEL: str = "deepseek-chat"
    DEEPSEEK_TIMEOUT: float = 60.0

    # OpenRouter (OpenAI-compatible aggregator; free + paid models)
    OPENROUTER_API_KEY: str = ""
    OPENROUTER_BASE_URL: str = "https://openrouter.ai/api/v1"
    # Ordered fallback list for chat. Each model is tried in order; the last
    # entry (`openrouter/free`) is the auto-routing catch-all.
    OPENROUTER_MODELS: List[str] = [
        "meta/muse-ember-1.1:free",
        "nvidia/nemotron-3.5-super-vl:free",
        "nvidia/nemotron-3.5-lightning:free",
        "nvidia/nemotron-3-ultra-550b-a55b:free",
        "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
        "google/gemma-4-26b-a4b-it:free",
        "google/gemma-4-31b-it:free",
        "openrouter/free",
    ]
    # Ordered fallback list for image OCR (vision-capable models only).
    OPENROUTER_VISION_MODELS: List[str] = [
        "nvidia/nemotron-3.5-super-vl:free",
        "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
        "google/gemma-4-26b-a4b-it:free",
        "google/gemma-4-31b-it:free",
        "openrouter/free",
    ]
    # Legacy single-model overrides (used only if the lists above are empty).
    OPENROUTER_MODEL: str = ""
    OPENROUTER_VISION_MODEL: str = ""
    OPENROUTER_TIMEOUT: float = 60.0
    # Optional attribution headers shown on OpenRouter dashboards.
    OPENROUTER_SITE_URL: str = ""
    OPENROUTER_APP_NAME: str = "Synapse AI"

    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-2.5-flash"
    GEMINI_EMBEDDING_MODEL: str = "models/text-embedding-004"
    # Gemini embedding quota is measured in *texts*, not requests. The free
    # tier allows ~100 texts/minute, so a 25-chunk page counts as 25 units.
    # Pacing below this rate avoids ResourceExhausted during bulk ingestion.
    GEMINI_EMBEDDING_TEXTS_PER_MINUTE: int = 90
    GEMINI_TIMEOUT: float = 45.0
    EMBEDDING_DIMENSION: int = 768

    # ── Chat Model (Ollama) ──────────────────────────────────────────────────
    OLLAMA_BASE_URL: str = "https://juncture-prelaunch-gigabyte.ngrok-free.dev/v1"
    OLLAMA_MODEL: str = "hf.co/unsloth/Qwen3-8B-GGUF:UD-Q4_K_XL"
    OLLAMA_TIMEOUT: float = 300.0
    # Disable hidden chain-of-thought. Reasoning tokens are not shown to the
    # user but still count against max_tokens, which made trivial questions
    # hang and RAG answers come back empty. Honoured only by Ollama's native
    # /api/chat endpoint (the OpenAI-compatible /v1 route ignores it).
    OLLAMA_THINK: bool = False

    # ── Vision Model (LM Studio) ─────────────────────────────────────────────
    # VISION_BASE_URL: str = "http://127.0.0.1:1235/v1"
    # VISION_MODEL: str = "qwen2.5-vl-3b-instruct"

    # ── Vision Model (Kaggle) ─────────────────────────────────────────────
    VISION_BASE_URL: str = "https://juncture-prelaunch-gigabyte.ngrok-free.dev/v1"
    VISION_MODEL: str = "hf.co/unsloth/Qwen3-8B-GGUF:UD-Q4_K_XL"

    FIGMA_ACCESS_TOKEN: str = "" 

    # ── RAG retrieval ─────────────────────────────────────────────────────────
    # How many reranked chunks are handed to the LLM.
    RAG_TOP_N: int = 12
    # How many fused candidates the reranker may consider. Must stay deep enough
    # that semantic-only matches (no keyword overlap) survive to the reranker.
    RAG_CANDIDATE_POOL: int = 30
    # Add chunk_index ± N around every winning chunk so lists split across a
    # chunk boundary are passed to the LLM complete.
    RAG_NEIGHBOR_RADIUS: int = 1
    # Total characters of source context injected into the prompt.
    RAG_MAX_CONTEXT_CHARS: int = 28_000
    # Maximum characters taken from a single chunk.
    RAG_MAX_EXCERPT_CHARS: int = 5_000
    # Context window requested from Ollama (llama3.2 defaults to a small
    # window and silently truncates long RAG prompts). This budget covers the
    # prompt *and* the answer, so it must be comfortably larger than
    # RAG_MAX_CONTEXT_CHARS / 4 tokens + LLM_MAX_TOKENS.
    OLLAMA_NUM_CTX: int = 16384

    # Maximum tokens returned by LLM completion/streaming (raised to 8192 for rich code output)
    LLM_MAX_TOKENS: int = 8192
    # Output budget for chat answers. Answers are prose, not code dumps; a lower
    # cap keeps prompt (≈8k) + answer inside OLLAMA_NUM_CTX and stops a runaway
    # generation from occupying the context window.
    LLM_CHAT_MAX_TOKENS: int = 2048
    # Hard wall-clock limit for a single provider stream (covers first byte and
    # every subsequent chunk). Prevents a stalled/looping provider from holding
    # a chat request open for minutes.
    LLM_STREAM_DEADLINE: float = 180.0


    # ── Fallback behaviour ────────────────────────────────────────────────────
    # Order in which providers are tried. Override with JSON in .env, e.g.
    #   LLM_PROVIDER_ORDER=["ollama","gemini","deepseek"]
    LLM_PROVIDER_ORDER: List[str] = ["deepseek", "openrouter", "gemini", "ollama"]
    # How long a provider that failed with a permanent error (401/402/429,
    # invalid key, missing model) is skipped before being retried (seconds).
    LLM_PROVIDER_COOLDOWN: int = 300
    # SSE keep-alive comment interval while waiting for the first LLM token.
    LLM_HEARTBEAT_INTERVAL: float = 10.0


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
