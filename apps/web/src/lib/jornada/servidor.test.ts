import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";

import { marcaDaLoja, type SiteDaJornada } from "@/lib/stores/jornada-sites";
import type { CorpoDaIngestao, Identificacao } from "@/lib/stores/jornada-visitas";

import { montarGv } from "./codigo";
import { avisoDaLoja, chaveDaEtiqueta, comCookies, etiquetaDoAviso, permissaoDaPagina, respostaDoAviso, semPermissao, urlComGv, visitaDoServidor, type DepsDoServidor } from "./servidor";

/** Tudo por parâmetro, sem rede. O módulo lembra de cada loja: cada teste usa uma loja só dele. */

const GENTE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1";
const AGORA = new Date("2026-12-24T12:00:00.000Z");
const VISITANTE = "7k3f2".padEnd(26, "a");
const VISITA = "8m4g3".padEnd(26, "b");
const GIRUMO = "www.girumo.com.br";
const DA_LOJA = "loja-exemplo.com.br";
const nunca = () => new Promise<never>(() => {});

let contador = 0;
const novaLoja = () => `loja-${++contador}`;

const site = (tenantId: string): SiteDaJornada => ({
  tenantId,
  chave: "gs_abcdefghij012345",
  dominios: [DA_LOJA],
  checkout: ["seguro.loja-exemplo.com.br"],
  aviso: { modo: "sem_aviso", versao: 1, texto: null, link: null, sem_visita: false, declarado_em: null, declarado_por: null },
  telefonesDaLoja: [],
  janelaDias: 30,
  funis: [],
  avisosCalados: {},
});

function cenario(muda: Partial<DepsDoServidor> = {}) {
  const passos: string[] = [];
  const corpos: CorpoDaIngestao[] = [];
  const pessoas: Identificacao[] = [];
  const limites: [string, number, number][] = [];
  const tarefas: (() => Promise<unknown>)[] = [];
  const deps: DepsDoServidor = {
    comBanco: () => true,
    agora: () => AGORA,
    jornadaLigada: async () => {
      passos.push("ligada");
      return true;
    },
    lerSite: async (t) => {
      passos.push("site");
      return site(t);
    },
    enderecosDaLoja: async (s) => {
      passos.push("enderecos");
      return { dominios: [...s.dominios, `www.${DA_LOJA}`, "links.loja-exemplo.com.br", GIRUMO], checkout: s.checkout };
    },
    limitar: async (id, max, janela) => {
      limites.push([id, max, janela]);
      return false;
    },
    gravarPacote: async (_t, corpo) => {
      passos.push("gravar");
      corpos.push(corpo);
      return { visitaId: "v1", visitanteId: "g1", pessoaId: null };
    },
    identificar: async (_t, i) => {
      passos.push("identificar");
      pessoas.push(i);
      return "p1";
    },
    depois: (tarefa) => void tarefas.push(tarefa),
    ...muda,
  };
  const rodar = async () => {
    for (const tarefa of tarefas.splice(0)) await tarefa();
  };
  return { deps, passos, corpos, pessoas, limites, tarefas, rodar };
}

type Pedido = { host?: string; busca?: string; metodo?: string; cookies?: string; cabecalhos?: Record<string, string> };
function pedido({ host = GIRUMO, busca = "", metodo = "GET", cookies, cabecalhos }: Pedido = {}): Request {
  return new Request(`https://${host}/r/vip${busca}`, {
    method: metodo,
    headers: { host, "user-agent": GENTE, ...(cookies ? { cookie: cookies } : {}), ...cabecalhos },
  });
}
const alvo = (tenantId: string) => ({ tenantId, superficie: "link", funil: "vip", caminho: "/r/vip" }) as const;

const calado = (t: TestContext) => t.mock.method(console, "error", () => {});

// --- Quem não tem visita ------------------------------------------------------------------------

test("loja desligada: null, e a leitura que cria a linha da loja nunca corre", async () => {
  const c = cenario({ jornadaLigada: async () => false });
  assert.equal(await visitaDoServidor(pedido(), alvo(novaLoja()), c.deps), null);
  assert.deepEqual(c.passos, []);
  assert.equal(c.tarefas.length, 0);
});

test("robô, sem user-agent, HEAD, POST, prefetch e sem banco: null sem nem olhar a loja", async () => {
  const c = cenario();
  const loja = novaLoja();
  const recusados = [
    pedido({ cabecalhos: { "user-agent": "facebookexternalhit/1.1" } }),
    pedido({ cabecalhos: { "user-agent": "" } }),
    pedido({ metodo: "HEAD" }),
    pedido({ metodo: "POST" }),
    pedido({ cabecalhos: { "sec-purpose": "prefetch;prerender" } }),
    pedido({ cabecalhos: { purpose: "prefetch" } }),
  ];
  for (const req of recusados) assert.equal(await visitaDoServidor(req, alvo(loja), c.deps), null);
  assert.equal(await visitaDoServidor(pedido(), alvo(loja), { ...c.deps, comBanco: () => false }), null);
  assert.deepEqual(c.passos, []);
});

test("soQuemJaVeio: o POST vale para quem já tem a chave, e não cria visitante", async () => {
  const c = cenario();
  const loja = novaLoja();
  const so = { ...alvo(loja), soQuemJaVeio: true };
  assert.equal(await visitaDoServidor(pedido({ metodo: "POST" }), so, c.deps), null);
  const m = marcaDaLoja(loja);
  const visita = await visitaDoServidor(pedido({ metodo: "POST", cookies: `_gj_${m}=${VISITANTE}; _gjv_${m}=${VISITA}.` }), so, c.deps);
  assert.deepEqual([visita?.visitante, visita?.visita], [VISITANTE, VISITA]);
  assert.equal(await visitaDoServidor(pedido({ metodo: "HEAD", cookies: `_gj_${m}=${VISITANTE}` }), so, c.deps), null);
});

test("domínio que não é da loja: null", async () => {
  const c = cenario();
  assert.equal(await visitaDoServidor(pedido({ host: "outra-loja.com.br" }), alvo(novaLoja()), c.deps), null);
});

// --- O prazo ------------------------------------------------------------------------------------

for (const qual of ["jornadaLigada", "lerSite", "enderecosDaLoja"] as const) {
  test(`${qual} pendurada: null em 150 ms, e quem chega depois nem espera`, async (t) => {
    calado(t);
    const c = cenario({ [qual]: nunca });
    const loja = novaLoja();
    const inicio = performance.now();
    assert.equal(await visitaDoServidor(pedido(), alvo(loja), c.deps), null);
    const primeira = performance.now() - inicio;
    assert.ok(primeira > 100 && primeira < 400, `${primeira} ms`);
    const meio = performance.now();
    assert.equal(await visitaDoServidor(pedido(), alvo(loja), c.deps), null);
    assert.equal(await chaveDaEtiqueta(loja, c.deps), null);
    assert.ok(performance.now() - meio < 50);
  });
}

test("quem chega no meio da espera divide a leitura e o prazo dela", async (t) => {
  calado(t);
  let leituras = 0;
  const c = cenario({
    jornadaLigada: () => {
      leituras++;
      return nunca();
    },
  });
  const loja = novaLoja();
  const inicio = performance.now();
  const primeira = visitaDoServidor(pedido(), alvo(loja), c.deps);
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(await visitaDoServidor(pedido(), alvo(loja), c.deps), null);
  assert.ok(performance.now() - inicio < 220);
  await primeira;
  assert.equal(leituras, 1);
});

test("leitura que só demorou: vale no acesso seguinte; pendurada de vez: tenta de novo em 30 s", async (t) => {
  calado(t);
  const lenta = cenario({ jornadaLigada: () => new Promise((ok) => setTimeout(() => ok(true), 200)) });
  const loja = novaLoja();
  assert.equal(await visitaDoServidor(pedido(), alvo(loja), lenta.deps), null);
  await new Promise((r) => setTimeout(r, 100));
  assert.ok(await visitaDoServidor(pedido(), alvo(loja), cenario().deps));

  let agora = AGORA.getTime();
  const relogio = () => new Date(agora);
  const outra = novaLoja();
  assert.equal(await visitaDoServidor(pedido(), alvo(outra), cenario({ jornadaLigada: nunca, agora: relogio }).deps), null);
  agora += 30_001;
  assert.ok(await visitaDoServidor(pedido(), alvo(outra), cenario({ agora: relogio }).deps));
});

test("leitura que falha: null, lembrada por 30 s, e o log só diz a loja", async (t) => {
  const erro = calado(t);
  let agora = AGORA.getTime();
  let leituras = 0;
  let fora = true;
  const c = cenario({
    agora: () => new Date(agora),
    jornadaLigada: async () => {
      leituras++;
      if (fora) throw new Error("segredo do banco");
      return true;
    },
  });
  const loja = novaLoja();
  assert.equal(await visitaDoServidor(pedido(), alvo(loja), c.deps), null);
  fora = false;
  agora += 29_000;
  assert.equal(await visitaDoServidor(pedido(), alvo(loja), c.deps), null);
  assert.equal(leituras, 1);
  agora += 2_000;
  assert.ok(await visitaDoServidor(pedido(), alvo(loja), c.deps));
  assert.equal(leituras, 2);
  const log = erro.mock.calls.flatMap((x) => x.arguments).join(" ");
  assert.match(log, new RegExp(loja));
  assert.doesNotMatch(log, /segredo/);
});

test("resposta guardada por 1 min; vencida, serve na hora e é renovada por trás, ligada ou desligada", async () => {
  let agora = AGORA.getTime();
  let ligada = false;
  const c = cenario({ agora: () => new Date(agora), jornadaLigada: async () => (c.passos.push("ligada"), ligada) });
  const loja = novaLoja();
  const abrir = async () => (await visitaDoServidor(pedido(), alvo(loja), c.deps)) !== null;
  assert.deepEqual([await abrir(), await abrir()], [false, false]);
  assert.deepEqual(c.passos, ["ligada"], "desligada também fica guardada");
  ligada = true;
  agora += 60_000;
  assert.equal(await abrir(), false, "a de antes, sem esperar a nova");
  await new Promise(setImmediate);
  assert.equal(await abrir(), true);
  assert.deepEqual(c.passos, ["ligada", "ligada", "site", "enderecos"]);
});

test("resposta vencida com o banco pendurado: a de antes, sem espera", async () => {
  let agora = AGORA.getTime();
  const c = cenario({ agora: () => new Date(agora) });
  const loja = novaLoja();
  assert.ok(await visitaDoServidor(pedido(), alvo(loja), c.deps));
  agora += 3_600_000;
  const inicio = performance.now();
  assert.ok(await visitaDoServidor(pedido(), alvo(loja), { ...c.deps, jornadaLigada: nunca }));
  assert.ok(performance.now() - inicio < 50);
});

test("chaveDaEtiqueta: só de loja ligada, e sem banco não há", async () => {
  const c = cenario();
  assert.equal(await chaveDaEtiqueta(novaLoja(), c.deps), "gs_abcdefghij012345");
  assert.equal(await chaveDaEtiqueta(novaLoja(), { ...c.deps, comBanco: () => false }), null);
  assert.equal(await chaveDaEtiqueta(novaLoja(), cenario({ jornadaLigada: async () => false }).deps), null);
});

// --- Cookies ------------------------------------------------------------------------------------

test("no host da Girumo os dois cookies levam a marca da loja, sem Domain e sem HttpOnly", async () => {
  const loja = novaLoja();
  const m = marcaDaLoja(loja);
  const visita = await visitaDoServidor(pedido(), alvo(loja), cenario().deps);
  assert.ok(visita);
  assert.match(visita.visitante, /^[0-9a-hjkmnp-tv-z]{26}$/);
  assert.equal(visita.loja, m);
  assert.deepEqual(visita.cookies, [
    `_gj_${m}=${visita.visitante}; Path=/; Max-Age=34560000; SameSite=Lax; Secure`,
    `_gjv_${m}=${visita.visita}.; Path=/; Max-Age=1800; SameSite=Lax; Secure`,
  ]);
});

test("no domínio da loja o nome é simples e vale para todos os endereços dela", async () => {
  const visita = await visitaDoServidor(pedido({ host: "links.loja-exemplo.com.br" }), alvo(novaLoja()), cenario().deps);
  assert.deepEqual(visita?.cookies, [
    `_gj=${visita?.visitante}; Path=/; Max-Age=34560000; Domain=${DA_LOJA}; SameSite=Lax; Secure`,
    `_gjv=${visita?.visita}.; Path=/; Max-Age=1800; Domain=${DA_LOJA}; SameSite=Lax; Secure`,
  ]);
});

test("o cookie de uma loja não vale na outra", async () => {
  const a = marcaDaLoja(novaLoja());
  const visita = await visitaDoServidor(pedido({ cookies: `_gj_${a}=${VISITANTE}; _gjv_${a}=${VISITA}.; _gj=${VISITANTE}` }), alvo(novaLoja()), cenario().deps);
  assert.ok(visita);
  assert.notEqual(visita.visitante, VISITANTE);
  assert.notEqual(visita.visita, VISITA);
});

test("cookie estragado não volta para o navegador", async () => {
  const loja = novaLoja();
  const m = marcaDaLoja(loja);
  const visita = await visitaDoServidor(pedido({ cookies: `_gj_${m}=torto; _gjv_${m}=${VISITA}.x%3B%20Domain%3Dgirumo.com.br` }), alvo(loja), cenario().deps);
  assert.ok(visita);
  assert.notEqual(visita.visitante, "torto");
  assert.match(visita.cookies[1], new RegExp(`^_gjv_${m}=${VISITA}\\.; Path`));
});

test("comCookies: sem visita é a mesma resposta; com visita, os dois entram depois dos que já havia", async () => {
  const res = new Response(null, { status: 302, headers: { location: "https://chat.whatsapp.com/A", "set-cookie": "grupo=1" } });
  assert.equal(comCookies(res, null), res);
  const visita = await visitaDoServidor(pedido(), alvo(novaLoja()), cenario().deps);
  assert.ok(visita);
  const nova = comCookies(res, visita);
  assert.deepEqual([nova.status, nova.headers.get("location")], [302, "https://chat.whatsapp.com/A"]);
  assert.deepEqual(nova.headers.getSetCookie(), ["grupo=1", ...visita.cookies]);
  // `Response.redirect` nasce com os cabeçalhos trancados.
  assert.equal(comCookies(Response.redirect("https://girumo.com.br/p/x", 302), visita).headers.getSetCookie().length, 2);
});

// --- A mesma visita, ou outra -------------------------------------------------------------------

test("gv válido continua o visitante e a visita, sem entrada", async () => {
  const loja = novaLoja();
  const c = cenario();
  const gv = montarGv(VISITANTE, VISITA, marcaDaLoja(loja), AGORA);
  const visita = await visitaDoServidor(pedido({ host: "links.loja-exemplo.com.br", busca: `?gv=${gv}&utm_source=ig` }), alvo(loja), c.deps);
  assert.deepEqual([visita?.visitante, visita?.visita], [VISITANTE, VISITA]);
  visita?.registrar([{ tipo: "pagina" }]);
  await c.rodar();
  assert.equal(c.corpos[0].entry, null);
});

test("gv vencido, torto ou de outra loja não vale", async () => {
  const loja = novaLoja();
  const m = marcaDaLoja(loja);
  const tortos = [
    montarGv(VISITANTE, VISITA, m, new Date(AGORA.getTime() - 4 * 60_000)),
    montarGv(VISITANTE, VISITA, marcaDaLoja(novaLoja()), AGORA),
    `${montarGv(VISITANTE, VISITA, m, AGORA)}.x`,
    "promo",
  ];
  for (const gv of tortos) {
    const visita = await visitaDoServidor(pedido({ busca: `?gv=${gv}` }), alvo(loja), cenario().deps);
    assert.ok(visita && visita.visitante !== VISITANTE && visita.visita !== VISITA, gv);
  }
});

/** Abre a visita e devolve os cookies como o navegador os manda de volta. */
async function abrir(loja: string, busca: string, c = cenario()) {
  const visita = await visitaDoServidor(pedido({ busca }), alvo(loja), c.deps);
  assert.ok(visita);
  return { visita, cookies: visita.cookies.map((x) => x.split(";", 1)[0]).join("; ") };
}

test("da bio para o link, com UTM no botão: a mesma visita, e só quem abriu manda a entrada", async () => {
  const loja = novaLoja();
  const { visita: bio, cookies } = await abrir(loja, "?utm_source=ig&utm_campaign=natal");
  const c = cenario();
  const link = await visitaDoServidor(
    pedido({ busca: "?utm_source=bio&utm_campaign=botao", cookies, cabecalhos: { referer: `https://${GIRUMO}/bio/exemplo` } }),
    alvo(loja),
    c.deps,
  );
  assert.deepEqual([link?.visitante, link?.visita], [bio.visitante, bio.visita]);
  assert.deepEqual(link?.cookies, bio.cookies);
  link?.registrar([{ tipo: "pagina" }]);
  await c.rodar();
  assert.equal(c.corpos[0].entry, null);
});

test("clique em anúncio de outra campanha: outra visita, o mesmo visitante", async () => {
  const loja = novaLoja();
  const { visita: antes, cookies } = await abrir(loja, "?utm_source=ig&utm_campaign=natal");
  const mesma = await visitaDoServidor(pedido({ busca: "?utm_source=ig&utm_campaign=natal", cookies }), alvo(loja), cenario().deps);
  assert.equal(mesma?.visita, antes.visita);
  const outra = await visitaDoServidor(pedido({ busca: "?utm_source=fb&utm_campaign=verao&fbclid=abc", cookies }), alvo(loja), cenario().deps);
  assert.equal(outra?.visitante, antes.visitante);
  assert.notEqual(outra?.visita, antes.visita);
});

// --- O que é gravado ----------------------------------------------------------------------------

test("chegada de anúncio: o corpo inteiro", async () => {
  const loja = novaLoja();
  const c = cenario();
  const visita = await visitaDoServidor(
    pedido({
      busca: "?utm_source=fb&utm_medium=paid&utm_campaign=Natal&utm_term=Publico&utm_content=Video|120210000000000001&fbclid=CLIQUE&ig=abcdefghijkl",
      cookies: "_fbp=fb.1.1700000000000.123; _fbc=fb.1.1700000000000.CLIQUE",
      cabecalhos: {
        referer: "https://l.facebook.com/l.php",
        "x-forwarded-for": "203.0.113.7",
        "x-vercel-ip-city": "S%C3%A3o%20Paulo",
        "x-vercel-ip-country-region": "SP",
      },
    }),
    alvo(loja),
    c.deps,
  );
  assert.ok(visita);
  visita.registrar([{ tipo: "grupo", rotulo: "Grupo da loja 2", produto: "Vestido", valor: 10 }]);
  assert.equal(c.corpos.length, 0, "nada antes da resposta");
  await c.rodar();

  const [corpo] = c.corpos;
  assert.match(corpo.events[0].event_key, /^[A-Za-z0-9_-]{16}$/);
  assert.deepEqual(corpo, {
    visitor_key: visita.visitante,
    visit_key: visita.visita,
    at: AGORA.toISOString(),
    device: "celular",
    consent: "sem_resposta",
    consent_version: null,
    origin: "servidor",
    surface: "link",
    entry: {
      landing_host: GIRUMO,
      landing_path: "/r/vip",
      referrer_host: "l.facebook.com",
      utm_source: "fb",
      utm_medium: "paid",
      utm_campaign: "Natal",
      utm_term: "Publico",
      utm_content: "Video|120210000000000001",
      channel: "Facebook",
      kind: "pago",
      campaign: "Natal",
      adset: "Publico",
      ad: "Video",
      ad_id: "120210000000000001",
      keyword: null,
      fbclid: "CLIQUE",
      gclid: null,
      gbraid: null,
      wbraid: null,
      ttclid: null,
      fbc: "fb.1.1700000000000.CLIQUE",
      fbp: "fb.1.1700000000000.123",
    },
    city: "São Paulo",
    region: "SP",
    events: [
      {
        event_key: corpo.events[0].event_key,
        kind: "grupo",
        at: AGORA.toISOString(),
        host: GIRUMO,
        path: "/r/vip",
        label: "Grupo da loja 2",
        product: "Vestido",
        value: 10,
      },
    ],
    pages: [{ host: GIRUMO, path: "/r/vip", funnel: "vip", source: "auto" }],
  } satisfies CorpoDaIngestao);
});

test("outro host da Girumo grava o endereço público; no da loja, o dela", async () => {
  for (const [host, gravado] of [["app.girumo.com.br", GIRUMO], ["links.loja-exemplo.com.br", "links.loja-exemplo.com.br"]]) {
    const c = cenario();
    (await visitaDoServidor(pedido({ host }), alvo(novaLoja()), c.deps))?.registrar([{ tipo: "pagina" }]);
    await c.rodar();
    assert.deepEqual([c.corpos[0].events[0].host, c.corpos[0].pages[0].host, c.corpos[0].entry?.landing_host], [gravado, gravado, gravado]);
  }
});

test("resposta ao aviso: a do cookie desta loja; Sec-GPC vale sobre tudo", async () => {
  const horaBase36 = (Date.parse("2026-01-02T03:04:05Z") / 1000).toString(36);
  const casos = [
    { cookie: "1.3", gpc: false, esperado: ["pode", 3, undefined] },
    { cookie: "2.4", gpc: false, esperado: ["so_medir", 4, undefined] },
    // A hora em que respondeu, e não a desta visita: um "pode" repetido não passa na frente de um "só medir" mais novo.
    { cookie: `1.3.${horaBase36}`, gpc: false, esperado: ["pode", 3, "2026-01-02T03:04:05.000Z"] },
    { cookie: `2.4.${horaBase36}`, gpc: false, esperado: ["so_medir", 4, "2026-01-02T03:04:05.000Z"] },
    { cookie: "1.3.0", gpc: false, esperado: ["pode", 3, undefined] },
    { cookie: "1.3.zzzzzzzz", gpc: false, esperado: ["pode", 3, new Date(AGORA).toISOString()] },
    { cookie: `1.3.${horaBase36}`, gpc: true, esperado: ["so_medir", null, undefined] },
    { cookie: "", gpc: true, esperado: ["so_medir", null, undefined] },
  ];
  for (const { cookie, gpc, esperado } of casos) {
    const loja = novaLoja();
    const c = cenario();
    const m = marcaDaLoja(loja);
    const cookies = cookie ? `_gj_${m}=${VISITANTE}; _gjc_${m}=${cookie}` : undefined;
    (await visitaDoServidor(pedido({ cookies, cabecalhos: gpc ? { "sec-gpc": "1" } : {} }), alvo(loja), c.deps))?.registrar([{ tipo: "pagina" }]);
    await c.rodar();
    assert.deepEqual([c.corpos[0].consent, c.corpos[0].consent_version, c.corpos[0].consent_at], esperado);
  }
});

test("gv de outro visitante: o \"pode\" guardado aqui não vale para ele; o \"só medir\" vale", async () => {
  for (const [guardada, esperado, cookies] of [["1.3", "sem_resposta", 3], ["2.3", "so_medir", 2]] as const) {
    const c = cenario();
    const loja = novaLoja();
    const m = marcaDaLoja(loja);
    const busca = `?gv=${montarGv(VISITANTE, VISITA, m, AGORA)}`;
    const visita = await visitaDoServidor(pedido({ busca, cookies: `_gj_${m}=${"9n5h4".padEnd(26, "c")}; _gjc_${m}=${guardada}` }), alvo(loja), c.deps);
    visita?.registrar([{ tipo: "pagina" }]);
    await c.rodar();
    assert.equal(c.corpos[0].consent, esperado);
    assert.equal(visita?.cookies.length, cookies);
    if (cookies === 3) assert.match(visita!.cookies[2], new RegExp(`^_gjc_${m}=0; `));
  }
});

test("rótulo com telefone, e-mail ou id antigo de grupo sai sem eles, mesmo no corte dos 120", async () => {
  const c = cenario();
  const visita = await visitaDoServidor(pedido(), alvo(novaLoja()), c.deps);
  visita?.registrar([
    { tipo: "clique", rotulo: "Fale com a gente: (11) 90000-0000" },
    { tipo: "clique", rotulo: "oi@loja-exemplo.com.br" },
    { tipo: "grupo", rotulo: "5511900000000-1600000000@g.us" },
    { tipo: "clique", rotulo: `${"a".repeat(110)} 5511900000000`, produto: "p".repeat(200) },
  ]);
  await c.rodar();
  assert.deepEqual(c.corpos[0].events.map((e) => e.label), ["Fale com a gente: :id", ":id", ":id", `${"a".repeat(110)} :id`]);
  assert.equal(c.corpos[0].events[3].product?.length, 80);
});

test("tetos do coletor, com os mesmos ids: por pessoa e depois por loja; estourou, não grava nem identifica", async () => {
  const loja = novaLoja();
  const c = cenario();
  (await visitaDoServidor(pedido({ cabecalhos: { "x-forwarded-for": "203.0.113.7" } }), alvo(loja), c.deps))?.registrar([{ tipo: "pagina" }]);
  await c.rodar();
  assert.match(c.limites[0][0], new RegExp(`^jornada-ip:${loja}:[0-9a-f]{32}$`));
  assert.deepEqual([c.limites[0].slice(1), c.limites[1]], [[60, 60_000], [`jornada:${loja}`, 3_000, 60_000]]);

  for (const prefixo of ["jornada-ip:", "jornada:"]) {
    const cheio = cenario({ limitar: async (id) => id.startsWith(prefixo) });
    let perguntou = false;
    (await visitaDoServidor(pedido(), alvo(loja), cheio.deps))?.registrar([{ tipo: "pagina" }], async () => {
      perguntou = true;
      return null;
    });
    await cheio.rodar();
    assert.deepEqual([cheio.corpos.length, perguntou], [0, false]);
  }
});

test("quem: corre depois da gravação e identifica; sem resposta, não", async () => {
  const c = cenario();
  const visita = await visitaDoServidor(pedido(), alvo(novaLoja()), c.deps);
  assert.ok(visita);
  c.passos.length = 0;
  const chaves = [{ tipo: "instagram" as const, valor: "u1" }];
  visita.registrar([{ tipo: "pagina" }], async () => {
    c.passos.push("quem");
    return { chaves, via: "instagram" };
  });
  await c.rodar();
  assert.deepEqual(c.passos, ["gravar", "quem", "identificar"]);
  assert.deepEqual(c.pessoas, [{ visitante: visita.visitante, visita: visita.visita, chaves, via: "instagram", leadId: null, quando: AGORA }]);

  visita.registrar([{ tipo: "pagina" }], async () => null);
  visita.registrar([{ tipo: "pagina" }], async () => ({ chaves: [], via: "instagram" }));
  await c.rodar();
  assert.equal(c.pessoas.length, 1);
});

test("visita que o banco diz ser de outro visitante: não identifica", async () => {
  const c = cenario({ gravarPacote: async () => ({ visitaId: null, visitanteId: null, pessoaId: null }) });
  const visita = await visitaDoServidor(pedido(), alvo(novaLoja()), c.deps);
  visita?.registrar([{ tipo: "pagina" }], async () => ({ chaves: [{ tipo: "instagram", valor: "u1" }], via: "instagram" }));
  await c.rodar();
  assert.equal(c.pessoas.length, 0);
});

test("toda falha depois da resposta é engolida, e o log não leva a chave", async (t) => {
  const erro = calado(t);
  const quem = async () => ({ chaves: [{ tipo: "instagram" as const, valor: "u1" }], via: "instagram" as const });
  const estoura = (chave: string) => {
    throw new Error(`falhou com ${chave}`);
  };
  const loja = novaLoja();
  const cenarios = [
    cenario({ limitar: async (id) => estoura(id) }),
    cenario({ gravarPacote: async (_t, corpo) => estoura(corpo.visitor_key) }),
    cenario({ identificar: async (_t, i) => estoura(`${i.visitante} ${i.chaves[0].valor}`) }),
    cenario({ depois: () => estoura("fora do pedido") }),
  ];
  for (const c of cenarios) {
    const visita = await visitaDoServidor(pedido(), alvo(loja), c.deps);
    assert.ok(visita);
    const antes = erro.mock.calls.length;
    visita.registrar([{ tipo: "pagina" }], quem);
    await c.rodar();
    assert.equal(erro.mock.calls.length, antes + 1);
    const log = String(erro.mock.calls[antes].arguments.join(" "));
    assert.ok(log.includes(loja) && !log.includes(visita.visitante) && !log.includes("falhou com"), log);
  }
});

// --- O aviso de cookies -------------------------------------------------------------------------

const comAviso = (versao = 3) => async (t: string): Promise<SiteDaJornada> => ({ ...site(t), aviso: { ...site(t).aviso, modo: "aviso", versao } });

test("respostaDoAviso: os dois formatos, o nome com o sufixo, e lixo é sem resposta", () => {
  assert.equal(respostaDoAviso("_gjc=1.3", ""), "1.3");
  assert.equal(respostaDoAviso("a=1; _gjc_abc=2.3.t0abcd", "_abc"), "2.3.t0abcd");
  assert.equal(respostaDoAviso("_gjc_abc=1.3", ""), null);
  assert.equal(respostaDoAviso("_gjc=0", ""), null);
});

test("avisoDaLoja: a versão do aviso; sem aviso, desligada ou sem banco é null", async () => {
  assert.deepEqual(await avisoDaLoja(novaLoja(), cenario({ lerSite: comAviso() }).deps), { versao: 3 });
  assert.equal(await avisoDaLoja(novaLoja(), cenario().deps), null);
  assert.equal(await avisoDaLoja(novaLoja(), cenario({ jornadaLigada: async () => false }).deps), null);
  assert.equal(await avisoDaLoja(novaLoja(), { ...cenario({ lerSite: comAviso() }).deps, comBanco: () => false }), null);
});

test("avisoDaLoja e visitaDoServidor juntas leem a loja uma vez só", async () => {
  const c = cenario();
  const loja = novaLoja();
  await Promise.all([visitaDoServidor(pedido(), alvo(loja), c.deps), avisoDaLoja(loja, c.deps)]);
  assert.deepEqual(c.passos, ["ligada", "site", "enderecos"]);
});

test("avisoDaLoja espera a loja lenta além do prazo da visita, que não muda", async (t) => {
  calado(t);
  const lento = comAviso();
  const c = cenario({ lerSite: (l) => new Promise((ok) => setTimeout(() => ok(lento(l)), 300)) });
  const loja = novaLoja();
  const inicio = performance.now();
  const visita = visitaDoServidor(pedido(), alvo(loja), c.deps);
  const aviso = avisoDaLoja(loja, c.deps);
  assert.equal(await visita, null);
  assert.ok(performance.now() - inicio < 280);
  assert.deepEqual(await aviso, { versao: 3 });
});

const falha = async () => Promise.reject(new Error("fora"));
const medir = async <T>(f: () => Promise<T>): Promise<[T, number]> => {
  const inicio = performance.now();
  const valor = await f();
  return [valor, performance.now() - inicio];
};

test("o aviso não depende dos endereços: sai assim que a loja é lida, com eles falhando ou pendurados", async (t) => {
  calado(t);
  for (const enderecosDaLoja of [falha, nunca]) {
    for (const [lerSite, esperado] of [[undefined, null], [comAviso(), { versao: 3 }]] as const) {
      const c = cenario({ enderecosDaLoja, ...(lerSite ? { lerSite } : {}) });
      const loja = novaLoja();
      const [aviso, tempo] = await medir(() => avisoDaLoja(loja, c.deps));
      assert.deepEqual(aviso, esperado);
      assert.ok(tempo < 100, `${tempo} ms`);
      assert.deepEqual(await avisoDaLoja(loja, c.deps), esperado, "e o seguinte, sem ler de novo");
    }
  }
});

test("liberação que não volta em 150 ms é como hoje, e quem vem depois nem espera", async (t) => {
  calado(t);
  assert.equal(await avisoDaLoja(novaLoja(), cenario({ jornadaLigada: falha }).deps), undefined);
  const c = cenario({ jornadaLigada: nunca });
  const loja = novaLoja();
  const [aviso, tempo] = await medir(() => avisoDaLoja(loja, c.deps));
  assert.equal(aviso, undefined);
  assert.ok(tempo > 100 && tempo < 400, `${tempo} ms`);
  const [depois, outro] = await medir(() => avisoDaLoja(loja, c.deps));
  assert.equal(depois, undefined);
  assert.ok(outro < 50, `${outro} ms`);
});

test("loja ligada que não deu para ler fica fechada: no erro, e no teto de 1,5 s só a primeira espera", async (t) => {
  calado(t);
  const comErro = cenario({ lerSite: falha });
  const loja = novaLoja();
  assert.deepEqual(await avisoDaLoja(loja, comErro.deps), { versao: -1 });
  assert.deepEqual(await avisoDaLoja(loja, comErro.deps), { versao: -1 });
  const pendurada = cenario({ lerSite: nunca });
  const outra = novaLoja();
  const [aviso, tempo] = await medir(() => avisoDaLoja(outra, pendurada.deps));
  assert.deepEqual(aviso, { versao: -1 });
  assert.ok(tempo > 1_300 && tempo < 2_000, `${tempo} ms`);
  const [depois, segundo] = await medir(() => avisoDaLoja(outra, pendurada.deps));
  assert.deepEqual(depois, { versao: -1 });
  assert.ok(segundo < 50, `${segundo} ms`);
});

test("vencido há pouco: serve o anterior e relê em after(); há mais de 5 min, lê como frio", async (t) => {
  calado(t);
  let agora = AGORA.getTime();
  const relogio = () => new Date(agora);
  const loja = novaLoja();
  assert.deepEqual(await avisoDaLoja(loja, cenario({ agora: relogio, lerSite: comAviso() }).deps), { versao: 3 });

  agora += 61_000;
  const comFalha = cenario({ agora: relogio, lerSite: falha });
  assert.deepEqual(await avisoDaLoja(loja, comFalha.deps), { versao: 3 });
  assert.equal(comFalha.tarefas.length, 1, "a releitura segura a instância");
  await comFalha.rodar();

  agora += 31_000;
  const nova = cenario({ agora: relogio, lerSite: comAviso(4) });
  assert.deepEqual(await avisoDaLoja(loja, nova.deps), { versao: 3 }, "vencida, não espera: serve a anterior");
  await nova.rodar();
  assert.deepEqual(await avisoDaLoja(loja, nova.deps), { versao: 4 });

  // 1 min de validade mais 5 de tolerância.
  agora += 6 * 60_000 + 1;
  assert.deepEqual(await avisoDaLoja(loja, cenario({ agora: relogio, lerSite: falha }).deps), { versao: -1 });
  agora += 31_000;
  assert.deepEqual(await avisoDaLoja(loja, cenario({ agora: relogio, lerSite: comAviso(5) }).deps), { versao: 5 });
});

test("etiquetaDoAviso: a chave sai assim que o aviso sai, mesmo com os endereços lentos", async (t) => {
  calado(t);
  const c = cenario({ lerSite: comAviso(), enderecosDaLoja: nunca });
  const loja = novaLoja();
  assert.deepEqual(await avisoDaLoja(loja, c.deps), { versao: 3 });
  const [chave, tempo] = await medir(() => etiquetaDoAviso(loja, c.deps));
  assert.equal(chave, "gs_abcdefghij012345");
  assert.ok(tempo < 50, `${tempo} ms`);
});

test("urlComGv: gv repetido vale o primeiro, como no searchParams.get", () => {
  const gv = (u: string) => new URL(u).searchParams.get("gv");
  assert.equal(gv(urlComGv("/p/kits", undefined)), null);
  assert.equal(gv(urlComGv("/p/kits", "a&b")), "a&b");
  assert.equal(gv(urlComGv("/p/kits", ["um", "dois"])), "um");
});

test("semPermissao: aviso sem 'pode' na versão atual, GPC ou gv de outro", () => {
  const loja = novaLoja();
  const m = marcaDaLoja(loja);
  const aviso = { versao: 3 };
  const sem = (p: Pedido, a: { versao: number } | null = aviso) => semPermissao(pedido(p), loja, a, p.host ?? GIRUMO);
  assert.equal(sem({}, null), false);
  assert.equal(sem({ cabecalhos: { "sec-gpc": "1" } }, null), false);
  assert.equal(sem({}), true);
  const pode = `_gj_${m}=${VISITANTE}; _gjc_${m}=1.3.t0abcd`;
  assert.equal(sem({ cookies: pode }), false);
  assert.equal(sem({ cookies: `_gjc_${m}=1.3` }), false);
  assert.equal(sem({ cookies: `_gjc_${m}=1.2` }), true);
  assert.equal(sem({ cookies: `_gjc_${m}=2.3` }), true);
  assert.equal(sem({ cookies: "_gjc=1.3" }), true, "no host da Girumo o nome leva a loja");
  assert.equal(sem({ host: DA_LOJA, cookies: "_gjc=1.3" }), false);
  assert.equal(sem({ cookies: pode, cabecalhos: { "sec-gpc": "1" } }), true);
  const gv = (visitante: string) => `?gv=${montarGv(visitante, VISITA, m, new Date())}`;
  assert.equal(sem({ cookies: pode, busca: gv(VISITANTE) }), false);
  assert.equal(sem({ cookies: pode, busca: gv("9".padEnd(26, "c")) }), true);
  assert.equal(sem({ cookies: `_gjc_${m}=1.3`, busca: gv(VISITANTE) }), true, "sem a chave, o 'pode' não é deste visitante");
});

test("permissaoDaPagina: a resposta dada na bio vale no /s/ da mesma loja e não na de outra", () => {
  const loja = novaLoja();
  const cookie = `_gj_${marcaDaLoja(loja)}=${VISITANTE}; _gjc_${marcaDaLoja(loja)}=1.3.t0abcd`;
  const req = (caminho: string) => new Request(`https://${GIRUMO}${caminho}`, { headers: { host: GIRUMO, cookie } });
  assert.deepEqual(permissaoDaPagina(req("/bio/a"), loja, { versao: 3 }), { pode: true });
  assert.deepEqual(permissaoDaPagina(req("/s/a/vip"), loja, { versao: 3 }), { pode: true });
  assert.deepEqual(permissaoDaPagina(req("/s/b/vip"), novaLoja(), { versao: 3 }), { pode: false });
  assert.equal(permissaoDaPagina(req("/s/a/vip"), loja, null), undefined);
});
