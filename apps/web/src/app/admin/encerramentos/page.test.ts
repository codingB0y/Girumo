import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ADMIN, servirAdmin } from "@/test/admin-falso";

// O Next usa o runtime automático; sob o tsx o JSX vira `React.createElement` e procura no escopo global.
Object.assign(globalThis, { React });

const id = (n: number) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
const haDias = (dias: number) => new Date(Date.now() - dias * 86_400_000).toISOString();
const dia = (iso: string, mais = 0) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" }).format(new Date(Date.parse(iso) + mais * 86_400_000));
const encerrada = (n: number, nome: string, dias: number, status = "canceled") => ({ id: id(n), name: nome, status, closed_at: haDias(dias) });
/** O banco devolve só as lojas sem dono; aqui as colunas do cruzamento vão prontas na linha. */
const semDono = (n: number, nome: string) => ({
  id: id(n), name: nome, status: "active", closed_at: null, created_at: haDias(400), "memberships.role": "owner", "memberships.user_id": "x", "memberships.accepted_at": "x",
});
/** Uma hora só para todos: a tela ordena por ela, e um milissegundo entre dois registros trocava a ordem da lista. */
const COMECOU = haDias(2);
const registro = (n: number, loja: number, extra: object) => ({
  id: `registro-${n}`, tenant_id: id(loja), automatic: false, started_at: COMECOU, finished_at: null, row_counts: { leads: 1200, access_records: 9 },
  file_count: 3, file_bytes: 2_500_000, login_count: 1, access_record_count: 4, ...extra,
});

const cheio = () => ({
  organizations: [
    encerrada(1, "Loja Vencida", 95), encerrada(2, "Loja Suspensa", 70, "suspended"), encerrada(3, "Loja no Prazo", 10), encerrada(4, "Loja com Plano", 91),
    semDono(5, "Loja Antiga"), semDono(6, "Dona dos Planos"), encerrada(7, "Loja pela Metade", 100),
  ],
  subscriptions: [4, 5].map((n) => ({ tenant_id: id(n), status: "active", metadata: {}, current_period_end: null })),
  store_deletions: [registro(1, 7, {}), registro(2, 8, {}), registro(3, 9, { finished_at: haDias(1), automatic: true })],
  store_deletion_settings: [] as object[],
  access_records: [{ id: "velho", accessed_at: haDias(200) }, { id: "novo", accessed_at: haDias(3) }],
});
const tabelas: Record<string, Record<string, unknown>[]> = {};
const mundo = servirAdmin(tabelas);
beforeEach(() => {
  for (const nome of Object.keys(tabelas)) delete tabelas[nome];
  Object.assign(tabelas, cheio());
  const guarda = (linhas: Record<string, number>) => ({ rows: linhas, files: 45, bytes: 12_340_000, logins: 1 });
  mundo.funcoes = {
    store_contents: (corpo) => ({
      tables: [],
      stores: Object.fromEntries((corpo as { p_tenants: string[] }).p_tenants.map((loja) => [loja, guarda(loja === id(6) ? { plans: 3 } : { leads: 1234, organizations: 1, access_records: 7 })])),
    }),
  };
});

async function abrir(): Promise<string> {
  const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime");
  const { default: Pagina } = await import("./page");
  const tela = await mundo.comoAdmin(() => Pagina());
  return renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: {} as never }, tela));
}
/** O pedaço da tela de uma seção, pelo título. */
const secao = (html: string, titulo: string) => html.split("<section").find((s) => s.includes(`>${titulo}`)) ?? assert.fail(`sem a seção ${titulo}`);
const loja = (html: string, nome: string) =>
  html.split("<li class=\"space-y-3").find((s) => s.includes(`>${nome}<`))?.split("</section>")[0] ?? assert.fail(`sem a loja ${nome}`);

test("cada loja na lista dela, com o prazo e o que sai", async () => {
  const html = await abrir();
  const vencidas = secao(html, "Vencidas");
  assert.match(vencidas, /Loja Vencida/);
  assert.match(vencidas, new RegExp(`Encerrada em ${dia(haDias(95))}. O prazo venceu em ${dia(haDias(95), 90)}\\.`));
  assert.match(vencidas, /Sai: 1\.235 linhas em 2 tabelas, 45 arquivos \(12,3 MB\) e 1 login</);
  assert.match(vencidas, />leads<.*?>1\.234</);
  assert.doesNotMatch(vencidas, /access_records/, "o que fica por lei não entra na conta");
  assert.match(secao(html, "Vencem em até 30 dias"), new RegExp(`Loja Suspensa.*Suspensa em ${dia(haDias(70))}. Apagar até ${dia(haDias(70), 90)}\\.`));
  assert.match(loja(html, "Loja Suspensa"), /Sai: 1\.235 linhas/);
  // A loja que alguém tentou apagar e não saiu, ou que acabou de encerrar, também dá para achar e apagar daqui.
  assert.match(secao(html, "Com mais de 30 dias pela frente"), new RegExp(`Loja no Prazo.*Encerrada em ${dia(haDias(10))}. Apagar até ${dia(haDias(10), 90)}\\..*Sai: 1\\.235 linhas.*>Excluir<`));
  assert.match(secao(html, "Sem dono"), new RegExp(`Loja Antiga.*No ar desde ${dia(haDias(400))}, sem nenhum dono`));
  assert.match(secao(html, "Registros de acesso"), /1 registro já devia ter saído\. A rotina da manhã apaga sozinha .* e desta vez não conseguiu\./);
  assert.match(secao(html, "Últimas exclusões"), new RegExp(`${dia(haDias(1))}, sem o toque: 1\\.200 linhas em 1 tabela, 3 arquivos \\(2,5 MB\\) e 1 login\\. 4 registros de acesso guardados`));
});

test("a loja que não pode sair não tem botão: diz por quê", async () => {
  tabelas.subscriptions.push({ tenant_id: id(7), status: "active", metadata: {}, current_period_end: null });
  const html = await abrir();
  assert.match(loja(html, "Loja Vencida"), />Excluir</);
  for (const [nome, motivo] of [
    ["Loja com Plano", /plano valendo\. Se ela voltou, reative\. Para apagar, revogue o plano na ficha dela, ou cancele a assinatura no Stripe\./],
    ["Loja Antiga", /plano valendo\. Para apagar, suspenda antes/],
    // Começou a sair: o banco não a deixa voltar.
    ["Loja pela Metade", /plano valendo\. Revogue o plano na ficha dela, ou cancele a assinatura no Stripe\./],
    ["Dona dos Planos", /Não pode ser apagada: é a loja dona dos planos/],
  ] as const) {
    assert.match(loja(html, nome), motivo);
    assert.doesNotMatch(loja(html, nome), /<button/, nome);
  }
});

test("só as sem dono aparecem no ar: é o que a tela diz ao servidor, que recusa a que mudou depois que ela abriu", async () => {
  const { carregarTela } = await import("@/lib/encerramento/tela");
  const tela = await mundo.comoAdmin(() => carregarTela());
  const noAr = [tela.paradas, tela.vencidas, tela.aVencer, tela.noPrazo, tela.semDono].flatMap((lojas) => lojas!).filter((l) => l.ativa);
  assert.deepEqual(noAr.map((l) => l.nome), tela.semDono!.map((l) => l.nome));
  assert.ok(noAr.length > 0);
});

test("a que está por terminar aparece uma vez só, no topo; se a loja já saiu, o botão termina sem pedir o nome", async () => {
  tabelas.store_deletions.push(registro(4, 5, {}));
  const html = await abrir();
  const comecou = `A exclusão começou em ${dia(haDias(2))}`;
  assert.match(secao(html, "Por terminar"), new RegExp(
    `Loja pela Metade.*${comecou} e parou no meio\\..*>Excluir<.*88888888.*${comecou}\\. A loja já saiu, e falta terminar\\..*>Terminar de apagar<`,
  ));
  for (const nome of ["Loja pela Metade", "Loja Antiga"]) assert.equal(html.split(`>${nome}<`).length, 2, nome);
});

test("a única vencida está por terminar: a lista das vencidas não diz que nenhuma venceu", async () => {
  tabelas.organizations = [encerrada(7, "Loja pela Metade", 100)];
  const html = await abrir();
  for (const lista of ["Vencidas", "Vencem em até 30 dias"]) assert.match(secao(html, lista), /Nenhuma, fora as que estão por terminar\./, lista);
  assert.doesNotMatch(html, /passou dos 90 dias|vence nos próximos 30 dias/);
});

test("a chave nasce desligada; ligada, diz quem ligou e o que a rotina faz com cada loja", async () => {
  const daRotina = /Com a chave ligada/;
  const desligada = await abrir();
  assert.match(secao(desligada, "Apagar sem o toque"), /Desligada: nenhuma loja sai sozinha.*aria-checked="false"/);
  assert.doesNotMatch(desligada, daRotina);
  tabelas.store_deletion_settings = [{ automatic: true, changed_by: ADMIN.id, changed_at: haDias(5) }];
  const html = await abrir();
  assert.match(secao(html, "Apagar sem o toque"), new RegExp(`Ligada em ${dia(haDias(5))} por ${ADMIN.email}\\..*aria-checked="true"`));
  assert.match(loja(html, "Loja no Prazo"), new RegExp(`Com a chave ligada, sai sozinha a partir de ${dia(haDias(10), 87)}\\.`));
  // A hora dela já chegou: se ainda está aqui, a rotina pode ter tentado e não conseguido.
  assert.match(loja(html, "Loja Vencida"), /Com a chave ligada, a rotina tenta toda manhã\. Quando não consegue, o sino diz por quê\./);
  for (const nome of ["Loja Suspensa", "Loja com Plano", "Loja Antiga", "Loja pela Metade"]) assert.doesNotMatch(loja(html, nome), daRotina, nome);
});

test("quantas saem na próxima manhã com a chave ligada: conta quem chega ao dia até lá, e não quem está travado nem a suspensa", async (t) => {
  const { carregarTela } = await import("@/lib/encerramento/tela");
  const naManha = async () => (await mundo.comoAdmin(() => carregarTela())).chave?.naManha;
  // A vencida e a que parou no meio. A de plano valendo, também vencida, não sairia.
  assert.equal(await naManha(), "Na próxima manhã já saem 2 lojas.");
  tabelas.organizations.push(encerrada(0, "Loja Quase Lá", 86.5));
  assert.equal(await naManha(), "Na próxima manhã já saem 3 lojas.");
  tabelas.organizations = [encerrada(0, "Loja Quase Lá", 86.5), encerrada(1, "Loja de Depois", 85.5), encerrada(2, "Suspensa e Vencida", 200, "suspended")];
  assert.equal(await naManha(), "Na próxima manhã já sai 1 loja.");
  tabelas.organizations = [];
  assert.equal(await naManha(), "Na próxima manhã não sai nenhuma loja.");
  t.mock.method(console, "error", () => {});
  delete tabelas.organizations;
  assert.equal(await naManha(), "Não deu para ler quantas lojas saem na próxima manhã.");
});

test("quem mudou a chave: só diz que o administrador saiu quando ele saiu", async () => {
  const { carregarTela } = await import("@/lib/encerramento/tela");
  const mudou = async (por: string, admins: object[]) => {
    Object.assign(tabelas, { store_deletion_settings: [{ automatic: false, changed_by: por, changed_at: haDias(5) }], platform_admins: admins });
    return (await mundo.comoAdmin(() => carregarTela())).chave?.mudou?.split(" por ")[1];
  };
  const eu = { auth_user_id: ADMIN.id, email: ADMIN.email };
  assert.equal(await mudou(ADMIN.id, [eu]), `${ADMIN.email}.`);
  assert.equal(await mudou(ADMIN.id, [{ ...eu, email: null }]), "um administrador sem e-mail no cadastro.");
  assert.equal(await mudou(id(3), [eu]), "um administrador que já saiu.");
  assert.equal(await mudou(ADMIN.id, []), "um administrador.", "a lista não foi lida");
});

test("o que não deu para ler não vira lista vazia: o aviso do topo diz o nome de cada leitura que falhou", async (t) => {
  t.mock.method(console, "error", () => {});
  const semLer = (html: string) => html.match(/role="alert".*Esta página está incompleta\..*Não deu para ler: (.*)\. Atualize a página/)?.[1].split(", ").sort();
  delete tabelas.store_deletions;
  mundo.funcoes = {};
  const html = await abrir();
  assert.deepEqual(semLer(html), ["exclusões por terminar", "quanto cada loja guarda", "últimas exclusões"]);
  assert.doesNotMatch(html, /Nenhuma loja foi apagada até hoje/);
  assert.match(loja(html, "Loja Vencida"), /Não deu para contar o que ela guarda/);

  // Estas três não têm lista: sem o aviso, a parte delas só sumiria da tela.
  Object.assign(tabelas, cheio());
  for (const tabela of ["store_deletion_settings", "subscriptions", "access_records"]) delete tabelas[tabela];
  assert.deepEqual(semLer(await abrir()), ["chave", "planos valendo", "quanto cada loja guarda", "registros de acesso"]);

  delete tabelas.organizations;
  const semLojas = await abrir();
  assert.deepEqual(semLer(semLojas)?.filter((nome) => nome.startsWith("lojas")), ["lojas encerradas", "lojas sem dono"]);
  assert.doesNotMatch(semLojas, /Nenhuma loja passou dos 90 dias|Toda loja no ar tem dono/);
});

test("nada encerrado: cada lista diz que está vazia", async () => {
  Object.assign(tabelas, { organizations: [], store_deletions: [], access_records: [] });
  const html = await abrir();
  for (const vazio of ["Nenhuma loja passou dos 90 dias.", "Nenhuma loja vence nos próximos 30 dias.", "Toda loja no ar tem dono.", "Nenhuma loja foi apagada até hoje."]) assert.ok(html.includes(vazio), vazio);
  assert.doesNotMatch(html, /Por terminar|Com mais de 30 dias|Registros de acesso com mais/);
});
