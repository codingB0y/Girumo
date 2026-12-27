import { pelaFrente } from "@/lib/modelos/frente";
import { verQuemViu } from "@/lib/modelos/vistos/rota";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/p/site/vistos: quantas pessoas viram o produto da página. Contrato em `lib/modelos/vistos/rota.ts`. */
export async function GET(req: Request): Promise<Response> {
  return pelaFrente(req, (r) => verQuemViu(r));
}
