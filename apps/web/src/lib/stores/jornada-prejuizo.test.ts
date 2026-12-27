import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import { HREF_DA_FONTE } from "@/lib/jornada/fonte-parada";
import { abrir, chaveDeIntegracoes } from "@/lib/security/secret-box";

import { avisarPrejuizos } from "./jornada-prejuizo";

/**
 * Os avisos de prejuízo contra um PostgREST de mentira que aplica os filtros, a ordem e a paginação de cada consulta:
 * quem esquecer o `tenant_id` lê a loja B, e o teste vê. Relógio: `AGORA` (quinta, 09:00 em São Paulo). Dados inventados.
 */

const AGORA = new Date("2026-12-24T12:00:00Z");
const D = 86_400_000;
const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const OUTRA = "bbbbbbbb-0000-4000-8000-000000000002";
const CHAVE = Buffer.alloc(32, 7).toString("base64");

const ha = (dias: number) => new Date(AGORA.getTime() - dias * D).toISOString();
/** Meio-dia de São Paulo, `n` dias antes de hoje (24/12). */
const dia = (n: number) => new Date(Date.parse("2026-12-24T15:00:00Z") - n * D).toISOString();
const data = (n: number) => dia(n).slice(0, 10);

type Linha = Record<string, unknown>;
type Chamada = { metodo: string; tabela: string; url: URL; corpo: unknown };

const chamadas: Chamada[] = [];
let banco: Record<string, Linha[]> = {};
let quebradas: string[] = [];
let ids = 0;

const listaDe = (t: string) => t.slice(1, -1).split(",").map((s) => s.replace(/^"|"$/g, ""));
const padrao = (p: string) => new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/[*%]/g, ".*")}$`);

function casa(v: unknown, filtro: string): boolean {
  const [op, ...resto] = filtro.split(".");
  const alvo = resto.join(".");
  const nulo = v === null || v === undefined;
  if (op === "not") return !casa(v, alvo);
  if (op === "is") return nulo;
  if (nulo) return false;
  if (op === "eq") return String(v) === alvo;
  if (op === "neq") return String(v) !== alvo;
  if (op === "in") return listaDe(alvo).includes(String(v));
  if (op === "like") return padrao(alvo).test(String(v));
  if (op === "cs") return listaDe(alvo).every((x) => (v as string[]).includes(x));
  const [a, b] = typeof v === "number" ? [v, Number(alvo)] : [Date.parse(String(v)) || String(v), Date.parse(alvo) || alvo];
  if (op === "gt") return a > b;
  if (op === "gte") return a >= b;
  if (op === "lt") return a < b;
  if (op === "lte") return a <= b;
  throw new Error(`filtro desconhecido: ${filtro}`);
}

function filtrar(linhas: Linha[], url: URL): Linha[] {
  let r = linhas;
  for (const [coluna, valor] of url.searchParams) {
    if (["select", "order", "limit", "offset"].includes(coluna) || coluna.includes(".")) continue;
    if (coluna === "or") {
      const partes = valor.slice(1, -1).split(",").map((p) => [p.slice(0, p.indexOf(".")), p.slice(p.indexOf(".") + 1)]);
      r = r.filter((l) => partes.some(([c, f]) => casa(l[c], f)));
    } else r = r.filter((l) => casa(l[coluna], valor));
  }
  const ordem = url.searchParams.get("order")?.split(",").map((o) => o.split("."));
  if (ordem) {
    r = [...r].sort((a, b) => {
      for (const [col, sentido] of ordem) {
        const c = String(a[col]).localeCompare(String(b[col])) * (sentido === "desc" ? -1 : 1);
        if (c) return c;
      }
      return 0;
    });
  }
  const de = Number(url.searchParams.get("offset") ?? 0);
  // Como o PostgREST: nunca mais de 1000, sem erro.
  return r.slice(de, de + Math.min(Number(url.searchParams.get("limit") ?? 1000), 1000));
}

type Parametros = Record<string, string> & { p_numeros: string[]; p_textos: string[] };
function rpc(funcao: string, p: Parametros): unknown {
  if (funcao === "journey_spend") {
    return banco.gasto.filter((g) => g.tenant_id === p.p_tenant && g.day === p.p_de && g.day === p.p_ate);
  }
  if (funcao === "journey_spend_conversations") {
    return banco.conversas.filter((c) => c.tenant_id === p.p_tenant && String(c.day) >= p.p_de && String(c.day) <= p.p_ate);
  }
  // Decide o primeiro número conhecido (o anúncio com gasto ou o conjunto de `ad_match`); sem ele, o texto.
  if (funcao === "journey_rel_match") {
    const conhecidos = new Map<unknown, unknown>([
      ...banco.gasto.filter((g) => g.tenant_id === p.p_tenant).map((g) => [g.ad_id, g.campaign] as const),
      ...banco.ad_match.filter((m) => m.tenant_id === p.p_tenant && m.conjunto).map((m) => [m.conjunto, m.campanha] as const),
    ]);
    const porTexto = (texto: string) => banco.ad_match.find((m) => m.tenant_id === p.p_tenant && m.texto && m.texto === texto)?.campanha ?? null;
    const pares = new Map(p.p_numeros.map((numeros, i) => [JSON.stringify([numeros, p.p_textos[i]]), { numeros, texto: p.p_textos[i] }]));
    return [...pares.values()].map(({ numeros, texto }) => {
      const numero = numeros.split("|").find((n) => conhecidos.has(n)) ?? "";
      return { numeros, texto, numero, campanha: numero ? conhecidos.get(numero) : porTexto(texto) };
    });
  }
  throw new Error(funcao);
}

const supabase = createServer((req, res) => {
  let bruto = "";
  req.on("data", (p: Buffer) => (bruto += p));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://supabase.falso");
    const c = { metodo: req.method ?? "", tabela: url.pathname.replace("/rest/v1/", ""), url, corpo: bruto ? JSON.parse(bruto) : undefined };
    chamadas.push(c);
    const json = (status: number, corpo?: unknown) => {
      if (corpo !== undefined) res.setHeader("Content-Type", "application/json");
      res.statusCode = status;
      res.end(corpo === undefined ? undefined : JSON.stringify(corpo));
    };
    if (quebradas.includes(c.tabela)) return json(500, { code: "57014", message: "timeout" });
    if (c.tabela.startsWith("rpc/")) {
      const dados = rpc(c.tabela.slice(4), c.corpo as Parametros);
      return json(200, Array.isArray(dados) ? filtrar(dados as Linha[], url) : dados);
    }
    const linhas = (banco[c.tabela] ??= []);
    if (c.metodo === "GET") return json(200, filtrar(linhas, url));
    if (c.metodo === "HEAD") {
      const todas = new URL(url);
      todas.searchParams.delete("limit");
      let n = filtrar(linhas, todas).length;
      // A contagem não sofre o teto de 1000.
      if (n === 1000) n = linhas.filter((l) => filtrar([l], todas).length).length;
      res.setHeader("content-range", `*/${n}`);
      return json(200);
    }
    if (c.metodo === "POST") {
      linhas.push(...([c.corpo].flat() as Linha[]).map((l) => ({ id: `n${++ids}`, read_at: null, ...l })));
      return json(201);
    }
    const alvo = new Set(filtrar(linhas, url));
    if (c.metodo === "PATCH") {
      for (const l of alvo) Object.assign(l, c.corpo);
      return json(204);
    }
    if (c.metodo === "DELETE") {
      banco[c.tabela] = linhas.filter((l) => !alvo.has(l));
      return json(204);
    }
    return json(500, { message: "inesperado" });
  });
});

before(async () => {
  await new Promise<void>((ok) => supabase.listen(0, "127.0.0.1", ok));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(supabase.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
});
after(() => supabase.close());

const visita = (muda: Linha = {}): Linha => ({
  id: `v${++ids}`, tenant_id: LOJA, ad_id: null, kind: "organico", started_at: dia(10), surface: "site", did: ["pagina"],
  contact_at: null, whatsapp_at: null, checkout_at: null, landing_host: "loja-exemplo.com.br", landing_path: "/", products: [],
  origin: "etiqueta", ...muda,
});
const doAnuncio = (adId: string, muda: Linha = {}) => visita({ ad_id: adId, kind: "pago", ...muda });

/** Um anúncio com `cost` em cada um dos três dias fechados e uma visita (de anteontem) que o torna mensurável. */
function anuncio(adId: string, muda: { custos?: number[]; campanha?: string; nome?: string; plataforma?: string } = {}) {
  const { custos = [20, 20, 20], campanha = "Natal", nome = `Anúncio ${adId}`, plataforma = "meta" } = muda;
  custos.forEach((cost, i) => {
    if (cost) banco.gasto.push({ tenant_id: LOJA, day: data(i + 1), platform: plataforma, campaign: campanha, ad_id: adId, ad: nome, cost });
  });
  banco.journey_visits.push(doAnuncio(adId, { started_at: dia(2) }));
}

function venda(diasAtras: number, adId: string | null, muda: Linha = {}) {
  banco.journey_sales.push({
    id: `s${++ids}`, tenant_id: LOJA, status: "paga", sold_at: dia(diasAtras), credited_at: dia(diasAtras),
    journey_sale_credits: adId ? [{ tenant_id: LOJA, ad_id: adId, campaign: "Natal" }] : [], ...muda,
  });
}
/**
 * A loja que já vendeu por anúncio antes (sem isso, "sem venda" não quer dizer nada) e cujas vendas seguem chegando: há
 * uma sem anúncio desde D-3.
 */
const vendiaPorAnuncio = (n = 5) => {
  venda(2, null);
  for (let i = 0; i < n; i++) venda(5 + i, "999");
};

beforeEach(() => {
  chamadas.length = 0;
  quebradas = [];
  process.env.INTEGRATIONS_ENCRYPTION_KEY = CHAVE;
  banco = {
    journey_sites: [{ tenant_id: LOJA, created_at: ha(90), muted_alerts: {} }, { tenant_id: OUTRA, created_at: ha(90), muted_alerts: {} }],
    journey_visits: [visita({ started_at: ha(60) }), visita({ tenant_id: OUTRA, started_at: ha(60) })],
    notifications: [], gasto: [], conversas: [], ad_match: [],
    ad_accounts: [{ tenant_id: LOJA, platform: "meta", counts: true, last_sync_at: ha(0.1) }],
    journey_sales: [], ad_spend_daily: [], journey_pages: [], site_pages: [], site_settings: [{ tenant_id: LOJA, slug: "loja-exemplo" }],
    custom_domains: [], store_products: [], store_product_sync: [],
  };
});

const rodar = () => avisarPrejuizos(LOJA, AGORA);
const avisos = () => banco.notifications as { id: string; tenant_id: string; title: string; body: string; href: string; read_at: string | null }[];
const tipos = () => avisos().map((a) => `${new URL(a.href, "http://x").searchParams.get("aviso")}:${new URL(a.href, "http://x").searchParams.get("obj")}`).sort();
const corpo = (a: { body: string; href: string }) => {
  const tipo = new URL(a.href, "http://x").searchParams.get("aviso");
  return a.body.startsWith("v1.") ? abrir(a.body, `aviso:${LOJA}:${tipo}`, chaveDeIntegracoes()!) : a.body;
};

// ── Carência ───────────────────────────────────────────────────────────────

test("nos 14 primeiros dias, ou sem visita medida, nada acontece", async () => {
  anuncio("111");
  vendiaPorAnuncio();
  banco.journey_sites[0].created_at = ha(13);
  assert.equal(await rodar(), 0);
  banco.journey_sites[0].created_at = ha(90);
  banco.journey_visits = [doAnuncio("111", { started_at: dia(13) }), visita({ started_at: ha(60), origin: "retroativo" })];
  assert.equal(await rodar(), 0);
  assert.deepEqual(avisos(), []);
});

// ── Gasto sem venda ────────────────────────────────────────────────────────

test("gasto sem venda: avisa uma vez, com o corpo selado e o valor dentro dele", async () => {
  anuncio("111", { nome: "Vitrine" });
  vendiaPorAnuncio();
  assert.equal(await rodar(), 1);
  const [a] = avisos();
  assert.equal(a.href, "/painel/resultados?periodo=7d&por=campanha&aviso=gasto_sem_venda&obj=meta-111");
  assert.equal(a.title, "Anúncio gastando sem venda");
  assert.match(a.body, /^v1\./);
  assert.equal(corpo(a), "Vitrine gastou R$ 60 em 3 dias e nenhuma venda foi ligada a ele.");
  a.read_at = ha(0);
  chamadas.length = 0;
  assert.equal(await rodar(), 0);
  assert.deepEqual(chamadas.filter((c) => c.tabela === "notifications" && c.metodo !== "GET"), [], "nada mudou, nada gravado");
  assert.equal(avisos()[0].read_at, ha(0));
});

test("gasto sem venda: cada limite", async () => {
  const casos: [string, () => void, boolean][] = [
    ["R$ 49,99", () => anuncio("111", { custos: [16.66, 16.66, 16.67] }), false],
    ["R$ 50", () => anuncio("111", { custos: [16.66, 16.66, 16.68] }), true],
    ["um dia sem gasto", () => anuncio("111", { custos: [40, 0, 40] }), false],
    ["venda ligada ao anúncio", () => (anuncio("111"), venda(1, "111")), false],
    ["venda cancelada não conta como ligada", () => (anuncio("111"), venda(1, "111", { status: "cancelada" })), true],
    ["venda de D-3 à 00:00 de São Paulo", () => (anuncio("111"), venda(0, "111", { sold_at: "2026-12-21T03:00:00Z" })), false],
    ["venda de D-4 às 23:59 de São Paulo", () => (anuncio("111"), venda(0, "111", { sold_at: "2026-12-21T02:59:00Z" })), true],
    ["sem visita desde D-3 não dá para medir", () => (anuncio("111"), (banco.journey_visits.at(-1)!.started_at = dia(4))), false],
    ["visita à 00:00 de D-3 mede", () => (anuncio("111"), (banco.journey_visits.at(-1)!.started_at = "2026-12-21T03:00:00Z")), true],
  ];
  for (const [nome, montar, avisa] of casos) {
    banco.gasto = [];
    banco.notifications = [];
    banco.journey_sales = [];
    banco.journey_visits = [visita({ started_at: ha(60) })];
    vendiaPorAnuncio();
    montar();
    await rodar();
    assert.equal(tipos().length, avisa ? 1 : 0, nome);
  }
});

test("loja com 4 vendas de anúncio nos 30 dias antes não recebe; com 5, recebe", async () => {
  anuncio("111");
  vendiaPorAnuncio(4);
  venda(8, null); // sem anúncio não conta
  await rodar();
  assert.deepEqual(tipos(), []);
  venda(9, "999");
  await rodar();
  assert.deepEqual(tipos(), ["gasto_sem_venda:meta-111"]);
});

test("nenhuma venda de origem nenhuma desde D-3: não dá para julgar, nem abre nem apaga", async () => {
  anuncio("111");
  vendiaPorAnuncio();
  const [recente] = banco.journey_sales.splice(0, 1);
  await rodar();
  assert.deepEqual(tipos(), []);
  banco.journey_sales.push({ ...recente, status: "cancelada" });
  await rodar();
  assert.deepEqual(tipos(), [], "cancelada não prova que as vendas chegam");
  banco.journey_sales.push(recente);
  await rodar();
  assert.equal(tipos().length, 1);
  banco.journey_sales = banco.journey_sales.filter((v) => v.sold_at !== recente.sold_at);
  await rodar();
  assert.equal(tipos().length, 1);
});

test("quem já está no aviso fica até a soma cair de R$ 40; entrar continua em R$ 50", async () => {
  for (const [tipo, montar] of [["gasto_sem_venda", () => (anuncio("111"), vendiaPorAnuncio())], ["gasto_sem_contato", () => lojaDeGrupo()]] as const) {
    banco.gasto = [];
    banco.notifications = [];
    banco.journey_sales = [];
    banco.journey_visits = [visita({ started_at: ha(60) })];
    montar();
    const somar = (total: number) => banco.gasto.forEach((g, i) => (g.cost = i ? 13 : total - 26));
    somar(45);
    await rodar();
    assert.deepEqual(tipos(), [], `${tipo}: 45 não entra`);
    somar(50);
    await rodar();
    somar(40);
    await rodar();
    assert.deepEqual(tipos(), [`${tipo}:meta-111`], `${tipo}: 40 fica`);
    somar(39.99);
    await rodar();
    assert.deepEqual(tipos(), [], `${tipo}: 39,99 sai`);
  }
});

test("venda sem crédito calculado na janela: não dá para julgar, nem abre nem apaga", async () => {
  anuncio("111");
  vendiaPorAnuncio();
  venda(1, null, { credited_at: null });
  await rodar();
  assert.deepEqual(tipos(), []);
  banco.journey_sales.pop();
  await rodar();
  venda(1, null, { credited_at: null });
  anuncio("222");
  banco.gasto = [];
  await rodar();
  assert.deepEqual(tipos(), [], "sem gasto lido não há candidato: o problema acabou");
});

test("venda ligada só à campanha tira todos os anúncios dela, numa consulta só", async () => {
  anuncio("111");
  anuncio("222", { campanha: "Verão" });
  vendiaPorAnuncio();
  const credito = { tenant_id: LOJA, ad_id: null, campaign: "natal-link" };
  venda(1, null, { journey_sale_credits: [credito] });
  venda(2, null, { journey_sale_credits: [credito] });
  banco.ad_match = [{ tenant_id: LOJA, texto: "natal-link", campanha: "Natal" }];
  await rodar();
  assert.deepEqual(tipos(), ["gasto_sem_venda:meta-222"]);
  assert.equal(chamadas.filter((c) => c.tabela === "rpc/journey_rel_match").length, 1);
});

test("venda ligada pelo número do conjunto tira os anúncios da campanha dele, mesmo com outro texto no link", async () => {
  anuncio("111");
  anuncio("222", { campanha: "Verão" });
  vendiaPorAnuncio();
  const conjunto = "120210000000000021";
  venda(1, null, { journey_sale_credits: [{ tenant_id: LOJA, ad_id: null, adset: conjunto, campaign: "texto-do-link" }] });
  venda(2, null, { journey_sale_credits: [{ tenant_id: LOJA, ad_id: null, adset: conjunto, campaign: null }] });
  banco.ad_match = [{ tenant_id: LOJA, conjunto, campanha: "Natal" }];
  await rodar();
  assert.deepEqual(tipos(), ["gasto_sem_venda:meta-222"]);
});

test("número que a plataforma não conhece não é um anúncio: a venda vale para a campanha do conjunto ou do texto", async () => {
  anuncio("111");
  anuncio("222", { campanha: "Verão" });
  anuncio("333", { campanha: "Inverno" });
  vendiaPorAnuncio();
  const conjunto = "120210000000000021";
  const credito = { tenant_id: LOJA, ad_id: "7891234567890", campaign: "texto-do-link" };
  venda(1, null, { journey_sale_credits: [{ ...credito, adset: conjunto }] });
  venda(1, null, { journey_sale_credits: [{ ...credito, adset: "Público amplo", campaign: "verao-link" }] });
  banco.ad_match = [{ tenant_id: LOJA, conjunto, campanha: "Natal" }, { tenant_id: LOJA, texto: "verao-link", campanha: "Verão" }];
  await rodar();
  assert.deepEqual(tipos(), ["gasto_sem_venda:meta-333"]);
  const { p_numeros } = chamadas.find((c) => c.tabela === "rpc/journey_rel_match")!.corpo as Parametros;
  assert.deepEqual(p_numeros, [`7891234567890|${conjunto}`, "7891234567890"], "nome de conjunto não vai");
});

test("venda ligada a um anúncio conhecido não tira os outros da campanha dele", async () => {
  anuncio("111");
  anuncio("222");
  vendiaPorAnuncio();
  venda(1, null, { journey_sale_credits: [{ tenant_id: LOJA, ad_id: "111", adset: "120210000000000021", campaign: "Natal" }] });
  banco.ad_match = [{ tenant_id: LOJA, conjunto: "120210000000000021", campanha: "Natal" }];
  await rodar();
  assert.deepEqual(tipos(), ["gasto_sem_venda:meta-222"]);
});

test("gasto não lido hoje, ou aviso de fonte parada aberto: nem abre nem apaga", async () => {
  anuncio("111");
  vendiaPorAnuncio();
  banco.ad_accounts[0].last_sync_at = "2026-12-24T02:59:00Z"; // 23:59 de ontem em São Paulo
  await rodar();
  assert.deepEqual(tipos(), []);
  banco.ad_accounts[0].last_sync_at = "2026-12-24T03:00:00Z";
  await rodar();
  assert.equal(tipos().length, 1);
  banco.ad_accounts[0].last_sync_at = ha(2);
  banco.gasto = [];
  await rodar();
  assert.equal(tipos().length, 1, "conta sem leitura: o aviso fica");
  banco.ad_accounts[0].last_sync_at = ha(0.1);
  banco.notifications.push({ id: "f", tenant_id: LOJA, type: "warning", title: "x", body: "x", href: HREF_DA_FONTE.bling });
  await rodar();
  assert.equal(avisos().length, 2, "fonte parada: o aviso de venda fica");
});

test("conta parada antes de D-3: ignorada se outra foi lida hoje; sozinha, o aviso é limpo", async () => {
  anuncio("111");
  vendiaPorAnuncio();
  banco.ad_accounts.push({ tenant_id: LOJA, platform: "meta", counts: true, last_sync_at: "2026-12-21T02:59:00Z" });
  await rodar();
  assert.equal(tipos().length, 1, "a velha é ignorada");
  banco.ad_accounts.shift();
  banco.gasto = [];
  banco.ad_accounts[0].last_sync_at = "2026-12-21T03:00:00Z"; // atrasada um ou dois dias
  await rodar();
  assert.equal(tipos().length, 1, "atraso de um ou dois dias: fica");
  banco.ad_accounts[0].last_sync_at = "2026-12-21T02:59:00Z";
  await rodar();
  assert.deepEqual(tipos(), [], "parada antes de D-3: sai");
});

test("plataforma parada antes de D-3 sai do aviso mesmo com linhas de gasto; a outra fica", async () => {
  anuncio("111");
  anuncio("222", { plataforma: "google" });
  vendiaPorAnuncio();
  banco.ad_accounts.push({ tenant_id: LOJA, platform: "google", counts: true, last_sync_at: ha(0.1) });
  await rodar();
  assert.deepEqual(tipos(), ["gasto_sem_venda:google-222,meta-111"]);
  banco.ad_accounts[1].last_sync_at = ha(10);
  await rodar();
  assert.deepEqual(tipos(), ["gasto_sem_venda:meta-111"]);
});

test("conta que não entra na soma não segura o julgamento", async () => {
  anuncio("111");
  vendiaPorAnuncio();
  banco.ad_accounts.push({ tenant_id: LOJA, platform: "meta", counts: false, last_sync_at: null });
  await rodar();
  assert.equal(tipos().length, 1);
});

test("sem a chave de cifra o corpo vai sem valor", async () => {
  delete process.env.INTEGRATIONS_ENCRYPTION_KEY;
  anuncio("111", { nome: "Vitrine" });
  vendiaPorAnuncio();
  await rodar();
  assert.equal(avisos()[0].body, "Vitrine gastou nos últimos 3 dias e nenhuma venda foi ligada a ele.");
});

// ── Gasto sem contato (loja de grupo) ──────────────────────────────────────

/** Loja que vende por grupo: os anúncios se medem por contato. */
function lojaDeGrupo(contatosAntes = 5) {
  anuncio("111", { nome: "Grupo VIP" });
  banco.journey_visits.at(-1)!.surface = "link";
  for (let i = 0; i < contatosAntes; i++) banco.journey_visits.push(doAnuncio("999", { started_at: dia(5 + i), did: ["grupo"] }));
}

test("anúncio de grupo se mede por contato, e não por venda", async () => {
  lojaDeGrupo();
  vendiaPorAnuncio();
  await rodar();
  assert.deepEqual(tipos(), ["gasto_sem_contato:meta-111"]);
  assert.equal(corpo(avisos()[0]), "Grupo VIP gastou R$ 60 em 3 dias e nenhum contato novo foi ligado a ele.");
});

test("gasto sem contato: 4 contatos antes não avisa; um contato na janela apaga", async () => {
  lojaDeGrupo(4);
  await rodar();
  assert.deepEqual(tipos(), []);
  banco.journey_visits.push(doAnuncio("999", { started_at: dia(9), whatsapp_at: dia(9) }));
  await rodar();
  assert.equal(tipos().length, 1);
  banco.journey_visits.push(doAnuncio("111", { started_at: dia(0), surface: "link", contact_at: dia(0) }));
  await rodar();
  assert.deepEqual(tipos(), []);
});

test("etiqueta parada: anúncio de contato medido por ela não se julga; o que entra em página da Girumo, sim", async () => {
  const parada = () => banco.notifications.push({ id: "f", tenant_id: LOJA, type: "warning", title: "x", body: "x", href: HREF_DA_FONTE.site });
  lojaDeGrupo();
  // Entra pela página do grupo no site da loja: quem a mede é a etiqueta.
  Object.assign(banco.journey_visits.find((v) => v.ad_id === "111")!, { surface: "site", landing_path: "/vip" });
  banco.journey_pages = [{ tenant_id: LOJA, host: "loja-exemplo.com.br", path: "/vip", funnel: "vip", source: "auto", ignored: false }];
  parada();
  await rodar();
  assert.equal(avisos().length, 1, "não abre");
  banco.notifications = [];
  await rodar();
  parada();
  banco.gasto = [];
  banco.gasto.push({ tenant_id: LOJA, day: data(1), platform: "meta", campaign: "Natal", ad_id: "111", ad: "Grupo VIP", cost: 1 });
  await rodar();
  assert.equal(avisos().length, 2, "nem apaga");
  for (const muda of [{ surface: "pagina" }, { origin: "servidor", surface: "link" }]) {
    banco.notifications = [];
    banco.gasto = [];
    banco.journey_visits = [visita({ started_at: ha(60) })];
    lojaDeGrupo();
    Object.assign(banco.journey_visits.find((v) => v.ad_id === "111")!, muda, { did: ["grupo"], started_at: dia(4) });
    banco.journey_visits.push(doAnuncio("111", { started_at: dia(2), ...muda }));
    parada();
    await rodar();
    assert.equal(avisos().length, 2, JSON.stringify(muda));
  }
});

// ── Conversas que a Meta informa ───────────────────────────────────────────

function conversa(diasAtras: number, adId: string | null, conversations: number, muda: Linha = {}) {
  banco.conversas.push({
    tenant_id: LOJA, day: data(diasAtras), platform: "meta", campaign_id: "c1", ad_id: adId, conversations, ...muda,
  });
}
const leiturasDeConversa = () => chamadas.filter((c) => c.tabela === "rpc/journey_spend_conversations").length;

test("anúncio com tantas conversas quantas visitas sai do gasto sem venda; com uma a menos, fica", async () => {
  anuncio("111");
  anuncio("222");
  // A visita que `anuncio` põe é de anteontem; mais duas em cada um: três na janela.
  for (const ad of ["111", "222"]) for (const n of [1, 3]) banco.journey_visits.push(doAnuncio(ad, { started_at: dia(n) }));
  // Visita de hoje e de D-4 não entram na conta.
  banco.journey_visits.push(doAnuncio("111", { started_at: dia(0) }), doAnuncio("111", { started_at: dia(4) }));
  vendiaPorAnuncio();
  await rodar();
  assert.deepEqual(tipos(), ["gasto_sem_venda:meta-111,meta-222"]);
  conversa(1, "111", 2);
  conversa(3, "111", 1);
  conversa(1, "222", 2);
  conversa(4, "222", 50); // antes da janela
  conversa(1, null, 50); // resto da campanha
  conversa(1, "222", 50, { platform: "google" });
  conversa(1, "222", 50, { tenant_id: OUTRA });
  chamadas.length = 0;
  await rodar();
  assert.deepEqual(tipos(), ["gasto_sem_venda:meta-222"]);
  assert.equal(leiturasDeConversa(), 1);
  conversa(2, "222", 1);
  await rodar();
  assert.deepEqual(tipos(), []);
});

test("anúncio que traz conversa sai do gasto sem contato", async () => {
  lojaDeGrupo();
  await rodar();
  assert.deepEqual(tipos(), ["gasto_sem_contato:meta-111"]);
  conversa(2, "111", 1);
  await rodar();
  assert.deepEqual(tipos(), []);
});

test("conversas ilegíveis: os dois avisos de gasto nem abrem nem apagam", async () => {
  anuncio("111");
  vendiaPorAnuncio();
  quebradas = ["rpc/journey_spend_conversations"];
  await rodar();
  assert.deepEqual(tipos(), []);
  quebradas = [];
  await rodar();
  assert.deepEqual(tipos(), ["gasto_sem_venda:meta-111"]);
  quebradas = ["rpc/journey_spend_conversations"];
  banco.journey_sales.push({ ...banco.journey_sales[0], id: "s-nova", journey_sale_credits: [{ tenant_id: LOJA, ad_id: "111" }] });
  await rodar();
  assert.deepEqual(tipos(), ["gasto_sem_venda:meta-111"]);
});

test("conversa sem contagem num anúncio: não abre aviso dele, e o que já estava aberto fica", async () => {
  anuncio("111");
  vendiaPorAnuncio();
  banco.ad_spend_daily.push({ tenant_id: LOJA, platform: "meta", day: data(1), ad_id: "111", conversations: null });
  await rodar();
  assert.deepEqual(tipos(), []);
  const guardado = banco.ad_spend_daily.splice(0);
  await rodar();
  assert.deepEqual(tipos(), ["gasto_sem_venda:meta-111"]);
  banco.ad_spend_daily.push(...guardado);
  await rodar();
  assert.deepEqual(tipos(), ["gasto_sem_venda:meta-111"]);
});

test("sem anúncio da Meta candidato, as conversas não são lidas", async () => {
  anuncio("111", { plataforma: "google" });
  anuncio("222", { custos: [1, 1, 1] });
  banco.ad_accounts.push({ tenant_id: LOJA, platform: "google", counts: true, last_sync_at: ha(0.1) });
  vendiaPorAnuncio();
  await rodar();
  assert.deepEqual(tipos(), ["gasto_sem_venda:google-111"]);
  assert.equal(leiturasDeConversa(), 0);
});

// ── Clique sem visita ──────────────────────────────────────────────────────

function paradoDesdeOntem(adId = "111", cliques = 30) {
  anuncio(adId);
  banco.journey_visits.pop();
  for (let i = 0; i < 5; i++) banco.journey_visits.push(doAnuncio(adId, { started_at: dia(2 + i) }));
  banco.ad_spend_daily.push({ tenant_id: LOJA, platform: "meta", day: data(1), ad_id: adId, clicks: cliques });
}

test("clique sem visita: avisa, e o anúncio sai do gasto sem venda", async () => {
  paradoDesdeOntem();
  vendiaPorAnuncio();
  await rodar();
  assert.deepEqual(tipos(), ["pagina_sem_visita:meta-111"]);
  assert.match(avisos()[0].body, /teve 30 cliques/);
});

test("clique sem visita: 29 cliques não; visita às 00:00 de ontem conta, às 23:59 de anteontem não", async () => {
  paradoDesdeOntem("111", 29);
  await rodar();
  assert.deepEqual(tipos(), []);
  banco.ad_spend_daily[0].clicks = 30;
  banco.journey_visits.push(doAnuncio("111", { started_at: "2026-12-23T02:59:00Z" }));
  await rodar();
  assert.equal(tipos().length, 1);
  banco.journey_visits.push(doAnuncio("111", { started_at: "2026-12-23T03:00:00Z" }));
  await rodar();
  assert.deepEqual(tipos(), []);
});

test("clique sem visita: quem já está no aviso não precisa das 5 visitas; sai com visita ou menos de 30 cliques", async () => {
  paradoDesdeOntem();
  await rodar();
  assert.equal(tipos().length, 1);
  banco.journey_visits = banco.journey_visits.filter((v) => v.ad_id !== "111"); // uma semana depois, nada nos 7 dias
  await rodar();
  assert.deepEqual(tipos(), ["pagina_sem_visita:meta-111"]);
  banco.ad_spend_daily[0].clicks = 29;
  await rodar();
  assert.deepEqual(tipos(), []);
  banco.ad_spend_daily[0].clicks = 30;
  await rodar();
  assert.deepEqual(tipos(), [], "para entrar, as 5 visitas continuam valendo");
});

test("etiqueta parada: clique sem visita não se julga", async () => {
  paradoDesdeOntem();
  banco.notifications.push({ id: "f", tenant_id: LOJA, type: "warning", title: "x", body: "x", href: HREF_DA_FONTE.site });
  await rodar();
  assert.equal(avisos().length, 1);
});

// ── Página fora do ar ──────────────────────────────────────────────────────

test("anúncio gastando em página pausada: um aviso só para o problema", async () => {
  paradoDesdeOntem();
  vendiaPorAnuncio();
  for (const v of banco.journey_visits) if (v.ad_id === "111") v.landing_path = "/s/loja-exemplo/vip";
  banco.site_pages = [{ tenant_id: LOJA, path: "/vip", status: "pausada", published: {} }];
  await rodar();
  assert.deepEqual(tipos(), ["gasto_pagina_pausada:meta-111"]);
  assert.equal(avisos()[0].href, "/painel/pages?aviso=gasto_pagina_pausada&obj=meta-111");
  banco.site_pages[0].status = "no_ar";
  await rodar();
  assert.deepEqual(tipos(), ["pagina_sem_visita:meta-111"]);
});

test("página fora do ar: vale a visita mais recente do anúncio, em qualquer endereço da página", async () => {
  anuncio("111");
  banco.journey_visits.pop();
  let quando = 20;
  const pousar = (host: string, caminho: string) =>
    banco.journey_visits.push(doAnuncio("111", { landing_host: host, landing_path: caminho, started_at: dia(quando--) }));
  banco.custom_domains = [{ tenant_id: LOJA, purpose: "links", hostname: "links.loja-exemplo.com.br", status: "active" }];
  banco.site_pages = [
    { tenant_id: LOJA, path: "/vip", status: "rascunho", published: {} },
    { tenant_id: LOJA, path: "/nova", status: "rascunho", published: null },
    { tenant_id: LOJA, path: "/", status: "pausada", published: {} },
  ];
  const fora = ["gasto_pagina_pausada:meta-111"];
  const casos: [string, string, string[]][] = [
    ["loja-exemplo.com.br", "/vip", []],
    ["links.loja-exemplo.com.br", "/s/vip", fora],
    ["loja-exemplo.com.br", "/s/loja-exemplo/nova", []],
    ["www.girumo.com.br", "/s/loja-exemplo", fora],
    ["loja-exemplo.com.br", "/outra", []],
    ["www.girumo.com.br", "/s/loja-exemplo/vip", fora],
  ];
  for (const [host, caminho, esperado] of casos) {
    pousar(host, caminho);
    await rodar();
    assert.deepEqual(tipos(), esperado, host + caminho);
  }
});

test("com o site da loja na frente, a página pausada não é cobrada no domínio dele: quem responde ali é o site dela", async () => {
  anuncio("111");
  banco.journey_visits.pop();
  banco.journey_pages = [{ tenant_id: LOJA, host: "loja-exemplo.com.br", path: "/comprar", source: "modelo" }];
  banco.site_pages = [{ tenant_id: LOJA, path: "/comprar", status: "pausada", published: {} }];
  const site = { tenant_id: LOJA, purpose: "site", hostname: "loja-exemplo.com.br", alias_hostname: "www.loja-exemplo.com.br", status: "active" };
  const fora = ["gasto_pagina_pausada:meta-111"];
  let quando = 20;
  const entrar = async (host: string, front_paths: string[] | null) => {
    banco.custom_domains = [{ ...site, front_paths }];
    banco.journey_visits.push(doAnuncio("111", { landing_host: host, landing_path: "/comprar", started_at: dia(quando--) }));
    banco.notifications = [];
    await rodar();
    return tipos();
  };
  for (const host of ["loja-exemplo.com.br", "www.loja-exemplo.com.br"]) {
    banco.journey_pages[0].host = host;
    assert.deepEqual(await entrar(host, null), fora, `${host} sem frente`);
    for (const frente of [["/comprar"], ["/*"], []]) assert.deepEqual(await entrar(host, frente), [], `${host} ${JSON.stringify(frente)}`);
  }
  // Nos outros endereços, como sempre.
  banco.site_settings = [{ tenant_id: LOJA, slug: "loja-exemplo" }];
  banco.custom_domains = [{ ...site, front_paths: ["/comprar"] }];
  banco.journey_visits.push(doAnuncio("111", { landing_host: "www.girumo.com.br", landing_path: "/s/loja-exemplo/comprar", started_at: dia(quando--) }));
  await rodar();
  assert.deepEqual(tipos(), fora);
});

// ── Estoque ────────────────────────────────────────────────────────────────

test("produto anunciado sem estoque: pelo anúncio das últimas 24h; catálogo velho não julga", async () => {
  banco.journey_visits.push(doAnuncio("111", { started_at: ha(0.5), products: ["500"] }));
  banco.store_products = [{ tenant_id: LOJA, sku_id: 500, product_id: 10, name: "Vestido Exemplo", stock: 0, active: true }];
  banco.store_product_sync = [{ tenant_id: LOJA, completed_at: ha(2.01) }];
  await rodar();
  assert.deepEqual(tipos(), []);
  banco.store_product_sync[0].completed_at = ha(1.99);
  await rodar();
  assert.deepEqual(tipos(), ["sem_estoque:10"]);
  banco.store_product_sync[0].completed_at = ha(3);
  banco.store_products[0].stock = 5;
  await rodar();
  assert.equal(tipos().length, 1, "catálogo velho não apaga");
  banco.journey_visits.at(-1)!.started_at = ha(1.01);
  banco.store_products[0].stock = 0;
  banco.store_product_sync[0].completed_at = ha(0.1);
  await rodar();
  assert.deepEqual(tipos(), ["sem_estoque:10"], "já dito: fica sem visita nas 24h");
  banco.journey_visits.at(-1)!.started_at = ha(6.99);
  await rodar();
  assert.equal(tipos().length, 1);
  banco.journey_visits.at(-1)!.started_at = ha(7.01);
  await rodar();
  assert.deepEqual(tipos(), [], "7 dias sem anúncio que o mostre");
  banco.journey_visits.at(-1)!.started_at = ha(1.01);
  await rodar();
  assert.deepEqual(tipos(), [], "para entrar, a visita é das últimas 24h");
});

test("produto já dito sai quando o estoque volta; o outro fica sem visita nova", async () => {
  banco.journey_visits.push(doAnuncio("111", { started_at: ha(0.5), products: ["500", "600"] }));
  banco.store_products = [
    { tenant_id: LOJA, sku_id: 500, product_id: 10, name: "Vestido Exemplo", stock: 0, active: true },
    { tenant_id: LOJA, sku_id: 600, product_id: 20, name: "Saia Exemplo", stock: 0, active: true },
  ];
  banco.store_product_sync = [{ tenant_id: LOJA, completed_at: ha(0.1) }];
  await rodar();
  assert.equal(avisos()[0].title, "2 produtos sem estoque com visita de anúncio");
  banco.journey_visits.at(-1)!.started_at = ha(3);
  banco.store_products[0].stock = 2;
  await rodar();
  assert.deepEqual(tipos(), ["sem_estoque:20"]);
});

test("sem produto em visita de anúncio não há consulta ao catálogo", async () => {
  banco.journey_visits.push(doAnuncio("111", { started_at: ha(0.5) }), visita({ started_at: ha(0.5), products: ["500"] }));
  await rodar();
  assert.deepEqual(chamadas.filter((c) => c.tabela.startsWith("store_")), []);
});

// ── Queda e frete ──────────────────────────────────────────────────────────

const muitas = (n: number, muda: Linha) => banco.journey_visits.push(...Array.from({ length: n }, () => visita(muda)));

test("queda de visitas: ontem contra o mesmo dia das 4 semanas antes", async () => {
  for (const s of [8, 15, 22, 29]) muitas(110, { started_at: dia(s) });
  muitas(56, { started_at: dia(1) });
  // Fora do dia: 23:59 de anteontem e 00:00 de hoje.
  muitas(5, { started_at: "2026-12-23T02:59:00Z" });
  muitas(5, { started_at: "2026-12-24T03:00:00Z" });
  await rodar();
  assert.deepEqual(tipos(), []);
  banco.journey_visits.splice(banco.journey_visits.findIndex((v) => v.started_at === dia(1)), 1);
  await rodar();
  assert.deepEqual(tipos(), ["queda_visita:loja"]);
  assert.equal(avisos()[0].body, "Ontem foram 55 visitas; a média das últimas 4 quartas-feiras foi 110.");
  banco.notifications.push({ id: "f", tenant_id: LOJA, type: "warning", title: "x", body: "x", href: HREF_DA_FONTE.site });
  await rodar();
  assert.deepEqual(avisos().map((a) => a.id), ["f"], "a causa é conhecida: a linha sai");
});

test("queda: etiqueta muda hoje, mas com visita na semana, não abre nem apaga", async () => {
  for (const s of [8, 15, 22, 29]) muitas(110, { started_at: dia(s) });
  muitas(10, { started_at: dia(1) });
  await rodar();
  assert.deepEqual(tipos(), []);
  muitas(1, { started_at: "2026-12-24T03:00:00Z" });
  await rodar();
  assert.equal(tipos().length, 1);
  banco.journey_visits.pop();
  await rodar();
  assert.equal(tipos().length, 1, "não apaga");
});

test("frete: abandono de ontem contra os 28 dias antes", async () => {
  const frete = (n: number, d: number, pagou: boolean) => muitas(n, { started_at: dia(d), did: ["frete", "pagina"], checkout_at: pagou ? dia(d) : null });
  frete(60, 5, true);
  frete(40, 29, false);
  frete(10, 1, true);
  frete(30, 1, false);
  muitas(50, { started_at: dia(1) });
  await rodar();
  assert.deepEqual(tipos(), ["frete:loja"]);
  assert.equal(avisos()[0].body, "Ontem, 30 de 40 que calcularam o frete não foram para o pagamento (75%). O normal da loja é 40%.");
});

// ── Vida da linha e calar ──────────────────────────────────────────────────

test("objeto novo avisa de novo; mudança de valor atualiza sem remarcar; problema resolvido apaga", async () => {
  anuncio("111", { nome: "A" });
  vendiaPorAnuncio();
  await rodar();
  const [primeiro] = avisos();
  primeiro.read_at = ha(0);
  banco.gasto[0].cost = 30;
  assert.equal(await rodar(), 0);
  assert.equal(avisos()[0].id, primeiro.id);
  assert.equal(avisos()[0].read_at, ha(0));
  assert.match(corpo(avisos()[0]), /R\$ 70/);
  anuncio("222", { nome: "B" });
  assert.equal(await rodar(), 1);
  assert.equal(avisos().length, 1);
  assert.notEqual(avisos()[0].id, primeiro.id);
  assert.equal(avisos()[0].read_at, null);
  assert.equal(avisos()[0].title, "2 anúncios gastando sem venda");
  // Um sai: mesma linha.
  const segundo = avisos()[0].id;
  venda(1, "111");
  assert.equal(await rodar(), 0);
  assert.deepEqual([avisos()[0].id, tipos()], [segundo, ["gasto_sem_venda:meta-222"]]);
  venda(1, "222");
  await rodar();
  assert.deepEqual(avisos(), []);
});

test("objeto calado fica fora do aviso e volta no oitavo dia", async () => {
  anuncio("111");
  anuncio("222");
  vendiaPorAnuncio();
  banco.journey_sites[0].muted_alerts = { "gasto_sem_venda:meta-111": new Date(AGORA.getTime() + 1000).toISOString() };
  await rodar();
  assert.deepEqual(tipos(), ["gasto_sem_venda:meta-222"]);
  banco.journey_sites[0].muted_alerts = { "gasto_sem_venda:meta-111": AGORA.toISOString() };
  await rodar();
  assert.deepEqual(tipos(), ["gasto_sem_venda:meta-111,meta-222"]);
});

// ── Falha, isolamento e custo ──────────────────────────────────────────────

test("gasto acima de 1.000 linhas é lido inteiro", async () => {
  anuncio("111");
  vendiaPorAnuncio();
  for (let d = 1; d <= 3; d++) {
    for (let a = 0; a < 1000; a++) banco.gasto.push({ tenant_id: LOJA, day: data(d), platform: "google", campaign: "x", ad_id: `0${a}`, ad: "x", cost: 0.01 });
  }
  await rodar();
  assert.deepEqual(tipos(), ["gasto_sem_venda:meta-111"], "o anúncio da meta vem depois dos 1.000 do google");
});

test("leitura que falha nem abre nem apaga, e as outras regras seguem", async () => {
  anuncio("111");
  vendiaPorAnuncio();
  await rodar();
  for (const s of [8, 15, 22, 29]) muitas(110, { started_at: dia(s) });
  muitas(1, { started_at: "2026-12-24T03:00:00Z" });
  for (const tabela of ["rpc/journey_spend", "journey_sales", "ad_accounts"]) {
    quebradas = [tabela];
    await rodar();
    assert.deepEqual(tipos(), ["gasto_sem_venda:meta-111", "queda_visita:loja"], tabela);
  }
  for (const tabela of ["journey_visits", "journey_sites", "notifications"]) {
    quebradas = [tabela];
    assert.equal(await rodar(), 0, tabela);
    assert.equal(avisos().length, 2, tabela);
  }
});

test("outra loja não aparece: toda consulta leva o tenant", async () => {
  anuncio("111");
  vendiaPorAnuncio();
  banco.gasto.push({ ...banco.gasto[0], tenant_id: OUTRA, ad_id: "333" });
  for (let i = 0; i < 9; i++) venda(1, "111", { tenant_id: OUTRA });
  await rodar();
  assert.deepEqual(tipos(), ["gasto_sem_venda:meta-111"]);
  for (const c of chamadas) {
    const daLoja = c.tabela.startsWith("rpc/")
      ? (c.corpo as { p_tenant: string }).p_tenant === LOJA
      : c.metodo === "POST"
        ? (c.corpo as { tenant_id: string }).tenant_id === LOJA
        : c.url.searchParams.get("tenant_id") === `eq.${LOJA}`;
    assert.ok(daLoja, `${c.metodo} ${c.tabela}${c.url.search}`);
  }
});

test("consultas por loja: sem anúncio", async () => {
  await rodar();
  assert.equal(chamadas.length, 14, chamadas.map((c) => `${c.metodo} ${c.tabela}`).join("\n"));
});

test("consultas por loja: 50 anúncios com 90 dias de dado", async () => {
  banco.gasto = [];
  for (let a = 0; a < 50; a++) {
    const adId = String(1000 + a);
    anuncio(adId);
    for (let d = 0; d < 90; d++) banco.journey_visits.push(doAnuncio(adId, { started_at: dia(d) }));
  }
  vendiaPorAnuncio();
  await rodar();
  assert.equal(tipos()[0].split(",").length, 50);
  // 1.700 visitas de anúncio em 33 dias: duas páginas. Duas das consultas são as das conversas.
  assert.equal(chamadas.length, 22, chamadas.map((c) => `${c.metodo} ${c.tabela}`).join("\n"));
});
