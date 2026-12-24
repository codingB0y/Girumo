/**
 * Tipos do Bling que circulam entre a API (`api.ts`), as regras (`classificar.ts`),
 * o motor e as stores. Ficam num arquivo só para nenhum desses módulos depender
 * do outro só por causa de um tipo.
 *
 * Já normalizados: o que a API do Bling devolve passa por `api.ts` antes de
 * virar um destes; campo ausente ou inválido é `null`, nunca string vazia.
 */

/** Situação de pedido de venda. `base` = a situação padrão de que ela herda (ela mesma, se for padrão). */
export type SituacaoBling = { id: number; nome: string; base: number };

/** O que importa de um pedido, da lista ou do detalhe. `data` é o dia do pedido, `YYYY-MM-DD`. */
export type PedidoResumo = {
  id: number;
  numero: string | null;
  data: string | null;
  total: number;
  contatoId: number | null;
  situacaoId: number;
  /**
   * O canal de venda (`loja.id`: Yampi, Nuvemshop...). null = lançado direto no Bling (o Bling manda 0). Ausente = não
   * se sabe (retrato de antes do canal, ou o Bling não mandou): a loja com canal fora do Meta relê o pedido.
   */
  lojaId?: number | null;
};

/** Um item do pedido. Só o que a Jornada mostra. */
export type ItemDoPedido = { nome: string | null; sku: string | null; quantidade: number | null; preco: number | null };

/** O detalhe do pedido para a Jornada. A observação é texto livre, com dado da cliente: dela só saem os candidatos a código. */
export type DetalheDoPedido = {
  itens: ItemDoPedido[];
  numeroDaLoja: string | null;
  /** O canal de venda; `null` = lançado direto no Bling, ou não se sabe. */
  canal: number | null;
  temObservacao: boolean;
  codigos: string[];
};

export type ContatoBling = {
  id: number;
  nome: string | null;
  /** F = pessoa física, J = jurídica, E = estrangeiro. */
  tipo: "F" | "J" | "E" | null;
  celular: string | null;
  telefone: string | null;
  email: string | null;
  emailNotaFiscal: string | null;
  municipio: string | null;
  uf: string | null;
  cep: string | null;
  pais: string | null;
  /** `YYYY-MM-DD`. */
  dataNascimento: string | null;
  sexo: "M" | "F" | null;
};

export type EmpresaBling = { id: string; nome: string | null };

/**
 * Canal de venda da conta (`GET /canais-venda`: Yampi, Shopee, a loja virtual...). O `id` é o `loja.id` do pedido.
 * `nome` = a descrição que a conta deu, senão o tipo; null = nenhum dos dois.
 */
export type CanalBling = { id: number; nome: string | null; tipo: string | null; ativo: boolean };

/** Como a Girumo trata um pedido do Bling (spec §1 "Tipo do pedido"). */
export type TipoPedido = "venda" | "pedido" | "ignorado" | "excluido";
