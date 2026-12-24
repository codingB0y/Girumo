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
  const pagina = (path: string, status: string) => ({ id: path, path, name: "x", model: "oferta", status, published_version: 1, published_at: null, rev: 1, created_at: "", updated_at: "" });
  tabelas = {
    "GET /rest/v1/site_pages": [pagina("/vip", "no_ar"), pagina("/velha", "pausada"), pagina("/nova", "rascunho")],
    "GET /rest/v1/site_redirects": [{ from_path: "/Antigo.html", to_path: "/vip" }],
  };
  assert.deepEqual(await fonteDoSite.mapa(A), { paginas: { "/vip": "no_ar", "/velha": "pausada" }, redirecionamentos: { "/Antigo.html": "/vip" }, modelos: { "/vip": "oferta", "/velha": "oferta" } });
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
  tabelas["GET /rest/v1/journey_sites"] = [];
  assert.equal(await fonteDoSite.medidor(A), null);
  daLoja();
});
