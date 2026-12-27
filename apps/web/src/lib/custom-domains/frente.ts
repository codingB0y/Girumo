/**
 * O que o site da loja, na frente do domínio, busca na Girumo (`custom_domains.front_paths`): `/x` é o endereço, `/x/*` o
 * que vem embaixo dele (e não ele), `/*` tudo. Puro.
 */
export function naFrente(padroes: readonly string[], caminho: string): boolean {
  return padroes.some((p) => p === caminho || (p.endsWith("/*") && caminho.startsWith(p.slice(0, -1))));
}

/**
 * O que falta na lista quando uma página muda de endereço. O antigo nunca sai: é dele que o site busca o redirecionamento.
 * O `antigo/*` escolhido por si muda junto, esteja a página na lista ou não: os filhos mudam com ela.
 */
export function acrescimosDaFrente(padroes: readonly string[], antigo: string, novo: string): string[] {
  const mais = naFrente(padroes, antigo) && !naFrente(padroes, novo) ? [novo] : [];
  const embaixo = `${novo}/*`;
  // A inicial não tem "o que vem embaixo": sairia `//*`.
  if (antigo !== "/" && novo !== "/" && padroes.includes(`${antigo}/*`) && !naFrente(padroes, embaixo)) mais.push(embaixo);
  return mais;
}
