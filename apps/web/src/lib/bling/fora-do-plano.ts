import "server-only";

import { tamanhoQueFalta } from "@/lib/billing/fora-do-plano";
import type { TamanhoQueFalta } from "@/lib/billing/fora-do-plano-texto";
import { lerConexao } from "@/lib/stores/bling-conexoes";

/**
 * A trava do Bling: só para quem o plano não dá E não tem conexão. Quem já conectou (mesmo pedindo para reconectar)
 * segue como antes. Erro de leitura lança.
 */
export async function blingForaDoPlano(tenantId: string): Promise<TamanhoQueFalta | null> {
  const falta = await tamanhoQueFalta(tenantId, "bling");
  if (!falta) return null;
  const conexao = await lerConexao(tenantId);
  return conexao && conexao.status !== "desconectada" ? null : falta;
}
