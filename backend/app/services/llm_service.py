"""
LLM client with automatic provider fallback.

Reliability guarantees:
  * Every provider call has a real timeout that also covers *streaming* chunks,
    so a stalled upstream can never hang the request (or the event loop) forever.
  * Gemini's synchronous SDK is run in a worker thread and bridged to async
    without blocking the event loop.
  * A provider that fails with a permanent error (401/402/403/429, invalid key,
    missing model, exhausted balance) is put on cooldown and skipped for
    LLM_PROVIDER_COOLDOWN seconds instead of being retried on every message.
  * If every provider fails, LLMUnavailableError is raised with a per-provider
    summary. The caller turns that into a proper SSE `error` event — errors are
    never injected into the assistant's message text.
"""
from __future__ import annotations

import asyncio
import contextlib
import json
import re
import time
from dataclasses import dataclass
from typing import Any, AsyncGenerator, Callable, Optional
import httpx 
import contextvars

from openai import AsyncOpenAI

from app.core.config import settings
from app.core.logging import logger


# ── Current Provider ───────────────────────────────────────────────────────────────────
current_provider = contextvars.ContextVar("current_provider", default=None)
current_model = contextvars.ContextVar("current_model", default=None)


def _dedupe_models(models: list[str], fallback: str = "openrouter/free") -> list[str]:
    ordered: list[str] = []
    for model in models:
        model = (model or "").strip()
        if model and model not in ordered:
            ordered.append(model)
    if fallback not in ordered:
        ordered.append(fallback)
    return ordered


def openrouter_models() -> list[str]:
    """Ordered OpenRouter chat models, always ending with ``openrouter/free``."""
    models = [m for m in (settings.OPENROUTER_MODELS or []) if isinstance(m, str)]
    if not models and settings.OPENROUTER_MODEL:
        models = [settings.OPENROUTER_MODEL]
    return _dedupe_models(models or ["openrouter/free"])


def openrouter_vision_models() -> list[str]:
    """Ordered vision-capable OpenRouter models for image OCR."""
    models = [m for m in (settings.OPENROUTER_VISION_MODELS or []) if isinstance(m, str)]
    if not models and settings.OPENROUTER_VISION_MODEL:
        models = [settings.OPENROUTER_VISION_MODEL]
    return _dedupe_models(models or ["openrouter/free"])

class LLMUnavailableError(RuntimeError):
    """Raised when no configured LLM provider could produce a response."""

    def __init__(self, errors: dict[str, str]):
        self.errors = errors
        detail = " | ".join(
            f"{name}: {_short(message, 160)}" for name, message in errors.items()
        )
        super().__init__(f"All LLM providers failed — {detail or 'no provider configured'}")


# ── Clients ───────────────────────────────────────────────────────────────────

_deepseek_client: Optional[AsyncOpenAI] = None
_openrouter_client: Optional[AsyncOpenAI] = None
_ollama_client: Optional[AsyncOpenAI] = None
_ollama_http: Optional[httpx.AsyncClient] = None


def _normalize_base_url(url: str, default: str) -> str:
    url = (url or "").strip().rstrip("/")
    if url.endswith("/chat/completions"):
        url = url[: -len("/chat/completions")].rstrip("/")
    return url or default


def _normalize_ollama_base_url(url: str) -> str:
    """
    Ollama exposes the OpenAI-compatible API under /v1. Accept both
    'http://host:11434' and 'http://host:11434/v1'.
    """
    url = (url or "").strip().rstrip("/")
    if not url:
        return "http://127.0.0.1:11434/v1"
    if url.endswith("/chat/completions"):
        url = url[: -len("/chat/completions")].rstrip("/")
    if not url.endswith("/v1"):
        url = f"{url}/v1"
    return url


def _ollama_model_name() -> str:
    """
    Ollama's OpenAI-compatible endpoint requires an exact tag.

    ``llama3.2`` is rejected with ``404 model 'llama3.2' not found`` when only
    ``llama3.2:latest`` is pulled, so add the implicit ``:latest`` tag whenever
    the configured name has no tag.
    """
    model = (settings.OLLAMA_MODEL or "qwen3:8b").strip()
    if ":" not in model:
        model = f"{model}:latest"
    return model


def _ollama_native_base() -> str:
    """Ollama's native API base URL (``/api/chat`` lives here, not under /v1)."""
    url = _normalize_ollama_base_url(settings.OLLAMA_BASE_URL)
    if url.endswith("/v1"):
        url = url[: -len("/v1")]
    return url.rstrip("/")


def _ollama_chat_payload(
    messages: list[dict],
    temperature: float,
    max_tokens: int,
    stream: bool,
) -> dict[str, Any]:
    """
    Body for Ollama's native ``/api/chat`` endpoint.

    ``think`` is a native-only field: the OpenAI-compatible ``/v1`` handler
    silently ignores it, so reasoning models keep emitting hidden CoT tokens
    that consume the output budget and delay the first visible token. ``num_ctx``
    must also be passed here explicitly so long RAG prompts are not truncated.
    """
    return {
        "model": _ollama_model_name(),
        "messages": messages,
        "stream": stream,
        "think": bool(settings.OLLAMA_THINK),
        "options": {
            "temperature": temperature,
            "num_ctx": int(settings.OLLAMA_NUM_CTX),
            "num_predict": int(max_tokens),
        },
    }


def _ollama_usage(data: dict[str, Any]) -> tuple[int, int]:
    """Extract (prompt_tokens, completion_tokens) from a native response."""
    return (
        int(data.get("prompt_eval_count") or 0),
        int(data.get("eval_count") or 0),
    )


def _get_deepseek_client() -> AsyncOpenAI:
    global _deepseek_client
    if _deepseek_client is None:
        _deepseek_client = AsyncOpenAI(
            api_key=settings.DEEPSEEK_API_KEY or "missing",
            base_url=_normalize_base_url(
                settings.DEEPSEEK_BASE_URL, "https://api.deepseek.com"
            ),
            timeout=settings.DEEPSEEK_TIMEOUT,
            max_retries=0,  # fallback is handled explicitly, don't double-retry
        )
    return _deepseek_client


def _get_openrouter_client() -> AsyncOpenAI:
    global _openrouter_client
    if _openrouter_client is None:
        headers: dict[str, str] = {}
        if settings.OPENROUTER_SITE_URL:
            headers["HTTP-Referer"] = settings.OPENROUTER_SITE_URL
        if settings.OPENROUTER_APP_NAME:
            headers["X-Title"] = settings.OPENROUTER_APP_NAME
        _openrouter_client = AsyncOpenAI(
            api_key=settings.OPENROUTER_API_KEY or "missing",
            base_url=_normalize_base_url(
                settings.OPENROUTER_BASE_URL, "https://openrouter.ai/api/v1"
            ),
            timeout=settings.OPENROUTER_TIMEOUT,
            max_retries=0,
            default_headers=headers or None,
        )
    return _openrouter_client


def _get_ollama_client() -> AsyncOpenAI:
    global _ollama_client
    if _ollama_client is None:
        _ollama_client = AsyncOpenAI(
            api_key="ollama",
            base_url=_normalize_ollama_base_url(settings.OLLAMA_BASE_URL),
            timeout=settings.OLLAMA_TIMEOUT,
            max_retries=0,
            # 🔥 THIS IS THE FIX: Bypasses system proxies
            http_client=httpx.AsyncClient(trust_env=False) 
        )
    return _ollama_client


def _get_ollama_http_client() -> httpx.AsyncClient:
    """Shared client for Ollama's native API (keeps the TLS connection warm)."""
    global _ollama_http
    if _ollama_http is None:
        _ollama_http = httpx.AsyncClient(
            trust_env=False,
            timeout=httpx.Timeout(float(settings.OLLAMA_TIMEOUT), connect=15.0),
        )
    return _ollama_http


# ── Provider health / circuit breaker ─────────────────────────────────────────

@dataclass
class _ProviderHealth:
    blocked_until: float = 0.0
    last_error: str = ""
    last_error_at: float = 0.0


_health: dict[str, _ProviderHealth] = {}

# Errors that will not fix themselves by retrying immediately.
_PERMANENT_MARKERS = (
    "401", "402", "403", "429",
    "insufficient_balance", "insufficient balance", "quota",
    "invalid api key", "invalid_api_key", "incorrect api key",
    "unauthorized", "authentication", "permission",
    "model not found", "model_not_found", "does not exist", "deactivated",
    "unsupported model", "not found",
)


def _health_for(provider: str) -> _ProviderHealth:
    return _health.setdefault(provider, _ProviderHealth())


# Transient failures (timeouts, dropped connections) get a short cooldown so a
# hanging provider does not add its full timeout to every single message.
_TRANSIENT_MARKERS = ("timed out", "timeout", "connection", "network", "temporarily")


def _is_permanent(error: BaseException | str) -> bool:
    text = str(error).lower()
    return any(marker in text for marker in _PERMANENT_MARKERS)


def _is_transient(error: BaseException | str) -> bool:
    text = str(error).lower()
    return any(marker in text for marker in _TRANSIENT_MARKERS)


def _failure_cooldown(error: BaseException) -> int:
    if _is_permanent(error):
        return max(0, int(settings.LLM_PROVIDER_COOLDOWN))
    if _is_transient(error):
        return min(60, max(0, int(settings.LLM_PROVIDER_COOLDOWN)))
    return 0


def _is_blocked(provider: str) -> bool:
    return _health_for(provider).blocked_until > time.monotonic()


def _blocked_for(provider: str) -> int:
    remaining = _health_for(provider).blocked_until - time.monotonic()
    return max(0, int(remaining))


def _mark_success(provider: str) -> None:
    state = _health_for(provider)
    state.blocked_until = 0.0
    state.last_error = ""


def _mark_failure(provider: str, error: BaseException) -> None:
    state = _health_for(provider)
    state.last_error = str(error)[:500]
    state.last_error_at = time.time()
    cooldown = _failure_cooldown(error)
    if cooldown:
        state.blocked_until = time.monotonic() + cooldown
        logger.warning(
            "LLM provider disabled temporarily",
            provider=provider,
            cooldown_seconds=cooldown,
            error=state.last_error[:200],
        )


def _provider_order() -> list[str]:
    """Configured provider order, filtered to known providers.

    Only providers explicitly listed in ``LLM_PROVIDER_ORDER`` are returned, so
    omitting a provider (for example ``ollama`` in production) actually disables
    it instead of silently appending it as a last-resort fallback.
    """
    known = ("ollama", "gemini", "deepseek", "openrouter")
    configured = [
        p.strip().lower()
        for p in (settings.LLM_PROVIDER_ORDER or [])
        if isinstance(p, str) and p.strip().lower() in known
    ]
    ordered: list[str] = []
    for provider in configured:
        if provider not in ordered:
            ordered.append(provider)
    return ordered


def _provider_enabled(provider: str) -> bool:
    if provider == "deepseek":
        return bool(settings.DEEPSEEK_API_KEY)
    if provider == "openrouter":
        return bool(settings.OPENROUTER_API_KEY)
    if provider == "gemini":
        return bool(settings.GEMINI_API_KEY)
    if provider == "ollama":
        # Ollama must stay disabled unless a base URL is explicitly configured.
        return bool((settings.OLLAMA_BASE_URL or "").strip())
    return False


# ── Gemini helpers ────────────────────────────────────────────────────────────

def _gemini_setup(messages: list[dict]) -> tuple[Any, list[dict]]:
    """Configure the Gemini SDK and translate OpenAI-style messages."""
    import google.generativeai as genai

    genai.configure(api_key=settings.GEMINI_API_KEY)

    system_instruction = "\n\n".join(
        m.get("content", "") for m in messages if m.get("role") == "system"
    )
    contents: list[dict] = []
    for message in messages:
        if message.get("role") == "system":
            continue
        role = "model" if message.get("role") == "assistant" else "user"
        contents.append({"role": role, "parts": [message.get("content", "")]})

    model = genai.GenerativeModel(
        settings.GEMINI_MODEL,
        system_instruction=system_instruction or None,
    )
    return model, contents


async def _stream_gemini(
    messages: list[dict],
    temperature: float = 0.15,
    max_tokens: Optional[int] = None,
) -> AsyncGenerator[str, None]:
    """
    Stream from Gemini without blocking the event loop.

    The SDK is synchronous, so the whole request/iteration runs in a worker
    thread and pushes chunks into an asyncio.Queue. The consumer enforces a
    single overall deadline (GEMINI_TIMEOUT) that covers first byte *and*
    every subsequent chunk.
    """
    tokens_limit = max_tokens or settings.LLM_MAX_TOKENS
    current_model.set(settings.GEMINI_MODEL)
    model, contents = _gemini_setup(messages)
    if not contents:
        raise ValueError("No user message to send to Gemini")

    timeout = float(settings.GEMINI_TIMEOUT)
    loop = asyncio.get_running_loop()
    queue: asyncio.Queue[tuple[str, Any]] = asyncio.Queue()

    def worker() -> None:
        try:
            response = model.generate_content(
                contents,
                stream=True,
                generation_config={
                    "temperature": temperature,
                    "max_output_tokens": tokens_limit,
                },
                request_options={"timeout": timeout},
            )
            for chunk in response:
                text = getattr(chunk, "text", None)
                if text:
                    loop.call_soon_threadsafe(queue.put_nowait, ("text", text))
            loop.call_soon_threadsafe(queue.put_nowait, ("end", None))
        except Exception as exc:  # forwarded to the async consumer
            loop.call_soon_threadsafe(queue.put_nowait, ("error", exc))

    def _drain(fut: "asyncio.Future") -> None:
        with contextlib.suppress(Exception):
            fut.exception()

    executor_future = loop.run_in_executor(None, worker)
    executor_future.add_done_callback(_drain)

    deadline = loop.time() + timeout
    while True:
        remaining = deadline - loop.time()
        if remaining <= 0:
            raise asyncio.TimeoutError(f"Gemini stream timed out after {timeout:.0f}s")
        kind, payload = await asyncio.wait_for(queue.get(), timeout=remaining)
        if kind == "text":
            yield payload
        elif kind == "error":
            raise payload
        else:
            return


async def _complete_gemini(
    messages: list[dict],
    temperature: float = 0.15,
    max_tokens: Optional[int] = None,
) -> tuple[str, int, int]:
    """Non-streaming Gemini completion with a hard timeout."""
    tokens_limit = max_tokens or settings.LLM_MAX_TOKENS
    current_model.set(settings.GEMINI_MODEL)
    model, contents = _gemini_setup(messages)
    if not contents:
        raise ValueError("No user message to send to Gemini")

    timeout = float(settings.GEMINI_TIMEOUT)

    def call() -> Any:
        return model.generate_content(
            contents,
            generation_config={
                "temperature": temperature,
                "max_output_tokens": tokens_limit,
            },
            request_options={"timeout": timeout},
        )

    response = await asyncio.wait_for(asyncio.to_thread(call), timeout=timeout)
    text = getattr(response, "text", "") or ""
    usage = getattr(response, "usage_metadata", None)
    prompt_tokens = int(getattr(usage, "prompt_token_count", 0) or 0) if usage else 0
    completion_tokens = (
        int(getattr(usage, "candidates_token_count", 0) or 0) if usage else 0
    )
    return text, prompt_tokens, completion_tokens


# ── OpenAI-compatible providers (DeepSeek, Ollama) ─────────────────────────────

async def _iter_openai_stream(
    stream: Any,
    timeout: float,
    on_model: Optional[Callable[[str], Any]] = None,
) -> AsyncGenerator[str, None]:
    """
    Iterate an OpenAI-style stream, enforcing a timeout per chunk.

    ``on_model`` is called with the actual model name reported by the provider
    (useful when a router like ``openrouter/free`` picks a concrete model).

    Reasoning deltas (``delta.reasoning`` / ``delta.reasoning_content``) are
    chain-of-thought, not answer text. They are logged and discarded here; the
    fix for "reasoning eats the answer budget" is to disable thinking at the
    provider level (see ``_stream_ollama``), because discarding the tokens after
    the model already spent them does not free the budget.
    """
    iterator = stream.__aiter__()
    reasoning_chars = 0
    content_chars = 0
    last_model: Optional[str] = None
    while True:
        try:
            chunk = await asyncio.wait_for(iterator.__anext__(), timeout=timeout)
        except StopAsyncIteration:
            break
        chunk_model = getattr(chunk, "model", None)
        if chunk_model and chunk_model != last_model:
            last_model = chunk_model
            if on_model is not None:
                on_model(chunk_model)
        delta = chunk.choices[0].delta if getattr(chunk, "choices", None) else None
        if delta is None:
            continue
        content = getattr(delta, "content", None)
        if content:
            content_chars += len(content)
            yield content
            continue
        reasoning = getattr(delta, "reasoning", None) or getattr(
            delta, "reasoning_content", None
        )
        if reasoning:
            reasoning_chars += len(reasoning)

    if reasoning_chars:
        logger.warning(
            "LLM stream produced hidden reasoning tokens that were discarded",
            reasoning_chars=reasoning_chars,
            answer_chars=content_chars,
        )


async def _stream_deepseek(
    messages: list[dict],
    temperature: float = 0.15,
    max_tokens: Optional[int] = None,
) -> AsyncGenerator[str, None]:
    client = _get_deepseek_client()
    model = settings.DEEPSEEK_MODEL or "deepseek-chat"
    if model == "deepseek-flash":
        model = "deepseek-chat"

    current_model.set(model)
    tokens_limit = max_tokens or settings.LLM_MAX_TOKENS
    timeout = float(settings.DEEPSEEK_TIMEOUT)
    stream = await asyncio.wait_for(
        client.chat.completions.create(
            model=model,
            messages=messages,
            stream=True,
            temperature=temperature,
            max_tokens=tokens_limit,
        ),
        timeout=timeout,
    )
    async for token in _iter_openai_stream(stream, timeout):
        yield token


async def _complete_deepseek(
    messages: list[dict],
    temperature: float = 0.15,
    max_tokens: Optional[int] = None,
) -> tuple[str, int, int]:
    client = _get_deepseek_client()
    model = settings.DEEPSEEK_MODEL or "deepseek-chat"
    if model == "deepseek-flash":
        model = "deepseek-chat"

    current_model.set(model)
    tokens_limit = max_tokens or settings.LLM_MAX_TOKENS
    response = await asyncio.wait_for(
        client.chat.completions.create(
            model=model,
            messages=messages,
            stream=False,
            temperature=temperature,
            max_tokens=tokens_limit,
        ),
        timeout=float(settings.DEEPSEEK_TIMEOUT),
    )
    text = response.choices[0].message.content or ""
    usage = response.usage
    return (
        text,
        int(getattr(usage, "prompt_tokens", 0) or 0) if usage else 0,
        int(getattr(usage, "completion_tokens", 0) or 0) if usage else 0,
    )


async def _stream_openrouter(
    messages: list[dict],
    temperature: float = 0.15,
    max_tokens: Optional[int] = None,
) -> AsyncGenerator[str, None]:
    client = _get_openrouter_client()
    tokens_limit = max_tokens or settings.LLM_MAX_TOKENS
    timeout = float(settings.OPENROUTER_TIMEOUT)
    errors: list[str] = []

    for model in openrouter_models():
        current_model.set(model)
        try:
            stream = await asyncio.wait_for(
                client.chat.completions.create(
                    model=model,
                    messages=messages,
                    stream=True,
                    temperature=temperature,
                    max_tokens=tokens_limit,
                    extra_body={"reasoning": {"enabled": False}},
                ),
                timeout=timeout,
            )
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            errors.append(f"{model}: {_short(str(exc), 160)}")
            logger.warning(
                "OpenRouter model unavailable — trying next",
                model=model,
                error=_short(str(exc), 200),
            )
            continue

        produced = False
        try:
            async for token in _iter_openai_stream(
                stream, timeout, on_model=current_model.set
            ):
                produced = True
                yield token
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            if produced:
                raise
            errors.append(f"{model}: {_short(str(exc), 160)}")
            logger.warning(
                "OpenRouter model stream failed — trying next",
                model=model,
                error=_short(str(exc), 200),
            )
        else:
            if produced:
                return
            errors.append(f"{model}: empty response")
            logger.warning("OpenRouter model returned no content — trying next", model=model)
        finally:
            with contextlib.suppress(BaseException):
                await stream.aclose()

    raise RuntimeError("All OpenRouter models failed — " + " | ".join(errors))


async def _complete_openrouter(
    messages: list[dict],
    temperature: float = 0.15,
    max_tokens: Optional[int] = None,
) -> tuple[str, int, int]:
    client = _get_openrouter_client()
    tokens_limit = max_tokens or settings.LLM_MAX_TOKENS
    timeout = float(settings.OPENROUTER_TIMEOUT)
    errors: list[str] = []

    for model in openrouter_models():
        current_model.set(model)
        try:
            response = await asyncio.wait_for(
                client.chat.completions.create(
                    model=model,
                    messages=messages,
                    stream=False,
                    temperature=temperature,
                    max_tokens=tokens_limit,
                    extra_body={"reasoning": {"enabled": False}},
                ),
                timeout=timeout,
            )
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            errors.append(f"{model}: {_short(str(exc), 160)}")
            logger.warning(
                "OpenRouter model unavailable — trying next",
                model=model,
                error=_short(str(exc), 200),
            )
            continue

        actual_model = getattr(response, "model", None) or model
        current_model.set(actual_model)
        text = (response.choices[0].message.content or "").strip()
        if not text:
            errors.append(f"{model}: empty response")
            logger.warning("OpenRouter model returned no content — trying next", model=model)
            continue

        usage = response.usage
        return (
            text,
            int(getattr(usage, "prompt_tokens", 0) or 0) if usage else 0,
            int(getattr(usage, "completion_tokens", 0) or 0) if usage else 0,
        )

    raise RuntimeError("All OpenRouter models failed — " + " | ".join(errors))


async def _stream_ollama(
    messages: list[dict],
    temperature: float = 0.15,
    max_tokens: Optional[int] = None,
) -> AsyncGenerator[str, None]:
    """
    Stream from Ollama's *native* ``/api/chat`` endpoint.

    Why not the OpenAI-compatible ``/v1`` route? It ignores ``think: false``, so
    reasoning models (Qwen3.x, DeepSeek-R1, …) stream hidden chain-of-thought
    into a field the app discards (``delta.reasoning``) while still charging it
    against ``max_tokens``. That is what produced 12 s of silence on trivial
    questions and a 322 s empty answer for RAG. The native endpoint honours
    ``think`` and also lets us pass ``num_ctx``/``num_predict`` reliably.
    """
    tokens_limit = int(max_tokens or settings.LLM_MAX_TOKENS)
    current_model.set(_ollama_model_name())
    payload = _ollama_chat_payload(messages, temperature, tokens_limit, stream=True)
    url = f"{_ollama_native_base()}/api/chat"
    client = _get_ollama_http_client()
    timeout = float(settings.OLLAMA_TIMEOUT)
    loop = asyncio.get_running_loop()
    deadline = loop.time() + timeout

    try:
        request = client.build_request("POST", url, json=payload)
        # NOTE: Ollama may not flush response headers until the first token is
        # ready (cold model load + prompt eval can take a while), so this must
        # use the full timeout — not a short "headers" cap.
        response = await asyncio.wait_for(
            client.send(request, stream=True), timeout=timeout
        )
    except httpx.HTTPError as exc:
        raise RuntimeError(f"Ollama request failed: {exc}") from exc

    thinking_chars = 0
    answer_chars = 0
    try:
        if response.status_code >= 400:
            body = (await response.aread()).decode("utf-8", "replace")
            raise RuntimeError(f"Ollama HTTP {response.status_code}: {body[:500]}")

        lines = response.aiter_lines()
        while True:
            remaining = deadline - loop.time()
            if remaining <= 0:
                # One overall deadline, not a fresh 300 s per chunk: a stalled
                # upstream can no longer hang the request indefinitely.
                raise asyncio.TimeoutError(
                    f"Ollama stream timed out after {timeout:.0f}s"
                )
            try:
                line = await asyncio.wait_for(lines.__anext__(), timeout=remaining)
            except StopAsyncIteration:
                break

            line = line.strip()
            if not line:
                continue
            try:
                data = json.loads(line)
            except json.JSONDecodeError:
                continue

            if data.get("error"):
                raise RuntimeError(f"Ollama error: {data['error']}")

            message = data.get("message") or {}
            reasoning = message.get("thinking") or message.get("reasoning") or ""
            if reasoning:
                thinking_chars += len(reasoning)

            content = message.get("content") or ""
            if content:
                answer_chars += len(content)
                yield content

            if data.get("done"):
                prompt_tokens, completion_tokens = _ollama_usage(data)
                logger.info(
                    "Ollama stream finished",
                    prompt_tokens=prompt_tokens,
                    completion_tokens=completion_tokens,
                    answer_chars=answer_chars,
                    thinking_chars=thinking_chars,
                    think=bool(settings.OLLAMA_THINK),
                    num_ctx=int(settings.OLLAMA_NUM_CTX),
                )
                return
    finally:
        with contextlib.suppress(Exception):
            await response.aclose()


async def _complete_ollama(
    messages: list[dict],
    temperature: float = 0.15,
    max_tokens: Optional[int] = None,
) -> tuple[str, int, int]:
    """Non-streaming completion via Ollama's native ``/api/chat``."""
    tokens_limit = int(max_tokens or settings.LLM_MAX_TOKENS)
    current_model.set(_ollama_model_name())
    payload = _ollama_chat_payload(messages, temperature, tokens_limit, stream=False)
    url = f"{_ollama_native_base()}/api/chat"
    client = _get_ollama_http_client()

    try:
        response = await asyncio.wait_for(
            client.post(url, json=payload),
            timeout=float(settings.OLLAMA_TIMEOUT),
        )
    except httpx.HTTPError as exc:
        raise RuntimeError(f"Ollama request failed: {exc}") from exc

    if response.status_code >= 400:
        raise RuntimeError(
            f"Ollama HTTP {response.status_code}: {response.text[:500]}"
        )

    data = response.json()
    if data.get("error"):
        raise RuntimeError(f"Ollama error: {data['error']}")

    text = ((data.get("message") or {}).get("content") or "").strip()
    prompt_tokens, completion_tokens = _ollama_usage(data)
    return text, prompt_tokens, completion_tokens


# ── Provider registry ─────────────────────────────────────────────────────────

_STREAMERS: dict[str, Callable[..., AsyncGenerator[str, None]]] = {
    "deepseek": _stream_deepseek,
    "openrouter": _stream_openrouter,
    "gemini": _stream_gemini,
    "ollama": _stream_ollama,
}

_COMPLETERS: dict[str, Callable[..., Any]] = {
    "deepseek": _complete_deepseek,
    "openrouter": _complete_openrouter,
    "gemini": _complete_gemini,
    "ollama": _complete_ollama,
}


# ── Public API ────────────────────────────────────────────────────────────────

async def stream_completion(
    messages: list[dict],
    model: Optional[str] = None,  # kept for backwards compatibility
    temperature: float = 0.15,
    max_tokens: Optional[int] = None,
) -> AsyncGenerator[str, None]:
    """
    Stream a chat completion, trying each configured provider in order.

    Raises LLMUnavailableError if every provider fails. If a provider fails
    *after* emitting tokens we do not switch providers (that would duplicate
    text); the error is surfaced instead.
    """
    errors: dict[str, str] = {}
    tokens_limit = max_tokens or settings.LLM_MAX_TOKENS

    for provider in _provider_order():
        if not _provider_enabled(provider):
            errors[provider] = "not configured (missing API key)"
            continue

        if _is_blocked(provider):
            errors[provider] = (
                f"skipped for {_blocked_for(provider)}s after: "
                f"{_health_for(provider).last_error}"
            )
            logger.info(
                "Skipping LLM provider on cooldown",
                provider=provider,
                blocked_for=_blocked_for(provider),
            )
            continue

        logger.info(
            "LLM stream start",
            provider=provider,
            message_count=len(messages),
            temperature=temperature,
        )

        current_provider.set(provider) 
        current_model.set(None)

        produced = False
        deadline = (
            asyncio.get_running_loop().time()
            + float(settings.LLM_STREAM_DEADLINE)
        )
        stream = _STREAMERS[provider](
            messages, temperature=temperature, max_tokens=tokens_limit
        )
        try:
            iterator = stream.__aiter__()
            while True:
                remaining = deadline - asyncio.get_running_loop().time()
                if remaining <= 0:
                    # Bound the *whole* stream, not each chunk. Without this a
                    # provider that trickles a token every 299 s (or keeps
                    # producing hidden reasoning) can hold the request forever.
                    raise asyncio.TimeoutError(
                        f"{provider} stream exceeded the "
                        f"{float(settings.LLM_STREAM_DEADLINE):.0f}s deadline"
                    )
                try:
                    token = await asyncio.wait_for(
                        iterator.__anext__(), timeout=remaining
                    )
                except StopAsyncIteration:
                    break
                produced = True
                yield token
            _mark_success(provider)
            logger.info("LLM stream finished", provider=provider)
            return
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            errors[provider] = str(exc)
            _mark_failure(provider, exc)
            logger.warning(
                "LLM provider failed",
                provider=provider,
                error=_short(str(exc), 300),
            )
            if produced:
                # Partial answer already sent; switching providers now would
                # append a second full answer.
                raise LLMUnavailableError(errors) from exc
        finally:
            # Release the upstream connection even if we timed out / cancelled.
            with contextlib.suppress(BaseException):
                await stream.aclose()

    raise LLMUnavailableError(errors)


async def complete(
    messages: list[dict],
    model: Optional[str] = None,  # kept for backwards compatibility
    temperature: float = 0.15,
    max_tokens: Optional[int] = None,
) -> tuple[str, int, int]:
    """Non-streaming completion with the same fallback/circuit-breaker logic."""
    errors: dict[str, str] = {}
    tokens_limit = max_tokens or settings.LLM_MAX_TOKENS

    for provider in _provider_order():
        if not _provider_enabled(provider):
            errors[provider] = "not configured (missing API key)"
            continue
        if _is_blocked(provider):
            errors[provider] = (
                f"skipped for {_blocked_for(provider)}s after: "
                f"{_health_for(provider).last_error}"
            )
            continue

        current_provider.set(provider)
        current_model.set(None)
        try:
            text, prompt_tokens, completion_tokens = await _COMPLETERS[provider](
                messages, temperature=temperature, max_tokens=tokens_limit
            )
            _mark_success(provider)
            return text, prompt_tokens, completion_tokens
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            errors[provider] = str(exc)
            _mark_failure(provider, exc)
            logger.warning(
                "LLM complete failed",
                provider=provider,
                error=_short(str(exc), 300),
            )

    raise LLMUnavailableError(errors)


async def probe_providers() -> dict[str, Any]:
    """
    Lightweight diagnostics: is each provider configured / reachable / cooling
    down? Uses model-listing endpoints only (no tokens are consumed).
    """
    async def probe_openai(name: str, client: AsyncOpenAI, base_url: str) -> dict[str, Any]:
        started = time.perf_counter()
        result: dict[str, Any] = {
            "configured": True,
            "base_url": base_url,
            "blocked_for_seconds": _blocked_for(name) if _is_blocked(name) else 0,
        }
        try:
            response = await asyncio.wait_for(
                client.models.list(), timeout=min(float(settings.OLLAMA_TIMEOUT), 15.0)
            )
            result["reachable"] = True
            result["models"] = [m.id for m in getattr(response, "data", [])][:20]
        except Exception as exc:
            result["reachable"] = False
            result["error"] = _short(str(exc), 300)
        result["latency_ms"] = round((time.perf_counter() - started) * 1000, 1)
        return result

    results: dict[str, Any] = {}

    if settings.DEEPSEEK_API_KEY:
        results["deepseek"] = await probe_openai(
            "deepseek",
            _get_deepseek_client(),
            _normalize_base_url(settings.DEEPSEEK_BASE_URL, "https://api.deepseek.com"),
        )
        results["deepseek"]["model"] = settings.DEEPSEEK_MODEL
    else:
        results["deepseek"] = {"configured": False, "model": settings.DEEPSEEK_MODEL}

    if settings.OPENROUTER_API_KEY:
        results["openrouter"] = await probe_openai(
            "openrouter",
            _get_openrouter_client(),
            _normalize_base_url(
                settings.OPENROUTER_BASE_URL, "https://openrouter.ai/api/v1"
            ),
        )
        results["openrouter"]["configured_models"] = openrouter_models()
    else:
        results["openrouter"] = {
            "configured": False,
            "configured_models": openrouter_models(),
        }

    if "ollama" in _provider_order() and _provider_enabled("ollama"):
        results["ollama"] = await probe_openai(
            "ollama", _get_ollama_client(), _normalize_ollama_base_url(settings.OLLAMA_BASE_URL)
        )
        results["ollama"]["model"] = _ollama_model_name()
    else:
        results["ollama"] = {"configured": False, "model": _ollama_model_name()}

    if settings.GEMINI_API_KEY:
        started = time.perf_counter()
        gemini_result: dict[str, Any] = {
            "configured": True,
            "model": settings.GEMINI_MODEL,
            "blocked_for_seconds": _blocked_for("gemini") if _is_blocked("gemini") else 0,
        }

        def _list_models() -> list[str]:
            import google.generativeai as genai

            genai.configure(api_key=settings.GEMINI_API_KEY)
            return [m.name for m in genai.list_models()][:20]

        try:
            gemini_result["models"] = await asyncio.wait_for(
                asyncio.to_thread(_list_models), timeout=15.0
            )
            gemini_result["reachable"] = True
        except Exception as exc:
            gemini_result["reachable"] = False
            gemini_result["error"] = _short(str(exc), 300)
        gemini_result["latency_ms"] = round(
            (time.perf_counter() - started) * 1000, 1
        )
        results["gemini"] = gemini_result
    else:
        results["gemini"] = {"configured": False, "model": settings.GEMINI_MODEL}

    for name, state in _health.items():
        results.setdefault(name, {})["last_error"] = state.last_error
    results["order"] = list(_provider_order())  # type: ignore[assignment]
    return results


def _short(text: str, limit: int) -> str:
    """Strip long third-party error bodies down to the meaningful part."""
    text = (text or "").replace("\n", " ").strip()
    if "insufficient_balance" in text.lower() or "insufficient balance" in text.lower():
        return "account has no balance"
    if "429" in text and ("quota" in text.lower() or "rate" in text.lower()):
        return "quota reached — wait a minute or top up the account"
    return text[:limit] + ("..." if len(text) > limit else "")


# ── Utility helpers ───────────────────────────────────────────────────────────

# Words that make a follow-up query ambiguous on its own. A query without any
# of these (and not extremely short) keeps its meaning without rewriting.
_ANAPHORA_RE = re.compile(
    r"\b(it|its|it's|they|them|their|theirs|this|that|these|those|"
    r"he|she|him|her|his|same|above|former|latter|there|"
    r"also|and|but|so|then|next|another|other|more)\b",
    re.IGNORECASE,
)


def _needs_rewrite(query: str) -> bool:
    words = query.split()
    if len(words) <= 4:
        return True
    return bool(_ANAPHORA_RE.search(query))


async def rewrite_query(original_query: str, conversation_history: list[dict]) -> str:
    if not conversation_history:
        return original_query

    # Do not spend an LLM round-trip on a query that is already self-contained.
    # Apart from being faster, this avoids falling back to a slow local model
    # just to rewrite "list all services offered by sparklab".
    if not _needs_rewrite(original_query):
        return original_query

    history_text = "\n".join(
        f"{m['role'].upper()}: {m['content'][:200]}"
        for m in conversation_history[-4:]
    )

    system = (
        "You are a query rewriter for a RAG system. "
        "Given conversation history and a new query, rewrite the query to be "
        "self-contained and specific. Resolve pronouns. Preserve the user's intent. "
        "Output ONLY the rewritten query, nothing else."
    )

    messages = [
        {"role": "system", "content": system},
        {"role": "user", "content": f"History:\n{history_text}\n\nNew query: {original_query}"},
    ]

    try:
        rewritten, _, _ = await complete(messages, temperature=0.0, max_tokens=200)
        rewritten = rewritten.strip().strip('"').strip("'")
        logger.info("Query rewritten", original=original_query[:80], rewritten=rewritten[:80])
        return rewritten if rewritten else original_query
    except Exception:
        return original_query


async def generate_session_title(first_message: str) -> str:
    try:
        title, _, _ = await complete(
            messages=[{
                "role": "user",
                "content": (
                    f"Generate a short (4-6 word) title for a chat that starts with: "
                    f'"{first_message[:200]}". Output ONLY the title, no quotes.'
                ),
            }],
            temperature=0.3,
            max_tokens=30,
        )
        return title.strip()[:100] or "New Chat"
    except Exception:
        return first_message[:60] + ("..." if len(first_message) > 60 else "")
