import { z } from "zod";

import { chaveDeIntegracoes } from "@/lib/security/secret-box";
import { informarPedidoDeFrete, type FalhaDoPedido } from "@/lib/yampi/pedido-de-frete";
import { lojaDoDonoYampi, passouDoTetoYampi, respostaYampi } from "@/lib/yampi/rota";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const corpo = z.strictObject({ numero: z.string().max(40) });

const RESPOSTA_DA_FALHA: Record<FalhaDoPedido, [status: number, frase: string]> = {
  numero_invalido: [400, "Digite só o número do pedido."],
  nao_cancelado: [400, "Esse pedido não está cancelado. Use um pedido de teste seu, já cancelado."],
  sem_conexao: [404, "Sem conexão com a Yampi."],
  nao_achado: [404, "Não achamos esse pedido na Yampi. Confira o número ou faça um pedido de teste novo e cancele."],
  sem_produto: [409, "Precisamos de um produto à venda, com estoque, na tela Produtos. Atualize os produtos e tente de novo."],
  sem_opcao: [409, "A Yampi não devolveu nenhuma opção de frete. Confira o frete configurado na Yampi."],
  recusou: [409, "A Yampi não aceitou calcular o frete com esse pedido. Tente com outro pedido de teste."],
  conexao_mudou: [409, "A conexão com a Yampi mudou no meio. Tente de novo."],
  credencial: [409, "A Yampi recusou o acesso. Cole o token e a chave de novo."],
  yampi_fora: [502, "A Yampi não respondeu agora. Tente de novo em instantes."],
};

/** POST /api/integracoes/yampi/pedido-de-teste — `{ numero }` confere e grava; vazio limpa. */
export async function POST(req: Request): Promise<Response> {
  const tenantId = await lojaDoDonoYampi(req, "yampi/pedido-de-teste");
  if (tenantId instanceof Response) return tenantId;
  if (!chaveDeIntegracoes()) return respostaYampi({ error: "indisponivel" }, 503);
  const teto = await passouDoTetoYampi(tenantId);
  if (teto) return teto;

  const lido = corpo.safeParse(await req.json().catch(() => null));
  if (!lido.success) return respostaYampi({ error: "Pedido inválido." }, 400);
  try {
    const r = await informarPedidoDeFrete(tenantId, lido.data.numero);
    if (r.ok) return respostaYampi({ salvo: r.salvo, opcoes: r.opcoes }, 200);
    const [status, error] = RESPOSTA_DA_FALHA[r.falha];
    return respostaYampi({ error }, status);
  } catch {
    // Só a loja: o erro do banco pode trazer a linha inteira.
    console.error(`[yampi/pedido-de-teste] ${tenantId}: não salvou`);
    return respostaYampi({ error: "Não foi possível salvar o pedido de teste." }, 500);
  }
}
