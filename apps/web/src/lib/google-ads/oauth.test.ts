import assert from "node:assert/strict";
import { test } from "node:test";

import {
  credenciaisGoogle,
  emailDoIdToken,
  ErroOAuthGoogle,
  ESCOPOS_GOOGLE,
  faltaEscopo,
  renovarToken,
  revogarToken,
  trocarCodigo,
  urlDeAutorizacao,
  urlDoRetorno,
  type TipoErroOAuthGoogle,
} from "./oauth";

const CRED = { clientId: "cliente-exemplo.apps.googleusercontent.com", clientSecret: "segredo-do-app" };
const AGORA = Date.UTC(2026, 11, 20, 12, 0, 0);
const ESCOPO_OK = `openid https://www.googleapis.com/auth/userinfo.email ${ESCOPOS_GOOGLE.split(" ").slice(2).join(" ")}`;

function idToken(claims: Record<string, unknown>): string {
  const b = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b({ alg: "RS256" })}.${b(claims)}.assinatura`;
}
const ID_OK = idToken({ iss: "https://accounts.google.com", aud: CRED.clientId, email: "pessoa@exemplo.com.br" });
const TOKEN_OK = { access_token: "acc-1", refresh_token: "ref-1", expires_in: 3599, scope: ESCOPO_OK, id_token: ID_OK, token_type: "Bearer" };

type Chamada = { url: string; metodo: string; headers: Record<string, string>; corpo: string; redirect: unknown };

function fetchFalso(respostas: Array<Response | Error>) {
  const chamadas: Chamada[] = [];
  const fetchImpl = (async (entrada: string | URL | Request, init?: RequestInit) => {
    chamadas.push({
      url: String(entrada),
      metodo: init?.method ?? "GET",
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
      corpo: String(init?.body ?? ""),
      redirect: init?.redirect,
    });
    const r = respostas.shift();
    if (r === undefined) throw new Error("fetch falso: acabaram as respostas");
    if (r instanceof Error) throw r;
    return r;
  }) as typeof fetch;
  return { fetchImpl, chamadas };
}

const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });

const env = (id?: string, segredo?: string) =>
  ({ GOOGLE_OAUTH_CLIENT_ID: id, GOOGLE_OAUTH_CLIENT_SECRET: segredo }) as unknown as NodeJS.ProcessEnv;

test("credenciaisGoogle exige as duas e aplica trim", () => {
  assert.deepEqual(credenciaisGoogle(env(` ${CRED.clientId}\n`, "s ")), { clientId: CRED.clientId, clientSecret: "s" });
  assert.deepEqual(credenciaisGoogle(env("1234567890-abc123def456.apps.googleusercontent.com", "s")), {
    clientId: "1234567890-abc123def456.apps.googleusercontent.com",
    clientSecret: "s",
  });
  assert.equal(credenciaisGoogle(env(CRED.clientId)), null);
  assert.equal(credenciaisGoogle(env(undefined, "s")), null);
  assert.equal(credenciaisGoogle({} as unknown as NodeJS.ProcessEnv), null);
});

test("credenciaisGoogle conta como ausente o ID fora do formato do Google", () => {
  // Erro de configuração visto em 22/12/2026: com o valor errado na variável, o Google respondia
  // "invalid_client" na tela de quem clicava em Conectar. Sem credencial, o botão nem aparece.
  for (const id of [
    "GOCSPX-exemplo",
    `"${CRED.clientId}"`,
    `ID do cliente: ${CRED.clientId}`,
    `${CRED.clientId} `.repeat(2).trim(),
    "apps.googleusercontent.com",
    ".apps.googleusercontent.com",
    `${CRED.clientId}/`,
    "cliente-exemplo",
  ]) {
    assert.equal(credenciaisGoogle(env(id, "s")), null, id);
  }
});

test("URL de autorização: parâmetros e redirect_uri no host do app", () => {
  process.env.NEXT_PUBLIC_APP_URL = "https://app.girumo.com.br";
  const u = new URL(urlDeAutorizacao(CRED.clientId, "st"));
  assert.equal(u.origin + u.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(u.searchParams.get("client_id"), CRED.clientId);
  assert.equal(u.searchParams.get("redirect_uri"), "https://app.girumo.com.br/api/integracoes/google-ads/retorno");
  assert.equal(urlDoRetorno(), "https://app.girumo.com.br/api/integracoes/google-ads/retorno");
  assert.equal(u.searchParams.get("response_type"), "code");
  assert.equal(u.searchParams.get("scope"), ESCOPOS_GOOGLE);
  assert.equal(u.searchParams.get("state"), "st");
  assert.equal(u.searchParams.get("access_type"), "offline");
  assert.equal(u.searchParams.get("prompt"), "select_account consent");
  assert.ok(!u.toString().includes(CRED.clientSecret));
});

test("troca do code", async () => {
  process.env.NEXT_PUBLIC_APP_URL = "https://app.girumo.com.br";
  const { fetchImpl, chamadas } = fetchFalso([json(TOKEN_OK)]);
  const t = await trocarCodigo("code-9", CRED, { fetchImpl, agora: () => AGORA });
  assert.equal(chamadas.length, 1);
  const c = chamadas[0];
  assert.equal(c.url, "https://oauth2.googleapis.com/token");
  assert.equal(c.metodo, "POST");
  assert.match(c.headers["content-type"], /application\/x-www-form-urlencoded/);
  assert.equal(c.redirect, "error");
  const p = new URLSearchParams(c.corpo);
  assert.equal(p.get("grant_type"), "authorization_code");
  assert.equal(p.get("client_id"), CRED.clientId);
  assert.equal(p.get("client_secret"), CRED.clientSecret);
  assert.equal(p.get("redirect_uri"), "https://app.girumo.com.br/api/integracoes/google-ads/retorno");
  assert.equal(p.get("code"), "code-9");
  assert.equal(t.accessToken, "acc-1");
  assert.equal(t.refreshToken, "ref-1");
  assert.equal(t.expiraEm.getTime(), AGORA + 3599 * 1000);
  assert.equal(t.scope, ESCOPO_OK);
  assert.equal(t.idToken, ID_OK);
});

test("troca sem refresh_token devolve refreshToken null (o Google só manda na primeira concessão)", async () => {
  const { fetchImpl } = fetchFalso([json({ access_token: "a", expires_in: 100, scope: ESCOPO_OK })]);
  const t = await trocarCodigo("c", CRED, { fetchImpl, agora: () => AGORA });
  assert.equal(t.refreshToken, null);
  assert.equal(t.idToken, null);
});

test("renovação devolve só access_token e validade", async () => {
  const { fetchImpl, chamadas } = fetchFalso([json({ access_token: "acc-2", expires_in: 3599, token_type: "Bearer" })]);
  const t = await renovarToken("ref-0", CRED, { fetchImpl, agora: () => AGORA });
  const p = new URLSearchParams(chamadas[0].corpo);
  assert.equal(p.get("grant_type"), "refresh_token");
  assert.equal(p.get("refresh_token"), "ref-0");
  assert.equal(p.get("client_secret"), CRED.clientSecret);
  assert.equal(t.accessToken, "acc-2");
  assert.equal(t.expiraEm.getTime(), AGORA + 3599 * 1000);
  assert.ok(!("refreshToken" in t));
});

const CASOS: Array<[string, () => Response | Error, TipoErroOAuthGoogle]> = [
  ["400 invalid_grant", () => json({ error: "invalid_grant", error_description: "Bad Request code-9" }, 400), "concessao_invalida"],
  ["401 invalid_client", () => json({ error: "invalid_client" }, 401), "cliente_invalido"],
  ["400 invalid_request", () => json({ error: "invalid_request" }, 400), "outro"],
  ["429", () => json({}, 429), "limite"],
  ["503", () => json({}, 503), "transitorio"],
  ["fetch lançando", () => new Error("falhou com client_secret=segredo-do-app ref-0 code-9"), "transitorio"],
  ["redirecionamento recusado", () => new TypeError("fetch failed: redirect mode is set to error"), "transitorio"],
  ["200 corpo inválido", () => new Response("<html>", { status: 200 }), "outro"],
  ["200 sem access_token", () => json({ expires_in: 100 }), "outro"],
  ["200 com expires_in absurdo", () => json({ ...TOKEN_OK, expires_in: 99999999 }), "outro"],
];

for (const [nome, resposta, tipo] of CASOS) {
  test(`erro: ${nome} → ${tipo}, sem segredo na mensagem`, async () => {
    const { fetchImpl } = fetchFalso([resposta()]);
    await assert.rejects(trocarCodigo("code-9", CRED, { fetchImpl, agora: () => AGORA }), (e: unknown) => {
      assert.ok(e instanceof ErroOAuthGoogle);
      assert.equal(e.tipo, tipo);
      for (const s of ["segredo-do-app", "ref-0", "code-9", "Bad Request"]) assert.ok(!e.message.includes(s));
      return true;
    });
  });
}

test("renovação com invalid_grant: concessao_invalida", async () => {
  const { fetchImpl } = fetchFalso([json({ error: "invalid_grant" }, 400)]);
  await assert.rejects(renovarToken("ref-0", CRED, { fetchImpl }), (e: unknown) => e instanceof ErroOAuthGoogle && e.tipo === "concessao_invalida");
});

test("entradas fora do formato seguro são recusadas sem rede e sem eco", async () => {
  const { fetchImpl, chamadas } = fetchFalso([]);
  await assert.rejects(renovarToken("ref bad\r\nX: y", CRED, { fetchImpl }), (e: unknown) => {
    assert.ok(e instanceof ErroOAuthGoogle);
    assert.equal(e.tipo, "concessao_invalida");
    assert.ok(!e.message.includes("bad"));
    return true;
  });
  await assert.rejects(trocarCodigo("code ruim", CRED, { fetchImpl }), (e: unknown) => {
    assert.ok(e instanceof ErroOAuthGoogle && e.tipo === "outro" && !e.message.includes("ruim"));
    return true;
  });
  assert.equal(chamadas.length, 0);
});

test("faltaEscopo exige adwords E datamanager", () => {
  assert.equal(faltaEscopo(ESCOPO_OK), false);
  assert.equal(faltaEscopo("openid email https://www.googleapis.com/auth/adwords"), true);
  assert.equal(faltaEscopo("openid email https://www.googleapis.com/auth/datamanager"), true);
  assert.equal(faltaEscopo(""), true);
  assert.equal(faltaEscopo(null), true);
  // prefixo parecido não vale
  assert.equal(faltaEscopo("https://www.googleapis.com/auth/adwords.readonly https://www.googleapis.com/auth/datamanager.x"), true);
});

test("emailDoIdToken: confere aud e iss", () => {
  assert.equal(emailDoIdToken(ID_OK, CRED.clientId), "pessoa@exemplo.com.br");
  assert.equal(emailDoIdToken(idToken({ iss: "accounts.google.com", aud: CRED.clientId, email: "pessoa@exemplo.com.br" }), CRED.clientId), "pessoa@exemplo.com.br");
  assert.equal(emailDoIdToken(idToken({ iss: "https://accounts.google.com", aud: "outro-cliente", email: "pessoa@exemplo.com.br" }), CRED.clientId), null);
  assert.equal(emailDoIdToken(idToken({ iss: "https://evil.example", aud: CRED.clientId, email: "pessoa@exemplo.com.br" }), CRED.clientId), null);
  assert.equal(emailDoIdToken(idToken({ iss: "https://accounts.google.com", aud: CRED.clientId, email: "nao-e-email" }), CRED.clientId), null);
  assert.equal(emailDoIdToken(idToken({ iss: "https://accounts.google.com", aud: CRED.clientId, email: `${"a".repeat(300)}@exemplo.com.br` }), CRED.clientId), null);
  assert.equal(emailDoIdToken("lixo", CRED.clientId), null);
  assert.equal(emailDoIdToken("a.b.c", CRED.clientId), null);
  assert.equal(emailDoIdToken(null, CRED.clientId), null);
});

test("revogarToken: POST no endpoint de revogação, nunca lança", async () => {
  let f = fetchFalso([new Response("", { status: 200 })]);
  assert.equal(await revogarToken("ref-0", { fetchImpl: f.fetchImpl }), true);
  assert.equal(f.chamadas[0].url, "https://oauth2.googleapis.com/revoke");
  assert.equal(new URLSearchParams(f.chamadas[0].corpo).get("token"), "ref-0");
  assert.equal(f.chamadas[0].redirect, "error");
  // O que o Google responde a um token que ele não conhece mais: a pessoa já tirou o acesso por lá.
  f = fetchFalso([json({ error: "invalid_token" }, 400)]);
  assert.equal(await revogarToken("ref-0", { fetchImpl: f.fetchImpl }), true);
  for (const recusa of [json({ error: "invalid_request" }, 400), json({}, 400), new Response("", { status: 503 })]) {
    f = fetchFalso([recusa]);
    assert.equal(await revogarToken("ref-0", { fetchImpl: f.fetchImpl }), false);
  }
  f = fetchFalso([new Error("rede")]);
  assert.equal(await revogarToken("ref-0", { fetchImpl: f.fetchImpl }), false);
  f = fetchFalso([]);
  assert.equal(await revogarToken("tem espaço", { fetchImpl: f.fetchImpl }), false);
  assert.equal(f.chamadas.length, 0);
});
