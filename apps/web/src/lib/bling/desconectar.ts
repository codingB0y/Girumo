import "server-only";

import { abrir, chaveDeIntegracoes } from "@/lib/security/secret-box";
import { contextoDoToken, desconectarConexao, type ConexaoBling } from "@/lib/stores/bling-conexoes";

import { credenciaisBling, revogarToken } from "./oauth";

/**
 * Desconecta a loja. Primeiro o banco (tokens apagados, `desconectada`, trava solta), depois a revogação no Bling, que é
 * melhor esforço: sem ela a desconexão já vale aqui. Pedidos, contatos e vendas importadas ficam. Nulo = não havia conexão.
 * `revogada: false` = o acesso pode ter ficado liberado lá, e aqui não há mais com o que tirar.
 */
export async function desconectarBling(tenantId: string): Promise<{ revogada: boolean } | null> {
  const anterior = await desconectarConexao(tenantId);
  return anterior && { revogada: await revogarAnterior(tenantId, anterior) };
}

/** Sem variáveis ou com cifra que não abre: só pula a revogação (a mensagem do secret-box é fixa). */
async function revogarAnterior(tenantId: string, anterior: ConexaoBling): Promise<boolean> {
  if (!anterior.refreshTokenEnc) return true;
  const credenciais = credenciaisBling();
  const chave = chaveDeIntegracoes();
  if (!credenciais || !chave) return false;
  try {
    const refresh = abrir(anterior.refreshTokenEnc, contextoDoToken(tenantId, "refresh"), chave);
    return await revogarToken(refresh, credenciais);
  } catch (e) {
    console.warn(`[bling/desconectar] ${tenantId}: revogação pulada (${(e as Error).message})`);
    return false;
  }
}
