/**
 * A nota de quem vende: frio, morno ou quente, com os motivos em palavras. Puro: a hora vem de quem chama.
 *
 * Só fato medido entra. "Revende", "orçamento" e afins nunca são pontuados nem deduzidos de texto, e nenhum motivo fala
 * como se a cliente tivesse feito algo errado.
 */
import { dayBR, dayBROf, monthBR, monthBROf } from "@/lib/date-br";

export type Temperatura = "frio" | "morno" | "quente";
export type Nota = { nota: Temperatura; motivos: string[]; texto: string };

export type VisitaDaNota = {
  em: string;
  /** `false`: montada depois, de um cadastro ou aviso. Não conta como visita. */
  medida: boolean;
  /** Conversa que nasceu de anúncio: diz de onde a pessoa veio, e não que ela voltou ao site. Não soma ponto. */
  conversa: boolean;
  produtos: string[];
  fez: string[];
  sacola: string | null;
  pagamento: string | null;
};

export type EntradaDaNota = {
  agora: Date;
  visitas: VisitaDaNota[];
  /** As datas das vendas pagas. */
  compras: string[];
  respondeuQuiz: boolean;
};

const PONTOS = {
  frete: 3,
  sacola: 3,
  produto: 1,
  voltou: 2,
  quiz: 2,
  comprou: 3,
  veioHojeOuOntem: 2,
  veioNaSemana: 1,
  sumiu: -3,
} as const;
const QUENTE_A_PARTIR_DE = 6;
const MORNO_A_PARTIR_DE = 3;
const JANELA_DIAS = 90;
const SEMANA_DIAS = 7;
const MES_DIAS = 30;
const DIA_MS = 86_400_000;
const POUCO = "ainda sabemos pouco";
const MESES = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
] as const;
const PALAVRA: Record<Temperatura, string> = { frio: "Frio", morno: "Morno", quente: "Quente" };

/** Dias de calendário de São Paulo entre o instante e agora. */
function diasAtras(em: string, agora: Date): number {
  const dia = dayBROf(em);
  return dia ? Math.round((Date.parse(dayBR(agora)) - Date.parse(dia)) / DIA_MS) : Number.POSITIVE_INFINITY;
}

function mesDaCompra(em: string, agora: Date): string {
  const mes = monthBROf(em) ?? "";
  const atual = monthBR(agora);
  if (mes === atual) return "já comprou este mês";
  const nome = `já comprou em ${MESES[Number(mes.slice(5, 7)) - 1]}`;
  return mes.slice(0, 4) === atual.slice(0, 4) ? nome : `${nome} de ${mes.slice(0, 4)}`;
}

/** `pontos` ordena a lista de quem chamar primeiro; na tela vai só a nota e os motivos. */
export function notaDoCliente({ agora, visitas, compras, respondeuQuiz }: EntradaDaNota): Nota & { pontos: number } {
  const medidas = visitas.filter((v) => v.medida && !v.conversa && Number.isFinite(Date.parse(v.em)));
  const recentes = medidas.filter((v) => diasAtras(v.em, agora) <= JANELA_DIAS);
  const datasDeCompra = compras.map((c) => Date.parse(c)).filter(Number.isFinite);
  const ultimaCompra = datasDeCompra.length > 0 ? Math.max(...datasDeCompra) : null;
  const depoisDaCompra = (em: string | null) => em !== null && (ultimaCompra === null || Date.parse(em) > ultimaCompra);

  const fez = (acao: string) => recentes.some((v) => v.fez.includes(acao) && depoisDaCompra(v.em));
  const noPagamento = fez("checkout") || recentes.some((v) => depoisDaCompra(v.pagamento));
  const naSacola = fez("sacola") || recentes.some((v) => depoisDaCompra(v.sacola));
  const voltas = new Set(recentes.map((v) => dayBROf(v.em))).size - 1;

  const motivos: string[] = [];
  let pontos = 0;
  const somar = (valor: number, motivo: string) => {
    pontos += valor;
    motivos.push(motivo);
  };
  if (fez("frete")) somar(PONTOS.frete, "calculou o frete");
  if (noPagamento) somar(PONTOS.sacola, "parou no pagamento");
  else if (naSacola) somar(PONTOS.sacola, "deixou produto na sacola");
  if (recentes.some((v) => v.produtos.length > 0 || v.fez.includes("produto"))) somar(PONTOS.produto, "viu produto");
  if (voltas >= 1) somar(PONTOS.voltou, voltas === 1 ? "voltou 1 vez" : `voltou ${voltas} vezes`);
  if (respondeuQuiz) somar(PONTOS.quiz, "respondeu o quiz até o fim");
  if (ultimaCompra !== null) somar(PONTOS.comprou, mesDaCompra(new Date(ultimaCompra).toISOString(), agora));
  const semSinal = motivos.length === 0;

  // A recência olha a última visita medida de qualquer idade: quem só veio há meses também sumiu.
  if (medidas.length > 0) {
    const dias = Math.min(...medidas.map((v) => diasAtras(v.em, agora)));
    if (dias <= 0) somar(PONTOS.veioHojeOuOntem, "veio hoje");
    else if (dias === 1) somar(PONTOS.veioHojeOuOntem, "veio ontem");
    else if (dias <= SEMANA_DIAS) somar(PONTOS.veioNaSemana, "veio nesta semana");
    else if (dias > MES_DIAS) somar(PONTOS.sumiu, "não vem há mais de um mês");
  }

  pontos = Math.max(0, pontos);
  const nota: Temperatura = pontos >= QUENTE_A_PARTIR_DE ? "quente" : pontos >= MORNO_A_PARTIR_DE ? "morno" : "frio";
  const ditos = semSinal ? [POUCO] : motivos;
  return { nota, pontos, motivos: ditos, texto: `${PALAVRA[nota]}: ${ditos.join(", ")}` };
}
