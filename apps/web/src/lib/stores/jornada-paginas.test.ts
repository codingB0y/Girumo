import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import type { AjustesDaLoja, MapaDoSite } from "@/lib/modelos/leitura";
import type { LeiturasDaLista } from "@/lib/modelos/lista-da-frente";
import { modeloPronto } from "@/lib/modelos/registro";

import { listarPaginas, servidosPelaGirumo } from "./jornada-paginas";

/** De quem é cada endereço quando o site da loja está na frente. PostgREST de mentira; loja e caminhos inventados. */

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const RAIZ = "loja-exemplo.com.br";
const WWW = `www.${RAIZ}`;
const LINKS = "links.loja-exemplo.com.br";

type Linha = Record<string, unknown>;
let dominios: Linha[] = [];
let paginas: Linha[] = [];

const postgrest = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://postgrest.falso");
  const tabela = url.pathname.endsWith("/custom_domains") ? dominios : paginas;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(url.searchParams.get("tenant_id") === `eq.${LOJA}` ? tabela : []));
});

before(async () => {
  await new Promise<void>((ok) => postgrest.listen(0, "127.0.0.1", ok));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(postgrest.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
});
after(() => postgrest.close());

const MAPA: MapaDoSite = {
  paginas: { "/comprar": "no_ar", "/vip": "no_ar", "/parada": "pausada", "/kit-1234567": "no_ar" },
  modelos: { "/comprar": "loja", "/vip": "grupo-vip", "/parada": "grupo-vip", "/kit-1234567": "oferta" },
  redirecionamentos: {},
  mantidos: {},
};
const leituras = (o: { desligado?: boolean; quebra?: "ajustes" | "mapa" } = {}): LeiturasDaLista => ({
  ajustes: async () => {
    if (o.quebra === "ajustes") throw new Error("banco fora");
    return o.desligado ? null : ({ endereco: "loja-exemplo" } as unknown as AjustesDaLoja);
  },
  mapa: async () => {
    if (o.quebra === "mapa") throw new Error("banco fora");
    return MAPA;
  },
  modelo: modeloPronto,
});

const doSite = (front_paths: string[] | null, status = "active"): Linha => ({
  id: "s", tenant_id: LOJA, purpose: "site", hostname: RAIZ, alias_hostname: WWW, status, front_paths,
});
const DE_LINKS: Linha = { id: "l", tenant_id: LOJA, purpose: "links", hostname: LINKS, status: "active" };
beforeEach(() => {
  dominios = [DE_LINKS, doSite(["/comprar", "/parada", "/kit-1234567"])];
  paginas = [];
});

test("sem site na frente, todo endereço dos domínios da loja é da Girumo", async () => {
  dominios = [DE_LINKS, doSite(null)];
  const daGirumo = await servidosPelaGirumo(LOJA, leituras());
  for (const host of [RAIZ, WWW, LINKS, "www.girumo.com.br"]) assert.equal(daGirumo(host, "/qualquer"), true, host);
  assert.equal(daGirumo("outro-exemplo.com.br", "/comprar"), false);
});

test("com o site na frente, no domínio dele só é da Girumo o que ele busca aqui", async () => {
  const daGirumo = await servidosPelaGirumo(LOJA, leituras());
  for (const host of [RAIZ, WWW]) {
    assert.equal(daGirumo(host, "/comprar"), true, host);
    // O endereço como a Jornada grava.
    assert.equal(daGirumo(host, "/kit-:id"), true, host);
    // Não escolhida, parada, e página que só o site da loja tem.
    for (const c of ["/vip", "/parada", "/contato"]) assert.equal(daGirumo(host, c), false, host + c);
  }
  for (const host of [LINKS, "www.girumo.com.br"]) assert.equal(daGirumo(host, "/contato"), true, host);
});

test("nada escolhido, ou páginas prontas desligadas: o domínio é do site da loja", async () => {
  for (const [frente, o] of [[[], {}], [["/*"], { desligado: true }]] as const) {
    dominios = [doSite([...frente])];
    assert.equal((await servidosPelaGirumo(LOJA, leituras(o)))(RAIZ, "/comprar"), false);
  }
});

test("domínio do site pendente não é da Girumo, com ou sem frente", async () => {
  for (const frente of [null, ["/*"]]) {
    dominios = [doSite(frente, "pending")];
    assert.equal((await servidosPelaGirumo(LOJA, leituras()))(RAIZ, "/comprar"), false);
  }
});

test("lista que não se lê: o endereço fica como da Girumo, e a tela abre", async (t) => {
  const ditos: unknown[] = [];
  t.mock.method(console, "error", (...a: unknown[]) => void ditos.push(...a));
  for (const quebra of ["ajustes", "mapa"] as const) {
    assert.equal((await servidosPelaGirumo(LOJA, leituras({ quebra })))(RAIZ, "/contato"), true, quebra);
  }
  assert.deepEqual(ditos, Array(2).fill("[jornada] lista da frente não lida"));
});

test("a lista das páginas achadas diz de quem é cada uma", async () => {
  dominios = [doSite([])];
  paginas = ["www.girumo.com.br", RAIZ].map((host) => ({ host, path: "/comprar", funnel: "todos", source: "auto", ignored: false, form: "achado" }));
  assert.deepEqual((await listarPaginas(LOJA, { q: "", ignoradas: false, de: 0 })).paginas.map((p) => p.daGirumo), [true, false]);
});
