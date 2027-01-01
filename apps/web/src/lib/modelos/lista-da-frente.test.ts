import assert from "node:assert/strict";
import { test } from "node:test";

import { gerarChave } from "@/lib/integracoes/chave-do-site";
import type { CustomDomain } from "@/lib/stores/custom-domains";

import type { AjustesDaLoja, MapaDoSite } from "./leitura";
import { responderLista } from "./lista-da-frente";
import { modeloPronto } from "./registro";

/** Quais endereços o site da loja busca na Girumo. Lojas e caminhos inventados. */

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const CHAVE_A = gerarChave();
const CHAVE_B = gerarChave();
const KIT = "/comprar/kit-exemplo";

const MAPA: MapaDoSite = {
  paginas: {
    "/": "no_ar", "/comprar": "no_ar", "/catalogo": "no_ar", "/produto": "no_ar", "/blog": "no_ar", "/blog/post": "no_ar", "/blog/parado": "pausada",
    "/comprar-junto": "no_ar", "/do-futuro": "no_ar",
  },
  modelos: {
    "/": "inicio", "/comprar": "loja", "/catalogo": "catalogo", "/produto": "produto", "/blog": "blog", "/blog/post": "artigo", "/blog/parado": "artigo",
    "/comprar-junto": "oferta", "/do-futuro": "modelo-que-este-codigo-nao-tem",
  },
  redirecionamentos: { "/velho": "/comprar" },
  mantidos: { [KIT]: "/produto/slug-comprido" },
};
const MAPA_DA_B: MapaDoSite = { paginas: { "/so-da-b": "no_ar" }, modelos: { "/so-da-b": "grupo-vip" }, redirecionamentos: {}, mantidos: {} };

type Deps = NonNullable<Parameters<typeof responderLista>[1]>;
const AJUSTES: AjustesDaLoja = { endereco: "loja", marca: { nome: "Loja" }, rastreio: { pixel: null, ga4: null } };

function mundo(o: {
  frente?: string[] | null; site?: Partial<CustomDomain> | null; desligado?: boolean; mapa?: Partial<MapaDoSite>; quebra?: "chave" | "dominio" | "mapa" | "produtos";
  ajustes?: Partial<AjustesDaLoja>; produto?: object; brinde?: Awaited<ReturnType<Deps["brinde"]>>; aviso?: Awaited<ReturnType<Deps["aviso"]>>; medidor?: { chave: string };
} = {}) {
  const lidos: string[] = [];
  const ler = <T>(o_que: string, valor: T): T => {
    lidos.push(o_que);
    if (o.quebra && o_que.startsWith(o.quebra)) throw new Error(`banco fora ${CHAVE_A.chave}`);
    return valor;
  };
  const deps: Deps = {
    integracao: async (hash) => {
      const tenantId = hash === CHAVE_A.hash ? A : hash === CHAVE_B.hash ? B : null;
      return ler("chave", tenantId ? { tenantId, keyLast4: "", trackedLinkId: "", createdAt: "", rotatedAt: null, lastUsedAt: null } : null);
    },
    dominio: async (tenantId, uso) =>
      ler(`dominio ${tenantId} ${uso}`, o.site === null ? null : {
        id: "x", tenantId, purpose: uso, hostname: "loja-exemplo.com.br", aliasHostname: "www.loja-exemplo.com.br", verificationToken: "t",
        status: "active", lastError: null, checkedAt: null, verifiedAt: null, frontPaths: o.frente === undefined ? ["/*"] : o.frente, ...o.site,
      }),
    ajustes: async (tenantId) => ler(`ajustes ${tenantId}`, o.desligado ? null : { ...AJUSTES, ...o.ajustes }),
    mapa: async (tenantId) => ler(`mapa ${tenantId}`, tenantId === A ? { ...MAPA, ...o.mapa } : MAPA_DA_B),
    modelo: modeloPronto,
    produtos: async (tenantId) => ler(`produtos ${tenantId}`, [{ sku_id: 1, price: 100, ...o.produto }]),
    brinde: async (tenantId) => ler(`brinde ${tenantId}`, o.brinde ?? null),
    aviso: async (tenantId) => ler(`aviso ${tenantId}`, o.aviso ?? null),
    medidor: async (tenantId) => ler(`medidor ${tenantId}`, o.medidor ?? null),
  };
  const pedir = (chave: string | null = CHAVE_A.chave) =>
    responderLista(new Request("https://www.girumo.com.br/api/p/site/frente", { headers: chave === null ? {} : { authorization: `Bearer ${chave}` } }), deps);
  return { lidos, pedir };
}
const lista = async (frente: string[] | null, o: Parameters<typeof mundo>[0] = {}) => {
  const { paginas, outras } = await (await mundo({ frente, ...o }).pedir()).json();
  return { paginas, outras };
};
const erro = async (r: Response) => [r.status, ((await r.json()) as { error: string }).error, r.headers.get("cache-control")];

test("só a loja dona da chave: sem chave, torta ou desconhecida, 401; e cada chave lê a sua", async () => {
  const m = mundo();
  for (const chave of [null, "x", `${CHAVE_A.chave}x`]) assert.deepEqual(await erro(await m.pedir(chave)), [401, "chave", "no-store"], String(chave));
  assert.deepEqual(m.lidos, [], "chave torta não vai ao banco");
  assert.deepEqual(await erro(await m.pedir(gerarChave().chave)), [401, "chave", "no-store"]);
  assert.deepEqual(m.lidos, ["chave"]);

  const { versao, ...daB } = await (await m.pedir(CHAVE_B.chave)).json();
  assert.deepEqual(daB, { paginas: ["/so-da-b"], outras: ["/"] });
  assert.match(versao, /^[\w-]{16}$/);
  assert.deepEqual(m.lidos.slice(2), ["dominio", "ajustes", "mapa", "ajustes", "mapa", "produtos", "brinde", "aviso", "medidor"].map((l) => `${l} ${B}${l === "dominio" ? " site" : ""}`));
});

test("sem o domínio do site verificado: 409, que o site trata como lista vazia", async () => {
  for (const site of [null, { status: "pending" as const }]) assert.deepEqual(await erro(await mundo({ site }).pedir()), [409, "dominio", "no-store"]);
});

test("sem endereço escolhido a lista é vazia, e as páginas nem são lidas", async () => {
  for (const frente of [null, []]) {
    const m = mundo({ frente });
    const r = await m.pedir();
    assert.deepEqual([r.status, r.headers.get("cache-control"), await r.json()], [200, "no-store", { paginas: [], outras: [] }]);
    assert.deepEqual(m.lidos, ["chave", `dominio ${A} site`]);
  }
});

test("páginas prontas desligadas: nada é da Girumo, e o domínio volta a ser só do site da loja", async () => {
  const m = mundo({ desligado: true });
  assert.deepEqual(await (await m.pedir()).json(), { paginas: [], outras: [] });
  assert.ok(!m.lidos.some((l) => l.startsWith("mapa")));
});

test("um endereço é só ele; com /* é o que vem embaixo, e não ele; e só sai o que está no ar", async () => {
  assert.deepEqual(await lista(["/comprar", "/nao-existe", "/do-futuro", "/blog/parado"]), { paginas: ["/comprar"], outras: [] });
  assert.deepEqual(await lista(["/blog/*"]), { paginas: ["/blog/post"], outras: ["/blog/"] });
  assert.deepEqual(await lista(["/comprar/*"]), { paginas: [KIT], outras: ["/comprar/"] }, "/comprar-junto não é de /comprar");
  assert.deepEqual(await lista(["/comprar", "/comprar/*", "/comprar"]), { paginas: ["/comprar", KIT], outras: ["/comprar/"] });
  assert.deepEqual(await lista(["/catalogo", "/catalogo/*"]), { paginas: ["/catalogo"], outras: ["/catalogo/"] }, "as categorias só a Girumo tem: vêm por `outras`");
});

test("a página que mudou de endereço leva o antigo junto, e só quando os dois são da Girumo e ela está no ar", async () => {
  assert.deepEqual(await lista(["/velho", "/comprar"]), { paginas: ["/comprar", "/velho"], outras: [] });
  assert.deepEqual(await lista(["/velho"]), { paginas: [], outras: [] }, "levaria a um endereço que ainda é do site da loja");
  assert.deepEqual(await lista(["/velho", "/comprar"], { mapa: { paginas: { ...MAPA.paginas, "/comprar": "pausada" } } }), { paginas: [], outras: [] });
  // O destino de dentro é visto no endereço mantido.
  const redirecionamentos = { "/kit-antigo": "/produto/slug-comprido" };
  assert.deepEqual(await lista(["/kit-antigo", KIT], { mapa: { redirecionamentos } }), { paginas: [KIT, "/kit-antigo"], outras: [] });
  // Outra página entrou no endereço de onde esta saiu: um endereço só.
  assert.deepEqual(await lista(["/comprar", "/catalogo"], { mapa: { redirecionamentos: { "/comprar": "/catalogo" } } }), { paginas: ["/catalogo", "/comprar"], outras: [] });
});

test("tudo: cada página no ar, menos a que sozinha não é página; o endereço mantido entra, o de dentro não", async () => {
  assert.deepEqual(await lista(["/*"]), { paginas: ["/", "/blog", "/blog/post", "/catalogo", "/comprar", "/comprar-junto", KIT, "/velho"], outras: ["/"] });
  assert.deepEqual(await lista(["/produto", "/produto/*"]), { paginas: [], outras: ["/produto/"] }, "o caminho de dentro chega por `outras` e é redirecionado");
});

test("endereço mantido que não abre produto nenhum fica com o site da loja", async () => {
  assert.deepEqual(await lista([KIT], { mapa: { paginas: { ...MAPA.paginas, "/produto": "pausada" } } }), { paginas: [], outras: [] });
  assert.deepEqual(await lista([KIT], { mapa: { mantidos: {} } }), { paginas: [], outras: [] });
});

test("a versão é a mesma enquanto as páginas mostram o mesmo, e outra quando algo nelas muda", async () => {
  const versao = async (o: Parameters<typeof mundo>[0] = {}) => (await (await mundo(o).pedir()).json()).versao as string;
  const de = await versao();
  assert.equal(await versao(), de);
  const mudancas: Record<string, Parameters<typeof mundo>[0]> = {
    "página republicada": { mapa: { mudouEm: "2026-01-02T10:00:00+00:00" } },
    "página pausada": { mapa: { paginas: { ...MAPA.paginas, "/blog": "pausada" } } },
    "marca da loja": { ajustes: { marca: { nome: "Outro nome" } } },
    "preço de um produto": { produto: { price: 101 } },
    brinde: { brinde: { sku: "9", nome: "Brinde", minimo: 100, foto: null } },
    "aviso de cookies": { aviso: { versao: 1 } },
    medição: { medidor: { chave: "gs_0123456789abcdef" } },
  };
  const vistas = new Map([[de, "nada"]]);
  for (const [caso, o] of Object.entries(mudancas)) {
    const agora = await versao(o);
    assert.equal(vistas.get(agora), undefined, caso);
    vistas.set(agora, caso);
  }
});

test("a versão é outra no dia 1º, em Brasília: a cópia que diz o mês passado deixa de valer", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-01-01T02:59:59Z") });
  const versao = async () => (await (await mundo().pedir()).json()).versao as string;
  const dezembro = await versao();
  t.mock.timers.setTime(Date.parse("2027-01-01T03:00:00Z"));
  const janeiro = await versao();
  assert.notEqual(janeiro, dezembro);
  t.mock.timers.setTime(Date.parse("2027-02-01T02:59:59Z"));
  assert.equal(await versao(), janeiro);
});

test("banco fora: 503 sem dizer o motivo, e nem a chave nem o erro vão para o log", async (t) => {
  const ditos: unknown[] = [];
  t.mock.method(console, "error", (...a: unknown[]) => void ditos.push(...a));
  for (const quebra of ["chave", "dominio", "mapa", "produtos"] as const) assert.deepEqual(await erro(await mundo({ quebra }).pedir()), [503, "erro", "no-store"], quebra);
  assert.deepEqual(ditos, Array(4).fill("[frente] lista não lida"));
});
