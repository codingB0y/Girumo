import assert from "node:assert/strict";
import { test } from "node:test";

import { ancestraisDoChat } from "@/lib/chat/dominios";
import type { DadosDoChat } from "@/lib/chat/tipos";
import { VERSAO_DO_WIDGET } from "@/lib/chat/widget/versao.gerada";
import type { ChatPublicado } from "@/lib/stores/chat-flows";

import { responderDocumento, type DepsDoDocumento } from "./rota-publica";

/** `responderDocumento` com store, token e relógio trocados por funções (`DepsDoDocumento`). */

const ID = "gw_0123456789abcdef";
const OUTRO = "gw_fedcba9876543210";
const AGORA = new Date("2026-12-07T15:00:00Z");
const NUMERO = "+5511900000000";
const CACHE_PUBLICO = "public, max-age=0, s-maxage=60, stale-while-revalidate=300";

function chat(over: Partial<ChatPublicado> = {}): ChatPublicado {
  return {
    id: "3f2a1b4c-5d6e-4f70-8a91-b2c3d4e5f607",
    tenantId: "loja-a",
    publicId: ID,
    versao: 3,
    roteiro: {
      v: 1,
      start: "w1",
      nodes: [
        { id: "w1", type: "campo", field: "whatsapp", text: "Qual o seu WhatsApp?", label: "WhatsApp" },
        { id: "f1", type: "fim", result: "qualificado", name: "Lojista", text: "Pronto!", tag: "quente", code: "AT-Q" },
      ],
      edges: [{ from: "w1", out: "next", to: "f1" }],
    },
    aparencia: {
      nome: "",
      linha: "Atendimento",
      foto: null,
      cores: { topo: "#075E54", botoes: "#25D366", respostas: "#DCF8C6" },
      letra: "sistema",
      balao: { ligado: true, texto: "", lado: "direita", abrirSozinhoSeg: null, telaCheiaNoCelular: true },
    },
    ajustes: {
      destino: { tipo: "whatsapp", numero: NUMERO },
      deepLink: true,
      abrirWhatsappSozinho: true,
      reconhecerRetorno: false,
      horario: "Seg a sex, 9h às 18h",
      pixel: { navegador: true, servidor: false },
      googleAds: { conta: "1234567890", conversao: "987654321" },
      privacidadeUrl: "https://loja-exemplo.com.br/privacidade",
    },
    dominios: ["loja-exemplo.com.br"],
    campaignId: null,
    nomeDaLoja: "Loja Exemplo",
    ...over,
  };
}

type Opcoes = { publicado?: ChatPublicado | null | Error; rascunho?: ChatPublicado | null | Error; tokens?: Record<string, { chat: string; versao: number; teste: boolean }> };

function cenario(o: Opcoes & { paginas?: string[] | Error } = {}) {
  const chamadas: string[] = [];
  const assinados: { chat: string; versao: number; teste: boolean; validade: Date }[] = [];
  const valor = (v: ChatPublicado | null | Error | undefined, padrao: ChatPublicado | null): ChatPublicado | null => {
    if (v instanceof Error) throw v;
    return v === undefined ? padrao : v;
  };
  const deps: DepsDoDocumento = {
    publicado: async (id) => {
      chamadas.push(`publicado:${id}`);
      return valor(o.publicado, chat());
    },
    paraTeste: async (id) => {
      chamadas.push(`teste:${id}`);
      return valor(o.rascunho, chat({ versao: 0 }));
    },
    lerToken: (token, agora) => {
      chamadas.push(`token:${token}:${agora?.toISOString()}`);
      return o.tokens?.[token] ?? null;
    },
    origensDasPaginas: async () => {
      if (o.paginas instanceof Error) throw o.paginas;
      return o.paginas ?? [];
    },
    assinarToken: (t) => {
      assinados.push(t);
      return `assinado-${assinados.length}`;
    },
    agora: () => AGORA,
  };
  return { deps, chamadas, assinados };
}

function pedido(caminho: string, i: { metodo?: string; host?: string } = {}): Request {
  return new Request(`https://www.girumo.com.br${caminho}`, { method: i.metodo ?? "GET", headers: { host: i.host ?? "www.girumo.com.br" } });
}

function dadosDe(html: string): DadosDoChat {
  const m = /<script type="application\/json" id="gw-dados">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(m, "bloco gw-dados não encontrado");
  return JSON.parse(m[1]) as DadosDoChat;
}

const ancestrais = (res: Response): string =>
  (res.headers.get("content-security-policy") ?? "").split("; ").find((d) => d.startsWith("frame-ancestors ")) ?? "";

test("publicado: 200, cache de 60 s na CDN, CSP com os sites do chat, sem X-Frame-Options", async () => {
  const { deps, chamadas, assinados } = cenario();
  const res = await responderDocumento(pedido(`/chat/${ID}`), ID, deps);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal(res.headers.get("x-robots-tag"), "noindex");
  assert.equal(res.headers.get("cache-control"), CACHE_PUBLICO);
  assert.equal(res.headers.get("x-frame-options"), null);
  assert.ok(res.headers.get("content-security-policy")?.startsWith("default-src 'none'; script-src 'self'; style-src 'self'; "));
  assert.equal(ancestrais(res), `frame-ancestors ${ancestraisDoChat(["loja-exemplo.com.br"]).join(" ")}`);
  assert.ok(ancestrais(res).includes("https://loja-exemplo.com.br"));
  assert.deepEqual(chamadas, [`publicado:${ID}`]);
  // O token do documento: daquele chat, da versão publicada, 24 h.
  assert.deepEqual(assinados, [{ chat: ID, versao: 3, teste: false, validade: new Date("2026-12-08T15:00:00Z") }]);

  const html = await res.text();
  assert.ok(html.includes(`<script src="/chat/c.js?v=${VERSAO_DO_WIDGET}" defer></script>`));
  assert.ok(html.includes(`<link rel="stylesheet" href="/chat/c.css?v=${VERSAO_DO_WIDGET}">`));
  const c = chat();
  assert.deepEqual(dadosDe(html), {
    chat: ID,
    versao: 3,
    token: "assinado-1",
    teste: false,
    roteiro: c.roteiro,
    aparencia: c.aparencia,
    loja: "Loja Exemplo",
    destino: "whatsapp",
    abrirWhatsappSozinho: true,
    reconhecerRetorno: false,
    horario: "Seg a sex, 9h às 18h",
    pixel: true,
    privacidadeUrl: "https://loja-exemplo.com.br/privacidade",
  });
});

test("frame-ancestors: a página no ar que usa o chat acrescenta a própria origem e o domínio de links aos sites da lista", async () => {
  const lista = ancestraisDoChat(["loja-exemplo.com.br"]).join(" ");
  const pagina = ["'self'", "https://links.loja-exemplo.com.br"];
  const casos: [string, Parameters<typeof cenario>[0], string][] = [
    ["página no ar usa o chat", { paginas: pagina }, `${lista} 'self' https://links.loja-exemplo.com.br`],
    ["sem página que use", {}, lista],
    ["sem lista, com página", { publicado: chat({ dominios: [] }), paginas: pagina }, pagina.join(" ")],
    ["sem lista nem página", { publicado: chat({ dominios: [] }) }, "'none'"],
  ];
  for (const [nome, o, esperado] of casos) {
    const res = await responderDocumento(pedido(`/chat/${ID}`), ID, cenario(o).deps);
    assert.equal(ancestrais(res), `frame-ancestors ${esperado}`, nome);
  }
});

test("leitura das páginas falhou: o chat segue abrindo nos sites da lista, sem a Girumo e sem ir para a CDN", async (t) => {
  t.mock.method(console, "error", () => undefined);
  const res = await responderDocumento(pedido(`/chat/${ID}`), ID, cenario({ paginas: new Error("banco fora") }).deps);
  assert.equal(res.status, 200);
  assert.equal(ancestrais(res), `frame-ancestors ${ancestraisDoChat(["loja-exemplo.com.br"]).join(" ")}`);
  assert.equal(res.headers.get("cache-control"), "no-store");
});

test("o ajuste do Google Ads (conta e conversão) não vai no documento para o navegador", async () => {
  const { deps } = cenario();
  const html = await (await responderDocumento(pedido(`/chat/${ID}`), ID, deps)).text();
  assert.ok(!html.includes("googleAds"));
  assert.ok(!html.includes("1234567890"));
  assert.ok(!html.includes("987654321"));
});

test("o número da vendedora, a loja e a campanha não vão no documento", async () => {
  const { deps } = cenario({ publicado: chat({ campaignId: "9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a" }) });
  const html = await (await responderDocumento(pedido(`/chat/${ID}`), ID, deps)).text();
  for (const segredo of ["5511900000000", "loja-a", "3f2a1b4c-5d6e-4f70-8a91-b2c3d4e5f607", "9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a", "deepLink", "servidor"]) {
    assert.equal(html.includes(segredo), false, segredo);
  }
});

test("chat sem site autorizado: abre direto, mas ninguém embute", async () => {
  const { deps } = cenario({ publicado: chat({ dominios: [] }) });
  const res = await responderDocumento(pedido(`/chat/${ID}`), ID, deps);
  assert.equal(res.status, 200);
  assert.equal(ancestrais(res), "frame-ancestors 'none'");
});

test("404: id fora do formato nem consulta; chat que não existe, rascunho, pausado ou loja sem liberação", async () => {
  for (const ruim of ["abc", "gw_0123456789ABCDEF", "gw_0123456789abcde", `${ID}x`, "w.js"]) {
    const { deps, chamadas } = cenario();
    const res = await responderDocumento(pedido(`/chat/${ruim}`), ruim, deps);
    assert.equal(res.status, 404, ruim);
    assert.deepEqual(chamadas, [], ruim);
  }
  // A store devolve null para rascunho, pausado e loja sem `chat_enabled` (PR 3).
  const { deps, assinados } = cenario({ publicado: null });
  const res = await responderDocumento(pedido(`/chat/${ID}`), ID, deps);
  assert.equal(res.status, 404);
  assert.equal(await res.text(), "");
  assert.equal(res.headers.get("cache-control"), CACHE_PUBLICO);
  assert.equal(res.headers.get("x-robots-tag"), "noindex");
  assert.equal(ancestrais(res), "frame-ancestors 'none'");
  assert.equal(res.headers.get("x-frame-options"), null);
  assert.deepEqual(assinados, []);
  // Store que devolve outro chat: não vira documento.
  const trocado = cenario({ publicado: chat({ publicId: OUTRO }) });
  assert.equal((await responderDocumento(pedido(`/chat/${ID}`), ID, trocado.deps)).status, 404);
});

test("domínio do lojista: 404 sem consultar (o chat só mora nos hosts do Girumo)", async () => {
  const { deps, chamadas } = cenario();
  const res = await responderDocumento(pedido(`/chat/${ID}`, { host: "links.loja-exemplo.com.br" }), ID, deps);
  assert.equal(res.status, 404);
  assert.deepEqual(chamadas, []);
  // Preview da Vercel e dev local continuam abrindo.
  for (const host of ["girumo-git-main-time.vercel.app", "localhost:3000"]) {
    assert.equal((await responderDocumento(pedido(`/chat/${ID}`, { host }), ID, cenario().deps)).status, 200, host);
  }
});

test("teste: token daquele chat mostra o rascunho, sem cache, só no próprio site e no painel", async () => {
  const { deps, chamadas, assinados } = cenario({ tokens: { bom: { chat: ID, versao: 0, teste: true } } });
  const res = await responderDocumento(pedido(`/chat/${ID}?teste=bom`), ID, deps);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "private, no-store");
  assert.equal(ancestrais(res), "frame-ancestors 'self' https://app.girumo.com.br");
  assert.equal(res.headers.get("x-frame-options"), null);
  assert.deepEqual(chamadas, [`token:bom:${AGORA.toISOString()}`, `teste:${ID}`]);
  // Nenhum token novo: o documento devolve o que o painel assinou. Renovar a cada GET deixaria um link de teste
  // vazado abrir o rascunho para sempre; assim ele vence na hora que o painel marcou.
  assert.deepEqual(assinados, []);
  const dados = dadosDe(await res.text());
  assert.equal(dados.teste, true);
  assert.equal(dados.versao, 0);
  assert.equal(dados.token, "bom");
});

test("teste com token ruim é 404 sem cache e NUNCA cai no publicado", async () => {
  const tokens = { "de-outro": { chat: OUTRO, versao: 0, teste: true }, "de-visita": { chat: ID, versao: 3, teste: false } };
  for (const token of ["", "lixo", "de-outro", "de-visita"]) {
    const { deps, chamadas, assinados } = cenario({ tokens });
    const res = await responderDocumento(pedido(`/chat/${ID}?teste=${token}`), ID, deps);
    assert.equal(res.status, 404, token);
    assert.equal(await res.text(), "", token);
    assert.equal(res.headers.get("cache-control"), "private, no-store", token);
    assert.equal(ancestrais(res), "frame-ancestors 'none'", token);
    assert.equal(chamadas.some((c) => c.startsWith("publicado:") || c.startsWith("teste:")), false, token);
    assert.deepEqual(assinados, [], token);
  }
  // Token bom, mas o chat sumiu ou a loja perdeu a liberação.
  const sumiu = cenario({ tokens: { bom: { chat: ID, versao: 0, teste: true } }, rascunho: null });
  const res = await responderDocumento(pedido(`/chat/${ID}?teste=bom`), ID, sumiu.deps);
  assert.equal(res.status, 404);
  assert.equal(res.headers.get("cache-control"), "private, no-store");
});

test("banco fora: 503 de texto, sem cache e sem deixar embutir", async (t) => {
  t.mock.method(console, "error", () => {});
  const { deps } = cenario({ publicado: new Error("banco fora") });
  const res = await responderDocumento(pedido(`/chat/${ID}`), ID, deps);
  assert.equal(res.status, 503);
  assert.equal(res.headers.get("content-type"), "text/plain; charset=utf-8");
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(ancestrais(res), "frame-ancestors 'none'");
  assert.equal(await res.text(), "Não conseguimos abrir agora. Tente de novo em instantes.");
});

test("HEAD responde como o GET", async () => {
  const res = await responderDocumento(pedido(`/chat/${ID}`, { metodo: "HEAD" }), ID, cenario().deps);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), CACHE_PUBLICO);
});
