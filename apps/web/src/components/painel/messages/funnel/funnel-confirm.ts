/**
 * Confirmação do funil: N chamadas, em série, sem transação (spec 4.4).
 *
 * Uma mensagem agendada por etapa. Para no primeiro erro. `progress` diz o que
 * já existe no servidor; chamar de novo com ele retoma de onde parou sem
 * duplicar mensagem.
 *
 * Nenhuma exceção escapa do laço: payload inválido ou `fetch` rejeitado viram
 * `ConfirmFailure`, senão as mensagens já agendadas ficariam sem relatório.
 */
import { toPlanLimitError } from "@/lib/billing/plan-limit-client";
import { messagePayload, type FunnelRun, type StepPlan } from "./funnel-plan";

export type PostJson = (url: string, body: unknown) => Promise<Response>;

export type FunnelProgress = {
  /** stepId → id do broadcast criado. */
  scheduled: Readonly<Record<string, string>>;
};

export type ConfirmFailure = {
  stepId: string;
  stage: "mensagem";
  message: string;
  upgradeUrl: string | null;
};

export type ConfirmOutcome = {
  progress: FunnelProgress;
  failure: ConfirmFailure | null;
  /** Plano de cada etapa cuja mensagem foi agendada NESTA chamada (ver `applyProgress`). */
  scheduledPlans: Readonly<Record<string, StepPlan>>;
};

export const EMPTY_PROGRESS: FunnelProgress = { scheduled: {} };

const SEM_CONEXAO = "Sem conexão com o servidor. Confira a Agenda antes de tentar de novo.";
const ETAPA_INVALIDA = "Etapa com campo faltando ou quantidade inválida. Revise a etapa antes de tentar de novo.";

export function isStepDone(p: StepPlan, progress: FunnelProgress): boolean {
  return p.step.id in progress.scheduled;
}

/**
 * Etapa com mensagem no servidor usa o plano de quando foi agendada (`frozen`),
 * não o recalculado: etapas anteriores, loja e nicho seguem editáveis depois de
 * agendar. E sempre entra (`included: true`): desmarcar ou virar passado não
 * apaga o que já está no servidor.
 */
export function applyProgress(
  plans: readonly StepPlan[],
  progress: FunnelProgress,
  frozen: Readonly<Record<string, StepPlan>>,
): StepPlan[] {
  return plans.map((p) => (p.step.id in progress.scheduled ? { ...(frozen[p.step.id] ?? p), included: true } : p));
}

/** Monta o corpo e posta; exceção vira texto de erro (nada escapa). */
async function enviar(post: PostJson, url: string, montar: () => unknown): Promise<Response | string> {
  let body: unknown;
  try {
    body = montar();
  } catch {
    return ETAPA_INVALIDA;
  }
  try {
    return await post(url, body);
  } catch {
    return SEM_CONEXAO;
  }
}

async function falha(res: Response | string, stepId: string, stage: ConfirmFailure["stage"], fallback: string): Promise<ConfirmFailure> {
  if (typeof res === "string") return { stepId, stage, message: res, upgradeUrl: null };
  const erro = await toPlanLimitError(res, fallback);
  return { stepId, stage, message: erro.message, upgradeUrl: erro.upgradeUrl };
}

export type DayJob = { day: string; plans: readonly StepPlan[]; run: FunnelRun; progress: FunnelProgress };

export type DaysOutcome = {
  /** Só os dias que rodaram nesta chamada. */
  outcomes: Readonly<Record<string, ConfirmOutcome>>;
  failedDay: string | null;
};

/**
 * Um funil por dia (Grade do dia repetida), em ordem. Para no primeiro dia que
 * falhar: os seguintes nem começam, e a retomada passa o `progress` de cada dia.
 */
export async function confirmDays(opts: { slug: string; jobs: readonly DayJob[]; post: PostJson }): Promise<DaysOutcome> {
  let outcomes: Readonly<Record<string, ConfirmOutcome>> = {};
  for (const job of opts.jobs) {
    const out = await confirmFunnel({ slug: opts.slug, plans: job.plans, run: job.run, progress: job.progress, post: opts.post });
    outcomes = { ...outcomes, [job.day]: out };
    if (out.failure) return { outcomes, failedDay: job.day };
  }
  return { outcomes, failedDay: null };
}

export async function confirmFunnel(opts: {
  slug: string;
  plans: readonly StepPlan[];
  run: FunnelRun;
  progress: FunnelProgress;
  post: PostJson;
}): Promise<ConfirmOutcome> {
  let scheduled: Readonly<Record<string, string>> = { ...opts.progress.scheduled };
  let scheduledPlans: Readonly<Record<string, StepPlan>> = {};
  const agora = (failure: ConfirmFailure | null): ConfirmOutcome => ({ progress: { scheduled }, failure, scheduledPlans });
  const urlMensagens = `/api/campanhas/${encodeURIComponent(opts.slug)}/messages`;

  for (const p of opts.plans) {
    if (!p.included) continue;
    const id = p.step.id;

    if (!(id in scheduled)) {
      const res = await enviar(opts.post, urlMensagens, () => messagePayload(p, opts.run));
      if (typeof res === "string" || !res.ok) return agora(await falha(res, id, "mensagem", "Erro ao agendar mensagem."));
      const criada = (await res.json().catch(() => null)) as { id?: unknown } | null;
      if (typeof criada?.id !== "string") {
        return agora({ stepId: id, stage: "mensagem", message: "A mensagem pode ter sido agendada, mas a resposta veio sem id. Confira a Agenda antes de tentar de novo.", upgradeUrl: null });
      }
      scheduled = { ...scheduled, [id]: criada.id };
      scheduledPlans = { ...scheduledPlans, [id]: p };
    }
  }
  return agora(null);
}
