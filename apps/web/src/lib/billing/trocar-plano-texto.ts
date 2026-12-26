import { diaMesBR } from "../date-br";

import { planLabel, planShortLabel, type CatalogPlan } from "./plan-catalog";
import { formatarPreco } from "./plan-display";
import type { MotivoDaRecusa, Previa, Saida } from "./trocar-plano";

/** O que a tela da troca recebe e diz. Puro, e da tela: daqui não se importa código do servidor, só tipo. */

export type LinhaDaTroca = { grupo: string; texto: string };

export type RespostaDaPrevia =
  | { mudou: false }
  | {
      mudou: true;
      sentido: "subir" | "descer";
      /** Códigos, para `planByCode`. */
      de: string;
      para: string;
      prorationDate: number;
      previa: Previa;
      ganha: LinhaDaTroca[];
      perde: LinhaDaTroca[];
      fica: LinhaDaTroca[];
      /** Modelos que ela não cria mais. O que está no ar continua, então não vai em `perde`. */
      semCriar: LinhaDaTroca[];
      /** A Jornada desliga, e com ela as contas ligadas a ela. */
      soltaConexoes: boolean;
    };

export type RecusaDaTroca = { code: MotivoDaRecusa | "previa_vencida" | "acabou_de_trocar"; saida: Saida; error: string };

export const PREVIA_VENCIDA: RecusaDaTroca = {
  code: "previa_vencida",
  saida: "previa",
  error: "O valor pode ter mudado. Confira de novo antes de confirmar.",
};

export const ACABOU_DE_TROCAR: RecusaDaTroca = {
  code: "acabou_de_trocar",
  saida: "previa",
  error: "Você pediu uma troca agora há pouco. Espere dois minutos e confira de novo.",
};

export function ehRecusaDaTroca(corpo: unknown): corpo is RecusaDaTroca {
  const c = corpo as Partial<RecusaDaTroca> | null;
  return typeof c?.code === "string" && typeof c.saida === "string" && typeof c.error === "string";
}

/** O valor, na ordem em que ela pergunta: hoje, na próxima cobrança, depois. */
export function frasesDoValor(p: Previa, de: CatalogPlan, para: CatalogPlan): string[] {
  const mensal = formatarPreco(p.mensalCents);
  const quando = diaMesBR(p.quando);
  const depois = `Depois, ${mensal} por mês.`;

  if (p.fase === "cortesia" && p.totalCents === 0) {
    const volta = diaMesBR(p.cortesiaAte);
    return [
      "Hoje não cobra nada. Seus meses grátis continuam.",
      volta ? `Em ${volta} a cobrança volta: ${mensal} por mês.` : `Quando eles acabarem, a cobrança volta: ${mensal} por mês.`,
    ];
  }

  let conta = `Em ${quando} vêm ${mensal}`;
  if (p.diferencaCents > 0) conta += `, mais ${formatarPreco(p.diferencaCents)} dos dias que faltam`;
  if (p.diferencaCents < 0) conta += `, menos ${formatarPreco(-p.diferencaCents)} dos dias que sobram do ${planShortLabel(de)}`;
  const inicio = p.fase === "teste" ? "Hoje não cobra nada. O fim do teste não muda." : "Hoje não cobra nada.";
  // Desconto ou crédito que já era dela: a soma das duas partes não é a conta.
  if (p.mensalCents + p.diferencaCents !== p.totalCents) {
    return [`${inicio} ${conta}.`, `Com o desconto ou o acerto que já estava na sua conta, essa cobrança fica em ${formatarPreco(p.totalCents)}.`, `O ${planShortLabel(para)} é ${mensal} por mês.`];
  }
  return [`${inicio} ${conta}.`, depois];
}

/** O que cabe no plano novo, do catálogo. */
export function oQueCabe({ limits, ...plano }: CatalogPlan): string {
  return `No ${planShortLabel(plano)} cabem ${limits.team_members} pessoas na equipe e ${limits.uploads_mb / 1024} GB de fotos e vídeos.`;
}

/** O que descer não mexe. */
export function oQueContinua({ limits }: CatalogPlan): string[] {
  return [
    "A página que está no ar",
    "Seus grupos, contatos e histórico",
    `Quem já entrou na equipe, mesmo se passar de ${limits.team_members} pessoas`,
  ];
}

export const SOLTA_CONEXOES = "Se você ligou a Meta, o Google Ads ou o WhatsApp do atendimento, eles param. Se voltar para o M, confira se precisa ligar de novo.";

export const tituloDaTroca = (para: CatalogPlan): string => `Mudar para o ${planLabel(para)}`;
export const botaoDaTroca = (para: CatalogPlan): string => `Mudar para o ${planShortLabel(para)}`;
