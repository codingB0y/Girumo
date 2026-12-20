import assert from "node:assert/strict";
import { test } from "node:test";
import { getFunnelTemplate, type FunnelTemplate } from "@/lib/funnels/templates";
import { planFunnel, type FunnelContext, type StepDraft } from "./funnel-plan";
import { EMPTY_PROGRESS, applyProgress, confirmDays, confirmFunnel, isStepDone, type PostJson } from "./funnel-confirm";

const live = getFunnelTemplate("live") as FunnelTemplate;
const ctx: FunnelContext = {
  anchor: new Date(2026, 9, 10, 20, 0),
  now: new Date(2026, 9, 1, 12, 0),
  loja: "Mega Stock",
  nicho: "moda feminina",
  link: "https://app.girumo.com.br/r/saldao",
};
const drafts: Record<string, StepDraft> = {
  "previa-da-grade": { fields: { "peça": "vestido midi", "preço": "R$ 39,90", grade: "P ao GG", quantidade: "120" } },
  "entra-agora": { fields: { "link da live": "instagram.com/mega/live" } },
};
const run = { templateId: "live" as const, runId: "7d6f1e1a-0000-4000-8000-000000000001", destino: { grupos: ["g1"] } };

type Chamada = { url: string; body: Record<string, unknown> };

/** `falhas`: índice da chamada (0-based) → resposta de erro. */
function postFalso(falhas: Record<number, Response> = {}) {
  const chamadas: Chamada[] = [];
  let msg = 0;
  const post: PostJson = async (url, body) => {
    const i = chamadas.length;
    chamadas.push({ url, body: body as Record<string, unknown> });
    if (falhas[i]) return falhas[i];
    if (url.endsWith("/messages")) {
      msg += 1;
      return Response.json({ id: `b-${msg}` }, { status: 201 });
    }
    return Response.json({ error: `rota inesperada: ${url}` }, { status: 404 });
  };
  return { post, chamadas };
}

test("em série: uma mensagem por etapa, na ordem do roteiro", async () => {
  const { post, chamadas } = postFalso();
  const out = await confirmFunnel({ slug: "saldao", plans: planFunnel(live, drafts, ctx), run, progress: EMPTY_PROGRESS, post });
  assert.equal(out.failure, null);
  assert.deepEqual(
    chamadas.map((c) => c.url),
    [
      "/api/campanhas/saldao/messages",
      "/api/campanhas/saldao/messages",
      "/api/campanhas/saldao/messages",
      "/api/campanhas/saldao/messages",
    ],
  );
  const mensagens = chamadas.filter((c) => c.url.endsWith("/messages"));
  assert.ok(mensagens.every((c) => c.body.funnelRunId === run.runId && c.body.recurrence === "none" && typeof c.body.scheduledAt === "string"));
  assert.deepEqual(out.progress.scheduled, { "previa-da-grade": "b-1", "entra-agora": "b-2", "grade-da-live": "b-3", "sobras-da-live": "b-4" });
});

test("para na primeira mensagem que falha e diz qual", async () => {
  const erro = Response.json({ error: "WhatsApp desconectado. Reconecte em Conexão antes de disparar." }, { status: 409 });
  const { post, chamadas } = postFalso({ 0: erro });
  const out = await confirmFunnel({ slug: "saldao", plans: planFunnel(live, drafts, ctx), run, progress: EMPTY_PROGRESS, post });
  assert.equal(chamadas.length, 1);
  assert.deepEqual(out.progress.scheduled, {});
  assert.equal(out.failure?.stepId, "previa-da-grade");
  assert.equal(out.failure?.stage, "mensagem");
  assert.match(out.failure?.message ?? "", /WhatsApp desconectado/);
});

test("etapa desmarcada ou passada não é enviada", async () => {
  const { post, chamadas } = postFalso();
  const plans = planFunnel(live, { ...drafts, "entra-agora": { ...drafts["entra-agora"], excluded: true } }, ctx);
  await confirmFunnel({ slug: "saldao", plans, run, progress: EMPTY_PROGRESS, post });
  assert.equal(chamadas.filter((c) => c.url.endsWith("/messages")).length, 3);
});

test("isStepDone: a etapa está feita quando a mensagem dela foi agendada", () => {
  const [, , grade] = planFunnel(live, drafts, ctx);
  assert.equal(isStepDone(grade, EMPTY_PROGRESS), false);
  assert.equal(isStepDone(grade, { scheduled: { "grade-da-live": "b" } }), true);
});

test("não muta o progress recebido", async () => {
  const progress = { scheduled: { "previa-da-grade": "b-0" } };
  const congelado = structuredClone(progress);
  await confirmFunnel({ slug: "saldao", plans: planFunnel(live, drafts, ctx), run, progress, post: postFalso().post });
  assert.deepEqual(progress, congelado);
});

test("post que rejeita (rede) na 2ª mensagem vira falha com o progress até ali", async () => {
  const chamadas: string[] = [];
  const post: PostJson = async (url) => {
    chamadas.push(url);
    if (chamadas.length === 2) throw new TypeError("Failed to fetch");
    return Response.json({ id: `b-${chamadas.length}` }, { status: 201 });
  };
  const out = await confirmFunnel({ slug: "saldao", plans: planFunnel(live, drafts, ctx), run, progress: EMPTY_PROGRESS, post });
  assert.equal(chamadas.length, 2);
  assert.deepEqual(out.progress.scheduled, { "previa-da-grade": "b-1" });
  assert.equal(out.failure?.stepId, "entra-agora");
  assert.equal(out.failure?.stage, "mensagem");
  assert.equal(out.failure?.message, "Sem conexão com o servidor. Confira a Agenda antes de tentar de novo.");
  assert.equal(out.failure?.upgradeUrl, null);
});

test("2xx de mensagem sem id: para e manda conferir a Agenda", async () => {
  const { post, chamadas } = postFalso({ 0: Response.json({}, { status: 201 }) });
  const out = await confirmFunnel({ slug: "saldao", plans: planFunnel(live, drafts, ctx), run, progress: EMPTY_PROGRESS, post });
  assert.equal(chamadas.length, 1);
  assert.equal(out.failure?.stepId, "previa-da-grade");
  assert.equal(out.failure?.stage, "mensagem");
  assert.match(out.failure?.message ?? "", /^A mensagem pode ter sido agendada/);
  assert.deepEqual(out.progress.scheduled, {});
});

test("402 do plano leva o upgradeUrl para a falha", async () => {
  const erro = Response.json({ error: "Seu plano não inclui agendar mensagem.", upgradeUrl: "/painel/plano" }, { status: 402 });
  const { post } = postFalso({ 0: erro });
  const out = await confirmFunnel({ slug: "saldao", plans: planFunnel(live, drafts, ctx), run, progress: EMPTY_PROGRESS, post });
  assert.equal(out.failure?.upgradeUrl, "/painel/plano");
  assert.equal(out.failure?.message, "Seu plano não inclui agendar mensagem.");
});

test("slug vai codificado na URL da mensagem", async () => {
  const { post, chamadas } = postFalso();
  const slug = "saldão de set";
  await confirmFunnel({ slug, plans: planFunnel(live, drafts, ctx), run, progress: EMPTY_PROGRESS, post });
  assert.equal(chamadas[0].url, `/api/campanhas/${encodeURIComponent(slug)}/messages`);
  assert.notEqual(chamadas[0].url, `/api/campanhas/${slug}/messages`);
});

test("etapa incompleta incluída: falha na mensagem sem POST nenhum", async () => {
  const { post, chamadas } = postFalso();
  const semPeca = { ...drafts, "previa-da-grade": { fields: { ...drafts["previa-da-grade"].fields, "peça": "" } } };
  const plans = planFunnel(live, semPeca, ctx);
  assert.ok(plans[0].included && plans[0].text === null);
  const out = await confirmFunnel({ slug: "saldao", plans, run, progress: EMPTY_PROGRESS, post });
  assert.equal(chamadas.length, 0);
  assert.equal(out.failure?.stepId, "previa-da-grade");
  assert.equal(out.failure?.stage, "mensagem");
  assert.equal(out.failure?.upgradeUrl, null);
});

const comQuantidade = (q: string): Record<string, StepDraft> => ({
  ...drafts,
  "previa-da-grade": { fields: { ...drafts["previa-da-grade"].fields, quantidade: q } },
});

test("applyProgress: etapa agendada usa o plano congelado, mesmo com a quantidade mudada depois", () => {
  const congelado = planFunnel(live, comQuantidade("120"), ctx)[2];
  const novos = planFunnel(live, comQuantidade("100"), ctx);
  const progress = { scheduled: { "grade-da-live": "b-3" } };
  const [, , grade] = applyProgress(novos, progress, { "grade-da-live": congelado });
  assert.equal(grade.values.quantidade, "120");
  assert.equal(grade.text, congelado.text);
  assert.notEqual(grade.text, novos[2].text);
});

test("applyProgress: etapa agendada que virou passado entra mesmo assim", () => {
  const depois = { ...ctx, now: new Date(2026, 9, 9, 20, 0) };
  const novos = planFunnel(live, drafts, depois);
  assert.equal(novos[0].included, false);
  const progress = { scheduled: { "previa-da-grade": "b-1" } };
  // Com e sem plano congelado (o fallback recalculado também tem que entrar).
  const [comCongelado] = applyProgress(novos, progress, { "previa-da-grade": planFunnel(live, drafts, ctx)[0] });
  const [semCongelado] = applyProgress(novos, progress, {});
  assert.equal(comCongelado.included, true);
  assert.equal(semCongelado.included, true);
});

test("applyProgress: etapa não agendada passa intacta", () => {
  const novos = planFunnel(live, drafts, ctx);
  const out = applyProgress(novos, { scheduled: { "previa-da-grade": "b-1" } }, {});
  assert.equal(out[1], novos[1]);
  assert.equal(out[3], novos[3]);
  assert.notEqual(out[0], novos[0]);
  assert.deepEqual(novos.map((p) => p.included), [true, true, true, true]);
});

test("repetição: um run por dia, dias em ordem; falha num dia para os seguintes e a retomada não duplica", async () => {
  const grade = getFunnelTemplate("grade-do-dia") as FunnelTemplate;
  const campos: Record<string, StepDraft> = {
    "grade-de-hoje": { fields: { "peça": "body", "preço": "R$ 29,90", grade: "1 ao 8", quantidade: "40" } },
  };
  const dia = (d: number) => planFunnel(grade, campos, { ...ctx, anchor: new Date(2026, 9, d) });
  const runDo = (n: number) => ({ templateId: "grade-do-dia" as const, runId: `7d6f1e1a-0000-4000-8000-00000000000${n}`, destino: { grupos: ["g1"] } });
  // Por dia: grade, vagas, últimas. A 5ª chamada é "vagas" do dia 11.
  const { post, chamadas } = postFalso({ 4: Response.json({ error: "limite" }, { status: 402 }) });
  const jobs = [
    { day: "2026-10-10", plans: dia(10), run: runDo(1), progress: EMPTY_PROGRESS },
    { day: "2026-10-11", plans: dia(11), run: runDo(2), progress: EMPTY_PROGRESS },
    { day: "2026-10-12", plans: dia(12), run: runDo(3), progress: EMPTY_PROGRESS },
  ];
  const out = await confirmDays({ slug: "saldao", jobs, post });
  assert.equal(out.failedDay, "2026-10-11");
  assert.deepEqual(Object.keys(out.outcomes), ["2026-10-10", "2026-10-11"]);
  assert.equal(out.outcomes["2026-10-10"].failure, null);
  const runs = chamadas.filter((c) => c.url.endsWith("/messages")).map((c) => c.body.funnelRunId);
  assert.deepEqual(runs, [runDo(1).runId, runDo(1).runId, runDo(1).runId, runDo(2).runId, runDo(2).runId]);
  // A grade do dia 11 é um disparo avulso no próprio dia.
  assert.equal(chamadas[3].body.recurrence, "none");
  assert.equal(new Date(String(chamadas[3].body.scheduledAt)).getTime(), new Date(2026, 9, 11, 6, 0).getTime());

  const antes = chamadas.length;
  const retomada = await confirmDays({
    slug: "saldao",
    jobs: jobs.slice(1).map((j) => ({ ...j, progress: out.outcomes[j.day]?.progress ?? EMPTY_PROGRESS })),
    post,
  });
  assert.equal(retomada.failedDay, null);
  const novas = chamadas.slice(antes).filter((c) => c.url.endsWith("/messages")).map((c) => c.body.funnelRunId);
  // Dia 11 retoma em "vagas" (a grade já existe), dia 12 inteiro.
  assert.deepEqual(novas, [runDo(2).runId, runDo(2).runId, runDo(3).runId, runDo(3).runId, runDo(3).runId]);
});
