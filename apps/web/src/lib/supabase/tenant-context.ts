import "server-only";
import { cookies } from "next/headers";
import { getSupabaseAdmin, getSupabaseAnonForToken } from "@/lib/supabase/server";
import { IMPERSONATE_COOKIE, SESSION_COOKIE, actorOf, parseSession, readSignedSession, requestedTenantId, type SessionClaims } from "@/lib/auth";
import { MENSAGEM_BLOQUEIO, parseModulos, podeAcessar, type ModuloOpcional } from "@/lib/auth/modulos";
import { registrarUso } from "@/lib/auth/registro-de-acesso";
import { isSessionEnded } from "@/lib/auth/session-revocation-store";
import { COBRANCA_TRAVADA_NA_TROCA, travaDaCobranca } from "@/lib/billing/trava-na-troca";
import type { TenantRole } from "@/lib/permissions";

export type TenantContext = {
  /** De quem é o acesso: papel, loja, limite, o que a pessoa vê e edita. Para gravar o autor, `actorUserId`. */
  authUserId: string;
  /** Quem fez de verdade: o admin da Girumo na troca, a própria pessoa fora dela. É o que vai em `logs` e em toda coluna de autoria. */
  actorUserId: string;
  email: string | null;
  tenantId: string;
  role: TenantRole;
  /** Módulos opcionais liberados pelo dono. Só `seller` tem; os outros papéis vêm com []. */
  modules: ModuloOpcional[];
  /** O admin da Girumo que usa no lugar da pessoa. */
  impersonatedBy: string | null;
};

function getBearerToken(req: Request): string | null {
  const header = req.headers.get("authorization");
  if (!header) return null;
  const [scheme, token] = header.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token) return null;
  return token;
}

function getCookie(req: Request, name: string): string | null {
  const cookie = req.headers.get("cookie");
  if (!cookie) return null;

  for (const part of cookie.split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return decodeURIComponent(value.join("="));
  }

  return null;
}

/**
 * 401 de sessao que tambem APAGA o cookie.
 *
 * O middleware roda no Edge e so sabe conferir assinatura e prazo; a revogacao
 * — e todo o resto que precisa de banco — so e checada aqui. Um cookie revogado
 * passava no gate da pagina e morria em TODA chamada de API: a tela abria, o
 * painel ficava preso num erro generico e o F5 nao mudava nada, porque nada
 * mandava o navegador se livrar do cookie. Apagando-o junto do 401, a proxima
 * navegacao cai no /login sozinha, que e o que o usuario precisa fazer.
 *
 * Vale para o cookie legado apenas. O 401 de Bearer invalido nao passa por aqui:
 * derrubar a sessao de cookie por causa de um access token vencido tiraria o
 * usuario de uma sessao que ainda e valida.
 *
 * O `dz_impersonate` sai junto: sem sessao ele nao volta ao admin, e sobrando
 * mostraria o aviso da troca a quem entrasse depois neste navegador.
 */
async function sessionExpired(message: string): Promise<Response> {
  try {
    const jar = await cookies();
    jar.delete(SESSION_COOKIE);
    jar.delete(IMPERSONATE_COOKIE);
  } catch {
    // `cookies()` so e mutavel em route handler. Fora dele o 401 ja basta —
    // e virar 500 aqui seria pior que nao apagar.
  }
  return new Response(message, { status: 401 });
}

/**
 * Quem o pedido diz ser. O token vem antes do cookie, menos na troca que o dono do token começou: ali ele é só o que o navegador
 * do admin manda junto, e quem vale é o cookie, mesmo encerrado. Cair no token gravaria na loja do admin sob o aviso da loja do
 * cliente.
 */
export async function getTenantContext(req: Request): Promise<TenantContext> {
  const accessToken = getBearerToken(req);
  const supabase = getSupabaseAdmin();
  let authUserId: string | null = null;
  let email: string | null = null;
  let claims: SessionClaims | null = null;
  /** O cookie dura mais que a conta: depois de apagada, não há de quem registrar o acesso. */
  let contaExiste = true;

  const cookie = getCookie(req, SESSION_COOKIE);

  if (accessToken) {
    const authClient = getSupabaseAnonForToken(accessToken);
    const { data: userData, error: userError } = await authClient.auth.getUser(accessToken);

    if (userError || !userData.user) {
      throw new Response("Sessao Supabase invalida.", { status: 401 });
    }

    if ((await readSignedSession(cookie))?.impersonatedBy !== userData.user.id) {
      authUserId = userData.user.id;
      email = userData.user.email ?? null;
    }
  }

  if (!authUserId) {
    // O cookie legado vale 30 dias. A revogação é checada AQUI, e não no
    // middleware, porque o middleware roda em Edge e não tem banco — e é aqui
    // que os dados são servidos, então é aqui que a recusa importa.
    claims = await parseSession(cookie);
    if (!claims) throw await sessionExpired("Nao autenticado.");
    if (await isSessionEnded(claims)) {
      throw await sessionExpired("Sessao encerrada. Entre de novo.");
    }

    authUserId = claims.authUserId;

    const { data: userData } = await supabase.auth.admin.getUserById(authUserId);
    email = userData.user?.email ?? null;
    contaExiste = userData.user !== null;
  }

  const pedida = requestedTenantId(claims, req.headers);

  let query = supabase
    .from("memberships")
    .select("tenant_id, role, modules")
    .eq("user_id", authUserId)
    .not("accepted_at", "is", null)
    .order("created_at", { ascending: true })
    .limit(1);

  if (pedida) query = query.eq("tenant_id", pedida);

  const { data: memberships, error } = await query;
  const membership = memberships?.[0] as
    | { tenant_id: string; role: TenantRole; modules: unknown }
    | undefined;

  // Antes das recusas: quem não tem loja, ou não pode abrir esta tela, também acessou. Sem saber a loja, porque a consulta falhou
  // ou porque a pedida não é dela, fica para a próxima chamada: gravado com a errada, o registro do dia não teria conserto.
  if (!error && contaExiste && (membership || !pedida)) {
    registrarUso({ authUserId: claims?.impersonatedBy ?? authUserId, tenantId: membership?.tenant_id ?? null, headers: req.headers });
  }

  if (error || !membership) {
    throw new Response("Tenant nao encontrado ou sem permissao.", { status: 403 });
  }

  const { pathname } = new URL(req.url);

  // No lugar da loja, o admin vê a cobrança e não mexe nela, qualquer que seja o papel da pessoa. Vale para a rota de cobrança
  // criada amanhã. Em JSON porque é o `error` que as telas mostram.
  if (claims?.impersonatedBy && travaDaCobranca(pathname, req.method)) {
    throw Response.json({ error: COBRANCA_TRAVADA_NA_TROCA }, { status: 403 });
  }

  const modules = parseModulos(membership.modules);

  // Guard de módulo (spec acesso-vendedora §1). Para `seller`, rota fora do mapa
  // de `lib/auth/modulos.ts` é 403 — inclusive a criada amanhã. Os outros papéis
  // passam direto. `modules` é lido a cada request: o dono muda o acesso e vale
  // na próxima chamada dela, sem cache.
  if (!podeAcessar({ role: membership.role, modules }, pathname, req.method)) {
    throw new Response(MENSAGEM_BLOQUEIO, { status: 403 });
  }

  return {
    authUserId,
    actorUserId: claims ? actorOf(claims) : authUserId,
    email,
    tenantId: membership.tenant_id,
    role: membership.role,
    modules,
    impersonatedBy: claims?.impersonatedBy ?? null,
  };
}

export function assertBillingRole(ctx: TenantContext): void {
  if (ctx.role !== "owner" && ctx.role !== "admin") {
    throw new Response("Sem permissao para billing.", { status: 403 });
  }
}
