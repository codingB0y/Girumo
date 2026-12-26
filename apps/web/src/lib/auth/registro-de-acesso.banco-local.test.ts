import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { encerrarSessaoDoAparelho } from "@/lib/supabase/encerrar-sessao";
import { createSupabaseAnonClient, getSupabaseAdmin } from "@/lib/supabase/server";
import { noPedido } from "@/test/pedido-do-next";

/** Entrar e sair de verdade, com o Auth e o banco locais: o que fica gravado depois. Quem roda: infra/e2e/integracao.sh. */

const LOCAL = process.env.SUPABASE_URL === "http://127.0.0.1:54321";
const opcoes = { skip: LOCAL ? false : "só no banco local do e2e: lê auth.sessions" };
const PLATAFORMA = "00000000-0000-0000-0000-000000000001";
const SENHA = randomUUID();
const [LOJA, SEGUNDA] = [randomUUID(), randomUUID()];
const email = (quem: string) => `${quem}-${LOJA.slice(0, 8)}@registro-de-acesso.invalid`;
const login = { "duas-lojas": "", "sem-loja": "" };
type Quem = keyof typeof login;

/** `auth.sessions` não sai pelo PostgREST. O endereço é fixo, e o ambiente vazio não deixa um PGHOST desviar. */
const sessoes = (id: string) =>
  Number(execFileSync("psql", ["postgresql://postgres:postgres@127.0.0.1:54322/postgres", "-X", "-A", "-t", "-c", `select count(*) from auth.sessions where user_id = '${id}'`], { encoding: "utf8", env: { NODE_ENV: "test", PATH: process.env.PATH } }));

async function registros(quem: Quem): Promise<string[]> {
  const { data, error } = await getSupabaseAdmin().from("access_records").select("tenant_id, ip, source, accessed_at").eq("auth_user_id", login[quem]).order("accessed_at");
  assert.ifError(error);
  assert.ok(data!.every((l) => Math.abs(Date.now() - Date.parse(l.accessed_at as string)) < 60_000), "a hora é a do acesso");
  const loja = { [LOJA]: "loja", [SEGUNDA]: "segunda", [PLATAFORMA]: "plataforma" };
  return data!.map((l) => `${l.source} ${l.ip} ${loja[l.tenant_id as string]}`);
}

async function entrar(quem: Quem, ip: string): Promise<{ accessToken: string; cookie: string }> {
  const { POST } = await import("@/app/api/auth/login/route");
  const headers = new Headers({ "x-forwarded-for": ip });
  const req = new Request("http://girumo.test/api/auth/login", { method: "POST", headers, body: JSON.stringify({ email: email(quem), password: SENHA }) });
  const { r } = await noPedido(headers, () => POST(req));
  assert.equal(r.status, 200, await r.clone().text());
  // A rota escreve o cookie no pote do pedido, que é este cabeçalho.
  return { ...((await r.json()) as { accessToken: string }), cookie: headers.get("cookie") ?? "" };
}

before(async () => {
  if (!LOCAL) return;
  const banco = getSupabaseAdmin();
  for (const quem of Object.keys(login) as Quem[]) {
    const { data, error } = await banco.auth.admin.createUser({ email: email(quem), password: SENHA, email_confirm: true });
    assert.ifError(error);
    login[quem] = data.user!.id;
  }
  assert.ifError((await banco.from("organizations").insert([LOJA, SEGUNDA].map((id) => ({ id, tenant_id: id, name: "Loja Exemplo", slug: `registro-${id.slice(0, 8)}` })))).error);
  const membro = (tenant_id: string, dia: string) => ({ tenant_id, user_id: login["duas-lojas"], role: "owner", accepted_at: dia, created_at: dia });
  assert.ifError((await banco.from("memberships").insert([membro(SEGUNDA, "2026-11-02T12:00:00Z"), membro(LOJA, "2026-11-01T12:00:00Z")])).error);
});

after(async () => {
  if (!LOCAL) return;
  const banco = getSupabaseAdmin();
  await banco.from("access_records").delete().in("auth_user_id", Object.values(login).filter(Boolean));
  await banco.from("organizations").delete().in("id", [LOJA, SEGUNDA]);
  for (const id of Object.values(login)) if (id) await banco.auth.admin.deleteUser(id);
});

test("entrar grava, e sair não apaga: a sessão some do Auth, e o registro fica", opcoes, async () => {
  const { accessToken, cookie } = await entrar("duas-lojas", "203.0.113.50");
  assert.deepEqual([sessoes(login["duas-lojas"]), await registros("duas-lojas")], [1, ["entrada 203.0.113.50 loja"]]);

  // O botão Sair, com o navegador de mentira e o servidor de verdade.
  const guardado = new Map([["sb-local-auth-token", JSON.stringify({ access_token: accessToken })]]);
  const { POST: logout } = await import("@/app/api/auth/logout/route");
  const saiu = await encerrarSessaoDoAparelho({
    esquecerLoja: () => {},
    auth: () => createSupabaseAnonClient().auth,
    armazenamento: () => ({ length: guardado.size, key: (i) => [...guardado.keys()][i], getItem: (k) => guardado.get(k) ?? null, removeItem: (k) => void guardado.delete(k) }),
    logout: async () => (await noPedido(new Headers({ cookie }), () => logout())).r,
    limiteMs: 10_000,
  });
  assert.ok(saiu);
  assert.deepEqual([sessoes(login["duas-lojas"]), await registros("duas-lojas")], [0, ["entrada 203.0.113.50 loja"]]);
});

test("com a sessão aberta, várias chamadas ao mesmo tempo viram um registro por IP no dia, na loja que estava aberta", opcoes, async () => {
  const banco = getSupabaseAdmin();
  // Cada servidor da Vercel só sabe do que ele mesmo gravou: o painel abre com várias chamadas, em mais de um.
  const juntas = await Promise.all(Array.from({ length: 8 }, () => banco.rpc("record_access", { p_user: login["duas-lojas"], p_tenant: LOJA, p_ip: "2001:db8::51", p_entry: false })));
  for (const { error } of juntas) assert.ifError(error);
  const { accessToken } = await entrar("duas-lojas", "203.0.113.50");

  const { getTenantContext } = await import("@/lib/supabase/tenant-context");
  for (const ip of ["203.0.113.50", "203.0.113.52"]) {
    const req = new Request("http://girumo.test/api/groups", { headers: { authorization: `Bearer ${accessToken}`, "x-forwarded-for": ip, "x-tenant-id": SEGUNDA } });
    const { r, depois } = await noPedido(req.headers, () => getTenantContext(req));
    assert.equal(r.tenantId, SEGUNDA);
    await depois();
  }
  assert.deepEqual(await registros("duas-lojas"), ["entrada 203.0.113.50 loja", "uso 2001:db8::51 loja", "entrada 203.0.113.50 loja", "uso 203.0.113.52 segunda"]);
});

test("quem não tem loja também fica registrado, com a da plataforma", opcoes, async () => {
  await entrar("sem-loja", "203.0.113.53");
  assert.deepEqual(await registros("sem-loja"), ["entrada 203.0.113.53 plataforma"]);
});
