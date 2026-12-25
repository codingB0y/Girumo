/** Mexeu na tela: quem manda é a pessoa. */
const GESTOS = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
const LIMITE_MS = 8000;

/**
 * Leva a tela e o foco até `alvo` e a mantém nele enquanto o que está acima ainda chega: cada cartão do painel lê o seu, e
 * o que chega depois empurra os de baixo. Devolve quem para. Uma vez só, com `scrollIntoView`, a rolagem suave termina no
 * lugar em que o alvo estava antes de a página crescer.
 */
export function irAte(alvo: HTMLElement): () => void {
  const olho = new ResizeObserver(() => alvo.scrollIntoView({ block: "center", behavior: "instant" }));
  const parar = () => {
    olho.disconnect();
    clearTimeout(relogio);
    for (const g of GESTOS) window.removeEventListener(g, parar);
  };
  const relogio = setTimeout(parar, LIMITE_MS);
  for (const g of GESTOS) window.addEventListener(g, parar, { passive: true });
  alvo.focus({ preventScroll: true });
  // Observar já chama uma vez: é a primeira rolagem.
  olho.observe(document.body);
  return parar;
}
