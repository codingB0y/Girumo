import "server-only";

/**
 * Desliga a Jornada da loja encerrada, como o interruptor do admin: sem isto a loja continuaria sendo lida e poderia
 * seguir mandando contatos de clientes ao Google e à Meta. A Meta e o WhatsApp saem à parte (`encerrarLoja`). Melhor
 * esforço: nunca lança, e cada passo é tentado mesmo que outro falhe.
 */
import { invalidarSiteDaLoja } from "@/lib/modelos/cache";
import { esquecerJornada } from "@/lib/stores/jornada-sites";
import { setJourneyEnabled } from "@/lib/stores/tenant-settings";

export const DEPS = {
  desligar: (tenantId: string): Promise<void> => setJourneyEnabled(tenantId, false),
  esquecer: esquecerJornada,
  /** `revalidateTag` lança fora de uma requisição do Next. */
  invalidar: (tenantId: string): void => invalidarSiteDaLoja(tenantId),
};
export type DepsDoDesligar = typeof DEPS;

/** Falso = algum passo falhou; o console diz qual. */
export async function desligarJornada(tenantId: string, deps: DepsDoDesligar = DEPS): Promise<boolean> {
  let tudo = true;
  for (const passo of [deps.desligar, deps.esquecer, deps.invalidar]) {
    try {
      await passo(tenantId);
    } catch (e) {
      tudo = false;
      console.error(`[jornada] ${tenantId}: não desligou por inteiro: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return tudo;
}
