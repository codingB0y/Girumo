import { abrir } from "@/lib/chat/api-publica";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/chat/sessao: a primeira resposta da visita. Sem sessão por natureza (quem chama é a conversa,
 * de dentro do iframe). Conferências, tetos e contrato em `lib/chat/api-publica.ts`.
 */
export async function POST(req: Request): Promise<Response> {
  return abrir(req);
}
