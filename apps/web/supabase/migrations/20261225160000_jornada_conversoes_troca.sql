-- 2026-12-25: Jornada, C2b: os emissores de antes passam a vez para a fila (ficha C2b de
-- docs/superpowers/plans/2026-12-23-jornada-entregas-3-e-4.md). Nenhuma loja troca aqui: a chave é journey_sites.conversions.
--
-- 1. conversion_collect: corpo do C2a mais (a) a linha posta pelo emissor do Bling acha a venda dela, (b) o que o emissor antigo já
--    mandou entra como enviado, (c) a venda da Yampi que tem par no Bling também é colhida para a Meta, e (d) as buscas por
--    chave deixam de comparar todas as linhas com todas as vendas. Com p_plataformas vazio nada novo entra: só o acerto do que já está lá.
-- 2. conversion_mirror: o que a fila fez aparece onde a loja já olha (cartão do Bling, conversas do chat).
--
-- Idempotente. O drift não vê corpo de função nem ACL: conferir com infra/tests/jornada-conversoes-check.sql.

comment on column public.journey_sites.conversions is
  'Jornada: envio de conversões. { yampi_ja_avisa: { meta, google }, meta_campaign_id, google: { account_id, contato_bom, venda } | null }. Nulo = desligado. Sem segredo: o código de acesso do pixel fica na campanha.';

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
       and o.event_key like 'yampi-%' and (s.yampi_number = substr(o.event_key, 7) or s.yampi_order_id = substr(o.event_key, 7))
       and o.sale_id is distinct from s.id
       and not exists (select 1 from public.conversion_outbox x
                        where x.tenant_id = p_tenant and x.platform = o.platform and x.event = o.event and x.sale_id = s.id);

    -- O emissor do Bling põe o pedido na fila antes de a venda dele existir na Jornada: liga quando ela existe. Se a venda já tem
    -- a conversão dela (saiu pela Yampi), a do Bling não vai sair, e sobra.
    update public.conversion_outbox o set sale_id = s.id, person_id = coalesce(s.person_id, o.person_id), updated_at = now()
      from public.journey_sales s
     where o.tenant_id = p_tenant and o.event in ('pedido', 'venda') and o.sale_id is null and o.occurred_at > now() - interval '60 days'
       and s.tenant_id = p_tenant
       and s.bling_order_id = case when o.event_key ~ '^bling-(ic-)?[0-9]{1,18}$' then substring(o.event_key from '[0-9]+$')::bigint end
       and not exists (select 1 from public.conversion_outbox x
                        where x.tenant_id = p_tenant and x.platform = o.platform and x.event = o.event and x.sale_id = s.id);
    delete from public.conversion_outbox o using public.journey_sales s
     where o.tenant_id = p_tenant and o.event in ('pedido', 'venda') and o.sale_id is null and o.sent_at is null and o.claim is null
       and s.tenant_id = p_tenant
       and s.bling_order_id = case when o.event_key ~ '^bling-(ic-)?[0-9]{1,18}$' then substring(o.event_key from '[0-9]+$')::bigint end;

    -- O que o emissor antigo mandou entra como enviado, para a fila nunca mandar de novo.
    if 'meta' = any (p_plataformas) then
      with enviados as (
        select 'venda' as event, 'bling-' || b.bling_order_id as event_key, b.purchase_sent_at as sent_at, coalesce(b.sale_at, s.sold_at) as em, b.total, s.id, s.person_id
          from public.bling_orders b join public.journey_sales s on s.tenant_id = p_tenant and s.bling_order_id = b.bling_order_id
         where b.tenant_id = p_tenant and b.purchase_status = 'enviado' and b.purchase_sent_at > now() - interval '30 days'
        union all
        select 'pedido', 'bling-ic-' || b.bling_order_id, b.ic_sent_at, s.sold_at, b.total, s.id, s.person_id
          from public.bling_orders b join public.journey_sales s on s.tenant_id = p_tenant and s.bling_order_id = b.bling_order_id
         where b.tenant_id = p_tenant and b.ic_status = 'enviado' and b.ic_sent_at > now() - interval '30 days'
      ), ja as materialized (
        -- Uma busca pelo índice por linha, de propósito: como junção, com a fila recém-enchida e sem estatística, o banco compara
        -- todas com todas.
        select e.*,
               (select x.id from public.conversion_outbox x where x.tenant_id = p_tenant and x.platform = 'meta' and x.event = e.event and x.event_key = e.event_key) as por_chave,
               (select x.id from public.conversion_outbox x where x.tenant_id = p_tenant and x.platform = 'meta' and x.event = e.event and x.sale_id = e.id) as por_venda
          from enviados e
      ), abertas as materialized (
        select x.id from public.conversion_outbox x where x.tenant_id = p_tenant and x.platform = 'meta' and x.event in ('pedido', 'venda') and x.sent_at is null
      ), fechadas as (
        update public.conversion_outbox o set status = 'enviado', reason = null, sent_at = f.sent_at, next_at = null, claim = null, updated_at = now()
          from (select a.id, max(ja.sent_at) as sent_at from abertas a join (select ja.por_chave as id, ja.sent_at from ja union all select ja.por_venda, ja.sent_at from ja) ja on ja.id = a.id group by a.id) f
         where o.tenant_id = p_tenant and o.id = f.id and o.sent_at is null
      )
      insert into public.conversion_outbox (tenant_id, event, platform, event_key, person_id, sale_id, occurred_at, value, status, next_at, sent_at)
      select p_tenant, ja.event, 'meta', ja.event_key, ja.person_id, ja.id, least(ja.em, now()), greatest(round(ja.total, 2), 0), 'enviado', null, ja.sent_at
        from ja where ja.por_chave is null and ja.por_venda is null
      on conflict do nothing;
    end if;

    -- Absorvida por uma venda que já tem a conversão dela: são o mesmo pedido, e ele conta uma vez. A que não saiu, sai da
    -- fila; a que saiu volta ao Google para o valor ir a zero.
    delete from public.conversion_outbox o using public.journey_sales s
     where o.tenant_id = p_tenant and o.event in ('pedido', 'venda') and o.sale_id is null and o.sent_at is null and o.claim is null
       and s.tenant_id = p_tenant and s.yampi_order_id is not null and s.sold_at > now() - interval '90 days'
       and o.event_key like 'yampi-%' and (s.yampi_number = substr(o.event_key, 7) or s.yampi_order_id = substr(o.event_key, 7));
    update public.conversion_outbox o
       set reason = 'cancelada', attempts = 0, updated_at = now(), status = case when o.platform = 'google' then 'pendente' else o.status end,
           next_at = case when o.platform = 'google' then now() end
      from public.journey_sales s
     where o.tenant_id = p_tenant and o.event = 'venda' and o.sale_id is null and o.status = 'enviado' and o.reason is null
       and o.occurred_at > now() - interval '28 days'
       and s.tenant_id = p_tenant and s.yampi_order_id is not null and s.sold_at > now() - interval '90 days' and s.forgotten_at is null
       and o.event_key like 'yampi-%' and (s.yampi_number = substr(o.event_key, 7) or s.yampi_order_id = substr(o.event_key, 7));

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
    -- O pedido em aberto cancelado antes de sair, que voltou.
    update public.conversion_outbox o set status = 'pendente', reason = null, attempts = 0, next_at = now(), updated_at = now()
      from public.journey_sales s
     where o.tenant_id = p_tenant and o.event = 'pedido' and o.reason = 'cancelada' and o.sent_at is null and o.claim is null
       and o.occurred_at > now() - interval '7 days'
       and s.tenant_id = p_tenant and s.id = o.sale_id and s.status <> 'cancelada' and s.forgotten_at is null;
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
       -- À Meta, daqui só a da Yampi: a que é só do Bling quem põe na fila é o emissor dele. Com Bling, espera o pedido chegar lá,
       -- para não virar duas; e o envio desligado no cartão do Bling vale para a que tem par.
       and (p.x = 'google' or (s.yampi_order_id is not null and case when s.bling_order_id is null then coalesce(p_sem_bling, false)
             else not exists (select 1 from public.bling_connections k where k.tenant_id = p_tenant and k.status <> 'desconectada' and not k.meta_enabled)
              and (select b.purchase_status from public.bling_orders b where b.tenant_id = p_tenant and b.bling_order_id = s.bling_order_id) is distinct from 'enviado' end))
       and (select o.id from public.conversion_outbox o
             where o.tenant_id = p_tenant and o.platform = p.x and o.event = 'venda' and o.sale_id = s.id) is null
       -- O mesmo pedido já saiu com a chave que tinha antes de ganhar ou trocar o par.
       and (select min(o.event_key) from public.conversion_outbox o
             where o.tenant_id = p_tenant and o.platform = p.x and o.event = 'venda'
               and o.event_key in ('bling-' || s.bling_order_id, 'yampi-' || s.yampi_number, 'yampi-' || s.yampi_order_id)) is null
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

-- updated_at de bling_orders fica como está: ele é a prova de que o pedido não mudou, e mudar aqui faria a Jornada relê-lo.
create or replace function public.conversion_mirror(p_tenant uuid)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_n integer;
  v_m integer;
begin
  if p_tenant is null then raise exception 'pedido_invalido'; end if;
  with fila as (
    select o.event, o.sent_at, o.last_error,
           case when o.event_key ~ '^bling-(ic-)?[0-9]{1,18}$' then substring(o.event_key from '[0-9]+$')::bigint else s.bling_order_id end as pedido,
           case when o.status = 'enviado' then 'enviado'
                when o.status = 'falhou' or (o.status = 'pendente' and o.last_error is not null) then 'erro'
                when o.reason = 'velho' then 'fora_da_janela'
                when o.reason = 'sem_conta' then 'sem_pixel'
                when o.reason in ('sem_dado', 'sem_permissao', 'descadastro') then 'sem_dados'
                when o.status = 'pulado' then 'desligado' end as situacao
      from public.conversion_outbox o
      left join public.journey_sales s on s.tenant_id = p_tenant and s.id = o.sale_id
     where o.tenant_id = p_tenant and o.platform = 'meta' and o.event in ('pedido', 'venda') and o.occurred_at > now() - interval '30 days'
  ), por_pedido as (
    select f.pedido, max(f.situacao) filter (where f.event = 'pedido') as ic, max(f.sent_at) filter (where f.event = 'pedido') as ic_em,
           max(f.situacao) filter (where f.event = 'venda') as compra, max(f.sent_at) filter (where f.event = 'venda') as compra_em,
           max(f.last_error) filter (where f.situacao = 'erro') as erro
      from fila f where f.pedido is not null and f.situacao is not null group by f.pedido
  ), novo as (
    -- O que já saiu continua "enviado": nada daqui o desfaz.
    select p.pedido, coalesce(p.erro, b.meta_error) as erro,
           case when b.ic_status = 'enviado' then b.ic_status else coalesce(p.ic, b.ic_status) end as ic,
           case when p.ic = 'enviado' then coalesce(b.ic_sent_at, p.ic_em) else b.ic_sent_at end as ic_em,
           case when b.purchase_status = 'enviado' then b.purchase_status else coalesce(p.compra, b.purchase_status) end as compra,
           case when p.compra = 'enviado' then coalesce(b.purchase_sent_at, p.compra_em) else b.purchase_sent_at end as compra_em
      from por_pedido p join public.bling_orders b on b.tenant_id = p_tenant and b.bling_order_id = p.pedido
  ), final as (
    select n.pedido, n.ic, n.ic_em, n.compra, n.compra_em, case when 'erro' in (n.ic, n.compra) then n.erro end as erro from novo n
  )
  update public.bling_orders b
     set ic_status = n.ic, ic_sent_at = n.ic_em, purchase_status = n.compra, purchase_sent_at = n.compra_em,
         meta_error = n.erro
    from final n
   where b.tenant_id = p_tenant and b.bling_order_id = n.pedido
     and (b.ic_status, b.ic_sent_at, b.purchase_status, b.purchase_sent_at, b.meta_error) is distinct from (n.ic, n.ic_em, n.compra, n.compra_em, n.erro);
  get diagnostics v_n = row_count;

  update public.chat_sessions h
     set lead_capi_at = coalesce(h.lead_capi_at, x.meta), gads_sent_at = coalesce(h.gads_sent_at, x.google), updated_at = now()
    from (select c.chat_session_id as id, max(o.sent_at) filter (where o.platform = 'meta') as meta, max(o.sent_at) filter (where o.platform = 'google') as google
            from public.conversion_outbox o
            join public.site_captures c on c.tenant_id = p_tenant and c.id = o.capture_id and c.chat_session_id is not null
           where o.tenant_id = p_tenant and o.event = 'contato' and o.status = 'enviado' and o.occurred_at > now() - interval '30 days'
           group by c.chat_session_id) x
   where h.tenant_id = p_tenant and h.id = x.id and h.status = 'qualificado'
     and ((h.lead_capi_at is null and x.meta is not null) or (h.gads_sent_at is null and x.google is not null));
  get diagnostics v_m = row_count;
  return v_n + v_m;
end;
$$;
comment on function public.conversion_mirror(uuid) is
  'Jornada: escreve no pedido do Bling e na conversa do chat o que a fila de conversões fez. Só service_role.';
revoke all on function public.conversion_mirror(uuid) from public, anon, authenticated;
grant execute on function public.conversion_mirror(uuid) to service_role;
