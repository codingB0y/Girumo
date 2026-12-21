import { iniciarDaRota } from "@/lib/google-ads/rotas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/integracoes/google-ads/conectar — começa o OAuth do Google Ads. A regra mora em `lib/google-ads/rotas`. */
export async function POST(req: Request): Promise<Response> {
  return iniciarDaRota(req);
}
