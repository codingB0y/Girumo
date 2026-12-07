import asyncio
import os
import time
from collections import deque

import numpy as np
from tenacity import retry, retry_if_exception, stop_after_attempt, wait_exponential

from . import config

_client = None
_resolved_llm_model = None
_resolved_embedding_model = None

# Free tier (decisao de 29/10/2026, sem creditos): 4,5s entre chamadas mantem o LLM
# abaixo de 15 req/min. No tier pago, LIGHTRAG_MIN_CALL_INTERVAL=0 tira a trava.
_MIN_CALL_INTERVAL_SECONDS = float(os.environ.get("LIGHTRAG_MIN_CALL_INTERVAL", "4.5"))
_throttle_lock = asyncio.Lock()
_last_call_ts = 0.0


async def _throttle():
    global _last_call_ts
    async with _throttle_lock:
        now = time.monotonic()
        wait_needed = _last_call_ts + _MIN_CALL_INTERVAL_SECONDS - now
        if wait_needed > 0:
            await asyncio.sleep(wait_needed)
        _last_call_ts = time.monotonic()


# Free tier de embedding: 30 mil tokens/min. So o intervalo de 4,5s nao segura isso: 8
# trechos (~10 mil tokens) por chamada davam >100 mil/min, e de 22 a 29/11/2026 nenhum
# arquivo entrou. 20 mil deixa folga para o erro da estimativa e para o `kg_query`.
# No tier pago, subir LIGHTRAG_EMBED_TPM.
_EMBED_TOKENS_PER_MINUTE = int(os.environ.get("LIGHTRAG_EMBED_TPM", "20000"))
_CHARS_PER_TOKEN = 3  # medido nos planos .md: ~2,9
_embed_budget_lock = asyncio.Lock()
_embed_window: "deque[tuple[float, int]]" = deque()  # (quando, tokens) dos ultimos 60s


async def _wait_embed_budget(texts: list[str]):
    """Espera ate `texts` caber no teto de tokens dos ultimos 60s."""
    tokens = sum(len(t) for t in texts) // _CHARS_PER_TOKEN + 1
    async with _embed_budget_lock:
        while True:
            now = time.monotonic()
            while _embed_window and now - _embed_window[0][0] >= 60:
                _embed_window.popleft()
            used = sum(n for _, n in _embed_window)
            # Janela vazia passa sempre: chamada maior que o teto nao pode esperar para sempre.
            if not _embed_window or used + tokens <= _EMBED_TOKENS_PER_MINUTE:
                _embed_window.append((now, tokens))
                return
            await asyncio.sleep(_embed_window[0][0] + 60 - now)


def get_client():
    global _client
    if _client is None:
        from google import genai

        _client = genai.Client(api_key=config.GOOGLE_API_KEY)
    return _client


def _is_retryable(exc: BaseException) -> bool:
    message = str(exc).upper()
    # Cota diaria (quotaId ...PerDay...) so volta na meia-noite do Pacifico: repetir
    # so atrasa a falha. Em 01/11/2026 um lote levou 40+ min tentando antes de desistir.
    if "PERDAY" in message:
        return False
    return any(
        code in message
        for code in ("429", "500", "503", "504", "UNAVAILABLE", "RESOURCE_EXHAUSTED")
    )


def _is_not_found(exc: BaseException) -> bool:
    message = str(exc).upper()
    return "404" in message or "NOT_FOUND" in message


@retry(
    retry=retry_if_exception(_is_retryable),
    stop=stop_after_attempt(8),
    wait=wait_exponential(multiplier=2, min=4, max=60),
)
async def _generate_content(model: str, contents: str):
    await _throttle()
    client = get_client()
    return await client.aio.models.generate_content(model=model, contents=contents)


async def llm_model_func(
    prompt: str,
    system_prompt: str | None = None,
    history_messages: list | None = None,
    **kwargs,
) -> str:
    global _resolved_llm_model

    parts = []
    if system_prompt:
        parts.append(system_prompt)
    for msg in history_messages or []:
        role = msg.get("role", "user")
        parts.append(f"{role}: {msg.get('content', '')}")
    parts.append(prompt)
    contents = "\n\n".join(parts)

    model = _resolved_llm_model or config.LLM_MODEL_PRIMARY
    try:
        response = await _generate_content(model, contents)
        _resolved_llm_model = model
        return response.text or ""
    except Exception as exc:
        if _is_not_found(exc) and model != config.LLM_MODEL_FALLBACK:
            response = await _generate_content(config.LLM_MODEL_FALLBACK, contents)
            _resolved_llm_model = config.LLM_MODEL_FALLBACK
            return response.text or ""
        raise


# O free tier de embedding tem teto por minuto (100 req/min em
# gemini-embedding-1.0) e o 429 vem com `retryDelay` de ~32s. Com `max=6` as tres
# tentativas queimavam em ~7s, todas levavam 429, e o RetryError subia ate matar o
# flush do vetor ("IndexFlushError ... index flush failed"). Mesma escada do LLM
# aqui em cima, que ja esperava ate 60s.
@retry(
    retry=retry_if_exception(_is_retryable),
    stop=stop_after_attempt(6),
    wait=wait_exponential(multiplier=2, min=5, max=60),
)
async def _embed_content(model: str, texts: list[str]):
    await _wait_embed_budget(texts)
    await _throttle()
    client = get_client()
    return await client.aio.models.embed_content(model=model, contents=texts)


async def embedding_func(texts: list[str]) -> np.ndarray:
    global _resolved_embedding_model

    model = _resolved_embedding_model or config.EMBEDDING_MODEL_PRIMARY
    try:
        response = await _embed_content(model, texts)
        _resolved_embedding_model = model
    except Exception as exc:
        if _is_not_found(exc) and model != config.EMBEDDING_MODEL_FALLBACK:
            response = await _embed_content(config.EMBEDDING_MODEL_FALLBACK, texts)
            _resolved_embedding_model = config.EMBEDDING_MODEL_FALLBACK
        else:
            raise

    embeddings = [e.values for e in response.embeddings]
    return np.array(embeddings, dtype=np.float32)


async def probe() -> dict:
    reply = await llm_model_func("Reply with exactly: OK")
    vectors = await embedding_func(["probe"])
    return {
        "llm_model": _resolved_llm_model,
        "llm_reply": reply.strip()[:50],
        "embedding_model": _resolved_embedding_model,
        "embedding_dim": vectors.shape[1] if vectors.ndim == 2 else len(vectors[0]),
    }
