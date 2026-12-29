/**
 * O nome que a cliente lê no lugar do código do serviço de entrega da Yampi. Puro.
 *
 * Com o Melhor Envio ligado, a Yampi grava `ME_<nome>_<número>` ("ME_STANDARD_35"), e só o número diz qual
 * transportadora leva: o 33 e o 35 têm o mesmo nome. A lista traz os serviços já vistos em pedidos; código novo perde o
 * prefixo e o número. Nome que a loja escreveu sai como veio.
 */
const SERVICOS = new Map([
  ["ME_PAC_1", "Correios PAC"],
  ["ME_SEDEX_2", "Correios SEDEX"],
  ["ME_PACKAGE_3", "Jadlog .Package"],
  ["ME_COM_4", "Jadlog .Com"],
  ["ME_ÉFÁCIL_12", "LATAM Cargo éFácil"],
  ["ME_EXPRESSO_15", "Azul Cargo Expresso"],
  ["ME_E-COMMERCE_16", "Azul Cargo e-commerce"],
  ["ME_EXPRESS_31", "Loggi Express"],
  ["ME_STANDARD_33", "J&T Express Standard"],
  ["ME_STANDARD_35", "Total Express Standard"],
]);
const SIGLAS = new Set(["PAC", "SEDEX"]);

export function nomeDoServico(servico: string): string {
  const codigo = servico.normalize("NFC").trim();
  const conhecido = SERVICOS.get(codigo);
  if (conhecido) return conhecido;
  if (!codigo.includes("_") || codigo !== codigo.toUpperCase()) return servico;
  const palavras = codigo.replace(/^ME_/, "").replace(/_\d+$/, "").split(/[_\s]+/).filter(Boolean);
  return palavras.map((p) => (SIGLAS.has(p) ? p : p[0] + p.slice(1).toLowerCase())).join(" ") || servico;
}
