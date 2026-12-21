import { retornoDaRota } from "@/lib/google-ads/rotas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/integracoes/google-ads/retorno — volta do Google (sem sessão; state + cookie). Sempre 302. */
export async function GET(req: Request): Promise<Response> {
  return retornoDaRota(req);
}
