-- Conferência de 20261228220000_ficha_de_quem_ganhou_a_loja.sql, rodada duas vezes aqui dentro, sobre pessoas e lojas falsas
-- (ids 91d80000-…). Só no banco local do e2e, da raiz do repo: em dev e em produção basta contar as adesões aceitas sem ficha.
-- Tudo fica entre begin e rollback.

begin;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) values
  ('91d80000-0000-4000-8000-00000000000a', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sem.nome@exemplo.test', '{}', now(), now()),
  ('91d80000-0000-4000-8000-00000000000b', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'com-nome@exemplo.test', '{"name":" Pessoa Exemplo "}', now(), now()),
  ('91d80000-0000-4000-8000-00000000000c', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'com-ficha@exemplo.test', '{"name":"Nome do Auth"}', now(), now()),
  ('91d80000-0000-4000-8000-00000000000d', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pendente@exemplo.test', '{}', now(), now());
insert into public.organizations (id, name, slug) values
  ('91d80000-0000-4000-8000-000000000001', 'Loja Exemplo Ficha A', 'loja-exemplo-ficha-a'),
  ('91d80000-0000-4000-8000-000000000002', 'Loja Exemplo Ficha B', 'loja-exemplo-ficha-b');
insert into public.memberships (tenant_id, user_id, role, accepted_at) values
  ('91d80000-0000-4000-8000-000000000001', '91d80000-0000-4000-8000-00000000000a', 'owner', now()),
  ('91d80000-0000-4000-8000-000000000002', '91d80000-0000-4000-8000-00000000000b', 'owner', now()),
  ('91d80000-0000-4000-8000-000000000001', '91d80000-0000-4000-8000-00000000000c', 'admin', now()),
  ('91d80000-0000-4000-8000-000000000002', '91d80000-0000-4000-8000-00000000000c', 'admin', now()),
  ('91d80000-0000-4000-8000-000000000001', '91d80000-0000-4000-8000-00000000000d', 'operator', null);
-- Esta já tem ficha na loja A, com o nome que escolheu; na B, falta.
insert into public.users (tenant_id, auth_user_id, name, email) values
  ('91d80000-0000-4000-8000-000000000001', '91d80000-0000-4000-8000-00000000000c', 'Nome escolhido', 'com-ficha@exemplo.test');

create temp table antes on commit drop as select id, name, email, updated_at from public.users;

\i apps/web/supabase/migrations/20261228220000_ficha_de_quem_ganhou_a_loja.sql
create temp table depois on commit drop as select * from public.users;
\i apps/web/supabase/migrations/20261228220000_ficha_de_quem_ganhou_a_loja.sql

do $$
declare
  v_fichas text;
begin
  select string_agg(right(tenant_id::text, 1) || right(auth_user_id::text, 1) || '=' || name || '/' || email, ' | ' order by tenant_id, auth_user_id)
    into v_fichas from public.users where auth_user_id::text like '91d80000-%';
  if v_fichas is distinct from '1a=sem.nome/sem.nome@exemplo.test | 1c=Nome escolhido/com-ficha@exemplo.test'
    || ' | 2b=Pessoa Exemplo/com-nome@exemplo.test | 2c=Nome do Auth/com-ficha@exemplo.test' then
    raise exception 'FALHOU: fichas: %', v_fichas;
  end if;
  if exists (select 1 from antes a left join public.users u using (id) where (u.name, u.email, u.updated_at) is distinct from (a.name, a.email, a.updated_at)) then
    raise exception 'FALHOU: mexeu em ficha que já existia';
  end if;
  if exists (select * from depois except select * from public.users) or exists (select * from public.users except select * from depois) then
    raise exception 'FALHOU: a segunda rodada mudou alguma coisa';
  end if;
  if exists (
    select 1 from public.memberships m join auth.users a on a.id = m.user_id
    left join public.users u on u.tenant_id = m.tenant_id and u.auth_user_id = m.user_id
    where m.accepted_at is not null and u.id is null and coalesce(a.email, '') <> ''
  ) then
    raise exception 'FALHOU: sobrou adesão aceita sem ficha';
  end if;
end $$;

rollback;
