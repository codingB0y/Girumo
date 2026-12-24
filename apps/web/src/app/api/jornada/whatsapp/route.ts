import { desligar, estado } from "@/lib/jornada/conversa/rotas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/jornada/whatsapp: os números do atendimento e a situação de cada um. A loja sai da sessão. */
export async function GET(req: Request): Promise<Response> {
  return estado(req);
}

/** DELETE { id }: desliga um número na Zernio. As conversas já contadas ficam. */
export async function DELETE(req: Request): Promise<Response> {
  return desligar(req);
}
