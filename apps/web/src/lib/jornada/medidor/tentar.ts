/** O que a etiqueta toca é do site e pode lançar (armazenamento negado, `history` travado, JSON torto): aí vale `null`. */
export function tentar<T>(fn: () => T): T | null {
  try {
    return fn();
  } catch {
    return null;
  }
}
