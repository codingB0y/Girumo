import assert from "node:assert/strict";
import { test } from "node:test";

import { abrir, selar } from "@/lib/security/secret-box";
import { hashDoEstado } from "@/lib/stores/bling-oauth-states";
import { contextoDoRefreshGoogle, type ConexaoGoogleAds } from "@/lib/stores/googleads-conexoes";

import { concluirRetorno, desconectar, estadoDaConexao, googleAdsLiberado, iniciarConexao, type DepsConexao } from "./conexao";
import { ErroOAuthGoogle, ESCOPOS_GOOGLE } from "./oauth";

const CHAVE = Buffer.alloc(32, 7);
const AGORA = new Date("2026-12-20T12:00:00Z");
const CLIENT_ID = "cliente-exemplo.apps.googleusercontent.com";
const FLOW = "11111111-1111-4111-8111-111111111111";

function idToken(claims: Record<string, unknown>): string {
  const b = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b({ alg: "RS256" })}.${b(claims)}.assinatura`;
}
const TOKENS = {
  accessToken: "access-aberto",
  refreshToken: "refresh-aberto",
  expiraEm: new Date("2026-12-20T13:00:00Z"),
  scope: ESCOPOS_GOOGLE,
  idToken: idToken({ iss: "https://accounts.google.com", aud: CLIENT_ID, email: "pessoa@exemplo.com.br" }),
};
const SEGREDOS = ["access-aberto", "refresh-aberto", "csecret", "code-secreto"];

type Espiao = {
  estados: Array<{ stateHash: string; tenantId: string; userId: string; flowId: string | null; expiraEm: Date }>;
  consumidos: string[];
  salvos: Array<{ tenantId: string; c: Record<string, unknown> }>;
  revogados: string[];
  apagados: string[];
  trocas: number;
  logs: string[];
};

function montar(sobre: Partial<DepsConexao> = {}): { deps: DepsConexao; e: Espiao } {
  const e: Espiao = { estados: [], consumidos: [], salvos: [], revogados: [], apagados: [], trocas: 0, logs: [] };
  const deps: DepsConexao = {
    credenciais: () => ({ clientId: CLIENT_ID, clientSecret: "csecret" }),
    chave: () => CHAVE,
    ligado: async () => true,
    limite: async () => false,
    chatDaLoja: async (tenantId, id) => tenantId === "loja-a" && id === FLOW,
    criarEstado: async (x) => void e.estados.push(x),
    consumirEstado: async (h) => {
      e.consumidos.push(h);
      const x = e.estados.find((s) => s.stateHash === h);
      return x ? { tenantId: x.tenantId, userId: x.userId, flowId: x.flowId } : null;
    },
    papel: async () => "owner",
    trocar: async () => (e.trocas++, TOKENS),
    revogar: async (t) => (e.revogados.push(t), true),
    salvar: async (tenantId, c) => void e.salvos.push({ tenantId, c: c as unknown as Record<string, unknown> }),
    ler: async () => null,
    apagar: async (t) => void e.apagados.push(t),
    outraLojaUsaOLogin: async () => false,
    jornada: async () => false,
    contasComListas: async () => [],
    agora: () => AGORA,
    ...sobre,
  };
  return { deps, e };
}

/** Roda e garante que nada de segredo foi para console (log, erro, aviso). */
async function semVazar<T>(e: Espiao, fn: () => Promise<T>): Promise<T> {
  const originais = [console.log, console.error, console.warn, console.info];
  const grava = (...a: unknown[]) => void e.logs.push(a.map(String).join(" "));
  console.log = console.error = console.warn = console.info = grava;
  try {
    return await fn();
  } finally {
    [console.log, console.error, console.warn, console.info] = originais;
  }
}
function semSegredoNosLogs(e: Espiao, extra: string[] = []) {
  const tudo = e.logs.join("\n");
  for (const s of [...SEGREDOS, ...extra]) assert.ok(!tudo.includes(s), `log vazou ${s}`);
}

async function comecar(deps: DepsConexao, flowId: string | null = FLOW) {
  const r = await iniciarConexao({ tenantId: "loja-a", userId: "usuario-1", flowId }, deps);
  const state = r.status === 200 ? new URL((r.corpo as { url: string }).url).searchParams.get("state")! : "";
  return { r, state };
}
const retorno = (q: string) => new URL(`https://app.girumo.com.br/api/integracoes/google-ads/retorno?${q}`);

test("começar: state só em hash no banco, inteiro no cookie e na URL; flowId guardado", async () => {
  const { deps, e } = montar();
  const { r, state } = await comecar(deps);
  assert.equal(r.status, 200);
  assert.deepEqual(e.estados, [
    { stateHash: hashDoEstado(state), tenantId: "loja-a", userId: "usuario-1", flowId: FLOW, expiraEm: new Date(AGORA.getTime() + 600_000) },
  ]);
  assert.ok(!JSON.stringify(e.estados).includes(state));
  assert.match(r.cookie!, new RegExp(`^googleads_oauth_state=${state}; Path=/api/integracoes/google-ads; HttpOnly; Secure; SameSite=Lax; Max-Age=600$`));
  assert.ok(!JSON.stringify(r.corpo).includes("csecret"));
});

test("começar sem chat (flowId nulo) também vale", async () => {
  const { deps, e } = montar();
  const { r } = await comecar(deps, null);
  assert.equal(r.status, 200);
  assert.equal(e.estados[0].flowId, null);
});

test("liberado com o chat ou com a Jornada; com nenhum dos dois, conectar dá 403", async () => {
  const lidas: string[] = [];
  const le = (valor: boolean) => async (t: string) => (lidas.push(t), valor);
  for (const [chat, jornada, esperado] of [[true, false, true], [false, true, true], [false, false, false]] as const) {
    const ligado = (t: string) => googleAdsLiberado(t, { chat: le(chat), jornada: le(jornada) });
    assert.equal(await ligado("loja-a"), esperado);
    const { r } = await comecar(montar({ ligado }).deps, null);
    assert.equal(r.status, esperado ? 200 : 403);
    if (!esperado) assert.equal((r.corpo as { code: string }).code, "chat_disabled");
  }
  assert.ok(lidas.every((t) => t === "loja-a"));
});

test("começar: chat desligado 403, sem env 503, limitado 429, chat de outra loja ou malformado 404", async () => {
  let m = montar({ ligado: async () => false });
  let r = await iniciarConexao({ tenantId: "loja-a", userId: "u", flowId: null }, m.deps);
  assert.equal(r.status, 403);
  assert.equal((r.corpo as { code: string }).code, "chat_disabled");
  assert.equal(m.e.estados.length, 0);

  for (const sobre of [{ credenciais: () => null }, { chave: () => null }]) {
    m = montar(sobre);
    r = await iniciarConexao({ tenantId: "loja-a", userId: "u", flowId: null }, m.deps);
    assert.deepEqual([r.status, r.corpo], [503, { error: "O Google Ads ainda não está disponível.", code: "indisponivel" }]);
    assert.equal(m.e.estados.length, 0);
  }

  m = montar({ limite: async () => true });
  r = await iniciarConexao({ tenantId: "loja-a", userId: "u", flowId: null }, m.deps);
  assert.deepEqual([r.status, r.cookie], [429, undefined]);

  // O chat existe, mas é de outra loja.
  m = montar();
  r = await iniciarConexao({ tenantId: "loja-b", userId: "u", flowId: FLOW }, m.deps);
  assert.equal(r.status, 404);
  assert.equal(m.e.estados.length, 0);
  assert.equal(r.cookie, undefined);

  for (const ruim of ["nao-e-uuid", "../painel", `${FLOW}/x`]) {
    r = await iniciarConexao({ tenantId: "loja-a", userId: "u", flowId: ruim }, m.deps);
    assert.equal(r.status, 404, ruim);
  }
});

test("retorno recusado na tela do Google: state + cookie conferem, consome e volta ao chat", async () => {
  const { deps, e } = montar();
  const { state } = await comecar(deps);
  assert.deepEqual(await concluirRetorno(retorno(`error=access_denied&state=${state}`), state, deps), { motivo: "recusado", flowId: FLOW });
  assert.deepEqual(e.consumidos, [hashDoEstado(state)]);
  assert.equal(e.trocas, 0);
});

test("recusado sem state conferindo, desconhecido ou com o banco fora: flowId nulo", async () => {
  const { deps, e } = montar();
  const { state } = await comecar(deps);
  for (const [q, cookie] of [["error=x", state], [`error=x&state=${state}`, null], [`error=x&state=${state}`, "outro"]] as const) {
    assert.deepEqual(await concluirRetorno(retorno(q), cookie, deps), { motivo: "recusado", flowId: null });
  }
  assert.equal(e.consumidos.length, 0);
  assert.deepEqual(await concluirRetorno(retorno("error=x&state=z"), "z", deps), { motivo: "recusado", flowId: null });
  const m = montar({
    consumirEstado: async () => {
      throw new Error("banco fora");
    },
  });
  const r = await semVazar(m.e, () => concluirRetorno(retorno("error=x&state=z"), "z", m.deps));
  assert.deepEqual(r, { motivo: "recusado", flowId: null });
});

test("sessão: sem state, sem cookie, cookie de outro state, state desconhecido ou expirado", async () => {
  const { deps, e } = montar();
  const { state } = await comecar(deps);
  assert.equal((await concluirRetorno(retorno("code=c"), state, deps)).motivo, "sessao");
  assert.equal((await concluirRetorno(retorno(`code=c&state=${state}`), null, deps)).motivo, "sessao");
  assert.equal((await concluirRetorno(retorno(`code=c&state=${state}`), "outro-state", deps)).motivo, "sessao");
  assert.equal(e.consumidos.length, 0);
  assert.equal(e.trocas, 0);

  // desconhecido / expirado: o banco não devolve a linha.
  assert.equal((await concluirRetorno(retorno("code=c&state=desconhecido"), "desconhecido", deps)).motivo, "sessao");
  const m = montar({ consumirEstado: async () => null });
  const { state: s } = await comecar(m.deps);
  assert.equal((await concluirRetorno(retorno(`code=c&state=${s}`), s, m.deps)).motivo, "sessao");
  assert.equal(m.e.trocas, 0);
});

test("state de uso único: o segundo retorno não troca o code", async () => {
  let usado = false;
  const { deps, e } = montar({
    consumirEstado: async () => (usado ? null : ((usado = true), { tenantId: "loja-a", userId: "usuario-1", flowId: FLOW })),
  });
  const { state } = await comecar(deps);
  assert.equal((await concluirRetorno(retorno(`code=c&state=${state}`), state, deps)).motivo, "conectado");
  assert.equal((await concluirRetorno(retorno(`code=c&state=${state}`), state, deps)).motivo, "sessao");
  assert.equal(e.trocas, 1);
  assert.equal(e.salvos.length, 1);
});

test("papel perdido entre o clique e o retorno: sessão, sem trocar nem salvar", async () => {
  for (const papel of ["operator", "viewer", null] as const) {
    const m = montar({ papel: async () => papel as never });
    const { state } = await comecar(m.deps);
    const r = await concluirRetorno(retorno(`code=c&state=${state}`), state, m.deps);
    assert.equal(r.motivo, "sessao", String(papel));
    assert.equal(r.flowId, FLOW);
    assert.equal(m.e.trocas, 0);
    assert.equal(m.e.salvos.length, 0);
  }
});

test("chat desligado entre o clique e o retorno: indisponível, sem trocar nem salvar", async () => {
  let ligado = true;
  const { deps, e } = montar({ ligado: async () => ligado });
  const { state } = await comecar(deps);
  ligado = false;
  const r = await concluirRetorno(retorno(`code=c&state=${state}`), state, deps);
  assert.deepEqual(r, { motivo: "indisponivel", flowId: FLOW });
  assert.equal(e.trocas, 0);
  assert.equal(e.salvos.length, 0);
});

test("sem env no retorno: indisponível", async () => {
  const { deps } = montar({ credenciais: () => null });
  assert.equal((await concluirRetorno(retorno("code=c&state=s"), "s", deps)).motivo, "indisponivel");
});

test("code ausente depois de um state válido é erro", async () => {
  const { deps, e } = montar();
  const { state } = await comecar(deps);
  assert.deepEqual(await concluirRetorno(retorno(`state=${state}`), state, deps), { motivo: "erro", flowId: FLOW });
  assert.equal(e.salvos.length, 0);
});

test("troca recusada: erro, sem salvar, sem segredo no log", async () => {
  const m = montar({
    trocar: async () => {
      throw new ErroOAuthGoogle("concessao_invalida", 400, "Google OAuth recusou: HTTP 400 (invalid_grant)");
    },
  });
  const { state } = await comecar(m.deps);
  const r = await semVazar(m.e, () => concluirRetorno(retorno(`code=code-secreto&state=${state}`), state, m.deps));
  assert.deepEqual(r, { motivo: "erro", flowId: FLOW });
  assert.equal(m.e.salvos.length, 0);
  semSegredoNosLogs(m.e, [state, "code-secreto"]);
});

test("erro inesperado na troca vira erro com o flowId, sem vazar", async () => {
  const m = montar({
    trocar: async () => {
      throw new Error("falhou code-secreto csecret");
    },
  });
  const { state } = await comecar(m.deps);
  const r = await semVazar(m.e, () => concluirRetorno(retorno(`code=code-secreto&state=${state}`), state, m.deps));
  assert.deepEqual(r, { motivo: "erro", flowId: FLOW });
  semSegredoNosLogs(m.e, [state]);
});

test("escopo desmarcado: revoga o token recebido, não salva e devolve faltou_permissao", async () => {
  for (const scope of ["openid email https://www.googleapis.com/auth/adwords", "openid email", null]) {
    const m = montar({ trocar: async () => ({ ...TOKENS, scope }) });
    const { state } = await comecar(m.deps);
    const r = await semVazar(m.e, () => concluirRetorno(retorno(`code=code-secreto&state=${state}`), state, m.deps));
    assert.deepEqual(r, { motivo: "faltou_permissao", flowId: FLOW });
    assert.deepEqual(m.e.revogados, ["refresh-aberto"]);
    assert.equal(m.e.salvos.length, 0);
    semSegredoNosLogs(m.e, [state]);
  }
});

test("escopo desmarcado e revogação lançando: ainda faltou_permissao", async () => {
  const m = montar({
    trocar: async () => ({ ...TOKENS, scope: "openid" }),
    revogar: async () => {
      throw new Error("rede refresh-aberto");
    },
  });
  const { state } = await comecar(m.deps);
  const r = await semVazar(m.e, () => concluirRetorno(retorno(`code=c&state=${state}`), state, m.deps));
  assert.equal(r.motivo, "faltou_permissao");
  semSegredoNosLogs(m.e);
});

test("escopo desmarcado sem refresh_token: revoga o access token", async () => {
  const m = montar({ trocar: async () => ({ ...TOKENS, scope: "openid", refreshToken: null }) });
  const { state } = await comecar(m.deps);
  assert.equal((await concluirRetorno(retorno(`code=c&state=${state}`), state, m.deps)).motivo, "faltou_permissao");
  assert.deepEqual(m.e.revogados, ["access-aberto"]);
});

test("sem refresh_token (escopos ok) é erro, e revoga o access token", async () => {
  const m = montar({ trocar: async () => ({ ...TOKENS, refreshToken: null }) });
  const { state } = await comecar(m.deps);
  assert.deepEqual(await concluirRetorno(retorno(`code=c&state=${state}`), state, m.deps), { motivo: "erro", flowId: FLOW });
  assert.equal(m.e.salvos.length, 0);
  assert.deepEqual(m.e.revogados, ["access-aberto"]);
});

test("conectado: salva com e-mail, refresh selado por loja e sem token aberto", async () => {
  const { deps, e } = montar();
  const { state } = await comecar(deps);
  const r = await semVazar(e, () => concluirRetorno(retorno(`code=code-secreto&state=${state}`), state, deps));
  assert.deepEqual(r, { motivo: "conectado", flowId: FLOW });
  const { tenantId, c } = e.salvos[0];
  assert.equal(tenantId, "loja-a");
  assert.deepEqual([c.email, c.conectadaPor], ["pessoa@exemplo.com.br", "usuario-1"]);
  assert.equal(abrir(String(c.refreshTokenEnc), contextoDoRefreshGoogle("loja-a"), CHAVE), "refresh-aberto");
  assert.throws(() => abrir(String(c.refreshTokenEnc), contextoDoRefreshGoogle("loja-b"), CHAVE));
  const json = JSON.stringify(c);
  assert.ok(!json.includes("access-aberto") && !json.includes("refresh-aberto"));
  assert.deepEqual(e.revogados, []);
  semSegredoNosLogs(e, [state]);
});

test("falha ao gravar: revoga o token recém-emitido, devolve erro e não vaza", async () => {
  const m = montar({
    salvar: async () => {
      throw new Error("banco caiu refresh-aberto");
    },
  });
  const { state } = await comecar(m.deps);
  const r = await semVazar(m.e, () => concluirRetorno(retorno(`code=c&state=${state}`), state, m.deps));
  assert.deepEqual(r, { motivo: "erro", flowId: FLOW });
  assert.deepEqual(m.e.revogados, ["refresh-aberto"]);
  semSegredoNosLogs(m.e, [state]);
});

test("id_token com aud errado: conecta sem e-mail (só exibição)", async () => {
  const m = montar({
    trocar: async () => ({ ...TOKENS, idToken: idToken({ iss: "https://accounts.google.com", aud: "outro", email: "pessoa@exemplo.com.br" }) }),
  });
  const { state } = await comecar(m.deps);
  assert.equal((await concluirRetorno(retorno(`code=c&state=${state}`), state, m.deps)).motivo, "conectado");
  assert.equal(m.e.salvos[0].c.email, null);
});

test("retorno sem chat de origem devolve flowId nulo", async () => {
  const { deps } = montar();
  const { state } = await comecar(deps, null);
  assert.deepEqual(await concluirRetorno(retorno(`code=c&state=${state}`), state, deps), { motivo: "conectado", flowId: null });
});

const CONEXAO: ConexaoGoogleAds = {
  tenantId: "loja-a",
  status: "ativa",
  refreshTokenEnc: selar("refresh-aberto", contextoDoRefreshGoogle("loja-a"), CHAVE),
  email: "pessoa@exemplo.com.br",
  customerId: "1234567890",
  loginCustomerId: null,
  customerName: "Loja Exemplo",
  ultimoErro: null,
  conectadaPor: "usuario-1",
};

test("desconectar: revoga o refresh token aberto e apaga", async () => {
  const { deps, e } = montar({ ler: async () => CONEXAO });
  assert.equal(await desconectar("loja-a", deps), true);
  assert.deepEqual(e.revogados, ["refresh-aberto"]);
  assert.deepEqual(e.apagados, ["loja-a"]);
});

test("desconectar apaga mesmo com a revogação falhando, lançando ou o selo ilegível, e diz que o acesso pode ter ficado lá", async () => {
  for (const sobre of [
    { revogar: async () => false },
    { revogar: async () => { throw new Error("rede"); } },
  ] as Array<Partial<DepsConexao>>) {
    const { deps, e } = montar({ ler: async () => CONEXAO, ...sobre });
    assert.equal(await desconectar("loja-a", deps), false);
    assert.deepEqual(e.apagados, ["loja-a"]);
  }
  const m = montar({ ler: async () => ({ ...CONEXAO, refreshTokenEnc: "lixo" }) });
  assert.equal(await desconectar("loja-a", m.deps), false);
  assert.deepEqual(m.e.revogados, []);
  assert.deepEqual(m.e.apagados, ["loja-a"]);
  const semChave = montar({ ler: async () => CONEXAO, chave: () => null });
  assert.equal(await desconectar("loja-a", semChave.deps), false);
  assert.deepEqual(semChave.e.apagados, ["loja-a"]);
});

test("desconectar sem conexão é ok", async () => {
  const { deps, e } = montar();
  assert.equal(await desconectar("loja-a", deps), true);
  assert.deepEqual(e.apagados, ["loja-a"]);
});

const EMAIL = "pessoa@exemplo.com.br";
const SEM_ESCOPO = { ...TOKENS, scope: "openid" };
const SAIDAS_QUE_REVOGAM: Array<[string, Partial<DepsConexao>]> = [
  ["faltou permissão", { trocar: async () => SEM_ESCOPO }],
  ["sem refresh token", { trocar: async () => ({ ...TOKENS, refreshToken: null }) }],
  [
    "falha ao gravar",
    {
      salvar: async () => {
        throw new Error("banco");
      },
    },
  ],
];

async function voltar(sobre: Partial<DepsConexao>) {
  const m = montar(sobre);
  const { state } = await comecar(m.deps);
  await semVazar(m.e, () => concluirRetorno(retorno(`code=c&state=${state}`), state, m.deps));
  return m.e.revogados;
}

test("não revoga quando outra loja usa o mesmo login, nem quando a loja já tem conexão com ele", async () => {
  for (const [nome, sobre] of SAIDAS_QUE_REVOGAM) {
    const perguntas: [string, string | null][] = [];
    const outra = async (t: string, email: string | null) => (perguntas.push([t, email]), true);
    assert.deepEqual(await voltar({ ...sobre, outraLojaUsaOLogin: outra }), [], nome);
    assert.deepEqual(perguntas, [["loja-a", EMAIL]], nome);
    assert.deepEqual(await voltar({ ...sobre, ler: async () => ({ ...CONEXAO, email: "Pessoa@Exemplo.com.br" }) }), [], nome);
  }
});

test("revoga quando a conexão da loja é de outro login; sem saber o e-mail, não", async () => {
  for (const [nome, sobre] of SAIDAS_QUE_REVOGAM) {
    const outroLogin = await voltar({ ...sobre, ler: async () => ({ ...CONEXAO, email: "outra@exemplo.com.br" }) });
    assert.equal(outroLogin.length, 1, nome);
  }
  const semEmail = { ...SEM_ESCOPO, idToken: null as never };
  assert.deepEqual(await voltar({ trocar: async () => semEmail, ler: async () => CONEXAO }), []);
  assert.deepEqual(await voltar({ trocar: async () => semEmail }), ["refresh-aberto"]);
  const caiu = async () => {
    throw new Error("banco");
  };
  assert.deepEqual(await voltar({ trocar: async () => SEM_ESCOPO, outraLojaUsaOLogin: caiu }), []);
});

test("desconectar com outra loja no mesmo login: apaga e NÃO revoga; sem conseguir conferir, também não", async () => {
  const perguntas: [string, string | null][] = [];
  const com = montar({ ler: async () => CONEXAO, outraLojaUsaOLogin: async (t, email) => (perguntas.push([t, email]), true) });
  // O acesso que fica lá é o que a outra loja usa: não faltou nada.
  assert.equal(await desconectar("loja-a", com.deps), true);
  assert.deepEqual([com.e.revogados, com.e.apagados, perguntas], [[], ["loja-a"], [["loja-a", EMAIL]]]);
  const caiu = montar({
    ler: async () => CONEXAO,
    outraLojaUsaOLogin: async () => {
      throw new Error("banco");
    },
  });
  assert.equal(await desconectar("loja-a", caiu.deps), false);
  assert.deepEqual([caiu.e.revogados, caiu.e.apagados], [[], ["loja-a"]]);
});

test("estado: sem conexão, com conexão (nunca token), conectadaPorMim, indisponível", async () => {
  let m = montar();
  assert.deepEqual(await estadoDaConexao("loja-a", "usuario-1", m.deps), { disponivel: true, conexao: null });

  m = montar({ ler: async () => CONEXAO });
  const mim = await estadoDaConexao("loja-a", "usuario-1", m.deps);
  assert.deepEqual(mim, {
    disponivel: true,
    conexao: {
      status: "ativa", email: "pessoa@exemplo.com.br", conta: { id: "1234567890", nome: "Loja Exemplo" }, conectadaPorMim: true, leGasto: false, contasComListas: [],
    },
  });
  assert.ok(!JSON.stringify(mim).includes(CONEXAO.refreshTokenEnc));
  const outra = await estadoDaConexao("loja-a", "usuario-2", m.deps);
  assert.equal(outra.conexao?.conectadaPorMim, false);

  m = montar({ ler: async () => ({ ...CONEXAO, customerId: null, customerName: null, status: "reautorizar" }) });
  assert.equal((await estadoDaConexao("loja-a", "usuario-1", m.deps)).conexao?.conta, null);

  m = montar({ credenciais: () => null });
  assert.equal((await estadoDaConexao("loja-a", "usuario-1", m.deps)).disponivel, false);
});

test("estado: o que mais depende da conexão; sem conseguir ler, a conexão aparece do mesmo jeito", async () => {
  const lojas: string[] = [];
  const com = montar({ ler: async () => CONEXAO, jornada: async (t) => (lojas.push(t), true), contasComListas: async (t) => (lojas.push(t), ["1234567890"]) });
  const lido = (await estadoDaConexao("loja-a", "usuario-1", com.deps)).conexao;
  assert.deepEqual([lido?.leGasto, lido?.contasComListas, lojas], [true, ["1234567890"], ["loja-a", "loja-a"]]);
  const semConta = montar({ ler: async () => ({ ...CONEXAO, customerId: null, customerName: null }), jornada: async () => true });
  assert.equal((await estadoDaConexao("loja-a", "usuario-1", semConta.deps)).conexao?.leGasto, false);

  const caiu = async () => {
    throw new Error("banco");
  };
  const sem = (await estadoDaConexao("loja-a", "usuario-1", montar({ ler: async () => CONEXAO, jornada: caiu, contasComListas: caiu }).deps)).conexao;
  assert.deepEqual([sem?.status, sem?.leGasto, sem?.contasComListas], ["ativa", false, null]);
});
