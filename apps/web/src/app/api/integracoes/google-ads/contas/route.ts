import { listarContasDaRota } from "@/lib/google-ads/rotas-contas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/integracoes/google-ads/contas — as contas de anúncios que o login conectado alcança. */
export async function GET(req: Request): Promise<Response> {
  return listarContasDaRota(req);
}
