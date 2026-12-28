/**
 * O admin da Girumo está no lugar de uma loja neste navegador. A marca fica depois que os cookies da troca vencem, até a volta, o
 * Sair ou a próxima entrada: é ela que segura a aba que ficou aberta. Arquivo à parte porque o aviso da troca está em toda página,
 * e o `client.ts` levaria o supabase-js junto.
 */
const IMPERSONATING_KEY = "hubflow_impersonating";

export function isImpersonating(): boolean {
  return typeof window !== "undefined" && window.localStorage.getItem(IMPERSONATING_KEY) !== null;
}

/** Avisa quando OUTRA aba começa ou termina a troca: o cookie é do navegador inteiro, e esta ainda mostra a loja de antes. */
export function onImpersonationChange(callback: () => void): () => void {
  const listen = (event: StorageEvent) => {
    if (event.key === IMPERSONATING_KEY) callback();
  };
  window.addEventListener("storage", listen);
  return () => window.removeEventListener("storage", listen);
}

export function setImpersonating(on: boolean) {
  if (typeof window === "undefined") return;
  if (on) window.localStorage.setItem(IMPERSONATING_KEY, "1");
  else window.localStorage.removeItem(IMPERSONATING_KEY);
}
