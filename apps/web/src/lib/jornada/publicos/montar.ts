import { z } from "zod";

import { regra } from "./regra";

/** O que a tela manda para montar, contar e mudar uma lista da loja. Puro: a tela usa os tipos. */

export const MAX_MONTADAS = 30;

const nome = z.string().trim().min(1).max(80).regex(/^\P{Cc}*$/u);
const uso = z.enum(["parecidas", "volta", "fora"]);

export const pedidoDeNovoPublico = z.strictObject({ nome, regra, uso });
export type NovoPublico = z.infer<typeof pedidoDeNovoPublico>;

export const pedidoDeContagem = z.strictObject({ regra });
export type PedidoDeContagem = z.infer<typeof pedidoDeContagem>;
/** Quantas pessoas cumprem a regra hoje, antes de ver quem pode sair. */
export type Contagem = { achadas: number };

export const pedidoDeMudanca = z
  .strictObject({ nome, regra, uso, ativa: z.boolean() })
  .partial()
  .refine((m) => Object.values(m).some((v) => v !== undefined));
export type MudancaDoPublico = z.infer<typeof pedidoDeMudanca>;

/** Para comparar nomes: maiúscula e acento não contam. */
export const nomeSimples = (s: string): string => s.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
