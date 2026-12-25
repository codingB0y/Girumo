import "server-only";

import { abrir, chaveDeIntegracoes } from "@/lib/security/secret-box";
import { contextoDoToken, desconectarConexao, type ConexaoBling } from "@/lib/stores/bling-conexoes";

import { credenciaisBling, revogarToken } from "./oauth";

/**
 * Desconecta a loja. Primeiro o banco (tokens apagados, `desconectada`, trava solta), depois a revogação no Bling, que é
 * melhor esforço: sem ela a desconexão já vale aqui. Pedidos, contatos e vendas importadas ficam. Falso = não havia conexão.
 */
export async function desconectarBling(tenantId: string): Promise<boolean> {
  const anterior = await desconectarConexao(tenantId);
  if (!anterior) return false;
  await revogarAnterior(tenantId, anterior);
  return true;
}

/** Sem variáveis, sem token ou cifra que não abre: só pula a revogação (a mensagem do secret-box é fixa). */
async function revogarAnterior(tenantId: string, anterior: ConexaoBling): Promise<void> {
  const credenciais = credenciaisBling();
  const chave = chaveDeIntegracoes();
  if (!credenciais || !chave || !anterior.refreshTokenEnc) return;
  try {
    const refresh = abrir(anterior.refreshTokenEnc, contextoDoToken(tenantId, "refresh"), chave);
    await revogarToken(refresh, credenciais);
  } catch (e) {
    console.warn(`[bling/desconectar] ${tenantId}: revogação pulada (${(e as Error).message})`);
  }
}
