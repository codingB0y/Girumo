-- O funil de anúncios responde mesmo com a estatística errada (migração 20261225060000_funil_sem_laco_aninhado.sql).
--
-- SÓ num Postgres local, com as migrações aplicadas: o ANALYZE daqui não volta atrás por inteiro no rollback (zera o
-- contador do autovacuum). Em dev e prod o contrato das duas funções é do funil-segunda-chave-check.sql.
--   psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f infra/tests/funil-loja-nova-check.sql
--
-- É o que derrubou 4 testes no CI em 24/12/2026: `leads` é analisada quase vazia e, logo depois, uma loja importa
-- 1.500 contatos. O planejador segue achando que ela tem uma linha. Com laço aninhado a gaveta passa de 50 s; o teto
-- em produção é 8 s, e aqui é 1 s. Antes da migração o script para em 'canceling statement due to statement timeout':
-- é o RED. Dado inventado, tudo entre begin e rollback. Sem erro, a última linha traz ok = t.

begin;

do $$
begin
  if ((select count(*) from public.leads) > 1000) is not false then
    raise exception 'FALHOU: este banco tem contatos de verdade; rode num Postgres local';
  end if;
end $$;

insert into public.organizations (id, tenant_id, name, slug) values
  ('5e9d0000-0000-4000-8000-00000000000a', '5e9d0000-0000-4000-8000-00000000000a', 'Loja Antiga', 'check-loja-nova-5e9d-a'),
  ('5e9d0000-0000-4000-8000-00000000000b', '5e9d0000-0000-4000-8000-00000000000b', 'Loja Nova', 'check-loja-nova-5e9d-b');

-- 1) Cinco contatos, todos da loja antiga, e o ANALYZE cai agora: para ele a loja nova não existe.
insert into public.leads (tenant_id, phone, entered_at)
select '5e9d0000-0000-4000-8000-00000000000a', '55629' || lpad(i::text, 8, '0'), timestamptz '2026-01-10 10:00-03'
  from generate_series(1, 5) i;
analyze public.leads;

-- 2) A importação: 1.500 cadastros pelo anúncio e as 1.500 entradas, um minuto depois. Ninguém comprou.
insert into public.site_captures (tenant_id, event_id, whatsapp, created_at, utm_campaign)
select '5e9d0000-0000-4000-8000-00000000000b', 'chk-nova-' || i, '+55119' || lpad(i::text, 8, '0'),
       timestamptz '2026-02-01 10:00-03' + i * interval '1 second', 'CX'
  from generate_series(1, 1500) i;
insert into public.leads (tenant_id, phone, entered_at)
select '5e9d0000-0000-4000-8000-00000000000b', '55119' || lpad(i::text, 8, '0'),
       timestamptz '2026-02-01 10:01-03' + i * interval '1 second'
  from generate_series(1, 1500) i;

-- 3) Vale para as duas chamadas juntas.
set local statement_timeout = '1s';

do $$
declare
  v_gaveta jsonb := public.attribution_people(
    '5e9d0000-0000-4000-8000-00000000000b', '2026-02-01', '2026-02-28', 'CX', null, null);
  v_total jsonb := public.attribution_report(
    '5e9d0000-0000-4000-8000-00000000000b', '2026-02-01', '2026-02-28') -> 'total';
begin
  if jsonb_array_length(v_gaveta -> 'sem_compra') is distinct from 1500 or v_gaveta -> 'compradores' is distinct from '[]'::jsonb then
    raise exception 'FALHOU: a gaveta tinha de trazer os 1.500 que entraram e nenhum comprador';
  end if;
  if (v_total ->> 'cadastros')::int is distinct from 1500 or (v_total ->> 'entraram')::int is distinct from 1500 then
    raise exception 'FALHOU: total do relatório: %', v_total;
  end if;
end $$;

select true as ok;

rollback;
