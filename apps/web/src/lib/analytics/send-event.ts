/**
 * Envio de um evento das páginas públicas, do lado do navegador.
 *
 * Sem cookie e sem nada que dure: a visita é um número aleatório que mora na memória da
 * página e no `sessionStorage` (some quando a aba fecha). O evento leva só o que está
 * aqui — nunca texto digitado.
 *
 * `sendBeacon` e não `fetch`: o toque num link navega para outro lugar na mesma hora, e o
 * navegador cancela requisição pendente ao sair da página. Medir nunca atrasa nem impede o
 * clique: sem `sendBeacon`, ou com qualquer erro, o evento se perde calado.
 */
import type { OutboundEvent, OutboundPlan } from "./acquisition";

const ENDPOINT = "/api/track/outbound";
const VISIT_KEY = "girumo.visit";
const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"] as const;

let memoryVisitId: string | null = null;

function randomId(): string {
  // `randomUUID` só existe em contexto seguro (https ou localhost).
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function visitId(): string {
  if (memoryVisitId) return memoryVisitId;
  let id: string | null = null;
  try {
    id = sessionStorage.getItem(VISIT_KEY);
    if (!id) sessionStorage.setItem(VISIT_KEY, (id = randomId()));
  } catch {
    // Armazenamento bloqueado: a visita vale só enquanto a página estiver aberta.
  }
  return (memoryVisitId = id ?? randomId());
}

/** `placement` é o nome do botão ou bloco (`[a-z0-9-]`, até 40); `plan` é `p`, `m` ou `g`. */
export function sendAcquisitionEvent(
  event: OutboundEvent,
  detail: { placement?: string; plan?: OutboundPlan | string } = {},
): void {
  try {
    // Navegador controlado por robô não é visita.
    if (navigator.webdriver || typeof navigator.sendBeacon !== "function") return;

    const url = new URL(window.location.href);
    const payload: Record<string, string> = { event, source_path: url.pathname, visit_id: visitId() };
    if (detail.placement) payload.placement = detail.placement;
    if (detail.plan) payload.plan = detail.plan;

    for (const key of UTM_KEYS) {
      const value = url.searchParams.get(key);
      if (value) payload[key] = value;
    }
    // Só o site de fora, sem caminho nem busca. O interno é navegação nossa.
    if (document.referrer) {
      const referrer = new URL(document.referrer);
      if (referrer.host !== url.host) payload.referrer = `${referrer.protocol}//${referrer.host}`;
    }

    navigator.sendBeacon(ENDPOINT, new Blob([JSON.stringify(payload)], { type: "application/json" }));
  } catch {
    // Medir nunca quebra a página.
  }
}

/** Metade da seção, ou meia tela dela, à vista. Alturas em pixels. */
export function isSectionSeen(visible: number, sectionHeight: number, viewportHeight: number): boolean {
  return visible > 0 && (visible >= sectionHeight / 2 || visible >= viewportHeight / 2);
}
