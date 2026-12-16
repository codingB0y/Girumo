// apps/web/src/lib/chat/planilha.ts
import {
  anuncioDaSessao,
  diasAtePedido,
  emailDaSessao,
  respostasDaSessao,
  type ConversaLida,
} from "@/lib/chat/conversas";
import type { ChatFlow } from "@/lib/chat/tipos";
import { dayBR, dayBROf, horaBR } from "@/lib/date-br";

/**
 * A planilha das conversas qualificadas (PR 10): só quem passou, os únicos com nome e número. CSV em UTF-8 com
 * BOM (o Excel abre o acento certo), separador `;` (o Excel em português separa as colunas sozinho), CRLF.
 */

export const PLANILHA_MAX = 2000;
export const COLUNAS_DA_PLANILHA = [
  "Quando",
  "Nome",
  "WhatsApp",
  "E-mail",
  "Etiqueta",
  "Campanha",
  "Conjunto",
  "Anúncio",
  "Pedido no Bling",
  "Dias até o pedido",
  "Respostas",
] as const;

/** Célula que o Excel/Sheets leria como fórmula (`=`, `+`, `-`, `@`, tab ou CR no começo) ganha `'` na frente. */
const FORMULA = /^\s*[=+\-@]|^[\t\r]/;

/** Toda célula entre aspas: `;`, aspas e quebra de linha no texto não quebram a linha. */
export function celulaDoCsv(valor: string): string {
  const seguro = FORMULA.test(valor) ? `'${valor}` : valor;
  return `"${seguro.replace(/"/g, '""')}"`;
}

/** `+5511900000000` → `(11) 90000-0000`: o Excel não lê como número e a célula não começa com `+`. */
export function telefoneLegivel(whatsapp: string | null): string {
  let d = (whatsapp ?? "").replace(/\D/g, "");
  if (d.startsWith("55") && d.length >= 12) d = d.slice(2);
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return d;
}

/** `07/12/2026 14:02`, em Brasília. */
export function quandoNaPlanilha(iso: string): string {
  const dia = dayBROf(iso);
  if (!dia) return "";
  const [a, m, d] = dia.split("-");
  return `${d}/${m}/${a} ${horaBR(iso)}`;
}

const texto = (v: string | null | undefined) => v?.trim() ?? "";

/** Uma linha por conversa qualificada; as outras ficam de fora (`null`). */
export function linhaDaPlanilha(c: ConversaLida, roteiro: ChatFlow | null): string[] | null {
  const s = c.sessao;
  if (s.status !== "qualificado") return null;
  const anuncio = anuncioDaSessao(s);
  const email = emailDaSessao(s, roteiro);
  return [
    quandoNaPlanilha(s.created_at),
    texto(s.fields?.nome),
    telefoneLegivel(c.cadastro?.whatsapp ?? null),
    email === "deu" ? "deu o e-mail" : email === "pulou" ? "pulou" : "",
    texto(s.label),
    texto(anuncio.campanha),
    texto(anuncio.conjunto),
    texto(anuncio.anuncio),
    c.pedido ? c.pedido.valor.toFixed(2).replace(".", ",") : "",
    c.pedido ? String(diasAtePedido(c.pedido.cadastroEm, c.pedido.primeiroEm)) : "",
    respostasDaSessao(s, roteiro)
      .map((r) => `${r.rotulo}: ${r.valor}`)
      .join(" | "),
  ];
}

/** O arquivo inteiro. `roteiros` = versão → roteiro daquela versão (ausente: respostas pelos ids). */
export function csvDasConversas(conversas: readonly ConversaLida[], roteiros: ReadonlyMap<number, ChatFlow | null>): string {
  const linhas = conversas.flatMap((c) => {
    const l = linhaDaPlanilha(c, roteiros.get(c.sessao.flow_version) ?? null);
    return l ? [l] : [];
  });
  return `﻿${[[...COLUNAS_DA_PLANILHA], ...linhas].map((l) => l.map(celulaDoCsv).join(";")).join("\r\n")}\r\n`;
}

export function nomeDaPlanilha(agora: Date): string {
  return `conversas-do-chat-${dayBR(agora)}.csv`;
}
