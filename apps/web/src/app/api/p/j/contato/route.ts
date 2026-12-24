import { receberContato } from "@/lib/jornada/coletor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/p/j/contato: envio de formulário que a loja ligou. Sempre 204. Contrato em `lib/jornada/coletor.ts`. */
export async function POST(req: Request): Promise<Response> {
  return receberContato(req);
}
