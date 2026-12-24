import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import type * as Store from "./jornada-visitas";

/** O cliente real do Supabase contra um PostgREST de mentira: o que se prova é a consulta e a leitura da resposta. */

type Pedido = { metodo: string; caminho: string; url: URL; corpo: Record<string, unknown> | undefined };
const pedidos: Pedido[] = [];
let responder: (p: Pedido) => { status: number; corpo?: unknown } = () => ({ status: 200, corpo: [] });

const postgrest = createServer((req, res) => {
  let bruto = "";
  req.on("data", (parte: Buffer) => (bruto += parte));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://postgrest.falso");
    const p: Pedido = {
      metodo: req.method ?? "",
      caminho: url.pathname.replace("/rest/v1/", ""),
      url,
      corpo: bruto ? (JSON.parse(bruto) as Record<string, unknown>) : undefined,
    };
    pedidos.push(p);
    const { status, corpo } = responder(p);
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json");
    res.end(corpo === undefined ? undefined : JSON.stringify(corpo));
  });
});

let store: typeof Store;
before(async () => {
  await new Promise<void>((pronto) => postgrest.listen(0, "127.0.0.1", pronto));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(postgrest.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
  store = await import("./jornada-visitas");
});
after(() => {
  postgrest.close();
});
beforeEach(() => {
  pedidos.length = 0;
  responder = () => ({ status: 200, corpo: [] });
});

const G = "7k3f2abcdefghjkmnpqrstvwxy";
const S = "9abcdefghjkmnpqrstvwxyz012";
const VISITA = {
  utm_source: "ig",
  utm_medium: "paid",
  utm_campaign: "Campanha Exemplo",
  utm_term: "Conjunto",
  utm_content: "Anúncio 1",
  fbclid: "IwAR0exemplo",
  fbc: "fb.1.1.a",
  fbp: "fb.1.1.b",
  landing_host: "loja-exemplo.com.br",
  landing_path: "/vip",
  referrer_host: "l.instagram.com",
};
const CORPO = { visitor_key: G } as unknown as Store.CorpoDaIngestao;

test("gravarPacote chama journey_ingest com a loja e lê a linha; nulos quando a visita é de outro visitante", async () => {
  responder = () => ({ status: 200, corpo: [{ visit_id: "v1", visitor_id: "g1", person_id: null }] });
  assert.deepEqual(await store.gravarPacote("loja-a", CORPO), { visitaId: "v1", visitanteId: "g1", pessoaId: null });
  assert.equal(pedidos[0].caminho, "rpc/journey_ingest");
  assert.deepEqual(pedidos[0].corpo, { p_tenant: "loja-a", p_corpo: CORPO });
  responder = () => ({ status: 200, corpo: [{ visit_id: null, visitor_id: null, person_id: null }] });
  assert.deepEqual(await store.gravarPacote("loja-a", CORPO), { visitaId: null, visitanteId: null, pessoaId: null });
});

test("identificar passa as chaves e devolve a pessoa, ou null quando nenhuma chave serve", async () => {
  responder = () => ({ status: 200, corpo: "pessoa-1" });
  const quando = new Date("2026-12-24T12:00:00.000Z");
  const i = { visitante: G, visita: S, chaves: [{ tipo: "telefone" as const, valor: "1100000000" }], via: "formulario" as const, leadId: null, quando };
  assert.equal(await store.identificar("loja-a", i), "pessoa-1");
  assert.deepEqual(pedidos[0].corpo, {
    p_tenant: "loja-a",
    p_visitante: G,
    p_visita: S,
    p_chaves: [{ tipo: "telefone", valor: "1100000000" }],
    p_via: "formulario",
    p_lead: null,
    p_quando: quando.toISOString(),
  });
  responder = () => ({ status: 200, corpo: null });
  assert.equal(await store.identificar("loja-a", i), null);
});

test("esquecer chama journey_forget com a loja", async () => {
  responder = () => ({ status: 200, corpo: true });
  assert.equal(await store.esquecer("loja-a", "pessoa-1"), true);
  assert.deepEqual(pedidos[0].corpo, { p_tenant: "loja-a", p_pessoa: "pessoa-1" });
});

test("erro do banco sobe só com o código, nunca com a linha", async () => {
  responder = () => ({ status: 400, corpo: { code: "23514", message: "Failing row contains (+5511900000000)", details: "x" } });
  const chamadas = [
    () => store.gravarPacote("loja-a", CORPO),
    () => store.identificar("loja-a", { visitante: null, visita: null, chaves: [], via: "bling", leadId: null, quando: new Date() }),
    () => store.visitantePeloCodigo("loja-a", "7K3F2", new Date()),
    () => store.visitantePeloFbp("loja-a", "fb.1.1.b", new Date()),
    () => store.origemParaCadastro("loja-a", G),
    () => store.gravarCadastroDoFormulario("loja-a", { eventId: "a".repeat(16), whatsapp: "+5511900000000", pagina: "https://loja-exemplo.com.br/", origem: null }),
  ];
  for (const c of chamadas) {
    await assert.rejects(c(), (e: Error) => /23514/.test(e.message) && !/5511900000000/.test(e.message));
  }
});

test("visitantePeloCodigo: primeiro quem tocou no WhatsApp; sem ninguém, a visita mais recente; sempre com a loja", async () => {
  const ate = new Date("2026-12-24T12:00:00.000Z");
  const linha = (id: string) => ({ id, visit_key: S, visitor_id: "g1", person_id: null });
  responder = (p) => {
    if (p.caminho === "journey_visitors") return { status: 200, corpo: [{ id: "g1", visitor_key: G }] };
    // A segunda pergunta de cada degrau: há outro visitante aqui?
    if (p.url.searchParams.getAll("visitor_id").some((v) => v.startsWith("neq."))) return { status: 200, corpo: [] };
    return { status: 200, corpo: p.url.searchParams.has("whatsapp_at") ? [linha("tocou")] : [linha("recente")] };
  };
  const achado = await store.visitantePeloCodigo("loja-a", "7k3f2", ate);
  assert.deepEqual(achado, { visitanteId: "g1", visitante: G, visitaId: "tocou", visita: S, pessoaId: null });
  assert.ok(pedidos.every((p) => p.url.searchParams.get("tenant_id") === "eq.loja-a"));
  assert.equal(pedidos[0].url.searchParams.get("code"), "eq.7K3F2");
  assert.deepEqual(pedidos[1].url.searchParams.getAll("whatsapp_at"), ["gte.2026-11-24T12:00:00.000Z", "lte.2026-12-24T12:05:00.000Z"]);

  const semToque = responder;
  responder = (p) => (p.url.searchParams.has("whatsapp_at") ? { status: 200, corpo: [] } : semToque(p));
  assert.equal((await store.visitantePeloCodigo("loja-a", "7K3F2", ate))?.visitaId, "recente");

  responder = () => ({ status: 200, corpo: [] });
  assert.equal(await store.visitantePeloCodigo("loja-a", "7K3F2", ate), null);
  pedidos.length = 0;
  assert.equal(await store.visitantePeloCodigo("loja-a", "7K3F2,tenant_id.neq.x", ate), null);
  assert.equal(pedidos.length, 0);
});

test("visitantePeloFbp: 24 horas antes, o mais recente, com a loja", async () => {
  responder = (p) =>
    p.caminho === "journey_visits"
      ? { status: 200, corpo: [{ id: "v1", visit_key: S, visitor_id: "g1", person_id: "p1" }] }
      : { status: 200, corpo: [{ id: "g1", visitor_key: G }] };
  const achado = await store.visitantePeloFbp("loja-a", "fb.1.1.b", new Date("2026-12-24T12:00:00.000Z"));
  assert.deepEqual(achado, { visitanteId: "g1", visitante: G, visitaId: "v1", visita: S, pessoaId: "p1" });
  const [q] = pedidos;
  assert.equal(q.url.searchParams.get("fbp"), "eq.fb.1.1.b");
  assert.equal(q.url.searchParams.get("last_at"), "gte.2026-12-23T12:00:00.000Z");
  assert.equal(q.url.searchParams.get("started_at"), "lte.2026-12-24T12:05:00.000Z");
  assert.ok(pedidos.every((p) => p.url.searchParams.get("tenant_id") === "eq.loja-a"));
});

test("origemParaCadastro: a última visita não direta do visitante", async () => {
  responder = (p) =>
    p.caminho === "journey_visitors" ? { status: 200, corpo: [{ id: "g1", visitor_key: G }] } : { status: 200, corpo: [VISITA] };
  assert.deepEqual(await store.origemParaCadastro("loja-a", G), {
    pagina: "https://loja-exemplo.com.br/vip",
    referrer: "https://l.instagram.com",
    utm: { source: "ig", medium: "paid", campaign: "Campanha Exemplo", content: "Anúncio 1", term: "Conjunto" },
    fbclid: "IwAR0exemplo",
    fbc: "fb.1.1.a",
    fbp: "fb.1.1.b",
  });
  const visitas = pedidos.find((p) => p.caminho === "journey_visits")!;
  assert.equal(visitas.url.searchParams.get("kind"), "neq.direto");
  assert.equal(visitas.url.searchParams.get("order"), "started_at.desc");
  assert.ok(pedidos.every((p) => p.url.searchParams.get("tenant_id") === "eq.loja-a"));
});

test("sem visita não direta: herda o cadastro mais novo do mesmo telefone, do site ou de página da Girumo", async () => {
  const velho = { created_at: "2026-12-10T10:00:00Z", page_url: "https://loja-exemplo.com.br/vip", referrer: null, utm_source: "fb", utm_medium: "paid", utm_campaign: "Antiga", utm_term: null, utm_content: "A1", fbclid: null, fbc: "fb.1.1.velho", fbp: null };
  const daPagina = { created_at: "2026-12-12T10:00:00Z", referrer: null, utm_source: "ig", utm_medium: "paid", utm_campaign: "Da página", utm_term: null, utm_content: "P1", fbclid: null };
  let captures: unknown[] = [];
  responder = (p) => {
    if (p.caminho === "site_captures") return { status: 200, corpo: [velho] };
    if (p.caminho === "lp_contacts") return { status: 200, corpo: [{ id: "c1" }] };
    if (p.caminho === "lp_captures") return { status: 200, corpo: captures };
    return { status: 200, corpo: [] };
  };
  const o = await store.origemParaCadastro("loja-a", G, { whatsapp: "+5511900000000" });
  assert.equal(o?.utm.campaign, "Antiga");
  assert.equal(o?.fbc, "fb.1.1.velho");
  const q = pedidos.find((p) => p.caminho === "site_captures")!;
  assert.equal(q.url.searchParams.get("phone_key"), "eq.1100000000");
  assert.ok(pedidos.every((p) => p.url.searchParams.get("tenant_id") === "eq.loja-a"));

  captures = [daPagina];
  assert.equal((await store.origemParaCadastro("loja-a", G, { whatsapp: "+5511900000000" }))?.utm.campaign, "Da página");

  pedidos.length = 0;
  assert.equal(await store.origemParaCadastro("loja-a", G), null);
  assert.ok(!pedidos.some((p) => p.caminho === "site_captures"));
});

test("gravarCadastroDoFormulario: source form, event_id do envio e a origem recebida; repetir não é erro", async () => {
  responder = () => ({ status: 201 });
  const c = {
    eventId: "envio-0123456789",
    whatsapp: "+5511900000000",
    pagina: "https://loja-exemplo.com.br/contato",
    origem: { pagina: "https://loja-exemplo.com.br/vip", referrer: null, utm: { source: "ig", medium: null, campaign: "C", content: null, term: null }, fbclid: null, fbc: null, fbp: "fb.1.1.b" },
  };
  await store.gravarCadastroDoFormulario("loja-a", c);
  const [p] = pedidos;
  assert.deepEqual([p.metodo, p.caminho, p.url.searchParams.get("on_conflict")], ["POST", "site_captures", "tenant_id,event_id"]);
  assert.deepEqual(p.corpo, {
    tenant_id: "loja-a",
    source: "form",
    event_id: "envio-0123456789",
    whatsapp: "+5511900000000",
    page_url: "https://loja-exemplo.com.br/vip",
    referrer: null,
    utm_source: "ig",
    utm_medium: null,
    utm_campaign: "C",
    utm_content: null,
    utm_term: null,
    fbclid: null,
    fbc: null,
    fbp: "fb.1.1.b",
  });
  await store.gravarCadastroDoFormulario("loja-a", { ...c, origem: null });
  assert.equal(pedidos[1].corpo?.page_url, "https://loja-exemplo.com.br/contato");
});

const HASH = "a".repeat(64);
const cadastro = (muda: Record<string, unknown>) => ({
  created_at: "2026-12-10T10:00:00Z", page_url: "https://loja-exemplo.com.br/", referrer: null, utm_source: "fb", utm_medium: "paid",
  utm_campaign: "Antiga", utm_term: null, utm_content: "A1", fbclid: null, fbc: "fb.1.1.velho", fbp: "fb.1.1.velho", ...muda,
});
function comVisita(visita: Record<string, unknown>, porTelefone: unknown[], porEmail: unknown[] = []): void {
  responder = (p) => {
    if (p.caminho === "journey_visitors") return { status: 200, corpo: [{ id: "g1" }] };
    if (p.caminho === "journey_visits") return { status: 200, corpo: [{ ...VISITA, gclid: null, ...visita }] };
    if (p.caminho === "site_captures") return { status: 200, corpo: p.url.searchParams.has("email_hash") ? porEmail : porTelefone };
    return { status: 200, corpo: [] };
  };
}

test("visita sem campanha (busca, link solto) não tira o anúncio do cadastro anterior; com campanha, vale a visita", async () => {
  comVisita({ utm_source: null, utm_medium: null, utm_campaign: null }, [cadastro({})]);
  assert.equal((await store.origemParaCadastro("loja-a", G, { whatsapp: "+5511900000000" }))?.utm.campaign, "Antiga");
  comVisita({ utm_source: null, utm_medium: null, utm_campaign: null }, [cadastro({ utm_campaign: null })]);
  assert.equal((await store.origemParaCadastro("loja-a", G, { whatsapp: "+5511900000000" }))?.referrer, "https://l.instagram.com");
  comVisita({}, [cadastro({})]);
  assert.equal((await store.origemParaCadastro("loja-a", G, { whatsapp: "+5511900000000" }))?.utm.campaign, "Campanha Exemplo");
});

test("o cadastro novo não herda de quem pediu para ser esquecida: telefone, e-mail e página da Girumo", async () => {
  comVisita({}, []);
  const antes = responder;
  responder = (p) => (p.caminho === "lp_contacts" ? { status: 200, corpo: [{ id: "c1" }] } : antes(p));
  await store.origemParaCadastro("loja-a", G, { whatsapp: "+5511900000000", emailHash: HASH });
  const lidos = pedidos.filter((p) => p.caminho === "site_captures" || p.caminho === "lp_captures");
  assert.deepEqual(lidos.map((p) => p.caminho).sort(), ["lp_captures", "site_captures", "site_captures"]);
  for (const p of lidos) assert.equal(p.url.searchParams.get("forgotten_at"), "is.null", p.url.search);
});

test("o cadastro anterior também é achado pelo e-mail em hash; vale o mais novo", async () => {
  const semCampanha = { utm_campaign: null };
  comVisita({ ...semCampanha, fbclid: null, fbc: null, fbp: null }, [], [cadastro({ utm_campaign: "Do e-mail", fbclid: "x" })]);
  const o = await store.origemParaCadastro("loja-a", G, { whatsapp: "+5511900000000", emailHash: HASH });
  assert.equal(o?.utm.campaign, "Do e-mail");
  // Pode ser o e-mail de outra pessoa: do cadastro dela só passa a campanha, nunca clique, cookie ou página.
  assert.deepEqual([o?.fbclid, o?.fbc, o?.fbp, o?.pagina, o?.referrer], [null, null, null, null, null]);
  assert.equal(pedidos.find((p) => p.url.searchParams.has("email_hash"))?.url.searchParams.get("email_hash"), `eq.${HASH}`);
  comVisita(semCampanha, [cadastro({})], [cadastro({ utm_campaign: "Do e-mail", created_at: "2026-12-09T10:00:00Z" })]);
  assert.equal((await store.origemParaCadastro("loja-a", G, { whatsapp: "+5511900000000", emailHash: HASH }))?.utm.campaign, "Antiga");
});

test("clique novo não leva o fbc do clique antigo; o fbp do navegador, sim. gclid vai na página", async () => {
  comVisita({ fbc: null, fbp: null, gclid: "Cj0/x" }, [cadastro({})]);
  const o = await store.origemParaCadastro("loja-a", G, { whatsapp: "+5511900000000" });
  assert.deepEqual([o?.fbclid, o?.fbc, o?.fbp], ["IwAR0exemplo", null, "fb.1.1.velho"]);
  assert.equal(o?.pagina, "https://loja-exemplo.com.br/vip?gclid=Cj0%2Fx");
  comVisita({ fbclid: null, fbc: null, fbp: null }, [cadastro({})]);
  assert.equal((await store.origemParaCadastro("loja-a", G, { whatsapp: "+5511900000000" }))?.fbc, "fb.1.1.velho");
});

test("visitantePeloCodigo: dois visitantes no mesmo degrau não provam nada; quem tocou no WhatsApp desempata", async () => {
  const G2 = "7k3f2zzzzzzzzzzzzzzzzzzzzz";
  type Visita = { id: string; visitor_id: string; tocou: boolean };
  const com = (visitas: Visita[]) => {
    responder = (p) => {
      if (p.caminho === "journey_visitors") return { status: 200, corpo: [{ id: "g1", visitor_key: G }, { id: "g2", visitor_key: G2 }] };
      const menos = p.url.searchParams.getAll("visitor_id").find((v) => v.startsWith("neq."))?.slice(4);
      const degrau = visitas.filter((v) => (v.tocou || !p.url.searchParams.has("whatsapp_at")) && v.visitor_id !== menos);
      return { status: 200, corpo: degrau.slice(0, 1).map((v) => ({ id: v.id, visitor_id: v.visitor_id, visit_key: S, person_id: null })) };
    };
    return store.visitantePeloCodigo("loja-a", "7K3F2", new Date("2026-12-24T12:00:00.000Z"));
  };
  assert.equal(await com([{ id: "a", visitor_id: "g1", tocou: true }, { id: "b", visitor_id: "g2", tocou: true }]), null);
  assert.equal(await com([{ id: "a", visitor_id: "g1", tocou: false }, { id: "b", visitor_id: "g2", tocou: false }]), null);
  assert.equal((await com([{ id: "a", visitor_id: "g1", tocou: false }, { id: "b", visitor_id: "g2", tocou: true }]))?.visitaId, "b");
  assert.equal((await com([{ id: "a", visitor_id: "g1", tocou: true }, { id: "c", visitor_id: "g1", tocou: true }]))?.visitaId, "a");
});

test("respostaDoVisitante lê o consentimento guardado, com a loja; visitante novo não respondeu", async () => {
  responder = () => ({ status: 200, corpo: [{ consent: "so_medir" }] });
  assert.equal(await store.respostaDoVisitante("loja-a", G), "so_medir");
  assert.deepEqual([pedidos[0].url.searchParams.get("tenant_id"), pedidos[0].url.searchParams.get("visitor_key")], ["eq.loja-a", `eq.${G}`]);
  responder = () => ({ status: 200, corpo: [] });
  assert.equal(await store.respostaDoVisitante("loja-a", G), "sem_resposta");
});

// --- O mesmo telefone pelas duas portas: o servidor da loja e o formulário do site ---------------

type LinhaDoCadastro = Record<string, unknown> & { id: string; tenant_id: string; source: string; phone_key: string; created_at: string };
const SEM_UTM = { utm_source: null, utm_medium: null, utm_campaign: null, utm_content: null, utm_term: null };
const COM_UTM = { utm_source: "ig", utm_medium: "paid", utm_campaign: "Campanha Exemplo", utm_content: "Anúncio 1", utm_term: "Conjunto" };
const linhaDo = (id: string, source: string, muda: Record<string, unknown> = {}): LinhaDoCadastro => ({
  id, source, tenant_id: "loja-a", phone_key: "1100000000", created_at: new Date(Date.now() - 60_000).toISOString(), ...SEM_UTM, ...muda,
});

/** `site_captures` na memória, com os filtros que a store usa. */
function tabelaDeCadastros(linhas: LinhaDoCadastro[]) {
  responder = (p) => {
    assert.equal(p.caminho, "site_captures");
    const q = p.url.searchParams;
    const passa = (l: LinhaDoCadastro) =>
      ["tenant_id", "phone_key", "source", "id", "created_at"].every((c) =>
        q.getAll(c).every((f) => {
          const [op, valor] = [f.slice(0, f.indexOf(".")), f.slice(f.indexOf(".") + 1)];
          if (op === "eq") return l[c] === valor;
          if (op === "in") return valor.slice(1, -1).split(",").includes(String(l[c]));
          assert.equal(op, "gte");
          return Date.parse(String(l[c])) >= Date.parse(valor);
        }),
      );
    const achadas = linhas.filter(passa).sort((a, b) => b.created_at.localeCompare(a.created_at));
    if (p.metodo === "DELETE") for (const l of achadas) linhas.splice(linhas.indexOf(l), 1);
    if (p.metodo === "PATCH") for (const l of achadas) Object.assign(l, p.corpo);
    return p.metodo === "GET" ? { status: 200, corpo: achadas } : { status: 204 };
  };
  return linhas;
}

const SEM_CLIQUE = { page_url: "https://loja-exemplo.com.br/contato", referrer: null, fbclid: null, fbc: null, fbp: null };
const nao = async () => false;
const sim = async () => true;
const doSite = (muda: Record<string, unknown> = {}) => linhaDo("s1", "site", { ...SEM_CLIQUE, ...muda });
const doForm = (muda: Record<string, unknown> = {}) => linhaDo("f1", "form", { ...SEM_CLIQUE, ...muda });
const DO_ANUNCIO = { ...COM_UTM, page_url: "https://loja-exemplo.com.br/vip", referrer: "https://l.instagram.com" };

test("juntarCadastroRepetido: fica a linha do servidor da loja, chegue ela antes ou depois do formulário", async () => {
  for (const [antes, depois] of [[5, 1], [1, 5]]) {
    const ha = (min: number) => ({ created_at: new Date(Date.now() - min * 60_000).toISOString() });
    const linhas = tabelaDeCadastros([doSite({ ...ha(antes), utm_source: "google", utm_campaign: "Dela" }), doForm({ ...ha(depois), ...DO_ANUNCIO }), linhaDo("f2", "form", ha(depois))]);
    await store.juntarCadastroRepetido("loja-a", "+5511900000000", nao);
    assert.deepEqual(linhas.map((l) => [l.id, l.utm_source, l.utm_campaign]), [["s1", "google", "Dela"]]);
    assert.ok(!pedidos.some((p) => p.metodo === "PATCH"));
  }
});

test("juntarCadastroRepetido: nem a outra loja, nem outro telefone, nem o chat, nem o que tem mais de 30 minutos", async () => {
  const linhas = tabelaDeCadastros([
    linhaDo("s1", "site"),
    linhaDo("f-outra", "form", { tenant_id: "loja-b" }),
    linhaDo("f-telefone", "form", { phone_key: "1100000001" }),
    linhaDo("f-velho", "form", { created_at: new Date(Date.now() - 31 * 60_000).toISOString() }),
    linhaDo("c1", "chat"),
    linhaDo("p1", "pagina"),
  ]);
  const perguntou = async () => assert.fail("sem linha repetida, ninguém pergunta a resposta do aviso");
  await store.juntarCadastroRepetido("loja-a", "+5511900000000", perguntou);
  assert.equal(linhas.length, 6);
  // O site só na outra loja: o formulário desta fica.
  const outras = tabelaDeCadastros([linhaDo("s1", "site", { tenant_id: "loja-b" }), linhaDo("f1", "form")]);
  await store.juntarCadastroRepetido("loja-a", "+5511900000000", perguntou);
  assert.equal(outras.length, 2);
  assert.ok(pedidos.every((p) => p.metodo === "GET" && p.url.searchParams.get("tenant_id") === "eq.loja-a"));
});

test("juntarCadastroRepetido: a origem do formulário passa inteira, sem clique nem cookie, e a linha só some depois", async () => {
  const linhas = tabelaDeCadastros([
    doSite({ utm_source: "google", utm_medium: "organic", referrer: "https://www.google.com", fbp: "do-site" }),
    doForm({ ...DO_ANUNCIO, page_url: "https://loja-exemplo.com.br/vip?gclid=G&fbclid=F&x=1", fbclid: "x", fbc: "y", fbp: "z" }),
  ]);
  await store.juntarCadastroRepetido("loja-a", "+5511900000000", nao);
  const [muda, apaga] = pedidos.filter((p) => p.metodo !== "GET");
  assert.deepEqual([muda.metodo, apaga.metodo], ["PATCH", "DELETE"]);
  assert.deepEqual(muda.corpo, { ...DO_ANUNCIO, page_url: "https://loja-exemplo.com.br/vip?gclid=G&x=1" });
  assert.deepEqual([muda.url.searchParams.get("tenant_id"), muda.url.searchParams.get("id")], ["eq.loja-a", "eq.s1"]);
  assert.deepEqual(["tenant_id", "source", "id"].map((c) => apaga.url.searchParams.get(c)), ["eq.loja-a", "eq.form", "in.(f1)"]);
  assert.deepEqual(linhas.map((l) => [l.id, l.fbp]), [["s1", "do-site"]]);
});

test("juntarCadastroRepetido: origem sem campanha só entra onde o site não trouxe nenhuma", async () => {
  const daBusca = { referrer: "https://www.google.com" };
  const comGclid = { page_url: "https://loja-exemplo.com.br/vip?gclid=G" };
  const comFonte = { utm_source: "bio" };
  for (const origem of [daBusca, comGclid, comFonte]) {
    const linhas = tabelaDeCadastros([doSite(), doForm(origem)]);
    await store.juntarCadastroRepetido("loja-a", "+5511900000000", nao);
    assert.deepEqual([linhas.length, { ...linhas[0], ...origem }], [1, linhas[0]], JSON.stringify(origem));
    for (const dele of [{ utm_source: "ig" }, { utm_campaign: "C" }, { fbclid: "x" }, { referrer: "https://x.com" }, { page_url: "https://loja-exemplo.com.br/?fbclid=1" }, { page_url: "https://loja-exemplo.com.br/?a=1&gclid=1" }]) {
      const t = tabelaDeCadastros([doSite(dele), doForm(origem)]);
      await store.juntarCadastroRepetido("loja-a", "+5511900000000", nao);
      assert.deepEqual(t, [{ ...t[0], ...SEM_UTM, ...SEM_CLIQUE, ...dele }]);
    }
  }
});

test("juntarCadastroRepetido: `só medir` tira da linha que fica o clique, os cookies e a query da página", async () => {
  const cheia = { utm_source: "ig", utm_campaign: "Dela", page_url: "https://loja-exemplo.com.br/?utm_source=ig&fbclid=F#a", fbclid: "F", fbc: "c", fbp: "p" };
  for (const form of [{}, DO_ANUNCIO]) {
    const linhas = tabelaDeCadastros([doSite(cheia), doForm(form)]);
    await store.juntarCadastroRepetido("loja-a", "+5511900000000", sim);
    const { page_url, fbclid, fbc, fbp, utm_campaign } = linhas[0];
    assert.deepEqual([linhas.length, page_url, fbclid, fbc, fbp, utm_campaign], [1, "https://loja-exemplo.com.br/", null, null, null, "Dela"]);
  }
  // Sem linha do formulário não há o que juntar: a do site fica como sempre foi.
  const so = tabelaDeCadastros([doSite(cheia)]);
  await store.juntarCadastroRepetido("loja-a", "+5511900000000", sim);
  assert.equal(so[0].fbp, "p");
});
