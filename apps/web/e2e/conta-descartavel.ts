import { randomBytes } from "node:crypto";

import { request as novoRequest } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { ehBancoDeTeste } from "./banco-de-teste";
import { BASE_URL, ESTADO_LOGADO } from "./caminhos";
import { TEM_CREDENCIAIS } from "./sessao-helpers";

/**
 * Uma conta só deste teste, para os specs que trocam senha: com a do usuário de QA, a troca derrubaria os outros specs e
 * deixaria a senha do ambiente errada. A senha é aleatória e morre com a conta.
 */
export const URL_SUPABASE = process.env.E2E_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
const CHAVE_SERVICE_ROLE = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";

export const TEM_CONTA_DESCARTAVEL =
  TEM_CREDENCIAIS && Boolean(URL_SUPABASE && CHAVE_SERVICE_ROLE) && ehBancoDeTeste(URL_SUPABASE);
export const MOTIVO_SEM_CONTA = "Precisa do usuário de QA (E2E_EMAIL/E2E_PASSWORD) e da service role do banco de teste, dev ou local.";

const PREFIXO = "e2e-senha-";
const UMA_HORA_MS = 3_600_000;

export type ContaDescartavel = { userId: string; email: string; senha: string };

export const senhaSorteada = () => randomBytes(18).toString("base64url");

export function bancoDeTeste(): SupabaseClient {
  return createClient(URL_SUPABASE, CHAVE_SERVICE_ROLE, { auth: { autoRefreshToken: false, persistSession: false } });
}

async function lojaDeQa(): Promise<string> {
  const api = await novoRequest.newContext({ baseURL: BASE_URL, storageState: ESTADO_LOGADO });
  try {
    const { tenantId } = (await (await api.get("/api/auth/me")).json()) as { tenantId?: string | null };
    if (!tenantId) throw new Error("o usuário de QA não tem loja");
    return tenantId;
  } finally {
    await api.dispose();
  }
}

/** Admin da loja de QA, para abrir a aba Conta. Varre antes o que uma rodada interrompida deixou há mais de uma hora. */
export async function criarConta(banco: SupabaseClient): Promise<ContaDescartavel> {
  const { data: velhas, error: erroLista } = await banco.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (erroLista) throw new Error(`listUsers: ${erroLista.message}`);
  for (const user of velhas.users) {
    if (user.email?.startsWith(PREFIXO) && Date.parse(user.created_at) < Date.now() - UMA_HORA_MS) await apagarConta(banco, user.id);
  }

  const tenantId = await lojaDeQa();
  const email = `${PREFIXO}${Date.now()}-${randomBytes(3).toString("hex")}@girumo.test`;
  const senha = senhaSorteada();
  const { data, error } = await banco.auth.admin.createUser({ email, password: senha, email_confirm: true });
  if (error || !data.user) throw new Error(`createUser: ${error?.message ?? "sem usuário"}`);
  const { error: erroMembro } = await banco.from("memberships").insert({
    tenant_id: tenantId,
    user_id: data.user.id,
    role: "admin",
    invited_email: email,
    accepted_at: new Date().toISOString(),
  });
  if (erroMembro) {
    await banco.auth.admin.deleteUser(data.user.id);
    throw new Error(`membership: ${erroMembro.message}`);
  }
  return { userId: data.user.id, email, senha };
}

/** A adesão cai junto, pela FK; o corte de sessão não tem uma. */
export async function apagarConta(banco: SupabaseClient, userId: string): Promise<void> {
  const { error: erroDoCorte } = await banco.from("session_revocations").delete().eq("auth_user_id", userId);
  if (erroDoCorte) throw new Error(`session_revocations: ${erroDoCorte.message}`);
  const { error } = await banco.auth.admin.deleteUser(userId);
  if (error) throw new Error(`deleteUser: ${error.message}`);
}
