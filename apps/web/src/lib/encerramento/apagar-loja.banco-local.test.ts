import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { reativarLoja } from "@/lib/stores/encerramentos";
import { apagarArquivos, conteudoDasLojas } from "@/lib/stores/exclusao-de-loja";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { apagarLoja, DEPS, type DepsDoApagar } from "./apagar-loja";
import { APAGAR, GUARDAR, IMPEDE, semDestino, SOZINHAS } from "./destinos";

/**
 * Duas lojas com linha em TODA tabela com `tenant_id` e arquivo nos dois buckets. Apaga uma pelo caminho de verdade (só a
 * cobrança e os parceiros são de mentira) e procura sobra dela no banco inteiro. Quem roda: infra/e2e/integracao.sh.
 */

const LOCAL = process.env.SUPABASE_URL === "http://127.0.0.1:54321";
const opcoes = { skip: LOCAL ? false : "só no banco local do e2e" };
const BUCKETS = ["uploads", "recuperar-depoimentos"];
/** As de `public` sem `tenant_id`. Duas têm dado da loja e saem com outra coisa dela: instance_sends com o número, session_revocations com o login. */
const SEM_TENANT_ID = [
  "acquisition_events", "bio_slugs", "board_events", "board_features", "demo_requests", "instance_sends", "landing_page_templates", "platform_admins",
  "session_revocations", "store_deletion_settings",
];

const nova = () => {
  const id = randomUUID();
  return { id, marca: `sobra-${id.slice(0, 8)}`, login: "", email: `dona-${id.slice(0, 8)}@apagar-loja.invalid` };
};
const A = nova();
const B = nova();
const duplo = { email: `das-duas-${A.id.slice(0, 8)}@apagar-loja.invalid`, login: "" };
const quem = { admin: randomUUID(), nome: A.marca, viuAtiva: true };
const deps: DepsDoApagar = {
  ...DEPS,
  aindaCobra: async () => false,
  encerrar: async () => ({ error: null, assinaturas: 0, agendamentos: 0, envios: 0, planoDado: false, whatsappSaiu: true }),
  soltarParceiros: async () => ({ presos: [], faltaram: [] }),
  tirarDoCache: () => {},
};

/** O dono do banco. O endereço é fixo, e o ambiente vazio não deixa um PGHOST desviar: nunca é dev nem produção. */
function sql(comandos: string): string {
  const banco = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
  return execFileSync("psql", [banco, "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1"], { input: comandos, encoding: "utf8", env: { NODE_ENV: "test", PATH: process.env.PATH } }).trim();
}

/** Uma conta em cada tabela do banco, num comando só. Devolve só as que não deram zero nem vazio. */
function emCadaTabela(conta: string, filtro: string): Record<string, string> {
  const lido = sql(`
    select coalesce(jsonb_object_agg(t.nome, t.valor), '{}') from (
      select c.oid::regclass::text as nome, (xpath('/row/v/text()', query_to_xml(format('select ${conta} as v from %s x where ${filtro}', c.oid::regclass), false, true, '')))[1]::text as valor
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where c.relkind in ('r', 'p') and not c.relispartition and n.nspname !~ '^pg_' and n.nspname <> 'information_schema'
         ${filtro.includes("tenant_id") ? "and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'tenant_id')" : ""}
    ) t where t.valor <> '0'`);
  return JSON.parse(lido) as Record<string, string>;
}
const retrato = (loja: string) => emCadaTabela("md5(string_agg(x::text, chr(10) order by x::text))", `x.tenant_id = ''${loja}''`);
const ondeAparece = (textos: string[]) => Object.keys(emCadaTabela("count(*)", `x::text ilike any (array[${textos.map((t) => `''%%${t}%%''`).join()}])`)).sort();
const conteudo = async (loja: string) => (await conteudoDasLojas([loja])).lojas.get(loja)!;

before(async () => {
  if (!LOCAL) return;
  const admin = getSupabaseAdmin();
  for (const pessoa of [A, B, duplo]) {
    const { data, error } = await admin.auth.admin.createUser({ email: pessoa.email, email_confirm: true });
    assert.ifError(error);
    pessoa.login = data.user!.id;
  }
  sql(`
    begin;
    \\i ${join(process.cwd(), "../../infra/e2e/loja-com-tudo.sql")}
    ${[A, B].map((l) => `select pg_temp.encher('${l.id}', '${l.marca}', '${l.login}', array['plans', 'access_records', 'store_deletions']);`).join("\n")}
    insert into public.memberships (tenant_id, user_id, role, accepted_at) values ('${A.id}', '${duplo.login}', 'admin', now()), ('${B.id}', '${duplo.login}', 'admin', now());
    -- As duas que são da loja sem ter tenant_id: pelo número e pelo login.
    insert into public.instance_sends (instance_id) select id from public.instances where tenant_id in ('${A.id}', '${B.id}');
    insert into public.session_revocations (auth_user_id, revoked_before) values ('${A.login}', now());
    -- A dona de A entrou há 5 meses, há 2 dias e hoje. O acesso de 2 dias atrás só existe na sessão aberta.
    insert into public.access_records (tenant_id, auth_user_id, ip, accessed_at, source) values
      ('${A.id}', '${A.login}', '203.0.113.7', now() - interval '5 months', 'entrada'), ('${A.id}', '${A.login}', '203.0.113.8', now(), 'entrada');
    insert into auth.sessions (id, user_id, created_at, ip, user_agent) values
      (gen_random_uuid(), '${A.login}', now() - interval '2 days', '203.0.113.7', 'Mozilla/5.0'), (gen_random_uuid(), '${A.login}', now(), '203.0.113.8', 'Mozilla/5.0');
    update public.subscriptions set status = 'active' where tenant_id = '${A.id}';
    commit;`);
  for (const { id } of [A, B]) {
    for (const bucket of BUCKETS) {
      const { error } = await admin.storage.from(bucket).upload(`${id}/media/foto.png`, Buffer.from("foto"), { contentType: "image/png" });
      assert.ifError(error);
    }
  }
});

after(async () => {
  if (!LOCAL) return;
  for (const { id } of [A, B]) await apagarArquivos(id);
  const ids = `('${A.id}', '${B.id}')`;
  sql(`
    ${APAGAR.map((t) => `delete from public.${t} where tenant_id in ${ids};`).join("\n")}
    delete from public.access_records where tenant_id in ${ids};
    delete from public.store_deletions where tenant_id in ${ids};
    delete from public.bio_slugs where slug in ('${A.marca}', '${B.marca}');
    delete from auth.users where id in ('${A.login}', '${B.login}', '${duplo.login}');`);
});

test("toda tabela com tenant_id diz o que acontece com ela, e a loja de teste tem linha em cada uma", opcoes, async () => {
  const { tabelas, lojas } = await conteudoDasLojas([A.id]);
  assert.deepEqual(semDestino(tabelas), [], "tabela nova: diga em lib/encerramento/destinos.ts o que acontece com ela quando a loja é apagada");
  const declaradas = [...APAGAR, ...Object.keys(SOZINHAS), ...Object.keys(GUARDAR), ...Object.keys(IMPEDE)];
  assert.deepEqual(declaradas.filter((t) => !tabelas.includes(t)), [], "destinos.ts fala de tabela que o banco não tem mais");
  const semTenantId = sql(`
    select string_agg(c.relname, ',' order by c.relname) from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relispartition
       and not exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'tenant_id')`).split(",");
  assert.deepEqual(semTenantId, SEM_TENANT_ID, "tabela nova sem tenant_id: se guarda dado de loja, dê um tenant_id a ela, ou prove no teste de apagar que ela sai junto");

  const { linhas, arquivos } = lojas.get(A.id)!;
  assert.deepEqual([...APAGAR, ...Object.keys(SOZINHAS)].filter((t) => !linhas[t]), [], "sem linha na loja de teste, o apagar destas não é provado");
  assert.equal(arquivos, 2);
});

test("com plano valendo, ou com o número oficial ainda saindo, a loja fica inteira", opcoes, async () => {
  const antes = await conteudo(A.id);
  const comPlano = await apagarLoja(A.id, quem, deps);
  assert.ok(!comPlano.ok);
  assert.match(comPlano.mensagem, /plano valendo/);

  sql(`update public.subscriptions set status = 'canceled' where tenant_id = '${A.id}'`);
  const comNumero = await apagarLoja(A.id, quem, deps);
  assert.ok(!comNumero.ok);
  assert.match(comNumero.mensagem, /Volte amanhã/);
  assert.deepEqual(await conteudo(A.id), antes);
});

test("reativada no meio do caminho, a loja fica inteira: na última hora, quem segura é o banco", opcoes, async () => {
  const antes = await conteudo(A.id);
  const voltar = async () => assert.equal(await reativarLoja(A.id), null);
  const noMeio: Partial<DepsDoApagar>[] = [
    { soltarParceiros: async (id) => (await voltar(), deps.soltarParceiros(id)) },
    { abrirExclusao: async (i) => (await voltar(), deps.abrirExclusao(i)) },
  ];
  for (const trocas of noMeio) {
    const r = await apagarLoja(A.id, quem, { ...deps, numeros: async () => [], ...trocas });
    assert.ok(!r.ok);
    assert.match(r.mensagem, /foi reativada enquanto/);
    assert.deepEqual(await conteudo(A.id), antes);
  }
});

test("apaga a loja inteira: não sobra nada dela em tabela nenhuma, e a vizinha não perde nada", opcoes, async () => {
  const daVizinha = { retrato: retrato(B.id), conteudo: await conteudo(B.id) };
  const antes = await conteudo(A.id);
  // Os registros de acesso não entram na conta do que saiu.
  const soma = Object.values(antes.linhas).reduce((a, b) => a + b, 0) - antes.linhas.access_records;
  const numero = sql(`select id from public.instances where tenant_id = '${A.id}'`);
  assert.ok(ondeAparece([numero]).includes("instance_sends"));
  // Dois toques: o primeiro termina quando o segundo já ia abrir o registro dele. O banco não deixa, e a prova sai uma vez só.
  const semNumeros = { ...deps, numeros: async () => [] };
  let primeiro: unknown;
  const segundo = await apagarLoja(A.id, quem, { ...semNumeros, abrirExclusao: async (i) => {
    primeiro = await apagarLoja(A.id, quem, semNumeros);
    return deps.abrirExclusao(i);
  } });
  assert.deepEqual(primeiro, { ok: true, linhas: soma, arquivos: 2, logins: 1, faltaram: [] });
  assert.deepEqual(segundo, { ok: false, motivo: "nao_existe", mensagem: "Loja não encontrada.", faltaram: [] });

  // O que a lei manda guardar e a prova da exclusão, só com código; a palavra do endereço da bio, que nunca vai para outra
  // loja; e o histórico do Auth, que só existe aqui (em produção essa tabela é vazia).
  assert.deepEqual(ondeAparece([A.id, A.marca, A.login, A.email, numero]), ["access_records", "auth.audit_log_entries", "bio_slugs", "store_deletions"]);
  assert.deepEqual(await conteudo(A.id), { linhas: { access_records: 3, store_deletions: 1 }, arquivos: 0, bytes: 0, logins: 0 });
  // Os dois acessos que já estavam gravados ficam, e o da sessão entra uma vez só: o de hoje não vira dois.
  const daDona = (ip: string, source: string) => ({ tenant_id: A.id, auth_user_id: A.login, ip, source });
  assert.deepEqual(
    JSON.parse(sql(`select jsonb_agg(to_jsonb(a) - 'id' - 'created_at' - 'accessed_at' order by a.accessed_at) from public.access_records a where tenant_id = '${A.id}'`)),
    [daDona("203.0.113.7", "entrada"), daDona("203.0.113.7", "sessao"), daDona("203.0.113.8", "entrada")],
  );

  const registro = JSON.parse(sql(`select to_jsonb(d) from public.store_deletions d where tenant_id = '${A.id}'`)) as Record<string, unknown>;
  assert.deepEqual([registro.row_counts, registro.file_count, registro.login_count, registro.access_record_count, registro.requested_by], [antes.linhas, 2, 1, 3, quem.admin]);
  assert.ok(registro.finished_at && registro.closed_at);

  // A vizinha só muda numa conta: quem participava das duas agora é só dela.
  assert.deepEqual({ retrato: retrato(B.id), conteudo: await conteudo(B.id) }, { ...daVizinha, conteudo: { ...daVizinha.conteudo, logins: 2 } });
  const admin = getSupabaseAdmin();
  for (const bucket of BUCKETS) {
    assert.ok((await admin.storage.from(bucket).download(`${A.id}/media/foto.png`)).error, `${bucket}: o arquivo dela continua lá`);
    assert.ifError((await admin.storage.from(bucket).download(`${B.id}/media/foto.png`)).error);
  }
  assert.equal((await admin.auth.admin.getUserById(A.login)).data.user, null);
  assert.equal((await admin.auth.admin.getUserById(duplo.login)).data.user?.email, duplo.email, "quem participa da outra loja perdeu o login");
});

test("de novo depois de apagada: não há o que apagar", opcoes, async () => {
  assert.deepEqual(await apagarLoja(A.id, quem, deps), { ok: false, motivo: "nao_existe", mensagem: "Loja não encontrada.", faltaram: [] });
});

test("a que começou a ser apagada não volta a ativa", opcoes, async (t) => {
  t.mock.method(console, "error", () => {});
  sql(`update public.subscriptions set status = 'canceled' where tenant_id = '${B.id}'`);
  const guardarAcessos = async () => { throw new Error("fora"); };
  const parou = await apagarLoja(B.id, { ...quem, nome: B.marca }, { ...deps, numeros: async () => [], guardarAcessos });
  assert.match(parou.ok ? "" : parou.mensagem, /parou no meio/);
  assert.equal((await reativarLoja(B.id))?.status, 409);
  assert.equal(sql(`select status from public.organizations where id = '${B.id}'`), "suspended");
});
