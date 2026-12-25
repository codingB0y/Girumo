import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import type { ClienteBling } from "@/lib/bling/cliente";
import { depsDeProducao } from "@/lib/bling/deps";
import { contextoDaLoja, processarPedido } from "@/lib/bling/processar-pedido";
import type { CapiEvent } from "@/lib/campaigns/meta-capi";
import type { LeadDoChat } from "@/lib/chat/lead-meta";
import { novaChave } from "@/lib/jornada/codigo";
import { criarTarefaBling } from "@/lib/jornada/vendas/bling";
import { criarTarefaConversoes } from "@/lib/jornada/vendas/conversoes";
import type { Tarefa } from "@/lib/jornada/vendas/rodada";
import { cadastrar, DEPS as DEPS_DO_CADASTRO } from "@/lib/modelos/cadastro";
import { hashesDoCliente, sha256Hex } from "@/lib/meta/dados-do-cliente";
import { lerConexao } from "@/lib/stores/bling-conexoes";
import { salvarContato } from "@/lib/stores/bling-contatos";
import { listarPendentes } from "@/lib/stores/bling-pedidos";
import { salvarConversoes, ultimaEscolha } from "@/lib/stores/jornada-conversoes";
import { esquecerJornada, marcaDaLoja } from "@/lib/stores/jornada-sites";
import { abrirFonte, avancarFonte, lojasComJornada } from "@/lib/stores/jornada-fontes";
import { gravarVenda } from "@/lib/stores/jornada-vendas";
import { esquecer, gravarPacote, identificar } from "@/lib/stores/jornada-visitas";
import { telefoneEmOptout } from "@/lib/stores/optouts";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { conversaoDoChat, leadDoChat } from "./chat";
import type { Conversoes } from "./config";
import { DEPS_DO_ENVIO } from "./enviar";
import type { EventoDoGoogle } from "./google";
import { caminhoDaLoja, podeMandar } from "./troca";

/**
 * A troca dos emissores contra o banco de verdade (o local do PR): os motores são os de produção, e só a Meta e o Google são de
 * mentira. O que se prova é o que chegaria a eles.
 */

const LIGADO = Boolean(process.env.E2E_TENANT_ID);
const EM_PRODUCAO = (process.env.SUPABASE_URL ?? "").includes("nidoatbxaylrkcgbszns");
const pula = !LIGADO || EM_PRODUCAO;
const RUN = randomUUID().slice(0, 8);
const HORA = 3_600_000;
/** Uma hora só para todo cadastro: os dois caminhos comparam o corpo inteiro. Com ,7 s, arredondar para cima também reprova. */
const CADASTRO_EM = new Date(Math.floor(Date.now() / 1000) * 1000 - 300);
const PIXEL = "123456789";
const FBC = "fb.1.1700000000000.clique";
const FBP = "fb.1.1700000000000.123";
const NAVEGADOR = { ip: "203.0.113.9", userAgent: "Navegador" };
const FILA: Conversoes = { yampi_ja_avisa: { meta: false, google: false }, meta_campaign_id: null, google: null };

const db = () => getSupabaseAdmin();
async function certo<T>(p: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return data;
}

// --- A Meta e o Google de mentira ---------------------------------------------------------------

type Recebido = CapiEvent & { teste?: string };
let naMeta: Recebido[] = [];
let noGoogle: EventoDoGoogle[] = [];
let metaForaDoAr = false;
const fetchDeVerdade = globalThis.fetch;
const deAntes = { credencial: DEPS_DO_ENVIO.credencial, google: DEPS_DO_ENVIO.google };

const lojas: string[] = [];
type Loja = { id: string; campanha: string; chat: string };

/** Uma loja descartável, com campanha, chat e Bling. Cada caso usa a sua: a liberação da Jornada fica 5 min na memória. */
async function novaLoja(o: { jornada?: boolean; conversoes?: Conversoes | null; aviso?: boolean; bling?: boolean } = {}): Promise<Loja> {
  const id = randomUUID();
  const curto = id.slice(0, 8);
  await certo(db().from("organizations").insert({ id, tenant_id: id, name: "Loja Exemplo", slug: `troca-${RUN}-${curto}` }));
  lojas.push(id);
  await certo(db().from("tenant_settings").upsert({ tenant_id: id, journey_enabled: o.jornada ?? true }, { onConflict: "tenant_id" }));
  await certo(db().from("journey_sites").insert({
    tenant_id: id, site_key: `gs_${sha256Hex(id).slice(0, 16)}`, conversions: o.conversoes ?? null,
    consent: { modo: o.aviso ? "aviso" : "sem_aviso", versao: 1, texto: null, link: null, sem_visita: true, declarado_em: null, declarado_por: null },
  }));
  const [campanha] = (await certo(db().from("campaign_groups").insert({
    tenant_id: id, name: "Campanha", slug: `troca-${RUN}-${curto}`, metadata: { settings: { integracoes: { meta: { pixel_id: PIXEL, capi_token: "t".repeat(60), evento: "Lead", test_code: "" } } } },
  }).select("id"))) as unknown as { id: string }[];
  const [chat] = (await certo(db().from("chat_flows").insert({ tenant_id: id, name: "Chat", public_id: `gw_${sha256Hex(id).slice(0, 16)}`, draft: {}, campaign_id: campanha.id }).select("id"))) as unknown as { id: string }[];
  if (o.bling ?? true) await conectarBling(id);
  return { id, campanha: campanha.id, chat: chat.id };
}
const conectarBling = (id: string) => certo(db().from("bling_connections").insert({
  tenant_id: id, status: "ativa", situations: [{ id: 6, nome: "Em aberto", base: 6 }, { id: 9, nome: "Atendido", base: 9 }, { id: 12, nome: "Cancelado", base: 12 }],
  sale_situation_ids: [9], high_value: 500,
}));

// --- O que acontece numa loja -------------------------------------------------------------------

let serie = 0;
const telefoneNovo = () => `+55119${String(12_000_000 + ++serie * 7)}`;
const chaveDe = (t: string) => t.slice(3, 5) + t.slice(-8);
const hoje = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

/** O pedido como a sincronização do Bling o deixa: na fila dela, com retrato, e o contato já guardado. */
async function chegaDoBling(loja: string, id: number, p: { telefone: string; situacao?: number; total?: number }) {
  await salvarContato(loja, {
    blingContactId: id, name: "Cliente Exemplo", personType: "F", phone: p.telefone,
    metaHashes: hashesDoCliente({
      nome: "Cliente Exemplo", pessoaFisica: true, emails: [`c${id}@loja-exemplo.com.br`], telefones: [p.telefone], nascimento: "1990-01-02", sexo: "F", cidade: "São Paulo", uf: "SP", cep: "01000-000", pais: null,
    }, chaveDe(p.telefone), new Date()),
  });
  const { error } = await db().rpc("bling_enqueue", {
    p_tenant: loja, p_origin: "varredura", p_items: [{ id, numero: String(id), data: hoje(), total: p.total ?? 100 + id / 100, contatoId: id, situacaoId: p.situacao ?? 9, lojaId: null }],
  });
  if (error) throw new Error(error.message);
}
const semCliente = new Proxy({}, { get: () => { throw new Error("chamou o Bling"); } }) as ClienteBling;
async function sincronizar(loja: string): Promise<void> {
  const conexao = await lerConexao(loja);
  assert.ok(conexao);
  const ctx = contextoDaLoja(loja, conexao, semCliente, depsDeProducao());
  for (const linha of await listarPendentes(loja, new Date(Date.now() + 60_000), 50)) await processarPedido(ctx, linha);
}

const estados = new Map<string, { cursor: string | null; estado: Record<string, unknown> }>();
async function rodar(loja: string, t: Tarefa): Promise<void> {
  const chave = `${loja} ${t.fonte}`;
  const { cursor, estado } = estados.get(chave) ?? { cursor: null, estado: {} };
  await t.rodar({
    // Os 2 min de assentar do Bling já passaram.
    tenantId: loja, agora: new Date(Date.now() + 3 * 60_000), cursor, estado, acabou: () => false,
    avancar: async (c, novo = estado) => void estados.set(chave, { cursor: c, estado: novo }),
  });
}
/** Uma rodada do cron. `vencer`: o relógio andou, e tudo o que esperava está na vez. */
async function rodada(loja: string, vencer = true): Promise<void> {
  await rodar(loja, criarTarefaBling());
  if (vencer) await certo(db().from("conversion_outbox").update({ next_at: new Date(Date.now() - 1000).toISOString() }).eq("tenant_id", loja).not("next_at", "is", null).is("claim", null));
  await rodar(loja, criarTarefaConversoes());
}

async function terminaOChat(loja: Loja, telefone: string, m: { email?: string; gclid?: string } = {}) {
  const eventId = randomUUID();
  const [sessao] = (await certo(db().from("chat_sessions").insert({
    tenant_id: loja.id, flow_id: loja.chat, flow_version: 1, status: "aberta", event_id: eventId, page_url: "https://loja-exemplo.com.br/kit", fbc: FBC, fbp: FBP, gclid: m.gclid ?? null,
  }).select("id"))) as unknown as { id: string }[];
  const [{ capture_id }] = (await certo(db().rpc("chat_concluir", {
    p_tenant: loja.id, p_sessao: sessao.id, p_whatsapp: telefone, p_email_hash: m.email ? sha256Hex(m.email) : null, p_campos: {}, p_respostas: {}, p_preenchidos: [], p_fim: "fim",
    p_etiqueta: "Quente", p_codigo: null, p_tracked_link: null,
  }))) as unknown as { capture_id: string }[];
  const lead: LeadDoChat = {
    tenantId: loja.id, sessaoId: sessao.id, campaignId: loja.campanha, eventId, quando: CADASTRO_EM, whatsapp: telefone, email: m.email ?? null, fbc: FBC, fbp: FBP,
    pagina: "https://loja-exemplo.com.br/kit", ...NAVEGADOR, etiqueta: "Quente",
  };
  const cadastro = { cadastroId: capture_id, whatsapp: telefone, identificada: Promise.resolve(true), soMedir: false, podeNaVersao: null };
  return {
    sessao: sessao.id, eventId, cadastroId: capture_id,
    meta: () => leadDoChat(lead, cadastro),
    google: () => conversaoDoChat({ tenantId: loja.id, sessaoId: sessao.id, eventId, quando: CADASTRO_EM, conta: "1234567890", conversao: "33", gclid: m.gclid ?? null }, cadastro),
  };
}

async function visitar(loja: string, telefone: string, consent: "pode" | "so_medir" | "sem_resposta", versao = 1): Promise<{ pessoa: string; navegador: string }> {
  const chave = () => novaChave((n) => crypto.getRandomValues(new Uint8Array(n)));
  const [visitante, visita] = [chave(), chave()];
  await gravarPacote(loja, {
    visitor_key: visitante, visit_key: visita, at: new Date(Date.now() - HORA).toISOString(), device: "celular", consent, consent_version: consent === "sem_resposta" ? null : versao,
    origin: "etiqueta", surface: "site", city: null, region: null, pages: [], entry: null, events: [],
  });
  const pessoa = await identificar(loja, { visitante, visita, chaves: [{ tipo: "telefone", valor: chaveDe(telefone) }], via: "formulario", leadId: null, quando: new Date() });
  assert.ok(pessoa);
  return { pessoa, navegador: visitante };
}

/** A leitura do detalhe (V2c) chegou: o pedido do Bling agora tem o número da loja, ou se sabe que não tem. */
const leOsDetalhes = (loja: string) => certo(db().from("journey_sales").update({ detail_pending: false }).eq("tenant_id", loja));

type Crua = { event: string; platform: string; event_key: string; status: string; reason: string | null; sent_at: string | null };
const filaDe = (loja: string) => certo(db().from("conversion_outbox").select("event, platform, event_key, status, reason, sent_at").eq("tenant_id", loja).order("event_key").order("platform")) as unknown as Promise<Crua[]>;
const situacao = async (loja: string, id: number) =>
  (await certo(db().from("bling_orders").select("ic_status, purchase_status, purchase_sent_at").eq("tenant_id", loja).eq("bling_order_id", id).single())) as unknown as { ic_status: string | null; purchase_status: string | null; purchase_sent_at: string | null };
const ids = () => naMeta.map((e) => e.event_id).sort();
const zerar = () => { naMeta = []; noGoogle = []; metaForaDoAr = false; };

before(() => {
  if (pula) return;
  globalThis.fetch = (async (entrada: string | URL | Request, init?: RequestInit) => {
    const url = entrada instanceof Request ? entrada.url : String(entrada);
    if (!url.startsWith("https://graph.facebook.com/")) return fetchDeVerdade(entrada, init);
    if (metaForaDoAr) throw new Error("fora do ar");
    const { data, test_event_code } = JSON.parse(String(init?.body)) as { data: CapiEvent[]; test_event_code?: string };
    await new Promise((ok) => setTimeout(ok, 20));
    naMeta.push(...data.map((e) => ({ ...e, ...(test_event_code ? { teste: test_event_code } : {}) })));
    return Response.json({ events_received: data.length });
  }) as typeof fetch;
  DEPS_DO_ENVIO.credencial = async () => ({ tipo: "loja", token: "tk", loginConta: null, selo: "selo" });
  DEPS_DO_ENVIO.google = async (corpo) => {
    noGoogle.push(...(corpo as { events: EventoDoGoogle[] }).events);
    return { ok: true, requestId: null };
  };
});
after(async () => {
  globalThis.fetch = fetchDeVerdade;
  Object.assign(DEPS_DO_ENVIO, deAntes);
  for (const id of lojas) await db().from("organizations").delete().eq("id", id);
});

// --- As provas ----------------------------------------------------------------------------------

test("Jornada ligada e sem conversions (a loja no ar hoje): o mesmo que com a Jornada desligada, e a fila nem é tocada", { skip: pula }, async () => {
  const telefone = telefoneNovo();
  const corpos: Recebido[][] = [];
  for (const jornada of [false, true]) {
    zerar();
    const loja = await novaLoja({ jornada });
    const c = await terminaOChat(loja, telefone, { email: "cliente@loja-exemplo.com.br" });
    assert.equal(await c.meta(), "enviado");
    await chegaDoBling(loja.id, 71, { telefone, situacao: 6 });
    await sincronizar(loja.id);
    await chegaDoBling(loja.id, 71, { telefone, situacao: 9 });
    await sincronizar(loja.id);
    if (jornada) for (let i = 0; i < 3; i++) await rodada(loja.id);
    assert.deepEqual(naMeta.map((e) => e.event_name), ["Lead", "InitiateCheckout", "Purchase"]);
    assert.deepEqual(await filaDe(loja.id), []);
    const s = await situacao(loja.id, 71);
    assert.deepEqual([s.ic_status, s.purchase_status], ["enviado", "enviado"]);
    corpos.push(naMeta.map((e) => ({ ...e, event_id: e.event_id.startsWith("bling") ? e.event_id : "conversa", event_time: 0 })));
  }
  assert.deepEqual(corpos[1], corpos[0]);
});

test("na fila: o corpo do chat, do pedido e da venda é o do emissor antigo, campo a campo, e a loja vê o mesmo status", { skip: pula }, async () => {
  const telefone = telefoneNovo();
  const mandar = async (conversoes: Conversoes | null) => {
    zerar();
    const loja = await novaLoja({ conversoes });
    const c = await terminaOChat(loja, telefone, { email: "cliente@loja-exemplo.com.br", gclid: "Cj0daVisita" });
    assert.equal(await c.meta(), conversoes ? "na_fila" : "enviado");
    if (conversoes) assert.equal(await c.google(), "na_fila");
    await chegaDoBling(loja.id, 72, { telefone, total: 612.35 });
    await sincronizar(loja.id);
    if (conversoes) {
      // Aguardando até a rodada.
      assert.deepEqual((await situacao(loja.id, 72)).purchase_status, null);
      await rodada(loja.id);
    }
    const s = await situacao(loja.id, 72);
    assert.deepEqual([s.ic_status, s.purchase_status, s.purchase_sent_at !== null], ["enviado", "enviado", true]);
    const carimbos = (await certo(db().from("chat_sessions").select("lead_capi_at, gads_sent_at").eq("id", c.sessao).single())) as unknown as { lead_capi_at: string | null; gads_sent_at: string | null };
    assert.ok(carimbos.lead_capi_at);
    assert.equal(carimbos.gads_sent_at !== null, conversoes !== null);
    return naMeta.filter((e) => e.event_name !== "ContatoBom").map((e) => ({ ...e, event_id: e.event_id.startsWith("bling") ? e.event_id : "conversa", event_time: e.event_name === "Lead" ? e.event_time : 0 }))
      .sort((x, y) => x.event_name.localeCompare(y.event_name));
  };
  const antigo = await mandar(null);
  const pelaFila = await mandar(FILA);
  assert.deepEqual(pelaFila.map((e) => e.event_name), ["InitiateCheckout", "Lead", "Purchase"]);
  assert.deepEqual(pelaFila, antigo);
  assert.deepEqual(noGoogle.map((e) => [e.eventSource, e.adIdentifiers, e.userData, e.consent]), [["WEB", { gclid: "Cj0daVisita" }, undefined, undefined]]);
});

test("ligada e desligada três vezes no mesmo dia: cada evento sai uma vez, e nenhum se perde", { skip: pula }, async () => {
  zerar();
  const loja = await novaLoja();
  const telefones = Array.from({ length: 12 }, telefoneNovo);
  const esperados: string[] = [];
  let n = 0;
  const chega = async () => {
    const id = 200 + n;
    const telefone = telefones[n++];
    await chegaDoBling(loja.id, id, { telefone });
    const c = await terminaOChat(loja, telefone);
    esperados.push(`bling-${id}`, `bling-ic-${id}`, c.eventId);
    return c;
  };
  for (let volta = 0; volta < 3; volta++) {
    const antigo = await chega();
    await sincronizar(loja.id);
    await antigo.meta();
    // Chegou antes de ligar, processado depois.
    const noMeio = await chega();
    await salvarConversoes(loja.id, FILA);
    await noMeio.meta();
    await sincronizar(loja.id);
    if (volta !== 1) await rodada(loja.id);
    // Pela fila, e a loja desliga antes da rodada.
    const depois = await chega();
    await sincronizar(loja.id);
    metaForaDoAr = true;
    await depois.meta();
    metaForaDoAr = false;
    const ultima = await chega();
    await salvarConversoes(loja.id, null);
    await sincronizar(loja.id);
    await ultima.meta();
    // O Bling avisa de novo de tudo: nada volta a sair.
    await certo(db().from("bling_orders").update({ pending: true, next_try_at: new Date().toISOString() }).eq("tenant_id", loja.id));
    await sincronizar(loja.id);
    if (volta !== 0) await rodada(loja.id);
  }
  await rodada(loja.id);
  await rodada(loja.id);
  assert.deepEqual(ids().filter((id) => !id.startsWith("bom-")), esperados.sort());
  for (let i = 0; i < n; i++) assert.equal((await situacao(loja.id, 200 + i)).purchase_status, "enviado");
  // Ligada mais uma vez: o que já saiu pelos dois caminhos está na fila como enviado, e nada se repete.
  await salvarConversoes(loja.id, FILA);
  naMeta = [];
  await rodada(loja.id);
  assert.deepEqual(ids().filter((id) => id.startsWith("bling")), []);
  const vendas = (await filaDe(loja.id)).filter((l) => l.event === "venda");
  assert.deepEqual([vendas.length, new Set(vendas.map((l) => l.status))], [n, new Set(["enviado"])]);
});

test("duas máquinas ao mesmo tempo, no Bling e no cron: uma vez cada", { skip: pula }, async () => {
  zerar();
  const loja = await novaLoja({ conversoes: FILA });
  for (let i = 0; i < 10; i++) await chegaDoBling(loja.id, 300 + i, { telefone: telefoneNovo() });
  await Promise.all([sincronizar(loja.id), sincronizar(loja.id)]);
  await rodar(loja.id, criarTarefaBling());
  await Promise.all([rodada(loja.id, false), rodada(loja.id, false), rodada(loja.id, false)]);
  await rodada(loja.id);
  assert.equal(naMeta.length, 20);
  assert.equal(new Set(ids()).size, 20);
});

test("a loja conecta o Bling com a fila ligada: a compra que já saiu pela Yampi não sai de novo", { skip: pula }, async () => {
  zerar();
  const loja = await novaLoja({ conversoes: FILA, bling: false });
  const ontem = new Date(Date.now() - 24 * HORA).toISOString();
  estados.set(`${loja.id} conversoes`, { cursor: null, estado: { desde: { meta: ontem } } });
  const daYampi = (id: string, telefone: string, valor: number) =>
    gravarVenda(loja.id, { fonte: { yampiOrderId: id, numero: `N${id}`, em: new Date() }, situacao: "paga", em: new Date(), valor, telefone });
  const [t1, t2, t3] = [telefoneNovo(), telefoneNovo(), telefoneNovo()];
  await daYampi("1", t1, 101);
  await rodar(loja.id, criarTarefaConversoes());
  assert.deepEqual(ids(), ["yampi-N1"]);
  await conectarBling(loja.id);
  // O mesmo pedido no Bling; um que chega primeiro pelo Bling e depois pela Yampi; e um só do Bling.
  await chegaDoBling(loja.id, 401, { telefone: t1, total: 101 });
  await chegaDoBling(loja.id, 402, { telefone: t2, total: 102 });
  await chegaDoBling(loja.id, 403, { telefone: t3, total: 103 });
  await sincronizar(loja.id);
  await rodada(loja.id);
  // C2c: na loja com Yampi, a do Bling espera o número da loja. O par da 402 chega antes, pela Yampi.
  assert.deepEqual(naMeta.filter((e) => e.event_name === "Purchase").map((e) => e.event_id), ["yampi-N1"]);
  await daYampi("2", t2, 102);
  await leOsDetalhes(loja.id);
  await rodada(loja.id);
  await rodada(loja.id);
  const compras = naMeta.filter((e) => e.event_name === "Purchase").map((e) => e.event_id).sort();
  assert.deepEqual(compras, ["bling-402", "bling-403", "yampi-N1"]);
  // E o cartão do Bling mostra a primeira como enviada: desligar agora não a manda pelo caminho antigo.
  assert.equal((await situacao(loja.id, 401)).purchase_status, "enviado");
  await salvarConversoes(loja.id, null);
  await certo(db().from("bling_orders").update({ pending: true, next_try_at: new Date().toISOString() }).eq("tenant_id", loja.id));
  await sincronizar(loja.id);
  assert.equal(naMeta.filter((e) => e.event_name === "Purchase").length, 3);
});

test("desligou a fila e só depois conectou o Bling: a compra que saiu pela Yampi não sai de novo pelo caminho antigo", { skip: pula }, async () => {
  zerar();
  const loja = await novaLoja({ conversoes: FILA, bling: false });
  estados.set(`${loja.id} conversoes`, { cursor: null, estado: { desde: { meta: new Date(Date.now() - 24 * HORA).toISOString() } } });
  const [t1, t2] = [telefoneNovo(), telefoneNovo()];
  await gravarVenda(loja.id, { fonte: { yampiOrderId: "1", numero: "N1", em: new Date() }, situacao: "paga", em: new Date(), valor: 101, telefone: t1 });
  await rodar(loja.id, criarTarefaConversoes());
  await salvarConversoes(loja.id, null);
  await rodar(loja.id, criarTarefaConversoes());
  await conectarBling(loja.id);
  await chegaDoBling(loja.id, 451, { telefone: t1, total: 101 });
  await chegaDoBling(loja.id, 452, { telefone: t2, total: 102 });
  await sincronizar(loja.id);
  await rodada(loja.id);
  await leOsDetalhes(loja.id);
  await rodada(loja.id);
  assert.deepEqual(ids(), ["bling-452", "bling-ic-451", "bling-ic-452", "yampi-N1"]);
  assert.deepEqual([(await situacao(loja.id, 451)).purchase_status, (await situacao(loja.id, 452)).purchase_status], ["enviado", "enviado"]);
});

test("a venda que a Jornada ainda vê aberta espera, e sai mesmo se a loja desligar no meio", { skip: pula }, async () => {
  zerar();
  const loja = await novaLoja({ conversoes: FILA });
  const telefone = telefoneNovo();
  await chegaDoBling(loja.id, 461, { telefone, situacao: 6 });
  await sincronizar(loja.id);
  await rodada(loja.id);
  await chegaDoBling(loja.id, 461, { telefone, situacao: 9 });
  await sincronizar(loja.id);
  // A rodada antes de a tarefa do Bling ver a mudança.
  await rodar(loja.id, criarTarefaConversoes());
  assert.deepEqual(ids(), ["bling-ic-461"]);
  await salvarConversoes(loja.id, null);
  await rodada(loja.id);
  assert.deepEqual(ids(), ["bling-461", "bling-ic-461"]);
  assert.equal((await situacao(loja.id, 461)).purchase_status, "enviado");
});

test("pedido cancelado antes de sair, e reaberto: o InitiateCheckout volta", { skip: pula }, async () => {
  zerar();
  const loja = await novaLoja({ conversoes: FILA });
  const telefone = telefoneNovo();
  await chegaDoBling(loja.id, 471, { telefone, situacao: 6 });
  await sincronizar(loja.id);
  await rodar(loja.id, criarTarefaBling());
  await chegaDoBling(loja.id, 471, { telefone, situacao: 12 });
  await sincronizar(loja.id);
  await rodada(loja.id);
  assert.deepEqual(ids(), []);
  await chegaDoBling(loja.id, 471, { telefone, situacao: 9 });
  await sincronizar(loja.id);
  await rodada(loja.id);
  assert.deepEqual(ids(), ["bling-471", "bling-ic-471"]);
});

test("a Yampi já avisa a Meta: a venda com par não sai, a que é só do Bling sai", { skip: pula }, async () => {
  zerar();
  const loja = await novaLoja({ conversoes: { ...FILA, yampi_ja_avisa: { meta: true, google: false } } });
  const [t1, t2] = [telefoneNovo(), telefoneNovo()];
  await gravarVenda(loja.id, { fonte: { yampiOrderId: "9", numero: "N9", em: new Date() }, situacao: "paga", em: new Date(), valor: 111, telefone: t1 });
  await chegaDoBling(loja.id, 411, { telefone: t1, total: 111 });
  await chegaDoBling(loja.id, 412, { telefone: t2, total: 112 });
  await sincronizar(loja.id);
  await rodada(loja.id);
  // O número da loja ainda não foi lido: pode aparecer o par.
  assert.deepEqual(naMeta.filter((e) => e.event_name === "Purchase"), []);
  await certo(db().from("journey_sales").update({ detail_pending: false }).eq("tenant_id", loja.id));
  await rodada(loja.id);
  assert.deepEqual(naMeta.filter((e) => e.event_name === "Purchase").map((e) => e.event_id), ["bling-412"]);
  assert.equal((await situacao(loja.id, 411)).purchase_status, "desligado");
});

test("a Meta fora do ar: nada se perde, e sai uma vez quando ela volta", { skip: pula }, async () => {
  zerar();
  const loja = await novaLoja({ conversoes: FILA });
  const telefone = telefoneNovo();
  metaForaDoAr = true;
  const c = await terminaOChat(loja, telefone);
  await c.meta();
  await chegaDoBling(loja.id, 421, { telefone });
  await sincronizar(loja.id);
  await rodada(loja.id);
  assert.deepEqual([(await situacao(loja.id, 421)).purchase_status, naMeta.length], ["erro", 0]);
  metaForaDoAr = false;
  await rodada(loja.id);
  await rodada(loja.id);
  assert.deepEqual(ids().filter((id) => !id.startsWith("bom-")), ["bling-421", "bling-ic-421", c.eventId].sort());
  assert.equal((await situacao(loja.id, 421)).purchase_status, "enviado");
});

test("página pronta: pela fila sai o mesmo Lead, com o mesmo id do pixel da tela, mais o telefone em hash", { skip: pula }, async () => {
  const telefone = telefoneNovo();
  const mandar = async (conversoes: Conversoes | null, aviso = false, cookie = `_fbp=${FBP}`) => {
    zerar();
    const loja = await novaLoja({ conversoes, aviso });
    // Outra campanha com o mesmo pixel, de id menor e outro evento: o Lead é da campanha da página.
    await certo(db().from("campaign_groups").insert({
      id: `00000000-0000-4000-8000-${loja.id.slice(-12)}`, tenant_id: loja.id, name: "Outra", slug: `outra-${loja.id.slice(0, 8)}`,
      metadata: { settings: { integracoes: { meta: { pixel_id: PIXEL, capi_token: "u".repeat(60), evento: "Contact" } } } },
    }));
    const slug = `grupo-${loja.id.slice(0, 8)}`;
    await certo(db().from("tracked_links").insert({ tenant_id: loja.id, campaign_group_id: loja.campanha, slug, target_url: "https://chat.whatsapp.com/CONVITE", metadata: {} }));
    const depois: (() => Promise<unknown>)[] = [];
    const eventId = `pagina-${loja.id}`;
    const r = await cadastrar({
      tenantId: loja.id, campanha: { id: loja.campanha, grupoSlug: slug }, naPagina: null, pagina: new URL("https://www.girumo.com.br/s/loja-exemplo/vip?utm_campaign=promo&fbclid=clique"),
      referrer: null, whatsapp: telefone, eventId, cookie, gpc: false, ...NAVEGADOR, host: "www.girumo.com.br",
    }, { ...DEPS_DO_CADASTRO, depois: (t) => void depois.push(t) });
    assert.equal(naMeta.length, 0, "nada sai antes da resposta");
    await Promise.all(depois.map((t) => t()));
    return { r, eventId, loja, evento: naMeta.find((e) => e.event_name === "Lead") };
  };
  const [antigo, fila] = [await mandar(null), await mandar(FILA)];
  assert.ok(antigo.evento && fila.evento);
  assert.deepEqual([fila.r?.pixel, fila.r?.eventId, fila.evento.event_id], [PIXEL, fila.eventId, fila.eventId]);
  const { ph, ...resto } = fila.evento.user_data;
  assert.ok(ph?.includes(sha256Hex(telefone.slice(1))));
  const semHora = (e: Recebido, user_data: CapiEvent["user_data"]) => ({ ...e, event_id: "", event_time: 0, user_data: { ...user_data, fbc: user_data.fbc?.replace(/^fb\.1\.\d+\./, "") } });
  assert.deepEqual(semHora(fila.evento, resto), semHora(antigo.evento, antigo.evento.user_data));
  // Recusou neste navegador, com um "pode" antigo noutro, e a Jornada não conseguiu gravar: a recusa vale.
  const comPode = await novaLoja({ conversoes: FILA, aviso: true });
  await visitar(comPode.id, telefone, "pode");
  zerar();
  const slug = `recusa-${comPode.id.slice(0, 8)}`;
  await certo(db().from("tracked_links").insert({ tenant_id: comPode.id, campaign_group_id: comPode.campanha, slug, target_url: "https://chat.whatsapp.com/CONVITE", metadata: {} }));
  const tarefas: (() => Promise<unknown>)[] = [];
  await cadastrar({
    tenantId: comPode.id, campanha: { id: comPode.campanha, grupoSlug: slug }, naPagina: null, pagina: new URL("https://www.girumo.com.br/s/loja-exemplo/vip"),
    referrer: null, whatsapp: telefone, eventId: `recusa-${comPode.id}`, cookie: null, gpc: true, ...NAVEGADOR, host: "www.girumo.com.br",
  }, { ...DEPS_DO_CADASTRO, identificar: async () => { throw new Error("fora"); }, depois: (t) => void tarefas.push(t) });
  await Promise.all(tarefas.map((t) => t()));
  assert.deepEqual([naMeta, await filaDe(comPode.id)], [[], []]);
  // Com aviso e sem resposta, nada sai por nenhum dos dois; pela fila, espera o "pode".
  for (const conversoes of [null, FILA]) {
    const { loja, evento, r } = await mandar(conversoes, true);
    assert.deepEqual([evento, r?.pixel], [undefined, null]);
    assert.deepEqual((await filaDe(loja.id)).filter((l) => l.event === "contato").map((l) => [l.status, l.reason]), conversoes ? [["pulado", "sem_permissao"]] : []);
  }
});

/** Um cadastro na página pronta, como o navegador o manda. Devolve o que a tela recebe, com as tarefas de depois já feitas. */
async function cadastraNaPagina(loja: Loja, telefone: string, cookie: string | null, gpc = false) {
  const slug = `vip-${randomUUID().slice(0, 8)}`;
  await certo(db().from("tracked_links").insert({ tenant_id: loja.id, campaign_group_id: loja.campanha, slug, target_url: "https://chat.whatsapp.com/CONVITE", metadata: {} }));
  const depois: (() => Promise<unknown>)[] = [];
  const r = await cadastrar({
    tenantId: loja.id, campanha: { id: loja.campanha, grupoSlug: slug }, naPagina: null, pagina: new URL("https://www.girumo.com.br/s/loja-exemplo/vip"),
    referrer: null, whatsapp: telefone, eventId: `pagina-${randomUUID()}`, cookie, gpc, ...NAVEGADOR, host: "www.girumo.com.br",
  }, { ...DEPS_DO_CADASTRO, depois: (t) => void depois.push(t) });
  await Promise.all(depois.map((t) => t()));
  return r;
}

test("aviso ligado e o pacote da etiqueta que nunca chega: o 'pode' do cookie basta na página, pelos dois caminhos", { skip: pula }, async () => {
  const chave = () => novaChave((n) => crypto.getRandomValues(new Uint8Array(n)));
  const agora = Math.floor(Date.now() / 1000).toString(36);
  for (const conversoes of [null, FILA]) {
    const loja = await novaLoja({ conversoes, aviso: true });
    const marca = marcaDaLoja(loja.id);
    const cookies = (resposta: string, visita = true) => `_gj_${marca}=${chave()}${visita ? `; _gjv_${marca}=${chave()}.x` : ""}; _gjc_${marca}=${resposta}`;
    const casos: [string, string, boolean, boolean][] = [
      ["pode", cookies(`1.1.${agora}`), false, true],
      ["pode sem hora", cookies("1.1"), false, true],
      ["pode, visita vencida", cookies(`1.1.${agora}`, false), false, true],
      ["pode a um texto antigo", cookies(`1.0.${agora}`), false, false],
      ["só medir", cookies(`2.1.${agora}`), false, false],
      ["GPC", cookies(`1.1.${agora}`), true, false],
    ];
    for (const [nome, cookie, gpc, sai] of casos) {
      zerar();
      const r = await cadastraNaPagina(loja, telefoneNovo(), cookie, gpc);
      assert.deepEqual([r?.pixel ?? null, naMeta.filter((e) => e.event_name === "Lead").length], sai ? [PIXEL, 1] : [null, 0], `${conversoes ? "fila" : "direto"}: ${nome}`);
    }
    // O "pode" deste navegador não desfaz a recusa de outro aparelho.
    zerar();
    const dois = telefoneNovo();
    await visitar(loja.id, dois, "so_medir");
    await cadastraNaPagina(loja, dois, cookies(`1.1.${agora}`));
    assert.deepEqual(naMeta, []);
  }
});

test("chat, aviso ligado: a linha que nasce antes do 'pode' espera por ele, e não vira recusa final", { skip: pula }, async () => {
  zerar();
  const loja = await novaLoja({ conversoes: FILA, aviso: true });
  const telefone = telefoneNovo();
  const { navegador } = await visitar(loja.id, telefone, "sem_resposta");
  const c = await terminaOChat(loja, telefone);
  assert.equal(await c.meta(), "na_fila");
  assert.equal(naMeta.length, 0);
  const [linha] = (await certo(db().from("conversion_outbox").select("status, reason, next_at").eq("tenant_id", loja.id).eq("event", "contato"))) as unknown as { status: string; reason: string; next_at: string | null }[];
  assert.deepEqual([linha.status, linha.reason, linha.next_at !== null], ["pulado", "sem_permissao", true]);
  await certo(db().from("journey_visitors").update({ consent: "pode", consent_version: 1, consent_at: new Date().toISOString() }).eq("tenant_id", loja.id).eq("visitor_key", navegador));
  await rodada(loja.id);
  await rodada(loja.id);
  assert.deepEqual(naMeta.filter((e) => e.event_name === "Lead").map((e) => e.event_id), [c.eventId]);
});

test("quem saiu da lista, com a Jornada desligada ou só medindo: nem chat, nem página, nem link; quem não saiu, como antes", { skip: pula }, async () => {
  for (const jornada of [false, true]) {
    const loja = await novaLoja({ jornada });
    for (const saiu of [true, false]) {
      zerar();
      const telefone = telefoneNovo();
      // Escrito como a loja o digitou, sem o 55.
      if (saiu) await certo(db().from("optouts").insert({ tenant_id: loja.id, phone: telefone.slice(3) }));
      assert.deepEqual([await telefoneEmOptout(loja.id, telefone), await telefoneEmOptout(randomUUID(), telefone)], [saiu, false]);
      const c = await terminaOChat(loja, telefone);
      assert.equal(await c.meta(), saiu ? "sem_permissao" : "enviado");
      const r = await cadastraNaPagina(loja, telefone, null);
      assert.equal(r?.pixel, saiu ? null : PIXEL);
      assert.equal(naMeta.length, saiu ? 0 : 2);
      const link = { evento: "contato" as const, plataforma: "meta" as const, em: new Date(), navegador: null, cadastroId: c.cadastroId };
      for (let i = 0; i < 25; i++) assert.equal(await podeMandar(loja.id, await caminhoDaLoja(loja.id), link), !saiu, `clique ${i + 1}`);
    }
  }
});

test("desligou a Jornada com o aviso ligado, e depois encerrou: a recusa dada vale, a loja encerrada não manda nada, e reativada volta", { skip: pula }, async () => {
  const loja = await novaLoja({ aviso: true });
  let pedido = 650;
  const [semResposta, soMedir, esquecida] = [telefoneNovo(), telefoneNovo(), telefoneNovo()];
  await visitar(loja.id, semResposta, "sem_resposta");
  const { navegador } = await visitar(loja.id, soMedir, "so_medir");
  // O pedido de quem foi esquecida entrou antes, e só vira venda depois.
  await visitar(loja.id, esquecida, "pode");
  await chegaDoBling(loja.id, 649, { telefone: esquecida, situacao: 6 });
  await sincronizar(loja.id);
  await rodar(loja.id, criarTarefaBling());
  const [{ person_id }] = (await certo(db().from("journey_keys").select("person_id").eq("tenant_id", loja.id).eq("value", chaveDe(esquecida)))) as unknown as { person_id: string }[];
  await esquecer(loja.id, person_id);
  await certo(db().from("tenant_settings").update({ journey_enabled: false }).eq("tenant_id", loja.id));
  esquecerJornada(loja.id);

  const saem = async (telefone: string): Promise<number> => {
    zerar();
    const c = await terminaOChat(loja, telefone);
    await c.meta();
    await cadastraNaPagina(loja, telefone, null);
    await chegaDoBling(loja.id, ++pedido, { telefone });
    await sincronizar(loja.id);
    const link = { evento: "contato" as const, plataforma: "meta" as const, em: new Date(), navegador: null, cadastroId: c.cadastroId };
    return naMeta.length + ((await podeMandar(loja.id, await caminhoDaLoja(loja.id), link)) ? 1 : 0);
  };
  // Chat, página, pedido e venda do Bling, e link.
  assert.equal(await saem(semResposta), 5);
  assert.equal(await saem(soMedir), 0);
  zerar();
  await chegaDoBling(loja.id, 649, { telefone: esquecida, situacao: 9 });
  await sincronizar(loja.id);
  assert.equal(naMeta.length, 0, "a esquecida");
  // O clique sem cadastro, só com o cookie deste navegador.
  const clique = { evento: "contato" as const, plataforma: "meta" as const, em: new Date(), navegador, cadastroId: null };
  assert.equal(await podeMandar(loja.id, await caminhoDaLoja(loja.id), clique), false);

  for (const [status, total] of [["canceled", 0], ["suspended", 0], ["active", 5]] as const) {
    await certo(db().from("organizations").update({ status }).eq("id", loja.id));
    esquecerJornada(loja.id);
    assert.equal(await saem(telefoneNovo()), total, status);
  }
  // Suspensa com a Jornada ligada (o admin religou): o cron também a deixa de fora.
  await certo(db().from("tenant_settings").update({ journey_enabled: true }).eq("tenant_id", loja.id));
  assert.ok((await lojasComJornada()).includes(loja.id));
  await certo(db().from("organizations").update({ status: "suspended" }).eq("id", loja.id));
  assert.ok(!(await lojasComJornada()).includes(loja.id));
  // Loja que nunca teve a Jornada: nada muda, e nada é criado para ela.
  const nunca = await novaLoja({ jornada: false });
  await certo(db().from("journey_sites").delete().eq("tenant_id", nunca.id));
  assert.deepEqual(await caminhoDaLoja(nunca.id), { conversoes: null, loja: null });
  assert.deepEqual(await certo(db().from("journey_sites").select("tenant_id").eq("tenant_id", nunca.id)), []);
});

/** A tabela de `podeSair`, em cada emissor e nos dois caminhos: [quem é, a resposta, versão, aviso, sai?]. */
const PESSOAS = [
  ["respondeu pode", "pode", 1, true, true],
  ["pode a um texto antigo", "pode", 0, true, false],
  ["visitou e não respondeu", "sem_resposta", 1, true, false],
  ["só medir", "so_medir", 1, true, false],
  ["loja sem aviso, não respondeu", "sem_resposta", 1, false, true],
] as const;
for (const conversoes of [null, FILA]) {
  test(`permissão em cada emissor, ${conversoes ? "pela fila" : "pelo caminho antigo"}`, { skip: pula }, async () => {
    const comAviso = await novaLoja({ conversoes, aviso: true });
    const semAviso = await novaLoja({ conversoes });
    let pedido = 500;
    const conferir = async (nome: string, loja: Loja, telefone: string, navegador: string | null, sai: boolean) => {
      zerar();
      const c = await terminaOChat(loja, telefone, { gclid: "Cj0daVisita" });
      await c.meta();
      if (conversoes) await c.google();
      const id = ++pedido;
      await chegaDoBling(loja.id, id, { telefone });
      await sincronizar(loja.id);
      if (conversoes) await rodada(loja.id);
      assert.deepEqual(ids().filter((x) => !x.startsWith("bom-")), sai ? [`bling-${id}`, `bling-ic-${id}`, c.eventId].sort() : [], nome);
      if (conversoes) assert.equal(noGoogle.length, sai ? 1 : 0, nome);
      assert.equal((await situacao(loja.id, id)).purchase_status, sai ? "enviado" : "sem_dados", nome);
      if (navegador) {
        const link = { evento: "contato" as const, plataforma: "meta" as const, em: new Date(), navegador, cadastroId: null };
        assert.equal(await podeMandar(loja.id, await caminhoDaLoja(loja.id), link), sai || nome === "visitou e não respondeu" || nome === "pode a um texto antigo", `link: ${nome}`);
      }
    };
    for (const [nome, resposta, versao, aviso, sai] of PESSOAS) {
      const loja = aviso ? comAviso : semAviso;
      const telefone = telefoneNovo();
      const { navegador } = await visitar(loja.id, telefone, resposta, versao);
      // No link, o "pode" do cookie a rota já conferiu; aqui só se vê o que o banco acrescenta.
      await conferir(nome, loja, telefone, navegador, sai);
    }
    // Só medir noutro aparelho vale mesmo com o "pode" neste.
    const dois = telefoneNovo();
    const { navegador } = await visitar(comAviso.id, dois, "pode");
    await visitar(comAviso.id, dois, "so_medir");
    await conferir("só medir noutro aparelho", comAviso, dois, navegador, false);
    // Saiu da lista: em loja com e sem aviso.
    for (const loja of [comAviso, semAviso]) {
      const saiu = telefoneNovo();
      const v = await visitar(loja.id, saiu, "pode");
      await certo(db().from("optouts").insert({ tenant_id: loja.id, phone: saiu.slice(1) }));
      await conferir("descadastrada", loja, saiu, v.navegador, false);
    }
    // Nunca visitou, comprou no Bling: segue o interruptor da loja, ligado por padrão.
    zerar();
    await chegaDoBling(comAviso.id, 590, { telefone: telefoneNovo() });
    await sincronizar(comAviso.id);
    if (conversoes) await rodada(comAviso.id);
    assert.deepEqual(ids(), ["bling-590", "bling-ic-590"]);
  });

  test(`esquecida, ${conversoes ? "pela fila" : "pelo caminho antigo"}: o pedido de antes não sai`, { skip: pula }, async () => {
    zerar();
    const loja = await novaLoja({ conversoes });
    const telefone = telefoneNovo();
    await chegaDoBling(loja.id, 601, { telefone, situacao: 6 });
    await sincronizar(loja.id);
    await rodada(loja.id);
    assert.deepEqual(ids(), ["bling-ic-601"]);
    const [{ person_id }] = (await certo(db().from("journey_keys").select("person_id").eq("tenant_id", loja.id).eq("value", chaveDe(telefone)))) as unknown as { person_id: string }[];
    await esquecer(loja.id, person_id);
    // O mesmo pedido vira venda depois.
    await chegaDoBling(loja.id, 601, { telefone, situacao: 9 });
    await sincronizar(loja.id);
    await rodada(loja.id);
    await rodada(loja.id);
    assert.deepEqual(ids(), ["bling-ic-601"]);
  });
}

// --- C2c: a mesma compra conta uma vez ----------------------------------------------------------

const VENDENDO: Conversoes = { ...FILA, google: { account_id: "1234567890", contato_bom: "11", venda: "22" } };
const conectarYampi = (id: string) => certo(db().from("yampi_connections").insert({ tenant_id: id, alias: "loja-exemplo", status: "ativa", user_token: "v1.a.b.c", user_secret_key: "v1.a.b.c", webhook_secret: "v1.a.b.c" }));
/** Gerador com semente: o mesmo sorteio toda vez. */
function sorteador(semente: number): () => number {
  let x = semente;
  return () => {
    x = (x * 1664525 + 1013904223) % 4294967296;
    return x / 4294967296;
  };
}

for (const [nome, desliga] of [["ligada o tempo todo", false], ["desligada e religada no meio", true]] as const) {
  test(`sorteio, ${nome}: telefone e valor diferentes entre a Yampi e o Bling, ordem trocada, aviso repetido e cancelamento`, { skip: pula }, async () => {
    zerar();
    const loja = await novaLoja({ conversoes: VENDENDO });
    await conectarYampi(loja.id);
    const antes = new Date(Date.now() - 24 * HORA).toISOString();
    estados.set(`${loja.id} conversoes`, { cursor: null, estado: { desde: { meta: antes, google: antes } } });
    const sorte = sorteador(desliga ? 7 : 11);
    const total = 36;
    const pedidos = Array.from({ length: total }, (_, i) => {
      const telefone = telefoneNovo();
      const diferente = sorte() < 0.5;
      return {
        id: (desliga ? 8000 : 7000) + i, telefone, valor: 100 + i, telefoneNaYampi: diferente && sorte() < 0.5 ? telefoneNovo() : telefone, valorNaYampi: diferente ? 90 + i : 100 + i,
        tipo: i % 6 === 0 ? "so_bling" : i % 6 === 1 ? "so_yampi" : "par", cancela: i % 9 === 4,
      } as const;
    });
    type Pedido = (typeof pedidos)[number];
    const daYampi = (p: Pedido, situacao: "paga" | "cancelada" = "paga") => gravarVenda(loja.id, { fonte: { yampiOrderId: `y${p.id}`, numero: `N${p.id}`, em: new Date() }, situacao, em: new Date(), valor: p.valorNaYampi, telefone: p.telefoneNaYampi });
    const doBling = (p: Pedido, situacao = 9) => chegaDoBling(loja.id, p.id, { telefone: p.telefone, total: p.valor, situacao });
    const detalhe = (p: Pedido) => gravarVenda(loja.id, { fonte: { blingOrderId: p.id, ...(p.tipo === "par" ? { numeroDaLoja: `N${p.id}` } : {}) }, detalhePendente: false });
    // Cada pedido tem os seus passos; o que se sorteia é de quem é a vez, e por quem ele começa.
    const passos = pedidos.map((p) => {
      const y = p.tipo === "so_bling" ? [] : [() => daYampi(p), () => daYampi(p)];
      const b = p.tipo === "so_yampi" ? [] : [() => doBling(p), () => doBling(p)];
      return sorte() < 0.5 ? [...y, ...b] : [...b, ...y];
    });
    for (let volta = 0; passos.some((l) => l.length > 0); volta++) {
      for (const l of passos) if (l.length > 0 && sorte() < 0.6) await l.shift()?.();
      await sincronizar(loja.id);
      if (desliga && volta === 2) await salvarConversoes(loja.id, null);
      if (desliga && volta === 4) await salvarConversoes(loja.id, VENDENDO);
      await rodada(loja.id);
      // O detalhe chega depois, para uns antes que para outros.
      for (const p of pedidos) if (p.tipo !== "so_yampi" && sorte() < 0.4) await detalhe(p);
    }
    await salvarConversoes(loja.id, VENDENDO);
    for (let i = 0; i < 2; i++) {
      await rodada(loja.id);
      for (const p of pedidos) if (p.tipo !== "so_yampi") await detalhe(p);
    }
    await rodada(loja.id);
    for (const p of pedidos.filter((x) => x.cancela)) {
      if (p.tipo === "so_yampi") await daYampi(p, "cancelada");
      else await doBling(p, 12);
    }
    await sincronizar(loja.id);
    for (let i = 0; i < 3; i++) await rodada(loja.id);

    // O Google: cada chave vale o último valor que recebeu. A Meta: cada chave conta uma vez, e não se desfaz.
    const noFim = new Map(noGoogle.filter((e) => e.conversionValue !== undefined).map((e) => [e.transactionId, e.conversionValue as number]));
    const naMetaDele = new Set(naMeta.filter((e) => e.event_name === "Purchase").map((e) => e.event_id));
    assert.equal(naMeta.filter((e) => e.event_name === "Purchase").length, naMetaDele.size, "a mesma chave duas vezes na Meta");
    for (const p of pedidos) {
      const chaves = [`bling-${p.id}`, `yampi-N${p.id}`];
      const google = chaves.filter((k) => noFim.has(k));
      const meta = chaves.filter((k) => naMetaDele.has(k));
      const quem = `${p.id} ${p.tipo}${p.cancela ? " cancelado" : ""}`;
      // Com Bling, a que só existe na Yampi espera o pedido chegar lá (C2b).
      assert.equal(meta.length, p.tipo === "so_yampi" ? 0 : 1, `Meta ${quem}: ${meta}`);
      // Desligada, o Google não tem emissor antigo: o que foi pago nesse tempo não entra ao religar. Nunca duas.
      if (desliga) assert.ok(google.length <= 1, `Google ${quem}: ${google}`);
      else assert.equal(google.length, 1, `Google ${quem}: ${google}`);
      for (const k of google) assert.equal(noFim.get(k) === 0, p.cancela, `valor no Google ${quem}`);
    }
  });
}

test("liga e desliga antes da primeira rodada: a venda que já estava na fila sai com a escolha da loja, e a trava da rodada não se perde", { skip: pula }, async () => {
  zerar();
  const loja = await novaLoja();
  const fonte = await abrirFonte(loja.id, "conversoes");
  assert.ok(fonte);
  await salvarConversoes(loja.id, VENDENDO);
  // A rodada que estava no meio grava por cima do estado dela sem perder a trava.
  await avancarFonte(fonte, null, {});
  assert.deepEqual((await ultimaEscolha(loja.id))?.conversoes, VENDENDO);
  const telefone = telefoneNovo();
  await gravarVenda(loja.id, { fonte: { yampiOrderId: "31", numero: "N31", em: new Date() }, situacao: "paga", em: new Date(), valor: 131, telefone });
  await chegaDoBling(loja.id, 481, { telefone, total: 131 });
  await sincronizar(loja.id);
  await salvarConversoes(loja.id, null);
  await rodada(loja.id);
  await leOsDetalhes(loja.id);
  await rodada(loja.id);
  assert.deepEqual(ids().filter((id) => id.startsWith("bling")), ["bling-481", "bling-ic-481"]);
});
