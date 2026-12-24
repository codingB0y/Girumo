import { z } from "zod";

import { podeSair, respostaDaPessoa } from "@/lib/jornada/conversoes/decidir";

/** As listas prontas, a forma da regra e quem pode ir para fora (contrato em "Públicos (C3 a C5)"). Puro. */

export const BASES = ["pagou", "acima_de", "contato_sem_compra", "sacola", "sumiu", "no_grupo", "fora_do_perfil", "viu_produto", "frete"] as const;

/** As mesmas recusas de `audience_people`. `dias` não muda nada em `no_grupo`: é quem está lá hoje. */
export const regra = z
  .strictObject({
    base: z.enum(BASES),
    dias: z.int().min(1).max(365),
    valor: z.number().positive().max(10_000_000).optional(),
    produto: z.string().min(1).max(80).optional(),
    funil: z.union([z.enum(["todos", "vip", "x1", "loja", "catalogo", "quiz", "bio"]), z.templateLiteral(["f_", z.string().regex(/^[a-z0-9_-]{1,40}$/)])]).optional(),
  })
  .refine((r) => (r.base === "acima_de") === (r.valor !== undefined))
  .refine((r) => r.produto === undefined || r.base === "viu_produto" || r.base === "sacola")
  .refine((r) => r.funil === undefined || r.funil === "todos" || r.base !== "no_grupo");
export type Regra = z.infer<typeof regra>;

/** `parecidas`: achar gente parecida. `volta`: chamar de novo. `fora`: não gastar com ela. */
export type UsoDoPublico = "parecidas" | "volta" | "fora";
export type PublicoPronto = { chave: string; nome: string; regra: Regra; uso: UsoDoPublico };

export const PRONTOS: readonly PublicoPronto[] = [
  { chave: "pagou", nome: "Pagou nos últimos 180 dias", regra: { base: "pagou", dias: 180 }, uso: "parecidas" },
  { chave: "acima_de", nome: "Pedido acima de R$ 500", regra: { base: "acima_de", dias: 365, valor: 500 }, uso: "parecidas" },
  { chave: "contato_sem_compra", nome: "Deixou contato e não comprou, 30 dias", regra: { base: "contato_sem_compra", dias: 30 }, uso: "volta" },
  { chave: "sacola", nome: "Largou a sacola, 14 dias", regra: { base: "sacola", dias: 14 }, uso: "volta" },
  { chave: "sumiu", nome: "Comprou há mais de 90 dias e sumiu", regra: { base: "sumiu", dias: 90 }, uso: "volta" },
  { chave: "no_grupo", nome: "Já está no grupo", regra: { base: "no_grupo", dias: 1 }, uso: "fora" },
  { chave: "comprou_agora", nome: "Comprou nos últimos 30 dias", regra: { base: "pagou", dias: 30 }, uso: "fora" },
  // O evento do chat, que liga a conversa à pessoa, vive 90 dias.
  { chave: "fora_do_perfil", nome: "Fora do perfil", regra: { base: "fora_do_perfil", dias: 90 }, uso: "fora" },
];

/** Uma linha de `audience_page`. Traz a chave do telefone: nunca vai a log, a erro nem ao navegador. */
export type LinhaDaPagina = {
  m: string;
  /** Cumpre a regra hoje. */
  d: boolean;
  t?: string[];
  e?: string[];
  x?: boolean;
  s?: boolean;
  v?: boolean;
  c?: number[];
  h?: string[];
  q?: string;
};

export type PermissaoDaLoja = { modo: "sem_aviso" | "aviso"; versao: number; semVisita: boolean; declarado: boolean };

declare const passou: unique symbol;
/** Quem pode ir para fora. Só `liberar` cria uma, e nenhum destino aceita outra coisa. */
export type Liberada = {
  readonly membro: string;
  /** Chaves de telefone (DDD + 8 finais). */
  readonly telefones: readonly string[];
  /** Já em hash (SHA-256 do e-mail em minúsculas). */
  readonly emails: readonly string[];
  /** Respondeu "pode" ao aviso. Sem a resposta, não se afirma o que ela não disse. */
  readonly consentiu: boolean;
  readonly [passou]: true;
};

/** `null` = não cumpre a regra, não pode sair, ou não há por onde a plataforma a reconhecer. */
export function liberar(l: LinhaDaPagina, loja: PermissaoDaLoja): Liberada | null {
  if (!l.d) return null;
  const resposta = respostaDaPessoa(
    [...(l.s ? [{ resposta: "so_medir" as const, versao: null }] : []), ...(l.c ?? []).map((versao) => ({ resposta: "pode" as const, versao }))],
    loja.versao,
  );
  const decisao = podeSair({
    uso: "publico", aviso: loja.modo, resposta, visitou: l.v === true, semVisita: loja.semVisita, declarado: loja.declarado, descadastrada: l.x === true,
  });
  const [telefones, emails] = [l.t ?? [], l.e ?? []];
  if (!decisao.envia || telefones.length + emails.length === 0) return null;
  return { membro: l.m, telefones, emails, consentiu: resposta === "pode" } as unknown as Liberada;
}

export type Passo = "entra" | "sai" | "nada";

/**
 * O que muda para um membro. `vao`: os hashes que o destino mandaria hoje; `dela`: todos os que são dela.
 * Um hash já mandado que deixou de ser dela tira a linha inteira: ela volta com os de agora quando a saída for confirmada.
 */
export function decidirMembro(l: LinhaDaPagina, p: { vao: readonly string[]; dela: readonly string[]; podeEntrar: boolean; renovarAntesDe: Date }): Passo {
  const mandados = l.h ?? [];
  if (p.vao.length === 0) return mandados.length > 0 ? "sai" : "nada";
  if (mandados.some((h) => !p.dela.includes(h))) return "sai";
  if (!p.podeEntrar) return "nada";
  const emDia = l.q !== undefined && Date.parse(l.q) > p.renovarAntesDe.getTime() && p.vao.every((h) => mandados.includes(h));
  return emDia ? "nada" : "entra";
}
