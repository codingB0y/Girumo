import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { sha256Hex } from "@/lib/meta/dados-do-cliente";

import { lerAvisoDaYampi, type CarrinhoDaYampi, type PedidoDaYampi } from "./aviso-yampi";

type Aviso = { event: string; resource: Record<string, unknown> };
const ler = (nome: string): Aviso => JSON.parse(readFileSync(new URL(`../../yampi/__fixtures__/${nome}.json`, import.meta.url), "utf8"));
const meta = (m: Record<string, unknown>) => ({ data: Object.entries(m).map(([key, value]) => ({ key, value })) });
const pedido = (muda: Record<string, unknown> = {}) =>
  lerAvisoDaYampi("order.created", { resource: { ...ler("aviso-order-created").resource, ...muda } }) as PedidoDaYampi;
const carrinho = (muda: Record<string, unknown> = {}) =>
  lerAvisoDaYampi("cart.reminder", { resource: { ...ler("aviso-cart-reminder").resource, ...muda } }) as CarrinhoDaYampi;

const GJ = "7k3f2abcdefghjkmnpqrstvwxy";
const em = (hora: string) => ({ date: `2026-08-24 ${hora}.000000`, timezone_type: 3, timezone: "America/Sao_Paulo" });

test("pedido: ids, datas em hora de Brasília, valor, contato em chave e itens", () => {
  const p = pedido();
  assert.deepEqual([p.tipo, p.id, p.numero, p.alias, p.valor, p.gj, p.pagoEm], ["pedido", "760528335", "3939242869975355", "waiting_payment", 537, null, null]);
  assert.equal(p.em.toISOString(), "2026-08-24T21:46:46.000Z");
  assert.deepEqual(p.contato.chaves, [
    { tipo: "telefone", valor: "1199990002" }, { tipo: "email", valor: sha256Hex("cliente.teste@example.com") }, { tipo: "yampi", valor: "446973491" },
  ]);
  assert.deepEqual(p.itens.map((i) => [i.sku, i.quantidade, i.preco]), [["3370198726821", 1, 537], ["8211041351870", 1, 0]]);
  assert.ok(p.itens.every((i) => i.nome));
});

test("nada de documento, endereço, IP, nome ou e-mail sai da leitura", () => {
  const cliente = (ler("aviso-order-created").resource.customer as { data: Record<string, string> }).data;
  const endereco = (ler("aviso-order-created").resource.shipping_address as { data: Record<string, string> }).data;
  const proibidos = [cliente.cpf, cliente.ip, cliente.name, cliente.first_name, cliente.email, cliente.token, endereco.street, endereco.zipcode,
    endereco.neighborhood, endereco.city, String(ler("aviso-order-created").resource.ip)];
  for (const lido of [pedido(), carrinho()]) {
    const tudo = JSON.stringify(lido);
    for (const p of proibidos) assert.ok(!tudo.includes(p), "dado de pessoa na leitura");
  }
});

test("carrinho e o pedido dele têm a mesma compra", () => {
  assert.equal(carrinho().compra, pedido().compra);
  assert.equal(carrinho({ token: null }).compra, pedido({ cart_token: null }).compra, "sem token, o id do carrinho");
  assert.equal(pedido({ cart_token: null, metadata: { data: [] } }).compra, "p:760528335");
  assert.equal(carrinho().checkout?.host, "loja-exemplo.example");
  assert.equal(carrinho().checkout?.caminho, "/cart", "sem o token da sacola");
});

test("origem: UTM, gclid ou pagina; sem nenhum, nula", () => {
  const nada = { utm_source: null, utm_medium: null, utm_campaign: null, utm_term: null, utm_content: null };
  assert.equal(pedido({ ...nada, metadata: meta({ v: "x", cart_id: "1", fbclid: "f" }) }).origem, null);
  assert.equal(pedido({ ...nada, metadata: { data: [] } }).origem, null);
  assert.equal(pedido({ ...nada, metadata: meta({ pagina: "kit-azul" }) }).origem?.pagina, "kit-azul");
  assert.equal(pedido({ ...nada, metadata: meta({ gclid: "g1", ad_id: "120", ttclid: "t" }) }).origem?.x?.gclid, "g1");
  assert.equal(pedido({ ...nada, utm_campaign: "natal", metadata: { data: [] } }).origem?.u?.c, "natal");
  assert.equal(pedido({ ...nada, utm_campaign: "natal", metadata: meta({ utm_campaign: "do-link" }) }).origem?.u?.c, "do-link");
});

const SEM_UTM = { utm_source: null, utm_medium: null, utm_campaign: null, utm_term: null, utm_content: null };

test("fonte: a primeira com valor entre utm_source, src, source e origem; só `src` já é origem", () => {
  const fonte = (muda: object, m: Record<string, unknown> = {}) => pedido({ ...SEM_UTM, ...muda, metadata: meta(m) }).origem?.u?.s;
  assert.equal(fonte({}, { src: "bio" }), "bio");
  assert.equal(fonte({}, { origem: "d", source: "c", src: "b" }), "b");
  assert.equal(fonte({}, { origem: "d", source: "c", src: " " }), "c");
  assert.equal(fonte({}, { origem: "d" }), "d");
  assert.equal(fonte({ utm_source: "ig" }, { src: "bio" }), "ig");
  assert.equal(fonte({}, { src: "ana@example.com 123.456.789-09" }), ":id :id");
  assert.equal(fonte({}, { src: "x".repeat(300) })?.length, 200);
});

test("recuperação da própria Yampi não é origem: as UTMs dela saem, e fica o que o site mandou", () => {
  const whats = { ...SEM_UTM, utm_source: "WhatsApp_Yampi", utm_campaign: "recuperacao", utm_content: "x" };
  const email = { ...SEM_UTM, utm_source: "Email", utm_medium: "frequency_short", utm_term: "x" };
  for (const r of [whats, email]) {
    assert.equal(pedido({ ...r, metadata: { data: [] } }).origem, null, "sem mais nada, só o contato");
    assert.deepEqual(JSON.parse(JSON.stringify(pedido({ ...r, metadata: meta({ src: "bio" }) }).origem?.u)), { s: "bio" });
    assert.equal(pedido({ ...r, metadata: meta({ gclid: "g1" }) }).origem?.x?.gclid, "g1");
    assert.equal(pedido({ ...r, metadata: meta({ pagina: "kit" }) }).origem?.u?.s, undefined);
    assert.equal(carrinho({ ...r, metadata: { data: [] } }).origem, null);
  }
  assert.equal(pedido({ ...email, utm_medium: "newsletter", metadata: { data: [] } }).origem?.u?.s, "Email", "o e-mail da loja é origem");
  assert.equal(pedido({ ...whats, metadata: meta({ utm_source: "ig", utm_campaign: "natal" }) }).origem?.u?.c, "natal", "a UTM do link do site continua");
});

test("a UTM do cadastro da cliente é de outra compra e não conta", () => {
  const r = ler("aviso-order-created").resource;
  const customer = { data: { ...(r.customer as { data: object }).data, utm_source: "antiga" } };
  assert.equal(pedido({ customer, metadata: { data: [] } }).origem, null);
});

test("texto de link forjado: e-mail sai da UTM, emoji não é cortado ao meio, clique gigante fica de fora", () => {
  const o = pedido({ metadata: meta({ utm_source: "ana@example.com", utm_campaign: "a" + "😀".repeat(300), utm_term: "x".repeat(190) + " joana@example.com", gclid: "g".repeat(301) }) }).origem;
  assert.equal(o?.u?.s, ":id");
  assert.equal(Array.from(o?.u?.c ?? "").length, 200);
  assert.ok(o?.u?.c?.isWellFormed());
  assert.ok(!o?.u?.t?.includes("joana"));
  assert.equal(o?.x?.gclid, undefined);
});

test("dado de pessoa digitado no link: sai da UTM, e o clique com ele fica de fora", () => {
  const o = pedido({ metadata: meta({ utm_source: "ana%40example.com", utm_campaign: "natal 123.456.789-09", gclid: "ana@example.com", fbclid: "ana%40example.com", pagina: "kit" }) }).origem;
  assert.deepEqual([o?.u?.s, o?.u?.c, o?.x], [":id", "natal :id", {}]);
});

test("gj só no formato da chave", () => {
  assert.equal(pedido({ metadata: meta({ gj: GJ }) }).gj, GJ);
  for (const torto of [GJ + "x", GJ.toUpperCase(), "1 or 1=1", "", 5, { a: 1 }]) assert.equal(pedido({ metadata: meta({ gj: torto }) }).gj, null);
});

test("pago em: o primeiro status pago do histórico; sem ele, a captura", () => {
  const statuses = { data: [
    { alias: "delivered", created_at: em("20:00:00") }, { alias: "paid", created_at: em("18:50:00") }, { alias: "waiting_payment", created_at: em("18:40:00") },
  ] };
  assert.equal(pedido({ statuses }).pagoEm?.toISOString(), "2026-08-24T21:50:00.000Z");
  assert.equal(pedido({ statuses: { data: [] }, transactions: { data: [{ captured_at: null }, { captured_at: em("19:00:00") }] } }).pagoEm?.toISOString(), "2026-08-24T22:00:00.000Z");
});

test("cliente anonimizada, sem telefone nem e-mail, ou telefone torto", () => {
  const c = (muda: object) => pedido({ customer: { data: { id: 9, ...muda } } }).contato;
  const phone = { full_number: "11900000000" };
  assert.deepEqual(c({ phone, anonymized: true }), { telefone: null, chaves: [] });
  assert.deepEqual(c({}), { telefone: null, chaves: [] });
  assert.deepEqual(c({ phone: { full_number: "123" }, email: "torto" }), { telefone: null, chaves: [] });
  assert.deepEqual(c({ phone }).chaves.map((k) => k.tipo), ["telefone", "yampi"]);
  assert.deepEqual(pedido({ customer: { data: [] } }).contato, { telefone: null, chaves: [] });
});

test("recusa: só o contato e o código do link", () => {
  const r = ler("aviso-order-created").resource;
  const lido = lerAvisoDaYampi("transaction.payment.refused", { resource: { id: 1, created_at: em("10:00:00"), customer: r.customer, metadata: meta({ gj: GJ, pagina: "kit" }) } });
  assert.deepEqual(Object.keys(lido ?? {}).sort(), ["contato", "em", "gj", "tipo"]);
  assert.equal(lido?.gj, GJ);
});

test("aviso torto não se lê, e não lança", () => {
  for (const p of [null, 5, "x", [], {}, { resource: null }, { resource: { id: 1 } }]) assert.equal(lerAvisoDaYampi("order.paid", p), null);
  assert.equal(pedido({ id: null }), null);
  assert.equal(pedido({ updated_at: null }), null);
  assert.equal(pedido({ created_at: "ontem" }), null);
  assert.equal(lerAvisoDaYampi("product.updated", ler("aviso-order-created")), null);
  assert.equal(pedido({ value_total: "abc" }).valor, null);
  assert.equal(pedido({ value_total: "10.50" }).valor, 10.5);
});

test("o utm_id do link acompanha a origem", () => {
  const o = pedido({ metadata: meta({ utm_source: "ig", utm_id: "120210000000000001" }) }).origem;
  assert.equal(o?.u?.i, "120210000000000001");
});
