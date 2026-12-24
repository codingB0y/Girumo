import { numerosDaChave } from "@/lib/jornada/conversoes/telefone";
import { sha256Hex } from "@/lib/meta/dados-do-cliente";

import type { Liberada } from "./regra";

/**
 * Como o contato vai à Zernio, que o repassa à Meta. É O ÚNICO lugar que decide:
 *
 * - `hash`: SHA-256 pronto, daqui. A Zernio o aceita, e avisa que no telefone é o texto que casa.
 * - `texto`: o telefone aberto, e a Zernio embaralha antes de passar à Meta. É dado de cliente saindo sem embaralhar: só com
 *   o OK do Igor, e depois de o teste da primeira conta mostrar que em hash não casa (`system/jornada/C4.md`).
 *
 * O e-mail vai sempre em hash: é só o que a Jornada guarda. No banco fica sempre o hash, nas duas formas.
 */
export type Forma = "hash" | "texto";
export const FORMA: Forma = "hash";

const MAX_POR_PESSOA = 10;

/** `ph:<hash>` → o número, com 55 e sem o +: é assim que a Meta faz o hash dela. */
export function numerosPorHash(chaves: readonly string[]): Map<string, string> {
  return new Map([...new Set(chaves.flatMap(numerosDaChave))].map((n) => [`ph:${sha256Hex(n)}`, n]));
}

/** O telefone primeiro, como no Google: é por ele que quem está no grupo é reconhecido. */
export function hashesParaMeta(p: Pick<Liberada, "telefones" | "emails">): { vao: string[]; dela: string[] } {
  const dela = [...numerosPorHash(p.telefones).keys(), ...[...new Set(p.emails)].map((h) => `em:${h}`)];
  return { vao: dela.slice(0, MAX_POR_PESSOA), dela };
}

export type LinhaDaZernio = { email: string } | { phone: string };

/** Um contato por linha: a mesma linha que põe é a que tira, mesmo quando só parte dos contatos da pessoa sai. */
export function linhasDaZernio(hashes: readonly string[], numeros: ReadonlyMap<string, string>, forma: Forma): LinhaDaZernio[] {
  return hashes.map((h) => {
    if (h.startsWith("em:")) return { email: h.slice(3) };
    const numero = forma === "texto" ? numeros.get(h) : undefined;
    return { phone: numero ? `+${numero}` : h.slice(3) };
  });
}
