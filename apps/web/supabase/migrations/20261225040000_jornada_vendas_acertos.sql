-- 2026-12-25: Jornada, V2d: acertos da venda com detalhe (V2c) e do termo pesquisado (G1b).
--
-- 1. "Esquecer" marca os cadastros e as conversas da pessoa, e reprocessar pula os marcados. Marca, e não apaga.
-- 2. Cada venda guarda que fonte gravou os itens: numa troca de par, só os da Yampi vão com a Yampi.
-- 3. O termo pesquisado e o clique do Google entram na faxina, no prazo da visita.
--
-- Não apaga nem reescreve dado. Coluna nova nasce nula, e nula quer dizer "como antes": o código velho segue valendo.
-- Idempotente. O drift não vê CHECK, índice, ACL nem corpo de função: conferir com infra/tests/jornada-acertos-check.sql.

-- 1) A marca. Só a hora: nem telefone, nem e-mail, nem quem era.
alter table public.site_captures add column if not exists forgotten_at timestamptz;
alter table public.lp_captures add column if not exists forgotten_at timestamptz;
alter table public.chat_sessions add column if not exists forgotten_at timestamptz;
comment on column public.site_captures.forgotten_at is
  'Jornada: a pessoa pediu para ser esquecida. O cadastro fica, e reprocessar o pula.';
comment on column public.lp_captures.forgotten_at is
  'Jornada: a pessoa pediu para ser esquecida. O cadastro fica, e reprocessar o pula.';
comment on column public.chat_sessions.forgotten_at is
  'Jornada: a pessoa pediu para ser esquecida. A conversa fica, e reprocessar a pula.';

-- 2) De quem são os itens. A lista é sempre gravada inteira por uma fonte só, então basta uma coluna por venda.
alter table public.journey_sales add column if not exists items_source text;
do $$
begin
  if not exists (select 1 from pg_constraint c
                  where c.conrelid = 'public.journey_sales'::regclass and c.conname = 'journey_sales_fonte_dos_itens_valida') then
    alter table public.journey_sales add constraint journey_sales_fonte_dos_itens_valida
      check (items_source in ('bling', 'yampi', 'manual'));
  end if;
end
$$;
comment on column public.journey_sales.items_source is
  'Que fonte gravou items. Nulo = sem itens, ou gravados antes desta coluna (aí store_number preenchido = Bling).';

-- 3) A faxina acha o clique pelo dia. Em search_terms_daily o dia já vem logo depois da loja na chave.
create index if not exists google_click_keywords_day_idx on public.google_click_keywords (tenant_id, day);

-- 4) Gravar uma venda. Corpo do V1 (20261224200000_jornada_vendas.sql), que explica cada passo; muda só a fonte dos itens.
create or replace function public.journey_sale_upsert(p_tenant uuid, p_venda jsonb)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c_fuso constant text := 'America/Sao_Paulo';
  n        public.journey_sales;  -- o que a chamada diz
  v_largou uuid[];                -- as pessoas que podem ter perdido esta venda
  v_r      public.journey_sales;  -- a linha deste pedido
  v_a      public.journey_sales;  -- numa troca, a linha que fica com o lado da Yampi
  v_y      public.journey_sales;  -- e a que cede
  v_dupla  uuid;
  v_outra  uuid;
  v_yampi  boolean;
  v_sem    boolean;               -- a fonte diz que o pedido não tem cliente
  v_vai    boolean;               -- o lado da Yampi que v_y entrega
  v_volta  boolean;               -- e o que v_a devolve
  v_bling  boolean;               -- a loja tem o Bling ligado (a regra de blingAtivo)
  v_travados uuid[];             -- os visitantes já travados
  v_todos  uuid[];                -- e os que esta chamada pode mexer
  v_cancela boolean;              -- a chamada fala de um pedido cancelado
  v_numero text;
  v_de_a   text;                  -- de que fonte são os itens de v_a e de v_y, antes da troca
  v_de_y   text;
  v_raiz   uuid;
  v_prox   uuid;
begin
  if octet_length(p_venda::text) > 200000 then
    raise exception 'venda_invalida';
  end if;
  n := jsonb_populate_record(null::public.journey_sales, p_venda);
  n.yampi_order_id := nullif(btrim(n.yampi_order_id), '');
  n.yampi_number := nullif(btrim(n.yampi_number), '');
  n.store_number := nullif(btrim(n.store_number), '');
  v_yampi := n.yampi_order_id is not null;
  if p_tenant is null or p_venda is null
     or (v_yampi and num_nonnulls(n.bling_order_id, n.order_id) > 0)
     or num_nonnulls(n.yampi_order_id, n.bling_order_id, n.order_id) = 0
     or (v_yampi and n.status is not null and n.yampi_at is null)
     or not coalesce(isfinite(n.sold_at), true) or not coalesce(isfinite(n.paid_at), true)
     or not coalesce(isfinite(n.yampi_at), true)
     or char_length(concat(n.yampi_order_id, n.yampi_number, n.store_number)) > 300
     or jsonb_typeof(n.items) not in ('array', 'null') then
    raise exception 'venda_invalida';
  end if;
  v_sem := not v_yampi and n.person_id is null and coalesce((p_venda ->> 'sem_pessoa')::boolean, false);
  if v_sem then
    n.phone_key := null;
  end if;
  -- Só estes quatro campos de cada item: o pedido inteiro da fonte traz dado da pessoa.
  n.items := case when jsonb_typeof(n.items) = 'array' then coalesce((
    select jsonb_agg(jsonb_build_object('nome', left(i.x ->> 'nome', 200), 'sku', left(i.x ->> 'sku', 80),
                                        'quantidade', (i.x ->> 'quantidade')::numeric(12,3),
                                        'preco', (i.x ->> 'preco')::numeric(12,2)) order by i.n)
      from jsonb_array_elements(n.items) with ordinality as i(x, n) where i.n <= 200), '[]'::jsonb) end;
  -- Quem diz de quem são os itens é a fonte da chamada, e não o corpo dela.
  n.items_source := case when n.items is null then null when v_yampi then 'yampi'
                         when n.bling_order_id is not null then 'bling' else 'manual' end;

  -- Travas, na ordem do topo do arquivo. O que não é desta loja, ou já não existe, vira nulo.
  if n.order_id is not null then
    perform 1 from public.orders o where o.id = n.order_id and o.tenant_id = p_tenant for key share;
    if not found then
      n.order_id := null;
      if n.bling_order_id is null then return null; end if;
    end if;
  end if;
  loop
    begin
      v_raiz := null;
      v_prox := n.person_id;
      while v_prox is not null loop
        v_raiz := v_prox;
        select p.merged_into into v_prox from public.journey_people p where p.tenant_id = p_tenant and p.id = v_raiz;
        if not found then v_raiz := null; end if;
      end loop;
      exit when v_raiz is null;
      perform 1 from public.journey_people p
        where p.tenant_id = p_tenant and p.id = v_raiz and p.merged_into is null for no key update;
      if not found then raise exception 'mudou' using errcode = 'JV002'; end if;
      exit;
    exception when sqlstate 'JV002' then
      null;
    end;
  end loop;
  -- Esquecida entre a leitura de quem chama e esta gravação: o telefone e o navegador lidos eram dela.
  if n.person_id is not null and v_raiz is null then
    n.phone_key := null;
    n.visitor_id := null;
  end if;
  n.person_id := v_raiz;
  -- O telefone da própria loja não diz quem comprou: não casa pedido nem fica na linha.
  if exists (select 1 from public.journey_sites s where s.tenant_id = p_tenant and n.phone_key = any (s.own_keys)) then
    n.phone_key := null;
  end if;
  -- Os visitantes, numa ordem só: o da chamada e os das linhas que podem casar com esta (na junção eles mudam de linha),
  -- pelo que a chamada diz ou pelo que a linha já sabe. A lista só é certa com a trava das vendas na mão, e travar
  -- visitante depois dela seria fora de ordem: apareceu um a mais, solta tudo (o bloco com exception) e recomeça.
  v_travados := array_remove(array[n.visitor_id], null);
  loop
    begin
      perform 1 from public.journey_visitors g
        where g.tenant_id = p_tenant and g.id = any (v_travados) order by g.id for key share;
      perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('journey_sales:' || p_tenant::text, 0));
      v_todos := v_travados || array(
        select s.visitor_id
          from (select n.phone_key, n.store_number, n.yampi_number, null::uuid as id
                union all
                select e.phone_key, e.store_number, e.yampi_number, e.id from public.journey_sales e
                 where e.tenant_id = p_tenant and (e.order_id = n.order_id or e.bling_order_id = n.bling_order_id
                                                   or e.yampi_order_id = n.yampi_order_id)) eu
          join public.journey_sales s on s.tenant_id = p_tenant
           and (s.id = eu.id or s.phone_key = eu.phone_key or s.yampi_number = eu.store_number or s.store_number = eu.yampi_number)
         where s.visitor_id is not null and s.visitor_id <> all (v_travados));
      if v_todos <> v_travados then
        raise exception 'mudou' using errcode = 'JV002';
      end if;
      exit;
    exception when sqlstate 'JV002' then
      v_travados := v_todos;
    end;
  end loop;
  select g.id into n.visitor_id from public.journey_visitors g where g.tenant_id = p_tenant and g.id = n.visitor_id;

  -- 1. O próprio id.
  select s.* into v_r from public.journey_sales s
   where s.tenant_id = p_tenant
     and case when v_yampi then s.yampi_order_id = n.yampi_order_id
              when n.bling_order_id is not null then s.bling_order_id = n.bling_order_id
              else s.order_id = n.order_id end;
  if v_r.id is null and not v_yampi and n.order_id is not null then
    select s.* into v_r from public.journey_sales s where s.tenant_id = p_tenant and s.order_id = n.order_id;
  end if;
  if v_r.id is null then
    if num_nulls(n.status, n.sold_at, n.value) > 0 then return null; end if;
    insert into public.journey_sales
      (tenant_id, order_id, bling_order_id, yampi_order_id, yampi_number, store_number, person_id, phone_key, status,
       sold_at, paid_at, value, yampi_at, yampi_status, items, items_source, visitor_id, visitor_via, detail_pending)
    values (p_tenant, n.order_id, n.bling_order_id, n.yampi_order_id, n.yampi_number, n.store_number, n.person_id,
            n.phone_key, n.status, n.sold_at, n.paid_at, n.value, n.yampi_at, case when v_yampi then n.status end,
            n.items, n.items_source, n.visitor_id, case when n.visitor_id is not null then n.visitor_via end,
            coalesce(n.detail_pending, false))
    returning * into v_r;
  elsif v_yampi and n.yampi_at < v_r.yampi_at then
    return v_r.id;  -- aviso velho
  end if;
  v_largou := array[v_r.person_id];
  -- Antes de procurar o par: nem o telefone antigo casa, nem a pessoa antiga vai para o par novo.
  if v_sem and v_r.yampi_order_id is null and num_nonnulls(v_r.person_id, v_r.phone_key) > 0 then
    delete from public.journey_sale_credits c where c.tenant_id = p_tenant and c.sale_id = v_r.id;
    update public.journey_sales s
       set person_id = null, phone_key = null, credited_at = null, updated_at = clock_timestamp()
     where s.id = v_r.id
    returning s.* into v_r;
  end if;

  -- A venda de orders estava em outra linha (chegou antes do id do Bling): é o mesmo pedido.
  if n.order_id is not null and v_r.order_id is distinct from n.order_id then
    update public.journey_sales s set order_id = null
     where s.tenant_id = p_tenant and s.order_id = n.order_id returning s.id into v_dupla;
    update public.journey_sales s set order_id = n.order_id where s.id = v_r.id returning s.* into v_r;
    if v_sem then
      -- O mesmo pedido, a mesma falta de cliente: senão a junção abaixo devolveria a pessoa antiga.
      v_largou := v_largou || (select s.person_id from public.journey_sales s where s.id = v_dupla and s.yampi_order_id is null);
      delete from public.journey_sale_credits c using public.journey_sales s
       where s.id = v_dupla and s.yampi_order_id is null and c.tenant_id = p_tenant and c.sale_id = s.id;
      update public.journey_sales s
         set person_id = null, phone_key = null, credited_at = null, updated_at = clock_timestamp()
       where s.id = v_dupla and s.yampi_order_id is null;
    end if;
  end if;

  v_bling := exists (select 1 from public.bling_connections b where b.tenant_id = p_tenant and b.status = 'ativa');
  for v_passo in 1..2 loop
    v_outra := null;
    if v_passo = 1 then
      v_outra := v_dupla;
    else
      v_cancela := coalesce(n.status, v_r.status) = 'cancelada';
      -- 2. O número da loja no pedido do Bling é o número da Yampi. Vale mesmo contra um par feito por aproximação, mas
      --    não tira a Yampi de outro pedido com o mesmo número (o reimportado), a não ser que ele esteja cancelado.
      v_numero := case when v_yampi then coalesce(n.yampi_number, v_r.yampi_number)
                       else coalesce(n.store_number, v_r.store_number) end;
      if v_numero is not null
         and v_numero is distinct from (case when v_yampi then v_r.store_number else v_r.yampi_number end) then
        select s.id into v_outra from public.journey_sales s
         where s.tenant_id = p_tenant and s.id <> v_r.id
           and case when v_yampi then s.store_number = v_numero
                    else s.yampi_number = v_numero
                         and (s.store_number is distinct from v_numero or (s.status = 'cancelada' and not v_cancela)) end
         order by s.status = 'cancelada', abs(extract(epoch from s.sold_at - coalesce(n.sold_at, v_r.sold_at))), s.sold_at, s.id
         limit 1;
      end if;
      -- 3. O mesmo telefone, o mesmo valor e até 3 dias, só entre linhas sem par. Dois números conhecidos e diferentes
      --    são dois pedidos. Com o Bling ligado, a Yampi casa com o Bling, e nunca com a venda lançada à mão. Pedido
      --    recusado na Yampi e refeito: o par com o recusado não vale, e na escolha o que está na mesma situação
      --    (cancelado ou não) vem antes do que tem a data mais perto.
      if v_outra is null and (
           case when v_yampi then num_nonnulls(v_r.bling_order_id, v_r.order_id) = 0
                else (v_r.yampi_order_id is null
                      or (v_r.yampi_status = 'cancelada' and not v_cancela and (v_r.store_number = v_r.yampi_number) is not true))
                     and (coalesce(n.bling_order_id, v_r.bling_order_id) is not null or not v_bling) end) then
        select s.id into v_outra from public.journey_sales s
         where s.tenant_id = p_tenant and s.id <> v_r.id
           and s.phone_key = coalesce(n.phone_key, v_r.phone_key) and s.value = coalesce(n.value, v_r.value)
           and abs((s.sold_at at time zone c_fuso)::date
                   - (coalesce(n.sold_at, v_r.sold_at) at time zone c_fuso)::date) <= 3
           and case when v_yampi
                 then (s.yampi_order_id is null
                       or (s.yampi_status = 'cancelada' and s.status <> 'cancelada' and not v_cancela
                           and (s.store_number = s.yampi_number) is not true))
                      and (s.bling_order_id is not null or (s.order_id is not null and not v_bling))
                      and (s.store_number = v_numero) is not false
                 else s.yampi_order_id is not null and num_nonnulls(s.bling_order_id, s.order_id) = 0
                      and (v_r.yampi_order_id is null or s.status <> 'cancelada')
                      and (s.yampi_number = v_numero) is not false end
         order by (s.status = 'cancelada') is distinct from v_cancela,
                  abs(extract(epoch from s.sold_at - coalesce(n.sold_at, v_r.sold_at))), s.sold_at, s.id
         limit 1;
      end if;
    end if;
    continue when v_outra is null;

    -- As duas linhas são o mesmo pedido. Quem tem o Bling ou a venda de orders (v_a) fica com o lado da Yampi da outra
    -- (v_y). Se v_a já tinha um lado da Yampi, ele era de outro pedido: vai para v_y, e nada se perde.
    select s.* into v_a from public.journey_sales s
     where s.id = case when v_yampi then v_outra else v_r.id end for update;
    select s.* into v_y from public.journey_sales s
     where s.id = case when v_yampi then v_r.id else v_outra end for update;
    v_largou := v_largou || v_a.person_id || v_y.person_id;
    -- Linha de antes de items_source: sem par, os itens só podem ser dela; com par, vale a regra antiga, em que
    -- store_number dizia que eram do Bling.
    v_de_a := case when v_a.items is not null then
                coalesce(v_a.items_source, case when v_a.store_number is not null or v_a.yampi_order_id is null then 'bling' else 'yampi' end) end;
    v_de_y := case when v_y.items is not null then
                coalesce(v_y.items_source, case when v_y.store_number is not null or v_y.yampi_order_id is null then 'bling' else 'yampi' end) end;
    if v_y.yampi_order_id is not null then
      update public.journey_sales s set yampi_order_id = null where s.id = v_y.id;
      update public.journey_sales s
         set yampi_order_id = v_y.yampi_order_id, yampi_number = v_y.yampi_number, yampi_at = v_y.yampi_at,
             yampi_status = v_y.yampi_status
       where s.id = v_a.id;
      update public.journey_sales s
         set yampi_order_id = v_a.yampi_order_id, yampi_number = v_a.yampi_number, yampi_at = v_a.yampi_at,
             yampi_status = v_a.yampi_status
       where s.id = v_y.id;
    end if;
    v_vai := v_y.yampi_order_id is not null;
    v_volta := v_vai and v_a.yampi_order_id is not null;
    if num_nonnulls(v_y.bling_order_id, v_y.order_id) = 0 and not v_volta then
      -- v_y ficou sem nada: v_a leva o resto, e ela sai.
      update public.journey_sales s
         set person_id = coalesce(s.person_id, v_y.person_id), phone_key = coalesce(s.phone_key, v_y.phone_key),
             paid_at = coalesce(s.paid_at, v_y.paid_at), items = coalesce(s.items, v_y.items),
             items_source = case when s.items is null then v_de_y else v_de_a end,
             visitor_via = case when s.visitor_id is null then v_y.visitor_via else s.visitor_via end,
             visitor_id = coalesce(s.visitor_id, v_y.visitor_id),
             declared_by = case when s.declared is null then v_y.declared_by else s.declared_by end,
             declared_at = case when s.declared is null then v_y.declared_at else s.declared_at end,
             declared = coalesce(s.declared, v_y.declared),
             first_purchase = coalesce(s.first_purchase, v_y.first_purchase),
             detail_pending = s.detail_pending or v_y.detail_pending,
             forgotten_at = coalesce(s.forgotten_at, v_y.forgotten_at),
             credited_at = null, updated_at = clock_timestamp()
       where s.id = v_a.id;
      update public.journey_sale_credits c set sale_id = v_a.id
       where c.tenant_id = p_tenant and c.sale_id = v_y.id
         and not exists (select 1 from public.journey_sale_credits j where j.sale_id = v_a.id and j.model = c.model);
      delete from public.journey_sales s where s.id = v_y.id;
    else
      -- As duas seguem: o que veio com a Yampi vai com ela, itens e visitante, e só o que foi a Yampi que disse.
      update public.journey_sales s
         set (items, items_source) = (
               select x.itens, x.fonte from (values
                 (1, case when not (v_volta and v_de_a = 'yampi') then v_a.items end, v_a.items_source),
                 (2, case when v_vai and v_de_y = 'yampi' then v_y.items end, 'yampi')) as x(n, itens, fonte)
                where x.itens is not null order by x.n limit 1),
             (visitor_id, visitor_via) = (
               select x.id, x.via from (values
                 (1, case when not (v_volta and v_a.visitor_via is not distinct from 'yampi') then v_a.visitor_id end, v_a.visitor_via),
                 (2, case when v_vai and v_y.visitor_via = 'yampi' then v_y.visitor_id end, v_y.visitor_via)) as x(n, id, via)
                where x.id is not null order by x.n limit 1),
             credited_at = null, updated_at = clock_timestamp()
       where s.id = v_a.id;
      update public.journey_sales s
         set (items, items_source) = (
               select x.itens, x.fonte from (values
                 (1, case when not (v_vai and v_de_y = 'yampi') then v_y.items end, v_y.items_source),
                 (2, case when v_volta and v_de_a = 'yampi' then v_a.items end, 'yampi')) as x(n, itens, fonte)
                where x.itens is not null order by x.n limit 1),
             (visitor_id, visitor_via) = (
               select x.id, x.via from (values
                 (1, case when not (v_vai and v_y.visitor_via is not distinct from 'yampi') then v_y.visitor_id end, v_y.visitor_via),
                 (2, case when v_volta and v_a.visitor_via = 'yampi' then v_a.visitor_id end, v_a.visitor_via)) as x(n, id, via)
                where x.id is not null order by x.n limit 1),
             credited_at = null, updated_at = clock_timestamp()
       where s.id = v_y.id;
      if num_nonnulls(v_y.bling_order_id, v_y.order_id) = 0 then
        -- Só com a Yampi que saiu de v_a: os dados de v_a são o que se sabe dela, até o próximo aviso.
        update public.journey_sales s
           set status = s.yampi_status, value = v_a.value, sold_at = v_a.sold_at, paid_at = v_a.paid_at,
               phone_key = v_a.phone_key, person_id = v_a.person_id
         where s.id = v_y.id;
      end if;
      if v_sem and v_volta then
        -- A pessoa da linha era a da Yampi que saiu: agora é a da que chegou.
        update public.journey_sales s set person_id = v_y.person_id, phone_key = v_y.phone_key where s.id = v_a.id;
        delete from public.journey_sale_credits c
         where c.tenant_id = p_tenant and c.sale_id = v_a.id and v_a.person_id is distinct from v_y.person_id;
      end if;
      -- O esquecimento também vai com a Yampi: senão o próximo aviso dela traria o telefone de volta na outra linha.
      update public.journey_sales s set forgotten_at = v_y.forgotten_at
       where s.id = v_a.id and v_vai and s.forgotten_at is null and v_y.forgotten_at is not null;
      update public.journey_sales s
         set forgotten_at = case when num_nonnulls(v_y.bling_order_id, v_y.order_id) = 0 then v_a.forgotten_at
                                 else coalesce(s.forgotten_at, case when v_volta then v_a.forgotten_at end) end
       where s.id = v_y.id;
      update public.journey_sales s set person_id = null, phone_key = null, visitor_id = null, visitor_via = null
       where s.id = v_y.id and s.forgotten_at is not null;
      -- Linha que passou a ser, ou deixou de ser, de quem foi esquecida: a origem gravada era do outro pedido.
      delete from public.journey_sale_credits c using public.journey_sales s
       where c.tenant_id = p_tenant and c.sale_id = s.id and s.id in (v_a.id, v_y.id)
         and (s.forgotten_at is null) <> (case when s.id = v_a.id then v_a.forgotten_at else v_y.forgotten_at end is null);
    end if;
    select s.* into v_r from public.journey_sales s where s.id = v_a.id;
  end loop;

  -- O que a chamada diz. Com os dois lados na linha, a Yampi só completa o que o Bling, ou a loja, não disse.
  v_a := v_r;
  if v_yampi then
    v_r.yampi_number := coalesce(n.yampi_number, v_r.yampi_number);
    -- Dois avisos do mesmo segundo: a situação não anda para trás.
    if n.status is not null and (n.yampi_at > v_r.yampi_at or v_r.yampi_status is null
         or array_position(array['aberta', 'paga', 'cancelada'], n.status)
            > array_position(array['aberta', 'paga', 'cancelada'], v_r.yampi_status)) then
      v_r.yampi_status := n.status;
    end if;
    v_r.yampi_at := coalesce(n.yampi_at, v_r.yampi_at);
    if num_nonnulls(v_r.bling_order_id, v_r.order_id) = 0 then
      v_r.status := coalesce(v_r.yampi_status, v_r.status);
      v_r.sold_at := coalesce(n.sold_at, v_r.sold_at);
      v_r.value := coalesce(n.value, v_r.value);
      v_r.person_id := coalesce(n.person_id, v_r.person_id);
      v_r.phone_key := coalesce(n.phone_key, v_r.phone_key);
      v_r.paid_at := coalesce(n.paid_at, v_r.paid_at);
    else
      v_r.person_id := coalesce(v_r.person_id, n.person_id);
      v_r.phone_key := coalesce(v_r.phone_key, n.phone_key);
      v_r.paid_at := coalesce(v_r.paid_at, n.paid_at);
    end if;
  else
    v_r.bling_order_id := coalesce(n.bling_order_id, v_r.bling_order_id);
    v_r.store_number := coalesce(n.store_number, v_r.store_number);
    v_r.status := coalesce(n.status, v_r.status);
    v_r.sold_at := coalesce(n.sold_at, v_r.sold_at);
    v_r.value := coalesce(n.value, v_r.value);
    v_r.person_id := coalesce(n.person_id, v_r.person_id);
    v_r.phone_key := coalesce(n.phone_key, v_r.phone_key);
    v_r.paid_at := coalesce(n.paid_at, v_r.paid_at);
  end if;
  if n.items is not null
     and (v_r.items is null or not (v_yampi and num_nonnulls(v_r.bling_order_id, v_r.order_id) > 0)) then
    v_r.items := n.items;
    v_r.items_source := n.items_source;
  end if;
  v_r.detail_pending := coalesce(n.detail_pending, v_r.detail_pending);
  -- O código que a vendedora colou vale mais que o navegador do carrinho.
  if n.visitor_id is not null
     and (v_r.visitor_id is null or v_r.visitor_via is distinct from 'codigo' or n.visitor_via = 'codigo') then
    v_r.visitor_id := n.visitor_id;
    v_r.visitor_via := n.visitor_via;
  end if;
  -- Esquecida continua esquecida, mesmo que a fonte mande a pessoa de novo.
  if v_r.forgotten_at is not null then
    v_r.person_id := null;
    v_r.phone_key := null;
    v_r.visitor_id := null;
    v_r.visitor_via := null;
    update public.journey_sale_credits c set visit_id = null where c.sale_id = v_r.id and c.visit_id is not null;
  end if;

  if v_r is distinct from v_a then
    if (v_r.person_id, v_r.visitor_id, v_r.visitor_via, v_r.sold_at, v_r.status)
       is distinct from (v_a.person_id, v_a.visitor_id, v_a.visitor_via, v_a.sold_at, v_a.status) then
      v_r.credited_at := null;
    end if;
    update public.journey_sales s
       set bling_order_id = v_r.bling_order_id, yampi_number = v_r.yampi_number, store_number = v_r.store_number,
           person_id = v_r.person_id, phone_key = v_r.phone_key, status = v_r.status, sold_at = v_r.sold_at,
           paid_at = v_r.paid_at, value = v_r.value, yampi_at = v_r.yampi_at, yampi_status = v_r.yampi_status,
           items = v_r.items, items_source = v_r.items_source, visitor_id = v_r.visitor_id, visitor_via = v_r.visitor_via,
           detail_pending = v_r.detail_pending, credited_at = v_r.credited_at, updated_at = clock_timestamp()
     where s.id = v_r.id;
  end if;
  -- A origem gravada era da outra pessoa: não pode sobreviver como a de uma visita que venceu.
  if v_r.forgotten_at is null and v_r.person_id is distinct from v_a.person_id and v_a.person_id is not null then
    delete from public.journey_sale_credits c where c.tenant_id = p_tenant and c.sale_id = v_r.id;
  end if;
  -- A venda trocou de pessoa: quem ficou para trás pode ter ganhado outra primeira compra.
  update public.journey_sales s set credited_at = null, updated_at = clock_timestamp()
   where s.tenant_id = p_tenant and s.person_id = any (array_remove(v_largou, v_r.person_id)) and s.id <> v_r.id
     and s.credited_at is not null;
  return v_r.id;
exception
  when check_violation or not_null_violation or invalid_text_representation or invalid_parameter_value
    or invalid_datetime_format or datetime_field_overflow or invalid_time_zone_displacement_value
    or numeric_value_out_of_range or program_limit_exceeded then
    raise exception 'venda_invalida';
end;
$$;
comment on function public.journey_sale_upsert(uuid, jsonb) is
  'Jornada: grava um pedido e junta o do Bling, o da Yampi e a venda lançada à mão numa linha só. Repetir não muda nada. Só service_role.';
revoke all on function public.journey_sale_upsert(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.journey_sale_upsert(uuid, jsonb) to service_role;

-- 5) Esquecer. Corpo do V1 mais a marca nos cadastros e nas conversas, antes de as chaves saírem.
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
  delete from public.journey_keys k where k.tenant_id = p_tenant and k.person_id = any (v_todas);
  delete from public.journey_people p where p.tenant_id = p_tenant and p.id = any (v_todas);
  return true;
end;
$$;
comment on function public.journey_forget(uuid, uuid) is
  'Jornada: apaga a pessoa e as chaves dela e solta as visitas e as vendas (o valor e a origem ficam), e marca os cadastros e as conversas dela (forgotten_at). Falso quando ela não existe nesta loja. Só service_role.';
revoke all on function public.journey_forget(uuid, uuid) from public, anon, authenticated;
grant execute on function public.journey_forget(uuid, uuid) to service_role;

-- 6) A faxina. Corpo do V1 mais os termos e os cliques.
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
                              'termos', 0, 'cliques', 0);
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
  end loop;

  return jsonb_build_object('eventos', v_eventos, 'visitas', v_visitas, 'visitantes', v_visitantes,
                            'vendas', v_vendas, 'paginas', v_paginas, 'termos', v_termos, 'cliques', v_cliques);
end;
$$;
comment on function public.journey_clean(int, int, int) is
  'Jornada: apaga evento e visita vencidos e o visitante que ficou sem visita, menos o de quem respondeu "só medir"; a venda sem nenhum id e a página achada que ninguém visita; o termo e o clique do Google tão velhos quanto a visita. Só service_role (cron).';
revoke all on function public.journey_clean(int, int, int) from public, anon, authenticated;
grant execute on function public.journey_clean(int, int, int) to service_role;
