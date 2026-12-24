-- 2026-12-25: Jornada, C3: públicos (contrato em "Públicos (C3 a C5)" de
-- docs/superpowers/plans/2026-12-23-jornada-entregas-3-e-4.md).
--
-- Listas que a loja pode mandar à Meta e ao Google. Nasce desligado: sem audience_syncs.enabled nada é criado nem mandado.
-- Nenhum telefone ou e-mail aqui, só hash. Quem está no grupo e não é pessoa da Jornada entra pelo hash da chave do telefone.
--
-- A linha de audience_members nasce ANTES do envio (sent_at nulo): se a rodada morre depois de a plataforma aceitar, quem for
-- esquecida ainda tem de onde sair. Quem sai vira linha em audience_removals na mesma transação.
--
-- Ordem das travas: a do V1 e a da fila de conversões, com a dos públicos (uma consultiva por loja, 'audiences:<loja>') no fim.
--
-- Idempotente. O drift não vê RLS, ACL, CHECK, índice nem corpo de função: conferir com infra/tests/jornada-publicos-check.sql.

-- 1) As listas.
create table if not exists public.audiences (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.organizations(id) on delete cascade,
  preset        text,
  name          text not null,
  rule          jsonb not null,
  use           text not null,
  active        boolean not null default true,
  people_count  integer,
  allowed_count integer,
  counted_at    timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint audiences_tenant_id_id_key unique (tenant_id, id),
  constraint audiences_pronta_key unique (tenant_id, preset),
  constraint audiences_pronta_formato check (preset ~ '^[a-z][a-z0-9_]{0,39}$'),
  constraint audiences_nome_tamanho check (char_length(name) between 1 and 80),
  constraint audiences_uso_valido check (use in ('parecidas', 'volta', 'fora')),
  constraint audiences_regra_objeto check (jsonb_typeof(rule) = 'object' and octet_length(rule::text) <= 1000),
  constraint audiences_contagem_valida check (people_count >= 0 and allowed_count between 0 and people_count)
);
comment on table public.audiences is
  'Jornada: as listas da loja. people_count = quem cumpre a regra; allowed_count = quem, além disso, pode sair (podeSair) e tem telefone ou e-mail. Só service_role.';
comment on column public.audiences.preset is 'A lista pronta que ela é (lib/jornada/publicos/regra.ts). Nulo = montada pela loja.';

-- 2) A lista em cada plataforma. Apagar uma lista que já saiu é recusado: antes, as pessoas dela têm de sair de lá.
create table if not exists public.audience_syncs (
  tenant_id   uuid not null references public.organizations(id) on delete cascade,
  audience_id uuid not null,
  platform    text not null,
  enabled     boolean not null default false,
  enabled_at  timestamptz,
  enabled_by  uuid,
  external_id text,
  account_ref text,
  list_key    uuid not null default gen_random_uuid(),
  status      text,
  usage       text,
  matched_pct integer,
  synced_at   timestamptz,
  last_ok_at  timestamptz,
  last_error  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint audience_syncs_pkey primary key (audience_id, platform),
  constraint audience_syncs_audience_fk foreign key (tenant_id, audience_id) references public.audiences (tenant_id, id),
  constraint audience_syncs_enabled_by_fk foreign key (enabled_by) references auth.users (id) on delete set null,
  constraint audience_syncs_plataforma_valida check (platform in ('meta', 'google')),
  constraint audience_syncs_situacao_valida check (status in ('pequena', 'enviando', 'pronta', 'erro')),
  constraint audience_syncs_uso_valido check (usage in ('so_excluir', 'completo')),
  constraint audience_syncs_casados_valido check (matched_pct between 0 and 100),
  constraint audience_syncs_lista_tamanho check (char_length(external_id) between 1 and 100),
  constraint audience_syncs_conta_tamanho check (char_length(account_ref) between 1 and 100),
  constraint audience_syncs_erro_tamanho check (char_length(last_error) <= 200)
);
comment on table public.audience_syncs is
  'Jornada: a lista em cada plataforma. enabled falso = ninguém entra; quem já está lá ainda sai. Só service_role.';
comment on column public.audience_syncs.usage is
  'O que a conta pode fazer com a lista: so_excluir (observar e excluir) ou completo. Nulo = não sabemos.';
comment on column public.audience_syncs.matched_pct is 'O piso da faixa que a plataforma informou, nunca um número exato.';
comment on column public.audience_syncs.list_key is 'Vai no nome da lista na plataforma. Lista nova, chave nova.';
create index if not exists audience_syncs_tenant_idx on public.audience_syncs (tenant_id, audience_id);
create index if not exists audience_syncs_enabled_by_idx on public.audience_syncs (enabled_by) where enabled_by is not null;

-- 3) Quem foi mandado.
create table if not exists public.audience_members (
  tenant_id   uuid not null references public.organizations(id) on delete cascade,
  audience_id uuid not null,
  platform    text not null,
  member      text not null,
  person_id   uuid,
  sent_hashes text[] not null,
  sent_at     timestamptz,
  request_id  text,
  request_index integer,
  constraint audience_members_pkey primary key (audience_id, platform, member),
  constraint audience_members_audience_fk foreign key (tenant_id, audience_id) references public.audiences (tenant_id, id),
  constraint audience_members_person_fk foreign key (tenant_id, person_id)
    references public.journey_people (tenant_id, id) on delete set null (person_id),
  constraint audience_members_plataforma_valida check (platform in ('meta', 'google')),
  constraint audience_members_membro_formato check
    (member ~ '^([0-9a-f]{64}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'),
  constraint audience_members_so_hash check
    (cardinality(sent_hashes) between 1 and 100 and array_to_string(sent_hashes, ' ', '?') ~ '^(ph|em):[0-9a-f]{64}( (ph|em):[0-9a-f]{64})*$'),
  constraint audience_members_pedido_tamanho check (char_length(request_id) between 1 and 200)
);
comment on table public.audience_members is
  'Jornada: quem foi mandado a cada lista, e com que hashes (ph: telefone, em: e-mail). sent_at nulo = pode ter ido, vai de novo. Só service_role.';
comment on column public.audience_members.member is
  'A pessoa da Jornada, ou o hash da chave do telefone (audience_member_key) de quem está no grupo e ainda não é pessoa.';
create index if not exists audience_members_person_idx
  on public.audience_members (tenant_id, person_id) where person_id is not null;
create index if not exists audience_members_pedido_idx
  on public.audience_members (tenant_id, request_id) where request_id is not null;

-- 4) Quem tem de sair. A linha só some 7 dias depois de a plataforma confirmar.
create table if not exists public.audience_removals (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.organizations(id) on delete cascade,
  audience_id   uuid not null,
  platform      text not null,
  hashes        text[] not null,
  asked_at      timestamptz not null default now(),
  sent_at       timestamptz,
  done_at       timestamptz,
  attempts      integer not null default 0,
  request_id    text,
  request_index integer,
  wait_request  text,
  last_error    text,
  constraint audience_removals_audience_fk foreign key (tenant_id, audience_id) references public.audiences (tenant_id, id),
  constraint audience_removals_plataforma_valida check (platform in ('meta', 'google')),
  constraint audience_removals_so_hash check
    (cardinality(hashes) between 1 and 10 and array_to_string(hashes, ' ', '?') ~ '^(ph|em):[0-9a-f]{64}( (ph|em):[0-9a-f]{64})*$'),
  constraint audience_removals_erro_tamanho check (char_length(last_error) <= 200)
);
comment on table public.audience_removals is
  'Jornada: quem tem de sair de cada lista na plataforma. Sem ligação com a pessoa: ela pode já ter sido apagada. Só service_role.';
comment on column public.audience_removals.wait_request is
  'O pedido de entrada dela ainda sem resultado: a saída só vai depois, senão a entrada poderia ser processada por último.';
create index if not exists audience_removals_abertas_idx
  on public.audience_removals (tenant_id, audience_id, platform, asked_at) where done_at is null;
create index if not exists audience_removals_feitas_idx
  on public.audience_removals (tenant_id, done_at) where done_at is not null;
create index if not exists audience_removals_audience_idx on public.audience_removals (tenant_id, audience_id);

-- 5) Quem pediu para ser esquecida e continua no grupo: sem isto, voltaria no dia seguinte como "só telefone".
create table if not exists public.audience_blocks (
  tenant_id  uuid not null references public.organizations(id) on delete cascade,
  member     text not null,
  created_at timestamptz not null default now(),
  constraint audience_blocks_pkey primary key (tenant_id, member),
  constraint audience_blocks_membro_formato check (member ~ '^[0-9a-f]{64}$')
);
comment on table public.audience_blocks is
  'Jornada: o hash da chave do telefone de quem pediu para ser esquecida. Só impede de entrar em lista como participante de grupo. Só service_role.';

alter table public.audiences enable row level security;
alter table public.audience_syncs enable row level security;
alter table public.audience_members enable row level security;
alter table public.audience_removals enable row level security;
alter table public.audience_blocks enable row level security;
revoke all on public.audiences, public.audience_syncs, public.audience_members, public.audience_removals, public.audience_blocks
  from public, anon, authenticated;
grant all on public.audiences, public.audience_syncs, public.audience_members, public.audience_removals, public.audience_blocks
  to service_role;

-- 6) O telefone de quem não é pessoa, em hash. A loja entra na conta: o mesmo telefone não se reconhece entre lojas.
create or replace function public.audience_member_key(p_tenant uuid, p_telefone text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select encode(sha256((p_tenant::text || ':' || p_telefone)::bytea), 'hex');
$$;
comment on function public.audience_member_key(uuid, text) is
  'Jornada: o member de audience_members para um telefone (phone_key) que não é de pessoa nenhuma. Só service_role.';
revoke all on function public.audience_member_key(uuid, text) from public, anon, authenticated;
grant execute on function public.audience_member_key(uuid, text) to service_role;

-- 7) A única definição de cada lista. Uma linha por gente: a pessoa, ou, na base no_grupo, a chave do telefone de quem ainda não
--    é pessoa. Aqui não se pergunta se ela pode sair: isso é de podeSair, no app.
--    "Comprou" é o mesmo da ficha da pessoa (journey_person): pedido na Girumo, ou Yampi paga em loja sem Bling.
create or replace function public.audience_people(p_tenant uuid, p_regra jsonb)
returns table (person_id uuid, telefone text)
language plpgsql
stable
security definer
rows 5000
set search_path = ''
set jit = off
set enable_nestloop = off
set plan_cache_mode = force_custom_plan
as $$
#variable_conflict use_column
declare
  c_fuso  constant text := 'America/Sao_Paulo';
  v_base  constant text := p_regra ->> 'base';
  v_dias  integer;
  v_valor numeric;
  v_desde timestamptz;
  v_bling boolean;
  v_funil constant text := nullif(p_regra ->> 'funil', 'todos');
  v_produto constant text := p_regra ->> 'produto';
  v_paginas text[];
begin
  if p_tenant is null or v_base is null
     or v_base not in ('pagou', 'acima_de', 'contato_sem_compra', 'sacola', 'sumiu', 'no_grupo', 'fora_do_perfil', 'viu_produto', 'frete')
     or coalesce(p_regra ->> 'dias', '') !~ '^[0-9]{1,3}$'
     or (v_base = 'acima_de') <> (p_regra ? 'valor')
     or (p_regra ? 'valor' and jsonb_typeof(p_regra -> 'valor') <> 'number')
     or (v_produto is not null and v_base not in ('viu_produto', 'sacola'))
     or (v_funil is not null and v_base = 'no_grupo') then
    raise exception 'regra_invalida';
  end if;
  v_dias := (p_regra ->> 'dias')::integer;
  if v_dias not between 1 and 365 then raise exception 'regra_invalida'; end if;
  v_valor := (p_regra ->> 'valor')::numeric;
  v_desde := now() - make_interval(days => v_dias);

  if v_base = 'no_grupo' then
    -- Quem está no grupo na última leitura DELE: lib/groups/participantes-de-hoje.ts, com a mesma folga de uma hora.
    return query
    with ultima as (
      -- Só grupo que a loja administra: o que ela deixou de administrar sai de groups, e os participantes dele ficam.
      select g.whatsapp_group_id, max(g.last_seen_at) as em
        from public.group_participants g
        join public.groups r on r.tenant_id = p_tenant and r.whatsapp_group_id = g.whatsapp_group_id and r.is_admin
       where g.tenant_id = p_tenant group by g.whatsapp_group_id
    ), fones as materialized (
      -- O mesmo de phone_key, sem as três trocas de texto por linha: são dezenas de milhares.
      select left(l.numero, 2) || right(l.numero, 8) as chave
        from (select substring(g.phone from '^\+?55([1-9][0-9]{9,10})(?:@|$)') as numero, g.is_admin
                from public.group_participants g
                join ultima u on u.whatsapp_group_id = g.whatsapp_group_id
               where g.tenant_id = p_tenant and g.last_seen_at >= u.em - interval '1 hour') l
       -- Só número do Brasil: o de fora daria a chave de outra pessoa.
       where l.numero is not null
       group by 1
      having not bool_or(l.is_admin)
    ), proprios as (
      select unnest(s.own_keys) as chave from public.journey_sites s where s.tenant_id = p_tenant
      union
      select public.phone_key(i.phone) from public.instances i where i.tenant_id = p_tenant and i.phone is not null
    )
    select distinct k.person_id, case when k.person_id is null then f.chave end
      from fones f
      left join public.journey_keys k on k.tenant_id = p_tenant and k.kind = 'telefone' and k.value = f.chave
     where k.shared is not true
       and not exists (select 1 from proprios p where p.chave = f.chave)
       and (k.person_id is not null or (
         not exists (select 1 from public.site_captures c
                      where c.tenant_id = p_tenant and c.phone_key = f.chave and c.forgotten_at is not null)
         and not exists (select 1 from public.audience_blocks b
                          where b.tenant_id = p_tenant and b.member = public.audience_member_key(p_tenant, f.chave))));
    return;
  end if;

  v_bling := exists (select 1 from public.bling_connections b where b.tenant_id = p_tenant and b.status = 'ativa');
  if v_funil is not null then
    v_paginas := array(select r.pagina from public.journey_rel_pages(p_tenant) r where r.funil = v_funil);
  end if;

  return query
  with compras as materialized (
    select s.person_id, coalesce(o.created_at, s.sold_at) as em, coalesce(o.value, s.value) as valor,
           (coalesce(o.created_at, s.sold_at) at time zone c_fuso)::date as dia
      from public.journey_sales s
      left join public.orders o on o.id = s.order_id and o.tenant_id = p_tenant
     where s.tenant_id = p_tenant and s.person_id is not null and s.forgotten_at is null and s.status <> 'cancelada'
       and v_base in ('pagou', 'acima_de', 'sumiu', 'contato_sem_compra', 'sacola')
       and (o.id is not null
            or (s.status = 'paga' and s.bling_order_id is null and s.yampi_order_id is not null and not v_bling))
  ), sinais as (
    -- Deixou contato: na visita, ou num cadastro que não ficou ligado a visita nenhuma.
    select v.person_id, v.contact_at as em from public.journey_visits v
     where v_base = 'contato_sem_compra' and v.tenant_id = p_tenant and v.person_id is not null and v.contact_at > v_desde
    union all
    select k.person_id, c.created_at from public.site_captures c
      join public.journey_keys k on k.tenant_id = p_tenant and k.kind = 'telefone' and k.value = c.phone_key and not k.shared
     where v_base = 'contato_sem_compra' and c.tenant_id = p_tenant and c.created_at > v_desde and c.forgotten_at is null
    union all
    select v.person_id, greatest(v.cart_at, v.checkout_at) from public.journey_visits v
     where v_base = 'sacola' and v_produto is null and v.tenant_id = p_tenant and v.person_id is not null
       and greatest(v.cart_at, v.checkout_at) > v_desde
    union all
    select v.person_id, e.at from public.journey_events e
      join public.journey_visits v on v.tenant_id = p_tenant and v.id = e.visit_id
     where v_base = 'sacola' and v_produto is not null and e.tenant_id = p_tenant and e.kind = 'sacola' and e.product = v_produto
       and e.at > v_desde and v.person_id is not null
  ), dentro as (
    select c.person_id from compras c
     where v_base in ('pagou', 'acima_de') and c.em > v_desde and (v_valor is null or c.valor >= v_valor)
    union
    select c.person_id from compras c where v_base = 'sumiu' group by c.person_id having max(c.em) <= v_desde
    union
    -- Comprou no mesmo dia, ou depois: já não é "sem compra". Por dia, porque a venda do Bling não tem hora.
    select s.person_id from (select x.person_id, (max(x.em) at time zone c_fuso)::date as dia from sinais x group by x.person_id) s
      left join (select c.person_id, max(c.dia) as dia from compras c group by c.person_id) c on c.person_id = s.person_id
     where c.dia is null or c.dia < s.dia
    union
    -- O chat grava um evento na visita com a chave que sai do id da conversa (lib/jornada/contatos.ts).
    select v.person_id from public.chat_sessions h
      join public.journey_events e on e.tenant_id = p_tenant
       and e.event_key = left(encode(sha256(('chat:' || h.id::text)::bytea), 'hex'), 16)
      join public.journey_visits v on v.tenant_id = p_tenant and v.id = e.visit_id
     where v_base = 'fora_do_perfil' and h.tenant_id = p_tenant and h.status = 'desqualificado' and h.forgotten_at is null
       and h.created_at > v_desde and e.kind = 'chat' and v.person_id is not null
    union
    select v.person_id from public.journey_events e
      join public.journey_visits v on v.tenant_id = p_tenant and v.id = e.visit_id
     where v_base = 'viu_produto' and e.tenant_id = p_tenant and e.kind = 'produto' and e.at > v_desde
       and (v_produto is null or e.product = v_produto) and v.person_id is not null
    union
    select v.person_id from public.journey_visits v
     where v_base = 'frete' and v.tenant_id = p_tenant and v.last_at > v_desde and 'frete' = any (v.did) and v.person_id is not null
  )
  select d.person_id, null::text from dentro d
   where v_funil is null or d.person_id in (
     select v.person_id from public.journey_visits v
      where v.tenant_id = p_tenant and v.person_id is not null and v.last_at > v_desde and v.pages && v_paginas);
end;
$$;
comment on function public.audience_people(uuid, jsonb) is
  'Jornada: quem cumpre a regra de uma lista. Uma linha por gente; telefone (phone_key) só de quem está no grupo e não é pessoa. Só service_role.';
revoke all on function public.audience_people(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.audience_people(uuid, jsonb) to service_role;

-- 8) Peças internas. Quem chama já está com a trava da loja.
--    Um membro que passa a ser outro (telefone que virou pessoa, pessoa que foi juntada): os dois já foram mandados, e a
--    lista lá fora não muda.
create or replace function public.audience_move(p_tenant uuid, p_audience uuid, p_platform text, p_de text, p_para uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  with sai as (
    delete from public.audience_members m
     where m.tenant_id = p_tenant and m.audience_id = p_audience and m.platform = p_platform and m.member = p_de and p_de <> p_para::text
    returning m.*)
  insert into public.audience_members as m (tenant_id, audience_id, platform, member, person_id, sent_hashes, sent_at, request_id)
  select s.tenant_id, s.audience_id, s.platform, p_para::text, p_para, s.sent_hashes, s.sent_at, s.request_id from sai s
  on conflict (audience_id, platform, member) do update
     set sent_hashes = array(select distinct h.x from unnest(m.sent_hashes || excluded.sent_hashes) as h(x) order by 1),
         sent_at = case when m.sent_at is null or excluded.sent_at is null then null else least(m.sent_at, excluded.sent_at) end,
         -- Dois pedidos no ar: quem for tirada espera o que foi por último.
         request_id = case when m.request_id is null or excluded.request_id = 'indo'
                             or (m.request_id <> 'indo' and excluded.request_id is not null and excluded.sent_at > m.sent_at)
                           then excluded.request_id else m.request_id end,
         request_index = null;
$$;
comment on function public.audience_move(uuid, uuid, text, text, uuid) is
  'Jornada: o membro passa a ser a pessoa p_para, com o que já foi mandado dos dois. Só service_role.';
revoke all on function public.audience_move(uuid, uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.audience_move(uuid, uuid, text, text, uuid) to service_role;

--    Tirar: a remoção entra na fila antes de a linha sumir. O hash que outro membro da mesma lista ainda usa não é tirado.
--    Dez por linha: é o teto de identificadores por pessoa num pedido.
create or replace function public.audience_drop(p_tenant uuid, p_audience uuid, p_platform text, p_members text[])
returns integer
language plpgsql
volatile
security definer
set search_path = ''
set jit = off
set enable_nestloop = off
as $$
declare
  v_n integer;
begin
  if coalesce(cardinality(p_members), 0) = 0 then return 0; end if;
  with saem as materialized (
    select m.member, m.request_id, h.x as hash
      from public.audience_members m cross join lateral unnest(m.sent_hashes) as h(x)
     where m.tenant_id = p_tenant and m.audience_id = p_audience and m.platform = p_platform
       and m.member in (select x.id from unnest(p_members) as x(id))
  ), ficam as materialized (
    select h.x as hash
      from public.audience_members m cross join lateral unnest(m.sent_hashes) as h(x)
     where m.tenant_id = p_tenant and m.audience_id = p_audience and m.platform = p_platform
       and not exists (select 1 from unnest(p_members) as x(id) where x.id = m.member)
  ), numeradas as (
    select s.*, (row_number() over (partition by s.member order by s.hash desc) - 1) / 10 as bloco
      from saem s where not exists (select 1 from ficam f where f.hash = s.hash)
  )
  insert into public.audience_removals (tenant_id, audience_id, platform, hashes, wait_request)
  select p_tenant, p_audience, p_platform, array_agg(n.hash order by n.hash desc), max(n.request_id)
    from numeradas n group by n.member, n.bloco;
  delete from public.audience_members m using (select distinct x.id from unnest(p_members) as x(id)) s
   where m.tenant_id = p_tenant and m.audience_id = p_audience and m.platform = p_platform and m.member = s.id;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
comment on function public.audience_drop(uuid, uuid, text, text[]) is
  'Jornada: tira membros de uma lista e põe na fila a saída deles na plataforma. Só service_role.';
revoke all on function public.audience_drop(uuid, uuid, text, text[]) from public, anon, authenticated;
grant execute on function public.audience_drop(uuid, uuid, text, text[]) to service_role;

-- 9) Uma página da lista, por member: quem cumpre a regra, com os fatos que podeSair pede, e quem já foi mandado, mesmo que
--    não cumpra mais. p_platform nulo = só contar. Vem num jsonb só: o PostgREST corta em 1.000 linhas.
--    m membro · d dentro da regra · t telefones (phone_key) · e e-mails em hash · x descadastrada · s disse "só medir" em algum
--    navegador · v visitou · c versões do aviso em que disse "pode" · h o que já foi mandado · q quando.
create or replace function public.audience_page(p_tenant uuid, p_audience uuid, p_platform text, p_depois text, p_limite integer)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set jit = off
set enable_nestloop = off
set plan_cache_mode = force_custom_plan
as $$
declare
  v_regra jsonb;
  v_todos jsonb;
begin
  if coalesce(p_limite, 0) not between 1 and 10000 then raise exception 'pedido_invalido'; end if;
  select a.rule into v_regra from public.audiences a where a.tenant_id = p_tenant and a.id = p_audience;
  if not found then raise exception 'lista_nao_encontrada'; end if;

  if p_platform is not null then
    -- Quem era só telefone e virou pessoa troca de chave, e não sai nem entra de novo. Em toda página: pode virar no meio.
    -- Num comando só: a loja que importa o Bling com a lista ligada troca milhares de uma vez.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('audiences:' || p_tenant::text, 0));
    with donas as materialized (
      select k.person_id, public.audience_member_key(p_tenant, k.value) as member
        from public.journey_keys k where k.tenant_id = p_tenant and k.kind = 'telefone' and not k.shared
    ), viram as (
      delete from public.audience_members m using donas d
       where m.tenant_id = p_tenant and m.audience_id = p_audience and m.platform = p_platform and m.person_id is null and m.member = d.member
      returning d.person_id as pessoa, m.sent_hashes, m.sent_at, m.request_id, m.request_index
    ), juntas as (
      select v.pessoa, array_agg(distinct h.x order by h.x) as hashes,
             case when bool_and(v.sent_at is not null) then min(v.sent_at) end as sent_at,
             (array_agg(v.request_id order by v.request_id = 'indo' desc nulls last, v.sent_at desc))[1] as request_id
        from viram v cross join lateral unnest(v.sent_hashes) as h(x) group by v.pessoa
    )
    insert into public.audience_members as m (tenant_id, audience_id, platform, member, person_id, sent_hashes, sent_at, request_id)
    select p_tenant, p_audience, p_platform, j.pessoa::text, j.pessoa, j.hashes, j.sent_at, j.request_id from juntas j
    on conflict (audience_id, platform, member) do update
       set sent_hashes = array(select distinct h.x from unnest(m.sent_hashes || excluded.sent_hashes) as h(x) order by 1),
           sent_at = case when m.sent_at is null or excluded.sent_at is null then null else least(m.sent_at, excluded.sent_at) end,
           request_id = coalesce(m.request_id, excluded.request_id), request_index = null;
  end if;

  with regra as materialized (
    select coalesce(a.person_id::text, public.audience_member_key(p_tenant, a.telefone)) collate "C" as member, a.person_id, a.telefone
      from public.audience_people(p_tenant, v_regra) a
  ), mandados as materialized (
    select m.member collate "C" as member, m.sent_hashes, m.sent_at
      from public.audience_members m
     where m.tenant_id = p_tenant and m.audience_id = p_audience and m.platform = p_platform
  ), pagina as materialized (
    select coalesce(r.member, m.member) as member, r.member is not null as dentro, r.person_id, r.telefone, m.sent_hashes, m.sent_at
      from regra r full join mandados m on m.member = r.member
     where coalesce(r.member, m.member) > coalesce(p_depois, '')
     order by 1 limit p_limite
  ), proprios as (
    select unnest(s.own_keys) as chave from public.journey_sites s where s.tenant_id = p_tenant
    union
    select public.phone_key(i.phone) from public.instances i where i.tenant_id = p_tenant and i.phone is not null
  ), fora as (
    select distinct public.phone_key(o.phone) as chave from public.optouts o where o.tenant_id = p_tenant
  ), chaves as (
    select k.person_id,
           array_agg(k.value order by k.value) filter (where k.kind = 'telefone' and not k.shared and p.chave is null) as t,
           array_agg(k.value order by k.value) filter (where k.kind = 'email' and not k.shared) as e,
           bool_or(k.kind = 'telefone' and f.chave is not null) as x
      from public.journey_keys k
      join pagina g on g.person_id = k.person_id
      left join proprios p on p.chave = k.value and k.kind = 'telefone'
      left join fora f on f.chave = k.value and k.kind = 'telefone'
     where k.tenant_id = p_tenant and k.kind in ('telefone', 'email')
     group by k.person_id
  ), visitas as (
    -- O navegador pode hoje ser de outra pessoa: o "só medir" dito nele vale para ela também.
    select v.person_id, bool_or(v.consent = 'so_medir' or n.consent = 'so_medir') as s
      from public.journey_visits v
      join pagina g on g.person_id = v.person_id
      join public.journey_visitors n on n.tenant_id = p_tenant and n.id = v.visitor_id
     where v.tenant_id = p_tenant group by v.person_id
  ), navegadores as (
    select n.person_id, bool_or(n.consent = 'so_medir') as s,
           array_agg(distinct n.consent_version) filter (where n.consent = 'pode' and n.consent_version is not null) as c
      from public.journey_visitors n
      join pagina g on g.person_id = n.person_id
     where n.tenant_id = p_tenant group by n.person_id
  )
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'm', g.member, 'd', g.dentro,
           't', case when g.telefone is not null then array[g.telefone] else c.t end, 'e', c.e,
           'x', case when c.x or f.chave is not null then true end,
           's', case when v.s or n.s then true end,
           'v', case when v.person_id is not null or n.person_id is not null then true end,
           'c', n.c, 'h', g.sent_hashes, 'q', g.sent_at)) order by g.member)
    into v_todos
    from pagina g
    left join chaves c on c.person_id = g.person_id
    left join visitas v on v.person_id = g.person_id
    left join navegadores n on n.person_id = g.person_id
    left join fora f on f.chave = g.telefone;
  return coalesce(v_todos, '[]'::jsonb);
end;
$$;
comment on function public.audience_page(uuid, uuid, text, text, integer) is
  'Jornada: uma página de uma lista (quem cumpre a regra e quem já foi mandado) com os fatos de podeSair. Traz a chave do telefone: não sai do servidor. Só service_role.';
revoke all on function public.audience_page(uuid, uuid, text, text, integer) from public, anon, authenticated;
grant execute on function public.audience_page(uuid, uuid, text, text, integer) to service_role;

-- 10) O que muda na lista: quem sai vira remoção, e quem entra fica escrito antes de ser mandado. Devolve quem pode ir.
--     p_entram: [{ "m": membro, "h": [hashes] }]. Não vai: a pessoa apagada ou juntada no meio, o telefone esquecido no meio,
--     e quem ainda tem uma saída sem confirmação (volta quando ela for confirmada).
--     request_id 'indo' = o pedido pode estar no ar. Quem é tirada nessa hora leva a marca para wait_request, e espera.
create or replace function public.audience_apply(p_tenant uuid, p_audience uuid, p_platform text, p_lista text, p_entram jsonb, p_saem text[])
returns text[]
language plpgsql
volatile
security definer
set search_path = ''
set jit = off
set enable_nestloop = off
as $$
declare
  v_vao    text[];
  v_ligada boolean;
begin
  if jsonb_typeof(p_entram) is distinct from 'array' then raise exception 'pedido_invalido'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('audiences:' || p_tenant::text, 0));
  -- A lista ainda é a mesma? A conta pode ter sido trocada no meio.
  select y.enabled into v_ligada from public.audience_syncs y
   where y.tenant_id = p_tenant and y.audience_id = p_audience and y.platform = p_platform and y.external_id = p_lista;
  if not found then raise exception 'lista_trocada'; end if;
  perform public.audience_drop(p_tenant, p_audience, p_platform, p_saem);
  -- A loja desligou no meio da rodada: ninguém mais entra.
  if not v_ligada then return '{}'; end if;

  with entram as materialized (
    select x.m, x.h, case when x.m ~ '-' then x.m::uuid end as pessoa
      from jsonb_to_recordset(p_entram) as x(m text, h text[])
  ), vivas as materialized (
    select p.id from public.journey_people p
     where p.tenant_id = p_tenant and p.merged_into is null and p.id in (select e.pessoa from entram e)
     for key share skip locked
  ), pedidos as materialized (
    select e.m, h.x as hash from entram e cross join lateral unnest(e.h) as h(x)
  ), saindo as materialized (
    select distinct r.x as hash from public.audience_removals q cross join lateral unnest(q.hashes) as r(x)
     where q.tenant_id = p_tenant and q.audience_id = p_audience and q.platform = p_platform and q.done_at is null
  ), presas as materialized (
    select distinct p.m from pedidos p join saindo s on s.hash = p.hash
  ), postas as (
    insert into public.audience_members as m (tenant_id, audience_id, platform, member, person_id, sent_hashes, request_id)
    select p_tenant, p_audience, p_platform, e.m, e.pessoa, e.h, 'indo'
      from entram e
     where not exists (select 1 from presas s where s.m = e.m)
       and case when e.pessoa is not null then e.pessoa in (select v.id from vivas v)
                else e.m not in (select b.member from public.audience_blocks b where b.tenant_id = p_tenant) end
    on conflict (audience_id, platform, member) do update
       set sent_hashes = excluded.sent_hashes,
           sent_at = case when m.sent_hashes @> excluded.sent_hashes then m.sent_at end,
           request_id = excluded.request_id, request_index = null
    returning m.member)
  select array_agg(p.member) into v_vao from postas p;
  return coalesce(v_vao, '{}');
end;
$$;
comment on function public.audience_apply(uuid, uuid, text, text, jsonb, text[]) is
  'Jornada: grava quem entra e quem sai de uma lista, antes do envio. Devolve quem pode ser mandado. Só service_role.';
revoke all on function public.audience_apply(uuid, uuid, text, text, jsonb, text[]) from public, anon, authenticated;
grant execute on function public.audience_apply(uuid, uuid, text, text, jsonb, text[]) to service_role;

-- 11) A plataforma aceitou o pedido. Quem saiu enquanto ele ia espera o resultado dele antes de ser tirada.
create or replace function public.audience_sent(p_tenant uuid, p_audience uuid, p_platform text, p_members text[], p_pedido text)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('audiences:' || p_tenant::text, 0));
  update public.audience_members m set sent_at = now(), request_id = p_pedido, request_index = x.i - 1
    from unnest(p_members) with ordinality as x(id, i)
   where m.tenant_id = p_tenant and m.audience_id = p_audience and m.platform = p_platform and m.member = x.id;
  get diagnostics v_n = row_count;
  update public.audience_removals r set wait_request = p_pedido
   where r.tenant_id = p_tenant and r.audience_id = p_audience and r.platform = p_platform and r.done_at is null and r.wait_request = 'indo';
  return v_n;
end;
$$;
comment on function public.audience_sent(uuid, uuid, text, text[], text) is
  'Jornada: marca como mandados os membros de um pedido aceito, na ordem em que estavam nele. Só service_role.';
revoke all on function public.audience_sent(uuid, uuid, text, text[], text) from public, anon, authenticated;
grant execute on function public.audience_sent(uuid, uuid, text, text[], text) to service_role;

create or replace function public.audience_removals_sent(p_tenant uuid, p_ids uuid[], p_pedido text)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('audiences:' || p_tenant::text, 0));
  update public.audience_removals r
     set request_id = p_pedido, request_index = x.i - 1, sent_at = now(), attempts = r.attempts + 1, last_error = null
    from unnest(p_ids) with ordinality as x(id, i)
   where r.tenant_id = p_tenant and r.id = x.id and r.done_at is null;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
comment on function public.audience_removals_sent(uuid, uuid[], text) is
  'Jornada: as saídas que foram num pedido aceito, na ordem em que estavam nele. Só service_role.';
revoke all on function public.audience_removals_sent(uuid, uuid[], text) from public, anon, authenticated;
grant execute on function public.audience_removals_sent(uuid, uuid[], text) to service_role;

-- 12) Os pedidos ainda sem resultado, e o que o resultado muda. "Aceito" não é "processado".
create or replace function public.audience_requests(p_tenant uuid, p_platform text)
returns table (audience_id uuid, request_id text, entrada boolean, sent_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select q.audience_id, q.request_id, q.entrada, min(q.sent_at) from (
    select m.audience_id, m.request_id, true as entrada, m.sent_at from public.audience_members m
     where m.tenant_id = p_tenant and m.platform = p_platform and m.request_id is not null
    union all
    -- Todos os membros do pedido já saíram, e as saídas ainda esperam por ele.
    select r.audience_id, r.wait_request, true, r.asked_at from public.audience_removals r
     where r.tenant_id = p_tenant and r.platform = p_platform and r.done_at is null and r.wait_request is not null
    union all
    select r.audience_id, r.request_id, false, r.sent_at from public.audience_removals r
     where r.tenant_id = p_tenant and r.platform = p_platform and r.done_at is null and r.request_id is not null) q
   group by 1, 2, 3 order by 4, 2 limit 200;
$$;
comment on function public.audience_requests(uuid, text) is 'Jornada: pedidos de público à espera do resultado. Só service_role.';
revoke all on function public.audience_requests(uuid, text) from public, anon, authenticated;
grant execute on function public.audience_requests(uuid, text) to service_role;

--     p_valeu falso: a entrada vai de novo na próxima rodada, e a saída também. p_recusados: as posições recusadas num pedido
--     que valeu para o resto. Uma saída nunca se perde: só deixa a fila confirmada.
create or replace function public.audience_settle(p_tenant uuid, p_platform text, p_pedido text, p_entrada boolean, p_valeu boolean, p_recusados integer[], p_erro text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('audiences:' || p_tenant::text, 0));
  if p_entrada then
    if not p_valeu then
      update public.audience_syncs y set synced_at = null, updated_at = now()
       where y.tenant_id = p_tenant and y.platform = p_platform and y.audience_id in (
         select m.audience_id from public.audience_members m where m.tenant_id = p_tenant and m.platform = p_platform and m.request_id = p_pedido);
    end if;
    -- A recusada dentro de um pedido que valeu vai de novo na próxima passagem.
    update public.audience_members m
       set request_id = null, request_index = null,
           sent_at = case when p_valeu and coalesce(m.request_index <> all (p_recusados), true) then m.sent_at end
     where m.tenant_id = p_tenant and m.platform = p_platform and m.request_id = p_pedido;
    update public.audience_removals r set wait_request = null
     where r.tenant_id = p_tenant and r.platform = p_platform and r.wait_request = p_pedido;
    return;
  end if;
  update public.audience_removals r
     set done_at = case when p_valeu and r.request_index <> all (coalesce(p_recusados, '{}')) then now() end,
         last_error = case when p_valeu and r.request_index <> all (coalesce(p_recusados, '{}')) then null else p_erro end,
         request_id = null, request_index = null
   where r.tenant_id = p_tenant and r.platform = p_platform and r.request_id = p_pedido and r.done_at is null;
end;
$$;
comment on function public.audience_settle(uuid, text, text, boolean, boolean, integer[], text) is
  'Jornada: o resultado de um pedido de público. Só service_role.';
revoke all on function public.audience_settle(uuid, text, text, boolean, boolean, integer[], text) from public, anon, authenticated;
grant execute on function public.audience_settle(uuid, text, text, boolean, boolean, integer[], text) to service_role;

-- 13) A loja trocou de conta, ou a lista sumiu de lá: nada mais vai para ela, e a próxima nasce do zero.
create or replace function public.audience_reset(p_tenant uuid, p_audience uuid, p_platform text, p_motivo text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('audiences:' || p_tenant::text, 0));
  delete from public.audience_members m where m.tenant_id = p_tenant and m.audience_id = p_audience and m.platform = p_platform;
  update public.audience_removals r set done_at = now(), last_error = p_motivo, request_id = null, request_index = null, wait_request = null
   where r.tenant_id = p_tenant and r.audience_id = p_audience and r.platform = p_platform and r.done_at is null;
  update public.audience_syncs y
     set external_id = null, account_ref = null, list_key = gen_random_uuid(), status = null, usage = null, matched_pct = null,
         synced_at = null, last_error = null, updated_at = now()
   where y.tenant_id = p_tenant and y.audience_id = p_audience and y.platform = p_platform;
end;
$$;
comment on function public.audience_reset(uuid, uuid, text, text) is
  'Jornada: esquece a lista que estava na plataforma (conta trocada ou lista apagada). Só service_role.';
revoke all on function public.audience_reset(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.audience_reset(uuid, uuid, text, text) to service_role;

-- 14) A limpeza, chamada pela tarefa do cron, e as lojas com lista lá fora ou saída na fila: mesmo com a Jornada desligada,
--     quem se descadastra ou deixa de cumprir a regra tem de sair.
create or replace function public.audience_clean(p_tenant uuid, p_limite integer)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  with vencidas as materialized (
    select r.id from public.audience_removals r
     where r.tenant_id = p_tenant and r.done_at < now() - interval '7 days'
     order by r.done_at limit p_limite for update skip locked)
  delete from public.audience_removals r using vencidas v where r.tenant_id = p_tenant and r.id = v.id;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
comment on function public.audience_clean(uuid, integer) is
  'Jornada: apaga as saídas confirmadas há mais de 7 dias. Só service_role.';
revoke all on function public.audience_clean(uuid, integer) from public, anon, authenticated;
grant execute on function public.audience_clean(uuid, integer) to service_role;

create or replace function public.audience_stores()
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(t.tenant_id), '{}') from (
    select r.tenant_id from public.audience_removals r union select y.tenant_id from public.audience_syncs y where y.external_id is not null) t;
$$;
comment on function public.audience_stores() is 'Jornada: as lojas com lista numa plataforma, ou saída por fazer ou por limpar. Só service_role.';
revoke all on function public.audience_stores() from public, anon, authenticated;
grant execute on function public.audience_stores() to service_role;

-- 15) A pessoa que virou outra leva as listas em que está. Corpo do C2a mais os públicos.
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
  v_lista record;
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
  -- As listas: ela já está lá fora, e continua com o nome da que ficou.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('audiences:' || p_tenant::text, 0));
  for v_lista in select m.audience_id, m.platform, m.member from public.audience_members m where m.tenant_id = p_tenant and m.person_id = v_sai
  loop
    perform public.audience_move(p_tenant, v_lista.audience_id, v_lista.platform, v_lista.member, v_fica);
  end loop;

  update public.journey_people p
     set first_seen_at = least(p.first_seen_at, s.first_seen_at), lead_id = coalesce(p.lead_id, s.lead_id)
    from public.journey_people s
   where p.tenant_id = p_tenant and p.id = v_fica and s.tenant_id = p_tenant and s.id = v_sai;
  update public.journey_people p set merged_into = v_fica, lead_id = null where p.tenant_id = p_tenant and p.id = v_sai;
  return v_fica;
end;
$$;
comment on function public.journey_merge(uuid, uuid, uuid) is
  'Jornada: a pessoa p_sai passa a ser a p_fica (chaves, visitantes, visitas, vendas, conversões, públicos) e aponta para ela. Só service_role.';
revoke all on function public.journey_merge(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.journey_merge(uuid, uuid, uuid) to service_role;

-- 16) Esquecer. Corpo do C2a mais os públicos.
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
  v_membros text[];
  v_lista  record;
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
  -- As listas: a saída dela entra na fila antes de a chave sumir. O telefone fica marcado (só o hash): ela pode continuar no
  -- grupo, e não volta a uma lista por ele. A linha dela pode ainda ser a do telefone, de antes de virar pessoa.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('audiences:' || p_tenant::text, 0));
  v_membros := array(select public.audience_member_key(p_tenant, x.fone) from unnest(v_fones) as x(fone));
  insert into public.audience_blocks (tenant_id, member) select p_tenant, x.member from unnest(v_membros) as x(member)
    on conflict do nothing;
  for v_lista in
    select m.audience_id, m.platform, array_agg(m.member) as membros from public.audience_members m
     where m.tenant_id = p_tenant and (m.person_id = any (v_todas) or (m.person_id is null and m.member = any (v_membros)))
     group by m.audience_id, m.platform
  loop
    perform public.audience_drop(p_tenant, v_lista.audience_id, v_lista.platform, v_lista.membros);
  end loop;
  delete from public.journey_keys k where k.tenant_id = p_tenant and k.person_id = any (v_todas);
  delete from public.journey_people p where p.tenant_id = p_tenant and p.id = any (v_todas);
  return true;
end;
$$;
comment on function public.journey_forget(uuid, uuid) is
  'Jornada: apaga a pessoa e as chaves dela e solta as visitas e as vendas (o valor e a origem ficam), marca os cadastros e as conversas dela (forgotten_at) tira da fila as conversões que não saíram e põe na fila a saída dela dos públicos. Falso quando ela não existe nesta loja. Só service_role.';
revoke all on function public.journey_forget(uuid, uuid) from public, anon, authenticated;
grant execute on function public.journey_forget(uuid, uuid) to service_role;
