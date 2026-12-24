import type { ActiveDomain, CustomDomain } from "@/lib/stores/custom-domains";

/**
 * Quais hosts tirar do projeto Vercel ao remover a linha. Só se ESTA linha pode
 * ter posto o host lá (passou do TXT de posse) e nenhum OUTRO domínio ativo usa
 * o mesmo host — de outra conta, ou o outro uso da própria conta. Sem isto, um
 * tenant cadastrava o domínio de outra loja (fica pendente, sem prova) e, ao
 * remover, derrubava o domínio dela.
 *
 * O par vem primeiro: a Vercel recusa tirar um host enquanto outro redireciona para ele.
 */
export function hostsToRemoveFromVercel(
  domain: Pick<CustomDomain, "tenantId" | "purpose" | "hostname" | "aliasHostname" | "status" | "lastError">,
  active: ActiveDomain[],
): string[] {
  const passouDoTxt = domain.status === "active" || (domain.lastError !== null && domain.lastError !== "txt");
  if (!passouDoTxt) return [];
  const outros = active.filter((a) => a.tenantId !== domain.tenantId || a.purpose !== domain.purpose);
  return [domain.aliasHostname, domain.hostname].filter(
    (host): host is string => host !== null && !outros.some((o) => o.hostname === host || o.aliasHostname === host),
  );
}
