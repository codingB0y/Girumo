/**
 * O que a tela pergunta antes de se desenhar: a loja tem a Jornada? Sem import nenhum, de propósito: entra no pacote de
 * toda loja, também das desligadas, que não devem baixar o funil.
 */
export type EstadoDaTela = { enabled: false } | { enabled: true; temVisita: boolean; whatsapp?: true };

export function ehEstadoDaJornada(v: unknown): v is EstadoDaTela {
  if (typeof v !== "object" || v === null) return false;
  const e = v as { enabled?: unknown; temVisita?: unknown };
  return e.enabled === false || (e.enabled === true && typeof e.temVisita === "boolean");
}

const PRAZO_MS = 5_000;

/** Erro, corpo torto ou demora valem desligada, com `falhou` para o "Tentar de novo" perguntar outra vez. */
export async function perguntarEstado(
  buscar: (url: string, init?: RequestInit) => Promise<Response> = fetch,
  prazoMs = PRAZO_MS,
): Promise<{ estado: EstadoDaTela; falhou: boolean }> {
  try {
    const resposta = await buscar("/api/jornada/status", { cache: "no-store", signal: AbortSignal.timeout(prazoMs) });
    if (resposta.ok) {
      const corpo: unknown = await resposta.json();
      if (ehEstadoDaJornada(corpo)) return { estado: corpo, falhou: false };
    }
  } catch {
    // Rede ou prazo: cai no mesmo lugar.
  }
  return { estado: { enabled: false }, falhou: true };
}
