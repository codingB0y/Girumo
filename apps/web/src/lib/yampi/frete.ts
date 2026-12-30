import "server-only";

import { yampiPost, YampiErro } from "./api";
import { formaDe } from "./motivo";
import { nomeDoServico } from "./nome-do-servico";
import type { ConexaoYampi } from "./tipos";

/**
 * A consulta de frete (M9b). É a peça trocável: o resto do frete só conhece `PedidoDeFrete` e `OpcaoDeFrete`.
 *
 * `POST /logistics/shipping-costs` recalcula o frete de um pedido que existe: `pedidoId` é um pedido da própria loja, nunca
 * o de uma cliente. **Sem uso hoje:** a Yampi recusa pedido cancelado (P10, 30/12/2026), e nenhuma loja tem outro salvo. Da
 * resposta só saem nome, preço e prazo, campo a campo: o resto não passa daqui, e de uma recusa só passa o motivo limpo
 * (`motivo.ts`).
 */

export type OpcaoDeFrete = { nome: string; preco: number; prazo: string | null };
export type PedidoDeFrete = {
  pedidoId: number;
  /** 8 dígitos. */
  cep: string;
  itens: readonly { sku: string; quantidade: number; preco: number }[];
};

const PRAZO_MS = 4000;
const OPCOES_MAX = 8;
const NOME_MAX = 60;
const PRAZO_MAX = 40;
const PRECO_MAX = 100_000;

function texto(v: unknown, teto: number): string {
  return typeof v === "string" ? v.trim().slice(0, teto) : "";
}

function numero(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.trim().replace(",", ".")) : NaN;
  return Number.isFinite(n) && n >= 0 && n <= PRECO_MAX ? n : null;
}

/** `escrito` = `formated_delivery_time` ("até 18 dias úteis"): só ele diz se a loja conta em dias úteis ou corridos. */
function prazo(v: unknown, escrito: unknown): string | null {
  const dias = typeof v === "number" || /^\s*\d+\s*$/.test(String(v)) ? Number(v) : null;
  if (dias === null) return texto(v, PRAZO_MAX) || null;
  if (!Number.isInteger(dias) || dias < 1 || dias > 999) return null;
  const uteis = /\s[úu]t(il|eis)/i.test(texto(escrito, PRAZO_MAX));
  return dias === 1 ? (uteis ? "1 dia útil" : "1 dia") : `${dias} dias${uteis ? " úteis" : ""}`;
}

function opcao(v: unknown): OpcaoDeFrete[] {
  if (!v || typeof v !== "object") return [];
  const o = v as Record<string, unknown>;
  const nome = nomeDoServico(texto(o.service_name, NOME_MAX));
  const gratis = o.free_shipment === true || o.free_shipment === 1 || o.free_shipment === "1" || o.free_shipment === "true";
  const preco = gratis ? 0 : numero(o.price);
  return nome && preco !== null ? [{ nome, preco: Math.round(preco * 100) / 100, prazo: prazo(o.delivery_time, o.formated_delivery_time) }] : [];
}

/** Status do `YampiErro` de quando a Yampi aceitou a consulta e nada do que veio se lê: o formato é outro (vai no `motivo`). */
export const NAO_ENTENDIDA = 200;

const vazio = (v: unknown) => !v || (typeof v === "object" && Object.keys(v).length === 0);

/**
 * Da mais barata para a mais cara. Lança `YampiErro` (0 = sem resposta no prazo), com o `motivo` na recusa. Lista vazia =
 * a Yampi não ofereceu frete.
 */
export async function cotarFreteYampi(conexao: ConexaoYampi, p: PedidoDeFrete): Promise<OpcaoDeFrete[]> {
  const resposta = await yampiPost<unknown>(
    conexao,
    "/logistics/shipping-costs",
    {
      order_id: p.pedidoId,
      zipcode: p.cep,
      total: p.itens.reduce((n, i) => n + Math.round(i.preco * 100) * i.quantidade, 0) / 100,
      skus_ids: p.itens.map((i) => Number(i.sku)),
      quantities: p.itens.map((i) => i.quantidade),
    },
    { prazoMs: PRAZO_MS, comMotivo: true },
  );
  // A documentação mostra `{ data }`; sem ele, vale a resposta inteira.
  const conteudo = resposta && typeof resposta === "object" && "data" in resposta ? resposta.data : resposta;
  const opcoes = (Array.isArray(conteudo) ? conteudo : [conteudo]).flatMap(opcao);
  if (opcoes.length === 0 && !vazio(conteudo)) {
    throw new YampiErro(NAO_ENTENDIDA, "Yampi: resposta de frete em outro formato", null, formaDe(conteudo));
  }
  return opcoes.sort((a, b) => a.preco - b.preco).slice(0, OPCOES_MAX);
}
