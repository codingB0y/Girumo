#!/usr/bin/env bash
# Concorrência dos modelos de página (M1), com conexões de verdade: o que um begin/rollback numa conexão só não prova.
#
# SÓ num Postgres local, com as migrações aplicadas: grava com commit (e tira a loja falsa no fim).
#   PGHOST=/tmp PGPORT=5432 PGUSER=postgres PGDATABASE=girumo bash infra/tests/jornada-modelos-concorrencia.sh
# Precisa de psql e pgbench. Sai com 1 e 'FALHOU: …' no primeiro erro.
set -euo pipefail

case "${PGHOST:-}" in
  /*|localhost|127.0.0.1) ;;
  *) echo "FALHOU: este teste grava com commit; aponte PGHOST para um Postgres local" >&2; exit 1 ;;
esac

TA=5a7e0000-0000-4000-8000-0000000000ca
P=5a7e0000-0000-4000-8000-0000000000cb
D=$(mktemp -d)
sql() { psql -qXAt -v ON_ERROR_STOP=1 -c "$1"; }
falhou() { echo "FALHOU: $1" >&2; exit 1; }
arruma() {
  sql "delete from public.organizations where id = '$TA';
       drop function if exists public.zz_publicar(uuid, uuid), public.zz_redirecionar(uuid, int, int)" >/dev/null 2>&1 || true
}
trap arruma EXIT
arruma

sql "insert into public.organizations (id, tenant_id, name, slug) values ('$TA', '$TA', 'Loja Exemplo', 'check-modelos-concorrencia');
     insert into public.site_pages (id, tenant_id, path, name, model, model_version) values ('$P', '$TA', '/loja', 'Loja', 'loja', 1)"

# segura <sql>: roda numa conexão que só confirma 1,5 s depois, com a transação aberta.
segura() { printf 'begin;\n%s;\nselect pg_sleep(1.5) is null;\ncommit;\n' "$1" | psql -qXAt -v ON_ERROR_STOP=1 >"$D/1"; }

# 1) Dois "Publicar" com o mesmo rev: o segundo espera, lê o rev novo e não grava.
segura "select public.site_publish('$TA', '$P', 1, null)" & sleep 0.5
sql "select public.site_publish('$TA', '$P', 1, null)" >"$D/2" 2>&1 && falhou "o mesmo rev publicou duas vezes"
grep -q 'ERROR:  versao$' "$D/2" || falhou "recusado por outro motivo: $(cat "$D/2")"
wait $!
[ "$(head -1 "$D/1")" = 1 ] || falhou "o primeiro não publicou"

# 2) Salvar enquanto alguém publica, e publicar enquanto alguém salva: quem chega depois não passa por cima.
segura "select public.site_publish('$TA', '$P', 2, null)" & sleep 0.5
[ -z "$(sql "update public.site_pages set draft = '{\"titulo\": \"velho\"}', rev = 3 where id = '$P' and rev = 2 returning 1")" ] \
  || falhou "o salvar passou por cima do publicar"
wait $!
segura "update public.site_pages set draft = '{\"titulo\": \"novo\"}', rev = 4 where id = '$P' and rev = 3" & sleep 0.5
sql "select public.site_publish('$TA', '$P', 3, null)" >"$D/2" 2>&1 && falhou "publicou o rascunho que alguém estava trocando"
grep -q 'ERROR:  versao$' "$D/2" || falhou "recusado por outro motivo: $(cat "$D/2")"
wait $!
[ "$(sql "select rev || ' ' || published_version || ' ' || (select count(*) from public.site_page_versions where page_id = '$P') from public.site_pages where id = '$P'")" = "4 2 2" ] \
  || falhou "sobrou versão de publicação recusada"

# 3) Oito conexões publicando a mesma página: versões em sequência, sem buraco, e só as 20 últimas.
sql "create function public.zz_publicar(t uuid, p uuid) returns int language plpgsql as \$f\$
     begin return public.site_publish(t, p, (select rev from public.site_pages where id = p), null);
     exception when raise_exception then if sqlerrm <> 'versao' then raise; end if; return 0; end \$f\$"
echo "select public.zz_publicar('$TA', '$P');" >"$D/pub.sql"
pgbench -n -c 8 -j 4 -t 100 -f "$D/pub.sql" >"$D/bench" 2>&1 || falhou "$(grep -m3 -E 'ERROR|FATAL|error' "$D/bench")"
grep -q 'actually processed: 800/800' "$D/bench" || falhou "publicações com erro (impasse?)"
[ "$(sql "select (count(*) = 20 and max(version) = max(p.published_version) and max(version) - min(version) = 19 and max(p.rev) = max(version) + 2)
            from public.site_page_versions v join public.site_pages p on p.id = v.page_id where p.id = '$P'")" = t ] \
  || falhou "versões fora de sequência, ou não são as 20 últimas"

# 4) Dois redirecionamentos que só fecham um círculo juntos: o segundo espera e é recusado.
segura "insert into public.site_redirects (tenant_id, from_path, to_path) values ('$TA', '/a', '/b')" & sleep 0.5
sql "insert into public.site_redirects (tenant_id, from_path, to_path) values ('$TA', '/b', '/a')" >"$D/2" 2>&1 && falhou "fechou um círculo"
grep -q redirecionamento_em_circulo "$D/2" || falhou "recusado por outro motivo: $(cat "$D/2")"
wait $!

# 5) O 500º por duas conexões: entra um só.
sql "insert into public.site_redirects (tenant_id, from_path, to_path) select '$TA', '/antigo-' || n, '/b' from generate_series(1, 498) n"
segura "insert into public.site_redirects (tenant_id, from_path, to_path) values ('$TA', '/x', '/b')" & sleep 0.5
sql "insert into public.site_redirects (tenant_id, from_path, to_path) values ('$TA', '/y', '/b')" >"$D/2" 2>&1 && falhou "passou do teto"
grep -q limite_de_redirecionamentos "$D/2" || falhou "recusado por outro motivo: $(cat "$D/2")"
wait $!
[ "$(sql "select count(*) from public.site_redirects where tenant_id = '$TA'")" = 500 ] || falhou "não ficaram 500"

# 6) Upserts misturados de várias conexões, poucos endereços: sem impasse e sem círculo no fim.
sql "delete from public.site_redirects where tenant_id = '$TA';
     create function public.zz_redirecionar(t uuid, a int, b int) returns int language plpgsql as \$f\$
     begin
       insert into public.site_redirects (tenant_id, from_path, to_path)
         select t, '/n' || x.de, '/n' || x.para from (values (a, b), (b, a + b)) x(de, para) where x.de <> x.para
         on conflict (tenant_id, from_path) do update set to_path = excluded.to_path;
       return 1;
     exception when raise_exception then if sqlerrm <> 'redirecionamento_em_circulo' then raise; end if; return 0; end \$f\$"
printf '\\set a random(1, 12)\n\\set b random(1, 12)\n%s\n' "select public.zz_redirecionar('$TA', :a, :b);" >"$D/red.sql"
pgbench -n -c 8 -j 4 -t 200 -f "$D/red.sql" >"$D/bench" 2>&1 || falhou "$(grep -m3 -E 'ERROR|FATAL|error' "$D/bench")"
grep -q 'actually processed: 1600/1600' "$D/bench" || falhou "redirecionamentos com erro (impasse?)"
[ "$(sql "with recursive t as (
            select from_path as de, to_path as em, 1 as n from public.site_redirects where tenant_id = '$TA'
            union all select t.de, r.to_path, t.n + 1 from t join public.site_redirects r on r.tenant_id = '$TA' and r.from_path = t.em where t.n < 600)
          select count(*) from t where de = em or n >= 600")" = 0 ] || falhou "ficou um círculo"
echo "ok: concorrência"
