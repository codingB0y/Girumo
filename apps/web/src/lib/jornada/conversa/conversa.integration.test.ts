import assert from "node:assert/strict";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { after, before, mock, test } from "node:test";

import { connectStateSecret } from "@/lib/ig/segredos";
import { codigoCurto, novaChave } from "@/lib/jornada/codigo";
import type { PedidoDoRelatorio } from "@/lib/jornada/relatorio";
import { abrirLote, DEPS_DO_BLING, gravarPedidoDoBling } from "@/lib/jornada/vendas/bling";
import { creditarVendas, vendasParaCreditar } from "@/lib/stores/jornada-vendas";
import { ligarNumero, marcarQueda, marcarVolta, numerosDaLoja, salvarPendente } from "@/lib/stores/jornada-whatsapp";
import { esquecerPessoa, fichaDaPessoa, pessoasDaJornada, relatorioDaJornada } from "@/lib/stores/jornada-relatorio";
import { gravarPacote, visitantePeloCodigo, type CorpoDaIngestao } from "@/lib/stores/jornada-visitas";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { mensagem } from "@/test/aviso-whatsapp";

import { segredoDoAviso } from "./estado";
import { DEPS_DO_AVISO, receberAviso } from "./receber";

/**
 * A conversa ligada, no banco de verdade: do aviso da Zernio até a venda paga do Bling com origem. O `after()` é uma lista que
 * cada teste esvazia. Lojas criadas aqui e apagadas no fim; tudo inventado.
 */

const PULAR = (process.env.SUPABASE_URL ?? "").includes("nidoatbxaylrkcgbszns") || !process.env.E2E_TENANT_ID;
const RUN = randomUUID().replaceAll("-", "").slice(0, 10);
const MIN = 60_000;
const DIA = 24 * 60 * MIN;
const agora = Math.floor(Date.now() / 1000) * 1000;
const iso = (t: number) => new Date(t).toISOString();
const db = () => getSupabaseAdmin();
const criadas: string[] = [];
let sorte = Math.floor(Math.random() * 8e7) + 1e7;
/** Telefone nunca repetido entre rodadas: número ligado é único entre lojas. */
const telefoneNovo = () => `11${String((sorte += 1)).padStart(8, "0")}`;

async function certo<T>(p: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return data;
}
const rpc = <T>(nome: string, p: object) => certo(db().rpc(nome, p)) as Promise<T>;

type Loja = { id: string; chave: string; conta: string };
/** Uma loja com `n` telefones; os `ligados` primeiros ligados desde `desde`. */
async function abrirLoja(n = 1, ligados = 1, desde = agora - 100 * DIA): Promise<Loja & { chaves: string[] }> {
  const id = randomUUID();
  const chaves = Array.from({ length: n }, telefoneNovo);
  await certo(db().from("organizations").insert({ id, tenant_id: id, name: "Loja Exemplo", slug: `conversa-${RUN}-${id.slice(0, 8)}` }));
  criadas.push(id);
  await certo(db().from("tenant_settings").upsert({ tenant_id: id, journey_enabled: true, whatsapp_api_enabled: true }, { onConflict: "tenant_id" }));
  await certo(db().from("journey_sites").insert({ tenant_id: id, site_key: `gs_${id.replaceAll("-", "").slice(0, 16)}`, own_keys: chaves }));
  await certo(db().from("bling_connections").insert({ tenant_id: id, status: "ativa" }));
  for (const chave of chaves.slice(0, ligados)) await ligar(id, chave, desde);
  return { id, chaves, chave: chaves[0], conta: `conta-${chaves[0]}` };
}
async function ligar(id: string, chave: string, desde = agora - 100 * DIA) {
  const numero = await salvarPendente(id, chave, `perfil-${chave}`, randomUUID());
  assert.equal(await ligarNumero(id, numero.id, `conta-${chave}`), "ligou");
  await certo(db().from("journey_whatsapp").update({ connected_at: iso(desde) }).eq("id", numero.id));
  await certo(db().from("journey_whatsapp_full").update({ from_at: iso(desde) }).eq("tenant_id", id).is("to_at", null));
}

type Extra = Parameters<typeof mensagem>[3];
type Dita = { contato: string; fone?: string | null; texto?: string | null; em?: number; saiu?: boolean; anuncio?: { id: string; clique?: string }; conta?: string };
/** Manda pela rota, com assinatura, e roda o que ela deixou para depois da resposta. */
async function mandar(loja: Loja, d: Dita, ligarTambem = true): Promise<void> {
  const conta = d.conta ?? loja.conta;
  const ponta = d.fone === null ? "BR.1000000001" : `55${(d.fone ?? "").slice(0, 2)}9${(d.fone ?? "").slice(2)}`;
  const x: Extra = {
    conta: { accountId: conta, id: conta }, conversa: { id: d.contato, participantId: ponta, platformConversationId: ponta },
    remetente: { id: ponta, phoneNumber: d.fone === null ? null : `+${ponta}` },
    ...(d.anuncio ? { metadata: { referral: { source_type: "ad", source_id: d.anuncio.id, ctwa_clid: d.anuncio.clique ?? `clique-${d.anuncio.id}` } } } : {}),
  };
  const corpo = JSON.stringify(mensagem(d.saiu ? "message.sent" : "message.received", d.texto === undefined ? "oi" : d.texto, iso(d.em ?? agora), x));
  const tarefas: (() => Promise<void>)[] = [];
  const r = await receberAviso(
    new Request("https://app.girumo.test/api/whatsapp/aviso", {
      method: "POST", body: corpo, headers: { "x-zernio-signature": createHmac("sha256", segredoDoAviso(connectStateSecret())).update(corpo).digest("hex") },
    }),
    { ...DEPS_DO_AVISO, depois: (t) => void tarefas.push(t) },
  );
  assert.equal(r.status, 202);
  if (ligarTambem) for (const t of tarefas) await t();
}

type Vista = { visitante: string; visita: string; codigo: string };
/** Uma visita da etiqueta, pela porta de verdade. */
async function visitar(loja: Loja, em: number, m: { toque?: boolean; campanha?: string; caminho?: string; consent?: "pode" | "so_medir"; visitante?: string } = {}): Promise<Vista> {
  const visitante = m.visitante ?? novaChave(randomBytes);
  const visita = novaChave(randomBytes);
  const caminho = m.caminho ?? "/atendimento";
  const evento = (kind: "pagina" | "whatsapp", t: number) => ({
    event_key: randomUUID().slice(0, 20), kind, at: iso(t), host: "loja-exemplo.com.br", path: caminho, label: null, product: null, value: null,
  });
  const nada = { referrer_host: null, utm_source: null, utm_medium: null, utm_campaign: null, utm_term: null, utm_content: null, adset: null, ad: null, ad_id: null,
    keyword: null, fbclid: null, gclid: null, gbraid: null, wbraid: null, ttclid: null, fbc: null, fbp: null };
  const corpo: CorpoDaIngestao = {
    visitor_key: visitante, visit_key: visita, at: iso(em), device: "celular", consent: m.consent ?? "sem_resposta", consent_version: m.consent ? 1 : null, origin: "etiqueta", surface: "site",
    entry: { ...nada, landing_host: "loja-exemplo.com.br", landing_path: caminho, channel: "Google", kind: m.campanha ? "pago" : "organico", campaign: m.campanha ?? null },
    city: null, region: null, events: [evento("pagina", em), ...(m.toque === false ? [] : [evento("whatsapp", em + 1000)])],
    pages: [{ host: "loja-exemplo.com.br", path: caminho, funnel: "x1", source: "auto" }],
  };
  assert.ok((await gravarPacote(loja.id, corpo)).visitaId);
  return { visitante, visita, codigo: codigoCurto(visitante) };
}

let pedidoNovo = 5_000;
/** Venda paga do Bling com este telefone, pela tarefa de verdade, e o crédito calculado. Devolve o id da venda. */
async function vender(loja: Loja, fone: string, em = agora, adCode?: string): Promise<string> {
  const n = (pedidoNovo += 1);
  const inteiro = `+55${fone.slice(0, 2)}9${fone.slice(2)}`;
  await certo(db().from("bling_contacts").insert({ tenant_id: loja.id, bling_contact_id: n, phone: inteiro }));
  const [{ id: orderId }] = (await certo(db().from("orders").insert({ tenant_id: loja.id, phone: inteiro, value: 100, created_at: iso(em), source: "bling" }).select("id"))) as { id: string }[];
  const p = { id: n, tipo: "venda" as const, situacaoId: 9, dia: iso(em).slice(0, 10), total: 100, contatoId: n, orderId, vistoEm: iso(em), vendaEm: iso(em), mudouEm: iso(em) };
  const lote = await abrirLote(DEPS_DO_BLING, loja.id, [p], { agora: new Date(), situacoes: [], telefonesDaLoja: new Set([loja.chave]) });
  await gravarPedidoDoBling(DEPS_DO_BLING, loja.id, p, lote);
  if (adCode) await certo(db().from("journey_sales").update({ ad_code: adCode }).eq("tenant_id", loja.id).eq("bling_order_id", n));
  await creditar(loja);
  return ((await certo(db().from("journey_sales").select("id").eq("tenant_id", loja.id).eq("bling_order_id", n))) as { id: string }[])[0].id;
}
const creditar = async (loja: Loja) => creditarVendas(loja.id, await vendasParaCreditar(loja.id, 500));
type Credito = { model: string; via: string; certainty: string; visit_id: string | null; kind: string | null; channel: string | null; campaign: string | null; ad_id: string | null };
async function credito(loja: Loja, venda: string, model = "ultimo"): Promise<Credito> {
  return ((await certo(db().from("journey_sale_credits").select("*").eq("tenant_id", loja.id).eq("sale_id", venda).eq("model", model))) as Credito[])[0];
}
type Linha = Record<string, never> & { id: string; person_id: string | null; visit_id: string | null; ad_id: string | null; ctwa_clid: string | null; first_reply_seconds: number | null };
const conversas = async (loja: Loja, contato: string) =>
  (await certo(db().from("journey_talks").select("*").eq("tenant_id", loja.id).eq("contact_ref", contato).order("started_at"))) as unknown as Linha[];
type VisitaNoBanco = { id: string; person_id: string | null; person_via: string | null; did: string[]; surface: string; campaign: string | null; ad_id: string | null; ad: string | null; started_at: string; kind: string; channel: string };
const visitas = async (loja: Loja, filtro: Partial<Record<"visit_key" | "surface", string>>) => {
  let q = db().from("journey_visits").select("*").eq("tenant_id", loja.id).order("started_at");
  for (const [c, v] of Object.entries(filtro)) q = q.eq(c, v);
  return (await certo(q)) as VisitaNoBanco[];
};
const donaDo = async (loja: Loja, fone: string) =>
  ((await certo(db().from("journey_keys").select("person_id").eq("tenant_id", loja.id).eq("kind", "telefone").eq("value", fone))) as { person_id: string }[])[0]?.person_id ?? null;
const pessoas = async (loja: Loja) => ((await certo(db().from("journey_people").select("id").eq("tenant_id", loja.id).is("merged_into", null))) as unknown[]).length;
async function criarCodigo(loja: Loja, code: string, muda: object = {}) {
  await certo(db().from("journey_ad_codes").insert({ tenant_id: loja.id, code, platform: "meta", campaign: "Natal", adset: "Frio", ad: "Vídeo", ...muda }));
}

let loja: Awaited<ReturnType<typeof abrirLoja>>;
before(async () => {
  if (!PULAR) loja = await abrirLoja();
});
after(async () => {
  if (!PULAR && criadas.length) await db().from("organizations").delete().in("id", criadas);
});

test("código da visita: a venda do Bling com aquele telefone acha a visita sozinha", { skip: PULAR }, async () => {
  const fone = telefoneNovo();
  const v = await visitar(loja, agora - 60 * MIN, { campanha: "Busca" });
  await mandar(loja, { contato: "c-codigo", fone, texto: `oi, quero o vestido (${v.codigo})`, em: agora - 50 * MIN });
  const [gravada] = await visitas(loja, { visit_key: v.visita });
  const dona = await donaDo(loja, fone);
  assert.ok(dona);
  assert.deepEqual([gravada.person_id, gravada.person_via, gravada.did], [dona, "codigo", ["conversa", "pagina", "whatsapp"]]);
  const [c] = await conversas(loja, "c-codigo");
  assert.deepEqual([c.person_id, c.visit_id], [dona, gravada.id]);
  const paga = await credito(loja, await vender(loja, fone));
  assert.deepEqual([paga.via, paga.certainty, paga.visit_id, paga.campaign], ["visita", "confirmada", gravada.id, "Busca"]);
});

test("código do anúncio: visita paga, uma por conversa; com o código também no pedido, um crédito só", { skip: PULAR }, async () => {
  const fone = telefoneNovo();
  await criarCodigo(loja, "4N7C1");
  await mandar(loja, { contato: "c-anuncio", fone, texto: "Oi! Vi o anúncio (4N7C1)", em: agora - 2 * DIA });
  await mandar(loja, { contato: "c-anuncio", fone, texto: "ainda tem? (4N7C1)", em: agora - 2 * DIA + MIN });
  const pagas = (await visitas(loja, { surface: "whatsapp" })).filter((v) => v.campaign === "Natal");
  assert.equal(pagas.length, 1);
  assert.deepEqual([pagas[0].kind, pagas[0].channel, pagas[0].ad, pagas[0].did, pagas[0].person_id], ["pago", "Meta", "Vídeo", ["conversa"], await donaDo(loja, fone)]);
  assert.equal(Date.parse(pagas[0].started_at), agora - 2 * DIA);
  const paga = await credito(loja, await vender(loja, fone));
  assert.deepEqual([paga.via, paga.certainty, paga.kind, paga.campaign, paga.visit_id], ["visita", "confirmada", "pago", "Natal", pagas[0].id]);

  const outra = telefoneNovo();
  await mandar(loja, { contato: "c-anuncio-2", fone: outra, texto: "Oi (4N7C1)", em: agora - 2 * DIA });
  const venda = await vender(loja, outra, agora, "4N7C1");
  for (const m of ["ultimo", "primeiro"]) assert.equal((await credito(loja, venda, m)).via, "anuncio", m);
});

test("anúncio de origem em áudio, sem código: visita paga com os nomes que a loja já leu", { skip: PULAR }, async () => {
  const fone = telefoneNovo();
  const conta = { tenant_id: loja.id, platform: "meta", account_id: "act_1" };
  await certo(db().from("ad_accounts").insert({ ...conta, account_name: "Conta Exemplo" }));
  await certo(db().from("ad_entities").insert([
    { ...conta, kind: "campanha", external_id: "120000000000000001", parent_id: null, name: "Inverno" },
    { ...conta, kind: "conjunto", external_id: "120000000000000002", parent_id: "120000000000000001", name: "Mulheres" },
    { ...conta, kind: "anuncio", external_id: "120000000000000003", parent_id: "120000000000000002", name: "Foto" },
  ]));
  await mandar(loja, { contato: "c-audio", fone, texto: null, em: agora - DIA, anuncio: { id: "120000000000000003", clique: "ARclique-1" } });
  const [c] = await conversas(loja, "c-audio");
  assert.deepEqual([c.ad_id, c.ctwa_clid], ["120000000000000003", "ARclique-1"]);
  const [v] = (await visitas(loja, { surface: "whatsapp" })).filter((x) => x.id === c.visit_id);
  assert.deepEqual([v.kind, v.campaign, v.ad, v.ad_id], ["pago", "Inverno", "Foto", "120000000000000003"]);
  const paga = await credito(loja, await vender(loja, fone));
  assert.deepEqual([paga.via, paga.campaign, paga.ad_id], ["visita", "Inverno", "120000000000000003"]);
  // Anúncio que a loja ainda não leu: vale o número.
  await mandar(loja, { contato: "c-audio-2", fone: telefoneNovo(), texto: null, anuncio: { id: "120000000000000099" } });
  assert.ok((await visitas(loja, { surface: "whatsapp" })).some((x) => x.ad_id === "120000000000000099" && x.campaign === null));
});

test("sem código e sem anúncio: a conversa é de quem já é conhecida; desconhecido não vira pessoa", { skip: PULAR }, async () => {
  const fone = telefoneNovo();
  const v = await visitar(loja, agora - 3 * 60 * MIN, { campanha: "Busca 2" });
  const pessoa = await rpc<string>("journey_identify", {
    p_tenant: loja.id, p_visitante: v.visitante, p_visita: v.visita, p_chaves: [{ tipo: "telefone", valor: fone }], p_via: "cadastro", p_lead: null, p_quando: iso(agora - 2 * 60 * MIN),
  });
  const antiga = await visitar(loja, agora - 30 * 60 * MIN, { visitante: v.visitante });
  await mandar(loja, { contato: "c-fone", fone, texto: "oi, tudo bem?", em: agora - 60 * MIN });
  assert.equal((await conversas(loja, "c-fone"))[0].person_id, pessoa);
  assert.ok((await visitas(loja, { visit_key: v.visita }))[0].did.includes("conversa"));
  assert.ok(!(await visitas(loja, { visit_key: antiga.visita }))[0].did.includes("conversa"), "só a última visita das 24 horas antes");
  const paga = await credito(loja, await vender(loja, fone));
  assert.deepEqual([paga.via, paga.campaign], ["visita", "Busca 2"]);

  const antes = await pessoas(loja);
  const estranho = telefoneNovo();
  await mandar(loja, { contato: "c-estranho", fone: estranho, texto: "bom dia, sou da transportadora" });
  assert.equal(await pessoas(loja), antes);
  assert.deepEqual((await conversas(loja, "c-estranho")).map((c) => [c.person_id, c.visit_id]), [[null, null]]);
  // Cliente antiga que nunca visitou: a conversa é dela, e nenhuma visita nasce.
  await vender(loja, estranho, agora - DIA);
  await mandar(loja, { contato: "c-estranho", fone: estranho, texto: "oi de novo", em: agora + MIN });
  assert.equal((await conversas(loja, "c-estranho"))[0].person_id, await donaDo(loja, estranho));
});

test("sem telefone à mostra: vale o código, e quando o telefone aparece a pessoa é a mesma", { skip: PULAR }, async () => {
  const fone = telefoneNovo();
  const v = await visitar(loja, agora - 40 * MIN, { campanha: "Sem fone" });
  await mandar(loja, { contato: "c-usuario", fone: null, texto: `oi (${v.codigo})`, em: agora - 30 * MIN });
  const [antes] = await visitas(loja, { visit_key: v.visita });
  assert.ok(antes.person_id);
  await mandar(loja, { contato: "c-usuario", fone, texto: "meu número", em: agora - 20 * MIN });
  assert.equal(await donaDo(loja, fone), antes.person_id);
  assert.equal((await credito(loja, await vender(loja, fone))).campaign, "Sem fone");
});

test("quem só tinha deixado o e-mail: o código leva o telefone para ela", { skip: PULAR }, async () => {
  const fone = telefoneNovo();
  const v = await visitar(loja, agora - 40 * MIN, { campanha: "So email" });
  const dona = await rpc<string>("journey_identify", { p_tenant: loja.id, p_visitante: v.visitante, p_visita: v.visita, p_chaves: [{ tipo: "email", valor: randomBytes(32).toString("hex") }], p_via: "formulario", p_lead: null, p_quando: iso(agora - 39 * MIN) });
  await mandar(loja, { contato: "c-email", fone, texto: `oi (${v.codigo})`, em: agora - 30 * MIN });
  assert.equal(await donaDo(loja, fone), dona);
  assert.equal((await credito(loja, await vender(loja, fone))).campaign, "So email");
});

test("código de outra pessoa colado por engano: vale o telefone, a visita não muda de dona e ninguém se junta", { skip: PULAR }, async () => {
  const [deUma, deOutra] = [telefoneNovo(), telefoneNovo()];
  const v = await visitar(loja, agora - 90 * MIN);
  await mandar(loja, { contato: "c-dona", fone: deUma, texto: `(${v.codigo})`, em: agora - 80 * MIN });
  const dona = await donaDo(loja, deUma);
  await vender(loja, deOutra, agora - DIA);
  const outra = await donaDo(loja, deOutra);
  const quantas = await pessoas(loja);
  await mandar(loja, { contato: "c-engano", fone: deOutra, texto: `minha irmã mandou (${v.codigo})`, em: agora - 70 * MIN });
  assert.equal((await visitas(loja, { visit_key: v.visita }))[0].person_id, dona);
  assert.deepEqual([await donaDo(loja, deUma), await donaDo(loja, deOutra), await pessoas(loja)], [dona, outra, quantas]);
  assert.deepEqual((await conversas(loja, "c-engano")).map((c) => [c.person_id, c.visit_id]), [[outra, null]]);
  // De um desconhecido, também não vira nada.
  await mandar(loja, { contato: "c-engano-2", fone: telefoneNovo(), texto: `(${v.codigo})`, em: agora - 60 * MIN });
  assert.equal((await conversas(loja, "c-engano-2"))[0].person_id, null);
  assert.equal(await pessoas(loja), quantas);
});

test("código de outra loja, código na resposta da loja e visita forjada com o código do anúncio: nada disso liga", { skip: PULAR }, async () => {
  const vizinha = await abrirLoja();
  const v = await visitar(vizinha, agora - 30 * MIN);
  const fone = telefoneNovo();
  await mandar(loja, { contato: "c-vizinha", fone, texto: `oi (${v.codigo})` });
  assert.deepEqual([(await conversas(loja, "c-vizinha"))[0].person_id, await donaDo(loja, fone)], [null, null]);
  assert.equal((await visitas(vizinha, { visit_key: v.visita }))[0].person_id, null);

  const daqui = await visitar(loja, agora - 30 * MIN);
  await mandar(loja, { contato: "c-resposta", fone, texto: `seu código é (${daqui.codigo})`, saiu: true });
  assert.equal((await visitas(loja, { visit_key: daqui.visita }))[0].person_id, null);

  await criarCodigo(loja, "8T2WX", { campaign: "Outono" });
  const forjada = await visitar(loja, agora - 30 * MIN, { visitante: `8t2wx${novaChave(randomBytes).slice(5)}` });
  await mandar(loja, { contato: "c-forjada", fone, texto: "(8T2WX)" });
  const [f] = await visitas(loja, { visit_key: forjada.visita });
  assert.deepEqual([f.person_id, f.did.includes("conversa")], [null, false]);
  assert.equal((await credito(loja, await vender(loja, fone))).campaign, "Outono");

  // O telefone da própria loja, testando: nem pessoa nem visita.
  const antes = (await visitas(loja, { surface: "whatsapp" })).length;
  await mandar(loja, { contato: "c-teste", fone: loja.chave, texto: "(8T2WX)" });
  assert.equal((await visitas(loja, { surface: "whatsapp" })).length, antes);
  assert.equal(await visitantePeloCodigo(loja.id, "ZZZZZ", new Date()), null);
});

test("a conversa ligada depois da venda devolve a venda à fila; repetir o aviso não muda nada", { skip: PULAR }, async () => {
  const fone = telefoneNovo();
  const venda = await vender(loja, fone);
  assert.equal((await credito(loja, venda)).via, "nenhuma");
  const v = await visitar(loja, agora - 60 * MIN, { campanha: "Atrasada" });
  const dita = { contato: "c-tarde", fone, texto: `(${v.codigo})`, em: agora - 50 * MIN };
  // A primeira tentativa de ligar se perdeu: a conversa está contada, e o aviso repetido liga o que faltou.
  await mandar(loja, dita, false);
  assert.equal((await conversas(loja, "c-tarde"))[0].person_id, null);
  await mandar(loja, dita);
  assert.deepEqual(await vendasParaCreditar(loja.id, 500), [venda]);
  await creditar(loja);
  assert.equal((await credito(loja, venda)).campaign, "Atrasada");
  const foto = async () => JSON.stringify([await conversas(loja, "c-tarde"), await visitas(loja, {}), await vendasParaCreditar(loja.id, 500)]);
  const antes = await foto();
  await mandar(loja, dita);
  assert.equal(await foto(), antes);
});

test("dois grupos que se juntam: sobra a visita mais antiga, em qualquer ordem, e a venda não perde o crédito", { skip: PULAR }, async () => {
  await criarCodigo(loja, "5V9KA", { campaign: "Primeira", ad: "A" });
  await criarCodigo(loja, "6W8JB", { campaign: "Segunda", ad: "B" });
  const minhas = async (contato: string) => {
    const dela = (await conversas(loja, contato)).map((c) => c.person_id);
    return (await visitas(loja, { surface: "whatsapp" })).filter((v) => v.person_id && dela.includes(v.person_id)).map((v) => v.campaign);
  };
  const ditas = (contato: string, fone: string): Dita[] => [
    { contato, fone, texto: "(5V9KA)", em: agora - 20 * DIA }, { contato, fone, texto: "e aí?", em: agora - 14 * DIA }, { contato, fone, texto: "(6W8JB)", em: agora - 8 * DIA },
  ];
  for (const [i, ordem] of [[0, 2, 1], [2, 0, 1], [0, 1, 2], [2, 1, 0], [1, 2, 0]].entries()) {
    const fone = telefoneNovo();
    const contato = `c-junta-${i}`;
    const d = ditas(contato, fone);
    await mandar(loja, d[ordem[0]]);
    await mandar(loja, d[ordem[1]]);
    const venda = await vender(loja, fone);
    const antes = await credito(loja, venda);
    await mandar(loja, d[ordem[2]]);
    const depois = await credito(loja, venda);
    assert.ok(depois.visit_id, `ordem ${ordem}: o crédito ficou sem visita`);
    if (i === 0) assert.equal(antes.campaign, "Segunda");
    await creditar(loja);
    assert.deepEqual([(await conversas(loja, contato)).length, await minhas(contato), (await credito(loja, venda)).campaign], [1, ["Primeira"], "Primeira"], `ordem ${ordem}`);
  }
  const sobras = (await certo(db().from("journey_visitors").select("id, journey_visits(id)").eq("tenant_id", loja.id).eq("code", "ZZZZZ"))) as { journey_visits: unknown[] }[];
  assert.ok(sobras.every((g) => g.journey_visits.length === 1), "nenhum navegador de mentira sem visita");
});

test("resposta em menos de 10 segundos é a automática, e a seguinte conta; em qualquer ordem", { skip: PULAR }, async () => {
  const t = agora - 5 * 60 * MIN;
  const ditas = [{ em: t }, { em: t + 3_000, saiu: true }, { em: t + 9_000, saiu: true }, { em: t + 10 * MIN, saiu: true }, { em: t + 20 * MIN, saiu: true }];
  for (const [i, ordem] of [[0, 1, 2, 3, 4], [4, 3, 2, 1, 0], [3, 1, 0, 4, 2]].entries()) {
    for (const j of ordem) await mandar(loja, { contato: `c-auto-${i}`, fone: telefoneNovo(), ...ditas[j] });
    assert.equal((await conversas(loja, `c-auto-${i}`))[0].first_reply_seconds, 600, `ordem ${ordem}`);
  }
  await mandar(loja, { contato: "c-so-auto", fone: telefoneNovo(), em: t });
  await mandar(loja, { contato: "c-so-auto", fone: null, em: t + 2_000, saiu: true });
  assert.equal((await conversas(loja, "c-so-auto"))[0].first_reply_seconds, null);
});

test("conversa não vira conversão, não é volta ao site e não muda a permissão de anúncio", { skip: PULAR }, async () => {
  const l = await abrirLoja();
  await criarCodigo(l, "4N7C1");
  const [so, volta, recusa] = [telefoneNovo(), telefoneNovo(), telefoneNovo()];
  await mandar(l, { contato: "a", fone: so, texto: "(4N7C1)", em: agora - 3 * DIA });
  await mandar(l, { contato: "a", fone: so, texto: "(4N7C1)", em: agora });
  // Chamou pelo anúncio num dia e visitou o site no outro: uma visita só ao site.
  await mandar(l, { contato: "b", fone: volta, texto: "(4N7C1)", em: agora - 3 * DIA });
  const v = await visitar(l, agora - 30 * MIN);
  await mandar(l, { contato: "b", fone: volta, texto: `(${v.codigo})`, em: agora - 20 * MIN });
  const r = await visitar(l, agora - 30 * MIN, { consent: "so_medir" });
  await mandar(l, { contato: "c", fone: recusa, texto: `(${r.codigo}) (4N7C1)`, em: agora - 20 * MIN });
  const feitas = await rpc<string[]>("conversion_collect", { p_tenant: l.id, p_desde: iso(agora - 30 * DIA), p_plataformas: ["meta", "google"], p_sem_bling: true, p_pessoa: null, p_limite: 100 });
  assert.deepEqual(feitas, []);
  assert.deepEqual(await certo(db().from("conversion_outbox").select("id").eq("tenant_id", l.id)), []);

  const [{ id: lista }] = (await certo(db().from("audiences").insert({ tenant_id: l.id, name: "Exemplo", use: "fora", rule: { base: "pagou", dias: 30 } }).select("id"))) as { id: string }[];
  for (const f of [so, recusa]) await vender(l, f);
  const pagina = await rpc<{ m: string; v?: boolean; s?: boolean }[]>("audience_page", { p_tenant: l.id, p_audience: lista, p_platform: "meta", p_depois: null, p_limite: 100 });
  assert.equal(pagina.length, 2);
  assert.deepEqual(pagina.map((x) => [x.v ?? false, x.s ?? false]).sort(), [[false, false], [true, true]], "quem só conversou não abriu o site; quem disse só medir continua fora");
});

const x1 = (de: number, ate: number): PedidoDoRelatorio => ({ periodo: { de: dia(de), ate: dia(ate) }, funil: "x1", credito: "ultimo", compras: "todas" });
const dia = (t: number) => iso(t - 3 * 60 * MIN).slice(0, 10);
const chamaram = async (l: Loja, t: number, ate = t) => (await relatorioDaJornada(l.id, x1(t, ate))).faixas[2];

test("a faixa: um número de quatro conta o toque; com os quatro, a conversa; a queda devolve o toque", { skip: PULAR }, async () => {
  const l = await abrirLoja(4, 1, agora - 40 * DIA);
  // Anteontem: três tocaram, um deles chamou.
  const meioDia = Date.parse(`${dia(agora - 2 * DIA)}T12:00:00-03:00`);
  const [a] = [await visitar(l, meioDia), await visitar(l, meioDia + MIN), await visitar(l, meioDia + 2 * MIN)];
  await visitar(l, meioDia + 3 * MIN, { toque: false });
  const fone = telefoneNovo();
  await mandar(l, { contato: "x", fone, texto: `(${a.codigo})`, em: meioDia + 10 * MIN });
  assert.deepEqual(await chamaram(l, meioDia), { nome: "chamaram no WhatsApp", pessoas: 3 }, "um de quatro");
  const parcial = (await relatorioDaJornada(l.id, x1(meioDia, agora))).conversas!;
  assert.deepEqual([parcial.numeros, parcial.ligados, parcial.pelaConversa, parcial.dias], [4, 1, 0, 3]);

  for (const c of l.chaves.slice(1)) await ligar(l.id, c, agora - 40 * DIA);
  assert.equal((await chamaram(l, meioDia)).pessoas, 1, "os quatro");
  assert.equal((await relatorioDaJornada(l.id, x1(meioDia, agora))).conversas!.pelaConversa, 3);
  const lista = await pessoasDaJornada(l.id, { ...x1(meioDia, meioDia), filtro: "parou_3", busca: null, depois: null, limite: 50 });
  assert.deepEqual(lista.pessoas.map((p) => p.id), [await donaDo(l, fone)], "a lista de pessoas concorda com o cone");

  // Os dias de antes da ligação do último não mudam em nada.
  await certo(db().from("journey_whatsapp_full").update({ from_at: iso(meioDia + 60 * MIN) }).eq("tenant_id", l.id));
  assert.equal((await chamaram(l, meioDia)).pessoas, 3, "o dia da ligação ainda é o do toque");
  await certo(db().from("journey_whatsapp_full").update({ from_at: iso(agora - 40 * DIA) }).eq("tenant_id", l.id));

  // Caiu ontem: o que se sabe é que ouvia até a última mensagem, que é de anteontem.
  const caido = (await numerosDaLoja(l.id)).find((n) => n.chave === l.chave)!;
  assert.equal(await marcarQueda(l.id, caido.id, "desconectou", new Date(Date.now() + 1000)), true);
  assert.equal((await chamaram(l, meioDia)).pessoas, 3, "o dia da queda volta ao toque");
  assert.equal(await marcarVolta(l.id, caido.id, new Date(Date.now() + 2000)), true);
  assert.equal((await chamaram(l, meioDia)).pessoas, 3, "voltar não apaga a queda");
  const periodos = (await certo(db().from("journey_whatsapp_full").select("to_at").eq("tenant_id", l.id).order("from_at"))) as { to_at: string | null }[];
  assert.deepEqual(periodos.map((p) => p.to_at === null), [false, true]);

  // Quem escreveu sem tocar no botão não some por causa da queda.
  const direta = await visitar(l, meioDia + 4 * MIN, { toque: false });
  await mandar(l, { contato: "z", fone: telefoneNovo(), texto: `(${direta.codigo})`, em: meioDia + 11 * MIN });
  assert.equal((await chamaram(l, meioDia)).pessoas, 4, "três toques e uma conversa sem toque");

  // A véspera da queda: quem tocou e ainda não tinha chamado também conta.
  await certo(db().from("journey_whatsapp_full").delete().eq("tenant_id", l.id));
  await certo(db().from("journey_whatsapp_full").insert({ tenant_id: l.id, from_at: iso(agora - 40 * DIA), to_at: iso(Date.parse(`${dia(meioDia + DIA)}T00:05:00-03:00`)) }));
  assert.equal((await chamaram(l, meioDia)).pessoas, 4);

  // Telefone novo na loja, ou a liberação tirada: fecha. O que já passou fica como estava.
  await certo(db().from("journey_whatsapp_full").update({ to_at: null }).eq("tenant_id", l.id));
  await certo(db().from("journey_sites").update({ own_keys: [...l.chaves, telefoneNovo()] }).eq("tenant_id", l.id));
  const abertos = async () => ((await certo(db().from("journey_whatsapp_full").select("from_at").eq("tenant_id", l.id).is("to_at", null))) as unknown[]).length;
  assert.equal(await abertos(), 0);
  assert.equal((await chamaram(l, meioDia)).pessoas, 2);
  await certo(db().from("journey_sites").update({ own_keys: l.chaves }).eq("tenant_id", l.id));
  assert.equal(await abertos(), 1);
  await certo(db().from("tenant_settings").update({ whatsapp_api_enabled: false }).eq("tenant_id", l.id));
  assert.equal(await abertos(), 0);
});

test("ligar número não muda faixa nenhuma dos dias de antes, e o Catálogo segue no toque", { skip: PULAR }, async () => {
  const l = await abrirLoja(1, 0);
  const ontem = Date.parse(`${dia(agora - DIA)}T12:00:00-03:00`);
  await visitar(l, ontem);
  const calado = await visitar(l, ontem + MIN, { toque: false, caminho: "/" });
  const fone = telefoneNovo();
  const todos = async () => (await relatorioDaJornada(l.id, { ...x1(ontem, ontem), funil: "todos" })).faixas.map((f) => f.pessoas);
  await rpc("journey_identify", { p_tenant: l.id, p_visitante: calado.visitante, p_visita: calado.visita, p_chaves: [{ tipo: "telefone", valor: fone }], p_via: "cadastro", p_lead: null, p_quando: iso(ontem) });
  const antes = [await todos(), await chamaram(l, ontem)];
  assert.equal((await relatorioDaJornada(l.id, x1(ontem, ontem))).conversas, null, "loja sem número: o relatório é o de antes");
  await ligar(l.id, l.chave, agora - 60 * MIN);
  await mandar(l, { contato: "y", fone, texto: "oi", em: agora });
  if (agora - ontem < DIA) assert.ok((await visitas(l, { visit_key: calado.visita }))[0].did.includes("conversa"));
  assert.deepEqual([await todos(), await chamaram(l, ontem)], antes);
});

test("tempo de resposta: só o que começou de segunda a sábado das 8h às 18h; 24 horas sem resposta é sem resposta", { skip: PULAR }, async () => {
  const l = await abrirLoja();
  // Quarta-feira, duas semanas atrás.
  let quarta = Date.parse(`${dia(agora - 14 * DIA)}T00:00:00-03:00`);
  while (new Date(quarta + 12 * 60 * MIN).getUTCDay() !== 3) quarta -= DIA;
  const h = 60 * MIN;
  const falar = async (contato: string, em: number, demora: number | null) => {
    await rpc("journey_talk_hit", { p_tenant: l.id, p_conta: l.conta, p_contato: contato, p_direcao: "chegou", p_em: iso(em) });
    if (demora !== null) await rpc("journey_talk_hit", { p_tenant: l.id, p_conta: l.conta, p_contato: contato, p_direcao: "saiu", p_em: iso(em + demora * 1000) });
  };
  await falar("8h", quarta + 8 * h, 60);
  await falar("17h59", quarta + 18 * h - MIN, 180);
  await falar("sabado", quarta + 3 * DIA + 10 * h, 300);
  await falar("7h59", quarta + 8 * h - MIN, 9_000);
  await falar("18h", quarta + 18 * h, 9_000);
  await falar("domingo", quarta + 4 * DIA + 10 * h, 9_000);
  await falar("um-dia-depois", quarta + 9 * h, 90_000);
  await falar("nunca", quarta + 9 * h, null);
  const c = (await relatorioDaJornada(l.id, x1(quarta, agora))).conversas!;
  assert.deepEqual([c.conversas, c.respondidas, c.semResposta, c.mediana], [8, 3, 2, 180]);
});

test("ficha: quando chamou, em que número, em quanto tempo; esquecer apaga tudo e o anúncio fica só na conta", { skip: PULAR }, async () => {
  const l = await abrirLoja();
  await criarCodigo(l, "4N7C1");
  const fone = telefoneNovo();
  await mandar(l, { contato: "f", fone, texto: "(4N7C1)", em: agora - 3 * DIA });
  await mandar(l, { contato: "f", fone, em: agora - 3 * DIA + 5 * MIN, saiu: true });
  const pessoa = (await donaDo(l, fone))!;
  const ficha = (await fichaDaPessoa(l.id, pessoa))!;
  assert.deepEqual(ficha.conversas.map((c) => ({ ...c, em: Date.parse(c.em) })), [{ em: agora - 3 * DIA, numero: l.chave, resposta: 300, semResposta: false }]);
  assert.deepEqual([ficha.codigos, ficha.aparelhos, ficha.visitas.map((v) => v.superficie)], [[], [], ["whatsapp"]]);
  // Outra pessoa que se junta leva a conversa.
  const segunda = await rpc<string>("journey_identify", { p_tenant: l.id, p_visitante: null, p_visita: null, p_chaves: [{ tipo: "telefone", valor: telefoneNovo() }], p_via: "bling", p_lead: null, p_quando: iso(agora) });
  await rpc("journey_merge", { p_tenant: l.id, p_fica: segunda, p_sai: pessoa });
  assert.equal((await fichaDaPessoa(l.id, segunda))!.conversas.length, 1);

  assert.equal(await esquecerPessoa(l.id, segunda), true);
  assert.deepEqual(await conversas(l, "f"), []);
  const [v] = await visitas(l, { surface: "whatsapp" });
  assert.deepEqual([v.person_id, v.campaign], [null, "Natal"]);
  const chaves = async () => (await db().from("journey_keys").select("kind").eq("tenant_id", l.id)).data!.length;
  assert.equal(await chaves(), 0);
  assert.equal(((await certo(db().from("journey_visitors").select("code").eq("tenant_id", l.id))) as { code: string }[]).every((g) => g.code === "ZZZZZ"), true, "a visita de anúncio não ganha outro navegador");
  // O provedor repete o aviso de antes: nada volta. Mensagem nova é vontade dela.
  await mandar(l, { contato: "f", fone, texto: "(4N7C1)", em: agora - 3 * DIA });
  assert.deepEqual([await chaves(), await conversas(l, "f"), (await visitas(l, {})).length], [0, [], 1]);
  await mandar(l, { contato: "f", fone, texto: "(4N7C1)", em: Date.now() + MIN });
  assert.equal((await conversas(l, "f")).length, 1);
});

test("esquecer e ligar ao mesmo tempo: a pessoa não volta sem conversa", { skip: PULAR }, async () => {
  const l = await abrirLoja();
  await criarCodigo(l, "4N7C1");
  for (let i = 0; i < 12; i += 1) {
    const fone = telefoneNovo();
    const dita = { contato: `corrida-${i}`, fone, texto: "(4N7C1)", em: agora - DIA };
    await mandar(l, dita);
    const pessoa = (await donaDo(l, fone))!;
    await Promise.all([esquecerPessoa(l.id, pessoa), mandar(l, dita), mandar(l, dita)]);
    assert.deepEqual([await donaDo(l, fone), (await conversas(l, dita.contato)).length], [null, 0], `volta ${i}`);
  }
});

test("200 avisos juntos de uma loja: nenhum se perde nem se repete, e o texto não está em lugar nenhum", { skip: PULAR }, async () => {
  const l = await abrirLoja();
  await criarCodigo(l, "4N7C1");
  const segredo = `abacaxi-roxo-${RUN}`;
  const escrito: string[] = [];
  const saidas: string[] = [];
  const niveis = (["log", "info", "warn", "error"] as const).map((n) => mock.method(console, n, (...a: unknown[]) => { escrito.push(a.map(String).join(" ")); }));
  const deVerdade = globalThis.fetch;
  const rede = mock.method(globalThis, "fetch", (async (alvo: RequestInfo | URL, init?: RequestInit) => {
    saidas.push(`${alvo instanceof Request ? alvo.url : alvo} ${String(init?.body ?? "")}`);
    return deVerdade(alvo, init);
  }) as typeof fetch);
  const fones = Array.from({ length: 50 }, telefoneNovo);
  // Cinquenta conversas de anúncio, cada uma com quatro avisos: a mensagem, ela repetida, outra e a resposta.
  const avisos = fones.flatMap((fone, i): Dita[] => {
    const base = { contato: `r-${i}`, fone };
    return [
      { ...base, texto: `${segredo} (4N7C1)`, em: agora - 60 * MIN }, { ...base, texto: `${segredo} (4N7C1)`, em: agora - 60 * MIN },
      { ...base, texto: segredo, em: agora - 55 * MIN }, { ...base, texto: segredo, em: agora - 50 * MIN, saiu: true },
    ];
  });
  const comeco = Date.now();
  try {
    for (let i = 0; i < avisos.length; i += 25) await Promise.all(avisos.slice(i, i + 25).map((d) => mandar(l, d)));
  } finally {
    rede.mock.restore();
    for (const n of niveis) n.mock.restore();
  }
  const levou = Date.now() - comeco;
  assert.ok(levou < 60_000, `200 avisos em ${levou} ms`);
  assert.deepEqual(escrito, []);
  const talks = (await certo(db().from("journey_talks").select("*").eq("tenant_id", l.id))) as { person_id: string; visit_id: string; first_reply_seconds: number }[];
  assert.equal(talks.length, 50);
  assert.ok(talks.every((t) => t.person_id && t.visit_id && t.first_reply_seconds === 600));
  assert.deepEqual([(await visitas(l, { surface: "whatsapp" })).length, await pessoas(l)], [50, 50]);
  assert.ok(!saidas.join("\n").includes("abacaxi"));

  const base = process.env.SUPABASE_URL!.replace(/\/$/, "");
  const chave = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  const cabecalhos = { apikey: chave, authorization: `Bearer ${chave}` };
  const { definitions } = (await (await fetch(`${base}/rest/v1/`, { headers: cabecalhos })).json()) as { definitions: Record<string, { properties: Record<string, unknown> }> };
  const lidas = await Promise.all(Object.entries(definitions).map(async ([tabela, { properties }]) => {
    const r = await fetch(`${base}/rest/v1/${tabela}?select=*${"tenant_id" in properties ? `&tenant_id=eq.${l.id}` : ""}&limit=1000`, { headers: cabecalhos });
    const texto = await r.text();
    assert.ok(!texto.includes("abacaxi"), `a mensagem está em ${tabela}`);
    return r.ok;
  }));
  assert.ok(lidas.filter(Boolean).length > 80);
});
