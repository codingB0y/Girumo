import { configuracao } from "@/lib/jornada/coletor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/p/j/c/<chave>: configuração pública da etiqueta, com CORS aberto. Contrato em `lib/jornada/coletor.ts`. */
export async function GET(req: Request, { params }: { params: Promise<{ chave: string }> }): Promise<Response> {
  return configuracao(req, (await params).chave);
}
