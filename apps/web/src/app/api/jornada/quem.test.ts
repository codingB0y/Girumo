import assert from "node:assert/strict";
import { after, beforeEach, mock, test } from "node:test";

import { filtrar, soAsPedidas, type Linha } from "@/test/postgrest-filtrante";
import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { GET as hoje } from "./hoje/route";
import { POST as quem } from "./quem/route";

/**
 * "Quem é essa pessoa?" e "Para chamar hoje" contra um PostgREST que filtra de verdade, com duas lojas que repetem o
 * telefone e o código. Dados inventados; o relógio fica parado em 24/12/2026, 12:00 de São Paulo.
 */
mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-24T15:00:00Z") });
after(() => mock.timers.reset());

const chamadas: Chamada[] = [];
let papel = "owner";
let usuario = "u-0";
let modulos: string[] = [];
let banco: Record<string, Linha[]> = {};
let usuarios = 0;

const id = (n: number) => `30a70000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const P1 = id(1), P2 = id(2), P3 = id(3), PB = id(9);
const V1 = id(11), V2 = id(12), V3 = id(13), V4 = id(14), V5 = id(15), VB = id(19);
const FLUXO = id(31);
const chave = (inicio: string) => (inicio + "0".repeat(26)).slice(0, 26);
/** O que `journey_forget` deixa: hexadecimal. */
const CHAVE_ESQUECIDA = "abc12def4567890abcdef12345";

const visitante = (tenant: string, gid: string, key: string, pessoa: string | null, muda: Linha = {}): Linha => ({
  tenant_id: tenant, id: gid, visitor_key: key, code: key.slice(0, 5).toUpperCase(), person_id: pessoa,
  first_seen_at: "2026-10-01T12:00:00+00:00", last_seen_at: "2026-12-23T12:00:00+00:00", ...muda,
});
let proxima = 100;
const visita = (tenant: string, visitorId: string, pessoa: string | null, em: string, muda: Linha = {}): Linha => ({
  tenant_id: tenant, id: id(++proxima), visit_key: chave(`v${proxima}`), visitor_id: visitorId, person_id: pessoa,
  started_at: em, last_at: em, origin: "etiqueta", kind: "pago", channel: "Instagram", ad: null,
  landing_host: "loja-exemplo.com.br", landing_path: "/vestidos", products: [], did: [],
  cart_at: null, checkout_at: null, whatsapp_at: null, city: "Cidade Secreta", gclid: "clique-secreto", ...muda,
});
const venda = (tenant: string, pessoa: string | null, visitorId: string | null, em: string, muda: Linha = {}): Linha => ({
  tenant_id: tenant, id: id(++proxima), person_id: pessoa, visitor_id: visitorId, order_id: id(++proxima),
  bling_order_id: null, yampi_order_id: null, status: "paga", sold_at: em, forgotten_at: null, value: 987.65,
  itens: [{ nome: "Vestido midi", quantidade: 1, preco: 987.65 }], ...muda,
});
const telefone = (tenant: string, pessoa: string, valor: string, shared = false): Linha => ({
  tenant_id: tenant, kind: "telefone", value: valor, person_id: pessoa, shared,
});

function semear(): void {
  proxima = 100;
  banco = {
    tenant_settings: [{ tenant_id: "loja-a", journey_enabled: true }, { tenant_id: "loja-b", journey_enabled: true }],
    journey_ad_codes: [
      { tenant_id: "loja-a", code: "9M4P1", platform: "meta", campaign: "Inverno (11) 90000-0001", adset: null, ad: "Vídeo", ad_id: null },
      { tenant_id: "loja-b", code: "8N5Q2", platform: "google", campaign: "Da outra loja", adset: null, ad: null, ad_id: null },
    ],
    journey_visitors: [
      visitante("loja-a", V1, chave("7k3f2"), P1),
      visitante("loja-a", V2, chave("8m4g3"), P2),
      visitante("loja-a", V3, chave("9n5h4"), null),
      visitante("loja-a", V4, CHAVE_ESQUECIDA, null),
      visitante("loja-a", V5, chave("5p6q7"), null, { last_seen_at: "2026-11-01T12:00:00+00:00" }),
      visitante("loja-b", VB, chave("7k3f2"), PB),
    ],
    journey_visits: [
      visita("loja-a", V1, P1, "2026-12-18T12:00:00+00:00", { kind: "direto", channel: "Direto" }),
      visita("loja-a", V1, P1, "2026-12-22T12:00:00+00:00", {
        ad: "Festa (11) 90000-0001", products: ["Vestido midi"], did: ["produto", "frete"], whatsapp_at: "2026-12-22T12:05:00+00:00",
      }),
      visita("loja-a", V1, P1, "2026-12-23T12:00:00+00:00", { kind: "direto", channel: "Direto", did: ["whatsapp"], whatsapp_at: "2026-12-23T12:01:00+00:00" }),
      // Aparelho de duas pessoas, com uma parte anônima.
      visita("loja-a", V2, P2, "2026-12-20T12:00:00+00:00", { products: ["Produto da Dois"], channel: "Google" }),
      visita("loja-a", V2, P3, "2026-12-21T12:00:00+00:00", { products: ["Produto do Tres"] }),
      visita("loja-a", V2, null, "2026-12-19T12:00:00+00:00", { products: ["Produto anônimo"], did: ["sacola"], channel: "Bing", kind: "organico" }),
      // Anônima que tocou no WhatsApp hoje.
      visita("loja-a", V3, null, "2026-12-24T11:00:00+00:00", { kind: "organico", channel: "Google", whatsapp_at: "2026-12-24T11:02:00+00:00" }),
      // Esquecida: as visitas ficam, a chave vira hexadecimal.
      visita("loja-a", V4, null, "2026-12-24T11:00:00+00:00", { products: ["Produto esquecido"], whatsapp_at: "2026-12-24T11:00:00+00:00" }),
      visita("loja-a", V5, null, "2026-11-01T12:00:00+00:00", {}),
      visita("loja-b", VB, PB, "2026-12-23T12:00:00+00:00", { channel: "Facebook", products: ["Produto da loja B"], whatsapp_at: "2026-12-23T13:00:00+00:00" }),
    ],
    journey_keys: [
      telefone("loja-a", P1, "1100000001"),
      telefone("loja-a", P2, "1100000002"),
      telefone("loja-a", P3, "1100000003", true),
      telefone("loja-b", PB, "1100000001"),
      telefone("loja-b", PB, "1100000007"),
    ],
    journey_people: [["loja-a", P1], ["loja-a", P2], ["loja-a", P3], ["loja-b", PB]].map(
      ([tenant_id, gid]) => ({ tenant_id, id: gid, first_seen_at: "2026-10-01T12:00:00+00:00" }),
    ),
    journey_sales: [
      venda("loja-a", P1, null, "2026-10-05T12:00:00+00:00"),
      venda("loja-a", P1, null, "2026-09-05T12:00:00+00:00", { status: "cancelada", order_id: null, bling_order_id: 5 }),
      venda("loja-b", PB, null, "2026-12-23T18:00:00+00:00"),
    ],
    bling_connections: [],
    site_captures: [
      { tenant_id: "loja-a", id: id(41), phone_key: "1100000001", tags: ["vestidos"], created_at: "2026-10-02T12:00:00+00:00" },
      { tenant_id: "loja-b", id: id(49), phone_key: "1100000001", tags: [], created_at: "2026-10-02T12:00:00+00:00" },
    ],
    chat_sessions: [
      { tenant_id: "loja-a", id: id(42), capture_id: id(41), flow_id: FLUXO, flow_version: 2, created_at: "2026-12-22T12:00:00+00:00", answers: { p1: "loja", p2: "nao-existe" } },
      { tenant_id: "loja-b", id: id(43), capture_id: id(41), flow_id: FLUXO, flow_version: 2, created_at: "2026-12-22T12:00:00+00:00", answers: { p1: "eu" } },
    ],
    chat_flow_versions: [
      {
        tenant_id: "loja-a", flow_id: FLUXO, version: 2,
        flow: { v: 1, start: "p1", edges: [], nodes: [
          { id: "p1", type: "pergunta", text: "Você compra pra quê?", label: "Pra quê", options: [{ id: "loja", text: "Tenho loja" }, { id: "eu", text: "É pra mim" }] },
          { id: "p2", type: "pergunta", text: "Qual tamanho?", label: "", options: [{ id: "g", text: "G" }] },
        ] },
      },
    ],
  };
}

/** A ficha como `journey_person` devolve, montada das mesmas listas. */
function ficha(tenant: string, alvo: string): unknown {
  const daLoja = (t: string) => (banco[t] ?? []).filter((l) => l.tenant_id === tenant);
  const navegador = daLoja("journey_visitors").find((g) => g.id === alvo);
  if (navegador?.person_id) return ficha(tenant, navegador.person_id as string);
  const conhecida = daLoja("journey_keys").some((k) => k.person_id === alvo);
  if (!conhecida && !navegador) return null;
  const meus = daLoja("journey_visitors").filter((g) => g.person_id === alvo || g.id === alvo).map((g) => g.id);
  const visitas = daLoja("journey_visits")
    .filter((v) => v.person_id === alvo || (v.visitor_id === alvo && v.person_id === null))
    .sort((a, b) => String(b.started_at).localeCompare(String(a.started_at)));
  const pedidos = daLoja("journey_sales").filter((s) => s.person_id === alvo || (s.person_id === null && meus.includes(s.visitor_id)));
  return {
    id: alvo, anonima: !conhecida, nome: conhecida ? "Cliente Exemplo" : null, telefone: conhecida ? "+5511900000001" : null,
    temEmail: false, codigos: [], aparelhos: [], desde: "2026-10-01T12:00:00+00:00", grupos: [],
    visitas: visitas.map((v) => ({
      id: v.id, em: v.started_at, ate: v.last_at, medida: v.origin !== "retroativo", superficie: "site",
      entrada: `${v.landing_host}${v.landing_path}`, tipo: v.kind, canal: v.channel, campanha: null, conjunto: null, anuncio: v.ad,
      palavra: null, via: null, fez: v.did, paginas: [], produtos: v.products, contato: null, whatsapp: v.whatsapp_at,
      sacola: v.cart_at, pagamento: v.checkout_at, cidade: v.city, estado: "UF",
    })),
    pedidos: pedidos.map((s) => ({
      id: s.id, pedidoId: s.order_id, em: s.sold_at, valor: s.value, situacao: s.status, origem: s.bling_order_id === null ? "manual" : "bling", primeira: null,
      contada: null, itens: (s.itens as Linha[]).map((i) => ({ sku: null, ...i })), ultimo: null, primeiro: null,
    })),
  };
}

const tabelas = (): Record<string, Resposta> => {
  const mundo: Record<string, Resposta> = {
    "POST /rest/v1/rpc/journey_person": (c: Chamada) => {
      const p = c.corpo as { p_tenant: string; p_pessoa: string };
      return { status: 200, corpo: ficha(p.p_tenant, p.p_pessoa) };
    },
  };
  for (const [nome, linhas] of Object.entries(banco)) {
    mundo[`GET /rest/v1/${nome}`] = (c: Chamada) => ({ status: 200, corpo: soAsPedidas(filtrar(linhas, c.url), c.url) });
  }
  return mundo;
};
const mundo = servirRastreio({ chamadas, papel: () => papel, usuario: () => usuario, modulos: () => modulos, tabelas });

beforeEach(() => {
  chamadas.length = 0;
  papel = "owner";
  modulos = [];
  usuario = `u-${++usuarios}`;
  semear();
});

function pedir(caminho: string, loja: string, corpo?: unknown): Request {
  return new Request(`http://painel.test/api/jornada/${caminho}`, {
    method: corpo === undefined ? "GET" : "POST",
    headers: { authorization: `Bearer ${usuario}`, "content-type": "application/json", "x-tenant-id": loja },
    body: corpo === undefined ? undefined : typeof corpo === "string" ? corpo : JSON.stringify(corpo),
  });
}
const buscar = (q: string, loja = "loja-a") => quem(pedir("quem", loja, { q }));
const chamar = (loja = "loja-a") => hoje(pedir("hoje", loja));
const NAO_ACHEI_NUMERO = { error: "Não achei ninguém com esse número." };

test("por telefone: a ficha enxuta, sem dinheiro, cidade, clique nem outro id", async () => {
  const r = await buscar("(11) 90000-0001");
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "private, no-store");
  const texto = await r.text();
  assert.doesNotMatch(texto, /987|valor|preco|gasto|Cidade Secreta|clique-secreto|gclid|"UF"|90000-0001/);
  assert.deepEqual(texto.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g), [P1]);
  const c = JSON.parse(texto);
  assert.equal(c.nome, "Cliente Exemplo");
  assert.equal(c.telefone, "+5511900000001");
  assert.equal(c.ficha, P1);
  assert.equal(c.aviso, null);
  assert.equal(c.ultima.quando, "2026-12-23T12:00:00+00:00");
  assert.equal(c.ultima.canal, "Direto");
  assert.deepEqual(Object.keys(c.antes).sort(), ["canal", "deGrupo", "quando", "tipo"]);
  assert.deepEqual(c.olhou, ["Vestido midi"]);
  assert.deepEqual(c.fez, ["whatsapp", "produto", "frete"]);
  assert.deepEqual(c.respostas, ["vestidos", "Pra quê: Tenho loja"]);
  assert.deepEqual(c.compras, [{ em: "2026-10-05T12:00:00+00:00", itens: ["Vestido midi"] }]);
  assert.equal(c.nota.nota, "quente");
  assert.deepEqual(c.nota.motivos, [
    "calculou o frete", "viu produto", "voltou 2 vezes", "respondeu o quiz até o fim", "já comprou em outubro", "veio ontem",
  ]);
});

const doWhatsApp = (utm_source: string) => ({ kind: "grupo", channel: "WhatsApp", utm_source, utm_medium: null });

test("quem abriu o link no WhatsApp: é de grupo só quando a marca do link diz, no telefone e no código", async () => {
  const leuMarca = () => mundo.doBanco().filter((c) => c.url.pathname.endsWith("/journey_visits") && c.url.searchParams.has("id"));
  await buscar("(11) 90000-0001");
  assert.equal(leuMarca().length, 0); // As duas últimas não vieram do WhatsApp: nada a perguntar.

  const [antiga, nova] = ["2026-12-23T13:00:00+00:00", "2026-12-23T14:00:00+00:00"].map((em) => visita("loja-a", V1, P1, em, doWhatsApp("wa")));
  // Montada depois, de um cadastro: não aparece no cartão.
  const montada = visita("loja-a", V1, P1, "2026-12-23T15:00:00+00:00", { ...doWhatsApp("grupo-ofertas"), origin: "retroativo" });
  banco.journey_visits.push(antiga, nova, montada);
  for (const q of ["(11) 90000-0001", "7K3F2"]) {
    for (const [daNova, daAntiga] of [["grupo-ofertas", "wa"], ["wa", "grupo-ofertas"]]) {
      nova.utm_source = daNova;
      antiga.utm_source = daAntiga;
      chamadas.length = 0;
      const texto = await (await buscar(q)).text();
      assert.doesNotMatch(texto, /utm_|ofertas/);
      const { ultima, antes } = JSON.parse(texto);
      assert.deepEqual([ultima.quando, ultima.tipo, ultima.deGrupo], [nova.started_at, "grupo", daNova !== "wa"], q);
      assert.deepEqual([antes.quando, antes.tipo, antes.deGrupo], [antiga.started_at, "grupo", daAntiga !== "wa"], q);
      assert.equal(leuMarca().length, 1, q);
      assert.equal(leuMarca()[0].url.searchParams.get("tenant_id"), "eq.loja-a");
    }
  }

  // Aparelho dividido: a parte anônima também diz a marca.
  banco.journey_visits.push(visita("loja-a", V2, null, "2026-12-23T14:00:00+00:00", doWhatsApp("grupo-ofertas")));
  assert.equal((await (await buscar("8M4G3")).json()).ultima.deGrupo, true);
});

test("por código: a mesma pessoa, e o código de cada loja abre só o dela", async () => {
  const a = await (await buscar("(7K3F2)")).json();
  assert.equal(a.ficha, P1);
  const b = await (await buscar("7K3F2", "loja-b")).json();
  assert.equal(b.ficha, PB);
  assert.deepEqual(b.olhou, ["Produto da loja B"]);
  assert.deepEqual(b.respostas, []);
});

test("navegador sem pessoa: sem nome, sem ficha", async () => {
  const c = await (await buscar("9N5H4")).json();
  assert.deepEqual([c.nome, c.telefone, c.ficha, c.compras.length, c.aviso], [null, null, null, 0, null]);
  assert.equal(c.ultima.canal, "Google");
});

test("telefone que não existe e telefone de outra loja: as mesmas consultas e a mesma resposta", async () => {
  const forma = () => mundo.doBanco().map((c) => `${c.metodo} ${c.url.pathname} ${[...c.url.searchParams.keys()].sort()}`);
  const inexistente = await buscar("(11) 90000-0099");
  const primeira = forma();
  chamadas.length = 0;
  const deOutra = await buscar("(11) 90000-0007");
  assert.deepEqual([inexistente.status, deOutra.status], [404, 404]);
  assert.deepEqual(await inexistente.json(), NAO_ACHEI_NUMERO);
  assert.deepEqual(await deOutra.json(), NAO_ACHEI_NUMERO);
  assert.deepEqual(forma(), primeira);
  assert.equal(primeira.filter((c) => c.includes("journey_keys")).length, 1);
  assert.ok(mundo.doBanco().every((c) => c.url.pathname.includes("/rpc/") || c.url.searchParams.get("tenant_id") === "eq.loja-a"));
});

test("aparelho de duas pessoas: só a parte anônima, sem nada de ninguém", async () => {
  const r = await buscar("8M4G3");
  assert.equal(r.status, 200);
  const texto = await r.text();
  assert.doesNotMatch(texto, /Dois|Tres|Cliente Exemplo|1100000|900000|30a70000|Google/);
  const c = JSON.parse(texto);
  assert.equal(c.aviso, "Este aparelho é usado por mais de uma pessoa. Para ver as compras, busque pelo telefone.");
  assert.deepEqual([c.nome, c.telefone, c.ficha, c.compras, c.respostas], [null, null, null, [], []]);
  assert.deepEqual(c.olhou, ["Produto anônimo"]);
  assert.equal(c.ultima.canal, "Bing");
  assert.equal(c.antes, null);
  assert.deepEqual(c.nota.motivos, ["deixou produto na sacola", "viu produto", "veio nesta semana"]);
  assert.equal(chamadas.filter((x) => x.url.pathname.includes("/rpc/")).length, 0);
});

test("código vencido, de navegador esquecido, desconhecido: 404 igual", async () => {
  for (const q of ["5P6Q7", "ABC12", "ZZZZ9"]) {
    const r = await buscar(q);
    assert.equal(r.status, 404, q);
    assert.deepEqual(await r.json(), { error: "Não achei esse código." }, q);
  }
});

test("código de anúncio: diz o anúncio, sem cartão; o de outra loja responde como o que não existe", async () => {
  const r = await buscar("9M4P1");
  assert.equal(r.status, 200);
  const corpo = await r.json();
  assert.deepEqual(Object.keys(corpo), ["anuncio"]);
  assert.deepEqual([corpo.anuncio.canal, corpo.anuncio.nome], ["Meta", "Vídeo"]);
  assert.doesNotMatch(corpo.anuncio.campanha, /90000/);
  const outra = await buscar("8N5Q2");
  assert.deepEqual([outra.status, await outra.json()], [404, { error: "Não achei esse código." }]);
});

test("pessoa esquecida não volta pelo telefone", async () => {
  banco.journey_keys = banco.journey_keys.filter((k) => k.person_id !== P1);
  assert.equal((await buscar("11 90000-0001")).status, 404);
});

test("entrada torta: 400, sem consultar dado nenhum", async () => {
  for (const corpo of [{ q: "ana" }, { q: "" }, { q: "7K3F2", tenant_id: "loja-b" }, { q: "1".repeat(41) }, "{", {}]) {
    chamadas.length = 0;
    const r = await quem(pedir("quem", "loja-a", corpo));
    assert.equal(r.status, 400);
    assert.deepEqual(await r.json(), { error: "Digite o código ou o telefone com DDD." });
    assert.ok(chamadas.every((c) => !c.url.pathname.includes("journey_")));
  }
});

test("Jornada desligada: 404 nas duas, sem ler a Jornada", async () => {
  banco.tenant_settings = [{ tenant_id: "loja-a", journey_enabled: false }];
  for (const r of [await buscar("7K3F2"), await chamar()]) {
    assert.equal(r.status, 404);
    assert.deepEqual(await r.json(), { error: "Não encontrado." });
  }
  assert.ok(chamadas.every((c) => !c.url.pathname.includes("journey_")));
});

test("vendedora, com ou sem módulo opcional, não recebe nome, telefone nem ficha; operação e dono recebem", async () => {
  for (const [quemPede, extras] of [["seller", []], ["seller", ["postar", "recuperar"]]] as const) {
    papel = quemPede;
    modulos = [...extras];
    const c = await (await buscar("11900000001")).json();
    assert.deepEqual([c.nome, c.telefone, c.ficha], [null, null, null]);
    assert.equal(c.nota.nota, "quente");
    const lista = await (await chamar()).json();
    assert.ok(lista.linhas.length > 0);
    assert.ok(lista.linhas.every((l: { ficha: string | null }) => l.ficha === null));
  }
  for (const quemPede of ["operator", "admin", "owner"]) {
    papel = quemPede;
    const c = await (await buscar("11900000001")).json();
    assert.deepEqual([c.nome, c.telefone, c.ficha], ["Cliente Exemplo", "+5511900000001", P1], quemPede);
  }
});

test("a busca divide o balde do código: a 21ª da mesma pessoa é 429", async () => {
  banco.tenant_settings.push({ tenant_id: "loja-teto", journey_enabled: true });
  for (let i = 0; i < 20; i++) assert.equal((await buscar("ZZZZ9", "loja-teto")).status, 404);
  const r = await buscar("ZZZZ9", "loja-teto");
  assert.equal(r.status, 429);
});

test("o erro do banco não leva a busca para a resposta nem para o log", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  delete banco.journey_keys;
  const r = await buscar("11900000001");
  assert.equal(r.status, 500);
  assert.doesNotMatch((await r.text()) + JSON.stringify(log.mock.calls.map((c) => c.arguments)), /900000|1100000001/);
});

// --- Para chamar hoje ----------------------------------------------------------------------------

test("a lista: quem tocou, a mais quente primeiro, sem nome nem telefone", async () => {
  const r = await chamar();
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "private, no-store");
  const texto = await r.text();
  assert.doesNotMatch(texto, /Cliente Exemplo|900000|1100000|987|Cidade|esquecido|ABC12/);
  const { linhas } = JSON.parse(texto);
  assert.deepEqual(linhas.map((l: { codigo: string }) => l.codigo), ["7K3F2", "9N5H4"]);
  const [um] = linhas;
  assert.equal(um.quando, "2026-12-23T12:01:00+00:00");
  // A manchete é da última visita que não é direta, mesmo havendo uma direta depois.
  assert.equal(um.origem, "Veio do anúncio “Festa …”");
  assert.equal(um.nota, "quente");
  assert.match(um.motivo, /^Quente: calculou o frete/);
  assert.equal(um.ficha, P1);
  assert.equal(linhas[1].ficha, null);
});

test("a lista fala em grupo só quando a marca do link diz", async () => {
  const doisToques = [
    visita("loja-a", V1, P1, "2026-12-23T14:00:00+00:00", { ...doWhatsApp("grupo-ofertas"), whatsapp_at: "2026-12-23T14:01:00+00:00" }),
    visita("loja-a", V3, null, "2026-12-24T11:30:00+00:00", { ...doWhatsApp("wa"), whatsapp_at: "2026-12-24T11:31:00+00:00" }),
  ];
  banco.journey_visits.push(...doisToques);
  const { linhas } = await (await chamar()).json();
  assert.deepEqual(
    Object.fromEntries(linhas.map((l: { codigo: string; origem: string }) => [l.codigo, l.origem])),
    { "7K3F2": "Veio de um grupo do WhatsApp", "9N5H4": "Veio do WhatsApp" },
  );
});

test("quem comprou desde o primeiro toque sai; venda cancelada, em aberto, esquecida ou anterior não tira", async () => {
  const codigos = async () => (await (await chamar()).json()).linhas.map((l: { codigo: string }) => l.codigo);
  const depois = "2026-12-23T18:00:00+00:00";
  banco.journey_sales.push(
    venda("loja-a", P1, null, depois, { status: "cancelada" }),
    venda("loja-a", P1, null, depois, { status: "aberta", order_id: null, yampi_order_id: "y1" }),
    venda("loja-a", P1, null, depois, { forgotten_at: depois }),
    venda("loja-a", P1, null, "2026-12-22T12:00:00+00:00"),
  );
  assert.deepEqual(await codigos(), ["7K3F2", "9N5H4"]);
  // Depois do primeiro toque e antes do último: sai.
  banco.journey_sales.push(venda("loja-a", P1, null, "2026-12-22T18:00:00+00:00"));
  assert.deepEqual(await codigos(), ["9N5H4"]);
  banco.journey_sales.push(venda("loja-a", null, V3, depois.replace("23T18", "24T12")));
  assert.deepEqual(await codigos(), []);
});

test("navegador sem pessoa com venda ligada a alguém também sai da lista", async () => {
  banco.journey_sales.push(venda("loja-a", id(77), V3, "2026-12-24T12:00:00+00:00"));
  const linhas = (await (await chamar()).json()).linhas;
  assert.deepEqual(linhas.map((l: { codigo: string }) => l.codigo), ["7K3F2"]);
});

test("venda paga sem pedido: conta sem Bling ativo, e é só 'aberta' com ele", async () => {
  banco.journey_sales.push(venda("loja-a", null, V3, "2026-12-24T12:00:00+00:00", { order_id: null, yampi_order_id: "y2" }));
  assert.equal((await (await chamar()).json()).linhas.length, 1);
  banco.bling_connections = [{ tenant_id: "loja-a", status: "ativa" }];
  assert.equal((await (await chamar()).json()).linhas.length, 2);
});

test("toque retroativo, toque de mais de 7 dias e esquecido ficam de fora", async () => {
  banco.journey_visits = banco.journey_visits.filter((v) => v.visitor_id === V4);
  banco.journey_visits.push(
    visita("loja-a", V3, null, "2026-12-24T10:00:00+00:00", { origin: "retroativo", whatsapp_at: "2026-12-24T10:00:00+00:00" }),
    visita("loja-a", V1, P1, "2026-12-10T10:00:00+00:00", { whatsapp_at: "2026-12-10T10:00:00+00:00" }),
  );
  assert.deepEqual((await (await chamar()).json()).linhas, []);
});

test("lista vazia na loja sem toques, e a outra loja só vê a dela", async () => {
  banco.journey_sales = [];
  const b = (await (await chamar("loja-b")).json()).linhas;
  assert.deepEqual(b.map((l: { codigo: string; origem: string }) => [l.codigo, l.origem]), [["7K3F2", "Veio de Facebook"]]);
});

test("mais de 1.000 toques e 60 pessoas: tudo é lido, saem 50 e as consultas não crescem por pessoa", async () => {
  const visitantes: Linha[] = [];
  const visitas: Linha[] = [];
  for (let i = 0; i < 60; i++) {
    const g = id(2000 + i);
    visitantes.push(visitante("loja-a", g, chave(`q${String(i).padStart(2, "0")}a`), null));
    for (let j = 0; j < 20; j++) {
      const em = `2026-12-23T${String(j).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}:00+00:00`;
      visitas.push(visita("loja-a", g, null, em, { whatsapp_at: em }));
    }
  }
  banco.journey_visitors = visitantes;
  banco.journey_visits = visitas;
  chamadas.length = 0;
  const { linhas } = await (await chamar()).json();
  assert.equal(linhas.length, 50);
  assert.ok(new Set(linhas.map((l: { codigo: string }) => l.codigo)).size === 50);
  assert.equal(linhas[0].quando, "2026-12-23T19:59:00+00:00");
  const leituras = mundo.doBanco().filter((c) => c.url.pathname.includes("journey_"));
  assert.ok(leituras.length <= 8, `${leituras.length} leituras`);
});

test("a lista tem o próprio teto por loja", async () => {
  banco.tenant_settings.push({ tenant_id: "loja-lista", journey_enabled: true });
  for (let i = 0; i < 60; i++) assert.equal((await chamar("loja-lista")).status, 200);
  assert.equal((await chamar("loja-lista")).status, 429);
});

// --- Venda do Bling, aparelho dividido, navegador de chave trocada e cadastro anterior ao esquecimento ------------

type LinhaDaLista = { codigo: string; origem: string; motivo: string; ficha: string | null; quando: string };
const lista = async (): Promise<LinhaDaLista[]> => (await (await chamar()).json()).linhas;
const codigos = async () => (await lista()).map((l) => l.codigo);

test("venda do Bling vale o dia inteiro: o 12:00 não é hora de verdade; a venda à mão continua exata", async () => {
  const tarde = "2026-12-23T18:00:00+00:00";
  banco.journey_visits = [visita("loja-a", V1, P1, tarde, { did: ["checkout"], checkout_at: tarde, whatsapp_at: tarde })];
  // 12:00 de São Paulo do mesmo dia.
  const aoMeioDia = "2026-12-23T15:00:00+00:00";
  banco.journey_sales = [venda("loja-a", P1, null, aoMeioDia)];
  assert.deepEqual(await codigos(), ["7K3F2"]);
  assert.match((await (await buscar("11900000001")).json()).nota.motivos.join(), /parou no pagamento/);

  banco.journey_sales = [venda("loja-a", P1, null, aoMeioDia, { bling_order_id: 7 })];
  assert.deepEqual(await codigos(), []);
  assert.doesNotMatch((await (await buscar("11900000001")).json()).nota.motivos.join(), /parou no pagamento/);

  // A do dia anterior não cobre o toque de hoje.
  banco.journey_sales = [venda("loja-a", P1, null, "2026-12-22T15:00:00+00:00", { bling_order_id: 7 })];
  assert.deepEqual(await codigos(), ["7K3F2"]);
});

test("por código: a venda de outra pessoa no navegador também o faz dividido", async () => {
  banco.journey_sales.push(venda("loja-a", P2, V1, "2026-11-01T12:00:00+00:00"));
  const c = await (await buscar("7K3F2")).json();
  assert.deepEqual([c.nome, c.ficha, c.compras, c.respostas], [null, null, [], []]);
  assert.match(c.aviso, /mais de uma pessoa/);
  // Venda esquecida não é prova.
  banco.journey_sales.at(-1)!.forgotten_at = "2026-11-02T12:00:00+00:00";
  assert.equal((await (await buscar("7K3F2")).json()).ficha, P1);
});

/** O aparelho V2 (duas pessoas e uma parte anônima) com um toque de cada pessoa. */
function tocarNoDividido(): void {
  banco.journey_visits = banco.journey_visits.filter((v) => v.tenant_id === "loja-a" && v.visitor_id === V2);
  for (const v of banco.journey_visits) if (v.person_id !== null) v.whatsapp_at = v.started_at;
  banco.journey_sales = [venda("loja-a", P2, null, "2026-10-05T12:00:00+00:00")];
  banco.site_captures.push({ tenant_id: "loja-a", id: id(44), phone_key: "1100000002", tags: ["saias"], created_at: "2026-10-02T12:00:00+00:00" });
}

test("lista: toque em aparelho dividido vira uma linha do aparelho, só com a parte anônima", async () => {
  tocarNoDividido();
  assert.deepEqual(await lista(), [{
    codigo: "8M4G3", quando: "2026-12-21T12:00:00+00:00", origem: "Veio de Bing",
    nota: "morno", motivo: "Morno: deixou produto na sacola, viu produto, veio nesta semana", ficha: null,
  }]);
  banco.journey_visits = banco.journey_visits.filter((v) => v.person_id !== null);
  assert.deepEqual((await lista()).map((l) => [l.origem, l.motivo, l.ficha]), [
    ["Aparelho de mais de uma pessoa", "Frio: ainda sabemos pouco", null],
  ]);
});

test("lista: se alguém do aparelho dividido comprou desde o toque, a linha sai", async () => {
  for (const compra of [
    venda("loja-a", P3, null, "2026-12-22T12:00:00+00:00"),
    venda("loja-a", null, V2, "2026-12-22T12:00:00+00:00"),
  ]) {
    semear();
    tocarNoDividido();
    banco.journey_sales.push(compra);
    assert.deepEqual(await codigos(), []);
  }
});

test("navegador de chave trocada com dono que sobrou: mostra o código de outro navegador dele, ou nada", async () => {
  banco.journey_visits = banco.journey_visits.filter((v) => v.visitor_id === V4);
  banco.journey_visits.push(visita("loja-a", V4, P1, "2026-12-23T12:00:00+00:00", { whatsapp_at: "2026-12-23T12:00:00+00:00" }));
  assert.deepEqual((await lista()).map((l) => [l.codigo, l.ficha]), [["7K3F2", P1]]);
  banco.journey_visitors.find((v) => v.id === V1)!.person_id = null;
  assert.deepEqual(await lista(), []);
});

test("telefone cadastrado de novo depois do esquecimento: as respostas antigas não voltam", async () => {
  // A pessoa de hoje nasceu em 01/10; o cadastro é de um mês antes.
  banco.site_captures[0].created_at = "2026-09-01T12:00:00+00:00";
  const c = await (await buscar("11900000001")).json();
  assert.deepEqual(c.respostas, []);
  assert.doesNotMatch(c.nota.motivos.join(), /quiz/);
  assert.doesNotMatch((await lista()).find((l) => l.ficha === P1)!.motivo, /quiz/);
  // Até 1 hora antes ainda é o cadastro que a criou.
  banco.site_captures[0].created_at = "2026-10-01T11:30:00+00:00";
  assert.deepEqual((await (await buscar("11900000001")).json()).respostas, ["vestidos", "Pra quê: Tenho loja"]);
  assert.match((await lista()).find((l) => l.ficha === P1)!.motivo, /quiz/);
});

test("código que é de anúncio e de um navegador: diz o anúncio", async () => {
  banco.journey_ad_codes.push({ tenant_id: "loja-a", code: "7K3F2", platform: "meta", campaign: "Inverno", adset: null, ad: null, ad_id: null });
  assert.deepEqual(Object.keys(await (await buscar("7K3F2")).json()), ["anuncio"]);
});
