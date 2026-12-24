import { volta } from "@/lib/jornada/conversa/rotas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** GET /api/jornada/whatsapp/volta: a volta da conexão. O `state` prende à loja, à pessoa e ao número. */
export async function GET(req: Request): Promise<Response> {
  return volta(req);
}
