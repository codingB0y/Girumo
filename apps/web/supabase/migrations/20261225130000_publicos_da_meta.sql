-- 2026-12-25: Jornada, C4: públicos da Meta. As listas, os membros, a fila de saídas e as funções são os do C3
-- (20261225090000_jornada_publicos.sql); a conexão é a do G2 (20261225110000_gasto_da_meta.sql). Aqui:
--   1) a conexão da Meta passa a dizer se pode escrever, e qual conta recebe os públicos;
--   2) a lista apagada direto na plataforma nasce de novo uma vez só;
--   3) quem é esquecida quando o envio vai em texto: o contato dela, selado, espera na fila até a saída ser confirmada ou por
--      7 dias. Com o envio em hash (o de hoje), a coluna fica vazia.
-- journey_forget, journey_merge e journey_clean não mudam.
--
-- Idempotente. O drift não vê RLS, ACL, CHECK, gatilho nem corpo de função: conferir com infra/tests/jornada-publicos-meta-check.sql.

-- 1) A conexão.
alter table public.meta_ads_connections add column if not exists can_write boolean not null default false;
alter table public.meta_ads_connections add column if not exists audience_account text;
comment on table public.meta_ads_connections is
  'Jornada: loja que conectou os anúncios da Meta pela Zernio. Só service_role.';
comment on column public.meta_ads_connections.can_write is 'A loja conectou deixando escrever (públicos). Falso = só lê o gasto.';
comment on column public.meta_ads_connections.audience_account is 'A conta de anúncios que recebe os públicos. Nulo = a loja ainda não escolheu.';
alter table public.meta_ads_connections drop constraint if exists meta_ads_connections_conta_formato;
alter table public.meta_ads_connections add constraint meta_ads_connections_conta_formato check (audience_account ~ '^[A-Za-z0-9_-]{1,64}$');

-- 2) A lista que sumiu de lá.
alter table public.audience_syncs add column if not exists recreated_at timestamptz;
comment on column public.audience_syncs.recreated_at is
  'A lista foi apagada direto na plataforma e nasceu de novo. Apagada outra vez, ela é desligada. Ligar de novo zera.';

-- 3) O contato selado (lib/security/secret-box.ts). Nunca em texto aberto: o CHECK recusa o que não tem a forma do cofre.
alter table public.audience_removals add column if not exists contact_sealed text;
alter table public.audience_removals add column if not exists contact_sealed_at timestamptz;
comment on column public.audience_removals.contact_sealed_at is 'Desde quando o contato espera: em 7 dias ele some.';
comment on column public.audience_removals.contact_sealed is
  'Os telefones de quem foi esquecida, cifrados pelo app, só enquanto a saída não é confirmada, e por 7 dias no máximo. Vazio quando o envio vai em hash.';
alter table public.audience_removals drop constraint if exists audience_removals_selado_formato;
alter table public.audience_removals add constraint audience_removals_selado_formato
  check (case when contact_sealed is null then contact_sealed_at is null
         else contact_sealed ~ '^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]+$' and char_length(contact_sealed) <= 4000 and contact_sealed_at is not null and done_at is null end);
create index if not exists audience_removals_seladas_idx on public.audience_removals (tenant_id, contact_sealed_at) where contact_sealed is not null;

-- Confirmada (ou com a lista trocada), o contato some na mesma escrita, venha ela de onde vier.
create or replace function public.audience_removals_unseal()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.contact_sealed := null;
  new.contact_sealed_at := null;
  return new;
end;
$$;
comment on function public.audience_removals_unseal() is 'Jornada: gatilho. Saída confirmada não guarda contato. Só service_role.';
revoke all on function public.audience_removals_unseal() from public, anon, authenticated;
grant execute on function public.audience_removals_unseal() to service_role;
drop trigger if exists audience_removals_unseal on public.audience_removals;
create trigger audience_removals_unseal
  before insert or update on public.audience_removals
  for each row when (new.done_at is not null and new.contact_sealed is not null)
  execute function public.audience_removals_unseal();

-- 4) O hash de telefone como a Meta o recebe: 55, DDD e número, sem o +, com e sem o nono dígito.
create or replace function public.audience_meta_hashes(p_chave text)
returns text[]
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case when p_chave ~ '^[1-9][0-9]{9}$' then array[
    'ph:' || encode(sha256(('55' || p_chave)::bytea), 'hex'),
    'ph:' || encode(sha256(('55' || left(p_chave, 2) || '9' || right(p_chave, 8))::bytea), 'hex')] else '{}' end;
$$;
comment on function public.audience_meta_hashes(text) is
  'Jornada: os hashes que uma chave de telefone (phone_key) tem na Meta. O mesmo de lib/jornada/publicos/meta-forma.ts. Só service_role.';
revoke all on function public.audience_meta_hashes(text) from public, anon, authenticated;
grant execute on function public.audience_meta_hashes(text) to service_role;

-- 5) Os telefones de quem vai ser esquecida, se ela está ou estava saindo de um público da Meta. Vazio = nada a selar.
create or replace function public.audience_contact(p_tenant uuid, p_pessoa uuid)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_raiz  uuid := p_pessoa;
  v_prox  uuid;
  v_fones text[];
begin
  loop
    select p.merged_into into v_prox from public.journey_people p where p.tenant_id = p_tenant and p.id = v_raiz;
    if not found then return '{}'; end if;
    exit when v_prox is null;
    v_raiz := v_prox;
  end loop;
  v_fones := array(select k.value from public.journey_keys k
                    where k.tenant_id = p_tenant and k.person_id = v_raiz and k.kind = 'telefone' and not k.shared order by 1);
  if exists (select 1 from public.audience_members m
              where m.tenant_id = p_tenant and m.platform = 'meta'
                and (m.person_id = v_raiz or m.member in (select public.audience_member_key(p_tenant, f.x) from unnest(v_fones) as f(x))))
     or exists (select 1 from public.audience_removals r
                 where r.tenant_id = p_tenant and r.platform = 'meta' and r.done_at is null
                   and r.hashes && array(select h.x from unnest(v_fones) as f(x) cross join lateral unnest(public.audience_meta_hashes(f.x)) as h(x))) then
    return v_fones;
  end if;
  return '{}';
end;
$$;
comment on function public.audience_contact(uuid, uuid) is
  'Jornada: os telefones (phone_key) de quem vai ser esquecida e tem saída por fazer na Meta. Não sai do servidor. Só service_role.';
revoke all on function public.audience_contact(uuid, uuid) from public, anon, authenticated;
grant execute on function public.audience_contact(uuid, uuid) to service_role;

--    Tira a pessoa dos públicos da Meta com o contato selado junto. Chamada pela rota de esquecer ANTES de journey_forget, que
--    depois não acha mais nada da Meta para tirar. Entre as duas ninguém a põe de volta: audience_apply segura quem está saindo.
create or replace function public.audience_leave(p_tenant uuid, p_pessoa uuid, p_fones text[], p_selado text)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_raiz    uuid := p_pessoa;
  v_prox    uuid;
  v_membros text[];
  v_hashes  text[];
  v_lista   record;
  v_n       integer;
begin
  if coalesce(cardinality(p_fones), 0) = 0 or p_selado is null then raise exception 'pedido_invalido'; end if;
  loop
    select p.merged_into into v_prox from public.journey_people p where p.tenant_id = p_tenant and p.id = v_raiz;
    if not found then return 0; end if;
    exit when v_prox is null;
    v_raiz := v_prox;
  end loop;
  -- Só os telefones que são dela nesta hora.
  if exists (select 1 from unnest(p_fones) as f(x)
              where not exists (select 1 from public.journey_keys k
                                 where k.tenant_id = p_tenant and k.person_id = v_raiz and k.kind = 'telefone' and not k.shared and k.value = f.x)) then
    raise exception 'pedido_invalido';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('audiences:' || p_tenant::text, 0));
  v_membros := array(select public.audience_member_key(p_tenant, f.x) from unnest(p_fones) as f(x));
  v_hashes := array(select h.x from unnest(p_fones) as f(x) cross join lateral unnest(public.audience_meta_hashes(f.x)) as h(x));
  for v_lista in
    select m.audience_id, array_agg(m.member) as membros from public.audience_members m
     where m.tenant_id = p_tenant and m.platform = 'meta' and (m.person_id = v_raiz or (m.person_id is null and m.member = any (v_membros)))
     group by m.audience_id
  loop
    perform public.audience_drop(p_tenant, v_lista.audience_id, 'meta', v_lista.membros);
  end loop;
  -- As de agora e as que já esperavam: depois do esquecer, não há mais de onde tirar o telefone.
  update public.audience_removals r set contact_sealed = p_selado, contact_sealed_at = now()
   where r.tenant_id = p_tenant and r.platform = 'meta' and r.done_at is null and r.hashes && v_hashes;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
comment on function public.audience_leave(uuid, uuid, text[], text) is
  'Jornada: tira uma pessoa dos públicos da Meta e guarda o contato dela, selado, na fila de saídas. Chamar antes de journey_forget. Só service_role.';
revoke all on function public.audience_leave(uuid, uuid, text[], text) from public, anon, authenticated;
grant execute on function public.audience_leave(uuid, uuid, text[], text) to service_role;

-- 6) De quem são estes hashes, entre os telefones que a loja ainda tem: a saída de quem só deixou de cumprir a regra não
--    precisa guardar contato nenhum. { "ph:<hash>": "<phone_key>" }.
create or replace function public.audience_phones(p_tenant uuid, p_hashes text[])
returns jsonb
language sql
stable
security definer
set search_path = ''
set jit = off
as $$
  with chaves as (
    select k.value as chave from public.journey_keys k where k.tenant_id = p_tenant and k.kind = 'telefone'
    union
    select c.phone_key from public.site_captures c where c.tenant_id = p_tenant and c.phone_key is not null and c.forgotten_at is null
    union
    select left(l.numero, 2) || right(l.numero, 8)
      from (select substring(g.phone from '^\+?55([1-9][0-9]{9,10})(?:@|$)') as numero from public.group_participants g where g.tenant_id = p_tenant) l
     where l.numero is not null
  )
  select coalesce(jsonb_object_agg(h.x, c.chave), '{}'::jsonb)
    from chaves c cross join lateral unnest(public.audience_meta_hashes(c.chave)) as h(x)
   where h.x = any (p_hashes);
$$;
comment on function public.audience_phones(uuid, text[]) is
  'Jornada: o telefone (phone_key) por trás de cada hash da Meta, entre os que a loja ainda tem. Não sai do servidor. Só service_role.';
revoke all on function public.audience_phones(uuid, text[]) from public, anon, authenticated;
grant execute on function public.audience_phones(uuid, text[]) to service_role;

-- 7) O prazo do contato selado, na rodada dos públicos.
create or replace function public.audience_seal_expire(p_tenant uuid)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  update public.audience_removals r set contact_sealed = null, contact_sealed_at = null
   where r.tenant_id = p_tenant and r.contact_sealed is not null and r.contact_sealed_at < now() - interval '7 days';
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
comment on function public.audience_seal_expire(uuid) is
  'Jornada: apaga o contato selado que espera há mais de 7 dias. A saída continua na fila, só com o hash. Só service_role.';
revoke all on function public.audience_seal_expire(uuid) from public, anon, authenticated;
grant execute on function public.audience_seal_expire(uuid) to service_role;
