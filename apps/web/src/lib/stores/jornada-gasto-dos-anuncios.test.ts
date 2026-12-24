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
const servidor = createServer((req, res) => {
  req.resume();
  req.on("end", () => {
    const funcao = new URL(req.url ?? "/", "http://x").pathname.split("/").pop();
    const [status, dados] = funcao === "journey_spend" ? [200, [{ campaign: "Natal", cost: "10.00" }]] : conversas;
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

test("leitura das conversas que falha não derruba o gasto, e o log leva só a loja e o código", async () => {
  conversas = [404, { code: "PGRST202", message: "texto que não pode ir para o log" }];
  const log = mock.method(console, "error", () => {});
  const r = await relatorioComGastoDaJornada(LOJA, PERIODO, RELATORIO);
  assert.equal(r.total.gasto, 10);
  assert.equal("conversas" in r.total, false);
  assert.deepEqual(log.mock.calls.map((c) => c.arguments), [[`[jornada] conversas ${LOJA}: journey_spend_conversations: PGRST202`]]);
  log.mock.restore();
});
