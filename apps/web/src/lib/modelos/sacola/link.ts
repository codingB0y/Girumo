/**
 * O link de pagamento da Yampi: `https://<host>/r/<TOKEN>:<quantidade>,…?metadata[pagina]=<página>`. O mesmo na sacola, no
 * "Comprar" sem JavaScript e na compra direta. `metadata[gj]` (o visitante) quem põe é a etiqueta, no toque
 * (`lib/jornada/medidor/links.ts`). Puro.
 */
import { noTeto, QUANTIDADE_MAX } from "./guardada";

/** Os mesmos formatos dos CHECK de `store_products`. */
const HOST_RE = /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/;
const TOKEN_RE = /^[A-Za-z0-9]{4,32}$/;

export type ItemDoLink = { token: string; quantidade: number };

/** `host` e `token` só da tabela da loja; `pagina` é o endereço da página publicada. null = não dá para pagar assim. */
export function linkDoPagamento(host: string, itens: readonly ItemDoLink[], pagina: string): string | null {
  const certos = itens.every((i) => TOKEN_RE.test(i.token) && Number.isInteger(i.quantidade) && i.quantidade >= 1 && i.quantidade <= QUANTIDADE_MAX);
  if (!itens.length || !certos || !HOST_RE.test(host)) return null;
  return `https://${host}/r/${itens.map((i) => `${i.token}:${i.quantidade}`).join(",")}?metadata[pagina]=${encodeURIComponent(pagina)}`;
}

/** O link com outras quantidades, na ordem dos itens dele; zero tira o item. */
export function comQuantidades(link: string, quantidades: readonly number[]): string {
  return link.replace(/^(https:\/\/[^/]+\/r\/)([\w:,]+)/, (_tudo, antes: string, itens: string) =>
    antes + itens.split(",").map((p, i) => (quantidades[i] ? `${p.split(":")[0]}:${noTeto(quantidades[i])}` : "")).filter(Boolean).join());
}

/** Outra quantidade no link de UM item; link de vários fica como está. */
export const comQuantidade = (link: string, quantidade: number): string =>
  link.split("?")[0].indexOf(",") < 0 ? comQuantidades(link, [noTeto(quantidade)]) : link;
