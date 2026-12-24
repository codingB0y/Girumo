import { receberCadastro } from "@/lib/modelos/cadastro-rota";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/p/site/cadastro: o WhatsApp deixado numa página-modelo. Contrato em `lib/modelos/cadastro-rota.ts`. */
export async function POST(req: Request): Promise<Response> {
  return receberCadastro(req);
}
