import { ativarGoogleAdsDaRota } from "@/lib/chat/google-ads-ativar";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Contexto = { params: Promise<{ id: string }> };

/** POST /api/chat-do-site/[id]/google-ads/ativar — cria a ação de conversão e grava conta e ação no chat. */
export async function POST(req: Request, { params }: Contexto): Promise<Response> {
  return ativarGoogleAdsDaRota(req, (await params).id);
}
