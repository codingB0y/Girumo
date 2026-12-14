/**
 * Avisos à página do cliente quando a conversa qualifica (PR 6): pixel do Meta da loja, evento do DOM e
 * `dataLayer`. O `fbq` pode não existir, ser a fila do snippet (`fbq.queue`) ou estar bloqueado por adblock:
 * nada aqui lança. A janela vem por parâmetro (o teste passa uma falsa).
 */

export type JanelaDoPixel = {
  fbq?: unknown;
  dataLayer?: unknown;
  CustomEvent?: unknown;
  document: { dispatchEvent(e: unknown): boolean };
};

export type Qualificado = { evento: string; etiqueta: string | null; codigo: string | null; pixel: boolean };

type Fbq = (...args: unknown[]) => unknown;

function fbqDe(w: JanelaDoPixel): Fbq | null {
  try {
    const f = w.fbq;
    return typeof f === "function" ? (f as Fbq) : null;
  } catch {
    return null; // getter hostil do site
  }
}

/**
 * `Lead` com o `eventID` da sessão (o mesmo do CAPI) só quando a loja ligou o pixel do navegador
 * (`pixel: true`) e o `fbq` existe. O evento `girumo:lead` e o `dataLayer` saem sempre.
 * Devolve se o `fbq` foi chamado (é o `lead` da mensagem `pixel`).
 */
export function avisarLead(w: JanelaDoPixel, m: Qualificado): boolean {
  let lead = false;
  const fbq = fbqDe(w);
  if (m.pixel && fbq) {
    try {
      fbq("track", "Lead", m.etiqueta ? { content_name: m.etiqueta } : {}, { eventID: m.evento });
      lead = true;
    } catch {
      // Pixel quebrado no site: o CAPI do servidor ainda conta.
    }
  }
  const detalhe = { evento: m.evento, etiqueta: m.etiqueta, codigo: m.codigo };
  try {
    const Evento = w.CustomEvent as (new (tipo: string, init: { detail: unknown }) => unknown) | undefined;
    if (typeof Evento === "function") w.document.dispatchEvent(new Evento("girumo:lead", { detail: detalhe }));
  } catch {
    // Ouvinte do site lançou: problema dele.
  }
  try {
    const camada = w.dataLayer as { push?: unknown } | undefined;
    if (camada && typeof camada.push === "function") {
      (camada.push as (x: unknown) => unknown).call(camada, {
        event: "girumo_lead",
        girumo_evento: m.evento,
        girumo_etiqueta: m.etiqueta,
        girumo_codigo: m.codigo,
      });
    }
  } catch {
    // GTM ausente ou quebrado.
  }
  return lead;
}

/** `Contact` no clique do WhatsApp, quando o pixel do navegador está ligado. */
export function avisarContato(w: JanelaDoPixel): void {
  const fbq = fbqDe(w);
  if (!fbq) return;
  try {
    fbq("track", "Contact");
  } catch {
    // Idem.
  }
}

/**
 * A conversa terminou num final de quem para: `girumo:parou` no `document` e `girumo_parou` no `dataLayer`,
 * só com o id do fim. Nenhum dado da visita e nenhuma chamada ao `fbq`: o que fazer com o aviso é do site.
 */
export function avisarParada(w: JanelaDoPixel, fim: string): void {
  try {
    const Evento = w.CustomEvent as (new (tipo: string, init: { detail: unknown }) => unknown) | undefined;
    if (typeof Evento === "function") w.document.dispatchEvent(new Evento("girumo:parou", { detail: { fim } }));
  } catch {
    // Ouvinte do site lançou: problema dele.
  }
  try {
    const camada = w.dataLayer as { push?: unknown } | undefined;
    if (camada && typeof camada.push === "function") {
      (camada.push as (x: unknown) => unknown).call(camada, { event: "girumo_parou", girumo_fim: fim });
    }
  } catch {
    // GTM ausente ou quebrado.
  }
}
