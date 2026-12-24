-- 2026-12-24 — Jornada, X4: teste A/B de título e botão nas páginas-modelo (contrato em "Teste A/B (X4)" de
-- docs/superpowers/plans/2026-12-23-jornada-entregas-3-e-4.md).
--
-- site_tests guarda um campo da página e as opções (a publicada e até duas). Nada é gravado na visita: a opção de cada
-- navegador sai da conta de site_test_option, a mesma do servidor, e o resultado é lido das visitas medidas.
--
-- Só o servidor lê e grava (service_role, com o tenant explícito): RLS ligado e nenhuma policy. Só acrescenta.
-- Idempotente. O gate de drift não vê RLS, ACL, CHECK, índice, gatilho nem corpo de função: conferir com
-- infra/tests/jornada-teste-ab-check.sql.

create table if not exists public.site_tests (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.organizations(id) on delete cascade,
  page_id    uuid not null,
  field      text not null,
  part       text not null,
  options    jsonb not null,
  addresses  text[] not null,
  status     text not null default 'rodando',
  started_at timestamptz not null default now(),
  ended_at   timestamptz,
  winner     integer,
  reason     text,
  started_by uuid,
  constraint site_tests_page_fk foreign key (tenant_id, page_id)
    references public.site_pages (tenant_id, id) on delete cascade,
  constraint site_tests_field_formato check (field ~ '^[a-z0-9_]{1,60}$'),
  constraint site_tests_part_formato check (part ~ '^[a-z0-9_-]{1,40}$'),
  -- De 2 a 3 textos de 1 a 300 caracteres (o limite de repetição do regex é 255).
  constraint site_tests_options_formato check (
    case when jsonb_typeof(options) = 'array' then
      jsonb_array_length(options) between 2 and 3
      and not jsonb_path_exists(options, '$[*] ? (@.type() != "string" || !(@ like_regex "^.{1,255}.{0,45}$" flag "s"))')
    else false end),
  -- "host/caminho", como em journey_visits.pages.
  constraint site_tests_addresses_formato check (
    cardinality(addresses) between 1 and 8
    and array_position(addresses, null) is null
    and array_to_string(addresses, chr(31)) ~ '^[^\x1f/]+/[^\x1f]*(\x1f[^\x1f/]+/[^\x1f]*)*$'),
  constraint site_tests_status_valido check (status in ('rodando', 'parado')),
  constraint site_tests_fim check ((status = 'rodando') = (ended_at is null)),
  constraint site_tests_winner_valido check (winner between 0 and 2),
  constraint site_tests_reason_valido check (reason in ('escolhida', 'campo_mudou', 'parte_escondida', 'pausada'))
);
comment on table public.site_tests is
  'Jornada: teste A/B de um campo curto de uma página-modelo. options[0] é a publicada. Um rodando por página.';
create unique index if not exists site_tests_um_por_pagina
  on public.site_tests (tenant_id, page_id) where status = 'rodando';
create index if not exists site_tests_pagina_idx on public.site_tests (tenant_id, page_id, started_at desc);

alter table public.site_tests enable row level security;
revoke all on public.site_tests from public, anon, authenticated;
grant all on public.site_tests to service_role;

-- A página mudou por qualquer caminho (publicar, voltar versão, pausar): o teste que não vale mais para aqui.
create or replace function public.site_tests_stop_on_page_change()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.site_tests t
     set status = 'parado',
         ended_at = now(),
         reason = case
           when new.status <> 'no_ar' then 'pausada'
           when (new.published -> 'conteudo' ->> t.field) is distinct from (old.published -> 'conteudo' ->> t.field)
             then 'campo_mudou'
           else 'parte_escondida' end
   where t.tenant_id = new.tenant_id and t.page_id = new.id and t.status = 'rodando'
     and (new.status <> 'no_ar'
          or (new.published -> 'conteudo' ->> t.field) is distinct from (old.published -> 'conteudo' ->> t.field)
          or coalesce(new.published -> 'escondidas' ? t.part, false));
  return null;
end;
$$;
revoke all on function public.site_tests_stop_on_page_change() from public, anon, authenticated;
grant execute on function public.site_tests_stop_on_page_change() to service_role;

drop trigger if exists site_tests_stop on public.site_pages;
create trigger site_tests_stop
  after update of status, published on public.site_pages
  for each row execute function public.site_tests_stop_on_page_change();

-- O sorteio, igual a src/lib/modelos/teste-ab/sorteio.ts: primeiro byte do sha256 de "<visitor_key>:<id>".
create or replace function public.site_test_option(p_key text, p_test uuid, p_n integer)
returns integer
language sql
immutable
parallel safe
set search_path = ''
as $$
  select get_byte(sha256(convert_to(p_key || ':' || p_test::text, 'UTF8')), 0) % p_n;
$$;
revoke all on function public.site_test_option(text, uuid, integer) from public, anon, authenticated;
grant execute on function public.site_test_option(text, uuid, integer) to service_role;

-- Começa sob trava da linha da página: ela é da loja, está no ar e o campo publicado é o que a tela leu.
create or replace function public.site_test_start(
  p_tenant uuid, p_page uuid, p_field text, p_part text, p_options jsonb, p_addresses text[], p_por uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_pagina public.site_pages;
  v_id     uuid;
begin
  select p.* into v_pagina
    from public.site_pages p
   where p.tenant_id = p_tenant and p.id = p_page
     for no key update;
  if not found or v_pagina.status <> 'no_ar' then
    raise exception 'pagina_nao_no_ar';
  end if;
  if (v_pagina.published -> 'conteudo' ->> p_field) is distinct from (p_options ->> 0)
     or coalesce(v_pagina.published -> 'escondidas' ? p_part, false) then
    raise exception 'mudou';
  end if;
  if exists (select 1 from public.site_tests t
              where t.tenant_id = p_tenant and t.page_id = p_page and t.status = 'rodando') then
    raise exception 'ja_existe';
  end if;

  insert into public.site_tests (tenant_id, page_id, field, part, options, addresses, started_by)
  values (p_tenant, p_page, p_field, p_part, p_options, p_addresses, p_por)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.site_test_start(uuid, uuid, text, text, jsonb, text[], uuid) from public, anon, authenticated;
grant execute on function public.site_test_start(uuid, uuid, text, text, jsonb, text[], uuid) to service_role;

-- O resultado, por opção: pessoas que viram a página no período e, delas, as que depois deixaram contato ou compraram.
-- Quem viu duas opções (dois aparelhos) sai da conta. null = o teste não é desta loja.
create or replace function public.site_test_results(p_tenant uuid, p_test uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
set jit = off
set plan_cache_mode = force_custom_plan
as $$
declare
  t       public.site_tests;
  v_fim   timestamptz;
  v_n     integer;
  v_saida jsonb;
begin
  select x.* into t from public.site_tests x where x.tenant_id = p_tenant and x.id = p_test;
  if not found then
    return null;
  end if;
  v_fim := coalesce(t.ended_at, now());
  v_n := jsonb_array_length(t.options);

  -- Viu = o evento "pagina" da etiqueta num endereço do teste, dentro do período; `em` é a hora dele. O cadastro de quem
  -- negou o cookie cria visita no servidor sem esse evento, e por isso não entra.
  with vistas as materialized (
    select coalesce(v.person_id, g.person_id, v.visitor_id) as quem,
           num_nonnulls(v.person_id, g.person_id) > 0 as conhecida,
           public.site_test_option(g.visitor_key, t.id, v_n) as opcao,
           coalesce(
             (select min(e.at) from public.journey_events e
               where e.tenant_id = p_tenant and e.visit_id = v.id and e.kind = 'pagina'
                 and e.host || e.path = any (t.addresses) and e.at >= t.started_at and e.at < v_fim),
             -- journey_clean apaga o evento aos 90 dias: dali para trás vale a visita que a etiqueta mediu.
             case when v.started_at < now() - interval '89 days' and v.started_at >= t.started_at
                   and v.origin = 'etiqueta' then v.started_at end) as em
      from public.journey_visits v
      join public.journey_visitors g on g.tenant_id = p_tenant and g.id = v.visitor_id
     -- A visita que começou antes do teste pode ter visto a página depois: um dia de folga.
     where v.tenant_id = p_tenant and v.started_at >= t.started_at - interval '1 day' and v.started_at < v_fim
       and v.pages && t.addresses
  ),
  pessoas as materialized (
    select w.quem, bool_or(w.conhecida) as conhecida, min(w.opcao) as opcao, count(distinct w.opcao) as opcoes,
           min(w.em) as primeira
      from vistas w where w.em is not null group by w.quem
  ),
  -- Contato de verdade: existe telefone ou e-mail E algo mostra que foi deixado depois de ver a página. A fonte da chave
  -- muda para "bling" quando o Bling a confirma, então ela sozinha não decide.
  com_contato as (
    select p.quem from pessoas p
     where p.conhecida
       and exists (
         select 1 from public.journey_keys k
          where k.tenant_id = p_tenant and k.person_id = p.quem and k.kind in ('telefone', 'email') and not k.shared
            and ((k.source not in ('retroativo', 'bling') and k.first_seen_at >= p.primeira and k.first_seen_at < v_fim)
                 or exists (select 1 from public.journey_visits c
                             where c.tenant_id = p_tenant and c.person_id = p.quem
                               and ((c.contact_at >= p.primeira and c.contact_at < v_fim)
                                    or (c.person_via in ('cadastro', 'chat', 'formulario', 'codigo', 'conversa')
                                        and c.person_at >= p.primeira and c.person_at < v_fim)))
                 or exists (select 1 from public.journey_visitors o
                             where o.tenant_id = p_tenant and o.person_id = p.quem
                               and o.person_via in ('cadastro', 'chat', 'formulario', 'codigo', 'conversa')
                               and o.person_at >= p.primeira and o.person_at < v_fim)))
  ),
  -- Pela data da venda: a que chega depois do fim, com data dentro do período, conta.
  vendas as materialized (
    select coalesce(s.person_id, g.person_id, s.visitor_id) as quem, s.sold_at,
           (s.sold_at at time zone 'America/Sao_Paulo') as local
      from public.journey_sales s
      left join public.journey_visitors g on g.tenant_id = p_tenant and g.id = s.visitor_id
     where s.tenant_id = p_tenant and s.status = 'paga' and s.forgotten_at is null
       and num_nonnulls(s.order_id, s.bling_order_id, s.yampi_order_id) > 0
       and s.sold_at >= t.started_at - interval '1 day' and s.sold_at < v_fim + interval '1 day'
  ),
  com_venda as (
    select p.quem from pessoas p
     where exists (
       select 1 from vendas s
        where s.quem = p.quem
          -- 12:00 em ponto é venda que só tem o dia (lib/bling/classificar.ts).
          and case when s.local::time = time '12:00'
                then s.local::date >= (p.primeira at time zone 'America/Sao_Paulo')::date
                     and s.local::date <= (v_fim at time zone 'America/Sao_Paulo')::date
                else s.sold_at >= p.primeira and s.sold_at < v_fim end)
  ),
  converteram as (select quem from com_contato union select quem from com_venda),
  por_opcao as (
    select p.opcao, count(*) as pessoas, count(c.quem) as converteram
      from pessoas p left join converteram c on c.quem = p.quem
     where p.opcoes = 1
     group by p.opcao
  )
  select jsonb_build_object(
           'opcoes', jsonb_agg(jsonb_build_object('pessoas', coalesce(o.pessoas, 0), 'converteram', coalesce(o.converteram, 0))
                               order by n.i),
           'fora', (select count(*) from pessoas p where p.opcoes > 1))
    into v_saida
    from generate_series(0, v_n - 1) as n(i)
    left join por_opcao o on o.opcao = n.i;
  return v_saida;
end;
$$;
comment on function public.site_test_results(uuid, uuid) is
  'Jornada: pessoas e conversões (contato ou venda paga) por opção de um teste A/B da loja. Só service_role.';
revoke all on function public.site_test_results(uuid, uuid) from public, anon, authenticated;
grant execute on function public.site_test_results(uuid, uuid) to service_role;
