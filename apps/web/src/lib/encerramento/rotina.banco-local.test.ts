import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import {
  apagarAcessosVencidos, contarAcessosVencidos, exclusoesParadas, gravarChave, lerChave, lojasSemDono, ultimasExclusoes, type Chave,
} from "@/lib/stores/encerramentos";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { conferirExclusoes, DEPS as DA_CONFERENCIA } from "./conferir";
import { somarDias } from "./prazo";
import { apagarSemToque, DEPS } from "./rotina";

/** O que a tela e a rotina leem e apagam, no banco de verdade. Quem roda: infra/e2e/integracao.sh. */

const LOCAL = process.env.SUPABASE_URL === "http://127.0.0.1:54321";
const opcoes = { skip: LOCAL ? false : "só no banco local do e2e: a chave vale para o banco inteiro" };
const AGORA = new Date();
const haDias = (dias: number) => somarDias(AGORA, -dias).toISOString();
const ADMIN = randomUUID();
const lojas = {
  comDono: randomUUID(), convidado: randomUUID(), porAceitar: randomUUID(), soEquipe: randomUUID(), ninguem: randomUUID(), encerradaSemDono: randomUUID(),
  noPonto: randomUUID(), comPlano: randomUUID(), suspensa: randomUUID(), suspensaAntes: randomUUID(), cedo: randomUUID(), sumiu: randomUUID(),
};
const nossas = new Set<string>(Object.values(lojas));
let login = "";
let chaveDeAntes: Chave;

async function gravar(tabela: string, linhas: object[]): Promise<void> {
  const { error } = await getSupabaseAdmin().from(tabela).insert(linhas);
  assert.ifError(error);
}

before(async () => {
  if (!LOCAL) return;
  chaveDeAntes = await lerChave();
  const { data, error } = await getSupabaseAdmin().auth.admin.createUser({ email: `rotina-${ADMIN.slice(0, 8)}@apagar-loja.invalid`, email_confirm: true });
  assert.ifError(error);
  login = data.user!.id;
  const loja = (nome: keyof typeof lojas, extra: object = {}) => ({ id: lojas[nome], tenant_id: lojas[nome], name: nome, slug: `rotina-${lojas[nome].slice(0, 8)}`, status: "active", ...extra });
  await gravar("organizations", [
    loja("comDono"), loja("convidado"), loja("porAceitar"), loja("soEquipe"), loja("ninguem"),
    loja("encerradaSemDono", { status: "canceled", closed_at: haDias(5) }),
    loja("noPonto", { status: "canceled", closed_at: haDias(88) }), loja("comPlano", { status: "canceled", closed_at: haDias(88) }),
    loja("suspensa", { status: "suspended", closed_at: haDias(200) }), loja("cedo", { status: "canceled", closed_at: haDias(86) }),
    // Nós a suspendemos, e o dono apagou a conta depois.
    loja("suspensaAntes", { status: "canceled", closed_at: haDias(200), suspended_at: haDias(200) }),
  ].map((l) => ({ closed_at: null, suspended_at: null, ...l })));
  const { data: planos } = await getSupabaseAdmin().from("plans").select("id").limit(1);
  await gravar("subscriptions", [{ tenant_id: lojas.comPlano, plan_id: planos![0].id, status: "active" }]);
  const membro = (nome: keyof typeof lojas, extra: object) => ({ tenant_id: lojas[nome], user_id: login, role: "owner", accepted_at: haDias(100), invited_email: null, ...extra });
  await gravar("memberships", [
    membro("comDono", {}), membro("soEquipe", { role: "admin" }), membro("convidado", { user_id: null, accepted_at: null, invited_email: "convidada@apagar-loja.invalid" }),
    membro("porAceitar", { accepted_at: null }),
  ]);
});

after(async () => {
  if (!LOCAL) return;
  const banco = getSupabaseAdmin();
  await gravarChave(chaveDeAntes.ligada, chaveDeAntes.por ?? ADMIN);
  await banco.from("access_records").delete().in("tenant_id", [...nossas]);
  await banco.from("admin_alerts").delete().in("tenant_id", [...nossas]);
  await banco.from("admin_alerts").delete().like("message", `Loja ${lojas.sumiu.slice(0, 8)}.%`);
  await banco.from("organizations").delete().in("id", [...nossas]);
  await banco.auth.admin.deleteUser(login);
});

test("sem dono: a loja no ar em que ninguém aceitou ser dono, mesmo com equipe ou com convite na rua", opcoes, async () => {
  const achadas = (await lojasSemDono()).filter((l) => nossas.has(l.id)).map((l) => l.nome).sort();
  assert.deepEqual(achadas, ["convidado", "ninguem", "porAceitar", "soEquipe"]);
});

test("o registro de acesso com mais de 6 meses sai, de qualquer loja, e o de 5 meses fica; a tela só acusa o que a rotina já devia ter apagado", opcoes, async () => {
  await apagarAcessosVencidos(AGORA);
  const acesso = (loja: string, dias: number) => ({ tenant_id: loja, auth_user_id: login, ip: "203.0.113.9", accessed_at: haDias(dias), source: "entrada" });
  await gravar("access_records", [...[150, 183, 185, 400].map((dias) => acesso(lojas.sumiu, dias)), acesso(lojas.comDono, 200)]);
  assert.equal(await contarAcessosVencidos(AGORA), 2);
  assert.equal(await apagarAcessosVencidos(AGORA), 3);
  assert.equal(await contarAcessosVencidos(AGORA), 0);
  const { data } = await getSupabaseAdmin().from("access_records").select("accessed_at").eq("auth_user_id", login).order("accessed_at");
  assert.deepEqual(data?.map((a) => new Date(a.accessed_at as string).toISOString()), [haDias(183), haDias(150)]);
});

test("com a chave ligada a rotina apaga só o que pode, e a tela conta o que ela fez; desligada, nada", opcoes, async (t) => {
  const avisos = t.mock.method(console, "warn", () => {});
  // Parou depois de a loja sair.
  await gravar("organizations", [{ id: lojas.sumiu, tenant_id: lojas.sumiu, name: "sumiu", slug: `rotina-${lojas.sumiu.slice(0, 8)}`, status: "canceled" }]);
  await gravar("store_deletions", [{ tenant_id: lojas.sumiu, started_at: haDias(2) }]);
  assert.ifError((await getSupabaseAdmin().from("organizations").delete().eq("id", lojas.sumiu)).error);
  assert.deepEqual((await exclusoesParadas()).filter((p) => nossas.has(p.loja)).map((p) => [p.loja, p.nome]), [[lojas.sumiu, null]]);
  // O banco local é de todos os testes: a rotina de verdade, mas só sobre as lojas deste arquivo.
  const deps = {
    ...DEPS,
    encerradas: async (limite: Date) => (await DEPS.encerradas(limite)).filter((l) => nossas.has(l.id)),
    paradas: async () => (await DEPS.paradas()).filter((p) => nossas.has(p.loja)),
  };
  const noAr = async () => ((await getSupabaseAdmin().from("organizations").select("name").in("id", [...nossas]).order("name")).data ?? []).map((l) => l.name as string);

  await gravarChave(false, ADMIN);
  const antes = await noAr();
  assert.equal(await apagarSemToque(AGORA, deps), null);
  assert.deepEqual(await noAr(), antes);

  await gravarChave(true, ADMIN);
  const { ligada, por } = await lerChave();
  assert.deepEqual([ligada, por], [true, ADMIN]);

  // Não terminou, e a loja já não está aqui: o banco recusa o aviso que aponta para ela, e ele vai só com o código.
  const teimosa = { ...deps, encerradas: async () => [], apagar: async () => ({ ok: false as const, motivo: "falhou" as const, mensagem: "Storage fora.", faltaram: [] }) };
  assert.deepEqual(await apagarSemToque(AGORA, teimosa), { lojas: 0, ficaram: 1 });
  const codigo = `Loja ${lojas.sumiu.slice(0, 8)}.`;
  const { data: daQueSaiu } = await getSupabaseAdmin().from("admin_alerts").select("tenant_id, message").like("message", `${codigo}%`);
  assert.deepEqual(daQueSaiu, [{ tenant_id: null, message: `${codigo} Storage fora.` }]);
  avisos.mock.resetCalls();

  assert.deepEqual(await apagarSemToque(AGORA, deps), { lojas: 2, ficaram: 1 });
  assert.match(String(avisos.mock.calls[0].arguments[0]), new RegExp(`${lojas.comPlano}.*plano valendo`));
  const { data: noSino } = await getSupabaseAdmin().from("admin_alerts").select("tenant_id, message").in("tenant_id", [...nossas]);
  assert.deepEqual(noSino?.map((a) => a.tenant_id), [lojas.comPlano]);
  assert.match(noSino![0].message as string, /^Loja [0-9a-f]{8}\. Esta loja tem um plano valendo\. Revogue .* Nada foi apagado\.$/);
  assert.deepEqual(await noAr(), antes.filter((nome) => nome !== "noPonto"));

  const feitas = (await ultimasExclusoes()).filter((u) => nossas.has(u.loja));
  assert.deepEqual(new Map(feitas.map((u) => [u.loja, u.automatica])), new Map([[lojas.noPonto, true], [lojas.sumiu, false]]));
  assert.ok(feitas.every((u) => u.terminou));
  const nossasParadas = async () => (await exclusoesParadas()).filter((p) => nossas.has(p.loja));
  assert.deepEqual(await nossasParadas(), []);

  // Uma sincronização que já tinha começado grava depois: a tabela não tem FK que recuse.
  await gravar("group_participants", [{ tenant_id: lojas.noPonto, whatsapp_group_id: "1@g.us", participant_lid: "1@lid", phone: "5511900000000" }]);
  const daConferencia = { ...DA_CONFERENCIA, terminadas: async () => (await DA_CONFERENCIA.terminadas()).filter((e) => nossas.has(e.loja)), paradas: nossasParadas };
  await conferirExclusoes(daConferencia);
  assert.deepEqual((await nossasParadas()).map((p) => [p.loja, p.nome]), [[lojas.noPonto, null]]);
  assert.equal((await apagarSemToque(AGORA, deps))?.lojas, 1);
  assert.deepEqual(await nossasParadas(), []);
  assert.deepEqual((await getSupabaseAdmin().from("group_participants").select("phone").eq("tenant_id", lojas.noPonto)).data, []);
});
