#!/usr/bin/env bash
# Concorrência das vendas da Jornada (V1), com conexões de verdade: Bling e Yampi ao mesmo tempo dão uma linha, a venda
# acompanha a pessoa que está sendo juntada, apagar em Vendas não espera nem falha, e tudo misturado não dá impasse.
#
# SÓ num Postgres local, com as migrações aplicadas: grava com commit (e tira a loja falsa no fim).
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres PGDATABASE=girumo bash infra/tests/jornada-vendas-concorrencia.sh
# Precisa de psql e pgbench. Sai com 1 e 'FALHOU: …' no primeiro erro. Os arquivos de trabalho ficam em TMPDIR.
set -euo pipefail

case "${PGHOST:-}" in
  /*|localhost|127.0.0.1) ;;
  *) echo "FALHOU: este teste grava com commit; aponte PGHOST para um Postgres local" >&2; exit 1 ;;
esac

TA=20a70000-0000-4000-8000-0000000000ca
D=$(mktemp -d)
sql() { psql -qXAt -v ON_ERROR_STOP=1 -c "$1"; }
falhou() { echo "FALHOU: $1" >&2; exit 1; }
arruma() {
  sql "delete from public.organizations where id = '$TA';
       drop function if exists public.zz_merge(uuid, uuid, uuid)" >/dev/null 2>&1 || true
}
trap arruma EXIT
arruma

sql "insert into public.organizations (id, tenant_id, name, slug) values ('$TA', '$TA', 'Loja Exemplo', 'check-vendas-concorrencia');
     insert into public.bling_connections (tenant_id, status) values ('$TA', 'ativa')"
venda() { # ids em JSON, sem as chaves de fora; pessoa opcional
  echo "public.journey_sale_upsert('$TA', '{$1, \"status\": \"paga\", \"sold_at\": \"2026-12-10T15:00:00Z\", \"value\": 100," \
       "\"phone_key\": \"1100000001\", \"yampi_at\": \"2026-12-10T15:00:00Z\"}'::jsonb || jsonb_build_object('person_id', ${2:-null}::uuid))"
}
# A primeira conexão segura a transação aberta enquanto a segunda chama.
juntos() {
  psql -qXAt -v ON_ERROR_STOP=1 >"$D/1" 2>"$D/e1" <<SQL &
begin;
$1;
select pg_sleep(1.2) is null;
commit;
SQL
  sleep 0.4
  sql "$2" >"$D/2" 2>"$D/e2" || falhou "segunda conexão: $(head -1 "$D/e2")"
  wait $! || falhou "primeira conexão: $(head -1 "$D/e1")"
}
linhas() { sql "select count(*) || '/' || count(*) filter (where num_nonnulls(bling_order_id, yampi_order_id) = 2) from public.journey_sales where tenant_id = '$TA'"; }
zera() { sql "delete from public.journey_sales where tenant_id = '$TA'; delete from public.journey_people where tenant_id = '$TA'; delete from public.orders where tenant_id = '$TA'"; }

# 1) As duas fontes ao mesmo tempo, nas duas ordens; e o mesmo aviso duas vezes ao mesmo tempo.
juntos "select $(venda '"yampi_order_id": "y1"')" "select $(venda '"bling_order_id": 1')"
[ "$(linhas)" = 1/1 ] || falhou "yampi e bling ao mesmo tempo: $(linhas)"
zera
juntos "select $(venda '"bling_order_id": 1')" "select $(venda '"yampi_order_id": "y1"')"
[ "$(linhas)" = 1/1 ] || falhou "bling e yampi ao mesmo tempo: $(linhas)"
[ "$(head -1 "$D/1")" = "$(cat "$D/2")" ] || falhou "as duas chamadas devolveram linhas diferentes"
zera
juntos "select $(venda '"bling_order_id": 1')" "select $(venda '"bling_order_id": 1')"
[ "$(linhas)" = 1/0 ] || falhou "o mesmo aviso duas vezes: $(linhas)"

# 2) Pares de verdade, em volume: 40 pedidos iguais nas duas fontes, embaralhados em 8 conexões.
zera
for n in $(seq 1 40); do
  echo "select $(venda "\"bling_order_id\": $n");"; echo "select $(venda "\"yampi_order_id\": \"y$n\"");"
done | shuf --random-source=<(yes) >"$D/pares.sql"
split -n r/8 "$D/pares.sql" "$D/parte."
PIDS=()
for f in "$D"/parte.*; do psql -qXAt -v ON_ERROR_STOP=1 -f "$f" >/dev/null 2>"$f.erro" & PIDS+=($!); done
for p in "${PIDS[@]}"; do wait "$p" || falhou "pares: $(cat "$D"/parte.*.erro | head -1)"; done
[ "$(linhas)" = 40/40 ] || falhou "40 pares viraram $(linhas)"

# 3) A venda chega enquanto a pessoa dela é juntada a outra, e enquanto é esquecida.
zera
A=$(sql "insert into public.journey_people (tenant_id) values ('$TA') returning id")
B=$(sql "insert into public.journey_people (tenant_id) values ('$TA') returning id")
juntos "select public.journey_merge('$TA', '$A', '$B')" "select $(venda '"bling_order_id": 1' "'$B'")"
[ "$(sql "select person_id from public.journey_sales where tenant_id = '$TA'")" = "$A" ] || falhou "a venda ficou com quem saiu"
juntos "select $(venda '"bling_order_id": 2' "'$A'")" "select public.journey_forget('$TA', '$A')"
[ "$(sql "select count(*) from public.journey_sales where tenant_id = '$TA' and person_id is null and phone_key is null and forgotten_at is not null")" = 2 ] \
  || falhou "sobrou venda com a pessoa esquecida"

# Chamada só com o id (sem telefone) que junta duas linhas, contra a junção da dona do visitante: sem impasse.
zera
sql "delete from public.journey_visitors where tenant_id = '$TA'"
A=$(sql "insert into public.journey_people (tenant_id) values ('$TA') returning id")
B=$(sql "insert into public.journey_people (tenant_id) values ('$TA') returning id")
G=$(sql "insert into public.journey_visitors (tenant_id, visitor_key, person_id) values ('$TA', rpad('ggggg', 26, '0'), '$B') returning id")
sql "insert into public.journey_sales (tenant_id, bling_order_id, phone_key, status, sold_at, value) values ('$TA', 1, '1100000001', 'paga', '2026-12-10', 100);
     insert into public.journey_sales (tenant_id, yampi_order_id, yampi_at, phone_key, status, sold_at, value, visitor_id, visitor_via)
     values ('$TA', 'y1', '2026-12-10', '1100000001', 'paga', '2026-12-10', 100, '$G', 'yampi')"
# A trava da loja, presa por uma terceira conexão, põe as duas na espera ao mesmo tempo.
psql -qXAt -c "begin; select pg_advisory_xact_lock(hashtextextended('journey_sales:$TA', 0)); select pg_sleep(1.5); commit" >/dev/null & P0=$!
sleep 0.3
sql "select public.journey_sale_upsert('$TA', '{\"bling_order_id\": 1, \"items\": []}')" >/dev/null 2>"$D/ea" & P1=$!
sleep 0.3
sql "select public.journey_merge('$TA', '$A', '$B')" >/dev/null 2>"$D/eb" & P2=$!
wait $P0; wait $P1 || falhou "chamada parcial: $(head -1 "$D/ea")"; wait $P2 || falhou "junção com chamada parcial: $(head -1 "$D/eb")"
[ "$(linhas)" = 1/1 ] || falhou "a chamada parcial não juntou: $(linhas)"

# 4) Apagar em Vendas enquanto a Jornada grava a mesma venda, nas duas ordens: ninguém dá erro.
zera
O=$(sql "insert into public.orders (tenant_id, phone, value, source) values ('$TA', '11900000001', 100, 'bling') returning id")
juntos "select $(venda "\"bling_order_id\": 1, \"order_id\": \"$O\"")" "delete from public.orders where id = '$O'"
[ "$(sql "select count(*) from public.journey_sales where tenant_id = '$TA' and order_id is null and bling_order_id = 1")" = 1 ] || falhou "apagar durante a gravação"
O=$(sql "insert into public.orders (tenant_id, phone, value, source) values ('$TA', '11900000001', 100, 'bling') returning id")
juntos "delete from public.orders where id = '$O'" "select $(venda "\"bling_order_id\": 1, \"order_id\": \"$O\"")"
[ "$(linhas)" = 1/0 ] || falhou "gravar durante a exclusão: $(linhas)"

# 5) Tudo misturado: 12 conexões, poucos pedidos, pessoas e visitantes, para bater de frente.
zera
sql "create function public.zz_merge(t uuid, a uuid, b uuid) returns uuid language plpgsql as \$f\$
     begin return public.journey_merge(t, a, b);
     exception when raise_exception then return null; end \$f\$"
cat >"$D/tudo.sql" <<SQL
\set v random(1, 6)
\set t random(1, 5)
\set n random(1, 12)
\set k random(1, 12)
\set q random(0, 86400)
\set op random(1, 100)
\if :op <= 15
select * from public.journey_ingest('$TA', jsonb_build_object(
  'visitor_key', rpad('v' || :v, 26, '0'), 'visit_key', rpad('w' || :v || :t, 26, '0'),
  'at', now() - :q * interval '1 second', 'device', 'celular', 'consent', 'sem_resposta', 'consent_version', null,
  'origin', 'etiqueta', 'surface', 'site', 'entry', null, 'city', null, 'region', null, 'events', '[]'::jsonb, 'pages', '[]'::jsonb));
\elif :op <= 35
select public.journey_identify('$TA', rpad('v' || :v, 26, '0'), rpad('w' || :v || :t, 26, '0'),
  jsonb_build_array(jsonb_build_object('tipo', 'telefone', 'valor', '110000010' || :t), jsonb_build_object('tipo', 'yampi', 'valor', 'y' || :k % 4)),
  (array['cadastro', 'yampi', 'bling', 'codigo'])[1 + :q % 4], null, now() - :q * interval '1 second');
\elif :op <= 70
select public.journey_sale_upsert('$TA', jsonb_build_object(
  'status', (array['paga', 'aberta', 'cancelada'])[1 + :q % 3], 'sold_at', timestamptz '2026-12-10T15:00:00Z' + :k * interval '1 hour',
  'value', 100 + :n % 2, 'phone_key', case when :k % 3 > 0 then '110000010' || :t end,
  'person_id', (select person_id from public.journey_keys where tenant_id = '$TA' and kind = 'telefone' and value = '110000010' || :t),
  'visitor_id', (select id from public.journey_visitors where tenant_id = '$TA' and visitor_key = rpad('v' || :v, 26, '0')),
  'visitor_via', case when :q % 2 = 0 then 'codigo' else 'yampi' end)
  || case when :q % 2 = 0 then jsonb_build_object('bling_order_id', :n, 'store_number', case when :k > 6 then 'n' || :n end,
                                 'order_id', (select id from public.orders where tenant_id = '$TA' and group_name = 'p' || :n order by created_at desc limit 1))
          else jsonb_build_object('yampi_order_id', 'y' || :n, 'yampi_number', 'n' || :n, 'yampi_at', timestamptz '2026-12-10' + :q * interval '1 second') end);
\elif :op <= 76
insert into public.orders (tenant_id, phone, value, source, group_name) values ('$TA', '1190000010' || :t, 100, 'bling', 'p' || :n);
\elif :op <= 82
delete from public.orders where id = (select id from public.orders where tenant_id = '$TA' order by random() limit 1);
\elif :op <= 93
select public.journey_credit_save('$TA', (
  select coalesce(jsonb_agg(jsonb_build_object('sale_id', s.id, 'updated_at', s.updated_at, 'first_purchase', true, 'credits', (
    select jsonb_agg(jsonb_build_object('model', m, 'via', 'visita', 'certainty', 'telefone', 'visit_id',
             (select v.id from public.journey_visits v where v.tenant_id = '$TA' order by random() limit 1)))
      from unnest(array['ultimo', 'primeiro']) m))), '[]')
    from (select * from public.journey_sales where tenant_id = '$TA' order by random() limit 4) s));
\elif :op <= 96
select public.zz_merge('$TA', a.id, b.id)
  from (select id from public.journey_people where tenant_id = '$TA' order by random() limit 1) a,
       (select id from public.journey_people where tenant_id = '$TA' order by random() limit 1) b;
\elif :op <= 98
select public.journey_forget('$TA', (select person_id from public.journey_keys where tenant_id = '$TA' order by random() limit 1));
\else
select public.journey_clean(90, 400, 50);
\endif
SQL
V=${VOLTAS:-400}
pgbench -n -c 12 -j 4 -t "$V" -f "$D/tudo.sql" >"$D/bench" 2>&1 || falhou "$(grep -m3 -E 'ERROR|FATAL|error' "$D/bench")"
# Impasse não derruba o pgbench: ele conta a transação como falha e segue. Tem de ser todas processadas.
FEITAS=$(sed -n 's/^number of transactions actually processed: //p' "$D/bench")
[ "$FEITAS" = "$((12 * V))/$((12 * V))" ] || falhou "transações com erro (impasse?): $FEITAS $(grep -m2 ERROR "$D/bench")"
echo "$FEITAS transações"
[ "$(sql "select count(*) from public.journey_sales s join public.journey_people p on p.id = s.person_id
           where s.tenant_id = '$TA' and p.merged_into is not null")" = 0 ] || falhou "venda com pessoa que já foi juntada"
[ "$(sql "select count(*) from public.journey_sales where tenant_id = '$TA' and forgotten_at is not null
           and num_nonnulls(person_id, phone_key, visitor_id, visitor_via) > 0")" = 0 ] || falhou "venda esquecida com ligação"
echo "ok: concorrência das vendas"
