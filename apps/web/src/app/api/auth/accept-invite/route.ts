import { abrirSessao } from "@/lib/auth/abrir-sessao";
import { abrirConvite, aceitarConvite } from "@/lib/auth/convite-da-loja";
import { checkLegalVersion, clientIpFromHeaders, userAgentFromHeaders } from "@/lib/legal-acceptance";
import { MINIMO_DA_SENHA } from "@/lib/painel/conta";
import { recusarOutroSite } from "@/lib/security/outro-site";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/auth/accept-invite — quem ganhou a loja pelo admin cria a senha, aceita os termos e entra.
 *
 * O código vem no `Authorization`, que o relatório de erros já filtra. Sem um convite que vale, a resposta é sempre a mesma,
 * seja qual for o corpo.
 */
export async function POST(req: Request): Promise<Response> {
  const recusa = recusarOutroSite(req, "convite da loja");
  if (recusa) return recusa;
  const falhou = (error: string, status: number, extra = {}) => Response.json({ error, ...extra }, { status });

  // Lido antes, mas só olhado depois do convite: nada espera entre conferir e gravar.
  const corpo = (await req.json().catch(() => null)) as { name?: unknown; password?: unknown; legalVersion?: unknown } | null;

  const convite = await abrirConvite(/^bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "")?.[1] ?? null);
  if ("error" in convite) return falhou(convite.error, convite.status);

  const name = typeof corpo?.name === "string" ? corpo.name.trim() : "";
  if (!name) return falhou("Escreva o seu nome.", 400);
  const password = corpo?.password;
  if (typeof password !== "string" || password.length < MINIMO_DA_SENHA) {
    return falhou(`A senha precisa de pelo menos ${MINIMO_DA_SENHA} caracteres.`, 400);
  }
  const legal = checkLegalVersion(corpo?.legalVersion);
  if (!legal.ok) return falhou(legal.error, legal.status, { code: legal.code });

  const entrou = await aceitarConvite(convite, {
    name,
    password,
    legalVersion: legal.version,
    ip: clientIpFromHeaders(req.headers),
    userAgent: userAgentFromHeaders(req.headers),
  });
  if ("error" in entrou) return falhou(entrou.error, entrou.status);

  const tenantId = convite.lojas[0];
  await abrirSessao(req, convite.authUserId, tenantId);
  return Response.json({ tenantId, ...entrou });
}
