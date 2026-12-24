-- 2026-12-25: Jornada, C2c: a mesma compra conta uma vez. Só o corpo de conversion_collect, a partir do de 20261225180000: quando o par da
-- Yampi com o Bling aparece depois de a conversão da Yampi sair, a do Bling que ainda não saiu é apagada, em vez de a que saiu ir a zero.
--
-- E a colheita não depende mais do plano que o banco escolhe: a venda da Yampi é achada pela chave, por igualdade, e não por "número ou id", e
-- "já tem a conversão dela" é uma lista em memória. Com 5 mil pares novos ela levava de 7 a 38 s; o resultado é o mesmo.
-- A conversa do WhatsApp (surface 'whatsapp', do W2) não é volta ao site: já fica de fora do contato bom, para a ordem dos dois PRs não importar.
--
-- Idempotente. Conferir com infra/tests/jornada-conversoes-check.sql (blocos 3, 8 e 9).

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
  v_laco   constant text := current_setting('enable_nestloop');
begin
  if p_tenant is null or p_desde is null or p_plataformas is null or coalesce(p_limite, 0) not between 1 and 500 then
    raise exception 'pedido_invalido';
  end if;

  if p_pessoa is null then
    -- Só neste bloco, que olha a loja inteira: sem estatística o banco escolhe o laço, que compara todas com todas. Todas as junções são por
    -- igualdade. A colheita de uma pessoa, lá embaixo, continua com ele.
    perform pg_catalog.set_config('enable_nestloop', 'off', true);
    -- A linha da venda pode ter sido absorvida pela do par (Yampi que achou o Bling), ou trocado de par: quem diz de que pedido
    -- a conversão é, é a chave dela, e a conversão segue o pedido.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('conversion_outbox:' || p_tenant::text, 0));
    -- O par apareceu depois de a conversão da Yampi sair: ela fica, e a do Bling que ainda não saiu, sai da fila. Zerar a que saiu e mandar a
    -- outra contaria duas. Quando NÃO se apaga:
    --  * o par é só por telefone e valor, e o número da loja ainda não foi lido: ele pode se desfazer, e a do Bling é outra compra. Espera
    --    até 6 h na fila, o mesmo teto de quem não tem par;
    --  * no Google, a do Bling pode ter chegado (sem resposta, ou na mão de uma rodada): continua, e a da Yampi vai a zero mais abaixo;
    --  * no Google, ele ainda não disse se contou a da Yampi (request_id).
    -- Listas em memória, e não junção (o "is true" impede o banco de virar uma): sem estatística ele compara todas com todas.
    with saiu as materialized (
      select y.platform, y.event_key from public.conversion_outbox y
       where y.tenant_id = p_tenant and y.event = 'venda' and y.event_key like 'yampi-%' and y.status = 'enviado' and y.sent_at is not null
         and y.occurred_at > now() - interval '60 days'
         and case when y.platform = 'meta' then coalesce(y.reason, 'cancelada') = 'cancelada' else y.reason is null and y.request_id is null end
    ), pares as materialized (
      select x.platform, 'bling-' || v.bling_order_id as event_key,
             (not v.detail_pending or v.store_number = v.yampi_number or v.status = 'cancelada' or v.sold_at < now() - interval '2 days') as firme
        from public.journey_sales v cross join (values ('meta'), ('google')) x(platform)
       where v.tenant_id = p_tenant and v.yampi_order_id is not null and v.bling_order_id is not null and v.sold_at > now() - interval '90 days'
         and ((x.platform, 'yampi-' || v.yampi_number) in (select a.platform, a.event_key from saiu a)
           or (x.platform, 'yampi-' || v.yampi_order_id) in (select a.platform, a.event_key from saiu a))
    )
    delete from public.conversion_outbox o
     where o.tenant_id = p_tenant and o.event = 'venda' and o.sent_at is null and o.event_key like 'bling-%'
       and case when o.platform = 'google' then o.claim is null and (o.status <> 'pendente' or o.dest_ref is null)
                -- A posse vencida é de uma rodada que morreu.
                else o.claim is null or o.next_at <= now() end
       and ((o.platform, o.event_key) in (select p.platform, p.event_key from pares p where p.firme)
         or (o.created_at < now() - interval '6 hours' and (o.platform, o.event_key) in (select p.platform, p.event_key from pares p))) is true;
    with vendas as materialized (
      select 'yampi-' || v.yampi_number as chave, v.id, v.person_id, v.forgotten_at, v.bling_order_id,
             v.bling_order_id is null or (not v.detail_pending or v.store_number = v.yampi_number or v.status = 'cancelada' or v.sold_at < now() - interval '2 days') as firme
        from public.journey_sales v
       where v.tenant_id = p_tenant and v.yampi_order_id is not null and v.yampi_number is not null and v.sold_at > now() - interval '90 days'
      union
      select 'yampi-' || v.yampi_order_id, v.id, v.person_id, v.forgotten_at, v.bling_order_id,
             v.bling_order_id is null or (not v.detail_pending or v.store_number = v.yampi_number or v.status = 'cancelada' or v.sold_at < now() - interval '2 days') as firme
        from public.journey_sales v
       where v.tenant_id = p_tenant and v.yampi_order_id is not null and v.sold_at > now() - interval '90 days'
    )
    update public.conversion_outbox o set sale_id = s.id, person_id = coalesce(s.person_id, o.person_id), updated_at = now()
      from vendas s
     where o.tenant_id = p_tenant and o.event in ('pedido', 'venda') and o.occurred_at > now() - interval '60 days'
       and o.event_key like 'yampi-%' and s.chave = o.event_key
       -- A que já saiu só muda de venda com o par confirmado. A que não saiu segue o pedido: solta, seria apagada como sobra.
       and (s.firme or o.sent_at is null)
       and o.sale_id is distinct from s.id
       and ((o.platform, o.event, s.id) in (select x.platform, x.event, x.sale_id from public.conversion_outbox x
                                             where x.tenant_id = p_tenant and x.sale_id is not null)) is not true;

    -- O emissor do Bling põe o pedido na fila antes de a venda dele existir na Jornada: liga quando ela existe. Se a venda já tem
    -- a conversão dela (saiu pela Yampi), a do Bling não vai sair, e sobra.
    update public.conversion_outbox o set sale_id = s.id, person_id = coalesce(s.person_id, o.person_id), updated_at = now()
      from public.journey_sales s
     where o.tenant_id = p_tenant and o.event in ('pedido', 'venda') and o.sale_id is null and o.occurred_at > now() - interval '60 days'
       and s.tenant_id = p_tenant
       and s.bling_order_id = case when o.event_key ~ '^bling-(ic-)?[0-9]{1,18}$' then substring(o.event_key from '[0-9]+$')::bigint end
       and ((o.platform, o.event, s.id) in (select x.platform, x.event, x.sale_id from public.conversion_outbox x
                                             where x.tenant_id = p_tenant and x.sale_id is not null)) is not true;
    delete from public.conversion_outbox o using public.journey_sales s
     where o.tenant_id = p_tenant and o.event in ('pedido', 'venda') and o.sale_id is null and o.sent_at is null and o.claim is null
       and s.tenant_id = p_tenant
       and s.bling_order_id = case when o.event_key ~ '^bling-(ic-)?[0-9]{1,18}$' then substring(o.event_key from '[0-9]+$')::bigint end
       -- Com o par ainda por confirmar, pode ser outra compra.
       and (o.event = 'pedido' or s.yampi_order_id is null or (not s.detail_pending or s.store_number = s.yampi_number or s.status = 'cancelada' or s.sold_at < now() - interval '2 days'));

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
      ), ja as materialized (select e.* from enviados e
      ), linhas as materialized (
        -- Uma leitura da fila, e "in"/"not in" que viram tabela em memória, de propósito: como junção ou busca por linha, com a fila
        -- recém-enchida e sem estatística, o banco compara todas com todas.
        select x.event, x.event_key, x.sale_id from public.conversion_outbox x
         where x.tenant_id = p_tenant and x.platform = 'meta' and x.event in ('pedido', 'venda') and x.occurred_at > now() - interval '60 days'
      ), fechadas as (
        update public.conversion_outbox o set status = 'enviado', reason = null, next_at = null, claim = null, updated_at = now(),
               sent_at = (select max(ja.sent_at) from ja where ja.event = o.event and (ja.event_key = o.event_key or ja.id = o.sale_id))
         where o.tenant_id = p_tenant and o.platform = 'meta' and o.event in ('pedido', 'venda') and o.sent_at is null
           and ((o.event, o.event_key) in (select ja.event, ja.event_key from ja) or (o.event, o.sale_id) in (select ja.event, ja.id from ja))
      )
      insert into public.conversion_outbox (tenant_id, event, platform, event_key, person_id, sale_id, occurred_at, value, status, next_at, sent_at)
      select p_tenant, ja.event, 'meta', ja.event_key, ja.person_id, ja.id, least(ja.em, now()), greatest(round(ja.total, 2), 0), 'enviado', null, ja.sent_at
        from ja
       where (ja.event, ja.event_key) not in (select l.event, l.event_key from linhas l)
         and (ja.event, ja.id) not in (select l.event, l.sale_id from linhas l where l.sale_id is not null)
      on conflict do nothing;
    end if;

    -- Absorvida por uma venda que já tem a conversão dela: são o mesmo pedido, e ele conta uma vez. A que não saiu, sai da
    -- fila; a que saiu volta ao Google para o valor ir a zero.
    with vendas as materialized (
      select 'yampi-' || v.yampi_number as chave, v.id, v.person_id, v.forgotten_at, v.bling_order_id,
             v.bling_order_id is null or (not v.detail_pending or v.store_number = v.yampi_number or v.status = 'cancelada' or v.sold_at < now() - interval '2 days') as firme
        from public.journey_sales v
       where v.tenant_id = p_tenant and v.yampi_order_id is not null and v.yampi_number is not null and v.sold_at > now() - interval '90 days'
      union
      select 'yampi-' || v.yampi_order_id, v.id, v.person_id, v.forgotten_at, v.bling_order_id,
             v.bling_order_id is null or (not v.detail_pending or v.store_number = v.yampi_number or v.status = 'cancelada' or v.sold_at < now() - interval '2 days') as firme
        from public.journey_sales v
       where v.tenant_id = p_tenant and v.yampi_order_id is not null and v.sold_at > now() - interval '90 days'
    )
    delete from public.conversion_outbox o using vendas s
     where o.tenant_id = p_tenant and o.event in ('pedido', 'venda') and o.sale_id is null and o.sent_at is null and o.claim is null
       and o.event_key like 'yampi-%' and s.chave = o.event_key;
    with vendas as materialized (
      select 'yampi-' || v.yampi_number as chave, v.id, v.person_id, v.forgotten_at, v.bling_order_id,
             v.bling_order_id is null or (not v.detail_pending or v.store_number = v.yampi_number or v.status = 'cancelada' or v.sold_at < now() - interval '2 days') as firme
        from public.journey_sales v
       where v.tenant_id = p_tenant and v.yampi_order_id is not null and v.yampi_number is not null and v.sold_at > now() - interval '90 days'
      union
      select 'yampi-' || v.yampi_order_id, v.id, v.person_id, v.forgotten_at, v.bling_order_id,
             v.bling_order_id is null or (not v.detail_pending or v.store_number = v.yampi_number or v.status = 'cancelada' or v.sold_at < now() - interval '2 days') as firme
        from public.journey_sales v
       where v.tenant_id = p_tenant and v.yampi_order_id is not null and v.sold_at > now() - interval '90 days'
    )
    update public.conversion_outbox o
       set reason = 'cancelada', attempts = 0, updated_at = now(), status = case when o.platform = 'google' then 'pendente' else o.status end,
           next_at = case when o.platform = 'google' then now() end
      from vendas s
     where o.tenant_id = p_tenant and o.event = 'venda' and o.sale_id is null and o.status = 'enviado' and o.reason is null
       and o.occurred_at > now() - interval '28 days'
       and s.forgotten_at is null and o.event_key like 'yampi-%' and s.chave = o.event_key and s.firme
       -- A do Bling ainda está na fila, e pode ser apagada na próxima: zerar agora contaria a outra no lugar, ou nenhuma. Só no Google, com ela
       -- talvez já entregue, o zero vai na frente.
       and ((o.platform, 'bling-' || s.bling_order_id) in (
         select x.platform, x.event_key from public.conversion_outbox x
          where x.tenant_id = p_tenant and x.event = 'venda' and x.event_key like 'bling-%' and x.sent_at is null
            and not (x.platform = 'google' and (x.claim is not null or (x.status = 'pendente' and x.dest_ref is not null))))) is not true;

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
    perform pg_catalog.set_config('enable_nestloop', v_laco, true);
  end if;

  with visitas as materialized (
    select v.id, v.person_id, v.started_at, v.last_at, v.person_at, v.cart_at, v.origin, 'frete' = any (v.did) as frete,
           (v.started_at at time zone c_fuso)::date as dia
      from public.journey_visits v
     where v.tenant_id = p_tenant and v.surface <> 'whatsapp' and v.person_id is not null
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
        where a.tenant_id = p_tenant and a.person_id = v.person_id and a.surface <> 'whatsapp' and a.origin <> 'retroativo'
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
