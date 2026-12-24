/**
 * O que "Quem é essa pessoa?" e "Para chamar hoje" devolvem. Puro: a tela importa daqui.
 *
 * De propósito não há dinheiro, gasto, cidade, id de clique nem outro id além de `ficha`.
 */
import type { VisitaDoCodigo } from "@/lib/vendas/tipos";

import type { Nota, Temperatura } from "./nota";

/** `POST /api/jornada/quem` `{ q }`. */
export type CartaoDaPessoa = {
  nome: string | null;
  telefone: string | null;
  /** O id da pessoa, só para quem vê contato: a tela monta o link da ficha completa com ele. */
  ficha: string | null;
  nota: Nota;
  ultima: VisitaDoCodigo | null;
  antes: Pick<VisitaDoCodigo, "quando" | "canal" | "tipo"> | null;
  olhou: string[];
  fez: string[];
  respostas: string[];
  /** Só vendas pagas, da mais nova para a mais velha. Sem valores. */
  compras: { em: string; itens: string[] }[];
  aviso: string | null;
};

export type LinhaDeHoje = {
  codigo: string;
  /** O toque no WhatsApp mais novo. */
  quando: string;
  origem: string;
  nota: Temperatura;
  motivo: string;
  ficha: string | null;
};

/** `GET /api/jornada/hoje`. */
export type ListaDeHoje = { linhas: LinhaDeHoje[] };
