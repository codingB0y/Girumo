// apps/web/src/lib/jornada/planilha.ts
import { celulaDoCsv } from "@/lib/chat/planilha";
import type { Periodo } from "@/lib/resultados/periodo-anuncios";

import type { Corte, LinhaDoCorte } from "./relatorio";

/** A tabela dos cortes em CSV, no formato da planilha do chat (BOM, `;`, CRLF, célula que não vira fórmula). */

const TITULO: Record<Corte, string> = {
  origem: "Origem", campanha: "Campanha", pagina: "Página", funil: "Funil", palavra: "Palavra", produto: "Produto",
};
const dinheiro = (v: number | null) => (v === null ? "" : v.toFixed(2).replace(".", ","));
const contagem = (v: number | null) => (v === null ? "" : String(v));
const TIPO: Record<NonNullable<LinhaDoCorte["tipo"]>, string> = {
  pago: "pago", organico: "de graça", grupo: "grupo e WhatsApp", direto: "direto", indefinido: "outra origem", sem: "sem origem",
};

export function csvDosCortes(por: Corte, linhas: readonly LinhaDoCorte[], comGasto: boolean): string {
  const produto = por === "produto";
  const titulos = [
    TITULO[por], "Detalhe", "Tipo", "Visitas", ...(produto ? ["Viram", "Na sacola"] : []), "Contatos", "Pedidos", "Vendido",
    ...(comGasto ? ["Gasto", "Retorno"] : []),
  ];
  const corpo = linhas.map((l) => [
    `${l.estimado ? "≈ " : ""}${l.nome}`, l.detalhe ?? "", l.tipo ? TIPO[l.tipo] : "", contagem(l.visitas),
    ...(produto ? [contagem(l.viram), contagem(l.naSacola)] : []), contagem(l.contatos), contagem(l.pedidos), dinheiro(l.vendido),
    ...(comGasto ? [dinheiro(l.gasto), dinheiro(l.retorno)] : []),
  ]);
  return `\uFEFF${[titulos, ...corpo].map((l) => l.map(celulaDoCsv).join(";")).join("\r\n")}\r\n`;
}

export const nomeDaPlanilhaDaJornada = (por: Corte, p: Periodo): string => `jornada-${por}-${p.de}-a-${p.ate}.csv`;
