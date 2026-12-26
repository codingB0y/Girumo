import assert from "node:assert/strict";
import test from "node:test";

import { servirAdmin } from "@/test/admin-falso";

const DIA = 86_400_000;
const AGORA = Date.parse("2026-12-25T12:00:00.000Z");
const SUSPENSA = "99999999-9999-4999-8999-999999999991";
/** 1.001 encerradas ontem (uma página cheia e mais uma), duas suspensas mais antigas, uma encerrada hoje e uma ativa. */
const encerradas = Array.from({ length: 1001 }, (_, i) => ({
  id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, name: `Loja ${i}`, status: "canceled", closed_at: new Date(AGORA - DIA).toISOString(), suspended_at: null,
}));
const mundo = servirAdmin({
  organizations: [
    ...encerradas,
    { id: SUSPENSA, tenant_id: SUSPENSA, name: "Suspensa", status: "suspended", closed_at: new Date(AGORA - 2 * DIA).toISOString() },
    // Nós a suspendemos, e o dono apagou a conta depois: o status diz que foi ele.
    { id: "99999999-9999-4999-8999-999999999994", name: "Suspensa antes", status: "canceled", closed_at: new Date(AGORA - 1.5 * DIA).toISOString(), suspended_at: new Date(AGORA - 1.5 * DIA).toISOString() },
    { id: "99999999-9999-4999-8999-999999999992", name: "De hoje", status: "canceled", closed_at: new Date(AGORA).toISOString() },
    { id: "99999999-9999-4999-8999-999999999993", name: "Ativa", status: "active", closed_at: null },
  ],
});

test("lojasEncerradasAte: todas as encerradas até a data, além do teto de 1.000 do PostgREST, a mais antiga primeiro", async () => {
  const { lojasEncerradasAte } = await import("./encerramentos");
  const lojas = await lojasEncerradasAte(new Date(AGORA - DIA));
  assert.equal(lojas.length, 1003);
  assert.equal(new Set(lojas.map((l) => l.id)).size, 1003);
  assert.deepEqual(lojas.slice(0, 2).map((l) => [l.nome, l.suspensa, l.encerradaEm.getTime()]), [["Suspensa", true, AGORA - 2 * DIA], ["Suspensa antes", true, AGORA - 1.5 * DIA]]);
  assert.ok(lojas.slice(2).every((l) => !l.suspensa && l.nome.startsWith("Loja ")));
});

test("reativarLoja: volta só ela; a que começou a ser apagada o banco recusa, a que já saiu não volta, e as duas coisas são ditas", async () => {
  const { reativarLoja } = await import("./encerramentos");
  const filtros: Record<string, string>[] = [];
  mundo.recusar = ({ url }) => (filtros.push(Object.fromEntries(url.searchParams)), false);
  assert.equal(await reativarLoja(SUSPENSA), null);
  assert.deepEqual(filtros, [{ id: `eq.${SUSPENSA}`, tenant_id: `eq.${SUSPENSA}`, select: "id" }]);
  assert.deepEqual(mundo.escritas, [{ metodo: "PATCH", tabela: "organizations", corpo: { status: "active", suspended_at: null } }]);
  assert.deepEqual(await reativarLoja("99999999-9999-4999-8999-999999999990"), { status: 404, mensagem: "Loja não encontrada." });

  mundo.recusar = () => ({ code: "EN002", message: "loja sendo apagada: nao volta a active" });
  assert.deepEqual(await reativarLoja(SUSPENSA), { status: 409, mensagem: "Esta loja começou a ser apagada, e o que saiu não volta. Exclua de novo para terminar." });
  mundo.recusar = () => ({ code: "XX000", message: "fora" });
  assert.deepEqual(await reativarLoja(SUSPENSA), { status: 500, mensagem: "fora" });
});
