import { sha256Hex } from "@/lib/meta/dados-do-cliente";

import { numerosDaChave } from "./telefone";

/** O corpo de um lote da fila para o Google (Data Manager, `events:ingest`). Puro. */

export type CliqueDoGoogle = { gclid: string | null; gbraid: string | null; wbraid: string | null };
export type DadosParaGoogle = {
  chave: string;
  em: Date;
  clique: CliqueDoGoogle | null;
  /** As chaves (DDD + 8 finais): saem em E.164 e em hash, com e sem o nono dígito. */
  telefones: readonly string[];
  /** Já em hash (SHA-256 do e-mail em minúsculas). */
  emails: readonly string[];
  /** `null` = conversão sem valor. */
  valor: number | null;
  /** A pessoa respondeu "pode" ao aviso. Sem a resposta, o campo não vai: não se afirma o que ela não disse. */
  consentiu: boolean;
};
export type EventoDoGoogle = {
  transactionId: string;
  eventTimestamp: string;
  eventSource: "WEB";
  adIdentifiers?: Partial<Record<keyof CliqueDoGoogle, string>>;
  userData?: { userIdentifiers: ({ emailAddress: string } | { phoneNumber: string })[] };
  conversionValue?: number;
  currency?: "BRL";
  consent?: { adUserData: "CONSENT_GRANTED"; adPersonalization: "CONSENT_GRANTED" };
};
export type DestinoDoGoogle = { conta: string; conversao: string; loginConta: string | null };

/** O teto do Google por evento. */
const MAX_IDENTIFICADORES = 10;

export function telefonesParaGoogle(telefones: readonly string[]): string[] {
  return [...new Set(telefones.flatMap(numerosDaChave))].map((n) => sha256Hex(`+${n}`));
}

/** `null` = nem clique, nem telefone, nem e-mail: o Google não teria com quem casar. */
export function eventoDoGoogle(d: DadosParaGoogle): EventoDoGoogle | null {
  const cliques = Object.entries(d.clique ?? {}).filter((par): par is [keyof CliqueDoGoogle, string] => !!par[1]);
  const userIdentifiers = [
    ...[...new Set(d.emails)].map((emailAddress) => ({ emailAddress })),
    ...telefonesParaGoogle(d.telefones).map((phoneNumber) => ({ phoneNumber })),
  ].slice(0, MAX_IDENTIFICADORES);
  if (cliques.length === 0 && userIdentifiers.length === 0) return null;
  return {
    transactionId: d.chave,
    eventTimestamp: d.em.toISOString(),
    eventSource: "WEB",
    ...(cliques.length > 0 ? { adIdentifiers: Object.fromEntries(cliques) } : {}),
    ...(userIdentifiers.length > 0 ? { userData: { userIdentifiers } } : {}),
    ...(d.valor === null ? {} : { conversionValue: Math.round(d.valor * 100) / 100, currency: "BRL" as const }),
    ...(d.consentiu ? { consent: { adUserData: "CONSENT_GRANTED" as const, adPersonalization: "CONSENT_GRANTED" as const } } : {}),
  };
}

export function corpoDoLote(d: DestinoDoGoogle, events: readonly EventoDoGoogle[], validateOnly: boolean) {
  return {
    destinations: [
      {
        operatingAccount: { accountType: "GOOGLE_ADS", accountId: d.conta },
        ...(d.loginConta ? { loginAccount: { accountType: "GOOGLE_ADS", accountId: d.loginConta } } : {}),
        productDestinationId: d.conversao,
      },
    ],
    events,
    ...(events.some((e) => e.userData) ? { encoding: "HEX" } : {}),
    validateOnly,
  };
}

/** Os textos que o Google pode repetir na mensagem de erro, e que não podem ir para o log. */
export function idsDoLote(d: DestinoDoGoogle, events: readonly EventoDoGoogle[]): string[] {
  return [
    d.conta, d.conversao, d.loginConta,
    ...events.flatMap((e) => [
      e.transactionId, ...Object.values(e.adIdentifiers ?? {}), ...(e.userData?.userIdentifiers ?? []).flatMap((u) => Object.values(u) as string[]),
    ]),
  ].filter((v): v is string => !!v);
}

export type ResultadoDoPedido =
  | { pronto: false }
  /** Índice do evento no pedido → o motivo. `todos`: a recusa valeu para o pedido inteiro. */
  | { pronto: true; recusados: ReadonlyMap<number, string>; todos: string | null };

const RAZAO = /^[A-Z][A-Z0-9_]{0,99}$/;
const razaoLimpa = (v: unknown): string => (typeof v === "string" && RAZAO.test(v) ? v.replace(/^PROCESSING_ERROR_REASON_/, "") : "SEM_MOTIVO");

/** O corpo de `requestStatus:retrieve`. Um destino por pedido: só o primeiro interessa. */
export function lerResultadoDoPedido(bruto: unknown): ResultadoDoPedido {
  type Conta = { reason?: unknown; recordIndices?: unknown };
  const destino = (bruto as { requestStatusPerDestination?: { requestStatus?: unknown; errorInfo?: { errorCounts?: Conta[] } }[] } | null)
    ?.requestStatusPerDestination?.[0];
  const situacao = destino?.requestStatus;
  if (situacao === "SUCCESS") return { pronto: true, recusados: new Map(), todos: null };
  if (situacao !== "FAILED" && situacao !== "PARTIAL_SUCCESS") return { pronto: false };
  const contas = Array.isArray(destino?.errorInfo?.errorCounts) ? destino.errorInfo.errorCounts : [];
  const recusados = new Map<number, string>();
  for (const c of contas) {
    for (const i of Array.isArray(c.recordIndices) ? c.recordIndices : []) if (Number.isInteger(Number(i))) recusados.set(Number(i), razaoLimpa(c.reason));
  }
  return { pronto: true, recusados, todos: situacao === "FAILED" && recusados.size === 0 ? razaoLimpa(contas[0]?.reason) : null };
}

/** Já estava lá: o reenvio de quem morreu entre mandar e gravar. A conversão contou uma vez, que é o que se quer. */
export const JA_ESTAVA_LA = "DUPLICATE_TRANSACTION_ID";
