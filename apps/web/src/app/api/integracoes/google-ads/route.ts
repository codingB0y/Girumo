import { apagarConexaoDaRota, estadoDaRota } from "@/lib/google-ads/rotas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/integracoes/google-ads — estado da conexão. Nunca devolve token. */
export async function GET(req: Request): Promise<Response> {
  return estadoDaRota(req);
}

/** DELETE /api/integracoes/google-ads — revoga no Google e apaga a conexão. */
export async function DELETE(req: Request): Promise<Response> {
  return apagarConexaoDaRota(req);
}
