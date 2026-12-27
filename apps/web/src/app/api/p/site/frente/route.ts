import { responderLista } from "@/lib/modelos/lista-da-frente";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/p/site/frente: os endereços que o site da loja, na frente do domínio, busca na Girumo. Contrato em `lib/modelos/lista-da-frente.ts`. */
export async function GET(req: Request): Promise<Response> {
  return responderLista(req);
}
