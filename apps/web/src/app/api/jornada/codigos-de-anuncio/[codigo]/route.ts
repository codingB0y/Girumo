import { mudar } from "@/lib/jornada/codigos-de-anuncio-servidor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Troca o anúncio ou a mensagem, arquiva ou desarquiva. O código em si não muda. */
export async function PATCH(req: Request, { params }: { params: Promise<{ codigo: string }> }): Promise<Response> {
  return mudar(req, (await params).codigo);
}
