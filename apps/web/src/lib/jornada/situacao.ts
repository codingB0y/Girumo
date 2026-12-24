/**
 * O que a situação de cada fonte quer dizer na Jornada (índice da série, "Situação de cada fonte"). Puro.
 * A venda lançada à mão é sempre `paga` e não passa por aqui.
 */

import { SITUACAO } from "@/lib/bling/classificar";
import type { TipoPedido } from "@/lib/bling/tipos";

export type SituacaoDaVenda = "aberta" | "paga" | "cancelada";

/**
 * `base` = a situação padrão de que a do pedido herda (`baseDaSituacao`). `cria: false` = não cria linha: gravar só com
 * o id e a situação, sem data nem valor, que assim `journey_sale_upsert` cancela a linha que houver e não cria outra.
 */
export function situacaoDoBling(kind: TipoPedido, base: number | null): { situacao: SituacaoDaVenda; cria: boolean } {
  switch (kind) {
    case "venda":
      return { situacao: "paga", cria: true };
    case "pedido":
      return { situacao: base === SITUACAO.CANCELADO ? "cancelada" : "aberta", cria: true };
    case "excluido":
      return { situacao: "cancelada", cria: true };
    case "ignorado":
      return { situacao: "cancelada", cria: false };
  }
}

const ALIAS_DA_YAMPI: ReadonlyMap<string, SituacaoDaVenda> = new Map([
  ["paid", "paga"],
  ["handling_products", "paga"],
  ["invoiced", "paga"],
  ["ready_for_shipping", "paga"],
  ["on_carriage", "paga"],
  ["ready_for_pickup", "paga"],
  ["shipment_exception", "paga"],
  ["delivered", "paga"],
  ["created", "aberta"],
  ["waiting_payment", "aberta"],
  ["authorized", "aberta"],
  ["cancelled", "cancelada"],
  ["refused", "cancelada"],
]);

/** `status.data.alias` do pedido. `conhecida: false` = guardar como aberta e anotar em `journey_sources.last_error`. */
export function situacaoDaYampi(alias: string | null): { situacao: SituacaoDaVenda; conhecida: boolean } {
  const situacao = alias === null ? undefined : ALIAS_DA_YAMPI.get(alias);
  return { situacao: situacao ?? "aberta", conhecida: situacao !== undefined };
}
