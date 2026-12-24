import { criar, listar } from "@/lib/jornada/codigos-de-anuncio-servidor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Os códigos da loja com as vendas de cada um, e os anúncios já lidos (`?busca=`) para escolher. */
export async function GET(req: Request): Promise<Response> {
  return listar(req);
}

/** Cria o código de um anúncio; o servidor sorteia. */
export async function POST(req: Request): Promise<Response> {
  return criar(req);
}
