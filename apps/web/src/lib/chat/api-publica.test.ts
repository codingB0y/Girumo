import assert from "node:assert/strict";
import { test } from "node:test";

import { AJUSTES_PADRAO, APARENCIA_PADRAO } from "@/lib/chat/schema";
import type { ChatFlow } from "@/lib/chat/tipos";
import type { TokenDoChat } from "@/lib/chat/token";
import type { ChatPublicado } from "@/lib/stores/chat-flows";
import type { SessaoDoChat } from "@/lib/stores/chat-sessions";

import { abrir, passo, type DepsDoChat } from "./api-publica";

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
const ESCRITAS = ["abrirSessao", "registrarPasso", "marcarEvento", "concluirSessao", "depois", "enviarLead"];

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
    depois: (tarefa) => {
      chamadas.push(["depois"]);
      tarefas.push(tarefa);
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
  assert.deepEqual(d.de("limitar"), [["limitar", `chat-sessao:${CHAT_ID}`, 1_200, 3_600_000]]);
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

test("passo: teto da sessão estourado é 429, antes de ler a sessão", async () => {
  const d = comSessao(sessao(), { limitar: async () => true });
  const r = await lida(await passo(pedido("passo", { sessao: SESSAO, escolhas: { perfil: "revenda" }, campos: [] }), d.deps));
  assert.deepEqual(r, { status: 429, corpo: { error: "limite" } });
  assert.deepEqual(d.chamadas, []);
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
