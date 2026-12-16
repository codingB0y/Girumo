"""Doc editado e 2a decisao do dia tem que entrar no grafo, nao cair no dedupe por nome."""
import asyncio
import json
from types import SimpleNamespace

import pytest
from lightrag.base import DocStatus

from lightrag_kg import index
from lightrag_kg import rag as rag_mod

DOCS = {
    "doc-velho": {"status": DocStatus.PROCESSED, "file_path": "CLAUDE.md"},
    "dup-resto": {"status": DocStatus.FAILED, "file_path": "CLAUDE.md"},
    "doc-outro": {"status": DocStatus.PROCESSED, "file_path": "README.md"},
}


class FakeRag:
    def __init__(self, resultado="success"):
        self.docs = dict(DOCS)
        self.resultado = resultado
        self.fontes = []
        self.doc_status = SimpleNamespace(get_docs_by_statuses=self._por_status, delete=self._apagar)

    async def _por_status(self, statuses):
        return {k: v for k, v in self.docs.items() if v["status"] in statuses}

    async def _apagar(self, ids):
        for i in ids:
            del self.docs[i]

    async def adelete_by_doc_id(self, doc_id, delete_llm_cache):
        if self.resultado == "success":
            del self.docs[doc_id]
        return SimpleNamespace(status=self.resultado, message="pipeline ocupado")

    async def ainsert(self, text, file_paths):
        self.fontes += file_paths


@pytest.fixture
def usar(monkeypatch):
    def _usar(fake):
        monkeypatch.setattr(rag_mod, "_rag_instance", fake)
        return fake
    return _usar


def test_doc_que_mudou_tira_a_versao_processed(usar):
    fake = usar(FakeRag())
    asyncio.run(rag_mod.purge_stale_records(["CLAUDE.md"], include_processed=True))
    assert list(fake.docs) == ["doc-outro"]


def test_sem_mudanca_o_processed_fica(usar):
    fake = usar(FakeRag())
    asyncio.run(rag_mod.purge_stale_records(["CLAUDE.md"]))
    assert list(fake.docs) == ["doc-velho", "doc-outro"]


def test_falha_ao_apagar_nao_passa_calada(usar):
    usar(FakeRag(resultado="not_allowed"))
    with pytest.raises(RuntimeError, match="pipeline ocupado"):
        asyncio.run(rag_mod.purge_stale_records(["CLAUDE.md"], include_processed=True))


def test_duas_decisoes_com_a_mesma_fonte_tem_nomes_diferentes(usar):
    fake = usar(FakeRag())

    async def rodar():
        for texto in ("decisao: a", "decisao: b", "decisao: a"):
            await rag_mod.insert_text(texto, source="decisao-2026-11-08")

    asyncio.run(rodar())
    a, b, repetida = fake.fontes
    assert a != b and a == repetida and a.startswith("decisao-2026-11-08-")


def test_arquivo_marcado_pronto_com_registro_failed_volta_ao_plano(tmp_path, monkeypatch):
    arquivos = [tmp_path / "docs" / nome for nome in ("a.md", "b.md")]
    arquivos[0].parent.mkdir()
    for arquivo in arquivos:
        arquivo.write_text("x", encoding="utf-8")
    monkeypatch.setattr(index.config, "REPO_ROOT", tmp_path)
    monkeypatch.setattr(index.config, "STORAGE_DIR", tmp_path)
    monkeypatch.setattr(index, "load_manifest", lambda: {f"docs/{a.name}": index.file_hash(a) for a in arquivos})
    status = {"dup-1": {"status": "failed", "file_path": "docs » a.md"},
              "doc-2": {"status": "processed", "file_path": "docs » b.md"}}
    (tmp_path / "kv_store_doc_status.json").write_text(json.dumps(status), encoding="utf-8")
    assert index.plan(False, candidates=arquivos) == [arquivos[0]]


def test_api_recusando_nao_apaga_a_versao_antiga(usar, tmp_path, monkeypatch):
    fake = usar(FakeRag())
    (tmp_path / "CLAUDE.md").write_text("novo", encoding="utf-8")
    monkeypatch.setattr(index.config, "REPO_ROOT", tmp_path)

    async def recusa(_textos):
        raise RuntimeError("403 Spend cap breached")

    monkeypatch.setattr(rag_mod, "embedding_func", recusa)
    with pytest.raises(RuntimeError, match="Spend cap"):
        asyncio.run(index._index_batch([tmp_path / "CLAUDE.md"], retry_failed=True, changed_only=True))
    assert fake.docs == DOCS
