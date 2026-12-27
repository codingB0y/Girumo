import "server-only";
import { resolveTxt } from "node:dns/promises";
import { activeDomainsAt, type CustomDomain } from "@/lib/stores/custom-domains";
import { apexOf, dnsRecordsFor, siteOwnershipRecord, type DnsRecord } from "./hostname";
import {
  VercelApiError,
  addProjectDomain,
  getDomainConfig,
  getProjectDomain,
  isDomainMisconfigured,
  setProjectDomainRedirect,
  verifyProjectDomain,
  type VercelChallenge,
} from "./vercel";

export type VerifyProblem = "txt" | "em-uso" | "vercel-verificacao" | "dns" | "vercel-erro";

export type VerifyOutcome =
  | { active: true }
  | { active: false; problem: VerifyProblem; challenges: DnsRecord[] };

export type VerifyDeps = {
  txtRecords: (name: string) => Promise<string[]>;
  getProjectDomain: typeof getProjectDomain;
  addProjectDomain: typeof addProjectDomain;
  verifyProjectDomain: typeof verifyProjectDomain;
  isDomainMisconfigured: typeof isDomainMisconfigured;
  setProjectDomainRedirect: typeof setProjectDomainRedirect;
  activeDomainsAt: typeof activeDomainsAt;
};

async function txtRecords(name: string): Promise<string[]> {
  try {
    // Um TXT longo chega em pedaços de até 255 bytes; o valor é a junção.
    return (await resolveTxt(name)).map((pedacos) => pedacos.join(""));
  } catch {
    // ENOTFOUND/ENODATA (ainda não criado) e timeout de DNS dão no mesmo para
    // o lojista: "ainda não achamos o registro".
    return [];
  }
}

const defaultDeps: VerifyDeps = {
  txtRecords,
  getProjectDomain,
  addProjectDomain,
  verifyProjectDomain,
  isDomainMisconfigured,
  setProjectDomainRedirect,
  activeDomainsAt,
};

function toRecords(challenges: VercelChallenge[]): DnsRecord[] {
  return challenges.map((c) => ({ tipo: "TXT" as const, nome: c.domain, valor: c.value }));
}

function pending(problem: VerifyProblem, challenges: DnsRecord[] = []): VerifyOutcome {
  return { active: false, problem, challenges };
}

/**
 * Leva um domínio pendente até ativo, parando no primeiro problema.
 *
 * A prova de posse vem ANTES de qualquer chamada à Vercel: sem ela, um tenant
 * que cadastrasse o subdomínio de outra loja (com o CNAME esquecido apontando
 * para a Vercel) assumiria o endereço — e o projeto viraria depósito de
 * domínio alheio.
 */
export async function verifyCustomDomain(
  hostname: string,
  token: string,
  deps: VerifyDeps = defaultDeps,
): Promise<VerifyOutcome> {
  const { txt } = dnsRecordsFor(hostname, token);
  if (!(await deps.txtRecords(txt.nome)).includes(txt.valor)) return pending("txt");

  try {
    let domain = (await deps.getProjectDomain(hostname)) ?? (await deps.addProjectDomain(hostname));
    if (domain.redirect) {
      // Era o par de um domínio do site: assim os links cairiam na raiz. Site ativo fica como está.
      if ((await deps.activeDomainsAt(hostname)).length > 0) return pending("em-uso");
      domain = await deps.setProjectDomainRedirect(hostname, null);
    }
    if (!domain.verified) domain = await deps.verifyProjectDomain(hostname);
    if (!domain.verified) {
      // Raro: a raiz do domínio mora em outra conta Vercel e ela pede o desafio dela.
      return pending(
        "vercel-verificacao",
        toRecords(domain.verification),
      );
    }
    if (await deps.isDomainMisconfigured(hostname)) return pending("dns");
    return { active: true };
  } catch (err) {
    // 409 = o host está preso a outro projeto Vercel (o site da loja, por exemplo).
    if (err instanceof VercelApiError && err.status === 409) return pending("em-uso");
    console.error(`[custom-domains] verificação de ${hostname}:`, err);
    return pending("vercel-erro");
  }
}

export type VerifySiteDeps = Omit<VerifyDeps, "isDomainMisconfigured"> & {
  getDomainConfig: typeof getDomainConfig;
};

const defaultSiteDeps: VerifySiteDeps = {
  txtRecords,
  getProjectDomain,
  addProjectDomain,
  setProjectDomainRedirect,
  verifyProjectDomain,
  getDomainConfig,
  activeDomainsAt,
};

/**
 * O mesmo para o domínio principal: o endereço escolhido serve, e o par com ou sem `www.` redireciona para ele.
 *
 * Antes de tocar na Vercel, além da posse (na raiz), confere se o endereço já está ativo em outro lugar. Um domínio de
 * links em `www.loja.com.br` está no mesmo projeto: sem isto, o par viraria redirecionamento e os links dele cairiam.
 *
 * Com o site da loja na frente (`frontPaths`), o endereço continua nele: a posse basta, e nem a Vercel nem o DNS entram.
 */
export async function verifySiteDomain(
  domain: Pick<CustomDomain, "tenantId" | "hostname" | "aliasHostname" | "verificationToken" | "frontPaths">,
  deps: VerifySiteDeps = defaultSiteDeps,
): Promise<VerifyOutcome> {
  const { hostname, aliasHostname } = domain;
  if (!aliasHostname) throw new Error("domínio do site sem o par");
  const txt = siteOwnershipRecord(hostname, domain.verificationToken);
  if (!(await deps.txtRecords(txt.nome)).includes(txt.valor)) return pending("txt");

  if (domain.frontPaths) return (await deps.activeDomainsAt(hostname)).length > 0 ? pending("em-uso") : { active: true };

  // Coloca o host no projeto com o destino certo, inclusive o que sobrou de um cadastro antigo.
  const place = async (name: string, redirectTo: string | null) => {
    let d = (await deps.getProjectDomain(name)) ?? (await deps.addProjectDomain(name, redirectTo ?? undefined));
    if ((d.redirect ?? null) !== redirectTo) d = await deps.setProjectDomainRedirect(name, redirectTo);
    return d.verified ? d : deps.verifyProjectDomain(name);
  };

  try {
    // O principal antes do par: a Vercel só aceita redirecionar para um host que já está no projeto.
    for (const [name, redirectTo] of [[hostname, null], [aliasHostname, hostname]] as const) {
      // A cada host, e não uma vez só: o endereço pode ter sido ativado em outro uso durante as chamadas anteriores.
      if ((await deps.activeDomainsAt(name)).length > 0) return pending("em-uso");
      const placed = await place(name, redirectTo);
      if (!placed.verified) return pending("vercel-verificacao", toRecords(placed.verification));
    }

    const apex = apexOf(hostname);
    const www = `www.${apex}`;
    const [apexConfig, wwwConfig] = await Promise.all([deps.getDomainConfig(apex), deps.getDomainConfig(www)]);
    if (!apexConfig.misconfigured && !wwwConfig.misconfigured) return { active: true };

    const missing: DnsRecord[] = [];
    if (apexConfig.misconfigured) missing.push({ tipo: "A", nome: apex, valor: apexConfig.ipv4 ?? "" });
    if (wwwConfig.misconfigured) missing.push({ tipo: "CNAME", nome: www, valor: wwwConfig.cname ?? "" });
    if (missing.some((r) => !r.valor)) throw new Error("a Vercel não disse o valor do registro");
    return pending("dns", missing);
  } catch (err) {
    if (err instanceof VercelApiError && err.status === 409) return pending("em-uso");
    console.error(`[custom-domains] verificação do site ${hostname}:`, err);
    return pending("vercel-erro");
  }
}
