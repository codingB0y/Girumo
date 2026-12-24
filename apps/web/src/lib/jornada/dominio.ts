import { normalizarDominio } from "@/lib/chat/dominios";
import { isFirstPartyHost } from "@/lib/custom-domains/host";

/** O endereço que a loja cola na tela Rastreamento. PURO: a tela e a rota leem do mesmo jeito. */

export type DominioLido = { ok: true; host: string } | { ok: false; motivo: string };

const INVALIDO = "Não é um endereço de site. Use algo como loja-exemplo.com.br.";
/** `com.br` sozinho não é de ninguém. Lista curta à mão, como em `lib/custom-domains/hostname.ts`. */
const SUFIXO_BR =
  /^(?:com|net|org|edu|gov|art|blog|eco|emp|etc|ind|inf|log|adv|app|mus|tur|nom|imb|srv|vet|wiki)\.br$/;
const SUFIXO_DE_FORA = /^(?:com|net|org|edu|gov|co)\.[a-z]{2}$/;

/** `https://Lója.com.br/pagina` → `xn--lja-bma.com.br`: o navegador manda o `Origin` em punycode. */
export function lerDominio(bruto: string): DominioLido {
  const texto = bruto.trim().replace(/^\/\//, "");
  let nome: string;
  try {
    nome = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(texto) ? texto : `https://${texto}`).hostname.replace(/\.$/, "");
  } catch {
    return { ok: false, motivo: INVALIDO };
  }
  if (isFirstPartyHost(nome)) return { ok: false, motivo: "Esse endereço é da Girumo. Use o domínio da sua loja." };
  const host = normalizarDominio(nome);
  if (!host || SUFIXO_BR.test(host) || SUFIXO_DE_FORA.test(host)) return { ok: false, motivo: INVALIDO };
  return { ok: true, host };
}
