// apps/web/src/lib/stores/chat-instalacao.test.ts
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { dadosDaInstalacao, montarInstalacao } from "./chat-instalacao";

/** A loja "loja-b" contra um PostgREST de mentira. Dados inventados. */
const chamadas: Chamada[] = [];
let tabelas: Record<string, Resposta> = {};
const mundo = servirRastreio({ chamadas, papel: () => "owner", tabelas: () => tabelas });

const CHAT = "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a";
const COM_PIXEL = "3f0c9a2e-1b4d-4c6e-8a7f-0d1e2f3a4b5c";
const SEM_PIXEL = "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b";
const LINK = "7a6b5c4d-3e2f-4a1b-9c8d-7e6f5a4b3c2d";
const TOKEN = "a".repeat(60);
const meta = (m: Record<string, unknown>) => ({ settings: { integracoes: { meta: m } } });

const CAMPANHAS = [
  {
    id: COM_PIXEL,
    tenant_id: "loja-b",
    name: "Campanha Exemplo",
    slug: "campanha-exemplo",
    metadata: meta({ pixel_id: "000000000000000", capi_token: TOKEN, evento: "Lead", enviar_no_link: true }),
  },
  { id: SEM_PIXEL, tenant_id: "loja-b", name: "Outra Campanha", slug: "outra-campanha", metadata: meta({ pixel_id: "000000000000000" }) },
];

const daLoja = (c: Chamada) => c.url.searchParams.get("tenant_id") === "eq.loja-b";

beforeEach(() => {
  chamadas.length = 0;
  tabelas = {
    "GET /rest/v1/campaign_groups": (c: Chamada) => ({ status: 200, corpo: daLoja(c) ? CAMPANHAS : [] }),
    "GET /rest/v1/tracked_links": (c: Chamada) => ({
      status: 200,
      corpo: daLoja(c)
        ? [
            { id: LINK, slug: "campanha-exemplo", campaign_group_id: COM_PIXEL },
            // Mesmo slug de campanha, mas de outra campanha: não é o mestre.
            { id: "1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e", slug: "outra-campanha", campaign_group_id: COM_PIXEL },
          ]
        : [],
    }),
    "GET /rest/v1/chat_sessions": (c: Chamada) => {
      // `in.(a,b)`: o supabase-js só põe aspas em valor com vírgula ou parêntese.
      const origens = (c.url.searchParams.get("embed_origin") ?? "").replace(/^in\.\(|\)$/g, "").split(",");
      const doChat = daLoja(c) && c.url.searchParams.get("flow_id") === `eq.${CHAT}`;
      return { status: 200, corpo: doChat && origens.includes("https://loja-exemplo.com.br") ? [{ created_at: "2026-12-07T14:56:00.000Z" }] : [] };
    },
  };
});

test("dadosDaInstalacao: última conversa por site, campanhas com pixel e links mestres, tudo da loja", async () => {
  const r = await dadosDaInstalacao("loja-b", { id: CHAT, dominios: ["loja-exemplo.com.br", "outra.loja-exemplo.com.br"] });
  assert.deepEqual(r, {
    sites: [
      { dominio: "loja-exemplo.com.br", ultimaConversa: "2026-12-07T14:56:00.000Z" },
      { dominio: "outra.loja-exemplo.com.br", ultimaConversa: null },
    ],
    campanhasComPixel: [{ id: COM_PIXEL, nome: "Campanha Exemplo" }],
    links: [{ id: LINK, campanhaId: COM_PIXEL, nome: "Campanha Exemplo", mandaLeadNoLink: true }],
    googleAds: { contaDeServico: null },
  });
  const banco = mundo.doBanco();
  assert.ok(banco.length > 0);
  for (const c of banco) assert.equal(c.url.searchParams.get("tenant_id"), "eq.loja-b", c.url.pathname);
  const sessoes = banco.filter((c) => c.url.pathname === "/rest/v1/chat_sessions");
  assert.equal(sessoes.length, 2);
  for (const c of sessoes) {
    assert.equal(c.url.searchParams.get("flow_id"), `eq.${CHAT}`);
    assert.equal(c.url.searchParams.get("limit"), "1");
    assert.equal(c.url.searchParams.get("order"), "created_at.desc");
  }
  assert.equal(
    sessoes[0].url.searchParams.get("embed_origin"),
    "in.(https://loja-exemplo.com.br,https://www.loja-exemplo.com.br)",
  );
  assert.deepEqual(mundo.escritas(), []);
});

test("sem site e sem campanha: nenhuma consulta de sessão nem de link", async () => {
  tabelas["GET /rest/v1/campaign_groups"] = [];
  const r = await dadosDaInstalacao("loja-b", { id: CHAT, dominios: [] });
  assert.deepEqual(r, { sites: [], campanhasComPixel: [], links: [], googleAds: { contaDeServico: null } });
  assert.deepEqual(mundo.doBanco().map((c) => c.url.pathname), ["/rest/v1/campaign_groups"]);
});

test("montarInstalacao: Lead no link só com pixel, envio no link e evento Lead", () => {
  const com = (m: Record<string, unknown>) =>
    montarInstalacao([{ id: COM_PIXEL, name: "Campanha Exemplo", metadata: meta(m) }], [{ id: LINK, slug: "s", campaign_group_id: COM_PIXEL }], [])
      .links[0].mandaLeadNoLink;
  assert.equal(com({ pixel_id: "000000000000000", evento: "Lead", enviar_no_link: true }), true);
  assert.equal(com({ pixel_id: "000000000000000", evento: "Lead", enviar_no_link: false }), false);
  assert.equal(com({ pixel_id: "000000000000000", evento: "Contact", enviar_no_link: true }), false);
  assert.equal(com({ evento: "Lead", enviar_no_link: true }), false);
  // Link mestre de campanha que não está na lista (apagada): fica de fora.
  assert.deepEqual(montarInstalacao([], [{ id: LINK, slug: "s", campaign_group_id: COM_PIXEL }], []).links, []);
});
