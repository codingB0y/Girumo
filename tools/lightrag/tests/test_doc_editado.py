"""Doc editado e 2a decisao do dia tem que entrar no grafo, nao cair no dedupe por nome."""
import asyncio
from types import SimpleNamespace

import pytest
from lightrag.base import DocStatus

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
