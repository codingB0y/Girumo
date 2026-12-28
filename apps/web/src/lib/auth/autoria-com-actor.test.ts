import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { test } from "node:test";

/**
 * Coluna de autoria grava `actorUserId` do contexto, e nunca `authUserId`: no lugar da loja, os dois são pessoas diferentes. O
 * valor pode passar por três funções antes de chegar à coluna, então a regra é na origem: toda leitura de `authUserId` precisa
 * estar aqui, com o motivo de ser a pessoa. Rota criada amanhã que o ler reprova até dizer por quê.
 */

const RAIZ = join(process.cwd(), "src");
/** Onde não há contexto de loja: o admin com a própria sessão, e quem monta as sessões. */
const FORA = ["app/admin/", "app/api/admin/", "lib/admin/", "lib/admin-guard.ts", "lib/auth/", "lib/auth.ts", "test/"];

const LIMITE = "limite de uso é por pessoa";
const IDENTIDADE = "a conta é da pessoa, e na troca e-mail, senha e exclusão são recusados";
const STRIPE = "de quem é o cliente no Stripe; na troca a cobrança é recusada antes";
const FUNIL = "marco de ativação da loja, não autoria";
const CONEXAO = "quem pode terminar a conexão e escolher a conta";
const DA_VENDEDORA = "de quem é a venda: decide o que a vendedora vê e edita";
const REPASSE = "repassa o contexto com os dois campos";
const NAO_E_DA_LOJA = "não vem do contexto da loja";

const EXCECOES: Record<string, [trecho: string, motivo: string][]> = {
  "app/api/auth/accept-invite/route.ts": [["abrirSessao(req, convite.authUserId", NAO_E_DA_LOJA]],
  "app/api/auth/account/route.ts": [["ctx.authUserId", IDENTIDADE]],
  "app/api/auth/logout/route.ts": [["claims.impersonatedBy ?? claims.authUserId", "quem sai já é o admin na troca"]],
  "app/api/auth/me/route.ts": [["userId: ctx.authUserId,", "a tela mostra a pessoa"]],
  "app/api/billing/checkout/route.ts": [["      authUserId: ctx.authUserId,", STRIPE]],
  "app/api/billing/instagram/assinar/route.ts": [["resolveTenantCustomerId({", STRIPE]],
  "app/api/billing/instagram/checkout/route.ts": [["resolveTenantCustomerId({", STRIPE]],
  "app/api/billing/montagem/route.ts": [["authUserId: ctx.authUserId, actorUserId: ctx.actorUserId", REPASSE]],
  "app/api/billing/recuperar/checkout/route.ts": [["resolveTenantCustomerId({", STRIPE]],
  "app/api/campanhas/[slug]/messages/route.ts": [["const authUserId = (await getSessionClaims())?.authUserId ?? null;", FUNIL]],
  "app/api/campanhas/route.ts": [["trackFunnelEvent({", FUNIL]],
  "app/api/comunidades/route.ts": [["criarComunidade(ctx.tenantId, { nome: validado.nome }, ctx.authUserId)", FUNIL]],
  "app/api/groups/sync/route.ts": [["    userId: ctx.authUserId,", FUNIL]],
  "app/api/integracoes/bling/conectar/route.ts": [["!ctx.authUserId ||", CONEXAO], ["userId = ctx.authUserId;", CONEXAO]],
  "app/api/integracoes/melhor-envio/conectar/route.ts": [["!ctx.authUserId ||", CONEXAO], ["iniciarConexao({", CONEXAO]],
  "app/api/jornada/codigo/[codigo]/route.ts": [["buscasDemais(", LIMITE]],
  "app/api/jornada/quem/route.ts": [["buscasDemais(", LIMITE]],
  "app/api/members/route.ts": [["actor: { role: ctx.role, authUserId: ctx.authUserId },", "ninguém remove a si mesmo"]],
  "app/api/testimonials/route.ts": [['.eq("auth_user_id", sessao.authUserId)', "o nome da pessoa; na troca a rota recusa"]],
  "app/api/vendas/[id]/origem/route.ts": [["pedido.created_by !== caller.authUserId", DA_VENDEDORA], ["buscasDemais(", LIMITE]],
  "app/api/vendas/contato/route.ts": [["checkRateLimit(", LIMITE]],
  "app/api/vendas/route.ts": [["buscasDemais(", LIMITE]],
  "lib/billing/setup-ok.ts": [["resolveTenantCustomerId({", STRIPE]],
  "lib/billing/tenant-customer.ts": [["auth_user_id: i.authUserId", STRIPE]],
  "lib/bling/homologacao-resposta.ts": [["admin ${admin.authUserId}", NAO_E_DA_LOJA]],
  "lib/chat/painel-api.ts": [["userId: ctx.authUserId, actorUserId: ctx.actorUserId", REPASSE]],
  "lib/encerramento/avisar.ts": [["getUserById(a.authUserId)", NAO_E_DA_LOJA]],
  "lib/encerramento/tela.ts": [["a.authUserId === login", NAO_E_DA_LOJA]],
  "lib/google-ads/rotas.ts": [["!ctx.authUserId ||", CONEXAO], ["userId: ctx.authUserId };", CONEXAO]],
  "lib/legal-acceptance.ts": [["auth_user_id: input.authUserId,", "o aceite do cadastro, feito pela própria pessoa"]],
  "lib/route-tenant-context.ts": [["authUserId: user.authUserId,", REPASSE]],
  "lib/session-tenant.ts": [["const { authUserId, impersonatedBy } = sessao;", "a loja sai das adesões da pessoa"]],
  "lib/stores/vendas.ts": [
    ["p_created_by: input.caller.authUserId,", DA_VENDEDORA],
    ["p_only_author: hasSellerLimits(caller.role) ? caller.authUserId", DA_VENDEDORA],
    ['.eq("created_by", caller.authUserId)', DA_VENDEDORA],
    ["sale.created_by === caller.authUserId", DA_VENDEDORA],
    ["created_by.eq.${caller.authUserId}", DA_VENDEDORA],
  ],
  "lib/supabase/tenant-context.ts": [["authUserId = claims.authUserId;", "é quem define os dois campos"]],
  "lib/vendas/request.ts": [["!ctx.authUserId ||", REPASSE], ["authUserId: ctx.authUserId, actorUserId: ctx.actorUserId", REPASSE]],
};

const LEITURA = /[\w)\]!]\??\.authUserId\b|\["authUserId"\]|\{[^{}]*\bauthUserId\b[^{}]*\}\s*=(?![=>])/g;

/** A linha de cada leitura de `authUserId`. */
function leituras(codigo: string): string[] {
  return [...codigo.matchAll(LEITURA)].map((m) => {
    const onde = m.index + m[0].indexOf("authUserId");
    return codigo.slice(codigo.lastIndexOf("\n", onde) + 1).split("\n", 1)[0];
  });
}

const arquivos = readdirSync(RAIZ, { recursive: true, encoding: "utf8" })
  .map((f) => f.split(sep).join("/"))
  .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) && !FORA.some((p) => f.startsWith(p)));

test("a varredura enxerga as formas de ler o campo", () => {
  for (const [codigo, quantas] of [
    ["x({ created_by: ctx.authUserId });", 1],
    ["const { tenantId, authUserId } = await getRouteTenantContext(req);", 1],
    ["const {\n  tenantId,\n  authUserId: quem,\n} = ctx;", 1],
    ["const id = (await getSessionClaims())?.authUserId ?? null;", 1],
    ["x({ created_by: ctx.actorUserId });", 0],
    ["async function f(authUserId: string) { return authUserId; }", 0],
  ] as const) {
    assert.equal(leituras(codigo).length, quantas, codigo);
  }
});

test("quem lê authUserId do contexto diz por que é a pessoa; autoria usa actorUserId", () => {
  const semMotivo = arquivos.flatMap((f) =>
    leituras(readFileSync(join(RAIZ, f), "utf8"))
      .filter((linha) => !(EXCECOES[f] ?? []).some(([trecho]) => linha.includes(trecho)))
      .map((linha) => `${f}: ${linha.trim()}`),
  );
  assert.deepEqual(semMotivo, [], "coluna de autoria grava actorUserId; se aqui é mesmo a pessoa, inclua a exceção com o motivo");
});

test("nenhuma exceção sobra: a que não casa com nada sai da lista", () => {
  const sobrando = Object.entries(EXCECOES).flatMap(([f, trechos]) => {
    const linhas = arquivos.includes(f) ? leituras(readFileSync(join(RAIZ, f), "utf8")) : [];
    return trechos.filter(([trecho]) => !linhas.some((l) => l.includes(trecho))).map(([trecho]) => `${f}: ${trecho}`);
  });
  assert.deepEqual(sobrando, []);
});

test("nenhuma linha põe authUserId numa coluna de autoria, fora a da venda", () => {
  const AUTORIA = /\b(actor_user_id|\w+_by|\w+_por|actorUserId|autor|por|criadoPor)["']?\s*:\s*[^,}\n]*\bauthUserId\b/;
  const achados = arquivos.flatMap((f) =>
    readFileSync(join(RAIZ, f), "utf8").split("\n").filter((l) => AUTORIA.test(l)).map((l) => `${f}: ${l.trim()}`));
  assert.deepEqual(achados.sort(), [
    // A loja nasce no cadastro, com a sessão da própria pessoa.
    "app/api/auth/signup/route.ts: .insert({ name, slug, created_by: authUserId })",
    // De quem é a venda: decide o que a vendedora vê e edita.
    "lib/stores/vendas.ts: p_created_by: input.caller.authUserId,",
    // Onde o campo nasce: fora da troca, os dois são a mesma pessoa.
    "lib/supabase/tenant-context.ts: actorUserId: claims ? actorOf(claims) : authUserId,",
  ]);
});
