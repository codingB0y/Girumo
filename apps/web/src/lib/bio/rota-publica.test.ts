// apps/web/src/lib/bio/rota-publica.test.ts
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { before, test } from "node:test";

import type { WorkStore } from "next/dist/server/app-render/work-async-storage.external";

import type { BuscaPorSlug, DadosDaPagina, PaginaAchada } from "@/lib/bio/cache";
import type { DepsBio } from "@/lib/bio/rota-publica";
import { documentoPadrao } from "@/lib/bio/documento";
import { renderPaginaBio } from "@/lib/bio/render";
import { montarGv } from "@/lib/jornada/codigo";
import type { DepsDoServidor } from "@/lib/jornada/servidor";
import { marcaDaLoja } from "@/lib/stores/jornada-sites";
import type { CorpoDaIngestao } from "@/lib/stores/jornada-visitas";
import { IDS, dadosFalsos } from "@/test/bio-dados-falsos";

/**
 * `responderBio` com cache e banco trocados por funções (`DepsBio`). A visita vai
 * para o `after()`: o escopo falso só guarda a tarefa e o teste a roda quando
 * quer — é assim que se prova que a página não espera o banco.
 */

// O Next lê este global uma vez, quando carrega: antes do import (dinâmico, no `before`).
(globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage = AsyncLocalStorage;

const PAGINA = "3f2a1b4c-5d6e-4f70-8a91-b2c3d4e5f607";
const NONCE = "bm9uY2UtZG8tdGVzdGUtMTIz"; // base64 de "nonce-do-teste-123": passa no nonceAttribute
const GENTE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";

let modulo: typeof import("./rota-publica");
let servidorDaJornada: typeof import("@/lib/jornada/servidor");
let noEscopo: (fn: () => Promise<Response>) => Promise<Response>;
const depois: (() => Promise<unknown>)[] = [];

before(async () => {
  const { workAsyncStorage } = await import("next/dist/server/app-render/work-async-storage.external");
  const escopo = {
    afterContext: { after: (tarefa: () => Promise<unknown>) => void depois.push(tarefa) },
  } as unknown as WorkStore;
  noEscopo = (fn) => workAsyncStorage.run(escopo, fn);
  modulo = await import("./rota-publica");
  servidorDaJornada = await import("@/lib/jornada/servidor");
});

function dados(): DadosDaPagina {
  return {
    tenantId: "loja-a",
    slug: "atelie-da-ana",
    documento: documentoPadrao({ nome: "Ateliê da Ana", campanhaId: null }),
    paginaId: PAGINA,
    campanhas: {},
    linksEscondidos: [],
    origem: "https://www.girumo.com.br",
    dominioProprio: false,
  };
}

type Opcoes = { busca?: BuscaPorSlug | Error; dono?: string | null | Error; loja?: DadosDaPagina | null | Error };

function cenario(o: Opcoes = {}) {
  depois.length = 0;
  const buscados: string[] = [];
  const contados: [string, string][] = [];
  const consultas: string[] = [];
  const busca = o.busca === undefined ? { tipo: "pagina" as const, dados: dados() } : o.busca;
  const deps: DepsBio = {
    porSlug: async (slug: string): Promise<BuscaPorSlug> => {
      buscados.push(slug);
      if (busca instanceof Error) throw busca;
      return busca;
    },
    donoDoHost: async (host: string): Promise<string | null> => {
      consultas.push(`host:${host}`);
      if (o.dono instanceof Error) throw o.dono;
      return o.dono ?? null;
    },
    daLoja: async (tenantId: string, origem: string): Promise<DadosDaPagina | null> => {
      consultas.push(`loja:${tenantId}:${origem}`);
      if (o.loja instanceof Error) throw o.loja;
      return o.loja ?? null;
    },
    contar: async (paginaId: string, alvo: string): Promise<void> => {
      contados.push([paginaId, alvo]);
    },
    visita: async () => null,
    aviso: async () => null,
    etiqueta: async () => null,
  };
  return { deps, buscados, contados, consultas };
}

function pedido(caminho: string, i: { metodo?: string; ua?: string | null; ip?: string; host?: string; extra?: Record<string, string> } = {}): Request {
  const headers: Record<string, string> = {
    host: i.host ?? "www.girumo.com.br",
    "x-nonce": NONCE,
    "x-forwarded-for": i.ip ?? "203.0.113.10",
    ...i.extra,
  };
  if (i.ua !== null) headers["user-agent"] = i.ua ?? GENTE;
  return new Request(`https://www.girumo.com.br${caminho}`, { method: i.metodo ?? "GET", headers });
}

function responder(req: Request, slug: string, deps: ReturnType<typeof cenario>["deps"]): Promise<Response> {
  return noEscopo(() => modulo.responderBio(req, slug, deps));
}

/** O que o Next faz depois que a resposta sai. */
async function rodarDepois(): Promise<void> {
  for (const tarefa of depois.splice(0)) await tarefa();
}

test("página publicada: 200, HTML com o nonce da request, noindex", async () => {
  const { deps, buscados } = cenario();
  const res = await responder(pedido("/bio/atelie-da-ana"), "atelie-da-ana", deps);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal(res.headers.get("x-robots-tag"), "noindex");
  assert.equal(res.headers.get("cache-control"), "private, no-store");
  const html = await res.text();
  assert.ok(html.includes(`nonce="${NONCE}"`), "o <style>/<script> perdeu o nonce do middleware");
  assert.ok(html.includes(`data-pagina="${PAGINA}"`));
  assert.deepEqual(buscados, ["atelie-da-ana"]);
});

test("slug antigo: 301 para o atual, no-store, levando a query; não conta visita", async () => {
  const { deps } = cenario({ busca: { tipo: "mudou", slugAtual: "atelie-novo" } });
  const res = await responder(pedido("/bio/atelie-velho?utm_source=ig"), "atelie-velho", deps);
  assert.equal(res.status, 301);
  assert.equal(res.headers.get("location"), "/bio/atelie-novo?utm_source=ig");
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(depois.length, 0);
});

test("inexistente, não publicada ou bloqueada (o cache devolve null): 404 HTML com o nonce", async () => {
  const { deps } = cenario({ busca: null });
  const res = await responder(pedido("/bio/nao-existe"), "nao-existe", deps);
  assert.equal(res.status, 404);
  assert.equal(res.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal(res.headers.get("x-robots-tag"), "noindex");
  assert.equal(res.headers.get("cache-control"), "private, no-store");
  const html = await res.text();
  assert.match(html, /Página não encontrada/);
  assert.ok(html.includes(`nonce="${NONCE}"`));
  assert.equal(depois.length, 0);
});

test("slug atual fora do formato (dado podre no banco) não vira Location: 404", async () => {
  for (const slugAtual of ["//evil.com", "Atelie", "a/../b", "x\r\nset-cookie: a=b"]) {
    const { deps } = cenario({ busca: { tipo: "mudou", slugAtual } });
    const res = await responder(pedido("/bio/atelie-velho"), "atelie-velho", deps);
    assert.equal(res.status, 404, slugAtual);
    assert.equal(res.headers.get("location"), null, slugAtual);
  }
});

test("slug fora do formato nem chega no cache", async () => {
  for (const slug of ["Atelie", "at", "a".repeat(41), "_dominio", "ateliê", "a--b", "-ab", "ab-"]) {
    const { deps, buscados } = cenario();
    const res = await responder(pedido(`/bio/${encodeURIComponent(slug)}`), slug, deps);
    assert.equal(res.status, 404, slug);
    assert.deepEqual(buscados, [], slug);
  }
});

test("visita: GET de gente conta uma vez, depois da resposta", async () => {
  const { deps, contados } = cenario();
  const res = await responder(pedido("/bio/atelie-da-ana", { ip: "203.0.113.21" }), "atelie-da-ana", deps);
  assert.equal(res.status, 200);
  assert.deepEqual(contados, [], "contou antes de responder");
  await rodarDepois();
  assert.deepEqual(contados, [[PAGINA, "visita"]]);
});

test("HEAD, prefetch e robô não contam visita", async () => {
  const casos = [
    pedido("/bio/atelie-da-ana", { metodo: "HEAD" }),
    pedido("/bio/atelie-da-ana", { extra: { "sec-purpose": "prefetch;prerender" } }),
    pedido("/bio/atelie-da-ana", { extra: { purpose: "prefetch" } }),
    pedido("/bio/atelie-da-ana", { ua: "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)" }),
    pedido("/bio/atelie-da-ana", { ua: "WhatsApp/2.23.20.0" }),
    pedido("/bio/atelie-da-ana", { ua: null }),
  ];
  for (const req of casos) {
    const { deps, contados } = cenario();
    const res = await responder(req, "atelie-da-ana", deps);
    assert.equal(res.status, 200);
    await rodarDepois();
    assert.deepEqual(contados, [], `${req.method} ${req.headers.get("user-agent")} ${req.headers.get("sec-purpose") ?? req.headers.get("purpose")}`);
  }
});

test("teto por IP e página: a 31ª visita do minuto não conta; outro IP conta", async () => {
  const { deps, contados } = cenario();
  for (let i = 0; i < 31; i++) {
    await responder(pedido("/bio/atelie-da-ana", { ip: "203.0.113.31" }), "atelie-da-ana", deps);
  }
  await responder(pedido("/bio/atelie-da-ana", { ip: "203.0.113.32" }), "atelie-da-ana", deps);
  await rodarDepois();
  assert.equal(contados.length, 31);
});

test("falha ao contar não derruba nada: vai pro log", async (t) => {
  const erros = t.mock.method(console, "error", () => {});
  const { deps } = cenario();
  deps.contar = async () => {
    throw new Error("banco caiu");
  };
  const res = await responder(pedido("/bio/atelie-da-ana", { ip: "203.0.113.40" }), "atelie-da-ana", deps);
  assert.equal(res.status, 200);
  await rodarDepois();
  assert.equal(erros.mock.callCount(), 1);
  assert.match(String(erros.mock.calls[0].arguments[0]), /visita não contada/);
});

test("cache ou banco fora do ar: 503 de texto, sem cache, e o erro no log", async (t) => {
  const erros = t.mock.method(console, "error", () => {});
  const { deps } = cenario({ busca: new Error("banco caiu") });
  const res = await responder(pedido("/bio/atelie-da-ana"), "atelie-da-ana", deps);
  assert.equal(res.status, 503);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.match(await res.text(), /Tente de novo/);
  assert.equal(erros.mock.callCount(), 1);
});

test("raiz do domínio próprio: a página da loja dona do host, com a origem dele; conta visita", async () => {
  const loja = { ...dados(), origem: "https://links.atelie-da-ana.test", dominioProprio: true };
  const { deps, consultas, contados } = cenario({ dono: "loja-a", loja });
  const res = await responder(pedido("/bio/_dominio", { host: "Links.Atelie-da-Ana.test:443", ip: "203.0.113.50" }), "_dominio", deps);
  assert.equal(res.status, 200);
  assert.ok((await res.text()).includes(`data-pagina="${PAGINA}"`));
  assert.deepEqual(consultas, ["host:links.atelie-da-ana.test", "loja:loja-a:https://links.atelie-da-ana.test"]);
  await rodarDepois();
  assert.deepEqual(contados, [[PAGINA, "visita"]]);
});

test("_dominio no host do Girumo é 404 HTML, sem consultar nada", async () => {
  for (const host of ["www.girumo.com.br", "app.girumo.com.br", "localhost:3000"]) {
    const { deps, consultas, buscados } = cenario({ dono: "loja-a", loja: dados() });
    const res = await responder(pedido("/bio/_dominio", { host }), "_dominio", deps);
    assert.equal(res.status, 404, host);
    assert.equal(res.headers.get("content-type"), "text/html; charset=utf-8", host);
    assert.deepEqual([...consultas, ...buscados], [], host);
  }
});

test("domínio sem dono ativo, ou loja sem página: o 404 de texto do middleware", async () => {
  const host = "links.atelie-da-ana.test";
  const casos: [Opcoes, string[]][] = [
    [{ dono: null }, [`host:${host}`]], // sem dono, a loja nem é procurada
    [{ dono: "loja-a", loja: null }, [`host:${host}`, `loja:loja-a:https://${host}`]],
  ];
  for (const [o, esperadas] of casos) {
    const { deps, consultas } = cenario(o);
    const res = await responder(pedido("/bio/_dominio", { host }), "_dominio", deps);
    assert.equal(res.status, 404);
    assert.equal(res.headers.get("content-type"), "text/plain; charset=utf-8");
    assert.equal(await res.text(), "Link não encontrado.");
    assert.deepEqual(consultas, esperadas);
  }
});

test("raiz do domínio com o banco fora do ar: 503, sem cache", async (t) => {
  const erros = t.mock.method(console, "error", () => {});
  const casos: Opcoes[] = [{ dono: new Error("banco caiu") }, { dono: "loja-a", loja: new Error("banco caiu") }];
  for (const o of casos) {
    const { deps } = cenario(o);
    const res = await responder(pedido("/bio/_dominio", { host: "links.atelie-da-ana.test" }), "_dominio", deps);
    assert.equal(res.status, 503);
    assert.equal(res.headers.get("content-type"), "text/plain; charset=utf-8");
    assert.match(res.headers.get("cache-control") ?? "", /no-store/);
    assert.match(await res.text(), /Tente de novo/);
  }
  assert.equal(erros.mock.callCount(), casos.length);
});

// ---------------------------------------------------------------- Jornada

const GIRUMO = "www.girumo.com.br";
const DOMINIO = "links.loja-exemplo.com.br";
const VISITANTE = "7k3f2".padEnd(26, "a");
const VISITA = "8m4g3".padEnd(26, "b");
const AGORA = new Date("2026-12-24T12:00:00.000Z");
let lojas = 0;

/** A página de uma loja com a Jornada de verdade por trás, sem rede. O servidor lembra de cada loja: uma nova por vez. */
function comJornada(muda: Partial<DepsDoServidor> = {}) {
  const loja = `loja-da-jornada-${++lojas}`;
  const falsos = dadosFalsos();
  const links = falsos.documento.links.map((l) => {
    if (l.id === IDS.whatsapp && l.tipo === "whatsapp") return { ...l, numero: "5511900000000" };
    if (l.id === IDS.catalogo && l.tipo === "link") return { ...l, url: "https://loja-exemplo.com.br/kits?cor=azul" };
    if (l.id === IDS.canal && l.tipo === "link") return { ...l, url: "https://seguro.loja-exemplo.com.br/r/ABCDE12345" };
    return l;
  });
  const pagina: DadosDaPagina = { ...falsos, documento: { ...falsos.documento, links }, tenantId: loja, slug: "loja-exemplo" };
  const corpos: CorpoDaIngestao[] = [];
  const passos: string[] = [];
  const servidor: DepsDoServidor = {
    comBanco: () => true,
    agora: () => AGORA,
    jornadaLigada: async () => {
      passos.push("jornada");
      return true;
    },
    lerSite: async (tenantId) => ({
      tenantId,
      chave: "gs_abcdefghij012345",
      dominios: ["loja-exemplo.com.br"],
      checkout: ["seguro.loja-exemplo.com.br"],
      aviso: { modo: "sem_aviso", versao: 1, texto: null, link: null, sem_visita: false, declarado_em: null, declarado_por: null },
      telefonesDaLoja: [],
      janelaDias: 30,
      funis: [],
      avisosCalados: {},
    }),
    enderecosDaLoja: async (s) => ({ dominios: [...s.dominios, DOMINIO, GIRUMO], checkout: s.checkout }),
    limitar: async () => false,
    gravarPacote: async (_t, corpo) => {
      corpos.push(corpo);
      return { visitaId: "v1", visitanteId: "g1", pessoaId: null };
    },
    identificar: async () => null,
    depois: (tarefa) => void depois.push(tarefa),
    ...muda,
  };
  const base = cenario({ dono: loja });
  const deps: DepsBio = {
    ...base.deps,
    porSlug: async (slug: string, aoAchar?: (a: PaginaAchada) => void): Promise<BuscaPorSlug> => {
      if (slug !== pagina.slug) return { tipo: "mudou", slugAtual: pagina.slug };
      aoAchar?.({ id: pagina.paginaId, tenantId: loja, slug });
      await new Promise((r) => setImmediate(r));
      passos.push("pagina");
      return { tipo: "pagina", dados: pagina };
    },
    daLoja: async (_t: string, origem: string): Promise<DadosDaPagina | null> => {
      await new Promise((r) => setImmediate(r));
      passos.push("pagina");
      return { ...pagina, origem, dominioProprio: true };
    },
    visita: (req, o) => servidorDaJornada.visitaDoServidor(req, o, servidor),
  };
  const semRecurso = (d: DadosDaPagina = pagina) => renderPaginaBio(d, { modo: "publica", nonce: NONCE, animarEntrada: d.documento.animar });
  return { deps, loja, pagina, corpos, passos, semRecurso, contados: base.contados };
}
const cookiesDe = (res: Response) => res.headers.getSetCookie();
const cabecalhosDe = (res: Response) => Object.fromEntries(res.headers);
const O_SCRIPT = /<script[\s\S]*<\/script>/;
const CABECALHOS = { "cache-control": "private, no-store", "content-type": "text/html; charset=utf-8", "x-robots-tag": "noindex" };

test("Jornada desligada, falhando ou pendurada: a página e os cabeçalhos de sempre, sem cookie", async (t) => {
  t.mock.method(console, "error", () => {});
  const casos: Partial<DepsDoServidor>[] = [
    { jornadaLigada: async () => false },
    { comBanco: () => false },
    { lerSite: async () => Promise.reject(new Error("banco caiu")) },
    { lerSite: () => new Promise(() => {}) },
  ];
  for (const muda of casos) {
    const c = comJornada(muda);
    const inicio = performance.now();
    const res = await responder(pedido("/bio/loja-exemplo"), "loja-exemplo", c.deps);
    assert.ok(performance.now() - inicio < 400);
    assert.equal(res.status, 200);
    assert.equal(await res.text(), c.semRecurso());
    assert.deepEqual(cabecalhosDe(res), CABECALHOS);
    await rodarDepois();
    assert.equal(c.corpos.length, 0);
    assert.equal(c.contados.length, 1, "a contagem de hoje fica igual");
  }
});

test("Jornada ligada: só o script muda, os dois cookies saem, e a loja não aparece em lugar nenhum", async () => {
  const c = comJornada();
  const res = await responder(pedido("/bio/loja-exemplo?utm_source=ig"), "loja-exemplo", c.deps);
  const html = await res.text();
  assert.notEqual(html, c.semRecurso());
  assert.equal(html.replace(O_SCRIPT, ""), c.semRecurso().replace(O_SCRIPT, ""));
  const marca = marcaDaLoja(c.loja);
  assert.deepEqual(cookiesDe(res).map((l) => l.split("=")[0]), [`_gj_${marca}`, `_gjv_${marca}`]);
  assert.ok(!`${html}${JSON.stringify([...res.headers])}`.includes(c.loja), "o id da loja vazou");
  const visitante = cookiesDe(res)[0].split(/[=;]/)[1];
  const script = html.match(O_SCRIPT)?.[0] ?? "";
  assert.ok(script.includes(encodeURIComponent(`(${visitante.slice(0, 5).toUpperCase()})`)), "sem o código no WhatsApp");
  assert.ok(script.includes(`https://loja-exemplo.com.br/kits?cor=azul&gv=${visitante}.`));
  assert.ok(script.includes(`/r/ABCDE12345?metadata[gj]=${visitante}`));
  assert.ok(script.includes(`.${marca}"`), "o gv leva a marca da loja");
  assert.doesNotMatch(script, /vip-exemplo|google\.com\/maps|replaceState/);
});

test("Jornada: grava uma `pagina` do funil bio, no caminho de cada host, e a contagem de hoje também", async () => {
  const casos = [
    { req: pedido("/bio/loja-exemplo?utm_source=ig"), slug: "loja-exemplo", host: GIRUMO, caminho: "/bio/loja-exemplo" },
    { req: pedido("/bio/_dominio", { host: DOMINIO }), slug: "_dominio", host: DOMINIO, caminho: "/" },
  ];
  for (const { req, slug, host, caminho } of casos) {
    const c = comJornada();
    const res = await responder(req, slug, c.deps);
    assert.equal(cookiesDe(res).length, 2, host);
    await rodarDepois();
    assert.equal(c.corpos.length, 1, host);
    const [corpo] = c.corpos;
    assert.equal(corpo.surface, "bio");
    assert.deepEqual(corpo.events.map((e) => [e.kind, e.host, e.path]), [["pagina", host, caminho]]);
    assert.deepEqual(corpo.pages, [{ host, path: caminho, funnel: "bio", source: "auto" }]);
    assert.equal(c.contados.length, 1);
  }
});

test("Jornada: a visita é lida junto com o segundo passo da página, nos dois hosts", async () => {
  for (const [req, slug] of [[pedido("/bio/loja-exemplo"), "loja-exemplo"], [pedido("/bio/_dominio", { host: DOMINIO }), "_dominio"]] as const) {
    const c = comJornada();
    await responder(req, slug, c.deps);
    assert.deepEqual(c.passos, ["jornada", "pagina"], slug);
  }
});

test("Jornada: 301, 404 e 503 não levam cookie nem gravam visita", async (t) => {
  t.mock.method(console, "error", () => {});
  const mudou = comJornada();
  const some = comJornada();
  const cai = comJornada();
  const semPagina = comJornada();
  const casos: [Response, number][] = [
    [await responder(pedido("/bio/loja-antiga"), "loja-antiga", mudou.deps), 301],
    [await responder(pedido("/bio/nao-existe"), "nao-existe", { ...some.deps, porSlug: async () => null }), 404],
    [
      await responder(pedido("/bio/loja-exemplo"), "loja-exemplo", {
        ...cai.deps,
        porSlug: async (_s: string, aoAchar?: (a: PaginaAchada) => void) => {
          aoAchar?.({ id: PAGINA, tenantId: cai.loja, slug: "loja-exemplo" });
          throw new Error("banco caiu");
        },
      }),
      503,
    ],
    [await responder(pedido("/bio/_dominio", { host: DOMINIO }), "_dominio", { ...semPagina.deps, daLoja: async () => null }), 404],
  ];
  for (const [res, status] of casos) {
    assert.equal(res.status, status);
    assert.deepEqual(cookiesDe(res), [], String(status));
  }
  assert.equal(depois.length, 0);
});

test("Jornada: robô, HEAD e prefetch recebem a página de sempre, sem visita", async () => {
  const c = comJornada();
  for (const req of [
    pedido("/bio/loja-exemplo", { ua: "WhatsApp/2.23.20.0" }),
    pedido("/bio/loja-exemplo", { metodo: "HEAD" }),
    pedido("/bio/loja-exemplo", { extra: { "sec-purpose": "prefetch" } }),
  ]) {
    const res = await responder(req, "loja-exemplo", c.deps);
    assert.equal(await res.text(), c.semRecurso());
    assert.deepEqual(cookiesDe(res), []);
  }
  await rodarDepois();
  assert.equal(c.corpos.length, 0);
});

test("Jornada: `gv` na URL continua a visita e sai do endereço; vencido, ou com a loja fora do ar, sai do mesmo jeito", async (t) => {
  t.mock.method(console, "error", () => {});
  const c = comJornada();
  const gv = montarGv(VISITANTE, VISITA, marcaDaLoja(c.loja), AGORA);
  const res = await responder(pedido(`/bio/loja-exemplo?gv=${gv}`), "loja-exemplo", c.deps);
  assert.match(await res.text(), /replaceState/);
  assert.ok(cookiesDe(res)[0].includes(VISITANTE) && cookiesDe(res)[1].includes(VISITA));

  const vencido = montarGv(VISITANTE, VISITA, "00000000", new Date(0));
  assert.match(await (await responder(pedido(`/bio/loja-exemplo?gv=${vencido}`), "loja-exemplo", c.deps)).text(), /replaceState/);
  const caiu = comJornada({ jornadaLigada: async () => Promise.reject(new Error("banco caiu")) });
  const semVisita = await responder(pedido(`/bio/loja-exemplo?gv=${gv}`), "loja-exemplo", caiu.deps);
  assert.match(await semVisita.text(), /replaceState/, "o Pixel mandaria a chave do visitante para a Meta");
  assert.deepEqual(cookiesDe(semVisita), []);
  const daLoja = await responder(pedido("/bio/loja-exemplo?gv=promo"), "loja-exemplo", c.deps);
  assert.doesNotMatch(await daLoja.text(), /replaceState/);
});

// --- O aviso de cookies -------------------------------------------------------------------------

const CHAVE = "gs_abcdefghij012345";
const ETIQUETA = `<script async src="/j/t.js" data-girumo="${CHAVE}" data-so="aviso" nonce="${NONCE}"></script>`;

/** A página com pixel e GA4, numa loja com (ou sem) aviso na versão 2. */
async function abrirComAviso(o: { aviso?: boolean; cookie?: string; ua?: string; raiz?: boolean } = {}) {
  const comPixel = dados();
  comPixel.documento.rastreio = { metaPixelId: "2570456993268181", ga4Id: "G-ABC123DEF4" };
  const { deps } = cenario({ busca: { tipo: "pagina", dados: comPixel }, dono: "loja-a", loja: { ...comPixel, dominioProprio: true } });
  if (o.aviso !== false) {
    deps.aviso = async () => ({ versao: 2 });
    deps.etiqueta = async () => CHAVE;
  }
  const extra: Record<string, string> = o.cookie ? { cookie: o.cookie } : {};
  const req = o.raiz
    ? pedido("/bio/_dominio", { host: "links.loja-a.com.br", extra, ua: o.ua })
    : pedido("/bio/atelie-da-ana", { extra, ua: o.ua });
  const res = await responder(req, o.raiz ? "_dominio" : "atelie-da-ana", deps);
  return res.text();
}

test("sem aviso: o HTML é byte a byte o do renderizador sem aviso, com ou sem 'pode' guardado", async () => {
  const comPixel = dados();
  comPixel.documento.rastreio = { metaPixelId: "2570456993268181", ga4Id: "G-ABC123DEF4" };
  const antes = renderPaginaBio(comPixel, { modo: "publica", nonce: NONCE, animarEntrada: comPixel.documento.animar });
  assert.equal(await abrirComAviso({ aviso: false }), antes);
  assert.equal(await abrirComAviso({ aviso: false, cookie: `_gjc_${marcaDaLoja("loja-a")}=2.2` }), antes);
});

test("aviso sem 'pode': pixel e GA4 negados e a etiqueta só do aviso, nas duas rotas", async () => {
  for (const raiz of [false, true]) {
    const html = await abrirComAviso({ raiz });
    assert.ok(html.includes('window.fbq("consent","revoke");window.fbq("set"'), String(raiz));
    assert.ok(html.includes('gt("consent","default"'), String(raiz));
    assert.ok(html.includes(ETIQUETA), String(raiz));
  }
});

test("aviso com 'pode' nos cookies: nada negado, o gtag no window e a etiqueta", async () => {
  const casos = [
    { cookie: `_gjc_${marcaDaLoja("loja-a")}=1.2.t0abcd` },
    // No domínio da loja o cookie não leva sufixo.
    { cookie: "_gjc=1.2", raiz: true },
  ];
  for (const o of casos) {
    const html = await abrirComAviso(o);
    assert.doesNotMatch(html, /"consent"/);
    assert.ok(html.includes("gt=w.gtag=function"), o.cookie);
    assert.ok(html.includes(ETIQUETA), o.cookie);
  }
  const outra = await abrirComAviso({ cookie: `_gjc_${marcaDaLoja("loja-b")}=1.2` });
  assert.ok(outra.includes('"consent"'), "o 'pode' de outra loja não vale");
});

test("robô em loja com aviso: sem a etiqueta, e nada concedido", async () => {
  const html = await abrirComAviso({ ua: "facebookexternalhit/1.1" });
  assert.doesNotMatch(html, /j\/t\.js/);
  assert.ok(html.includes('window.fbq("consent","revoke")'));
});
