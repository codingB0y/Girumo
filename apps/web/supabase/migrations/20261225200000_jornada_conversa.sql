-- 2026-12-25 — Jornada, W2: a conversa do WhatsApp do atendimento vira venda com origem. Depende do W1 (20261225190000), dono de
-- journey_talk_hit, e de 20261224230000 e 20261225140000, donos dos corpos do relatório refeitos aqui.
--
-- Nada aqui guarda texto de mensagem. O telefone de quem escreveu só vira chave (DDD + 8 finais) de quem já é pessoa, mandou o
-- código da visita ou veio de um anúncio.
-- Idempotente. O gate de drift não vê RLS, ACL, CHECK, índice, gatilho nem corpo: conferir com infra/tests/jornada-conversa-check.sql.

-- 1) A hora da mensagem que trouxe o anúncio e a do clique: com aviso fora de ordem, vale a mais antiga. visit_id é a visita do
--    anúncio, quando há, ou a visita do site a que a conversa foi ligada.
alter table public.journey_talks add column if not exists ad_at timestamptz;
alter table public.journey_talks add column if not exists clid_at timestamptz;
comment on column public.journey_talks.ad_at is 'A hora da mensagem de onde saiu o anúncio desta conversa: uma visita por conversa, a do mais antigo.';
comment on column public.journey_talks.clid_at is 'A hora da mensagem que trouxe o ctwa_clid. A Meta aceita a volta até 7 dias do clique.';

-- 2) Os períodos em que TODOS os números da loja estavam ouvindo. É deles que sai em que dias "chamaram no WhatsApp" conta a
--    conversa, e não o toque no botão. Escrito na hora em que muda: o passado não muda quando a loja troca de números depois.
create table if not exists public.journey_whatsapp_full (
  tenant_id uuid not null references public.organizations(id) on delete cascade,
  from_at   timestamptz not null,
  to_at     timestamptz,
  constraint journey_whatsapp_full_pkey primary key (tenant_id, from_at),
  constraint journey_whatsapp_full_ordem check (to_at >= from_at)
);
comment on table public.journey_whatsapp_full is
  'Jornada: de quando até quando todos os números da loja (journey_sites.own_keys) estavam ligados e ouvindo. to_at nulo = ainda estão. Só service_role.';
create unique index if not exists journey_whatsapp_full_aberto_key on public.journey_whatsapp_full (tenant_id) where to_at is null;
alter table public.journey_whatsapp_full enable row level security;
revoke all on table public.journey_whatsapp_full from public, anon, authenticated;
grant select, insert, update, delete on table public.journey_whatsapp_full to service_role;

-- p_em = desde quando pode ter parado. Abre sempre agora: antes disto ninguém sabe se ouvia.
create or replace function public.journey_whatsapp_cover(p_tenant uuid, p_em timestamptz)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_todos boolean;
begin
  -- Dois números que ligam juntos: sem a trava, nenhum dos dois veria o outro.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('journey_whatsapp_full:' || p_tenant::text, 0));
  v_todos := exists (
    select 1 from public.journey_sites s
      join public.tenant_settings t on t.tenant_id = s.tenant_id and t.journey_enabled and t.whatsapp_api_enabled
     where s.tenant_id = p_tenant and cardinality(s.own_keys) > 0
       and not exists (
         select 1 from unnest(s.own_keys) as k(chave)
          where not exists (select 1 from public.journey_whatsapp w
                             where w.tenant_id = p_tenant and w.phone_key = k.chave and w.status = 'ativa')));
  if v_todos then
    insert into public.journey_whatsapp_full as f (tenant_id, from_at)
    select p_tenant, now()
     where not exists (select 1 from public.journey_whatsapp_full a where a.tenant_id = p_tenant and a.to_at is null)
    on conflict (tenant_id, from_at) do update set to_at = null;
  else
    -- O último período, mesmo já fechado: a segunda queda pode ser descoberta depois e ser mais antiga que a primeira.
    update public.journey_whatsapp_full f set to_at = greatest(f.from_at, least(coalesce(f.to_at, now()), coalesce(p_em, now()), now()))
     where f.tenant_id = p_tenant and f.from_at = (select max(a.from_at) from public.journey_whatsapp_full a where a.tenant_id = p_tenant)
       and (f.to_at is null or f.to_at > p_em);
  end if;
end;
$$;
comment on function public.journey_whatsapp_cover(uuid, timestamptz) is
  'Jornada: abre ou fecha o período em que todos os números da loja ouvem. Só os gatilhos e o service_role.';
revoke all on function public.journey_whatsapp_cover(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.journey_whatsapp_cover(uuid, timestamptz) to service_role;

create or replace function public.journey_whatsapp_cover_number()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    perform public.journey_whatsapp_cover(old.tenant_id, now());
  elsif tg_op = 'INSERT' or (old.status, old.phone_key) is distinct from (new.status, new.phone_key) then
    -- A conferência acha a queda até 6 horas depois dela: o que se sabe é que ouvia até a última mensagem.
    perform public.journey_whatsapp_cover(new.tenant_id, case when new.status = 'caiu'
      then greatest(new.connected_at, least(new.status_at, coalesce(new.last_signal_at, new.connected_at))) else now() end);
  end if;
  return null;
end;
$$;
revoke all on function public.journey_whatsapp_cover_number() from public, anon, authenticated;
grant execute on function public.journey_whatsapp_cover_number() to service_role;
drop trigger if exists journey_whatsapp_cover_number on public.journey_whatsapp;
create trigger journey_whatsapp_cover_number
  after insert or update or delete on public.journey_whatsapp
  for each row execute function public.journey_whatsapp_cover_number();

-- A lista de telefones da loja e as duas chaves que ligam o aviso. definer: quem muda a configuração pode ser a loja.
create or replace function public.journey_whatsapp_cover_store()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.journey_whatsapp_cover(new.tenant_id, now());
  return null;
end;
$$;
revoke all on function public.journey_whatsapp_cover_store() from public, anon, authenticated;
grant execute on function public.journey_whatsapp_cover_store() to service_role;
drop trigger if exists journey_whatsapp_cover_keys on public.journey_sites;
create trigger journey_whatsapp_cover_keys
  after update on public.journey_sites
  for each row when (old.own_keys is distinct from new.own_keys) execute function public.journey_whatsapp_cover_store();
drop trigger if exists journey_whatsapp_cover_flags on public.tenant_settings;
create trigger journey_whatsapp_cover_flags
  after update on public.tenant_settings
  for each row when ((old.journey_enabled, old.whatsapp_api_enabled) is distinct from (new.journey_enabled, new.whatsapp_api_enabled))
  execute function public.journey_whatsapp_cover_store();
do $$
declare
  v_loja uuid;
begin
  for v_loja in select distinct w.tenant_id from public.journey_whatsapp w where w.status = 'ativa' loop
    perform public.journey_whatsapp_cover(v_loja, now());
  end loop;
end $$;

-- 2b) O contato que foi esquecido, só o hash, e quando: o aviso de antes disso, repetido, não o traz de volta. Mensagem nova vale.
create table if not exists public.journey_talk_blocks (
  tenant_id    uuid not null references public.organizations(id) on delete cascade,
  contact_hash text not null,
  forgotten_at timestamptz not null default now(),
  constraint journey_talk_blocks_pkey primary key (tenant_id, contact_hash),
  constraint journey_talk_blocks_formato check (contact_hash ~ '^[0-9a-f]{64}$')
);
comment on table public.journey_talk_blocks is
  'Jornada: hash do id da conversa de quem pediu para ser esquecida. Aviso de mensagem mais velha que forgotten_at não conta. Só service_role.';
alter table public.journey_talk_blocks enable row level security;
revoke all on table public.journey_talk_blocks from public, anon, authenticated;
grant select, insert, update, delete on table public.journey_talk_blocks to service_role;
create or replace function public.journey_talk_hash(p_tenant uuid, p_contato text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(sha256(convert_to(p_tenant::text || ':' || p_contato, 'UTF8')), 'hex');
$$;
revoke all on function public.journey_talk_hash(uuid, text) from public, anon, authenticated;
grant execute on function public.journey_talk_hash(uuid, text) to service_role;

-- 3) Duas conversas viraram uma, e cada uma tinha a visita do anúncio dela: fica a mais antiga. O crédito das vendas passa para a que
--    fica ANTES de a outra sumir (visita apagada pareceria vencida, e o crédito velho ficaria preso), e é refeito.
create or replace function public.journey_talk_absorb(p_tenant uuid, p_fica uuid, p_sai uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_navegador uuid;
begin
  perform 1 from public.journey_visits v where v.tenant_id = p_tenant and v.id in (p_fica, p_sai) order by v.id for update;
  select v.visitor_id into v_navegador from public.journey_visits v
   where v.tenant_id = p_tenant and v.id = p_sai and v.surface = 'whatsapp';
  if not found or not exists (select 1 from public.journey_visits v where v.tenant_id = p_tenant and v.id = p_fica and v.surface = 'whatsapp') then
    return;
  end if;
  update public.journey_visits v set person_id = s.person_id, person_via = s.person_via, person_at = s.person_at
    from public.journey_visits s
   where v.tenant_id = p_tenant and v.id = p_fica and v.person_id is null and s.tenant_id = p_tenant and s.id = p_sai and s.person_id is not null;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('journey_sales:' || p_tenant::text, 0));
  with passam as (
    update public.journey_sale_credits c set visit_id = p_fica where c.tenant_id = p_tenant and c.visit_id = p_sai returning c.sale_id)
  update public.journey_sales s set credited_at = null, updated_at = clock_timestamp()
   where s.tenant_id = p_tenant and s.forgotten_at is null
     -- As outras da pessoa também: um crédito calculado agora mesmo pode ter lido a visita que vai sumir.
     and (s.id in (select p.sale_id from passam p)
          or s.person_id in (select v.person_id from public.journey_visits v where v.tenant_id = p_tenant and v.id in (p_fica, p_sai)));
  delete from public.journey_visits v where v.tenant_id = p_tenant and v.id = p_sai;
  delete from public.journey_visitors g
   where g.tenant_id = p_tenant and g.id = v_navegador and g.code = 'ZZZZZ'
     and not exists (select 1 from public.journey_visits v where v.tenant_id = p_tenant and v.visitor_id = g.id);
end;
$$;
comment on function public.journey_talk_absorb(uuid, uuid, uuid) is
  'Jornada: duas conversas de anúncio viraram uma: fica a visita p_fica, com o crédito das vendas da p_sai. Só service_role.';
revoke all on function public.journey_talk_absorb(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.journey_talk_absorb(uuid, uuid, uuid) to service_role;

-- 4) Uma mensagem. Corpo do W1 (20261225190000) com duas mudanças: resposta em menos de 10 segundos não é a primeira, e a junção de
--    duas conversas de anúncio. Continua dependendo só de QUAIS mensagens existiram.
create or replace function public.journey_talk_hit(p_tenant uuid, p_conta text, p_contato text, p_direcao text, p_em timestamptz)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c_silencio constant interval := interval '7 days';
  -- A saudação e a ausência do aplicativo chegam iguais à resposta de quem atende, mas na hora.
  c_automatica constant interval := interval '10 seconds';
  v_numero   record;
  v_linha    record;
  v_fica     public.journey_talks;
  v_nova     public.journey_talks;
  v_marcas   timestamptz[] := '{}';
  v_resposta timestamptz;
  v_sobra    uuid;
begin
  if p_direcao is null or p_direcao not in ('chegou', 'saiu') then raise exception 'direcao_invalida'; end if;
  if p_em is null or p_em > clock_timestamp() + interval '5 minutes' then return false; end if;
  select w.phone_key, w.last_signal_at into v_numero
    from public.journey_whatsapp w
    join public.tenant_settings s on s.tenant_id = w.tenant_id and s.journey_enabled and s.whatsapp_api_enabled
   where w.tenant_id = p_tenant and w.account_ref = p_conta and w.status in ('ativa', 'caiu') and w.connected_at <= p_em;
  if not found then return false; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('journey_talks:' || p_tenant::text || ':' || p_contato, 0));
  if exists (select 1 from public.journey_talk_blocks b
              where b.tenant_id = p_tenant and b.contact_hash = public.journey_talk_hash(p_tenant, p_contato) and b.forgotten_at >= p_em) then
    return false;
  end if;
  -- Duas conversas de anúncio vão virar uma: as travas da visita e das vendas antes da da conversa, na ordem de journey_merge e
  -- journey_forget.
  if (select count(*) from public.journey_talks t where t.tenant_id = p_tenant and t.contact_ref = p_contato and t.ad_at is not null
         and t.started_at <= p_em + c_silencio and t.last_at >= p_em - c_silencio) > 1 then
    perform 1 from public.journey_visits v
      where v.tenant_id = p_tenant and v.id in (select t.visit_id from public.journey_talks t where t.tenant_id = p_tenant and t.contact_ref = p_contato)
      order by v.id for update;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('journey_sales:' || p_tenant::text, 0));
  end if;
  -- As conversas que esta mensagem toca: no máximo duas, quando ela é a que faltava entre as duas.
  for v_linha in
    select t.* from public.journey_talks t
     where t.tenant_id = p_tenant and t.contact_ref = p_contato
       and t.started_at <= p_em + c_silencio and t.last_at >= p_em - c_silencio
     order by t.started_at for update
  loop
    if v_fica.id is null then
      v_fica := v_linha;
      v_nova := v_linha;
    else
      delete from public.journey_talks t where t.tenant_id = p_tenant and t.id = v_linha.id;
      v_nova.first_in_at := least(v_nova.first_in_at, v_linha.first_in_at);
      v_nova.last_in_at := greatest(v_nova.last_in_at, v_linha.last_in_at);
      v_nova.last_out_at := greatest(v_nova.last_out_at, v_linha.last_out_at);
      v_nova.last_at := greatest(v_nova.last_at, v_linha.last_at);
      v_nova.person_id := coalesce(v_nova.person_id, v_linha.person_id);
      -- As linhas vêm da mais antiga para a mais nova: o anúncio da primeira que tiver é o mais antigo. As duas com visita de
      -- anúncio: sobra a dela, e a outra é absorvida no fim.
      if v_nova.ad_at is null and v_linha.ad_at is not null then
        v_nova.visit_id := coalesce(v_linha.visit_id, v_nova.visit_id);
        v_nova.ad_id := v_linha.ad_id;
        v_nova.ad_at := v_linha.ad_at;
      elsif v_linha.ad_at is not null and v_nova.visit_id <> v_linha.visit_id then
        v_sobra := v_linha.visit_id;
      else
        v_nova.visit_id := coalesce(v_nova.visit_id, v_linha.visit_id);
      end if;
      if v_nova.clid_at is null then
        v_nova.ctwa_clid := v_linha.ctwa_clid;
        v_nova.clid_at := v_linha.clid_at;
      end if;
    end if;
    v_marcas := v_marcas || v_linha.reply_marks;
  end loop;

  -- A linha pode ter sumido na espera, num esquecimento: agora a marca dele já aparece.
  if v_fica.id is null and exists (select 1 from public.journey_talk_blocks b
      where b.tenant_id = p_tenant and b.contact_hash = public.journey_talk_hash(p_tenant, p_contato) and b.forgotten_at >= p_em) then
    return false;
  end if;

  v_nova.started_at := least(v_nova.started_at, p_em);
  v_nova.last_at := greatest(v_nova.last_at, p_em);
  if p_direcao = 'chegou' then
    v_nova.first_in_at := least(v_nova.first_in_at, p_em);
    v_nova.last_in_at := greatest(v_nova.last_in_at, p_em);
  else
    v_nova.last_out_at := greatest(v_nova.last_out_at, p_em);
    v_marcas := v_marcas || p_em;
  end if;
  -- Depois da resposta achada, nenhuma saída pode virar a primeira: uma pergunta mais antiga só a adianta.
  select min(m) into v_resposta from unnest(v_marcas) as x(m) where m >= v_nova.first_in_at + c_automatica;
  v_nova.reply_marks := array(
    select y.m from (select distinct x.m from unnest(v_marcas) as x(m)
                      where v_resposta is null or x.m <= v_resposta order by x.m desc limit 200) y order by y.m);
  v_nova.first_reply_seconds := floor(extract(epoch from v_resposta - v_nova.first_in_at))::integer;

  if v_fica.id is null then
    insert into public.journey_talks
      (tenant_id, phone_key, contact_ref, started_at, first_in_at, last_in_at, last_out_at, last_at, first_reply_seconds, reply_marks)
    values (p_tenant, v_numero.phone_key, p_contato, v_nova.started_at, v_nova.first_in_at, v_nova.last_in_at, v_nova.last_out_at,
            v_nova.last_at, v_nova.first_reply_seconds, v_nova.reply_marks);
  elsif v_nova is distinct from v_fica then
    update public.journey_talks t
       set started_at = v_nova.started_at, first_in_at = v_nova.first_in_at, last_in_at = v_nova.last_in_at,
           last_out_at = v_nova.last_out_at, last_at = v_nova.last_at, first_reply_seconds = v_nova.first_reply_seconds,
           reply_marks = v_nova.reply_marks, person_id = v_nova.person_id, visit_id = v_nova.visit_id, ad_id = v_nova.ad_id,
           ctwa_clid = v_nova.ctwa_clid, ad_at = v_nova.ad_at, clid_at = v_nova.clid_at
     where t.tenant_id = p_tenant and t.id = v_fica.id;
  end if;

  if v_sobra is not null then perform public.journey_talk_absorb(p_tenant, v_nova.visit_id, v_sobra); end if;

  -- O último sinal anda de minuto em minuto: numa conversa corrida, a linha do número não é regravada a cada mensagem.
  if v_numero.last_signal_at is null or v_numero.last_signal_at < p_em - interval '1 minute' then
    update public.journey_whatsapp w set last_signal_at = p_em
     where w.tenant_id = p_tenant and w.account_ref = p_conta and (w.last_signal_at is null or w.last_signal_at < p_em);
  end if;
  return true;
end;
$$;
revoke all on function public.journey_talk_hit(uuid, text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.journey_talk_hit(uuid, text, text, text, timestamptz) to service_role;

-- 5) De quem é a conversa e de onde ela veio. Chamada depois de journey_talk_hit, com o que saiu da mensagem: a chave do telefone, o
--    anúncio { channel, campaign, adset, ad, ad_id }, o clique, e o navegador e a visita do código. Repetir não muda nada, e o
--    anúncio que vale é o da mensagem mais antiga da conversa.
--    O navegador da visita de anúncio é só um lugar para ela: a chave começa por zzzzz (código ZZZZZ, que nenhum sorteio dá e a busca
--    por código recusa) e ele nunca tem pessoa, para não contar como aparelho nem como resposta ao aviso de cookies.
create or replace function public.journey_talk_link(
  p_tenant uuid, p_contato text, p_em timestamptz, p_telefone text, p_anuncio jsonb, p_clique text, p_visitante text, p_visita text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c_boas    constant text[] := array['codigo', 'conversa', 'yampi', 'instagram'];
  v_conversa public.journey_talks;
  v_chaves  jsonb := jsonb_build_array(jsonb_build_object('tipo', 'whatsapp', 'valor', p_contato));
  v_donas   uuid[];
  v_pessoa  uuid;
  v_g       public.journey_visitors;
  v_visita  text := p_visita;
  v_codigo  boolean := false;
  v_marcada uuid;
  v_paga    uuid;
  v_navegador uuid;
  v_mudou   boolean := false;
  v_como    text := 'desconhecida';
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('journey_talks:' || p_tenant::text || ':' || p_contato, 0));
  -- Sem a conversa (a pessoa foi esquecida no meio), não há o que ligar.
  select t.* into v_conversa from public.journey_talks t
   where t.tenant_id = p_tenant and t.contact_ref = p_contato and t.first_in_at <= p_em and t.last_at >= p_em;
  if not found or not exists (select 1 from public.tenant_settings s
                               where s.tenant_id = p_tenant and s.journey_enabled and s.whatsapp_api_enabled) then
    return 'sem_conversa';
  end if;
  -- Quem escreve é a própria loja, testando.
  if exists (select 1 from public.journey_sites s where s.tenant_id = p_tenant and p_telefone = any (s.own_keys)) then return 'da_loja'; end if;
  if p_telefone is not null then v_chaves := v_chaves || jsonb_build_object('tipo', 'telefone', 'valor', p_telefone); end if;
  v_donas := array(select distinct k.person_id from public.journey_keys k
                    where k.tenant_id = p_tenant and not k.shared
                      and ((k.kind = 'telefone' and k.value = p_telefone) or (k.kind = 'whatsapp' and k.value = p_contato)));

  -- O código prova quem é o navegador que ainda não é de ninguém. O que já tem dona fica com ela, e vale o telefone.
  if p_visitante is not null then
    select g.* into v_g from public.journey_visitors g where g.tenant_id = p_tenant and g.visitor_key = p_visitante;
    -- A dona só deixou e-mail, e o telefone não é de ninguém: o código prova que o telefone é dela. Nenhuma pessoa se junta a outra.
    if v_g.person_id is not null and cardinality(v_donas) = 0 and not exists (
         select 1 from public.journey_keys k where k.tenant_id = p_tenant and k.person_id = v_g.person_id and k.kind in ('telefone', 'whatsapp'))
       and not exists (select 1 from public.journey_keys k where k.tenant_id = p_tenant
                          and ((k.kind = 'telefone' and k.value = p_telefone) or (k.kind = 'whatsapp' and k.value = p_contato))) then
      insert into public.journey_keys (tenant_id, kind, value, person_id, source, first_seen_at, last_seen_at)
        values (p_tenant, 'whatsapp', p_contato, v_g.person_id, 'codigo', p_em, p_em) on conflict do nothing;
      v_donas := array[v_g.person_id];
    end if;
    v_codigo := v_g.id is not null and (v_g.person_id is null or v_g.person_id = any (v_donas));
    if exists (select 1 from public.journey_visits v
                where v.tenant_id = p_tenant and v.visit_key = p_visita and (v.visitor_id <> v_g.id or (v.person_id is not null and v.person_id <> all (v_donas)))) then
      v_visita := null;
    end if;
  end if;
  -- Telefone desconhecido, sem código e sem anúncio, não vira pessoa.
  if v_codigo or p_anuncio is not null or cardinality(v_donas) > 0 then
    v_pessoa := public.journey_identify(p_tenant, null, null, v_chaves, case when v_codigo then 'codigo' else 'conversa' end, null, p_em);
  end if;

  if v_codigo then
    -- De novo, agora com a trava: outra prova pode ter chegado no meio.
    select g.* into v_g from public.journey_visitors g where g.tenant_id = p_tenant and g.id = v_g.id for update;
    v_codigo := v_g.visitor_key = p_visitante and (v_g.person_id is null or v_g.person_id = v_pessoa);
  end if;
  if v_codigo then
    v_como := 'codigo';
    v_mudou := exists (select 1 from public.journey_visits v where v.tenant_id = p_tenant and v.visitor_id = v_g.id
                          and (v.person_id is null or (v.person_id = v_pessoa and not (coalesce(v.person_via, '') = any (c_boas)))));
    if v_pessoa is not null then
      perform public.journey_identify(p_tenant, p_visitante, v_visita, v_chaves, 'codigo', null, p_em);
    end if;
    select v.id into v_marcada from public.journey_visits v where v.tenant_id = p_tenant and v.visitor_id = v_g.id and v.visit_key = v_visita;
  elsif p_anuncio is null and v_pessoa is not null then
    v_como := 'telefone';
    select v.id into v_marcada from public.journey_visits v
     where v.tenant_id = p_tenant and v.person_id = v_pessoa and v.origin <> 'retroativo' and v.surface <> 'whatsapp'
       and v.started_at <= p_em + interval '5 minutes' and v.last_at >= p_em - interval '24 hours'
     order by v.last_at desc, v.id limit 1;
  end if;
  -- Esquecida enquanto a trava era esperada: desfaz tudo, senão a pessoa voltaria. A tentativa seguinte já não acha a conversa.
  if v_pessoa is not null and not exists (select 1 from public.journey_talks t where t.tenant_id = p_tenant and t.id = v_conversa.id) then
    raise exception 'mudou' using errcode = 'JV002';
  end if;
  update public.journey_visits v set did = array(select distinct u.k collate "C" from unnest(v.did || array['conversa']) as u(k) order by 1)
   where v.tenant_id = p_tenant and v.id = v_marcada and not ('conversa' = any (v.did));

  if v_conversa.ad_at is not null then v_paga := v_conversa.visit_id; end if;
  if p_anuncio is not null then
    v_como := case when v_codigo then 'codigo_e_anuncio' else 'anuncio' end;
    if v_conversa.ad_at is null or (p_em < v_conversa.ad_at and v_paga is null) then
      insert into public.journey_visitors (tenant_id, visitor_key, first_seen_at, last_seen_at)
        values (p_tenant, 'zzzzz' || left(replace(gen_random_uuid()::text, '-', ''), 21), p_em, p_em) returning id into v_navegador;
      insert into public.journey_visits (tenant_id, visitor_id, visit_key, started_at, last_at, surface, origin, did)
        values (p_tenant, v_navegador, left(replace(gen_random_uuid()::text, '-', ''), 26), p_em, p_em, 'whatsapp', 'servidor', array['conversa'])
      returning id into v_paga;
      v_conversa.ad_at := null;
    end if;
    if v_conversa.ad_at is null or p_em < v_conversa.ad_at then
      update public.journey_visits v
         set started_at = p_em, kind = 'pago', channel = left(p_anuncio ->> 'channel', 120), campaign = nullif(left(p_anuncio ->> 'campaign', 300), ''),
             adset = nullif(left(p_anuncio ->> 'adset', 300), ''), ad = nullif(left(p_anuncio ->> 'ad', 300), ''),
             ad_id = nullif(left(p_anuncio ->> 'ad_id', 64), '')
       where v.tenant_id = p_tenant and v.id = v_paga;
      update public.journey_talks t set visit_id = v_paga, ad_at = p_em, ad_id = nullif(left(p_anuncio ->> 'ad_id', 64), '')
       where t.tenant_id = p_tenant and t.id = v_conversa.id;
      v_mudou := true;
    end if;
  end if;
  if v_paga is not null and v_pessoa is not null then
    update public.journey_visits v set person_id = v_pessoa, person_via = 'conversa', person_at = p_em
     where v.tenant_id = p_tenant and v.id = v_paga and v.person_id is null;
    v_mudou := v_mudou or found;
  end if;

  update public.journey_talks t set ctwa_clid = left(p_clique, 500), clid_at = p_em
   where t.tenant_id = p_tenant and t.id = v_conversa.id and p_clique <> '' and (v_pessoa is not null or p_anuncio is not null) and (t.clid_at is null or p_em < t.clid_at);
  update public.journey_talks t set visit_id = v_marcada
   where t.tenant_id = p_tenant and t.id = v_conversa.id and t.visit_id is null and v_marcada is not null;
  -- As conversas de antes, do mesmo contato, também são dela: é por aqui que "esquecer" as acha.
  update public.journey_talks t set person_id = v_pessoa
   where t.tenant_id = p_tenant and t.contact_ref = p_contato and t.person_id is null and v_pessoa is not null;

  if v_mudou and (v_pessoa is not null or v_codigo) then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('journey_sales:' || p_tenant::text, 0));
    update public.journey_sales s set credited_at = null, updated_at = clock_timestamp()
     where s.tenant_id = p_tenant and s.forgotten_at is null and (s.person_id = v_pessoa or (v_codigo and s.visitor_id = v_g.id));
  end if;
  return v_como;
end;
$$;
comment on function public.journey_talk_link(uuid, text, timestamptz, text, jsonb, text, text, text) is
  'Jornada: liga uma mensagem recebida à pessoa, à visita do código e ao anúncio, e devolve as vendas dela à fila do crédito. Repetida dá no mesmo. Só service_role.';
revoke all on function public.journey_talk_link(uuid, text, timestamptz, text, jsonb, text, text, text) from public, anon, authenticated;
grant execute on function public.journey_talk_link(uuid, text, timestamptz, text, jsonb, text, text, text) to service_role;

-- 6) O cone. Corpo do T1 (20261224230000) mais a faixa 'chamou', que só o relatório e a lista de pessoas pedem.
create or replace function public.journey_rel_cone(
  p_tenant uuid, p_ini timestamptz, p_fim timestamptz, p_paginas text[], p_faixas text[], p_compras text)
returns table (quem uuid, conhecida boolean, faixa int, visitas int, primeira timestamptz, ultima timestamptz)
language sql
stable
rows 20000
set search_path = ''
as $$
  with
  das_vendas as materialized (
    select x.* from public.journey_rel_sale_visits(p_tenant, p_ini, p_fim, p_compras) x
     where p_paginas is null or x.pages && p_paginas
  ),
  -- Dias inteiros, de São Paulo, em que todos os números da loja ouviam.
  cobertos as materialized (
    select (date_trunc('day', (f.from_at - interval '1 microsecond') at time zone 'America/Sao_Paulo') + interval '1 day') at time zone 'America/Sao_Paulo' as de,
           coalesce(date_trunc('day', f.to_at at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo', 'infinity') as ate, f.to_at as fim
      from public.journey_whatsapp_full f where f.tenant_id = p_tenant
  ),
  lidas as (
    select coalesce(v.person_id, v.visitor_id) as quem, v.person_id is not null as conhecida, v.started_at as em, v.did, true as no_periodo,
           v.whatsapp_at, v.surface
      from public.journey_visits v
     where v.tenant_id = p_tenant and v.started_at >= p_ini and v.started_at < p_fim and v.origin <> 'retroativo'
       and (p_paginas is null or v.pages && p_paginas)
    union all
    -- Um pedido da mesma pessoa por visita basta; a repetida não muda nenhum máximo.
    select x.quem, x.conhecida, x.em, x.did, false, w.whatsapp_at, w.surface
      from das_vendas x join public.journey_visits w on w.tenant_id = p_tenant and w.id = x.visita where x.em < p_ini
  ),
  -- 'chamou' entra em did. Até o último número da loja ligar: o toque no botão, e a marca 'conversa' não conta em faixa nenhuma (os
  -- dias de antes não mudam). No dia coberto: a conversa. No dia que deixou de ser coberto: o toque OU a conversa, para uma queda nunca
  -- tirar ninguém. O toque a menos de um dia do fim do período vale também: a mensagem dele pode ter chegado com o número já caído.
  -- A visita de anúncio só existe porque houve a conversa.
  contadas as materialized (
    select l.quem, l.conhecida, l.em, l.no_periodo,
           case when m.ligada or not ('conversa' = any (l.did)) then l.did else array_remove(l.did, 'conversa') end
           || case when (m.ligada and 'conversa' = any (l.did))
                     or ('whatsapp' = any (l.did) and (d.de is null or l.whatsapp_at > d.fim - interval '1 day')) then array['chamou'] else '{}'::text[] end as did
      from lidas l
      left join cobertos d on l.em >= d.de and l.em < d.ate
      cross join lateral (select l.surface = 'whatsapp' or l.em >= coalesce((select min(c.de) from cobertos c), 'infinity') as ligada) m
  ),
  -- Uma vez por combinação de did (são poucas dezenas), e não por visita.
  do_did as (
    select d.did, coalesce(max(f.n), 0)::int as n
      from (select distinct c.did from contadas c) d
      left join unnest(p_faixas) with ordinality as f(quando, n)
        on case f.quando
             when 'visita' then true
             when 'interesse' then d.did && array['produto', 'video', 'chat', 'sacola', 'frete', 'checkout', 'whatsapp', 'conversa']
             when 'contato' then false when 'grupo_entrada' then false when 'pedido' then false when 'pago' then false
             else f.quando = any (d.did) end
     group by d.did
  ),
  por_visita as (
    select c.quem, bool_or(c.conhecida) as conhecida, max(d.n) as n, count(*) filter (where c.no_periodo)::int as visitas,
           min(c.em) as primeira, max(c.em) as ultima
      from contadas c join do_did d on d.did = c.did group by c.quem
  ),
  por_pedido as (
    select x.quem, max(case when x.paga then coalesce(array_position(p_faixas, 'pago'), array_position(p_faixas, 'pedido'))
                            else array_position(p_faixas, 'pedido') end) as n
      from das_vendas x group by x.quem
  ),
  contatos as (
    select distinct k.person_id as quem from public.journey_keys k
     where k.tenant_id = p_tenant and k.kind in ('telefone', 'email') and 'contato' = any (p_faixas)
  ),
  entradas as materialized (
    select k.person_id as quem, l.entered_at as em
      from public.leads l
      join public.journey_keys k on k.tenant_id = p_tenant and k.kind = 'telefone' and not k.shared and k.value = public.phone_key(l.phone)
     where l.tenant_id = p_tenant and 'grupo_entrada' = any (p_faixas)
  ),
  no_grupo as (
    select distinct c.quem from contadas c
      join entradas e on e.quem = c.quem and e.em >= c.em and e.em <= c.em + interval '7 days'
     where c.conhecida
  )
  select v.quem, v.conhecida,
         greatest(v.n, p.n, case when c.quem is not null then array_position(p_faixas, 'contato') end,
                  case when g.quem is not null then array_position(p_faixas, 'grupo_entrada') end)::int,
         v.visitas, v.primeira, v.ultima
    from por_visita v
    left join por_pedido p on p.quem = v.quem
    left join contatos c on c.quem = v.quem
    left join no_grupo g on g.quem = v.quem;
$$;
revoke all on function public.journey_rel_cone(uuid, timestamptz, timestamptz, text[], text[], text) from public, anon, authenticated;
grant execute on function public.journey_rel_cone(uuid, timestamptz, timestamptz, text[], text[], text) to service_role;

-- 7) O WhatsApp do atendimento no período: em quantos dias a faixa conta a conversa, e o tempo da primeira resposta (mediana), só das
--    conversas que a cliente começou de segunda a sábado, das 8h às 18h. Passou de 24 horas é "sem resposta"; com menos de um dia de
--    vida, ainda não é nada. Nulo em loja que nunca ligou um número: o relatório dela não muda.
create or replace function public.journey_rel_talks(p_tenant uuid, p_ini timestamptz, p_fim timestamptz)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with conversas as materialized (
    select t.first_in_at as em, t.first_reply_seconds as demora, t.first_in_at at time zone 'America/Sao_Paulo' as hora
      from public.journey_talks t
     where t.tenant_id = p_tenant and t.last_in_at >= p_ini and t.first_in_at >= p_ini and t.first_in_at < p_fim
  ), abertas as (
    select c.* from conversas c where extract(isodow from c.hora) <= 6 and extract(hour from c.hora) between 8 and 17
  ), dias as (
    select g.d at time zone 'America/Sao_Paulo' as de, (g.d + interval '1 day') at time zone 'America/Sao_Paulo' as ate
      from generate_series(p_ini at time zone 'America/Sao_Paulo', least(p_fim - interval '1 day', now()) at time zone 'America/Sao_Paulo', interval '1 day') as g(d)
  ), numeros as (
    select count(*) as todos, count(w.phone_key) as ligados
      from public.journey_sites s cross join lateral unnest(s.own_keys) as k(chave)
      left join public.journey_whatsapp w on w.tenant_id = p_tenant and w.phone_key = k.chave and w.status = 'ativa'
     where s.tenant_id = p_tenant
  )
  select jsonb_build_object(
    'dias', (select count(*) from dias),
    'pelaConversa', (select count(*) from dias d where exists (
      select 1 from public.journey_whatsapp_full f where f.tenant_id = p_tenant and f.from_at <= d.de and (f.to_at is null or f.to_at >= d.ate))),
    'numeros', n.todos, 'ligados', n.ligados,
    'conversas', (select count(*) from conversas),
    'respondidas', (select count(*) from abertas a where a.demora <= 86400),
    'semResposta', (select count(*) from abertas a where (a.demora is null or a.demora > 86400) and a.em < now() - interval '24 hours'),
    'mediana', (select round(percentile_cont(0.5) within group (order by a.demora)) from abertas a where a.demora <= 86400))
    from numeros n
   where exists (select 1 from public.journey_whatsapp w where w.tenant_id = p_tenant and w.status in ('ativa', 'caiu'))
      or exists (select 1 from public.journey_whatsapp_full f where f.tenant_id = p_tenant)
      or exists (select 1 from conversas);
$$;
revoke all on function public.journey_rel_talks(uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.journey_rel_talks(uuid, timestamptz, timestamptz) to service_role;

-- 8) O relatório. Corpo de 20261225140000 mais a troca da faixa e `conversas`, que só existe em loja com número ligado.
create or replace function public.journey_report(
  p_tenant uuid, p_de date, p_ate date, p_funil text, p_faixas text[], p_credito text, p_compras text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
set jit = off
set plan_cache_mode = force_custom_plan
as $$
declare
  a           record;
  v_ini_antes timestamptz;
  v_gasto     numeric;
  v_do_funil  numeric;
  v_faixas    jsonb;
  v_resultado jsonb;
begin
  select * into a from public.journey_rel_open(p_tenant, p_de, p_ate, p_funil, p_faixas, p_credito, p_compras);
  -- "Chamaram no WhatsApp" é a do funil WhatsApp 1 a 1; no Catálogo a faixa é mesmo o toque.
  if p_funil = 'x1' then p_faixas := array_replace(p_faixas, 'whatsapp', 'chamou'); end if;
  v_ini_antes := (p_de - (p_ate - p_de + 1))::timestamp at time zone 'America/Sao_Paulo';

  select coalesce(sum(s.cost), 0) into v_gasto from public.journey_spend(p_tenant, p_de, p_ate) s;
  if p_funil = 'todos' then
    v_do_funil := v_gasto;
  else
    select coalesce(round(sum(c.custo), 2), 0) into v_do_funil
      from public.journey_visits v
      join public.journey_rel_visit_cost(p_tenant, p_de, p_ate) c
        on c.ad_id = concat_ws('|', v.ad_id, case when v.adset ~ '^[0-9]{10,25}$' then v.adset end)
       and c.campanha = coalesce(v.campaign, '')
     where v.tenant_id = p_tenant and v.origin <> 'retroativo' and v.started_at >= a.ini and v.started_at < a.fim
       and v.landing_host || v.landing_path = any (a.paginas);
  end if;

  select jsonb_agg((select count(*) from unnest(c.f) as x(n) where x.n >= i.n) order by i.n) into v_faixas
    from (select coalesce(array_agg(k.faixa), '{}') as f
            from public.journey_rel_cone(p_tenant, a.ini, a.fim, a.paginas, p_faixas, p_compras) k) c,
         generate_series(1, cardinality(p_faixas)) as i(n);

  with
  vendas as materialized (select * from public.journey_rel_sales(p_tenant, a.ini, a.fim, p_credito, p_compras)),
  vistas as materialized (select * from public.journey_rel_sale_visits(p_tenant, a.ini, a.fim, p_compras)),
  -- Cada venda uma vez em cada funil por onde a pessoa passou antes dela.
  no_funil as materialized (
    select distinct 'todos'::text as funil, x.venda from vistas x
    union
    select g.funil, x.venda from vistas x cross join lateral unnest(x.pages) as u(pagina)
      join public.journey_rel_pages(p_tenant) g on g.pagina = u.pagina
  ),
  funis as (
    select f.chave, null::text as nome, f.ordem
      from unnest(array['todos', 'vip', 'x1', 'loja', 'catalogo', 'quiz', 'bio']) with ordinality as f(chave, ordem)
    union all
    select f.x ->> 'chave', left(f.x ->> 'nome', 80), 100 + f.ordem
      from public.journey_sites s cross join lateral jsonb_array_elements(s.custom_funnels) with ordinality as f(x, ordem)
     where s.tenant_id = p_tenant and f.x ->> 'chave' ~ '^f_[a-z0-9_-]{1,40}$'
  ),
  do_funil as (
    select count(*) as pedidos, coalesce(sum(v.valor) filter (where v.paga), 0) as vendido
      from vendas v join no_funil n on n.venda = v.venda and n.funil = p_funil
  ),
  total as (
    select count(*) as pedidos, count(*) filter (where v.paga) as pagos, coalesce(sum(v.valor) filter (where v.paga), 0) as vendido
      from vendas v
  )
  select jsonb_build_object(
    'vendido', t.vendido, 'pagos', t.pagos, 'abertos', t.pedidos - t.pagos, 'gasto', v_gasto,
    'anterior', (select jsonb_build_object('vendido', coalesce(sum(x.valor), 0), 'pagos', count(*))
                   from public.journey_rel_sales(p_tenant, v_ini_antes, a.ini, p_credito, p_compras) x where x.paga),
    'certeza', (select jsonb_object_agg(c.nome, coalesce((select sum(v.valor) from vendas v where v.paga and v.certeza = c.nome), 0))
                  from unnest(array['confirmada', 'telefone', 'declarada', 'nenhuma']) as c(nome)),
    'tipos', coalesce((
      select jsonb_agg(jsonb_build_object('tipo', x.tipo, 'valor', x.valor, 'pedidos', x.pedidos)
                       order by array_position(array['pago', 'organico', 'grupo', 'direto', 'indefinido', 'sem'], x.tipo))
        from (select v.tipo, coalesce(sum(v.valor) filter (where v.paga), 0) as valor, count(*) as pedidos from vendas v group by v.tipo) x
    ), '[]'::jsonb),
    'dias', coalesce((
      select jsonb_agg(jsonb_build_object('dia', x.dia, 'tipo', x.tipo, 'valor', x.valor) order by x.dia,
                       array_position(array['pago', 'organico', 'grupo', 'direto', 'indefinido', 'sem'], x.tipo))
        from (select (v.em at time zone 'America/Sao_Paulo')::date as dia, v.tipo, sum(v.valor) as valor
                from vendas v where v.paga group by 1, 2) x
    ), '[]'::jsonb),
    'funis', (
      select jsonb_agg(jsonb_build_object('chave', f.chave, 'nome', f.nome, 'vendido', coalesce((
                 select sum(v.valor) from vendas v join no_funil n on n.venda = v.venda and n.funil = f.chave where v.paga), 0)) order by f.ordem)
        from funis f),
    'doFunil', jsonb_build_object('vendido', d.vendido, 'pedidos', d.pedidos, 'gasto', v_do_funil),
    'faixas', v_faixas,
    'fora', case when p_funil = 'todos' then jsonb_build_object('pedidos', t.pedidos - d.pedidos, 'valor', t.vendido - d.vendido) end)
    into v_resultado
    from total t, do_funil d;
  return v_resultado || jsonb_strip_nulls(jsonb_build_object('conversas', public.journey_rel_talks(p_tenant, a.ini, a.fim)));
end;
$$;
revoke all on function public.journey_report(uuid, date, date, text, text[], text, text) from public, anon, authenticated;
grant execute on function public.journey_report(uuid, date, date, text, text[], text, text) to service_role;

-- 9) A lista de pessoas. Corpo do T1 (20261224230000) mais a troca da faixa, e sem o código de mentira da visita de anúncio.
create or replace function public.journey_people_page(
  p_tenant uuid, p_de date, p_ate date, p_funil text, p_faixas text[], p_filtro text, p_busca text, p_depois text, p_limite int)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
set jit = off
set plan_cache_mode = force_custom_plan
as $$
declare
  c_fuso      constant text := 'America/Sao_Paulo';
  a           record;
  v_busca     constant text := nullif(lower(btrim(p_busca)), '');
  v_codigo    text;
  v_telefone  text;
  v_achadas   uuid[];
  v_micros    bigint;
  v_id        uuid;
  v_limite    constant int := least(greatest(coalesce(p_limite, 50), 1), 100);
  v_resultado jsonb;
begin
  if (p_filtro in ('todos', 'sem_origem', 'comprou', 'voltou') or p_filtro ~ '^parou_[1-5]$') is not true then
    raise exception 'filtro invalido' using errcode = '22023';
  end if;
  if p_depois is not null then
    if p_depois !~ '^[0-9]{1,17}_[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
      raise exception 'pagina invalida' using errcode = '22023';
    end if;
    v_micros := split_part(p_depois, '_', 1)::bigint;
    v_id := split_part(p_depois, '_', 2)::uuid;
  end if;
  select * into a from public.journey_rel_open(p_tenant, p_de, p_ate, p_funil, p_faixas, 'ultimo', 'todas');
  -- "Chamaram no WhatsApp" é a do funil WhatsApp 1 a 1; no Catálogo a faixa é mesmo o toque.
  if p_funil = 'x1' then p_faixas := array_replace(p_faixas, 'whatsapp', 'chamou'); end if;

  if v_busca is not null then
    -- O código como codigo.ts lê: O vale 0, I e L valem 1.
    v_codigo := translate(upper(regexp_replace(v_busca, '[\s()·]', '', 'g')), 'OIL', '011');
    if v_codigo !~ '^[0-9A-HJKMNP-TV-Z]{5}$' then v_codigo := null; end if;
    if v_busca !~ '[[:alpha:]]' then v_telefone := public.phone_key(v_busca); end if;
    v_achadas := array(
      select coalesce(g.person_id, g.id) from public.journey_visitors g where g.tenant_id = p_tenant and g.code = v_codigo and g.code <> 'ZZZZZ'
      union
      select k.person_id from public.journey_keys k
       where k.tenant_id = p_tenant and k.kind = 'telefone' and not k.shared
         and k.value in (
           select v_telefone
           union all
           select public.phone_key(l.phone) from public.leads l where l.tenant_id = p_tenant and strpos(lower(l.name), v_busca) > 0
           union all
           select b.phone_key from public.bling_contacts b where b.tenant_id = p_tenant and strpos(lower(b.name), v_busca) > 0
           union all
           select public.phone_key(l.whatsapp) from public.lp_contacts l where l.tenant_id = p_tenant and strpos(lower(l.name), v_busca) > 0)
      union
      select k.person_id from public.bling_contacts b
        join public.journey_keys k on k.tenant_id = p_tenant and k.kind = 'bling' and not k.shared and k.value = b.bling_contact_id::text
       where b.tenant_id = p_tenant and strpos(lower(b.name), v_busca) > 0
      union
      select p.id from public.journey_people p join public.leads l on l.id = p.lead_id and l.tenant_id = p_tenant
       where p.tenant_id = p_tenant and strpos(lower(l.name), v_busca) > 0);
  end if;

  with
  cone as materialized (
    select * from public.journey_rel_cone(p_tenant, a.ini, a.fim, a.paginas, p_faixas, 'todas')),
  vendas as materialized (
    select v.quem, bool_or(v.conhecida) as conhecida, count(*) as pedidos, coalesce(sum(v.valor) filter (where v.paga), 0) as vendido,
           bool_or(v.paga) as comprou, bool_or(v.tipo = 'sem') as sem_origem, max(v.em) as ultima
      from public.journey_rel_sales(p_tenant, a.ini, a.fim, 'ultimo', 'todas') v where v.quem is not null group by v.quem
  ),
  achadas as (
    -- Quem a busca achou e não tem nada no período.
    select u.id as quem, p.id is not null as conhecida, coalesce(v.ultima, p.first_seen_at, g.last_seen_at) as ultima, v.primeira
      from unnest(v_achadas) as u(id)
      left join public.journey_people p on p.tenant_id = p_tenant and p.id = u.id
      left join public.journey_visitors g on g.tenant_id = p_tenant and g.id = u.id
      cross join lateral (
        select max(w.started_at) as ultima, min(w.started_at) as primeira from public.journey_visits w
         where w.tenant_id = p_tenant and w.origin <> 'retroativo'
           and (w.person_id = u.id or (w.visitor_id = u.id and w.person_id is null))) v
     where p_filtro = 'todos' and u.id not in (select c.quem from cone c) and u.id not in (select v.quem from vendas v)
  ),
  todas as (
    select quem, coalesce(c.conhecida, v.conhecida) as conhecida, c.faixa, coalesce(c.visitas, 0) as visitas, c.primeira,
           greatest(c.ultima, v.ultima) as ultima, c.ultima as ultima_visita, coalesce(v.pedidos, 0) as pedidos,
           coalesce(v.vendido, 0) as vendido, coalesce(v.comprou, false) as comprou, coalesce(v.sem_origem, false) as sem_origem
      from cone c full join vendas v using (quem)
     where c.quem is not null or p_funil = 'todos' or (p_filtro = 'todos' and quem = any (v_achadas))
    union all
    select x.quem, x.conhecida, null, 0, x.primeira, x.ultima, null, 0, 0, false, false from achadas x
  ),
  escolhidas as (
    select t.*, (extract(epoch from t.ultima) * 1000000)::bigint as micros
      from todas t
     where (v_busca is null or t.quem = any (v_achadas))
       and case
             when p_filtro = 'sem_origem' then t.sem_origem
             when p_filtro = 'comprou' then t.comprou
             when p_filtro = 'voltou' then t.visitas > 0 and exists (
               select 1 from public.journey_visits w
                where w.tenant_id = p_tenant and w.origin <> 'retroativo'
                  and (w.person_id = t.quem or (w.visitor_id = t.quem and w.person_id is null))
                  and w.started_at < date_trunc('day', t.ultima_visita at time zone c_fuso) at time zone c_fuso)
             when p_filtro like 'parou%' then t.faixa = right(p_filtro, 1)::int
             else true end
  ),
  pagina as materialized (
    select e.*, row_number() over (order by e.micros desc, e.quem desc) as n
      from escolhidas e where v_micros is null or (e.micros, e.quem) < (v_micros, v_id)
     order by e.micros desc, e.quem desc limit v_limite + 1
  )
  select jsonb_build_object(
    'pessoas', coalesce(jsonb_agg(jsonb_build_object(
        'id', p.quem, 'anonima', not p.conhecida, 'nome', c.nome, 'telefone', c.telefone, 'codigo', g.code,
        'tipo', o.kind, 'canal', o.channel, 'campanha', o.campaign, 'via', o.person_via, 'faixa', p.faixa, 'visitas', p.visitas,
        'primeira', p.primeira, 'ultima', p.ultima, 'pedidos', p.pedidos, 'vendido', p.vendido) order by p.n)
      filter (where p.n <= v_limite), '[]'::jsonb),
    'proxima', max(p.micros || '_' || p.quem) filter (where p.n = v_limite and exists (select 1 from pagina q where q.n > v_limite)))
    into v_resultado
    from pagina p
    left join lateral public.journey_rel_contact(p_tenant, p.quem) c on p.conhecida
    left join lateral (
      select h.code from public.journey_visitors h
       where h.tenant_id = p_tenant and (h.person_id = p.quem or h.id = p.quem) and h.code <> 'ZZZZZ' order by h.last_seen_at desc, h.id desc limit 1) g on true
    left join lateral (
      select w.kind, w.channel, w.campaign, w.person_via from public.journey_visits w
       where w.tenant_id = p_tenant and w.origin <> 'retroativo' and w.started_at < a.fim
         and (w.person_id = p.quem or (w.visitor_id = p.quem and w.person_id is null))
       order by (w.kind is not distinct from 'direto'), w.started_at desc, w.id limit 1) o on true;
  return v_resultado;
end;
$$;
revoke all on function public.journey_people_page(uuid, date, date, text, text[], text, text, text, int) from public, anon, authenticated;
grant execute on function public.journey_people_page(uuid, date, date, text, text[], text, text, text, int) to service_role;

-- 10) A ficha. Corpo do T1 (20261224230000) mais as conversas: quando chamou, em que número da loja e em quanto tempo responderam.
create or replace function public.journey_person(p_tenant uuid, p_pessoa uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c_credito   constant text := 'ultimo';
  v_id        uuid := p_pessoa;
  v_prox      uuid;
  v_conhecida boolean;
  v_desde     timestamptz;
  v_bling     boolean;
begin
  loop
    select p.merged_into, p.first_seen_at into v_prox, v_desde from public.journey_people p where p.tenant_id = p_tenant and p.id = v_id;
    v_conhecida := found;
    exit when not v_conhecida or v_prox is null;
    v_id := v_prox;
  end loop;
  if not v_conhecida then
    -- Visitante que já tem pessoa abre a pessoa.
    select g.person_id, g.first_seen_at into v_prox, v_desde from public.journey_visitors g where g.tenant_id = p_tenant and g.id = v_id;
    if not found then return null; end if;
    if v_prox is not null then return public.journey_person(p_tenant, v_prox); end if;
  end if;
  v_bling := exists (select 1 from public.bling_connections b where b.tenant_id = p_tenant and b.status = 'ativa');

  return (
    with
    visitas as (
      select w.* from public.journey_visits w
       where w.tenant_id = p_tenant and (w.person_id = v_id or (w.visitor_id = v_id and w.person_id is null))
       order by w.started_at desc, w.id desc limit 200
    ),
    navegadores as (
      select g.code, g.device, g.last_seen_at, g.id from public.journey_visitors g
       where g.tenant_id = p_tenant and (g.person_id = v_id or g.id = v_id) and g.code <> 'ZZZZZ'
    ),
    pedidos as (
      select s.id, o.id as pedido, coalesce(o.created_at, s.sold_at) as em, coalesce(o.value, s.value) as valor,
             case when o.id is not null then 'paga'
                  when s.status = 'paga' and (v_bling or s.bling_order_id is not null) then 'aberta' else s.status end as situacao,
             case when s.bling_order_id is not null or o.source = 'bling' then 'bling' when s.yampi_order_id is not null then 'yampi' else 'manual' end as origem,
             s.first_purchase, s.declared,
             coalesce(case when jsonb_array_length(s.items) > 0 then s.items end, (
               select jsonb_agg(jsonb_build_object('nome', i.name, 'sku', null, 'quantidade', i.quantity, 'preco', i.unit_price) order by i.position, i.id)
                 from public.order_items i where i.tenant_id = p_tenant and i.order_id = o.id)) as itens
        from public.journey_sales s
        left join public.orders o on o.id = s.order_id and o.tenant_id = p_tenant
       where s.tenant_id = p_tenant and (s.person_id = v_id or (s.person_id is null and s.visitor_id in (select n.id from navegadores n)))
         and num_nonnulls(s.order_id, s.bling_order_id, s.yampi_order_id) > 0
       order by 3 desc, s.id desc limit 200
    ),
    creditos as (
      select c.sale_id, c.model, jsonb_build_object('via', c.via, 'certeza', c.certainty, 'visitaId', c.visit_id, 'tipo', c.kind, 'canal', c.channel,
               'campanha', c.campaign, 'conjunto', c.adset, 'anuncio', c.ad, 'palavra', c.keyword, 'pagina', c.landing) as x
        from public.journey_sale_credits c where c.tenant_id = p_tenant and c.sale_id in (select p.id from pedidos p)
    )
    select jsonb_build_object(
      'id', v_id, 'anonima', not v_conhecida, 'nome', c.nome, 'telefone', c.telefone, 'desde', v_desde,
      'temEmail', exists (select 1 from public.journey_keys k where k.tenant_id = p_tenant and k.person_id = v_id and k.kind = 'email'),
      'codigos', coalesce((select jsonb_agg(n.code order by n.last_seen_at desc, n.id) from navegadores n), '[]'::jsonb),
      'aparelhos', coalesce((select jsonb_agg(distinct n.device) filter (where n.device is not null) from navegadores n), '[]'::jsonb),
      'visitas', coalesce((
        select jsonb_agg(jsonb_build_object('id', w.id, 'em', w.started_at, 'ate', w.last_at, 'medida', w.origin <> 'retroativo',
                 'superficie', w.surface, 'entrada', w.landing_host || w.landing_path, 'tipo', w.kind, 'canal', w.channel, 'campanha', w.campaign,
                 'conjunto', w.adset, 'anuncio', w.ad, 'palavra', w.keyword, 'via', w.person_via, 'fez', to_jsonb(w.did),
                 'paginas', to_jsonb(w.pages), 'produtos', to_jsonb(w.products), 'contato', w.contact_at, 'whatsapp', w.whatsapp_at,
                 'sacola', w.cart_at, 'pagamento', w.checkout_at, 'cidade', w.city, 'estado', w.region) order by w.started_at desc, w.id desc)
          from visitas w), '[]'::jsonb),
      'conversas', coalesce((
        select jsonb_agg(jsonb_build_object('em', t.first_in_at, 'numero', t.phone_key,
                 'resposta', case when t.first_reply_seconds <= 86400 then t.first_reply_seconds end,
                 'semResposta', coalesce(t.first_reply_seconds, 86401) > 86400 and t.first_in_at < now() - interval '24 hours')
                 order by t.first_in_at desc, t.id)
          from (select c.* from public.journey_talks c
                 where c.tenant_id = p_tenant and c.person_id = v_id and c.first_in_at is not null
                 order by c.first_in_at desc, c.id limit 200) t), '[]'::jsonb),
      'grupos', coalesce((
        select jsonb_agg(jsonb_build_object('em', l.entered_at, 'grupo', l.source_group_name) order by l.entered_at desc, l.id)
          from public.leads l
         where l.tenant_id = p_tenant and public.phone_key(l.phone) in (
           select k.value from public.journey_keys k
            where k.tenant_id = p_tenant and k.person_id = v_id and k.kind = 'telefone' and not k.shared)), '[]'::jsonb),
      'pedidos', coalesce((
        select jsonb_agg(jsonb_build_object('id', p.id, 'pedidoId', p.pedido, 'em', p.em, 'valor', p.valor, 'situacao', p.situacao,
                 'origem', p.origem, 'primeira', p.first_purchase, 'contada', p.declared, 'itens', p.itens,
                 'ultimo', (select k.x from creditos k where k.sale_id = p.id and k.model = c_credito),
                 'primeiro', (select k.x from creditos k where k.sale_id = p.id and k.model <> c_credito)) order by p.em desc, p.id desc)
          from pedidos p), '[]'::jsonb))
      from (select 1) um left join lateral public.journey_rel_contact(p_tenant, v_id) c on v_conhecida);
end;
$$;
revoke all on function public.journey_person(uuid, uuid) from public, anon, authenticated;
grant execute on function public.journey_person(uuid, uuid) to service_role;

-- 11) A conversa não é volta ao site, nem visita que peça permissão de anúncio: sem isto, quem chamou por um anúncio viraria "contato
--     bom" para a Meta e o Google, e a venda de quem nunca abriu o site deixaria de seguir a escolha da loja. E esquecer guarda o hash do contato,
--     apaga também as conversas da chave de WhatsApp dela e deixa a visita de anúncio onde está. As três funções têm outros donos (C2,
--     C3 e W1) e mudam em paralelo: aqui só entra o que falta, no corpo que estiver no banco.
do $$
declare
  v_troca record;
  v_corpo text;
begin
  for v_troca in select * from (values
    ('public.conversion_collect(uuid,timestamptz,text[],boolean,uuid,integer)',
     'where v.tenant_id = p_tenant and v.person_id is not null', 'where v.tenant_id = p_tenant and v.surface <> ''whatsapp'' and v.person_id is not null'),
    ('public.conversion_collect(uuid,timestamptz,text[],boolean,uuid,integer)',
     'and a.person_id = v.person_id and a.origin <> ''retroativo''', 'and a.person_id = v.person_id and a.surface <> ''whatsapp'' and a.origin <> ''retroativo'''),
    ('public.audience_page(uuid,uuid,text,text,integer)',
     'where v.tenant_id = p_tenant group by v.person_id', 'where v.tenant_id = p_tenant and v.surface <> ''whatsapp'' group by v.person_id'),
    ('public.journey_forget(uuid,uuid)',
     'and v.person_id = any (v_todas) and g.id <> all (v_dela)', 'and v.person_id = any (v_todas) and v.surface <> ''whatsapp'' and g.id <> all (v_dela)'),
    ('public.journey_forget(uuid,uuid)',
     '  delete from public.journey_talks t
   where t.tenant_id = p_tenant
     and (t.person_id = any (v_todas)', '  insert into public.journey_talk_blocks (tenant_id, contact_hash, forgotten_at)
  select p_tenant, public.journey_talk_hash(p_tenant, x.contato), clock_timestamp()
    from (select t.contact_ref as contato from public.journey_talks t where t.tenant_id = p_tenant and t.person_id = any (v_todas)
          union
          select k.value from public.journey_keys k
           where k.tenant_id = p_tenant and k.person_id = any (v_todas) and k.kind = ''whatsapp'' and not k.shared) x
  on conflict (tenant_id, contact_hash) do update set forgotten_at = excluded.forgotten_at;
  delete from public.journey_talks t
   where t.tenant_id = p_tenant
     and (t.person_id = any (v_todas)
          or t.contact_ref in (select k.value from public.journey_keys k
                                where k.tenant_id = p_tenant and k.person_id = any (v_todas) and k.kind = ''whatsapp'' and not k.shared)')
  ) as t(funcao, de, para) loop
    v_corpo := pg_get_functiondef(v_troca.funcao::regprocedure);
    if strpos(v_corpo, v_troca.para) > 0 then continue; end if;
    if (length(v_corpo) - length(replace(v_corpo, v_troca.de, ''))) <> length(v_troca.de) then
      raise exception 'corpo de % mudou: refazer a condicao do W2', v_troca.funcao;
    end if;
    execute replace(v_corpo, v_troca.de, v_troca.para);
  end loop;
end $$;
