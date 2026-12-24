-- 2026-12-24 — Jornada, V1: banco da venda (contrato em "Banco da venda (V1)" de
-- docs/superpowers/plans/2026-12-23-jornada-00-indice.md; ficha em 2026-12-23-jornada-entrega-1-funil.md).
--
-- Uma linha por pedido, venha ele do Bling, da Yampi ou lançado à mão, o crédito dela e o cursor de cada fonte. Nada no
-- app chama isto ainda. Sem nome, telefone inteiro nem e-mail: só a chave do telefone. A regra do crédito não está aqui:
-- é a função pura creditos() de apps/web/src/lib/jornada/credito.ts.
--
-- Idempotente. O gate de drift não vê RLS, policy, ACL, CHECK, índice, gatilho nem corpo de função: conferir com
-- infra/tests/jornada-vendas-check.sql e infra/tests/jornada-vendas-concorrencia.sh.
--
-- Ordem das travas: a do J1 com as vendas no fim. Pedido em orders → chaves → pessoas → visitantes → visitas → vendas
-- (uma trava consultiva por loja, 'journey_sales:<loja>') → linhas. A trava é da loja inteira, e não de loja e telefone,
-- porque o casamento pelo número do pedido atravessa telefones.

-- 1) Vendas.
create table if not exists public.journey_sales (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.organizations(id) on delete cascade,
  order_id       uuid,
  bling_order_id bigint,
  yampi_order_id text,
  yampi_number   text,
  store_number   text,
  person_id      uuid,
  phone_key      text,
  status         text not null,
  sold_at        timestamptz not null,
  paid_at        timestamptz,
  value          numeric(12,2) not null,
  yampi_at       timestamptz,
  yampi_status   text,
  first_purchase boolean,
  items          jsonb,
  visitor_id     uuid,
  visitor_via    text,
  declared       text,
  declared_by    uuid,
  declared_at    timestamptz,
  detail_pending boolean not null default false,
  credited_at    timestamptz,
  forgotten_at   timestamptz,
  updated_at     timestamptz not null default now(),
  constraint journey_sales_tenant_id_id_key unique (tenant_id, id),
  constraint journey_sales_order_key unique (order_id),
  constraint journey_sales_bling_key unique (tenant_id, bling_order_id),
  constraint journey_sales_yampi_key unique (tenant_id, yampi_order_id),
  -- Apagar a venda em Vendas só solta a ligação. De propósito não há CHECK de "pelo menos um id".
  constraint journey_sales_order_fk foreign key (order_id) references public.orders (id) on delete set null (order_id),
  constraint journey_sales_person_fk foreign key (tenant_id, person_id)
    references public.journey_people (tenant_id, id) on delete set null (person_id),
  constraint journey_sales_visitor_fk foreign key (tenant_id, visitor_id)
    references public.journey_visitors (tenant_id, id) on delete set null (visitor_id),
  constraint journey_sales_declared_by_fk foreign key (declared_by) references auth.users (id) on delete set null,
  constraint journey_sales_telefone_formato check (phone_key ~ '^[0-9]{10}$'),
  constraint journey_sales_situacao_valida check (status in ('aberta', 'paga', 'cancelada')),
  constraint journey_sales_situacao_yampi_valida check (yampi_status in ('aberta', 'paga', 'cancelada')),
  constraint journey_sales_valor_valido check (value between 0 and 9999999999.99),
  constraint journey_sales_itens_lista check (jsonb_typeof(items) = 'array'),
  constraint journey_sales_via_valida check (visitor_via in
    ('cadastro', 'chat', 'formulario', 'codigo', 'conversa', 'yampi', 'instagram', 'bling', 'retroativo')),
  constraint journey_sales_declarada_valida check (declared in
    ('instagram', 'google', 'grupo', 'indicacao', 'loja_fisica', 'outro'))
);
comment on table public.journey_sales is
  'Jornada: uma linha por pedido (Bling, Yampi ou lançado à mão). Valor e data do relatório saem de orders. Sem order_id, bling_order_id e yampi_order_id a linha não conta, e journey_clean a leva.';
comment on column public.journey_sales.yampi_status is
  'A situação segundo a Yampi. status segue o Bling, ou a venda lançada à mão, quando a linha tem os dois lados.';
comment on column public.journey_sales.credited_at is
  'Quando o crédito foi calculado. Nulo = falta calcular (nova ou mudada).';
create index if not exists journey_sales_sold_idx on public.journey_sales (tenant_id, sold_at desc);
create index if not exists journey_sales_person_idx
  on public.journey_sales (tenant_id, person_id, sold_at) where person_id is not null;
create index if not exists journey_sales_phone_idx
  on public.journey_sales (tenant_id, phone_key, value) where phone_key is not null;
create index if not exists journey_sales_visitor_idx
  on public.journey_sales (tenant_id, visitor_id) where visitor_id is not null;
create index if not exists journey_sales_yampi_number_idx
  on public.journey_sales (tenant_id, yampi_number) where yampi_number is not null;
create index if not exists journey_sales_store_number_idx
  on public.journey_sales (tenant_id, store_number) where store_number is not null;
create index if not exists journey_sales_sem_credito_idx
  on public.journey_sales (tenant_id, sold_at) where credited_at is null;
create index if not exists journey_sales_detalhe_idx
  on public.journey_sales (tenant_id, sold_at) where detail_pending;

-- 2) Crédito: de onde veio a venda, nos dois modelos.
create table if not exists public.journey_sale_credits (
  tenant_id uuid not null references public.organizations(id) on delete cascade,
  sale_id   uuid not null,
  model     text not null,
  via       text not null,
  certainty text not null,
  visit_id  uuid,
  kind      text,
  channel   text,
  campaign  text,
  adset     text,
  ad        text,
  ad_id     text,
  keyword   text,
  landing   text,
  constraint journey_sale_credits_pkey primary key (sale_id, model),
  constraint journey_sale_credits_sale_fk foreign key (tenant_id, sale_id)
    references public.journey_sales (tenant_id, id) on delete cascade,
  constraint journey_sale_credits_visit_fk foreign key (tenant_id, visit_id)
    references public.journey_visits (tenant_id, id) on delete set null (visit_id),
  constraint journey_sale_credits_modelo_valido check (model in ('ultimo', 'primeiro')),
  constraint journey_sale_credits_via_valida check (via in ('visita', 'recompra', 'grupo', 'declarada', 'nenhuma')),
  constraint journey_sale_credits_certeza_valida check (certainty in ('confirmada', 'telefone', 'declarada', 'nenhuma')),
  constraint journey_sale_credits_tipo_valido check (kind in ('pago', 'organico', 'grupo', 'direto', 'indefinido'))
);
comment on table public.journey_sale_credits is
  'Jornada: a origem de cada venda, por modelo. Fica gravada mesmo depois que a visita vence (visit_id cai para nulo).';
create index if not exists journey_sale_credits_visit_idx
  on public.journey_sale_credits (tenant_id, visit_id) where visit_id is not null;

-- 3) Onde cada tarefa parou.
create table if not exists public.journey_sources (
  tenant_id      uuid not null references public.organizations(id) on delete cascade,
  source         text not null,
  cursor         text,
  last_ok_at     timestamptz,
  last_signal_at timestamptz,
  last_error     text,
  state          jsonb not null default '{}'::jsonb,
  constraint journey_sources_pkey primary key (tenant_id, source),
  constraint journey_sources_fonte_formato check (source ~ '^[a-z][a-z0-9_]{0,39}$'),
  constraint journey_sources_erro_tamanho check (char_length(last_error) <= 500),
  constraint journey_sources_cursor_tamanho check (char_length(cursor) <= 500),
  constraint journey_sources_estado_objeto check (jsonb_typeof(state) = 'object'),
  constraint journey_sources_estado_tamanho check (octet_length(state::text) <= 20000)
);
comment on table public.journey_sources is
  'Jornada: cursor e saúde de cada tarefa (bling, vendas, yampi…) por loja. Sem dado pessoal em coluna nenhuma: a loja lê.';

-- 4) RLS e privilégios, como no J1.
do $$
declare
  v_t text;
begin
  foreach v_t in array array['journey_sales', 'journey_sale_credits', 'journey_sources'] loop
    execute format('alter table public.%I enable row level security', v_t);
    execute format('drop policy if exists %I on public.%I', v_t || '_tenant_read', v_t);
    execute format('create policy %I on public.%I for select to authenticated using (app.has_membership(tenant_id))',
                   v_t || '_tenant_read', v_t);
    execute format('revoke all on public.%I from public, anon, authenticated', v_t);
    execute format('grant select on public.%I to authenticated', v_t);
    execute format('grant all on public.%I to service_role', v_t);
  end loop;
end
$$;

-- 5) A venda saiu de orders. Só mexe na própria linha: apagar uma venda não pode esperar nem falhar por causa da Jornada.
create or replace function public.journey_sales_order_gone()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.credited_at := null;
  new.updated_at := clock_timestamp();
  if new.bling_order_id is null and new.yampi_status is not null then
    new.status := new.yampi_status;
  end if;
  return new;
end;
$$;
revoke all on function public.journey_sales_order_gone() from public, anon, authenticated;
grant execute on function public.journey_sales_order_gone() to service_role;
drop trigger if exists journey_sales_order_gone on public.journey_sales;
create trigger journey_sales_order_gone
  before update of order_id on public.journey_sales
  for each row when (old.order_id is not null and new.order_id is null)
  execute function public.journey_sales_order_gone();

-- 6) Gravar uma venda. p_venda tem o nome das colunas, e campo ausente ou nulo quer dizer "não mexe". A chamada fala por
--    uma fonte: yampi_order_id (Yampi), bling_order_id com ou sem order_id (Bling), ou só order_id (lançada à mão).
--    Linha nova precisa de status, sold_at e value; sem eles a chamada só atualiza o que existe, e devolve nulo quando
--    não há o que atualizar. `sem_pessoa: true` (Bling ou à mão, sem person_id) diz que o pedido não tem cliente: tira a
--    pessoa e o telefone da linha que não tem par na Yampi. Erro de dado sai como 'venda_invalida', sem o conteúdo.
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
       sold_at, paid_at, value, yampi_at, yampi_status, items, visitor_id, visitor_via, detail_pending)
    values (p_tenant, n.order_id, n.bling_order_id, n.yampi_order_id, n.yampi_number, n.store_number, n.person_id,
            n.phone_key, n.status, n.sold_at, n.paid_at, n.value, n.yampi_at, case when v_yampi then n.status end,
            n.items, n.visitor_id, case when n.visitor_id is not null then n.visitor_via end,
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
      -- As duas seguem: o que veio com a Yampi vai com ela. Itens de linha com store_number são do Bling (o detalhe do
      -- pedido traz os dois) e ficam; o visitante só anda se foi a Yampi que disse.
      update public.journey_sales s
         set items = coalesce(case when s.store_number is not null or not v_volta then s.items end,
                              case when v_vai and v_y.store_number is null then v_y.items end),
             (visitor_id, visitor_via) = (
               select x.id, x.via from (values
                 (1, case when not (v_volta and v_a.visitor_via is not distinct from 'yampi') then v_a.visitor_id end, v_a.visitor_via),
                 (2, case when v_vai and v_y.visitor_via = 'yampi' then v_y.visitor_id end, v_y.visitor_via)) as x(n, id, via)
                where x.id is not null order by x.n limit 1),
             credited_at = null, updated_at = clock_timestamp()
       where s.id = v_a.id;
      update public.journey_sales s
         set items = coalesce(case when s.store_number is not null or not v_vai then s.items end,
                              case when v_volta and v_a.store_number is null then v_a.items end),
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
  v_r.items := case when v_yampi and num_nonnulls(v_r.bling_order_id, v_r.order_id) > 0 then coalesce(v_r.items, n.items)
                    else coalesce(n.items, v_r.items) end;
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
           items = v_r.items, visitor_id = v_r.visitor_id, visitor_via = v_r.visitor_via,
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

-- As linhas de orders que ainda não têm venda na Jornada. phone vem como está em orders: só o servidor chama.
create or replace function public.journey_orders_missing(p_tenant uuid, p_desde timestamptz, p_limite int)
returns table (order_id uuid, bling_order_id bigint, phone text, lead_id uuid, value numeric, created_at timestamptz, source text)
language sql
stable
security definer
set search_path = ''
as $$
  select o.id, b.bling_order_id, o.phone, o.lead_id, o.value, o.created_at, o.source
    from public.orders o
    left join public.bling_orders b on b.order_id = o.id and b.tenant_id = o.tenant_id
   where o.tenant_id = p_tenant and o.created_at >= p_desde
     and not exists (select 1 from public.journey_sales s where s.order_id = o.id)
   order by o.created_at, o.id
   limit least(greatest(coalesce(p_limite, 0), 0), 1000);
$$;
comment on function public.journey_orders_missing(uuid, timestamptz, int) is
  'Jornada: vendas de orders desde p_desde ainda sem linha em journey_sales, das mais antigas para as mais novas. Só service_role.';
revoke all on function public.journey_orders_missing(uuid, timestamptz, int) from public, anon, authenticated;
grant execute on function public.journey_orders_missing(uuid, timestamptz, int) to service_role;

-- Grava o crédito calculado em creditos(): [{ sale_id, updated_at, first_purchase, credits: [{ model, via, … }] }]. Venda
-- que mudou depois de lida (updated_at) ou foi esquecida é pulada inteira, e continua na fila. Devolve quantas gravou.
create or replace function public.journey_credit_save(p_tenant uuid, p_creditos jsonb)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_x record;
  v_n integer := 0;
begin
  perform 1 from public.journey_visits v
    where v.tenant_id = p_tenant and v.id in (
      select (c.x ->> 'visit_id')::uuid
        from jsonb_array_elements(p_creditos) as s(x), jsonb_array_elements(s.x -> 'credits') as c(x))
    order by v.id for key share;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('journey_sales:' || p_tenant::text, 0));
  for v_x in
    select * from jsonb_to_recordset(p_creditos) as x(sale_id uuid, updated_at timestamptz, first_purchase boolean, credits jsonb)
     order by x.sale_id
  loop
    update public.journey_sales s set first_purchase = v_x.first_purchase, credited_at = now()
     where s.tenant_id = p_tenant and s.id = v_x.sale_id and s.updated_at = v_x.updated_at and s.forgotten_at is null;
    continue when not found;
    v_n := v_n + 1;
    insert into public.journey_sale_credits as j
      (tenant_id, sale_id, model, via, certainty, visit_id, kind, channel, campaign, adset, ad, ad_id, keyword, landing)
    select p_tenant, v_x.sale_id, c.model, c.via, c.certainty,
           (select v.id from public.journey_visits v where v.tenant_id = p_tenant and v.id = c.visit_id),
           c.kind, c.channel, c.campaign, c.adset, c.ad, c.ad_id, c.keyword, c.landing
      from jsonb_to_recordset(v_x.credits) as c(model text, via text, certainty text, visit_id uuid, kind text, channel text,
             campaign text, adset text, ad text, ad_id text, keyword text, landing text)
    on conflict (sale_id, model) do update
      set via = excluded.via, certainty = excluded.certainty, visit_id = excluded.visit_id, kind = excluded.kind,
          channel = excluded.channel, campaign = excluded.campaign, adset = excluded.adset, ad = excluded.ad,
          ad_id = excluded.ad_id, keyword = excluded.keyword, landing = excluded.landing;
  end loop;
  return v_n;
end;
$$;
comment on function public.journey_credit_save(uuid, jsonb) is
  'Jornada: grava de uma vez o crédito e a primeira compra das vendas; pula a que mudou depois de lida. Só service_role.';
revoke all on function public.journey_credit_save(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.journey_credit_save(uuid, jsonb) to service_role;

-- 7) Juntar, esquecer e limpar, agora com as vendas. Corpo do J1 (20261224120000_jornada_rastro.sql) mais o trecho das
--    vendas em cada uma, e a página parada na faxina. O resto não mudou.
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

  update public.journey_people p
     set first_seen_at = least(p.first_seen_at, s.first_seen_at), lead_id = coalesce(p.lead_id, s.lead_id)
    from public.journey_people s
   where p.tenant_id = p_tenant and p.id = v_fica and s.tenant_id = p_tenant and s.id = v_sai;
  update public.journey_people p set merged_into = v_fica, lead_id = null where p.tenant_id = p_tenant and p.id = v_sai;
  return v_fica;
end;
$$;
comment on function public.journey_merge(uuid, uuid, uuid) is
  'Jornada: a pessoa p_sai passa a ser a p_fica (chaves, visitantes, visitas, vendas) e aponta para ela. Só service_role.';
revoke all on function public.journey_merge(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.journey_merge(uuid, uuid, uuid) to service_role;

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
  perform 1 from public.journey_visits v
    where v.tenant_id = p_tenant and v.person_id = any (v_todas) order by v.id for update;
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
   where v.tenant_id = p_tenant and v.person_id = any (v_todas);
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
  delete from public.journey_keys k where k.tenant_id = p_tenant and k.person_id = any (v_todas);
  delete from public.journey_people p where p.tenant_id = p_tenant and p.id = any (v_todas);
  return true;
end;
$$;
comment on function public.journey_forget(uuid, uuid) is
  'Jornada: apaga a pessoa e as chaves dela e solta as visitas e as vendas (o valor e a origem ficam). Falso quando ela não existe nesta loja. Só service_role.';
revoke all on function public.journey_forget(uuid, uuid) from public, anon, authenticated;
grant execute on function public.journey_forget(uuid, uuid) to service_role;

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
  v_ate_pagina timestamptz;
  v_ate_evento timestamptz;
  v_ate_visita timestamptz;
begin
  if coalesce(p_dias_evento, 0) < 1 or coalesce(p_dias_visita, 0) < 1 or coalesce(p_limite, 0) < 1 then
    raise exception 'prazo_invalido';
  end if;
  -- Uma faxina por vez: duas se travariam (uma apaga o evento, a outra apaga a visita, que leva o evento junto).
  if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended('journey_clean', 0)) then
    return jsonb_build_object('eventos', 0, 'visitas', 0, 'visitantes', 0, 'vendas', 0, 'paginas', 0);
  end if;
  v_ate_evento := now() - make_interval(days => p_dias_evento);
  v_ate_visita := now() - make_interval(days => p_dias_visita);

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
  end loop;

  return jsonb_build_object('eventos', v_eventos, 'visitas', v_visitas, 'visitantes', v_visitantes,
                            'vendas', v_vendas, 'paginas', v_paginas);
end;
$$;
comment on function public.journey_clean(int, int, int) is
  'Jornada: apaga evento e visita vencidos e o visitante que ficou sem visita, menos o de quem respondeu "só medir"; a venda sem nenhum id e a página achada que ninguém visita. Só service_role (cron).';
revoke all on function public.journey_clean(int, int, int) from public, anon, authenticated;
grant execute on function public.journey_clean(int, int, int) to service_role;
