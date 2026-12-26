/**
 * `fetch` que tenta de novo quando o outro lado tropeca: rede que caiu, 429, 502, 503 ou 504. Em 26/12/2026 um 502
 * passageiro da API do Supabase reprovou o `advisors` de um PR sem nada errado.
 *
 * SO PARA LEITURA. `apply-migrations.ts` nao usa isto de proposito: num 502 nao se sabe se a escrita entrou, e repetir as
 * cegas pode aplicar duas vezes. Qualquer outra resposta (401, 403, 404, 500 com erro de SQL) volta na hora, e a ultima
 * tentativa volta como veio: quem chama continua dando a mensagem dele.
 */
export const ESPERAS_MS: readonly number[] = [2_000, 5_000, 10_000];
const PASSAGEIRAS = new Set([429, 502, 503, 504]);

export async function lerComRepeticao(
  url: string,
  opcoes: RequestInit,
  esperas: readonly number[] = ESPERAS_MS,
): Promise<Response> {
  for (const espera of esperas) {
    let motivo: string;
    try {
      const resposta = await fetch(url, opcoes);
      if (!PASSAGEIRAS.has(resposta.status)) return resposta;
      motivo = `respondeu ${resposta.status}`;
      await resposta.body?.cancel();
    } catch (erro) {
      motivo = erro instanceof Error ? erro.message : String(erro);
    }
    console.warn(`Leitura falhou (${motivo}); nova tentativa em ${espera / 1000} s.`);
    await new Promise((pronto) => setTimeout(pronto, espera));
  }
  return fetch(url, opcoes);
}
