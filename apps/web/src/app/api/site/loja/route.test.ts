import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import { MENSAGEM_BLOQUEIO } from "@/lib/auth/modulos";
import { formDaLoja, type FormDaLoja } from "@/lib/modelos/dados-da-loja";
import { lerMarca } from "@/lib/modelos/marca";
import type { ErroDoSite, RespostaDaLoja, RespostaDoPutDaLoja } from "@/lib/modelos/painel-api";

/** `/api/site/loja` contra um PostgREST de mentira (molde: api/site/route.test.ts). Dados fictícios. */

type Linha = Record<string, unknown>;
type Chamada = { metodo: string; url: URL; corpo: unknown };
type Resultado = [status: number, corpo: unknown];

const LOJA = "0d6f3c1e-5b2a-4c8e-9f10-2a3b4c5d6e7f";
const OUTRA = "7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
/** Balde de rate limit só dela: sem Upstash ele é em memória e dura o processo. */
const RAJADA = "f0e1d2c3-b4a5-4968-8776-95a4b3c2d1e0";
const AGORA = "2026-12-24T12:00:00.000Z";

/** O id como o upload devolve: o caminho no Storage em base64url. */
const midia = (loja: string, n: number) =>
  Buffer.from(`${loja}/media/00000000-0000-4000-8000-00000000000${n}.png`).toString("base64url");
const caminhoDaMidia = (loja: string, n: number) => `uploads/${loja}/media/00000000-0000-4000-8000-00000000000${n}.png`;

const chamadas: Chamada[] = [];
let banco: Record<string, Linha[]> = {};
let papel = "owner";

const marcaGravada = {
  nome: "Loja Exemplo", logo: null, cnpj: "00000000000191", endereco: "Rua Exemplo, 1",
  cores: { principal: "#AA0000", destaque: "", fundo: "", texto: "" }, whatsapp: "5511900000001", instagram: null, politicas: [],
};

function bancoInicial(): Record<string, Linha[]> {
  return {
    tenant_settings: [LOJA, OUTRA, RAJADA].map((t) => ({ tenant_id: t, site_enabled: true })),
    site_settings: [
      { tenant_id: LOJA, slug: "loja-exemplo", brand: marcaGravada, menu: [], tracking: { pixel: "123456789" }, updated_at: AGORA },
      { tenant_id: OUTRA, slug: "outra-loja", brand: { nome: "Outra" }, menu: [], tracking: {}, updated_at: AGORA },
    ],
    organizations: [
      { id: LOJA, name: "Loja Exemplo", niche: null },
      { id: OUTRA, name: "Ateliê Fictício", niche: null },
    ],
    bio_pages: [],
    site_pages: [],
    uploads: [
      { tenant_id: LOJA, bucket: "uploads", kind: "lp-logo", path: caminhoDaMidia(LOJA, 1) },
      { tenant_id: OUTRA, bucket: "uploads", kind: "lp-logo", path: caminhoDaMidia(OUTRA, 2) },
    ],
  };
}

function paginaDaBio(tenantId: string, logo: string): Linha {
  return {
    id: "bio-1", tenant_id: tenantId, slug: "bio-exemplo", publicada: false, bloqueada_em: null, versao: 1, updated_at: AGORA,
    documento: {
      perfil: { nome: "Loja da Bio", instagram: "loja.exemplo", logoClara: null, logoEscura: { id: logo, foco: null } },
      confere: { cnpj: "" },
      rastreio: { metaPixelId: "", ga4Id: "G-ABCD1234" },
      links: [],
    },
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
    } else {
      throw new Error(`falso: filtro ${coluna}=${filtro}`);
    }
  }
  return true;
}

function umOuVarios(linhas: Linha[], objeto: boolean): Resultado {
  if (!objeto) return [200, linhas];
  if (linhas.length === 1) return [200, linhas[0]];
  return [406, { code: "PGRST116", details: `The result contains ${linhas.length} rows`, hint: null, message: "no rows" }];
}

const repetido = (nome: string): Resultado => [409, { code: "23505", message: `duplicate key value violates unique constraint "${nome}"` }];

function responder(metodo: string, url: URL, corpo: unknown, objeto: boolean): Resultado {
  const { pathname } = url;
  if (pathname === "/auth/v1/user") return [200, { id: "usuario-1", email: "dono@loja.test" }];
  if (pathname === "/rest/v1/memberships") {
    const pedida = url.searchParams.get("tenant_id");
    const achada = pedida === null ? LOJA : [LOJA, OUTRA, RAJADA].find((t) => pedida === `eq.${t}`);
    return [200, achada ? [{ tenant_id: achada, role: papel, modules: [] }] : []];
  }
  const tabela = pathname.replace(/^\/rest\/v1\//, "");
  if (!(tabela in banco)) return [500, { message: `falso: inesperado ${metodo} ${pathname}` }];
  if (metodo === "GET") return umOuVarios(banco[tabela].filter((l) => passa(l, url)), objeto);
  if (tabela !== "site_settings") return [500, { message: `falso: escrita em ${tabela}` }];
  if (metodo === "POST") {
    const nova = { brand: {}, menu: [], tracking: {}, updated_at: "2026-12-24T12:00:01.000Z", ...((Array.isArray(corpo) ? corpo[0] : corpo) as Linha) } as Linha;
    if (banco.site_settings.some((l) => l.slug === nova.slug)) return repetido("site_settings_slug_key");
    if (banco.site_settings.some((l) => l.tenant_id === nova.tenant_id)) return repetido("site_settings_pkey");
    banco.site_settings = [...banco.site_settings, nova];
    return [201, []];
  }
  if (metodo === "PATCH") {
    const alvos = banco.site_settings.filter((l) => passa(l, url));
    const novas = alvos.map((l) => ({ ...l, ...(corpo as Linha) }));
    banco.site_settings = banco.site_settings.map((l) => novas.find((n) => n.tenant_id === l.tenant_id) ?? l);
    return umOuVarios(novas, objeto);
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

let ler: (req: Request) => Promise<Response>;
let gravar: (req: Request) => Promise<Response>;

before(async () => {
  await new Promise<void>((pronto) => supabase.listen(0, "127.0.0.1", pronto));
  const { port } = supabase.address() as AddressInfo;
  process.env.SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
  process.env.SUPABASE_ANON_KEY = "chave-anon-falsa";
  process.env.HUBFLOW_USE_SUPABASE = "1";
  ({ GET: ler, PUT: gravar } = await import("./route"));
});
after(() => {
  supabase.close();
});
beforeEach(() => {
  chamadas.length = 0;
  banco = bancoInicial();
  papel = "owner";
});

function pedir(metodo: string, corpo?: unknown, loja = LOJA): Request {
  return new Request("http://girumo.test/api/site/loja", {
    method: metodo,
    headers: { authorization: "Bearer token-falso", "x-tenant-id": loja, "content-type": "application/json" },
    body: corpo === undefined ? undefined : typeof corpo === "string" ? corpo : JSON.stringify(corpo),
  });
}

const daLoja = (loja = LOJA) => banco.site_settings.find((l) => l.tenant_id === loja) as Linha;
const form = (extra: Partial<FormDaLoja> = {}): FormDaLoja => ({
  ...formDaLoja(lerMarca(marcaGravada), { pixel: "123456789", ga4: null }),
  ...extra,
});
const PUTLoja = (extra: Partial<FormDaLoja> = {}, atualizadoEm: string | null = AGORA, loja?: string) =>
  gravar(pedir("PUT", { atualizadoEm, form: form(extra) }, loja));
const escritas = () => chamadas.filter((c) => c.url.pathname.startsWith("/rest/v1/") && c.metodo !== "GET");

/** Toda consulta às tabelas levou a loja da sessão: o service role passa por cima do RLS. */
function soDaLoja(loja = LOJA): void {
  let vistas = 0;
  for (const c of chamadas) {
    const tabela = c.url.pathname.replace(/^\/rest\/v1\//, "");
    if (!(tabela in banco)) continue;
    vistas++;
    if (c.metodo === "POST") {
      const linha = (Array.isArray(c.corpo) ? c.corpo[0] : c.corpo) as Linha;
      assert.equal(linha.tenant_id, loja, `${c.metodo} ${tabela}`);
    } else {
      const coluna = tabela === "organizations" ? "id" : "tenant_id";
      assert.equal(c.url.searchParams.get(coluna), `eq.${loja}`, `${c.metodo} ${tabela}${c.url.search}`);
    }
  }
  assert.ok(vistas > 0);
}

test("site desligado: 404 em GET e PUT, sem tocar nos dados", async () => {
  banco.tenant_settings = [{ tenant_id: LOJA, site_enabled: false }];
  for (const r of [await ler(pedir("GET")), await PUTLoja()]) {
    assert.equal(r.status, 404);
    assert.equal(r.headers.get("cache-control"), "no-store");
  }
  assert.equal(chamadas.filter((c) => /site_settings|bio_pages|organizations|uploads/.test(c.url.pathname)).length, 0);
});

test("vendedora: 403 do mapa em GET e PUT", async () => {
  papel = "seller";
  for (const r of [await ler(pedir("GET")), await PUTLoja()]) {
    assert.equal(r.status, 403);
    assert.equal(await r.text(), MENSAGEM_BLOQUEIO);
  }
  assert.deepEqual(escritas(), []);
});

test("GET: cada loja só vê o que é dela, e não grava nada", async () => {
  for (const [loja, nome] of [[LOJA, "Loja Exemplo"], [OUTRA, "Outra"]]) {
    chamadas.length = 0;
    const r = await ler(pedir("GET", undefined, loja));
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("cache-control"), "no-store");
    const corpo = (await r.json()) as RespostaDaLoja;
    assert.equal(corpo.marca.nome, nome);
    assert.equal(corpo.atualizadoEm, AGORA);
    soDaLoja(loja);
    assert.deepEqual(escritas(), []);
  }
});

test("GET: loja sem linha sugere do link da bio, e o logo só se for mídia dela", async () => {
  banco.site_settings = [];
  banco.bio_pages = [paginaDaBio(LOJA, midia(LOJA, 1))];
  const corpo = (await (await ler(pedir("GET"))).json()) as RespostaDaLoja;
  assert.equal(corpo.atualizadoEm, null);
  assert.deepEqual(corpo.rastreio, { pixel: null, ga4: null });
  assert.deepEqual(corpo.sugestoes, { nome: "Loja da Bio", logo: midia(LOJA, 1), instagram: "loja.exemplo", ga4: "G-ABCD1234" });

  banco.bio_pages = [paginaDaBio(LOJA, midia(OUTRA, 2))];
  const alheio = (await (await ler(pedir("GET"))).json()) as RespostaDaLoja;
  assert.equal(alheio.sugestoes.logo, undefined);
  soDaLoja();
});

test("PUT: campo inválido fica como está e é listado; o resto salva", async () => {
  const r = await PUTLoja({ cnpj: "11.111.111/1111-11", nome: "Loja Nova", logo: midia(LOJA, 1), ga4: "g-abcd1234" });
  assert.equal(r.status, 200);
  const corpo = (await r.json()) as RespostaDoPutDaLoja;
  assert.deepEqual(corpo.naoSalvos, ["cnpj"]);
  assert.equal(corpo.marca.cnpj, "00000000000191");
  assert.equal(corpo.marca.nome, "Loja Nova");
  assert.equal(corpo.marca.logo, midia(LOJA, 1));
  assert.deepEqual(corpo.rastreio, { pixel: "123456789", ga4: "G-ABCD1234" });
  assert.equal(corpo.atualizadoEm, daLoja().updated_at);
  assert.notEqual(corpo.atualizadoEm, AGORA);
  assert.equal((daLoja().brand as Linha).cnpj, "00000000000191");
  assert.equal(daLoja().slug, "loja-exemplo");
  assert.equal((daLoja(OUTRA).brand as Linha).nome, "Outra");
  soDaLoja();
});

test("PUT: versão velha é 409 sem gravar", async () => {
  for (const lida of ["2026-12-01T00:00:00.000Z", null]) {
    const r = await PUTLoja({ nome: "Loja Nova" }, lida);
    assert.equal(r.status, 409);
    assert.deepEqual(await r.json(), { error: "Outra pessoa salvou antes.", motivo: "rev" });
  }
  assert.deepEqual(escritas(), []);
});

test("PUT: logo de outra loja ou sem upload é recusado", async () => {
  for (const logo of [midia(OUTRA, 2), midia(LOJA, 9)]) {
    const r = await PUTLoja({ logo });
    assert.equal(r.status, 400);
    assert.equal(((await r.json()) as ErroDoSite).campo, "logo");
  }
  assert.deepEqual(escritas(), []);
});

for (const campo of ["logoClaro", "icone"] as const) {
  test(`PUT: ${campo} segue a mesma conferência do logo`, async () => {
    for (const id of [midia(OUTRA, 2), midia(LOJA, 9)]) {
      const r = await PUTLoja({ [campo]: id });
      assert.equal(r.status, 400);
      assert.equal(((await r.json()) as ErroDoSite).campo, campo);
    }
    assert.deepEqual(escritas(), []);
    const r = await PUTLoja({ [campo]: midia(LOJA, 1) });
    assert.equal(r.status, 200);
    assert.equal((daLoja().brand as Linha)[campo], midia(LOJA, 1));
  });

  test(`PUT: formulário de antes, sem o campo ${campo}, não apaga o gravado; vazio remove`, async () => {
    banco.site_settings[0].brand = { ...marcaGravada, [campo]: midia(LOJA, 1) };
    const antigo = form();
    assert.equal(antigo[campo], null);
    delete antigo[campo];
    const r = await gravar(pedir("PUT", { atualizadoEm: AGORA, form: antigo }));
    assert.equal(r.status, 200);
    assert.equal((daLoja().brand as Linha)[campo], midia(LOJA, 1));
    const lido = (await r.json()) as RespostaDoPutDaLoja;
    assert.equal((await PUTLoja({ [campo]: null }, lido.atualizadoEm)).status, 200);
    assert.equal((daLoja().brand as Linha)[campo], null);
  });
}

test("PUT: o primeiro salvar cria a linha com o endereço da loja e grava nela", async () => {
  banco.site_settings = [];
  const r = await PUTLoja({ nome: "Ateliê Exemplo & Cia" }, null);
  assert.equal(r.status, 200);
  // O endereço é o mesmo que o publicar criaria (`garantirEnderecoDaLoja`): sai do nome da organização.
  assert.equal(daLoja().slug, "loja-exemplo");
  assert.equal((daLoja().brand as { nome: string }).nome, "Ateliê Exemplo & Cia");
  assert.equal(((await r.json()) as RespostaDoPutDaLoja).atualizadoEm, daLoja().updated_at);
  soDaLoja();
});

test("PUT: duas pessoas no primeiro salvar, a segunda leva 409 e nada é perdido", async () => {
  banco.site_settings = [];
  assert.equal((await PUTLoja({ nome: "Primeira" }, null)).status, 200);
  assert.equal((await PUTLoja({ nome: "Segunda" }, null)).status, 409);
  assert.equal((daLoja().brand as { nome: string }).nome, "Primeira");
});

test("GET: diz os modelos que a loja usa, sem repetir", async () => {
  const pagina = (tenant_id: string, id: string, model: string) => ({ tenant_id, id, model });
  banco.site_pages = [pagina(LOJA, "1", "quiz"), pagina(LOJA, "2", "quiz"), pagina(OUTRA, "3", "grupo-vip")];
  const corpo = (await (await ler(pedir("GET"))).json()) as RespostaDaLoja;
  assert.deepEqual(corpo.modelos, ["quiz"]);
  soDaLoja();
});

test("GET: nunca sugere um e-mail como nome da loja", async () => {
  banco.site_settings = [];
  banco.organizations = [{ id: LOJA, name: "maria.teste@exemplo.test", niche: null }];
  const sugerido = async () => ((await (await ler(pedir("GET"))).json()) as RespostaDaLoja).sugestoes.nome;
  assert.equal(await sugerido(), "Maria teste");
  const bio = paginaDaBio(LOJA, midia(LOJA, 1));
  (bio.documento as { perfil: { nome: string } }).perfil.nome = "outra@exemplo.test";
  banco.bio_pages = [bio];
  assert.equal(await sugerido(), undefined);
});

test("PUT: linha criada e ainda intocada não vira conflito falso", async () => {
  banco.site_settings = [{ tenant_id: LOJA, slug: "loja-exemplo", brand: {}, menu: [], tracking: {}, updated_at: AGORA }];
  assert.equal((await PUTLoja({ nome: "Loja Nova" }, null)).status, 200);
  assert.equal((daLoja().brand as { nome: string }).nome, "Loja Nova");
  assert.equal(daLoja().slug, "loja-exemplo");
  soDaLoja();
});

test("PUT: campo grande demais fica como está e é listado", async () => {
  const r = await PUTLoja({ endereco: "a".repeat(601), nome: "Loja Nova" });
  assert.equal(r.status, 200);
  const corpo = (await r.json()) as RespostaDoPutDaLoja;
  assert.deepEqual(corpo.naoSalvos, ["endereco"]);
  assert.equal(corpo.marca.endereco, "Rua Exemplo, 1");
  assert.equal(corpo.marca.nome, "Loja Nova");
});

test("PUT: corpo torto é 400, grande é 413, sem escrita", async () => {
  for (const corpo of [
    "{", {}, { atualizadoEm: AGORA, form: form(), extra: 1 },
    { atualizadoEm: AGORA, form: { ...form(), politicas: Array(21).fill({ nome: "", url: "" }) } },
  ]) {
    assert.equal((await gravar(pedir("PUT", corpo))).status, 400, JSON.stringify(corpo));
  }
  assert.equal((await gravar(pedir("PUT", "é".repeat(40_000)))).status, 413);
  assert.deepEqual(escritas(), []);
});

test("PUT: 429 acima de 30 por minuto por loja", async () => {
  const status: number[] = [];
  for (let i = 0; i < 31; i++) status.push((await gravar(pedir("PUT", "{", RAJADA))).status);
  assert.deepEqual(status, [...Array<number>(30).fill(400), 429]);
});
