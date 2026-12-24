import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";

import { sha256Hex } from "@/lib/meta/dados-do-cliente";
import { marcaDaLoja } from "@/lib/stores/jornada-sites";
import type { CorpoDaIngestao, Identificacao, VisitanteAchado } from "@/lib/stores/jornada-visitas";

import {
  jornadaCadastroDaPagina,
  jornadaCadastroDoSite,
  jornadaChatAbriu,
  jornadaChatConcluiu,
  lerJornada,
  noPrazo,
  perguntarLigada,
  type DepsDosContatos,
} from "./contatos";

const LOJA = "11111111-1111-4111-8111-111111111111";
const OUTRA = "22222222-2222-4222-8222-222222222222";
const G = "7k3f2abcdefghjkmnpqrstvwxy";
const S = "8m4g3abcdefghjkmnpqrstvwxy";
const G2 = "9n5h4abcdefghjkmnpqrstvwxy";
const S2 = "2p6j5abcdefghjkmnpqrstvwxy";
const AGORA = new Date("2026-12-24T12:00:00.000Z");
const ZAP = "+5562999998888";
const EMAIL = "ana@exemplo.com.br";

type Chamada = [nome: string, ...args: unknown[]];

function dubles(troca: Partial<DepsDosContatos> = {}) {
  const chamadas: Chamada[] = [];
  const tarefas: (() => Promise<unknown>)[] = [];
  const deps: DepsDosContatos = {
    comBanco: () => true,
    agora: () => AGORA,
    ligada: async (tenantId) => {
      chamadas.push(["ligada", tenantId]);
      return true;
    },
    gravarPacote: async (...a) => {
      chamadas.push(["gravarPacote", ...a]);
      return { visitaId: "v-1", visitanteId: "g-1", pessoaId: null };
    },
    identificar: async (...a) => {
      chamadas.push(["identificar", ...a]);
      return "p-1";
    },
    visitantePeloFbp: async (...a) => {
      chamadas.push(["visitantePeloFbp", ...a]);
      return null;
    },
    respostaDoVisitante: async (...a) => {
      chamadas.push(["resposta", ...a]);
      return "sem_resposta";
    },
    lerSite: async (...a) => {
      chamadas.push(["site", ...a]);
      return { aviso: { modo: "sem_aviso" } } as Awaited<ReturnType<DepsDosContatos["lerSite"]>>;
    },
    juntarCadastroRepetido: async (...a) => {
      chamadas.push(["juntar", ...a]);
    },
    conversaoNaHora: async () => {},
    depois: (tarefa) => {
      tarefas.push(tarefa);
    },
    hostDaLoja: async (hostname, tenantId) => {
      chamadas.push(["hostDaLoja", hostname, tenantId]);
      return hostname === "links.loja.com.br" && tenantId === LOJA;
    },
    ...troca,
  };
  return {
    deps,
    chamadas,
    tarefas,
    de: (nome: string) => chamadas.filter((c) => c[0] === nome),
    async rodar() {
      for (const t of tarefas.splice(0)) await t();
    },
    pacotes: () => chamadas.filter((c) => c[0] === "gravarPacote").map((c) => c[2] as CorpoDaIngestao),
    ligacoes: () => chamadas.filter((c) => c[0] === "identificar").map((c) => c[2] as Identificacao),
  };
}

/** As quatro portas com dados bons: o que cada teste de falha chama. */
function todasAsPortas(d: ReturnType<typeof dubles>): void {
  jornadaChatAbriu({ tenantId: LOJA, jornada: { g: G, s: S }, sessaoId: "sessao-1", pagina: null, site: "https://loja.com.br", dominios: ["loja.com.br"] }, d.deps);
  jornadaChatConcluiu({ tenantId: LOJA, jornada: { g: G, s: S }, whatsapp: ZAP, email: EMAIL }, d.deps);
  jornadaCadastroDoSite({ tenantId: LOJA, visita: { g: G, s: S }, fbp: null, whatsapp: ZAP }, d.deps);
  jornadaCadastroDaPagina({ tenantId: LOJA, cookie: `_gj_${marcaDaLoja(LOJA)}=${G}`, host: "app.girumo.com.br", whatsapp: ZAP }, d.deps);
}

function logs(t: TestContext): () => string {
  const vistos: unknown[] = [];
  for (const nivel of ["log", "warn", "error"] as const) t.mock.method(console, nivel, (...a: unknown[]) => vistos.push(...a));
  return () => vistos.map(String).join("\n");
}

// --- lerJornada e ligadaNoPrazo -----------------------------------------------------------------

test("lerJornada: aceita o objeto do chat e o texto do cadastro; o resto é null", () => {
  assert.deepEqual(lerJornada({ g: G, s: S }), { g: G, s: S });
  assert.deepEqual(lerJornada(`${G}.${S}`), { g: G, s: S });
  for (const ruim of [null, undefined, 1, "", G, `${G}.curta`, `${G.toUpperCase()}.${S}`, [G, S], {}, { g: G }, { g: G, s: 5 }]) {
    assert.equal(lerJornada(ruim), null, JSON.stringify(ruim));
  }
});

test("perguntarLigada e noPrazo: falha, demora e desligada dizem false", async () => {
  assert.equal(await noPrazo(perguntarLigada(LOJA, async () => true)), true);
  assert.equal(await noPrazo(perguntarLigada(LOJA, async () => false)), false);
  assert.equal(await perguntarLigada(LOJA, async () => Promise.reject(new Error("x"))), false);
  assert.equal(
    await perguntarLigada(LOJA, () => {
      throw new Error("x");
    }),
    false,
  );
  const antes = Date.now();
  assert.equal(await noPrazo(perguntarLigada(LOJA, () => new Promise<boolean>(() => {})), 20), false);
  assert.ok(Date.now() - antes < 500);
});

test("lerJornada: o terceiro pedaço `2` (ou `c: 2`) é a restrição; qualquer outra coisa é ignorada", () => {
  for (const com of [`${G}.${S}.2`, { g: G, s: S, c: 2 }]) assert.deepEqual(lerJornada(com), { g: G, s: S, c: 2 });
  for (const sem of [`${G}.${S}.x`, `${G}.${S}.`, `${G}.${S}.1`, `${G}.${S}.2.x`, { g: G, s: S, c: "2" }, { g: G, s: S, c: 1 }, { g: G, s: S, c: null }]) {
    assert.deepEqual(lerJornada(sem), { g: G, s: S }, JSON.stringify(sem));
  }
});

test("com a restrição o pacote do servidor grava só medir; sem ela, sem resposta", async () => {
  for (const [c, consent] of [
    [2, "so_medir"],
    [undefined, "sem_resposta"],
  ] as const) {
    const d = dubles();
    const jornada = { g: G, s: S, ...(c ? { c } : {}) };
    jornadaChatAbriu({ ...ABERTURA, jornada }, d.deps);
    jornadaChatConcluiu({ tenantId: LOJA, jornada, whatsapp: ZAP, email: null }, d.deps);
    jornadaCadastroDoSite({ tenantId: LOJA, visita: jornada, fbp: null, whatsapp: ZAP }, d.deps);
    await d.rodar();
    assert.deepEqual(
      d.pacotes().map((p) => [p.consent, p.consent_version]),
      [
        [consent, null],
        [consent, null],
        [consent, null],
      ],
    );
  }
});

// --- Portas -------------------------------------------------------------------------------------

test("loja desligada ou sem banco: nenhuma porta grava ou procura nada", async () => {
  for (const troca of [{ ligada: async () => false }, { comBanco: () => false }]) {
    const d = dubles(troca);
    todasAsPortas(d);
    jornadaCadastroDoSite({ tenantId: LOJA, visita: null, fbp: "fb.1.1.2", whatsapp: ZAP }, d.deps);
    await d.rodar();
    assert.deepEqual([...d.de("gravarPacote"), ...d.de("identificar"), ...d.de("visitantePeloFbp")], []);
  }
});

test("nada é feito antes da resposta: a loja só é conferida dentro da tarefa", () => {
  const d = dubles();
  todasAsPortas(d);
  assert.deepEqual(d.chamadas, []);
  assert.equal(d.tarefas.length, 4);
});

test("banco que lança ou agendamento que falha nunca sobem, e o log não leva contato", async (t) => {
  const lido = logs(t);
  const quebrado = async () => {
    throw new Error("journey_ingest: 57014");
  };
  for (const troca of [{ gravarPacote: quebrado }, { ligada: quebrado }, { identificar: quebrado }]) {
    const d = dubles(troca);
    todasAsPortas(d);
    await d.rodar();
  }
  const semPedido = dubles({
    depois: () => {
      throw new Error("after fora do pedido");
    },
  });
  todasAsPortas(semPedido);

  assert.match(lido(), /\[jornada\] chat-abriu 11111111-1111-4111-8111-111111111111: journey_ingest: 57014/);
  assert.match(lido(), /\[jornada\] cadastro .*after fora do pedido/);
  for (const proibido of ["99999", "8888", EMAIL, sha256Hex(EMAIL)]) assert.ok(!lido().includes(proibido), proibido);
});

test("banco que não responde não segura quem chamou", () => {
  const nunca = () => new Promise<never>(() => {});
  const d = dubles({ gravarPacote: nunca, ligada: nunca });
  todasAsPortas(d);
  for (const tarefa of d.tarefas) void tarefa();
  assert.equal(d.tarefas.length, 4);
});

// --- Chat ---------------------------------------------------------------------------------------

const ABERTURA = {
  tenantId: LOJA,
  jornada: { g: G, s: S },
  sessaoId: "sessao-1",
  pagina: "https://www.loja.com.br/kits/verao/",
  site: "https://loja.com.br",
  dominios: ["loja.com.br"],
};

test("chat aberto: um evento chat na visita, sem pessoa", async () => {
  const d = dubles();
  jornadaChatAbriu(ABERTURA, d.deps);
  await d.rodar();
  assert.deepEqual(d.de("gravarPacote"), [
    [
      "gravarPacote",
      LOJA,
      {
        visitor_key: G,
        visit_key: S,
        at: AGORA.toISOString(),
        device: null,
        consent: "sem_resposta",
        consent_version: null,
        origin: "servidor",
        surface: "site",
        entry: null,
        city: null,
        region: null,
        pages: [],
        events: [
          {
            event_key: sha256Hex("chat:sessao-1").slice(0, 16),
            kind: "chat",
            at: AGORA.toISOString(),
            host: "www.loja.com.br",
            path: "/kits/verao",
            label: null,
            product: null,
            value: null,
          },
        ],
      },
    ],
  ]);
  assert.deepEqual(d.de("identificar"), []);
});

test("chat aberto: página de host não autorizado (ou sem página) vira a raiz do site", async () => {
  for (const pagina of ["https://outro.com.br/x", null]) {
    const d = dubles();
    jornadaChatAbriu({ ...ABERTURA, pagina }, d.deps);
    await d.rodar();
    const [evento] = d.pacotes()[0].events;
    assert.deepEqual([evento.host, evento.path], ["loja.com.br", "/"]);
  }
});

test("chat aberto na página pronta, fora da lista: vale a página do mesmo endereço do site conferido", async () => {
  const d = dubles();
  jornadaChatAbriu({ ...ABERTURA, pagina: "https://www.girumo.com.br/s/loja-exemplo/atendimento", site: "https://www.girumo.com.br" }, d.deps);
  await d.rodar();
  const [evento] = d.pacotes()[0].events;
  assert.deepEqual([evento.host, evento.path], ["www.girumo.com.br", "/s/loja-exemplo/atendimento"]);
});

test("chat concluído: visita antes, depois a pessoa por telefone e e-mail em hash", async () => {
  const d = dubles();
  jornadaChatConcluiu({ tenantId: LOJA, jornada: { g: G, s: S }, whatsapp: ZAP, email: EMAIL }, d.deps);
  await d.rodar();
  assert.deepEqual(d.chamadas.map((c) => c[0]), ["ligada", "gravarPacote", "identificar"]);
  assert.deepEqual(d.pacotes()[0].events, []);
  assert.equal(d.pacotes()[0].surface, "site");
  assert.deepEqual(d.de("identificar"), [
    [
      "identificar",
      LOJA,
      {
        visitante: G,
        visita: S,
        chaves: [
          { tipo: "telefone", valor: "6299998888" },
          { tipo: "email", valor: sha256Hex(EMAIL) },
        ],
        via: "chat",
        leadId: null,
        quando: AGORA,
      },
    ],
  ]);
});

test("chat concluído com o 'pode' do cookie: vai no pacote, com a hora dele, só com o aviso ligado, na versão atual e sem recusa", async () => {
  const em = new Date("2026-12-24T10:00:00Z");
  const aviso = (modo: string) => async () => ({ aviso: { modo, versao: 3 } }) as never;
  for (const [nome, lerSite, versao, c, espera] of [
    ["vale", aviso("aviso"), 3, undefined, ["pode", 3, em.toISOString()]],
    ["texto antigo", aviso("aviso"), 2, undefined, ["sem_resposta", null, undefined]],
    ["sem aviso", aviso("sem_aviso"), 3, undefined, ["sem_resposta", null, undefined]],
    ["só medir", aviso("aviso"), 3, 2, ["so_medir", null, undefined]],
    ["aviso não lido", async () => Promise.reject(new Error("fora")), 3, undefined, ["sem_resposta", null, undefined]],
  ] as const) {
    const d = dubles({ lerSite });
    void jornadaChatConcluiu({ tenantId: LOJA, jornada: { g: G, s: S, ...(c ? { c } : {}) }, whatsapp: ZAP, email: null, pode: { versao, em } }, d.deps);
    await d.rodar();
    const [p] = d.pacotes();
    assert.deepEqual([p.consent, p.consent_version, p.consent_at], espera, nome);
    assert.equal(d.ligacoes().length, 1, nome);
  }
});

test("chat concluído: sem chave nenhuma não grava; visita de outro visitante não identifica", async () => {
  const semChave = dubles();
  jornadaChatConcluiu({ tenantId: LOJA, jornada: { g: G, s: S }, whatsapp: "123", email: null }, semChave.deps);
  await semChave.rodar();
  assert.deepEqual(semChave.de("gravarPacote"), []);

  const alheia = dubles({ gravarPacote: async () => ({ visitaId: null, visitanteId: null, pessoaId: null }) });
  jornadaChatConcluiu({ tenantId: LOJA, jornada: { g: G, s: S }, whatsapp: ZAP, email: null }, alheia.deps);
  await alheia.rodar();
  assert.deepEqual(alheia.de("identificar"), []);
});

// --- Cadastro do site ---------------------------------------------------------------------------

test("cadastro do site com visita: grava a visita e liga pelo telefone", async () => {
  const d = dubles();
  jornadaCadastroDoSite({ tenantId: LOJA, visita: { g: G, s: S }, fbp: "fb.1.1.2", whatsapp: ZAP }, d.deps);
  await d.rodar();
  assert.equal(d.pacotes()[0].surface, "site");
  assert.deepEqual(d.ligacoes(), [
    { visitante: G, visita: S, chaves: [{ tipo: "telefone", valor: "6299998888" }], via: "cadastro", leadId: null, quando: AGORA },
  ]);
  assert.deepEqual(d.de("visitantePeloFbp"), []);
});

test("cadastro do site com visita que é de outro: para, sem cair no fbp", async () => {
  const d = dubles({ gravarPacote: async () => ({ visitaId: null, visitanteId: null, pessoaId: null }) });
  jornadaCadastroDoSite({ tenantId: LOJA, visita: { g: G, s: S }, fbp: "fb.1.1.2", whatsapp: ZAP }, d.deps);
  await d.rodar();
  assert.deepEqual([...d.de("identificar"), ...d.de("visitantePeloFbp")], []);
});

/** O `_fbp` só acha visitante na loja `OUTRA`. */
function soNaOutraLoja(): ReturnType<typeof dubles> {
  const achado: VisitanteAchado = { visitanteId: "g-1", visitante: G2, visitaId: "v-1", visita: S2, pessoaId: null };
  const d = dubles({
    visitantePeloFbp: async (tenantId, fbp, em) => {
      d.chamadas.push(["visitantePeloFbp", tenantId, fbp, em]);
      return tenantId === OUTRA ? achado : null;
    },
  });
  return d;
}

test("cadastro do site: junta com o que o formulário já gravou, com ou sem visita, e a falha dele não impede a ligação", async () => {
  for (const visita of [{ g: G, s: S }, null]) {
    const d = dubles();
    jornadaCadastroDoSite({ tenantId: LOJA, visita, fbp: null, whatsapp: ZAP }, d.deps);
    await d.rodar();
    assert.deepEqual(d.de("juntar").map((c) => c.slice(0, 3)), [["juntar", LOJA, ZAP]]);
  }
  const d = dubles({ juntarCadastroRepetido: async () => { throw new Error("site_captures: 57014"); } });
  jornadaCadastroDoSite({ tenantId: LOJA, visita: { g: G, s: S }, fbp: null, whatsapp: ZAP }, d.deps);
  await d.rodar();
  assert.equal(d.ligacoes().length, 1);
});

test("cadastro do site: quem disse só medir, no pedido ou antes, vai dito para a junção; sem saber, vale a recusa", async () => {
  const achado = { visitanteId: "v", visitante: G2, visitaId: "x", visita: S2, pessoaId: null };
  const caso = async (c: { visita: { g: string; s: string; c?: 2 } | null; fbp: string | null }, troca: Partial<DepsDosContatos> = {}) => {
    const d = dubles(troca);
    jornadaCadastroDoSite({ tenantId: LOJA, whatsapp: ZAP, ...c }, d.deps);
    await d.rodar();
    return { tirarCliques: await (d.de("juntar")[0][3] as () => Promise<boolean>)(), d };
  };
  const recusou: Partial<DepsDosContatos> = { respostaDoVisitante: async (_t, g) => (g === G || g === G2 ? "so_medir" : "pode") };
  const cai = async () => { throw new Error("journey_visits: 57014"); };
  assert.equal((await caso({ visita: { g: G, s: S, c: 2 }, fbp: null })).tirarCliques, true);
  assert.equal((await caso({ visita: { g: G, s: S }, fbp: null })).tirarCliques, false);
  assert.equal((await caso({ visita: { g: G, s: S }, fbp: null }, recusou)).tirarCliques, true);
  assert.equal((await caso({ visita: null, fbp: "fb.1.1.2" }, { ...recusou, visitantePeloFbp: async () => achado })).tirarCliques, true);
  assert.equal((await caso({ visita: null, fbp: "fb.1.1.2" })).tirarCliques, false);
  assert.equal((await caso({ visita: null, fbp: null }, recusou)).tirarCliques, false);
  assert.equal((await caso({ visita: null, fbp: "fb.1.1.2" }, { visitantePeloFbp: cai })).tirarCliques, true);
  assert.equal((await caso({ visita: { g: G, s: S }, fbp: null }, { respostaDoVisitante: cai })).tirarCliques, true);
  // Com o aviso ligado, só o "pode" guardado deixa o clique.
  const comAviso: Partial<DepsDosContatos> = { lerSite: async () => ({ aviso: { modo: "aviso" } }) as Awaited<ReturnType<DepsDosContatos["lerSite"]>> };
  assert.equal((await caso({ visita: { g: G, s: S }, fbp: null }, comAviso)).tirarCliques, true);
  assert.equal((await caso({ visita: null, fbp: null }, comAviso)).tirarCliques, true);
  assert.equal((await caso({ visita: { g: G, s: S }, fbp: null }, { ...comAviso, respostaDoVisitante: async () => "pode" })).tirarCliques, false);
  assert.equal((await caso({ visita: { g: G, s: S, c: 2 }, fbp: null }, { ...comAviso, respostaDoVisitante: async () => "pode" })).tirarCliques, true);
  assert.equal((await caso({ visita: { g: G, s: S }, fbp: null }, { lerSite: cai })).tirarCliques, true);
  // A ligação que falha não impede a junção.
  assert.equal((await caso({ visita: { g: G, s: S }, fbp: null }, { gravarPacote: cai })).d.de("juntar").length, 1);
});

test("cadastro do site sem visita: o fbp é procurado só na loja da porta", async () => {
  const d = soNaOutraLoja();
  jornadaCadastroDoSite({ tenantId: LOJA, visita: null, fbp: "fb.1.1.2", whatsapp: ZAP }, d.deps);
  await d.rodar();
  assert.deepEqual(d.de("visitantePeloFbp"), [["visitantePeloFbp", LOJA, "fb.1.1.2", AGORA]]);
  assert.deepEqual([...d.de("identificar"), ...d.de("gravarPacote")], [], "visitante de outra loja não é ligado");

  const dela = soNaOutraLoja();
  jornadaCadastroDoSite({ tenantId: OUTRA, visita: null, fbp: "fb.1.1.2", whatsapp: ZAP }, dela.deps);
  await dela.rodar();
  const [ligacao] = dela.ligacoes();
  assert.deepEqual([ligacao.visitante, ligacao.visita, ligacao.via], [G2, S2, "cadastro"]);
});

test("cadastro do site sem visita e sem fbp: ninguém é ligado", async () => {
  const d = dubles();
  jornadaCadastroDoSite({ tenantId: LOJA, visita: null, fbp: null, whatsapp: ZAP }, d.deps);
  await d.rodar();
  assert.deepEqual(d.chamadas.map((c) => c[0]), ["ligada", "juntar"]);
});

// --- Formulário da página do Girumo -------------------------------------------------------------

const doisCookies = [
  `_gj=${G2}`,
  `_gj_${marcaDaLoja(OUTRA)}=${G2}`,
  `_gjv_${marcaDaLoja(OUTRA)}=${S2}.${marcaDaLoja(OUTRA)}`,
  `_gj_${marcaDaLoja(LOJA)}=${G}`,
  `_gjv_${marcaDaLoja(LOJA)}=${S}.${marcaDaLoja(LOJA)}`,
].join("; ");

async function daPagina(tenantId: string, cookie: string | null, host: string | null, troca: Partial<DepsDosContatos> = {}) {
  const d = dubles(troca);
  jornadaCadastroDaPagina({ tenantId, cookie, host, whatsapp: ZAP }, d.deps);
  await d.rodar();
  return d;
}

test("formulário no host do Girumo: cada loja lê o cookie dela", async () => {
  for (const [loja, g, s] of [
    [LOJA, G, S],
    [OUTRA, G2, S2],
  ]) {
    const d = await daPagina(loja, doisCookies, "app.girumo.com.br:443");
    assert.equal(d.pacotes()[0].surface, "pagina");
    assert.deepEqual(d.ligacoes(), [
      { visitante: g, visita: s, chaves: [{ tipo: "telefone", valor: "6299998888" }], via: "formulario", leadId: null, quando: AGORA },
    ]);
  }
});

test("formulário: no host do Girumo o cookie sem sufixo nunca é lido; no domínio da loja, vale", async () => {
  const soSemSufixo = `_gj=${G}; _gjv=${S}.abc`;
  for (const host of ["girumo.com.br", "app.girumo.com.br", "localhost:3000", "x.vercel.app"]) {
    const d = await daPagina(LOJA, soSemSufixo, host);
    assert.deepEqual(d.chamadas.map((c) => c[0]), ["ligada"], host);
  }
  const d = await daPagina(LOJA, soSemSufixo, "Links.loja.com.br:443");
  assert.deepEqual([d.ligacoes()[0].visitante, d.ligacoes()[0].visita], [G, S]);
});

test("formulário: visita vencida liga só o visitante, sem gravar pacote; sem visitante, nada", async () => {
  const so = await daPagina(LOJA, `_gj_${marcaDaLoja(LOJA)}=${G}`, "app.girumo.com.br");
  assert.deepEqual(so.pacotes(), []);
  assert.deepEqual([so.ligacoes()[0].visitante, so.ligacoes()[0].visita], [G, null]);

  for (const cookie of [null, "", `_gj_${marcaDaLoja(LOJA)}=torto`, `_gjv_${marcaDaLoja(LOJA)}=${S}.x`]) {
    const d = await daPagina(LOJA, cookie, "app.girumo.com.br");
    assert.deepEqual(d.chamadas.map((c) => c[0]), ["ligada"], String(cookie));
  }
});

test("formulário: no domínio de outra loja os cookies sem marca não são lidos; com a marca, seguem valendo", async () => {
  const soSemSufixo = `_gj=${G}; _gjv=${S}.abc`;
  const alheio = await daPagina(OUTRA, soSemSufixo, "links.loja.com.br");
  assert.deepEqual(alheio.de("hostDaLoja"), [["hostDaLoja", "links.loja.com.br", OUTRA]]);
  assert.deepEqual([...alheio.de("gravarPacote"), ...alheio.de("identificar")], []);

  const marcado = await daPagina(LOJA, `_gj_${marcaDaLoja(LOJA)}=${G}`, "app.girumo.com.br");
  assert.deepEqual(marcado.de("hostDaLoja"), [], "no host do Girumo o dono do domínio nem é perguntado");
  assert.equal(marcado.ligacoes().length, 1);
});
