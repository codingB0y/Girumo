import assert from "node:assert/strict";
import { test } from "node:test";

import { reprocessarTudo, situacaoDoReprocesso } from "./reprocessar-admin";

function servidor(respostas: [number, unknown][]) {
  const pedidos: { url: string; corpo: string }[] = [];
  const buscar = async (url: string, init?: RequestInit) => {
    pedidos.push({ url, corpo: String(init?.body) });
    const [status, corpo] = respostas[Math.min(pedidos.length - 1, respostas.length - 1)];
    return Response.json(corpo, { status });
  };
  return { pedidos, buscar };
}
const parte = (terminou: boolean) => ({ terminou, visitas: 10, puladas: 1, vendas: 2 });

test("repete até terminar e soma o que cada chamada fez", async () => {
  const s = servidor([[200, parte(false)], [200, parte(true)]]);
  assert.deepEqual(await reprocessarTudo("loja-1", s.buscar), { ok: true, texto: "Reprocessado: 20 visitas e 4 vendas." });
  assert.equal(s.pedidos.length, 2);
  assert.deepEqual(s.pedidos[0], { url: "/api/admin/tenants/loja-1/jornada/reprocessar", corpo: '{"dias":90}' });
});

test("recusa e erro param na hora, com a mensagem da rota", async () => {
  const s = servidor([[409, { error: "Já há um reprocessamento em andamento." }]]);
  assert.deepEqual(await reprocessarTudo("loja-1", s.buscar), { ok: false, texto: "Já há um reprocessamento em andamento." });
  assert.equal(s.pedidos.length, 1);
  const cai = async () => {
    throw new Error("rede");
  };
  assert.equal((await reprocessarTudo("loja-1", cai)).ok, false);
});

test("tem teto de voltas e diz para clicar de novo", async () => {
  const s = servidor([[200, parte(false)]]);
  const r = await reprocessarTudo("loja-1", s.buscar, 3);
  assert.equal(s.pedidos.length, 3);
  assert.equal(r.ok, false);
  assert.match(r.texto, /de novo/);
});

test("a situação dos 90 dias: sem começar, fazendo, feito em dia de São Paulo e parado com o motivo", () => {
  const linha = { etapa: null as string | null, parou: false, ultimoOk: null as string | null, erro: null as string | null };
  assert.equal(situacaoDoReprocesso(null), "Começa em até 5 minutos");
  assert.equal(situacaoDoReprocesso(linha), "Começa em até 5 minutos", "a linha que só tem a trava");
  assert.equal(situacaoDoReprocesso({ ...linha, erro: "site_captures: 57014" }), "Tentando de novo");
  assert.equal(situacaoDoReprocesso({ ...linha, etapa: "chat", ultimoOk: "2026-12-24T12:00:00Z" }), "Fazendo");
  assert.equal(situacaoDoReprocesso({ ...linha, etapa: "fim", ultimoOk: "2026-12-25T02:00:00+00:00" }), "Feito em 24/12");
  assert.equal(situacaoDoReprocesso({ ...linha, etapa: "fim" }), "Feito");
  assert.equal(situacaoDoReprocesso({ ...linha, etapa: "site", parou: true, erro: "Não saiu do lugar." }), "Parou: Não saiu do lugar.");
});
