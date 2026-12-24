import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { MENSAGEM_BLOQUEIO } from "@/lib/auth/modulos";
import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { GET } from "./route";

/** Quantas vezes cada pergunta do quiz apareceu, com um PostgREST de mentira. */

const chamadas: Chamada[] = [];
let papel = "owner";
let ligada = true;
let porPergunta: Record<number, number> = {};
let quebrado = false;
let puladas: Record<number, number> = {};

const rotuloDe = (c: Chamada) => c.url.searchParams.get("label")?.replace(/^eq\./, "") ?? "";
const numeroDe = (c: Chamada) => Number(rotuloDe(c).split(":")[1]);

const tabelas: Record<string, Resposta> = {
  "GET /rest/v1/tenant_settings": () => ({ status: 200, corpo: [{ journey_enabled: ligada }] }),
  "HEAD /rest/v1/journey_events": (c: Chamada) => {
    if (quebrado) return { status: 500, corpo: { code: "XX000", message: "falhou com Ana Exemplo" } };
    const total = (rotuloDe(c).startsWith("pulou:") ? puladas : porPergunta)[numeroDe(c)] ?? 0;
    return { status: 200, contentRange: `*/${total}` };
  },
};

const { doBanco, escritas } = servirRastreio({ chamadas, papel: () => papel, tabelas: () => tabelas });

beforeEach(() => {
  chamadas.length = 0;
  papel = "owner";
  ligada = true;
  porPergunta = { 1: 40, 2: 30, 4: 12 };
  quebrado = false;
  puladas = {};
});

const pedir = (loja = "loja-a", consulta = "") =>
  GET(new Request(`http://girumo.test/api/jornada/quiz${consulta}`, {
    headers: { authorization: "Bearer token-falso", "x-tenant-id": loja },
  }));
const eventos = () => doBanco().filter((c) => c.url.pathname.endsWith("/journey_events"));

test("conta por pergunta e corta depois da última que alguém viu", async () => {
  const antes = Date.now();
  const r = await pedir();
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  const corpo = await r.json();
  assert.deepEqual(corpo.perguntas, [
    { n: 1, pessoas: 40 }, { n: 2, pessoas: 30 }, { n: 3, pessoas: 0 }, { n: 4, pessoas: 12 },
  ]);
  const dias = (antes - Date.parse(corpo.desde)) / 86_400_000;
  assert.ok(dias > 89.99 && dias < 90.01, `desde há ${dias} dias`);
  assert.equal(escritas().length, 0);
});

test("só contagens, pergunta e pulo, sempre com a loja da sessão, nunca a da URL", async () => {
  const r = await pedir("loja-b", "?tenant_id=loja-x");
  const { desde } = await r.json();
  assert.deepEqual(
    eventos().map(rotuloDe).sort(),
    ["pergunta", "pulou"].flatMap((p) => Array.from({ length: 12 }, (_, i) => `${p}:${i + 1}`)).sort(),
  );
  for (const c of eventos()) {
    assert.equal(c.metodo, "HEAD");
    assert.equal(c.url.searchParams.get("tenant_id"), "eq.loja-b");
    assert.equal(c.url.searchParams.get("kind"), "eq.clique");
    assert.equal(c.url.searchParams.get("at"), `gte.${desde}`);
  }
});

test("pergunta pulada vem com a contagem de quem pulou, e segura o corte no fim", async () => {
  porPergunta = { 1: 40, 2: 30 };
  puladas = { 2: 5, 3: 7 };
  assert.deepEqual((await (await pedir()).json()).perguntas, [
    { n: 1, pessoas: 40 }, { n: 2, pessoas: 30, puladas: 5 }, { n: 3, pessoas: 0, puladas: 7 },
  ]);
});

test("sem evento nenhum: lista vazia", async () => {
  porPergunta = {};
  assert.deepEqual((await (await pedir()).json()).perguntas, []);
});

test("operador pode ler", async () => {
  papel = "operator";
  assert.equal((await pedir()).status, 200);
});

test("vendedora recebe o 403 do mapa, sem consultar eventos", async () => {
  papel = "seller";
  const r = await pedir();
  assert.equal(r.status, 403);
  assert.equal(await r.text(), MENSAGEM_BLOQUEIO);
  assert.equal(eventos().length, 0);
});

test("Jornada desligada: 403 com o código, sem consultar eventos", async () => {
  ligada = false;
  const r = await pedir();
  assert.equal(r.status, 403);
  assert.equal((await r.json()).code, "jornada_desligada");
  assert.equal(eventos().length, 0);
});

test("erro do banco: 500 com a nossa mensagem, sem o texto dele", async (t) => {
  t.mock.method(console, "error", () => {});
  quebrado = true;
  const r = await pedir();
  assert.equal(r.status, 500);
  assert.deepEqual(await r.json(), { error: "Não deu para contar as perguntas do quiz." });
});
