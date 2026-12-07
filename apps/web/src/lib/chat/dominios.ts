import { isFirstPartyHost } from "@/lib/custom-domains/host";

/**
 * Sites autorizados de um chat (`chat_flows.allowed_domains`): só neles o iframe do chat abre.
 * PURO: o painel normaliza o que o lojista digita, o servidor monta o `frame-ancestors` do
 * documento e confere a origem que a conversa informa.
 */

// As mesmas regras de `lib/custom-domains/hostname.ts`. Sem lookbehind: o Safari antigo não parseia.
const ROTULO_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
// Final só de letras (ou punycode): IP nunca passa.
const FINAL_RE = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;

/**
 * `https://www.loja.com.br/pagina` → `www.loja.com.br`: minúsculo, sem esquema, porta, caminho
 * nem ponto final. `null` para IP, `localhost`, host sem ponto, caractere fora de letra, número
 * e hífen, e qualquer host do Girumo. O que sai daqui é seguro para ir num cabeçalho.
 */
export function normalizarDominio(bruto: string): string | null {
  const host = bruto
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, "")
    .split(/[/?#]/, 1)[0]
    .split(":", 1)[0]
    .replace(/\.$/, "");
  if (!host || host.length > 253) return null;
  const rotulos = host.split(".");
  if (rotulos.length < 2) return null;
  if (!rotulos.every((r) => ROTULO_RE.test(r)) || !FINAL_RE.test(rotulos[rotulos.length - 1])) return null;
  if (isFirstPartyHost(host)) return null;
  return host;
}

/**
 * As origens do `frame-ancestors`: por domínio, `https://<d>` e o par com/sem `www.`.
 * Cada item passa de novo por `normalizarDominio`: o que não for domínio limpo fica de fora,
 * mesmo vindo do banco. Lista vazia = `frame-ancestors 'none'` (quem monta a CSP decide).
 */
export function ancestraisDoChat(dominios: readonly string[]): string[] {
  const origens: string[] = [];
  for (const bruto of dominios) {
    const dominio = normalizarDominio(bruto);
    if (!dominio) continue;
    const par = normalizarDominio(dominio.indexOf("www.") === 0 ? dominio.slice(4) : `www.${dominio}`);
    for (const host of [dominio, par]) {
      if (host && origens.indexOf(`https://${host}`) < 0) origens.push(`https://${host}`);
    }
  }
  return origens;
}

/** A origem (`https://loja.com.br`, como o navegador escreve) é de um site autorizado? Comparação exata. */
export function origemAutorizada(origin: string, dominios: readonly string[]): boolean {
  return ancestraisDoChat(dominios).indexOf(origin) >= 0;
}
