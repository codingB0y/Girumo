#!/usr/bin/env bash
# Concorrência dos públicos da Jornada (C3), com conexões de verdade: passar a lista, juntar e esquecer pessoas ao mesmo
# tempo não dá impasse, e no fim ninguém esquecido está numa lista sem uma saída escrita.
#
# SÓ num Postgres local, com as migrações aplicadas: grava com commit (e tira a loja falsa no fim).
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres PGDATABASE=girumo bash infra/tests/jornada-publicos-concorrencia.sh
# Precisa de psql e pgbench. Sai com 1 e 'FALHOU: …' no primeiro erro. Os arquivos de trabalho ficam em TMPDIR.
set -euo pipefail

case "${PGHOST:-}" in
  /*|localhost|127.0.0.1) ;;
  *) echo "FALHOU: este teste grava com commit; aponte PGHOST para um Postgres local" >&2; exit 1 ;;
esac

TA=c3c00000-0000-4000-8000-0000000000ca
LISTA=c3c00000-0000-4000-8000-0000000000cb
D=$(mktemp -d)
sql() { psql -qXAt -v ON_ERROR_STOP=1 -c "$1"; }
falhou() { echo "FALHOU: $1" >&2; exit 1; }
arruma() { sql "delete from public.organizations where id = '$TA'" >/dev/null 2>&1 || true; }
trap arruma EXIT
arruma

pessoa() { echo "('c3c00000-0000-4000-9000-' || lpad(($1)::text, 12, '0'))::uuid"; }
sql "insert into public.organizations (id, tenant_id, name, slug) values ('$TA', '$TA', 'Loja Exemplo', 'check-publicos-concorrencia');
     insert into public.journey_people (id, tenant_id) select $(pessoa i), '$TA' from generate_series(1, 400) i;
     insert into public.journey_keys (tenant_id, kind, value, person_id, source)
       select '$TA', 'telefone', '11' || (12340000 + i), $(pessoa i), 'bling' from generate_series(1, 400) i;
     insert into public.journey_sales (tenant_id, person_id, yampi_order_id, status, yampi_status, sold_at, value)
       select '$TA', $(pessoa i), i::text, 'paga', 'paga', now() - interval '1 day', 1 from generate_series(1, 400) i;
     insert into public.audiences (id, tenant_id, name, rule, use) values ('$LISTA', '$TA', 'Pagou', '{\"base\": \"pagou\", \"dias\": 30}', 'fora');
     insert into public.audience_syncs (tenant_id, audience_id, platform, enabled, external_id) values ('$TA', '$LISTA', 'google', true, 'L')"

# O que a rodada faz numa página, com o hash feito do member: quem entra é quem a página trouxe.
cat >"$D/passar.sql" <<SQL
select public.audience_apply('$TA', '$LISTA', 'google', 'L', coalesce((
  select jsonb_agg(jsonb_build_object('m', x ->> 'm', 'h', jsonb_build_array('ph:' || encode(sha256((x -> 't' ->> 0)::bytea), 'hex'))))
    from jsonb_array_elements(public.audience_page('$TA', '$LISTA', 'google', null, 5000)) x where (x ->> 'd')::boolean and x ? 't'), '[]'), '{}');
SQL
cat >"$D/juntar.sql" <<SQL
\set a random(1, 200)
\set b random(1, 200)
select public.journey_merge('$TA', $(pessoa ':a'), $(pessoa ':b'))
 where (select count(*) from public.journey_people where id in ($(pessoa ':a'), $(pessoa ':b'))) = 2;
SQL
cat >"$D/esquecer.sql" <<SQL
\set a random(150, 400)
select public.journey_forget('$TA', $(pessoa ':a'));
SQL
# Quem some entre a pergunta e a junção levanta 'pessoa_nao_encontrada', que é a resposta certa: só impasse reprova.
pgbench -n -c 6 -j 3 -T 8 --max-tries=1 -f "$D/passar.sql"@3 -f "$D/esquecer.sql"@2 "$PGDATABASE" >"$D/saida" 2>"$D/erro" &
um=$!
for _ in $(seq 1 4); do pgbench -n -c 3 -j 1 -T 2 -f "$D/juntar.sql" "$PGDATABASE" >>"$D/saida2" 2>>"$D/erro2" || true; done
wait $um || falhou "$(grep -m1 ERROR "$D/erro" || tail -1 "$D/erro")"
! grep -qi deadlock "$D/erro" "$D/erro2" || falhou "impasse"

[ "$(sql "select count(*) from public.audience_members where tenant_id = '$TA' and person_id is null")" = 0 ] || falhou "membro sem pessoa"
[ "$(sql "select count(*) from public.audience_members m join public.journey_people p on p.id = m.person_id where m.tenant_id = '$TA' and p.merged_into is not null")" = 0 ] ||
  falhou "membro com a pessoa que já foi juntada"
esquecidas=$(sql "select 400 - count(*) from public.journey_keys where tenant_id = '$TA'")
[ "$esquecidas" -gt 50 ] || falhou "o teste quase não esqueceu ninguém: $esquecidas"
sobra=$(sql "select count(*) from generate_series(1, 400) i
  join lateral (select 'ph:' || encode(sha256(('11' || (12340000 + i))::bytea), 'hex') as h) x on true
 where not exists (select 1 from public.journey_keys k where k.tenant_id = '$TA' and k.value = '11' || (12340000 + i))
   and exists (select 1 from public.audience_members m where m.tenant_id = '$TA' and x.h = any (m.sent_hashes))")
[ "$sobra" = 0 ] || falhou "$sobra esquecidas ainda numa lista"
echo "ok: concorrência ($esquecidas esquecidas, $(sql "select count(*) from public.audience_removals where tenant_id = '$TA'") saídas)"
