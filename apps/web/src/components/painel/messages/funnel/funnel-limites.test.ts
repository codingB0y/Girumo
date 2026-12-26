import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { ROTEIRO_OPENING, isValidOpening } from "@/lib/funnels/pracas";
import { ESPACO_ENTRE_POSTS_MIN, FUNNEL_TEMPLATES, POSTS_POR_GRUPO_DIA, getFunnelTemplate } from "@/lib/funnels/templates";
import { funnelDays, repeatOptions } from "./funnel-days";
import { anchorFrom, isoLocalDate, planFunnel, stepTime, type FunnelContext, type StepPlan } from "./funnel-plan";

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const aberturas = Array.from({ length: 24 * 60 }, (_, m) => hhmm(m)).filter(isValidOpening);

const ctx = (anchor: Date, opening = ROTEIRO_OPENING): FunnelContext => ({
  anchor,
  now: new Date(2026, 0, 1),
  loja: "Loja Exemplo",
  nicho: "moda feminina",
  link: "https://loja-exemplo.com.br/r/grade",
  opening,
});

/** Falha se os posts somados passam do que o banco deixa sair num grupo. */
function dentroDoLimite(plans: readonly StepPlan[], onde: string): void {
  const horas = plans.filter((p) => p.included).map((p) => p.at.getTime()).sort((a, b) => a - b);
  const porDia = new Map<string, number>();
  horas.forEach((t, i) => {
    const dia = isoLocalDate(new Date(t));
    porDia.set(dia, (porDia.get(dia) ?? 0) + 1);
    if (i > 0) assert.ok(t - horas[i - 1] >= ESPACO_ENTRE_POSTS_MIN * 60_000, `${onde}: menos de 2 h em ${dia}`);
  });
  for (const [dia, n] of porDia) assert.ok(n <= POSTS_POR_GRUPO_DIA, `${onde}: ${n} posts em ${dia}`);
}

test("todo roteiro cabe no limite, em toda abertura aceita e nos dias seguintes", () => {
  assert.ok(aberturas.length > 600);
  const ancora = "2026-10-10";
  for (const t of FUNNEL_TEMPLATES) {
    const dias = t.repeatable ? funnelDays(ancora, repeatOptions(ancora)) : [ancora];
    for (const abertura of aberturas) {
      const plans = dias.flatMap((d) => planFunnel(t, {}, ctx(anchorFrom(d, "", false) as Date, abertura)));
      dentroDoLimite(plans, `${t.id} ${abertura}`);
    }
  }
});

test("a live cabe no limite em qualquer hora do dia", () => {
  const live = getFunnelTemplate("live")!;
  for (let m = 0; m < 24 * 60; m += 5) {
    const anchor = anchorFrom("2026-10-10", hhmm(m), true) as Date;
    dentroDoLimite(planFunnel(live, {}, ctx(anchor)), `live ${hhmm(m)}`);
  }
});

const grade = getFunnelTemplate("grade-do-dia")!;
const sabado = new Date(2026, 9, 10);
const horas = (plans: readonly StepPlan[]) => plans.map((p) => stepTime(p.at));

test("abertura tarde empurra o post do meio-dia e avisa", () => {
  const plans = planFunnel(grade, {}, ctx(sabado, "11:00"));
  assert.deepEqual(horas(plans), ["11:00", "13:00"]);
  assert.deepEqual(plans.map((p) => p.pushed), [false, true]);
  assert.deepEqual(horas(planFunnel(grade, {}, ctx(sabado, "10:00"))), ["10:00", "12:00"]);
});

test("hora digitada na abertura também empurra o seguinte", () => {
  const plans = planFunnel(grade, { "grade-de-hoje": { time: "11:30" } }, ctx(sabado));
  assert.deepEqual(horas(plans), ["11:30", "13:30"]);
});

test("hora digitada pelo lojista no segundo post fica como ele digitou", () => {
  const plans = planFunnel(grade, { "ultimas-da-grade": { time: "07:00" } }, ctx(sabado));
  assert.deepEqual(horas(plans), ["06:00", "07:00"]);
});

test("sem o primeiro post, o segundo volta para a hora do roteiro", () => {
  const plans = planFunnel(grade, { "grade-de-hoje": { excluded: true } }, ctx(sabado, "11:00"));
  assert.equal(stepTime(plans[1].at), "12:00");
});

/** A regra mora no banco; este teste lê a última definição aplicada e compara. */
function doBanco(funcao: string): string {
  let dir = process.cwd();
  while (!existsSync(path.join(dir, "deploy/supabase/apply-order.txt"))) dir = path.dirname(dir);
  const re = new RegExp(`create or replace function app\\.${funcao}\\(\\)[\\s\\S]*?\\$\\$\\s*select\\s+([^$]+?)\\s*\\$\\$`, "gi");
  let ultima = "";
  for (const linha of readFileSync(path.join(dir, "deploy/supabase/apply-order.txt"), "utf8").split("\n")) {
    const arquivo = linha.trim();
    if (!arquivo || arquivo.startsWith("#")) continue;
    for (const [, valor] of readFileSync(path.join(dir, arquivo), "utf8").matchAll(re)) ultima = valor;
  }
  return ultima;
}

test("os limites são os mesmos do banco", () => {
  assert.equal(doBanco("posts_por_grupo_dia"), String(POSTS_POR_GRUPO_DIA));
  assert.equal(doBanco("espacamento_entre_posts"), `interval '${ESPACO_ENTRE_POSTS_MIN / 60} hours'`);
});

test("retomar depois da hora do primeiro post mantém o segundo adiado", () => {
  const primeiro = planFunnel(grade, {}, ctx(sabado, "11:00"))[0];
  const depois = { ...ctx(sabado, "11:00"), now: new Date(2026, 9, 10, 12, 30), scheduled: { "grade-de-hoje": primeiro } };
  const [, segundo] = planFunnel(grade, {}, depois);
  assert.equal(stepTime(segundo.at), "13:00");
  assert.equal(segundo.included, true);
});

test("hora digitada a menos de 2 h diz a que horas o post sai", () => {
  const [, segundo] = planFunnel(grade, { "ultimas-da-grade": { time: "07:00" } }, ctx(sabado));
  assert.equal(stepTime(segundo.heldUntil as Date), "08:00");
});
