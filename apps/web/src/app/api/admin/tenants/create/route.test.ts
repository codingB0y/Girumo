import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";

import { lerConvite } from "@/lib/auth/codigo-do-convite";
import { servirAdmin } from "@/test/admin-falso";
import type { Linha } from "@/test/postgrest-filtrante";
import { servirResend } from "@/test/resend-falso";

/** Criar loja pelo admin, na rota de verdade: o login, a ficha, a adesão e o e-mail que a pessoa recebe. */

const EMAIL = "pessoa@loja.test";
const ID = "33333333-3333-4333-8333-333333333333";
const OUTRA_LOJA = "44444444-4444-4444-8444-444444444444";
const PLANO = "22222222-2222-4222-8222-222222222222";
const PLANO_M = "22222222-2222-4222-8222-333333333333";
const tabelas: Record<string, Linha[]> = {
  organizations: [], users: [], memberships: [], legal_acceptances: [], subscriptions: [], tenant_settings: [], admin_alerts: [], logs: [],
  // Com um plano de entrada no catálogo, a loja nasce com assinatura sem escolher plano nenhum.
  plans: [{ id: PLANO, code: "FREE", name: "Entrada", active: true }, { id: PLANO_M, code: "GROWTH", name: "Growth", active: true }],
};
const mundo = servirAdmin(tabelas);
const resend = servirResend();
const erros: string[] = [];
beforeEach(() => {
  tabelas.memberships = [];
  tabelas.legal_acceptances = [];
  erros.length = 0;
  mock.method(console, "error", (...partes: unknown[]) => void erros.push(partes.map(String).join(" ")));
});

async function criar(extra: Record<string, unknown> = {}) {
  const { NextRequest } = await import("next/server");
  const { POST } = await import("./route");
  const corpo = { name: "Loja <b>Exemplo</b>", slug: "loja-exemplo", ownerEmail: " Pessoa@Loja.test ", sendInvite: true, ...extra };
  const res = await mundo.comoAdmin(() => POST(new NextRequest("http://girumo.test/api/admin/tenants/create", { method: "POST", body: JSON.stringify(corpo) })));
  const texto = await res.text();
  assert.doesNotMatch(texto, /codigo=|accept-invite/, "o link do convite saiu na resposta do admin");
  return { status: res.status, corpo: JSON.parse(texto) as { error: string; message: string; aviso: string | null; attention: boolean } };
}
const escrita = (tabela: string) => mundo.escritas.find((e) => e.tabela === tabela)?.corpo as Linha | undefined;

test("e-mail novo: nascem o login, a ficha e a adesão, e o convite sai", async () => {
  const { status, corpo } = await criar();
  assert.equal(status, 200, corpo.error);
  assert.deepEqual([corpo.message, corpo.aviso, corpo.attention], ["Loja criada. O convite foi para o e-mail da pessoa.", "convite", false]);
  const [login] = mundo.logins;
  assert.equal(login.email, EMAIL);
  const ficha = escrita("users");
  assert.deepEqual([ficha?.auth_user_id, ficha?.email, ficha?.name], [login.id, EMAIL, "pessoa"]);
  assert.deepEqual([escrita("memberships")?.user_id, escrita("memberships")?.role], [login.id, "owner"]);

  assert.equal(resend.emails.length, 1);
  assert.equal(resend.emails[0].to, EMAIL);
  assert.match(resend.emails[0].html, /Loja &lt;b&gt;Exemplo&lt;\/b&gt;/);
  const codigo = decodeURIComponent(/https:\/\/app\.exemplo\.test\/accept-invite#codigo=([^"]+)"/.exec(resend.emails[0].html)![1]);
  const lido = lerConvite(codigo, process.env.AUTH_SECRET!);
  assert.deepEqual([lido?.authUserId, lido?.saiuPara(EMAIL)], [login.id, true]);
  assert.ok(!(JSON.stringify([mundo.logs, mundo.escritas]) + erros.join()).includes(codigo), "o código ficou gravado");
});

test("a ficha usa a chave única que existe: por loja e pessoa", async () => {
  const urls: string[] = [];
  mundo.recusar = ({ tabela, url }) => (tabela === "users" && void urls.push(url.searchParams.get("on_conflict") ?? ""), false);
  await criar();
  assert.deepEqual(urls, ["tenant_id,auth_user_id"]);
});

test("e-mail que já existe na segunda página da lista: usa o login que há", async () => {
  mundo.porPagina = 2;
  mundo.logins.push({ id: "1", email: "a@loja.test" }, { id: "2", email: "b@loja.test" }, { id: ID, email: EMAIL, user_metadata: { name: "Pessoa Exemplo" } });
  const { corpo } = await criar();
  assert.equal(corpo.aviso, "convite");
  assert.equal(mundo.logins.length, 3);
  assert.deepEqual([escrita("memberships")?.user_id, escrita("users")?.name], [ID, "Pessoa Exemplo"]);
});

test("quem já entrou, sem outra loja: o e-mail leva ao login, sem código", async () => {
  mundo.logins.push({ id: ID, email: EMAIL, last_sign_in_at: "2026-12-01T00:00:00Z" });
  const { corpo } = await criar();
  assert.deepEqual([corpo.message, corpo.attention], ["Loja criada. A pessoa já tem conta: mandamos um e-mail para ela entrar.", false]);
  assert.match(resend.emails[0].html, /https:\/\/app\.exemplo\.test\/login"/);
  assert.doesNotMatch(resend.emails[0].html, /codigo=/);

  // Quem entrou só pelo convite de uma equipe: o Auth não tem a hora, e o aceite dos termos conta.
  mundo.logins[0].last_sign_in_at = undefined;
  tabelas.legal_acceptances = [{ auth_user_id: ID, accepted_at: "2026-12-01T00:00:00Z" }];
  assert.equal((await criar()).corpo.aviso, "tem_conta");
});

test("quem já tem outra loja: nenhum e-mail, e a resposta explica", async () => {
  tabelas.memberships = [{ tenant_id: OUTRA_LOJA, user_id: ID, role: "owner", accepted_at: "2026-12-01T00:00:00Z", created_at: "2026-12-01T00:00:00Z" }];
  for (const last_sign_in_at of ["2026-12-01T00:00:00Z", undefined]) {
    mundo.logins.splice(0, Infinity, { id: ID, email: EMAIL, last_sign_in_at });
    const { corpo } = await criar();
    assert.deepEqual([corpo.message, corpo.attention], ["Loja criada. Esta pessoa já tem outra loja, e o painel dela abre a mais antiga.", true]);
  }
  // Convite de equipe que ela não aceitou não é loja dela.
  tabelas.memberships[0].accepted_at = null;
  assert.equal((await criar()).corpo.aviso, "convite");
  assert.equal(resend.emails.length, 1);
});

test("a adesão não gravou: nenhum convite sai, e a resposta diz o que fazer", async () => {
  mundo.recusar = ({ metodo, tabela }) => metodo === "POST" && tabela === "memberships" && { code: "23505", message: "recusado" };
  const { status, corpo } = await criar();
  assert.deepEqual([status, corpo.aviso, corpo.attention], [200, null, true]);
  assert.match(corpo.message, /ficou sem acesso a ela, e o convite não saiu\. Apague esta loja e crie de novo\./);
  assert.deepEqual(resend.emails, []);
});

test("a ficha não gravou: a resposta diz, e o convite sai, porque aceitar grava a ficha", async () => {
  mundo.recusar = ({ tabela }) => tabela === "users" && { code: "42P10", message: `recusado ${EMAIL}` };
  const { corpo } = await criar();
  assert.deepEqual([corpo.message, corpo.attention], ["Loja criada. O convite foi para o e-mail da pessoa. O nome e o e-mail da pessoa não foram gravados na loja.", true]);
  assert.doesNotMatch(erros.join("\n"), /@loja/);
});

test("o envio falhou, ou não deu para saber se a pessoa já entrou: nunca diz que mandou", async () => {
  resend.recusa = true;
  const falhou = ["Loja criada, mas o convite não saiu. Mande de novo na página da loja.", true];
  let { corpo } = await criar();
  assert.deepEqual([corpo.message, corpo.attention], falhou);
  resend.recusa = false;
  mundo.recusar = ({ tabela }) => tabela === "legal_acceptances" && { code: "XX000", message: "fora" };
  mundo.logins.length = 0;
  ({ corpo } = await criar());
  assert.deepEqual([corpo.message, corpo.attention], falhou);
  assert.deepEqual(resend.emails, []);

  mundo.recusar = null;
  resend.recusa = true;
  mundo.logins[0].last_sign_in_at = "2026-12-01T00:00:00Z";
  assert.match((await criar()).corpo.message, /o e-mail não saiu\. A pessoa já tem conta/);
});

test("caixa desmarcada, ou tela antiga que não manda o campo: nenhum e-mail", async () => {
  for (const sendInvite of [false, undefined, "true"]) {
    mundo.logins.length = 0;
    const { corpo } = await criar({ sendInvite });
    assert.equal(corpo.message, "Loja criada, sem convite. Quando quiser, mande na página da loja.");
  }
  mundo.logins[0].last_sign_in_at = "2026-12-01T00:00:00Z";
  assert.equal((await criar({ sendInvite: false })).corpo.aviso, "tem_conta_nao_pedido");
  assert.deepEqual(resend.emails, []);
});

test("sem assinatura: a frase do convite continua, e o problema vem depois", async () => {
  mundo.recusar = ({ metodo, tabela }) => metodo === "POST" && tabela === "subscriptions" && { code: "23503", message: "recusado" };
  const { corpo } = await criar();
  assert.match(corpo.message, /^Loja criada\. O convite foi para o e-mail da pessoa\. A loja está SEM assinatura \(insert_failed\)/);
  assert.equal(corpo.attention, true);

  // O plano escolhido entrou, mas as funções dele não ligaram: o falso não tem as tabelas que elas leem.
  mundo.recusar = null;
  const comPlano = await criar({ planId: PLANO_M, sendInvite: false });
  assert.match(comPlano.corpo.message, /As funções do plano não ligaram/);
});

test("e-mail inválido e quem não é admin: nada nasce", async () => {
  assert.equal((await criar({ ownerEmail: "sem-arroba" })).status, 400);
  mundo.conta = "comum";
  assert.equal((await criar()).status, 401);
  assert.deepEqual([mundo.logins, mundo.escritas, resend.emails], [[], [], []]);
});
