/**
 * `?ig=` no link de grupo: o código do atendimento do Instagram que mandou o link (`novoRef`).
 * Liga o clique à pessoa do direct, sem dado pessoal na URL.
 */
import { semGv } from "@/lib/jornada/medidor/links";

const REF = /^[A-Za-z0-9_-]{10,24}$/;

/** `null` = clique que não veio do direct, ou código adulterado: conta como um clique comum. */
export function refDaUrl(url: URL): string | null {
  const ref = url.searchParams.get("ig") ?? "";
  return REF.test(ref) ? ref : null;
}

/** A URL sem o código e sem o `gv` da Jornada, para o que sai do Girumo (Meta): lá eles não servem para nada. */
export function urlSemRef(url: URL): string {
  let href = url.toString();
  for (let sem = semGv(href); sem; sem = semGv(href)) href = sem.href;
  if (!url.searchParams.has("ig")) return href;
  const limpa = new URL(href);
  limpa.searchParams.delete("ig");
  return limpa.toString();
}
