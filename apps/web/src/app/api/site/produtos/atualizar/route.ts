import { chaveDeIntegracoes } from "@/lib/security/secret-box";
import { atualizarProdutosDaLoja } from "@/lib/yampi/produtos";
import { lojaDosProdutos } from "@/lib/yampi/produtos-rota";
import { depsDeProdutos } from "@/lib/yampi/produtos-servidor";
import { respostaYampi } from "@/lib/yampi/rota";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Até 10 páginas, parando de pedir página nova em 120 s. */
export const maxDuration = 300;

/** Entre duas atualizações da mesma loja pelo botão (o limite da Yampi é dividido entre todas). */
const INTERVALO_MINIMO_MS = 2 * 60_000;

/** POST /api/site/produtos/atualizar — o botão "Atualizar agora". */
export async function POST(req: Request): Promise<Response> {
  const loja = await lojaDosProdutos(req, "campaign:edit");
  if (loja instanceof Response) return loja;
  if (!chaveDeIntegracoes()) return respostaYampi({ error: "Integração indisponível." }, 503);
  try {
    const r = await atualizarProdutosDaLoja(loja.tenantId, depsDeProdutos, { intervaloMinimoMs: INTERVALO_MINIMO_MS });
    if (r.resultado === "sem_conexao") return respostaYampi({ error: "Conecte a Yampi em Integrações." }, 409);
    if (r.resultado === "ocupado") {
      return respostaYampi({ error: "Os produtos estão sendo atualizados ou acabaram de ser. Tente em 2 minutos." }, 429);
    }
    if (r.resultado === "erro") return respostaYampi({ error: "Não foi possível atualizar os produtos." }, 502);
    return respostaYampi({ parcial: r.resultado === "parcial", lidos: r.lidos, pulados: r.pulados }, 200);
  } catch (e) {
    console.error(`[site/produtos] atualizar, loja ${loja.tenantId}: ${e instanceof Error ? e.name : "erro"}`);
    return respostaYampi({ error: "Não foi possível atualizar os produtos." }, 500);
  }
}
