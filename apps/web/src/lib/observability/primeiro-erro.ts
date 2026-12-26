/** O que esta página usa do `window`: dá para testar com um `EventTarget` comum. */
type Alvo = Pick<EventTarget, "addEventListener" | "removeEventListener">;

/**
 * Chama `avisar` uma vez só, com o primeiro erro da página. É como as páginas de visitante ficam sem o peso do coletor e
 * ainda assim contam quando quebram.
 *
 * Erro sem o objeto é de script de fora ("Script error." da extensão ou do navegador embutido do Instagram): não diz nada
 * nosso, e não vale subir o coletor por ele.
 */
export function noPrimeiroErro(alvo: Alvo, avisar: (erro: unknown) => void): void {
  const ouvir = (evento: Event) => {
    const erro = (evento as ErrorEvent).error ?? (evento as PromiseRejectionEvent).reason;
    if (!erro) return;
    alvo.removeEventListener("error", ouvir);
    alvo.removeEventListener("unhandledrejection", ouvir);
    avisar(erro);
  };
  alvo.addEventListener("error", ouvir);
  alvo.addEventListener("unhandledrejection", ouvir);
}
