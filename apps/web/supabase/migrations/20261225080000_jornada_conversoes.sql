-- 2026-12-25: Jornada, C2a: a fila de conversões (contrato em "Emissor de conversões (C2a, C2b)" de
-- docs/superpowers/plans/2026-12-23-jornada-entregas-3-e-4.md).
--
-- O que a loja manda à Meta e ao Google passa por conversion_outbox. Nenhum dado pessoal aqui: telefone, e-mail e clique são
-- lidos de onde moram na hora do envio. Nasce desligado: journey_sites.conversions nulo = a loja não enfileira nem envia.
--
-- next_at preenchido = a fila ainda quer olhar a linha; nulo = acabou. claim é a prova de quem está com ela: quem perdeu o
-- prazo não grava por cima. Ordem das travas: a do V1 (pessoas → visitas → vendas), com a fila no fim.
--
-- Idempotente. O drift não vê RLS, ACL, CHECK, índice nem corpo de função: conferir com infra/tests/jornada-conversoes-check.sql.

-- 1) A escolha da loja.
alter table public.journey_sites add column if not exists conversions jsonb;
do $$
begin
  if not exists (select 1 from pg_constraint c
                  where c.conrelid = 'public.journey_sites'::regclass and c.conname = 'journey_sites_conversoes_objeto') then
    alter table public.journey_sites add constraint journey_sites_conversoes_objeto
      check (jsonb_typeof(conversions) = 'object' and octet_length(conversions::text) <= 2000);
  end if;
end
$$;
comment on column public.journey_sites.conversions is
  'Jornada: envio de conversões. { yampi_ja_avisa, meta_campaign_id, google: { account_id, contato_bom, venda } | null }. Nulo = desligado. Sem segredo: o código de acesso do pixel fica na campanha.';

-- 2) A fila.
create table if not exists public.conversion_outbox (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.organizations(id) on delete cascade,
  event         text not null,
  platform      text not null,
  event_key     text not null,
  dest_ref      text,
  person_id     uuid,
  visit_id      uuid,
  sale_id       uuid,
  capture_id    uuid,
  occurred_at   timestamptz not null,
  value         numeric(12,2),
  status        text not null default 'pendente',
  reason        text,
  attempts      integer not null default 0,
  next_at       timestamptz default now(),
  sent_at       timestamptz,
  claim         uuid,
  last_error    text,
  request_id    text,
  request_index integer,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint conversion_outbox_chave_key unique (tenant_id, platform, event, event_key),
  constraint conversion_outbox_person_fk foreign key (tenant_id, person_id)
    references public.journey_people (tenant_id, id) on delete set null (person_id),
  constraint conversion_outbox_visit_fk foreign key (tenant_id, visit_id)
    references public.journey_visits (tenant_id, id) on delete set null (visit_id),
  constraint conversion_outbox_sale_fk foreign key (tenant_id, sale_id)
    references public.journey_sales (tenant_id, id) on delete set null (sale_id),
  constraint conversion_outbox_capture_fk foreign key (capture_id)
    references public.site_captures (id) on delete set null (capture_id),
  constraint conversion_outbox_evento_valido check (event in ('contato', 'contato_bom', 'pedido', 'venda')),
  constraint conversion_outbox_plataforma_valida check (platform in ('meta', 'google')),
  constraint conversion_outbox_situacao_valida check (status in ('pendente', 'enviado', 'pulado', 'falhou')),
  constraint conversion_outbox_motivo_valido check (reason in
    ('sem_permissao', 'sem_dado', 'sem_conta', 'ja_avisado_pela_yampi', 'velho', 'descadastro', 'desligado', 'cancelada')),
  constraint conversion_outbox_pulado_tem_motivo check (status <> 'pulado' or reason is not null),
  constraint conversion_outbox_chave_tamanho check (char_length(event_key) between 1 and 200),
  constraint conversion_outbox_destino_tamanho check (char_length(dest_ref) between 1 and 100),
  constraint conversion_outbox_valor_valido check (value between 0 and 9999999999.99),
  constraint conversion_outbox_erro_tamanho check (char_length(last_error) <= 200),
  constraint conversion_outbox_pedido_tamanho check (char_length(request_id) <= 200)
);
comment on table public.conversion_outbox is
  'Jornada: fila do que vai à Meta e ao Google. Sem dado pessoal: o hash nasce na hora do envio. Só service_role.';
comment on column public.conversion_outbox.reason is
  'Por que foi pulado. ''cancelada'': o pedido foi cancelado. Em linha enviada ao Google, com value = 0, o valor já saiu de lá; a contagem continua.';
comment on column public.conversion_outbox.request_id is
  'O pedido do Data Manager à espera do resultado (requestStatus). Nulo = já conferido, ou nunca enviado ao Google.';
create unique index if not exists conversion_outbox_venda_key
  on public.conversion_outbox (tenant_id, platform, event, sale_id) where sale_id is not null;
create index if not exists conversion_outbox_vez_idx
  on public.conversion_outbox (tenant_id, next_at) where next_at is not null;
create index if not exists conversion_outbox_conferir_idx
  on public.conversion_outbox (tenant_id, sent_at) where request_id is not null;
create index if not exists conversion_outbox_person_idx
  on public.conversion_outbox (tenant_id, person_id, event) where person_id is not null;
create index if not exists conversion_outbox_visit_idx
  on public.conversion_outbox (tenant_id, visit_id) where visit_id is not null;
create index if not exists conversion_outbox_sale_idx
  on public.conversion_outbox (tenant_id, sale_id) where sale_id is not null;
create index if not exists conversion_outbox_capture_idx
  on public.conversion_outbox (capture_id) where capture_id is not null;
create index if not exists conversion_outbox_quando_idx on public.conversion_outbox (tenant_id, occurred_at);

alter table public.conversion_outbox enable row level security;
revoke all on public.conversion_outbox from public, anon, authenticated;
grant all on public.conversion_outbox to service_role;

-- 3) Pôr na fila. Uma linha por (plataforma, evento, chave) e por (plataforma, evento, venda): repetida, não faz nada.
--    status 'enviado' é para o que já saiu por outro caminho. 'contato_bom' vale uma vez por pessoa a cada 30 dias; o que
--    não saiu e já venceu não segura o próximo. E tem teto por loja e por dia: a chave da etiqueta é pública, e contato
--    inventado em massa estragaria a otimização dos anúncios. A trava por loja é o que faz as contas valerem com duas ao mesmo tempo.
--    A pessoa e a visita são travadas sem esperar: quem as segura é uma junção ou um esquecimento, e a rodada seguinte acha o que ficou.
create or replace function public.conversion_enqueue(p_tenant uuid, p_linhas jsonb)
returns setof uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c_teto constant integer := 500;
  n        record;
  v_id     uuid;
  v_pessoa uuid;
  v_visita uuid;
  v_bons   jsonb := '{}';
begin
  if p_tenant is null or jsonb_typeof(p_linhas) is distinct from 'array' or jsonb_array_length(p_linhas) > 1000 then
    raise exception 'linhas_invalidas';
  end if;
  if jsonb_array_length(p_linhas) = 0 then return; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('conversion_outbox:' || p_tenant::text, 0));
  select coalesce(jsonb_object_agg(q.platform, q.quantos), '{}') into v_bons
    from (select o.platform, count(*) as quantos from public.conversion_outbox o
           where o.tenant_id = p_tenant and o.event = 'contato_bom' and o.occurred_at > now() - interval '1 day' group by o.platform) q;
  for n in
    select x.* from jsonb_to_recordset(p_linhas) as x(event text, platform text, event_key text, dest_ref text, person_id uuid,
      visit_id uuid, sale_id uuid, capture_id uuid, occurred_at timestamptz, value numeric, status text)
     order by x.occurred_at, x.platform, x.event, x.event_key
  loop
    if not coalesce(isfinite(n.occurred_at), false) or coalesce(n.status, 'pendente') not in ('pendente', 'enviado') then
      raise exception 'linhas_invalidas';
    end if;
    continue when n.event = 'contato_bom' and (n.person_id is null or exists (
      select 1 from public.conversion_outbox o
       where o.tenant_id = p_tenant and o.person_id = n.person_id and o.event = n.event and o.platform = n.platform
         and o.occurred_at > n.occurred_at - interval '30 days' and o.occurred_at < n.occurred_at + interval '30 days'
         and (o.status in ('pendente', 'enviado') or o.occurred_at > now() - interval '7 days')));
    select p.id into v_pessoa from public.journey_people p
     where p.tenant_id = p_tenant and p.id = n.person_id and p.merged_into is null for key share skip locked;
    select v.id into v_visita from public.journey_visits v where v.tenant_id = p_tenant and v.id = n.visit_id for key share skip locked;
    continue when n.event = 'contato_bom' and (v_pessoa is null or (n.visit_id is not null and v_visita is null)
      or coalesce((v_bons ->> n.platform)::int, 0) >= c_teto
      or exists (select 1 from public.site_captures c where c.tenant_id = p_tenant and c.id = n.capture_id and c.forgotten_at is not null));
    -- O que não é desta loja, ou já não existe, vira nulo.
    insert into public.conversion_outbox
      (tenant_id, event, platform, event_key, dest_ref, person_id, visit_id, sale_id, capture_id, occurred_at, value, status, next_at, sent_at)
    values (p_tenant, n.event, n.platform, n.event_key, n.dest_ref,
      v_pessoa, v_visita,
      (select s.id from public.journey_sales s where s.tenant_id = p_tenant and s.id = n.sale_id),
      (select c.id from public.site_captures c where c.tenant_id = p_tenant and c.id = n.capture_id),
      least(n.occurred_at, now()), round(n.value, 2), coalesce(n.status, 'pendente'),
      case when n.status = 'enviado' then null else now() end, case when n.status = 'enviado' then now() end)
    on conflict do nothing
    returning id into v_id;
    if found then
      if n.event = 'contato_bom' then
        v_bons := v_bons || jsonb_build_object(n.platform, coalesce((v_bons ->> n.platform)::int, 0) + 1);
      end if;
      return next v_id;
    end if;
  end loop;
end;
$$;
comment on function public.conversion_enqueue(uuid, jsonb) is
  'Jornada: põe conversões na fila e devolve as que entraram. Só service_role.';
revoke all on function public.conversion_enqueue(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.conversion_enqueue(uuid, jsonb) to service_role;

-- 4) Achar o que a fila ainda não tem: contato bom e venda paga, acontecidos a partir de p_desde. p_pessoa: só o contato bom
--    dela (é a chamada feita logo depois de a pessoa agir). p_sem_bling: a loja não tem Bling, e a venda da Yampi vai à Meta por
--    aqui; com Bling, quem manda a Purchase é ele. Também acerta a fila com o que aconteceu às vendas depois do envio.
create or replace function public.conversion_collect(
  p_tenant uuid, p_desde timestamptz, p_plataformas text[], p_sem_bling boolean, p_pessoa uuid, p_limite int)
returns setof uuid
language plpgsql
volatile
security definer
set search_path = ''
set jit = off
set plan_cache_mode = force_custom_plan
as $$
declare
  c_fuso  constant text := 'America/Sao_Paulo';
  v_bons  constant timestamptz := greatest(p_desde, now() - interval '7 days');
  v_linhas jsonb;
begin
  if p_tenant is null or p_desde is null or p_plataformas is null or coalesce(p_limite, 0) not between 1 and 500 then
    raise exception 'pedido_invalido';
  end if;

  if p_pessoa is null then
    -- A linha da venda pode ter sido absorvida pela do par (Yampi que achou o Bling), ou trocado de par: quem diz de que pedido
    -- a conversão é, é a chave dela, e a conversão segue o pedido.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('conversion_outbox:' || p_tenant::text, 0));
    update public.conversion_outbox o set sale_id = s.id, person_id = coalesce(s.person_id, o.person_id), updated_at = now()
      from public.journey_sales s
     where o.tenant_id = p_tenant and o.event in ('pedido', 'venda') and o.occurred_at > now() - interval '60 days'
       and s.tenant_id = p_tenant and s.yampi_order_id is not null and s.sold_at > now() - interval '90 days'
       and o.event_key in ('yampi-' || s.yampi_number, 'yampi-' || s.yampi_order_id)
       and o.sale_id is distinct from s.id
       and not exists (select 1 from public.conversion_outbox x
                        where x.tenant_id = p_tenant and x.platform = o.platform and x.event = o.event and x.sale_id = s.id);

    -- Absorvida por uma venda que já tem a conversão dela: são o mesmo pedido, e ele conta uma vez. A que não saiu, sai da
    -- fila; a que saiu volta ao Google para o valor ir a zero.
    delete from public.conversion_outbox o using public.journey_sales s
     where o.tenant_id = p_tenant and o.event in ('pedido', 'venda') and o.sale_id is null and o.sent_at is null and o.claim is null
       and s.tenant_id = p_tenant and s.yampi_order_id is not null and s.sold_at > now() - interval '90 days'
       and o.event_key in ('yampi-' || s.yampi_number, 'yampi-' || s.yampi_order_id);
    update public.conversion_outbox o
       set reason = 'cancelada', attempts = 0, updated_at = now(), status = case when o.platform = 'google' then 'pendente' else o.status end,
           next_at = case when o.platform = 'google' then now() end
      from public.journey_sales s
     where o.tenant_id = p_tenant and o.event = 'venda' and o.sale_id is null and o.status = 'enviado' and o.reason is null
       and o.occurred_at > now() - interval '28 days'
       and s.tenant_id = p_tenant and s.yampi_order_id is not null and s.sold_at > now() - interval '90 days' and s.forgotten_at is null
       and o.event_key in ('yampi-' || s.yampi_number, 'yampi-' || s.yampi_order_id);

    -- Cancelada depois do envio, ou lançada à mão e apagada (fica sem nenhum id). O Google aceita corrigir o valor, e vai zero, uma vez; a Meta não tem como. Mais de 28 dias
    -- depois, o Google pode tomar a correção por uma conversão nova.
    update public.conversion_outbox o
       set reason = 'cancelada', updated_at = now(),
           status = case when o.platform = 'google' then 'pendente' else o.status end,
           attempts = case when o.platform = 'google' then 0 else o.attempts end,
           next_at = case when o.platform = 'google' then now() end
      from public.journey_sales s
     where o.tenant_id = p_tenant and o.event = 'venda' and o.status = 'enviado' and o.reason is null
       and o.occurred_at > now() - interval '28 days'
       and s.tenant_id = p_tenant and s.id = o.sale_id and s.forgotten_at is null
       and (s.status = 'cancelada' or num_nonnulls(s.order_id, s.bling_order_id, s.yampi_order_id) = 0);
    -- E a que voltou a valer.
    update public.conversion_outbox o
       set reason = null, updated_at = now(),
           value = case when o.sent_at is null or o.value = 0 then coalesce(r.value, s.value) else o.value end,
           status = case when o.status = 'enviado' and (o.platform = 'meta' or o.value > 0) then 'enviado' else 'pendente' end,
           attempts = 0,
           next_at = case when o.status = 'enviado' and (o.platform = 'meta' or o.value > 0) then null else now() end
      from public.journey_sales s left join public.orders r on r.tenant_id = p_tenant and r.id = s.order_id
     where o.tenant_id = p_tenant and o.event = 'venda' and o.reason = 'cancelada' and o.claim is null
       and o.occurred_at > now() - interval '28 days'
       and s.tenant_id = p_tenant and s.id = o.sale_id and s.status = 'paga' and s.forgotten_at is null
       and num_nonnulls(s.order_id, s.bling_order_id, s.yampi_order_id) > 0;
  end if;

  with visitas as materialized (
    select v.id, v.person_id, v.started_at, v.last_at, v.person_at, v.cart_at, v.origin, 'frete' = any (v.did) as frete,
           (v.started_at at time zone c_fuso)::date as dia
      from public.journey_visits v
     where v.tenant_id = p_tenant and v.person_id is not null
       and v.started_at > v_bons - interval '1 day'
       and (p_pessoa is null or v.person_id = p_pessoa)
  ), sinais as (
    -- Pôs na sacola.
    select v.person_id, v.id as visit_id, null::uuid as capture_id, greatest(v.cart_at, v.person_at) as em
      from visitas v where v.cart_at is not null
    union all
    -- Calculou o frete.
    select v.person_id, v.id, null, greatest(v.last_at, v.person_at) from visitas v where v.frete
    union all
    -- Voltou em outro dia. Visita montada depois, a partir de um cadastro, não é volta de ninguém.
    select v.person_id, v.id, null, greatest(v.started_at, v.person_at)
      from visitas v
     where v.origin <> 'retroativo' and exists (
       select 1 from public.journey_visits a
        where a.tenant_id = p_tenant and a.person_id = v.person_id and a.origin <> 'retroativo'
          and a.started_at < v.started_at and (a.started_at at time zone c_fuso)::date < v.dia)
    union all
    -- Terminou o chat sem ser desqualificada, ou terminou o quiz. A pessoa é a dona do telefone.
    select k.person_id, null, c.id, c.created_at
      from public.site_captures c
      join public.journey_keys k on k.tenant_id = p_tenant and k.kind = 'telefone' and k.value = c.phone_key and not k.shared
     where c.tenant_id = p_tenant and c.created_at > v_bons and c.forgotten_at is null
       and (p_pessoa is null or k.person_id = p_pessoa)
       and case c.source
             when 'chat' then exists (select 1 from public.chat_sessions h
                                       where h.tenant_id = p_tenant and h.capture_id = c.id and h.status = 'qualificado')
             when 'pagina' then cardinality(c.tags) > 0 or exists (
               select 1 from public.journey_pages g
                where g.tenant_id = p_tenant and g.funnel = 'quiz'
                  and rtrim('https://' || g.host || g.path, '/') = rtrim(split_part(c.page_url, '?', 1), '/'))
             else false end
  ), bons as (
    select distinct on (s.person_id) s.* from sinais s where s.em > v_bons
     order by s.person_id, s.em, s.visit_id, s.capture_id
  ), candidatos as (
    select 'contato_bom' as event, p.x as platform, 'bom-' || coalesce(b.visit_id, b.capture_id)::text as event_key, b.person_id,
           b.visit_id, null::uuid as sale_id, b.capture_id, b.em as occurred_at, null::numeric as value
      from bons b cross join unnest(p_plataformas) as p(x)
     where not exists (
       select 1 from public.conversion_outbox o
        where o.tenant_id = p_tenant and o.person_id = b.person_id and o.event = 'contato_bom' and o.platform = p.x
          and o.occurred_at > b.em - interval '30 days'
          and (o.status in ('pendente', 'enviado') or o.occurred_at > now() - interval '7 days'))
    union all
    select 'venda', p.x,
           case when s.bling_order_id is not null then 'bling-' || s.bling_order_id
                when s.yampi_order_id is not null then 'yampi-' || coalesce(s.yampi_number, s.yampi_order_id)
                else 'venda-' || s.order_id end,
           s.person_id, null, s.id, null, coalesce(s.paid_at, s.sold_at), coalesce(r.value, s.value)
      from public.journey_sales s
      left join public.orders r on r.tenant_id = p_tenant and r.id = s.order_id
     cross join unnest(p_plataformas) as p(x)
     where p_pessoa is null and s.tenant_id = p_tenant and s.status = 'paga' and s.forgotten_at is null
       and s.sold_at > now() - interval '30 days' and coalesce(s.paid_at, s.sold_at) > p_desde
       and num_nonnulls(s.order_id, s.bling_order_id, s.yampi_order_id) > 0
       and (p.x = 'google' or (coalesce(p_sem_bling, false) and s.yampi_order_id is not null and s.bling_order_id is null))
       and not exists (select 1 from public.conversion_outbox o
                        where o.tenant_id = p_tenant and o.platform = p.x and o.event = 'venda' and o.sale_id = s.id)
       -- O mesmo pedido já saiu com a chave que tinha antes de ganhar ou trocar o par.
       and not exists (select 1 from public.conversion_outbox o
                        where o.tenant_id = p_tenant and o.platform = p.x and o.event = 'venda'
                          and o.event_key in ('bling-' || s.bling_order_id, 'yampi-' || s.yampi_number, 'yampi-' || s.yampi_order_id))
  )
  select coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb) into v_linhas
    from (select x.* from candidatos x order by x.occurred_at, x.event_key, x.platform limit p_limite) c;
  return query select public.conversion_enqueue(p_tenant, v_linhas);
end;
$$;
comment on function public.conversion_collect(uuid, timestamptz, text[], boolean, uuid, int) is
  'Jornada: põe na fila o contato bom e a venda paga que ainda não estão nela, e acerta a venda cancelada depois do envio. Só service_role.';
revoke all on function public.conversion_collect(uuid, timestamptz, text[], boolean, uuid, int) from public, anon, authenticated;
grant execute on function public.conversion_collect(uuid, timestamptz, text[], boolean, uuid, int) to service_role;

-- 5) Pegar um lote. Duas rodadas ao mesmo tempo pegam linhas diferentes. Quem pega tem 10 minutos: morreu no meio, a linha
--    volta com a mesma chave, e é por ela que a Meta e o Google não contam duas vezes.
create or replace function public.conversion_claim(p_tenant uuid, p_plataformas text[], p_limite int, p_ids uuid[])
returns setof public.conversion_outbox
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_claim constant uuid := gen_random_uuid();
begin
  return query
  with vez as materialized (
    select q.id from public.conversion_outbox q
     where q.tenant_id = p_tenant and q.next_at <= now() and q.platform = any (p_plataformas)
       and (p_ids is null or q.id = any (p_ids))
     order by q.next_at, q.id limit least(greatest(p_limite, 0), 200) for update skip locked)
  update public.conversion_outbox o
     set claim = v_claim, next_at = now() + interval '10 minutes', updated_at = now()
    from vez where o.tenant_id = p_tenant and o.id = vez.id
  returning o.*;
end;
$$;
comment on function public.conversion_claim(uuid, text[], int, uuid[]) is
  'Jornada: pega um lote da fila por 10 minutos (for update skip locked). Só service_role.';
revoke all on function public.conversion_claim(uuid, text[], int, uuid[]) from public, anon, authenticated;
grant execute on function public.conversion_claim(uuid, text[], int, uuid[]) to service_role;

-- 6) Gravar o que aconteceu com o lote. Só quem ainda está com a linha grava; a de quem foi esquecida no meio já não existe.
create or replace function public.conversion_save(p_tenant uuid, p_claim uuid, p_linhas jsonb)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  update public.conversion_outbox o
     set status = x.status, reason = x.reason, attempts = x.attempts, next_at = x.next_at, sent_at = coalesce(x.sent_at, o.sent_at),
         value = coalesce(x.value, o.value), dest_ref = coalesce(x.dest_ref, o.dest_ref), last_error = x.last_error,
         request_id = x.request_id, request_index = x.request_index, claim = null, updated_at = now()
    from jsonb_to_recordset(p_linhas) as x(id uuid, status text, reason text, attempts integer, next_at timestamptz,
      sent_at timestamptz, value numeric, dest_ref text, last_error text, request_id text, request_index integer)
   where o.tenant_id = p_tenant and o.claim = p_claim and o.id = x.id;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
comment on function public.conversion_save(uuid, uuid, jsonb) is
  'Jornada: grava o resultado de um lote da fila, se ele ainda é de quem o pegou. Só service_role.';
revoke all on function public.conversion_save(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.conversion_save(uuid, uuid, jsonb) to service_role;

-- 7) A pessoa que virou outra leva as conversões. Corpo do V1 mais a fila.
create or replace function public.journey_merge(p_tenant uuid, p_fica uuid, p_sai uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_fica uuid;
  v_sai  uuid;
  v_prox uuid;
begin
  loop
    begin
      v_prox := p_fica;
      while v_prox is not null loop
        v_fica := v_prox;
        select p.merged_into into v_prox from public.journey_people p where p.tenant_id = p_tenant and p.id = v_fica;
        if not found then raise exception 'pessoa_nao_encontrada'; end if;
      end loop;
      v_prox := p_sai;
      while v_prox is not null loop
        v_sai := v_prox;
        select p.merged_into into v_prox from public.journey_people p where p.tenant_id = p_tenant and p.id = v_sai;
        if not found then raise exception 'pessoa_nao_encontrada'; end if;
      end loop;
      if v_fica is null or v_sai is null then raise exception 'pessoa_nao_encontrada'; end if;
      if v_fica = v_sai then return v_fica; end if;

      perform 1 from public.journey_people p
        where p.tenant_id = p_tenant and p.id in (v_fica, v_sai) order by p.id for no key update;
      if (select count(*) from public.journey_people p
           where p.tenant_id = p_tenant and p.id in (v_fica, v_sai) and p.merged_into is null) <> 2 then
        raise exception 'mudou' using errcode = 'JV002';
      end if;
      exit;
    exception when sqlstate 'JV002' then
      null;
    end;
  end loop;

  -- Visitantes antes das visitas: quem está gravando uma visita segura o visitante, então a visita nova dele já aparece
  -- no update seguinte.
  perform 1 from public.journey_visitors g
    where g.tenant_id = p_tenant and g.person_id = v_sai order by g.id for update;
  update public.journey_visitors g set person_id = v_fica where g.tenant_id = p_tenant and g.person_id = v_sai;
  perform 1 from public.journey_visits v
    where v.tenant_id = p_tenant and v.person_id = v_sai order by v.id for update;
  update public.journey_visits v set person_id = v_fica where v.tenant_id = p_tenant and v.person_id = v_sai;
  update public.journey_keys k set person_id = v_fica where k.tenant_id = p_tenant and k.person_id = v_sai;
  -- As vendas das duas: quem ficou ganhou visitas e compras, então o crédito e a primeira compra são refeitos.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('journey_sales:' || p_tenant::text, 0));
  update public.journey_sales s set person_id = v_fica, credited_at = null, updated_at = clock_timestamp()
   where s.tenant_id = p_tenant and s.person_id in (v_fica, v_sai);
  update public.conversion_outbox o set person_id = v_fica, updated_at = now()
   where o.tenant_id = p_tenant and o.person_id = v_sai;

  update public.journey_people p
     set first_seen_at = least(p.first_seen_at, s.first_seen_at), lead_id = coalesce(p.lead_id, s.lead_id)
    from public.journey_people s
   where p.tenant_id = p_tenant and p.id = v_fica and s.tenant_id = p_tenant and s.id = v_sai;
  update public.journey_people p set merged_into = v_fica, lead_id = null where p.tenant_id = p_tenant and p.id = v_sai;
  return v_fica;
end;
$$;
comment on function public.journey_merge(uuid, uuid, uuid) is
  'Jornada: a pessoa p_sai passa a ser a p_fica (chaves, visitantes, visitas, vendas, conversões) e aponta para ela. Só service_role.';
revoke all on function public.journey_merge(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.journey_merge(uuid, uuid, uuid) to service_role;

-- 8) Esquecer. Corpo do V2d mais a fila.
create or replace function public.journey_forget(p_tenant uuid, p_pessoa uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_raiz   uuid;
  v_prox   uuid;
  v_todas  uuid[];
  v_dela   uuid[];
  v_vistas uuid[];
  v_alheios uuid[] := '{}';
  v_soltas uuid[];
  v_alheio record;
  v_novo   uuid;
  v_fones  text[];
  v_fbps   text[];
  v_cads   uuid[];
begin
  loop
    begin
      v_prox := p_pessoa;
      while v_prox is not null loop
        v_raiz := v_prox;
        select p.merged_into into v_prox from public.journey_people p where p.tenant_id = p_tenant and p.id = v_raiz;
        if not found then return false; end if;
      end loop;
      if v_raiz is null then return false; end if;

      v_todas := array(
        with recursive t as (
          select v_raiz as id
          union
          select p.id from public.journey_people p join t on p.merged_into = t.id where p.tenant_id = p_tenant)
        select t.id from t order by 1);
      perform 1 from public.journey_people p
        where p.tenant_id = p_tenant and p.id = any (v_todas) order by p.id for no key update;
      -- Alguém entrou na corrente, ou a raiz deixou de ser raiz, enquanto a trava era esperada: solta e recomeça.
      if not exists (select 1 from public.journey_people p
                      where p.tenant_id = p_tenant and p.id = v_raiz and p.merged_into is null)
         or exists (select 1 from public.journey_people p
                     where p.tenant_id = p_tenant and p.merged_into = any (v_todas) and p.id <> all (v_todas)) then
        raise exception 'mudou' using errcode = 'JV002';
      end if;
      exit;
    exception when sqlstate 'JV002' then
      null;
    end;
  end loop;

  perform 1 from public.journey_visitors g
    where g.tenant_id = p_tenant and g.person_id = any (v_todas) order by g.id for update;
  v_dela := array(select g.id from public.journey_visitors g where g.tenant_id = p_tenant and g.person_id = any (v_todas));
  -- Hexadecimal cabe no alfabeto da chave (0-9, a-f).
  update public.journey_visitors g
     set visitor_key = left(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 26),
         person_id = null, person_via = null, person_at = null
   where g.tenant_id = p_tenant and g.person_id = any (v_todas);
  -- Os telefones e os navegadores dela, lidos antes de saírem das visitas e das chaves.
  v_fones := array(select k.value from public.journey_keys k
                    where k.tenant_id = p_tenant and k.person_id = any (v_todas) and k.kind = 'telefone' and not k.shared);
  v_fbps := array(
    select v.fbp from public.journey_visits v where v.tenant_id = p_tenant and v.person_id = any (v_todas) and v.fbp is not null
    union
    select c.fbp from public.site_captures c where c.tenant_id = p_tenant and c.phone_key = any (v_fones) and c.fbp is not null);
  perform 1 from public.journey_visits v
    where v.tenant_id = p_tenant and (v.person_id = any (v_todas) or (v.person_id is null and v.fbp = any (v_fbps)))
    order by v.id for update;
  v_vistas := array(select v.id from public.journey_visits v where v.tenant_id = p_tenant and v.person_id = any (v_todas));
  -- Visita dela num navegador que hoje é de outra pessoa (as duas no mesmo celular): sai de lá para um visitante sem
  -- dona. Ficando, a próxima prova da outra pessoa levaria a visita junto, porque ela agora está sem pessoa.
  for v_alheio in
    select g.id, g.device, g.consent, g.consent_at, g.consent_version, min(v.started_at) as de, max(v.last_at) as ate
      from public.journey_visits v
      join public.journey_visitors g on g.tenant_id = p_tenant and g.id = v.visitor_id
     where v.tenant_id = p_tenant and v.person_id = any (v_todas) and g.id <> all (v_dela)
     group by g.id
  loop
    insert into public.journey_visitors
      (tenant_id, visitor_key, device, consent, consent_at, consent_version, first_seen_at, last_seen_at)
    values (p_tenant, left(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 26), v_alheio.device,
            v_alheio.consent, v_alheio.consent_at, v_alheio.consent_version, v_alheio.de, v_alheio.ate)
    returning id into v_novo;
    v_alheios := v_alheios || v_alheio.id;
    update public.journey_visits v set visitor_id = v_novo
     where v.tenant_id = p_tenant and v.visitor_id = v_alheio.id and v.person_id = any (v_todas);
  end loop;
  update public.journey_visits v
     set person_id = null, person_via = null, person_at = null,
         fbclid = null, gclid = null, gbraid = null, wbraid = null, ttclid = null, fbc = null, fbp = null,
         city = null, region = null
   where v.tenant_id = p_tenant and (v.person_id = any (v_todas) or (v.person_id is null and v.fbp = any (v_fbps)));
  -- As vendas dela, e as sem pessoa que só o telefone ou o navegador dela explicam. O valor e a origem ficam; a visita
  -- sai do crédito, senão o pedido (que tem o telefone em orders) levaria de volta ao que ela viu.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('journey_sales:' || p_tenant::text, 0));
  with dela as (
    update public.journey_sales s
       set person_id = null, phone_key = null, visitor_id = null, visitor_via = null,
           forgotten_at = now(), updated_at = clock_timestamp()
     where s.tenant_id = p_tenant
       and (s.person_id = any (v_todas)
            or (s.person_id is null
                and (s.visitor_id = any (v_dela)
                     or s.phone_key in (select k.value from public.journey_keys k
                                         where k.tenant_id = p_tenant and k.person_id = any (v_todas)
                                           and k.kind = 'telefone' and not k.shared))))
    returning s.id)
  update public.journey_sale_credits c set visit_id = null
    from dela where c.tenant_id = p_tenant and c.sale_id = dela.id and c.visit_id is not null;
  -- Venda que não é dela, mas guardava o navegador ou uma visita dela (casal, código colado no pedido errado): solta, e
  -- o crédito é refeito. A que está num navegador onde ela também entrou só troca de updated_at, para um crédito
  -- calculado antes disto não ser gravado depois.
  v_soltas := array(
    select s.id from public.journey_sales s
     where s.tenant_id = p_tenant and s.forgotten_at is null
       and (s.visitor_id = any (v_dela) or s.visitor_id = any (v_alheios)
            or exists (select 1 from public.journey_sale_credits c
                        where c.tenant_id = p_tenant and c.sale_id = s.id and c.visit_id = any (v_vistas))));
  -- Visita que já venceu, no navegador dela: não dá para saber de quem era.
  delete from public.journey_sale_credits c using public.journey_sales s
   where s.tenant_id = p_tenant and s.id = any (v_soltas) and c.tenant_id = p_tenant and c.sale_id = s.id
     and (c.visit_id = any (v_vistas) or (c.via = 'visita' and c.visit_id is null and s.visitor_id = any (v_dela)));
  update public.journey_sales s
     set visitor_via = case when s.visitor_id = any (v_dela) then null else s.visitor_via end,
         visitor_id = case when s.visitor_id = any (v_dela) then null else s.visitor_id end,
         credited_at = null, updated_at = clock_timestamp()
   where s.tenant_id = p_tenant and s.id = any (v_soltas);
  -- O telefone não entra na conta do crédito.
  update public.journey_sales s set phone_key = null, updated_at = clock_timestamp()
   where s.tenant_id = p_tenant and s.phone_key in (
     select k.value from public.journey_keys k
      where k.tenant_id = p_tenant and k.person_id = any (v_todas) and k.kind = 'telefone' and not k.shared);
  -- Os cadastros e as conversas dela ficam, marcados: sem isto, reprocessar montaria de novo a visita e a pessoa com o
  -- telefone que está neles. A marca é só a hora. A conversa sem cadastro não tem telefone: vale a do navegador dela.
  perform 1 from public.site_captures c
    where c.tenant_id = p_tenant and c.phone_key = any (v_fones) order by c.id for no key update;
  with dela as (
    update public.site_captures c set forgotten_at = now()
     where c.tenant_id = p_tenant and c.phone_key = any (v_fones)
    returning c.id)
  select coalesce(array_agg(d.id), '{}') into v_cads from dela d;
  perform 1 from public.chat_sessions h
    where h.tenant_id = p_tenant and (h.capture_id = any (v_cads) or (h.capture_id is null and h.fbp = any (v_fbps)))
    order by h.id for no key update;
  update public.chat_sessions h set forgotten_at = now()
   where h.tenant_id = p_tenant and (h.capture_id = any (v_cads) or (h.capture_id is null and h.fbp = any (v_fbps)));
  update public.lp_captures l set forgotten_at = now()
    from public.lp_contacts t
   where l.tenant_id = p_tenant and t.tenant_id = p_tenant and t.id = l.contact_id
     and public.phone_key(t.whatsapp) = any (v_fones);
  -- A fila de conversões: o que não saiu some. O que saiu fica sem nada que leve a ela, e só a venda, também esquecida,
  -- continua ligada: é o que impede o mesmo pedido de sair de novo.
  perform 1 from public.conversion_outbox o
    where o.tenant_id = p_tenant
      and (o.person_id = any (v_todas) or o.visit_id = any (v_vistas) or o.capture_id = any (v_cads)
           or o.sale_id in (select s.id from public.journey_sales s where s.tenant_id = p_tenant and s.forgotten_at is not null))
    order by o.id for update;
  delete from public.conversion_outbox o
   where o.tenant_id = p_tenant and o.sent_at is null
     and (o.person_id = any (v_todas) or o.visit_id = any (v_vistas) or o.capture_id = any (v_cads)
          or o.sale_id in (select s.id from public.journey_sales s where s.tenant_id = p_tenant and s.forgotten_at is not null));
  update public.conversion_outbox o
     set event_key = case when o.event in ('contato', 'contato_bom') then 'esquecida-' || gen_random_uuid() else o.event_key end,
         person_id = null, visit_id = null, capture_id = null, status = 'enviado', next_at = null, claim = null, updated_at = now()
   where o.tenant_id = p_tenant
     and (o.person_id = any (v_todas) or o.visit_id = any (v_vistas) or o.capture_id = any (v_cads)
          or o.sale_id in (select s.id from public.journey_sales s where s.tenant_id = p_tenant and s.forgotten_at is not null));
  delete from public.journey_keys k where k.tenant_id = p_tenant and k.person_id = any (v_todas);
  delete from public.journey_people p where p.tenant_id = p_tenant and p.id = any (v_todas);
  return true;
end;
$$;
comment on function public.journey_forget(uuid, uuid) is
  'Jornada: apaga a pessoa e as chaves dela e solta as visitas e as vendas (o valor e a origem ficam), marca os cadastros e as conversas dela (forgotten_at) e tira da fila as conversões que não saíram. Falso quando ela não existe nesta loja. Só service_role.';
revoke all on function public.journey_forget(uuid, uuid) from public, anon, authenticated;
grant execute on function public.journey_forget(uuid, uuid) to service_role;

-- 9) A faxina. Corpo do V2d mais a fila, no prazo da visita.
create or replace function public.journey_clean(p_dias_evento int, p_dias_visita int, p_limite int)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_loja       uuid;
  v_n          integer;
  v_eventos    integer := 0;
  v_visitas    integer := 0;
  v_visitantes integer := 0;
  v_vendas     integer := 0;
  v_paginas    integer := 0;
  v_termos     integer := 0;
  v_cliques    integer := 0;
  v_conversoes integer := 0;
  v_ate_pagina timestamptz;
  v_ate_evento timestamptz;
  v_ate_visita timestamptz;
  v_ate_dia    date;
begin
  if coalesce(p_dias_evento, 0) < 1 or coalesce(p_dias_visita, 0) < 1 or coalesce(p_limite, 0) < 1 then
    raise exception 'prazo_invalido';
  end if;
  -- Uma faxina por vez: duas se travariam (uma apaga o evento, a outra apaga a visita, que leva o evento junto).
  if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended('journey_clean', 0)) then
    return jsonb_build_object('eventos', 0, 'visitas', 0, 'visitantes', 0, 'vendas', 0, 'paginas', 0,
                              'termos', 0, 'cliques', 0, 'conversoes', 0);
  end if;
  v_ate_evento := now() - make_interval(days => p_dias_evento);
  v_ate_visita := now() - make_interval(days => p_dias_visita);
  v_ate_dia := (v_ate_visita at time zone 'America/Sao_Paulo')::date;

  -- Loja por loja para usar os índices, que começam por tenant_id.
  for v_loja in select o.id from public.organizations o order by o.id loop
    -- Apagar visitante solta a ligação na venda dele: sem esta trava, a faxina e uma junção se esperariam em círculo.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('journey_sales:' || v_loja::text, 0));

    delete from public.journey_events e where e.id in (
      select j.id from public.journey_events j
       where j.tenant_id = v_loja and j.at < v_ate_evento
       order by j.at limit p_limite - v_eventos for update skip locked);
    get diagnostics v_n = row_count;
    v_eventos := v_eventos + v_n;

    delete from public.journey_visits v where v.id in (
      select w.id from public.journey_visits w
       where w.tenant_id = v_loja and w.started_at < v_ate_visita and w.last_at < v_ate_visita
       order by w.started_at limit p_limite - v_visitas for update skip locked);
    get diagnostics v_n = row_count;
    v_visitas := v_visitas + v_n;

    delete from public.journey_visitors g where g.id in (
      select h.id from public.journey_visitors h
       where h.tenant_id = v_loja and h.last_seen_at < v_ate_visita and h.consent <> 'so_medir'
         and not exists (select 1 from public.journey_visits v where v.tenant_id = v_loja and v.visitor_id = h.id)
       order by h.id limit p_limite - v_visitantes for update skip locked);
    get diagnostics v_n = row_count;
    v_visitantes := v_visitantes + v_n;

    -- Venda que perdeu os três ids (a lançada à mão que a loja apagou) não conta em lugar nenhum. Espera o crédito das
    -- outras compras da pessoa ser refeito, que é quando a segunda vira a primeira.
    with soltas as materialized (
      select t.id from public.journey_sales t
       where t.tenant_id = v_loja and t.order_id is null and t.bling_order_id is null and t.yampi_order_id is null
         and (t.person_id is null or t.credited_at is not null or t.updated_at < now() - interval '7 days')
       order by t.id limit p_limite - v_vendas for update skip locked)
    delete from public.journey_sales s using soltas where s.id = soltas.id;
    get diagnostics v_n = row_count;
    v_vendas := v_vendas + v_n;

    -- Página que a etiqueta achou sozinha, em que a loja nunca mexeu e que ninguém visita. Espera a vida da visita, para
    -- a visita guardada não sair do funil dela; perto do teto de 500 páginas, só a do evento, para liberar o lugar que
    -- endereço inventado ocupa.
    v_ate_pagina := case when (select count(*) from public.journey_pages g where g.tenant_id = v_loja) > 400
                         then v_ate_evento else v_ate_visita end;
    -- "materialized": lida de novo a cada linha, a subconsulta com limite apagaria além dele.
    with paradas as materialized (
      select h.host, h.path from public.journey_pages h
       where h.tenant_id = v_loja and h.source = 'auto' and not h.ignored and h.form in ('nenhum', 'achado')
         and h.last_seen_at < v_ate_pagina
       order by h.host, h.path limit p_limite - v_paginas for update skip locked)
    delete from public.journey_pages g using paradas
     where g.tenant_id = v_loja and g.host = paradas.host and g.path = paradas.path;
    get diagnostics v_n = row_count;
    v_paginas := v_paginas + v_n;

    -- O que a pessoa digitou no Google pode ter nome de gente, e o clique aponta a visita: vivem o mesmo que ela.
    with vencidos as materialized (
      select d.day, d.campaign_id, d.adset_id, d.term from public.search_terms_daily d
       where d.tenant_id = v_loja and d.day < v_ate_dia
       order by d.day limit p_limite - v_termos for update skip locked)
    delete from public.search_terms_daily t using vencidos x
     where t.tenant_id = v_loja and (t.day, t.campaign_id, t.adset_id, t.term) = (x.day, x.campaign_id, x.adset_id, x.term);
    get diagnostics v_n = row_count;
    v_termos := v_termos + v_n;

    with vencidos as materialized (
      select d.gclid from public.google_click_keywords d
       where d.tenant_id = v_loja and d.day < v_ate_dia
       order by d.day limit p_limite - v_cliques for update skip locked)
    delete from public.google_click_keywords k using vencidos where k.tenant_id = v_loja and k.gclid = vencidos.gclid;
    get diagnostics v_n = row_count;
    v_cliques := v_cliques + v_n;

    with vencidas as materialized (
      select q.id from public.conversion_outbox q
       where q.tenant_id = v_loja and q.occurred_at < v_ate_visita
       order by q.occurred_at limit p_limite - v_conversoes for update skip locked)
    delete from public.conversion_outbox o using vencidas where o.tenant_id = v_loja and o.id = vencidas.id;
    get diagnostics v_n = row_count;
    v_conversoes := v_conversoes + v_n;
  end loop;

  return jsonb_build_object('eventos', v_eventos, 'visitas', v_visitas, 'visitantes', v_visitantes,
                            'vendas', v_vendas, 'paginas', v_paginas, 'termos', v_termos, 'cliques', v_cliques,
                            'conversoes', v_conversoes);
end;
$$;
comment on function public.journey_clean(int, int, int) is
  'Jornada: apaga evento e visita vencidos e o visitante que ficou sem visita, menos o de quem respondeu "só medir"; a venda sem nenhum id e a página achada que ninguém visita; o termo e o clique do Google e a conversão tão velhos quanto a visita. Só service_role (cron).';
revoke all on function public.journey_clean(int, int, int) from public, anon, authenticated;
grant execute on function public.journey_clean(int, int, int) to service_role;
