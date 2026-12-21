import type { CodigoDeErroDoGoogleAds } from "./contrato";

/** O `error` das rotas do Google Ads, por código. Sem "server-only": a tela pode importar. */
export const TEXTO_DO_ERRO_DO_GOOGLE_ADS: Record<CodigoDeErroDoGoogleAds, string> = {
  indisponivel: "O Google Ads ainda não está disponível.",
  acesso_pendente: "O Google ainda não liberou o acesso do Girumo ao Google Ads. Tente de novo mais tarde.",
  sem_conexao: "Conecte o Google Ads primeiro.",
  reautorizar: "O Google pediu para conectar de novo.",
  outra_pessoa: "Só quem conectou o Google pode escolher a conta. Peça para essa pessoa ou conecte de novo com o seu Google.",
  sem_conta: "Escolha a conta de anúncios primeiro.",
  conta_invalida: "Este login do Google não tem acesso a essa conta de anúncios.",
  google: "O Google recusou o pedido.",
};
