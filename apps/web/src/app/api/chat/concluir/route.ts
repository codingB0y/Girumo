import { concluir } from "@/lib/chat/api-publica";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/chat/concluir: o único pedido com dado pessoal. Sem sessão por natureza (quem chama é a
 * conversa, de dentro do iframe). Conferências, tetos e contrato em `lib/chat/api-publica.ts`.
 */
export async function POST(req: Request): Promise<Response> {
  return concluir(req);
}
