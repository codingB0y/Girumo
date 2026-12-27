import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

import type { CadastroDoSite } from "@/lib/integracoes/cadastro-do-site";
import type { OrigemParaCadastro } from "@/lib/stores/jornada-visitas";
import { marcaDaLoja } from "@/lib/stores/jornada-sites";

import type { DepsDoCadastro } from "./cadastro";
import { receberCadastro, type DepsDaRota } from "./cadastro-rota";
import { modeloGrupoVip } from "./grupo-vip";
import type { PaginaLida } from "./leitura";
import { modeloPronto } from "./registro";
import type { Modelo } from "./tipos";

const A = "tenant-a";
const B = "tenant-b";
const CAMPANHA_A = "0b9a8c7d-6e5f-4a3b-9c2d-1e0f9a8b7c6d";
const CAMPANHA_B = "1b9a8c7d-6e5f-4a3b-9c2d-1e0f9a8b7c6d";
const VISITANTE = "0123456789abcdefghjkmnpqrs";
const VISITA = "1123456789abcdefghjkmnpqrs";
const CHROME = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/129.0 Mobile Safari/537.36";
const HOST = "www.girumo.com.br";
const PAGINA_A = `https://${HOST}/s/loja-a/vip`;

type Linha = { tenantId: string; linkId: string | null; eventId: string; cadastro: CadastroDoSite; id: string; tags?: readonly string[] };

const paginaDe = (campanha: string, slug: string): PaginaLida => ({
  id: `pagina-${slug}`,
  modelo: "grupo-vip",
  publicada: { conteudo: { campanha }, escondidas: [], versaoDoModelo: 1 },
  busca: {},
  grupos: { [campanha]: slug },
});
const LOJAS: Record<string, string> = { "loja-a": A, "loja-b": B };
const PAGINAS: Record<string, PaginaLida> = { [`${A}/vip`]: paginaDe(CAMPANHA_A, "grupo-a"), [`${B}/vip`]: paginaDe(CAMPANHA_B, "grupo-b") };
const LINKS: Record<string, string> = { "grupo-a": A, "grupo-b": B };

type Opcoes = {
  nucleo?: Partial<DepsDoCadastro>;
  rota?: Partial<DepsDaRota>;
  ligada?: boolean;
  origem?: OrigemParaCadastro | null;
};

function mundo(o: Opcoes = {}) {
  const linhas: Linha[] = [];
  const capi: { eventId: string; userData: Record<string, unknown>; sourceUrl?: string }[] = [];
  const identificados: unknown[] = [];
  const pacotes: unknown[] = [];
  const origens: unknown[][] = [];
  const respostas: unknown[][] = [];
  const depois: (() => Promise<unknown>)[] = [];
  const nucleo: DepsDoCadastro = {
    linkPeloSlug: async (slug) => (LINKS[slug] ? ({ id: `link-${slug}`, tenant_id: LINKS[slug], slug } as never) : null),
    campanha: async (tenantId, id) =>
      ({ id, tenant_id: tenantId, name: "Campanha", metadata: { settings: { integracoes: { meta: { pixel_id: "123456789", capi_token: "t".repeat(60), evento: "Lead", enviar_no_link: false } } } } }) as never,
    gravar: async (tenantId, linkId, cadastro, tags) => {
      const ja = linhas.find((l) => l.tenantId === tenantId && l.eventId === cadastro.eventId);
      if (ja) return { id: ja.id, novo: false, eventId: ja.eventId };
      const id = `00000000-0000-4000-8000-${String(linhas.length + 1).padStart(12, "0")}`;
      linhas.push({ tenantId, linkId, eventId: cadastro.eventId, cadastro, id, tags });
      return { id, novo: true, eventId: cadastro.eventId };
    },
    jornadaLigada: async () => o.ligada ?? false,
    lerSite: async () => ({ aviso: { modo: "sem_aviso" } }) as never,
    respostaDoVisitante: async () => "sem_resposta",
    origemParaCadastro: async (...args) => {
      origens.push(args);
      return o.origem ?? null;
    },
    gravarPacote: async (_t, corpo) => {
      pacotes.push(corpo);
      return { visitaId: "v", visitanteId: "g", pessoaId: null };
    },
    conversaoNaHora: async () => {},
    caminho: async () => ({ conversoes: null, loja: null }), pode: async () => true, pelaFila: async () => {},
    guardarResposta: async (...a) => void respostas.push(a),
    naLista: async () => false,
    identificar: async (tenantId, i) => {
      identificados.push({ tenantId, ...i });
      return "pessoa";
    },
    limitar: async () => false,
    enviarCapi: async (a) => {
      const e = a.payload.data[0];
      capi.push({ eventId: e.event_id, userData: e.user_data, sourceUrl: e.event_source_url });
      return { ok: true };
    },
    depois: (t) => void depois.push(t),
    prazoMs: 30,
    ...o.nucleo,
  };
  const rota: DepsDaRota = {
    comBanco: () => true,
    lojaDoEndereco: async (e) => LOJAS[e] ?? null,
    donoDoHost: async (host, uso) => (host === (uso === "site" ? "loja-a.com.br" : "links.loja-a.com.br") ? A : null),
    ajustes: async (tenantId) => ({ endereco: tenantId === A ? "loja-a" : "loja-b", marca: {}, rastreio: { pixel: null, ga4: null } }),
    pagina: async (tenantId, caminho) => PAGINAS[`${tenantId}${caminho}`] ?? null,
    mapa: async () => ({ paginas: { "/vip": "no_ar" }, redirecionamentos: {}, modelos: {} }),
    modelo: modeloPronto,
    limitar: async () => false,
    nucleo,
    ...o.rota,
  };
  // O Next roda as tarefas de `after` juntas.
  const rodarDepois = () => Promise.all(depois.splice(0).map((t) => t()));
  return { rota, linhas, capi, identificados, pacotes, origens, respostas, rodarDepois };
}

type Pedido = {
  corpo?: Record<string, string>;
  formulario?: boolean;
  headers?: Record<string, string>;
  host?: string;
};

function pedido(o: Pedido = {}): Request {
  const host = o.host ?? HOST;
  const corpo = { whatsapp: "11900000000", event_id: "evento-do-teste-1", page_url: PAGINA_A, referrer: "", site: "", ...o.corpo };
  return new Request(`https://${host}/api/p/site/cadastro`, {
    method: "POST",
    headers: {
      host,
      origin: `https://${host}`,
      "user-agent": CHROME,
      "x-forwarded-for": "203.0.113.7",
      "content-type": o.formulario ? "application/x-www-form-urlencoded" : "application/json",
      ...o.headers,
    },
    body: o.formulario ? new URLSearchParams(corpo).toString() : JSON.stringify(corpo),
  });
}

test("cadastro: grava a porta da página, devolve o link do grupo com o cid e manda um Lead", async () => {
  const m = mundo();
  const res = await receberCadastro(pedido({ corpo: { page_url: `${PAGINA_A}?utm_campaign=promo&fbclid=abc` } }), m.rota);
  await m.rodarDepois();
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { redirect: `/r/grupo-a?cid=${m.linhas[0].id}`, pixel: "123456789", evento: "Lead", event_id: "evento-do-teste-1" });
  assert.equal(m.linhas[0].tenantId, A);
  assert.equal(m.linhas[0].linkId, "link-grupo-a");
  assert.equal(m.linhas[0].cadastro.whatsapp, "+5511900000000");
  assert.equal(m.linhas[0].cadastro.utm.campaign, "promo");
  assert.equal(m.capi.length, 1);
  assert.equal(m.capi[0].eventId, "evento-do-teste-1");
});

test("o site da loja manda o Lead: o cadastro, a pessoa e o link são os de sempre, e daqui nada vai à Meta", async () => {
  for (const conversoes of [null, { meta: true } as never]) {
    const fila: unknown[] = [];
    const m = mundo({ ligada: true, nucleo: { caminho: async () => ({ conversoes, loja: null }), pelaFila: async (...a) => void fila.push(a) } });
    const res = await receberCadastro(pedido({ headers: { cookie: COOKIES } }), m.rota, { leadDoSite: true });
    assert.deepEqual(await res.json(), { redirect: `/r/grupo-a?cid=${m.linhas[0].id}`, pixel: null, evento: "Lead", event_id: "evento-do-teste-1" });
    await m.rodarDepois();
    assert.deepEqual([m.linhas.length, m.identificados.length, m.capi.length, fila.length], [1, 1, 0, 0]);
  }
  const m = mundo();
  await receberCadastro(pedido(), m.rota, { leadDoSite: false });
  await m.rodarDepois();
  assert.equal(m.capi.length, 1);
});

test("duplo toque: uma linha, um Lead no servidor, o mesmo cid", async () => {
  const m = mundo();
  const um = await (await receberCadastro(pedido(), m.rota)).json();
  const dois = await (await receberCadastro(pedido(), m.rota)).json();
  await m.rodarDepois();
  assert.deepEqual(dois, um);
  assert.equal(m.linhas.length, 1);
  assert.equal(m.capi.length, 1);
});

test("sem JavaScript, o envio duplo também não cadastra duas vezes", async () => {
  const m = mundo();
  const req = () => pedido({ formulario: true, corpo: { event_id: "", page_url: "" }, headers: { referer: PAGINA_A } });
  await receberCadastro(req(), m.rota);
  await receberCadastro(req(), m.rota);
  await m.rodarDepois();
  assert.equal(m.linhas.length, 1);
  assert.equal(m.capi.length, 1);
});

test("sem JavaScript a resposta é uma página curta com o botão do grupo, nunca um redirecionamento", async () => {
  const m = mundo();
  const res = await receberCadastro(pedido({ formulario: true, corpo: { event_id: "", page_url: "" }, headers: { referer: PAGINA_A } }), m.rota);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("location"), null);
  assert.match(res.headers.get("content-type") ?? "", /text\/html/);
  const html = await res.text();
  assert.ok(html.includes(`href="/r/grupo-a?cid=${m.linhas[0].id}"`), html);
  assert.equal(/<script|refresh/i.test(html), false);
});

test("telefone que não é de celular: 422 numero, nada gravado; sem JavaScript, página com volta", async () => {
  const m = mundo();
  for (const whatsapp of ["", "123", "1133334444", "11800000000"]) {
    const res = await receberCadastro(pedido({ corpo: { whatsapp } }), m.rota);
    assert.equal(res.status, 422, whatsapp);
    assert.deepEqual(await res.json(), { error: "numero" });
  }
  const res = await receberCadastro(pedido({ formulario: true, corpo: { whatsapp: "1", page_url: "" }, headers: { referer: `${PAGINA_A}?x="><b>` } }), m.rota);
  assert.equal(res.status, 422);
  const html = await res.text();
  assert.ok(html.includes('href="/s/loja-a/vip"'), html);
  assert.equal(m.linhas.length, 0);
});

test("honeypot preenchido finge que deu certo e não grava", async () => {
  const m = mundo();
  const res = await receberCadastro(pedido({ corpo: { site: "x" } }), m.rota);
  await m.rodarDepois();
  assert.deepEqual(await res.json(), { redirect: null, pixel: null, evento: "", event_id: "" });
  assert.equal(m.linhas.length + m.capi.length, 0);
});

test("outra origem, corpo grande e sem banco não passam", async () => {
  const m = mundo();
  assert.equal((await receberCadastro(pedido({ headers: { origin: "https://outro.com" } }), m.rota)).status, 403);
  assert.equal((await receberCadastro(pedido({ headers: { origin: "null" } }), m.rota)).status, 403);
  assert.equal((await receberCadastro(pedido({ corpo: { referrer: "x".repeat(5000) } }), m.rota)).status, 413);
  assert.equal((await receberCadastro(pedido(), { ...m.rota, comBanco: () => false })).status, 503);
  assert.equal(m.linhas.length, 0);
});

test("a loja sai do endereço da página: host trocado, loja inexistente e página de outra não cadastram", async () => {
  const m = mundo();
  // Página de outro host que não o do pedido.
  assert.equal((await receberCadastro(pedido({ corpo: { page_url: "https://exemplo.com/s/loja-a/vip" } }), m.rota)).status, 404);
  assert.equal((await receberCadastro(pedido({ corpo: { page_url: `https://${HOST}/s/loja-x/vip` } }), m.rota)).status, 404);
  assert.equal((await receberCadastro(pedido({ corpo: { page_url: `https://${HOST}/s/loja-a/outra` } }), m.rota)).status, 404);
  assert.equal((await receberCadastro(pedido({ corpo: { page_url: `https://${HOST}/vip` } }), m.rota)).status, 404);
  // Domínio de lojista não aceita o endereço de outra loja: o host é quem manda.
  const noDominio = await receberCadastro(pedido({ host: "links.loja-a.com.br", corpo: { page_url: "https://links.loja-a.com.br/s/vip" } }), m.rota);
  assert.equal(noDominio.status, 200);
  assert.equal(m.linhas[0].tenantId, A);
  assert.match((await noDominio.json()).redirect, /^\/r\/grupo-a\?cid=/);
});

test("duas lojas: cada página leva ao próprio grupo, e link de outra loja é recusado", async () => {
  const m = mundo();
  const b = await (await receberCadastro(pedido({ corpo: { page_url: `https://${HOST}/s/loja-b/vip`, event_id: "evento-da-loja-b" } }), m.rota)).json();
  assert.match(b.redirect, /^\/r\/grupo-b\?cid=/);
  assert.equal(m.linhas[0].tenantId, B);
  const trocado = mundo({ nucleo: { linkPeloSlug: async () => ({ id: "l", tenant_id: B }) as never } });
  assert.equal((await receberCadastro(pedido(), trocado.rota)).status, 409);
  assert.equal(trocado.linhas.length, 0);
});

test("página sem campanha ou campanha sem link: 409, nada gravado", async () => {
  const sem = mundo({ rota: { pagina: async () => ({ ...PAGINAS[`${A}/vip`], grupos: {} }) } });
  assert.equal((await receberCadastro(pedido(), sem.rota)).status, 409);
  const vazia = mundo({ rota: { pagina: async () => ({ ...PAGINAS[`${A}/vip`], publicada: { conteudo: {}, escondidas: [], versaoDoModelo: 1 } }) } });
  assert.equal((await receberCadastro(pedido(), vazia.rota)).status, 409);
  assert.equal(sem.linhas.length + vazia.linhas.length, 0);
});

test("tetos: por IP, por loja e por telefone, com o número em hash", async () => {
  const chaves: [string, number, number][] = [];
  const m = mundo({ rota: { limitar: async (id, max, ms) => (chaves.push([id, max, ms]), false) } });
  await receberCadastro(pedido(), m.rota);
  assert.deepEqual(chaves.map(([, max, ms]) => [max, ms]), [[30, 60_000], [10, 60_000], [300, 60_000], [5, 3_600_000]]);
  assert.equal(chaves.some(([id]) => id.includes("11900000000") || id.includes("203.0.113.7")), false);
  // O primeiro vem antes de saber a loja: é por endereço, para o de uma não gastar o de outra.
  assert.match(chaves[0][0], /^cadastro-ip-geral:[a-z0-9.-]+\.[a-z]+:[^:]+$/);
  const cheio = mundo({ rota: { limitar: async () => true } });
  assert.equal((await receberCadastro(pedido(), cheio.rota)).status, 429);
  assert.equal(cheio.linhas.length, 0);
});

const ORIGEM: OrigemParaCadastro = {
  pagina: "https://loja-a.com.br/entrada?gclid=g1",
  referrer: "https://instagram.com",
  utm: { source: "ig", medium: "cpc", campaign: "anuncio-do-mes", content: "video", term: null },
  fbclid: "clique-1",
  fbc: "fb.1.1.clique-1",
  fbp: "fb.1.1.navegador",
};
const marca = marcaDaLoja(A);
const COOKIES = `_gj_${marca}=${VISITANTE}; _gjv_${marca}=${VISITA}.abc; _fbp=fb.1.2.pixel`;

test("Jornada ligada: a linha leva o anúncio da visita, passando a pessoa, e identifica depois da resposta", async () => {
  const m = mundo({ ligada: true, origem: ORIGEM });
  const res = await receberCadastro(pedido({ headers: { cookie: COOKIES } }), m.rota);
  assert.equal(res.status, 200);
  assert.deepEqual(m.origens, [[A, VISITANTE, { whatsapp: "+5511900000000" }]]);
  const c = m.linhas[0].cadastro;
  assert.equal(c.utm.campaign, "anuncio-do-mes");
  assert.equal(c.pageUrl, ORIGEM.pagina);
  assert.equal(c.fbclid, "clique-1");
  assert.equal(c.fbc, ORIGEM.fbc);
  assert.equal(c.referrer, ORIGEM.referrer);
  assert.equal(m.identificados.length, 0);
  await m.rodarDepois();
  assert.equal(m.pacotes.length, 1);
  const i = m.identificados[0] as { tenantId: string; via: string; visitante: string; visita: string; chaves: unknown[] };
  assert.equal(i.tenantId, A);
  assert.equal(i.via, "formulario");
  assert.equal(i.visitante, VISITANTE);
  assert.equal(i.visita, VISITA);
  assert.deepEqual(i.chaves, [{ tipo: "telefone", valor: "1100000000" }]);
});

test("no domínio da loja o cookie não leva sufixo; sem o da visita liga só o navegador, sem inventar visita", async () => {
  const m = mundo({ ligada: true });
  await receberCadastro(pedido({ host: "links.loja-a.com.br", corpo: { page_url: "https://links.loja-a.com.br/s/vip" }, headers: { cookie: `_gj=${VISITANTE}` } }), m.rota);
  await m.rodarDepois();
  assert.deepEqual(m.origens, [[A, VISITANTE, { whatsapp: "+5511900000000" }]]);
  assert.equal(m.pacotes.length, 0);
  const i = m.identificados[0] as { visitante: string; visita: null };
  assert.equal(i.visitante, VISITANTE);
  assert.equal(i.visita, null);
});

test("sem o cookie da visita, a recusa fica com a pessoa: só medir, GPC com o aviso ligado, e a falta de resposta", async () => {
  const marca = createHash("sha256").update(A).digest("hex").slice(0, 8);
  const comAviso = async () => ({ aviso: { modo: "aviso", versao: 3 } }) as never;
  const casos: [string, Record<string, string>, boolean, object | null][] = [
    ["só medir", { cookie: `_gjc_${marca}=2.3` }, false, { resposta: "so_medir", versao: 3 }],
    ["GPC", { "sec-gpc": "1" }, true, { resposta: "so_medir", versao: null }],
    ["GPC com pode no cookie", { "sec-gpc": "1", cookie: `_gjc_${marca}=1.3` }, true, { resposta: "so_medir", versao: 3 }],
    ["não respondeu", {}, true, { resposta: "sem_resposta", versao: null }],
    ["pode", { cookie: `_gjc_${marca}=1.3.t0abcd` }, true, { resposta: "pode", versao: 3 }],
    ["pode a um texto antigo", { cookie: `_gjc_${marca}=1.2` }, true, { resposta: "sem_resposta", versao: null }],
    ["loja sem aviso", {}, false, null],
    ["loja sem aviso, com pode", { cookie: `_gjc_${marca}=1.3` }, false, null],
  ];
  for (const [nome, headers, aviso, espera] of casos) {
    const m = mundo({ ligada: true, nucleo: { identificar: async () => "p1", ...(aviso ? { lerSite: comAviso } : {}) } });
    await receberCadastro(pedido({ headers }), m.rota);
    await m.rodarDepois();
    const [r] = m.respostas as [string, string, { resposta: string; versao: number | null }][];
    assert.deepEqual(r ? [r[0], r[1], { resposta: r[2].resposta, versao: r[2].versao }] : null, espera && [A, "p1", espera], nome);
  }
});

test("Jornada desligada: a origem é a da URL, nada de Jornada", async () => {
  const m = mundo({ ligada: false, origem: ORIGEM });
  await receberCadastro(pedido({ headers: { cookie: COOKIES }, corpo: { page_url: `${PAGINA_A}?utm_campaign=da-url` } }), m.rota);
  await m.rodarDepois();
  assert.equal(m.linhas[0].cadastro.utm.campaign, "da-url");
  assert.equal(m.linhas[0].cadastro.fbp, "fb.1.2.pixel");
  assert.equal(m.origens.length + m.identificados.length + m.pacotes.length, 0);
});

test("Jornada lenta ou fora do ar não segura o cadastro: vale a origem da URL", async () => {
  for (const jornadaLigada of [() => new Promise<boolean>(() => {}), async () => Promise.reject(new Error("fora"))]) {
    const m = mundo({ nucleo: { jornadaLigada } });
    const res = await receberCadastro(pedido({ corpo: { page_url: `${PAGINA_A}?utm_campaign=da-url` } }), m.rota);
    assert.equal(res.status, 200);
    assert.equal(m.linhas[0].cadastro.utm.campaign, "da-url");
  }
});

test("quem disse 'só medir' não deixa cliques no cadastro nem sai para a Meta; a UTM fica", async () => {
  const casos: [string, Partial<DepsDoCadastro>][] = [
    [`${COOKIES}; _gjc_${marca}=2.1`, {}],
    [COOKIES, { respostaDoVisitante: async () => "so_medir" }],
    [COOKIES, { lerSite: async () => ({ aviso: { modo: "aviso" } }) as never }],
    // Jornada lenta: o "só medir" do cookie vale mesmo sem resposta do banco.
    [`${COOKIES}; _gjc_${marca}=2.1`, { jornadaLigada: () => new Promise<boolean>(() => {}) }],
  ];
  for (const [cookie, nucleo] of casos) {
    const m = mundo({ ligada: true, origem: ORIGEM, nucleo });
    const res = await receberCadastro(pedido({ headers: { cookie }, corpo: { page_url: `${PAGINA_A}?utm_campaign=c&fbclid=x` } }), m.rota);
    assert.equal((await res.json()).pixel, null, cookie);
    await Promise.race([m.rodarDepois(), new Promise((r) => setTimeout(r, 50))]);
    const c = m.linhas[0].cadastro;
    assert.deepEqual([c.fbclid, c.fbc, c.fbp], [null, null, null], cookie);
    assert.equal(c.pageUrl.includes("?"), false);
    assert.ok(c.utm.campaign);
    assert.equal(m.capi.length, 0, cookie);
  }
});

test("a resposta ao aviso vale com e sem hora; com o aviso ligado, só o 'pode' à versão atual", async () => {
  const aviso = async () => ({ aviso: { modo: "aviso", versao: 3 } }) as never;
  const semAviso = async () => ({ aviso: { modo: "sem_aviso", versao: 3 } }) as never;
  const casos: [string, Partial<DepsDoCadastro>["lerSite"], string | null][] = [
    ["1.3", aviso, "123456789"],
    ["1.3.t0abcd", aviso, "123456789"],
    ["1.2", aviso, null],
    ["1.2.t0abcd", aviso, null],
    ["2.3", aviso, null],
    ["2.3.t0abcd", aviso, null],
    ["2.3.t0abcd", semAviso, null],
    ["1.2.t0abcd", semAviso, "123456789"],
  ];
  for (const [resposta, lerSite, pixel] of casos) {
    const m = mundo({ ligada: true, nucleo: { lerSite } });
    const res = await receberCadastro(pedido({ headers: { cookie: `${COOKIES}; _gjc_${marca}=${resposta}` } }), m.rota);
    assert.equal((await res.json()).pixel, pixel, resposta);
    await m.rodarDepois();
    const [pacote] = m.pacotes as { consent: string; consent_version: number | null; consent_at?: string }[];
    // Com o aviso ligado, o "pode" que vale vai junto (C2c), com a hora dele: a etiqueta pode não ter mandado ainda, ou nunca mandar.
    const pode = resposta.startsWith("1.3") && lerSite === aviso;
    assert.deepEqual([pacote.consent, pacote.consent_version], resposta.startsWith("2") ? ["so_medir", 3] : pode ? ["pode", 3] : ["sem_resposta", null], resposta);
    assert.equal(pacote.consent_at, pode ? new Date(resposta === "1.3" ? 1000 : parseInt("t0abcd", 36) * 1000).toISOString() : undefined, resposta);
  }
});

test("GPC nega o Lead só com o aviso ligado", async () => {
  for (const [modo, pixel] of [["aviso", null], ["sem_aviso", "123456789"]] as const) {
    const m = mundo({ ligada: true, nucleo: { lerSite: async () => ({ aviso: { modo, versao: 3 } }) as never } });
    const res = await receberCadastro(pedido({ headers: { cookie: `${COOKIES}; _gjc_${marca}=1.3`, "sec-gpc": "1" } }), m.rota);
    assert.equal((await res.json()).pixel, pixel, modo);
  }
  const desligada = mundo({ ligada: false });
  assert.equal((await (await receberCadastro(pedido({ headers: { "sec-gpc": "1" } }), desligada.rota)).json()).pixel, "123456789");
});

test("robô: sem Lead, sem pixel e sem Jornada", async () => {
  const m = mundo({ ligada: true, origem: ORIGEM });
  const res = await receberCadastro(pedido({ headers: { "user-agent": "Googlebot/2.1" } }), m.rota);
  await m.rodarDepois();
  assert.equal((await res.json()).pixel, null);
  assert.equal(m.capi.length + m.identificados.length + m.origens.length, 0);
});

test("erro do banco: 500 sem telefone nem endereço no log", async (t) => {
  const log: string[] = [];
  t.mock.method(console, "error", (...a: unknown[]) => void log.push(a.join(" ")));
  const m = mundo({ nucleo: { gravar: async () => Promise.reject(new Error("linha com +5511900000000")) } });
  const res = await receberCadastro(pedido(), m.rota);
  assert.equal(res.status, 500);
  assert.equal(log.join(" ").includes("11900000000"), false);
});

test("o script do modelo manda exatamente os campos que a rota lê", () => {
  const corpo = modeloGrupoVip.script!.match(/body: JSON\.stringify\(\{([^}]*)\}\)/)?.[1] ?? "";
  for (const campo of ["whatsapp", "event_id", "page_url", "referrer", "site"]) assert.match(corpo, new RegExp(`\\b${campo}:`), campo);
  const html = modeloGrupoVip.corpo({
    modo: "publica", conteudo: {}, marca: { nome: "", logo: null, cores: { principal: "", destaque: "", fundo: "", texto: "" }, cnpj: null, endereco: null, whatsapp: null, instagram: null, politicas: [] },
    escondidas: [], produtos: [], venda: null, brinde: null, filho: null, caminho: "/vip", endereco: (c) => c, foto: () => null, noAr: (c) => c, caminhoDoProduto: null, comProduto: false, srcDoChat: () => null,
    fotoDoValor: () => null, moldura: null as never, artigos: [], url: null, datas: null, loja: null,
  });
  for (const campo of ["whatsapp", "event_id", "page_url", "referrer", "site"]) assert.ok(html.includes(`name="${campo}"`), campo);
  assert.ok(html.includes('action="/api/p/site/cadastro"'));
});

test("Jornada lenta ou com erro não manda para a Meta; desligada manda", async () => {
  for (const [nucleo, esperado] of [
    [{ jornadaLigada: () => new Promise<boolean>(() => {}) }, null],
    [{ jornadaLigada: async () => Promise.reject(new Error("fora")) }, null],
    [{}, "123456789"],
  ] as const) {
    const m = mundo({ nucleo });
    const res = await (await receberCadastro(pedido(), m.rota)).json();
    await Promise.race([m.rodarDepois(), new Promise((r) => setTimeout(r, 50))]);
    assert.equal(res.pixel, esperado);
    assert.equal(m.capi.length, esperado ? 1 : 0);
  }
});

test("Jornada ligada sem cookie: consulta o cadastro anterior pela pessoa, mas a campanha da URL ganha", async () => {
  const sem = mundo({ ligada: true, origem: ORIGEM });
  await receberCadastro(pedido(), sem.rota);
  assert.deepEqual(sem.origens, [[A, "", { whatsapp: "+5511900000000" }]]);
  assert.equal(sem.linhas[0].cadastro.utm.campaign, "anuncio-do-mes");
  const url = mundo({ ligada: true, origem: ORIGEM });
  await receberCadastro(pedido({ corpo: { page_url: `${PAGINA_A}?utm_campaign=novo` } }), url.rota);
  assert.equal(url.linhas[0].cadastro.utm.campaign, "novo");
});

test("com visitante, o anúncio novo da URL ganha da visita antiga; link de dentro, sem fbclid, não", async () => {
  const casos: [string, string, string][] = [
    ["?utm_campaign=novo&fbclid=zz", PAGINA_A, "novo"],
    ["?utm_campaign=novo", "https://instagram.com/", "novo"],
    ["?utm_campaign=chat", PAGINA_A, "anuncio-do-mes"],
    ["?utm_campaign=chat", "https://www.girumo.com.br/bio/x", "anuncio-do-mes"],
    ["", "https://instagram.com/", "anuncio-do-mes"],
  ];
  for (const [busca, referrer, campanha] of casos) {
    const m = mundo({ ligada: true, origem: ORIGEM });
    await receberCadastro(pedido({ headers: { cookie: COOKIES }, corpo: { page_url: `${PAGINA_A}${busca}`, referrer } }), m.rota);
    assert.equal(m.linhas[0].cadastro.utm.campaign, campanha, `${busca} ${referrer}`);
  }
});

test("sem pixel na campanha vale o do link, só no navegador", async () => {
  const semPixel = async () => ({ name: "C", metadata: {} }) as never;
  const link = (pixelId: string) => async () => ({ id: "l", tenant_id: A, slug: "grupo-a", metadata: { pixelId } }) as never;
  const m = mundo({ nucleo: { campanha: semPixel, linkPeloSlug: link("987654321") } });
  assert.equal((await (await receberCadastro(pedido(), m.rota)).json()).pixel, "987654321");
  await m.rodarDepois();
  assert.equal(m.capi.length, 0);
  const ruim = mundo({ nucleo: { campanha: semPixel, linkPeloSlug: link('1");x') } });
  assert.equal((await (await receberCadastro(pedido(), ruim.rota)).json()).pixel, null);
});

test("o navegador de dentro do Pinterest é gente; sem user-agent é robô", async () => {
  const pin = mundo();
  const ua = "Mozilla/5.0 (Linux; Android 14) Chrome/129.0 Mobile Safari/537.36 [Pinterest/Android]";
  assert.equal((await (await receberCadastro(pedido({ headers: { "user-agent": ua } }), pin.rota)).json()).pixel, "123456789");
  const sem = mundo();
  assert.equal((await (await receberCadastro(pedido({ headers: { "user-agent": "" } }), sem.rota)).json()).pixel, null);
});

test("um Lead por número e campanha em 24 h, com o número em hash", async () => {
  const usadas = new Map<string, number>();
  const limitar = async (id: string, max: number, ms: number) => {
    assert.equal(ms, 86_400_000);
    assert.equal(id.includes("11900000000"), false);
    usadas.set(id, (usadas.get(id) ?? 0) + 1);
    return usadas.get(id)! > max;
  };
  const m = mundo({ nucleo: { limitar } });
  const um = await (await receberCadastro(pedido(), m.rota)).json();
  const outro = await (await receberCadastro(pedido({ corpo: { event_id: "evento-do-teste-2" } }), m.rota)).json();
  await m.rodarDepois();
  assert.equal(um.pixel, "123456789");
  assert.equal(outro.pixel, null);
  assert.equal(m.capi.length, 1);
});

test("o _fbc do cookie só entra se for do clique desta URL, ou sem clique no domínio da loja", async () => {
  const fbc = async (host: string, busca: string, cookie: string) => {
    const m = mundo();
    const base = host === HOST ? PAGINA_A : `https://${host}/s/vip`;
    await receberCadastro(pedido({ host, corpo: { page_url: `${base}${busca}` }, headers: { cookie: `_fbc=${cookie}` } }), m.rota);
    return m.linhas[0].cadastro.fbc;
  };
  assert.equal(await fbc(HOST, "", "fb.1.1.abc"), null);
  assert.equal(await fbc(HOST, "?fbclid=abc", "fb.1.1.abc"), "fb.1.1.abc");
  assert.equal(await fbc(HOST, "?fbclid=novo", "fb.1.1.abc"), null);
  assert.equal(await fbc("links.loja-a.com.br", "", "fb.1.1.abc"), "fb.1.1.abc");
  assert.equal(await fbc("links.loja-a.com.br", "?fbclid=novo", "fb.1.1.abc"), null);
});

test("teto do telefone: entrega o grupo sem cid, sem gravar nem mandar nada", async () => {
  const m = mundo({ rota: { limitar: async (id) => id.startsWith("cadastro-tel:") } });
  const res = await receberCadastro(pedido(), m.rota);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { redirect: "/r/grupo-a", pixel: null, evento: "", event_id: "" });
  const semJs = await (await receberCadastro(pedido({ formulario: true, corpo: { page_url: "" }, headers: { referer: PAGINA_A } }), m.rota)).text();
  assert.ok(semJs.includes('href="/r/grupo-a"'), semJs);
  await m.rodarDepois();
  assert.equal(m.linhas.length + m.capi.length, 0);
});

test("o teto por IP vem antes de qualquer leitura da loja", async () => {
  let leituras = 0;
  const m = mundo({ rota: { limitar: async () => true, lojaDoEndereco: async () => (leituras++, A) } });
  assert.equal((await receberCadastro(pedido(), m.rota)).status, 429);
  assert.equal(leituras, 0);
});

test("o voltar sem JavaScript nunca aponta para outro site", async () => {
  const m = mundo();
  const res = await receberCadastro(pedido({ formulario: true, corpo: { whatsapp: "1", page_url: `https://${HOST}//evil.com/x` } }), m.rota);
  assert.equal((await res.text()).includes("evil.com"), false);
});

test("página pausada não cadastra", async () => {
  const m = mundo({ rota: { mapa: async () => ({ paginas: { "/vip": "pausada" }, redirecionamentos: {}, modelos: {} }) } });
  assert.equal((await receberCadastro(pedido(), m.rota)).status, 404);
  assert.equal(m.linhas.length, 0);
});

/** Um modelo que grava o cadastro e segue na página (o quiz), sem depender do de verdade. */
function quiz(campanha: string | null = null, etiquetas: NonNullable<Modelo["cadastro"]>["etiquetas"] = (_c, r) => r.split(",")) {
  const modelo: Modelo = {
    ...modeloGrupoVip,
    id: "quiz",
    partes: [{ id: "p", nome: "P", campos: [{ id: "campanha", nome: "Campanha", tipo: "campanha", opcional: true }] }],
    cadastro: { etiquetas },
  };
  const lida: PaginaLida = {
    ...PAGINAS[`${A}/vip`],
    id: "pagina-quiz",
    modelo: "quiz",
    publicada: { conteudo: campanha ? { campanha } : {}, escondidas: [], versaoDoModelo: 1 },
    grupos: campanha === CAMPANHA_A ? { [CAMPANHA_A]: "grupo-a" } : {},
  };
  return { modelo: () => ({ modelo }), pagina: async () => lida } satisfies Partial<DepsDaRota>;
}
const comPixelDaLoja = (pixel: string | null) => ({
  ajustes: async () => ({ endereco: "loja-a", marca: {}, rastreio: { pixel, ga4: null } }),
});
const VAZIO = { redirect: null, pixel: null, evento: "", event_id: "" };

test("quiz sem campanha: grava sem link, leva o pixel da loja e nunca um link de grupo, sem CAPI", async () => {
  const m = mundo({ rota: { ...quiz(), ...comPixelDaLoja("555555555") } });
  const res = await receberCadastro(pedido(), m.rota);
  await m.rodarDepois();
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { redirect: null, pixel: "555555555", evento: "Lead", event_id: "evento-do-teste-1" });
  assert.equal(m.linhas[0].linkId, null);
  assert.equal(m.capi.length, 0);
});

test("quiz sem campanha: pixel torto, robô e 'só medir' não recebem pixel", async () => {
  for (const [pixel, headers] of [
    ['1");x', {}],
    ["555555555", { "user-agent": "Googlebot/2.1" }],
    ["555555555", { cookie: `_gjc_${marca}=2.1` }],
  ] as [string, Record<string, string>][]) {
    const m = mundo({ rota: { ...quiz(), ...comPixelDaLoja(pixel) } });
    assert.equal((await (await receberCadastro(pedido({ headers }), m.rota)).json()).pixel, null, pixel);
  }
});

test("quiz sem campanha: um Lead por número e página em 24 h", async () => {
  const usadas: string[] = [];
  const m = mundo({
    rota: { ...quiz(), ...comPixelDaLoja("555555555") },
    nucleo: { limitar: async (id) => (usadas.push(id), usadas.length > 1) },
  });
  const um = await (await receberCadastro(pedido(), m.rota)).json();
  const dois = await (await receberCadastro(pedido({ corpo: { event_id: "evento-do-teste-2" } }), m.rota)).json();
  assert.deepEqual([um.pixel, dois.pixel], ["555555555", null]);
  assert.match(usadas[0], new RegExp(`^cadastro-lead:${A}:pagina-quiz:[0-9a-f]{32}$`));
});

test("quiz com campanha: pixel e CAPI dela, linha no link dela, redirect null", async () => {
  const m = mundo({ rota: { ...quiz(CAMPANHA_A), ...comPixelDaLoja("555555555") } });
  const res = await receberCadastro(pedido(), m.rota);
  await m.rodarDepois();
  assert.deepEqual(await res.json(), { redirect: null, pixel: "123456789", evento: "Lead", event_id: "evento-do-teste-1" });
  assert.equal(m.linhas[0].linkId, "link-grupo-a");
  assert.equal(m.capi.length, 1);
});

test("quiz com campanha sem pixel: vale o da loja", async () => {
  const m = mundo({ rota: { ...quiz(CAMPANHA_A), ...comPixelDaLoja("555555555") }, nucleo: { campanha: async () => ({ name: "Sem pixel", metadata: {} }) as never } });
  const res = await receberCadastro(pedido(), m.rota);
  assert.equal((await res.json()).pixel, "555555555");
});

test("quiz com campanha que sumiu ou não é da loja: segue sem ela, nunca 409", async () => {
  const casos: Opcoes[] = [
    { rota: quiz(CAMPANHA_B) },
    { rota: quiz(CAMPANHA_A), nucleo: { linkPeloSlug: async () => null } },
    { rota: quiz(CAMPANHA_A), nucleo: { linkPeloSlug: async () => ({ id: "l", tenant_id: B }) as never } },
    { rota: quiz(CAMPANHA_A), nucleo: { campanha: async () => null as never } },
  ];
  for (const o of casos) {
    const m = mundo({ ...o, rota: { ...o.rota, ...comPixelDaLoja("555555555") } });
    const res = await receberCadastro(pedido(), m.rota);
    await m.rodarDepois();
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { redirect: null, pixel: "555555555", evento: "Lead", event_id: "evento-do-teste-1" });
    assert.equal(m.linhas[0].linkId, null);
    assert.equal(m.capi.length, 0);
  }
});

test("quiz: teto do telefone e honeypot respondem sem link de grupo", async () => {
  const m = mundo({ rota: { ...quiz(CAMPANHA_A), limitar: async (id) => id.startsWith("cadastro-tel:") } });
  assert.deepEqual(await (await receberCadastro(pedido(), m.rota)).json(), VAZIO);
  const semJs = await (await receberCadastro(pedido({ formulario: true, corpo: { page_url: "" }, headers: { referer: PAGINA_A } }), m.rota)).text();
  assert.equal(semJs.includes("/r/"), false, semJs);
  assert.deepEqual(await (await receberCadastro(pedido({ corpo: { site: "x" } }), m.rota)).json(), VAZIO);
  assert.equal(m.linhas.length, 0);
});

test("quiz sem JavaScript: página de recebido, sem botão de grupo", async () => {
  const m = mundo({ rota: quiz(CAMPANHA_A) });
  const res = await receberCadastro(pedido({ formulario: true, corpo: { page_url: "" }, headers: { referer: PAGINA_A } }), m.rota);
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.ok(html.includes("Recebido"), html);
  assert.equal(html.includes("<a "), false, html);
  assert.equal(m.linhas.length, 1);
});

test("quiz: as respostas viram etiquetas do modelo, com conteúdo publicado e marca, aparadas em 12 de 40", async () => {
  const vistos: unknown[][] = [];
  const longa = "é".repeat(39) + "😀x";
  const m = mundo({
    rota: quiz(CAMPANHA_A, (...a) => {
      vistos.push(a);
      return ["", "  ", "a\u001fb\u0000", longa, ...Array.from({ length: 20 }, (_, i) => `t${i}`)];
    }),
  });
  await receberCadastro(pedido({ corpo: { respostas: "1,2" } }), m.rota);
  assert.deepEqual(vistos[0].slice(0, 2), [{ campanha: CAMPANHA_A }, "1,2"]);
  assert.equal(typeof (vistos[0][2] as { nome: string }).nome, "string");
  assert.deepEqual(m.linhas[0].tags, ["ab", "é".repeat(39) + "😀", ...Array.from({ length: 10 }, (_, i) => `t${i}`)]);
});

test("grupo VIP ignora as respostas", async () => {
  const m = mundo();
  const res = await receberCadastro(pedido({ corpo: { respostas: "1,2" } }), m.rota);
  assert.match((await res.json()).redirect, /^\/r\/grupo-a\?cid=/);
  assert.deepEqual(m.linhas[0].tags, []);
});

test("no domínio do site a página é /<caminho>; o mesmo endereço no de links, ou /s no do site, não é página", async () => {
  const enviar = async (host: string, caminho: string) => {
    const m = mundo();
    const res = await receberCadastro(pedido({ host, corpo: { page_url: `https://${host}${caminho}` } }), m.rota);
    return { status: res.status, lojas: m.linhas.map((l) => l.tenantId) };
  };
  assert.deepEqual(await enviar("loja-a.com.br", "/vip"), { status: 200, lojas: [A] });
  assert.deepEqual(await enviar("links.loja-a.com.br", "/s/vip"), { status: 200, lojas: [A] });
  for (const [host, caminho] of [["links.loja-a.com.br", "/vip"], ["loja-a.com.br", "/s/vip"], ["loja-a.com.br", "/"], ["outra.com.br", "/vip"]]) {
    assert.deepEqual(await enviar(host, caminho), { status: 404, lojas: [] }, `${host}${caminho}`);
  }
});

test("aviso ligado: a permissão do Lead recebe o 'pode' deste pedido, que o banco pode ainda não ter", async () => {
  const perguntas: unknown[] = [];
  const lojaComAviso = { aviso: { modo: "aviso", versao: 3 }, telefonesDaLoja: [] } as never;
  const m = mundo({ ligada: true, nucleo: {
    lerSite: async () => lojaComAviso, caminho: async () => ({ conversoes: null, loja: lojaComAviso }),
    pode: async (_t, _c, q) => { perguntas.push(q.podeNaVersao); return q.podeNaVersao === 3; },
  } });
  const res = await receberCadastro(pedido({ headers: { cookie: `${COOKIES}; _gjc_${marca}=1.3.t0abcd` } }), m.rota);
  await m.rodarDepois();
  assert.deepEqual([(await res.json()).pixel, perguntas, m.capi.length], ["123456789", [3], 1]);
});

test("quem saiu da lista: sem pixel na tela, como nos outros motivos; não saber só cala com o aviso ligado", async () => {
  const semResposta = () => new Promise<boolean>(() => {});
  const aviso = { lerSite: async () => ({ aviso: { modo: "aviso", versao: 3 } }) as never };
  const casos: [string, boolean, Partial<DepsDoCadastro>, string | null][] = [
    ["na lista, Jornada desligada", false, { naLista: async () => true }, null],
    ["na lista, Jornada ligada", true, { naLista: async () => true }, null],
    ["fora da lista", false, {}, "123456789"],
    ["lista lenta, sem aviso", true, { naLista: semResposta }, "123456789"],
    ["lista com erro, Jornada desligada", false, { naLista: async () => Promise.reject(new Error("fora")) }, "123456789"],
    ["lista lenta, com aviso", true, { ...aviso, naLista: semResposta }, null],
  ];
  for (const [nome, ligada, nucleo, pixel] of casos) {
    const m = mundo({ ligada, nucleo });
    const res = await receberCadastro(pedido({ headers: { cookie: `${COOKIES}; _gjc_${marca}=1.3` } }), m.rota);
    assert.deepEqual(await res.json(), { redirect: `/r/grupo-a?cid=${m.linhas[0].id}`, pixel, evento: "Lead", event_id: "evento-do-teste-1" }, nome);
    // O do servidor não depende disto: `pode` pergunta por ele, com tempo.
    await m.rodarDepois();
    assert.equal(m.capi.length, 1, nome);
  }
});
