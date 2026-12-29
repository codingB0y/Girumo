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
  tabelas.organizations = [];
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
  return { status: res.status, corpo: JSON.parse(texto) as { error: string; code?: string; account?: Linha; message: string; aviso: string | null; attention: boolean } };
}
/** O mesmo pedido, depois de o admin conferir a conta mostrada. */
const confirmar = (extra: Record<string, unknown> = {}) => criar({ confirmedAccountId: ID, ...extra });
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

/** Nada nasceu e nada saiu: nem login, nem linha em tabela nenhuma, nem e-mail. */
function nadaNasceu(logins: number) {
  assert.deepEqual([mundo.logins.length, mundo.escritas, resend.emails], [logins, [], []]);
}

test("e-mail que já tem conta: pergunta antes, mostra a conta, e nada nasce", async () => {
  // O Auth guarda como veio; o pedido também chega com maiúscula.
  mundo.logins.push({ id: ID, email: "Pessoa@loja.test", created_at: "2026-12-12T15:00:00Z", last_sign_in_at: "2026-12-20T15:00:00Z", user_metadata: { name: "Pessoa Exemplo" } });
  tabelas.organizations = [{ id: PLANO, slug: "nova", name: "Exemplo Nova" }, { id: OUTRA_LOJA, slug: "antiga", name: "Exemplo Antiga" }, { id: PLANO_M, slug: "alheia", name: "De Outra Pessoa" }];
  const adesao = { user_id: ID, role: "owner", accepted_at: "2026-12-01T00:00:00Z" };
  tabelas.memberships = [
    { ...adesao, tenant_id: PLANO, created_at: "2026-12-15T00:00:00Z" },
    { ...adesao, tenant_id: OUTRA_LOJA, created_at: "2026-12-12T00:00:00Z" },
    { ...adesao, tenant_id: PLANO_M, user_id: "1", created_at: "2026-12-01T00:00:00Z" },
  ];
  const { status, corpo } = await criar();
  assert.equal(status, 409);
  assert.deepEqual(corpo, {
    error: "Este e-mail já tem conta na Girumo. Atualize a página e tente de novo para conferir a conta antes de criar a loja.",
    code: "conta_existente",
    account: { id: ID, createdAt: "2026-12-12T15:00:00Z", lastSignInAt: "2026-12-20T15:00:00Z", entered: true, stores: ["Exemplo Antiga", "Exemplo Nova"] },
  });
  nadaNasceu(1);
  assert.doesNotMatch(erros.join("\n"), /@loja/i);
});

test("a conta mostrada diz se alguém já entrou, mesmo sem a hora da entrada", async () => {
  mundo.logins.push({ id: ID, email: EMAIL, created_at: "2026-12-12T15:00:00Z" });
  const conta = { id: ID, createdAt: "2026-12-12T15:00:00Z", lastSignInAt: null, stores: [] };
  assert.deepEqual((await criar()).corpo.account, { ...conta, entered: false });
  tabelas.legal_acceptances = [{ auth_user_id: ID, accepted_at: "2026-12-01T00:00:00Z" }];
  assert.deepEqual((await criar()).corpo.account, { ...conta, entered: true });
  nadaNasceu(1);
});

test("a confirmação é da conta mostrada: com outro id, ou com um sim qualquer, pergunta de novo", async () => {
  mundo.logins.push({ id: ID, email: EMAIL });
  for (const confirmedAccountId of [OUTRA_LOJA, true, "true", "", null, [ID]]) {
    const { status, corpo } = await criar({ confirmedAccountId });
    assert.deepEqual([status, corpo.code, corpo.account?.id], [409, "conta_existente", ID]);
  }
  nadaNasceu(1);
});

test("a conta nasceu entre a busca e a criação: pergunta, e não usa a conta", async () => {
  mundo.noAuth = (chave) => {
    if (chave.startsWith("POST") && mundo.logins.length === 0) mundo.logins.push({ id: ID, email: EMAIL });
  };
  const { status, corpo } = await criar();
  assert.deepEqual([status, corpo.code, corpo.account?.id], [409, "conta_existente", ID]);
  nadaNasceu(1);
});

test("não deu para ler a conta ou as lojas dela: 503, e nada nasce", async () => {
  const naoDeu = [503, "Não deu para conferir a conta deste e-mail. Tente de novo.", undefined];
  const pedir = async (extra = {}) => {
    const { status, corpo } = await criar(extra);
    return [status, corpo.error, corpo.code];
  };
  mundo.noAuth = (chave) => (chave.startsWith("GET") ? { status: 500, code: "unexpected_failure" } : undefined);
  assert.deepEqual(await pedir(), naoDeu);
  nadaNasceu(0);
  // Nem com a confirmação: sem ler, não dá para saber se é a mesma conta.
  mundo.logins.push({ id: ID, email: EMAIL });
  assert.deepEqual(await pedir({ confirmedAccountId: ID }), naoDeu);

  mundo.noAuth = null;
  tabelas.memberships = [{ tenant_id: OUTRA_LOJA, user_id: ID, role: "owner", accepted_at: "2026-12-01T00:00:00Z", created_at: "2026-12-01T00:00:00Z" }];
  for (const fora of ["memberships", "legal_acceptances", "organizations"]) {
    // A primeira leitura de `organizations` é a do endereço livre.
    mundo.recusar = ({ tabela, url }) => tabela === fora && !url.searchParams.has("slug") && { code: "XX000", message: `fora ${EMAIL}` };
    assert.deepEqual(await pedir(), naoDeu, fora);
  }
  nadaNasceu(1);
  assert.equal(erros.length, 5);
  assert.doesNotMatch(erros.join("\n"), /@loja/i);
});

test("a loja não nasceu: o login criado para ela some, e o segundo toque não pergunta; a conta que já existia fica", async () => {
  const semLoja = ({ metodo, tabela }: { metodo: string; tabela: string }) => metodo === "POST" && tabela === "organizations" && { code: "XX000", message: "fora" };
  mundo.recusar = semLoja;
  assert.equal((await criar()).status, 500);
  nadaNasceu(0);
  mundo.recusar = null;
  assert.equal((await criar()).status, 200);

  mundo.recusar = semLoja;
  mundo.logins.splice(0, Infinity, { id: ID, email: EMAIL });
  assert.equal((await confirmar()).status, 500);
  assert.deepEqual(mundo.logins.map((l) => l.id), [ID]);
});

test("endereço em uso vem antes da pergunta", async () => {
  mundo.logins.push({ id: ID, email: EMAIL });
  tabelas.organizations = [{ id: OUTRA_LOJA, slug: "loja-exemplo", name: "Exemplo" }];
  const { status, corpo } = await confirmar();
  assert.deepEqual([status, corpo.error, corpo.code], [409, "Slug already exists", undefined]);
  nadaNasceu(1);
});

test("e-mail que já existe na segunda página da lista: pergunta, e confirmada usa o login que há", async () => {
  mundo.porPagina = 2;
  mundo.logins.push({ id: "1", email: "a@loja.test" }, { id: "2", email: "b@loja.test" }, { id: ID, email: EMAIL, user_metadata: { name: "Pessoa Exemplo" } });
  assert.equal((await criar()).corpo.account?.id, ID);
  nadaNasceu(3);
  const { corpo } = await confirmar();
  assert.equal(corpo.aviso, "convite");
  assert.equal(mundo.logins.length, 3);
  assert.deepEqual([escrita("memberships")?.user_id, escrita("users")?.name], [ID, "Pessoa Exemplo"]);
});

test("quem já entrou, sem outra loja: o e-mail leva ao login, sem código", async () => {
  mundo.logins.push({ id: ID, email: EMAIL, last_sign_in_at: "2026-12-01T00:00:00Z" });
  const { corpo } = await confirmar();
  assert.deepEqual([corpo.message, corpo.attention], ["Loja criada. A pessoa já tem conta: mandamos um e-mail para ela entrar.", false]);
  assert.match(resend.emails[0].html, /https:\/\/app\.exemplo\.test\/login"/);
  assert.doesNotMatch(resend.emails[0].html, /codigo=/);

  // Quem entrou só pelo convite de uma equipe: o Auth não tem a hora, e o aceite dos termos conta.
  mundo.logins[0].last_sign_in_at = undefined;
  tabelas.legal_acceptances = [{ auth_user_id: ID, accepted_at: "2026-12-01T00:00:00Z" }];
  assert.equal((await confirmar()).corpo.aviso, "tem_conta");
});

test("quem já tem outra loja: nenhum e-mail, e a resposta explica", async () => {
  tabelas.memberships = [{ tenant_id: OUTRA_LOJA, user_id: ID, role: "owner", accepted_at: "2026-12-01T00:00:00Z", created_at: "2026-12-01T00:00:00Z" }];
  for (const last_sign_in_at of ["2026-12-01T00:00:00Z", undefined]) {
    mundo.logins.splice(0, Infinity, { id: ID, email: EMAIL, last_sign_in_at });
    const { corpo } = await confirmar();
    assert.deepEqual([corpo.message, corpo.attention], ["Loja criada. Esta pessoa já tem outra loja, e o painel dela abre a mais antiga.", true]);
  }
  // Convite de equipe que ela não aceitou não é loja dela.
  tabelas.memberships[0].accepted_at = null;
  assert.equal((await confirmar()).corpo.aviso, "convite");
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
  assert.match((await criar({ confirmedAccountId: mundo.logins[0].id })).corpo.message, /o e-mail não saiu\. A pessoa já tem conta/);
});

test("caixa desmarcada, ou tela antiga que não manda o campo: nenhum e-mail", async () => {
  for (const sendInvite of [false, undefined, "true"]) {
    mundo.logins.length = 0;
    const { corpo } = await criar({ sendInvite });
    assert.equal(corpo.message, "Loja criada, sem convite. Quando quiser, mande na página da loja.");
  }
  mundo.logins[0].last_sign_in_at = "2026-12-01T00:00:00Z";
  assert.equal((await criar({ sendInvite: false, confirmedAccountId: mundo.logins[0].id })).corpo.aviso, "tem_conta_nao_pedido");
  assert.deepEqual(resend.emails, []);
});

test("sem assinatura: a frase do convite continua, e o problema vem depois", async () => {
  mundo.recusar = ({ metodo, tabela }) => metodo === "POST" && tabela === "subscriptions" && { code: "23503", message: "recusado" };
  const { corpo } = await criar();
  assert.match(corpo.message, /^Loja criada\. O convite foi para o e-mail da pessoa\. A loja está SEM assinatura \(insert_failed\)/);
  assert.equal(corpo.attention, true);

  // O plano escolhido entrou, mas as funções dele não ligaram: o falso não tem as tabelas que elas leem.
  mundo.recusar = null;
  mundo.logins.length = 0;
  const comPlano = await criar({ planId: PLANO_M, sendInvite: false });
  assert.match(comPlano.corpo.message, /As funções do plano não ligaram/);
});

test("e-mail inválido e quem não é admin: nada nasce", async () => {
  assert.equal((await criar({ ownerEmail: "sem-arroba" })).status, 400);
  mundo.conta = "comum";
  assert.equal((await criar()).status, 401);
  assert.deepEqual([mundo.logins, mundo.escritas, resend.emails], [[], [], []]);
});
