import "server-only";
import { getActiveDomain } from "@/lib/stores/custom-domains";
import { getSiteEnabled } from "@/lib/stores/tenant-settings";
import { isFirstPartyHost } from "./host";

const DEPS = { domain: getActiveDomain, siteEnabled: getSiteEnabled };

/**
 * Este host pode mostrar conteúdo deste tenant?
 *
 * Host do Girumo: sempre (o comportamento de antes). Domínio de lojista: só o
 * do próprio lojista, e só ativo — sem isto `links.lojaA.com.br/r/<slug-de-B>`
 * abriria o grupo de B no endereço de A. O domínio do site ainda depende de a loja
 * estar com as páginas prontas liberadas. Erro de banco nega: link que não abre
 * é recuperável; grupo de outra loja no endereço errado não é.
 */
export async function hostServesTenant(hostname: string, tenantId: string, deps: typeof DEPS = DEPS): Promise<boolean> {
  if (isFirstPartyHost(hostname)) return true;
  try {
    const domain = await deps.domain(hostname.trim().toLowerCase());
    if (domain?.tenantId !== tenantId) return false;
    return domain.purpose === "links" || (await deps.siteEnabled(tenantId));
  } catch (err) {
    console.error(`[custom-domains] dono de ${hostname}:`, err);
    return false;
  }
}
