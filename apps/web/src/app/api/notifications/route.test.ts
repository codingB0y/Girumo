import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { selar, chaveDeIntegracoes } from "@/lib/security/secret-box";
import { servirRastreio, type Chamada } from "@/test/rastreio-painel-falso";

import { GET, PATCH } from "./route";

/** Quem vê o aviso de gasto, contra um PostgREST de mentira. Dados inventados. */

const chamadas: Chamada[] = [];
let papel = "owner";
let linhas: Record<string, unknown>[] = [];
const { doBanco } = servirRastreio({
  chamadas,
  papel: () => papel,
  tabelas: () => ({ "GET /rest/v1/notifications": linhas, "PATCH /rest/v1/notifications": [] }),
});

const LOJA = "loja-b";
const SEM_GASTO = "(href.is.null,href.not.like.*aviso=gasto_*)";
const href = (aviso: string) => `/painel/resultados?periodo=7d&aviso=${aviso}&obj=meta-1`;

beforeEach(() => {
  chamadas.length = 0;
  papel = "owner";
  process.env.INTEGRATIONS_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  const chave = chaveDeIntegracoes()!;
  linhas = [
    { id: "1", href: href("gasto_sem_venda"), body: selar("Vitrine gastou R$ 60.", `aviso:${LOJA}:gasto_sem_venda`, chave) },
    // Selado para outra loja: não abre.
    { id: "2", href: href("gasto_sem_contato"), body: selar("R$ 99", "aviso:outra:gasto_sem_contato", chave) },
    { id: "3", href: href("gasto_sem_contato"), body: "Vitrine gastou nos últimos 3 dias." },
    { id: "4", href: null, body: "v1.texto de outro aviso" },
  ];
});

const pedir = (corpo?: unknown) =>
  new Request("http://painel.test/api/notifications", {
    method: corpo === undefined ? "GET" : "PATCH",
    headers: { authorization: "Bearer sessao", "content-type": "application/json" },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
const corpos = async () => ((await (await GET(pedir())).json()) as { body: string | null }[]).map((n) => n.body);

for (const quem of ["owner", "admin"]) {
  test(`${quem} recebe o corpo aberto, e nunca a cifra`, async () => {
    papel = quem;
    assert.deepEqual(await corpos(), ["Vitrine gastou R$ 60.", null, "Vitrine gastou nos últimos 3 dias.", "v1.texto de outro aviso"]);
    assert.equal(doBanco()[0].url.searchParams.get("or"), null);
  });
}

test("sem a chave, o corpo selado sai nulo", async () => {
  delete process.env.INTEGRATIONS_ENCRYPTION_KEY;
  assert.deepEqual((await corpos()).slice(0, 2), [null, null]);
});

for (const quem of ["operator", "seller", "qualquer"]) {
  test(`${quem}: a consulta já exclui o aviso de gasto, e marcar como lido não toca nele`, async () => {
    papel = quem;
    // A vendedora pode parar antes, no guard de módulo; se passar, o filtro vale igual.
    const barrada = (e: unknown) => e as Response;
    const r = await GET(pedir()).catch(barrada);
    if (r.ok) {
      assert.equal(doBanco()[0].url.searchParams.get("or"), SEM_GASTO);
      assert.equal(doBanco()[0].url.searchParams.get("tenant_id"), `eq.${LOJA}`);
      // Linha que o banco de mentira devolve assim mesmo sai fechada para quem não pode.
      assert.ok(((await r.json()) as { body: string | null }[]).every((n) => !n.body?.includes("R$")));
    }
    for (const corpo of [{ markAll: true }, { ids: ["1"] }]) {
      chamadas.length = 0;
      const p = await PATCH(pedir(corpo)).catch(barrada);
      if (p.ok) assert.equal(doBanco()[0].url.searchParams.get("or"), SEM_GASTO);
      else assert.deepEqual(doBanco(), []);
    }
  });
}

test("dono marca tudo sem filtro", async () => {
  assert.equal((await PATCH(pedir({ markAll: true }))).status, 200);
  assert.equal(doBanco()[0].url.searchParams.get("or"), null);
});
