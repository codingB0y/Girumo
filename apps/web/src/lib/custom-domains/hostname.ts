/**
 * O endereço que o lojista digita e os registros DNS que ele cria. Puro: roda
 * no servidor, no painel e no teste.
 */
import { isFirstPartyHost } from "./host";

export const CNAME_TARGET = "cname.vercel-dns.com";

export type DnsRecord = { tipo: "A" | "CNAME" | "TXT"; nome: string; valor: string };

/** Os dois registros que ativam o domínio: o apontamento e a prova de posse. */
export function dnsRecordsFor(hostname: string, token: string): { cname: DnsRecord; txt: DnsRecord } {
  return {
    cname: { tipo: "CNAME", nome: hostname, valor: CNAME_TARGET },
    txt: { tipo: "TXT", nome: `_girumo-verify.${hostname}`, valor: `girumo-verify=${token}` },
  };
}

/** `www.loja.com.br` e `loja.com.br` → `loja.com.br`. */
export function apexOf(hostname: string): string {
  return hostname.replace(/^www\./, "");
}

/**
 * A prova de posse do domínio do site, sempre na raiz: quem escreve ali manda no domínio inteiro, com e sem `www`.
 * O registro A e o CNAME não estão aqui: o valor deles sai da resposta da Vercel (`verifySiteDomain`).
 */
export function siteOwnershipRecord(hostname: string, token: string): DnsRecord {
  return { tipo: "TXT", nome: `_girumo-verify.${apexOf(hostname)}`, valor: `girumo-verify=${token}` };
}

export type HostnameCheck = { ok: true; hostname: string } | { ok: false; error: string };

// Sem lookbehind: este módulo entra no bundle do cliente (via view.ts) e o
// Safari < 16.4 não parseia `(?<!`, derrubando o chunk inteiro.
const LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const TLD_RE = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;

/**
 * Segundo nível público de ccTLD (`com.br`, `co.uk`): `sualoja.com.br` é raiz,
 * não subdomínio. ponytail: lista curta à mão em vez da Public Suffix List —
 * raiz que escapar daqui cai no "CNAME não aponta" da Vercel, que tem o mesmo
 * conserto (usar um subdomínio).
 */
const SECOND_LEVEL = new Set(["com", "net", "org", "edu", "gov", "co"]);

const PEDE_SUBDOMINIO =
  "Use um subdomínio, como links.sualoja.com.br — o endereço principal continua com o site da loja.";

/** Aceita a URL colada da barra do navegador: tira esquema, caminho, porta e o ponto final. */
function limpar(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, "")
    .split(/[/?#]/, 1)[0]
    .split(":", 1)[0]
    .replace(/\.$/, "");
}

type Parsed = { ok: true; host: string; labels: string[]; ccSecondLevel: boolean } | { ok: false; error: string };

function parse(input: string, example: string): Parsed {
  const host = limpar(input);
  if (!host) return { ok: false, error: `Digite o endereço, por exemplo ${example}.` };

  const labels = host.split(".");
  const tld = labels[labels.length - 1];
  if (host.length > 253 || !labels.every((l) => LABEL_RE.test(l)) || !TLD_RE.test(tld)) {
    return { ok: false, error: "Endereço inválido. Use só letras, números, hífen e ponto." };
  }
  if (isFirstPartyHost(host)) {
    return { ok: false, error: "Esse endereço é do Girumo. Use um domínio da sua loja." };
  }
  return { ok: true, host, labels, ccSecondLevel: tld.length === 2 && SECOND_LEVEL.has(labels[labels.length - 2]) };
}

/** O domínio de links: só subdomínio. */
export function normalizeHostname(input: string): HostnameCheck {
  const p = parse(input, "links.sualoja.com.br");
  if (!p.ok) return p;
  if (p.labels.length < (p.ccSecondLevel ? 4 : 3)) return { ok: false, error: PEDE_SUBDOMINIO };
  return { ok: true, hostname: p.host };
}

export type SiteHostnameCheck = { ok: true; hostname: string; aliasHostname: string } | { ok: false; error: string };

/**
 * O domínio do site: a raiz, com ou sem `www.`; o outro vira o par. Subdomínio é recusado quando dá para ter certeza.
 * Final de país fora da lista curta (`loja.ind.br`) passa: ali não dá para saber, e a prova por TXT decide.
 */
export function normalizeSiteHostname(input: string): SiteHostnameCheck {
  const p = parse(input, "sualoja.com.br");
  if (!p.ok) return p;
  const apex = apexOf(p.host);
  const labels = apex.split(".");
  const roots = p.ccSecondLevel ? 3 : 2;
  const uncertain = !p.ccSecondLevel && labels[labels.length - 1].length === 2 && labels.length === 3;
  if (labels.length < roots) return { ok: false, error: "Digite o endereço completo da loja, por exemplo sualoja.com.br." };
  if (apex.startsWith("www.") || (labels.length > roots && !uncertain)) {
    return { ok: false, error: "Aqui vai o endereço principal, como sualoja.com.br. Subdomínio é no cartão Domínio próprio." };
  }
  return { ok: true, hostname: p.host, aliasHostname: p.host === apex ? `www.${apex}` : apex };
}
