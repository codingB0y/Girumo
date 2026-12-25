/** De onde uma foto pode ser buscada: só do site da própria loja, e só em IP público. Puro, sem rede. */
import { BlockList, isIP } from "node:net";

import { parse } from "tldts";

import { isFirstPartyHost } from "@/lib/custom-domains/host";

/** Nome registrável em sufixo conhecido. Sufixo desconhecido (.local, .internal), rótulo único e IP ficam de fora. */
function nomeRegistravel(host: string): boolean {
  const p = parse(host, { allowPrivateDomains: true });
  return !p.isIp && p.domain !== null && Boolean(p.isIcann || p.isPrivate) && !isFirstPartyHost(host);
}

/**
 * Os hosts do site da loja, a partir dos domínios que ela já provou: o próprio, o de cima e o `www.` do de cima. O de cima
 * só entra se ainda for um nome registrável, senão `loja.com.br` abriria o `com.br` inteiro.
 */
export function hostsDaLoja(dominiosAtivos: readonly string[]): Set<string> {
  const hosts = new Set<string>();
  for (const dominio of dominiosAtivos) {
    if (!nomeRegistravel(dominio)) continue;
    hosts.add(dominio);
    const deCima = dominio.slice(dominio.indexOf(".") + 1);
    if (nomeRegistravel(deCima)) hosts.add(deCima).add(`www.${deCima}`);
  }
  return hosts;
}

export type EnderecoConferido = { ok: true; url: URL } | { ok: false; erro: "endereco" | "host_de_fora" };

export function conferirEndereco(endereco: string, hosts: ReadonlySet<string>): EnderecoConferido {
  let url: URL;
  try {
    url = new URL(endereco);
  } catch {
    return { ok: false, erro: "endereco" };
  }
  if (url.protocol !== "https:" || url.port !== "" || url.username !== "" || url.password !== "") {
    return { ok: false, erro: "endereco" };
  }
  const host = url.hostname;
  if (!hosts.has(host) || isFirstPartyHost(host) || isIP(host.replace(/^\[|\]$/g, "")) !== 0) {
    return { ok: false, erro: "host_de_fora" };
  }
  return { ok: true, url };
}

// Listas separadas por família: no `BlockList`, regra IPv4 também casa o endereço mapeado em IPv6.
const fechados4 = new BlockList();
for (const [rede, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24],
  ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24],
  ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) {
  fechados4.addSubnet(rede, bits, "ipv4");
}
/** Em IPv6 vale o contrário: só o unicast global entra, menos as faixas especiais dentro dele. */
const global6 = new BlockList();
global6.addSubnet("2000::", 3, "ipv6");
const fechados6 = new BlockList();
for (const [rede, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) {
  fechados6.addSubnet(rede, bits, "ipv6");
}

export function ipPublico(ip: string): boolean {
  const familia = isIP(ip);
  if (familia === 4) return !fechados4.check(ip, "ipv4");
  if (familia === 6) return global6.check(ip, "ipv6") && !fechados6.check(ip, "ipv6");
  return false;
}
