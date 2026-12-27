import { pelaFrente } from "@/lib/modelos/frente";
import { receberSacola } from "@/lib/modelos/sacola/rota";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/p/site/sacola: preço, estoque e link de pagamento dos SKUs da sacola. Contrato em `lib/modelos/sacola/rota.ts`. */
export async function POST(req: Request): Promise<Response> {
  return pelaFrente(req, (r) => receberSacola(r));
}
