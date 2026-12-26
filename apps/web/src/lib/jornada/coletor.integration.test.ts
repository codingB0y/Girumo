import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { novaChave } from "@/lib/jornada/codigo";
import { sha256Hex } from "@/lib/meta/dados-do-cliente";
import * as sites from "@/lib/stores/jornada-sites";
import * as visitas from "@/lib/stores/jornada-visitas";
import { ultimoCadastroDaPessoa } from "@/lib/stores/site-captures";
import { setJourneyEnabled } from "@/lib/stores/tenant-settings";
import { gravarAvisoDesligado } from "@/test/aviso-desligado";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { receberContato, receberPacote, type DepsDoColetor } from "./coletor";

/**
 * O coletor de ponta a ponta contra o Supabase de DEV, em duas lojas descartáveis criadas aqui e apagadas no fim: as
 * rotas, as stores e as funções do banco de verdade. Só o teto e o `after()` são trocados.
 */

const LIGADO = Boolean(process.env.E2E_TENANT_ID);
const EM_PRODUCAO = (process.env.SUPABASE_URL ?? "").includes("nidoatbxaylrkcgbszns");
const RUN = randomUUID().slice(0, 8);
const HOST = `loja-exemplo-${RUN}.com.br`;
const TELEFONE = "+5511900000000";
const EMAIL = "cliente@exemplo.com.br";
const DIA = 24 * 3_600_000;

let loja = "";
let outra = "";

function pular(): boolean {
  if (EM_PRODUCAO) {
    console.log("SUPABASE_URL é de produção — teste de integração pulado");
    return true;
  }
  if (!LIGADO) {
    console.log("E2E_TENANT_ID ausente — teste de integração pulado");
    return true;
  }
  return false;
}

async function inserir(tabela: string, linhas: Record<string, unknown>[]): Promise<{ id: string }[]> {
  const { data, error } = await getSupabaseAdmin().from(tabela).insert(linhas).select("id");
  if (error) throw new Error(`${tabela}: ${error.message}`);
  return data as { id: string }[];
}

async function ler(tabela: string, colunas: string, tenant: string): Promise<Record<string, unknown>[]> {
  const { data, error } = await getSupabaseAdmin().from(tabela).select(colunas).eq("tenant_id", tenant).limit(100);
  if (error) throw new Error(`${tabela}: ${error.message}`);
  return data as unknown as Record<string, unknown>[];
}

const chave = () => novaChave((n) => crypto.getRandomValues(new Uint8Array(n)));

/** Manda e espera o que ficaria para depois da resposta. */
async function mandar(rota: typeof receberPacote, corpo: unknown, limitar: DepsDoColetor["limitar"] = async () => false): Promise<void> {
  const tarefas: Promise<unknown>[] = [];
  const deps: DepsDoColetor = {
    comBanco: () => true,
    agora: () => new Date(),
    limitar,
    lojaPelaChave: sites.lojaPelaChave,
    origemAutorizadaNaLoja: sites.origemAutorizadaNaLoja,
    enderecosDaLoja: sites.enderecosDaLoja,
    formulariosLigados: sites.formulariosLigados,
    navegadorPelaChave: visitas.navegadorPelaChave,
    gravarPacote: visitas.gravarPacote,
    respostaDoVisitante: visitas.respostaDoVisitante,
    identificar: visitas.identificar,
    origemParaCadastro: visitas.origemParaCadastro,
    gravarCadastroDoFormulario: visitas.gravarCadastroDoFormulario,
    juntarCadastroRepetido: visitas.juntarCadastroRepetido,
    conversaoNaHora: async () => {},
    depois: (t) => void tarefas.push(t()),
  };
  const r = await rota(
    new Request("https://www.girumo.com.br/api/p/j", {
      method: "POST",
      headers: { origin: `https://${HOST}`, "user-agent": "Mozilla/5.0 (Linux; Android 15) Chrome/140.0 Mobile Safari/537.36", "content-type": "text/plain" },
      body: JSON.stringify(corpo),
    }),
    deps,
  );
  assert.equal(r.status, 204);
  await Promise.all(tarefas);
}

const evento = (muda: Record<string, unknown> = {}) => ({ i: randomUUID().replace(/-/g, "").slice(0, 16), t: "pagina", a: Date.now(), h: HOST, p: "/contato", ...muda });

before(async () => {
  if (pular()) return;
  const [a, b] = await inserir("organizations", [
    { name: `jornadatest ${RUN}`, slug: `jornadatest-${RUN}` },
    { name: `jornadatest outra ${RUN}`, slug: `jornadatest-outra-${RUN}` },
  ]);
  loja = a.id;
  outra = b.id;
  await setJourneyEnabled(loja, true);
});

after(async () => {
  if (pular()) return;
  // organizations leva o resto junto (on delete cascade).
  const ids = [loja, outra].filter(Boolean);
  const { error } = await getSupabaseAdmin().from("organizations").delete().in("id", ids);
  if (error) throw new Error(`limpeza incompleta: ${error.message}`);
});

test("duas primeiras leituras ao mesmo tempo dão a mesma chave", { skip: pular() }, async () => {
  const lidos = await Promise.all(Array.from({ length: 6 }, () => sites.lerSite(loja)));
  assert.equal(new Set(lidos.map((s) => s.chave)).size, 1);
  assert.equal((await ler("journey_sites", "site_key", loja)).length, 1);
});

test("visita, formulário e pessoa; repetir não duplica; o anúncio do cadastro antigo continua com a venda", { skip: pular() }, async () => {
  await gravarAvisoDesligado(getSupabaseAdmin(), loja);
  const site = await sites.salvarSite(loja, { dominios: [HOST] });
  await sites.lerSite(outra);
  const ontem = new Date(Date.now() - DIA).toISOString();
  const antigo = { event_id: `antigo-${RUN}`, whatsapp: TELEFONE, created_at: ontem, utm_source: "ig", utm_medium: "paid", utm_campaign: "Campanha Exemplo", utm_content: "Anúncio 1", fbp: "fb.1.1.1" };
  await inserir("site_captures", [{ tenant_id: loja, ...antigo }]);
  // O mesmo telefone na outra loja, com outra campanha: nunca pode aparecer aqui.
  await inserir("site_captures", [{ tenant_id: outra, ...antigo, created_at: new Date().toISOString(), utm_campaign: "Da outra loja" }]);

  const g = chave();
  const s = chave();
  const base = { v: 1, k: site.chave, g, s, c: 0 };
  const pacote = { ...base, d: "c", o: { w: "site", h: HOST, p: "/contato" }, e: [evento(), evento({ t: "form" })] };
  // Volta pela busca, sem campanha: também não pode tirar a venda do anúncio.
  const organica = { ...base, s: chave(), d: "c", o: { w: "site", h: HOST, p: "/contato", r: "www.google.com" }, e: [evento()] };
  await mandar(receberPacote, pacote);
  await mandar(receberPacote, pacote);
  const [visita] = await ler("journey_visits", "channel, kind, did, person_id, origin", loja);
  assert.deepEqual(visita, { channel: "Direto", kind: "direto", did: ["form", "pagina"], person_id: null, origin: "etiqueta" });
  assert.equal((await ler("journey_events", "event_key", loja)).length, 2);
  assert.deepEqual(await ler("journey_pages", "host, path, form", loja), [{ host: HOST, path: "/contato", form: "achado" }]);

  // Página achada e não ligada: o envio não vira nada.
  const contato = { ...base, i: `envio${RUN}000`, h: HOST, p: "/contato", t: "(11) 90000-0000", m: EMAIL, n: "Cliente Exemplo" };
  assert.equal(contato.i.length, 16);
  await mandar(receberContato, contato);
  assert.equal((await ler("journey_people", "id", loja)).length, 0);

  const { error } = await getSupabaseAdmin().from("journey_pages").update({ form: "ligado" }).eq("tenant_id", loja).eq("host", HOST);
  assert.equal(error, null);
  await mandar(receberContato, contato);
  await mandar(receberContato, contato);
  await mandar(receberPacote, organica);
  await mandar(receberContato, { ...contato, s: organica.s, i: `envio${RUN}001` });

  const novos = (await ler("site_captures", "source, event_id, whatsapp, utm_campaign, utm_content, fbp", loja)).filter((c) => c.source === "form");
  const esperado = { source: "form", whatsapp: TELEFONE, utm_campaign: "Campanha Exemplo", utm_content: "Anúncio 1", fbp: "fb.1.1.1" };
  assert.deepEqual(novos.sort((x, y) => String(x.event_id).localeCompare(String(y.event_id))), [
    { ...esperado, event_id: contato.i },
    { ...esperado, event_id: `envio${RUN}001` },
  ]);
  const chaves = (await ler("journey_keys", "kind, value", loja)).sort((x, y) => String(x.kind).localeCompare(String(y.kind)));
  assert.deepEqual(chaves, [{ kind: "email", value: sha256Hex(EMAIL) }, { kind: "telefone", value: "1100000000" }]);
  const depois = await ler("journey_visits", "person_id, person_via", loja);
  assert.equal(depois.length, 2);
  assert.ok(depois[0].person_id && depois[0].person_id === depois[1].person_id);
  assert.ok(depois.every((v) => v.person_via === "formulario"));

  // A venda depois do formulário: os dois relatórios de hoje dão a origem do cadastro antigo.
  await inserir("orders", [{ tenant_id: loja, phone: "5511900000000", value: 100, created_at: new Date(Date.now() + 1000).toISOString() }]);
  const daVenda = await ultimoCadastroDaPessoa(loja, { phoneKey: "1100000000", emailHashes: [] }, new Date(Date.now() + 1000));
  assert.deepEqual([daVenda?.utmCampaign, daVenda?.utmContent], ["Campanha Exemplo", "Anúncio 1"]);
  const dia = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const { data, error: erro } = await getSupabaseAdmin().rpc("attribution_report", { p_tenant: loja, p_de: dia(Date.now() - 3 * DIA), p_ate: dia(Date.now() + DIA) });
  assert.equal(erro, null);
  const linhas = (data as { linhas: { nivel: string; campanha: string | null; pedidos: number }[] }).linhas.filter((l) => l.nivel === "campanha");
  assert.deepEqual(linhas.map((l) => [l.campanha, l.pedidos]), [["Campanha Exemplo", 1]]);

  // A outra loja não ganhou nada.
  for (const t of ["journey_visitors", "journey_visits", "journey_people"]) assert.equal((await ler(t, "id", outra)).length, 0, t);
});

test("achar o visitante pelo código e pelo fbp, só na loja dele; a última visita não direta dá a origem", { skip: pular() }, async () => {
  const site = await sites.lerSite(loja);
  const g = chave();
  const s = chave();
  await mandar(receberPacote, {
    v: 1, k: site.chave, g, s, c: 0, d: "c",
    o: { w: "site", h: HOST, p: "/vip", r: "l.instagram.com", u: { s: "ig", m: "paid", c: "Campanha Nova" }, x: { fbp: `fb.1.1.${RUN}` } },
    e: [evento({ p: "/vip" }), evento({ t: "whatsapp", p: "/vip" })],
  });
  const agora = new Date(Date.now() + 1000);
  const porCodigo = await visitas.visitantePeloCodigo(loja, g.slice(0, 5), agora);
  assert.deepEqual([porCodigo?.visitante, porCodigo?.visita], [g, s]);
  assert.deepEqual(await visitas.visitantePeloFbp(loja, `fb.1.1.${RUN}`, agora), porCodigo);
  assert.equal(await visitas.visitantePeloCodigo(outra, g.slice(0, 5), agora), null);
  assert.equal(await visitas.visitantePeloFbp(outra, `fb.1.1.${RUN}`, agora), null);
  const origem = await visitas.origemParaCadastro(loja, g);
  assert.deepEqual([origem?.utm.campaign, origem?.pagina, origem?.fbp], ["Campanha Nova", `https://${HOST}/vip`, `fb.1.1.${RUN}`]);
  assert.equal(await visitas.origemParaCadastro(outra, g), null);
});

test("o servidor da loja e o formulário mandam o mesmo telefone: um cadastro só, nas duas ordens", { skip: pular() }, async () => {
  await gravarAvisoDesligado(getSupabaseAdmin(), loja);
  const site = await sites.lerSite(loja);
  const enviar = (i: string, numero: string) =>
    mandar(receberContato, { v: 1, k: site.chave, g: chave(), s: chave(), c: 0, i, h: HOST, p: "/contato", t: numero, o: { w: "site", h: HOST, p: "/contato", u: { s: "ig", m: "paid", c: "Do formulário" } } });
  const doServidor = (event_id: string, whatsapp: string) => inserir("site_captures", [{ tenant_id: loja, event_id, whatsapp, fbp: "fb.1.1.site" }]);
  const linhas = async (whatsapp: string) =>
    (await ler("site_captures", "source, whatsapp, utm_campaign, fbp", loja)).filter((l) => l.whatsapp === whatsapp);
  const esperado = (whatsapp: string) => [{ source: "site", whatsapp, utm_campaign: "Do formulário", fbp: "fb.1.1.site" }];

  await doServidor(`site-antes-${RUN}`, "+5511900000011");
  // O mesmo número na outra loja não junta nem some.
  await inserir("site_captures", [{ tenant_id: outra, event_id: `form-outra-${RUN}`, whatsapp: "+5511900000011", source: "form" }]);
  await enviar(`envio${RUN}011`, "(11) 90000-0011");
  assert.deepEqual(await linhas("+5511900000011"), esperado("+5511900000011"));

  await enviar(`envio${RUN}012`, "(11) 90000-0012");
  assert.equal((await linhas("+5511900000012"))[0].source, "form");
  await doServidor(`site-depois-${RUN}`, "+5511900000012");
  await visitas.juntarCadastroRepetido(loja, "+5511900000012", async () => false);
  assert.deepEqual(await linhas("+5511900000012"), esperado("+5511900000012"));

  // Quem disse "só medir": a linha que fica não leva cookie, venha ela antes ou depois.
  await doServidor(`site-so-medir-${RUN}`, "+5511900000013");
  await mandar(receberContato, { v: 1, k: site.chave, g: chave(), s: chave(), c: 2, i: `envio${RUN}013`, h: HOST, p: "/contato", t: "(11) 90000-0013" });
  assert.deepEqual((await linhas("+5511900000013")).map((l) => [l.source, l.fbp]), [["site", null]]);
  assert.equal((await ler("site_captures", "event_id", outra)).filter((l) => l.event_id === `form-outra-${RUN}`).length, 1);
});

test("teto de visitante novo cheio: o desconhecido não é gravado, e quem já veio segue medido", { skip: pular() }, async () => {
  await gravarAvisoDesligado(getSupabaseAdmin(), loja);
  const site = await sites.salvarSite(loja, { dominios: [HOST] });
  const cheio: DepsDoColetor["limitar"] = async (id) => id.startsWith("jornada-novo-ip:");
  const pacote = () => ({ v: 1, k: site.chave, g: chave(), s: chave(), c: 0, d: "c", e: [evento()] });
  const visitantes = async () => (await ler("journey_visitors", "visitor_key", loja)).map((v) => v.visitor_key);
  const [conhecido, inventado] = [pacote(), pacote()];
  await mandar(receberPacote, conhecido);
  await mandar(receberPacote, inventado, cheio);
  assert.ok((await visitantes()).includes(conhecido.g) && !(await visitantes()).includes(inventado.g));

  const segundo = evento({ t: "clique", l: "Ver mais" });
  await mandar(receberPacote, { ...conhecido, e: [segundo] }, cheio);
  assert.ok((await ler("journey_events", "event_key", loja)).some((e) => e.event_key === segundo.i));
});

test("loja desligada: nada é gravado", { skip: pular() }, async () => {
  const site = await sites.lerSite(outra);
  await sites.salvarSite(outra, { dominios: [HOST] });
  await mandar(receberPacote, { v: 1, k: site.chave, g: chave(), s: chave(), c: 0, d: "c", e: [evento()] });
  assert.equal((await ler("journey_visitors", "id", outra)).length, 0);
});
