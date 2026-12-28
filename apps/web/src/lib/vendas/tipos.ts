/**
 * Respostas de `/api/vendas/*` (spec 2026-10-07 §3; contrato PR 4 → PR 5 no
 * índice). Sem `server-only`: a tela de vendas importa daqui.
 */
import type { TipoDaEntrada } from "@/lib/jornada/tipos";

export type ItemDeVenda = { nome: string; quantidade: number; valorUnitario: number };
export type ContatoDaVenda = { id: string; nome: string | null; telefone: string };
export type BuscaDeContato = { contato: ContatoDaVenda | null; optout: boolean };
/** `orders.source`: registrada no painel ou importada do Bling (spec 2026-10-13-integracao-bling §1). */
export type OrigemDaVenda = "manual" | "bling";
export type VendaDoMes = {
  id: string; cliente: string | null; telefone: string; total: number; criadaEm: string;
  itens: ItemDeVenda[]; editavel: boolean; origem: OrigemDaVenda;
  /** Só quando a loja tem a Jornada (`VendasDoMes.jornada`). */
  rastro?: RastroDaVenda;
};
/** `blingAtivo`: a loja tem conexão ativa com o Bling (a tela avisa para não registrar a venda duas vezes). */
export type VendasDoMes = { mes: string; total: number; quantidade: number; truncado: boolean;
  vendas: VendaDoMes[]; blingAtivo: boolean; jornada?: true;
  /** Com a Jornada, dono, admin e operador veem as vendas da loja toda. */
  daLoja?: true };

/** Corpo do 409 de PATCH/DELETE numa venda do Bling: ele é a fonte da verdade, a Girumo não muda a venda. */
export const ERRO_VENDA_DO_BLING = "Venda do Bling: altere no Bling.";

/** De onde a venda veio, como a lista mostra. `declarada` é o que a cliente contou (um `OrigemDeclarada`). */
export type RastroDaVenda = { texto: string | null; declarada: string | null; podeMarcar: boolean };
/** "Como conheceu a loja?". As mesmas do check de `journey_sales.declared`. */
export const ORIGENS_DECLARADAS = [
  "instagram", "google", "grupo", "indicacao", "loja_fisica", "ja_era_cliente", "outro",
] as const;
export type OrigemDeclarada = (typeof ORIGENS_DECLARADAS)[number];
/** Resposta do POST /api/vendas: `codigo` só quando veio um código. */
export type VendaRegistrada = VendaDoMes & { codigo?: "ligado" | "nao_achei" | "nao_ligado" };

/** Uma visita na prévia do código: só a origem e o que fez. Nada que diga quem é nem quanto gastou. */
export type VisitaDoCodigo = {
  quando: string; pagina: string | null; tipo: TipoDaEntrada; canal: string;
  anuncio: string | null; produtos: string[]; acoes: string[];
  /** A marca do link diz grupo. Sem ela, `tipo: "grupo"` pode ser link aberto numa conversa. */
  deGrupo: boolean;
};
export type VisitaAnterior = Pick<VisitaDoCodigo, "quando" | "canal" | "tipo" | "deGrupo">;
/** O anúncio de um código fixo (o que abre o WhatsApp direto): não há visita para mostrar. */
export type AnuncioDoCodigo = { canal: string; campanha: string; nome: string | null };
/** GET /api/jornada/codigo/[codigo]. `antes` é a visita anterior à última. */
export type CodigoAchado =
  | { ultima: VisitaDoCodigo; antes: VisitaAnterior | null }
  | { anuncio: AnuncioDoCodigo }
  /** Aparelho de mais de uma pessoa em que nada é de ninguém: não há o que mostrar. */
  | { aparelhoDividido: true };
