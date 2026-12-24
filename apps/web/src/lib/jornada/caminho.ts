/** O endereço de uma página como a Jornada guarda: sem nada que identifique a pessoa ou o pedido. Puro. */

const CAMINHO_MAX = 200;
const HEX_LONGO_RE = /^[0-9a-f]{16,}$/i;
const UUID_RE = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi;
const CPF_RE = /\d{3}\.\d{3}\.\d{3}-\d{2}/g;
/** Escape (`%C3`, que fica como está) ou palavra, nesta ordem: o número do escape não conta como id. */
const PEDACOS_RE = /%[0-9a-f]{2}|[0-9a-z]+/gi;

/** "@loja" não é e-mail: precisa de algo antes da arroba e de um ponto depois. */
function temEmail(pedaco: string): boolean {
  const arroba = pedaco.search(/@|%40/);
  return arroba > 0 && /\.[a-z]{2}/i.test(pedaco.slice(arroba));
}

function semId(pedaco: string): string {
  if (pedaco[0] === "%") return pedaco;
  if (HEX_LONGO_RE.test(pedaco)) return ":id";
  return pedaco.replace(/\d{6,}/g, ":id");
}

/** Sem query nem fragmento, sem barra no fim, host em minúsculas, até 200 caracteres; id longo vira ":id". */
export function caminhoLimpo(url: string): { host: string; caminho: string } | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if ((u.protocol !== "http:" && u.protocol !== "https:") || !u.hostname) return null;
  const caminho = u.pathname
    .split("/")
    .map((p) => (temEmail(p) ? ":id" : p.replace(UUID_RE, ":id").replace(CPF_RE, ":id")))
    .join("/")
    .replace(PEDACOS_RE, semId)
    .slice(0, CAMINHO_MAX)
    // O corte pode deixar um escape pela metade, ou uma letra acentuada sem o segundo byte.
    .replace(/%[0-9a-f]?$/i, "");
  return { host: u.hostname.toLowerCase(), caminho: semBarraNoFim(inteiro(caminho)) };
}

/** Tira do fim os escapes que não fecham uma letra (no máximo três bytes de UTF-8). */
function inteiro(caminho: string): string {
  let c = caminho;
  for (let i = 0; i < 3; i++) {
    try {
      decodeURIComponent(c);
      return c;
    } catch {
      if (!/%[0-9a-f]{2}$/i.test(c)) return caminho;
      c = c.slice(0, -3);
    }
  }
  return c;
}

function semBarraNoFim(caminho: string): string {
  let fim = caminho.length;
  while (fim > 1 && caminho[fim - 1] === "/") fim--;
  return caminho.slice(0, fim) || "/";
}
