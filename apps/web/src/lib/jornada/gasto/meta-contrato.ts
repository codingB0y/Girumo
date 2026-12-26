/** As respostas das rotas de `/api/anuncios/meta`. Sem "server-only": a tela importa daqui. Nunca leva id de conexão. */

import type { TamanhoQueFalta } from "@/lib/billing/fora-do-plano-texto";

/** Sugerido por cima do gasto da Meta; só vale depois que a loja confirma. */
export const IMPOSTO_SUGERIDO = 13.83;

export type ContaDaTela = {
  id: string;
  nome: string | null;
  impostoPct: number | null;
  status: "ativa" | "reautorizar" | "erro";
  ultimaLeitura: string | null;
  erro: string | null;
  incluida: boolean;
  somaNoTotal: boolean;
  aviso: string | null;
};

export type EstadoDaMetaNaTela =
  | { liberada: false; conectada: false }
  | {
      liberada: boolean;
      conectada: boolean;
      reautorizar: boolean;
      contas: ContaDaTela[];
      impostoSugerido: number;
      /** Gasto lido por campanha, com o imposto confirmado. */
      campanhas: { nome: string; sete: number; trinta: number }[];
      /** Lançamentos à mão que o automático substituiu nesses dias. */
      trocados: { campanha: string; de: string; ate: string }[];
      /** Só quando o plano não dá Anúncios e a conexão existe: contas, campanhas e trocados vêm vazios. */
      foraDoPlano?: TamanhoQueFalta;
    };

export type RetornoDaMeta = "conectado" | "erro_estado" | "erro_cancelado" | "erro_conta" | "erro_liberacao" | "erro_zernio" | "erro_sessao";
