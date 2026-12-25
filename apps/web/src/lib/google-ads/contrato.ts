/** Tipos das respostas das rotas do Google Ads. Sem "server-only": a tela importa daqui. */

export type MotivoDoRetornoGoogle = "conectado" | "recusado" | "faltou_permissao" | "sessao" | "erro" | "indisponivel";

/** GET /api/integracoes/google-ads */
export type EstadoDoGoogleAds = {
  disponivel: boolean;
  conexao: null | {
    status: "ativa" | "reautorizar";
    email: string | null;
    conta: { id: string; nome: string | null } | null;
    conectadaPorMim: boolean;
    /** Resultados lê o gasto, as campanhas e as palavras por esta conexão: a Jornada está ligada e há conta escolhida. */
    leGasto: boolean;
    /** As contas em que a loja já tem lista de clientes. `[]` = nenhuma; `null` = não deu para ler. */
    contasComListas: string[] | null;
  };
};

/** GET /api/integracoes/google-ads/contas */
export type ContaDoGoogleAds = { id: string; nome: string | null; viaGerente: string | null };
export type RespostaDasContas = { contas: ContaDoGoogleAds[]; truncado: boolean };

/** PUT /api/integracoes/google-ads/conta */
export type PedidoDeConta = { conta: string; viaGerente?: string | null };
export type RespostaDaConta = { conta: { id: string; nome: string | null } };

/** POST /api/chat-do-site/[id]/google-ads/ativar */
export type RespostaDeAtivar = {
  googleAds: { conta: string; conversao: string };
  rev: number;
  acao: { id: string; nome: string; criada: boolean };
};

export type CodigoDeErroDoGoogleAds =
  | "indisponivel" // 503: o Girumo está sem as variáveis do Google
  | "acesso_pendente" // 503: o Google ainda não liberou o acesso do Girumo à API de anúncios
  | "sem_conexao" // 409: a loja não conectou
  | "reautorizar" // 409: o Google recusou a autorização guardada
  | "outra_pessoa" // 403: só quem conectou lista e escolhe a conta
  | "sem_conta" // 409: falta escolher a conta de anúncios
  | "conta_invalida" // 422: o login não alcança essa conta, ou ela é gerente
  | "google"; // 502: o Google respondeu erro; `detalhe` traz o código dele

/** Corpo de erro das rotas do Google Ads. `error` já é o texto para a tela. */
export type ErroDoGoogleAds = { error: string; code: CodigoDeErroDoGoogleAds; detalhe?: string };
