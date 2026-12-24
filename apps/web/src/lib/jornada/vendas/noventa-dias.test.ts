import assert from "node:assert/strict";
import { test } from "node:test";

import type { CadastroAntigo } from "@/lib/stores/jornada-reprocessar";

import { criarTarefaReprocesso } from "./noventa-dias";
import { reprocessar, type DepsDoReprocesso } from "./reprocessar";
import { AvisoDaTarefa, executarRodada, motivoSemDado, type DepsDaRodada, type FonteAberta } from "./rodada";

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const AGORA = Date.parse("2026-12-24T12:00:00Z");
const DIA = 24 * 3_600_000;
const PAROU = "Os 90 dias de antes não entraram: uma hora sem sair do lugar. Use o botão para tentar de novo.";
const VAZIA = { source: null, medium: null, campaign: null, content: null, term: null };

const cadastro = (i: number): CadastroAntigo => ({
  id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, em: `2026-12-01T10:00:00.${String(i).padStart(6, "0")}+00:00`,
  telefone: "+5511900000001", fbp: null, daConversa: false, esquecido: false,
  origem: { pagina: "https://loja-exemplo.com.br/", referrer: null, utm: { ...VAZIA, source: "ig" }, x: {} },
});

/** `journey_sources` em memória, com a trava, servindo o cron e o botão; o resto do reprocessamento é de mentira. */
function mundo(o: { cadastros?: number } = {}) {
  const linhas = Array.from({ length: o.cadastros ?? 0 }, (_, i) => cadastro(i));
  const fontes = new Map<string, { estado: Record<string, unknown>; erro: string | null; trava: boolean }>();
  const abertas: string[] = [];
  const visitas = new Set<string>();
  const relogio = { agora: AGORA };
  const falha = { ler: null as null | ((depois: number) => boolean) };
  let ligada = true;
  const fonte = (t: string, f: string) => {
    const k = `${f} ${t}`;
    if (!fontes.has(k)) fontes.set(k, { estado: {}, erro: null, trava: false });
    return fontes.get(k)!;
  };
  const copia = (e: unknown) => JSON.parse(JSON.stringify(e)) as Record<string, unknown>;
  const abrir = async (tenantId: string, f: string): Promise<FonteAberta | null> => {
    const l = fonte(tenantId, f);
    if (l.trava) return null;
    l.trava = true;
    abertas.push(f);
    return { tenantId, fonte: f, trava: "t", cursor: null, estado: copia(l.estado) };
  };
  const avancar = async (a: FonteAberta, _c: string | null, estado: Record<string, unknown>) => { fonte(a.tenantId, a.fonte).estado = copia(estado); };
  const fechar = async (a: FonteAberta, fim: { aviso: string | null }) => {
    Object.assign(fonte(a.tenantId, a.fonte), { estado: copia(a.estado), erro: fim.aviso, trava: false });
  };
  const ler: DepsDoReprocesso["ler"]["site"] = async (_t, _j, depois, limite) => {
    const de = depois ? linhas.findIndex((l) => l.id === depois.id) + 1 : 0;
    if (falha.ler?.(de)) throw new Error("site_captures: 57014");
    return linhas.slice(de, de + limite);
  };
  const reprocesso: DepsDoReprocesso = {
    abrir, avancar, fechar,
    ligada: async () => ligada,
    loja: async () => ({ dominios: ["loja-exemplo.com.br"], telefones: [] }),
    esquecidos: async () => new Map(),
    ler: { site: ler, pagina: async () => [], chat: async () => [] },
    medidas: async () => new Set(),
    gravarPacote: async (_t, p) => { visitas.add(p.visit_key); return { visitaId: "v", visitanteId: "g", pessoaId: null }; },
    identificar: async () => "p",
    visitantes: async () => [],
    esquecer: async () => true,
    conversasMarcadas: async () => [],
    apagarSemPessoa: async () => {},
    vendasDesde: async () => [],
    creditar: async () => 0,
  };
  const leituras: string[][] = [];
  const tarefa = criarTarefaReprocesso({
    pendentes: async (lojas) => {
      leituras.push(lojas);
      return lojas.filter((t) => { const e = fontes.get(`reprocessar ${t}`)?.estado ?? {}; return e.etapa !== "fim" && e.parou !== true; });
    },
    reprocesso,
    agora: () => relogio.agora,
  });
  const deps: DepsDaRodada = { agora: () => relogio.agora, lojas: async () => [LOJA], abrir, avancar, fechar, limpar: async () => ({}) };
  const rodada = () => executarRodada(deps, [tarefa], null);
  const botao = () => reprocessar(LOJA, 90, { agora: () => relogio.agora, acabou: () => false }, reprocesso);
  return {
    rodada, botao, tarefa, fontes, abertas, visitas, leituras, relogio, falha, abrir,
    desligar: (v: boolean) => { ligada = !v; },
    linha: () => fonte(LOJA, "reprocessar"),
  };
}

test("nada à espera: uma leitura, nenhuma trava; a volta terminada não repete", async () => {
  const m = mundo({ cadastros: 2 });
  assert.deepEqual((await m.rodada()).feitas, { reprocessar: 2 });
  assert.equal(m.linha().estado.etapa, "fim");
  const antes = JSON.stringify(m.linha());
  const r = await m.rodada();
  assert.deepEqual([r.erros, r.feitas, m.abertas.length, m.leituras.length, JSON.stringify(m.linha())], [0, {}, 1, 2, antes]);
});

test("loja sem cadastro nenhum termina na primeira rodada", async () => {
  const m = mundo();
  const r = await m.rodada();
  assert.deepEqual([r.erros, r.feitas, m.linha().estado.etapa, m.linha().estado.rodadas], [0, { reprocessar: 0 }, "fim", 1]);
});

test("duas rodadas ao mesmo tempo: uma só trabalha", async () => {
  const m = mundo({ cadastros: 150 });
  const [a, b] = await Promise.all([m.rodada(), m.rodada()]);
  assert.deepEqual([a.erros + b.erros, m.visitas.size, m.linha().estado.visitas, m.linha().estado.rodadas], [0, 150, 150, 1]);
});

test("com o botão na trava, a rodada pula a loja", async () => {
  const m = mundo({ cadastros: 1 });
  await m.abrir(LOJA, "reprocessar");
  const r = await m.rodada();
  assert.deepEqual([r.erros, m.visitas.size], [0, 0]);
});

test("caiu no meio: a rodada seguinte continua do ponto, e o progresso zera a conta", async (t) => {
  t.mock.method(console, "error", () => {});
  const m = mundo({ cadastros: 150 });
  m.linha().estado = { falhas: 5 };
  m.falha.ler = (de) => de === 100;
  assert.equal((await m.rodada()).erros, 1);
  assert.deepEqual([m.linha().estado.etapa, m.linha().estado.visitas, m.linha().estado.falhas, m.linha().erro], ["site", 100, 0, "site_captures: 57014"]);
  m.falha.ler = null;
  await m.rodada();
  assert.deepEqual([m.visitas.size, m.linha().estado.etapa, m.linha().estado.visitas, "falhas" in m.linha().estado, m.linha().erro], [150, "fim", 150, false, null]);
});

test("volta de mais de um dia continua na mesma janela; o botão recomeça a parada no meio", async (t) => {
  t.mock.method(console, "error", () => {});
  const m = mundo({ cadastros: 150 });
  m.falha.ler = (de) => de === 100;
  await m.rodada();
  const { ate } = m.linha().estado;
  assert.equal(ate, new Date(AGORA).toISOString());
  m.falha.ler = null;
  m.relogio.agora += 3 * DIA;
  const parada = m.linha().estado;
  await m.rodada();
  assert.deepEqual([m.linha().estado.ate, m.linha().estado.etapa, m.linha().estado.visitas], [ate, "fim", 150]);
  m.linha().estado = parada;
  await m.botao();
  assert.deepEqual([m.linha().estado.ate, m.linha().estado.visitas], [new Date(m.relogio.agora).toISOString(), 150]);
});

test("doze rodadas sem sair do lugar: para, avisa a loja e não abre mais; o botão limpa", async (t) => {
  t.mock.method(console, "error", () => {});
  const m = mundo({ cadastros: 1 });
  m.falha.ler = () => true;
  for (let i = 1; i <= 11; i++) {
    await m.rodada();
    assert.deepEqual([m.linha().estado.falhas, m.linha().estado.parou, m.linha().erro], [i, undefined, "site_captures: 57014"]);
  }
  assert.equal((await m.rodada()).erros, 1);
  assert.deepEqual([m.linha().estado.falhas, m.linha().estado.parou, m.linha().erro], [12, true, PAROU]);
  const antes = JSON.stringify(m.linha());
  const r = await m.rodada();
  assert.deepEqual([r.erros, m.abertas.length, JSON.stringify(m.linha())], [0, 12, antes]);
  m.falha.ler = null;
  await m.botao();
  assert.deepEqual([m.linha().estado.etapa, "parou" in m.linha().estado, "falhas" in m.linha().estado, m.linha().erro], ["fim", false, false, null]);
});

test("parada entre a leitura das pendentes e a trava: o aviso não se apaga", async () => {
  const m = mundo({ cadastros: 1 });
  const estado = { parou: true, falhas: 12 };
  const r = await m.tarefa.rodar({ tenantId: LOJA, agora: new Date(AGORA), cursor: null, estado, acabou: () => false, avancar: async () => assert.fail("gravou") });
  assert.deepEqual(r, { feitas: 0, aviso: PAROU });
});

test("desligada no meio: para sem contar falha, e continua quando religada", async () => {
  const m = mundo({ cadastros: 150 });
  m.desligar(true);
  const r = await m.rodada();
  assert.deepEqual([r.erros, m.visitas.size, m.linha().estado], [0, 0, {}]);
  m.desligar(false);
  await m.rodada();
  assert.equal(m.linha().estado.etapa, "fim");
});

test("o motivo: o aviso da tarefa passa, a mesma frase num erro qualquer não", () => {
  assert.equal(motivoSemDado(new AvisoDaTarefa(PAROU)), PAROU);
  assert.equal(motivoSemDado(new Error(PAROU)), "erro inesperado");
});
