import "server-only";

/**
 * Desliga todos os números da loja que perdeu o direito a eles (liberação retirada, Jornada desligada, loja encerrada):
 * cada um é cobrado enquanto existir na Zernio. Melhor esforço: nunca lança, para não travar quem chamou. A linha vira
 * `cancelada` antes da Zernio, e é por ela que a conferência do cron repete até confirmar.
 */
import { zernioApiKey } from "@/lib/ig/segredos";
import { cancelarNumero, numerosDaLoja, tirarLiberacao } from "@/lib/stores/jornada-whatsapp";

import { motivoDoErro } from "./acertar";
import { clienteDoWhatsapp, type ClienteDoWhatsapp } from "./zernio";

export const DEPS = {
  numeros: numerosDaLoja,
  cancelar: cancelarNumero,
  cliente: (): Pick<ClienteDoWhatsapp, "desligar"> | null => {
    const apiKey = zernioApiKey();
    return apiKey ? clienteDoWhatsapp({ apiKey }) : null;
  },
};
export type DepsDoDesligar = typeof DEPS;

/** Falso = algum número pode ter ficado na Zernio. */
export async function desligarWhatsapp(tenantId: string, deps: DepsDoDesligar = DEPS): Promise<boolean> {
  try {
    const numeros = await deps.numeros(tenantId);
    if (!numeros.length) return true;
    for (const n of numeros) await deps.cancelar(tenantId, n.id);
    const api = deps.cliente();
    if (!api) throw new Error("sem chave");
    let todos = true;
    for (const n of numeros) {
      try {
        await api.desligar(n.perfil);
      } catch (e) {
        todos = false;
        console.error(`[jornada/whatsapp] ${tenantId}: número ${n.id} não desligou: ${motivoDoErro(e)}`);
      }
    }
    return todos;
  } catch (e) {
    console.error(`[jornada/whatsapp] ${tenantId}: não desligou: ${motivoDoErro(e)}`);
    return false;
  }
}

/** Loja encerrada: a liberação sai junto, senão a loja suspensa ligaria de novo. */
export async function encerrarWhatsapp(tenantId: string): Promise<boolean> {
  try {
    await tirarLiberacao(tenantId);
  } catch (e) {
    console.error(`[jornada/whatsapp] ${tenantId}: a liberação ficou: ${motivoDoErro(e)}`);
  }
  return desligarWhatsapp(tenantId);
}
