import { escolherContaDaRota } from "@/lib/google-ads/rotas-contas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** PUT /api/integracoes/google-ads/conta — grava a conta de anúncios escolhida, depois de conferir no Google. */
export async function PUT(req: Request): Promise<Response> {
  return escolherContaDaRota(req);
}
