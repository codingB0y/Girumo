import assert from "node:assert/strict";
import test from "node:test";

import { servirAdmin } from "@/test/admin-falso";

const DIA = 86_400_000;
const AGORA = Date.parse("2026-12-25T12:00:00.000Z");
/** 1.001 encerradas ontem (uma página cheia e mais uma), uma suspensa mais antiga, uma encerrada hoje e uma ativa. */
const encerradas = Array.from({ length: 1001 }, (_, i) => ({
  id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, name: `Loja ${i}`, status: "canceled", closed_at: new Date(AGORA - DIA).toISOString(),
}));
const mundo = servirAdmin({
  organizations: [
    ...encerradas,
    { id: "99999999-9999-4999-8999-999999999991", name: "Suspensa", status: "suspended", closed_at: new Date(AGORA - 2 * DIA).toISOString() },
    { id: "99999999-9999-4999-8999-999999999992", name: "De hoje", status: "canceled", closed_at: new Date(AGORA).toISOString() },
    { id: "99999999-9999-4999-8999-999999999993", name: "Ativa", status: "active", closed_at: null },
  ],
});

test("lojasEncerradasAte: todas as encerradas até a data, além do teto de 1.000 do PostgREST, a mais antiga primeiro", async () => {
  const { lojasEncerradasAte } = await import("./encerramentos");
  const lojas = await lojasEncerradasAte(new Date(AGORA - DIA));
  assert.equal(lojas.length, 1002);
  assert.equal(new Set(lojas.map((l) => l.id)).size, 1002);
  assert.deepEqual([lojas[0].nome, lojas[0].suspensa, lojas[0].encerradaEm.getTime()], ["Suspensa", true, AGORA - 2 * DIA]);
  assert.ok(lojas.slice(1).every((l) => !l.suspensa && l.nome.startsWith("Loja ")));
});

test("reativarLoja: volta só ela; a que começou a ser apagada o banco recusa, e isso é dito com todas as letras", async () => {
  const { reativarLoja } = await import("./encerramentos");
  const LOJA = "99999999-9999-4999-8999-999999999991";
  const filtros: Record<string, string>[] = [];
  mundo.recusar = ({ url }) => (filtros.push(Object.fromEntries(url.searchParams)), false);
  assert.equal(await reativarLoja(LOJA), null);
  assert.deepEqual([filtros, mundo.escritas], [[{ id: `eq.${LOJA}`, tenant_id: `eq.${LOJA}` }], [{ metodo: "PATCH", tabela: "organizations", corpo: { status: "active", suspended_at: null } }]]);

  mundo.recusar = () => ({ code: "EN002", message: "loja sendo apagada: nao volta a active" });
  assert.deepEqual(await reativarLoja(LOJA), { emExclusao: true, mensagem: "Esta loja começou a ser apagada, e o que saiu não volta. Exclua de novo para terminar." });
  mundo.recusar = () => ({ code: "XX000", message: "fora" });
  assert.deepEqual(await reativarLoja(LOJA), { emExclusao: false, mensagem: "fora" });
});
