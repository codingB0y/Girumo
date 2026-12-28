export const OAUTH_CALLBACK_PATH = "/auth/callback";

/** Entre sair para o Google e voltar. O Supabase recusa a volta depois de 5 minutos, então aqui sobra. */
export const PRAZO_DA_VOLTA_MS = 10 * 60_000;

/** `marca`: a hora, em ms, em que este navegador saiu para o Google. A folga para a frente é o relógio acertado no meio. */
export function voltaNoPrazo(marca: string | null, agora: number): boolean {
  return marca !== null && Math.abs(agora - Number(marca)) < PRAZO_DA_VOLTA_MS;
}

/**
 * O supabase-js pode guardar a sessão que veio neste endereço? Só na volta do Google, se foi este navegador que começou. O link
 * de "esqueci a senha" não passa por aqui: a página dele tem um cliente próprio, que não guarda nada (`cliente-da-recuperacao`).
 */
export function aceitaSessaoDoEndereco(
  url: URL,
  params: { [chave: string]: string },
  marca: string | null,
  agora: number,
): boolean {
  return Boolean(params.access_token) && url.pathname === OAUTH_CALLBACK_PATH && voltaNoPrazo(marca, agora);
}
