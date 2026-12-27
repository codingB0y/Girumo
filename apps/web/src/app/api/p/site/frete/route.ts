import { pelaFrente } from "@/lib/modelos/frente";
import { receberFrete } from "@/lib/modelos/frete/rota";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/p/site/frete: CEP e itens → opções com preço e prazo. Contrato em `lib/modelos/frete/rota.ts`. */
export async function POST(req: Request): Promise<Response> {
  return pelaFrente(req, (r) => receberFrete(r));
}
