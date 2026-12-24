/** Desenhos fixos do modelo. Sem `style=`: a posição e a cor saem do CSS. */
export const SIMBOLOS =
  '<svg class="simbolos" width="0" height="0" aria-hidden="true"><symbol id="of-cad" viewBox="0 0 24 24">' +
  '<rect x="5" y="11" width="14" height="10" rx="2" fill="none" stroke="#fff" stroke-width="2"/>' +
  '<path d="M8 11V7a4 4 0 0 1 8 0v4" fill="none" stroke="#fff" stroke-width="2"/></symbol></svg>';

export const CADEADO = '<span class="wpp cad" aria-hidden="true"><svg viewBox="0 0 24 24"><use href="#of-cad"/></svg></span>';

export const CERTO =
  '<svg class="certo" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="currentColor"/>' +
  '<path d="M7 12.4l3.3 3.2L17 8.9" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const traco = (desenho: string) =>
  `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${desenho}</svg>`;

/** Cabide, caixa e caminhão, na ordem dos três cartões. */
export const ICONES_DAS_DUVIDAS = [
  traco('<path d="M12 8V6.5a2 2 0 1 0-2-2"/><path d="M12 8l9 6.5V17H3v-2.5z"/>'),
  traco('<path d="M12 3l9 4.5v9L12 21l-9-4.5v-9z"/><path d="M3 7.5l9 4.5 9-4.5M12 12v9"/>'),
  traco('<path d="M3 7h11v10H3zM14 10h4l3 3.5V17h-7"/><circle cx="7" cy="18" r="1.7"/><circle cx="17" cy="18" r="1.7"/>'),
];
