/**
 * O que o painel recebe e mostra sobre o domínio próprio. Sem `server-only`:
 * o cartão de Configurações e o hook dos links importam daqui — por isso os
 * imports do store e da verificação são SÓ de tipo.
 */
import type { CustomDomain, DomainPurpose } from "@/lib/stores/custom-domains";
import { dnsRecordsFor, siteOwnershipRecord, type DnsRecord } from "./hostname";
import type { VerifyProblem } from "./verify";

export type DominioView = {
  hostname: string;
  status: "pending" | "active";
  problema: string | null;
  verificadoEm: string | null;
  registros: DnsRecord[];
  /** Só no domínio do site: o endereço que redireciona para `hostname`. */
  par?: string;
  /** Só no domínio do site, quando o site da loja continua nele: os endereços que ele busca no Girumo. */
  frente?: string[];
};

function registrosDe(domain: CustomDomain): Pick<DominioView, "registros" | "par" | "frente"> {
  if (domain.purpose === "site") {
    // O A e o CNAME só depois da posse, com o valor que a Vercel responder (`desafios` da verificação).
    return {
      registros: [siteOwnershipRecord(domain.hostname, domain.verificationToken)],
      ...(domain.aliasHostname ? { par: domain.aliasHostname } : {}),
      ...(domain.frontPaths ? { frente: domain.frontPaths } : {}),
    };
  }
  const { cname, txt } = dnsRecordsFor(domain.hostname, domain.verificationToken);
  return { registros: [cname, txt] };
}

export function toDominioView(domain: CustomDomain): DominioView {
  return {
    hostname: domain.hostname,
    status: domain.status,
    problema: domain.lastError,
    verificadoEm: domain.verifiedAt,
    ...registrosDe(domain),
  };
}

const PROBLEMAS: Record<VerifyProblem, string> = {
  txt: "Ainda não encontramos o registro TXT. Depois de criar, ele pode levar até 1 hora para aparecer.",
  dns: "O registro CNAME ainda não aponta para o Girumo. Confira o valor e, se usa Cloudflare, deixe a nuvem cinza (somente DNS).",
  "em-uso": "Este endereço está ligado a outro site ou conta. Use outro subdomínio ou fale com o suporte.",
  "vercel-verificacao": "O provedor pediu uma confirmação extra. Clique em Verificar agora para ver o registro que falta.",
  "vercel-erro": "Não conseguimos verificar agora. Tente de novo em alguns minutos.",
};

const PROBLEMAS_DO_SITE: Partial<Record<VerifyProblem, string>> = {
  dns: "Falta apontar o endereço para o Girumo. Clique em Verificar agora para ver qual registro falta e com que valor.",
  "em-uso":
    "Este endereço, com ou sem www, já está ligado a outro lugar: o seu domínio de links, outra conta ou outro site. Fale com o suporte.",
};

/** Frase para o lojista; `null` sem problema ou com código que não conhecemos. */
export function textoDoProblema(problema: string | null, uso: DomainPurpose = "links"): string | null {
  // hasOwnProperty, não `in`: "toString" está em todo objeto.
  if (!problema || !Object.prototype.hasOwnProperty.call(PROBLEMAS, problema)) return null;
  const codigo = problema as VerifyProblem;
  return (uso === "site" ? PROBLEMAS_DO_SITE[codigo] : undefined) ?? PROBLEMAS[codigo];
}

/** `https://<host>` quando a resposta de `/api/dominio` traz domínio ATIVO; senão `null`. */
export function customLinkOrigin(body: unknown): string | null {
  const dominio = (body as { dominio?: Partial<DominioView> | null } | null)?.dominio;
  return dominio?.status === "active" && typeof dominio.hostname === "string" ? `https://${dominio.hostname}` : null;
}
