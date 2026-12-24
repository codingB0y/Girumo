import { receberAviso } from "@/lib/jornada/conversa/receber";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** A resposta sai em até 4 s; o resto é do `after()`, que liga a conversa e repete se o banco engasgar. */
export const maxDuration = 30;

/** POST /api/whatsapp/aviso: o aviso de mensagem do WhatsApp do atendimento. Tudo em `lib/jornada/conversa/receber.ts`. */
export async function POST(req: Request): Promise<Response> {
  return receberAviso(req);
}
