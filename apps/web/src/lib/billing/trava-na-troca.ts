/** No lugar da loja, o admin da Girumo vê a cobrança como a pessoa vê, e não mexe nela. Função pura: quem barra é `getTenantContext`. */

export const COBRANCA_TRAVADA_NA_TROCA =
  "Você está no lugar da loja: a cobrança é da pessoa, e só ela mexe no plano e no cartão. Para mudar o plano pela Girumo, toque em “Voltar ao Admin” e abra a loja.";

const LEITURAS: readonly string[] = ["GET", "HEAD"];

/** O caminho como a rota o entende: sem escape, sem barra repetida. `null` quando o escape é inválido. */
function legivel(pathname: string): string | null {
  try {
    return decodeURIComponent(pathname).replace(/\/+/g, "/").toLowerCase();
  } catch {
    return null;
  }
}

/** Todo pedido a `/api/billing` que não seja leitura, inclusive o da rota criada amanhã. Na dúvida sobre o caminho, trava. */
export function travaDaCobranca(pathname: string, method: string): boolean {
  if (LEITURAS.includes(method.toUpperCase())) return false;
  const caminho = legivel(pathname);
  return caminho === null || caminho === "/api/billing" || caminho.startsWith("/api/billing/");
}
