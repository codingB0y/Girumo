/**
 * O que o site da loja, na frente do domínio, busca na Girumo (`custom_domains.front_paths`): `/x` é o endereço, `/x/*` o
 * que vem embaixo dele (e não ele), `/*` tudo. Puro.
 */
export function naFrente(padroes: readonly string[], caminho: string): boolean {
  return padroes.some((p) => p === caminho || (p.endsWith("/*") && caminho.startsWith(p.slice(0, -1))));
}
