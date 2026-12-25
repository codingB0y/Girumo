/**
 * O resumo da semana (Jornada X1): o que o e-mail de segunda e o cartão da aba Funil dizem. Os dois chamam
 * `resumoDaSemana` com o relatório da mesma semana, e por isso não mostram números diferentes. Puro: sem React e sem
 * o relógio do navegador (quem chama passa o "agora").
 */
import { dayBR } from "@/lib/date-br";
import { contagem, dinheiro, inteiro, HREF_INTEGRACAO_DO_SITE } from "@/lib/resultados/anuncios-tela";
import { somarDias, type Periodo } from "@/lib/resultados/periodo-anuncios";

import type { LinhaDoCorte, RelatorioDaJornada } from "./relatorio";
import { enderecoDeQuemParou, enderecoDosSemOrigem } from "./tela-clientes";
import { NOME_DO_TIPO } from "./tela-funil";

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
  | "etiqueta" | "sem_origem" | "semana_boa" | "sem_pagamento" | "falam_nao_compram" | "chegam_nao_falam" | "poucas_visitas";

export type ResumoDaSemana = {
  vendido: number;
  pagos: number;
  comparacao: { texto: string; tom: "alta" | "queda" | "neutro" };
  origens: { nome: string; detalhe: string | null; vendido: number }[];
  /** O passo que mais perde gente; `null` quando não há base para dizer. */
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
  { fizeram: "deixaram contato", naoFez: (n) => (n === 1 ? "não fez pedido na semana" : "não fizeram pedido na semana") },
  { fizeram: "fizeram pedido", naoFez: (n) => (n === 1 ? "não tem pagamento confirmado" : "não têm pagamento confirmado") },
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

/** O corte separa a mesma rede em paga e orgânica, com o mesmo nome: o tipo vai junto, quando se sabe qual é. */
function detalheDaOrigem(l: LinhaDoCorte): string | null {
  if (l.detalhe || !l.tipo || l.tipo === "indefinido") return l.detalhe;
  const tipo = NOME_DO_TIPO[l.tipo].toLocaleLowerCase("pt-BR");
  return tipo === l.nome.toLocaleLowerCase("pt-BR") ? null : tipo === "grupo e whatsapp" ? "grupo e WhatsApp" : tipo;
}

/** Origem que não dá para repetir nem procurar: não entra na ação. Os nomes são os do `journey_breakdown`. */
const NOMES_SEM_ACAO = ["Não identificado", "Outro"];

/** A origem que a ação pode citar, com o maior número na coluna pedida. */
function maiorOrigem(origens: readonly LinhaDoCorte[], coluna: "vendido" | "contatos" | "visitas"): string | null {
  let maior: LinhaDoCorte | null = null;
  for (const l of origens) {
    if (l.tipo === "sem" || l.tipo === "direto" || l.tipo === "indefinido" || NOMES_SEM_ACAO.includes(l.nome)) continue;
    if (l[coluna] > 0 && (!maior || l[coluna] > maior[coluna])) maior = l;
  }
  if (!maior) return null;
  const detalhe = detalheDaOrigem(maior);
  return detalhe ? `${maior.nome} (${detalhe})` : maior.nome;
}

const noFunil = (id: AcaoId, texto: string): ResumoDaSemana["acao"] => ({
  id, texto, rotulo: "Ver o funil", href: "/painel/resultados",
});

/** A lista de quem parou no passo. A tela não tem a semana fechada: os últimos 7 dias são o período mais perto dela. */
const emQuemParou = (id: AcaoId, passo: number, texto: string): ResumoDaSemana["acao"] => ({
  id, texto, rotulo: "Ver quem parou", href: enderecoDeQuemParou("7d", "todos", passo),
});

/** Regra fixa, a primeira que vale. */
function escolherAcao(
  r: RelatorioDaJornada,
  origens: readonly LinhaDoCorte[],
  passo: number | null,
): ResumoDaSemana["acao"] {
  if ((r.faixas[0]?.pessoas ?? 0) === 0) {
    return {
      id: "etiqueta",
      texto: "Amanhã, confira se a etiqueta está no site da loja: nenhuma visita foi medida nessa semana.",
      rotulo: "Conferir a etiqueta",
      href: HREF_INTEGRACAO_DO_SITE,
    };
  }
  const semOrigem = r.tipos.find((t) => t.tipo === "sem")?.valor ?? 0;
  if (r.pagos >= MINIMO && semOrigem / r.vendido >= PARTE_SEM_ORIGEM) {
    return {
      id: "sem_origem",
      texto:
        "Amanhã, marque de onde vieram as vendas sem origem, começando pela maior. Nas próximas, copie o código que vem na mensagem da cliente: no Bling, ele vai nas observações internas do pedido.",
      rotulo: "Marcar a origem",
      href: enderecoDosSemOrigem("30d"),
    };
  }
  if (r.pagos >= MINIMO && r.anterior.pagos >= MINIMO && r.vendido >= ALTA_DA_SEMANA_BOA * r.anterior.vendido) {
    const vendeu = maiorOrigem(origens, "vendido");
    return noFunil(
      "semana_boa",
      vendeu
        ? `Amanhã, repita o que trouxe venda nesta semana por ${vendeu}.`
        : "Amanhã, veja no funil o que trouxe venda e repita.",
    );
  }
  if (passo === 3) {
    return emQuemParou(
      "sem_pagamento",
      passo,
      "Amanhã, confira os pedidos sem pagamento confirmado e chame no WhatsApp quem ainda não pagou.",
    );
  }
  if (passo === 2) {
    const origem = maiorOrigem(origens, "contatos");
    const mais = origem ? ` A origem com mais contatos foi ${origem}.` : "";
    return emQuemParou("falam_nao_compram", passo, `Amanhã, chame no WhatsApp quem deixou contato e não fez pedido nesta semana.${mais}`);
  }
  if (passo === 1) {
    // O interesse já conta o toque no WhatsApp: quem tocou e não mandou a mensagem não vira contato.
    return emQuemParou(
      "chegam_nao_falam",
      passo,
      "Amanhã, abra a sua página no celular e confira se o botão do WhatsApp abre com a mensagem já escrita.",
    );
  }
  if (passo === 0) {
    const origem = maiorOrigem(origens, "visitas");
    const mais = origem ? ` A origem com mais visitas foi ${origem}.` : "";
    return emQuemParou(
      "chegam_nao_falam",
      passo,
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
    .map((l) => ({ nome: l.nome, detalhe: detalheDaOrigem(l), vendido: l.vendido }));
  const perda = maiorPerda(semana.faixas);
  const pago = semana.tipos.find((t) => t.tipo === "pago");
  const doAnuncio = pago?.valor ?? 0;
  const { gasto } = semana;

  return {
    vendido: semana.vendido,
    pagos: semana.pagos,
    comparacao: comparacao(semana),
    origens: tres,
    perda: perda?.texto ?? null,
    anuncios:
      gasto !== null && gasto > 0
        ? { gasto, vendido: doAnuncio, vezes: (pago?.pedidos ?? 0) >= MINIMO ? doAnuncio / gasto : null }
        : null,
    acao: escolherAcao(semana, origens, perda?.passo ?? null),
  };
}
