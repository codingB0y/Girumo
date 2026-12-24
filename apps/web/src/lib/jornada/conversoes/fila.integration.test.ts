import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import type { CapiEvent } from "@/lib/campaigns/meta-capi";
import { novaChave } from "@/lib/jornada/codigo";
import { sha256Hex } from "@/lib/meta/dados-do-cliente";
import { colher, enfileirar, pegar } from "@/lib/stores/jornada-conversoes";
import { gravarVenda } from "@/lib/stores/jornada-vendas";
import { esquecer, gravarPacote, guardarResposta, identificar, type CorpoDaIngestao } from "@/lib/stores/jornada-visitas";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import type { Conversoes } from "./config";
import type { Plataforma } from "./decidir";
import { DEPS_DO_ENVIO, esvaziarFila, type DepsDoEnvio } from "./enviar";
import type { EventoDoGoogle } from "./google";

/**
 * A fila contra o banco de verdade (dev ou o local do PR), em duas lojas descartáveis com o mesmo telefone. A Meta e o Google
 * são de mentira: o que se prova é o que chegaria a eles.
 */

const LIGADO = Boolean(process.env.E2E_TENANT_ID);
const EM_PRODUCAO = (process.env.SUPABASE_URL ?? "").includes("nidoatbxaylrkcgbszns");
const RUN = randomUUID().slice(0, 8);
const HORA = 3_600_000;
const TELEFONE = "+5511912340001";
const PIXEL = "123456789";
const TODAS: Plataforma[] = ["meta", "google"];
const LIGADA: Conversoes = { yampi_ja_avisa: { meta: false, google: false }, meta_campaign_id: null, google: { account_id: "1234567890", contato_bom: "11", venda: "22" } };

let [a, b] = ["", ""];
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
const chave = () => novaChave((n) => crypto.getRandomValues(new Uint8Array(n)));
const antes = (horas: number) => new Date(Date.now() - horas * HORA);

type LinhaCrua = { event: string; platform: string; event_key: string; status: string; reason: string | null; sale_id: string | null; person_id: string | null; next_at: string | null; value: number | null };
const filaDe = (loja: string) => certo(db().from("conversion_outbox").select("*").eq("tenant_id", loja).order("event_key").order("platform")) as unknown as Promise<LinhaCrua[]>;
const limpar = async (loja: string) => {
  await certo(db().from("conversion_outbox").delete().eq("tenant_id", loja));
  await certo(db().from("journey_sales").delete().eq("tenant_id", loja));
};

/** Um navegador com uma visita e, com telefone, a pessoa dele. */
async function visitar(loja: string, m: { telefone?: string; consent?: CorpoDaIngestao["consent"]; entry?: object; sacola?: boolean } = {}) {
  const [visitante, visita] = [chave(), chave()];
  const at = antes(3).toISOString();
  const g = await gravarPacote(loja, {
    visitor_key: visitante, visit_key: visita, at, device: "celular", consent: m.consent ?? "sem_resposta", consent_version: m.consent ? 1 : null, origin: "etiqueta",
    surface: "site", city: null, region: null, pages: [],
    entry: m.entry ? ({ landing_host: "loja-exemplo.com.br", landing_path: "/", channel: "Google", kind: "pago", ...m.entry } as never) : null,
    events: m.sacola ? [{ event_key: randomUUID().slice(0, 16), kind: "sacola", at, host: "loja-exemplo.com.br", path: "/", label: null, product: "x", value: 1 }] : [],
  });
  const pessoa = m.telefone
    ? await identificar(loja, { visitante, visita, chaves: [{ tipo: "telefone", valor: m.telefone.slice(3, 5) + m.telefone.slice(-8) }], via: "formulario", leadId: null, quando: antes(2) })
    : null;
  return { visitanteId: g.visitanteId, pessoa };
}
const daYampi = (loja: string, id: string, m: Partial<Parameters<typeof gravarVenda>[1]> = {}) =>
  gravarVenda(loja, { fonte: { yampiOrderId: id, numero: `N${id}`, em: new Date() }, situacao: "paga", em: antes(1), valor: 100, telefone: TELEFONE, ...m });

function plataformas(muda: Partial<DepsDoEnvio> = {}) {
  const meta: CapiEvent[] = [];
  const google: EventoDoGoogle[] = [];
  const deps: DepsDoEnvio = {
    ...DEPS_DO_ENVIO,
    credencial: async () => ({ tipo: "loja", token: "tk", loginConta: null, selo: "selo" }),
    meta: async (p) => { assert.equal(p.pixelId, PIXEL); meta.push(...p.payload.data); return { ok: true }; },
    google: async (corpo) => { google.push(...(corpo as { events: EventoDoGoogle[] }).events); return { ok: true, requestId: null }; },
    ...muda,
  };
  const rodada = async (loja: string, conversoes = LIGADA, semBling = true) => {
    await colher(loja, { desde: antes(24), plataformas: TODAS, semBling, pessoaId: null, limite: 200 });
    return esvaziarFila(loja, { conversoes, plataformas: TODAS, acabou: () => false }, deps);
  };
  return { meta, google, deps, rodada };
}

before(async () => {
  if (!LIGADO || EM_PRODUCAO) return;
  for (const nome of ["a", "b"]) {
    const id = randomUUID();
    await certo(db().from("organizations").insert({ id, tenant_id: id, name: `Loja Exemplo ${nome}`, slug: `conv-${RUN}-${nome}` }));
    await certo(db().from("journey_sites").insert({ tenant_id: id, site_key: `gs_${sha256Hex(id).slice(0, 16)}` }));
    await certo(db().from("campaign_groups").insert({
      tenant_id: id, name: "Campanha", slug: `conv-${RUN}-${nome}`, metadata: { settings: { integracoes: { meta: { pixel_id: PIXEL, capi_token: "t".repeat(60), evento: "Lead" } } } },
    }));
    if (nome === "a") a = id; else b = id;
  }
});
after(async () => {
  for (const id of [a, b]) if (id) await db().from("organizations").delete().eq("id", id);
});

test("a mesma venda por três caminhos sai uma vez em cada plataforma, com o clique e o telefone dela", async () => {
  if (pular()) return;
  await visitar(a, { telefone: TELEFONE, entry: { gclid: "Cj0daVisita", fbc: "fb.1.1.clique", fbp: "fb.1.1.nav" } });
  const p = plataformas();
  const { pessoa } = { pessoa: (await certo(db().from("journey_keys").select("person_id").eq("tenant_id", a).eq("value", "1112340001").single()) as unknown as { person_id: string }).person_id };
  await daYampi(a, "1", { pessoaId: pessoa });
  await p.rodada(a);
  await gravarVenda(a, { fonte: { blingOrderId: 71 }, situacao: "paga", em: antes(1), valor: 100, telefone: TELEFONE });
  await p.rodada(a);
  await daYampi(a, "1", { pessoaId: pessoa });
  await p.rodada(a);
  assert.deepEqual(p.meta.map((e) => [e.event_name, e.event_id, e.custom_data.value, e.user_data.fbc, e.user_data.fbp]), [["Purchase", "yampi-N1", 100, "fb.1.1.clique", "fb.1.1.nav"]]);
  assert.ok(p.meta[0].user_data.ph?.includes(sha256Hex("5511912340001")));
  assert.deepEqual(p.google.map((e) => [e.transactionId, e.conversionValue, e.adIdentifiers?.gclid]), [["yampi-N1", 100, "Cj0daVisita"]]);
  assert.ok(p.google[0].userData?.userIdentifiers.some((u) => "phoneNumber" in u && u.phoneNumber === sha256Hex("+5511912340001")));
  const linhas = await filaDe(a);
  assert.deepEqual(linhas.map((l) => [l.event_key, l.platform, l.status]), [["yampi-N1", "google", "enviado"], ["yampi-N1", "meta", "enviado"]]);
  // Nada da pessoa fica escrito na fila.
  assert.doesNotMatch(JSON.stringify(linhas), /12340001|Cj0daVisita|fb\.1|[0-9a-f]{64}/);
  // Cancelada: só o Google, com zero, uma vez.
  await gravarVenda(a, { fonte: { blingOrderId: 71 }, situacao: "cancelada" });
  await p.rodada(a);
  await p.rodada(a);
  assert.deepEqual([p.meta.length, p.google.slice(1).map((e) => [e.transactionId, e.conversionValue])], [1, [["yampi-N1", 0]]]);
  assert.deepEqual((await filaDe(a)).map((l) => [l.platform, l.status, l.reason, Number(l.value)]), [["google", "enviado", "cancelada", 0], ["meta", "enviado", "cancelada", 100]]);
  await limpar(a);
});

test("só medir num aparelho segura a venda que chega pelo Bling, com aviso e sem; a outra loja, com o mesmo telefone, manda", async () => {
  if (pular()) return;
  await visitar(a, { telefone: TELEFONE, consent: "pode" });
  await visitar(a, { telefone: TELEFONE, consent: "so_medir" });
  await gravarVenda(a, { fonte: { blingOrderId: 72 }, situacao: "paga", em: antes(1), valor: 80, telefone: TELEFONE });
  await gravarVenda(b, { fonte: { blingOrderId: 72 }, situacao: "paga", em: antes(1), valor: 80, telefone: TELEFONE });
  const p = plataformas();
  await Promise.all([p.rodada(a), p.rodada(b)]);
  assert.deepEqual((await filaDe(a)).map((l) => [l.platform, l.status, l.reason]), [["google", "pulado", "sem_permissao"]]);
  assert.deepEqual((await filaDe(b)).map((l) => [l.platform, l.status]), [["google", "enviado"]]);
  assert.equal(p.google.length, 1);
  await limpar(a);
  await limpar(b);
});

test("sem_permissao volta quando a pessoa responde pode à versão atual", async () => {
  if (pular()) return;
  await certo(db().from("journey_sites").update({ consent: { modo: "aviso", versao: 1, sem_visita: true } }).eq("tenant_id", b));
  const { pessoa } = await visitar(b, { telefone: "+5511912340005" });
  await gravarVenda(b, { fonte: { blingOrderId: 73 }, situacao: "paga", em: antes(1), valor: 50, telefone: "+5511912340005", pessoaId: pessoa });
  const p = plataformas();
  await p.rodada(b);
  assert.deepEqual((await filaDe(b)).map((l) => [l.status, l.reason]), [["pulado", "sem_permissao"]]);
  await visitar(b, { telefone: "+5511912340005", consent: "pode" });
  await certo(db().from("conversion_outbox").update({ next_at: antes(0).toISOString() }).eq("tenant_id", b).eq("status", "pulado"));
  await p.rodada(b);
  assert.deepEqual((await filaDe(b)).filter((l) => l.event === "venda").map((l) => l.status), ["enviado"]);
  assert.deepEqual(p.google[0].consent, { adUserData: "CONSENT_GRANTED", adPersonalization: "CONSENT_GRANTED" });
  await certo(db().from("journey_sites").update({ consent: { modo: "sem_aviso", versao: 1, sem_visita: true } }).eq("tenant_id", b));
  await limpar(b);
});

test("duas rodadas ao mesmo tempo não mandam nada em dobro", async () => {
  if (pular()) return;
  const vendas = Array.from({ length: 80 }, (_, i) => i + 1000);
  for (const id of vendas) await gravarVenda(b, { fonte: { blingOrderId: id }, situacao: "paga", em: antes(1), valor: id, telefone: `+55119123${id + 10_000}` });
  const p = plataformas({ google: async (corpo) => {
    await new Promise((ok) => setTimeout(ok, 30));
    p.google.push(...(corpo as { events: EventoDoGoogle[] }).events);
    return { ok: true, requestId: null };
  } });
  await Promise.all([p.rodada(b), p.rodada(b), p.rodada(b)]);
  const chaves = p.google.map((e) => e.transactionId);
  assert.deepEqual([chaves.length, new Set(chaves).size], [vendas.length, vendas.length]);
  await limpar(b);
});

test("esquecida: o que não saiu some, o cadastro marcado não empresta clique, e nada mais sai", async () => {
  if (pular()) return;
  const telefone = "+5511912340009";
  const { pessoa } = await visitar(b, { telefone, sacola: true });
  assert.ok(pessoa);
  await certo(db().from("site_captures").insert({ tenant_id: b, event_id: `e-${RUN}`, whatsapp: telefone, fbc: "fb.1.1.doCadastro", fbp: "fb.1.1.doCadastro" }));
  assert.equal((await colher(b, { desde: antes(24), plataformas: TODAS, semBling: true, pessoaId: pessoa, limite: 10 })).length, 2);
  await esquecer(b, pessoa);
  assert.deepEqual(await filaDe(b), []);
  await gravarVenda(b, { fonte: { blingOrderId: 74 }, situacao: "paga", em: antes(1), valor: 60, telefone });
  // Compra nova depois de esquecida: sai, sem nada do que ficou para trás.
  const p = plataformas();
  await enfileirar(b, [{ evento: "venda", plataforma: "meta", chave: "bling-74", em: antes(1), vendaId: (await certo(db().from("journey_sales").select("id").eq("tenant_id", b).eq("bling_order_id", 74).single()) as unknown as { id: string }).id, valor: 60 }]);
  await esvaziarFila(b, { conversoes: LIGADA, plataformas: ["meta"], acabou: () => false }, p.deps);
  assert.deepEqual(p.meta.map((e) => [e.event_id, e.user_data.fbc, e.user_data.fbp]), [["bling-74", undefined, undefined]]);
  await limpar(b);
});

test("quem morreu entre mandar e gravar: a linha volta com a mesma chave", async () => {
  if (pular()) return;
  await gravarVenda(b, { fonte: { blingOrderId: 75 }, situacao: "paga", em: antes(1), valor: 70, telefone: "+5511912340011" });
  await colher(b, { desde: antes(24), plataformas: ["google"], semBling: false, pessoaId: null, limite: 10 });
  const [presa] = await pegar(b, ["google"], 10, null);
  assert.equal(presa.chave, "bling-75");
  assert.deepEqual(await pegar(b, ["google"], 10, null), []);
  await certo(db().from("conversion_outbox").update({ next_at: antes(0).toISOString() }).eq("tenant_id", b));
  const p = plataformas();
  await p.rodada(b);
  assert.deepEqual(p.google.map((e) => e.transactionId), ["bling-75"]);
  await limpar(b);
});

test("celular dividido: quem disse só medir continua protegida depois de outra pessoa entrar no mesmo navegador", async () => {
  if (pular()) return;
  const [p1, p2] = ["+5511912340021", "+5511912340022"];
  const [visitante, visita] = [chave(), chave()];
  const pacote: CorpoDaIngestao = {
    visitor_key: visitante, visit_key: visita, at: antes(3).toISOString(), device: "celular", consent: "so_medir", consent_version: 1, origin: "etiqueta", surface: "site",
    city: null, region: null, pages: [], entry: null, events: [{ event_key: randomUUID().slice(0, 16), kind: "sacola", at: antes(3).toISOString(), host: "loja-exemplo.com.br", path: "/", label: null, product: "x", value: 1 }],
  };
  await gravarPacote(b, pacote);
  const quem = (t: string, v: string) => identificar(b, { visitante, visita: v, chaves: [{ tipo: "telefone", valor: t.slice(3, 5) + t.slice(-8) }], via: "formulario", leadId: null, quando: antes(2) });
  await quem(p1, visita);
  const outra = chave();
  await gravarPacote(b, { ...pacote, visit_key: outra, consent: "sem_resposta", consent_version: null, events: [], at: antes(1).toISOString() });
  await quem(p2, outra);
  await gravarVenda(b, { fonte: { blingOrderId: 81 }, situacao: "paga", em: antes(1), valor: 40, telefone: p1 });
  const p = plataformas();
  await p.rodada(b);
  assert.deepEqual([p.meta, p.google], [[], []]);
  const linhas = await filaDe(b);
  assert.ok(linhas.length >= 3 && linhas.every((l) => l.status === "pulado" && l.reason === "sem_permissao"), JSON.stringify(linhas.map((l) => [l.event_key, l.status, l.reason])));
  await limpar(b);
});

test("cadastro sem o cookie da visita: o só medir fica com a pessoa, uma vez, e vale para a venda dela", async () => {
  if (pular()) return;
  const telefone = "+5511912340031";
  const pessoa = await identificar(b, { visitante: null, visita: null, chaves: [{ tipo: "telefone", valor: "1112340031" }], via: "formulario", leadId: null, quando: antes(1) });
  assert.ok(pessoa);
  for (let i = 0; i < 2; i++) await guardarResposta(b, pessoa, { resposta: "so_medir", versao: 1, quando: antes(1) });
  const navegadores = (await certo(db().from("journey_visitors").select("consent").eq("tenant_id", b).eq("person_id", pessoa))) as unknown as { consent: string }[];
  assert.deepEqual(navegadores, [{ consent: "so_medir" }]);
  await gravarVenda(b, { fonte: { blingOrderId: 82 }, situacao: "paga", em: antes(1), valor: 41, telefone });
  const p = plataformas();
  await p.rodada(b);
  assert.deepEqual([p.google.length, (await filaDe(b)).filter((l) => l.event_key === "bling-82").map((l) => l.reason)], [0, ["sem_permissao"]]);
  await limpar(b);
});

test("venda à mão apagada em Vendas vai a zero no Google", async () => {
  if (pular()) return;
  const [o] = (await certo(db().from("orders").insert({ tenant_id: b, phone: "+5511912340041", value: 90, source: "manual", created_at: antes(1).toISOString() }).select("id"))) as unknown as { id: string }[];
  await gravarVenda(b, { fonte: { orderId: o.id }, situacao: "paga", em: antes(1), valor: 90, telefone: "+5511912340041" });
  const p = plataformas();
  await p.rodada(b);
  await certo(db().from("orders").delete().eq("tenant_id", b).eq("id", o.id));
  await p.rodada(b);
  await p.rodada(b);
  assert.deepEqual(p.google.map((e) => e.conversionValue), [90, 0]);
  await limpar(b);
});
