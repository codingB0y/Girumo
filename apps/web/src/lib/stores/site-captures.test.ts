import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";

import type { CadastroDoSite } from "@/lib/integracoes/cadastro-do-site";
import { gravarCadastro, gravarCadastroDaPagina, portaDoCadastro, pessoaDoContato, TETO_DE_EMAILS, ultimoCadastroDaPessoa } from "./site-captures";
import { integracaoPelaChave, salvarChave } from "./site-integrations";
import { getTrackedLinkById } from "./tracked-links";

/** O cliente real do Supabase contra um PostgREST de mentira (mesmo molde de ig-accounts.test.ts). */

type Pedido = { metodo: string; url: URL; prefer: string; corpo: unknown };
const pedidos: Pedido[] = [];
let respostas: { status: number; body: unknown }[] = [];

const postgrest = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://postgrest.falso");
  let bruto = "";
  req.on("data", (parte: Buffer) => { bruto += parte.toString("utf8"); });
  req.on("end", () => {
    pedidos.push({ metodo: req.method ?? "", url, prefer: String(req.headers.prefer ?? ""), corpo: bruto ? JSON.parse(bruto) : null });
    const proxima = respostas.shift() ?? { status: 200, body: [] };
    res.setHeader("Content-Type", "application/json");
    res.statusCode = proxima.status;
    res.end(JSON.stringify(proxima.body));
  });
});

before(async () => {
  await new Promise<void>((pronto) => postgrest.listen(0, "127.0.0.1", pronto));
  const { port } = postgrest.address() as AddressInfo;
  process.env.SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
});
after(() => { postgrest.close(); });

const filtros = (url: URL) => Object.fromEntries([...url.searchParams].filter(([k]) => k !== "select"));

const CADASTRO: CadastroDoSite = {
  whatsapp: "+5562999998888",
  eventId: "evento-123456",
  pageUrl: "https://loja.test/vip?utm_campaign=C1",
  utm: { source: "ig", medium: "paid", campaign: "C1", content: "A1", term: "S1" },
  fbclid: null,
  fbc: "fb.1.1.abc",
  fbp: null,
  referrer: null,
  visita: null,
};

test("grava o cadastro com a loja e o link da integração, sem IP nem user-agent", async () => {
  pedidos.length = 0;
  respostas = [{ status: 201, body: { id: "cad-1" } }];
  assert.deepEqual(await gravarCadastro("loja-a", "link-1", CADASTRO), { id: "cad-1", novo: true });
  const corpo = pedidos[0].corpo as Record<string, unknown>;
  assert.deepEqual([pedidos[0].metodo, pedidos[0].url.pathname], ["POST", "/rest/v1/site_captures"]);
  assert.deepEqual(corpo, {
    tenant_id: "loja-a",
    tracked_link_id: "link-1",
    whatsapp: "+5562999998888",
    event_id: "evento-123456",
    page_url: "https://loja.test/vip?utm_campaign=C1",
    utm_source: "ig",
    utm_medium: "paid",
    utm_campaign: "C1",
    utm_content: "A1",
    utm_term: "S1",
    fbclid: null,
    fbc: "fb.1.1.abc",
    fbp: null,
  });
});

test("referrer: o insert só cita a coluna quando há valor", async () => {
  pedidos.length = 0;
  respostas = [{ status: 201, body: { id: "cad-2" } }, { status: 201, body: { id: "cad-3" } }];
  await gravarCadastro("loja-a", "link-1", CADASTRO);
  await gravarCadastro("loja-a", "link-1", { ...CADASTRO, referrer: "https://www.google.com/search" });
  assert.ok(!("referrer" in (pedidos[0].corpo as Record<string, unknown>)));
  assert.equal((pedidos[1].corpo as Record<string, unknown>).referrer, "https://www.google.com/search");
});

test("mesmo event_id (23505) devolve o cadastro existente da MESMA loja, novo = false", async () => {
  pedidos.length = 0;
  respostas = [
    { status: 409, body: { code: "23505", message: "duplicate key value violates unique constraint", details: null, hint: null } },
    { status: 200, body: [{ id: "cad-antigo" }] },
  ];
  assert.deepEqual(await gravarCadastro("loja-a", "link-1", CADASTRO), { id: "cad-antigo", novo: false });
  assert.deepEqual(filtros(pedidos[1].url), { tenant_id: "eq.loja-a", event_id: "eq.evento-123456", limit: "1" });
});

test("outro erro do banco estoura com a mensagem", async () => {
  respostas = [{ status: 500, body: { code: "XX000", message: "caiu", details: null, hint: null } }];
  await assert.rejects(gravarCadastro("loja-a", "link-1", CADASTRO), /caiu/);
});

test("portaDoCadastro filtra pela loja e pelo id e diz a porta, o link e a data", async () => {
  pedidos.length = 0;
  respostas = [
    { status: 200, body: [{ source: "pagina", tracked_link_id: "link-1", created_at: "2026-10-01T00:00:00Z" }] },
    { status: 200, body: [] },
    { status: 200, body: [{}] },
  ];
  assert.deepEqual(await portaDoCadastro("loja-a", "cad-1"), { porta: "pagina", linkId: "link-1", criadoEm: "2026-10-01T00:00:00Z" });
  assert.equal(await portaDoCadastro("loja-b", "cad-1"), null);
  assert.deepEqual(await portaDoCadastro("loja-a", "cad-1"), { porta: "site", linkId: null, criadoEm: null });
  assert.deepEqual(filtros(pedidos[0].url), { tenant_id: "eq.loja-a", id: "eq.cad-1", limit: "1" });
});

const duplicado = { status: 409, body: { code: "23505", message: "duplicate key" } };

test("cadastro da página grava com source 'pagina'; repetido do mesmo número devolve o mesmo", async () => {
  pedidos.length = 0;
  respostas = [{ status: 201, body: { id: "cad-1" } }];
  assert.deepEqual(await gravarCadastroDaPagina("loja-a", "link-1", CADASTRO), { id: "cad-1", novo: true, eventId: CADASTRO.eventId });
  assert.equal((pedidos[0].corpo as Record<string, unknown>).source, "pagina");

  respostas = [duplicado, { status: 200, body: [{ id: "cad-1", source: "pagina", whatsapp: CADASTRO.whatsapp }] }];
  assert.deepEqual(await gravarCadastroDaPagina("loja-a", "link-1", CADASTRO), { id: "cad-1", novo: false, eventId: CADASTRO.eventId });
});

test("cadastro da página sem campanha vai com o link nulo; etiquetas só entram quando há", async () => {
  pedidos.length = 0;
  respostas = [{ status: 201, body: { id: "cad-4" } }, { status: 201, body: { id: "cad-5" } }];
  await gravarCadastroDaPagina("loja-a", null, CADASTRO, ["Tamanho: M"]);
  await gravarCadastroDaPagina("loja-a", null, CADASTRO, []);
  const [com, sem] = pedidos.map((p) => p.corpo as Record<string, unknown>);
  assert.equal(com.tracked_link_id, null);
  assert.deepEqual(com.tags, ["Tamanho: M"]);
  assert.ok(!("tags" in sem));
});

test("event_id já usado por outro número ou outra porta: grava outra linha, nunca devolve o cid alheio", async () => {
  for (const outro of [{ source: "pagina", whatsapp: "+5511900000000" }, { source: "site", whatsapp: CADASTRO.whatsapp }]) {
    pedidos.length = 0;
    respostas = [duplicado, { status: 200, body: [{ id: "alheio", ...outro }] }, { status: 201, body: { id: "cad-2" } }];
    const r = await gravarCadastroDaPagina("loja-a", "link-1", CADASTRO);
    assert.equal(r.id, "cad-2");
    assert.notEqual(r.eventId, CADASTRO.eventId);
    assert.equal((pedidos[2].corpo as Record<string, unknown>).event_id, r.eventId);
  }
});

const H1 = "a".repeat(64);
const H2 = "b".repeat(64);
const linhaDoCadastro = (id: string, quando: string, campanha: string) => ({
  id,
  created_at: quando,
  utm_campaign: campanha,
  utm_content: "A1",
  fbc: `fb.1.1.${id}`,
  fbp: null,
});

test("último cadastro da pessoa só com telefone: uma consulta, na loja, nos 90 dias até a data, o mais novo", async () => {
  pedidos.length = 0;
  respostas = [{ status: 200, body: [linhaDoCadastro("cad-1", "2026-10-10T12:00:00+00:00", "C1")] }];

  const ate = new Date("2026-10-13T15:00:00.000Z");
  assert.deepEqual(await ultimoCadastroDaPessoa("loja-a", { phoneKey: "6299998888", emailHashes: [] }, ate), {
    utmCampaign: "C1",
    utmContent: "A1",
    fbc: "fb.1.1.cad-1",
    fbp: null,
  });

  assert.equal(pedidos.length, 1);
  const { url } = pedidos[0];
  assert.equal(url.pathname, "/rest/v1/site_captures");
  assert.equal(url.searchParams.get("select"), "id,created_at,utm_campaign,utm_content,fbc,fbp");
  assert.equal(url.searchParams.get("tenant_id"), "eq.loja-a");
  assert.equal(url.searchParams.get("phone_key"), "eq.6299998888");
  assert.equal(url.searchParams.get("email_hash"), null);
  assert.equal(url.searchParams.get("forgotten_at"), "is.null", "quem pediu para ser esquecida não volta com a venda");
  // Bordas inclusivas, como a regra do funil (attribution_report): cadastro até 90 dias antes.
  assert.deepEqual(url.searchParams.getAll("created_at"), ["gte.2026-07-15T15:00:00.000Z", "lte.2026-10-13T15:00:00.000Z"]);
  assert.equal(url.searchParams.get("order"), "created_at.desc,id.desc");
  assert.equal(url.searchParams.get("limit"), "1");
});

test("último cadastro da pessoa com telefone e e-mail: o mais novo vence; empate fica com o do telefone", async () => {
  const ate = new Date("2026-10-13T15:00:00.000Z");
  const pessoa = { phoneKey: "6299998888", emailHashes: [H1, H2] };

  pedidos.length = 0;
  respostas = [
    { status: 200, body: [linhaDoCadastro("cad-tel", "2026-10-10T12:00:00+00:00", "PELO_TELEFONE")] },
    { status: 200, body: [linhaDoCadastro("cad-mail", "2026-10-11T12:00:00+00:00", "PELO_EMAIL")] },
  ];
  assert.equal((await ultimoCadastroDaPessoa("loja-a", pessoa, ate))?.utmCampaign, "PELO_EMAIL");
  assert.equal(pedidos.length, 2);
  assert.deepEqual(filtros(pedidos[1].url), {
    tenant_id: "eq.loja-a",
    created_at: "lte.2026-10-13T15:00:00.000Z",
    forgotten_at: "is.null",
    email_hash: `in.(${H1},${H2})`,
    order: "created_at.desc,id.desc",
    limit: "1",
  });
  assert.equal(pedidos[1].url.searchParams.get("phone_key"), null);

  // Mesmo instante escrito de outro jeito: empate, fica o do telefone.
  respostas = [
    { status: 200, body: [linhaDoCadastro("cad-tel", "2026-10-11T12:00:00+00:00", "PELO_TELEFONE")] },
    { status: 200, body: [linhaDoCadastro("cad-mail", "2026-10-11T09:00:00-03:00", "PELO_EMAIL")] },
  ];
  assert.equal((await ultimoCadastroDaPessoa("loja-a", pessoa, ate))?.utmCampaign, "PELO_TELEFONE");

  // Só o do e-mail na janela.
  respostas = [{ status: 200, body: [] }, { status: 200, body: [linhaDoCadastro("cad-mail", "2026-10-01T12:00:00+00:00", "PELO_EMAIL")] }];
  assert.equal((await ultimoCadastroDaPessoa("loja-a", pessoa, ate))?.utmCampaign, "PELO_EMAIL");
});

test("último cadastro da pessoa: só hash inteiro entra no filtro, sem repetição e até o teto", async () => {
  pedidos.length = 0;
  respostas = [{ status: 200, body: [] }];
  const validos = ["1", "2", "3", "4", "5", "6"].map((d) => d.repeat(64));
  const lixo = [H1.toUpperCase(), H1.slice(1), `${H1.slice(2)},x)`, `x),phone_key.neq.0,email_hash.in.(${H1}`];
  const ate = new Date("2026-10-13T15:00:00.000Z");

  assert.equal(await ultimoCadastroDaPessoa("loja-a", { phoneKey: null, emailHashes: [...lixo, validos[0], ...validos] }, ate), null);
  assert.equal(pedidos.length, 1);
  assert.equal(pedidos[0].url.searchParams.get("email_hash"), `in.(${validos.slice(0, TETO_DE_EMAILS).join(",")})`);
  assert.equal(pedidos[0].url.searchParams.get("phone_key"), null);
  assert.equal(pedidos[0].url.searchParams.get("tenant_id"), "eq.loja-a");

  // Nada válido para procurar: nenhuma consulta.
  pedidos.length = 0;
  assert.equal(await ultimoCadastroDaPessoa("loja-a", { phoneKey: null, emailHashes: lixo }, ate), null);
  assert.equal(pedidos.length, 0);
});

test("último cadastro da pessoa: nenhum na janela é null; erro do banco sobe", async () => {
  respostas = [{ status: 200, body: [] }, { status: 200, body: [] }];
  assert.equal(await ultimoCadastroDaPessoa("loja-a", { phoneKey: "6299998888", emailHashes: [H1] }, new Date("2026-10-13T15:00:00.000Z")), null);

  respostas = [{ status: 500, body: { code: "XX000", message: "caiu", details: null, hint: null } }];
  await assert.rejects(ultimoCadastroDaPessoa("loja-a", { phoneKey: "6299998888", emailHashes: [] }, new Date()), /caiu/);
  respostas = [{ status: 500, body: { code: "XX000", message: "caiu no e-mail", details: null, hint: null } }];
  await assert.rejects(ultimoCadastroDaPessoa("loja-a", { phoneKey: null, emailHashes: [H1] }, new Date()), /caiu no e-mail/);
});

test("pessoa do contato do Bling: telefone e e-mails; sem nenhum dos dois não há o que procurar", () => {
  assert.deepEqual(pessoaDoContato({ phoneKey: "6299998888", metaHashes: { em: [H1] } }), { phoneKey: "6299998888", emailHashes: [H1] });
  assert.deepEqual(pessoaDoContato({ phoneKey: null, metaHashes: { em: [H1] } }), { phoneKey: null, emailHashes: [H1] });
  assert.deepEqual(pessoaDoContato({ phoneKey: "6299998888", metaHashes: {} }), { phoneKey: "6299998888", emailHashes: [] });
  assert.equal(pessoaDoContato({ phoneKey: null, metaHashes: { em: [] } }), null);
  assert.equal(pessoaDoContato(null), null);
});

test("integração pela chave lê só pelo hash e não pede o hash de volta", async () => {
  pedidos.length = 0;
  respostas = [{ status: 200, body: [{ tenant_id: "loja-a", key_last4: "AbCd", tracked_link_id: "link-1", created_at: "t", rotated_at: null, last_used_at: null }] }];
  const integracao = await integracaoPelaChave("f".repeat(64));
  assert.deepEqual(integracao, { tenantId: "loja-a", keyLast4: "AbCd", trackedLinkId: "link-1", createdAt: "t", rotatedAt: null, lastUsedAt: null });
  assert.deepEqual(filtros(pedidos[0].url), { key_hash: `eq.${"f".repeat(64)}`, limit: "1" });
  assert.ok(!pedidos[0].url.searchParams.get("select")?.includes("key_hash"));
});

test("salvar chave faz upsert por loja com o hash, nunca a chave", async () => {
  pedidos.length = 0;
  respostas = [{ status: 201, body: [] }];
  await salvarChave("loja-a", { hash: "a".repeat(64), last4: "WXYZ", trackedLinkId: "link-1" });
  assert.equal(pedidos[0].url.searchParams.get("on_conflict"), "tenant_id");
  assert.match(pedidos[0].prefer, /resolution=merge-duplicates/);
  const corpo = pedidos[0].corpo as Record<string, unknown>;
  assert.equal(corpo.tenant_id, "loja-a");
  assert.equal(corpo.key_hash, "a".repeat(64));
  assert.equal(corpo.key_last4, "WXYZ");
  assert.equal(corpo.tracked_link_id, "link-1");
  assert.equal(typeof corpo.rotated_at, "string");
  assert.equal(corpo.last_used_at, null);
});

test("link por id filtra pela loja", async () => {
  pedidos.length = 0;
  respostas = [{ status: 200, body: [] }];
  assert.equal(await getTrackedLinkById("loja-a", "link-9"), null);
  assert.deepEqual(filtros(pedidos[0].url), { tenant_id: "eq.loja-a", id: "eq.link-9", limit: "1" });
});
