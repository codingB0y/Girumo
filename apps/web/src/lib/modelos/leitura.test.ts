import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { fonteDoSite } from "./leitura";

/** A fonte com as stores de verdade, contra um PostgREST de mentira. */

const chamadas: Chamada[] = [];
let tabelas: Record<string, Resposta> = {};
servirRastreio({ chamadas, papel: () => "owner", tabelas: () => tabelas });

const A = "11111111-1111-4111-8111-111111111111";
const C1 = "0b9a8c7d-6e5f-4a3b-9c2d-1e0f9a8b7c6d";
const DA_B = "0b9a8c7d-6e5f-4a3b-9c2d-1e0f9a8b7c6e";
const AJUSTES = { tenant_id: A, slug: "loja-a", brand: { nome: "Loja A" }, menu: [], tracking: { pixel: "12345" }, updated_at: "2026-12-24T12:00:00.000Z" };
const daLoja = () => {
  for (const c of chamadas) assert.equal(c.url.searchParams.get("tenant_id"), `eq.${A}`, `${c.url.pathname} sem o filtro da loja`);
};

beforeEach(() => {
  chamadas.length = 0;
  tabelas = {};
});

test("loja desligada não tem ajustes, mesmo com tudo preenchido; ligada, tem", async () => {
  tabelas = { "GET /rest/v1/tenant_settings": [{ site_enabled: false }], "GET /rest/v1/site_settings": [AJUSTES] };
  assert.equal(await fonteDoSite.ajustes(A), null);
  tabelas["GET /rest/v1/tenant_settings"] = [{ site_enabled: true }];
  assert.deepEqual(await fonteDoSite.ajustes(A), { endereco: "loja-a", marca: { nome: "Loja A" }, rastreio: { pixel: "12345", ga4: null } });
  daLoja();
});

test("o mapa: rascunho fica de fora, pausada e no ar entram, e os antigos vêm junto", async () => {
  const pagina = (path: string, status: string, updated_at: string) => ({ id: path, path, name: "x", model: "oferta", status, published_version: 1, published_at: null, rev: 1, created_at: "", updated_at });
  tabelas = {
    "GET /rest/v1/site_pages": [pagina("/vip", "no_ar", "2026-01-02T10:00:00+00:00"), pagina("/velha", "pausada", "2026-01-03T10:00:00+00:00"), pagina("/nova", "rascunho", "2026-01-09T10:00:00+00:00")],
    "GET /rest/v1/site_redirects": [{ from_path: "/Antigo.html", to_path: "/vip" }, { from_path: "/fica", to_path: "/produto/x", keep: true }],
  };
  assert.deepEqual(await fonteDoSite.mapa(A), { paginas: { "/vip": "no_ar", "/velha": "pausada" }, redirecionamentos: { "/Antigo.html": "/vip" }, mantidos: { "/fica": "/produto/x" }, modelos: { "/vip": "oferta", "/velha": "oferta" }, mudouEm: "2026-01-03T10:00:00+00:00" });
  daLoja();
});

test("campanha de outra loja, escrita à mão no conteúdo, não vira link", async () => {
  tabelas = {
    "GET /rest/v1/campaign_groups": [{ id: C1, tenant_id: A, name: "VIP", slug: "vip-a", group_ids: [], metadata: {} }],
    "GET /rest/v1/tracked_links": [{ slug: "vip-a", campaign_group_id: C1 }],
  };
  assert.deepEqual(await fonteDoSite.slugsDosGrupos(A, [C1, DA_B]), { [C1]: "vip-a" });
  daLoja();
});

test("medidor: só com a Jornada ligada e a chave criada", async () => {
  tabelas = { "GET /rest/v1/tenant_settings": [{ journey_enabled: false }], "GET /rest/v1/journey_sites": [{ site_key: "gs_0123456789abcdef" }] };
  assert.equal(await fonteDoSite.medidor(A), null);
  assert.equal(chamadas.some((c) => c.url.pathname.endsWith("journey_sites")), false);
  tabelas["GET /rest/v1/tenant_settings"] = [{ journey_enabled: true }];
  assert.deepEqual(await fonteDoSite.medidor(A), { chave: "gs_0123456789abcdef" });
  daLoja();

  // Loja que ainda não tem a linha: a primeira visita cria, já com o aviso ligado, e a página sai com a chave.
  let criada: Record<string, unknown> | null = null;
  tabelas["GET /rest/v1/journey_sites"] = () => ({ status: 200, corpo: criada ? [criada] : [] });
  tabelas["POST /rest/v1/journey_sites"] = (c: Chamada) => {
    criada = c.corpo as Record<string, unknown>;
    return { status: 201, corpo: null };
  };
  tabelas["GET /rest/v1/site_settings"] = [];
  const medidor = await fonteDoSite.medidor(A);
  assert.equal(medidor?.chave, criada!.site_key);
  assert.equal(criada!.tenant_id, A);
  assert.equal((criada!.consent as { modo: string }).modo, "aviso");
});

const publicado = (conteudo: Record<string, unknown>) => ({ conteudo, escondidas: [], versao_do_modelo: 1 });

test("o blog: só artigo no ar desta loja, em páginas, mais novo primeiro; a moldura é a página do blog", async () => {
  const artigo = (path: string, data: string) => ({
    path, titulo: path, texto: "r", data, categoria: null, autor: null, capa: null, versao_do_modelo: 1,
    published_at: "2026-10-03T00:00:00Z", seo: { minutos: 7 },
  });
  tabelas = {
    "GET /rest/v1/site_pages": (c: Chamada) => {
      if (c.url.searchParams.get("model") === "eq.blog") return { status: 200, corpo: [{ published: publicado({ selo: "Blog", fecho_destino2: { tipo: "grupo", campanha: C1 } }) }] };
      const de = Number(c.url.searchParams.get("offset") ?? 0);
      return { status: 200, corpo: de ? [artigo("/blog/novo", "02/10/2026")] : Array.from({ length: 1000 }, (_, i) => artigo(`/blog/a${i}`, "01/10/2026")) };
    },
    "GET /rest/v1/campaign_groups": [{ id: C1, tenant_id: A, name: "VIP", slug: "vip-a", group_ids: [], metadata: {} }],
    "GET /rest/v1/tracked_links": [{ slug: "vip-a", campaign_group_id: C1 }],
  };
  const blog = await fonteDoSite.blog(A);
  assert.equal(blog.artigos.length, 1001);
  assert.equal(blog.artigos[0].caminho, "/blog/novo");
  assert.deepEqual([blog.artigos[0].titulo, blog.artigos[0].minutos], ["/blog/novo", 7]);
  // A lista nunca traz o texto dos artigos: só os campos do resumo, por caminho do JSON.
  const daLista = chamadas.filter((c) => c.url.searchParams.get("model") === "eq.artigo");
  assert.equal(daLista.length, 2);
  for (const c of daLista) {
    const select = c.url.searchParams.get("select")!.split(",");
    assert.ok(select.includes("titulo:published->conteudo->titulo"), String(select));
    assert.ok(!select.includes("published") && !select.some((s) => /corpo|topicos|->conteudo$/.test(s)), String(select));
  }
  assert.equal(blog.moldura?.conteudo.selo, "Blog");
  daLoja();
  for (const c of chamadas.filter((x) => x.url.pathname.endsWith("site_pages"))) {
    // Rascunho e página pausada não saem daqui, e o rascunho nem é pedido.
    assert.equal(c.url.searchParams.get("status"), "eq.no_ar");
    assert.ok(!c.url.searchParams.get("select")?.includes("draft"));
  }
});

test("blog sem página no ar: sem moldura; a lista continua", async () => {
  tabelas = { "GET /rest/v1/site_pages": [] };
  assert.deepEqual(await fonteDoSite.blog(A), { artigos: [], moldura: null });
});
