/**
 * Lógica pura da sub-aba Funil. Sem React, sem fetch: tudo que decide o que a
 * tela mostra e o que vai para a rota passa por aqui e é testado.
 *
 * O gate do botão é `missingKeys` sobre a copy efetiva (inclui loja, nicho,
 * link, dia e hora), nunca `missingFields` — `renderCopy` lança por qualquer
 * chave vazia, e uma exceção no meio da confirmação deixaria mensagens já
 * agendadas.
 */
import type { Destino } from "@/lib/campaigns/destino";
import { ROTEIRO_OPENING, atOpening } from "@/lib/funnels/pracas";
import { anchorValues, missingKeys, renderCopy, resolveStepDate } from "@/lib/funnels/render";
import {
  ESPACO_ENTRE_POSTS_MIN,
  type FunnelField,
  type FunnelStep,
  type FunnelTemplate,
  type FunnelTemplateId,
} from "@/lib/funnels/templates";

export type StepMedia = { id: string; name: string; previewUrl: string };

export type StepDraft = {
  /** Só o que o lojista digitou NESTA etapa; o vazio herda (ver `inheritedFields`). */
  fields?: Partial<Record<FunnelField, string>>;
  /** Texto editado à mão. `undefined` = copy do roteiro. */
  customText?: string;
  /** `undefined` = o que o roteiro manda. */
  mentionAll?: boolean;
  excluded?: boolean;
  media?: StepMedia;
  /** Hora digitada nesta etapa ("14:00"); vence a do roteiro e a da praça. */
  time?: string;
};

export type FunnelContext = {
  anchor: Date;
  now: Date;
  loja: string;
  nicho: string;
  link: string;
  /** Abertura da praça ("08:00"); ausente = a do roteiro. */
  opening?: string;
  /** Etapas que já viraram mensagem: não andam e contam como post anterior. */
  scheduled?: Readonly<Record<string, StepPlan>>;
};

export type StepPlan = {
  step: FunnelStep;
  at: Date;
  isPast: boolean;
  /** A hora veio do lojista, não do roteiro/praça. */
  timeEdited: boolean;
  /** A hora do roteiro foi adiada para dar o espaço do post anterior. */
  pushed: boolean;
  /** A hora digitada está perto demais do post anterior: é a esta hora que ele sai. */
  heldUntil?: Date;
  included: boolean;
  mentionAll: boolean;
  edited: boolean;
  /** Copy efetiva, ainda com {chaves}: a do roteiro ou a editada. */
  source: string;
  values: Record<string, string>;
  missing: string[];
  quantidadeInvalida: boolean;
  /** Mensagem final; `null` enquanto faltar chave. */
  text: string | null;
  /** O que a bolha mostra: a mensagem com `[chave]` no lugar do que falta. */
  preview: string;
  media?: StepMedia;
};

export type FunnelRun = { templateId: FunnelTemplateId; runId: string; destino: Destino };

export type MessagePayload = {
  body: string;
  mentionAll: boolean;
  scheduledAt: string;
  recurrence: "none";
  destino: Destino;
  funnelTemplateId: FunnelTemplateId;
  funnelRunId: string;
  mediaId?: string;
  mediaType?: "image";
  mediaName?: string;
};

const QUANTIDADE = /^[1-9]\d*$/;
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const CHAVE = /\{([^}]+)\}/g;
const DIAS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"] as const;

const ROTULO: Readonly<Record<string, string>> = {
  loja: "Sua loja",
  nicho: "Seu nicho",
  link: "link da campanha",
  dia: "data",
  hora: "hora",
  abertura: "hora da abertura",
  texto: "texto da mensagem",
};

const dois = (n: number) => String(n).padStart(2, "0");

export function isoLocalDate(d: Date): string {
  return `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;
}

/** Amanhã (06:00 de hoje já pode ter passado); a BF usa a sugestão do roteiro. */
export function defaultAnchorDate(t: FunnelTemplate, today: Date): string {
  if (t.suggestAnchor) return isoLocalDate(t.suggestAnchor(today));
  const amanha = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  return isoLocalDate(amanha);
}

/** Mesma montagem da sub-aba Agendar: `new Date(`${date}T${time}`)`, hora local. */
export function anchorFrom(date: string, time: string, needsTime: boolean): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const hora = needsTime ? time : "00:00";
  if (!/^\d{2}:\d{2}$/.test(hora)) return null;
  const d = new Date(`${date}T${hora}`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Hora editada vale no MESMO dia da etapa (`days` fica): "Prévia" de D−1 às
 * 21:00 continua na véspera. Etapa relativa à hora da live vira hora fixa.
 * Valor fora de HH:MM é ignorado (volta a hora do roteiro), nunca vira data inválida.
 */
export function withTime(step: FunnelStep, time: string | undefined): FunnelStep {
  if (time === undefined || !HORA.test(time)) return step;
  return { ...step, at: { days: step.at.days, time } };
}

export function inheritedFields(
  steps: readonly FunnelStep[],
  drafts: Readonly<Record<string, StepDraft>>,
  i: number,
): Partial<Record<FunnelField, string>> {
  const saida: Partial<Record<FunnelField, string>> = {};
  for (const step of steps.slice(0, i + 1)) {
    for (const [campo, valor] of Object.entries(drafts[step.id]?.fields ?? {})) {
      if (valor?.trim()) saida[campo as FunnelField] = valor.trim();
    }
  }
  return saida;
}

export function planFunnel(
  t: FunnelTemplate,
  drafts: Readonly<Record<string, StepDraft>>,
  ctx: FunnelContext,
): StepPlan[] {
  const ancora = anchorValues(ctx.anchor);
  const abertura = ctx.opening ?? ROTEIRO_OPENING;
  const plans = t.steps.map((original, i) => {
    const draft = drafts[original.id] ?? {};
    const doRoteiro = atOpening(original, abertura);
    const step = withTime(doRoteiro, draft.time);
    const at = resolveStepDate(ctx.anchor, step);
    const isPast = at.getTime() <= ctx.now.getTime();
    // Sem protótipo: o texto editado é livre, e `{constructor}`/`{toString}`/
    // `{__proto__}` num objeto comum resolveriam para o Object.prototype e
    // `missingKeys`/`renderCopy` lançariam TypeError ao chamar `.trim()`.
    const values: Record<string, string> = Object.assign(Object.create(null) as Record<string, string>, {
      loja: ctx.loja.trim(),
      nicho: ctx.nicho.trim(),
      link: ctx.link.trim(),
      abertura,
      ...ancora,
      ...inheritedFields(t.steps, drafts, i),
    });
    const edited = draft.customText !== undefined;
    const source = draft.customText ?? step.copy;
    const faltando = edited && !source.trim() ? ["texto"] : missingKeys(source, values);
    const quantidade = values.quantidade ?? "";
    const missing = faltando;
    const quantidadeInvalida = quantidade !== "" && step.fields.includes("quantidade") && !QUANTIDADE.test(quantidade);
    // `missingKeys` é provadamente consistente com `renderCopy`: sem chave
    // faltando, não lança (vale porque `values` não tem protótipo).
    const text = missing.length === 0 ? renderCopy(source, values) : null;
    const preview = source.replace(CHAVE, (_, chave: string) => values[chave]?.trim() || `[${chave}]`);
    return {
      step,
      at,
      isPast,
      timeEdited: step !== doRoteiro,
      pushed: false,
      included: !isPast && !draft.excluded,
      mentionAll: draft.mentionAll ?? step.mentionAll,
      edited,
      source,
      values,
      missing,
      quantidadeInvalida,
      text,
      preview,
      media: draft.media,
    };
  });
  return spaceOut(plans, drafts, ctx);
}

/**
 * Com a abertura tarde, a etapa presa a ela encosta na de hora fixa. O post
 * seguinte anda para depois do espaço que o número respeita; hora digitada pelo
 * lojista não muda, só ganha o aviso de quando sai.
 */
function spaceOut(
  plans: StepPlan[],
  drafts: Readonly<Record<string, StepDraft>>,
  { now, scheduled = {} }: FunnelContext,
): StepPlan[] {
  const horaDe = (p: StepPlan) => (scheduled[p.step.id] ?? p).at.getTime();
  let anterior = -Infinity;
  for (const p of [...plans].sort((a, b) => horaDe(a) - horaDe(b))) {
    if (scheduled[p.step.id]) {
      anterior = Math.max(anterior, horaDe(p));
      continue;
    }
    const sai = Math.max(p.at.getTime(), anterior + ESPACO_ENTRE_POSTS_MIN * 60_000);
    if (drafts[p.step.id]?.excluded || (p.timeEdited ? p.isPast : sai <= now.getTime())) continue;
    if (sai > p.at.getTime()) {
      if (p.timeEdited) {
        p.heldUntil = new Date(sai);
      } else {
        p.at = new Date(sai);
        p.pushed = true;
        p.isPast = false;
        p.included = true;
      }
    }
    anterior = sai;
  }
  return plans;
}

/** Só etapa incluída bloqueia: passada ou desmarcada não segura o botão. */
export function isBlocked(p: StepPlan): boolean {
  return p.included && (p.missing.length > 0 || p.quantidadeInvalida);
}

export function keyLabel(k: string): string {
  return ROTULO[k] ?? k;
}

export function blockerLabels(p: StepPlan): string[] {
  return [...p.missing.map(keyLabel), ...(p.quantidadeInvalida ? ["quantidade (número inteiro)"] : [])];
}

export function stepTime(at: Date): string {
  return `${dois(at.getHours())}:${dois(at.getMinutes())}`;
}

export function stepDay(at: Date): string {
  return `${DIAS[at.getDay()]} ${dois(at.getDate())}/${dois(at.getMonth() + 1)}`;
}

export function stepWhen(at: Date): string {
  return `${stepDay(at)} · ${stepTime(at)}`;
}

export function messagePayload(p: StepPlan, run: FunnelRun): MessagePayload {
  if (p.text === null) throw new Error(`etapa incompleta: ${p.step.id}`);
  return {
    body: p.text,
    mentionAll: p.mentionAll,
    scheduledAt: p.at.toISOString(),
    recurrence: "none",
    destino: run.destino,
    funnelTemplateId: run.templateId,
    funnelRunId: run.runId,
    ...(p.media ? { mediaId: p.media.id, mediaType: "image" as const, mediaName: p.media.name } : {}),
  };
}
