/** Os três desenhos da lista de fatos; os outros vêm da Loja e do catálogo. */
import { ICONES_DA_LISTA } from "../loja/icones";

const traco = (d: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

export const ICONES_DOS_FATOS: Readonly<Record<string, string>> = {
  loja: traco('<path d="M3.5 9 5 4h14l1.5 5"/><path d="M4.5 9v11h15V9"/><path d="M9.5 20v-6h5v6"/><path d="M3.5 9h17"/>'),
  nota: traco('<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>'),
  video: ICONES_DA_LISTA.video!,
  entrega: ICONES_DA_LISTA.entrega!,
  pagamento: ICONES_DA_LISTA.pagamento!,
};
