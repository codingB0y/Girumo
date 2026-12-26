import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, mock, test } from "node:test";
import dns from "node:dns/promises";

import { DELETE, GET, POST } from "./route";
import { POST as VERIFICAR } from "./verificar/route";

/**
 * As rotas de domínio com os dois usos, contra um Supabase e uma Vercel de mentira. O banco obedece aos filtros e às
 * duas unicidades; a Vercel guarda os hosts do projeto. Nenhuma chamada sai da máquina.
 */

type Linha = Record<string, unknown> & { id: string; tenant_id: string; hostname: string; purpose: string; status: string };
const base = { verification_token: "tok", status: "active", last_error: null, checked_at: null, verified_at: "2026-12-01T00:00:00Z" };
const DE_LINKS: Linha = { ...base, id: "id-links", tenant_id: "loja-a", hostname: "links.loja-exemplo.com.br", alias_hostname: null, purpose: "links" };
const DO_SITE: Linha = { ...base, id: "id-site", tenant_id: "loja-a", hostname: "loja-exemplo.com.br", alias_hostname: "www.loja-exemplo.com.br", purpose: "site" };

const PAGINAS_DA_A = [
  { path: "/", model: "grupo-vip", status: "no_ar" }, { path: "/vip", model: "grupo-vip", status: "no_ar" },
  { path: "/perguntas", model: "quiz", status: "no_ar" }, { path: "/rascunho", model: "grupo-vip", status: "rascunho" },
  { path: "/parada", model: "grupo-vip", status: "pausada" }, { path: "/nova", model: "modelo-que-nao-existe", status: "no_ar" },
];
let noFunil: { metodo: string; filtros: Record<string, string>; corpo: unknown }[] = [];
let funilFora = false;

let linhas: Linha[] = [];
let semColunaNova = false;
let siteLigado = true;
/** `plan_features` da loja; `planoFora` = a leitura dela falha. */
let plano: string[] | null = null;
let planoFora = false;
let papel = "owner";
let hosts = new Map<string, string | null>();
let dnsTrocado = false;
let pedidosVercel: string[] = [];

const raiz = (h: string) => h.replace(/^www\./, "");
function repetida(nova: Linha): boolean {
  return linhas.some((l) =>
    l !== nova && ((l.tenant_id === nova.tenant_id && l.purpose === nova.purpose) ||
      (l.status === "active" && nova.status === "active" && raiz(l.hostname) === raiz(nova.hostname))));
}

const supabase = createServer((req, res) => {
  let bruto = "";
  req.on("data", (p: Buffer) => (bruto += p));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://supabase.falso");
    const responder = (status: number, corpo: unknown) => {
      res.statusCode = status;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(corpo));
    };
    if (url.pathname === "/auth/v1/user") return responder(200, { id: "usuario-1", email: "dono@loja.test" });
    if (url.pathname === "/rest/v1/memberships") {
      const pedida = url.searchParams.get("tenant_id")?.slice(3) ?? "loja-a";
      return responder(200, [{ tenant_id: pedida, role: papel }]);
    }
    if (url.pathname === "/rest/v1/tenant_settings") {
      if (url.searchParams.get("select") !== "plan_features") return responder(200, [{ site_enabled: siteLigado }]);
      return planoFora ? responder(500, { message: "fora" }) : responder(200, [{ plan_features: plano }]);
    }
    if (url.pathname === "/rest/v1/site_pages") return responder(200, url.searchParams.get("tenant_id") === "eq.loja-a" ? PAGINAS_DA_A : []);
    if (url.pathname === "/rest/v1/journey_pages") {
      noFunil.push({ metodo: req.method ?? "", filtros: Object.fromEntries(url.searchParams), corpo: JSON.parse(bruto) as unknown });
      return funilFora ? responder(500, { message: "fora" }) : responder(200, []);
    }
    if (url.pathname !== "/rest/v1/custom_domains") return responder(500, { message: `inesperado: ${url.pathname}` });

    // Banco ainda sem a migração: citar a coluna nova, em filtro ou no corpo, é erro.
    if (semColunaNova && /purpose|alias_hostname/.test(url.search + bruto)) return responder(400, { code: "42703", message: "column does not exist" });

    const casa = (l: Linha) => [...url.searchParams].every(([k, v]) => {
      if (v.startsWith("eq.")) return String(l[k]) === v.slice(3);
      if (v.startsWith("in.(")) return v.slice(4, -1).split(",").includes(String(l[k]));
      return true;
    });
    const objeto = String(req.headers.accept ?? "").includes("vnd.pgrst.object");
    const conflito = { code: "23505", message: "duplicate key", details: null, hint: null };
    if (req.method === "POST") {
      const nova = { id: `id-${linhas.length}-${Math.random()}`, purpose: "links", alias_hostname: null, last_error: null, checked_at: null, verified_at: null, ...JSON.parse(bruto) } as Linha;
      if (repetida(nova)) return responder(409, conflito);
      linhas.push(nova);
      return responder(201, objeto ? nova : [nova]);
    }
    const achadas = linhas.filter(casa);
    if (req.method === "PATCH") {
      const muda = JSON.parse(bruto) as Partial<Linha>;
      for (const l of achadas) {
        const antes = { ...l };
        Object.assign(l, muda);
        if (repetida(l)) return Object.assign(l, antes), responder(409, conflito);
      }
    }
    if (req.method === "DELETE") linhas = linhas.filter((l) => !achadas.includes(l));
    return responder(200, achadas);
  });
});

const fetchDeVerdade = globalThis.fetch;
/** Só a Vercel é trocada; o Supabase falso passa pelo fetch de verdade, em 127.0.0.1. */
async function fetchFalso(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.hostname === "127.0.0.1") return fetchDeVerdade(input, init);
  assert.equal(url.hostname, "api.vercel.com");
  const metodo = init?.method ?? "GET";
  const corpo = init?.body ? (JSON.parse(String(init.body)) as { name?: string; redirect?: string | null }) : {};
  const config = /^\/v6\/domains\/([^/]+)\/config$/.exec(url.pathname);
  if (config) {
    return Response.json({
      misconfigured: !dnsTrocado,
      recommendedIPv4: [{ rank: 1, value: ["203.0.113.7"] }],
      recommendedCNAME: [{ rank: 1, value: "alvo.exemplo-dns.com" }],
    });
  }
  const nome = corpo.name ?? url.pathname.split("/domains/")[1];
  if (metodo !== "GET") pedidosVercel.push(`${metodo} ${nome}`);
  if (metodo === "DELETE") {
    // Como a de verdade: não sai um host para o qual outro ainda redireciona.
    if ([...hosts.values()].includes(nome)) return Response.json({ error: { code: "domain_is_redirect" } }, { status: 409 });
    hosts.delete(nome);
    return Response.json({});
  }
  if (metodo === "GET" && !hosts.has(nome)) return Response.json({ error: { code: "not_found" } }, { status: 404 });
  if (metodo !== "GET") hosts.set(nome, corpo.redirect ?? null);
  return Response.json({ name: nome, verified: true, redirect: hosts.get(nome) });
}

before(async () => {
  await new Promise<void>((pronto) => supabase.listen(0, "127.0.0.1", pronto));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(supabase.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-falsa";
  process.env.SUPABASE_ANON_KEY = "chave-anon-falsa";
  process.env.HUBFLOW_USE_SUPABASE = "1";
  process.env.VERCEL_API_TOKEN = "token-de-teste";
  globalThis.fetch = fetchFalso as typeof fetch;
});
after(() => {
  globalThis.fetch = fetchDeVerdade;
  supabase.close();
});
const agora = Date.now.bind(Date);
let minutos = 0;
beforeEach(() => {
  // Cada teste num minuto só dele: o teto de verificações por loja não passa de um para o outro.
  minutos += 2;
  mock.method(Date, "now", () => agora() + minutos * 60_000);
  linhas = [{ ...DE_LINKS }, { ...DO_SITE }];
  hosts = new Map<string, string | null>([
    ["links.loja-exemplo.com.br", null], ["loja-exemplo.com.br", null], ["www.loja-exemplo.com.br", "loja-exemplo.com.br"],
  ]);
  [siteLigado, papel, dnsTrocado, semColunaNova, pedidosVercel] = [true, "owner", false, false, []];
  [noFunil, funilFora] = [[], false];
  [plano, planoFora] = [null, false];
});

function pedir(metodo: string, caminho: string, corpo?: unknown, loja = "loja-a"): Request {
  return new Request(`http://girumo.test/api/dominio${caminho}`, {
    method: metodo,
    headers: { authorization: "Bearer token-falso", "x-tenant-id": loja, "content-type": "application/json" },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
}
const hostnames = () => linhas.map((l) => `${l.tenant_id} ${l.hostname} ${l.status}`).sort();

test("GET: sem `uso` é o de links, igual a antes; `uso=site` é o outro; uso inventado é 400", async () => {
  const links = await (await GET(pedir("GET", ""))).json();
  assert.deepEqual(links, {
    habilitado: true,
    dominio: {
      hostname: "links.loja-exemplo.com.br", status: "active", problema: null, verificadoEm: base.verified_at,
      registros: [
        { tipo: "CNAME", nome: "links.loja-exemplo.com.br", valor: "cname.vercel-dns.com" },
        { tipo: "TXT", nome: "_girumo-verify.links.loja-exemplo.com.br", valor: "girumo-verify=tok" },
      ],
    },
  });
  const site = await (await GET(pedir("GET", "?uso=site"))).json();
  assert.deepEqual([site.dominio.hostname, site.dominio.par], ["loja-exemplo.com.br", "www.loja-exemplo.com.br"]);
  assert.equal((await GET(pedir("GET", "?uso=blog"))).status, 400);
});

test("site desligado: o cartão some e não cadastra nem verifica; os links não mudam", async () => {
  siteLigado = false;
  assert.deepEqual(await (await GET(pedir("GET", "?uso=site"))).json(), { habilitado: false, dominio: null });
  assert.equal((await POST(pedir("POST", "?uso=site", { hostname: "outra-exemplo.com.br" }))).status, 503);
  assert.equal((await VERIFICAR(pedir("POST", "/verificar?uso=site"))).status, 503);
  assert.equal((await (await GET(pedir("GET", ""))).json()).dominio.hostname, "links.loja-exemplo.com.br");
});

test("remover um não toca no outro, nem no banco nem na Vercel", async () => {
  assert.equal((await DELETE(pedir("DELETE", "?uso=site"))).status, 204);
  assert.deepEqual(hostnames(), ["loja-a links.loja-exemplo.com.br active"]);
  assert.deepEqual([...hosts.keys()], ["links.loja-exemplo.com.br"]);

  linhas.push({ ...DO_SITE });
  hosts.set("loja-exemplo.com.br", null).set("www.loja-exemplo.com.br", "loja-exemplo.com.br");
  assert.equal((await DELETE(pedir("DELETE", ""))).status, 204);
  assert.deepEqual(hostnames(), ["loja-a loja-exemplo.com.br active"]);
  assert.deepEqual([...hosts.keys()], ["loja-exemplo.com.br", "www.loja-exemplo.com.br"]);
});

test("a loja B não vê nem remove o da A", async () => {
  assert.equal((await (await GET(pedir("GET", "?uso=site", undefined, "loja-b"))).json()).dominio, null);
  assert.equal((await DELETE(pedir("DELETE", "?uso=site", undefined, "loja-b"))).status, 204);
  assert.equal(linhas.length, 2);
  assert.deepEqual(pedidosVercel, []);
});

test("do cadastro ao ativo: TXT, registros com o valor da Vercel, ativo; o de links não é tocado", async () => {
  linhas = [{ ...DE_LINKS }];
  hosts = new Map([["links.loja-exemplo.com.br", null]]);
  const txt: string[][] = [];
  const consulta = mock.method(dns, "resolveTxt", async () => txt);
  try {
    const criado = await POST(pedir("POST", "?uso=site", { hostname: "https://loja-exemplo.com.br/" }));
    assert.equal(criado.status, 201);
    const { registros } = (await criado.json()).dominio as { registros: { valor: string }[] };
    assert.equal((await POST(pedir("POST", "?uso=site", { hostname: "outra-exemplo.com.br" }))).status, 409);

    const semTxt = await (await VERIFICAR(pedir("POST", "/verificar?uso=site"))).json();
    assert.deepEqual([semTxt.dominio.problema, semTxt.desafios, pedidosVercel], ["txt", [], []]);

    txt.push([registros[0].valor]);
    const semDns = await (await VERIFICAR(pedir("POST", "/verificar?uso=site"))).json();
    assert.equal(semDns.dominio.problema, "dns");
    assert.deepEqual(semDns.desafios, [
      { tipo: "A", nome: "loja-exemplo.com.br", valor: "203.0.113.7" },
      { tipo: "CNAME", nome: "www.loja-exemplo.com.br", valor: "alvo.exemplo-dns.com" },
    ]);
    assert.equal(hosts.get("www.loja-exemplo.com.br"), "loja-exemplo.com.br");

    dnsTrocado = true;
    assert.equal((await (await VERIFICAR(pedir("POST", "/verificar?uso=site"))).json()).dominio.status, "active");
    assert.deepEqual(linhas.find((l) => l.purpose === "links"), DE_LINKS);
    assert.ok(!pedidosVercel.some((p) => p.includes("links.")));
  } finally {
    consulta.mock.restore();
  }
});

test("verificar o de links com o site pendente só mexe no de links", async () => {
  linhas = [{ ...DE_LINKS, status: "pending", verified_at: null }, { ...DO_SITE, status: "pending", verified_at: null }];
  dnsTrocado = true;
  const consulta = mock.method(dns, "resolveTxt", async () => [["girumo-verify=tok"]]);
  try {
    await VERIFICAR(pedir("POST", "/verificar"));
  } finally {
    consulta.mock.restore();
  }
  assert.deepEqual(hostnames(), ["loja-a links.loja-exemplo.com.br active", "loja-a loja-exemplo.com.br pending"]);
});

test("endereço ativo na loja A não entra na B, nem pelo par; e a B, ao desistir, não derruba o da A", async () => {
  const consulta = mock.method(dns, "resolveTxt", async () => [["girumo-verify=tok"]]);
  try {
    assert.equal((await POST(pedir("POST", "?uso=site", { hostname: "www.loja-exemplo.com.br" }, "loja-b"))).status, 201);
    linhas[2].verification_token = "tok";
    dnsTrocado = true;
    const r = await (await VERIFICAR(pedir("POST", "/verificar?uso=site", undefined, "loja-b"))).json();
    assert.deepEqual([r.dominio.status, r.dominio.problema], ["pending", "em-uso"]);
    assert.equal((await DELETE(pedir("DELETE", "?uso=site", undefined, "loja-b"))).status, 204);
  } finally {
    consulta.mock.restore();
  }
  assert.deepEqual(pedidosVercel, []);
  assert.equal(hosts.size, 3);
  assert.equal(linhas.length, 2);
});

test("operador não cadastra, não verifica e não remove o do site", async () => {
  papel = "operator";
  assert.equal((await POST(pedir("POST", "?uso=site", { hostname: "x-exemplo.com.br" }))).status, 403);
  assert.equal((await VERIFICAR(pedir("POST", "/verificar?uso=site"))).status, 403);
  assert.equal((await DELETE(pedir("DELETE", "?uso=site"))).status, 403);
  assert.equal(linhas.length, 2);
});

test("a verificação só grava na linha que ela conferiu", async () => {
  for (const [uso, meu, trocado] of [
    ["", "links.meu-exemplo.com.br", "links.outra-exemplo.com.br"],
    ["?uso=site", "meu-exemplo.com.br", "outra-exemplo.com.br"],
  ]) {
    linhas = [];
    dnsTrocado = true;
    const criado = await (await POST(pedir("POST", uso, { hostname: meu }))).json();
    const txt = (criado.dominio.registros as { tipo: string; valor: string }[]).find((r) => r.tipo === "TXT")!.valor;
    const consulta = mock.method(dns, "resolveTxt", async () => {
      assert.equal((await DELETE(pedir("DELETE", uso))).status, 204);
      assert.equal((await POST(pedir("POST", uso, { hostname: trocado }))).status, 201);
      return [[txt]];
    });
    try {
      await VERIFICAR(pedir("POST", `/verificar${uso}`));
    } finally {
      consulta.mock.restore();
    }
    assert.deepEqual(linhas.map((l) => [l.hostname, l.status, l.last_error]), [[trocado, "pending", null]]);
  }
});

test("deploy antes da migração: cadastrar, verificar e remover o domínio de links funcionam", async () => {
  semColunaNova = true;
  dnsTrocado = true;
  linhas = [];
  const criado = await POST(pedir("POST", "", { hostname: "links.loja-exemplo.com.br" }));
  assert.equal(criado.status, 201);
  const txt = (await criado.json()).dominio.registros[1].valor as string;
  const consulta = mock.method(dns, "resolveTxt", async () => [[txt]]);
  try {
    assert.equal((await (await VERIFICAR(pedir("POST", "/verificar"))).json()).dominio.status, "active");
  } finally {
    consulta.mock.restore();
  }
  assert.equal((await DELETE(pedir("DELETE", ""))).status, 204);
  assert.deepEqual(linhas, []);
});

test("links em `www` com o site pendente: o redirecionamento do par sai antes de os links ativarem", async () => {
  linhas = [{ ...DO_SITE, status: "pending", last_error: "dns" }, { ...DE_LINKS, hostname: "www.loja-exemplo.com.br", status: "pending" }];
  dnsTrocado = true;
  const consulta = mock.method(dns, "resolveTxt", async () => [["girumo-verify=tok"]]);
  try {
    assert.equal((await (await VERIFICAR(pedir("POST", "/verificar"))).json()).dominio.status, "active");
    assert.equal(hosts.get("www.loja-exemplo.com.br"), null);
    // E o site, agora, não toma o endereço de volta.
    assert.equal((await (await VERIFICAR(pedir("POST", "/verificar?uso=site"))).json()).dominio.problema, "em-uso");
    assert.equal(hosts.get("www.loja-exemplo.com.br"), null);
  } finally {
    consulta.mock.restore();
  }
});

test("links pendente em `www` com o site ATIVO: em-uso, e o redirecionamento do site fica", async () => {
  linhas = [{ ...DO_SITE }, { ...DE_LINKS, hostname: "www.loja-exemplo.com.br", status: "pending" }];
  dnsTrocado = true;
  const consulta = mock.method(dns, "resolveTxt", async () => [["girumo-verify=tok"]]);
  try {
    assert.equal((await (await VERIFICAR(pedir("POST", "/verificar"))).json()).dominio.problema, "em-uso");
  } finally {
    consulta.mock.restore();
  }
  assert.equal(hosts.get("www.loja-exemplo.com.br"), "loja-exemplo.com.br");
});

test("teto de verificações por loja: 429 sem ir à Vercel, e a outra loja não é afetada", async () => {
  linhas = [{ ...DE_LINKS, status: "pending" }, { ...DE_LINKS, id: "id-b", tenant_id: "loja-b", hostname: "links.outra-exemplo.com.br", status: "pending" }];
  const consulta = mock.method(dns, "resolveTxt", async () => []);
  try {
    for (let i = 0; i < 10; i++) assert.equal((await VERIFICAR(pedir("POST", "/verificar"))).status, 200);
    assert.equal((await VERIFICAR(pedir("POST", "/verificar"))).status, 429);
    assert.equal(consulta.mock.callCount(), 10);
    assert.equal((await VERIFICAR(pedir("POST", "/verificar", undefined, "loja-b"))).status, 200);
  } finally {
    consulta.mock.restore();
  }
});

test("ao ativar o domínio do site, as páginas no ar entram no funil com o host novo; funil corrigido pela loja não é tocado", async (t) => {
  const pendente = { ...DO_SITE, status: "pending", verified_at: null };
  const ativar = async () => {
    linhas = [{ ...DE_LINKS }, { ...pendente }];
    dnsTrocado = true;
    t.mock.method(dns, "resolveTxt", async () => [["girumo-verify=tok"]]);
    return (await (await VERIFICAR(pedir("POST", "/verificar?uso=site"))).json()).dominio.status;
  };
  assert.equal(await ativar(), "active");
  const gravadas = noFunil.filter((c) => c.metodo === "POST").flatMap((c) => c.corpo as Record<string, string>[]);
  assert.deepEqual(gravadas.map((l) => [l.tenant_id, l.host, l.path, l.funnel, l.source]), [
    ["loja-a", "loja-exemplo.com.br", "/", "vip", "modelo"],
    ["loja-a", "loja-exemplo.com.br", "/vip", "vip", "modelo"],
    ["loja-a", "loja-exemplo.com.br", "/perguntas", "quiz", "modelo"],
  ]);
  for (const c of noFunil.filter((x) => x.metodo === "PATCH")) assert.equal(c.filtros.source, "in.(auto,modelo)");

  // Funil fora não desfaz a ativação.
  t.mock.method(console, "error", () => {});
  funilFora = true;
  assert.equal(await ativar(), "active");
});

// ---- trava do site completo (planos P, M e G) ----

const RECUSA = { code: "fora_do_plano", size: "m", error: "Site completo vem no plano M." };

test("plano: loja de antes e quem tem o site respondem igual", async () => {
  const antes = await (await GET(pedir("GET", "?uso=site"))).text();
  plano = ["full_site"];
  assert.equal(await (await GET(pedir("GET", "?uso=site"))).text(), antes);
  assert.doesNotMatch(antes, /foraDoPlano/);
  linhas = [];
  assert.equal((await POST(pedir("POST", "?uso=site", { hostname: "nova-exemplo.com.br" }))).status, 201);
});

test("plano: no P não cadastra nem verifica o do site; o já ativo responde como hoje e remover passa", async () => {
  plano = [];
  const lido = await (await GET(pedir("GET", "?uso=site"))).json();
  assert.deepEqual([lido.habilitado, lido.foraDoPlano, lido.dominio.status], [true, "m", "active"]);
  assert.equal((await VERIFICAR(pedir("POST", "/verificar?uso=site"))).status, 200);

  linhas = [{ ...DE_LINKS }, { ...DO_SITE, status: "pending", verified_at: null }];
  const recusado = await VERIFICAR(pedir("POST", "/verificar?uso=site"));
  assert.equal(recusado.status, 403);
  assert.deepEqual(await recusado.json(), RECUSA);
  assert.deepEqual([pedidosVercel, linhas[1].status, linhas[1].checked_at], [[], "pending", null]);
  assert.equal((await DELETE(pedir("DELETE", "?uso=site"))).status, 204);

  const cadastro = await POST(pedir("POST", "?uso=site", { hostname: "nova-exemplo.com.br" }));
  assert.equal(cadastro.status, 403);
  assert.deepEqual(await cadastro.json(), RECUSA);
  assert.deepEqual(hostnames(), ["loja-a links.loja-exemplo.com.br active"]);

  papel = "operator";
  assert.doesNotMatch(await (await POST(pedir("POST", "?uso=site", {}))).text(), /fora_do_plano/);
  papel = "owner";
  siteLigado = false;
  assert.equal((await POST(pedir("POST", "?uso=site", {}))).status, 503);
});

test("plano: os links não consultam o plano", async () => {
  planoFora = true;
  assert.equal((await GET(pedir("GET", ""))).status, 200);
  linhas = [];
  assert.equal((await POST(pedir("POST", "", { hostname: "links.nova-exemplo.com.br" }))).status, 201);
  assert.notEqual((await VERIFICAR(pedir("POST", "/verificar"))).status, 500);
  assert.equal((await DELETE(pedir("DELETE", ""))).status, 204);
});

test("plano: sem ler a lista, 500 e nada gravado", async (t) => {
  t.mock.method(console, "error", () => {});
  planoFora = true;
  linhas = [{ ...DO_SITE, status: "pending", verified_at: null }];
  assert.equal((await GET(pedir("GET", "?uso=site"))).status, 500);
  assert.equal((await VERIFICAR(pedir("POST", "/verificar?uso=site"))).status, 500);
  linhas = [];
  assert.equal((await POST(pedir("POST", "?uso=site", { hostname: "nova-exemplo.com.br" }))).status, 500);
  assert.deepEqual([linhas, pedidosVercel], [[], []]);
});
