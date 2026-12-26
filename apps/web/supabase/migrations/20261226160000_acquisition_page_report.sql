-- Os numeros de UMA pagina de venda para /admin/pagina: desde 26/12 sao duas, a principal e a /lp2.
--
-- A conta e a de acquisition_report (20261226120000), agora com o caminho como parametro. A funcao antiga
-- fica, contando a principal: a versao do app que esta no ar chama ela ate o deploy desta entrar.
create or replace function public.acquisition_page_report(
  p_path text,
  p_days integer,
  p_now  timestamptz default now()
)
returns jsonb
language sql
stable
set search_path = public
as $$
  with janela as (
    select (date_trunc('day', p_now at time zone 'America/Sao_Paulo') - make_interval(days => p_days - 1))
             at time zone 'America/Sao_Paulo' as desde
  ), da_janela as (
    select e.id, e.event_name, e.source_path, e.placement, e.plan, e.visit_id, e.utm_source, e.referrer, e.created_at
      from public.acquisition_events e, janela j
     where e.created_at >= j.desde
       and e.created_at <= p_now
  ), eventos as (
    -- Linhas antigas guardavam a busca junto do caminho.
    select * from da_janela where source_path = p_path or starts_with(source_path, p_path || '?')
  ), origens as (
    select distinct on (visit_id)
           coalesce(utm_source,
                    nullif(regexp_replace(referrer, '^[a-z-]+://(www\.)?([^/?#]*).*$', '\2'), ''),
                    'Direto') as nome
      from da_janela
     where visit_id in (select visit_id from eventos)
     order by visit_id, created_at, id
  ), contagens as (
    select 'whatsapp' as lista, coalesce(placement, '') as nome, count(*) as total
      from eventos where event_name = 'whatsapp_click' group by 2
    union all
    select 'signups', coalesce(plan, ''), count(*) from eventos where event_name = 'signup_click' group by 2
    union all
    select 'questions', coalesce(placement, ''), count(*) from eventos where event_name = 'faq_open' group by 2
    union all
    select 'sources', nome, count(*) from origens group by 2
  ), ordenadas as (
    select lista, nome, total, row_number() over (partition by lista order by total desc, nome collate "C") as posicao
      from contagens
  )
  select jsonb_build_object(
           'visits', (select count(distinct visit_id) from eventos),
           'reachedPrice', (select count(distinct visit_id) from eventos
                             where event_name = 'section_view' and placement in ('planos', 'preco')),
           'whatsapp', '[]'::jsonb, 'signups', '[]'::jsonb, 'questions', '[]'::jsonb, 'sources', '[]'::jsonb
         )
         || coalesce((
              select jsonb_object_agg(lista, linhas)
                from (select lista,
                             jsonb_agg(jsonb_build_object('name', nome, 'total', total) order by posicao) as linhas
                        from ordenadas
                       where posicao <= 10
                       group by lista) por_lista
            ), '{}'::jsonb);
$$;

revoke all on function public.acquisition_page_report(text, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.acquisition_page_report(text, integer, timestamptz) to service_role;

create or replace function public.acquisition_report(p_days integer, p_now timestamptz default now())
returns jsonb
language sql
stable
set search_path = public
as $$
  select public.acquisition_page_report('/', p_days, p_now);
$$;

revoke all on function public.acquisition_report(integer, timestamptz) from public, anon, authenticated;
grant execute on function public.acquisition_report(integer, timestamptz) to service_role;
