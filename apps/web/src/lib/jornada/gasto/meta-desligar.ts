import "server-only";

/**
 * Desliga a conexão da Meta quando a loja perde o direito a ela (Jornada desligada, loja encerrada): cada conexão é
 * cobrada enquanto existir na Zernio. Melhor esforço: nunca lança, para não travar quem chamou. Se a Zernio não
 * responder, a linha fica (é por ela que se tenta de novo) e o sino sai.
 */
import { zernioApiKey } from "@/lib/ig/segredos";
import { apagarAvisoDaMeta, apagarConexaoDaMeta, conexaoDaMeta } from "@/lib/stores/jornada-gasto-meta";
import { pararPublicosDaMeta } from "@/lib/stores/jornada-publicos";

import { clienteDeAnuncios, type ClienteDeAnuncios } from "./meta-zernio";

export const DEPS = {
  conexao: conexaoDaMeta,
  pararPublicos: pararPublicosDaMeta,
  cliente: (): Pick<ClienteDeAnuncios, "desconectar"> | null => {
    const apiKey = zernioApiKey();
    return apiKey ? clienteDeAnuncios({ apiKey }) : null;
  },
  apagarConexao: apagarConexaoDaMeta,
  apagarAviso: apagarAvisoDaMeta,
};
export type DepsDoDesligar = typeof DEPS;

/** Falso = a conexão pode ter ficado na Zernio. */
export async function desligarMeta(tenantId: string, deps: DepsDoDesligar = DEPS): Promise<boolean> {
  try {
    const conexao = await deps.conexao(tenantId);
    if (!conexao) return true;
    // Antes da Zernio: se ela não responder, a conexão sobra, e por ela não pode ir mais ninguém.
    await deps.pararPublicos(tenantId).catch((e) => console.error(`[jornada/meta] ${tenantId}: não parou os públicos: ${(e as Error).message}`));
    try {
      const api = deps.cliente();
      if (!api) throw new Error("sem chave");
      await api.desconectar(conexao.perfil);
    } catch (e) {
      console.error(`[jornada/meta] ${tenantId}: não desligou na Zernio: ${(e as Error).message}`);
      await deps.apagarAviso(tenantId);
      return false;
    }
    await deps.apagarConexao(tenantId);
    return true;
  } catch (e) {
    console.error(`[jornada/meta] ${tenantId}: não desligou: ${(e as Error).message}`);
    return false;
  }
}
