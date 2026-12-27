export const OAUTH_CALLBACK_PATH = "/auth/callback";
export const RESET_PASSWORD_PATH = "/reset-password";

/** Entre sair para o Google e voltar. O Supabase recusa a volta depois de 5 minutos, então aqui sobra. */
export const PRAZO_DA_VOLTA_MS = 10 * 60_000;

/** `marca`: a hora, em ms, em que este navegador saiu para o Google. A folga para a frente é o relógio acertado no meio. */
export function voltaNoPrazo(marca: string | null, agora: number): boolean {
  return marca !== null && Math.abs(agora - Number(marca)) < PRAZO_DA_VOLTA_MS;
}

/**
 * O supabase-js pode guardar a sessão que veio neste endereço? Só em dois lugares:
 * - na volta do Google, se foi este navegador que começou;
 * - no link de "esqueci a senha", que costuma ser aberto em outro aparelho e por isso não tem marca. Quem confere que a sessão é
 *   mesmo de recuperação é a página (`sessaoDeRecuperacao`).
 */
export function aceitaSessaoDoEndereco(
  url: URL,
  params: { [chave: string]: string },
  marca: string | null,
  agora: number,
): boolean {
  if (!params.access_token) return false;
  if (url.pathname === OAUTH_CALLBACK_PATH) return voltaNoPrazo(marca, agora);
  return url.pathname === RESET_PASSWORD_PATH && params.type === "recovery";
}
