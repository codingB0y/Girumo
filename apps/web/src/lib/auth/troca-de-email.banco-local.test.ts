import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { createSupabaseAnonClient, getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * A conta que nasceu no Google e criou senha depois também troca o e-mail, e o Google continua abrindo a mesma conta. Quem roda:
 * infra/e2e/integracao.sh. O Resend é de mentira: os links saem dos e-mails que a rota monta.
 */
const LOCAL = process.env.SUPABASE_URL === "http://127.0.0.1:54321";
const opcoes = { skip: LOCAL ? false : "só no banco local do e2e: grava a identidade do Google em auth.identities" };
const LOJA = randomUUID();
let senha = randomUUID();
const NO_GOOGLE = `google-${LOJA}`;
const email = (quem: string) => `${quem}-${LOJA.slice(0, 8)}@troca-de-email.invalid`;
const [ATUAL, NOVO] = [email("atual"), email("novo")];
let id = "";
const emails: { to: string; html: string }[] = [];
const fetchOriginal = globalThis.fetch;

/** `auth.identities` não sai pelo PostgREST. O endereço é fixo, e o ambiente vazio não deixa um PGHOST desviar. */
const sql = (texto: string) =>
  execFileSync("psql", ["postgresql://postgres:postgres@127.0.0.1:54322/postgres", "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c", texto], { encoding: "utf8", env: { NODE_ENV: "test", PATH: process.env.PATH } }).trim();

before(async () => {
  if (!LOCAL) return;
  process.env.RESEND_API_KEY = "re_chave_falsa";
  globalThis.fetch = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = entrada instanceof Request ? entrada.url : String(entrada);
    if (!url.startsWith("https://api.resend.com/")) return fetchOriginal(entrada, init);
    emails.push(JSON.parse(String(init?.body)));
    return new Response(JSON.stringify({ id: "e-1" }), { status: 200 });
  }) as typeof fetch;

  const banco = getSupabaseAdmin();
  const { data, error } = await banco.auth.admin.createUser({ email: ATUAL, email_confirm: true });
  assert.ifError(error);
  id = data.user!.id;
  // Só a identidade do Google, como quem entrou por ele; a senha vem depois, por "Esqueci a senha".
  sql(`delete from auth.identities where user_id = '${id}';
    insert into auth.identities (provider_id, user_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
    values ('${NO_GOOGLE}', '${id}', 'google', '{"sub":"${NO_GOOGLE}","email":"${ATUAL}","email_verified":true}', now(), now(), now())`);
  assert.ifError((await banco.auth.admin.updateUserById(id, { password: senha })).error);
  assert.ifError((await banco.from("organizations").insert({ id: LOJA, tenant_id: LOJA, name: "Loja Exemplo", slug: `troca-${LOJA.slice(0, 8)}` })).error);
  assert.ifError((await banco.from("memberships").insert({ tenant_id: LOJA, user_id: id, role: "owner", accepted_at: new Date().toISOString() })).error);
  assert.ifError((await banco.from("users").insert({ tenant_id: LOJA, auth_user_id: id, name: "Pessoa do teste", email: ATUAL })).error);
});

after(async () => {
  globalThis.fetch = fetchOriginal;
  if (!LOCAL) return;
  const banco = getSupabaseAdmin();
  await banco.from("access_records").delete().eq("auth_user_id", id);
  await banco.from("organizations").delete().eq("id", LOJA);
  if (id) await banco.auth.admin.deleteUser(id);
});

async function confirmarOUltimo(ultimo = emails.at(-1)!) {
  const codigo = decodeURIComponent(/#codigo=([^"]+)"/.exec(ultimo.html)![1]);
  const { POST } = await import("@/app/api/auth/confirm-email/route");
  const res = await POST(new Request("http://girumo.test/api/auth/confirm-email", { method: "POST", headers: { authorization: `Bearer ${codigo}` } }));
  return [res.status, await res.json()];
}

async function pedir() {
  const entrada = await createSupabaseAnonClient().auth.signInWithPassword({ email: ATUAL, password: senha });
  assert.ifError(entrada.error);
  const { PATCH } = await import("@/app/api/auth/account/route");
  const pedido = await PATCH(new Request("http://girumo.test/api/auth/account", {
    method: "PATCH",
    headers: { authorization: `Bearer ${entrada.data.session!.access_token}`, "content-type": "application/json" },
    body: JSON.stringify({ email: NOVO, currentPassword: senha }),
  }));
  assert.deepEqual([pedido.status, await pedido.json()], [200, { ok: true }]);
}

test("senha trocada direto no Auth, sem passar pelo app: os dois links que já saíram morrem", opcoes, async () => {
  await pedir();
  assert.equal((await confirmarOUltimo())[0], 200);
  senha = randomUUID();
  assert.ifError((await getSupabaseAdmin().auth.admin.updateUserById(id, { password: senha })).error);
  assert.deepEqual([(await confirmarOUltimo(emails[0]))[0], (await confirmarOUltimo(emails[1]))[0]], [401, 401]);
  assert.equal(sql(`select email from auth.users where id = '${id}'`), ATUAL);
  emails.length = 0;
});

test("conta do Google com senha: troca pelos dois links, e o Google segue ligado à mesma conta", opcoes, async () => {
  await pedir();
  assert.deepEqual(await confirmarOUltimo(), [200, { ok: true, etapa: "atual", email: NOVO }]);
  assert.deepEqual(emails.map((e) => e.to), [ATUAL, NOVO]);
  assert.equal(sql(`select email from auth.users where id = '${id}'`), ATUAL);
  assert.deepEqual(await confirmarOUltimo(), [200, { ok: true, etapa: "novo", email: NOVO }]);

  // O Auth acha a conta do Google pelo código dela lá, e não pelo e-mail.
  assert.equal(sql(`select user_id from auth.identities where provider = 'google' and provider_id = '${NO_GOOGLE}'`), id);
  assert.equal(sql(`select email from auth.users where id = '${id}'`), NOVO);
  assert.equal(sql(`select email from public.users where auth_user_id = '${id}'`), NOVO);
  const comONovo = await createSupabaseAnonClient().auth.signInWithPassword({ email: NOVO, password: senha });
  assert.equal(comONovo.data.user?.id, id);
  assert.equal((await createSupabaseAnonClient().auth.signInWithPassword({ email: ATUAL, password: senha })).error?.code, "invalid_credentials");
});
