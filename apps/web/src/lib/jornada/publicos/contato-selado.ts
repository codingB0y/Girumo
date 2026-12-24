import "server-only";

import { abrir, chaveDeIntegracoes, selar } from "@/lib/security/secret-box";

/**
 * Os telefones (`phone_key`) de quem pediu para ser esquecida, cifrados, enquanto a saída dela não é confirmada. Só existe
 * quando o envio à Meta vai em texto (`meta-forma.ts`): em hash, a fila basta.
 */
const contexto = (tenantId: string) => `publicos:${tenantId}:saida`;
const CHAVE = /^[1-9]\d{9}$/;

export function selarContato(tenantId: string, telefones: readonly string[]): string {
  const chave = chaveDeIntegracoes();
  if (!chave) throw new Error("publicos: sem chave para selar o contato");
  return selar(JSON.stringify(telefones), contexto(tenantId), chave);
}

/** O que não abre vale como nenhum: a saída vai com o hash. O log não leva nada do que está dentro. */
export function abrirContato(tenantId: string, selado: string): string[] {
  try {
    const chave = chaveDeIntegracoes();
    if (!chave) throw new Error("sem chave");
    const lido: unknown = JSON.parse(abrir(selado, contexto(tenantId), chave));
    return Array.isArray(lido) ? lido.filter((x): x is string => typeof x === "string" && CHAVE.test(x)) : [];
  } catch {
    console.warn(`[jornada/publicos] loja ${tenantId}: contato selado não abriu`);
    return [];
  }
}
