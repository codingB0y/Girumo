/**
 * `?ig=` no link de grupo: o código do atendimento do Instagram que mandou o link (`novoRef`).
 * Liga o clique à pessoa do direct, sem dado pessoal na URL.
 */

const REF = /^[A-Za-z0-9_-]{10,24}$/;

/** `null` = clique que não veio do direct, ou código adulterado: conta como um clique comum. */
export function refDaUrl(url: URL): string | null {
  const ref = url.searchParams.get("ig") ?? "";
  return REF.test(ref) ? ref : null;
}

/** A URL sem o código, para o que sai do Girumo (Meta): lá ele não serve para nada. */
export function urlSemRef(url: URL): string {
  if (!url.searchParams.has("ig")) return url.toString();
  const limpa = new URL(url);
  limpa.searchParams.delete("ig");
  return limpa.toString();
}
