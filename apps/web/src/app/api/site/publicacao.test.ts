// apps/web/src/app/api/site/publicacao.test.ts
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test, type TestContext } from "node:test";

import type { WorkStore } from "next/dist/server/app-render/work-async-storage.external";

import { MENSAGEM_BLOQUEIO } from "@/lib/auth/modulos";
import type {
  ErroDoSite, RespostaDaPublicacao, RespostaDasVersoes, RespostaDoEditor, RespostaDoEndereco, RespostaDoTeste,
} from "@/lib/modelos/painel-api";
import { MODELOS_PRONTOS } from "@/lib/modelos/registro";
import { modeloProduto } from "@/lib/modelos/produto";
import { modeloDeTeste } from "@/lib/modelos/teste/modelo-de-teste";

/**
 * Publicar, pausar, voltar versão, mudar endereço e busca, contra um PostgREST de mentira com estado: a trava por
 * `rev`, a RPC `site_publish` e o gatilho `site_redirects_guard` valem como no banco. Dados fictícios.
 */

(MODELOS_PRONTOS as Record<string, unknown>)["grupo-vip"] = { modelo: modeloDeTeste };

type Linha = Record<string, unknown>;
type Resultado = [status: number, corpo: unknown];
type Chamada = { metodo: string; url: URL; corpo: unknown };

const AGORA = "2026-12-24T12:00:00.000Z";
const SITE = "https://www.girumo.test";

// Lojas novas a cada teste: sem Upstash o balde do rate limit é em memória e dura o processo.
let LOJA = "";
let OUTRA = "";
let PAGINA = "";
let PAGINA_DA_OUTRA = "";
let VIP = "";
let DA_OUTRA = "";

const chamadas: Chamada[] = [];
let banco: Record<string, Linha[]> = {};
let papel = "owner";
/** `"<MÉTODO> <tabela>"` → responde 500. `"depois"` = grava e só então responde 500. */
let quebrado: Record<string, "antes" | "depois"> = {};
/** A leitura da lista do plano falha (o resto do banco responde). */
let planoFora = false;
/** Roda antes de atender `"<MÉTODO> <tabela>"`: é por onde o teste simula outra aba. */
let antesDe: Record<string, () => void> = {};

const PRONTO = {
  titulo: "Moda no atacado",
  foto_capa: { midia: "foto-1", alt: "Peças dobradas" },
  botao: { tipo: "url", url: "https://exemplo.test/x" },
  alinhamento: "centro",
  beneficios: [{ texto: "Troca fácil" }],
};

function pagina(tenantId: string, id: string, caminho: string, extra: Linha = {}): Linha {
  return {
    id, tenant_id: tenantId, path: caminho, name: "Página", model: "grupo-vip", model_version: 1,
    draft: structuredClone(PRONTO), published: null, published_version: null, published_at: null, status: "rascunho",
    hidden: [], confirmed: ["beneficios.texto"], seo: {}, rev: 3, created_at: AGORA, updated_at: AGORA,
    ...extra,
  };
}

const campanha = (tenantId: string, id: string, slug: string): Linha => ({
  id, tenant_id: tenantId, name: slug, slug, group_ids: [], metadata: {}, created_at: AGORA, updated_at: AGORA,
});

const chat = (tenantId: string, publicId: string, extra: Linha = {}): Linha => ({
  id: randomUUID(), tenant_id: tenantId, public_id: publicId, name: publicId, status: "published",
  published_version: 1, draft: {}, allowed_domains: [], created_at: AGORA, updated_at: AGORA, ...extra,
});

function bancoInicial(): Record<string, Linha[]> {
  return {
    tenant_settings: [LOJA, OUTRA].map((t) => ({ tenant_id: t, site_enabled: true, chat_enabled: true, journey_enabled: false })),
    organizations: [{ id: LOJA, name: "Loja Exemplo", niche: null }],
    site_pages: [pagina(LOJA, PAGINA, "/grupo-vip"), pagina(OUTRA, PAGINA_DA_OUTRA, "/da-outra")],
    site_page_versions: [],
    site_redirects: [],
    site_tests: [],
    site_settings: [
      { tenant_id: LOJA, slug: "loja-exemplo", brand: { nome: "Loja Exemplo" }, menu: [], tracking: {}, updated_at: AGORA },
      { tenant_id: OUTRA, slug: "outra-loja", brand: { nome: "Outra" }, menu: [], tracking: {}, updated_at: AGORA },
    ],
    custom_domains: [],
    journey_pages: [],
    campaign_groups: [campanha(LOJA, VIP, "vip"), campanha(OUTRA, DA_OUTRA, "da-outra")],
    tracked_links: [
      { id: randomUUID(), tenant_id: LOJA, campaign_group_id: VIP, slug: "vip", metadata: { master: true } },
      { id: randomUUID(), tenant_id: OUTRA, campaign_group_id: DA_OUTRA, slug: "da-outra", metadata: { master: true } },
    ],
    chat_flows: [chat(LOJA, "gw_aaaaaaaaaaaaaaaa"), chat(LOJA, "gw_bbbbbbbbbbbbbbbb", { status: "draft", published_version: null }), chat(OUTRA, "gw_cccccccccccccccc")],
    uploads: [],
    store_products: [],
    yampi_connections: [],
  };
}

// ---- PostgREST de mentira ----

const NAO_FILTRA = new Set(["select", "order", "limit", "offset", "columns", "on_conflict"]);
const lista = (filtro: string) => filtro.slice(filtro.indexOf("(") + 1, -1).split(",").map((v) => v.replace(/^"|"$/g, ""));

function passa(linha: Linha, url: URL): boolean {
  for (const [coluna, filtro] of url.searchParams) {
    if (NAO_FILTRA.has(coluna)) continue;
    const valor = linha[coluna] ?? null;
    if (filtro.startsWith("eq.")) {
      // Coluna de lista vai no filtro como literal do Postgres.
      if ((Array.isArray(valor) ? `{${valor.join(",")}}` : String(valor)) !== filtro.slice(3)) return false;
    } else if (filtro.startsWith("in.(")) {
      if (!lista(filtro).includes(String(valor))) return false;
    } else if (filtro === "is.null") {
      if (valor !== null) return false;
    } else if (filtro === "not.is.null") {
      if (valor === null) return false;
    } else {
      throw new Error(`falso: filtro ${coluna}=${filtro}`);
    }
  }
  return true;
}

function umOuVarios(linhas: Linha[], objeto: boolean): Resultado {
  if (!objeto) return [200, linhas];
  if (linhas.length === 1) return [200, linhas[0]];
  return [406, { code: "PGRST116", details: `The result contains ${linhas.length} rows`, hint: null, message: "multiple (or no) rows" }];
}

const violou = (restricao: string): Resultado => [409, { code: "23505", message: `violates unique constraint "${restricao}"` }];
const levantou = (message: string): Resultado => [400, { code: "P0001", message }];

function publicar(c: { p_tenant: string; p_page: string; p_rev: number; p_por: string | null }): Resultado {
  const p = banco.site_pages.find((l) => l.tenant_id === c.p_tenant && l.id === c.p_page);
  if (!p) return levantou("pagina_nao_encontrada");
  if (p.rev !== c.p_rev) return levantou("versao");
  const versao = Number(p.published_version ?? 0) + 1;
  const foto = structuredClone({ conteudo: p.draft, escondidas: p.hidden, versao_do_modelo: p.model_version });
  banco.site_page_versions.push({ page_id: c.p_page, tenant_id: c.p_tenant, version: versao, content: foto, published_by: c.p_por, published_at: AGORA });
  pararTestes(p, foto);
  Object.assign(p, { published: foto, published_version: versao, published_at: AGORA, status: "no_ar", rev: c.p_rev + 1 });
  return [200, versao];
}

/** O gatilho `site_tests_stop`, só o caso do campo que mudou. */
function pararTestes(p: Linha, foto: { conteudo: unknown }): void {
  for (const t of banco.site_tests.filter((t) => t.page_id === p.id && t.status === "rodando")) {
    if ((foto.conteudo as Linha)[t.field as string] === (p.published as { conteudo: Linha } | null)?.conteudo[t.field as string]) continue;
    Object.assign(t, { status: "parado", ended_at: AGORA, reason: "campo_mudou" });
  }
}

function comecar(c: Linha): Resultado {
  if (banco.site_tests.some((t) => t.page_id === c.p_page && t.status === "rodando")) return levantou("ja_existe");
  const id = randomUUID();
  banco.site_tests.push({
    id, tenant_id: c.p_tenant, page_id: c.p_page, field: c.p_field, part: c.p_part, options: c.p_options,
    addresses: c.p_addresses, status: "rodando", started_at: AGORA, ended_at: null, winner: null, reason: null,
  });
  return [200, id];
}

/** `site_redirects_guard`: o destino não pode levar de volta à origem. */
function fechaCirculo(tenantId: unknown, de: string, para: string): boolean {
  const vistos = new Set<string>();
  for (let c: string | undefined = para; c && !vistos.has(c); ) {
    if (c === de) return true;
    vistos.add(c);
    c = banco.site_redirects.find((r) => r.tenant_id === tenantId && r.from_path === c && r.from_path !== de)?.to_path as string | undefined;
  }
  return false;
}

function inserir(tabela: string, url: URL, linhas: Linha[], prefer: string): Resultado {
  const chaves = url.searchParams.get("on_conflict")?.split(",");
  for (const nova of linhas) {
    const mesma = chaves && banco[tabela].find((l) => chaves.every((k) => l[k] === nova[k]));
    if (tabela === "site_redirects" && fechaCirculo(nova.tenant_id, String(nova.from_path), String(nova.to_path))) {
      return levantou("redirecionamento_em_circulo");
    }
    if (tabela === "site_settings") {
      if (banco[tabela].some((l) => l.tenant_id === nova.tenant_id)) return violou("site_settings_pkey");
      if (banco[tabela].some((l) => l.slug === nova.slug)) return violou("site_settings_slug_key");
    }
    if (mesma) {
      if (!prefer.includes("ignore-duplicates")) Object.assign(mesma, nova);
      continue;
    }
    const padrao =
      tabela === "journey_pages" ? { ignored: false, form: "nenhum" } : tabela === "site_settings" ? { brand: {}, menu: [], tracking: {} } : {};
    banco[tabela].push({ ...padrao, ...nova });
  }
  return [201, []];
}

function responder(metodo: string, url: URL, corpo: unknown, objeto: boolean, prefer: string): Resultado {
  const { pathname } = url;
  if (pathname === "/auth/v1/user") return [200, { id: "usuario-1", email: "dono@loja.test" }];
  if (pathname === "/rest/v1/memberships") {
    return [200, url.searchParams.get("tenant_id") === `eq.${OUTRA}` ? [] : [{ tenant_id: LOJA, role: papel, modules: [] }]];
  }
  const tabela = pathname.replace(/^\/rest\/v1\//, "");
  const chave = `${metodo} ${tabela}`;
  antesDe[chave]?.();
  if (planoFora && url.searchParams.get("select") === "plan_features") return [500, { code: "XX000", message: "segredo do banco" }];
  if (quebrado[chave] === "antes") return [500, { code: "XX000", message: "segredo do banco" }];
  const depois = (r: Resultado): Resultado => (quebrado[chave] === "depois" ? [500, { code: "XX000", message: "segredo do banco" }] : r);

  if (chave === "POST rpc/site_publish") return depois(publicar(corpo as Parameters<typeof publicar>[0]));
  if (chave === "POST rpc/site_test_start") return comecar(corpo as Linha);
  if (chave === "POST rpc/site_test_results") return [200, resultado];
  if (!(tabela in banco)) return [500, { message: `falso: inesperado ${chave}` }];
  if (metodo === "GET") {
    const achadas = banco[tabela].filter((l) => passa(l, url));
    if (url.searchParams.get("order") === "version.desc") achadas.sort((a, b) => Number(b.version) - Number(a.version));
    return umOuVarios(structuredClone(achadas.slice(0, Number(url.searchParams.get("limit") ?? achadas.length))), objeto);
  }
  if (metodo === "POST") return depois(inserir(tabela, url, [corpo].flat() as Linha[], prefer));
  const alvos = banco[tabela].filter((l) => passa(l, url));
  if (metodo === "PATCH") {
    const mudanca = corpo as Linha;
    if (tabela === "site_pages" && mudanca.path !== undefined) {
      const tomado = banco.site_pages.some((p) => !alvos.includes(p) && alvos.some((a) => a.tenant_id === p.tenant_id) && p.path === mudanca.path);
      if (tomado) return violou("site_pages_tenant_path_key");
    }
    for (const a of alvos) Object.assign(a, mudanca);
    return depois(umOuVarios(structuredClone(alvos), objeto));
  }
  if (metodo === "DELETE") {
    banco[tabela] = banco[tabela].filter((l) => !alvos.includes(l));
    return depois(umOuVarios(alvos, objeto));
  }
  return [500, { message: `falso: inesperado ${chave}` }];
}

const supabase = createServer((req, res) => {
  let bruto = "";
  req.on("data", (parte: Buffer) => (bruto += parte.toString("utf8")));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://supabase.falso");
    const corpo: unknown = bruto ? JSON.parse(bruto) : undefined;
    chamadas.push({ metodo: req.method ?? "", url, corpo });
    const objeto = String(req.headers.accept ?? "").includes("vnd.pgrst.object");
    let resultado: Resultado;
    try {
      resultado = responder(req.method ?? "", url, corpo, objeto, String(req.headers.prefer ?? ""));
    } catch (e) {
      resultado = [500, { message: (e as Error).message }];
    }
    res.statusCode = resultado[0];
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(resultado[1]));
  });
});

// ---- Rotas e pedidos ----

type Contexto = { params: Promise<{ id: string }> };
type Rota = (req: Request, c: Contexto) => Promise<Response>;
type RotaDeVersao = (req: Request, c: { params: Promise<{ id: string; versao: string }> }) => Promise<Response>;

let abrir: Rota, salvarRota: Rota, publicarRota: Rota, situacaoRota: Rota, enderecoRota: Rota, buscaRota: Rota, versoesRota: Rota;
let restaurarRota: RotaDeVersao;
let verTeste: Rota, comecarRota: Rota, pararRota: Rota;
let resultado: unknown;
let tags: string[] = [];
/** O que ficou para depois da resposta (`after`). */
let depoisDaResposta: (() => Promise<void>)[] = [];
let noEscopo: <T>(f: () => Promise<T>) => Promise<T>;
const ambiente = process.env.NEXT_PUBLIC_SITE_URL;

before(async () => {
  await new Promise<void>((pronto) => supabase.listen(0, "127.0.0.1", pronto));
  const { port } = supabase.address() as AddressInfo;
  process.env.SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
  process.env.SUPABASE_ANON_KEY = "chave-anon-falsa";
  process.env.HUBFLOW_USE_SUPABASE = "1";
  process.env.NEXT_PUBLIC_SITE_URL = SITE;
  // O `revalidateTag` só existe dentro do escopo de uma request do Next, que guarda este global quando carrega.
  (globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage = AsyncLocalStorage;
  const { workAsyncStorage } = await import("next/dist/server/app-render/work-async-storage.external");
  noEscopo = async (f) => {
    const escopo = {
      route: "/api/site", incrementalCache: {}, pendingRevalidatedTags: [] as string[],
      afterContext: { after: (tarefa: () => Promise<void>) => void depoisDaResposta.push(tarefa) },
    };
    try {
      return await workAsyncStorage.run(escopo as unknown as WorkStore, f);
    } finally {
      tags.push(...escopo.pendingRevalidatedTags);
    }
  };
  ({ GET: abrir, PATCH: salvarRota } = await import("./paginas/[id]/route"));
  ({ POST: publicarRota } = await import("./paginas/[id]/publicar/route"));
  ({ POST: situacaoRota } = await import("./paginas/[id]/situacao/route"));
  ({ PUT: enderecoRota } = await import("./paginas/[id]/endereco/route"));
  ({ PUT: buscaRota } = await import("./paginas/[id]/busca/route"));
  ({ GET: versoesRota } = await import("./paginas/[id]/versoes/route"));
  ({ POST: restaurarRota } = await import("./paginas/[id]/versoes/[versao]/route"));
  ({ GET: verTeste, POST: comecarRota } = await import("./paginas/[id]/teste/route"));
  ({ POST: pararRota } = await import("./paginas/[id]/teste/parar/route"));
});
after(() => {
  supabase.close();
  process.env.NEXT_PUBLIC_SITE_URL = ambiente;
});
beforeEach(() => {
  [LOJA, OUTRA, PAGINA, PAGINA_DA_OUTRA, VIP, DA_OUTRA] = Array.from({ length: 6 }, () => randomUUID());
  chamadas.length = 0;
  banco = bancoInicial();
  papel = "owner";
  quebrado = {};
  planoFora = false;
  antesDe = {};
  tags = [];
  depoisDaResposta = [];
  resultado = { opcoes: [{ pessoas: 0, converteram: 0 }, { pessoas: 0, converteram: 0 }], fora: 0 };
});

function pedir(metodo: string, corpo?: unknown): Request {
  return new Request("http://girumo.test/api/site", {
    method: metodo,
    headers: { authorization: "Bearer token-falso", "x-tenant-id": LOJA, "content-type": "application/json" },
    body: corpo === undefined ? undefined : typeof corpo === "string" ? corpo : JSON.stringify(corpo),
  });
}
const ctx = (id = PAGINA): Contexto => ({ params: Promise.resolve({ id }) });
const daPagina = (id = PAGINA) => banco.site_pages.find((p) => p.id === id) as Linha;
const rev = (id = PAGINA) => daPagina(id).rev as number;

const POSTPublicar = (corpo: unknown = { rev: rev() }, id = PAGINA) => noEscopo(() => publicarRota(pedir("POST", corpo), ctx(id)));
const POSTSituacao = (situacao: string, r = rev(), id = PAGINA) =>
  noEscopo(() => situacaoRota(pedir("POST", { rev: r, situacao }), ctx(id)));
const PUTEndereco = (caminho: string, r?: number, id = PAGINA) =>
  noEscopo(() => enderecoRota(pedir("PUT", { rev: r ?? rev(id), caminho }), ctx(id)));
const PATCHRascunho = (mudanca: Linha) =>
  noEscopo(() => salvarRota(pedir("PATCH", { rev: rev(), rascunho: { ...(daPagina().draft as Linha), ...mudanca }, escondidas: [] }), ctx()));
const PUTBusca = (corpo: Linha = {}, id = PAGINA) =>
  noEscopo(() => buscaRota(pedir("PUT", { rev: daPagina(id)?.rev ?? 3, titulo: "T", descricao: "D", imagem: null, ...corpo }), ctx(id)));
const GETVersoes = (id = PAGINA) => noEscopo(() => versoesRota(pedir("GET"), ctx(id)));
const POSTRestaurar = (versao: string, r?: number, id = PAGINA) =>
  noEscopo(() => restaurarRota(pedir("POST", { rev: r ?? daPagina(id)?.rev ?? 3 }), { params: Promise.resolve({ id, versao }) }));

const todas = (id = PAGINA) => [
  POSTPublicar({ rev: 3 }, id), POSTSituacao("pausada", 3, id), PUTEndereco("/novo", 3, id), PUTBusca({ rev: 3 }, id),
  GETVersoes(id), POSTRestaurar("1", 3, id),
];
const escritas = () => chamadas.filter((c) => c.url.pathname.startsWith("/rest/v1/") && c.metodo !== "GET");
const erroDe = async (r: Response) => (await r.json()) as ErroDoSite;
const noCaminho = (c: string) => `site-pagina:${LOJA}:${c}`;
const faltasDe = async (r: Response) => {
  assert.equal(r.status, 422);
  const corpo = await erroDe(r);
  assert.equal(corpo.motivo, "pendencias");
  return (corpo.faltas ?? []).map((f) => [f.campo, f.motivo]);
};

/** Segue os redirecionamentos da loja como a rota pública: página no caminho vence; ninguém volta por onde passou. */
function semLaco(): void {
  for (const r of banco.site_redirects) {
    const vistos = new Set<string>();
    for (let c: string | undefined = r.from_path as string; c; ) {
      assert.ok(!vistos.has(c), `laço em ${c}: ${JSON.stringify(banco.site_redirects)}`);
      vistos.add(c);
      c = banco.site_redirects.find((x) => x.tenant_id === r.tenant_id && x.from_path === c)?.to_path as string | undefined;
    }
  }
}

/** Toda consulta às tabelas da loja levou a loja da sessão: o service role passa por cima do RLS. */
function soDaLoja(): void {
  for (const c of chamadas) {
    const tabela = c.url.pathname.replace(/^\/rest\/v1\//, "");
    if (tabela === "rpc/site_publish") {
      assert.equal((c.corpo as Linha).p_tenant, LOJA);
    } else if (tabela === "organizations") {
      assert.equal(c.url.searchParams.get("id"), `eq.${LOJA}`);
    } else if (tabela.startsWith("rpc/site_test_")) {
      assert.equal((c.corpo as Linha).p_tenant, LOJA);
    } else if (!(tabela in banco)) {
      continue;
    } else if (c.metodo === "POST") {
      for (const linha of [c.corpo].flat() as Linha[]) assert.equal(linha.tenant_id, LOJA, `${c.metodo} ${tabela}`);
    } else {
      assert.equal(c.url.searchParams.get("tenant_id"), `eq.${LOJA}`, `${c.metodo} ${tabela}${c.url.search}`);
    }
  }
}

// ---- liberação, papel e outra loja ----

test("site desligado: 404 em todas as rotas, sem escrita", async () => {
  banco.tenant_settings = [{ tenant_id: LOJA, site_enabled: false }];
  for (const r of await Promise.all(todas())) {
    assert.equal(r.status, 404);
    assert.equal(r.headers.get("cache-control"), "no-store");
  }
  assert.deepEqual(escritas(), []);
});

test("vendedora: 403 em toda rota, sem escrita", async () => {
  papel = "seller";
  for (const r of await Promise.all(todas())) {
    assert.equal(r.status, 403);
    assert.equal(await r.text(), MENSAGEM_BLOQUEIO);
  }
  assert.deepEqual(escritas(), []);
});

test("página de outra loja, inexistente ou id torto: 404 em toda rota, nada muda", async () => {
  banco.site_page_versions.push({ page_id: PAGINA_DA_OUTRA, tenant_id: OUTRA, version: 1, content: {}, published_at: AGORA });
  const antes = structuredClone(banco);
  for (const id of [PAGINA_DA_OUTRA, randomUUID(), "1"]) {
    for (const r of await Promise.all(todas(id))) {
      assert.equal(r.status, 404, id);
      assert.deepEqual(await r.json(), { error: "Não encontrado." });
    }
  }
  assert.deepEqual(banco, antes);
  assert.deepEqual(escritas(), []);
  soDaLoja();
});

test("corpo torto é 400 e grande demais é 413, sem escrita", async () => {
  for (const corpo of ["{", {}, { rev: 0 }, { rev: 3, x: 1 }, { rev: 3, confirmar: Array(101).fill("a") }]) {
    assert.equal((await POSTPublicar(corpo)).status, 400, JSON.stringify(corpo));
  }
  assert.equal((await POSTSituacao("rascunho")).status, 400);
  assert.equal((await PUTBusca({ titulo: "a".repeat(121) })).status, 400);
  assert.equal((await PUTBusca({ descricao: "a".repeat(301) })).status, 400);
  assert.equal((await POSTPublicar({ rev: 3, confirmar: ["a".repeat(40_000)] })).status, 413);
  assert.deepEqual(escritas(), []);
});

test("429 acima de 30 escritas por minuto, num balde só para todas", async () => {
  const status: number[] = [];
  for (let i = 0; i < 30; i++) status.push((await POSTPublicar({})).status);
  assert.deepEqual([...new Set(status)], [400]);
  for (const r of [await POSTPublicar({}), await POSTSituacao("x"), await PUTEndereco("/x"), await PUTBusca(), await POSTRestaurar("1")]) {
    assert.equal(r.status, 429);
  }
});

// ---- publicar ----

test("publicar: cria a versão 1, põe no ar, invalida e registra no funil", async () => {
  const r = await POSTPublicar();
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual((await r.json()) as RespostaDaPublicacao, {
    rev: 4, versao: 1, url: `${SITE}/s/loja-exemplo/grupo-vip`, situacao: "no_ar", avisos: [],
  });
  assert.equal(daPagina().status, "no_ar");
  assert.equal(banco.site_page_versions[0].published_by, "usuario-1");
  assert.ok(tags.includes(noCaminho("/grupo-vip")));
  assert.deepEqual(
    banco.journey_pages.map((p) => [p.tenant_id, p.host, p.path, p.funnel, p.source]),
    [[LOJA, "www.girumo.test", "/s/loja-exemplo/grupo-vip", "vip", "modelo"]],
  );
  soDaLoja();
});

test("publicar: com domínio de links ativo, o endereço é o dele e os dois entram no funil", async () => {
  banco.custom_domains = [{ id: randomUUID(), tenant_id: LOJA, hostname: "links.loja.test", status: "active", purpose: "links" }];
  const corpo = (await (await POSTPublicar()).json()) as RespostaDaPublicacao;
  assert.equal(corpo.url, "https://links.loja.test/s/grupo-vip");
  assert.equal(banco.journey_pages.length, 2);
});

test("publicar: com o domínio do site ativo, o endereço é o dele e os três entram no funil", async () => {
  banco.custom_domains = [
    { id: randomUUID(), tenant_id: LOJA, hostname: "links.loja.test", status: "active", purpose: "links" },
    { id: randomUUID(), tenant_id: LOJA, hostname: "loja.test", alias_hostname: "www.loja.test", status: "active", purpose: "site" },
  ];
  const corpo = (await (await POSTPublicar()).json()) as RespostaDaPublicacao;
  assert.equal(corpo.url, "https://loja.test/grupo-vip");
  assert.deepEqual(banco.journey_pages.map((p) => `${p.host}${p.path}`), ["www.girumo.test/s/loja-exemplo/grupo-vip", "links.loja.test/s/grupo-vip", "loja.test/grupo-vip"]);
  assert.equal(((await (await abrir(pedir("GET"), ctx())).json()) as RespostaDoEditor).dominioDoSite, "loja.test");
  soDaLoja();
});

const siteNaFrente = (front_paths: string[] | null): void => {
  banco.custom_domains = [
    { id: randomUUID(), tenant_id: LOJA, hostname: "loja-exemplo.com.br", alias_hostname: "www.loja-exemplo.com.br", status: "active", purpose: "site", front_paths },
  ];
};

test("editor: com o site da loja na frente, o domínio dela só aparece na página que o site busca", async () => {
  const casos: [string[] | null, string | null][] = [
    [null, "loja-exemplo.com.br"], [["/grupo-vip"], "loja-exemplo.com.br"], [["/*"], "loja-exemplo.com.br"], [["/comprar"], null], [[], null],
  ];
  for (const [frente, esperado] of casos) {
    siteNaFrente(frente);
    const corpo = (await (await noEscopo(() => abrir(pedir("GET"), ctx()))).json()) as RespostaDoEditor;
    assert.equal(corpo.dominioDoSite, esperado, JSON.stringify(frente));
  }
});

test("publicar: loja sem endereço ganha um na hora", async () => {
  banco.site_settings = banco.site_settings.filter((s) => s.tenant_id !== LOJA);
  const corpo = (await (await POSTPublicar()).json()) as RespostaDaPublicacao;
  assert.equal(corpo.url, `${SITE}/s/loja-exemplo/grupo-vip`);
  assert.ok(tags.includes("site-endereco:loja-exemplo"));
  soDaLoja();
});

test("publicar: sem conseguir o endereço, nada é publicado", async () => {
  banco.site_settings = [];
  quebrado = { "POST site_settings": "antes" };
  const r = await POSTPublicar();
  assert.equal(r.status, 500);
  assert.ok(!(await r.text()).includes("segredo"));
  assert.equal(banco.site_page_versions.length, 0);
  assert.equal(daPagina().rev, 3);
});

test("publicar: rev antigo é 409 e nada é gravado", async () => {
  banco.site_settings = [];
  const r = await POSTPublicar({ rev: 2, confirmar: ["beneficios.texto"] });
  assert.equal(r.status, 409);
  assert.equal((await erroDe(r)).motivo, "rev");
  assert.deepEqual(escritas(), []);
});

test("publicar: dois pedidos ao mesmo tempo com o mesmo rev criam uma versão só", async () => {
  const [a, b] = await Promise.all([POSTPublicar({ rev: 3 }), POSTPublicar({ rev: 3 })]);
  assert.ok([a.status, b.status].includes(200));
  assert.ok([a.status, b.status].every((s) => s === 200 || s === 409), `${a.status} ${b.status}`);
  assert.equal(banco.site_page_versions.length, 1);
});

test("publicar: quem lê a foto depois de o outro publicar leva 409, não um 200 com rev velho", async () => {
  await POSTPublicar();
  daPagina().draft = { ...PRONTO, titulo: "Outro" };
  // A outra publicação grava entre a conferência do `rev` e a leitura do que está no ar.
  antesDe = {
    "GET chat_flows": () => {
      antesDe = {};
      publicar({ p_tenant: LOJA, p_page: PAGINA, p_rev: rev(), p_por: null });
    },
  };
  const r = await POSTPublicar();
  assert.equal(r.status, 409);
  assert.equal((await erroDe(r)).motivo, "rev");
  assert.equal(banco.site_page_versions.length, 2);
});

test("publicar: link para endereço antigo que redireciona vale como página que existe", async () => {
  daPagina().draft = { ...PRONTO, botao: { tipo: "pagina", caminho: "/antigo" } };
  banco.site_redirects = [{ tenant_id: LOJA, from_path: "/antigo", to_path: "/grupo-vip" }];
  assert.equal((await POSTPublicar()).status, 200);
  soDaLoja();
});

test("salvar: frase nova numa promessa confirmada pede confirmação de novo", async () => {
  const com = (...textos: string[]) => ({ beneficios: textos.map((texto) => ({ texto })) });
  assert.equal((await PATCHRascunho(com("Troca fácil", "Envio rápido"))).status, 200);
  assert.deepEqual(daPagina().confirmed, []);
  assert.deepEqual(await faltasDe(await POSTPublicar()), [["beneficios.0.texto", "promessa"]]);
  soDaLoja();
});

test("salvar: mudar o texto de uma página de texto pede a confirmação de novo", async () => {
  const p = (texto: string) => ({ tipo: "paragrafo", texto });
  Object.assign(daPagina(), { model: "texto", draft: { titulo: "Trocas", corpo: [p("Trocamos em 30 dias."), p("Sem custo.")] }, confirmed: ["corpo"] });
  for (const corpo of [[p("Sem custo."), p("Trocamos em 30 dias.")], [p("Sem custo.")], [p("Sem custo."), p("")]]) {
    assert.equal((await PATCHRascunho({ corpo })).status, 200);
    assert.deepEqual(daPagina().confirmed, ["corpo"]);
  }
  assert.equal((await PATCHRascunho({ corpo: [p("Não fazemos troca.")] })).status, 200);
  assert.deepEqual(daPagina().confirmed, []);
  assert.deepEqual(await faltasDe(await POSTPublicar()), [["corpo", "promessa"]]);
  soDaLoja();
});

test("salvar: tirar, reordenar ou mudar outro campo mantém a confirmação", async () => {
  const com = (...textos: string[]) => ({ beneficios: textos.map((texto) => ({ texto })) });
  daPagina().draft = { ...PRONTO, ...com("Troca fácil", "Envio rápido") };
  chamadas.length = 0;
  for (const mudanca of [com("Envio rápido", "Troca fácil"), com("Envio rápido"), { titulo: "Outro título" }]) {
    assert.equal((await PATCHRascunho(mudanca)).status, 200);
    assert.deepEqual(daPagina().confirmed, ["beneficios.texto"]);
  }
  assert.ok(escritas().every((c) => !("confirmed" in (c.corpo as Linha))));
});

test("publicar de novo sem mudar nada não cria versão", async () => {
  await POSTPublicar();
  tags = [];
  const r = await POSTPublicar();
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { rev: 4, versao: 1, url: `${SITE}/s/loja-exemplo/grupo-vip`, situacao: "no_ar", avisos: [] });
  assert.equal(banco.site_page_versions.length, 1);
  assert.ok(tags.includes(noCaminho("/grupo-vip")));
});

test("publicar página pausada sem mudança só a religa", async () => {
  await POSTPublicar();
  daPagina().status = "pausada";
  const r = await POSTPublicar();
  assert.equal(r.status, 200);
  assert.equal(((await r.json()) as RespostaDaPublicacao).rev, 5);
  assert.equal(daPagina().status, "no_ar");
  assert.equal(banco.site_page_versions.length, 1);
});

/** Publica e devolve os avisos: `[parte, campo, texto]`. */
async function avisosAoPublicar(rascunho: Linha): Promise<string[][]> {
  daPagina().draft = { ...PRONTO, ...rascunho };
  const r = await POSTPublicar();
  assert.equal(r.status, 200, JSON.stringify(rascunho));
  assert.equal(daPagina().status, "no_ar");
  return ((await r.json()) as RespostaDaPublicacao).avisos.map((a) => [a.parte, a.campo, a.texto]);
}

test("publicar: botão para página fora do ar avisa e não trava; o endereço antigo vale pela página de agora", async () => {
  const contato = pagina(LOJA, randomUUID(), "/contato", { name: "Contato" });
  banco.site_pages.push(contato, pagina(OUTRA, randomUUID(), "/contato", { name: "Da outra", status: "pausada" }));
  banco.site_redirects = [
    { tenant_id: LOJA, from_path: "/fale", to_path: "/contato" },
    { tenant_id: OUTRA, from_path: "/fale", to_path: "/da-outra" },
  ];
  const para = (caminho: string) => avisosAoPublicar({ botao: { tipo: "pagina", caminho } });

  const [[parte, campo, texto]] = await para("/contato");
  assert.deepEqual([parte, campo], ["chamada", "botao"]);
  assert.match(texto, /^“Contato” ainda não está no ar\./);
  assert.match((await para("/fale"))[0][2], /^“Contato” ainda não está no ar\./);
  contato.status = "pausada";
  assert.match((await para("/contato"))[0][2], /^“Contato” está pausada\./);
  contato.status = "no_ar";
  assert.deepEqual([...(await para("/contato")), ...(await para("/fale"))], []);
  // Para ela mesma: publicar a põe no ar.
  daPagina().status = "rascunho";
  assert.deepEqual(await para("/grupo-vip"), []);
  soDaLoja();
});

const produto = (tenantId: string, sku: number, extra: Linha = {}): Linha => ({
  tenant_id: tenantId, sku_id: sku, product_id: sku, name: `Produto ${sku}`, active: true, stock: 3, showcase: {},
  checkout_host: "pagar.loja.test", checkout_token: `tok${sku}`, ...extra,
});

test("publicar: produto que não aparece avisa e nunca trava, só com o que é da loja", async () => {
  banco.store_products = [
    produto(LOJA, 1), produto(LOJA, 2, { showcase: { visivel: false } }), produto(LOJA, 3, { active: false }), produto(OUTRA, 5, { name: "Da outra" }),
  ];
  assert.deepEqual(await avisosAoPublicar({ produtos: ["1"] }), []);
  // Nem com todos fora: a loja precisa poder mexer na página enquanto o produto não volta.
  assert.deepEqual(await avisosAoPublicar({ produtos: ["2", "3"] }), [
    ["vitrine", "produtos", "“Produto 2” e “Produto 3”: escondidos ou fora do catálogo. Não aparecem na página."],
  ]);
  assert.match((await avisosAoPublicar({ produtos: ["5"] }))[0][2], /^“5”: escondido ou fora do catálogo\./);
  soDaLoja();
});

test("publicar: onde a página vende, sem estoque e sem link de pagamento também avisam", async () => {
  const registro = MODELOS_PRONTOS as Record<string, unknown>;
  const [chamada, beneficios] = modeloDeTeste.partes;
  const vende = { id: "kits", nome: "Kits", campos: [{ id: "produtos", nome: "Produtos", tipo: "produtos", min: 1, max: 4, papel: "compra" }] };
  registro["grupo-vip"] = { modelo: { ...modeloDeTeste, partes: [chamada, beneficios, vende] } };
  try {
    banco.store_products = [produto(LOJA, 1, { checkout_token: null }), produto(LOJA, 2, { stock: 0 }), produto(LOJA, 3, { stock: null })];
    assert.deepEqual((await avisosAoPublicar({ produtos: ["1", "2", "3"] })).map((a) => a[2]), [
      "Sem estoque agora: “Produto 2”. Não dá para comprar até o estoque voltar. " +
      "Sem link de pagamento: “Produto 1”. Sem o WhatsApp da loja cadastrado, o botão aparece como “Indisponível”.",
    ]);
  } finally {
    registro["grupo-vip"] = { modelo: modeloDeTeste };
  }
});

test("publicar: página que mostra o frete avisa enquanto falta o pedido de teste da Yampi", async () => {
  const registro = MODELOS_PRONTOS as Record<string, unknown>;
  registro["grupo-vip"] = { modelo: { ...modeloDeTeste, mostraFrete: true } };
  const yampi = (tenantId: string): Linha => ({ tenant_id: tenantId, status: "ativa", quote_order_id: null });
  const campos = async (daLoja: Linha[]) => {
    banco.yampi_connections = [yampi(OUTRA), ...daLoja];
    return (await avisosAoPublicar({})).map((a) => a[1]);
  };
  try {
    assert.deepEqual(await campos([]), []);
    assert.deepEqual(await campos([yampi(LOJA)]), ["frete"]);
    assert.deepEqual(await campos([{ ...yampi(LOJA), status: "aviso_desativado" }]), ["frete"]);
    // Conexão que não vale: o que falta é reconectar, e isso o cartão da Yampi já diz.
    assert.deepEqual(await campos([{ ...yampi(LOJA), status: "credencial_invalida" }]), []);
    assert.deepEqual(await campos([{ ...yampi(LOJA), quote_order_id: 760000001 }]), []);
    soDaLoja();
  } finally {
    registro["grupo-vip"] = { modelo: modeloDeTeste };
  }
  banco.yampi_connections = [yampi(LOJA)];
  assert.deepEqual(await avisosAoPublicar({}), [], "página sem frete não tem o que avisar");
});

test("publicar: sem conseguir ler os produtos, nada vai ao ar", async () => {
  daPagina().draft = { ...PRONTO, produtos: ["1"] };
  quebrado = { "GET store_products": "antes" };
  const r = await POSTPublicar();
  assert.equal(r.status, 500);
  assert.ok(!(await r.text()).includes("segredo"));
  assert.deepEqual(escritas(), []);
});

test("publicar: foto de exemplo e promessa sem confirmar travam, sem gravar nada", async () => {
  daPagina().draft = { ...PRONTO, foto_capa: { exemplo: "capa.webp", alt: "Peças" } };
  daPagina().confirmed = [];
  const r = await POSTPublicar({ rev: 3, confirmar: ["beneficios.texto"] });
  assert.equal(r.status, 422);
  const corpo = await erroDe(r);
  assert.equal(corpo.rev, 3);
  assert.deepEqual(corpo.faltas?.map((f) => f.campo), ["foto_capa"]);
  daPagina().draft = PRONTO;
  assert.deepEqual(await faltasDe(await POSTPublicar()), [["beneficios.0.texto", "promessa"]]);
  assert.deepEqual(escritas(), []);
});

test("publicar: confirmar guarda só a promessa que estava pendente", async () => {
  daPagina().confirmed = [];
  const r = await POSTPublicar({ rev: 3, confirmar: ["beneficios.texto", "inventada"] });
  assert.equal(r.status, 200);
  assert.equal(((await r.json()) as RespostaDaPublicacao).rev, 5);
  assert.deepEqual(daPagina().confirmed, ["beneficios.texto"]);
});

test("publicar: WhatsApp sem número, campanha apagada, chat que não atende e página inexistente travam", async () => {
  for (const extra of [
    { botao: { tipo: "whatsapp" } },
    { botao: { tipo: "grupo", campanha: randomUUID() } },
    { botao: { tipo: "grupo", campanha: DA_OUTRA } },
    { botao: { tipo: "pagina", caminho: "/da-outra" } },
  ]) {
    daPagina().draft = { ...PRONTO, ...extra };
    assert.deepEqual(await faltasDe(await POSTPublicar()), [["botao", "sem_destino"]], JSON.stringify(extra));
  }
  for (const extra of [{ chat: "gw_cccccccccccccccc" }, { chat: "gw_bbbbbbbbbbbbbbbb" }, { campanha: DA_OUTRA }]) {
    daPagina().draft = { ...PRONTO, ...extra };
    assert.deepEqual(await faltasDe(await POSTPublicar()), [[Object.keys(extra)[0], "sem_destino"]], JSON.stringify(extra));
  }
  daPagina().draft = { ...PRONTO, chat: "gw_aaaaaaaaaaaaaaaa" };
  banco.tenant_settings[0].chat_enabled = false;
  assert.deepEqual(await faltasDe(await POSTPublicar()), [["chat", "sem_destino"]]);
  assert.equal(banco.site_page_versions.length, 0);
  soDaLoja();

  banco.tenant_settings[0].chat_enabled = true;
  daPagina().draft = { ...PRONTO, chat: "gw_aaaaaaaaaaaaaaaa", campanha: VIP, botao: { tipo: "grupo", campanha: VIP } };
  assert.equal((await POSTPublicar()).status, 200);
});

test("publicar: falha ao registrar no funil não derruba a publicação", async () => {
  quebrado = { "POST journey_pages": "antes" };
  const erro = console.error;
  const linhas: string[] = [];
  console.error = (m: string) => void linhas.push(m);
  try {
    assert.equal((await POSTPublicar()).status, 200);
  } finally {
    console.error = erro;
  }
  assert.equal(daPagina().status, "no_ar");
  assert.ok(linhas.some((l) => l.includes("jornada")));
});

test("publicar: o funil que a loja corrigiu à mão não é tocado", async () => {
  const manual = {
    tenant_id: LOJA, host: "www.girumo.test", path: "/s/loja-exemplo/grupo-vip", funnel: "loja", source: "manual",
    ignored: true, form: "ligado",
  };
  banco.journey_pages = [{ ...manual }];
  assert.equal((await POSTPublicar()).status, 200);
  assert.deepEqual(banco.journey_pages, [manual]);

  banco.journey_pages = [{ ...manual, source: "auto" }];
  daPagina().draft = { ...PRONTO, titulo: "Outro" };
  await POSTPublicar();
  assert.deepEqual(banco.journey_pages, [{ ...manual, funnel: "vip", source: "modelo" }]);
});

for (const quando of ["antes", "depois"] as const) {
  test(`publicar: banco falha ${quando} de gravar e o cache é invalidado assim mesmo`, async () => {
    await POSTPublicar();
    daPagina().draft = { ...PRONTO, titulo: "Outro" };
    tags = [];
    quebrado = { "POST rpc/site_publish": quando };
    const r = await POSTPublicar();
    assert.equal(r.status, 500);
    assert.ok(!(await r.text()).includes("segredo"));
    assert.ok(tags.includes(noCaminho("/grupo-vip")));
    assert.equal(daPagina().published_version, quando === "antes" ? 1 : 2);
  });
}

// ---- pausar ----

test("situação: pausa e religa, invalidando", async () => {
  await POSTPublicar();
  tags = [];
  const r = await POSTSituacao("pausada");
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { rev: 5, situacao: "pausada" });
  assert.equal(daPagina().status, "pausada");
  assert.ok(tags.includes(noCaminho("/grupo-vip")));
  banco.journey_pages = [];
  assert.deepEqual(await (await POSTSituacao("no_ar")).json(), { rev: 6, situacao: "no_ar" });
  assert.equal(banco.journey_pages.length, 1);
  soDaLoja();
});

test("situação: nunca publicada e rev antigo são 409", async () => {
  const r = await POSTSituacao("no_ar");
  assert.equal(r.status, 409);
  assert.equal((await erroDe(r)).motivo, undefined);
  await POSTPublicar();
  const velho = await POSTSituacao("pausada", 3);
  assert.equal(velho.status, 409);
  assert.equal((await erroDe(velho)).motivo, "rev");
  assert.equal(daPagina().status, "no_ar");
});

// ---- endereço ----

test("endereço: rascunho muda sem redirecionamento", async () => {
  const r = await PUTEndereco("novo");
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()) as RespostaDoEndereco, { rev: 4, caminho: "/novo", url: null });
  assert.equal(daPagina().path, "/novo");
  assert.deepEqual(banco.site_redirects, []);
});

test("endereço: publicada grava o redirecionamento antes, invalida os dois e registra o novo", async () => {
  await POSTPublicar();
  chamadas.length = 0;
  tags = [];
  const r = await PUTEndereco("/natal");
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { rev: 5, caminho: "/natal", url: `${SITE}/s/loja-exemplo/natal` });
  const ordem = escritas().map((c) => c.url.pathname.replace("/rest/v1/", ""));
  assert.ok(ordem.indexOf("site_redirects") < ordem.indexOf("site_pages"), ordem.join());
  assert.deepEqual(banco.site_redirects.map((x) => [x.from_path, x.to_path]), [["/grupo-vip", "/natal"]]);
  assert.ok(tags.includes(noCaminho("/grupo-vip")) && tags.includes(noCaminho("/natal")));
  assert.ok(banco.journey_pages.some((p) => p.path === "/s/loja-exemplo/natal"));
  soDaLoja();
});

const naLista = () => banco.custom_domains[0].front_paths;

test("endereço: com o site da loja na frente, o novo entra na lista antes do funil, e o antigo fica", async () => {
  siteNaFrente(["/grupo-vip"]);
  await POSTPublicar();
  chamadas.length = 0;
  const r = await PUTEndereco("/natal");
  assert.deepEqual(await r.json(), {
    rev: 5, caminho: "/natal", url: "https://loja-exemplo.com.br/natal", dominioDoSite: "loja-exemplo.com.br",
  });
  assert.deepEqual(naLista(), ["/grupo-vip", "/natal"]);
  assert.ok(banco.journey_pages.some((p) => p.host === "loja-exemplo.com.br" && p.path === "/natal"));
  soDaLoja();
});

test("endereço: com site na frente, a resposta diz se o domínio dela vale no caminho novo", async () => {
  // Rascunho não estende a lista: o que o site não busca fica sem o domínio dela.
  siteNaFrente(["/grupo-vip"]);
  assert.deepEqual(await (await PUTEndereco("/natal")).json(), { rev: 4, caminho: "/natal", url: null, dominioDoSite: null });
  siteNaFrente(["/inverno"]);
  assert.deepEqual(await (await PUTEndereco("/inverno")).json(), {
    rev: 5, caminho: "/inverno", url: null, dominioDoSite: "loja-exemplo.com.br",
  });
});

test("endereço: sem a frente cobrir o antigo, em rascunho ou sem site na frente, a lista não muda", async () => {
  for (const [frente, publicar] of [[["/comprar"], true], [null, true], [["/grupo-vip"], false]] as const) {
    banco = bancoInicial();
    siteNaFrente(frente && [...frente]);
    if (publicar) await POSTPublicar();
    assert.equal((await PUTEndereco("/natal")).status, 200);
    assert.deepEqual(naLista(), frente, JSON.stringify(frente));
  }
});

test("endereço: mudança que não vale não mexe na lista, e a lista que não grava não derruba a mudança", async (t) => {
  t.mock.method(console, "error", () => undefined);
  siteNaFrente(["/grupo-vip"]);
  await POSTPublicar();
  assert.equal((await PUTEndereco("/natal", 1)).status, 409);
  assert.deepEqual(naLista(), ["/grupo-vip"]);
  quebrado["PATCH custom_domains"] = "antes";
  assert.equal((await PUTEndereco("/natal")).status, 200);
  assert.equal(daPagina().path, "/natal");
});

test("endereço: rev antigo, inválido, reservado e em uso não gravam; o mesmo é sem efeito", async () => {
  banco.site_pages.push(pagina(LOJA, randomUUID(), "/contato"));
  const velho = await PUTEndereco("/novo", 2);
  assert.equal(velho.status, 409);
  assert.equal((await erroDe(velho)).motivo, "rev");
  for (const [pedido, sugestao] of [["/contato", "/contato-2"], ["/api/x", "/loja-api/x"], ["Promoção", "/promocao"]]) {
    const r = await PUTEndereco(pedido);
    assert.equal(r.status, 422, pedido);
    const corpo = await erroDe(r);
    assert.equal(corpo.motivo, "caminho");
    assert.equal(corpo.sugestao, sugestao);
  }
  const igual = await PUTEndereco("grupo-vip/");
  assert.deepEqual(await igual.json(), { rev: 3, caminho: "/grupo-vip", url: null });
  assert.deepEqual(escritas(), []);
});

test("endereço: teto de redirecionamentos é 409 e a página fica", async () => {
  await POSTPublicar();
  antesDe = {};
  quebrado = {};
  const limite = () => {
    throw new Error("limite_de_redirecionamentos");
  };
  antesDe = { "POST site_redirects": limite };
  const r = await PUTEndereco("/natal");
  assert.equal(r.status, 409);
  assert.equal(daPagina().path, "/grupo-vip");
  assert.match((await erroDe(r)).error, /endereços antigos/);
});

test("endereço: se a página não salva, o redirecionamento é desfeito", async () => {
  await POSTPublicar();
  antesDe = { "PATCH site_pages": () => void (daPagina().rev = 99) };
  const r = await PUTEndereco("/natal", 4);
  assert.equal(r.status, 409);
  assert.equal((await erroDe(r)).motivo, "rev");
  assert.equal(daPagina().path, "/grupo-vip");
  assert.deepEqual(banco.site_redirects.map((x) => [x.from_path, x.to_path]), [["/natal", "/grupo-vip"]]);
  semLaco();
});

test("endereço: duas mudanças ao mesmo tempo, quem perde não apaga o redirecionamento de quem ganhou", async () => {
  await POSTPublicar();
  const [a, b] = await Promise.all([PUTEndereco("/natal", 4), PUTEndereco("/pascoa", 4)]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409]);
  const [vivo, outro] = a.status === 200 ? ["/natal", "/pascoa"] : ["/pascoa", "/natal"];
  assert.equal(daPagina().path, vivo);
  assert.deepEqual(banco.site_redirects.map((x) => [x.from_path, x.to_path]).sort(), [["/grupo-vip", vivo], [outro, vivo]].sort());
  semLaco();
});

test("endereço: erro depois de gravar a página vale como sucesso", async () => {
  await POSTPublicar();
  quebrado = { "PATCH site_pages": "depois" };
  const r = await PUTEndereco("/natal");
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { rev: 5, caminho: "/natal", url: `${SITE}/s/loja-exemplo/natal` });
  assert.deepEqual(banco.site_redirects.map((x) => [x.from_path, x.to_path]), [["/grupo-vip", "/natal"]]);
});

test("endereço: erro antes de gravar a página desfaz o redirecionamento", async () => {
  await POSTPublicar();
  quebrado = { "PATCH site_pages": "antes" };
  tags = [];
  const r = await PUTEndereco("/natal");
  assert.equal(r.status, 500);
  assert.equal(daPagina().path, "/grupo-vip");
  assert.deepEqual(banco.site_redirects.map((x) => [x.from_path, x.to_path]), [["/natal", "/grupo-vip"]]);
  assert.ok(tags.includes(noCaminho("/grupo-vip")) && tags.includes(noCaminho("/natal")));
});

test("endereço: sem conseguir reler a página, o redirecionamento fica como está", async () => {
  await POSTPublicar();
  antesDe = { "PATCH site_pages": () => void (quebrado = { "PATCH site_pages": "antes", "GET site_pages": "antes" }) };
  const r = await PUTEndereco("/natal", 4);
  assert.equal(r.status, 500);
  assert.deepEqual(banco.site_redirects.map((x) => [x.from_path, x.to_path]), [["/grupo-vip", "/natal"]]);
});

test("endereço: reaproveitar um endereço antigo em outra página nunca fecha um laço", async () => {
  const outra = randomUUID();
  banco.site_pages.push(pagina(LOJA, outra, "/contato"));
  await POSTPublicar();
  await POSTPublicar({ rev: 3 }, outra);
  assert.equal((await PUTEndereco("/natal")).status, 200);
  semLaco();
  // A segunda página toma o endereço que a primeira largou, e depois as duas andam.
  assert.equal((await PUTEndereco("/grupo-vip", undefined, outra)).status, 200);
  semLaco();
  assert.equal((await PUTEndereco("/contato")).status, 200);
  semLaco();
  assert.equal((await PUTEndereco("/natal", undefined, outra)).status, 200);
  semLaco();
  assert.equal((await PUTEndereco("/grupo-vip")).status, 200);
  semLaco();
  const vivos = new Set(banco.site_pages.filter((p) => p.tenant_id === LOJA).map((p) => p.path));
  assert.ok(banco.site_redirects.every((r) => !vivos.has(r.from_path)), JSON.stringify(banco.site_redirects));
});

// ---- busca ----

const midia = (tenantId: string) => {
  const caminho = `${tenantId}/media/${randomUUID()}.webp`;
  banco.uploads.push({ tenant_id: tenantId, bucket: "uploads", kind: "lp-media", path: `uploads/${caminho}` });
  return Buffer.from(caminho).toString("base64url");
};

test("busca: grava título, descrição e imagem da loja, preservando indexar", async () => {
  daPagina().seo = { indexar: false, titulo: "Velho" };
  const imagem = midia(LOJA);
  const r = await PUTBusca({ imagem });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { rev: 4 });
  assert.deepEqual(daPagina().seo, { indexar: false, titulo: "T", descricao: "D", imagem });
  assert.deepEqual(tags, []);
  soDaLoja();
});

test("busca: publicada invalida; rev antigo é 409", async () => {
  await POSTPublicar();
  tags = [];
  assert.equal((await PUTBusca()).status, 200);
  assert.ok(tags.includes(noCaminho("/grupo-vip")));
  assert.deepEqual(daPagina().seo, { titulo: "T", descricao: "D", imagem: null });
  const r = await PUTBusca({ rev: 3 });
  assert.equal(r.status, 409);
  assert.equal((await erroDe(r)).motivo, "rev");
});

test("busca: aparecer desligado grava indexar false, ligado tira a chave, ausente não mexe", async () => {
  await POSTPublicar();
  daPagina().seo = { publicado_em: AGORA, minutos: 2 };
  tags = [];
  const busca = { titulo: "T", descricao: "D", imagem: null };
  const fora = { indexar: false, publicado_em: AGORA, minutos: 2 };
  assert.equal((await PUTBusca({ aparecer: false })).status, 200);
  assert.deepEqual(daPagina().seo, { ...busca, ...fora });
  assert.ok(tags.includes(noCaminho("/grupo-vip")));
  // Aba aberta antes do deploy: sem a chave, fica como está.
  assert.equal((await PUTBusca()).status, 200);
  assert.deepEqual(daPagina().seo, { ...busca, ...fora });
  assert.equal((await PUTBusca({ aparecer: true })).status, 200);
  assert.deepEqual(daPagina().seo, { ...busca, publicado_em: AGORA, minutos: 2 });
  soDaLoja();
});

test("busca: aparecer que não é sim ou não é 400", async () => {
  assert.equal((await PUTBusca({ aparecer: "nao" })).status, 400);
  assert.deepEqual(escritas(), []);
});

test("busca: publicar de novo e voltar versão mantêm a página fora da busca", async () => {
  await duasVersoes();
  assert.equal((await PUTBusca({ aparecer: false })).status, 200);
  daPagina().draft = { ...PRONTO, titulo: "Terceira" };
  assert.equal((await POSTPublicar()).status, 200);
  assert.equal((daPagina().seo as Linha).indexar, false);
  assert.equal((await POSTRestaurar("1")).status, 200);
  assert.equal((daPagina().seo as Linha).indexar, false);
});

test("artigo: fora da busca continua fora ao publicar de novo, inclusive o primeiro publicar", async () => {
  const id = rascunhoDeArtigo("/blog/novo-artigo");
  assert.equal((await PUTBusca({ aparecer: false }, id)).status, 200);
  await publicarArtigo(id);
  assert.equal(seo(id).indexar, false);
  daPagina(id).draft = { ...DO_ARTIGO, corpo: [{ tipo: "paragrafo", texto: "palavra ".repeat(500).trim() }] };
  await publicarArtigo(id);
  assert.equal(seo(id).indexar, false);
});

test("busca: imagem de outra loja ou que não existe é 400", async () => {
  for (const imagem of [midia(OUTRA), "foto-inventada"]) {
    const r = await PUTBusca({ imagem });
    assert.equal(r.status, 400);
    assert.equal((await erroDe(r)).campo, "imagem");
  }
  assert.deepEqual(escritas(), []);
});

// ---- buscadores ----

const siteDaLoja = (): void => {
  banco.custom_domains = [{ id: randomUUID(), tenant_id: LOJA, hostname: "loja.test", alias_hostname: null, status: "active", purpose: "site" }];
};

/** O app em produção, com os buscadores respondidos aqui. `colhe` = roda o que ficou para depois da resposta e diz o que saiu. */
function emProducao(t: TestContext, resposta: () => Response = () => new Response(null, { status: 202 })) {
  const antes = process.env.NEXT_PUBLIC_APP_ENV;
  process.env.NEXT_PUBLIC_APP_ENV = "production";
  t.after(() => {
    if (antes === undefined) delete process.env.NEXT_PUBLIC_APP_ENV;
    else process.env.NEXT_PUBLIC_APP_ENV = antes;
  });
  const saiu: { para: string; metodo?: string; tipo: string | null; corpo: string }[] = [];
  const deVerdade = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (para: string | URL | Request, o?: RequestInit) => {
    const url = para instanceof Request ? para.url : String(para);
    if (url.startsWith("http://127.0.0.1:")) return deVerdade(para, o);
    saiu.push({ para: url, metodo: o?.method, tipo: new Headers(o?.headers).get("content-type"), corpo: String(o?.body) });
    return resposta();
  });
  return {
    async colhe() {
      for (const tarefa of depoisDaResposta.splice(0)) await tarefa();
      return saiu.splice(0);
    },
  };
}
const avisados = (saiu: { corpo: string }[]) => saiu.map((s) => (JSON.parse(s.corpo) as { urlList: string[] }).urlList);

test("buscadores: publicar avisa depois da resposta, com o endereço no domínio do site; de novo sem mudar nada, não", async (t) => {
  const { chaveDosAvisos } = await import("@/lib/modelos/buscadores");
  siteDaLoja();
  const { colhe } = emProducao(t);
  assert.equal((await POSTPublicar()).status, 200);
  assert.equal(depoisDaResposta.length, 1);
  chamadas.length = 0;
  assert.deepEqual(await colhe(), [{
    para: "https://api.indexnow.org/indexnow", metodo: "POST", tipo: "application/json; charset=utf-8",
    corpo: JSON.stringify({ host: "loja.test", key: chaveDosAvisos(LOJA), urlList: ["https://loja.test/grupo-vip"] }),
  }]);
  soDaLoja();
  assert.equal((await POSTPublicar()).status, 200);
  assert.equal(depoisDaResposta.length, 0, "nada mudou");
  await PATCHRascunho({ titulo: "Outro título" });
  assert.equal(depoisDaResposta.length, 0, "rascunho ninguém vê");
  assert.equal((await POSTPublicar()).status, 200);
  assert.deepEqual(avisados(await colhe()), [["https://loja.test/grupo-vip"]]);
  assert.equal((await POSTRestaurar("1")).status, 200);
  assert.deepEqual(avisados(await colhe()), [["https://loja.test/grupo-vip"]], "voltar versão também é publicar");
});

test("buscadores: pausar, religar, mudar a busca e o endereço também avisam", async (t) => {
  siteDaLoja();
  const { colhe } = emProducao(t);
  await POSTPublicar();
  await colhe();
  const passos: [string, () => Promise<Response>, string[][]][] = [
    ["pausar", () => POSTSituacao("pausada"), [["https://loja.test/grupo-vip"]]],
    ["pausar o que já está pausado", () => POSTSituacao("pausada"), []],
    ["busca de página pausada", () => PUTBusca(), []],
    ["endereço de página pausada", () => PUTEndereco("/pausada"), []],
    ["religar", () => POSTSituacao("no_ar"), [["https://loja.test/pausada"]]],
    ["religar o que já está no ar", () => POSTSituacao("no_ar"), []],
    ["pausar de novo", () => POSTSituacao("pausada"), [["https://loja.test/pausada"]]],
    ["religar pelo publicar", () => POSTPublicar(), [["https://loja.test/pausada"]]],
    ["título na busca", () => PUTBusca({ titulo: "Outro" }), [["https://loja.test/pausada"]]],
    ["endereço", () => PUTEndereco("/natal"), [["https://loja.test/pausada", "https://loja.test/natal"]]],
    ["o mesmo endereço", () => PUTEndereco("/natal"), []],
    ["tirar da busca", () => PUTBusca({ aparecer: false }), [["https://loja.test/natal"]]],
    ["fora da busca", () => PUTBusca({ titulo: "Mais outro" }), []],
    ["voltar para a busca", () => PUTBusca({ aparecer: true }), [["https://loja.test/natal"]]],
  ];
  for (const [nome, muda, esperado] of passos) {
    assert.equal((await muda()).status, 200, nome);
    assert.deepEqual(avisados(await colhe()), esperado, nome);
  }
});

test("buscadores: recusa, rascunho e ambiente que não é o de produção não agendam nada", async (t) => {
  siteDaLoja();
  await POSTPublicar();
  assert.equal(depoisDaResposta.length, 0, "fora de produção");
  emProducao(t);
  for (const r of [await POSTPublicar({ rev: 1 }), await POSTSituacao("pausada", 1), await PUTBusca({ rev: 1 }), await PUTEndereco("/natal", 1)]) assert.equal(r.status, 409);
  banco.site_pages.push(pagina(LOJA, VIP, "/rascunho"));
  for (const r of [await PUTBusca({}, VIP), await PUTEndereco("/outro", undefined, VIP)]) assert.equal(r.status, 200);
  assert.equal(depoisDaResposta.length, 0);
});

test("buscadores: aviso recusado, banco fora ou `after` que não existe nunca derrubam quem mudou a página", async (t) => {
  siteDaLoja();
  const log = t.mock.method(console, "error", () => undefined);
  const { colhe } = emProducao(t, () => new Response("chave não confere", { status: 403 }));
  assert.equal((await POSTPublicar()).status, 200);
  await colhe();
  await PATCHRascunho({ titulo: "Outro título" });
  assert.equal((await POSTPublicar()).status, 200);
  quebrado = { "GET custom_domains": "antes" };
  assert.deepEqual(await colhe(), []);
  quebrado = {};
  // Fora de um pedido do Next o `after` lança.
  assert.equal((await situacaoRota(pedir("POST", { rev: rev(), situacao: "pausada" }), ctx())).status, 200);
  assert.equal(depoisDaResposta.length, 0);
  const linhas = log.mock.calls.map((c) => String(c.arguments[0])).filter((l) => /aviso|buscadores/.test(l));
  assert.equal(linhas.length, 3, JSON.stringify(linhas));
  assert.equal(linhas[0], `[site] aviso IndexNow ${LOJA}: HTTP 403`);
  assert.ok(linhas.every((l) => l.includes(LOJA) && !/loja\.test|grupo-vip/.test(l)), JSON.stringify(linhas));
});

// ---- versões ----

async function duasVersoes(): Promise<void> {
  await POSTPublicar();
  daPagina().draft = { ...PRONTO, titulo: "Segunda" };
  await POSTPublicar();
}

test("versões: da mais nova para a mais velha, com a que está publicada", async () => {
  assert.deepEqual(await (await GETVersoes()).json(), { versoes: [], atual: null });
  await duasVersoes();
  const corpo = (await (await GETVersoes()).json()) as RespostaDasVersoes;
  assert.deepEqual(corpo, { versoes: [{ versao: 2, publicadaEm: AGORA }, { versao: 1, publicadaEm: AGORA }], atual: 2 });
  soDaLoja();
});

test("restaurar: a versão antiga vira o rascunho e vai para o ar como versão nova", async () => {
  await duasVersoes();
  const r = await POSTRestaurar("1");
  assert.equal(r.status, 200);
  assert.equal(((await r.json()) as RespostaDaPublicacao).versao, 3);
  assert.equal((daPagina().draft as Linha).titulo, PRONTO.titulo);
  assert.equal((daPagina().published as { conteudo: Linha }).conteudo.titulo, PRONTO.titulo);
});

test("restaurar o que já está no ar não cria versão", async () => {
  await duasVersoes();
  const r = await POSTRestaurar("2");
  assert.equal(r.status, 200);
  assert.equal(((await r.json()) as RespostaDaPublicacao).versao, 2);
  assert.equal(banco.site_page_versions.length, 2);
});

test("restaurar com pendência: 422 com o rev novo, rascunho trocado e nada no ar", async () => {
  await duasVersoes();
  const antes = structuredClone(daPagina().published);
  (banco.site_page_versions[0].content as { conteudo: Linha }).conteudo.botao = { tipo: "grupo", campanha: randomUUID() };
  const revAntes = rev();
  const r = await POSTRestaurar("1");
  assert.equal(r.status, 422);
  const corpo = await erroDe(r);
  assert.equal(corpo.rev, revAntes + 1);
  assert.equal(rev(), revAntes + 1);
  assert.equal((daPagina().draft as Linha).titulo, PRONTO.titulo);
  assert.deepEqual(daPagina().published, antes);
  assert.equal(banco.site_page_versions.length, 2);
});

test("restaurar: versão inexistente é 404; rev antigo é 409; modelo sem passagem é 409", async () => {
  await duasVersoes();
  for (const versao of ["9", "0", "abc", "1.5", "99999999999"]) {
    assert.equal((await POSTRestaurar(versao)).status, 404, versao);
  }
  const velho = await POSTRestaurar("1", 3);
  assert.equal(velho.status, 409);
  assert.equal((await erroDe(velho)).motivo, "rev");
  (banco.site_page_versions[0].content as Linha).versao_do_modelo = 0;
  const antes = structuredClone(daPagina());
  assert.equal((await POSTRestaurar("1")).status, 409);
  assert.deepEqual(daPagina(), antes);
});

// ---- editor ----

test("editor: GET traz a foto publicada e o domínio de links ativo", async () => {
  const GET = async () => (await (await abrir(pedir("GET"), ctx())).json()) as RespostaDoEditor;
  let corpo = await GET();
  assert.equal(corpo.publicada, null);
  assert.equal(corpo.dominio, null);
  await POSTPublicar();
  banco.custom_domains = [{ id: randomUUID(), tenant_id: LOJA, hostname: "links.loja.test", status: "active", purpose: "links" }];
  corpo = await GET();
  assert.deepEqual(corpo.publicada, { conteudo: PRONTO, escondidas: [], versaoDoModelo: 1 });
  assert.equal(corpo.dominio, "links.loja.test");
  banco.custom_domains[0].status = "pending";
  assert.equal((await GET()).dominio, null);
  soDaLoja();
});

test("publicar: aceita a foto e o logo com o id de mídia de verdade, e a versão guarda a foto", async () => {
  const [foto, logo] = [midia(LOJA), midia(LOJA)];
  assert.ok(foto.length > 100);
  (banco.site_settings.find((l) => l.tenant_id === LOJA) as Linha).brand = { nome: "Loja Exemplo", logo, cnpj: "11222333000181" };
  daPagina().draft = { ...PRONTO, foto_capa: { midia: foto, alt: "Peças dobradas" } };
  const r = await POSTPublicar();
  assert.equal(r.status, 200);
  const publicada = daPagina().published as { conteudo: { foto_capa: { midia: string } } };
  assert.equal(publicada.conteudo.foto_capa.midia, foto);
});

// ---- artigo do blog ----

const DO_ARTIGO = { titulo: "Como escolher o tamanho", texto: "Resumo curto", corpo: [{ tipo: "paragrafo", texto: "Um texto." }] };

/** Um rascunho de artigo como o "criar" deixa. */
function rascunhoDeArtigo(caminho = "/blog/novo-artigo", conteudo: Linha = DO_ARTIGO): string {
  const id = randomUUID();
  banco.site_pages.push(pagina(LOJA, id, caminho, { model: "artigo", draft: structuredClone(conteudo), confirmed: [] }));
  return id;
}
const publicarArtigo = async (id: string) => {
  const r = await POSTPublicar({ rev: rev(id) }, id);
  assert.equal(r.status, 200, await r.clone().text());
  return (await r.json()) as RespostaDaPublicacao;
};
const seo = (id: string) => daPagina(id).seo as Linha;

test("artigo: o primeiro publicar leva ao endereço do título e marca o dia, uma vez só", async () => {
  const id = rascunhoDeArtigo("/blog/novo-artigo", { ...DO_ARTIGO, titulo: "Peça “nova” 🎉 </script>" });
  const corpo = await publicarArtigo(id);
  assert.equal(corpo.caminho, "/blog/peca-nova-script");
  assert.equal(corpo.url, `${SITE}/s/loja-exemplo/blog/peca-nova-script`);
  assert.equal(daPagina(id).path, "/blog/peca-nova-script");
  // Nunca publicada: não há endereço velho para redirecionar.
  assert.deepEqual(banco.site_redirects, []);
  assert.ok(tags.includes(noCaminho("/blog/peca-nova-script")));
  const dia = seo(id).publicado_em as string;
  assert.ok(!Number.isNaN(Date.parse(dia)));

  daPagina(id).draft = { ...DO_ARTIGO, titulo: "Outro título" };
  const segundo = await publicarArtigo(id);
  assert.equal(segundo.caminho, undefined);
  assert.equal(daPagina(id).path, "/blog/peca-nova-script");
  assert.equal(seo(id).publicado_em, dia);
  soDaLoja();
});

test("artigo: dois com o mesmo título publicam os dois", async () => {
  const um = rascunhoDeArtigo("/blog/novo-artigo");
  const dois = rascunhoDeArtigo("/blog/novo-artigo-2");
  await publicarArtigo(um);
  await publicarArtigo(dois);
  assert.deepEqual([daPagina(um).path, daPagina(dois).path], ["/blog/como-escolher-o-tamanho", "/blog/como-escolher-o-tamanho-2"]);
});

test("artigo: endereço escolhido pela loja fica; título gigante cabe no teto", async () => {
  const escolhido = rascunhoDeArtigo("/blog/meu-endereco");
  assert.equal((await publicarArtigo(escolhido)).caminho, undefined);
  const gigante = rascunhoDeArtigo("/blog/novo-artigo", { ...DO_ARTIGO, titulo: "palavra ".repeat(15) });
  const caminho = (await publicarArtigo(gigante)).caminho!;
  assert.ok(caminho.length <= 120 && caminho.startsWith("/blog/palavra-"));
});

test("artigo: pendência não muda endereço nem grava data", async () => {
  const id = rascunhoDeArtigo("/blog/novo-artigo", { ...DO_ARTIGO, texto: "" });
  assert.equal((await POSTPublicar({ rev: 3 }, id)).status, 422);
  assert.equal(daPagina(id).path, "/blog/novo-artigo");
  assert.deepEqual(seo(id), {});
});

test("artigo: salvar a busca não apaga o dia da publicação", async () => {
  const id = rascunhoDeArtigo();
  await publicarArtigo(id);
  const dia = seo(id).publicado_em;
  assert.equal((await PUTBusca({}, id)).status, 200);
  assert.equal(seo(id).publicado_em, dia);
});

test("artigo: fora de /blog/ o endereço é recusado com sugestão; dentro, a troca redireciona sem dois saltos", async () => {
  const id = rascunhoDeArtigo();
  await publicarArtigo(id);
  const r = await PUTEndereco("/natal", undefined, id);
  assert.equal(r.status, 422);
  assert.equal((await erroDe(r)).sugestao, "/blog/natal");
  assert.equal((await PUTEndereco("/blog", undefined, id)).status, 422);
  assert.equal((await PUTEndereco("/blog/natal", undefined, id)).status, 200);
  assert.equal((await PUTEndereco("/blog/natal-2026", undefined, id)).status, 200);
  assert.deepEqual(banco.site_redirects.map((x) => [x.from_path, x.to_path]).sort(), [
    ["/blog/como-escolher-o-tamanho", "/blog/natal-2026"],
    ["/blog/natal", "/blog/natal-2026"],
  ]);
  semLaco();
});

test("artigo: voltar uma versão", async () => {
  const id = rascunhoDeArtigo();
  await publicarArtigo(id);
  daPagina(id).draft = { ...DO_ARTIGO, titulo: "Segunda" };
  await publicarArtigo(id);
  const r = await POSTRestaurar("1", rev(id), id);
  assert.equal(r.status, 200);
  assert.equal((daPagina(id).published as { conteudo: Linha }).conteudo.titulo, DO_ARTIGO.titulo);
  assert.equal(daPagina(id).path, "/blog/como-escolher-o-tamanho");
});

test("artigo: o endereço antigo de outro artigo também conta como usado", async () => {
  banco.site_redirects.push({ tenant_id: LOJA, from_path: "/blog/como-escolher-o-tamanho", to_path: "/blog/outro" });
  const id = rascunhoDeArtigo();
  assert.equal((await publicarArtigo(id)).caminho, "/blog/como-escolher-o-tamanho-2");
  assert.equal(banco.site_redirects.length, 1);
});

test("artigo: publicar que não foi até o fim não congela a data", async () => {
  const id = rascunhoDeArtigo();
  daPagina(id).seo = { publicado_em: "2020-01-01T00:00:00.000Z" };
  await publicarArtigo(id);
  assert.notEqual(seo(id).publicado_em, "2020-01-01T00:00:00.000Z");
});

test("artigo: os minutos de leitura são gravados a cada publicação, também ao voltar versão", async () => {
  const texto = (n: number) => ({ ...DO_ARTIGO, corpo: [{ tipo: "paragrafo", texto: "palavra ".repeat(n).trim() }] });
  const id = rascunhoDeArtigo("/blog/novo-artigo", texto(500));
  await publicarArtigo(id);
  assert.equal(seo(id).minutos, 3);
  const dia = seo(id).publicado_em;
  daPagina(id).draft = texto(100);
  await publicarArtigo(id);
  assert.deepEqual([seo(id).minutos, seo(id).publicado_em], [1, dia]);
  assert.equal((await POSTRestaurar("1", rev(id), id)).status, 200);
  assert.equal(seo(id).minutos, 3);
  assert.equal((await PUTBusca({}, id)).status, 200);
  assert.deepEqual([seo(id).minutos, seo(id).publicado_em], [3, dia]);
});

test("salvar: texto em blocos vai até 1 MB; os outros modelos continuam em 200 KB", async () => {
  const salvarCom = (id: string, rascunho: unknown) =>
    noEscopo(() => salvarRota(pedir("PATCH", { rev: rev(id), rascunho, escondidas: [] }), ctx(id)));
  const blocos = (n: number) => ({ ...DO_ARTIGO, corpo: Array.from({ length: n }, () => ({ tipo: "paragrafo", texto: "a".repeat(5000) })) });
  const id = rascunhoDeArtigo();
  assert.equal((await salvarCom(id, blocos(100))).status, 200);
  assert.equal((await salvarCom(id, blocos(220))).status, 413);
  const registro = MODELOS_PRONTOS as Record<string, unknown>;
  const semBlocos = { ...modeloDeTeste, partes: modeloDeTeste.partes.map((p) => ({ ...p, campos: p.campos.filter((c) => c.tipo !== "rico") })) };
  registro["grupo-vip"] = { modelo: semBlocos };
  const r = await salvarCom(PAGINA, { ...PRONTO, titulo: "a".repeat(250 * 1024) });
  registro["grupo-vip"] = { modelo: modeloDeTeste };
  assert.equal(r.status, 413);
});

// ---- teste A/B (X4) ----

const PUBLICADO = { ...PRONTO, titulo: "Título no ar" };

function comTeste(extra: Linha = {}): void {
  Object.assign(daPagina(), {
    draft: structuredClone(PUBLICADO),
    published: { conteudo: structuredClone(PUBLICADO), escondidas: [], versao_do_modelo: 1 },
    published_version: 1, published_at: AGORA, status: "no_ar", ...extra,
  });
  for (const linha of banco.tenant_settings) linha.journey_enabled = true;
}

const GETTeste = (id = PAGINA) => noEscopo(() => verTeste(pedir("GET"), ctx(id)));
const POSTComecar = (corpo: unknown = { campo: "titulo", variacoes: ["Outro título"] }, id = PAGINA) =>
  noEscopo(() => comecarRota(pedir("POST", corpo), ctx(id)));
const POSTParar = (opcao: number, teste: unknown = banco.site_tests[0]?.id, id = PAGINA) =>
  noEscopo(() => pararRota(pedir("POST", { teste, opcao }), ctx(id)));
const lerTeste = async (r: Response) => {
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  return (await r.json()) as RespostaDoTeste;
};

test("sem teste: os campos que dão para testar, com o texto que está no ar", async () => {
  comTeste();
  const lido = await lerTeste(await GETTeste());
  assert.equal(lido.motivo, null);
  assert.equal(lido.jornadaLigada, true);
  assert.equal(lido.teste, null);
  assert.deepEqual(lido.campos, [{ campo: "titulo", nome: "Título", nomeDaParte: "Chamada", max: 80, publicada: "Título no ar" }]);
  soDaLoja();
});

test("motivo de não poder começar: Jornada desligada, página pausada ou rascunho", async () => {
  comTeste();
  for (const linha of banco.tenant_settings) linha.journey_enabled = false;
  assert.match((await lerTeste(await GETTeste())).motivo ?? "", /Jornada está desligada/);
  const r = await POSTComecar();
  assert.equal(r.status, 409);
  assert.match((await erroDe(r)).error, /Jornada/);

  comTeste({ status: "pausada" });
  assert.match((await lerTeste(await GETTeste())).motivo ?? "", /no ar/);
  assert.equal((await POSTComecar()).status, 409);
  comTeste({ status: "rascunho", published: null, published_version: null });
  assert.equal((await POSTComecar()).status, 409);
  assert.equal(banco.site_tests.length, 0);
});

test("página de produto não tem teste: a tela diz o motivo e o servidor recusa", async () => {
  comTeste({ model: "produto", path: "/produto", draft: structuredClone(modeloProduto.exemplo), published: { conteudo: structuredClone(modeloProduto.exemplo), escondidas: [], versao_do_modelo: 1 } });
  const lido = await lerTeste(await GETTeste());
  assert.match(lido.motivo ?? "", /abre outras páginas embaixo dela/);
  assert.deepEqual(lido.campos, []);
  const r = await POSTComecar({ campo: "titulo", variacoes: ["Outro"] });
  assert.equal(r.status, 409);
  assert.match((await erroDe(r)).error, /abre outras páginas embaixo dela/);
  assert.equal(banco.site_tests.length, 0);
});

test("começar grava a publicada, as variações e os endereços da página, e derruba o cache", async () => {
  comTeste();
  const r = await POSTComecar({ campo: "titulo", variacoes: ["  Outro título  ", "Mais um"] });
  assert.equal(r.status, 200);
  const [t] = banco.site_tests;
  assert.deepEqual(t.options, ["Título no ar", "Outro título", "Mais um"]);
  assert.equal(t.part, "chamada");
  assert.equal(t.tenant_id, LOJA);
  assert.deepEqual(t.addresses, ["www.girumo.test/s/loja-exemplo/grupo-vip"]);
  assert.ok(tags.includes(noCaminho("/grupo-vip")));
  soDaLoja();

  const de_novo = await POSTComecar();
  assert.equal(de_novo.status, 409);
  assert.match((await erroDe(de_novo)).error, /já tem um teste/);
});

test("começar recusa campo que não se testa, opção repetida, vazia ou grande", async () => {
  comTeste();
  for (const corpo of [
    { campo: "apoio", variacoes: ["x"] },
    { campo: "botao", variacoes: ["x"] },
    { campo: "nao_existe", variacoes: ["x"] },
    { campo: "titulo", variacoes: [] },
    { campo: "titulo", variacoes: ["Título no ar"] },
    { campo: "titulo", variacoes: ["a", "b", "c"] },
    { campo: "titulo", variacoes: ["a".repeat(81)] },
    { campo: "titulo", variacoes: ["duas\nlinhas"] },
    { campo: "titulo" },
  ]) {
    assert.equal((await POSTComecar(corpo)).status, 400, JSON.stringify(corpo));
  }
  assert.equal(banco.site_tests.length, 0);
});

test("acompanhar: resultado por opção, veredito e os endereços de um domínio novo", async () => {
  comTeste();
  await POSTComecar();
  resultado = { opcoes: [{ pessoas: 40, converteram: 2 }, { pessoas: 41, converteram: 3 }], fora: 2 };
  banco.custom_domains.push({ tenant_id: LOJA, purpose: "links", hostname: "links.loja-exemplo.com.br", status: "active" });
  const lido = await lerTeste(await GETTeste());
  assert.equal(lido.teste?.situacao, "rodando");
  assert.equal(lido.teste?.nomeDoCampo, "Título");
  assert.deepEqual(lido.teste?.opcoes, ["Título no ar", "Outro título"]);
  assert.deepEqual(lido.teste?.resultado, {
    opcoes: [{ pessoas: 40, converteram: 2 }, { pessoas: 41, converteram: 3 }], fora: 2,
    veredito: { estado: "poucas", faltam: 119 },
  });
  assert.equal((banco.site_tests[0].addresses as string[]).length, 2);
  soDaLoja();
});

test("parar mantendo a publicada não mexe na página", async () => {
  comTeste();
  await POSTComecar();
  tags = [];
  const r = await POSTParar(0);
  assert.equal(r.status, 200);
  assert.deepEqual([banco.site_tests[0].status, banco.site_tests[0].winner, banco.site_tests[0].reason], ["parado", 0, "escolhida"]);
  assert.equal(daPagina().published_version, 1);
  assert.ok(tags.includes(noCaminho("/grupo-vip")));
  assert.equal((await POSTParar(0)).status, 409);
  soDaLoja();
});

test("parar escolhendo uma variação publica uma versão nova com ela", async () => {
  comTeste();
  await POSTComecar();
  const r = await POSTParar(1);
  assert.equal(r.status, 200);
  assert.equal(daPagina().published_version, 2);
  assert.equal((daPagina().published as { conteudo: Linha }).conteudo.titulo, "Outro título");
  assert.equal((daPagina().draft as Linha).titulo, "Outro título");
  assert.deepEqual([banco.site_tests[0].status, banco.site_tests[0].winner, banco.site_tests[0].reason], ["parado", 1, "escolhida"]);
  assert.ok(chamadas.some((c) => c.url.pathname.endsWith("/rpc/site_publish")));
  soDaLoja();
});

test("escolher variação com mudança não publicada: 409, nada muda", async () => {
  comTeste();
  await POSTComecar();
  daPagina().draft = { ...PUBLICADO, apoio: "Ainda escrevendo" };
  const r = await POSTParar(1);
  assert.equal(r.status, 409);
  assert.match((await erroDe(r)).error, /não publicad/);
  assert.equal(daPagina().published_version, 1);
  assert.equal((daPagina().draft as Linha).titulo, "Título no ar");
  assert.equal(banco.site_tests[0].status, "rodando");
});

test("publicação recusada ou com erro: o rascunho volta e o teste segue", async () => {
  comTeste();
  await POSTComecar();
  daPagina().confirmed = [];
  const recusada = await POSTParar(1);
  assert.equal(recusada.status, 422);
  assert.equal((daPagina().draft as Linha).titulo, "Título no ar");
  assert.equal(banco.site_tests[0].status, "rodando");

  daPagina().confirmed = ["beneficios.texto"];
  quebrado = { "POST rpc/site_publish": "antes" };
  assert.equal((await POSTParar(1)).status, 500);
  assert.equal((daPagina().draft as Linha).titulo, "Título no ar");
  assert.equal(daPagina().published_version, 1);
  assert.equal(banco.site_tests[0].status, "rodando");
});

test("opção que o teste não tem e pedido torto: 400", async () => {
  comTeste();
  await POSTComecar();
  assert.equal((await POSTParar(2)).status, 400);
  assert.equal((await POSTParar(3)).status, 400);
  assert.equal((await POSTParar(0, "x")).status, 400);
  assert.equal(banco.site_tests[0].status, "rodando");
});

test("loja B não lê, não começa e não para o teste da A; vendedora leva 403", async () => {
  comTeste();
  await POSTComecar();
  const daA = banco.site_tests[0].id as string;
  chamadas.length = 0;
  assert.equal((await GETTeste(PAGINA_DA_OUTRA)).status, 404);
  assert.equal((await POSTComecar(undefined, PAGINA_DA_OUTRA)).status, 404);
  // O id do teste da A numa página da loja da sessão (vista agora como B).
  banco.site_tests[0].tenant_id = OUTRA;
  banco.site_tests[0].page_id = PAGINA_DA_OUTRA;
  assert.equal((await POSTParar(0, daA)).status, 404);
  assert.equal((await POSTParar(1, daA, PAGINA_DA_OUTRA)).status, 404);
  assert.equal(banco.site_tests[0].status, "rodando");
  soDaLoja();

  papel = "seller";
  for (const r of await Promise.all([GETTeste(), POSTComecar(), POSTParar(0, daA)])) assert.equal(r.status, 403);
});

test("conta que falha: o teste volta sem números, e ainda dá para parar", async () => {
  comTeste();
  await POSTComecar();
  quebrado["POST rpc/site_test_results"] = "antes";
  const lido = await lerTeste(await GETTeste());
  assert.equal(lido.teste?.situacao, "rodando");
  assert.equal(lido.teste?.resultado, null);
  assert.equal((await POSTParar(0)).status, 200);
});

test("mudar o endereço com o teste no ar: o endereço novo entra na conta", async () => {
  comTeste();
  await POSTComecar();
  assert.equal((await PUTEndereco("/natal", daPagina().rev as number)).status, 200);
  assert.deepEqual(banco.site_tests[0].addresses, [
    "www.girumo.test/s/loja-exemplo/grupo-vip", "www.girumo.test/s/loja-exemplo/natal",
  ]);
  soDaLoja();
});

test("parar grava os endereços que a página tem na hora", async () => {
  comTeste();
  await POSTComecar();
  banco.custom_domains.push({ tenant_id: LOJA, purpose: "links", hostname: "links.loja-exemplo.com.br", status: "active" });
  assert.equal((await POSTParar(0)).status, 200);
  assert.equal((banco.site_tests[0].addresses as string[]).length, 2);
  soDaLoja();
});

test("publicou a escolhida e não deu para anotar quem venceu: a resposta continua 200", async () => {
  comTeste();
  await POSTComecar();
  antesDe["PATCH site_tests"] = () => {
    if (daPagina().published_version === 2) quebrado["PATCH site_tests"] = "antes";
  };
  assert.equal((await POSTParar(1)).status, 200);
  assert.equal((daPagina().published as { conteudo: Linha }).conteudo.titulo, "Outro título");
});

// ---- trava do site completo (planos P, M e G) ----

const noPlano = (lista: string[] | null) => {
  banco.tenant_settings = banco.tenant_settings.map((l) => ({ ...l, plan_features: lista }));
};
const COM_SITE = ["journey", "full_site"];
const RECUSA = { code: "fora_do_plano", size: "m", error: "Site completo vem no plano M." };
/** A página de sempre, agora de um modelo que só o M tem (com os campos do modelo de teste). */
async function deModeloDoM(f: () => Promise<void>): Promise<void> {
  const registro = MODELOS_PRONTOS as Record<string, unknown>;
  const antes = registro.oferta;
  registro.oferta = { modelo: modeloDeTeste };
  daPagina().model = "oferta";
  try {
    await f();
  } finally {
    registro.oferta = antes;
  }
}

test("plano: publicar modelo travado é 403 e nada é gravado, nem com a página já no ar", () =>
  deModeloDoM(async () => {
    assert.equal((await POSTPublicar()).status, 200);
    noPlano([]);
    Object.assign(daPagina().draft as Linha, { titulo: "Título novo" });
    chamadas.length = 0;
    const r = await POSTPublicar();
    assert.equal(r.status, 403);
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.deepEqual(await r.json(), RECUSA);
    assert.deepEqual(escritas(), []);
    assert.equal((await POSTPublicar({ rev: rev() - 1 })).status, 409);
    planoFora = true;
    assert.equal((await POSTPublicar()).status, 500);
    assert.deepEqual(escritas(), []);
    planoFora = false;
    for (const lista of [null, COM_SITE]) {
      noPlano(lista);
      Object.assign(daPagina().draft as Linha, { titulo: `Título ${String(lista)}` });
      assert.equal((await POSTPublicar()).status, 200, String(lista));
    }
  }));

test("plano: o grupo publica no P", async () => {
  noPlano([]);
  assert.equal((await POSTPublicar()).status, 200);
});

test("plano: voltar versão de modelo travado é recusado antes de mexer no rascunho; pausar e religar passam", () =>
  deModeloDoM(async () => {
    assert.equal((await POSTPublicar()).status, 200);
    noPlano([]);
    Object.assign(daPagina().draft as Linha, { titulo: "Rascunho de hoje" });
    chamadas.length = 0;
    const r = await POSTRestaurar("1");
    assert.equal(r.status, 403);
    assert.deepEqual(await r.json(), RECUSA);
    assert.deepEqual(escritas(), []);
    assert.equal((daPagina().draft as Linha).titulo, "Rascunho de hoje");
    planoFora = true;
    assert.equal((await POSTRestaurar("1")).status, 500);
    assert.deepEqual(escritas(), []);
    planoFora = false;
    assert.equal((await POSTSituacao("pausada")).status, 200);
    assert.equal((await POSTSituacao("no_ar")).status, 200);
    noPlano(null);
    assert.equal((await POSTRestaurar("1")).status, 200);
  }));

test("plano: parar um teste que já roda nunca trava, mesmo escolhendo a outra opção", () =>
  deModeloDoM(async () => {
    assert.equal((await POSTPublicar()).status, 200);
    banco.tenant_settings = banco.tenant_settings.map((l) => ({ ...l, journey_enabled: true }));
    assert.equal((await POSTComecar()).status, 200);
    noPlano([]);
    assert.equal((await POSTParar(1)).status, 200);
    assert.equal((daPagina().published as { conteudo: Linha }).conteudo.titulo, "Outro título");
  }));

test("plano: começar teste em página de modelo travado é 403, e nada é gravado; no grupo e na loja de antes começa", () =>
  deModeloDoM(async () => {
    comTeste();
    noPlano([]);
    chamadas.length = 0;
    const r = await POSTComecar();
    assert.equal(r.status, 403);
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.deepEqual(await r.json(), RECUSA);
    planoFora = true;
    assert.equal((await POSTComecar()).status, 500);
    assert.deepEqual(escritas(), []);
    assert.equal(banco.site_tests.length, 0);
    planoFora = false;
    noPlano(null);
    assert.equal((await POSTComecar()).status, 200);
    assert.equal((await POSTParar(0)).status, 200);
    noPlano([]);
    daPagina().model = "grupo-vip";
    assert.equal((await POSTComecar()).status, 200);
  }));
