import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test, type TestContext } from "node:test";

import type { WorkStore } from "next/dist/server/app-render/work-async-storage.external";

import type { EstadoRow } from "@/lib/groups/estado";
import { montarGv } from "@/lib/jornada/codigo";
import { marcaDaLoja } from "@/lib/stores/jornada-sites";
import type { CorpoDaIngestao } from "@/lib/stores/jornada-visitas";

/**
 * O clique em `/r/<slug>` inteiro contra um PostgREST de mentira: link, campanha e
 * estados saem como em produção, só a rede é trocada. Prova o que o PR 2 muda — o
 * alvo vem do `enchendo` da RPC, com a loja tirada da linha do link (o clique não
 * traz loja nenhuma).
 *
 * A gravação do clique vai para o `after()`: o escopo falso só guarda a tarefa, e o
 * teste a roda quando quer — é assim que se prova que o redirect não espera o banco.
 */

// O Next lê este global uma vez, quando carrega: antes do import (dinâmico, no `before`).
(globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage = AsyncLocalStorage;

let modulo: typeof import("./short-link-click");
let noEscopo: (handler: () => Promise<Response>) => Promise<Response>;
const tarefasDepois: (() => Promise<unknown>)[] = [];

type Chamada = { metodo: string; url: URL; corpo: unknown };
type Resposta = { status: number; corpo?: unknown };

const chamadas: Chamada[] = [];
let estados: EstadoRow[] = [];
/** O que o `site_captures` falso devolve: [{id}] = cadastro da loja, [] = não é desta loja. */
let cadastros: { id?: string; source?: string; tracked_link_id?: string; created_at?: string }[] = [];
/** Rotas do banco que respondem 500 neste teste ("GET /rest/v1/tracked_links"). */
let foraDoAr = new Set<string>();
/** Rotas que nunca respondem neste teste. */
let penduradas = new Set<string>();
/** Rotas que respondem depois de tantos ms. */
let lentas = new Map<string, number>();
/** Lojas com a Jornada ligada. O módulo lembra 5 min de cada loja: cada teste usa uma só dele. */
const comJornada = new Set<string>();
/** Lojas com o aviso de cookies ligado: loja → versão do texto. */
const comAviso = new Map<string, number>();
/** O que o banco sabe do navegador que clicou, e quem saiu da lista. */
let visitantes: { consent: string; consent_version: number | null; person_id: string | null }[] = [];
let descadastros: string[] = [];
let daPessoa: Record<string, unknown[]> = {};
/** Os atendimentos do Instagram que ainda não foram clicados: ref → de quem é. */
const semClique = new Map<string, string>();
/** Na ordem em que o banco falso terminou de responder. */
const respondidas: string[] = [];

/** Lojas que trocaram para a fila. */
const comFila = new Set<string>();
const siteDaJornada = (tenant: string) => ({
  conversions: comFila.has(tenant) ? { yampi_ja_avisa: { meta: false, google: false }, meta_campaign_id: null, google: null } : null,
  tenant_id: tenant,
  site_key: "gs_abcdefghij012345",
  allowed_domains: ["loja-exemplo.com.br"],
  checkout_hosts: [],
  consent: { modo: comAviso.has(tenant) ? "aviso" : "sem_aviso", versao: comAviso.get(tenant) ?? 1, texto: null, link: null, sem_visita: false, declarado_em: null, declarado_por: null },
  own_keys: [],
  window_days: 30,
  custom_funnels: [],
  muted_alerts: {},
});

const LINK = {
  id: "link-1",
  tenant_id: "loja-a",
  campaign_group_id: "camp-1",
  slug: "moda-kids",
  target_url: "",
  clicks: 0,
  metadata: {},
  created_at: "2026-10-01T00:00:00+00:00",
  updated_at: "2026-10-01T00:00:00+00:00",
};

const CAMPANHA = {
  id: "camp-1",
  tenant_id: "loja-a",
  name: "Moda Kids",
  slug: "moda-kids",
  group_ids: ["g1@g.us", "g2@g.us"],
  auto_grow: false,
  grow_template: null,
  metadata: {} as Record<string, unknown>,
  whatsapp_community_jid: null,
  created_at: "2026-10-01T00:00:00+00:00",
  updated_at: "2026-10-01T00:00:00+00:00",
};

const postgrest = createServer((req, res) => {
  let bruto = "";
  req.on("data", (parte: Buffer) => (bruto += parte));
  req.on("end", () => {
    const chamada: Chamada = {
      metodo: req.method ?? "",
      url: new URL(req.url ?? "/", "http://postgrest.falso"),
      corpo: bruto ? JSON.parse(bruto) : undefined,
    };
    chamadas.push(chamada);
    const rota = `${chamada.metodo} ${chamada.url.pathname}`;
    if (penduradas.has(rota)) return;
    const loja = chamada.url.searchParams.get("tenant_id")?.replace("eq.", "") ?? "";
    const respostas: Record<string, Resposta> = {
      "GET /rest/v1/tenant_settings": { status: 200, corpo: [{ journey_enabled: comJornada.has(loja) }] },
      "GET /rest/v1/journey_sites": { status: 200, corpo: [siteDaJornada(loja)] },
      "GET /rest/v1/chat_flows": { status: 200, corpo: [] },
      "GET /rest/v1/custom_domains": { status: 200, corpo: chamada.url.searchParams.has("hostname") ? [{ tenant_id: LINK.tenant_id }] : [] },
      "POST /rest/v1/rpc/journey_ingest": { status: 200, corpo: [{ visit_id: "v1", visitor_id: "g1", person_id: null }] },
      "POST /rest/v1/rpc/journey_identify": { status: 200, corpo: "p1" },
      ...Object.fromEntries(["journey_people", "journey_keys", "journey_visits", "journey_sales", "chat_sessions", "bling_orders", "journey_sale_credits"].map((t) => [
        `GET /rest/v1/${t}`, { status: 200, corpo: daPessoa[t] ?? [] },
      ])),
      "GET /rest/v1/journey_visitors": { status: 200, corpo: visitantes },
      "GET /rest/v1/optouts": { status: 200, corpo: descadastros.map((phone) => ({ phone })) },
      "GET /rest/v1/tracked_links": { status: 200, corpo: [LINK] },
      "GET /rest/v1/campaign_groups": { status: 200, corpo: [CAMPANHA] },
      "POST /rest/v1/rpc/campaign_group_states": { status: 200, corpo: estados },
      "POST /rest/v1/rpc/increment_tracked_link_clicks": { status: 204 },
      "POST /rest/v1/link_click_events": { status: 201 },
      "GET /rest/v1/site_captures": { status: 200, corpo: cadastros },
    };
    if (rota === "PATCH /rest/v1/ig_runs" && !foraDoAr.has(rota)) {
      const ref = chamada.url.searchParams.get("ref")?.replace("eq.", "") ?? "";
      const dela = semClique.get(ref);
      semClique.delete(ref);
      respostas[rota] = { status: 200, corpo: dela ? [{ ig_user_id: dela }] : [] };
    }
    // Chamada que ninguém previu vira 500, para aparecer.
    const { status, corpo } = foraDoAr.has(rota)
      ? { status: 500, corpo: { code: "XX000", message: "banco fora do ar", details: null, hint: null } }
      : (respostas[rota] ?? { status: 500, corpo: { message: `inesperado: ${rota}` } });
    setTimeout(() => {
      if (corpo !== undefined) res.setHeader("Content-Type", "application/json");
      res.statusCode = status;
      res.end(corpo === undefined ? undefined : JSON.stringify(corpo));
      respondidas.push(rota);
    }, lentas.get(rota) ?? 0);
  });
});

before(async () => {
  await new Promise<void>((pronto) => postgrest.listen(0, "127.0.0.1", pronto));
  const { port } = postgrest.address() as AddressInfo;
  process.env.SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
  const { workAsyncStorage } = await import("next/dist/server/app-render/work-async-storage.external");
  const escopo = {
    afterContext: { after: (tarefa: () => Promise<unknown>) => void tarefasDepois.push(tarefa) },
  } as unknown as WorkStore;
  noEscopo = (handler) => workAsyncStorage.run(escopo, handler);
  modulo = await import("./short-link-click");
});

after(() => {
  postgrest.close();
  // As respostas penduradas seguram a conexão.
  postgrest.closeAllConnections();
});

const linha = (over: Partial<EstadoRow> & Pick<EstadoRow, "posicao" | "whatsapp_group_id" | "estado">): EstadoRow => ({
  group_id: `id-${over.posicao}`,
  name: `Moda Kids ${over.posicao}`,
  members: 300,
  capacity: 1024,
  is_admin: true,
  invite_url: `https://chat.whatsapp.com/CONVITE${over.posicao}`,
  lotado_em: null,
  lotado_por: null,
  reaberto_em: null,
  aviso_lotou_em: null,
  pode_reabrir: false,
  na_regra_menos_enchendo: false,
  na_regra_lotados: false,
  na_regra_com_gente: false,
  ...over,
});

/** O clique como a rota o faz: dentro do escopo da requisição. */
function handleShortLinkClick(req: Request, slug: string): Promise<Response> {
  return noEscopo(() => modulo.handleShortLinkClick(req, slug));
}

/** O que o Next faz depois que a resposta sai. */
async function rodarDepois(): Promise<void> {
  for (const tarefa of tarefasDepois.splice(0)) await tarefa();
}

function novoTeste(): void {
  chamadas.length = 0;
  tarefasDepois.length = 0;
  foraDoAr = new Set();
  penduradas = new Set();
  lentas = new Map();
  respondidas.length = 0;
  visitantes = [];
  descadastros = [];
  daPessoa = {};
}

const gravacoes = () =>
  chamadas.filter((c) => ["/rest/v1/rpc/increment_tracked_link_clicks", "/rest/v1/link_click_events"].includes(c.url.pathname));

/** Clique de gente no host do Girumo, de um desktop: sem deep link nem tela de entrada. */
function clique(): Request {
  return new Request("https://www.girumo.com.br/r/moda-kids", {
    headers: {
      host: "www.girumo.com.br",
      "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/129.0 Safari/537.36",
    },
  });
}

test("o clique vai para o grupo que o banco marcou como enchendo, pulando o lotado com vaga", async () => {
  novoTeste();
  estados = [
    // Lotado à mão com 300 de 1024: a regra antiga (95%) mandaria gente para cá.
    linha({ posicao: 1, whatsapp_group_id: "g1@g.us", estado: "lotado", lotado_em: "2026-10-09T12:00:00+00:00", lotado_por: "manual" }),
    linha({ posicao: 2, whatsapp_group_id: "g2@g.us", estado: "enchendo", members: 600 }),
  ];

  const res = await handleShortLinkClick(clique(), "moda-kids");

  assert.equal(res.status, 302);
  assert.equal(res.headers.get("location"), "https://chat.whatsapp.com/CONVITE2");
  const rpcs = chamadas.filter((c) => c.url.pathname === "/rest/v1/rpc/campaign_group_states");
  assert.equal(rpcs.length, 1);
  // Mutante: tenant de outro lugar que não a linha do link (service-role passa por cima do RLS).
  assert.deepEqual(rpcs[0].corpo, { p_tenant: "loja-a", p_campaign: "camp-1" });
  // A listagem da loja inteira (paginada, sem estado) saiu do caminho do clique.
  assert.equal(chamadas.filter((c) => c.url.pathname === "/rest/v1/groups").length, 0);
});

test("sem grupo enchendo (todos lotados), mostra 'todos cheios' em vez de mandar para um lotado", async () => {
  novoTeste();
  estados = [
    linha({ posicao: 1, whatsapp_group_id: "g1@g.us", estado: "lotado", lotado_em: "2026-10-09T12:00:00+00:00", lotado_por: "manual" }),
    linha({ posicao: 2, whatsapp_group_id: "g2@g.us", estado: "lotado", members: 990, lotado_em: "2026-10-08T12:00:00+00:00", lotado_por: "auto" }),
  ];

  const res = await handleShortLinkClick(clique(), "moda-kids");

  assert.equal(res.status, 200);
  assert.match(await res.text(), /Todos os grupos desta campanha estão cheios/);
});

const CID = "0b6f3c1e-8f5a-4d6e-9a2b-3c4d5e6f7a8b";

function cliqueComCid(cid: string): Request {
  const req = clique();
  return new Request(`https://www.girumo.com.br/r/moda-kids?cid=${cid}`, { headers: req.headers });
}

const estadosEnchendo = (): EstadoRow[] => [
  linha({ posicao: 1, whatsapp_group_id: "g1@g.us", estado: "lotado", lotado_em: "2026-10-09T12:00:00+00:00", lotado_por: "manual" }),
  linha({ posicao: 2, whatsapp_group_id: "g2@g.us", estado: "enchendo", members: 600 }),
];

test("?cid= de cadastro da loja: o evento do clique leva o cadastro e o grupo escolhido", async () => {
  novoTeste();
  estados = estadosEnchendo();
  cadastros = [{ id: CID }];

  const res = await handleShortLinkClick(cliqueComCid(CID), "moda-kids");
  await rodarDepois();

  assert.equal(res.status, 302);
  // Mutante: conferir o cadastro sem filtrar pela loja do link deixaria a loja B apontar para a A.
  const conferencias = chamadas.filter((c) => c.url.pathname === "/rest/v1/site_captures");
  assert.equal(conferencias.length, 1);
  assert.equal(conferencias[0].url.searchParams.get("tenant_id"), "eq.loja-a");
  assert.equal(conferencias[0].url.searchParams.get("id"), `eq.${CID}`);
  const evento = chamadas.find((c) => c.url.pathname === "/rest/v1/link_click_events");
  assert.ok(evento);
  const corpo = evento.corpo as { capture_id: string | null; whatsapp_group_id: string | null };
  assert.equal(corpo.capture_id, CID);
  assert.equal(corpo.whatsapp_group_id, "g2@g.us");
});

test("?cid= que não é cadastro desta loja: clique gravado sem cid e o redirect segue normal", async () => {
  novoTeste();
  estados = estadosEnchendo();
  cadastros = [];

  const res = await handleShortLinkClick(cliqueComCid(CID), "moda-kids");
  await rodarDepois();

  assert.equal(res.status, 302);
  assert.equal(res.headers.get("location"), "https://chat.whatsapp.com/CONVITE2");
  const evento = chamadas.find((c) => c.url.pathname === "/rest/v1/link_click_events");
  assert.ok(evento);
  const corpo = evento.corpo as { capture_id: string | null; whatsapp_group_id: string | null };
  assert.equal(corpo.capture_id, null);
  assert.equal(corpo.whatsapp_group_id, "g2@g.us");
});

test("o redirect sai antes de gravar o clique: o banco só é escrito depois da resposta", async () => {
  novoTeste();
  estados = estadosEnchendo();

  const res = await handleShortLinkClick(clique(), "moda-kids");

  assert.equal(res.status, 302);
  assert.equal(res.headers.get("location"), "https://chat.whatsapp.com/CONVITE2");
  // Mutante: voltar ao `await` antes da resposta faz o visitante esperar as duas escritas.
  assert.equal(gravacoes().length, 0);

  await rodarDepois();
  assert.equal(gravacoes().length, 2);
});

test("falha ao gravar o clique: o visitante entra no grupo e a falha vai para o log", async (t) => {
  novoTeste();
  estados = estadosEnchendo();
  foraDoAr = new Set(["POST /rest/v1/link_click_events", "POST /rest/v1/rpc/increment_tracked_link_clicks"]);
  const erro = t.mock.method(console, "error", () => {});

  const res = await handleShortLinkClick(clique(), "moda-kids");
  await rodarDepois();

  assert.equal(res.status, 302);
  assert.equal(res.headers.get("location"), "https://chat.whatsapp.com/CONVITE2");
  // Uma linha por gravação perdida: antes, as duas sumiam sem rastro.
  const logs = erro.mock.calls.map((c) => String(c.arguments[0]));
  assert.equal(logs.filter((l) => l.includes("moda-kids") && l.includes("clique não gravado")).length, 2);
});

test("banco fora no lookup do link: página amigável 503 em vez do 500 vazio do Next", async (t) => {
  novoTeste();
  foraDoAr = new Set(["GET /rest/v1/tracked_links"]);
  const erro = t.mock.method(console, "error", () => {});

  const res = await handleShortLinkClick(clique(), "moda-kids");

  assert.equal(res.status, 503);
  assert.match(res.headers.get("content-type") ?? "", /text\/html/);
  assert.match(await res.text(), /Não conseguimos abrir agora/);
  assert.ok(erro.mock.calls.some((c) => String(c.arguments[0]).includes("moda-kids")));
});

test("banco fora nos grupos da campanha: mesma página amigável, sem gravar clique", async (t) => {
  novoTeste();
  estados = estadosEnchendo();
  foraDoAr = new Set(["POST /rest/v1/rpc/campaign_group_states"]);
  t.mock.method(console, "error", () => {});

  const res = await handleShortLinkClick(clique(), "moda-kids");

  assert.equal(res.status, 503);
  assert.match(await res.text(), /Não conseguimos abrir agora/);
  assert.equal(tarefasDepois.length, 0);
  assert.equal(gravacoes().length, 0);
});

/** O mesmo clique, com o código do atendimento do Instagram na URL. */
function cliqueDoDirect(ref: string, base: Request = clique()): Request {
  return new Request(`${base.url}?ig=${ref}`, { headers: base.headers });
}
const noAtendimento = () => chamadas.filter((c) => c.url.pathname === "/rest/v1/ig_runs");

test("link que saiu num direct: o clique fica no atendimento, na loja do link, sem segurar o redirect", async () => {
  novoTeste();
  estados = estadosEnchendo();

  const res = await handleShortLinkClick(cliqueDoDirect("abcdefghijkl"), "moda-kids");
  assert.equal(res.headers.get("location"), "https://chat.whatsapp.com/CONVITE2");
  assert.equal(noAtendimento().length, 0);

  await rodarDepois();
  const [marca, ...mais] = noAtendimento();
  assert.deepEqual([marca.metodo, marca.url.searchParams.get("tenant_id"), marca.url.searchParams.get("ref"), mais.length], ["PATCH", "eq.loja-a", "eq.abcdefghijkl", 0]);
  assert.equal(gravacoes().length, 2, "o clique continua contando na campanha");
});

test("código adulterado ou visita de robô: nenhum atendimento é marcado", async () => {
  novoTeste();
  estados = estadosEnchendo();
  await handleShortLinkClick(cliqueDoDirect("x"), "moda-kids");
  const previa = new Request("https://www.girumo.com.br/r/moda-kids?ig=abcdefghijkl", { headers: { host: "www.girumo.com.br", "user-agent": "facebookexternalhit/1.1" } });
  await handleShortLinkClick(previa, "moda-kids");
  await rodarDepois();
  assert.equal(noAtendimento().length, 0);
});

test("campanha cheia: ela clicou e viu o aviso, então o atendimento conta o clique (o contador da campanha não)", async () => {
  novoTeste();
  estados = [linha({ posicao: 1, whatsapp_group_id: "g1@g.us", estado: "lotado" })];
  await handleShortLinkClick(cliqueDoDirect("abcdefghijkl"), "moda-kids");
  await rodarDepois();
  assert.equal(noAtendimento().length, 1);
  assert.equal(gravacoes().length, 0);
});

test("falha ao marcar o atendimento: ela entra no grupo, o clique da campanha conta e o log não leva o código", async (t) => {
  novoTeste();
  estados = estadosEnchendo();
  foraDoAr = new Set(["PATCH /rest/v1/ig_runs"]);
  const erro = t.mock.method(console, "error", () => {});

  const res = await handleShortLinkClick(cliqueDoDirect("abcdefghijkl"), "moda-kids");
  await rodarDepois();

  assert.equal(res.status, 302);
  assert.equal(gravacoes().length, 2);
  assert.equal(erro.mock.calls.length, 1);
  assert.doesNotMatch(erro.mock.calls[0].arguments.map(String).join(" "), /abcdefghijkl/);
});

/** Pixel e token da campanha: os mesmos que levam as vendas do Bling ao Meta. */
const META = { pixel_id: "2570456993268181", evento: "Lead", capi_token: `EAAV${"x".repeat(200)}`, test_code: "" };

/**
 * A campanha com estas integrações durante o teste, e o `fetch` da Graph API contado aqui (nada sai
 * da máquina); o PostgREST falso segue recebendo o resto.
 */
function comMeta(t: TestContext, meta: Record<string, unknown>, corpos: string[] = []): string[] {
  const antes = CAMPANHA.metadata;
  CAMPANHA.metadata = { settings: { integracoes: { meta } } };
  t.after(() => {
    CAMPANHA.metadata = antes;
  });
  const paraMeta: string[] = [];
  const original = globalThis.fetch;
  t.mock.method(globalThis, "fetch", (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = entrada instanceof Request ? entrada.url : String(entrada);
    if (!url.startsWith("https://graph.facebook.com/")) return original(entrada, init);
    paraMeta.push(url);
    corpos.push(String(init?.body ?? ""));
    return Promise.resolve(Response.json({ events_received: 1 }));
  });
  return paraMeta;
}

/** Com o IP de quem clicou: sem ele o envio nem é tentado (a Meta recusaria), e o teste não veria nada. */
function cliqueComIp(): Request {
  const req = clique();
  const headers = new Headers(req.headers);
  headers.set("x-forwarded-for", "203.0.113.7");
  return new Request(req.url, { headers });
}

test("campanha que dispara no link (o padrão): tela de entrada com o pixel e o evento pelo servidor", async (t) => {
  novoTeste();
  estados = estadosEnchendo();
  const paraMeta = comMeta(t, META);

  const res = await handleShortLinkClick(cliqueComIp(), "moda-kids");
  await rodarDepois();

  assert.equal(res.status, 200);
  assert.match(await res.text(), /fbq\('track',"Lead"/);
  assert.equal(paraMeta.length, 1);
});

test("campanha com o pixel só para as vendas (não dispara no link): direto para o grupo, sem pixel nem evento", async (t) => {
  novoTeste();
  estados = estadosEnchendo();
  const paraMeta = comMeta(t, { ...META, enviar_no_link: false });

  const res = await handleShortLinkClick(cliqueComIp(), "moda-kids");
  await rodarDepois();

  // O site da loja já mandou o Lead desta pessoa: outro, pelo link, contaria a mesma pessoa duas vezes.
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("location"), "https://chat.whatsapp.com/CONVITE2");
  assert.deepEqual(paraMeta, []);
});

test("a Meta não recebe o código do atendimento: nem pelo servidor, nem pelo pixel da tela", async (t) => {
  novoTeste();
  estados = estadosEnchendo();
  const corpos: string[] = [];
  comMeta(t, META, corpos);

  const res = await handleShortLinkClick(cliqueDoDirect("abcdefghijkl", cliqueComIp()), "moda-kids");
  await rodarDepois();

  assert.equal(corpos.length, 1);
  assert.match(corpos[0], /girumo\.com\.br\/r\/moda-kids/);
  assert.doesNotMatch(corpos[0], /abcdefghijkl/);
  const tela = await res.text();
  assert.doesNotMatch(tela, /abcdefghijkl/);
  const limpa = tela.indexOf('searchParams.delete("ig")');
  assert.ok(limpa > 0 && limpa < tela.indexOf("fbq('init'"), "o pixel lê o endereço da página: o código sai antes dele");
});

const semLead = (res: string, paraMeta: unknown[]) => {
  assert.doesNotMatch(res, /fbq\(|fbevents/);
  assert.deepEqual(paraMeta, []);
};

function cliqueComCidEIp(): Request {
  const req = cliqueComIp();
  return new Request(`${req.url}?cid=${CID}`, { headers: req.headers });
}

test("?cid= de cadastro feito na página-modelo: conta o clique e o grupo, sem Lead no servidor nem na tela", async (t) => {
  novoTeste();
  estados = estadosEnchendo();
  cadastros = [{ source: "pagina", tracked_link_id: "link-1", created_at: new Date().toISOString() }];
  const paraMeta = comMeta(t, META);

  const res = await handleShortLinkClick(cliqueComCidEIp(), "moda-kids");
  await rodarDepois();

  semLead(await res.text(), paraMeta);
  const evento = chamadas.find((c) => c.url.pathname === "/rest/v1/link_click_events");
  assert.equal((evento?.corpo as { capture_id: string }).capture_id, CID);
  assert.equal(chamadas.filter((c) => c.url.pathname === "/rest/v1/site_captures").length, 1);
});

test("?cid= de outra porta ou de outra loja não cala o Lead; falha na conferência também não", async (t) => {
  // Uma vez só: chamado no laço, o `comMeta` devolveria a campanha com a Meta aos testes seguintes.
  const paraMeta = comMeta(t, META);
  for (const cenario of ["site", "outra-loja", "falha", "outro-link", "velho"]) {
    novoTeste();
    estados = estadosEnchendo();
    const agora = new Date().toISOString();
    cadastros =
      cenario === "site" ? [{ source: "site" }]
      : cenario === "outro-link" ? [{ source: "pagina", tracked_link_id: "link-2", created_at: agora }]
      : cenario === "velho" ? [{ source: "pagina", tracked_link_id: "link-1", created_at: new Date(Date.now() - 25 * 3_600_000).toISOString() }]
      : [];
    if (cenario === "falha") {
      foraDoAr = new Set(["GET /rest/v1/site_captures"]);
      t.mock.method(console, "warn", () => {});
    }
    paraMeta.length = 0;

    const res = await handleShortLinkClick(cliqueComCidEIp(), "moda-kids");
    await rodarDepois();

    assert.equal(res.status, 200, cenario);
    assert.match(await res.text(), /fbq\('track',"Lead"/, cenario);
    assert.equal(paraMeta.length, 1, cenario);
  }
});

test("link sem cid não lê o cadastro: o clique de anúncio não ganha consulta", async (t) => {
  novoTeste();
  estados = estadosEnchendo();
  comMeta(t, META);
  await handleShortLinkClick(cliqueComIp(), "moda-kids");
  await rodarDepois();
  assert.equal(chamadas.filter((c) => c.url.pathname === "/rest/v1/site_captures").length, 0);
});

// --- A Jornada no clique ------------------------------------------------------------------------

/** O link e a campanha passam a ser desta loja durante o teste. */
function naLoja(t: TestContext, tenant: string, ligada = true): string {
  LINK.tenant_id = CAMPANHA.tenant_id = tenant;
  if (ligada) comJornada.add(tenant);
  t.after(() => {
    LINK.tenant_id = CAMPANHA.tenant_id = "loja-a";
  });
  return tenant;
}

function cliqueEm(busca: string, cabecalhos: Record<string, string> = {}, caminho = "/r/moda-kids"): Request {
  const headers = new Headers(cliqueComIp().headers);
  for (const [nome, valor] of Object.entries(cabecalhos)) headers.set(nome, valor);
  return new Request(`https://${headers.get("host")}${caminho}${busca}`, { headers });
}

const daJornada = () => chamadas.filter((c) => /journey_/.test(c.url.pathname));
const corposDe = (rpc: string) => chamadas.filter((c) => c.url.pathname === `/rest/v1/rpc/${rpc}`).map((c) => c.corpo as Record<string, unknown>);
const ingeridos = () => corposDe("journey_ingest").map((c) => c.p_corpo as CorpoDaIngestao);
const LEMBRADO = "Path=/r/moda-kids; Max-Age=";

test("loja desligada: a resposta é a de sempre, byte a byte, e nada da Jornada é tocado", async (t) => {
  novoTeste();
  naLoja(t, "loja-desligada", false);
  estados = estadosEnchendo();

  const res = await handleShortLinkClick(cliqueEm("?utm_source=ig"), "moda-kids");
  await rodarDepois();
  assert.equal(res.status, 302);
  assert.equal(await res.text(), "");
  const cookies = res.headers.getSetCookie();
  assert.equal(cookies.length, 1);
  assert.ok(cookies[0].includes(LEMBRADO), cookies[0]);
  assert.deepEqual([...res.headers.keys()].sort(), ["location", "set-cookie"]);
  assert.equal(res.headers.get("location"), "https://chat.whatsapp.com/CONVITE2");

  estados = [linha({ posicao: 1, whatsapp_group_id: "g1@g.us", estado: "lotado" })];
  const cheio = await handleShortLinkClick(cliqueEm(""), "moda-kids");
  assert.deepEqual([...cheio.headers], [["content-type", "text/html; charset=utf-8"]]);

  await rodarDepois();
  assert.deepEqual(daJornada(), []);
  assert.equal(gravacoes().length, 2);
});

test("loja ligada: o 302 leva o cookie do grupo e os dois da visita, e o clique vira evento 'grupo'", async (t) => {
  novoTeste();
  const m = marcaDaLoja(naLoja(t, "loja-ligada"));
  estados = estadosEnchendo();

  const res = await handleShortLinkClick(cliqueEm("?utm_source=ig&utm_medium=paid&utm_campaign=natal"), "moda-kids");
  assert.deepEqual([res.status, res.headers.get("location")], [302, "https://chat.whatsapp.com/CONVITE2"]);
  const cookies = res.headers.getSetCookie();
  assert.equal(cookies.length, 3);
  assert.ok(cookies[0].includes(LEMBRADO));
  assert.match(cookies[1], new RegExp(`^_gj_${m}=[0-9a-z]{26}; Path=/; `));
  assert.match(cookies[2], new RegExp(`^_gjv_${m}=[0-9a-z]{26}\\.[0-9a-f]{8}; Path=/; `));
  assert.equal(corposDe("journey_ingest").length, 0, "nada gravado antes da resposta");

  await rodarDepois();
  const [chamada, ...mais] = corposDe("journey_ingest");
  assert.deepEqual([chamada.p_tenant, mais.length], ["loja-ligada", 0]);
  const [corpo] = ingeridos();
  assert.deepEqual([corpo.surface, corpo.origin, corpo.entry?.campaign, corpo.entry?.kind], ["link", "servidor", "natal", "pago"]);
  assert.deepEqual(corpo.events.map((e) => [e.kind, e.label, e.host, e.path]), [["grupo", "Moda Kids 2", "www.girumo.com.br", "/r/moda-kids"]]);
  assert.deepEqual(corpo.pages.map((p) => [p.path, p.funnel]), [["/r/moda-kids", "vip"]]);
  assert.equal(corposDe("journey_identify").length, 0);
  assert.doesNotMatch(JSON.stringify(corpo), /@g\.us/);
});

test("/c/ é a mesma coisa, com o caminho dele", async (t) => {
  novoTeste();
  naLoja(t, "loja-comunidade");
  estados = estadosEnchendo();
  const res = await handleShortLinkClick(cliqueEm("", {}, "/c/moda-kids"), "moda-kids");
  await rodarDepois();
  assert.equal(res.headers.getSetCookie().length, 3);
  assert.equal(ingeridos()[0].events[0].path, "/c/moda-kids");
});

test("a tela de entrada também leva os três cookies", async (t) => {
  novoTeste();
  naLoja(t, "loja-com-tela");
  estados = estadosEnchendo();
  comMeta(t, META);
  const res = await handleShortLinkClick(cliqueEm(""), "moda-kids");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal(res.headers.getSetCookie().length, 3);
  assert.ok(res.headers.getSetCookie()[0].includes(LEMBRADO));
  assert.match(await res.text(), /CONVITE2/);
});

test("campanha cheia: aviso e lista de espera levam a visita, e o evento é 'pagina'", async (t) => {
  novoTeste();
  naLoja(t, "loja-cheia");
  estados = [linha({ posicao: 1, whatsapp_group_id: "g1@g.us", estado: "lotado" })];
  const aviso = await handleShortLinkClick(cliqueEm(""), "moda-kids");
  assert.deepEqual([aviso.status, aviso.headers.getSetCookie().length], [200, 2]);

  const antes = CAMPANHA.metadata;
  CAMPANHA.metadata = { settings: { entrada: { lotado: { modo: "url", url: "https://loja-exemplo.com.br/espera" } } } };
  t.after(() => {
    CAMPANHA.metadata = antes;
  });
  const espera = await handleShortLinkClick(cliqueEm(""), "moda-kids");
  assert.deepEqual([espera.status, espera.headers.get("location")?.split("?gv=")[0], espera.headers.getSetCookie().length], [302, "https://loja-exemplo.com.br/espera", 2]);

  await rodarDepois();
  assert.deepEqual(ingeridos().map((c) => c.events.map((e) => e.kind)), [["pagina"], ["pagina"]]);
});

test("link comum: o evento diz para onde ele leva", async (t) => {
  novoTeste();
  naLoja(t, "loja-link-comum");
  t.after(() => void Object.assign(LINK, { campaign_group_id: "camp-1", target_url: "" }));
  for (const [url, tipo] of [
    ["https://wa.me/5511900000000?text=Oi", "whatsapp"],
    ["https://chat.whatsapp.com/ABC", "grupo"],
    ["https://loja-exemplo.com.br/vestidos", "clique"],
  ]) {
    chamadas.length = 0;
    Object.assign(LINK, { campaign_group_id: null, target_url: url });
    const res = await handleShortLinkClick(cliqueEm(""), "moda-kids");
    await rodarDepois();
    const [destino, gv] = (res.headers.get("location") ?? "").split("?gv=");
    assert.deepEqual([res.status, destino], [302, url]);
    // O cookie daqui não vale no site da loja: sem o gv, a compra ficaria sem o anúncio.
    const [{ visitor_key, visit_key }] = ingeridos();
    assert.ok(tipo === "clique" ? gv.startsWith(`${visitor_key}.${visit_key}.`) : gv === undefined, url);
    assert.deepEqual(ingeridos().map((c) => c.events.map((e) => [e.kind, e.label])), [[[tipo, null]]]);
  }
});

test("link para o site da loja com a Jornada desligada: o endereço como a loja escreveu", async (t) => {
  novoTeste();
  naLoja(t, "loja-site-desligada", false);
  t.after(() => void Object.assign(LINK, { campaign_group_id: "camp-1", target_url: "" }));
  Object.assign(LINK, { campaign_group_id: null, target_url: "https://loja-exemplo.com.br/vestidos" });
  const res = await handleShortLinkClick(cliqueEm(""), "moda-kids");
  assert.equal(res.headers.get("location"), "https://loja-exemplo.com.br/vestidos");
  assert.deepEqual(res.headers.getSetCookie(), []);
});

test("banco da Jornada pendurado: o mesmo 302 com o cookie do grupo, e só o primeiro clique espera", async (t) => {
  novoTeste();
  naLoja(t, "loja-pendurada");
  estados = estadosEnchendo();
  penduradas = new Set(["GET /rest/v1/tenant_settings"]);
  t.mock.method(console, "error", () => {});

  const tempos: number[] = [];
  for (let i = 0; i < 2; i++) {
    const inicio = performance.now();
    const res = await handleShortLinkClick(cliqueEm(""), "moda-kids");
    tempos.push(performance.now() - inicio);
    assert.deepEqual([res.status, res.headers.get("location")], [302, "https://chat.whatsapp.com/CONVITE2"]);
    assert.equal(res.headers.getSetCookie().length, 1);
    assert.ok(res.headers.getSetCookie()[0].includes(LEMBRADO));
  }
  assert.ok(tempos[0] < 500 && tempos[1] < 100, tempos.join(" "));
  await rodarDepois();
  assert.deepEqual(daJornada(), []);
  assert.equal(gravacoes().length, 4);
});

test("banco da Jornada em 500, na leitura ou na gravação: ela entra no grupo do mesmo jeito", async (t) => {
  t.mock.method(console, "error", () => {});
  for (const [rota, cookies] of [
    ["GET /rest/v1/tenant_settings", 1],
    ["GET /rest/v1/journey_sites", 1],
    ["POST /rest/v1/rpc/journey_ingest", 3],
  ] as const) {
    novoTeste();
    naLoja(t, `loja-500-${rota.split("/").pop()}`);
    estados = estadosEnchendo();
    foraDoAr = new Set([rota]);
    const res = await handleShortLinkClick(cliqueEm(""), "moda-kids");
    await rodarDepois();
    assert.deepEqual([res.status, res.headers.get("location")], [302, "https://chat.whatsapp.com/CONVITE2"], rota);
    assert.equal(res.headers.getSetCookie().length, cookies, rota);
    assert.equal(gravacoes().length, 2, rota);
  }
});

test("a liberação é lida junto com a campanha, não depois", async (t) => {
  novoTeste();
  naLoja(t, "loja-em-paralelo");
  estados = estadosEnchendo();
  lentas = new Map([
    ["GET /rest/v1/campaign_groups", 100],
    ["POST /rest/v1/rpc/campaign_group_states", 100],
  ]);
  const res = await handleShortLinkClick(cliqueEm(""), "moda-kids");
  assert.equal(res.headers.getSetCookie().length, 3);
  // Mutante: esperar a campanha para só então perguntar.
  assert.ok(respondidas.indexOf("GET /rest/v1/tenant_settings") < respondidas.indexOf("GET /rest/v1/campaign_groups"), respondidas.join("\n"));

  // E ao contrário: a campanha não espera a Jornada.
  respondidas.length = 0;
  naLoja(t, "loja-em-paralelo-2");
  lentas = new Map([["GET /rest/v1/tenant_settings", 60]]);
  await handleShortLinkClick(cliqueEm(""), "moda-kids");
  assert.ok(respondidas.indexOf("GET /rest/v1/campaign_groups") < respondidas.indexOf("GET /rest/v1/tenant_settings"), respondidas.join("\n"));
});

test("duas lojas no mesmo navegador: cada uma com a sua chave, gravada na sua loja", async (t) => {
  novoTeste();
  estados = estadosEnchendo();
  naLoja(t, "loja-um");
  const um = await handleShortLinkClick(cliqueEm(""), "moda-kids");
  const cookie = um.headers.getSetCookie().map((c) => c.split(";", 1)[0]).join("; ");
  naLoja(t, "loja-dois");
  await handleShortLinkClick(cliqueEm("", { cookie }), "moda-kids");
  naLoja(t, "loja-um");
  await handleShortLinkClick(cliqueEm("", { cookie }), "moda-kids");
  await rodarDepois();

  assert.deepEqual(corposDe("journey_ingest").map((c) => c.p_tenant), ["loja-um", "loja-dois", "loja-um"]);
  const [a, b, c] = ingeridos();
  assert.notEqual(a.visitor_key, b.visitor_key);
  assert.deepEqual([c.visitor_key, c.visit_key, c.entry], [a.visitor_key, a.visit_key, null]);
});

test("no domínio da loja o cookie da visita é o simples", async (t) => {
  novoTeste();
  naLoja(t, "loja-dominio");
  estados = estadosEnchendo();
  const res = await handleShortLinkClick(cliqueEm("", { host: "www.loja-exemplo.com.br" }), "moda-kids");
  const [, visitante] = res.headers.getSetCookie();
  assert.match(visitante, /^_gj=[0-9a-z]{26}; .*Domain=loja-exemplo\.com\.br/);
});

test("gv na URL: continua a visita, e não sai no endereço do grupo, no CAPI nem na tela", async (t) => {
  novoTeste();
  const m = marcaDaLoja(naLoja(t, "loja-gv"));
  estados = estadosEnchendo();
  const corpos: string[] = [];
  const paraMeta = comMeta(t, META, corpos);
  const visitante = "7k3f2".padEnd(26, "a");
  const gv = montarGv(visitante, "8m4g3".padEnd(26, "b"), m, new Date());

  const res = await handleShortLinkClick(cliqueEm(`?gv=${gv}&fbclid=x1`), "moda-kids");
  await rodarDepois();
  assert.deepEqual([ingeridos()[0].visitor_key, ingeridos()[0].entry], [visitante, null]);
  assert.equal(paraMeta.length, 1);
  assert.match(corpos[0], /fbclid=x1/);
  assert.ok(!corpos[0].includes(visitante) && !corpos[0].includes("gv="));
  const tela = await res.text();
  assert.ok(!tela.includes(visitante));
  const limpa = tela.indexOf('"gv"');
  assert.ok(limpa > 0 && limpa < tela.indexOf("fbq('init'"), "o pixel lê o endereço da página: o gv sai antes dele");

  // Sem gv, a tela é a de quem está com a Jornada desligada.
  const semId = (html: string) => html.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "ID");
  const ligada = semId(await (await handleShortLinkClick(cliqueEm(""), "moda-kids")).text());
  naLoja(t, "loja-gv-desligada", false);
  assert.equal(ligada, semId(await (await handleShortLinkClick(cliqueEm(""), "moda-kids")).text()));

  CAMPANHA.metadata = {};
  naLoja(t, "loja-gv");
  const direto = await handleShortLinkClick(cliqueEm(`?gv=${gv}`), "moda-kids");
  assert.equal(direto.headers.get("location"), "https://chat.whatsapp.com/CONVITE2");
});

test("?ig=: só o primeiro clique diz de quem é a visita, depois de gravada, e vale com a campanha cheia", async (t) => {
  novoTeste();
  naLoja(t, "loja-direct");
  estados = [linha({ posicao: 1, whatsapp_group_id: "g1@g.us", estado: "lotado" })];
  semClique.set("abcdefghijkl", "ig-1");

  await handleShortLinkClick(cliqueEm("?ig=abcdefghijkl"), "moda-kids");
  await rodarDepois();
  const [dela] = ingeridos();
  const [pessoa, ...mais] = corposDe("journey_identify");
  assert.equal(mais.length, 0);
  assert.deepEqual(
    [pessoa.p_tenant, pessoa.p_visitante, pessoa.p_visita, pessoa.p_chaves, pessoa.p_via, pessoa.p_lead],
    ["loja-direct", dela.visitor_key, dela.visit_key, [{ tipo: "instagram", valor: "ig-1" }], "instagram", null],
  );
  const ordem = chamadas.map((c) => c.url.pathname);
  assert.ok(ordem.indexOf("/rest/v1/rpc/journey_ingest") < ordem.indexOf("/rest/v1/rpc/journey_identify"));
  assert.equal(noAtendimento().length, 1, "um clique marca uma vez só");

  // A amiga que recebeu o mesmo link.
  await handleShortLinkClick(cliqueEm("?ig=abcdefghijkl"), "moda-kids");
  await rodarDepois();
  assert.equal(noAtendimento().length, 2);
  assert.equal(ingeridos().length, 2);
  assert.equal(corposDe("journey_identify").length, 1);
});

test("?ig= com a gravação da visita fora do ar ou a loja desligada: o atendimento é marcado como hoje", async (t) => {
  t.mock.method(console, "error", () => {});
  for (const ligada of [true, false]) {
    novoTeste();
    naLoja(t, `loja-direct-${ligada}`, ligada);
    estados = estadosEnchendo();
    foraDoAr = new Set(["POST /rest/v1/rpc/journey_ingest"]);
    await handleShortLinkClick(cliqueEm("?ig=abcdefghijkl"), "moda-kids");
    await rodarDepois();
    assert.equal(noAtendimento().length, 1);
    assert.equal(corposDe("journey_identify").length, 0);
  }
});

test("robô em loja ligada: nem cookie nem visita", async (t) => {
  novoTeste();
  naLoja(t, "loja-robo");
  estados = estadosEnchendo();
  const res = await handleShortLinkClick(cliqueEm("", { "user-agent": "facebookexternalhit/1.1" }), "moda-kids");
  await rodarDepois();
  assert.deepEqual([res.status, res.headers.getSetCookie()], [302, []]);
  assert.deepEqual(daJornada(), []);
  assert.equal(chamadas.filter((c) => c.url.pathname === "/rest/v1/tenant_settings").length, 0);
});

// --- O aviso de cookies -------------------------------------------------------------------------

const INTEGRACOES = { meta: META, ga4: { id: "G-ABC123DEF4" }, google_ads: { id: "AW-123456789", label: "AbCdEfGh" } };

/** A campanha com pixel, GA4 e Google Ads; devolve o que foi à Meta pelo servidor. */
function comTags(t: TestContext): string[] {
  const paraMeta = comMeta(t, META);
  CAMPANHA.metadata = { settings: { integracoes: INTEGRACOES } };
  return paraMeta;
}

async function abrir(cabecalhos: Record<string, string> = {}, busca = "") {
  const res = await handleShortLinkClick(cliqueEm(busca, cabecalhos), "moda-kids");
  const corpo = await res.text();
  await rodarDepois();
  return { res, corpo };
}

const TAGS = /fbq\(|fbevents|gtag|googletagmanager/;

test("aviso ligado sem 'pode': a mesma tela, sem pixel, GA4 nem Google Ads, e nada ao CAPI", async (t) => {
  const loja = naLoja(t, "loja-aviso");
  const m = marcaDaLoja(loja);
  comAviso.set(loja, 2);
  estados = estadosEnchendo();
  const paraMeta = comTags(t);

  for (const cabecalhos of [
    {} as Record<string, string>,
    { cookie: `_gjc_${m}=2.2.t0abcd` },
    { cookie: `_gjc_${m}=1.1.t0abcd` },
    { cookie: `_gj_${m}=${"a".repeat(26)}; _gjc_${m}=1.2`, "sec-gpc": "1" },
    { "user-agent": "facebookexternalhit/1.1" },
  ]) {
    novoTeste();
    const { res, corpo } = await abrir(cabecalhos);
    assert.equal(res.status, 200, JSON.stringify(cabecalhos));
    assert.match(corpo, /Abrindo o WhatsApp/);
    assert.match(corpo, /CONVITE2/);
    assert.doesNotMatch(corpo, TAGS);
  }
  assert.deepEqual(paraMeta, []);
});

test("aviso ligado com 'pode' na versão atual: pixel, tags e CAPI como sem aviso", async (t) => {
  const loja = naLoja(t, "loja-aviso-pode");
  const m = marcaDaLoja(loja);
  comAviso.set(loja, 2);
  estados = estadosEnchendo();
  const paraMeta = comTags(t);
  novoTeste();

  const { corpo } = await abrir({ cookie: `_gj_${m}=${"a".repeat(26)}; _gjc_${m}=1.2.t0abcd` });
  assert.match(corpo, /fbq\('track',"Lead"/);
  assert.match(corpo, /googletagmanager/);
  assert.match(corpo, /AW-123456789/);
  assert.equal(paraMeta.length, 1);
});

test("loja sem aviso: status, cabeçalhos e corpo iguais aos da Jornada desligada", async (t) => {
  estados = estadosEnchendo();
  comTags(t);
  const ver = async (loja: string, ligada: boolean) => {
    naLoja(t, loja, ligada);
    novoTeste();
    const { res, corpo } = await abrir({ "sec-gpc": "1" });
    const cabecalhos = [...res.headers].filter(([nome, valor]) => !(nome === "set-cookie" && valor.startsWith("_gj")));
    return { status: res.status, cabecalhos, corpo: corpo.replace(/eventID:"[^"]+"/g, "eventID") };
  };
  const desligada = await ver("loja-igual-off", false);
  assert.match(desligada.corpo, /fbq\(/);
  assert.deepEqual(await ver("loja-igual-on", true), desligada);
});

test("loja com aviso que não deu para ler: a tela sai sem as tags", async (t) => {
  naLoja(t, "loja-aviso-fora");
  estados = estadosEnchendo();
  const paraMeta = comTags(t);
  t.mock.method(console, "error", () => {});
  novoTeste();
  foraDoAr = new Set(["GET /rest/v1/journey_sites"]);

  const { res, corpo } = await abrir();
  assert.equal(res.status, 200);
  assert.doesNotMatch(corpo, TAGS);
  assert.deepEqual(paraMeta, []);
});

// --- O que o link manda à Meta, e o tempo dele --------------------------------------------------

/** O corpo inteiro, como saía em 24/12/2026: loja sem `conversions` continua mandando exatamente isto. */
test("sem conversions, com a Jornada desligada ou ligada: o mesmo corpo de sempre, campo a campo", async (t) => {
  const corpos: string[] = [];
  comMeta(t, { ...META, test_code: "TEST1" }, corpos);
  estados = estadosEnchendo();
  for (const ligada of [false, true]) {
    naLoja(t, `loja-corpo-${ligada}`, ligada);
    novoTeste();
    corpos.length = 0;
    const antes = Math.floor(Date.now() / 1000);
    await abrir({ cookie: "_fbp=fb.1.1700000000000.123" }, "?fbclid=clique&utm_campaign=promo");
    assert.equal(corpos.length, 1);
    const corpo = JSON.parse(corpos[0]) as { data: { event_time: number; event_id: string; user_data: { fbc: string } }[] };
    const [evento] = corpo.data;
    assert.ok(evento.event_time >= antes && evento.event_time <= antes + 5);
    assert.match(evento.event_id, /^[0-9a-f-]{36}$/);
    assert.match(evento.user_data.fbc, new RegExp(`^fb\\.1\\.${evento.event_time}\\d{3}\\.clique$`));
    assert.deepEqual(corpo, {
      data: [{
        event_name: "Lead", event_time: evento.event_time, event_id: evento.event_id, action_source: "website",
        event_source_url: "https://www.girumo.com.br/r/moda-kids?fbclid=clique&utm_campaign=promo",
        user_data: {
          client_ip_address: "203.0.113.7", client_user_agent: clique().headers.get("user-agent"), fbc: evento.user_data.fbc, fbp: "fb.1.1700000000000.123",
        },
        custom_data: { campaign: "Moda Kids", group: "g2@g.us" },
      }],
      test_event_code: "TEST1", access_token: META.capi_token,
    });
  }
});

/** O navegador que clicou é de alguém conhecido, com este telefone. */
function conhecida(consent = "pode"): void {
  visitantes = [{ consent, consent_version: 2, person_id: "p1" }];
  daPessoa = {
    journey_people: [{ id: "p1", merged_into: null }],
    journey_keys: [{ kind: "telefone", value: "1100000001", person_id: "p1", shared: false }],
  };
}

test("o que só o banco sabe cala o servidor, e não segura a resposta: só medir, ou saiu da lista", async (t) => {
  const paraMeta = comTags(t);
  estados = estadosEnchendo();
  const casos = [
    ["pode", false, true, () => conhecida()],
    ["so-medir", false, true, () => conhecida("so_medir")],
    ["saiu", false, true, () => { conhecida(); descadastros = ["5511900000001"]; }],
    ["fila-pode", true, false, () => conhecida()],
    ["fila-so-medir", true, false, () => conhecida("so_medir")],
    ["fila-desconhecida", true, false, () => {}],
    ["sem-aviso-so-medir", false, false, () => conhecida("so_medir")],
    ["sem-aviso-saiu", false, false, () => { conhecida(); descadastros = ["5511900000001"]; }],
  ] as const;
  for (const [nome, fila, aviso, arrumar] of casos) {
    const loja = naLoja(t, `loja-link-${nome}`);
    if (fila) comFila.add(loja);
    if (aviso) comAviso.set(loja, 2);
    novoTeste();
    arrumar();
    paraMeta.length = 0;
    const m = marcaDaLoja(loja);
    const res = await handleShortLinkClick(cliqueEm("", { cookie: `_gj_${m}=${"a".repeat(26)}; _gjc_${m}=1.2.t0abcd` }), "moda-kids");
    assert.equal(res.status, 200);
    // A permissão só é lida depois da resposta.
    const lidas = chamadas.filter((c) => /journey_visitors|optouts|journey_keys/.test(c.url.pathname) || c.url.searchParams.get("select") === "conversions");
    assert.deepEqual(lidas, [], nome);
    await rodarDepois();
    // Loja sem aviso e sem a fila continua como hoje; quem saiu da lista não vai por caminho nenhum.
    const sai = ["pode", "fila-pode", "fila-desconhecida", "sem-aviso-so-medir"].includes(nome);
    assert.equal(paraMeta.length, sai ? 1 : 0, nome);
  }
});

test("banco fora na leitura da permissão: sem aviso, o Lead sai como hoje; com aviso, não", async (t) => {
  const paraMeta = comTags(t);
  estados = estadosEnchendo();
  t.mock.method(console, "warn", () => {});
  t.mock.method(console, "error", () => {});
  for (const aviso of [false, true]) {
    const loja = naLoja(t, `loja-link-fora-${aviso}`);
    if (aviso) comAviso.set(loja, 2);
    novoTeste();
    foraDoAr = new Set(["GET /rest/v1/journey_visitors"]);
    paraMeta.length = 0;
    await abrir({ cookie: `_gj_${marcaDaLoja(loja)}=${"a".repeat(26)}; _gjc_${marcaDaLoja(loja)}=1.2.t0abcd` });
    assert.equal(paraMeta.length, aviso ? 0 : 1);
  }
});

test("aviso que a rota não leu a tempo: o servidor lê depois, e sem 'pode' no cookie nada sai", async (t) => {
  const paraMeta = comTags(t);
  estados = estadosEnchendo();
  t.mock.method(console, "error", () => {});
  for (const [nome, cookie, sai] of [["nada", "", 0], ["so-medir", "2.2", 0], ["pode", "1.2", 1]] as const) {
    const loja = naLoja(t, `loja-link-lenta-${nome}`);
    comAviso.set(loja, 2);
    novoTeste();
    paraMeta.length = 0;
    lentas.set("GET /rest/v1/tenant_settings", 300);
    const res = await handleShortLinkClick(cliqueEm("", { cookie: cookie && `_gjc_${marcaDaLoja(loja)}=${cookie}.t0abcd` }), "moda-kids");
    assert.equal(res.status, 200);
    lentas = new Map();
    await rodarDepois();
    assert.equal(paraMeta.length, sai, nome);
  }
});

test("cid antigo não cala ninguém: só o de há pouco diz quem clicou", async (t) => {
  const paraMeta = comMeta(t, META);
  estados = estadosEnchendo();
  for (const [horas, sai] of [[1, 0], [25, 1]] as const) {
    const loja = naLoja(t, `loja-link-cid-${horas}`);
    novoTeste();
    descadastros = ["5511900000001"];
    paraMeta.length = 0;
    cadastros = [{ id: CID, source: "site", whatsapp: "+5511900000001", phone_key: "1100000001", created_at: new Date(Date.now() - horas * 3_600_000).toISOString() } as never];
    await handleShortLinkClick(cliqueComCidEIp(), "moda-kids");
    await rodarDepois();
    assert.equal(paraMeta.length, sai, `${loja}: ${horas} h`);
  }
});
