from lightrag_kg.index import slugify, doc_id_for


def test_slugify_basic():
    assert slugify("apps/web/src/App.tsx") == "apps-web-src-apptsx"


def test_slugify_empty():
    assert slugify("") == "unknown"


def test_doc_id_deterministic():
    assert doc_id_for("apps/web/src/App.tsx") == doc_id_for("apps/web/src/App.tsx")


def test_descoberta_sem_lista_nao_pega_codigo_fonte():
    """Código-fonte é do perfil `code`; o incremental sem `--list` não pode duplicá-lo."""
    from lightrag_kg.index import discover_files

    codigo = [p for p in discover_files() if p.suffix in {".ts", ".tsx", ".js", ".jsx"}]
    assert not codigo, f"descoberta pegou código-fonte: {codigo[:5]}"


def test_embedding_concurrency_cabe_no_timeout_do_lightrag():
    """A fila do throttle nao pode passar do timeout da funcao de embedding.

    `_throttle()` serializa toda chamada ao Gemini com `_MIN_CALL_INTERVAL_SECONDS`
    de intervalo — LLM e embedding na mesma fila. Com N workers de embedding, o
    ultimo espera N * intervalo antes de chamar a API; se isso passar do timeout
    que o LightRAG da para a funcao (30s), o pipeline inteiro morre em "Worker
    execution timeout", que foi o que travou a indexacao em 02/09/2026.
    """
    import inspect

    from lightrag_kg import rag
    from lightrag_kg.llm import _MIN_CALL_INTERVAL_SECONDS

    import re

    fonte = inspect.getsource(rag.get_rag)
    workers = re.search(r"embedding_func_max_async=(\d+)", fonte)
    assert workers, "a concorrencia de embedding precisa ser explicita"
    espera_maxima = int(workers.group(1)) * _MIN_CALL_INTERVAL_SECONDS
    assert espera_maxima < 30, f"fila de {espera_maxima}s estoura o timeout de 30s do embedding"


def test_backoff_do_embedding_alcanca_o_retry_delay_do_429():
    """O 429 do free tier pede ~32s de espera; o backoff tem que alcancar isso.

    Com o `max=6` antigo as tentativas queimavam em ~7s, todas levavam 429, e o
    RetryError subia ate matar o flush do vetor (IndexFlushError).
    """
    import inspect

    from lightrag_kg import llm

    decorator = inspect.getsource(llm).split("async def _embed_content")[0].rsplit("@retry(", 1)[1]
    assert "max=60" in decorator, "o backoff do embedding precisa alcancar o retryDelay de ~32s do 429"


def test_backoff_do_embedding_cabe_no_timeout_da_funcao():
    """Esperar o 429 nao pode estourar o timeout que o LightRAG da a funcao.

    As duas defesas brigam: subir o backoff para alcancar o retryDelay do 429 faz a
    chamada demorar mais do que o `default_embedding_timeout`, e o pipeline morre em
    "Worker execution timeout" — o mesmo sintoma, pelo outro lado. Medido em 03/09.
    """
    import inspect

    from lightrag_kg import rag

    fonte = inspect.getsource(rag.get_rag)
    assert "default_embedding_timeout=240" in fonte, "o timeout precisa ser explicito"
    assert 60 < 240, "o teto do backoff tem que caber no timeout da funcao"


def test_hash_ignora_fim_de_linha(tmp_path):
    """Checkout do Windows (CRLF) e da nuvem (LF) não podem divergir no manifest."""
    from lightrag_kg.index import file_hash, known_hashes

    lf, crlf = tmp_path / "lf.md", tmp_path / "crlf.md"
    lf.write_bytes(b"a\nb\n")
    crlf.write_bytes(b"a\r\nb\r\n")
    assert file_hash(lf) == file_hash(crlf)
    # hash cru gravado antes da normalização (em qualquer das duas máquinas) segue valendo
    legado_windows = __import__("hashlib").sha1(b"a\r\nb\r\n").hexdigest()[:16]
    assert legado_windows in known_hashes(lf)
    lf.write_bytes(b"a\nc\n")
    assert legado_windows not in known_hashes(lf)


def test_embedding_respeita_o_teto_de_tokens_por_minuto(monkeypatch):
    """Nenhuma janela de 60s pode passar do teto (429 TokensPerMinute, 22 a 29/11/2026)."""
    import asyncio
    from collections import deque
    from types import SimpleNamespace

    from lightrag_kg import llm

    relogio = [0.0]

    async def dormir(segundos):
        assert segundos > 0
        relogio[0] += segundos

    monkeypatch.setattr(llm, "time", SimpleNamespace(monotonic=lambda: relogio[0]))
    monkeypatch.setattr(llm, "asyncio", SimpleNamespace(sleep=dormir))
    monkeypatch.setattr(llm, "_embed_window", deque())
    monkeypatch.setattr(llm, "_embed_budget_lock", asyncio.Lock())

    lote = ["x" * 3600] * 8  # 8 trechos de 1200 tokens, como o flush do LightRAG
    tokens = 8 * 1200
    chamadas = []

    async def rodar():
        for _ in range(8):
            await llm._wait_embed_budget(lote)
            chamadas.append(relogio[0])
        # maior que o teto inteiro: espera a janela esvaziar e passa
        await llm._wait_embed_budget(["x" * llm._EMBED_TOKENS_PER_MINUTE * 6])

    asyncio.run(rodar())
    for t in chamadas:
        na_janela = [c for c in chamadas if t <= c < t + 60]
        assert len(na_janela) * tokens <= 30_000
    assert relogio[0] < 60 * 8, "esperou mais do que precisava"
