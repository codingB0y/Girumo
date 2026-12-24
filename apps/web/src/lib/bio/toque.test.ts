import assert from "node:assert/strict";
import { test } from "node:test";

import type { DadosRender } from "@/lib/bio/documento";
import { customHostRoute, skipsFirstPartyMiddleware } from "@/lib/custom-domains/host";
import { visitaDoServidor, type DepsDoServidor } from "@/lib/jornada/servidor";
import { marcaDaLoja } from "@/lib/stores/jornada-sites";
import type { CorpoDaIngestao } from "@/lib/stores/jornada-visitas";
import { IDS, dadosFalsos } from "@/test/bio-dados-falsos";
import { responderToque, type DepsToque } from "./toque";

/**
 * `responderToque` com o cache e o banco trocados por funções (`DepsToque`): o
 * `paginaPublicaPorId` de verdade usa `unstable_cache`, que não roda fora do Next.
 * O teto é o de verdade (sem Upstash, o `checkRateLimit` cai no balde em memória):
 * cada teste usa um IP próprio do bloco de documentação (RFC 5737).
 */

const ROTA = "https://www.girumo.com.br/api/p/bio/toque";
const GENTE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";
/** uuid válido que não é botão da página. */
const OUTRO = "f0e1d2c3-b4a5-4968-8776-655443322110";

/** O corpo que o `sendBeacon` da página manda (script.ts): 87 bytes. */
const beacon = (p: string, l: string) => `{"p":"${p}","l":"${l}"}`;

function cenario(busca: DadosRender | null | Error = dadosFalsos()) {
  const buscados: string[] = [];
  const contados: [string, string][] = [];
  const deps: DepsToque = {
    porId: async (id: string) => {
      buscados.push(id);
      if (busca instanceof Error) throw busca;
      return busca && { ...busca, tenantId: "loja-exemplo", slug: "loja-exemplo" };
    },
    contar: async (paginaId: string, alvo: string) => {
      contados.push([paginaId, alvo]);
    },
    visita: async () => null,
  };
  return { deps, buscados, contados };
}

function pedido(corpo: string, i: { ip: string; ua?: string | null; headers?: Record<string, string> }): Request {
  const headers: Record<string, string> = {
    "content-type": "text/plain;charset=UTF-8",
    "x-forwarded-for": i.ip,
    ...i.headers,
  };
  if (i.ua !== null) headers["user-agent"] = i.ua ?? GENTE;
  return new Request(ROTA, { method: "POST", headers, body: corpo });
}

test("toque em cada tipo de botão da página: 204 sem corpo, conta uma vez (página, link)", async () => {
  for (const link of [IDS.whatsapp, IDS.catalogo, IDS.grupo, IDS.endereco, IDS.canal]) {
    const { deps, buscados, contados } = cenario();
    const res = await responderToque(pedido(beacon(IDS.pagina, link), { ip: "203.0.113.70" }), deps);
    assert.equal(res.status, 204, link);
    assert.equal(await res.text(), "", link);
    assert.deepEqual(buscados, [IDS.pagina], link);
    assert.deepEqual(contados, [[IDS.pagina, link]], link);
  }
});

test("corpo: até 256 bytes lidos conta, 257 não, diga o Content-Length o que disser", async (t) => {
  t.mock.method(console, "warn", () => {});
  const valido = beacon(IDS.pagina, IDS.whatsapp); // espaço depois do JSON continua JSON válido
  const casos: [string, Record<string, string>, number][] = [
    [valido + " ".repeat(256 - valido.length), { "content-length": "99999" }, 1],
    [valido + " ".repeat(257 - valido.length), { "content-length": "10" }, 0],
  ];
  for (const [corpo, headers, esperado] of casos) {
    const { deps, buscados, contados } = cenario();
    const res = await responderToque(pedido(corpo, { ip: "203.0.113.71", headers }), deps);
    assert.equal(res.status, 204);
    assert.equal(contados.length, esperado, `${Buffer.byteLength(corpo)} bytes`);
    if (!esperado) assert.deepEqual(buscados, [], "consultou a página de um corpo recusado");
  }
});

test("corpo sem fim: para de ler logo depois do teto e responde 204", async (t) => {
  t.mock.method(console, "warn", () => {});
  let puxadas = 0;
  const pedaco = new TextEncoder().encode(" ".repeat(64));
  const semFim = new ReadableStream<Uint8Array>({
    pull(controle) {
      puxadas += 1;
      controle.enqueue(pedaco);
    },
  });
  // `duplex` é exigido pelo undici para corpo em stream e não existe no RequestInit do lib.dom.
  const req = new Request(ROTA, {
    method: "POST",
    headers: { "x-forwarded-for": "203.0.113.72", "user-agent": GENTE },
    body: semFim,
    duplex: "half",
  } as RequestInit);
  const { deps, contados } = cenario();
  const res = await responderToque(req, deps);
  assert.equal(res.status, 204);
  assert.ok(puxadas <= 8, `leu ${puxadas} pedaços de 64 bytes`);
  assert.deepEqual(contados, []);
});

test("corpo que para no meio: desiste em 2 s e responde 204 sem contar", { timeout: 5_000 }, async (t) => {
  const avisos = t.mock.method(console, "warn", () => {});
  let puxadas = 0;
  // Manda o começo do beacon e trava: o resto nunca chega e a conexão não fecha.
  const parado = new ReadableStream<Uint8Array>({
    pull(controle) {
      puxadas += 1;
      if (puxadas > 1) return new Promise<void>(() => {});
      controle.enqueue(new TextEncoder().encode(`{"p":"${IDS.pagina}",`));
    },
  });
  const req = new Request(ROTA, {
    method: "POST",
    headers: { "x-forwarded-for": "203.0.113.80", "user-agent": GENTE },
    body: parado,
    duplex: "half",
  } as RequestInit);
  const { deps, buscados, contados } = cenario();
  // O AbortSignal.timeout usa timer unref: no servidor a conexão aberta segura o loop; aqui, este timer.
  const segura = setTimeout(() => {}, 5_000);
  try {
    const inicio = Date.now();
    const res = await responderToque(req, deps);
    const esperou = Date.now() - inicio;
    assert.equal(res.status, 204);
    assert.ok(esperou >= 1_900, `desistiu em ${esperou} ms, antes do prazo`);
    assert.deepEqual([...buscados, ...contados], []);
    assert.equal(avisos.mock.callCount(), 1, "recusa sem log");
  } finally {
    clearTimeout(segura);
  }
});

test("JSON ruim e ids fora do formato: 204 sem consultar a página nem contar, com o motivo no log", async (t) => {
  const avisos = t.mock.method(console, "warn", () => {});
  const casos = [
    "",
    "oi",
    "null",
    "[]",
    '{"p":1,"l":2}',
    `{"p":"${IDS.pagina}"}`,
    beacon(IDS.pagina.toUpperCase(), IDS.whatsapp),
    beacon(IDS.pagina, IDS.whatsapp.toUpperCase()),
    // O alvo da visita: o check de bio_contagens aceita 'visita', e o toque não pode somar visita.
    beacon(IDS.pagina, "visita"),
    beacon(IDS.pagina, IDS.whatsapp.replaceAll("-", "")),
    beacon(` ${IDS.pagina}`, IDS.whatsapp),
  ];
  for (const corpo of casos) {
    const { deps, buscados, contados } = cenario();
    const res = await responderToque(pedido(corpo, { ip: "203.0.113.73" }), deps);
    assert.equal(res.status, 204, corpo);
    assert.deepEqual([...buscados, ...contados], [], corpo);
  }
  assert.equal(avisos.mock.callCount(), casos.length, "recusa sem log");
});

test("página não publicada, bloqueada ou inexistente (o cache devolve null): 204 sem contar", async (t) => {
  const avisos = t.mock.method(console, "warn", () => {});
  const { deps, buscados, contados } = cenario(null);
  const res = await responderToque(pedido(beacon(IDS.pagina, IDS.whatsapp), { ip: "203.0.113.74" }), deps);
  assert.equal(res.status, 204);
  assert.deepEqual(buscados, [IDS.pagina]);
  assert.deepEqual(contados, []);
  assert.equal(avisos.mock.callCount(), 1, "recusa sem log");
  assert.deepEqual(
    avisos.mock.calls.map((c) => c.arguments[0]),
    [`[bio/toque] ${IDS.pagina}: página não publicada, bloqueada ou inexistente`],
  );
});

test("link que a página não mostra: escondido, desligado, sem link mestre ou de outra página", async (t) => {
  const avisos = t.mock.method(console, "warn", () => {});
  const d = dadosFalsos();
  const desligado: DadosRender = {
    ...d,
    documento: { ...d.documento, links: d.documento.links.map((l) => (l.id === IDS.canal ? { ...l, ativo: false } : l)) },
  };
  const casos: [DadosRender, string][] = [
    [{ ...d, linksEscondidos: [IDS.whatsapp] }, IDS.whatsapp], // número que virou conectado
    [desligado, IDS.canal],
    [{ ...d, campanhas: {} }, IDS.grupo], // campanha apagada ou sem link mestre
    [d, OUTRO],
  ];
  for (const [dados, link] of casos) {
    const { deps, contados } = cenario(dados);
    const res = await responderToque(pedido(beacon(IDS.pagina, link), { ip: "203.0.113.75" }), deps);
    assert.equal(res.status, 204, link);
    assert.deepEqual(contados, [], link);
  }
  assert.equal(avisos.mock.callCount(), casos.length, "recusa sem log");
  assert.deepEqual(
    avisos.mock.calls.map((c) => c.arguments[0]),
    casos.map(([, link]) => `[bio/toque] ${IDS.pagina}: o link ${link} não está na página publicada`),
  );
});

test("robô (prévia de link, navegador headless, sem user agent): 204 sem ler corpo nem página", async () => {
  for (const ua of ["facebookexternalhit/1.1", "Mozilla/5.0 HeadlessChrome/120.0", "WhatsApp/2.23.20.0", null]) {
    const { deps, buscados, contados } = cenario();
    const res = await responderToque(pedido(beacon(IDS.pagina, IDS.whatsapp), { ip: "203.0.113.76", ua }), deps);
    assert.equal(res.status, 204, String(ua));
    assert.deepEqual([...buscados, ...contados], [], String(ua));
  }
});

test("beacon de outro site (Sec-Fetch-Site cross-site ou same-site): 204 sem ler corpo nem página; same-origin e sem o header contam", async (t) => {
  const avisos = t.mock.method(console, "warn", () => {});
  for (const site of ["cross-site", "same-site"]) {
    const { deps, buscados, contados } = cenario();
    const req = pedido(beacon(IDS.pagina, IDS.whatsapp), { ip: "203.0.113.81", headers: { "sec-fetch-site": site } });
    const res = await responderToque(req, deps);
    assert.equal(res.status, 204, site);
    assert.equal(req.bodyUsed, false, site);
    assert.deepEqual([...buscados, ...contados], [], site);
  }
  // Sem o header: WebView antigo, que não manda Sec-Fetch-*.
  const contam: Record<string, string>[] = [{ "sec-fetch-site": "same-origin" }, {}];
  for (const headers of contam) {
    const { deps, contados } = cenario();
    const res = await responderToque(pedido(beacon(IDS.pagina, IDS.whatsapp), { ip: "203.0.113.81", headers }), deps);
    assert.equal(res.status, 204);
    assert.deepEqual(contados, [[IDS.pagina, IDS.whatsapp]], JSON.stringify(headers));
  }
  assert.equal(avisos.mock.callCount(), 0, "outro site fica calado, como o robô");
});

test("teto por IP e página: o 31º toque do minuto não conta; outro IP conta", async () => {
  const { deps, contados } = cenario();
  for (let i = 0; i < 31; i++) {
    const res = await responderToque(pedido(beacon(IDS.pagina, IDS.whatsapp), { ip: "203.0.113.77" }), deps);
    assert.equal(res.status, 204);
  }
  await responderToque(pedido(beacon(IDS.pagina, IDS.whatsapp), { ip: "203.0.113.78" }), deps);
  assert.equal(contados.length, 31);
});

test("cache ou banco fora do ar: 204 e o erro no log", async (t) => {
  const erros = t.mock.method(console, "error", () => {});
  const caiu = cenario(new Error("banco caiu"));
  const r1 = await responderToque(pedido(beacon(IDS.pagina, IDS.whatsapp), { ip: "203.0.113.79" }), caiu.deps);
  const naoContou = cenario();
  naoContou.deps.contar = async () => {
    throw new Error("rpc falhou");
  };
  const r2 = await responderToque(pedido(beacon(IDS.pagina, IDS.whatsapp), { ip: "203.0.113.79" }), naoContou.deps);
  assert.deepEqual([r1.status, r2.status], [204, 204]);
  assert.equal(erros.mock.callCount(), 2);
});

test("o beacon passa sem sessão nos dois hosts (/api/p/* é público)", () => {
  // Host do Girumo: a primeira entrada do matcher pula /api/p/ e o middleware nem roda.
  assert.equal(skipsFirstPartyMiddleware("/api/p/bio/toque"), true);
  // Domínio do lojista: o beacon sai pro mesmo host, e lá /api/p/* é "public-api".
  assert.equal(customHostRoute("/api/p/bio/toque"), "public-api");
});

// ---------------------------------------------------------------- Jornada

const GIRUMO = "www.girumo.com.br";
const DOMINIO = "links.loja-exemplo.com.br";
const VISITANTE = "7k3f2".padEnd(26, "a");
const VISITA = "8m4g3".padEnd(26, "b");
let lojas = 0;

/** O servidor lembra de cada loja: uma nova por vez. */
function comJornada(muda: Partial<DepsDoServidor> = {}) {
  const loja = `loja-do-toque-${++lojas}`;
  const falsos = dadosFalsos();
  const url: Record<string, string> = {
    [IDS.catalogo]: "https://chat.whatsapp.com/ExemploDeConvite",
    [IDS.canal]: "https://seguro.loja-exemplo.com.br/r/ABCDE12345",
  };
  const links = falsos.documento.links.map((l) => (l.tipo === "link" ? { ...l, url: url[l.id] } : l));
  const corpos: CorpoDaIngestao[] = [];
  const tarefas: (() => Promise<unknown>)[] = [];
  const servidor: DepsDoServidor = {
    comBanco: () => true,
    agora: () => new Date("2026-12-24T12:00:00.000Z"),
    jornadaLigada: async () => true,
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
    depois: (tarefa) => void tarefas.push(tarefa),
    ...muda,
  };
  const { deps, contados } = cenario();
  deps.porId = async () => ({ ...falsos, documento: { ...falsos.documento, links }, tenantId: loja, slug: "loja-exemplo" });
  deps.visita = (req, o) => visitaDoServidor(req, o, servidor);
  const marca = marcaDaLoja(loja);
  const toca = async (link: string, ip: string, i: { host?: string; cookie?: string } = {}) => {
    const host = i.host ?? GIRUMO;
    const cookie = i.cookie ?? `_gj_${marca}=${VISITANTE}; _gjv_${marca}=${VISITA}.`;
    const res = await responderToque(pedido(beacon(IDS.pagina, link), { ip, headers: { host, cookie } }), deps);
    for (const tarefa of tarefas.splice(0)) await tarefa();
    return res;
  };
  return { deps, toca, corpos, contados, marca };
}
/** Status, corpo e cabeçalhos: o que quem está de fora vê. */
const vista = async (res: Response) => [res.status, await res.text(), [...res.headers]];
const DE_SEMPRE = [204, "", []];

test("Jornada: o toque de quem já veio grava `clique` com o título, e o que o link é; os cookies voltam no 204", async () => {
  const casos: [string, string[], string][] = [
    [IDS.whatsapp, ["clique", "whatsapp"], "Falar com a vendedora"],
    [IDS.catalogo, ["clique", "grupo"], "Catálogo de kits"],
    [IDS.canal, ["clique", "checkout"], "Seguir o canal da loja"],
    // O `/r/` da campanha grava o `grupo` dele.
    [IDS.grupo, ["clique"], "Entrar no grupo VIP"],
    [IDS.endereco, ["clique"], "Como chegar na loja"],
  ];
  const c = comJornada();
  for (const [link, tipos, titulo] of casos) {
    const res = await c.toca(link, "203.0.113.90");
    assert.equal(res.status, 204);
    const cookies = res.headers.getSetCookie();
    assert.ok(cookies[0].startsWith(`_gj_${c.marca}=${VISITANTE};`) && cookies[1].startsWith(`_gjv_${c.marca}=${VISITA}.`), link);
    const corpo = c.corpos.pop();
    assert.deepEqual([corpo?.visitor_key, corpo?.visit_key, corpo?.surface], [VISITANTE, VISITA, "bio"]);
    assert.deepEqual(corpo?.events.map((e) => [e.kind, e.label, e.host, e.path]), tipos.map((t) => [t, titulo, GIRUMO, "/bio/loja-exemplo"]));
    assert.equal(c.corpos.length, 0, "um registro só por toque");
  }
  assert.equal(c.contados.length, casos.length);
});

test("Jornada: no domínio da loja o toque é da página `/`", async () => {
  const c = comJornada();
  await c.toca(IDS.whatsapp, "203.0.113.91", { host: DOMINIO, cookie: `_gj=${VISITANTE}; _gjv=${VISITA}.` });
  assert.deepEqual(c.corpos[0]?.pages, [{ host: DOMINIO, path: "/", funnel: "bio", source: "auto" }]);
});

test("Jornada: sem o cookie do visitante, ou com a loja desligada, o 204 de sempre e nada gravado; o toque conta", async () => {
  const semCookie = comJornada();
  assert.deepEqual(await vista(await semCookie.toca(IDS.whatsapp, "203.0.113.92", { cookie: "outro=1" })), DE_SEMPRE);
  const desligada = comJornada({ jornadaLigada: async () => false });
  assert.deepEqual(await vista(await desligada.toca(IDS.whatsapp, "203.0.113.92")), DE_SEMPRE);
  for (const c of [semCookie, desligada]) assert.deepEqual([c.corpos.length, c.contados.length], [0, 1]);
});

test("Jornada: a contagem falhou, o toque é gravado assim mesmo", async (t) => {
  const erros = t.mock.method(console, "error", () => {});
  const c = comJornada();
  c.deps.contar = async () => {
    throw new Error("rpc falhou");
  };
  const res = await c.toca(IDS.whatsapp, "203.0.113.93");
  assert.deepEqual([res.status, res.headers.getSetCookie().length, c.corpos.length], [204, 2, 1]);
  assert.match(String(erros.mock.calls[0].arguments[0]), /toque não contado/);
});

test("Jornada pendurada: o toque conta na hora e o 204 sai no prazo dela, igual ao de sempre", async (t) => {
  t.mock.method(console, "error", () => {});
  const c = comJornada({ lerSite: () => new Promise(() => {}) });
  const inicio = performance.now();
  let contouEm = Infinity;
  c.deps.contar = async () => void (contouEm = performance.now() - inicio);
  assert.deepEqual(await vista(await c.toca(IDS.whatsapp, "203.0.113.94")), DE_SEMPRE);
  assert.ok(performance.now() - inicio < 400);
  assert.ok(contouEm < 100, `contou em ${contouEm} ms: esperou a Jornada`);
});

test("Jornada: link que não está na página e toque acima do teto não gravam nada", async (t) => {
  t.mock.method(console, "warn", () => {});
  const c = comJornada();
  assert.deepEqual(await vista(await c.toca(OUTRO, "203.0.113.95")), DE_SEMPRE);
  assert.equal(c.corpos.length, 0);
  for (let i = 0; i < 30; i++) await c.toca(IDS.whatsapp, "203.0.113.95");
  assert.deepEqual(await vista(await c.toca(IDS.whatsapp, "203.0.113.95")), DE_SEMPRE);
  assert.equal(c.corpos.length, 30);
});
