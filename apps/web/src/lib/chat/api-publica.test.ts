import assert from "node:assert/strict";
import { test } from "node:test";

import { validarCampo } from "@/lib/chat/campos";
import { andar } from "@/lib/chat/motor";
import { montarResumo, TETO_DO_RESUMO } from "@/lib/chat/resumo";
import { AJUSTES_PADRAO, APARENCIA_PADRAO } from "@/lib/chat/schema";
import type { Ajustes, ChatFlow, Resumo } from "@/lib/chat/tipos";
import type { TokenDoChat } from "@/lib/chat/token";
import { whatsappSendLinks } from "@/lib/links/deep-link";
import { sha256Hex } from "@/lib/meta/dados-do-cliente";
import { hashIp } from "@/lib/pages/analytics";
import type { ChatPublicado } from "@/lib/stores/chat-flows";
import { ErroDeConclusao, type SessaoDoChat } from "@/lib/stores/chat-sessions";
import { marcaDaLoja } from "@/lib/stores/jornada-sites";

import { abrir, concluir, passo, type DepsDoChat } from "./api-publica";

// As três funções rodam com dublês no lugar do banco, do teto, do relógio e do Meta: o que se prova
// aqui é a ordem das conferências e o que cada pedido grava (ou deixa de gravar).

const LOJA = "11111111-1111-4111-8111-111111111111";
const CHAT_ID = "33333333-3333-4333-8333-333333333333";
const SESSAO = "44444444-4444-4444-8444-444444444444";
const EVENTO = "55555555-5555-4555-8555-555555555555";
const CAMPANHA = "66666666-6666-4666-8666-666666666666";
const CADASTRO = "77777777-7777-4777-8777-777777777777";
const PUBLICO = "gw_abcdefgh12345678";
const ORIGEM = "https://app.exemplo.test";
const AGORA = new Date("2026-12-06T12:00:00.000Z");

/** Publicado (versão 3): quem revende deixa nome e WhatsApp; uso próprio é desqualificado. */
const ROTEIRO: ChatFlow = {
  v: 1,
  start: "oi",
  nodes: [
    { id: "oi", type: "mensagem", text: "Olá! São só três perguntas." },
    {
      id: "perfil",
      type: "pergunta",
      text: "Você compra para revender?",
      label: "Perfil",
      options: [
        { id: "revenda", text: "Sim, tenho loja" },
        { id: "proprio", text: "Não, é para mim" },
      ],
    },
    { id: "nome", type: "campo", field: "nome", text: "Qual é o seu nome?", label: "Nome" },
    { id: "zap", type: "campo", field: "whatsapp", text: "E o seu WhatsApp?", label: "WhatsApp" },
    { id: "ok", type: "fim", result: "qualificado", name: "Lojista", text: "Pronto, {nome}!", tag: "lojista", code: "LOJ" },
    { id: "fora", type: "fim", result: "desqualificado", name: "Uso próprio", text: "Aqui o atendimento é só para lojistas." },
  ],
  edges: [
    { from: "oi", out: "next", to: "perfil" },
    { from: "perfil", out: "revenda", to: "nome" },
    { from: "perfil", out: "proprio", to: "fora" },
    { from: "nome", out: "next", to: "zap" },
    { from: "zap", out: "next", to: "ok" },
  ],
};

/** Versão 2, a que uma página aberta há horas ainda mostra: não tinha a pergunta de perfil. */
const ROTEIRO_ANTIGO: ChatFlow = {
  v: 1,
  start: "nome",
  nodes: ROTEIRO.nodes.filter((n) => n.id === "nome" || n.id === "zap" || n.id === "ok"),
  edges: ROTEIRO.edges.filter((e) => e.from === "nome" || e.from === "zap"),
};

/** O rascunho que a loja está testando: ganhou a opção "atacado", que o publicado não tem. */
const RASCUNHO: ChatFlow = {
  ...ROTEIRO,
  nodes: ROTEIRO.nodes.map((n) =>
    n.type === "pergunta" ? { ...n, options: [...n.options, { id: "atacado", text: "Compro no atacado" }] } : n,
  ),
  edges: [...ROTEIRO.edges, { from: "perfil", out: "atacado", to: "nome" }],
};

const CHAT: ChatPublicado = {
  id: CHAT_ID,
  tenantId: LOJA,
  publicId: PUBLICO,
  versao: 3,
  roteiro: ROTEIRO,
  aparencia: APARENCIA_PADRAO,
  ajustes: {
    ...AJUSTES_PADRAO,
    destino: { tipo: "whatsapp", numero: "+5511900000000" },
    deepLink: true,
    pixel: { navegador: true, servidor: true },
  },
  dominios: ["loja-exemplo.com.br"],
  campaignId: CAMPANHA,
  nomeDaLoja: "Loja Exemplo",
};

const TOKENS: Record<string, TokenDoChat> = {
  "t-publicado": { chat: PUBLICO, versao: 3, teste: false },
  "t-antigo": { chat: PUBLICO, versao: 2, teste: false },
  "t-sumido": { chat: PUBLICO, versao: 9, teste: false },
  "t-teste": { chat: PUBLICO, versao: 0, teste: true },
  "t-de-outro-chat": { chat: "gw_zzzzzzzzzzzzzzzz", versao: 3, teste: false },
};

type Chamada = [nome: string, ...args: unknown[]];

/** Tudo que grava no banco ou sai para o Meta. */
const ESCRITAS = [
  "abrirSessao",
  "registrarPasso",
  "marcarEvento",
  "concluirSessao",
  "depois",
  "enviarLead",
  "enviarConversaoGoogle",
  "jornadaChatAbriu",
  "jornadaChatConcluiu",
];

function dubles(troca: Partial<DepsDoChat> = {}) {
  const chamadas: Chamada[] = [];
  const tarefas: (() => Promise<unknown>)[] = [];
  const deps: DepsDoChat = {
    comBanco: () => true,
    agora: () => AGORA,
    limitar: async (...a) => {
      chamadas.push(["limitar", ...a]);
      return false;
    },
    lerToken: (token) => TOKENS[token] ?? null,
    siteDaPagina: async (...a) => {
      chamadas.push(["siteDaPagina", ...a]);
      return false;
    },
    chatPublicado: async (publicId) => {
      chamadas.push(["chatPublicado", publicId]);
      return publicId === PUBLICO ? CHAT : null;
    },
    chatParaTeste: async (publicId) => {
      chamadas.push(["chatParaTeste", publicId]);
      return publicId === PUBLICO ? { ...CHAT, versao: 0, roteiro: RASCUNHO } : null;
    },
    chatDaSessao: async (tenantId, flowId) => {
      chamadas.push(["chatDaSessao", tenantId, flowId]);
      return tenantId === LOJA && flowId === CHAT_ID ? CHAT : null;
    },
    roteiroDaVersao: async (tenantId, flowId, versao) => {
      chamadas.push(["roteiroDaVersao", tenantId, flowId, versao]);
      return tenantId === LOJA && flowId === CHAT_ID && versao === 2 ? ROTEIRO_ANTIGO : null;
    },
    abrirSessao: async (nova) => {
      chamadas.push(["abrirSessao", nova]);
      return { id: SESSAO, eventId: EVENTO };
    },
    lerSessao: async (id) => {
      chamadas.push(["lerSessao", id]);
      return null;
    },
    registrarPasso: async (...a) => {
      chamadas.push(["registrarPasso", ...a]);
      return true;
    },
    marcarEvento: async (...a) => {
      chamadas.push(["marcarEvento", ...a]);
    },
    concluirSessao: async (...a) => {
      chamadas.push(["concluirSessao", ...a]);
      return { captureId: CADASTRO, novo: true };
    },
    linkDoGrupo: async (...a) => {
      chamadas.push(["linkDoGrupo", ...a]);
      return null;
    },
    enviarLead: async (lead) => {
      chamadas.push(["enviarLead", lead]);
      return "enviado";
    },
    enviarConversaoGoogle: async (conversao) => {
      chamadas.push(["enviarConversaoGoogle", conversao]);
      return "enviado";
    },
    depois: (tarefa) => {
      chamadas.push(["depois"]);
      tarefas.push(tarefa);
    },
    jornadaLigada: async (tenantId) => {
      chamadas.push(["jornadaLigada", tenantId]);
      return true;
    },
    naLista: async () => false,
    temAviso: async () => false,
    telefoneDoCadastro: async () => validado(ZAP),
    jornadaChatAbriu: (chat) => {
      chamadas.push(["jornadaChatAbriu", chat]);
    },
    jornadaChatConcluiu: async (chat) => {
      chamadas.push(["jornadaChatConcluiu", chat]);
      return true;
    },
    ...troca,
  };
  return {
    deps,
    chamadas,
    tarefas,
    de: (nome: string) => chamadas.filter((c) => c[0] === nome),
    escritas: () => chamadas.map((c) => c[0]).filter((nome) => ESCRITAS.includes(nome)),
  };
}

/** Um POST como o da conversa: mesma origem, com IP e navegador. `null` tira o cabeçalho. */
function pedido(rota: "sessao" | "passo" | "concluir", corpo: unknown, cabecalhos: Record<string, string | null> = {}): Request {
  const headers = new Headers({
    host: "app.exemplo.test",
    origin: ORIGEM,
    "sec-fetch-site": "same-origin",
    "content-type": "application/json",
    "x-forwarded-for": "203.0.113.7",
    "user-agent": "Navegador de teste",
  });
  for (const [nome, valor] of Object.entries(cabecalhos)) {
    if (valor === null) headers.delete(nome);
    else headers.set(nome, valor);
  }
  return new Request(`${ORIGEM}/api/chat/${rota}`, {
    method: "POST",
    headers,
    body: typeof corpo === "string" ? corpo : JSON.stringify(corpo),
  });
}

async function lida(r: Response): Promise<{ status: number; corpo: Record<string, unknown> }> {
  return { status: r.status, corpo: (await r.json()) as Record<string, unknown> };
}

// --- POST /api/chat/sessao ----------------------------------------------------------------------

const VISITA = {
  pagina: "https://loja-exemplo.com.br/kits?utm_source=meta",
  entrada: "https://loja-exemplo.com.br/",
  referrer: "https://www.instagram.com/",
  utm: { source: "meta", medium: "cpc", campaign: "verao", content: null, term: null },
  fbclid: "abc123",
  gclid: null,
  fbc: "fb.1.1765000000000.abc123",
  fbp: "fb.1.1765000000000.987654321",
};

function primeira(mudancas: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    chat: PUBLICO,
    token: "t-publicado",
    escolhas: { perfil: "revenda" },
    campos: [],
    origem: VISITA,
    contexto: "Kit Verão",
    site: "https://loja-exemplo.com.br",
    hp: "",
    ...mudancas,
  };
}

test("sessao: a primeira resposta abre a sessão com o caminho refeito e a versão do token", async () => {
  const d = dubles();
  const r = await abrir(pedido("sessao", primeira()), d.deps);

  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual(await r.json(), { sessao: SESSAO, evento: EVENTO, estado: "aberta" });
  assert.deepEqual(d.de("abrirSessao"), [
    [
      "abrirSessao",
      {
        tenantId: LOJA,
        flowId: CHAT_ID,
        versao: 3,
        estado: "aberta",
        escolhas: { perfil: "revenda" },
        preenchidos: [],
        ultimoNo: "nome",
        fim: null,
        motivo: null,
        contexto: "Kit Verão",
        // A query (e o fragmento) sai da URL: pode ter dado da pessoa, e os UTMs já vêm à parte.
        origem: { ...VISITA, pagina: "https://loja-exemplo.com.br/kits" },
        site: "https://loja-exemplo.com.br",
      },
    ],
  ]);
  assert.deepEqual(d.de("limitar"), [
    ["limitar", `chat-sessao-ip:${hashIp(pedido("sessao", {}))}:${CHAT_ID}`, 20, 600_000],
    ["limitar", `chat-sessao:${CHAT_ID}`, 1_200, 3_600_000],
  ]);
  assert.ok(!d.de("limitar").some((c) => String(c[1]).includes("203.0.113.7")), "IP só em hash na chave");
  assert.deepEqual(d.de("roteiroDaVersao"), [], "a versão do token é a publicada: usa o roteiro em cache");
});

test("sessao: resposta que desqualifica já nasce fechada, com o fim e o motivo", async () => {
  const d = dubles();
  const r = await lida(await abrir(pedido("sessao", primeira({ escolhas: { perfil: "proprio" } })), d.deps));

  assert.deepEqual(r, { status: 200, corpo: { sessao: SESSAO, evento: EVENTO, estado: "desqualificado" } });
  const [, nova] = d.de("abrirSessao")[0] as [string, Record<string, unknown>];
  assert.equal(nova.estado, "desqualificado");
  assert.equal(nova.ultimoNo, "fora");
  assert.equal(nova.fim, "fora");
  assert.equal(nova.motivo, "Uso próprio");
});

test("sessao: só entra no banco o que está no caminho refeito", async () => {
  const d = dubles();
  const corpo = primeira({ escolhas: { perfil: "revenda", inventada: "x", constructor: "y" }, campos: ["nome", "zap", "inventado"] });
  const r = await lida(await abrir(pedido("sessao", corpo), d.deps));

  // Chegar no fim qualificado ainda é "aberta": quem qualifica é o concluir, com os valores.
  assert.deepEqual(r, { status: 200, corpo: { sessao: SESSAO, evento: EVENTO, estado: "aberta" } });
  const [, nova] = d.de("abrirSessao")[0] as [string, Record<string, unknown>];
  assert.deepEqual(nova.escolhas, { perfil: "revenda" });
  assert.deepEqual(nova.preenchidos, ["nome", "zap"]);
  assert.equal(nova.ultimoNo, "ok");
  assert.equal(nova.fim, null);
});

test("sessao: opção que não existe não vale como resposta, e sem resposta não há sessão", async () => {
  for (const corpo of [primeira({ escolhas: { perfil: "nao_existe" } }), primeira({ escolhas: {}, campos: ["nome"] }), primeira({ escolhas: {} })]) {
    const d = dubles();
    const r = await lida(await abrir(pedido("sessao", corpo), d.deps));
    assert.deepEqual(r, { status: 400, corpo: { error: "corpo" } });
    assert.deepEqual(d.escritas(), []);
  }
});

test("sessao: valor de campo e chave a mais são 400, antes de qualquer leitura", async () => {
  const ruins = [
    primeira({ campos: { nome: "Ana" } }),
    primeira({ campos: ["nome"], whatsapp: "+5511900000000" }),
    primeira({ origem: { ...VISITA, email: "ana@exemplo.com.br" } }),
    primeira({ chat: "gw_curto" }),
    primeira({ escolhas: { "perfil;drop": "revenda" } }),
    "{ isto não é json",
  ];
  for (const corpo of ruins) {
    const d = dubles();
    const r = await lida(await abrir(pedido("sessao", corpo), d.deps));
    assert.deepEqual(r, { status: 400, corpo: { error: "corpo" } });
    assert.deepEqual(d.chamadas, []);
  }
});

test("sessao: corpo acima de 8 KB é 413, declarado ou de verdade", async () => {
  const d = dubles();
  const grande = await lida(await abrir(pedido("sessao", primeira({ contexto: "x".repeat(9_000) })), d.deps));
  assert.deepEqual(grande, { status: 413, corpo: { error: "corpo" } });

  const declarado = await lida(await abrir(pedido("sessao", primeira(), { "content-length": "9000" }), d.deps));
  assert.deepEqual(declarado, { status: 413, corpo: { error: "corpo" } });
  assert.deepEqual(d.chamadas, []);
});

test("sessao: corpo em partes, sem content-length, para de ler em 8 KB", async () => {
  const d = dubles();
  const bytes = new TextEncoder().encode(JSON.stringify(primeira({ contexto: "x".repeat(9_000) })));
  let entregues = 0;
  const corpo = new ReadableStream<Uint8Array>({
    pull(ctl) {
      if (entregues >= bytes.length) return ctl.close();
      ctl.enqueue(bytes.slice(entregues, entregues + 1_024));
      entregues += 1_024;
    },
  });
  const base = pedido("sessao", {});
  const headers = new Headers(base.headers);
  headers.delete("content-length");
  const req = new Request(base.url, { method: "POST", headers, body: corpo, duplex: "half" } as RequestInit);
  const r = await lida(await abrir(req, d.deps));
  assert.deepEqual(r, { status: 413, corpo: { error: "corpo" } });
  assert.ok(entregues < bytes.length, "a leitura parou antes do fim do corpo");
  assert.deepEqual(d.chamadas, []);
});

test("sessao: pedido de outra origem é 403, sem ler o corpo", async () => {
  const casos: Record<string, string | null>[] = [
    { origin: null },
    { origin: "https://loja-exemplo.com.br" },
    { origin: "null" },
    { origin: "https://app.exemplo.test:8443" },
    { "sec-fetch-site": "cross-site" },
    { "sec-fetch-site": "same-site" },
  ];
  for (const cabecalhos of casos) {
    const d = dubles();
    const r = await lida(await abrir(pedido("sessao", primeira(), cabecalhos), d.deps));
    assert.deepEqual(r, { status: 403, corpo: { error: "origem" } }, JSON.stringify(cabecalhos));
    assert.deepEqual(d.chamadas, []);
  }
  // Navegador antigo não manda Sec-Fetch-Site: vale o Origin.
  const semSecFetch = await abrir(pedido("sessao", primeira(), { "sec-fetch-site": null }), dubles().deps);
  assert.equal(semSecFetch.status, 200);
});

test("sessao: sem Supabase responde 503", async () => {
  const d = dubles({ comBanco: () => false });
  const r = await lida(await abrir(pedido("sessao", primeira()), d.deps));
  assert.deepEqual(r, { status: 503, corpo: { error: "indisponivel" } });
  assert.deepEqual(d.chamadas, []);
});

test("sessao: token inválido ou de outro chat é 401, sem procurar o chat", async () => {
  for (const token of ["lixo", "t-de-outro-chat"]) {
    const d = dubles();
    const r = await lida(await abrir(pedido("sessao", primeira({ token })), d.deps));
    assert.deepEqual(r, { status: 401, corpo: { error: "token" } });
    assert.deepEqual(d.chamadas, []);
  }
});

test("sessao: o relógio do token é o do pedido", async () => {
  const vistos: (Date | undefined)[] = [];
  const d = dubles({
    lerToken: (token, agora) => {
      vistos.push(agora);
      return TOKENS[token] ?? null;
    },
  });
  await abrir(pedido("sessao", primeira()), d.deps);
  assert.deepEqual(vistos, [AGORA]);
});

test("sessao: chat pausado, apagado ou de loja desligada é 404", async () => {
  const d = dubles({ chatPublicado: async () => null });
  const r = await lida(await abrir(pedido("sessao", primeira()), d.deps));
  assert.deepEqual(r, { status: 404, corpo: { error: "chat" } });
  assert.deepEqual(d.escritas(), []);
});

test("sessao: o host da Girumo só passa quando uma página no ar da loja usa o chat", async () => {
  const nao = dubles();
  const r = await lida(await abrir(pedido("sessao", primeira({ site: ORIGEM })), nao.deps));
  assert.deepEqual(r, { status: 403, corpo: { error: "site" } });
  assert.deepEqual(nao.de("siteDaPagina"), [["siteDaPagina", { tenantId: LOJA, publicId: PUBLICO }, ORIGEM, ORIGEM]]);
  assert.deepEqual(nao.de("limitar"), [], "site recusado não gasta o teto do chat");

  const sim = dubles({ siteDaPagina: async () => true });
  assert.equal((await lida(await abrir(pedido("sessao", primeira({ site: ORIGEM })), sim.deps))).status, 200);
});

test("sessao: site da lista do chat não consulta página nenhuma (quem usa hoje não muda)", async () => {
  const d = dubles();
  assert.equal((await lida(await abrir(pedido("sessao", primeira()), d.deps))).status, 200);
  assert.deepEqual(d.de("siteDaPagina"), []);
});

test("sessao: site que não está na lista do chat é 403; aberto direto (sem iframe) passa", async () => {
  const d = dubles();
  const r = await lida(await abrir(pedido("sessao", primeira({ site: "https://outra-loja.com.br" })), d.deps));
  assert.deepEqual(r, { status: 403, corpo: { error: "site" } });
  assert.deepEqual(d.escritas(), []);
  assert.deepEqual(d.de("limitar"), [], "site recusado não gasta o teto do chat");

  for (const site of [null, undefined]) {
    const direto = dubles();
    const corpo = primeira({ site });
    if (site === undefined) delete corpo.site;
    assert.equal((await abrir(pedido("sessao", corpo), direto.deps)).status, 200);
    const [, nova] = direto.de("abrirSessao")[0] as [string, Record<string, unknown>];
    assert.equal(nova.site, null);
  }
});

test("sessao: página aberta antes da publicação termina no roteiro que ela viu", async () => {
  const d = dubles();
  const r = await lida(await abrir(pedido("sessao", primeira({ token: "t-antigo", escolhas: {}, campos: ["nome"] })), d.deps));

  assert.deepEqual(r, { status: 200, corpo: { sessao: SESSAO, evento: EVENTO, estado: "aberta" } });
  assert.deepEqual(d.de("roteiroDaVersao"), [["roteiroDaVersao", LOJA, CHAT_ID, 2]]);
  const [, nova] = d.de("abrirSessao")[0] as [string, Record<string, unknown>];
  assert.equal(nova.versao, 2);
  assert.deepEqual(nova.preenchidos, ["nome"]);
  assert.equal(nova.ultimoNo, "zap");

  const sumida = dubles();
  const semVersao = await lida(await abrir(pedido("sessao", primeira({ token: "t-sumido" })), sumida.deps));
  assert.deepEqual(semVersao, { status: 404, corpo: { error: "chat" } });
  assert.deepEqual(sumida.escritas(), []);
});

test("sessao: teto do chat estourado é 429 e nada é gravado", async () => {
  const d = dubles({ limitar: async () => true });
  const r = await lida(await abrir(pedido("sessao", primeira()), d.deps));
  assert.deepEqual(r, { status: 429, corpo: { error: "limite" } });
  assert.deepEqual(d.escritas(), []);
});

test("sessao: a origem da visita é limpa antes de gravar", async () => {
  const d = dubles();
  const suja = {
    ...VISITA,
    pagina: "javascript:alert(1)",
    entrada: "nao-e-url",
    referrer: `https://exemplo.test/${"r".repeat(2_100)}`,
    utm: { source: "  meta  ", medium: "", campaign: "c".repeat(300), content: null, term: null },
    fbc: "<script>",
    fbp: null,
  };
  const r = await abrir(pedido("sessao", primeira({ origem: suja, contexto: `  ${"k".repeat(200)}` })), d.deps);

  assert.equal(r.status, 200);
  const [, nova] = d.de("abrirSessao")[0] as [string, { origem: typeof VISITA; contexto: string }];
  assert.equal(nova.origem.pagina, null);
  assert.equal(nova.origem.entrada, null);
  assert.equal(nova.origem.referrer, null);
  assert.deepEqual(nova.origem.utm, { source: "meta", medium: null, campaign: "c".repeat(200), content: null, term: null });
  assert.equal(nova.origem.fbc, null);
  assert.equal(nova.origem.fbp, null);
  assert.equal(nova.contexto, "k".repeat(120));
});

test("sessao: campo-isca preenchido recebe uma sessão falsa e nada é lido nem gravado", async () => {
  const d = dubles();
  const r = await lida(await abrir(pedido("sessao", primeira({ hp: "https://spam.exemplo.test" })), d.deps));

  assert.equal(r.status, 200);
  assert.equal(r.corpo.estado, "aberta");
  assert.match(String(r.corpo.sessao), /^[0-9a-f-]{36}$/);
  assert.notEqual(r.corpo.sessao, SESSAO);
  assert.deepEqual(d.chamadas, []);
});

test("sessao: token de teste anda no rascunho e não grava linha nem gasta teto", async () => {
  const d = dubles();
  const corpo = primeira({ token: "t-teste", escolhas: { perfil: "atacado" }, site: "https://painel.exemplo.test" });
  const r = await lida(await abrir(pedido("sessao", corpo), d.deps));

  assert.deepEqual(r, { status: 200, corpo: { sessao: "teste", evento: "teste", estado: "aberta" } });
  assert.deepEqual(d.chamadas, [["chatParaTeste", PUBLICO]]);

  const fora = dubles();
  const desqualificado = await lida(await abrir(pedido("sessao", primeira({ token: "t-teste", escolhas: { perfil: "proprio" } })), fora.deps));
  assert.deepEqual(desqualificado, { status: 200, corpo: { sessao: "teste", evento: "teste", estado: "desqualificado" } });
  assert.deepEqual(fora.escritas(), []);
});

test("sessao: erro do banco vira 500 e o log leva só a rota e o erro", async (t) => {
  const erros = t.mock.method(console, "error", () => {});
  const d = dubles({
    abrirSessao: async () => {
      throw new Error("banco fora do ar");
    },
  });
  const r = await lida(await abrir(pedido("sessao", primeira()), d.deps));

  assert.deepEqual(r, { status: 500, corpo: { error: "erro" } });
  assert.deepEqual(
    erros.mock.calls.map((c) => c.arguments),
    [["[chat] sessao: banco fora do ar"]],
  );
});

test("sessao: página, entrada e referrer vão para o banco sem query e sem fragmento", async () => {
  const d = dubles();
  const origem = {
    ...VISITA,
    pagina: "https://loja-exemplo.com.br/kits?email=ana%40exemplo.com.br&utm_source=meta#topo",
    entrada: "https://loja-exemplo.com.br/?tel=5511900000000",
    referrer: "https://busca.exemplo.test/?q=nome#x",
  };
  const r = await abrir(pedido("sessao", primeira({ origem })), d.deps);

  assert.equal(r.status, 200);
  const [, nova] = d.de("abrirSessao")[0] as [string, { origem: typeof VISITA }];
  assert.equal(nova.origem.pagina, "https://loja-exemplo.com.br/kits");
  assert.equal(nova.origem.entrada, "https://loja-exemplo.com.br/");
  assert.equal(nova.origem.referrer, "https://busca.exemplo.test/");
});

// --- POST /api/chat/passo -----------------------------------------------------------------------

const OUTRA_LOJA = "22222222-2222-4222-8222-222222222222";

function sessao(mudancas: Partial<SessaoDoChat> = {}): SessaoDoChat {
  return {
    id: SESSAO,
    tenantId: LOJA,
    flowId: CHAT_ID,
    versao: 3,
    estado: "aberta",
    eventId: EVENTO,
    origem: VISITA,
    contexto: "Kit Verão",
    ...mudancas,
  };
}

/** Dublês com a sessão já no banco. */
function comSessao(s: SessaoDoChat | null, troca: Partial<DepsDoChat> = {}) {
  const d = dubles({
    lerSessao: async (id) => {
      d.chamadas.push(["lerSessao", id]);
      return s;
    },
    ...troca,
  });
  return d;
}

test("passo: grava o caminho refeito, com a loja que veio da sessão", async () => {
  const d = comSessao(sessao());
  const r = await passo(pedido("passo", { sessao: SESSAO, escolhas: { perfil: "revenda", inventada: "x" }, campos: ["nome", "inventado"] }), d.deps);

  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual(await r.json(), { estado: "aberta" });
  assert.deepEqual(d.de("limitar"), [["limitar", `chat-passo:${SESSAO}`, 80, 1_800_000]]);
  assert.deepEqual(d.de("chatDaSessao"), [["chatDaSessao", LOJA, CHAT_ID]]);
  assert.deepEqual(d.de("registrarPasso"), [
    [
      "registrarPasso",
      LOJA,
      SESSAO,
      { estado: "aberta", escolhas: { perfil: "revenda" }, preenchidos: ["nome"], ultimoNo: "zap", fim: null, motivo: null },
    ],
  ]);
});

test("passo: chegar num fim desqualificado fecha a sessão com o fim e o motivo", async () => {
  const d = comSessao(sessao());
  const r = await lida(await passo(pedido("passo", { sessao: SESSAO, escolhas: { perfil: "proprio" }, campos: [] }), d.deps));

  assert.deepEqual(r, { status: 200, corpo: { estado: "desqualificado" } });
  assert.deepEqual(d.de("registrarPasso"), [
    [
      "registrarPasso",
      LOJA,
      SESSAO,
      { estado: "desqualificado", escolhas: { perfil: "proprio" }, preenchidos: [], ultimoNo: "fora", fim: "fora", motivo: "Uso próprio" },
    ],
  ]);
});

test("passo: valor de campo, evento desconhecido e sessão malformada são 400, antes de qualquer leitura", async () => {
  const ruins = [
    { sessao: SESSAO, escolhas: {}, campos: { nome: "Ana" } },
    { sessao: SESSAO, escolhas: {}, campos: ["nome"], nome: "Ana" },
    { sessao: SESSAO, escolhas: {}, campos: ["nome"], evento: "capi" },
    { sessao: "44444444", escolhas: {}, campos: [] },
    { sessao: "ABCDEF12-3456-4789-8ABC-DEF123456789", escolhas: {}, campos: [] },
    { sessao: SESSAO, escolhas: {}, campos: [], token: "t-publicado" },
  ];
  for (const corpo of ruins) {
    const d = comSessao(sessao());
    const r = await lida(await passo(pedido("passo", corpo), d.deps));
    assert.deepEqual(r, { status: 400, corpo: { error: "corpo" } }, JSON.stringify(corpo));
    assert.deepEqual(d.chamadas, []);
  }
});

test("passo: as guardas comuns valem aqui (503, 403, 413)", async () => {
  const corpo = { sessao: SESSAO, escolhas: { perfil: "revenda" }, campos: [] };

  const semBanco = comSessao(sessao(), { comBanco: () => false });
  assert.deepEqual(await lida(await passo(pedido("passo", corpo), semBanco.deps)), { status: 503, corpo: { error: "indisponivel" } });

  const deFora = comSessao(sessao());
  const r = await lida(await passo(pedido("passo", corpo, { origin: "https://loja-exemplo.com.br" }), deFora.deps));
  assert.deepEqual(r, { status: 403, corpo: { error: "origem" } });

  const grande = comSessao(sessao());
  const cheio = { ...corpo, campos: Array.from({ length: 60 }, () => "a".repeat(24)), escolhas: Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`p${i}`, "b".repeat(24)])) };
  assert.deepEqual(await lida(await passo(pedido("passo", cheio), grande.deps)), { status: 413, corpo: { error: "corpo" } });

  for (const d of [semBanco, deFora, grande]) assert.deepEqual(d.chamadas, []);
});

test("passo: sessão que não existe é 404", async () => {
  const d = comSessao(null);
  const r = await lida(await passo(pedido("passo", { sessao: SESSAO, escolhas: { perfil: "revenda" }, campos: [] }), d.deps));
  assert.deepEqual(r, { status: 404, corpo: { error: "sessao" } });
  assert.deepEqual(d.escritas(), []);
});

test("passo: o chat é procurado com a loja da sessão; chat pausado ou de outra loja é 404", async () => {
  const d = comSessao(sessao({ tenantId: OUTRA_LOJA }));
  const r = await lida(await passo(pedido("passo", { sessao: SESSAO, escolhas: { perfil: "revenda" }, campos: [] }), d.deps));

  assert.deepEqual(r, { status: 404, corpo: { error: "chat" } });
  assert.deepEqual(d.de("chatDaSessao"), [["chatDaSessao", OUTRA_LOJA, CHAT_ID]]);
  assert.deepEqual(d.escritas(), []);
});

test("passo: a sessão anda no roteiro da versão que ela guardou", async () => {
  const d = comSessao(sessao({ versao: 2 }));
  const r = await lida(await passo(pedido("passo", { sessao: SESSAO, escolhas: {}, campos: ["nome", "zap"] }), d.deps));

  assert.deepEqual(r, { status: 200, corpo: { estado: "aberta" } });
  assert.deepEqual(d.de("roteiroDaVersao"), [["roteiroDaVersao", LOJA, CHAT_ID, 2]]);
  const [, , , gravado] = d.de("registrarPasso")[0] as [string, string, string, Record<string, unknown>];
  assert.deepEqual(gravado.preenchidos, ["nome", "zap"]);
  assert.equal(gravado.ultimoNo, "ok");
  assert.equal(gravado.estado, "aberta", "fim qualificado sem valores ainda é aberta");
});

test("passo: roteiro que não fecha é 409 e nada é gravado", async () => {
  const quebrado = { ...CHAT, roteiro: { ...ROTEIRO, edges: ROTEIRO.edges.filter((e) => e.from !== "nome") } };
  const d = comSessao(sessao(), { chatDaSessao: async () => quebrado });
  const r = await lida(await passo(pedido("passo", { sessao: SESSAO, escolhas: { perfil: "revenda" }, campos: ["nome"] }), d.deps));
  assert.deepEqual(r, { status: 409, corpo: { error: "incompleto" } });
  assert.deepEqual(d.escritas(), []);
});

test("passo: clique e pixel só carimbam sessão qualificada", async () => {
  const qualificada = comSessao(sessao({ estado: "qualificado" }));
  const corpo = { sessao: SESSAO, escolhas: { perfil: "revenda" }, campos: ["nome", "zap"], evento: "whatsapp" };
  assert.deepEqual(await lida(await passo(pedido("passo", corpo), qualificada.deps)), { status: 200, corpo: { estado: "qualificado" } });
  assert.deepEqual(qualificada.escritas(), ["marcarEvento"]);
  assert.deepEqual(qualificada.de("marcarEvento"), [["marcarEvento", LOJA, SESSAO, "whatsapp"]]);

  // Aberta: o evento é ignorado (ninguém clicou no WhatsApp antes do fim), o passo é gravado.
  const aberta = comSessao(sessao());
  assert.deepEqual(await lida(await passo(pedido("passo", { ...corpo, evento: "pixel" }), aberta.deps)), { status: 200, corpo: { estado: "aberta" } });
  assert.deepEqual(aberta.escritas(), ["registrarPasso"]);

  // Desqualificada: nem evento, nem passo. Resposta nova não reabre a conversa.
  const fechada = comSessao(sessao({ estado: "desqualificado" }));
  assert.deepEqual(await lida(await passo(pedido("passo", corpo), fechada.deps)), { status: 200, corpo: { estado: "desqualificado" } });
  assert.deepEqual(fechada.escritas(), []);
  assert.deepEqual(fechada.de("chatDaSessao"), []);
});

test("passo: se a sessão fechou no meio do caminho, vale o estado gravado", async () => {
  const leituras: SessaoDoChat[] = [sessao(), sessao({ estado: "qualificado" })];
  const d = dubles({ lerSessao: async () => leituras.shift() ?? null, registrarPasso: async () => false });
  const r = await lida(await passo(pedido("passo", { sessao: SESSAO, escolhas: { perfil: "proprio" }, campos: [] }), d.deps));
  assert.deepEqual(r, { status: 200, corpo: { estado: "qualificado" } });
});

test("passo: teto da sessão estourado é 429, sem gravar", async () => {
  const d = comSessao(sessao(), { limitar: async () => true });
  const r = await lida(await passo(pedido("passo", { sessao: SESSAO, escolhas: { perfil: "revenda" }, campos: [] }), d.deps));
  assert.deepEqual(r, { status: 429, corpo: { error: "limite" } });
  assert.deepEqual(d.chamadas.map((c) => c[0]), ["lerSessao"], "leu a sessão e parou: nada gravado");
});

test("passo: sessão que não existe é 404 e não cria balde no teto", async () => {
  const d = dubles({ lerSessao: async () => null });
  const r = await lida(await passo(pedido("passo", { sessao: SESSAO, escolhas: {}, campos: [] }), d.deps));
  assert.deepEqual(r, { status: 404, corpo: { error: "sessao" } });
  assert.deepEqual(d.de("limitar"), []);
});

test("passo: sessão de teste responde 200 sem ler, gravar ou contar", async () => {
  const d = comSessao(sessao());
  const r = await lida(await passo(pedido("passo", { sessao: "teste", escolhas: { perfil: "atacado" }, campos: ["nome"], evento: "whatsapp" }), d.deps));
  assert.deepEqual(r, { status: 200, corpo: { estado: "aberta" } });
  assert.deepEqual(d.chamadas, []);
});

test("passo: erro do banco vira 500 e o log leva só a rota e o erro", async (t) => {
  const erros = t.mock.method(console, "error", () => {});
  const d = comSessao(sessao(), {
    registrarPasso: async () => {
      throw new Error("banco fora do ar");
    },
  });
  const r = await lida(await passo(pedido("passo", { sessao: SESSAO, escolhas: { perfil: "revenda" }, campos: [] }), d.deps));

  assert.deepEqual(r, { status: 500, corpo: { error: "erro" } });
  assert.deepEqual(
    erros.mock.calls.map((c) => c.arguments),
    [["[chat] passo: banco fora do ar"]],
  );
});

// --- POST /api/chat/concluir --------------------------------------------------------------------

const LINK = "88888888-8888-4888-8888-888888888888";
const NOME = "Ana Souza";
const ZAP = "(11) 91111-1111";
/** O que o concluir recebe de quem respondeu "revenda" e deixou nome e WhatsApp. */
const FINAL = { sessao: SESSAO, escolhas: { perfil: "revenda" }, campos: { nome: NOME, zap: ZAP } };

/** Dublês com a sessão no banco e o chat com os ajustes trocados. */
function paraConcluir(ajustes: Partial<Ajustes> = {}, troca: Partial<DepsDoChat> = {}, s: SessaoDoChat | null = sessao(), roteiro: ChatFlow = ROTEIRO) {
  const chat: ChatPublicado = { ...CHAT, roteiro, ajustes: { ...CHAT.ajustes, ...ajustes } };
  const d = comSessao(s, {
    chatDaSessao: async (tenantId, flowId) => {
      d.chamadas.push(["chatDaSessao", tenantId, flowId]);
      return tenantId === LOJA && flowId === CHAT_ID ? chat : null;
    },
    chatParaTeste: async (publicId) => {
      d.chamadas.push(["chatParaTeste", publicId]);
      return publicId === PUBLICO ? { ...chat, versao: 0, roteiro: RASCUNHO } : null;
    },
    ...troca,
  });
  return d;
}

/**
 * O que o servidor tem de montar, calculado com as mesmas funções puras do PR 2: o teste não fixa o
 * texto do resumo nem o formato do número, só confere que a rota usa o caminho e os valores certos.
 */
function esperado(roteiro: ChatFlow, escolhas: Record<string, string>, brutos: Record<string, string>, contexto: string | null) {
  const validos: Record<string, string> = {};
  for (const [noId, bruto] of Object.entries(brutos)) {
    if (bruto === "") continue; // campo opcional pulado: sem valor, sem linha no resumo
    const no = roteiro.nodes.find((n) => n.id === noId);
    assert.ok(no?.type === "campo");
    const conferido = validarCampo(no.field, bruto);
    assert.ok(conferido.ok, `${noId} devia ser válido`);
    validos[noId] = conferido.valor;
  }
  const a = andar(roteiro, { escolhas, campos: brutos });
  assert.ok(a.tipo === "fim");
  const resumo: Resumo = montarResumo(roteiro, a.trilha, { escolhas, campos: validos }, a.no, contexto);
  return { validos, resumo };
}

/** O valor de WhatsApp como `validarCampo` devolve (E.164). */
function validado(bruto: string): string {
  const r = validarCampo("whatsapp", bruto);
  assert.ok(r.ok);
  return r.valor;
}

test("concluir: caminho qualificado vira cadastro e devolve resumo e destino", async () => {
  const d = paraConcluir();
  const req = pedido("concluir", FINAL);
  const r = await concluir(req, d.deps);
  const { validos, resumo } = esperado(ROTEIRO, { perfil: "revenda" }, { nome: NOME, zap: ZAP }, "Kit Verão");
  const links = whatsappSendLinks("+5511900000000", resumo.texto);
  assert.ok(links);

  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual(await r.json(), {
    estado: "qualificado",
    evento: EVENTO,
    etiqueta: "lojista",
    codigo: "LOJ",
    resumo: resumo.linhas,
    destino: { tipo: "whatsapp", https: links.https, deep: links.deep },
  });
  assert.deepEqual(d.de("concluirSessao"), [
    [
      "concluirSessao",
      LOJA,
      SESSAO,
      {
        whatsapp: validos.zap,
        emailHash: null,
        campos: { nome: validos.nome },
        escolhas: { perfil: "revenda" },
        preenchidos: ["nome", "zap"],
        fim: "ok",
        etiqueta: "lojista",
        codigo: "LOJ",
        trackedLinkId: null,
      },
    ],
  ]);
  // O teto é por pessoa e por chat, com o IP em hash.
  assert.deepEqual(d.de("limitar"), [["limitar", `chat-concluir:${hashIp(req)}:${CHAT_ID}`, 5, 600_000]]);
  assert.ok(!String(d.de("limitar")[0][1]).includes("203.0.113.7"));
  assert.deepEqual(d.de("linkDoGrupo"), [], "destino whatsapp não procura link");
});

test("concluir: quem saiu da lista recebe a mesma resposta sem o evento, e a tela não dispara nada; não saber só cala com o aviso ligado", async () => {
  const fora = async () => Promise.reject(new Error("fora"));
  const casos: [string, Partial<DepsDoChat>, string][] = [
    ["na lista", { naLista: async () => true }, "-"],
    ["fora da lista", {}, EVENTO],
    ["lista com erro", { naLista: fora }, EVENTO],
    ["lista com erro, aviso ligado", { naLista: fora, temAviso: async () => true }, "-"],
    ["nem a lista nem o aviso", { naLista: fora, temAviso: fora }, "-"],
  ];
  const inteira = await (await concluir(pedido("concluir", FINAL), paraConcluir().deps)).json();
  for (const [nome, troca, evento] of casos) {
    const d = paraConcluir({}, troca);
    const r = await concluir(pedido("concluir", FINAL), d.deps);
    assert.deepEqual(await r.json(), { ...inteira, evento }, nome);
    assert.equal(d.de("concluirSessao").length, 1, nome);
  }
});

test("concluir repetido com outro telefone: a resposta é a de quem foi gravado, e não diz quem está na lista", async () => {
  const perguntados: string[] = [];
  const d = paraConcluir({}, { concluirSessao: async () => ({ captureId: CADASTRO, novo: false }), naLista: async (_t, z) => { perguntados.push(z); return z !== validado(ZAP); } });
  const r = await lida(await concluir(pedido("concluir", { ...FINAL, campos: { ...FINAL.campos, zap: "(11) 92222-2222" } }), d.deps));
  assert.deepEqual([r.corpo.evento, perguntados], [EVENTO, [validado(ZAP)]]);
});

test("concluir: o 'pode' do cookie vai à Jornada só se é do mesmo visitante", async () => {
  const [g, outro, s] = ["0", "1", "2"].map((x) => x.repeat(26));
  const marca = marcaDaLoja(LOJA);
  for (const [dono, espera] of [[g, { versao: 3, em: new Date(1000) }], [outro, undefined]] as const) {
    const d = paraConcluir();
    await concluir(pedido("concluir", { ...FINAL, jornada: { g, s } }, { cookie: `_gj_${marca}=${dono}; _gjc_${marca}=1.3` }), d.deps);
    assert.deepEqual((d.de("jornadaChatConcluiu")[0][1] as { pode?: unknown }).pode, espera);
  }
});

test("concluir: o 'pode' do cookie deste pedido vai com o cadastro; GPC e cookie de outra loja, não", async () => {
  const marca = marcaDaLoja(LOJA);
  const casos: [string, Record<string, string>, number | null][] = [
    ["pode", { cookie: `_gjc_${marca}=1.3.t0abcd` }, 3],
    ["só medir", { cookie: `_gjc_${marca}=2.3.t0abcd` }, null],
    ["GPC", { cookie: `_gjc_${marca}=1.3`, "sec-gpc": "1" }, null],
    ["outra loja", { cookie: "_gjc_00000000=1.3" }, null],
    ["sem cookie", {}, null],
  ];
  for (const [nome, headers, espera] of casos) {
    let visto: number | null | undefined;
    let soMedir = false;
    const d = paraConcluir({}, { enviarLead: async (_l, c) => { visto = c.podeNaVersao; soMedir = c.soMedir; return "enviado"; } });
    await concluir(pedido("concluir", FINAL, headers), d.deps);
    await d.tarefas[0]();
    assert.deepEqual([visto, soMedir], [espera, nome === "só medir"], nome);
  }
});

test("concluir: o Lead vai para o Meta depois da resposta, com o evento da sessão e os dados do pedido", async () => {
  const d = paraConcluir();
  const r = await concluir(pedido("concluir", FINAL), d.deps);
  const { validos } = esperado(ROTEIRO, { perfil: "revenda" }, { nome: NOME, zap: ZAP }, "Kit Verão");

  assert.equal(r.status, 200);
  assert.equal(d.tarefas.length, 1);
  assert.deepEqual(d.de("enviarLead"), [], "nada sai para o Meta antes da resposta");
  await d.tarefas[0]();
  assert.deepEqual(d.de("enviarLead"), [
    [
      "enviarLead",
      {
        tenantId: LOJA,
        sessaoId: SESSAO,
        campaignId: CAMPANHA,
        eventId: EVENTO,
        quando: AGORA,
        whatsapp: validos.zap,
        email: null,
        fbc: VISITA.fbc,
        fbp: VISITA.fbp,
        pagina: VISITA.pagina,
        ip: "203.0.113.7",
        userAgent: "Navegador de teste",
        etiqueta: "lojista",
      },
    ],
  ]);
});

const GOOGLE = { conta: "1234567890", conversao: "987654321" };

test("concluir: com Google Ads configurado agenda os dois envios, cada um com o evento da sessão", async () => {
  const d = paraConcluir({ googleAds: GOOGLE }, {}, sessao({ origem: { ...VISITA, gclid: "Cj0KCQexemplo" } }));
  const r = await concluir(pedido("concluir", FINAL), d.deps);
  assert.equal(r.status, 200);
  assert.equal(d.tarefas.length, 2);
  assert.deepEqual(d.de("enviarConversaoGoogle"), [], "nada sai antes da resposta");
  for (const t of d.tarefas) await t();
  assert.equal(d.de("enviarLead").length, 1);
  assert.deepEqual(d.de("enviarConversaoGoogle"), [
    ["enviarConversaoGoogle", { tenantId: LOJA, sessaoId: SESSAO, eventId: EVENTO, quando: AGORA, conta: GOOGLE.conta, conversao: GOOGLE.conversao, gclid: "Cj0KCQexemplo" }],
  ]);
});

test("concluir: o Google não depende do Meta (pixel de servidor desligado) nem o derruba (falha)", async () => {
  const d = paraConcluir(
    { googleAds: GOOGLE, pixel: { navegador: true, servidor: false } },
    {
      enviarConversaoGoogle: async () => {
        throw new Error("google fora");
      },
    },
    sessao({ origem: { ...VISITA, gclid: "Cj0KCQexemplo" } }),
  );
  const r = await concluir(pedido("concluir", FINAL), d.deps);
  assert.equal(r.status, 200);
  assert.equal(d.tarefas.length, 1, "só o do Google");
  await d.tarefas[0](); // a falha é engolida
  assert.equal(d.de("enviarLead").length, 0);
});

test("concluir: sem conta configurada não agenda o Google; cadastro repetido não reenvia", async () => {
  const sem = paraConcluir();
  await concluir(pedido("concluir", FINAL), sem.deps);
  assert.equal(sem.tarefas.length, 1, "só o Meta");
  const repetido = paraConcluir({ googleAds: GOOGLE }, { concluirSessao: async () => ({ captureId: CADASTRO, novo: false }) });
  await concluir(pedido("concluir", FINAL), repetido.deps);
  assert.equal(repetido.tarefas.length, 0);
});

test("concluir: repetido devolve a mesma resposta e não chama o Meta de novo", async () => {
  const respostasDaRpc = [
    { captureId: CADASTRO, novo: true },
    { captureId: CADASTRO, novo: false },
  ];
  const d = paraConcluir({}, {
    concluirSessao: async (...a) => {
      d.chamadas.push(["concluirSessao", ...a]);
      return respostasDaRpc.shift() ?? { captureId: CADASTRO, novo: false };
    },
  });
  const primeiro = await lida(await concluir(pedido("concluir", FINAL), d.deps));
  // Na segunda vez a sessão já está qualificada no banco.
  const repetido = paraConcluir({}, { concluirSessao: d.deps.concluirSessao, depois: d.deps.depois }, sessao({ estado: "qualificado" }));
  const segundo = await lida(await concluir(pedido("concluir", FINAL), repetido.deps));

  assert.equal(primeiro.status, 200);
  assert.deepEqual(segundo, primeiro);
  assert.equal(d.de("concluirSessao").length, 2, "a RPC é chamada de novo e devolve o mesmo cadastro");
  assert.equal(d.de("depois").length, 1, "um Lead só");
  assert.equal(d.tarefas.length, 1);
});

test("concluir: caminho refeito que desqualifica não vira cadastro, não chama o Meta e não devolve número", async () => {
  const d = paraConcluir();
  const r = await concluir(pedido("concluir", { ...FINAL, escolhas: { perfil: "proprio" } }), d.deps);
  const texto = await r.text();

  assert.equal(r.status, 200);
  assert.deepEqual(JSON.parse(texto), { estado: "desqualificado" });
  assert.ok(!texto.includes("5511900000000"));
  // A sessão fecha desqualificada, sem os valores que vieram no corpo.
  assert.deepEqual(d.escritas(), ["registrarPasso"]);
  assert.deepEqual(d.de("registrarPasso"), [
    [
      "registrarPasso",
      LOJA,
      SESSAO,
      { estado: "desqualificado", escolhas: { perfil: "proprio" }, preenchidos: [], ultimoNo: "fora", fim: "fora", motivo: "Uso próprio" },
    ],
  ]);
  assert.equal(d.tarefas.length, 0);
});

test("concluir: sessão que já fechou desqualificada não reabre, mesmo com respostas que qualificam", async () => {
  const d = paraConcluir({}, {}, sessao({ estado: "desqualificado" }));
  const r = await lida(await concluir(pedido("concluir", FINAL), d.deps));

  assert.deepEqual(r, { status: 200, corpo: { estado: "desqualificado" } });
  assert.deepEqual(d.escritas(), []);
  assert.deepEqual(d.de("chatDaSessao"), []);
});

test("concluir: opção que não existe ou caminho que não chega num fim é 409", async () => {
  const incompletos = [
    { ...FINAL, escolhas: { perfil: "nao_existe" } },
    { ...FINAL, escolhas: {} },
    { ...FINAL, campos: { nome: NOME } },
    { ...FINAL, campos: {} },
  ];
  for (const corpo of incompletos) {
    const d = paraConcluir();
    const r = await lida(await concluir(pedido("concluir", corpo), d.deps));
    assert.deepEqual(r, { status: 409, corpo: { error: "incompleto" } }, JSON.stringify(corpo.escolhas));
    assert.deepEqual(d.escritas(), []);
  }
});

test("concluir: fim qualificado sem campo de WhatsApp no caminho é 409", async () => {
  const semZap: ChatFlow = { ...ROTEIRO, edges: ROTEIRO.edges.map((e) => (e.from === "nome" ? { ...e, to: "ok" } : e)) };
  const d = paraConcluir({}, {}, sessao(), semZap);
  const r = await lida(await concluir(pedido("concluir", { ...FINAL, campos: { nome: NOME } }), d.deps));

  assert.deepEqual(r, { status: 409, corpo: { error: "incompleto" } });
  assert.deepEqual(d.escritas(), []);
});

test("concluir: WhatsApp inválido é 422 com o nó e o motivo, e nada é gravado", async () => {
  const invalido = validarCampo("whatsapp", "123");
  assert.ok(!invalido.ok);
  const d = paraConcluir();
  const r = await lida(await concluir(pedido("concluir", { ...FINAL, campos: { nome: NOME, zap: "123" } }), d.deps));

  assert.deepEqual(r, { status: 422, corpo: { error: "campo", no: "zap", motivo: invalido.motivo } });
  assert.deepEqual(d.escritas(), []);
});

/** Como nos modelos: depois do WhatsApp, um e-mail que dá para pular; e uma observação obrigatória. */
const COM_EMAIL: ChatFlow = {
  ...ROTEIRO,
  nodes: [
    ...ROTEIRO.nodes,
    { id: "email", type: "campo", field: "email", text: "Qual é o seu e-mail?", label: "E-mail", opcional: true },
    { id: "obs", type: "campo", field: "texto", text: "Quer contar mais alguma coisa?", label: "Observação" },
  ],
  edges: [
    ...ROTEIRO.edges.filter((e) => e.from !== "zap"),
    { from: "zap", out: "next", to: "email" },
    { from: "email", out: "next", to: "obs" },
    { from: "obs", out: "next", to: "ok" },
  ],
};

test("concluir: e-mail preenchido vai em hash para o banco e texto livre vai em `textos`", async () => {
  const brutos = { nome: NOME, zap: ZAP, email: " Ana@Exemplo.com.br ", obs: "Quero o catálogo de verão" };
  const { validos } = esperado(COM_EMAIL, { perfil: "revenda" }, brutos, "Kit Verão");
  const d = paraConcluir({}, {}, sessao(), COM_EMAIL);
  const r = await concluir(pedido("concluir", { ...FINAL, campos: brutos }), d.deps);

  assert.equal(r.status, 200);
  const [, , , gravado] = d.de("concluirSessao")[0] as [string, string, string, Record<string, unknown>];
  // `validarCampo` devolve o e-mail com trim e em minúsculas: é o `em` do Meta e do contato do Bling.
  assert.equal(gravado.emailHash, sha256Hex(validos.email));
  assert.match(String(gravado.emailHash), /^[0-9a-f]{64}$/);
  assert.deepEqual(gravado.campos, { nome: validos.nome, textos: { obs: validos.obs }, email: true });
  assert.deepEqual(gravado.preenchidos, ["nome", "zap", "email", "obs"]);
  assert.ok(!JSON.stringify(gravado).toLowerCase().includes("exemplo.com.br"), "o e-mail não vai em claro para o banco");
  // O Meta recebe o e-mail em memória (o hash dele é feito na Task 4).
  await d.tarefas[0]();
  const [, lead] = d.de("enviarLead")[0] as [string, { email: string | null }];
  assert.equal(lead.email, validos.email);
});

test("concluir: e-mail pulado ainda qualifica, sem hash, fora dos preenchidos e fora do resumo", async () => {
  const brutos = { nome: NOME, zap: ZAP, email: "", obs: "Quero o catálogo de verão" };
  const { validos, resumo } = esperado(COM_EMAIL, { perfil: "revenda" }, brutos, "Kit Verão");
  const d = paraConcluir({}, {}, sessao(), COM_EMAIL);
  const r = await lida(await concluir(pedido("concluir", { ...FINAL, campos: brutos }), d.deps));

  assert.equal(r.status, 200);
  assert.equal(r.corpo.estado, "qualificado");
  assert.deepEqual(r.corpo.resumo, resumo.linhas);
  const [, , , gravado] = d.de("concluirSessao")[0] as [string, string, string, Record<string, unknown>];
  assert.equal(gravado.emailHash, null);
  assert.deepEqual(gravado.preenchidos, ["nome", "zap", "obs"]);
  assert.deepEqual(gravado.campos, { nome: validos.nome, textos: { obs: validos.obs } });
  await d.tarefas[0]();
  const [, lead] = d.de("enviarLead")[0] as [string, { email: string | null }];
  assert.equal(lead.email, null);
});

test("concluir: vazio em campo obrigatório é 409; o WhatsApp nunca dá para pular", async () => {
  const cheios = { nome: NOME, zap: ZAP, email: "", obs: "Quero o catálogo de verão" };
  // Roteiro forjado com o WhatsApp marcado como opcional: a regra do servidor não depende do schema.
  const zapOpcional: ChatFlow = {
    ...COM_EMAIL,
    nodes: COM_EMAIL.nodes.map((n) => (n.id === "zap" ? { ...n, opcional: true } : n)),
  };
  const casos: [ChatFlow, Record<string, string>][] = [
    [COM_EMAIL, { ...cheios, nome: "" }],
    [COM_EMAIL, { ...cheios, obs: "" }],
    [COM_EMAIL, { ...cheios, zap: "" }],
    [zapOpcional, { ...cheios, zap: "" }],
  ];
  for (const [roteiro, campos] of casos) {
    const d = paraConcluir({}, {}, sessao(), roteiro);
    const r = await lida(await concluir(pedido("concluir", { ...FINAL, campos }), d.deps));
    assert.deepEqual(r, { status: 409, corpo: { error: "incompleto" } }, JSON.stringify(campos));
    assert.deepEqual(d.escritas(), []);
  }
});

test("concluir: destino grupo usa o link da loja do chat e leva o cadastro no cid", async () => {
  const grupo: Partial<Ajustes> = { destino: { tipo: "grupo", trackedLinkId: LINK } };
  const comLink = (dominioAtivo: string | null) =>
    paraConcluir(grupo, {
      linkDoGrupo: async (tenantId, linkId) => {
        d.chamadas.push(["linkDoGrupo", tenantId, linkId]);
        return tenantId === LOJA && linkId === LINK ? { id: LINK, slug: "grupo-vip", dominioAtivo } : null;
      },
    });

  let d = comLink("links.loja-exemplo.com.br");
  const r = await lida(await concluir(pedido("concluir", FINAL), d.deps));
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo.destino, { tipo: "grupo", https: `https://links.loja-exemplo.com.br/grupo-vip?cid=${CADASTRO}`, deep: null });
  assert.deepEqual(d.de("linkDoGrupo"), [["linkDoGrupo", LOJA, LINK]]);
  const [, , , gravado] = d.de("concluirSessao")[0] as [string, string, string, Record<string, unknown>];
  assert.equal(gravado.trackedLinkId, LINK);

  // Sem domínio próprio ativo, o link é o /r/ do Girumo.
  d = comLink(null);
  const semDominio = await lida(await concluir(pedido("concluir", FINAL), d.deps));
  const url = new URL((semDominio.corpo.destino as { https: string }).https);
  assert.equal(url.pathname, "/r/grupo-vip");
  assert.equal(url.searchParams.get("cid"), CADASTRO);
});

test("concluir: link de grupo que não é da loja do chat cai em mensagem, e o cadastro fica sem link", async (t) => {
  const avisos = t.mock.method(console, "warn", () => {});
  // O dublê padrão de `linkDoGrupo` devolve null: é o que a store devolve para link de outra loja.
  const d = paraConcluir({ destino: { tipo: "grupo", trackedLinkId: LINK } });
  const r = await lida(await concluir(pedido("concluir", FINAL), d.deps));

  assert.equal(r.status, 200);
  assert.equal(r.corpo.estado, "qualificado");
  assert.deepEqual(r.corpo.destino, { tipo: "mensagem" });
  const [, , , gravado] = d.de("concluirSessao")[0] as [string, string, string, Record<string, unknown>];
  assert.equal(gravado.trackedLinkId, null);
  assert.equal(avisos.mock.callCount(), 1);

  // Destino grupo ainda sem link escolhido (o rascunho aceita vazio): nem consulta o banco.
  const vazio = paraConcluir({ destino: { tipo: "grupo", trackedLinkId: "" } });
  const semLink = await lida(await concluir(pedido("concluir", FINAL), vazio.deps));
  assert.deepEqual(semLink.corpo.destino, { tipo: "mensagem" });
  assert.deepEqual(vazio.de("linkDoGrupo"), []);
});

test("concluir: deep link desligado devolve deep null; destino mensagem não devolve link", async (t) => {
  t.mock.method(console, "warn", () => {});
  const semDeep = paraConcluir({ deepLink: false });
  const r = await lida(await concluir(pedido("concluir", FINAL), semDeep.deps));
  const destino = r.corpo.destino as { tipo: string; https: string; deep: string | null };
  assert.equal(destino.tipo, "whatsapp");
  assert.equal(destino.deep, null);
  assert.match(destino.https, /^https:\/\//);

  const mensagem = paraConcluir({ destino: { tipo: "mensagem" } });
  assert.deepEqual((await lida(await concluir(pedido("concluir", FINAL), mensagem.deps))).corpo.destino, { tipo: "mensagem" });

  // Número que não dá para montar: a pessoa já é cadastro e vê a mensagem do fim.
  const semNumero = paraConcluir({ destino: { tipo: "whatsapp", numero: "" } });
  const caiu = await lida(await concluir(pedido("concluir", FINAL), semNumero.deps));
  assert.equal(caiu.status, 200);
  assert.deepEqual(caiu.corpo.destino, { tipo: "mensagem" });
  assert.deepEqual(semNumero.de("concluirSessao").length, 1);
});

test("concluir: pixel do servidor desligado não agenda o Meta", async () => {
  const d = paraConcluir({ pixel: { navegador: true, servidor: false } });
  const r = await concluir(pedido("concluir", FINAL), d.deps);
  assert.equal(r.status, 200);
  assert.deepEqual(d.de("depois"), []);
});

test("concluir: erro do Meta ou do agendamento nunca quebra a resposta, e o log não leva o número", async (t) => {
  const avisos = t.mock.method(console, "warn", () => {});
  const semAgenda = paraConcluir({}, {
    depois: () => {
      throw new Error("fora do escopo do pedido");
    },
  });
  assert.equal((await concluir(pedido("concluir", FINAL), semAgenda.deps)).status, 200);

  const metaFora = paraConcluir({}, {
    enviarLead: async () => {
      throw new Error("graph fora do ar");
    },
  });
  assert.equal((await concluir(pedido("concluir", FINAL), metaFora.deps)).status, 200);
  await assert.doesNotReject(metaFora.tarefas[0]());

  const linhas = avisos.mock.calls.map((c) => String(c.arguments[0]));
  assert.deepEqual(linhas, [
    `[chat/capi] ${LOJA}: Lead não agendado: fora do escopo do pedido`,
    `[chat/capi] ${LOJA}: graph fora do ar`,
  ]);
});

test("concluir: a RPC recusando vira 200 desqualificado, 404 ou 422 no campo do WhatsApp, sem Meta", async () => {
  const fechou = paraConcluir({}, {
    concluirSessao: async () => {
      throw new ErroDeConclusao("sessao_desqualificada");
    },
  });
  assert.deepEqual(await lida(await concluir(pedido("concluir", FINAL), fechou.deps)), { status: 200, corpo: { estado: "desqualificado" } });
  assert.deepEqual(fechou.de("depois"), []);

  const sumiu = paraConcluir({}, {
    concluirSessao: async () => {
      throw new ErroDeConclusao("sessao_nao_encontrada");
    },
  });
  assert.deepEqual(await lida(await concluir(pedido("concluir", FINAL), sumiu.deps)), { status: 404, corpo: { error: "sessao" } });
  assert.deepEqual(sumiu.de("depois"), []);

  // O banco não tirou chave de telefone de um número que a validação aceitou: é erro do campo, não 500.
  const semChave = paraConcluir({}, {
    concluirSessao: async () => {
      throw new ErroDeConclusao("whatsapp_invalido");
    },
  });
  assert.deepEqual(await lida(await concluir(pedido("concluir", FINAL), semChave.deps)), {
    status: 422,
    corpo: { error: "campo", no: "zap", motivo: "formato" },
  });
  assert.deepEqual(semChave.de("depois"), []);
});

test("concluir: cadastro apagado depois da conclusão responde como repetido, sem Meta e sem cid", async () => {
  const apagado = { concluirSessao: async () => ({ captureId: null, novo: false }) };
  const d = paraConcluir({}, apagado, sessao({ estado: "qualificado" }));
  const r = await lida(await concluir(pedido("concluir", FINAL), d.deps));
  assert.equal(r.status, 200);
  assert.equal(r.corpo.estado, "qualificado");
  assert.equal(r.corpo.evento, EVENTO);
  assert.equal((r.corpo.destino as { tipo: string }).tipo, "whatsapp");
  assert.deepEqual(d.de("depois"), []);

  const grupo = paraConcluir({ destino: { tipo: "grupo", trackedLinkId: LINK } }, {
    ...apagado,
    linkDoGrupo: async () => ({ id: LINK, slug: "grupo-vip", dominioAtivo: "links.loja-exemplo.com.br" }),
  }, sessao({ estado: "qualificado" }));
  const comGrupo = await lida(await concluir(pedido("concluir", FINAL), grupo.deps));
  assert.deepEqual(comGrupo.corpo.destino, { tipo: "grupo", https: "https://links.loja-exemplo.com.br/grupo-vip", deep: null });
  assert.deepEqual(grupo.de("depois"), []);
});

test("concluir: sessão que não existe é 404; chat pausado ou de outra loja é 404", async () => {
  const semSessao = paraConcluir({}, {}, null);
  assert.deepEqual(await lida(await concluir(pedido("concluir", FINAL), semSessao.deps)), { status: 404, corpo: { error: "sessao" } });
  assert.deepEqual(semSessao.de("limitar"), []);

  const outraLoja = paraConcluir({}, {}, sessao({ tenantId: OUTRA_LOJA }));
  assert.deepEqual(await lida(await concluir(pedido("concluir", FINAL), outraLoja.deps)), { status: 404, corpo: { error: "chat" } });
  assert.deepEqual(outraLoja.de("chatDaSessao"), [["chatDaSessao", OUTRA_LOJA, CHAT_ID]]);
  for (const d of [semSessao, outraLoja]) assert.deepEqual(d.escritas(), []);
});

test("concluir: teto por pessoa e por chat estourado é 429; sem IP a chave é sem-ip", async () => {
  const chaves: string[] = [];
  const d = paraConcluir({}, {
    limitar: async (chave) => {
      chaves.push(chave);
      return true;
    },
  });
  const r = await lida(await concluir(pedido("concluir", FINAL, { "x-forwarded-for": null }), d.deps));

  assert.deepEqual(r, { status: 429, corpo: { error: "limite" } });
  assert.deepEqual(chaves, [`chat-concluir:sem-ip:${CHAT_ID}`]);
  assert.deepEqual(d.escritas(), []);
});

test("concluir: chave a mais, token fora do teste e valor grande demais são 400, antes de qualquer leitura", async () => {
  const ruins = [
    { ...FINAL, telefone: "+5511911111111" },
    { ...FINAL, token: "t-publicado" },
    { ...FINAL, campos: ["nome", "zap"] },
    { ...FINAL, campos: { nome: "a".repeat(501), zap: ZAP } },
    { ...FINAL, campos: { nome: 7, zap: ZAP } },
    { ...FINAL, sessao: "nao-e-uuid" },
  ];
  for (const corpo of ruins) {
    const d = paraConcluir();
    const r = await lida(await concluir(pedido("concluir", corpo), d.deps));
    assert.deepEqual(r, { status: 400, corpo: { error: "corpo" } }, JSON.stringify(corpo).slice(0, 80));
    assert.deepEqual(d.chamadas, []);
  }
});

test("concluir: pedido de outra origem é 403 e o corpo com os dados nem é lido", async () => {
  const d = paraConcluir();
  const r = await lida(await concluir(pedido("concluir", FINAL, { origin: "https://loja-exemplo.com.br", "sec-fetch-site": "cross-site" }), d.deps));
  assert.deepEqual(r, { status: 403, corpo: { error: "origem" } });
  assert.deepEqual(d.chamadas, []);
});

test("concluir de teste: anda no rascunho, devolve destino e resumo, não grava e não chama o Meta nem o Google", async () => {
  const d = paraConcluir({ googleAds: { conta: "1234567890", conversao: "987654321" } });
  const corpo = { sessao: "teste", token: "t-teste", escolhas: { perfil: "atacado" }, campos: { nome: NOME, zap: ZAP } };
  const r = await lida(await concluir(pedido("concluir", corpo), d.deps));
  const { resumo } = esperado(RASCUNHO, { perfil: "atacado" }, { nome: NOME, zap: ZAP }, null);
  const links = whatsappSendLinks("+5511900000000", resumo.texto);
  assert.ok(links);

  assert.deepEqual(r, {
    status: 200,
    corpo: {
      estado: "qualificado",
      evento: "teste",
      etiqueta: "lojista",
      codigo: "LOJ",
      resumo: resumo.linhas,
      destino: { tipo: "whatsapp", https: links.https, deep: links.deep },
    },
  });
  // Nem sessão lida, nem teto gasto, nem RPC, nem Meta: só o rascunho foi buscado.
  assert.deepEqual(d.chamadas, [["chatParaTeste", PUBLICO]]);
  assert.equal(d.tarefas.length, 0);
});

test("concluir de teste: exige token de teste; desqualificado e campo inválido respondem como o de verdade", async () => {
  const base = { sessao: "teste", escolhas: { perfil: "atacado" }, campos: { nome: NOME, zap: ZAP } };
  for (const corpo of [base, { ...base, token: "t-publicado" }, { ...base, token: "lixo" }]) {
    const d = paraConcluir();
    assert.deepEqual(await lida(await concluir(pedido("concluir", corpo), d.deps)), { status: 401, corpo: { error: "token" } });
    assert.deepEqual(d.chamadas, []);
  }

  const fora = paraConcluir();
  const desqualificado = await lida(await concluir(pedido("concluir", { ...base, token: "t-teste", escolhas: { perfil: "proprio" } }), fora.deps));
  assert.deepEqual(desqualificado, { status: 200, corpo: { estado: "desqualificado" } });

  const ruim = paraConcluir();
  const invalido = await lida(await concluir(pedido("concluir", { ...base, token: "t-teste", campos: { nome: NOME, zap: "123" } }), ruim.deps));
  assert.equal(invalido.status, 422);
  assert.equal(invalido.corpo.no, "zap");
  for (const d of [fora, ruim]) assert.deepEqual(d.escritas(), []);
});

test("concluir de teste: destino grupo vem sem cid, porque não há cadastro", async () => {
  const d = paraConcluir({ destino: { tipo: "grupo", trackedLinkId: LINK } }, {
    linkDoGrupo: async () => ({ id: LINK, slug: "grupo-vip", dominioAtivo: "links.loja-exemplo.com.br" }),
  });
  const corpo = { sessao: "teste", token: "t-teste", escolhas: { perfil: "revenda" }, campos: { nome: NOME, zap: ZAP } };
  const r = await lida(await concluir(pedido("concluir", corpo), d.deps));

  assert.deepEqual(r.corpo.destino, { tipo: "grupo", https: "https://links.loja-exemplo.com.br/grupo-vip", deep: null });
  assert.deepEqual(d.escritas(), []);
});

test("concluir: erro do banco vira 500 e o log leva só a rota e o erro", async (t) => {
  const erros = t.mock.method(console, "error", () => {});
  const d = paraConcluir({}, {
    concluirSessao: async () => {
      throw new Error("banco fora do ar");
    },
  });
  const r = await lida(await concluir(pedido("concluir", FINAL), d.deps));

  assert.deepEqual(r, { status: 500, corpo: { error: "erro" } });
  assert.deepEqual(
    erros.mock.calls.map((c) => c.arguments),
    [["[chat] concluir: banco fora do ar"]],
  );
  assert.deepEqual(d.de("depois"), []);
});

// --- Jornada: a visita medida ------------------------------------------------------------------

const JORNADA = { g: "7k3f2abcdefghjkmnpqrstvwxy", s: "8m4g3abcdefghjkmnpqrstvwxy" };
const COM_JORNADA = { ...FINAL, jornada: JORNADA };

test("sessao: com a visita, agenda o evento chat com a página sem query e os sites do chat", async () => {
  for (const escolha of ["revenda", "proprio"]) {
    const d = dubles();
    const r = await abrir(pedido("sessao", primeira({ jornada: JORNADA, escolhas: { perfil: escolha } })), d.deps);
    assert.equal(r.status, 200);
    assert.deepEqual(d.de("jornadaChatAbriu"), [
      [
        "jornadaChatAbriu",
        {
          tenantId: LOJA,
          jornada: JORNADA,
          sessaoId: SESSAO,
          pagina: "https://loja-exemplo.com.br/kits",
          site: "https://loja-exemplo.com.br",
          dominios: CHAT.dominios,
        },
      ],
    ]);
  }
});

test("sessao: sem visita, visita torta, aberto direto e teste não registram nada", async () => {
  const casos = [{}, { jornada: null }, { jornada: { g: "x", s: "y" } }, { jornada: JORNADA, site: null }, { jornada: JORNADA, token: "t-teste" }];
  for (const mudancas of casos) {
    const d = dubles();
    const r = await abrir(pedido("sessao", primeira(mudancas)), d.deps);
    assert.equal(r.status, 200, JSON.stringify(mudancas));
    assert.deepEqual([...d.de("jornadaChatAbriu"), ...d.de("jornadaLigada")], [], JSON.stringify(mudancas));
  }
});

test("concluir: com a visita, o código dela vai na mensagem do WhatsApp; a resposta no resto é a mesma", async () => {
  const sem = paraConcluir();
  const antes = await lida(await concluir(pedido("concluir", FINAL), sem.deps));
  assert.deepEqual([...sem.de("jornadaLigada"), ...sem.de("jornadaChatConcluiu")], []);

  const com = paraConcluir();
  const depois = await lida(await concluir(pedido("concluir", COM_JORNADA), com.deps));
  const { resumo } = esperado(ROTEIRO, { perfil: "revenda" }, { nome: NOME, zap: ZAP }, "Kit Verão");
  const links = whatsappSendLinks("+5511900000000", `${resumo.texto}·7K3F2`);
  assert.ok(links);
  assert.deepEqual(depois, { status: 200, corpo: { ...antes.corpo, destino: { tipo: "whatsapp", ...links } } });
  assert.ok(decodeURIComponent(links.https).endsWith("Código LOJ·7K3F2"));
  assert.deepEqual(com.de("jornadaLigada"), [["jornadaLigada", LOJA]]);
  assert.deepEqual(com.de("jornadaChatConcluiu"), [
    ["jornadaChatConcluiu", { tenantId: LOJA, jornada: JORNADA, whatsapp: validado(ZAP), email: null }],
  ]);
});

test("concluir: loja desligada, lenta ou com erro na Jornada responde como antes, sem esperar", async () => {
  const antes = await lida(await concluir(pedido("concluir", FINAL), paraConcluir().deps));
  const casos: DepsDoChat["jornadaLigada"][] = [
    async () => false,
    () => new Promise<boolean>(() => {}),
    async () => {
      throw new Error("banco fora do ar");
    },
  ];
  for (const jornadaLigada of casos) {
    const d = paraConcluir({}, { jornadaLigada });
    const inicio = Date.now();
    assert.deepEqual(await lida(await concluir(pedido("concluir", COM_JORNADA), d.deps)), antes);
    assert.ok(Date.now() - inicio < 600, "a resposta não espera a Jornada além do prazo");
  }
});

test("concluir: resumo no teto continua em 1000 caracteres, com o código inteiro na última linha", async () => {
  const perguntas = ["a", "b", "c", "d"];
  const roteiro: ChatFlow = {
    v: 1,
    start: "a",
    nodes: [
      ...perguntas.map((id) => ({ id, type: "campo" as const, field: "texto" as const, text: `Conte ${id}`, label: id.toUpperCase() })),
      ...ROTEIRO.nodes.filter((n) => n.id === "zap" || n.id === "ok"),
    ],
    edges: [...perguntas.map((from, i) => ({ from, out: "next", to: perguntas[i + 1] ?? "zap" })), { from: "zap", out: "next", to: "ok" }],
  };
  const campos = { ...Object.fromEntries(perguntas.map((id) => [id, "x".repeat(500)])), zap: ZAP };
  const d = paraConcluir({}, {}, sessao(), roteiro);
  const r = await lida(await concluir(pedido("concluir", { sessao: SESSAO, escolhas: {}, campos, jornada: JORNADA }), d.deps));

  const texto = new URL((r.corpo.destino as { https: string }).https).searchParams.get("text") ?? "";
  assert.ok(texto.length <= TETO_DO_RESUMO, String(texto.length));
  assert.ok(texto.length > TETO_DO_RESUMO - 20, "o resumo estava no teto");
  assert.ok(texto.endsWith("\nCódigo LOJ·7K3F2"), texto.slice(-40));
});

test("concluir: destino grupo e mensagem não consultam a liberação, mas ligam a pessoa", async () => {
  const d = paraConcluir({ destino: { tipo: "mensagem" } });
  await concluir(pedido("concluir", COM_JORNADA), d.deps);
  assert.deepEqual(d.de("jornadaLigada"), []);
  assert.equal(d.de("jornadaChatConcluiu").length, 1);
});

test("concluir: desqualificado não identifica ninguém; repetido não identifica de novo; teste ignora a visita", async () => {
  const desqualificado = paraConcluir();
  await concluir(pedido("concluir", { ...COM_JORNADA, escolhas: { perfil: "proprio" } }), desqualificado.deps);
  assert.deepEqual(desqualificado.de("jornadaChatConcluiu"), []);

  const repetido = paraConcluir({}, { concluirSessao: async () => ({ captureId: CADASTRO, novo: false }) });
  await concluir(pedido("concluir", COM_JORNADA), repetido.deps);
  assert.deepEqual(repetido.de("jornadaChatConcluiu"), []);

  const teste = paraConcluir();
  const corpo = { sessao: "teste", token: "t-teste", escolhas: { perfil: "revenda" }, campos: FINAL.campos };
  const semVisita = await lida(await concluir(pedido("concluir", corpo), paraConcluir().deps));
  assert.deepEqual(await lida(await concluir(pedido("concluir", { ...corpo, jornada: JORNADA }), teste.deps)), semVisita);
  assert.deepEqual([...teste.escritas(), ...teste.de("jornadaLigada")], []);
});

/** O texto que o link do WhatsApp leva. */
function mensagemDe(corpo: Record<string, unknown>): string {
  return new URL((corpo.destino as { https: string }).https).searchParams.get("text") ?? "";
}

/** O roteiro com o fim qualificado trocando de código. */
function comCodigoNoFim(code: string | undefined): ChatFlow {
  return { ...ROTEIRO, nodes: ROTEIRO.nodes.map((n) => (n.id === "ok" && n.type === "fim" ? { ...n, code } : n)) };
}

test("concluir: o código do visitante só é acrescentado, nunca toma o lugar do que a loja ou a cliente escreveu", async () => {
  const casos: [code: string | undefined, contexto: string | null, fim: string][] = [
    ["LOJ", "Kit Verão", "\nCódigo LOJ·7K3F2"],
    ["AT123", "Kit Verão", "\nCódigo AT123·7K3F2"],
    ["24H24", null, "\nCódigo 24H24·7K3F2"],
    [undefined, "Kit (10PCS)", "\nInteresse: Kit (10PCS) (7K3F2)"],
  ];
  for (const [code, contexto, fim] of casos) {
    const d = paraConcluir({}, {}, sessao({ contexto }), comCodigoNoFim(code));
    const r = await lida(await concluir(pedido("concluir", COM_JORNADA), d.deps));
    assert.ok(mensagemDe(r.corpo).endsWith(fim), JSON.stringify(mensagemDe(r.corpo)));
    assert.equal(r.corpo.codigo, code ?? null);
  }
});

test("concluir: no teto, o texto livre encolhe e o e-mail e o código chegam inteiros", async () => {
  const textos = ["a", "b"];
  const roteiro: ChatFlow = {
    v: 1,
    start: "a",
    nodes: [
      ...textos.map((id) => ({ id, type: "campo" as const, field: "texto" as const, text: `Conte ${id}`, label: id.toUpperCase() })),
      { id: "mail", type: "campo", field: "email", text: "E-mail?", label: "E-mail" },
      ...ROTEIRO.nodes.filter((n) => n.id === "zap" || n.id === "ok"),
    ],
    edges: [
      { from: "a", out: "next", to: "b" },
      { from: "b", out: "next", to: "mail" },
      { from: "mail", out: "next", to: "zap" },
      { from: "zap", out: "next", to: "ok" },
    ],
  };
  const email = "compras.da.loja@exemplo.com.br";
  const corpo = { sessao: SESSAO, escolhas: {}, campos: { a: "x".repeat(500), b: "y".repeat(500), mail: email, zap: ZAP } };
  const sem = await lida(await concluir(pedido("concluir", corpo), paraConcluir({}, {}, sessao({ contexto: null }), roteiro).deps));
  const com = await lida(
    await concluir(pedido("concluir", { ...corpo, jornada: JORNADA }), paraConcluir({}, {}, sessao({ contexto: null }), roteiro).deps),
  );

  const texto = mensagemDe(com.corpo);
  assert.ok(mensagemDe(sem.corpo).length > TETO_DO_RESUMO - 6, "o código não cabe sem encolher algo");
  assert.ok(texto.length <= TETO_DO_RESUMO, String(texto.length));
  assert.ok(texto.endsWith(`\nE-mail: ${email}\nCódigo LOJ·7K3F2`), texto.slice(-80));
  assert.deepEqual(com.corpo.resumo, sem.corpo.resumo);
});

test("concluir: o prazo da liberação só conta depois do banco, não desde antes dele", async () => {
  const esperar = (ms: number) => new Promise<void>((pronto) => setTimeout(pronto, ms));
  const lenta = paraConcluir({}, {
    jornadaLigada: async () => {
      await esperar(220);
      return true;
    },
    concluirSessao: async () => {
      await esperar(300);
      return { captureId: CADASTRO, novo: true };
    },
  });
  assert.ok(mensagemDe((await lida(await concluir(pedido("concluir", COM_JORNADA), lenta.deps))).corpo).endsWith("·7K3F2"));

  let gravou = 0;
  const nunca = paraConcluir({}, {
    jornadaLigada: () => new Promise<boolean>(() => {}),
    concluirSessao: async () => {
      await esperar(200);
      gravou = Date.now();
      return { captureId: CADASTRO, novo: true };
    },
  });
  const r = await lida(await concluir(pedido("concluir", COM_JORNADA), nunca.deps));
  const depois = Date.now() - gravou;
  assert.ok(!mensagemDe(r.corpo).includes("7K3F2"));
  assert.ok(depois >= 130 && depois < 500, String(depois));
});

test("jornada com `c: 2`: a restrição chega às duas portas do chat; lixo no `c` não perde a visita", async () => {
  for (const [c, esperada] of [
    [2, { ...JORNADA, c: 2 }],
    ["lixo", JORNADA],
    [undefined, JORNADA],
  ] as const) {
    const jornada = { ...JORNADA, ...(c === undefined ? {} : { c }) };
    const aberta = dubles();
    assert.equal((await abrir(pedido("sessao", primeira({ jornada })), aberta.deps)).status, 200);
    const fim = paraConcluir();
    assert.equal((await concluir(pedido("concluir", { ...FINAL, jornada }), fim.deps)).status, 200);
    for (const [, chamada] of [...aberta.de("jornadaChatAbriu"), ...fim.de("jornadaChatConcluiu")]) {
      assert.deepEqual((chamada as { jornada: unknown }).jornada, esperada);
    }
    assert.equal(aberta.de("jornadaChatAbriu").length + fim.de("jornadaChatConcluiu").length, 2);
  }
});
