import { hasPermission } from "@/lib/permissions";
import { lerEstadoDosProdutos } from "@/lib/stores/store-product-sync";
import { listarProdutosDoPainel } from "@/lib/stores/store-products";
import { conexaoYampiAtiva } from "@/lib/yampi/conexao";
import { lojaDosProdutos } from "@/lib/yampi/produtos-rota";
import { respostaYampi } from "@/lib/yampi/rota";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/site/produtos — a tela Produtos. O custo só vai para dono e administrador. */
export async function GET(req: Request): Promise<Response> {
  const loja = await lojaDosProdutos(req, null);
  if (loja instanceof Response) return loja;
  try {
    const [produtos, estado, conexao] = await Promise.all([
      listarProdutosDoPainel(loja.tenantId, { verCusto: hasPermission(loja.role, "product:cost") }),
      lerEstadoDosProdutos(loja.tenantId),
      conexaoYampiAtiva(loja.tenantId),
    ]);
    return respostaYampi(
      {
        conectada: conexao !== null,
        atualizacao: {
          atualizadoEm: estado?.completedAt ?? null,
          emAndamento: Boolean(estado?.roundStartedAt),
          pulados: estado?.pulados ?? 0,
          erro: estado?.lastError ?? null,
        },
        produtos,
      },
      200,
    );
  } catch (e) {
    console.error(`[site/produtos] loja ${loja.tenantId}: ${e instanceof Error ? e.name : "erro"}`);
    return respostaYampi({ error: "Não foi possível ler os produtos." }, 500);
  }
}
