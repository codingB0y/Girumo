import { receberPacote } from "@/lib/jornada/coletor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/p/j: os eventos da etiqueta da Jornada. Sempre 204. Guardas e contrato em `lib/jornada/coletor.ts`. */
export async function POST(req: Request): Promise<Response> {
  return receberPacote(req);
}
