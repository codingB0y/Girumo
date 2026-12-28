import { after } from "next/server";
import { mandarLinkDeRecuperacao } from "@/lib/auth/link-de-recuperacao";
import { recusarOutroSite } from "@/lib/security/outro-site";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EMAIL_VALIDO = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
/** O maior endereço que um servidor de e-mail aceita. */
const MAIOR_EMAIL = 254;

/** POST /api/auth/forgot-password — a resposta é a mesma, e no mesmo tempo, com ou sem conta: o trabalho vai depois dela. */
export async function POST(req: Request) {
  const recusa = recusarOutroSite(req, "esqueci a senha");
  if (recusa) return recusa;

  const corpo = (await req.json().catch(() => null)) as { email?: unknown } | null;
  const email = typeof corpo?.email === "string" ? corpo.email.trim().toLowerCase() : "";
  if (email.length > MAIOR_EMAIL || !EMAIL_VALIDO.test(email)) return Response.json({ error: "E-mail inválido." }, { status: 400 });

  after(async () => {
    try {
      await mandarLinkDeRecuperacao(email);
    } catch (erro) {
      console.error("[auth] esqueci a senha: falhou:", erro instanceof Error ? erro.name : "erro desconhecido");
    }
  });
  return Response.json({ ok: true });
}
