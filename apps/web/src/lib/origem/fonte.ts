/**
 * A fonte da visita na URL. Puro e sem import: entra no pacote do carregador do chat.
 */

/** Parâmetros de URL que dizem de onde veio a visita, em ordem de preferência: o primeiro com valor vence. */
export const PARAMETROS_DA_FONTE = ["utm_source", "src", "source", "origem"] as const;

/** A fonte declarada na URL (aparada, cortada em `max`), ou `null`. */
export function fonteDaBusca(busca: URLSearchParams, max: number): string | null {
  for (let i = 0; i < PARAMETROS_DA_FONTE.length; i++) {
    const v = (busca.get(PARAMETROS_DA_FONTE[i]) || "").trim();
    if (v) return v.slice(0, max);
  }
  return null;
}
