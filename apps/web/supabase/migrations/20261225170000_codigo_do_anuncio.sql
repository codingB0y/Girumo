-- Jornada W0: o código fixo do anúncio que abre o WhatsApp direto (apps/web/system/jornada/W0.md).
-- O anúncio não passa por página, não há visita. A loja cria um código por anúncio, ele vai na mensagem pronta, quem
-- vende cola no pedido, e a venda fica com o anúncio. Só o servidor lê e grava (RLS sem policy).

-- 1) Os códigos. Nunca se apagam, só se arquivam: a mensagem com o código continua chegando.
create table if not exists public.journey_ad_codes (
  tenant_id   uuid not null references public.organizations(id) on delete cascade,
  code        text not null,
  platform    text not null,
  campaign    text not null,
  adset       text,
  ad          text,
  ad_id       text,
  message     text,
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  archived_at timestamptz,
  constraint journey_ad_codes_pkey primary key (tenant_id, code),
  -- O alfabeto de lib/jornada/codigo.ts, 5 letras, com letra e número.
  constraint journey_ad_codes_codigo_formato check (code ~ '^[0-9A-HJKMNP-TV-Z]{5}$' and code ~ '[A-Z]' and code ~ '[0-9]'),
  constraint journey_ad_codes_plataforma_valida check (platform in ('meta', 'google', 'tiktok', 'outra')),
  constraint journey_ad_codes_campanha_tamanho check (char_length(campaign) between 1 and 200),
  constraint journey_ad_codes_conjunto_tamanho check (char_length(adset) <= 200),
  constraint journey_ad_codes_anuncio_tamanho check (char_length(ad) <= 200),
  constraint journey_ad_codes_anuncio_id_digitos check (ad_id ~ '^[0-9]{1,25}$'),
  constraint journey_ad_codes_mensagem_tamanho check (char_length(message) <= 300)
);
comment on table public.journey_ad_codes is
  'Jornada: o código fixo de cada anúncio que abre o WhatsApp direto. Nunca se apaga, só se arquiva. Só o servidor lê.';
alter table public.journey_ad_codes enable row level security;
revoke all on public.journey_ad_codes from public, anon, authenticated;
grant all on public.journey_ad_codes to service_role;

-- 2) A venda guarda o código colado no pedido; o crédito ganha a via 'anuncio'.
alter table public.journey_sales add column if not exists ad_code text;
alter table public.journey_sales drop constraint if exists journey_sales_ad_code_fk;
alter table public.journey_sales add constraint journey_sales_ad_code_fk
  foreign key (tenant_id, ad_code) references public.journey_ad_codes (tenant_id, code) on delete set null (ad_code);
create index if not exists journey_sales_ad_code_idx
  on public.journey_sales (tenant_id, ad_code, sold_at) where ad_code is not null;

alter table public.journey_sale_credits drop constraint if exists journey_sale_credits_via_valida;
alter table public.journey_sale_credits add constraint journey_sale_credits_via_valida
  check (via in ('visita', 'recompra', 'grupo', 'declarada', 'nenhuma', 'anuncio'));

-- 3) Gravar a venda. Corpo do V2d mais ad_code: ausente ou nulo não mexe; valor grava por cima e põe a venda na fila
--    do crédito; e acompanha a linha quando duas viram uma, como `declared`.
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
  n.ad_code := nullif(btrim(n.ad_code), '');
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
  -- Código de outra loja, ou que não existe, vira nulo sem erro, como o resto. Código nunca se apaga: não precisa de trava.
  select a.code into n.ad_code from public.journey_ad_codes a where a.tenant_id = p_tenant and a.code = n.ad_code;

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
       sold_at, paid_at, value, yampi_at, yampi_status, items, items_source, visitor_id, visitor_via, detail_pending, ad_code)
    values (p_tenant, n.order_id, n.bling_order_id, n.yampi_order_id, n.yampi_number, n.store_number, n.person_id,
            n.phone_key, n.status, n.sold_at, n.paid_at, n.value, n.yampi_at, case when v_yampi then n.status end,
            n.items, n.items_source, n.visitor_id, case when n.visitor_id is not null then n.visitor_via end,
            coalesce(n.detail_pending, false), n.ad_code)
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
             ad_code = coalesce(s.ad_code, v_y.ad_code),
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
  -- O código do anúncio que veio grava por cima. É do pedido, e não da pessoa: fica mesmo na venda esquecida.
  v_r.ad_code := coalesce(n.ad_code, v_r.ad_code);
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
    if (v_r.person_id, v_r.visitor_id, v_r.visitor_via, v_r.sold_at, v_r.status, v_r.ad_code)
       is distinct from (v_a.person_id, v_a.visitor_id, v_a.visitor_via, v_a.sold_at, v_a.status, v_a.ad_code) then
      v_r.credited_at := null;
    end if;
    update public.journey_sales s
       set bling_order_id = v_r.bling_order_id, yampi_number = v_r.yampi_number, store_number = v_r.store_number,
           person_id = v_r.person_id, phone_key = v_r.phone_key, status = v_r.status, sold_at = v_r.sold_at,
           paid_at = v_r.paid_at, value = v_r.value, yampi_at = v_r.yampi_at, yampi_status = v_r.yampi_status,
           items = v_r.items, items_source = v_r.items_source, visitor_id = v_r.visitor_id, visitor_via = v_r.visitor_via,
           detail_pending = v_r.detail_pending, ad_code = v_r.ad_code, credited_at = v_r.credited_at, updated_at = clock_timestamp()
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
