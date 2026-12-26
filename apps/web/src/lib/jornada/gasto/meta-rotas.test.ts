import assert from "node:assert/strict";
import { beforeEach, test, type TestContext } from "node:test";

import { ZernioError } from "@/lib/ig/transport/types";

import { emitirEstadoDaMeta, lerEstadoDaMeta } from "./meta-estado";
import { conectar, desconectar, estado, liberarMeta, mudar, volta, type DepsDasRotas } from "./meta-rotas";

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const OUTRA = "aaaaaaaa-0000-4000-8000-000000000002";
const PESSOA = "bbbbbbbb-0000-4000-8000-000000000001";
const SEGREDO = "segredo-do-estado-de-teste";
const CTX = { tenantId: LOJA, autor: PESSOA };
const APP = "https://app.girumo.test";

function mundo(o: { liberada?: boolean; jornada?: boolean; conexao?: { perfil: string; status: "ativa" | "reautorizar" | "pendente"; escreve?: boolean } | null; sessao?: Response | { tenantId: string; autor: string }; chave?: boolean; zernio?: Error; conexoes?: { id: string; sadia: boolean }[]; jaConectada?: boolean; contasCaem?: boolean; falta?: "m" | null | Error; semListas?: "g" | null | Error; listaNaMeta?: boolean } = {}) {
  const w = { tentativas: 0, pendentes: [] as unknown[], contextos: [] as (string | null)[], salvas: [] as unknown[], apagadas: 0, desconectadas: [] as string[], urls: [] as unknown[][], mudancas: [] as unknown[][], escrita: [] as unknown[][], contas: [] as unknown[][], planos: 0, consultas: 0 };
  const jogar = () => { if (o.zernio) throw o.zernio; };
  const deps: DepsDasRotas = {
    foraDoPlano: async (t) => {
      assert.ok(t === LOJA || t === OUTRA);
      w.planos++;
      if (o.falta instanceof Error) throw o.falta;
      return o.falta ?? null;
    },
    temListaNaMeta: async (t) => (assert.equal(t, LOJA), o.listaNaMeta ?? false),
    semListas: async (t) => {
      assert.equal(t, LOJA);
      if (o.semListas instanceof Error) throw o.semListas;
      return o.semListas ?? null;
    },
    limite: async (rota, loja, max) => (assert.deepEqual([rota, loja, max], ["meta-conectar", LOJA, 5]), w.tentativas++ >= 5 ? Response.json({}, { status: 429 }) : null),
    liberada: async (t) => (assert.equal(t, LOJA), o.liberada ?? true) && (o.jornada ?? true),
    conexao: async () => (o.conexao ? { escreve: false, contaDosPublicos: null, ...o.conexao } : null),
    salvarConexao: async (t, p) => void w.salvas.push([t, p]),
    salvarPendente: async (t, p) => void w.pendentes.push([t, p, w.urls.length]),
    contexto: async (req) => {
      const loja = req.headers.get("x-tenant-id");
      w.contextos.push(loja);
      return o.sessao ?? { tenantId: loja ?? LOJA, autor: PESSOA };
    },
    apagarConexao: async () => void w.apagadas++,
    cliente: () => (o.chave === false ? null : {
      perfil: async (t) => (jogar(), `perfil-${t}`),
      urlDeConexao: async (...a) => (jogar(), w.urls.push(a), o.jaConectada ? { jaConectada: true as const } : { authUrl: "https://exemplo.test/oauth" }),
      conexoes: async () => (jogar(), o.conexoes ?? [{ id: "segredo-conexao", sadia: true }]),
      desconectar: async (p) => (jogar(), void w.desconectadas.push(p)),
    }),
    publicos: () => ({
      urlDeConexao: async (...a) => (w.escrita.push(["url", ...a]), o.jaConectada ? { jaConectada: true as const } : { authUrl: "https://exemplo.test/escrita" }),
      contas: async (c) => { if (o.contasCaem) throw new ZernioError(500, "x", "y", null, "z"); w.escrita.push(["contas", c]); return [{ id: "act_1", nome: "Conta", moeda: "BRL", fuso: null }]; },
    }),
    marcarEscrita: async (...a) => void w.escrita.push(["marcou", ...a]),
    salvarConta: async (...a) => void w.contas.push(a),
    contas: async (t) => {
      w.consultas++;
      assert.equal(t, LOJA);
      const base = { moeda: "BRL", fuso: "America/Sao_Paulo", status: "ativa" as const, ultimaLeitura: null, erro: null, incluida: true, somaNoTotal: true, aviso: null, impostoPct: null };
      return [{ ...base, plataforma: "meta" as const, id: "act_1", nome: "Conta" }, { ...base, plataforma: "google" as const, id: "123", nome: "Google" }];
    },
    campanhas: async () => (w.consultas++,  [{ nome: "Campanha", sete: 1, trinta: 2 }]),
    trocados: async () => (w.consultas++, []),
    mudarConta: async (...a) => (w.mudancas.push(a), a[1] === "act_1"),
    segredo: () => SEGREDO,
    urlDoApp: () => APP,
    agora: () => Date.parse("2026-12-24T12:00:00Z"),
  };
  return { w, deps };
}

const corpo = (r: Response) => r.json() as Promise<Record<string, unknown>>;
const pedirVolta = (query: string) => new Request(`${APP}/api/anuncios/meta/volta?${query}`);
const destino = (r: Response) => [r.status, r.headers.get("location")?.replace(`${APP}/painel/resultados/anuncios`, "")];
const AGORA = Date.parse("2026-12-24T12:00:00Z");

beforeEach((t) => void (t as TestContext).mock.method(console, "error", () => {}));

test("estado assinado: outra chave, adulterado ou vencido não vale", () => {
  const s = emitirEstadoDaMeta(LOJA, PESSOA, SEGREDO, AGORA);
  assert.deepEqual(lerEstadoDaMeta(s, SEGREDO, AGORA)?.tenantId, LOJA);
  assert.equal(lerEstadoDaMeta(s, "outra", AGORA), null);
  assert.equal(lerEstadoDaMeta(`x${s}`, SEGREDO, AGORA), null);
  assert.equal(lerEstadoDaMeta(s, SEGREDO, AGORA + 31 * 60_000), null);
});

test("loja não liberada: GET diz só isso e conectar recusa com 403", async () => {
  const { w, deps } = mundo({ liberada: false });
  assert.deepEqual(await corpo(await estado(CTX, deps)), { liberada: false, conectada: false });
  assert.equal((await conectar(CTX, deps)).status, 403);
  assert.deepEqual(w.urls, []);
});

test("estado conectado: só contas da Meta, e nenhum id de conexão ou de perfil", async () => {
  const { deps } = mundo({ conexao: { perfil: "perfil-secreto", status: "ativa" } });
  const r = await estado(CTX, deps);
  const texto = await r.text();
  const j = JSON.parse(texto);
  assert.deepEqual([j.liberada, j.conectada, j.reautorizar, j.impostoSugerido], [true, true, false, 13.83]);
  assert.deepEqual(j.contas.map((c: { id: string }) => c.id), ["act_1"]);
  assert.doesNotMatch(texto, /perfil-secreto|segredo-conexao/);
  assert.equal(r.headers.get("cache-control"), "no-store");
});

test("conectar: devolve a URL, com o state da loja e da pessoa; caída pede force", async () => {
  const { w, deps } = mundo();
  assert.deepEqual(await corpo(await conectar(CTX, deps)), { authUrl: "https://exemplo.test/oauth" });
  const [perfil, retorno, forcar] = w.urls[0] as [string, string, boolean];
  assert.equal(perfil, `perfil-${LOJA}`);
  const u = new URL(retorno);
  assert.equal(`${u.origin}${u.pathname}`, `${APP}/api/anuncios/meta/volta`);
  assert.deepEqual(lerEstadoDaMeta(u.searchParams.get("state"), SEGREDO, AGORA), { tenantId: LOJA, userId: PESSOA, exp: AGORA + 30 * 60_000 });
  assert.equal(forcar, false);
  const caida = mundo({ conexao: { perfil: "p", status: "reautorizar" } });
  await conectar(CTX, caida.deps);
  assert.equal(caida.w.urls[0][2], true);
});

test("conectar: já conectada salva a linha; sem chave 503; Zernio fora 502 sem a mensagem dela", async () => {
  const ja = mundo({ jaConectada: true });
  assert.deepEqual(await corpo(await conectar(CTX, ja.deps)), { conectada: true });
  assert.deepEqual(ja.w.salvas, [[LOJA, `perfil-${LOJA}`]]);
  assert.equal((await conectar(CTX, mundo({ chave: false }).deps)).status, 503);
  const fora = await conectar(CTX, mundo({ zernio: new ZernioError(500, "x", "y", null, "mensagem-do-provedor") }).deps);
  assert.equal(fora.status, 502);
  assert.doesNotMatch(await fora.text(), /mensagem-do-provedor/);
});

test("state assinado inválido ou de outra pessoa não conecta nada", async () => {
  for (const s of [emitirEstadoDaMeta(LOJA, "outra-pessoa", SEGREDO, AGORA), "lixo", ""]) {
    const { w, deps } = mundo();
    assert.deepEqual(destino(await volta(pedirVolta(`state=${s}&accountId=forjado`), deps)), [303, "?meta=erro_estado"]);
    assert.deepEqual(w.salvas, []);
  }
});

test("volta: a loja é a do state, com a sessão conferida NELA (quem tem duas lojas)", async () => {
  const s = `state=${emitirEstadoDaMeta(OUTRA, PESSOA, SEGREDO, AGORA)}`;
  const { w, deps } = mundo();
  deps.liberada = async (t) => (assert.equal(t, OUTRA), true);
  assert.deepEqual(destino(await volta(pedirVolta(s), deps)), [303, "?meta=conectado"]);
  assert.deepEqual([w.contextos, w.salvas], [[OUTRA], [[OUTRA, `perfil-${OUTRA}`]]]);
  // Sem vaga ou sem `ads:manage` na loja do state: o portão recusa e nada é salvo.
  const fora = mundo({ sessao: new Response("x", { status: 403 }) });
  assert.deepEqual(destino(await volta(pedirVolta(s), fora.deps)), [303, "?meta=erro_sessao"]);
  const semSessao = await volta(pedirVolta(s), mundo({ sessao: new Response("x", { status: 401 }) }).deps);
  assert.deepEqual([semSessao.status, semSessao.headers.get("location")], [303, `${APP}/login`]);
  assert.deepEqual(fora.w.salvas, []);
});

test("volta: conecta pelo que a Zernio lista no perfil da loja; cancelado, sem conta e Zernio fora não salvam", async () => {
  const s = `state=${emitirEstadoDaMeta(LOJA, PESSOA, SEGREDO, AGORA)}`;
  const ok = mundo();
  assert.deepEqual(destino(await volta(pedirVolta(s), ok.deps)), [303, "?meta=conectado"]);
  assert.deepEqual(ok.w.salvas, [[LOJA, `perfil-${LOJA}`]]);
  for (const [m, q, fim] of [
    [mundo(), `${s}&error=oauth_denied`, "erro_cancelado"],
    [mundo({ conexoes: [] }), s, "erro_conta"],
    [mundo({ zernio: new ZernioError(500, "x", "y", null, "z") }), s, "erro_zernio"],
  ] as const) {
    assert.deepEqual(destino(await volta(pedirVolta(q), m.deps)), [303, `?meta=${fim}`]);
    assert.deepEqual(m.w.salvas, []);
  }
});

test("volta com a liberação retirada no meio: apaga na Zernio o que acabou de ser criado", async () => {
  const s = `state=${emitirEstadoDaMeta(LOJA, PESSOA, SEGREDO, AGORA)}`;
  const m = mundo({ liberada: false, conexao: { perfil: "perfil1", status: "pendente" } });
  assert.deepEqual(destino(await volta(pedirVolta(s), m.deps)), [303, "?meta=erro_liberacao"]);
  assert.deepEqual([m.w.desconectadas, m.w.apagadas, m.w.salvas], [["perfil1"], 1, []]);
});

test("conectar grava a loja como pendente ANTES de devolver o endereço; pendente não é conectada", async () => {
  const { w, deps } = mundo();
  await conectar(CTX, deps);
  assert.deepEqual(w.pendentes, [[LOJA, `perfil-${LOJA}`, 0]]);
  const tela = await corpo(await estado(CTX, mundo({ conexao: { perfil: "p", status: "pendente" } }).deps));
  assert.equal(tela.conectada, false);
  const fora = mundo({ liberada: false, conexao: { perfil: "p", status: "pendente" } });
  assert.deepEqual(await corpo(await estado(CTX, fora.deps)), { liberada: false, conectada: false });
});

test("mudar: só a conta desta loja, e corpo estranho é recusado", async () => {
  const pedir = (b: unknown) => new Request(APP, { method: "PATCH", body: JSON.stringify(b) });
  const { w, deps } = mundo();
  assert.equal((await mudar(CTX, pedir({ contaId: "act_1", impostoPct: 13.83 }), deps)).status, 200);
  assert.equal((await mudar(CTX, pedir({ contaId: "act_1", incluida: false, impostoPct: null }), deps)).status, 200);
  assert.deepEqual(w.mudancas, [[LOJA, "act_1", { tax_pct: 13.83 }], [LOJA, "act_1", { included: false, tax_pct: null }]]);
  assert.equal((await mudar(CTX, pedir({ contaId: "act_9", incluida: true }), deps)).status, 404);
  for (const ruim of [{ contaId: "act_1" }, { contaId: "act_1", impostoPct: 101 }, { contaId: "act_1", impostoPct: 13.839 }, { contaId: "act_1", incluida: true, tenantId: OUTRA }, null]) {
    assert.equal((await mudar(CTX, pedir(ruim), deps)).status, 400, JSON.stringify(ruim));
  }
});

test("desconectar: apaga na Zernio e depois a linha, mesmo sem liberação; se a Zernio falhar, a linha fica", async () => {
  const ok = mundo({ liberada: false, conexao: { perfil: "perfil1", status: "ativa" } });
  assert.equal((await desconectar(CTX, ok.deps)).status, 200);
  assert.deepEqual([ok.w.desconectadas, ok.w.apagadas], [["perfil1"], 1]);
  const fora = mundo({ conexao: { perfil: "perfil1", status: "ativa" }, zernio: new ZernioError(500, "x", "y", null, "z") });
  assert.equal((await desconectar(CTX, fora.deps)).status, 502);
  assert.equal(fora.w.apagadas, 0);
  assert.equal((await desconectar(CTX, mundo().deps)).status, 200);
});

test("admin tira a liberação: desliga e desconecta (cada conexão custa); ligar não mexe na conexão", async () => {
  const w = mundo({ conexao: { perfil: "perfil1", status: "ativa" } });
  const marcas: unknown[] = [];
  const liga = async (t: string, v: boolean) => void marcas.push([t, v]);
  assert.deepEqual(await liberarMeta(LOJA, true, w.deps, liga), { enabled: true, desconectou: true });
  assert.deepEqual(w.w.desconectadas, []);
  assert.deepEqual(await liberarMeta(LOJA, false, w.deps, liga), { enabled: false, desconectou: true });
  assert.deepEqual([w.w.desconectadas, w.w.apagadas, marcas], [["perfil1"], 1, [[LOJA, true], [LOJA, false]]]);
  const fora = mundo({ conexao: { perfil: "p", status: "ativa" }, zernio: new ZernioError(500, "x", "y", null, "z") });
  assert.deepEqual(await liberarMeta(LOJA, false, fora.deps, liga), { enabled: false, desconectou: false });
});

test("conectar tem teto por loja: a sexta no minuto é 429 e não chama a Zernio", async () => {
  const { w, deps } = mundo();
  for (let i = 0; i < 5; i++) assert.equal((await conectar(CTX, deps)).status, 200);
  assert.equal((await conectar(CTX, deps)).status, 429);
  assert.equal(w.urls.length, 5);
});

test("conectar para públicos: pede a escrita pelo outro cliente, e a volta marca, lê as contas e vai para a tela dos públicos", async () => {
  const { w, deps } = mundo({ conexao: { perfil: "p", status: "ativa" } });
  assert.deepEqual(await corpo(await conectar(CTX, deps, true)), { authUrl: "https://exemplo.test/escrita" });
  assert.deepEqual([w.urls, w.escrita[0][1]], [[], `perfil-${LOJA}`]);
  const state = new URL(String(w.escrita[0][2])).searchParams.get("state");
  assert.equal(lerEstadoDaMeta(state, SEGREDO, AGORA)?.publicos, true);
  const r = await volta(pedirVolta(`state=${state}`), deps);
  assert.equal(r.headers.get("location"), `${APP}/painel/resultados/publicos?meta=conectado#publicos-meta`);
  assert.deepEqual(w.escrita.slice(1), [["marcou", LOJA, true], ["contas", "segredo-conexao"]]);
  assert.deepEqual(w.contas, [[LOJA, "meta", { id: "act_1", nome: "Conta", moeda: "BRL", fuso: null }]]);
  // Cancelou lá: nada muda, e volta para a mesma tela.
  const nao = mundo();
  const cancelada = await volta(pedirVolta(`state=${state}&error=oauth_denied`), nao.deps);
  assert.equal(cancelada.headers.get("location"), `${APP}/painel/resultados/publicos?meta=erro_cancelado#publicos-meta`);
  assert.deepEqual([nao.w.escrita, nao.w.salvas], [[], []]);
  // As contas não vieram: a leitura do gasto as traz depois.
  const semContas = mundo({ contasCaem: true });
  assert.match(String((await volta(pedirVolta(`state=${state}`), semContas.deps)).headers.get("location")), /meta=conectado/);
});

test("conectar para o gasto, e a volta dele, nunca marcam escrita", async () => {
  const { w, deps } = mundo();
  await conectar(CTX, deps);
  await volta(pedirVolta(`state=${emitirEstadoDaMeta(LOJA, PESSOA, SEGREDO, AGORA)}`), deps);
  assert.deepEqual([w.escrita, w.contas], [[], []]);
});

test("reconectar pela tela de Anúncios quem já tinha escrita: pede escrita de novo, e volta para Anúncios", async () => {
  const { w, deps } = mundo({ conexao: { perfil: "p", status: "reautorizar", escreve: true } });
  assert.deepEqual(await corpo(await conectar(CTX, deps)), { authUrl: "https://exemplo.test/escrita" });
  assert.deepEqual(w.urls, []);
  const state = new URL(String(w.escrita[0][2])).searchParams.get("state");
  assert.deepEqual(destino(await volta(pedirVolta(`state=${state}`), deps)), [303, "?meta=conectado"]);
});

const RECUSA = { code: "fora_do_plano", size: "m", error: "Anúncios vem no plano M." };
const ATIVA = { perfil: "p", status: "ativa" as const };

test("plano: conectar sem conexão de verdade é 403, e nada é criado na Zernio", async () => {
  for (const conexao of [null, { perfil: "p", status: "pendente" as const }]) {
    for (const publicos of [false, true]) {
      const { w, deps } = mundo({ falta: "m", conexao });
      deps.cliente = () => assert.fail("não era para falar com a Zernio");
      const r = await conectar(CTX, deps, publicos);
      assert.deepEqual([r.status, await corpo(r)], [403, RECUSA]);
      assert.deepEqual([w.pendentes, w.urls, w.escrita, w.tentativas], [[], [], [], 0]);
    }
  }
});

test("plano: conexão que já existe reconecta sempre, e a volta dela conecta", async () => {
  for (const status of ["ativa", "reautorizar"] as const) {
    const { w, deps } = mundo({ falta: "m", conexao: { perfil: "p", status } });
    assert.equal((await conectar(CTX, deps)).status, 200);
    assert.equal(w.urls.length, 1);
    const s = `state=${emitirEstadoDaMeta(LOJA, PESSOA, SEGREDO, AGORA)}`;
    assert.deepEqual(destino(await volta(pedirVolta(s), deps)), [303, "?meta=conectado"]);
    assert.deepEqual(w.desconectadas, []);
  }
});

test("plano: a volta de uma conexão nova apaga na Zernio o que foi criado", async () => {
  const s = `state=${emitirEstadoDaMeta(LOJA, PESSOA, SEGREDO, AGORA)}`;
  const m = mundo({ falta: "m", conexao: { perfil: "perfil1", status: "pendente" } });
  assert.deepEqual(destino(await volta(pedirVolta(s), m.deps)), [303, "?meta=erro_liberacao"]);
  assert.deepEqual([m.w.desconectadas, m.w.apagadas, m.w.salvas], [["perfil1"], 1, []]);
  const semLinha = mundo({ falta: "m" });
  assert.deepEqual(destino(await volta(pedirVolta(s), semLinha.deps)), [303, "?meta=erro_liberacao"]);
  assert.deepEqual(semLinha.w.salvas, []);
});

test("plano: mudar conta é 403 e nada muda; desconectar sempre pode, sem consultar o plano", async () => {
  const { w, deps } = mundo({ falta: "m", conexao: ATIVA });
  const r = await mudar(CTX, new Request(APP, { method: "PATCH", body: JSON.stringify({ contaId: "act_1", incluida: false }) }), deps);
  assert.deepEqual([r.status, await corpo(r)], [403, RECUSA]);
  assert.deepEqual(w.mudancas, []);
  w.planos = 0;
  assert.equal((await desconectar(CTX, deps)).status, 200);
  assert.deepEqual([w.desconectadas, w.apagadas, w.planos], [["p"], 1, 0]);
});

test("plano: GET sem conexão de verdade é 403; com conexão, mostra só o estado dela, sem ler contas nem gasto", async () => {
  for (const conexao of [null, { perfil: "p", status: "pendente" as const }]) {
    const r = await estado(CTX, mundo({ falta: "m", conexao }).deps);
    assert.deepEqual([r.status, await corpo(r)], [403, RECUSA]);
  }
  for (const [status, liberada] of [["ativa", true], ["reautorizar", false]] as const) {
    const { w, deps } = mundo({ falta: "m", liberada, conexao: { perfil: "perfil-secreto", status } });
    const r = await estado(CTX, deps);
    assert.deepEqual([r.status, await corpo(r)], [200, {
      liberada, conectada: true, reautorizar: status === "reautorizar", contas: [], impostoSugerido: 13.83, campanhas: [], trocados: [], foraDoPlano: "m",
    }]);
    assert.equal(w.consultas, 0);
  }
  const dentro = await corpo(await estado(CTX, mundo({ conexao: ATIVA }).deps));
  assert.equal("foraDoPlano" in dentro, false);
});

test("plano ilegível: o 500 de sempre, e nada é criado, mudado nem desconectado", async () => {
  const s = `state=${emitirEstadoDaMeta(LOJA, PESSOA, SEGREDO, AGORA)}`;
  const { w, deps } = mundo({ falta: new Error("tenant_settings: XX000"), conexao: ATIVA });
  const patch = new Request(APP, { method: "PATCH", body: JSON.stringify({ contaId: "act_1", incluida: false }) });
  for (const r of [await estado(CTX, deps), await conectar(CTX, deps), await mudar(CTX, patch, deps)]) {
    assert.deepEqual([r.status, await corpo(r)], [500, { error: "Não deu certo. Tente de novo." }]);
  }
  assert.deepEqual(destino(await volta(pedirVolta(s), deps)), [303, "?meta=erro_zernio"]);
  assert.deepEqual([w.pendentes, w.urls, w.mudancas, w.salvas, w.desconectadas], [[], [], [], [], []]);
});

test("plano: conectar para públicos é 403 só para quem nunca mandou lista nem já escreve", async () => {
  const RECUSA_DAS_LISTAS = { code: "fora_do_plano", size: "g", error: "Lista de compradoras vem no plano G." };
  for (const conexao of [null, ATIVA, { perfil: "p", status: "reautorizar" as const, escreve: false }]) {
    const { w, deps } = mundo({ semListas: "g", conexao });
    deps.cliente = () => assert.fail("não era para falar com a Zernio");
    deps.publicos = () => assert.fail("não era para falar com a Zernio");
    const r = await conectar(CTX, deps, true);
    assert.deepEqual([r.status, await corpo(r)], [403, RECUSA_DAS_LISTAS]);
    assert.deepEqual([w.pendentes, w.tentativas], [[], 0]);
  }
  // Lista já na Meta: reconecta, para quem precisa sair poder sair.
  for (const conexao of [null, ATIVA, { perfil: "p", status: "reautorizar" as const, escreve: false }]) {
    const { deps } = mundo({ semListas: "g", listaNaMeta: true, conexao });
    assert.equal((await conectar(CTX, deps, true)).status, 200);
  }
  // Quem já escreve reconecta; só leitura (o gasto) nem pergunta pela lista.
  for (const status of ["ativa", "reautorizar"] as const) {
    const { deps } = mundo({ semListas: "g", conexao: { perfil: "p", status, escreve: true } });
    assert.equal((await conectar(CTX, deps, true)).status, 200, status);
  }
  const gasto = mundo({ semListas: new Error("não era para perguntar"), conexao: ATIVA });
  assert.equal((await conectar(CTX, gasto.deps)).status, 200);
  const caiu = mundo({ semListas: new Error("tenant_settings: XX000"), conexao: ATIVA });
  assert.equal((await conectar(CTX, caiu.deps, true)).status, 500);
  assert.deepEqual(caiu.w.pendentes, []);
});
