#!/usr/bin/env bash
# Concorrência da Jornada (J1), com conexões de verdade. O que um begin/rollback numa conexão só não prova:
# a mesma chave nova duas vezes ao mesmo tempo, junções cruzadas e tudo misturado, sem impasse e sem ciclo.
#
# SÓ num Postgres local, com as migrações aplicadas: grava com commit (e tira a loja falsa no fim).
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres PGDATABASE=girumo bash infra/tests/jornada-rastro-concorrencia.sh
# Precisa de psql e pgbench. Sai com 1 e 'FALHOU: …' no primeiro erro. Os arquivos de trabalho ficam em TMPDIR.
set -euo pipefail

case "${PGHOST:-}" in
  /*|localhost|127.0.0.1) ;;
  *) echo "FALHOU: este teste grava com commit; aponte PGHOST para um Postgres local" >&2; exit 1 ;;
esac

TA=10a70000-0000-4000-8000-0000000000ca
D=$(mktemp -d)
sql() { psql -qXAt -v ON_ERROR_STOP=1 -c "$1"; }
falhou() { echo "FALHOU: $1" >&2; exit 1; }
arruma() {
  sql "delete from public.organizations where id = '$TA';
       drop table if exists public.zz_pares; drop function if exists public.zz_merge(uuid, uuid, uuid)" >/dev/null 2>&1 || true
}
trap arruma EXIT
arruma

sql "insert into public.organizations (id, tenant_id, name, slug) values ('$TA', '$TA', 'Loja Exemplo', 'check-jornada-concorrencia')"

# 1) A mesma chave nova em duas conexões: a primeira segura a transação aberta enquanto a segunda chama.
CH='[{"tipo": "telefone", "valor": "1100000001"}, {"tipo": "yampi", "valor": "y1"}]'
CH2='[{"tipo": "yampi", "valor": "y1"}, {"tipo": "telefone", "valor": "1100000001"}]'
psql -qXAt -v ON_ERROR_STOP=1 >"$D/1" <<SQL &
begin;
select public.journey_identify('$TA', null, null, '$CH', 'yampi', null, now());
select pg_sleep(1.5) is null;
commit;
SQL
sleep 0.5
sql "select public.journey_identify('$TA', null, null, '$CH2', 'yampi', null, now())" >"$D/2"
wait $!
[ "$(head -1 "$D/1")" = "$(cat "$D/2")" ] || falhou "a mesma chave nova virou duas pessoas"
[ "$(sql "select count(*) from public.journey_people where tenant_id = '$TA'")" = 1 ] || falhou "sobrou pessoa"

# 2) A mesma visita nova por dois visitantes: a segunda espera, não grava nada e devolve nulos.
corpo() {
  echo "{\"visitor_key\": \"$1\", \"visit_key\": \"$2\", \"at\": \"2026-12-24T12:00:00Z\", \"device\": \"celular\"," \
       "\"consent\": \"sem_resposta\", \"consent_version\": null, \"origin\": \"etiqueta\", \"surface\": \"site\"," \
       "\"entry\": null, \"city\": null, \"region\": null, \"events\": [], \"pages\": []}"
}
VA=aaaaa000000000000000000000
VB=bbbbb000000000000000000000
VV=ccccc000000000000000000000
[ "${#VA}${#VB}${#VV}" = 262626 ] || falhou "chave de teste com tamanho errado"
psql -qXAt -v ON_ERROR_STOP=1 >"$D/1" <<SQL &
begin;
select * from public.journey_ingest('$TA', '$(corpo $VA $VV)');
select pg_sleep(1.5) is null;
commit;
SQL
sleep 0.5
[ "$(sql "select * from public.journey_ingest('$TA', '$(corpo $VB $VV)')")" = "||" ] || falhou "a visita mudou de visitante"
wait $!
[ "$(sql "select string_agg(visitor_key, ',') from public.journey_visitors where tenant_id = '$TA'")" = "$VA" ] \
  || falhou "gravou o visitante da visita recusada"

# 3) Junções cruzadas (A com B e B com A), 300 pares, as duas conexões percorrendo os mesmos pares.
sql "create table public.zz_pares (n int primary key, a uuid, b uuid);
     insert into public.zz_pares select n, gen_random_uuid(), gen_random_uuid() from generate_series(1, 300) n;
     insert into public.journey_people (id, tenant_id)
       select a, '$TA'::uuid from public.zz_pares union all select b, '$TA'::uuid from public.zz_pares"
for n in $(seq 1 300); do
  echo "select public.journey_merge('$TA', a, b) is null from public.zz_pares where n = $n;" >>"$D/ab.sql"
  echo "select public.journey_merge('$TA', b, a) is null from public.zz_pares where n = $n;" >>"$D/ba.sql"
done
psql -qXAt -v ON_ERROR_STOP=1 -f "$D/ab.sql" >/dev/null 2>"$D/ea" & P1=$!
psql -qXAt -v ON_ERROR_STOP=1 -f "$D/ba.sql" >/dev/null 2>"$D/eb" & P2=$!
wait $P1 || falhou "junção cruzada: $(head -1 "$D/ea")"
wait $P2 || falhou "junção cruzada: $(head -1 "$D/eb")"
[ "$(sql "select count(*) from public.zz_pares z
            join public.journey_people a on a.id = z.a join public.journey_people b on b.id = z.b
           where num_nonnulls(a.merged_into, b.merged_into) <> 1")" = 0 ] || falhou "par sem quem ficou, ou em ciclo"
sql "delete from public.journey_people p using public.zz_pares z where p.id in (z.a, z.b)"

# 4) Tudo misturado: 12 conexões, poucos visitantes, chaves e pessoas, para bater de frente. zz_merge aceita
#    "pessoa_nao_encontrada", que é resposta certa quando ela foi esquecida entre a leitura e a junção.
sql "create function public.zz_merge(t uuid, a uuid, b uuid) returns uuid language plpgsql as \$f\$
     begin return public.journey_merge(t, a, b);
     exception when raise_exception then return null; end \$f\$"
cat >"$D/tudo.sql" <<SQL
\set v random(1, 6)
\set w random(1, 12)
\set t random(1, 8)
\set y random(1, 5)
\set e random(1, 5)
\set q random(0, 86400)
\set op random(1, 100)
\if :op <= 45
select * from public.journey_ingest('$TA', jsonb_build_object(
  'visitor_key', rpad('v' || :v, 26, '0'), 'visit_key', rpad('w' || :v || :w, 26, '0'),
  'at', now() - :q * interval '1 second', 'device', 'celular', 'consent', 'sem_resposta', 'consent_version', null,
  'origin', 'etiqueta', 'surface', 'site', 'entry', null, 'city', null, 'region', null,
  'events', (select jsonb_agg(jsonb_build_object('event_key', 'e' || (:q + n * :y) % 400, 'kind', 'pagina', 'at', now(),
               'host', 'loja-exemplo.com.br', 'path', '/' || (:t * n) % 9)) from generate_series(1, 4) n),
  'pages', (select jsonb_agg(jsonb_build_object('host', 'loja-exemplo.com.br', 'path', '/' || (:t * n) % 9,
              'funnel', null, 'source', 'auto')) from generate_series(1, 4) n)));
\elif :op <= 90
select public.journey_identify('$TA', rpad('v' || :v, 26, '0'), rpad('w' || :v || :w, 26, '0'),
  jsonb_build_array(jsonb_build_object('tipo', 'telefone', 'valor', '110000010' || :t),
                    jsonb_build_object('tipo', 'yampi', 'valor', 'y' || :y),
                    jsonb_build_object('tipo', 'email', 'valor', rpad('e' || :e, 64, '0'))),
  (array['cadastro', 'yampi', 'bling', 'codigo'])[1 + :q % 4], null, now() - :q * interval '1 second');
\elif :op <= 96
select public.zz_merge('$TA', a.id, b.id)
  from (select id from public.journey_people where tenant_id = '$TA' order by random() limit 1) a,
       (select id from public.journey_people where tenant_id = '$TA' order by random() limit 1) b;
\else
select public.journey_forget('$TA', (select person_id from public.journey_keys where tenant_id = '$TA' order by random() limit 1));
\endif
SQL
pgbench -n -c 12 -j 4 -t "${VOLTAS:-400}" -f "$D/tudo.sql" >"$D/bench" 2>&1 || falhou "$(grep -m3 -E 'ERROR|FATAL|error' "$D/bench")"
# Impasse não derruba o pgbench: ele conta a transação como falha e segue. Tem de ser todas processadas.
FEITAS=$(sed -n 's/^number of transactions actually processed: //p' "$D/bench")
[ "$FEITAS" = "$((12 * ${VOLTAS:-400}))/$((12 * ${VOLTAS:-400}))" ] || falhou "transações com erro (impasse?): $FEITAS"
echo "$FEITAS transações"
[ "$(sql "select count(*) from public.journey_people p where p.tenant_id = '$TA' and p.merged_into is not null and (
            exists (select 1 from public.journey_keys k where k.person_id = p.id)
            or exists (select 1 from public.journey_visitors g where g.person_id = p.id)
            or exists (select 1 from public.journey_visits v where v.person_id = p.id))")" = 0 ] || falhou "sobrou coisa em quem saiu"
[ "$(sql "select count(*) from public.journey_visits v join public.journey_visitors g on g.id = v.visitor_id
           where v.tenant_id = '$TA' and left(v.visit_key, 2) <> 'cc' and g.visitor_key like 'v%'
             and substr(v.visit_key, 2, 1) <> substr(g.visitor_key, 2, 1)")" = 0 ] || falhou "visita trocou de visitante"
[ "$(sql "with recursive t as (
            select id as de, merged_into as em, 1 as n from public.journey_people where tenant_id = '$TA' and merged_into is not null
            union all
            select t.de, p.merged_into, t.n + 1 from t join public.journey_people p on p.id = t.em
             where p.merged_into is not null and t.n < 5000)
          select count(*) from t where de = em or n >= 5000")" = 0 ] || falhou "ciclo em merged_into"

# 5) Esquecer enquanto chega um cadastro do mesmo navegador: a chave já é outra, e nada do esquecido vira de P2.
sql "delete from public.journey_visitors where tenant_id = '$TA'; delete from public.journey_people where tenant_id = '$TA'"
sql "select 1 from public.journey_ingest('$TA', '$(corpo $VA $VV)')" >/dev/null
P=$(sql "select public.journey_identify('$TA', '$VA', '$VV', '[{\"tipo\": \"telefone\", \"valor\": \"1100000001\"}]', 'cadastro', null, now() - interval '1 hour')")
psql -qXAt -v ON_ERROR_STOP=1 >"$D/1" <<SQL &
begin;
select public.journey_forget('$TA', '$P');
select pg_sleep(1.5) is null;
commit;
SQL
sleep 0.5
sql "select public.journey_identify('$TA', '$VA', '$VV', '[{\"tipo\": \"telefone\", \"valor\": \"1100000002\"}]', 'cadastro', null, now())" >/dev/null
wait $!
[ "$(head -1 "$D/1")" = t ] || falhou "não esqueceu"
[ "$(sql "select (select count(*) from public.journey_visitors where tenant_id = '$TA' and person_id is not null)
              + (select count(*) from public.journey_visits where tenant_id = '$TA' and person_id is not null)")" = 0 ] \
  || falhou "o navegador esquecido foi ligado a outra pessoa"

# 6) Faxinas ao mesmo tempo, com volume vencido: evento e visita apagados por conexões diferentes.
sql "insert into public.journey_visits (tenant_id, visitor_id, visit_key, started_at, last_at, surface, origin)
       select '$TA', g.id, 'f' || lpad(n::text, 25, '0'), now() - interval '500 days', now() - interval '500 days', 'site', 'etiqueta'
         from public.journey_visitors g, generate_series(1, 4000) n where g.tenant_id = '$TA';
     insert into public.journey_events (tenant_id, visit_id, event_key, kind, at, host, path)
       select v.tenant_id, v.id, v.visit_key || n, 'pagina', now() - interval '500 days' + abs(hashtext(v.visit_key || n) % 100000) * interval '1 second', 'loja-exemplo.com.br', '/'
         from public.journey_visits v, generate_series(1, 8) n where v.tenant_id = '$TA' and v.visit_key like 'f%'"
echo "select public.journey_clean(90, 400, 300);" >"$D/faxina.sql"
pgbench -n -c 4 -j 4 -t 10 -f "$D/faxina.sql" >"$D/bench" 2>&1 || falhou "faxina: $(grep -m1 ERROR "$D/bench")"
grep -q 'actually processed: 40/40' "$D/bench" || falhou "faxinas ao mesmo tempo se travaram"
echo "ok: concorrência"
