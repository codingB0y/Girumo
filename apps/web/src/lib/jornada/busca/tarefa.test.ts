import assert from "node:assert/strict";
import { test } from "node:test";

import { motivoSemDado } from "@/lib/jornada/vendas/rodada";

import { consultar } from "./api";
import type { LinhaDaBusca } from "./linhas";
import { criarTarefaDaBusca, type DepsDaBusca } from "./tarefa";

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const HOST = "loja-exemplo.com.br";
const PROP = `sc-domain:${HOST}`;
const AGORA = new Date("2026-12-24T12:00:00Z");
const PERDEU = "A Girumo perdeu o acesso no Search Console. Adicione o e-mail de novo.";
const LIGADA = { propriedade: PROP, host: HOST, status: "ativa" as const, lidaEm: null, aviso: null };

type Pedido = { dia: string; dimensoes: string[]; inicio: number };
const umaLinha = (p: Pedido) => ({
  rows: [{ keys: p.dimensoes.map((d) => (d === "page" ? `https://${HOST}/a` : "vestido")), clicks: 1, impressions: 2, position: 3 }],
});
const erro = (status: number, corpo: object = {}) => Response.json({ error: { message: "mensagem-do-google", ...corpo } }, { status });

function mundo(o: { busca?: typeof LIGADA | null; dominios?: string[]; token?: string | null; google?: (p: Pedido) => unknown } = {}) {
  const w = {
    pedidos: [] as Pedido[],
    salvos: new Map<string, LinhaDaBusca[]>(),
    marcas: [] as Record<string, unknown>[],
    avisos: 0,
    apagados: 0,
    estado: {} as Record<string, unknown>,
    cursor: null as string | null,
    google: o.google ?? umaLinha,
    rodar: (acabou: () => boolean = () => false, troca: Partial<DepsDaBusca> = {}) =>
      criarTarefaDaBusca({ ...deps, ...troca }).rodar({
        tenantId: LOJA, agora: AGORA, cursor: w.cursor, estado: w.estado, acabou,
        avancar: async (cursor, estado) => {
          w.cursor = cursor;
          w.estado = JSON.parse(JSON.stringify(estado));
        },
      }),
  };
  const f = (async (_url: string, init: RequestInit) => {
    const b = JSON.parse(String(init.body)) as { startDate: string; dimensions: string[]; startRow: number };
    const p = { dia: b.startDate, dimensoes: b.dimensions, inicio: b.startRow };
    w.pedidos.push(p);
    const r = w.google(p);
    return r instanceof Response ? r : Response.json(r);
  }) as unknown as typeof fetch;
  const deps: DepsDaBusca = {
    lerBusca: async () => (o.busca === undefined ? LIGADA : o.busca),
    dominiosDaLoja: async () => o.dominios ?? [`www.${HOST}`],
    token: async () => (o.token === undefined ? "token-de-teste" : o.token),
    consultar: (token, prop, dia, dimensoes) => consultar(token, prop, dia, dimensoes, f),
    salvarDia: async (_t, _p, dia, linhas) => {
      w.salvos.set(dia, linhas);
      return linhas.length;
    },
    marcarBusca: async (_t, prop, m) => {
      assert.equal(prop, PROP);
      w.marcas.push(m);
    },
    avisarPerdaDeAcesso: async () => void w.avisos++,
    apagarAvisoDaBusca: async () => void w.apagados++,
  };
  return w;
}

test("a tarefa tem a fonte e o prazo dela", () => {
  const t = criarTarefaDaBusca();
  assert.deepEqual([t.fonte, t.prazoMs], ["busca_de_graca", 200_000]);
});

test("primeira carga: de ontem para trás, no máximo 150 dias, e marca a leitura uma vez", async () => {
  const w = mundo();
  assert.deepEqual(await w.rodar(), { feitas: 150, aviso: null });
  assert.equal(w.salvos.size, 150);
  assert.equal(w.cursor, "2026-07-27");
  assert.equal(w.estado.historico, "2026-07-27");
  assert.deepEqual(w.pedidos.slice(0, 2).map((p) => [p.dia, p.dimensoes]), [["2026-12-23", ["page"]], ["2026-12-23", ["page", "query"]]]);
  assert.deepEqual(w.salvos.get("2026-12-23"), [{ pagina: `${HOST}/a`, consulta: "vestido", impressoes: 2, cliques: 1, posicao: 3 }]);
  assert.deepEqual(w.marcas, [{ status: "ativa", erro: null, lidaEm: AGORA }]);
  assert.equal(w.apagados, 1);
});

test("Google fora do ar no meio: o dia que falhou não é gravado, e a próxima rodada começa nele", async (t) => {
  t.mock.method(console, "error", () => {});
  const w = mundo({ google: (p) => (p.dia === "2026-12-21" && p.dimensoes.length === 2 ? erro(503) : umaLinha(p)) });
  await assert.rejects(w.rodar(), (e) => motivoSemDado(e) === "busca_de_graca: sem código");
  assert.deepEqual([...w.salvos.keys()], ["2026-12-23", "2026-12-22"]);
  assert.equal(w.estado.historico, "2026-12-22");
  assert.deepEqual(w.marcas.at(-1), { status: "erro", erro: "O Google não respondeu. A leitura tenta de novo sozinha." });
  w.google = umaLinha;
  w.pedidos = [];
  await w.rodar();
  assert.ok(w.pedidos.some((p) => p.dia === "2026-12-21"));
  assert.equal(w.marcas.at(-1)?.status, "ativa");
});

test("acesso retirado: pede para reautorizar e avisa; devolvido o acesso, volta sozinha", async () => {
  const w = mundo({ google: () => erro(403) });
  assert.deepEqual(await w.rodar(), { feitas: 0, aviso: PERDEU });
  assert.deepEqual(w.marcas, [{ status: "reautorizar", erro: PERDEU }]);
  assert.deepEqual([w.avisos, w.apagados, w.salvos.size, w.cursor], [1, 0, 0, null]);
  w.google = umaLinha;
  await w.rodar(() => w.salvos.size >= 1);
  assert.deepEqual(w.marcas.at(-1), { status: "ativa", erro: null, lidaEm: AGORA });
  assert.equal(w.apagados, 1);
});

test("API desligada avisa a loja; limite não muda a situação", async () => {
  const desligada = mundo({ google: () => erro(403, { errors: [{ reason: "accessNotConfigured" }] }) });
  const texto = "A leitura da busca ainda não foi ligada pela Girumo.";
  assert.deepEqual(await desligada.rodar(), { feitas: 0, aviso: texto });
  assert.deepEqual(desligada.marcas, [{ status: "erro", erro: texto }]);
  const limite = mundo({ google: () => erro(429) });
  assert.deepEqual(await limite.rodar(), { feitas: 0, aviso: "O Google pediu para esperar. A leitura tenta de novo sozinha." });
  assert.deepEqual([limite.marcas, limite.avisos], [[], 0]);
});

test("exatamente 25.000 linhas: pede a página seguinte e grava o dia", async () => {
  const cheia = { rows: Array.from({ length: 25000 }, () => ({ keys: [`https://${HOST}/a`], clicks: 1, impressions: 1, position: 1 })) };
  const w = mundo({ google: (p) => (p.dimensoes.length === 1 ? (p.inicio === 0 ? cheia : {}) : {}) });
  await w.rodar(() => w.salvos.size >= 1);
  assert.deepEqual(w.pedidos.map((p) => p.inicio), [0, 25000, 0]);
  assert.deepEqual(w.salvos.get("2026-12-23"), [{ pagina: `${HOST}/a`, consulta: "", impressoes: 25000, cliques: 25000, posicao: null }]);
});

test("loja sem busca ligada: nada acontece", async () => {
  const w = mundo({ busca: null, token: null });
  assert.deepEqual(await w.rodar(), { feitas: 0, aviso: null });
  assert.deepEqual([w.pedidos, w.marcas], [[], []]);
});

test("endereço que saiu dos sites da loja: para sem falar com o Google", async () => {
  const w = mundo({ dominios: [`blog.${HOST}`] });
  const texto = "O endereço saiu da lista de sites da loja.";
  assert.deepEqual(await w.rodar(), { feitas: 0, aviso: texto });
  assert.deepEqual([w.pedidos, w.marcas], [[], [{ status: "erro", erro: texto }]]);
});

const NAO_LEU = { status: "erro", erro: "A última leitura não deu certo. A Girumo tenta de novo sozinha." };

test("sem credencial: erro sem dado, nada é pedido e a tela fica sabendo", async () => {
  const w = mundo({ token: null });
  await assert.rejects(w.rodar(), /^Error: busca_de_graca: sem código$/);
  assert.deepEqual([w.pedidos, w.marcas], [[], [NAO_LEU]]);
});

test("banco que falha ao gravar aparece na tela; propriedade trocada no meio, não", async () => {
  for (const [codigo, marcas] of [["57014", [NAO_LEU]], ["22023", []]] as const) {
    const w = mundo();
    const erroDoBanco = new Error(`journey_search_save: ${codigo}`);
    await assert.rejects(w.rodar(() => false, { salvarDia: async () => Promise.reject(erroDoBanco) }), erroDoBanco);
    assert.deepEqual(w.marcas, marcas);
  }
});
