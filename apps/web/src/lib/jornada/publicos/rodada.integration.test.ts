import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, beforeEach, test } from "node:test";

import { naUltimaLeitura } from "@/lib/groups/participantes-de-hoje";
import { sha256Hex } from "@/lib/meta/dados-do-cliente";
import { chaveDoTelefone } from "@/lib/pages/phone";
import { contasComLista, ligarPublico, listarPublicos, lojasComSaida } from "@/lib/stores/jornada-publicos";
import { esquecer } from "@/lib/stores/jornada-visitas";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import type { FalhaDoDestino } from "./destino";
import { destinoGoogle, type AcessoAoGoogle } from "./google";
import type { Liberada } from "./regra";
import { criarTarefaPublicos, deHoraEmHora, DEPS_DOS_PUBLICOS, type DepsDosPublicos } from "./tarefa";

/**
 * A rodada contra o banco de verdade (dev ou o local do PR). O Google é de mentira, mas guarda a lista: o que se prova é quem
 * está lá depois de cada rodada. Telefones inventados.
 */

const LIGADO = Boolean(process.env.E2E_TENANT_ID);
const EM_PRODUCAO = (process.env.SUPABASE_URL ?? "").includes("nidoatbxaylrkcgbszns");
const RUN = randomUUID().slice(0, 8);
const HORA = 3_600_000;
function pular(): boolean {
  if (LIGADO && !EM_PRODUCAO) return false;
  console.log(EM_PRODUCAO ? "SUPABASE_URL é de produção — teste de integração pulado" : "E2E_TENANT_ID ausente — teste de integração pulado");
  return true;
}
const db = () => getSupabaseAdmin();
async function certo<T>(p: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return data;
}

const chave = (n: number) => `11${12340000 + n}`;
const hashDe = (n: number) => sha256Hex(`+55${chave(n)}`);
let [a, b] = ["", ""];

/** Põe (ou tira) gente do grupo: a leitura nova só tem quem está em `ns`. */
let leitura = 0;
async function noGrupo(loja: string, ns: readonly number[]) {
  const em = new Date(Date.now() + ++leitura * 2 * HORA).toISOString();
  await certo(db().from("groups").upsert({ tenant_id: loja, whatsapp_group_id: "g1", name: "Grupo", is_admin: true }, { onConflict: "tenant_id,whatsapp_group_id" }));
  await certo(db().from("group_participants").upsert(
    // Metade sem o nono dígito, como o WhatsApp entrega.
    ns.map((n) => ({ tenant_id: loja, whatsapp_group_id: "g1", participant_lid: `l${n}`, phone: `55${n % 2 ? chave(n) : `119${chave(n).slice(2)}`}@s.whatsapp.net`, is_admin: false, last_seen_at: em })),
    { onConflict: "tenant_id,whatsapp_group_id,participant_lid" },
  ));
}
const ate = (n: number, de = 1) => Array.from({ length: n - de + 1 }, (_, i) => de + i);
async function pessoa(loja: string, n: number, email?: string): Promise<string> {
  const { id } = (await certo(db().from("journey_people").insert({ tenant_id: loja }).select("id").single())) as { id: string };
  await certo(db().from("journey_keys").insert([
    { tenant_id: loja, kind: "telefone", value: chave(n), person_id: id, source: "bling" },
    ...(email ? [{ tenant_id: loja, kind: "email", value: sha256Hex(email), person_id: id, source: "bling" }] : []),
  ]));
  return id;
}
const comprou = (loja: string, id: string) => certo(db().from("journey_sales").insert({
  tenant_id: loja, person_id: id, yampi_order_id: randomUUID(), status: "paga", yampi_status: "paga", sold_at: new Date(Date.now() - 24 * HORA).toISOString(), value: 100,
}));

/** Um Google que guarda as listas. Cada pedido só vale quando é conferido, como o de verdade. */
function mundo() {
  const listas = new Map<string, Set<string>>();
  const pedidos = new Map<string, () => void>();
  const chamadas: string[] = [];
  let aberta = false;
  const g = {
    conta: "1000000001", cai: null as FalhaDoDestino | null, agora: Date.now(), nomes: [] as string[], antesDeResponder: null as (() => Promise<unknown>) | null,
    recusar: null as string | null, sumiu: false, demora: false, recusaEntrada: false,
  };
  const real = destinoGoogle({ pedidos: 0, parado: false });
  const acesso = (tenantId: string): { ok: true } & AcessoAoGoogle => ({ ok: true, tenantId, conta: g.conta, token: "t", loginConta: null, selo: "s" });
  const pedir = async (nome: string, lista: string, efeito: () => void) => {
    if (g.cai) return g.cai;
    chamadas.push(nome);
    assert.ok(listas.has(lista), `lista ${lista} não existe`);
    const pedido = randomUUID();
    pedidos.set(pedido, efeito);
    await g.antesDeResponder?.();
    return { ok: true as const, pedido };
  };
  const destino: typeof real = {
    ...real,
    abrir: async (tenantId) => (aberta ? null : g.cai) ?? acesso(tenantId),
    criar: async (_a, { nome, chave: k }) => {
      if (g.cai) return g.cai;
      const lista = String(listas.size + 1);
      listas.set(lista, new Set());
      g.nomes.push(`${nome}/${k}`);
      chamadas.push("criar");
      return { ok: true, lista };
    },
    incluir: async (_a, lista, pessoas: readonly Liberada[]) => g.recusaEntrada ? { ok: false, tipo: "recusa", codigo: "google 400" } : pedir(`+${pessoas.length}`, lista, () => pessoas.forEach((p) => real.hashes(p).vao.forEach((h) => listas.get(lista)?.add(h)))),
    tirar: (_a, lista, hashes) => pedir(`-${hashes.length}`, lista, () => hashes.flat().forEach((h) => listas.get(lista)?.delete(h))),
    conferir: async (_a, pedido) => {
      if (g.cai) return g.cai;
      if (g.demora) return { ok: true, pronto: false };
      if (g.recusar) return { ok: true, pronto: true, valeu: false, recusados: [], motivo: g.recusar, faixa: null };
      pedidos.get(pedido)?.();
      return { ok: true, pronto: true, valeu: true, recusados: [], motivo: null, faixa: 41 };
    },
    existe: async () => !g.sumiu,
    uso: async () => "so_excluir",
  };
  const rodar = async (loja: string, muda: Partial<DepsDosPublicos> = {}, acabou: () => boolean = () => false, estado: Record<string, unknown> = {}, porPagina?: number, soOEnvioCai = false) => {
    aberta = soOEnvioCai;
    let guardado = estado;
    const r = await criarTarefaPublicos([destino], { ...DEPS_DOS_PUBLICOS, ligada: async () => true, ...muda }, porPagina).rodar({
      tenantId: loja, agora: new Date(g.agora), cursor: null, estado, acabou, avancar: async (_c, novo) => { guardado = structuredClone(novo ?? guardado); },
    });
    return { ...r, estado: guardado };
  };
  /** Rodadas de hora em hora até nada mais ficar no ar. */
  const assentar = async (loja: string, muda: Partial<DepsDosPublicos> = {}) => {
    for (let i = 0; i < 3; i++) { g.agora += HORA; await rodar(loja, muda); }
  };
  const tem = (lista: string, n: number) => listas.get(lista)?.has(`ph:${hashDe(n)}`) === true;
  /** Quantos telefones diferentes há na lista (cada um entra com dois hashes). */
  const quantos = (lista: string) => (listas.get(lista)?.size ?? 0) / 2;
  const outroDia = () => { g.agora += 21 * HORA; };
  return { g, listas, chamadas, rodar, assentar, tem, quantos, outroDia };
}

const PERMITE = { modo: "sem_aviso", versao: 1, texto: null, link: null, sem_visita: true, declarado_em: "2026-12-01T00:00:00Z", declarado_por: null, termos_google_em: "2026-12-01T00:00:00Z", termos_google_por: null };
const consent = (loja: string, muda: Record<string, unknown> = {}) => certo(db().from("journey_sites").update({ consent: { ...PERMITE, ...muda } }).eq("tenant_id", loja));
const publico = async (loja: string, pronta = "no_grupo") => (await listarPublicos(loja)).find((p) => p.pronta === pronta)!;
const envio = async (loja: string, pronta = "no_grupo") => (await publico(loja, pronta)).envios[0];
const ligar = async (loja: string, pronta = "no_grupo", ligado = true) => assert.ok(await ligarPublico(loja, (await publico(loja, pronta)).id, "google", ligado, null));
const saidas = async (loja: string) => (await certo(db().from("audience_removals").select("id, done_at, last_error").eq("tenant_id", loja))) as { done_at: string | null; last_error: string | null }[];

beforeEach(async () => {
  if (!LIGADO || EM_PRODUCAO) return;
  for (const nome of ["a", "b"]) {
    const id = randomUUID();
    await certo(db().from("organizations").insert({ id, tenant_id: id, name: `Loja Exemplo ${nome}`, slug: `pub-${RUN}-${id.slice(0, 8)}` }));
    await certo(db().from("journey_sites").insert({ tenant_id: id, site_key: `gs_${sha256Hex(id).slice(0, 16)}`, consent: PERMITE }));
    criadas.push(id);
    if (nome === "a") a = id; else b = id;
  }
});
const criadas: string[] = [];
after(async () => {
  for (const id of criadas) {
    await db().from("group_participants").delete().eq("tenant_id", id);
    await db().from("organizations").delete().eq("id", id);
  }
});

test("desligada: conta as oito e nada vai ao Google", async () => {
  if (pular()) return;
  await noGrupo(a, ate(120));
  await comprou(a, await pessoa(a, 1));
  const m = mundo();
  await m.rodar(a);
  const l = await listarPublicos(a);
  assert.equal(l.length, 8);
  assert.deepEqual(l.filter((p) => p.achadas).map((p) => [p.pronta, p.achadas, p.liberadas]).sort(), [["comprou_agora", 1, 1], ["no_grupo", 120, 120], ["pagou", 1, 1]]);
  assert.ok(l.every((p) => p.contadaEm && p.envios.length === 0));
  assert.deepEqual(m.chamadas, []);
  assert.equal((await listarPublicos(b)).length, 0);
  // Só uma vez por dia.
  let paginas = 0;
  m.g.agora += HORA;
  await m.rodar(a, { pagina: async () => { paginas += 1; return []; } });
  assert.equal(paginas, 0);
});

test("99 é pequena e ninguém é mandado; com 100 ela nasce e entra sozinha", async () => {
  if (pular()) return;
  await noGrupo(a, ate(99));
  const m = mundo();
  await m.rodar(a);
  await ligar(a);
  await m.rodar(a);
  assert.deepEqual([(await envio(a)).situacao, m.chamadas], ["pequena", []]);
  await noGrupo(a, ate(100));
  m.outroDia();
  await m.rodar(a);
  assert.deepEqual([(await envio(a)).situacao, m.chamadas], ["enviando", ["criar", "+100"]]);
  await m.assentar(a);
  const e = await envio(a);
  assert.deepEqual([e.situacao, e.casados, e.uso, e.erro, m.quantos("1")], ["pronta", 41, "so_excluir", null, 100]);
  // Nada mudou: nada viaja.
  m.outroDia();
  await m.rodar(a);
  assert.deepEqual(m.chamadas, ["criar", "+100"]);
});

test("sem os termos do Google a lista nem é criada, e a loja lê o motivo", async () => {
  if (pular()) return;
  await noGrupo(a, ate(120));
  await consent(a, { termos_google_em: null });
  const m = mundo();
  await m.rodar(a);
  await ligar(a);
  await m.rodar(a);
  assert.deepEqual([(await envio(a)).erro, m.chamadas], ["sem_termos", []]);
});

test("sai do grupo e volta: sai no envio seguinte, e entra de novo só depois de a saída valer", async () => {
  if (pular()) return;
  await noGrupo(a, ate(110));
  const m = mundo();
  await m.rodar(a);
  await ligar(a);
  await m.rodar(a);
  await m.assentar(a);
  await noGrupo(a, ate(110, 3));
  m.outroDia();
  await m.rodar(a);
  assert.deepEqual(m.chamadas, ["criar", "+110", "-2"]);
  // Voltou antes de o Google dizer que tirou.
  m.g.demora = true;
  await noGrupo(a, ate(110, 2));
  await certo(db().from("audience_syncs").update({ synced_at: null }).eq("tenant_id", a));
  await m.rodar(a);
  assert.equal(m.chamadas.length, 3);
  m.g.demora = false;
  // Tenta de novo em duas horas, e não no dia seguinte.
  await m.assentar(a);
  await m.assentar(a);
  assert.deepEqual([m.tem("1", 1), m.tem("1", 2), m.quantos("1")], [false, true, 109]);
  assert.deepEqual(m.chamadas.slice(3), ["+1"]);
});

test("quem está no grupo vira pessoa: nada viaja; ganha e-mail: vai de novo, e continua uma", async () => {
  if (pular()) return;
  await noGrupo(a, ate(105));
  const m = mundo();
  await m.rodar(a);
  await ligar(a);
  await m.rodar(a);
  await m.assentar(a);
  const id = await pessoa(a, 7);
  m.outroDia();
  await m.rodar(a);
  assert.deepEqual(m.chamadas, ["criar", "+105"]);
  await certo(db().from("journey_keys").insert({ tenant_id: a, kind: "email", value: sha256Hex("sete@exemplo.com.br"), person_id: id, source: "bling" }));
  m.outroDia();
  await m.rodar(a);
  assert.deepEqual(m.chamadas, ["criar", "+105", "+1"]);
  assert.equal((await publico(a)).achadas, 105);
});

test("esquecida: a saída fica na fila mesmo com a pessoa apagada, vale nas duas listas, e ela não volta pelo grupo", async () => {
  if (pular()) return;
  await noGrupo(a, ate(120));
  const ids: string[] = [];
  // De dez em dez: 110 de uma vez passam do que o banco local aceita de conexão.
  for (let i = 0; i < 110; i += 10) ids.push(...(await Promise.all(ate(i + 10, i + 1).map(async (n) => { const id = await pessoa(a, n); await comprou(a, id); return id; }))));
  const m = mundo();
  await m.rodar(a);
  await ligar(a);
  await ligar(a, "pagou");
  await m.rodar(a);
  await m.assentar(a);
  assert.deepEqual([...m.listas.keys()].map(m.quantos).sort(), [110, 120]);
  assert.ok(await esquecer(a, ids[4]));
  await m.assentar(a);
  assert.deepEqual([m.tem("1", 5), m.tem("2", 5)], [false, false]);
  m.outroDia();
  await m.rodar(a);
  await m.assentar(a);
  assert.deepEqual([m.tem("1", 5), m.tem("2", 5)], [false, false]);
  assert.deepEqual([...m.listas.keys()].map(m.quantos).sort(), [109, 119]);
  // Uma semana depois de confirmada, a linha some.
  assert.equal((await saidas(a)).length, 2);
  await certo(db().from("audience_removals").update({ done_at: new Date(Date.now() - 8 * 24 * HORA).toISOString() }).eq("tenant_id", a));
  await m.rodar(a);
  assert.equal((await saidas(a)).length, 0);
});

test("esquecida enquanto o envio está no ar: a saída espera a entrada valer", async () => {
  if (pular()) return;
  await noGrupo(a, ate(101));
  const id = await pessoa(a, 9);
  const m = mundo();
  await m.rodar(a);
  await ligar(a);
  m.g.antesDeResponder = async () => { m.g.antesDeResponder = null; await esquecer(a, id); };
  await m.rodar(a);
  assert.deepEqual(m.chamadas, ["criar", "+101"]);
  assert.equal((await saidas(a)).length, 1);
  await m.assentar(a);
  assert.deepEqual([m.tem("1", 9), m.quantos("1")], [false, 100]);
  assert.deepEqual(m.chamadas, ["criar", "+101", "-1"]);
});

test("só medir e descadastro tiram da lista, e a outra loja não muda", async () => {
  if (pular()) return;
  for (const loja of [a, b]) await noGrupo(loja, ate(104));
  const [ma, mb] = [mundo(), mundo()];
  for (const [m, loja] of [[ma, a], [mb, b]] as const) { await m.rodar(loja); await ligar(loja); await m.rodar(loja); await m.assentar(loja); }
  await certo(db().from("optouts").insert({ tenant_id: a, phone: `119${chave(3).slice(2)}` }));
  const id = await pessoa(a, 4);
  await certo(db().from("journey_visitors").insert({ tenant_id: a, visitor_key: "0".repeat(26), person_id: id, person_via: "cadastro", consent: "so_medir", consent_version: 1 }));
  for (const [m, loja] of [[ma, a], [mb, b]] as const) { m.outroDia(); await m.rodar(loja); await m.assentar(loja); }
  assert.deepEqual([ma.tem("1", 3), ma.tem("1", 4), ma.quantos("1")], [false, false, 102]);
  assert.equal(mb.quantos("1"), 104);
  assert.deepEqual([(await publico(a)).achadas, (await publico(a)).liberadas], [104, 102]);
  // A loja desfez a declaração: ninguém mais pode, e todos saem.
  await consent(a, { declarado_em: null });
  ma.outroDia();
  await ma.rodar(a);
  await ma.assentar(a);
  assert.equal(ma.quantos("1"), 0);
});

test("desligou com saída pendente: as saídas terminam, ninguém entra, e quem sai da regra ainda sai", async () => {
  if (pular()) return;
  await noGrupo(a, ate(110));
  const id = await pessoa(a, 1);
  const m = mundo();
  await m.rodar(a);
  await ligar(a);
  await m.rodar(a);
  await m.assentar(a);
  await esquecer(a, id);
  await ligar(a, "no_grupo", false);
  await noGrupo(a, [...ate(109, 2), 300]);
  m.outroDia();
  await m.rodar(a);
  await m.assentar(a);
  assert.deepEqual([m.tem("1", 1), m.tem("1", 110), m.tem("1", 300), m.quantos("1")], [false, false, false, 108]);
  // Até com a Jornada desligada: a loja continua na rodada enquanto faltar saída, e só tira.
  await ligar(a, "no_grupo", true);
  const outra = await pessoa(a, 2);
  await esquecer(a, outra);
  assert.ok((await lojasComSaida()).includes(a));
  await certo(db().from("optouts").insert({ tenant_id: a, phone: `55${chave(3)}` }));
  m.outroDia();
  await m.assentar(a, { ligada: async () => false });
  assert.deepEqual([m.tem("1", 2), m.tem("1", 3), m.tem("1", 300)], [false, false, false]);
});

test("Google fora do ar por um dia: nada se perde, nada dobra, e a contagem do dia sai", async () => {
  if (pular()) return;
  await noGrupo(a, ate(110));
  const id = await pessoa(a, 1);
  const m = mundo();
  await m.rodar(a);
  await ligar(a);
  await m.rodar(a);
  await m.assentar(a);
  m.g.cai = { ok: false, tipo: "espera", codigo: "google sem resposta" };
  await esquecer(a, id);
  await noGrupo(a, ate(112, 2));
  for (let i = 0; i < 24; i++) { m.g.agora += HORA; await m.rodar(a); }
  assert.deepEqual([(await publico(a)).achadas, (await envio(a)).erro], [111, "google sem resposta"]);
  m.g.cai = null;
  await m.assentar(a);
  await m.assentar(a);
  assert.deepEqual([m.tem("1", 1), m.quantos("1"), (await envio(a)).erro], [false, 111, null]);
});

test("a rodada que morre no meio recomeça, e quem já tinha ido não é esquecido", async () => {
  if (pular()) return;
  await noGrupo(a, ate(130));
  const id = await pessoa(a, 1);
  const m = mundo();
  await m.rodar(a);
  await ligar(a);
  // O Google recebeu, e a rodada morreu antes de gravar.
  await assert.rejects(m.rodar(a, { marcarMandados: async () => { throw new Error("audience_sent: 57014"); } }));
  // Esquecida antes da próxima: há de onde tirar.
  await esquecer(a, id);
  assert.equal((await saidas(a)).length, 1);
  await m.assentar(a);
  assert.deepEqual([m.tem("1", 1), m.quantos("1")], [false, 129]);
  assert.equal(m.listas.size, 1);
});

test("duas rodadas ao mesmo tempo: a lista fica certa, sem membro nem saída em dobro", async () => {
  if (pular()) return;
  await noGrupo(a, ate(140));
  const m = mundo();
  await m.rodar(a);
  await ligar(a);
  await m.rodar(a);
  await m.assentar(a);
  await noGrupo(a, ate(150, 6));
  m.outroDia();
  // Sem a trava de `journey_sources`, que é a primeira defesa: aqui prova o banco.
  await Promise.all([m.rodar(a), m.rodar(a)]);
  assert.equal((await saidas(a)).length, 5);
  await m.assentar(a);
  assert.equal(m.quantos("1"), 145);
  assert.equal((await certo(db().from("audience_members").select("member").eq("tenant_id", a)))?.length, 145);
});

test("conexão caída: um aviso só, e volta sozinha", async () => {
  if (pular()) return;
  await noGrupo(a, ate(110));
  const m = mundo();
  await m.rodar(a);
  await ligar(a);
  m.g.cai = { ok: false, tipo: "conexao", codigo: "google sem conexao" };
  const avisos = async () => (await certo(db().from("notifications").select("id").eq("tenant_id", a)))?.length;
  let { estado, aviso } = await m.rodar(a);
  assert.match(aviso ?? "", /conectado de novo/);
  for (let i = 0; i < 3; i++) ({ estado } = await m.rodar(a, {}, () => false, estado));
  assert.equal(await avisos(), 1);
  m.g.cai = null;
  ({ aviso, estado } = await m.rodar(a, {}, () => false, estado));
  assert.deepEqual([aviso, await avisos(), m.chamadas], [null, 0, ["criar", "+110"]]);
});

test("conta trocada: a lista antiga não recebe mais nada, e a nova nasce do zero", async () => {
  if (pular()) return;
  await noGrupo(a, ate(110));
  const m = mundo();
  await m.rodar(a);
  await ligar(a);
  assert.deepEqual(await contasComLista(a, "google"), []);
  await m.rodar(a);
  await m.assentar(a);
  assert.deepEqual([await contasComLista(a, "google"), await contasComLista(a, "meta"), await contasComLista(b, "google")], [["1000000001"], [], []]);
  await esquecer(a, await pessoa(a, 1));
  m.g.conta = "2000000002";
  m.outroDia();
  await m.rodar(a);
  await m.assentar(a);
  assert.deepEqual([m.quantos("1"), m.quantos("2"), m.tem("2", 1)], [110, 109, false]);
  assert.equal(new Set(m.g.nomes).size, 2);
  assert.equal((await envio(a)).conta, "2000000002");
  assert.deepEqual(await contasComLista(a, "google"), ["2000000002"]);
  assert.deepEqual((await saidas(a)).map((s) => s.last_error), ["conta_trocada"]);
});

test("o resultado diz que não valeu: a loja lê o motivo, e a lista inteira vai de novo", async () => {
  if (pular()) return;
  await noGrupo(a, ate(110));
  const m = mundo();
  await m.rodar(a);
  await ligar(a);
  await m.rodar(a);
  m.g.recusar = "google TERMS_AND_CONDITIONS_NOT_SIGNED";
  m.g.agora += HORA;
  await m.rodar(a);
  assert.deepEqual([(await envio(a)).situacao, (await envio(a)).erro], ["erro", "google TERMS_AND_CONDITIONS_NOT_SIGNED"]);
  assert.deepEqual(m.chamadas, ["criar", "+110"]);
  m.g.recusar = null;
  await m.assentar(a);
  await m.assentar(a);
  assert.deepEqual([m.quantos("1"), (await envio(a)).situacao, (await envio(a)).erro], [110, "pronta", null]);
});

test("a lista apagada direto no Google: começa outra, com todo mundo", async () => {
  if (pular()) return;
  await noGrupo(a, ate(110));
  const m = mundo();
  await m.rodar(a);
  await ligar(a);
  await m.rodar(a);
  await m.assentar(a);
  m.g.sumiu = true;
  m.g.cai = { ok: false, tipo: "recusa", codigo: "google NOT_FOUND" };
  m.outroDia();
  await noGrupo(a, ate(111));
  // `abrir` também usa `cai`: aqui só o envio falha.
  await m.rodar(a, {}, () => false, {}, undefined, true);
  assert.equal((await envio(a)).lista, null);
  Object.assign(m.g, { sumiu: false, cai: null });
  await m.assentar(a);
  assert.deepEqual([m.listas.size, m.quantos("2"), (await envio(a)).situacao], [2, 111, "pronta"]);
});

test("o prazo acaba no meio da lista: a próxima continua de onde parou, e a contagem é a do todo", async () => {
  if (pular()) return;
  await noGrupo(a, ate(130));
  const m = mundo();
  await m.rodar(a);
  await ligar(a);
  await m.rodar(a);
  await m.assentar(a);
  await noGrupo(a, ate(160, 11));
  m.outroDia();
  const lidas: (string | null)[] = [];
  const pagina: DepsDosPublicos["pagina"] = (t, p, plataforma, depois, limite) => { if (plataforma) lidas.push(depois); return DEPS_DOS_PUBLICOS.pagina(t, p, plataforma, depois, limite); };
  let estado: Record<string, unknown> = {};
  for (let i = 0; i < 12 && (await envio(a)).passadoEm !== new Date(m.g.agora).toISOString().replace("Z", "+00:00"); i++) {
    const antes = lidas.length;
    ({ estado } = await m.rodar(a, { pagina }, () => lidas.length > antes, estado, 50));
  }
  assert.ok(lidas.length >= 4 && new Set(lidas).size === lidas.length, `páginas lidas: ${lidas.length}`);
  assert.equal((await publico(a)).achadas, 150);
  await m.assentar(a);
  assert.equal(m.quantos("1"), 150);
});

/** Uma lista de `n` já assentada no Google. */
async function assentada(n: number) {
  await noGrupo(a, ate(n));
  const m = mundo();
  await m.rodar(a);
  await ligar(a);
  await m.rodar(a);
  await m.assentar(a);
  return m;
}

test("uma saída que o Google recusa não segura as outras, nem a passagem do dia", async () => {
  if (pular()) return;
  const m = await assentada(115);
  const primeira = await pessoa(a, 1);
  await esquecer(a, primeira);
  m.g.cai = { ok: false, tipo: "recusa", codigo: "google 400" };
  await noGrupo(a, ate(115, 4));
  for (let i = 0; i < 24; i++) { m.g.agora += HORA; await m.rodar(a, {}, () => false, {}, undefined, true); }
  assert.equal((await saidas(a)).length, 3);
});

test("entrada recusada na primeira página: quem tem de sair nas outras ainda vai para a fila", async () => {
  if (pular()) return;
  const m = await assentada(130);
  await certo(db().from("optouts").insert(ate(130, 101).map((n) => ({ tenant_id: a, phone: `55${chave(n)}` }))));
  await noGrupo(a, ate(230));
  m.g.recusaEntrada = true;
  m.outroDia();
  await m.rodar(a, {}, () => false, {}, 40);
  assert.equal((await saidas(a)).length, 30);
  assert.deepEqual([(await envio(a)).situacao, (await publico(a)).achadas], ["erro", 230]);
  m.g.recusaEntrada = false;
  await m.assentar(a);
  await m.assentar(a);
  assert.deepEqual([m.quantos("1"), (await envio(a)).situacao, (await envio(a)).erro], [200, "pronta", null]);
});

test("uma página por hora: a passagem longa chega ao fim", async () => {
  if (pular()) return;
  const m = await assentada(130);
  m.outroDia();
  await noGrupo(a, ate(130, 31));
  let lidas = 0;
  const pagina: DepsDosPublicos["pagina"] = (...x) => { lidas += 1; return DEPS_DOS_PUBLICOS.pagina(...x); };
  let estado: Record<string, unknown> = {};
  // Sete páginas dela e uma de cada outra lista, na ordem que vier.
  for (let i = 0; i < 15; i++) {
    const antes = lidas;
    m.g.agora += HORA;
    ({ estado } = await m.rodar(a, { pagina }, () => lidas > antes, estado, 20));
  }
  assert.equal((await saidas(a)).length, 30);
  assert.equal((await publico(a)).achadas, 100);
});

test("esquecida entre a escrita e o envio: a saída espera a entrada valer", async () => {
  if (pular()) return;
  await noGrupo(a, ate(101));
  const id = await pessoa(a, 9);
  const m = mundo();
  await m.rodar(a);
  await ligar(a);
  await m.rodar(a, { aplicar: async (...x) => { const vao = await DEPS_DOS_PUBLICOS.aplicar(...x); await esquecer(a, id); return vao; } });
  assert.deepEqual(m.chamadas, ["criar", "+101"]);
  await m.assentar(a);
  assert.deepEqual([m.tem("1", 9), m.quantos("1")], [false, 100]);
});

test("a lista sumiu lá, e quem descobre é uma saída: a rodada segue e começa outra", async () => {
  if (pular()) return;
  const m = await assentada(110);
  await esquecer(a, await pessoa(a, 1));
  Object.assign(m.g, { sumiu: true, cai: { ok: false, tipo: "recusa", codigo: "google NOT_FOUND" } });
  m.outroDia();
  await m.rodar(a, {}, () => false, {}, undefined, true);
  Object.assign(m.g, { sumiu: false, cai: null });
  await m.assentar(a);
  await m.assentar(a);
  assert.deepEqual([m.listas.size, m.quantos("2"), m.tem("2", 1)], [2, 109, false]);
});

test("viram pessoa no meio da passagem: nada viaja", async () => {
  if (pular()) return;
  const m = await assentada(130);
  m.outroDia();
  let n = 0;
  const pagina: DepsDosPublicos["pagina"] = async (...x) => {
    const linhas = await DEPS_DOS_PUBLICOS.pagina(...x);
    if (x[2] && ++n === 1) await Promise.all(ate(12).map((i) => pessoa(a, i)));
    return linhas;
  };
  const antes = m.chamadas.length;
  await m.rodar(a, { pagina }, () => false, {}, 50);
  assert.ok(n >= 3);
  assert.deepEqual([m.chamadas.length, (await saidas(a)).length], [antes, 0]);
});

test("o motivo passageiro some assim que o Google volta", async () => {
  if (pular()) return;
  const m = await assentada(110);
  await esquecer(a, await pessoa(a, 1));
  m.g.cai = { ok: false, tipo: "espera", codigo: "google sem resposta" };
  await m.rodar(a);
  assert.equal((await envio(a)).erro, "google sem resposta");
  m.g.cai = null;
  await m.rodar(a);
  assert.equal((await envio(a)).erro, null);
});

test("a primeira loja muda a cada hora, com qualquer número de lojas", () => {
  const AGORA = Date.parse("2026-12-24T12:43:00Z");
  for (const n of [1, 2, 3, 4, 6, 12, 13, 26]) {
    const lojas = Array.from({ length: n }, (_, i) => `l${i}`);
    const primeiras = Array.from({ length: n }, (_, h) => {
      const agora = AGORA + h * HORA;
      return deHoraEmHora(lojas, agora)[Math.floor(agora / 300_000) % n];
    });
    assert.equal(new Set(primeiras).size, n, String(n));
  }
});

test("no grupo hoje: o banco e naUltimaLeitura dizem o mesmo", async () => {
  if (pular()) return;
  const base = Date.now();
  const linhas = ate(60).map((n) => ({
    tenant_id: a, whatsapp_group_id: `g${n % 4}`, participant_lid: `l${n}`, phone: `55${chave(n)}@s.whatsapp.net`, is_admin: false,
    last_seen_at: new Date(base - (n % 7) * 25 * 60_000 - (n % 4) * 90 * HORA).toISOString(),
  }));
  await certo(db().from("groups").insert(ate(3, 0).map((n) => ({ tenant_id: a, whatsapp_group_id: `g${n}`, name: `g${n}`, is_admin: true }))));
  await certo(db().from("group_participants").insert(linhas));
  const noBanco = (await certo(db().rpc("audience_people", { p_tenant: a, p_regra: { base: "no_grupo", dias: 1 } }))) as { person_id: string | null; telefone: string }[];
  const noApp = naUltimaLeitura(linhas.map((l) => ({ whatsappGroupId: l.whatsapp_group_id, lastSeenAt: l.last_seen_at, chave: chaveDoTelefone(l.phone) })));
  assert.deepEqual(noBanco.map((l) => l.telefone).sort(), noApp.map((l) => l.chave).sort());
  assert.ok(noBanco.length > 0 && noBanco.length < 60);
});

test("plano sem a lista de compradoras: ninguém mais entra no Google, e quem tem de sair sai", async () => {
  if (pular()) return;
  await noGrupo(a, ate(110));
  const m = mundo();
  await m.rodar(a);
  await ligar(a);
  await m.rodar(a);
  await m.assentar(a);
  await certo(db().from("tenant_settings").upsert({ tenant_id: a, plan_features: [] }, { onConflict: "tenant_id" }));
  await esquecer(a, await pessoa(a, 1));
  await noGrupo(a, [...ate(110, 2), 300]);
  m.outroDia();
  await m.rodar(a, { liberada: DEPS_DOS_PUBLICOS.liberada });
  await m.assentar(a, { liberada: DEPS_DOS_PUBLICOS.liberada });
  assert.deepEqual([m.tem("1", 1), m.tem("1", 300), m.quantos("1")], [false, false, 109]);
});

test("plano sem a lista de compradoras: ligar uma lista que ainda não existe no Google não cria nada", async () => {
  if (pular()) return;
  await noGrupo(a, ate(110));
  const m = mundo();
  await m.rodar(a);
  await certo(db().from("tenant_settings").upsert({ tenant_id: a, plan_features: [] }, { onConflict: "tenant_id" }));
  await ligar(a);
  await m.assentar(a, { liberada: DEPS_DOS_PUBLICOS.liberada });
  assert.deepEqual([m.chamadas, m.listas.size], [[], 0]);
});
