// apps/web/src/app/api/site/route.test.ts
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { WorkStore } from "next/dist/server/app-render/work-async-storage.external";

import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import { MENSAGEM_BLOQUEIO } from "@/lib/auth/modulos";
import { buildMediaStoragePath } from "@/lib/media-mime";
import { encodeMediaId } from "@/lib/media-store";
import { montarContexto } from "@/lib/modelos/contexto";
import { lerMarca } from "@/lib/modelos/marca";
import { renderPagina } from "@/lib/modelos/render";
import type { ErroDoSite, RespostaDoEditor, RespostaDoSite } from "@/lib/modelos/painel-api";
import { modeloArtigo } from "@/lib/modelos/blog/artigo";
import { modeloBlog } from "@/lib/modelos/blog/lista";
import { MODELOS_PRONTOS } from "@/lib/modelos/registro";
import { modeloDeTeste } from "@/lib/modelos/teste/modelo-de-teste";

/**
 * As rotas das páginas-modelo contra um PostgREST de mentira (molde: api/link-da-bio/route.test.ts).
 * Prova liberação, papel, loja em toda consulta e o que cada rota grava. Dados fictícios.
 */

// Só o modelo de teste no registro: cada modelo novo que entra não muda o que estes testes conferem.
const registro = MODELOS_PRONTOS as Record<string, unknown>;
for (const id of Object.keys(registro)) delete registro[id];
registro["grupo-vip"] = { modelo: modeloDeTeste };

type Linha = Record<string, unknown>;
type Chamada = { metodo: string; url: URL; corpo: unknown };
type Resultado = [status: number, corpo: unknown];

const LOJA = "0d6f3c1e-5b2a-4c8e-9f10-2a3b4c5d6e7f";
const OUTRA = "7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
/** Lojas com balde de rate limit só delas: sem Upstash o balde é em memória e dura o processo. */
const RAJADA_CRIAR = "e1d2c3b4-a596-4877-8695-a4b3c2d1e0f9";
const RAJADA_SALVAR = "f0e1d2c3-b4a5-4968-8776-95a4b3c2d1e0";
const PAGINA = "3c2b1a0f-9e8d-4c7b-8a69-5f4e3d2c1b0a";
const PAGINA_DA_OUTRA = "9f8e7d6c-5b4a-4392-8170-6f5e4d3c2b1a";
const VIP = "1f2e3d4c-5b6a-4798-8a7b-6c5d4e3f2a1b";
const DA_OUTRA = "4b5c6d7e-8f90-4a1b-8c2d-3e4f5a6b7c8d";
const AGORA = "2026-12-24T12:00:00.000Z";

/** Ids como a biblioteca devolve: o caminho no Storage em base64url. */
const caminhoDaFoto = (loja: string) => buildMediaStoragePath(loja, "image/webp");
const CAMINHO_MINHA = caminhoDaFoto(LOJA);
const CAMINHO_ALHEIA = caminhoDaFoto(OUTRA);
const MINHA = encodeMediaId(CAMINHO_MINHA);
const ALHEIA = encodeMediaId(CAMINHO_ALHEIA);
const APAGADA = encodeMediaId(caminhoDaFoto(LOJA));
const envio = (tenantId: string, caminho: string): Linha => ({ tenant_id: tenantId, bucket: "uploads", kind: "lp-media", path: `uploads/${caminho}` });

const chamadas: Chamada[] = [];
let banco: Record<string, Linha[]> = {};
let papel = "owner";
/** Caminhos que o insert recusa como já usados, mesmo sem aparecer na lista (corrida). */
let emUso: string[] = [];
/** Banco fora nas tabelas das páginas, com detalhe que não pode vazar. */
let falhar = false;
/** A leitura da lista do plano falha (o resto do banco responde). */
let planoFora = false;

function pagina(tenantId: string, id: string, caminho: string, extra: Linha = {}): Linha {
  return {
    id, tenant_id: tenantId, path: caminho, name: "Página", model: "grupo-vip", model_version: 1,
    status: "rascunho", published_version: null, published_at: null, rev: 3, created_at: AGORA, updated_at: AGORA,
    draft: { titulo: "Título salvo" }, hidden: [], confirmed: [], seo: {}, ...extra,
  };
}

function campanha(id: string, nome: string, slug: string, tenantId: string): Linha {
  return {
    id, tenant_id: tenantId, name: nome, slug, group_ids: [], auto_grow: false, grow_template: null,
    metadata: {}, whatsapp_community_jid: null, created_at: AGORA, updated_at: AGORA,
  };
}

function chat(tenantId: string, publicId: string, nome: string): Linha {
  return {
    id: randomUUID(), tenant_id: tenantId, public_id: publicId, name: nome, status: "draft",
    published_version: null, rev: 1, created_at: AGORA, updated_at: AGORA,
  };
}

function bancoInicial(): Record<string, Linha[]> {
  return {
    uploads: [envio(LOJA, CAMINHO_MINHA), envio(OUTRA, CAMINHO_ALHEIA)],
    tenant_settings: [LOJA, OUTRA, RAJADA_CRIAR, RAJADA_SALVAR].map((t) => ({ tenant_id: t, site_enabled: true })),
    site_pages: [pagina(LOJA, PAGINA, "/inicio"), pagina(OUTRA, PAGINA_DA_OUTRA, "/grupo-vip")],
    site_redirects: [
      { tenant_id: LOJA, from_path: "/antiga", to_path: "/inicio" },
      { tenant_id: OUTRA, from_path: "/da-outra", to_path: "/grupo-vip" },
    ],
    site_settings: [
      { tenant_id: LOJA, slug: "loja-exemplo", brand: { nome: "Loja Exemplo" }, menu: [], tracking: {}, updated_at: AGORA },
      { tenant_id: OUTRA, slug: "outra-loja", brand: { nome: "Outra" }, menu: [], tracking: {}, updated_at: AGORA },
    ],
    campaign_groups: [campanha(VIP, "VIP", "vip", LOJA), campanha(DA_OUTRA, "Da outra", "da-outra", OUTRA)],
    tracked_links: [
      { id: randomUUID(), tenant_id: LOJA, campaign_group_id: VIP, slug: "vip", target_url: "", clicks: 0, metadata: { master: true }, created_at: AGORA, updated_at: AGORA },
    ],
    custom_domains: [],
    chat_flows: [chat(LOJA, "chat-da-loja", "Atendimento"), chat(OUTRA, "chat-da-outra", "Outro")],
  };
}

// ---- PostgREST de mentira ----

const NAO_FILTRA = new Set(["select", "order", "limit", "offset", "columns", "on_conflict"]);

function passa(linha: Linha, url: URL): boolean {
  for (const [coluna, filtro] of url.searchParams) {
    if (NAO_FILTRA.has(coluna)) continue;
    const valor = linha[coluna];
    if (filtro.startsWith("eq.")) {
      if (String(valor) !== filtro.slice(3)) return false;
    } else if (filtro.startsWith("in.(")) {
      if (!filtro.slice(4, -1).split(",").map((v) => v.replace(/^"|"$/g, "")).includes(String(valor))) return false;
    } else if (filtro === "is.null") {
      if (valor !== null && valor !== undefined) return false;
    } else {
      throw new Error(`falso: filtro ${coluna}=${filtro}`);
    }
  }
  return true;
}

function umOuVarios(linhas: Linha[], objeto: boolean): Resultado {
  if (!objeto) return [200, linhas];
  if (linhas.length === 1) return [200, linhas[0]];
  return [406, { code: "PGRST116", details: `The result contains ${linhas.length} rows`, hint: null, message: "JSON object requested, multiple (or no) rows returned" }];
}

function responder(metodo: string, url: URL, corpo: unknown, objeto: boolean): Resultado {
  const { pathname } = url;
  if (pathname === "/auth/v1/user") return [200, { id: "usuario-1", email: "dono@loja.test" }];
  if (pathname === "/rest/v1/memberships") {
    const pedida = url.searchParams.get("tenant_id");
    const minhas = [LOJA, RAJADA_CRIAR, RAJADA_SALVAR];
    const achada = pedida === null ? LOJA : minhas.find((t) => pedida === `eq.${t}`);
    return [200, achada ? [{ tenant_id: achada, role: papel, modules: [] }] : []];
  }
  const tabela = pathname.replace(/^\/rest\/v1\//, "");
  if (!(tabela in banco)) return [500, { message: `falso: inesperado ${metodo} ${pathname}` }];
  if (planoFora && url.searchParams.get("select") === "plan_features") return [500, { code: "XX000", message: "segredo do banco" }];
  if (falhar && tabela !== "tenant_settings") return [500, { code: "XX000", message: "segredo do banco" }];
  if (metodo === "GET") return umOuVarios(banco[tabela].filter((l) => passa(l, url)), objeto);
  if (tabela !== "site_pages") return [500, { message: `falso: escrita em ${tabela}` }];
  if (metodo === "POST") {
    const nova: Linha = {
      id: randomUUID(), status: "rascunho", published_version: null, published_at: null, rev: 1,
      hidden: [], confirmed: [], seo: {}, created_at: AGORA, updated_at: AGORA,
      ...((Array.isArray(corpo) ? corpo[0] : corpo) as Linha),
    };
    const ocupado = banco.site_pages.some((p) => p.tenant_id === nova.tenant_id && p.path === nova.path);
    if (ocupado || emUso.includes(String(nova.path))) {
      return [409, { code: "23505", details: null, hint: null, message: 'duplicate key value violates unique constraint "site_pages_tenant_path_key"' }];
    }
    banco.site_pages = [...banco.site_pages, nova];
    return umOuVarios([nova], objeto);
  }
  const alvos = banco.site_pages.filter((p) => passa(p, url));
  if (metodo === "PATCH") {
    const novas = alvos.map((p) => ({ ...p, ...(corpo as Linha) }));
    banco.site_pages = banco.site_pages.map((p) => novas.find((n) => n.id === p.id) ?? p);
    return umOuVarios(novas, objeto);
  }
  if (metodo === "DELETE") {
    banco.site_pages = banco.site_pages.filter((p) => !alvos.includes(p));
    return umOuVarios(alvos, objeto);
  }
  return [500, { message: `falso: inesperado ${metodo} ${pathname}` }];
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
      resultado = responder(req.method ?? "", url, corpo, objeto);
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
let status: (req: Request) => Promise<Response>;
let listar: (req: Request) => Promise<Response>;
let criar: (req: Request) => Promise<Response>;
let abrir: (req: Request, c: Contexto) => Promise<Response>;
let salvar: (req: Request, c: Contexto) => Promise<Response>;
let apagar: (req: Request, c: Contexto) => Promise<Response>;

before(async () => {
  await new Promise<void>((pronto) => supabase.listen(0, "127.0.0.1", pronto));
  const { port } = supabase.address() as AddressInfo;
  process.env.SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
  process.env.SUPABASE_ANON_KEY = "chave-anon-falsa";
  process.env.HUBFLOW_USE_SUPABASE = "1";
  (globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage = AsyncLocalStorage;
  ({ GET: listar } = await import("./route"));
  ({ POST: criar } = await import("./paginas/route"));
  ({ GET: abrir, PATCH: salvar, DELETE: apagar } = await import("./paginas/[id]/route"));
  ({ GET: status } = await import("./status/route"));
});
after(() => {
  supabase.close();
});
beforeEach(() => {
  chamadas.length = 0;
  banco = bancoInicial();
  papel = "owner";
  emUso = [];
  falhar = false;
  planoFora = false;
});

function pedir(metodo: string, corpo?: unknown, loja = LOJA): Request {
  return new Request("http://girumo.test/api/site", {
    method: metodo,
    headers: { authorization: "Bearer token-falso", "x-tenant-id": loja, "content-type": "application/json" },
    body: corpo === undefined ? undefined : typeof corpo === "string" ? corpo : JSON.stringify(corpo),
  });
}
const ctx = (id = PAGINA): Contexto => ({ params: Promise.resolve({ id }) });

const GETLista = (loja?: string) => listar(pedir("GET", undefined, loja));
const POSTPagina = (corpo: unknown = { modelo: "grupo-vip" }, loja?: string) => criar(pedir("POST", corpo, loja));
const GETPagina = (id = PAGINA, loja?: string) => abrir(pedir("GET", undefined, loja), ctx(id));
const PATCHPagina = (corpo: unknown, id = PAGINA, loja?: string) => salvar(pedir("PATCH", corpo, loja), ctx(id));
const DELETEPagina = (id = PAGINA, loja?: string) => apagar(pedir("DELETE", undefined, loja), ctx(id));

const bom = (extra: Linha = {}) => ({ rev: 3, rascunho: { titulo: "Novo título" }, escondidas: [], ...extra });
const todas = (loja?: string) => [GETLista(loja), POSTPagina(undefined, loja), GETPagina(PAGINA, loja), PATCHPagina(bom(), PAGINA, loja), DELETEPagina(PAGINA, loja)];
const escritas = () => chamadas.filter((c) => c.url.pathname.startsWith("/rest/v1/") && c.metodo !== "GET");
const erroDe = async (r: Response) => (await r.json()) as ErroDoSite;
const daPagina = (id = PAGINA) => banco.site_pages.find((p) => p.id === id) as Linha;

/** Toda consulta às tabelas da loja levou a loja da sessão: o service role passa por cima do RLS. */
function soDaLoja(loja = LOJA): void {
  for (const c of chamadas) {
    const tabela = c.url.pathname.replace(/^\/rest\/v1\//, "");
    if (!(tabela in banco)) continue;
    if (c.metodo === "POST") {
      const linha = (Array.isArray(c.corpo) ? c.corpo[0] : c.corpo) as Linha;
      assert.equal(linha.tenant_id, loja, `${c.metodo} ${tabela}`);
    } else {
      assert.equal(c.url.searchParams.get("tenant_id"), `eq.${loja}`, `${c.metodo} ${tabela}${c.url.search}`);
    }
  }
}

// ---- liberação e papel ----

test("site desligado: 404 em todas as rotas, sem tocar nas páginas", async () => {
  banco.tenant_settings = [{ tenant_id: LOJA, site_enabled: false }];
  for (const r of await Promise.all(todas())) {
    assert.equal(r.status, 404);
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.deepEqual(await r.json(), { error: "Não encontrado." });
  }
  assert.equal(chamadas.filter((c) => /site_pages|site_settings|campaign|chat/.test(c.url.pathname)).length, 0);
  assert.deepEqual(escritas(), []);
});

test("loja sem linha em tenant_settings: 404", async () => {
  banco.tenant_settings = [];
  assert.equal((await GETLista()).status, 404);
});

test("vendedora: 403 do mapa em toda rota", async () => {
  papel = "seller";
  for (const r of await Promise.all(todas())) {
    assert.equal(r.status, 403);
    assert.equal(await r.text(), MENSAGEM_BLOQUEIO);
  }
  assert.equal(chamadas.filter((c) => c.url.pathname === "/rest/v1/site_pages").length, 0);
  assert.deepEqual(escritas(), []);
});

test("página de outra loja, inexistente ou id torto: 404 em GET, PATCH e DELETE, nada muda", async () => {
  const antes = structuredClone(banco.site_pages);
  for (const id of [PAGINA_DA_OUTRA, randomUUID(), "1"]) {
    for (const r of [await GETPagina(id), await PATCHPagina(bom(), id), await DELETEPagina(id)]) {
      assert.equal(r.status, 404, id);
      assert.deepEqual(await r.json(), { error: "Não encontrado." });
    }
  }
  assert.deepEqual(banco.site_pages, antes);
  soDaLoja();
});

// ---- lista e editor ----

test("GET /api/site: modelos do registro e só as páginas da loja", async () => {
  const r = await GETLista();
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  const corpo = (await r.json()) as RespostaDoSite;
  assert.deepEqual(corpo.modelos, [{ id: "grupo-vip", nome: "Modelo de teste", descricao: "Só nos testes", funil: "vip" }]);
  assert.equal(corpo.marca.nome, "Loja Exemplo");
  assert.deepEqual(corpo.paginas, [
    { id: PAGINA, caminho: "/inicio", nome: "Página", modelo: "grupo-vip", situacao: "rascunho", atualizadaEm: AGORA },
  ]);
  soDaLoja();
});

test("GET /api/site: a página que saiu da busca vem marcada", async () => {
  daPagina().seo = { indexar: false };
  const corpo = (await (await GETLista()).json()) as RespostaDoSite;
  assert.equal(corpo.paginas[0].foraDoGoogle, true);
});

test("GET /api/site: falha depois da liberação é 500 com ligado, sem vazar o banco", async () => {
  falhar = true;
  const r = await GETLista();
  assert.equal(r.status, 500);
  const corpo = await erroDe(r);
  assert.equal(corpo.ligado, true);
  assert.ok(!corpo.error.includes("segredo"));
});

test("GET página: rascunho cru, marca, endereço e as listas da loja", async () => {
  daPagina().draft = { titulo: 42, lixo: true };
  const r = await GETPagina();
  assert.equal(r.status, 200);
  const corpo = (await r.json()) as RespostaDoEditor;
  assert.equal(corpo.pagina.id, PAGINA);
  assert.equal(corpo.pagina.rev, 3);
  assert.deepEqual(corpo.pagina.rascunho, { titulo: 42, lixo: true });
  assert.equal(corpo.marca.nome, "Loja Exemplo");
  assert.equal(corpo.endereco, "loja-exemplo");
  assert.deepEqual(corpo.campanhas, [{ id: VIP, nome: "VIP", slug: "vip" }]);
  assert.deepEqual(corpo.chats, [{ id: "chat-da-loja", nome: "Atendimento" }]);
  assert.deepEqual(corpo.paginas, [{ caminho: "/inicio", nome: "Página", modelo: daPagina().model, situacao: "rascunho" }]);
  assert.deepEqual(corpo.redirecionamentos, { "/antiga": "/inicio" });
  soDaLoja();
});

test("GET página: loja sem site_settings devolve endereço null e marca vazia", async () => {
  banco.site_settings = [];
  const corpo = (await (await GETPagina()).json()) as RespostaDoEditor;
  assert.equal(corpo.endereco, null);
  assert.equal(corpo.marca.nome, "");
});

// ---- criar ----

test("criar: rascunho de exemplo no primeiro caminho livre, com sufixo nas seguintes", async () => {
  const caminhos: unknown[] = [];
  const nomes: unknown[] = [];
  for (let i = 0; i < 3; i++) {
    const r = await POSTPagina();
    assert.equal(r.status, 201);
    const { id } = (await r.json()) as { id: string };
    caminhos.push(daPagina(id).path);
    nomes.push(daPagina(id).name);
    assert.deepEqual(daPagina(id).draft, modeloDeTeste.exemplo);
    assert.equal(daPagina(id).model_version, 1);
  }
  assert.deepEqual(caminhos, ["/grupo-vip", "/grupo-vip-2", "/grupo-vip-3"]);
  assert.deepEqual(nomes, ["Modelo de teste", "Modelo de teste 2", "Modelo de teste 3"]);
  soDaLoja();
});

test("criar: caminho tomado na corrida passa para o próximo", async () => {
  emUso = ["/grupo-vip"];
  const r = await POSTPagina();
  assert.equal(r.status, 201);
  assert.equal(daPagina(((await r.json()) as { id: string }).id).path, "/grupo-vip-2");
});

test("criar: modelo desconhecido ou corpo torto é 400, sem escrita", async () => {
  for (const corpo of [{ modelo: "loja" }, { modelo: "toString" }, {}, { modelo: "grupo-vip", nome: "x" }, "não é json"]) {
    const r = await POSTPagina(corpo);
    assert.equal(r.status, 400, JSON.stringify(corpo));
  }
  assert.deepEqual(escritas(), []);
});

test("criar: com 500 páginas é 409, sem escrita", async () => {
  banco.site_pages = Array.from({ length: 500 }, (_, i) => pagina(LOJA, randomUUID(), `/p-${i}`));
  const r = await POSTPagina();
  assert.equal(r.status, 409);
  assert.equal(typeof (await erroDe(r)).error, "string");
  assert.deepEqual(escritas(), []);
});

test("criar: 429 acima de 20 por minuto por loja", async () => {
  const status: number[] = [];
  for (let i = 0; i < 21; i++) status.push((await POSTPagina({}, RAJADA_CRIAR)).status);
  assert.deepEqual(status, [...Array<number>(20).fill(400), 429]);
});

// ---- salvar ----

test("salvar: grava rascunho conferido, escondidas do modelo e a versão; rev sobe", async () => {
  daPagina().model_version = 0;
  const r = await PATCHPagina(bom({ rascunho: { titulo: "Uma\nlinha", lixo: 1 }, escondidas: ["beneficios", "chamada", "nada"] }));
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { rev: 4 });
  assert.deepEqual(daPagina().draft, { titulo: "Uma linha" });
  assert.deepEqual(daPagina().hidden, ["beneficios"]);
  assert.equal(daPagina().model_version, 1);
  assert.equal(daPagina().rev, 4);
  soDaLoja();
});

test("salvar: rev antigo é 409 sem gravar", async () => {
  const antes = structuredClone(banco.site_pages);
  const r = await PATCHPagina(bom({ rev: 2 }));
  assert.equal(r.status, 409);
  assert.deepEqual(await r.json(), { error: "Outra pessoa salvou antes.", motivo: "rev" });
  assert.deepEqual(banco.site_pages, antes);
});

test("salvar: conteúdo inválido é 400 com o campo", async () => {
  for (const [rascunho, campo] of [
    [{ titulo: "a".repeat(81) }, "titulo"],
    [{ beneficios: [{ texto: "ok" }, { texto: 3 }] }, "beneficios.1.texto"],
    ["texto solto", "rascunho"],
  ] as const) {
    const r = await PATCHPagina(bom({ rascunho }));
    assert.equal(r.status, 400, campo);
    assert.equal((await erroDe(r)).campo, campo);
  }
  assert.deepEqual(escritas(), []);
});

test("salvar: envelope torto é 400", async () => {
  for (const corpo of [bom({ rev: 0 }), bom({ rev: 1.5 }), bom({ extra: 1 }), bom({ escondidas: Array(41).fill("a") }), "{"]) {
    assert.equal((await PATCHPagina(corpo)).status, 400, JSON.stringify(corpo));
  }
  assert.deepEqual(escritas(), []);
});

test("salvar: corpo acima de 200 KB é 413 sem gravar", async () => {
  const inteiro = registro["grupo-vip"];
  registro["grupo-vip"] = { modelo: { ...modeloDeTeste, partes: modeloDeTeste.partes.map((p) => ({ ...p, campos: p.campos.filter((c) => c.tipo !== "rico") })) } };
  const r = await PATCHPagina(bom({ rascunho: { titulo: "é".repeat(110_000) } }));
  registro["grupo-vip"] = inteiro;
  assert.equal(r.status, 413);
  assert.deepEqual(escritas(), []);
});

test("salvar: página de modelo que saiu do registro é 409", async () => {
  daPagina().model = "quiz";
  const r = await PATCHPagina(bom());
  assert.equal(r.status, 409);
  assert.equal((await erroDe(r)).motivo, undefined);
  assert.deepEqual(escritas(), []);
});

test("salvar: 429 acima de 120 por minuto por loja", async () => {
  const status = new Set<number>();
  for (let i = 0; i < 120; i++) status.add((await PATCHPagina("{", PAGINA, RAJADA_SALVAR)).status);
  assert.deepEqual([...status], [400]);
  assert.equal((await PATCHPagina("{", PAGINA, RAJADA_SALVAR)).status, 429);
});

// ---- fotos ----

test("salvar: foto de outra loja é recusada com o campo, também dentro de lista", async () => {
  for (const [rascunho, campo] of [
    [{ foto_capa: { midia: ALHEIA, alt: "x" } }, "foto_capa"],
    [{ galeria: [{ foto: { midia: MINHA, alt: "x" } }, { foto: { midia: ALHEIA, alt: "x" } }] }, "galeria.1.foto"],
  ] as const) {
    const r = await PATCHPagina(bom({ rascunho }));
    assert.equal(r.status, 400, campo);
    assert.deepEqual(await r.json(), { error: "Essa foto não é desta loja. Envie de novo.", campo });
  }
  assert.deepEqual(escritas(), []);
  soDaLoja();
});

test("salvar: foto da própria loja entra", async () => {
  const r = await PATCHPagina(bom({ rascunho: { foto_capa: { midia: MINHA, alt: "Fachada" } } }));
  assert.equal(r.status, 200);
  assert.deepEqual(daPagina().draft, { foto_capa: { midia: MINHA, alt: "Fachada" } });
  soDaLoja();
});

test("salvar: foto já gravada e depois apagada da biblioteca não trava o resto, e a página desenha", async () => {
  daPagina().draft = { galeria: [{ foto: { midia: APAGADA, alt: "Peça" } }] };
  const rascunho = { titulo: "Outro título", foto_capa: { midia: APAGADA, alt: "Peça" }, galeria: [] };
  const r = await PATCHPagina(bom({ rascunho }));
  assert.equal(r.status, 200);
  assert.equal(chamadas.filter((c) => c.url.pathname === "/rest/v1/uploads").length, 0);
  const contexto = montarContexto({
    modelo: modeloDeTeste, modo: "publica", conteudo: daPagina().draft, marca: lerMarca({ nome: "Loja Exemplo" }),
    lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas: [],
  });
  const html = renderPagina(
    { modelo: modeloDeTeste, contexto, busca: { titulo: "Loja Exemplo", descricao: "", imagem: null, indexar: false, canonica: null }, medidor: null, rastreio: { pixel: null, ga4: null } },
    { modo: "publica", nonce: "bm9uY2UtZG8tdGVzdGUtMTIz" },
  );
  assert.match(html, /Outro título/);
});

// ---- excluir ----

test("excluir: rascunho é 204; publicada é 409 e fica", async () => {
  const r = await DELETEPagina();
  assert.equal(r.status, 204);
  assert.equal(daPagina(), undefined);
  soDaLoja();

  banco = bancoInicial();
  daPagina().published_version = 1;
  const publicada = await DELETEPagina();
  assert.equal(publicada.status, 409);
  assert.deepEqual(await publicada.json(), { error: "Só dá para excluir página que nunca foi publicada." });
  assert.ok(daPagina());
});

test("criar artigo: o rascunho nasce em /blog/novo-artigo, -2 nos seguintes; o blog nasce em /blog", async () => {
  registro.artigo = { modelo: modeloArtigo };
  registro.blog = { modelo: modeloBlog };
  for (const modelo of ["artigo", "artigo", "blog"]) assert.equal((await POSTPagina({ modelo })).status, 201);
  assert.deepEqual(banco.site_pages.filter((p) => p.model === "artigo" || p.model === "blog").map((p) => p.path), [
    "/blog/novo-artigo", "/blog/novo-artigo-2", "/blog",
  ]);
  delete registro.artigo;
  delete registro.blog;
});

test("GET de um artigo traz o blog no ar e os artigos desta loja; as outras páginas não", async () => {
  registro.artigo = { modelo: modeloArtigo };
  registro.blog = { modelo: modeloBlog };
  const noAr = (conteudo: Linha) => ({ status: "no_ar", published: { conteudo, escondidas: [], versaoDoModelo: 1 } });
  banco.site_pages.push(
    pagina(LOJA, VIP, "/blog", { model: "blog", ...noAr({ titulo: "Blog da loja" }) }),
    pagina(OUTRA, randomUUID(), "/blog/alheio", { model: "artigo", ...noAr({ titulo: "Alheio" }) }),
    pagina(LOJA, DA_OUTRA, "/blog/um", { model: "artigo", published_at: AGORA, ...noAr({ titulo: "Artigo um" }) }),
  );
  // O GET lê o blog pelo cache do Next, que só existe dentro de uma request: aqui, um cache que nunca acha.
  const { workAsyncStorage } = await import("next/dist/server/app-render/work-async-storage.external");
  const semCache = { generateSimpleCacheKey: async (k: string) => k, generateCacheKey: async (k: string) => k, get: async () => null, set: async () => {} };
  const escopo = { route: "/api/site", incrementalCache: semCache } as unknown as WorkStore;
  const corpo = (await (await workAsyncStorage.run(escopo, () => GETPagina(DA_OUTRA))).json()) as RespostaDoEditor;
  assert.equal(corpo.blog?.moldura?.conteudo.titulo, "Blog da loja");
  assert.deepEqual(corpo.blog?.artigos.map((a) => a.caminho), ["/blog/um"]);
  soDaLoja();
  assert.equal(((await (await GETPagina()).json()) as RespostaDoEditor).blog, undefined);
  delete registro.artigo;
  delete registro.blog;
});

test("PATCH: um artigo grande (300 blocos, 100 mil letras acentuadas em parte) cabe no corpo aceito", async () => {
  registro.artigo = { modelo: modeloArtigo };
  banco.site_pages.push(pagina(LOJA, VIP, "/blog/grande", { model: "artigo", draft: {} }));
  const frase = "Coleção de verão com peças leves. ".repeat(10).slice(0, 334);
  const corpo = Array.from({ length: 300 }, () => ({ tipo: "paragrafo", texto: frase }));
  assert.ok(corpo.length * frase.length >= 100_000);
  const r = await PATCHPagina({ rev: 3, rascunho: { titulo: "Grande", corpo }, escondidas: [] }, VIP);
  assert.equal(r.status, 200);
  delete registro.artigo;
});

// ---- brinde recusado (F3) ----

function comPaginaDaLoja(gift: unknown, lidoHaMin = 0): void {
  registro.loja = { modelo: { ...modeloDeTeste, mostraBrinde: true } };
  banco.site_pages = banco.site_pages.map((p) => (p.id === PAGINA ? { ...p, model: "loja" } : p));
  const linha = (tenant_id: string, g: unknown, lido: number) =>
    ({ tenant_id, alias: "loja-exemplo", gift: g, gift_read_at: new Date(Date.now() - lido * 60_000).toISOString() });
  banco.store_product_sync = [
    linha(OUTRA, { recusados: [{ motivo: "prazo", campos: [] }], conta: "loja-exemplo" }, 0),
    linha(LOJA, gift, lidoHaMin),
  ];
}
const RECUSADO = { recusados: [{ motivo: "desativado", campos: ["active:false", "min_amount:numero"] }], conta: "loja-exemplo" };

test("GET página: do brinde recusado só sai o motivo", async () => {
  comPaginaDaLoja(RECUSADO);
  const r = await GETPagina();
  assert.equal(r.status, 200);
  const texto = await r.text();
  assert.equal(JSON.parse(texto).brindeRecusado, "desativado");
  assert.equal("brinde" in JSON.parse(texto), false);
  assert.doesNotMatch(texto, /campos|active:false|min_amount|recusados/);
  soDaLoja();
});

test("GET página: sem recusa, leitura velha ou modelo sem brinde não levam o motivo", async () => {
  for (const [gift, lidoHa] of [[null, 0], [RECUSADO, 61]] as const) {
    comPaginaDaLoja(gift, lidoHa);
    assert.equal("brindeRecusado" in (await (await GETPagina()).json()), false);
  }
  comPaginaDaLoja(RECUSADO);
  banco.site_pages = banco.site_pages.map((p) => (p.id === PAGINA ? { ...p, model: "grupo-vip" } : p));
  assert.equal("brindeRecusado" in (await (await GETPagina()).json()), false);
});

// ---- trava do site completo (planos P, M e G) ----

const noPlano = (lista: string[] | null) => {
  banco.tenant_settings = banco.tenant_settings.map((l) => ({ ...l, plan_features: lista }));
};
const COM_SITE = ["journey", "full_site"];
/** O modelo de teste outra vez, agora com nome de modelo que só o M tem. */
const comQuiz = async (f: () => Promise<void>) => {
  registro.quiz = { modelo: { ...modeloDeTeste, id: "quiz" } };
  try {
    await f();
  } finally {
    delete registro.quiz;
  }
};

test("plano: a galeria de quem tem o site (ou é de antes) não muda nada; no P o grupo vem primeiro e o resto vem travado", () =>
  comQuiz(async () => {
    // O grupo por último no registro, para a ordem aparecer (e sem a sobra dos testes do brinde).
    delete registro.loja;
    const grupo = registro["grupo-vip"];
    delete registro["grupo-vip"];
    registro["grupo-vip"] = grupo;
    const antes = await (await GETLista()).text();
    noPlano(COM_SITE);
    assert.equal(await (await GETLista()).text(), antes);
    assert.doesNotMatch(antes, /foraDoPlano/);
    noPlano([]);
    const { modelos } = (await (await GETLista()).json()) as RespostaDoSite;
    assert.deepEqual(modelos.map((m) => [m.foraDoPlano, Object.keys(m).includes("foraDoPlano")]), [[undefined, false], ["m", true]]);
    assert.equal(modelos.length, 2);
    planoFora = true;
    const falha = await GETLista();
    assert.equal(falha.status, 500);
    assert.deepEqual(await falha.json(), { error: "Não deu pra carregar as páginas.", ligado: true });
  }));

test("plano: criar página de modelo travado é 403, sem criar nada; o grupo nasce igual", () =>
  comQuiz(async () => {
    noPlano([]);
    const r = await POSTPagina({ modelo: "quiz" });
    assert.equal(r.status, 403);
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.deepEqual(await r.json(), { code: "fora_do_plano", size: "m", error: "Site completo vem no plano M." });
    assert.deepEqual(escritas(), []);
    assert.equal((await POSTPagina({ modelo: "nao-existe" })).status, 400);
    assert.equal((await POSTPagina({ modelo: "grupo-vip" })).status, 201);
    for (const lista of [null, COM_SITE]) {
      noPlano(lista);
      assert.equal((await POSTPagina({ modelo: "quiz" })).status, 201, String(lista));
    }
    planoFora = true;
    const antes = escritas().length;
    assert.equal((await POSTPagina({ modelo: "quiz" })).status, 500);
    assert.equal(escritas().length, antes);
  }));

test("plano: o editor diz que a página travada vem no M; a do grupo e a de quem tem o site não mudam", () =>
  comQuiz(async () => {
    const antes = await (await GETPagina()).text();
    noPlano([]);
    assert.equal(await (await GETPagina()).text(), antes);
    daPagina().model = "quiz";
    assert.equal(((await (await GETPagina()).json()) as RespostaDoEditor).foraDoPlano, "m");
    assert.equal((await PATCHPagina(bom())).status, 200);
    for (const lista of [null, COM_SITE]) {
      noPlano(lista);
      assert.equal("foraDoPlano" in ((await (await GETPagina()).json()) as object), false, String(lista));
    }
    planoFora = true;
    assert.equal((await GETPagina()).status, 500);
  }));

const GETStatus = () => status(pedir("GET"));
const leiturasDePaginas = () => chamadas.filter((c) => c.url.pathname === "/rest/v1/site_pages").length;

test("status: com o site no plano (ou loja de antes) é a chave, sem ler páginas", async () => {
  for (const lista of [null, COM_SITE]) {
    noPlano(lista);
    assert.deepEqual(await (await GETStatus()).json(), { enabled: true }, String(lista));
  }
  assert.equal(leiturasDePaginas(), 0);
});

test("status no P: só com página de outro modelo que já foi ao ar", async () => {
  noPlano([]);
  const ligado = async () => ((await (await GETStatus()).json()) as { enabled: boolean }).enabled;
  daPagina().status = "no_ar";
  assert.equal(await ligado(), false);
  daPagina().model = "quiz";
  daPagina().status = "rascunho";
  assert.equal(await ligado(), false);
  for (const situacao of ["no_ar", "pausada"]) {
    daPagina().status = situacao;
    assert.equal(await ligado(), true, situacao);
  }
  banco.tenant_settings = banco.tenant_settings.map((l) => ({ ...l, site_enabled: false }));
  assert.equal(await ligado(), false);
});

test("status: sem ler a lista do plano, 500", async () => {
  planoFora = true;
  assert.equal((await GETStatus()).status, 500);
});
