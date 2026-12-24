/**
 * O resumo da semana (Jornada X1): o que o e-mail de segunda e o cartão da aba Funil dizem. Os dois chamam
 * `resumoDaSemana` com o relatório da mesma semana, e por isso não mostram números diferentes. Puro: sem React e sem
 * o relógio do navegador (quem chama passa o "agora").
 */
import { dayBR } from "@/lib/date-br";
import { contagem, dinheiro, inteiro, HREF_INTEGRACAO_DO_SITE } from "@/lib/resultados/anuncios-tela";
import { somarDias, type Periodo } from "@/lib/resultados/periodo-anuncios";

import type { LinhaDoCorte, RelatorioDaJornada } from "./relatorio";

/** De segunda a domingo da última semana que já acabou, no dia de São Paulo. */
export function ultimaSemanaFechada(agora: Date): Periodo {
  const hoje = dayBR(agora);
  const diaDaSemana = new Date(`${hoje}T00:00:00Z`).getUTCDay(); // 0 = domingo
  const segundaDestaSemana = somarDias(hoje, -((diaDaSemana + 6) % 7));
  return { de: somarDias(segundaDestaSemana, -7), ate: somarDias(segundaDestaSemana, -1) };
}

const MES = new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" });
const diaEMes = (dia: string) => ({ d: Number(dia.slice(8)), mes: MES.format(new Date(`${dia}T00:00:00Z`)) });

/** "14 a 20 de dezembro" ou "28 de dezembro a 3 de janeiro". */
export function nomeDaSemana({ de, ate }: Periodo): string {
  const inicio = diaEMes(de);
  const fim = diaEMes(ate);
  return inicio.mes === fim.mes
    ? `${inicio.d} a ${fim.d} de ${fim.mes}`
    : `${inicio.d} de ${inicio.mes} a ${fim.d} de ${fim.mes}`;
}

export type AcaoId =
  | "etiqueta" | "codigo" | "semana_boa" | "sem_pagamento" | "falam_nao_compram" | "chegam_nao_falam" | "poucas_visitas";

export type ResumoDaSemana = {
  vendido: number;
  pagos: number;
  comparacao: { texto: string; tom: "alta" | "queda" | "neutro" };
  origens: { nome: string; detalhe: string | null; vendido: number }[];
  /** Onde mais gente parou; `null` quando não há base para dizer. */
  perda: string | null;
  /** `null` para quem não tem `ads:manage` e para quem não lançou gasto. */
  anuncios: { gasto: number; vendido: number; vezes: number | null } | null;
  acao: { id: AcaoId; texto: string; rotulo: string; href: string };
};

/** Com menos que isto, porcentagem, razão e passo do cone não dizem nada. */
const MINIMO = 5;
const PARTE_SEM_ORIGEM = 0.3;
const ALTA_DA_SEMANA_BOA = 1.2;

function comparacao(r: RelatorioDaJornada): ResumoDaSemana["comparacao"] {
  const { vendido, pagos, anterior } = r;
  if (!(anterior.vendido > 0)) return { texto: "Na semana anterior não houve venda paga.", tom: "neutro" };
  if (pagos < MINIMO || anterior.pagos < MINIMO) {
    const pedidos = contagem(anterior.pagos, "pedido pago", "pedidos pagos");
    return { texto: `Na semana anterior: ${dinheiro(anterior.vendido)} (${pedidos}).`, tom: "neutro" };
  }
  const mudou = Math.round(((vendido - anterior.vendido) / anterior.vendido) * 100);
  if (mudou === 0) return { texto: "Igual à semana anterior.", tom: "neutro" };
  return {
    texto: `${inteiro(Math.abs(mudou))}% a ${mudou > 0 ? "mais" : "menos"} que na semana anterior.`,
    tom: mudou > 0 ? "alta" : "queda",
  };
}

/** Os passos do cone da loja toda: do índice da faixa para a seguinte. */
const PASSOS: readonly { fizeram: string; naoFez: (n: number) => string }[] = [
  { fizeram: "visitaram", naoFez: (n) => (n === 1 ? "saiu sem mostrar interesse" : "saíram sem mostrar interesse") },
  { fizeram: "mostraram interesse", naoFez: (n) => (n === 1 ? "não deixou contato" : "não deixaram contato") },
  { fizeram: "deixaram contato", naoFez: (n) => (n === 1 ? "não fez pedido" : "não fizeram pedido") },
  { fizeram: "fizeram pedido", naoFez: (n) => (n === 1 ? "não pagou" : "não pagaram") },
];

/**
 * O passo em que a menor parte das pessoas segue. Em número de pessoas seria sempre o primeiro (o topo do cone é muito
 * maior). Empate: o primeiro.
 */
function maiorPerda(faixas: RelatorioDaJornada["faixas"]): { passo: number; texto: string } | null {
  let pior: { passo: number; segue: number; base: number; perdidas: number } | null = null;
  for (let passo = 0; passo < PASSOS.length && passo + 1 < faixas.length; passo++) {
    const base = faixas[passo].pessoas;
    const perdidas = base - faixas[passo + 1].pessoas;
    if (base < MINIMO || perdidas <= 0) continue;
    const segue = faixas[passo + 1].pessoas / base;
    if (!pior || segue < pior.segue) pior = { passo, segue, base, perdidas };
  }
  if (!pior) return null;
  const { fizeram, naoFez } = PASSOS[pior.passo];
  return {
    passo: pior.passo,
    texto: `De ${inteiro(pior.base)} pessoas que ${fizeram}, ${inteiro(pior.perdidas)} ${naoFez(pior.perdidas)}.`,
  };
}

/** A origem conhecida com o maior número na coluna pedida. */
function maiorOrigem(origens: readonly LinhaDoCorte[], coluna: "contatos" | "visitas"): string | null {
  let maior: LinhaDoCorte | null = null;
  for (const l of origens) {
    if (l.tipo !== "sem" && l[coluna] > 0 && (!maior || l[coluna] > maior[coluna])) maior = l;
  }
  return maior?.nome ?? null;
}

const noFunil = (id: AcaoId, texto: string): ResumoDaSemana["acao"] => ({
  id, texto, rotulo: "Ver o funil", href: "/painel/resultados",
});

/** Regra fixa, a primeira que vale. */
function escolherAcao(
  r: RelatorioDaJornada,
  origens: readonly LinhaDoCorte[],
  maisVendeu: string | undefined,
  passo: number | null,
): ResumoDaSemana["acao"] {
  if ((r.faixas[0]?.pessoas ?? 0) === 0) {
    return {
      id: "etiqueta",
      texto: "Amanhã, instale a etiqueta no site da loja. Sem ela não dá para saber de onde vem cada venda.",
      rotulo: "Instalar a etiqueta",
      href: HREF_INTEGRACAO_DO_SITE,
    };
  }
  const semOrigem = r.tipos.find((t) => t.tipo === "sem")?.valor ?? 0;
  if (r.vendido > 0 && semOrigem / r.vendido >= PARTE_SEM_ORIGEM) {
    return {
      id: "codigo",
      texto:
        "Amanhã, ao registrar uma venda, peça o código que vem na mensagem da cliente. Assim a venda fica ligada à visita dela.",
      rotulo: "Registrar venda",
      href: "/painel/vendas",
    };
  }
  if (r.pagos >= MINIMO && r.anterior.pagos >= MINIMO && r.vendido >= ALTA_DA_SEMANA_BOA * r.anterior.vendido) {
    return noFunil(
      "semana_boa",
      maisVendeu
        ? `Amanhã, repita o que trouxe venda nesta semana. A origem que mais vendeu foi ${maisVendeu}.`
        : "Amanhã, veja no funil o que trouxe venda e repita.",
    );
  }
  if (passo === 3) {
    return noFunil(
      "sem_pagamento",
      "Amanhã, chame no WhatsApp quem fez pedido e ainda não pagou, e pergunte se faltou alguma coisa.",
    );
  }
  if (passo === 2) {
    const origem = maiorOrigem(origens, "contatos");
    const comece = origem ? ` Comece por quem veio de ${origem}.` : "";
    return noFunil("falam_nao_compram", `Amanhã, chame no WhatsApp quem deixou contato e ainda não fez pedido.${comece}`);
  }
  if (passo !== null) {
    const origem = maiorOrigem(origens, "visitas");
    const mais = origem ? ` A origem com mais visitas foi ${origem}.` : "";
    return noFunil(
      "chegam_nao_falam",
      `Amanhã, abra no celular a página que as pessoas mais visitam e deixe o botão do WhatsApp no começo dela.${mais}`,
    );
  }
  return {
    id: "poucas_visitas",
    texto: "Amanhã, poste no grupo o link de uma página da loja. Ainda há poucas visitas para saber onde as pessoas param.",
    rotulo: "Abrir campanhas",
    href: "/painel/campanhas",
  };
}

/**
 * `semana` é o `journey_report` da loja toda na semana fechada (`anterior` já é a semana antes dela, com a mesma conta)
 * e `origens`, o corte por origem da mesma semana.
 */
export function resumoDaSemana(semana: RelatorioDaJornada, origens: readonly LinhaDoCorte[]): ResumoDaSemana {
  const tres = origens
    .filter((l) => l.tipo !== "sem" && l.vendido > 0)
    .sort((a, b) => b.vendido - a.vendido)
    .slice(0, 3)
    .map(({ nome, detalhe, vendido }) => ({ nome, detalhe, vendido }));
  const perda = maiorPerda(semana.faixas);
  const doAnuncio = semana.tipos.find((t) => t.tipo === "pago")?.valor ?? 0;
  const { gasto } = semana;

  return {
    vendido: semana.vendido,
    pagos: semana.pagos,
    comparacao: comparacao(semana),
    origens: tres,
    perda: perda?.texto ?? null,
    anuncios:
      gasto !== null && gasto > 0
        ? { gasto, vendido: doAnuncio, vezes: semana.pagos >= MINIMO ? doAnuncio / gasto : null }
        : null,
    acao: escolherAcao(semana, origens, tres[0]?.nome, perda?.passo ?? null),
  };
}
