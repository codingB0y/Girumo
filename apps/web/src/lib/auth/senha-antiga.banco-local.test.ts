import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { LEGAL_VERSION } from "@/lib/legal";
import { createSupabaseAnonClient, getSupabaseAdmin } from "@/lib/supabase/server";
import { noPedido } from "@/test/pedido-do-next";

/**
 * A conta aberta com senha, e a pessoa dona do e-mail entrando com Google depois, no Auth de verdade. Quem roda:
 * infra/e2e/integracao.sh. O Google não participa: a identidade dele entra pelo banco, como o Auth a grava quando junta as duas, e a
 * sessão vira `oauth` do mesmo jeito.
 */
const LOCAL = process.env.SUPABASE_URL === "http://127.0.0.1:54321";
const opcoes = { skip: LOCAL ? false : "só no banco local do e2e: grava a identidade do Google em auth.identities" };
const RODADA = randomUUID().slice(0, 8);
const pessoas: string[] = [];
const lojas: string[] = [];

const sql = (texto: string) =>
  execFileSync("psql", ["postgresql://postgres:postgres@127.0.0.1:54322/postgres", "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c", texto], { encoding: "utf8", env: { NODE_ENV: "test", PATH: process.env.PATH } }).trim();

type Rota = (req: Request) => Promise<Response>;
let rotas: Record<"signup" | "oauth-complete" | "reset-password", Rota>;
let auth: typeof import("@/lib/auth");
let sessoes: typeof import("./session-revocation-store");
before(async () => {
  if (!LOCAL) return;
  rotas = {
    signup: (await import("@/app/api/auth/signup/route")).POST,
    "oauth-complete": (await import("@/app/api/auth/oauth-complete/route")).POST,
    "reset-password": (await import("@/app/api/auth/reset-password/route")).POST,
  };
  auth = await import("@/lib/auth");
  sessoes = await import("./session-revocation-store");
});
after(async () => {
  if (!LOCAL) return;
  const banco = getSupabaseAdmin();
  for (const id of pessoas) await banco.from("access_records").delete().eq("auth_user_id", id);
  for (const id of lojas) await banco.from("organizations").delete().eq("id", id);
  for (const id of pessoas) await banco.auth.admin.deleteUser(id);
});

type Resposta = { status: number; corpo: Record<string, unknown>; cookie: string | undefined };
async function chamar(rota: keyof typeof rotas, corpo: object, bearer?: string): Promise<Resposta> {
  const headers = new Headers({ "x-forwarded-for": "203.0.113.9", ...(bearer && { authorization: `Bearer ${bearer}` }) });
  const { cookies } = await import("next/headers");
  const { r } = await noPedido(headers, async () => {
    const res = await rotas[rota](new Request(`http://girumo.test/api/auth/${rota}`, { method: "POST", headers, body: JSON.stringify(corpo) }));
    return { status: res.status, corpo: (await res.json()) as Record<string, unknown>, cookie: (await cookies()).get("dz_session")?.value };
  });
  return r;
}

const entrar = (email: string, password: string) => createSupabaseAnonClient().auth.signInWithPassword({ email, password });
const hash = (id: string) => sql(`select encrypted_password from auth.users where id = '${id}'`);
const metadados = (id: string) => JSON.parse(sql(`select raw_app_meta_data from auth.users where id = '${id}'`)) as Record<string, unknown>;
const registros = (id: string) => sql(`select count(*) from public.logs where actor_user_id = '${id}' and event = 'auth.password.cancelled'`);
async function encerrada(cookie: string | undefined) {
  const sessao = await auth.parseSession(cookie);
  assert.ok(sessao);
  return sessoes.isSessionEnded(sessao);
}

/** Pelo cadastro de verdade: loja, senha e uma entrada aberta. */
async function abrirConta(quem: string) {
  const email = `${quem}-${RODADA}@senha-antiga.invalid`;
  const senha = randomUUID();
  const res = await chamar("signup", { name: "Pessoa do teste", email, password: senha, legalVersion: LEGAL_VERSION });
  assert.equal(res.status, 201, JSON.stringify(res.corpo));
  const id = String(res.corpo.id);
  pessoas.push(id);
  lojas.push(String(res.corpo.tenantId));
  return { id, email, senha, loja: String(res.corpo.tenantId), cookie: res.cookie, renova: String(res.corpo.refreshToken) };
}

function juntarGoogle(id: string, email: string) {
  sql(`insert into auth.identities (provider_id, user_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
    values ('google-${id}', '${id}', 'google', '{"sub":"google-${id}","email":"${email}","email_verified":true}', now(), now(), now());
    update auth.users set raw_app_meta_data = raw_app_meta_data || '{"providers":["email","google"]}' where id = '${id}'`);
}

/** Uma sessão nascida no Google. Vem de um link de e-mail, que não pede senha, e troca de método no banco. */
async function sessaoDoGoogle(id: string, email: string): Promise<string> {
  const { data, error } = await getSupabaseAdmin().auth.admin.generateLink({ type: "recovery", email });
  assert.ifError(error);
  const cliente = createSupabaseAnonClient();
  const aberta = await cliente.auth.verifyOtp({ type: "recovery", token_hash: data.properties!.hashed_token });
  assert.ifError(aberta.error);
  const { session_id } = JSON.parse(Buffer.from(aberta.data.session!.access_token.split(".")[1], "base64url").toString()) as { session_id: string };
  sql(`update auth.mfa_amr_claims set authentication_method = 'oauth' where session_id = '${session_id}'`);
  const renovada = await cliente.auth.refreshSession();
  assert.ifError(renovada.error);
  assert.equal(renovada.data.user?.id, id);
  return renovada.data.session!.access_token;
}

const voltarDoGoogle = async (id: string, email: string) => chamar("oauth-complete", {}, await sessaoDoGoogle(id, email));

test("a senha antiga, as entradas antigas e a sessão do Google caem; a nova vale, e a segunda volta não muda nada", opcoes, async () => {
  const conta = await abrirConta("aberta");
  juntarGoogle(conta.id, conta.email);
  assert.equal(await encerrada(conta.cookie), false);

  const google = await sessaoDoGoogle(conta.id, conta.email);
  const res = await chamar("oauth-complete", {}, google);
  assert.equal(res.status, 200);
  assert.equal((await entrar(conta.email, conta.senha)).error?.code, "invalid_credentials");
  assert.equal(res.corpo.passwordCancelled, true);
  assert.equal(await encerrada(conta.cookie), true);
  assert.ok((await createSupabaseAnonClient().auth.refreshSession({ refresh_token: conta.renova })).error);
  assert.ok((await createSupabaseAnonClient().auth.getUser(google)).error);

  assert.equal(await encerrada(res.cookie), false);
  const nova = await createSupabaseAnonClient().auth.setSession({ access_token: String(res.corpo.accessToken), refresh_token: String(res.corpo.refreshToken) });
  assert.equal(nova.data.user?.id, conta.id);
  assert.deepEqual(metadados(conta.id), { provider: "email", providers: ["email", "google"], email_provado: conta.email });
  assert.equal(registros(conta.id), "1");

  const antes = hash(conta.id);
  const segunda = await voltarDoGoogle(conta.id, conta.email);
  assert.deepEqual([segunda.status, segunda.corpo.passwordCancelled, hash(conta.id), registros(conta.id)], [200, undefined, antes, "1"]);
  assert.equal(await encerrada(res.cookie), false);
});

test("quem criou a senha pelo link do e-mail fica com ela", opcoes, async () => {
  const conta = await abrirConta("provada");
  const { data } = await getSupabaseAdmin().auth.admin.generateLink({ type: "recovery", email: conta.email });
  const link = await createSupabaseAnonClient().auth.verifyOtp({ type: "recovery", token_hash: data.properties!.hashed_token });
  const senha = randomUUID();
  assert.equal((await chamar("reset-password", { password: senha }, link.data.session!.access_token)).status, 200);
  assert.deepEqual(metadados(conta.id), { provider: "email", providers: ["email"], email_provado: conta.email });

  juntarGoogle(conta.id, conta.email);
  assert.equal((await voltarDoGoogle(conta.id, conta.email)).corpo.passwordCancelled, undefined);
  assert.equal((await entrar(conta.email, senha)).error, null);
});

test("marca de outro endereço não vale", opcoes, async () => {
  const conta = await abrirConta("outro-endereco");
  assert.ifError((await getSupabaseAdmin().auth.admin.updateUserById(conta.id, { app_metadata: { email_provado: "antes@senha-antiga.invalid" } })).error);
  juntarGoogle(conta.id, conta.email);
  assert.equal((await voltarDoGoogle(conta.id, conta.email)).corpo.passwordCancelled, true);
  assert.equal((await entrar(conta.email, conta.senha)).error?.code, "invalid_credentials");
});

test("conta só de Google, com senha criada depois: intacta", opcoes, async () => {
  const conta = await abrirConta("so-google");
  juntarGoogle(conta.id, conta.email);
  sql(`delete from auth.identities where user_id = '${conta.id}' and provider = 'email'`);
  const antes = hash(conta.id);
  const res = await voltarDoGoogle(conta.id, conta.email);
  assert.deepEqual([res.status, res.corpo.passwordCancelled, hash(conta.id), registros(conta.id)], [200, undefined, antes, "0"]);
  assert.equal(await encerrada(conta.cookie), false);
});

test("falhou no meio: sem cookie e sem marca, e a próxima volta refaz", opcoes, async () => {
  const conta = await abrirConta("no-meio");
  juntarGoogle(conta.id, conta.email);
  const google = await sessaoDoGoogle(conta.id, conta.email);
  const original = globalThis.fetch;
  globalThis.fetch = (async (alvo: RequestInfo | URL, init?: RequestInit) =>
    String(alvo instanceof Request ? alvo.url : alvo).includes("/session_revocations") ? Response.json({ message: "fora" }, { status: 500 }) : original(alvo, init)) as typeof fetch;
  let res: Resposta;
  try {
    res = await chamar("oauth-complete", {}, google);
  } finally {
    globalThis.fetch = original;
  }
  assert.deepEqual([res.status, res.cookie, metadados(conta.id).email_provado], [503, undefined, undefined]);

  const depois = await voltarDoGoogle(conta.id, conta.email);
  assert.deepEqual([depois.status, depois.corpo.passwordCancelled, await encerrada(conta.cookie), await encerrada(depois.cookie)], [200, true, true, false]);
});

test("duas voltas ao mesmo tempo: a senha antiga cai, e a pessoa consegue entrar", opcoes, async () => {
  const conta = await abrirConta("ao-mesmo-tempo");
  juntarGoogle(conta.id, conta.email);
  const [uma, outra] = [await sessaoDoGoogle(conta.id, conta.email), await sessaoDoGoogle(conta.id, conta.email)];
  const respostas = await Promise.all([chamar("oauth-complete", {}, uma), chamar("oauth-complete", {}, outra)]);
  // A que chega depois da troca encontra a sessão dela encerrada.
  for (const r of respostas) assert.ok(r.status === 200 || r.status === 401, String(r.status));
  assert.ok(respostas.some((r) => r.corpo.passwordCancelled));
  assert.equal((await entrar(conta.email, conta.senha)).error?.code, "invalid_credentials");
  const depois = await voltarDoGoogle(conta.id, conta.email);
  assert.deepEqual([depois.status, depois.corpo.passwordCancelled, await encerrada(depois.cookie)], [200, undefined, false]);
});

test("e-mail mudado direto no Auth depois da junção: a volta do Google desfaz, e a senha antiga cai", opcoes, async () => {
  const conta = await abrirConta("mudou-por-fora");
  juntarGoogle(conta.id, conta.email);
  const google = await sessaoDoGoogle(conta.id, conta.email);
  const outro = `outro-${RODADA}@senha-antiga.invalid`;
  sql(`update auth.users set email = '${outro}' where id = '${conta.id}';
    update auth.identities set identity_data = identity_data || '{"email":"${outro}"}' where user_id = '${conta.id}' and provider = 'email'`);
  assert.equal((await entrar(outro, conta.senha)).error, null);

  const res = await chamar("oauth-complete", {}, google);
  assert.deepEqual([res.status, res.corpo.passwordCancelled, res.corpo.email], [200, true, conta.email]);
  for (const email of [outro, conta.email]) assert.equal((await entrar(email, conta.senha)).error?.code, "invalid_credentials");
  assert.equal(sql(`select string_agg(distinct identity_data->>'email', ',') from auth.identities where user_id = '${conta.id}'`), conta.email);
  assert.equal(metadados(conta.id).email_provado, conta.email);
});

test("o que estava em andamento na hora do corte cai junto", opcoes, async () => {
  const conta = await abrirConta("em-andamento");
  juntarGoogle(conta.id, conta.email);
  const volta = chamar("oauth-complete", {}, await sessaoDoGoogle(conta.id, conta.email));
  // Uma entrada que o Auth aceitou antes do corte e só termina depois, e uma senha gravada por cima da sorteada.
  await new Promise((r) => setTimeout(r, 1_000));
  const atrasado = await auth.signSession(conta.id);
  assert.ifError((await getSupabaseAdmin().auth.admin.updateUserById(conta.id, { password: conta.senha })).error);
  const nativa = await entrar(conta.email, conta.senha);
  assert.ifError(nativa.error);

  const res = await volta;
  assert.equal(res.corpo.passwordCancelled, true);
  assert.equal((await entrar(conta.email, conta.senha)).error?.code, "invalid_credentials");
  assert.ok((await createSupabaseAnonClient().auth.refreshSession({ refresh_token: nativa.data.session!.refresh_token })).error);
  assert.deepEqual([await encerrada(atrasado), await encerrada(conta.cookie), await encerrada(res.cookie)], [true, true, false]);
});
