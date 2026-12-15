import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { MENSAGEM_BLOQUEIO } from "@/lib/auth/modulos";
import { MODELOS } from "@/lib/chat/modelos";
import { CHAT_DISABLED } from "@/lib/chat/painel-api";
import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { GET } from "./route";

/** A aba Instalar contra um PostgREST de mentira. O chat é da "loja-b"; a "loja-c" é a outra loja. Dados inventados. */

const chamadas: Chamada[] = [];
let papel = "owner";
let tabelas: Record<string, Resposta> = {};
const mundo = servirRastreio({ chamadas, papel: () => papel, tabelas: () => tabelas });

const CHAT = "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a";
const PUBLICO = "gw_abcdefgh12345678";
const CAMPANHA = "3f0c9a2e-1b4d-4c6e-8a7f-0d1e2f3a4b5c";
const LINK = "7a6b5c4d-3e2f-4a1b-9c8d-7e6f5a4b3c2d";

const CHAT_DA_LOJA = {
  id: CHAT,
  public_id: PUBLICO,
  name: "Chat da Loja Exemplo",
  status: "published",
  draft: MODELOS[1].roteiro,
  published_version: 1,
  appearance: {},
  settings: {},
  allowed_domains: ["loja-exemplo.com.br"],
  campaign_id: null,
  rev: 7,
  created_at: "2026-12-01T12:00:00.000Z",
  updated_at: "2026-12-01T12:00:00.000Z",
};

const daLoja = (c: Chamada, loja = "loja-b") => c.url.searchParams.get("tenant_id") === `eq.${loja}`;

function mundoDaLoja(o: { ligado?: boolean } = {}): Record<string, Resposta> {
  return {
    "GET /rest/v1/tenant_settings": [{ chat_enabled: o.ligado ?? true }],
    "GET /rest/v1/chat_flows": (c: Chamada) => ({
      status: 200,
      corpo: daLoja(c) && c.url.searchParams.get("id") === `eq.${CHAT}` ? [CHAT_DA_LOJA] : [],
    }),
    "GET /rest/v1/campaign_groups": (c: Chamada) => ({
      status: 200,
      corpo: daLoja(c)
        ? [
            {
              id: CAMPANHA,
              tenant_id: "loja-b",
              name: "Campanha Exemplo",
              slug: "campanha-exemplo",
              metadata: {
                settings: {
                  integracoes: { meta: { pixel_id: "000000000000000", capi_token: "a".repeat(60), evento: "Lead", enviar_no_link: false } },
                },
              },
            },
          ]
        : [],
    }),
    "GET /rest/v1/tracked_links": (c: Chamada) => ({
      status: 200,
      corpo: daLoja(c) ? [{ id: LINK, slug: "campanha-exemplo", campaign_group_id: CAMPANHA }] : [],
    }),
    "GET /rest/v1/chat_sessions": (c: Chamada) => ({
      status: 200,
      corpo: daLoja(c) && c.url.searchParams.get("flow_id") === `eq.${CHAT}` ? [{ created_at: "2026-12-07T14:56:00.000Z" }] : [],
    }),
  };
}

beforeEach(() => {
  chamadas.length = 0;
  papel = "owner";
  tabelas = mundoDaLoja();
});

const cabecalhos = (loja = "loja-b") => ({ authorization: "Bearer token-falso", "x-tenant-id": loja });
const ler = (id = CHAT, loja?: string) =>
  GET(new Request(`http://girumo.test/api/chat-do-site/${id}/instalacao`, { headers: cabecalhos(loja) }), {
    params: Promise.resolve({ id }),
  });
const leituras = (tabela: string) => mundo.doBanco().filter((c) => c.url.pathname === `/rest/v1/${tabela}`);

test("dono: sites com a última conversa, campanhas com pixel e links, sem escrita", async () => {
  const r = await ler();
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual(await r.json(), {
    sites: [{ dominio: "loja-exemplo.com.br", ultimaConversa: "2026-12-07T14:56:00.000Z" }],
    campanhasComPixel: [{ id: CAMPANHA, nome: "Campanha Exemplo" }],
    links: [{ id: LINK, campanhaId: CAMPANHA, nome: "Campanha Exemplo", mandaLeadNoLink: false }],
    googleAds: { contaDeServico: null },
  });
  for (const tabela of ["chat_flows", "chat_sessions", "campaign_groups", "tracked_links"]) {
    assert.ok(leituras(tabela).length > 0, tabela);
    for (const c of leituras(tabela)) assert.equal(c.url.searchParams.get("tenant_id"), "eq.loja-b", tabela);
  }
  assert.deepEqual(mundo.escritas(), []);
});

test("chat de outra loja ou id malformado: 404 sem ler sessões, campanhas nem links", async () => {
  for (const r of [await ler(CHAT, "loja-c"), await ler("1")]) {
    assert.equal(r.status, 404);
    assert.deepEqual(await r.json(), { error: "Chat não encontrado." });
  }
  for (const tabela of ["chat_sessions", "campaign_groups", "tracked_links"]) assert.deepEqual(leituras(tabela), [], tabela);
  assert.deepEqual(mundo.escritas(), []);
});

test("módulo desligado: 403 chat_disabled sem ler o chat", async () => {
  tabelas = mundoDaLoja({ ligado: false });
  const r = await ler();
  assert.equal(r.status, 403);
  assert.deepEqual(await r.json(), CHAT_DISABLED);
  assert.deepEqual(leituras("chat_flows"), []);
});

test("vendedora: 403 do mapa, sem consulta", async () => {
  papel = "seller";
  const r = await ler();
  assert.equal(r.status, 403);
  assert.equal(await r.text(), MENSAGEM_BLOQUEIO);
  assert.deepEqual(mundo.doBanco(), []);
});

test("operação lê também", async () => {
  papel = "operator";
  assert.equal((await ler()).status, 200);
});

test("googleAds: devolve o e-mail da conta de serviço quando há credencial, nunca a chave; sem credencial, null", async () => {
  const email = "girumo-teste@projeto-exemplo.iam.gserviceaccount.com";
  const antes = process.env.GOOGLE_ADS_SERVICE_ACCOUNT_JSON;
  try {
    process.env.GOOGLE_ADS_SERVICE_ACCOUNT_JSON = JSON.stringify({
      client_email: email,
      private_key: "-----BEGIN PRIVATE KEY-----\nchave-falsa-do-teste\n-----END PRIVATE KEY-----\n",
    });
    const r = await ler();
    const texto = await r.text();
    assert.equal(r.status, 200);
    assert.deepEqual((JSON.parse(texto) as { googleAds: unknown }).googleAds, { contaDeServico: email });
    assert.ok(!texto.includes("PRIVATE") && !texto.includes("chave-falsa"));

    process.env.GOOGLE_ADS_SERVICE_ACCOUNT_JSON = "{ inválido";
    assert.deepEqual(((await (await ler()).json()) as { googleAds: unknown }).googleAds, { contaDeServico: null });
    delete process.env.GOOGLE_ADS_SERVICE_ACCOUNT_JSON;
    assert.deepEqual(((await (await ler()).json()) as { googleAds: unknown }).googleAds, { contaDeServico: null });
  } finally {
    if (antes === undefined) delete process.env.GOOGLE_ADS_SERVICE_ACCOUNT_JSON;
    else process.env.GOOGLE_ADS_SERVICE_ACCOUNT_JSON = antes;
  }
});
