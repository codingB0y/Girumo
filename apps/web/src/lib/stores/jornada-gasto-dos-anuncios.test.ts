import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, mock, test } from "node:test";

import type { RelatorioAnuncios } from "@/lib/resultados/relatorio-anuncios";

import { relatorioComGastoDaJornada } from "./jornada-gasto-dos-anuncios";

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const PERIODO = { de: "2026-12-01", ate: "2026-12-20" };
const RELATORIO: RelatorioAnuncios = {
  periodo: PERIODO,
  total: { cadastros: 0, foram: 0, entraram: 0, ja_membros: 0, compradores: 0, pedidos: 0, vendido: 0, gasto: 0 },
  linhas: [], por_origem: [], por_dia: [], fora: { entradas_sem_cadastro: 0, pedidos_sem_origem: 0, vendido_sem_origem: 0 },
};

let conversas: [number, unknown] = [200, []];
let ligadas: unknown[] = [];
const pedidos: { funcao: string; ordem: string | null; corpo: unknown }[] = [];
const servidor = createServer((req, res) => {
  let bruto = "";
  req.on("data", (parte: Buffer) => (bruto += parte));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://x");
    const funcao = url.pathname.split("/").pop() ?? "";
    pedidos.push({ funcao, ordem: url.searchParams.get("order"), corpo: JSON.parse(bruto) });
    const [status, dados] = funcao === "journey_spend" ? [200, [{ campaign: "Natal", cost: "10.00" }]]
      : funcao === "journey_rel_match" ? [200, ligadas] : conversas;
    res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(dados));
  });
});
before(async () => {
  await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", ok));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-de-teste";
});
after(() => servidor.close());

test("as conversas lidas entram ao lado do gasto", async () => {
  conversas = [200, [{ platform: "meta", campaign_id: "1", campaign: "Natal", ad_id: null, conversations: "7" }]];
  const r = await relatorioComGastoDaJornada(LOJA, PERIODO, RELATORIO);
  assert.equal(r.total.gasto, 10);
  assert.equal(r.total.conversas, 7);
  assert.equal(r.linhas[0].conversas, 7);
});

test("os números do link vão junto do texto, e a resposta liga o gasto à linha", async () => {
  conversas = [200, []];
  const conjunto = "120210000000000021";
  const linha = (nivel: "campanha" | "anuncio", cadastros: number, termo: string | null = null): RelatorioAnuncios["linhas"][number] => ({
    nivel, campanha: "promo", conjunto: termo, anuncio: null, cadastros, foram: 0, entraram: 0, ja_membros: 0, compradores: 0,
    pedidos: 0, vendido: 0, gasto: null,
  });
  ligadas = [
    { numeros: "", texto: "promo", numero: "", campanha: null },
    { numeros: conjunto, texto: "promo", numero: conjunto, campanha: "Natal" },
  ];
  pedidos.length = 0;
  const r = await relatorioComGastoDaJornada(LOJA, PERIODO, {
    ...RELATORIO, linhas: [linha("campanha", 3), linha("anuncio", 2, conjunto), linha("anuncio", 1, "Público frio")],
  });
  assert.deepEqual(r.linhas.map((l) => [l.campanha, l.gasto]), [["promo", 10], ["promo", null], ["promo", null]]);
  // A ordem precisa ser de linha única: é por ela que as páginas de 1.000 não repetem nem pulam par.
  assert.deepEqual(pedidos.filter((p) => p.funcao === "journey_rel_match"), [{
    funcao: "journey_rel_match", ordem: "texto.asc,numeros.asc",
    corpo: { p_tenant: LOJA, p_numeros: [conjunto, ""], p_textos: ["promo", "promo"] },
  }]);
});

test("período sem cadastro com campanha: a função que liga nem é chamada", async () => {
  pedidos.length = 0;
  await relatorioComGastoDaJornada(LOJA, PERIODO, RELATORIO);
  assert.deepEqual(pedidos.map((p) => p.funcao).sort(), ["journey_spend", "journey_spend_conversations"]);
});

test("leitura das conversas que falha não derruba o gasto, e o log leva só a loja e o código", async () => {
  conversas = [404, { code: "PGRST202", message: "texto que não pode ir para o log" }];
  const log = mock.method(console, "error", () => {});
  const r = await relatorioComGastoDaJornada(LOJA, PERIODO, RELATORIO);
  assert.equal(r.total.gasto, 10);
  assert.equal("conversas" in r.total, false);
  assert.deepEqual(log.mock.calls.map((c) => c.arguments), [[`[jornada] conversas ${LOJA}: journey_spend_conversations: PGRST202`]]);
  log.mock.restore();
});
