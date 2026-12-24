import { conectar } from "@/lib/jornada/conversa/rotas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Até seis chamadas à Zernio, uma depois da outra. */
export const maxDuration = 60;

/** POST { chave, entendiAsListas: true }: o endereço da Zernio para onde o navegador vai. Só loja liberada e `settings:connection`. */
export async function POST(req: Request): Promise<Response> {
  return conectar(req);
}
