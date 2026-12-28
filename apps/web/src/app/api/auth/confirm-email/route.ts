import { after } from "next/server";

import { confirmarTrocaDeEmail } from "@/lib/auth/troca-de-email";
import { recusarOutroSite } from "@/lib/security/outro-site";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/auth/confirm-email — o botão dos dois links da troca de e-mail.
 *
 * O link pode ser aberto em outro aparelho: não pede sessão, não abre uma e não mexe em cookie. O código vem no `Authorization`,
 * que o relatório de erros já filtra, e não no corpo.
 */
export async function POST(req: Request): Promise<Response> {
  const recusa = recusarOutroSite(req, "troca de e-mail");
  if (recusa) return recusa;

  const codigo = /^bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "")?.[1] ?? null;
  const feito = await confirmarTrocaDeEmail(codigo, (tarefa) => after(tarefa));
  if ("error" in feito) return Response.json({ error: feito.error }, { status: feito.status });
  return Response.json({ ok: true, ...feito });
}
