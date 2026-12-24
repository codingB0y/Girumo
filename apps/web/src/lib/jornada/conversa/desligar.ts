import "server-only";

/**
 * Desliga na Zernio todos os números da loja que perdeu o direito a eles (liberação retirada, Jornada desligada, loja
 * encerrada): cada um é cobrado enquanto existir lá. Melhor esforço: nunca lança, para não travar quem chamou. O que não
 * saiu continua na tabela, e a conferência do cron tenta de novo.
 */
import { zernioApiKey } from "@/lib/ig/segredos";
import { apagarNumero, numerosDaLoja } from "@/lib/stores/jornada-whatsapp";

import { motivoDoErro } from "./acertar";
import { clienteDoWhatsapp, type ClienteDoWhatsapp } from "./zernio";

export const DEPS = {
  numeros: numerosDaLoja,
  apagar: apagarNumero,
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
    const api = deps.cliente();
    if (!api) throw new Error("sem chave");
    let todos = true;
    for (const n of numeros) {
      try {
        await api.desligar(n.perfil);
        await deps.apagar(tenantId, n.id);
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
