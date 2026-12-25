import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

import { sha256Hex } from "@/lib/meta/dados-do-cliente";
import type { SiteDaJornada } from "@/lib/stores/jornada-sites";
import type { CorpoDaIngestao, Identificacao } from "@/lib/stores/jornada-visitas";

import { configuracao, receberContato, receberPacote, type DepsDoColetor } from "./coletor";

// As três rotas com dublês no lugar do banco, do teto, do relógio e do `after()`: a ordem das guardas, o que cada
// recusa deixa ver (nada) e o que chega no banco.

const LOJA = "11111111-1111-4111-8111-111111111111";
const AGORA = new Date("2026-12-24T12:00:00.000Z");
const ORIGEM = "https://loja-exemplo.com.br";
const G = "7k3f2abcdefghjkmnpqrstvwxy";
const S = "9abcdefghjkmnpqrstvwxyz012";
const NAVEGADOR = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1";
const IP = "203.0.113.9";

const SITE: SiteDaJornada = {
  tenantId: LOJA,
  chave: "gs_abcdefgh12345678",
  dominios: ["loja-exemplo.com.br"],
  checkout: ["pagamento.exemplo.com.br"],
  aviso: { modo: "sem_aviso", versao: 1, texto: null, link: null, sem_visita: true, declarado_em: null, declarado_por: null },
  telefonesDaLoja: [],
  janelaDias: 90,
  funis: [],
  avisosCalados: {},
};
const DOMINIOS = ["loja-exemplo.com.br", "www.loja-exemplo.com.br", "www.girumo.com.br"];

const EVENTO = { i: "evento-012345678", t: "pagina", a: AGORA.getTime() - 1000, h: "loja-exemplo.com.br", p: "/vip" };
const PACOTE = {
  v: 1,
  k: SITE.chave,
  g: G,
  s: S,
  c: 0,
  d: "c",
  o: {
    w: "site",
    h: "loja-exemplo.com.br",
    p: "/vip",
    r: "l.instagram.com",
    u: { s: "ig", m: "paid", c: "Campanha Exemplo", t: "Conjunto", n: "Anúncio 1|120210000000000000" },
    x: { fbclid: "IwAR0exemplo" },
  },
  e: [EVENTO],
};
const CONTATO = {
  v: 1, k: SITE.chave, g: G, s: S, c: 0, i: "envio-0123456789", h: "loja-exemplo.com.br", p: "/contato",
  t: "(11) 90000-0000", m: "Cliente@Exemplo.com.br", n: "Cliente Exemplo",
};

type Chamada = [string, ...unknown[]];

function montar(muda: Partial<DepsDoColetor> = {}) {
  const chamadas: Chamada[] = [];
  const tarefas: Promise<unknown>[] = [];
  const anotar = <T>(nome: string, valor: T) => async (...args: unknown[]): Promise<T> => {
    chamadas.push([nome, ...args]);
    return valor;
  };
  const deps: DepsDoColetor = {
    comBanco: () => true,
    agora: () => AGORA,
    limitar: anotar("limitar", false),
    lojaPelaChave: anotar("lojaPelaChave", SITE as SiteDaJornada | null),
    origemAutorizadaNaLoja: async (_s, origin) => {
      chamadas.push(["origem", origin]);
      return origin === ORIGEM;
    },
    enderecosDaLoja: anotar("enderecos", { dominios: DOMINIOS, checkout: SITE.checkout }),
    formulariosLigados: anotar("formularios", ["loja-exemplo.com.br/contato"]),
    navegadorPelaChave: anotar("navegador", { resposta: "sem_resposta", versao: null, pessoaId: null } as Awaited<ReturnType<DepsDoColetor["navegadorPelaChave"]>>),
    gravarPacote: anotar("gravarPacote", { visitaId: "v1", visitanteId: "g1", pessoaId: null } as Awaited<ReturnType<DepsDoColetor["gravarPacote"]>>),
    respostaDoVisitante: anotar("resposta", "sem_resposta" as Awaited<ReturnType<DepsDoColetor["respostaDoVisitante"]>>),
    identificar: anotar("identificar", "p1" as string | null),
    origemParaCadastro: anotar("origemParaCadastro", null as Awaited<ReturnType<DepsDoColetor["origemParaCadastro"]>>),
    gravarCadastroDoFormulario: anotar("gravarCadastro", undefined),
    juntarCadastroRepetido: anotar("juntar", undefined),
    conversaoNaHora: anotar("naHora", undefined),
    depois: (tarefa) => {
      chamadas.push(["depois"]);
      tarefas.push(tarefa());
    },
    ...muda,
  };
  const nomes = () => chamadas.map(([n]) => n);
  const achar = (nome: string) => chamadas.filter(([n]) => n === nome);
  return { deps, chamadas, nomes, achar, fim: () => Promise.all(tarefas) };
}

function pedido(corpo: unknown, headers: Record<string, string | null> = {}): Request {
  const h = new Headers({ origin: ORIGEM, "user-agent": NAVEGADOR, "x-forwarded-for": IP, "content-type": "text/plain;charset=UTF-8" });
  for (const [k, v] of Object.entries(headers)) if (v === null) h.delete(k); else h.set(k, v);
  return new Request("https://www.girumo.com.br/api/p/j", { method: "POST", headers: h, body: typeof corpo === "string" ? corpo : JSON.stringify(corpo) });
}

/** Toda resposta das duas rotas de escrita é esta, aceitando ou recusando. */
async function vazia(r: Response): Promise<void> {
  assert.equal(r.status, 204);
  assert.equal(await r.text(), "");
  assert.deepEqual([...r.headers], [["cache-control", "no-store"]]);
}

let log: string[] = [];
const original = { error: console.error, warn: console.warn };
beforeEach(() => {
  log = [];
  console.error = console.warn = (...a: unknown[]) => void log.push(a.map(String).join(" "));
});
afterEach(() => {
  Object.assign(console, original);
});

const ESCRITAS = ["gravarPacote", "identificar", "gravarCadastro"];
const ROTAS = [
  { nome: "pacote", rota: receberPacote, corpo: PACOTE },
  { nome: "contato", rota: receberContato, corpo: CONTATO },
];

for (const { nome, rota, corpo } of ROTAS) {
  test(`${nome}: robô, corpo grande e JSON torto nem chegam na loja`, async () => {
    const recusados = [
      pedido(corpo, { "user-agent": "facebookexternalhit/1.1" }),
      pedido(corpo, { "user-agent": null }),
      pedido("{"),
      pedido({ ...corpo, extra: 1 }),
      pedido({ ...corpo, k: "gs_curta" }),
      // 8.192 caracteres cabem; os bytes, não.
      pedido("é".repeat(5000)),
      pedido("a".repeat(9000)),
    ];
    for (const req of recusados) {
      const m = montar();
      await vazia(await rota(req, m.deps));
      await m.fim();
      assert.deepEqual(m.nomes(), []);
    }
  });

  test(`${nome}: chave desconhecida ou loja desligada para na loja; Origin de fora para antes do teto`, async () => {
    const semLoja = montar({ lojaPelaChave: async () => null });
    await vazia(await rota(pedido(corpo), semLoja.deps));
    await semLoja.fim();
    assert.deepEqual(semLoja.nomes(), ["depois"]);

    for (const origin of ["https://ataque.com", "null", null]) {
      const m = montar();
      await vazia(await rota(pedido(corpo, { origin }), m.deps));
      await m.fim();
      assert.deepEqual(m.nomes(), ["depois", "lojaPelaChave", "origem"], String(origin));
    }
  });

  test(`${nome}: teto por IP e por loja, com o IP em hash`, async () => {
    for (const estoura of [1, 2]) {
      let vez = 0;
      const ids: string[] = [];
      const m = montar({ limitar: async (id) => (ids.push(id), ++vez === estoura) });
      await vazia(await rota(pedido(corpo), m.deps));
      await m.fim();
      assert.equal(ids.length, estoura);
      assert.ok(ids.every((id) => id.includes(LOJA) && !id.includes(IP)));
      assert.ok(!m.nomes().some((n) => ESCRITAS.includes(n)));
    }
  });

  test(`${nome}: banco lento não segura a resposta; banco fora continua 204 e o log não tem dado`, async () => {
    let soltar: (v: SiteDaJornada | null) => void = () => undefined;
    const lento = montar({ lojaPelaChave: () => new Promise((ok) => (soltar = ok)) });
    await vazia(await rota(pedido(corpo), lento.deps));
    soltar(null);
    await lento.fim();

    const quebrados: Partial<DepsDoColetor>[] = [
      { lojaPelaChave: async () => Promise.reject(new Error("journey_sites: 57014")) },
      { gravarPacote: async () => Promise.reject(new Error("journey_ingest: 23514")) },
      { depois: () => { throw new Error("fora do pedido"); } },
    ];
    for (const muda of quebrados) {
      log = [];
      const m = montar(muda);
      await vazia(await rota(pedido(corpo), m.deps));
      await m.fim();
      assert.equal(log.length, 1);
      for (const dado of [G, S, G.slice(0, 5), IP, "/vip", "/contato", "90000", "cliente@", "Cliente", "IwAR0"]) {
        assert.ok(!log[0].toLowerCase().includes(dado.toLowerCase()), `${dado} no log: ${log[0]}`);
      }
    }
  });

  test(`${nome}: sem Supabase não faz nada`, async () => {
    const m = montar({ comBanco: () => false });
    await vazia(await rota(pedido(corpo), m.deps));
    assert.deepEqual(m.nomes(), []);
  });
}

test("os tetos: 60 por minuto por IP e loja, 3.000 por loja; contato, 6 por IP", async () => {
  const m = montar();
  await receberPacote(pedido(PACOTE), m.deps);
  await m.fim();
  assert.deepEqual(m.achar("limitar").map(([, , max, janela]) => [max, janela]), [[60, 60_000], [3000, 60_000]]);
  const c = montar();
  await receberContato(pedido(CONTATO), c.deps);
  await c.fim();
  assert.equal(c.achar("limitar")[0][2], 6);
  const ids = [...m.achar("limitar"), ...c.achar("limitar")].map(([, id]) => id);
  assert.equal(new Set(ids).size, ids.length);
});

test("visitante novo: 40 por IP e loja a cada meia hora; o que passa disso não é gravado, e o conhecido não gasta", async () => {
  const novo = { navegadorPelaChave: async () => null };
  const m = montar(novo);
  await receberPacote(pedido(PACOTE), m.deps);
  await m.fim();
  const [, id, max, janela] = m.achar("limitar")[2];
  assert.deepEqual([max, janela], [40, 30 * 60_000]);
  assert.match(String(id), new RegExp(`:${SITE.tenantId}:`));
  assert.ok(!String(id).includes(IP) && !String(id).includes(G), "IP só em hash, e um balde para todos os visitantes do IP");
  assert.equal(m.achar("gravarPacote").length, 1);

  const cheio = { limitar: async (balde: string) => balde.startsWith("jornada-novo-ip:") };
  const recusado = montar({ ...novo, ...cheio });
  await vazia(await receberPacote(pedido(PACOTE), recusado.deps));
  await recusado.fim();
  assert.equal(recusado.achar("gravarPacote").length, 0);

  const conhecido = montar(cheio);
  await receberPacote(pedido(PACOTE), conhecido.deps);
  await conhecido.fim();
  assert.equal(conhecido.achar("gravarPacote").length, 1, "quem o banco já conhece passa com o teto cheio");

  // Pacote sem evento de endereço da loja não vira visita, nem gasta o teto.
  const deFora = montar(novo);
  await receberPacote(pedido({ ...PACOTE, e: [{ ...EVENTO, h: "outra-loja.com.br" }] }), deFora.deps);
  await deFora.fim();
  assert.equal(deFora.achar("limitar").length, 2);
  assert.equal(deFora.achar("gravarPacote").length, 0);
});

async function gravado(corpo: unknown, headers: Record<string, string | null> = {}): Promise<CorpoDaIngestao | null> {
  const m = montar();
  await vazia(await receberPacote(pedido(corpo, headers), m.deps));
  await m.fim();
  const [chamada] = m.achar("gravarPacote");
  if (!chamada) return null;
  assert.equal(chamada[1], LOJA);
  return chamada[2] as CorpoDaIngestao;
}

test("o pacote vira o corpo de journey_ingest, com a origem classificada, a cidade e o funil", async () => {
  const corpo = await gravado(PACOTE, { "x-vercel-ip-city": "S%C3%A3o%20Paulo", "x-vercel-ip-country-region": "SP" });
  const quando = new Date(EVENTO.a).toISOString();
  assert.deepEqual(corpo, {
    visitor_key: G,
    visit_key: S,
    at: quando,
    device: "celular",
    consent: "sem_resposta",
    consent_version: null,
    origin: "etiqueta",
    surface: "site",
    entry: {
      landing_host: "loja-exemplo.com.br", landing_path: "/vip", referrer_host: "l.instagram.com",
      utm_source: "ig", utm_medium: "paid", utm_campaign: "Campanha Exemplo", utm_term: "Conjunto", utm_content: "Anúncio 1|120210000000000000",
      channel: "Instagram", kind: "pago", campaign: "Campanha Exemplo", adset: "Conjunto", ad: "Anúncio 1", ad_id: "120210000000000000", keyword: null,
      fbclid: "IwAR0exemplo", gclid: null, gbraid: null, wbraid: null, ttclid: null, fbc: null, fbp: null,
    },
    city: "São Paulo",
    region: "SP",
    events: [{ event_key: EVENTO.i, kind: "pagina", at: quando, host: "loja-exemplo.com.br", path: "/vip", label: null, product: null, value: null }],
    pages: [{ host: "loja-exemplo.com.br", path: "/vip", funnel: "vip", source: "auto" }],
  });
  assert.ok(!JSON.stringify(corpo).includes(IP) && !JSON.stringify(corpo).includes("Mozilla"));
});

test("evento com host de fora não vira página nem visita; entrada de fora também não", async () => {
  const deFora = { ...EVENTO, i: "evento-de-fora-0", h: "ataque.com" };
  assert.equal(await gravado({ ...PACOTE, e: [deFora] }), null);
  const misto = await gravado({ ...PACOTE, e: [deFora, EVENTO] });
  assert.deepEqual(misto?.events.map((e) => e.host), ["loja-exemplo.com.br"]);
  assert.deepEqual(misto?.pages.map((p) => p.host), ["loja-exemplo.com.br"]);
  assert.equal((await gravado({ ...PACOTE, o: { ...PACOTE.o, h: "ataque.com" } }))?.entry, null);
});

test("referrer da própria loja (site ou pagamento, com ou sem www) não vira origem", async () => {
  for (const r of ["loja-exemplo.com.br", "www.loja-exemplo.com.br", "pagamento.exemplo.com.br", "www.girumo.com.br"]) {
    const corpo = await gravado({ ...PACOTE, o: { w: "site", h: "loja-exemplo.com.br", p: "/", r } });
    assert.equal(corpo?.entry?.referrer_host, null, r);
    assert.equal(corpo?.entry?.kind, "direto", r);
  }
});

test("hora do evento limitada, caminho limpo de novo, endereço repetido é uma página só", async () => {
  const corpo = await gravado({
    ...PACOTE,
    o: undefined,
    c: 2,
    cv: 3,
    e: [
      { ...EVENTO, a: 0, p: "/pedido/123456789" },
      { ...EVENTO, i: "evento-012345679", a: 9e15, p: "/pedido/987654321", t: "clique", l: "Comprar", n: 10.5 },
    ],
  });
  assert.deepEqual(corpo?.events.map((e) => e.at), ["2026-12-23T12:00:00.000Z", "2026-12-24T12:05:00.000Z"]);
  assert.equal(corpo?.at, "2026-12-24T12:05:00.000Z");
  assert.deepEqual(corpo?.pages.map((p) => p.path), ["/pedido/:id"]);
  assert.deepEqual([corpo?.entry, corpo?.consent, corpo?.consent_version], [null, "so_medir", 3]);
  assert.deepEqual([corpo?.events[1].label, corpo?.events[1].value], ["Comprar", 10.5]);
});

test("a hora da resposta vai junto, limitada a agora; sem ela, o corpo é o de antes", async () => {
  const agora = Date.parse("2026-12-24T12:00:00.000Z");
  const de = async (muda: Record<string, unknown>) => (await gravado({ ...PACOTE, c: 1, cv: 3, ...muda })) as CorpoDaIngestao;
  assert.equal((await de({ ct: agora / 1000 - 3_600 })).consent_at, "2026-12-24T11:00:00.000Z");
  for (const ct of [agora / 1000 + 60, Number.MAX_SAFE_INTEGER]) assert.equal((await de({ ct })).consent_at, "2026-12-24T12:00:00.000Z");
  for (const muda of [{}, { ct: "torto" }, { c: 0, cv: undefined, ct: agora / 1000 }, { c: 2, cv: undefined }]) {
    assert.equal("consent_at" in (await de(muda)), false, JSON.stringify(muda));
  }

  const doContato = async (muda: Record<string, unknown>) => (await contato(muda)).achar("gravarPacote")[0][2] as CorpoDaIngestao;
  assert.equal((await doContato({ c: 2, cv: 3, ct: agora / 1000 - 60 })).consent_at, "2026-12-24T11:59:00.000Z");
  for (const muda of [{ c: 2 }, { c: 1, cv: 3, ct: agora / 1000 - 60 }, { c: 0 }]) assert.equal("consent_at" in (await doContato(muda)), false);
});

test("sem a entrada, a superfície sai do endereço; cidade torta vira nula", async () => {
  const de = async (h: string, p: string) => (await gravado({ ...PACOTE, o: undefined, e: [{ ...EVENTO, h, p }] }))?.surface;
  assert.equal(await de("www.girumo.com.br", "/bio/loja-exemplo"), "bio");
  assert.equal(await de("www.girumo.com.br", "/p/loja-exemplo"), "pagina");
  assert.equal(await de("www.girumo.com.br", "/r/loja-exemplo"), "link");
  assert.equal(await de("loja-exemplo.com.br", "/p/vestido"), "site");
  for (const cidade of ["%E0%A4%A", "%00"]) assert.equal((await gravado(PACOTE, { "x-vercel-ip-city": cidade }))?.city, null);
});

// --- contato ------------------------------------------------------------------------------------

async function contato(muda: Record<string, unknown> = {}, deps: Partial<DepsDoColetor> = {}) {
  const m = montar(deps);
  await vazia(await receberContato(pedido({ ...CONTATO, ...muda }), m.deps));
  await m.fim();
  return m;
}

test("contato com telefone: visita, depois a origem, a linha e a pessoa, nesta ordem", async () => {
  const origem = { pagina: "https://loja-exemplo.com.br/vip", referrer: null, utm: { source: "ig", medium: "paid", campaign: "C", content: "A", term: null }, fbclid: null, fbc: null, fbp: null };
  const m = await contato({}, {});
  assert.deepEqual(m.nomes().filter((n) => [...ESCRITAS, "origemParaCadastro"].includes(n)), ["gravarPacote", "origemParaCadastro", "gravarCadastro", "identificar"]);
  assert.deepEqual(m.achar("origemParaCadastro")[0], ["origemParaCadastro", LOJA, G, { whatsapp: "+5511900000000", emailHash: sha256Hex("cliente@exemplo.com.br") }]);
  const corpo = m.achar("gravarPacote")[0][2] as CorpoDaIngestao;
  assert.deepEqual([corpo.visitor_key, corpo.visit_key, corpo.events, corpo.pages, corpo.entry, corpo.device], [G, S, [], [], null, null]);

  const c = await contato({}, { origemParaCadastro: async () => origem });
  assert.deepEqual(c.achar("gravarCadastro")[0], [
    "gravarCadastro",
    LOJA,
    { eventId: CONTATO.i, whatsapp: "+5511900000000", pagina: "https://loja-exemplo.com.br/contato", origem },
  ]);
  const [, loja, i] = c.achar("identificar")[0] as [string, string, Identificacao];
  assert.equal(loja, LOJA);
  assert.deepEqual(i, {
    visitante: G,
    visita: S,
    chaves: [
      { tipo: "telefone", valor: "1100000000" },
      { tipo: "email", valor: sha256Hex("cliente@exemplo.com.br") },
    ],
    via: "formulario",
    leadId: null,
    quando: AGORA,
  });
});

test("contato: junta com a linha do servidor da loja depois de gravar; um dos dois falhar não derruba o outro", async () => {
  const m = await contato();
  assert.deepEqual(m.achar("juntar").map((a) => a.slice(0, 3)), [["juntar", LOJA, "+5511900000000"]]);
  const tirarCliques = async (r: typeof m) => (r.achar("juntar")[0][3] as () => Promise<boolean>)();
  assert.equal(await tirarCliques(m), false);
  assert.equal(await tirarCliques(await contato({ c: 2 })), true);
  assert.equal(await tirarCliques(await contato({}, { respostaDoVisitante: async () => "so_medir" })), true);
  assert.ok(m.nomes().indexOf("juntar") > m.nomes().indexOf("gravarCadastro"));
  // Com o aviso ligado, sem resposta é como na linha do formulário: nada que vá à Meta.
  const comAviso = { lojaPelaChave: async () => ({ ...SITE, aviso: { ...SITE.aviso, modo: "aviso" as const } }) };
  assert.equal(await tirarCliques(await contato({}, comAviso)), true);
  assert.equal(await tirarCliques(await contato({ c: 1, cv: 1 }, comAviso)), false);
  const falhou = await contato({}, { juntarCadastroRepetido: async () => { throw new Error("site_captures: 57014"); } });
  assert.equal(falhou.achar("identificar").length, 1);
  assert.deepEqual((await contato({ t: undefined })).achar("juntar"), []);
});

test("contato só com e-mail identifica e não grava linha; inválidos são ignorados em silêncio", async () => {
  for (const muda of [{ t: undefined }, { t: "123" }]) {
    const m = await contato(muda);
    assert.equal(m.achar("gravarCadastro").length, 0);
    assert.deepEqual((m.achar("identificar")[0][2] as Identificacao).chaves.map((c) => c.tipo), ["email"]);
  }
  assert.deepEqual((( await contato({ m: "torto" })).achar("identificar")[0][2] as Identificacao).chaves.map((c) => c.tipo), ["telefone"]);
  for (const muda of [{ t: "123", m: "torto" }, { t: undefined, m: undefined }]) {
    const m = await contato(muda);
    assert.ok(!m.nomes().some((n) => ESCRITAS.includes(n)));
  }
  assert.deepEqual(log, []);
});

test("contato só em página ligada; visita de outro visitante não identifica", async () => {
  const desligada = await contato({ p: "/outra" });
  assert.ok(!desligada.nomes().some((n) => ESCRITAS.includes(n)));
  const deFora = await contato({ h: "ataque.com" }, { formulariosLigados: async () => ["ataque.com/contato"] });
  assert.ok(!deFora.nomes().some((n) => ESCRITAS.includes(n)));
  const alheia = await contato({}, { gravarPacote: async () => ({ visitaId: null, visitanteId: null, pessoaId: null }) });
  assert.ok(!alheia.nomes().some((n) => ["identificar", "gravarCadastro"].includes(n)));
});

test("contato leva a resposta ao aviso com a versão; sem a versão, só o 'só medir' vai junto", async () => {
  const de = async (muda: Record<string, unknown>) => {
    const corpo = (await contato(muda)).achar("gravarPacote")[0][2] as CorpoDaIngestao;
    return [corpo.consent, corpo.consent_version];
  };
  assert.deepEqual(await de({ c: 0 }), ["sem_resposta", null]);
  assert.deepEqual(await de({ c: 1 }), ["sem_resposta", null]);
  assert.deepEqual(await de({ c: 2 }), ["so_medir", null]);
  assert.deepEqual(await de({ c: 1, cv: 3 }), ["sem_resposta", null]);
  assert.deepEqual(await de({ c: 2, cv: 3 }), ["so_medir", 3]);
});

test("quem disse 'só medir' não deixa no cadastro o que o Purchase mandaria ao Meta", async () => {
  const origem = { pagina: "https://loja-exemplo.com.br/vip?gclid=x", referrer: null, utm: { source: "ig", medium: "paid", campaign: "C", content: "A", term: null }, fbclid: "a", fbc: "b", fbp: "c" };
  const gravada = async (c: number) =>
    (await contato({ c }, { origemParaCadastro: async () => origem })).achar("gravarCadastro")[0][2] as { origem: typeof origem };
  assert.deepEqual((await gravada(0)).origem, origem);
  assert.equal(SITE.aviso.modo, "sem_aviso");
  assert.deepEqual((await gravada(2)).origem, { ...origem, pagina: "https://loja-exemplo.com.br/vip", fbclid: null, fbc: null, fbp: null });
});

test("com o aviso ligado, os cliques só ficam com o 'pode' e a versão; o 'só medir' do banco vence sempre", async () => {
  const origem = { pagina: null, referrer: null, utm: { source: null, medium: null, campaign: "C", content: null, term: null }, fbclid: "a", fbc: "b", fbp: "c" };
  const comAviso = { ...SITE, aviso: { ...SITE.aviso, modo: "aviso" as const } };
  const fbp = async (site: SiteDaJornada, muda: Record<string, unknown>, resposta: "so_medir" | "sem_resposta" = "sem_resposta") => {
    const m = await contato(muda, { lojaPelaChave: async () => site, origemParaCadastro: async () => origem, respostaDoVisitante: async () => resposta });
    return (m.achar("gravarCadastro")[0][2] as { origem: typeof origem }).origem.fbp;
  };
  assert.equal(await fbp(comAviso, { c: 0 }), null);
  assert.equal(await fbp(comAviso, { c: 1 }), null);
  assert.equal(await fbp(comAviso, { c: 1, cv: 1 }), "c");
  // "Pode" a um texto antigo não vale.
  assert.equal(await fbp({ ...comAviso, aviso: { ...comAviso.aviso, versao: 2 } }, { c: 1, cv: 1 }), null);
  assert.equal(await fbp(comAviso, { c: 1, cv: 1 }, "so_medir"), null);
  assert.equal(await fbp(SITE, { c: 0 }), "c");
  assert.equal(await fbp(SITE, { c: 0 }, "so_medir"), null);
});

test("contato: teto por telefone, com o número em hash", async () => {
  const ids: string[] = [];
  const m = await contato({}, { limitar: async (id) => (ids.push(id), id.startsWith("jornada-contato-tel:")) });
  assert.equal(ids.length, 3);
  assert.ok(ids[2].includes(LOJA) && !ids[2].includes("1100000000") && !ids[2].includes("90000"));
  assert.ok(!m.nomes().some((n) => ESCRITAS.includes(n)));
});

test("e-mail em rótulo, produto e UTM e telefone em rótulo não são gravados; id de campanha fica", async () => {
  const corpo = await gravado({
    ...PACOTE,
    o: { ...PACOTE.o, u: { s: "email", c: "21034567890", n: "oferta maria@exemplo.com.br|120210000000000000" } },
    e: [
      { ...EVENTO, t: "clique", l: "Ligar (11) 90000-0000 ou maria@exemplo.com.br", r: "KIT maria@exemplo.com.br" },
      { ...EVENTO, i: "evento-012345679", t: "clique", l: "+5511900000000", r: "7890000000000" },
      { ...EVENTO, i: "evento-012345670", t: "clique", l: "Kit 2024 com 100 peças por R$ 1.299,90" },
    ],
  });
  assert.deepEqual(corpo?.events.map((e) => [e.label, e.product]), [
    ["Ligar :id ou :id", "KIT :id"],
    [":id", "7890000000000"],
    ["Kit 2024 com 100 peças por R$ 1.299,90", null],
  ]);
  assert.equal(corpo?.entry?.utm_campaign, "21034567890");
  assert.equal(corpo?.entry?.utm_content, "oferta :id|120210000000000000");
  assert.deepEqual([corpo?.entry?.ad, corpo?.entry?.ad_id], ["oferta :id", "120210000000000000"]);
});

test("chave fora do cache conta num teto por IP antes de ir ao banco", async () => {
  for (const { rota, corpo } of ROTAS) {
    const ids: string[] = [];
    let podia: boolean | undefined;
    const m = montar({
      limitar: async (id) => (ids.push(id), true),
      lojaPelaChave: async (_c, podeBuscar) => ((podia = await podeBuscar?.()), null),
    });
    await vazia(await rota(pedido(corpo), m.deps));
    await m.fim();
    assert.equal(podia, false);
    assert.ok(ids.length === 1 && !ids[0].includes(IP));
  }
});

test("contato com a entrada: a origem não depende de o primeiro pacote ter chegado", async () => {
  const corpo = (await contato({ o: PACOTE.o })).achar("gravarPacote")[0][2] as CorpoDaIngestao;
  assert.deepEqual([corpo.entry?.utm_campaign, corpo.entry?.kind, corpo.surface], ["Campanha Exemplo", "pago", "site"]);
});

// --- configuração pública -----------------------------------------------------------------------

function ler(chave: string, deps: DepsDoColetor): Promise<Response> {
  return configuracao(new Request(`https://www.girumo.com.br/api/p/j/c/${chave}`, { headers: { "x-forwarded-for": IP } }), chave, deps);
}

test("configuração da loja ligada: CORS aberto, 5 minutos na CDN e nunca o id da loja", async () => {
  const r = await ler(SITE.chave, montar().deps);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("access-control-allow-origin"), "*");
  assert.match(r.headers.get("cache-control") ?? "", /public.*s-maxage=300/);
  const texto = await r.text();
  assert.ok(!texto.includes(LOJA));
  assert.deepEqual(JSON.parse(texto), {
    ligado: true,
    loja: sha256Hex(LOJA).slice(0, 8),
    dominios: DOMINIOS,
    aviso: null,
    forms: ["loja-exemplo.com.br/contato"],
    checkout: ["pagamento.exemplo.com.br"],
  });
});

test("com aviso ligado, vão só versão, texto e link", async () => {
  const aviso = { modo: "aviso" as const, versao: 2, texto: "Usamos cookies.", link: "https://loja-exemplo.com.br/privacidade", sem_visita: true, declarado_em: "2026-12-24", declarado_por: "alguem" };
  const r = await ler(SITE.chave, montar({ lojaPelaChave: async () => ({ ...SITE, aviso }) }).deps);
  assert.deepEqual(((await r.json()) as { aviso: unknown }).aviso, { versao: 2, texto: aviso.texto, link: aviso.link });
});

test("desligada, desconhecida e torta dão a mesma resposta", async () => {
  const respostas = await Promise.all(
    ["gs_aaaaaaaaaaaaaaaa", "torta"].map(async (chave) => {
      const r = await ler(chave, montar({ lojaPelaChave: async () => null }).deps);
      return [r.status, await r.text(), r.headers.get("cache-control"), r.headers.get("access-control-allow-origin")];
    }),
  );
  assert.deepEqual(respostas[0], respostas[1]);
  assert.equal(respostas[0][1], '{"ligado":false}');
  assert.match(String(respostas[0][2]), /s-maxage=300/);
});

test("banco fora ou teto estourado: ligado false, sem ficar na CDN", async () => {
  const casos: Partial<DepsDoColetor>[] = [
    { lojaPelaChave: async () => Promise.reject(new Error("journey_sites: 57014")) },
    { limitar: async () => true },
  ];
  for (const muda of casos) {
    const r = await ler(SITE.chave, montar(muda).deps);
    assert.equal(r.status, 200);
    assert.equal(await r.text(), '{"ligado":false}');
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.equal(r.headers.get("access-control-allow-origin"), "*");
  }
});

test("contato bom na hora: sacola e frete de quem já se sabe quem é; o resto não pergunta nada", async () => {
  const comPessoa = { gravarPacote: async () => ({ visitaId: "v1", visitanteId: "g1", pessoaId: "p1" }) };
  const chamou = async (t: string) => {
    const m = montar(comPessoa);
    await receberPacote(pedido({ ...PACOTE, e: [{ ...PACOTE.e[0], t }] }), m.deps);
    await m.fim();
    return m.achar("naHora").map((c) => c.slice(1));
  };
  assert.deepEqual(await chamou("sacola"), [[SITE.tenantId, "p1"]]);
  assert.deepEqual(await chamou("frete"), [[SITE.tenantId, "p1"]]);
  assert.deepEqual(await chamou("pagina"), []);
});
