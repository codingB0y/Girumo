import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, beforeEach, test } from "node:test";

import { sha256Hex } from "@/lib/meta/dados-do-cliente";
import { ligarPublico, listarPublicos } from "@/lib/stores/jornada-publicos";
import { esquecerPessoa } from "@/lib/stores/jornada-relatorio";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { recusaDaMeta, zernioFalsa } from "@/test/zernio-publicos-falsa";

import type { Destino } from "./destino";
import { tirarDaMetaComContato, DEPS as DEPS_DE_ESQUECER } from "./esquecer";
import { destinoGoogle, type AcessoAoGoogle } from "./google";
import { DEPS_DA_META, destinoMeta } from "./meta";
import type { Forma } from "./meta-forma";
import { clienteDePublicos } from "./meta-zernio";
import { criarTarefaPublicos, DEPS_DOS_PUBLICOS, type DepsDosPublicos } from "./tarefa";

/** A rodada dos públicos da Meta contra o banco de verdade (dev ou o local do PR) e uma Zernio de mentira. Telefones inventados. */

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
process.env.INTEGRATIONS_ENCRYPTION_KEY ||= Buffer.alloc(32, 7).toString("base64");

const chave = (n: number) => `11${12340000 + n}`;
/** Como a Meta faz o dela: 55, DDD e número, sem o +. */
const hashDe = (n: number) => `ph:${sha256Hex(`55${chave(n)}`)}`;
const ate = (n: number, de = 1) => Array.from({ length: n - de + 1 }, (_, i) => de + i);
let a = "";
let leitura = 0;
async function noGrupo(ns: readonly number[]) {
  const em = new Date(Date.now() + ++leitura * 2 * HORA).toISOString();
  await certo(db().from("groups").upsert({ tenant_id: a, whatsapp_group_id: "g1", name: "Grupo", is_admin: true }, { onConflict: "tenant_id,whatsapp_group_id" }));
  for (let i = 0; i < ns.length; i += 2000) {
    await certo(db().from("group_participants").upsert(
      ns.slice(i, i + 2000).map((n) => ({ tenant_id: a, whatsapp_group_id: "g1", participant_lid: `l${n}`, phone: `55${chave(n)}@s.whatsapp.net`, is_admin: false, last_seen_at: em })),
      { onConflict: "tenant_id,whatsapp_group_id,participant_lid" },
    ));
  }
}
async function pessoa(n: number): Promise<string> {
  const { id } = (await certo(db().from("journey_people").insert({ tenant_id: a }).select("id").single())) as { id: string };
  await certo(db().from("journey_keys").insert({ tenant_id: a, kind: "telefone", value: chave(n), person_id: id, source: "bling" }));
  return id;
}
const publico = async () => (await listarPublicos(a)).find((p) => p.pronta === "no_grupo")!;
const envio = async (plataforma = "meta") => (await publico()).envios.find((e) => e.plataforma === plataforma)!;
const ligar = async (ligado = true, plataforma: "meta" | "google" = "meta") => assert.ok(await ligarPublico(a, (await publico()).id, plataforma, ligado, null));
type Saida = { platform: string; done_at: string | null; last_error: string | null; contact_sealed: string | null };
const saidas = async () => (await certo(db().from("audience_removals").select("*").eq("tenant_id", a).order("asked_at"))) as Saida[];
const avisos = async () => ((await certo(db().from("notifications").select("title").eq("tenant_id", a).order("created_at"))) as { title: string }[]).map((n) => n.title);

/** Um Google que só guarda: para provar que a mesma pessoa vive nas duas. */
function googleFalso() {
  const dentro = new Set<string>();
  const real = destinoGoogle({ pedidos: 0, parado: false });
  const destino: Destino<AcessoAoGoogle> = {
    ...real,
    abrir: async (tenantId) => ({ ok: true, tenantId, conta: "1", token: "t", loginConta: null, selo: "s" }),
    criar: async () => ({ ok: true, lista: "1" }),
    incluir: async (_a, _l, ps) => { ps.forEach((p) => real.hashes(p).vao.forEach((h) => dentro.add(h))); return { ok: true, pedido: randomUUID() }; },
    tirar: async (_a, _l, hs) => { hs.flat().forEach((h) => dentro.delete(h)); return { ok: true, pedido: randomUUID() }; },
    conferir: async () => ({ ok: true, pronto: true, valeu: true, recusados: [], motivo: null, faixa: null }),
    existe: async () => true,
    uso: async () => null,
  };
  return { destino, dentro };
}

function mundo(forma: Forma = "hash", outros: Destino[] = []) {
  const z = zernioFalsa();
  const g = { agora: Date.now() };
  const deps = { ...DEPS_DA_META, forma, cliente: () => clienteDePublicos({ apiKey: "chave-de-teste", fetchImpl: z.fetchImpl }) };
  let estado: Record<string, unknown> = {};
  const rodar = async (muda: Partial<DepsDosPublicos> = {}, acabou: () => boolean = () => false) => {
    // Um destino por rodada, como no cron.
    const r = await criarTarefaPublicos([...outros, destinoMeta({ parado: false }, deps)], { ...DEPS_DOS_PUBLICOS, ligada: async () => true, liberada: async () => true, ...muda }).rodar({
      tenantId: a, agora: new Date(g.agora), cursor: null, estado, acabou, avancar: async (_c, novo) => { estado = structuredClone(novo ?? estado); },
    });
    z.processar();
    return r;
  };
  const assentar = async (muda: Partial<DepsDosPublicos> = {}) => { for (let i = 0; i < 3; i++) { g.agora += HORA; await rodar(muda); } };
  const outroDia = async (muda: Partial<DepsDosPublicos> = {}) => { g.agora += 21 * HORA; await rodar(muda); await assentar(muda); };
  const esquecer = async (id: string) => {
    await tirarDaMetaComContato(a, id, { ...DEPS_DE_ESQUECER, forma });
    assert.ok(await esquecerPessoa(a, id));
  };
  const tem = (n: number, l = 0) => z.listas[l].dentro.has(hashDe(n));
  /** Cada telefone entra com dois hashes. */
  const quantos = (l = 0) => z.listas[l].dentro.size / 2;
  return { z, g, rodar, assentar, outroDia, esquecer, tem, quantos };
}

const PERMITE = { modo: "sem_aviso", versao: 1, texto: null, link: null, sem_visita: true, declarado_em: "2026-12-01T00:00:00Z", declarado_por: null, termos_google_em: "2026-12-01T00:00:00Z", termos_google_por: null, termos_meta_em: "2026-12-01T00:00:00Z", termos_meta_por: null };
const conexao = (muda: Record<string, unknown>) => certo(db().from("meta_ads_connections").update(muda).eq("tenant_id", a));
const criadas: string[] = [];
beforeEach(async () => {
  if (!LIGADO || EM_PRODUCAO) return;
  a = randomUUID();
  await certo(db().from("organizations").insert({ id: a, tenant_id: a, name: "Loja Exemplo", slug: `pubm-${RUN}-${a.slice(0, 8)}` }));
  await certo(db().from("journey_sites").insert({ tenant_id: a, site_key: `gs_${sha256Hex(a).slice(0, 16)}`, consent: PERMITE }));
  await certo(db().from("meta_ads_connections").insert({ tenant_id: a, profile_id: "perfil1", can_write: true, audience_account: "act_1" }));
  criadas.push(a);
});
after(async () => {
  for (const id of criadas) {
    await db().from("group_participants").delete().eq("tenant_id", id);
    await db().from("organizations").delete().eq("id", id);
  }
});
/** A lista no ar, com `n` pessoas. */
async function noAr(m: ReturnType<typeof mundo>, n: number) {
  await noGrupo(ate(n));
  await m.rodar();
  await ligar();
  await m.rodar();
  await m.assentar();
}

test("desligada, nenhuma chamada sai; ligada, nasce, espera a Meta e fica pronta", async () => {
  if (pular()) return;
  const m = mundo();
  await noGrupo(ate(120));
  await m.rodar();
  await m.outroDia();
  assert.deepEqual(m.z.pedidos, []);
  await ligar();
  await m.rodar();
  assert.deepEqual([(await envio()).situacao, m.z.escritas()], ["enviando", ["criar", "+240"]]);
  await m.assentar();
  const e = await envio();
  assert.deepEqual([e.situacao, e.casados, e.uso, e.erro, m.quantos()], ["pronta", null, null, null, 120]);
  assert.ok(e.ultimoEnvio);
  // Nada mudou: nada é escrito no dia seguinte.
  await m.outroDia();
  assert.deepEqual(m.z.escritas(), ["criar", "+240"]);
  // Desligada antes de existir lá: também nada.
  assert.equal((await saidas()).length, 0);
});

test("a Meta ainda processando: continua enviando, e a saída espera", async () => {
  if (pular()) return;
  const m = mundo();
  await noGrupo(ate(110));
  await m.rodar();
  await ligar();
  m.z.presa = true;
  await m.rodar();
  await m.esquecer(await pessoa(1));
  await m.assentar();
  assert.deepEqual([(await envio()).situacao, m.z.escritas()], ["enviando", ["criar", "+220"]]);
  m.z.presa = false;
  m.z.processar();
  await m.assentar();
  assert.deepEqual([m.tem(1), m.quantos(), m.z.escritas().at(-1)], [false, 109, "-2"]);
});

test("a resposta de criar se perde: a rodada seguinte acha a mesma lista", async () => {
  if (pular()) return;
  const m = mundo();
  await noGrupo(ate(105));
  await m.rodar();
  await ligar();
  m.z.perde = /^POST v1\/ads\/audiences$/;
  await m.rodar();
  assert.deepEqual([(await envio()).lista, (await envio()).erro], [null, "meta sem resposta"]);
  await m.assentar();
  assert.deepEqual([m.z.listas.length, m.quantos(), (await envio()).erro], [1, 105, null]);
});

test("a resposta de incluir se perde: vai de novo, e ninguém dobra", async () => {
  if (pular()) return;
  const m = mundo();
  await noGrupo(ate(105));
  await m.rodar();
  await ligar();
  m.z.perde = /^POST .*\/users$/;
  await m.rodar();
  await m.assentar();
  assert.deepEqual([m.z.listas.length, m.quantos(), (await envio()).situacao], [1, 105, "pronta"]);
});

test("10.001 pessoas: todas entram, em pedidos que cabem", async () => {
  if (pular()) return;
  const m = mundo();
  await noAr(m, 10_001);
  assert.equal(m.quantos(), 10_001);
  const tamanhos = m.z.escritas().slice(1).map((s) => Number(s.slice(1)));
  assert.deepEqual([tamanhos.length, Math.max(...tamanhos), tamanhos.reduce((x, y) => x + y)], [11, 2000, 20_002]);
  assert.equal((await envio()).situacao, "pronta");
});

test("sai e volta no mesmo dia: entra de novo só depois de a saída valer", async () => {
  if (pular()) return;
  const m = mundo();
  await noAr(m, 110);
  await noGrupo(ate(110, 2));
  m.g.agora += 21 * HORA;
  m.z.presa = true;
  await m.rodar();
  await noGrupo(ate(110));
  await certo(db().from("audience_syncs").update({ synced_at: null }).eq("tenant_id", a));
  // A saída ainda não foi conferida: ela fica presa, e volta em duas horas.
  await m.rodar();
  assert.deepEqual([m.z.escritas().at(-1), m.tem(1)], ["-2", true]);
  m.z.presa = false;
  m.z.processar();
  assert.equal(m.tem(1), false);
  await m.assentar();
  await m.assentar();
  assert.deepEqual([m.tem(1), m.quantos(), m.z.escritas().slice(-2)], [true, 110, ["-2", "+2"]]);
});

for (const forma of ["hash", "texto"] as const) {
  test(`esquecer com a Zernio fora do ar, em ${forma}: a saída termina depois, e o contato selado some`, async () => {
    if (pular()) return;
    const m = mundo(forma);
    await noGrupo(ate(110));
    const id = await pessoa(1);
    await m.rodar();
    await ligar();
    await m.rodar();
    await m.assentar();
    assert.ok(m.tem(1));
    m.z.cai = true;
    await m.esquecer(id);
    // A pessoa some também do grupo: não há mais de onde ler o telefone.
    await certo(db().from("group_participants").delete().eq("tenant_id", a).eq("participant_lid", "l1"));
    await m.assentar();
    const [s] = await saidas();
    assert.deepEqual([(await saidas()).length, s.done_at, s.contact_sealed !== null], [1, null, forma === "texto"]);
    assert.doesNotMatch(JSON.stringify(await saidas()), new RegExp(chave(1)));
    m.z.cai = false;
    await m.assentar();
    const [fim] = await saidas();
    assert.deepEqual([m.tem(1), m.quantos(), fim.done_at !== null, fim.contact_sealed], [false, 109, true, null]);
    const tirou = m.z.pedidos.filter((p) => p.method === "DELETE").at(-1)?.corpo as { users: { phone: string }[] };
    assert.deepEqual(tirou.users.map((u) => u.phone).sort(), (forma === "texto" ? [`+55${chave(1)}`, `+55119${chave(1).slice(2)}`] : [sha256Hex(`55${chave(1)}`), sha256Hex(`55119${chave(1).slice(2)}`)]).sort());
  });
}

test("em texto, sete dias fora do ar: o contato selado some, e a saída ainda vai, com o hash", async () => {
  if (pular()) return;
  const m = mundo("texto");
  await noGrupo(ate(110));
  const id = await pessoa(1);
  await m.rodar();
  await ligar();
  await m.rodar();
  await m.assentar();
  m.z.cai = true;
  await m.esquecer(id);
  await certo(db().from("group_participants").delete().eq("tenant_id", a).eq("participant_lid", "l1"));
  await certo(db().from("audience_removals").update({ contact_sealed_at: new Date(Date.now() - 8 * 24 * HORA).toISOString() }).eq("tenant_id", a));
  await m.rodar();
  assert.deepEqual((await saidas()).map((s) => [s.contact_sealed, s.done_at]), [[null, null]]);
  m.z.cai = false;
  await m.assentar();
  assert.equal(m.tem(1), false);
});

test("a mesma pessoa no Google e na Meta: hashes diferentes, e esquecida sai das duas", async () => {
  if (pular()) return;
  const google = googleFalso();
  const m = mundo("hash", [google.destino as unknown as Destino]);
  await noGrupo(ate(110));
  const id = await pessoa(1);
  await m.rodar();
  await ligar();
  await ligar(true, "google");
  await m.rodar();
  await m.assentar();
  const noGoogle = `ph:${sha256Hex(`+55${chave(1)}`)}`;
  assert.deepEqual([m.tem(1), google.dentro.has(noGoogle), google.dentro.has(hashDe(1))], [true, true, false]);
  await m.esquecer(id);
  await m.assentar();
  assert.deepEqual([m.tem(1), google.dentro.has(noGoogle), m.quantos(), google.dentro.size], [false, false, 109, 218]);
  assert.deepEqual((await saidas()).map((s) => [s.platform, s.done_at !== null]).sort(), [["google", true], ["meta", true]]);
});

test("desligada com saída pendente: ela termina, e ninguém mais entra", async () => {
  if (pular()) return;
  const m = mundo();
  await noAr(m, 110);
  m.z.cai = true;
  await m.esquecer(await pessoa(1));
  await ligar(false);
  await noGrupo([...ate(110, 2), 300]);
  m.z.cai = false;
  await m.outroDia();
  assert.deepEqual([m.tem(1), m.tem(300), m.quantos()], [false, false, 109]);
});

test("a liberação saiu e a conexão sobrou na Zernio: ninguém mais entra, e quem tem de sair sai", async () => {
  if (pular()) return;
  const m = mundo();
  await noAr(m, 110);
  await m.esquecer(await pessoa(1));
  await noGrupo([...ate(110, 2), 300]);
  // A loja do teste nunca foi liberada: a pergunta de verdade responde que não.
  await m.outroDia({ liberada: DEPS_DOS_PUBLICOS.liberada });
  assert.deepEqual([m.tem(1), m.tem(300), m.quantos()], [false, false, 109]);
});

test("conexão caída, ou que só lê: um aviso, nada se perde, e volta sozinha", async () => {
  if (pular()) return;
  const m = mundo();
  await noAr(m, 110);
  m.z.conexoes[0].sadia = false;
  await m.esquecer(await pessoa(1));
  await m.assentar();
  assert.deepEqual([(await envio()).erro, await avisos()], ["meta sem conexao", ["A Meta precisa ser conectada de novo"]]);
  m.z.conexoes[0].sadia = true;
  // Voltou, mas sem a escrita: a Meta diz, e a loja lê "conecte de novo".
  m.z.recusa = { em: /^DELETE/, r: { status: 403, corpo: { error: "x", code: "ads_connection_read_only" } } };
  await m.assentar();
  assert.equal((await envio()).erro, "meta so_leitura");
  const { can_write } = (await certo(db().from("meta_ads_connections").select("can_write").eq("tenant_id", a).single())) as { can_write: boolean };
  assert.equal(can_write, false);
  m.z.recusa = null;
  await conexao({ can_write: true });
  await m.assentar();
  assert.deepEqual([m.tem(1), (await envio()).erro, await avisos()], [false, null, []]);
});

test("termos por aceitar na Meta: a instrução fica na tela, sem ser erro, e a lista segue sozinha depois", async () => {
  if (pular()) return;
  const m = mundo();
  await noGrupo(ate(110));
  await m.rodar();
  await ligar();
  m.z.recusa = { em: /^POST v1\/ads\/audiences$/, r: { status: 400, corpo: { error: "x", code: "custom_audience_terms_not_accepted" } } };
  await m.rodar();
  const olhar = async () => { const e = await envio(); return [e.situacao, e.erro]; };
  assert.deepEqual(await olhar(), [null, "meta termos"]);
  // Entre uma tentativa e outra a instrução não some.
  m.g.agora += HORA;
  await m.rodar();
  assert.deepEqual([await olhar(), await avisos()], [[null, "meta termos"], []]);
  m.z.recusa = null;
  await m.assentar();
  await m.assentar();
  assert.deepEqual([await olhar(), m.quantos()], [["pronta", null], 110]);
});

test("apagada direto na Meta: nasce outra uma vez, com aviso; apagada de novo, desliga", async () => {
  if (pular()) return;
  const m = mundo();
  await noAr(m, 110);
  m.z.listas[0].apagada = true;
  await m.outroDia();
  assert.deepEqual([m.z.listas.length, m.quantos(1), (await envio()).lista, await avisos()], [2, 110, "zer2", ["Um público foi apagado na Meta"]]);
  assert.notEqual(m.z.listas[0].nome, m.z.listas[1].nome);
  m.z.listas[1].apagada = true;
  await m.outroDia();
  await m.outroDia();
  const e = await envio();
  assert.deepEqual([m.z.listas.length, e.ligado, e.lista, e.situacao, e.erro, (await avisos()).length], [2, false, null, "erro", "meta apagada de novo", 2]);
  // Ligar de novo vale como na primeira vez.
  await ligar();
  await m.rodar();
  await m.assentar();
  assert.deepEqual([m.z.listas.length, m.quantos(2), (await envio()).situacao, (await envio()).erro], [3, 110, "pronta", null]);
});

test("conta trocada: a lista da antiga não recebe mais nada", async () => {
  if (pular()) return;
  const m = mundo();
  await noAr(m, 110);
  await conexao({ audience_account: "act_2" });
  const antes = m.z.pedidos.length;
  await m.outroDia();
  assert.deepEqual([m.quantos(0), m.quantos(1), m.z.listas[1].conta, (await envio()).conta], [110, 110, "act_2", "act_2"]);
  assert.ok(!m.z.pedidos.slice(antes).some((p) => p.path.includes("zer1")));
});

test("limite da Meta dentro do 400: para esta rodada, e continua na seguinte", async () => {
  if (pular()) return;
  const m = mundo();
  await noGrupo(ate(2500));
  await m.rodar();
  await ligar();
  m.z.recusa = { em: /^POST .*\/users$/, r: recusaDaMeta(80003, 2446079) };
  await m.rodar();
  assert.deepEqual([m.z.escritas(), (await envio()).erro], [["criar", "+2000"], "meta limite"]);
  m.z.recusa = null;
  await m.assentar();
  await m.assentar();
  assert.deepEqual([m.quantos(), (await envio()).erro, (await envio()).situacao], [2500, null, "pronta"]);
});

test("a Meta reconhece menos de 100: pequena, e continua assim até ela reconhecer mais; o piso vira porcentagem", async () => {
  if (pular()) return;
  const m = mundo();
  await noGrupo(ate(2000));
  await m.rodar();
  await ligar();
  await m.rodar();
  m.z.listas[0].reconhecidas = 60;
  await m.assentar();
  assert.deepEqual([(await envio()).situacao, (await envio()).casados], ["pequena", null]);
  await m.outroDia();
  assert.equal((await envio()).situacao, "pequena");
  // A Meta não disse nada hoje: continua pequena.
  m.z.recusa = { em: /^GET v1\/ads\/audiences\/zer1$/, r: { status: 400, corpo: { code: "invalid_field_value" } } };
  await m.outroDia();
  assert.equal((await envio()).situacao, "pequena");
  m.z.recusa = null;
  m.z.listas[0].reconhecidas = 1300;
  await m.outroDia();
  assert.deepEqual([(await envio()).situacao, (await envio()).casados], ["pronta", 65]);
  // Caiu abaixo do que ela conta: a porcentagem velha sai.
  m.z.listas[0].reconhecidas = 900;
  await m.outroDia();
  assert.equal((await envio()).casados, null);
});

test("quem conectou perdeu o acesso à conta: a lista não é dada por apagada, e a saída de quem foi esquecida continua na fila", async () => {
  if (pular()) return;
  const m = mundo();
  await noAr(m, 110);
  m.z.recusa = { em: /v1\/ads\/audiences\/zer1/, r: recusaDaMeta(100, 33) };
  await m.esquecer(await pessoa(1));
  await m.assentar();
  await m.outroDia();
  const e = await envio();
  assert.deepEqual([e.lista, e.erro, (await saidas()).map((s) => s.done_at), await avisos()], ["zer1", "meta sem_permissao", [null], []]);
  m.z.recusa = null;
  await m.assentar();
  assert.deepEqual([m.tem(1), m.quantos(), m.z.listas.length], [false, 109, 1]);
});

test("o prazo acaba entre dois lotes: para ali, e a rodada seguinte termina sem dobrar", async () => {
  if (pular()) return;
  const m = mundo();
  await noGrupo(ate(3500));
  await m.rodar();
  await ligar();
  await m.rodar({}, () => m.z.escritas().length >= 2);
  assert.deepEqual(m.z.escritas(), ["criar", "+2000"]);
  await m.assentar();
  assert.deepEqual([m.quantos(), m.z.listas.length], [3500, 1]);
  await m.assentar();
  assert.equal((await envio()).situacao, "pronta");
});

test("desconectou de propósito e desligou a lista: ninguém é chamado de volta", async () => {
  if (pular()) return;
  const m = mundo();
  await noAr(m, 110);
  await certo(db().from("meta_ads_connections").delete().eq("tenant_id", a));
  await m.outroDia();
  assert.equal((await avisos()).length, 1);
  await ligar(false);
  await m.outroDia();
  assert.deepEqual([(await avisos()).length, (await m.rodar()).aviso], [0, null]);
});

test("um lote passou e outro parou nos termos: a instrução fica quando o primeiro é conferido", async () => {
  if (pular()) return;
  const m = mundo();
  await noAr(m, 110);
  await certo(db().from("audience_syncs").update({ last_error: "meta termos", synced_at: new Date(m.g.agora).toISOString() }).eq("tenant_id", a));
  await certo(db().from("audience_members").update({ request_id: `meta/zer1/${randomUUID()}` }).eq("tenant_id", a));
  await m.rodar();
  assert.equal((await envio()).erro, "meta termos");
});

test("plano sem a lista de compradoras: ninguém mais entra na Meta, e quem tem de sair sai", async () => {
  if (pular()) return;
  const m = mundo();
  await noAr(m, 110);
  await certo(db().from("tenant_settings").upsert({ tenant_id: a, meta_ads_enabled: true, plan_features: [] }, { onConflict: "tenant_id" }));
  await m.esquecer(await pessoa(1));
  await noGrupo([...ate(110, 2), 300]);
  await m.outroDia({ liberada: DEPS_DOS_PUBLICOS.liberada });
  assert.deepEqual([m.tem(1), m.tem(300), m.quantos()], [false, false, 109]);
});

test("plano sem a lista de compradoras: ligar uma lista que ainda não existe na Meta não cria nada", async () => {
  if (pular()) return;
  const m = mundo();
  await noGrupo(ate(110));
  await m.rodar();
  await certo(db().from("tenant_settings").upsert({ tenant_id: a, meta_ads_enabled: true, plan_features: [] }, { onConflict: "tenant_id" }));
  await ligar();
  await m.assentar({ liberada: DEPS_DOS_PUBLICOS.liberada });
  assert.deepEqual(m.z.escritas(), []);
});
