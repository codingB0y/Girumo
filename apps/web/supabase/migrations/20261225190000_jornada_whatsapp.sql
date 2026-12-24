-- 2026-12-25 — Jornada, W1: o WhatsApp do atendimento pela API oficial (Zernio). Só a ligação e o aviso: ligar a conversa à
-- visita, à pessoa e à venda é o W2. Depende do C3 (20261225090000) e de 20261225120000, donos dos corpos refeitos aqui.
--
-- Nada aqui guarda texto de mensagem, código de mensagem nem telefone de quem escreveu.
-- Idempotente. O gate de drift não vê RLS, ACL, CHECK, índice nem gatilho: conferir com
-- infra/tests/jornada-whatsapp-check.sql.

-- 1) Liberação por loja, no molde de meta_ads_enabled. Quem liga é o admin.
alter table public.tenant_settings
  add column if not exists whatsapp_api_enabled boolean not null default false;
comment on column public.tenant_settings.whatsapp_api_enabled is
  'WhatsApp do atendimento pela API oficial liberado para a loja (admin). Só o servidor muda (tenant_settings_guard_whatsapp_api_flag).';

create or replace function public.tenant_settings_guard_whatsapp_api_flag()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      if new.whatsapp_api_enabled is true then
        raise exception 'whatsapp_api_enabled so pode ser alterado pelo servidor' using errcode = '42501';
      end if;
    elsif new.whatsapp_api_enabled is distinct from old.whatsapp_api_enabled then
      raise exception 'whatsapp_api_enabled so pode ser alterado pelo servidor' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.tenant_settings_guard_whatsapp_api_flag() from public, anon, authenticated;
grant execute on function public.tenant_settings_guard_whatsapp_api_flag() to service_role;

drop trigger if exists tenant_settings_guard_whatsapp_api_flag on public.tenant_settings;
create trigger tenant_settings_guard_whatsapp_api_flag
  before insert or update on public.tenant_settings
  for each row execute function public.tenant_settings_guard_whatsapp_api_flag();

-- 2) Os números da loja ligados. Um por linha: a loja atende por vários. `id` é o que vai em endereço e na tela, para o
--    telefone não ir. `profile_ref` e `account_ref` são os nomes do provedor.
create table if not exists public.journey_whatsapp (
  tenant_id         uuid not null references public.organizations(id) on delete cascade,
  phone_key         text not null,
  id                uuid not null default gen_random_uuid(),
  provider          text not null default 'zernio',
  profile_ref       text not null,
  account_ref       text,
  status            text not null default 'pendente',
  status_at         timestamptz not null default now(),
  connected_by      uuid,
  connected_at      timestamptz,
  last_signal_at    timestamptz,
  last_error        text,
  lists_ack_by      uuid,
  lists_ack_at      timestamptz,
  history_purged_at timestamptz,
  created_at        timestamptz not null default now(),
  constraint journey_whatsapp_pkey primary key (tenant_id, phone_key),
  constraint journey_whatsapp_id_key unique (id),
  constraint journey_whatsapp_telefone_valido check (phone_key ~ '^[1-9][0-9]{9}$'),
  constraint journey_whatsapp_provedor_valido check (provider in ('zernio')),
  constraint journey_whatsapp_situacao_valida check (status in ('pendente', 'ativa', 'caiu', 'cancelada')),
  constraint journey_whatsapp_ligada_tem_conta check (status in ('pendente', 'cancelada') or (account_ref is not null and connected_at is not null)),
  constraint journey_whatsapp_perfil_tamanho check (char_length(profile_ref) between 1 and 64),
  constraint journey_whatsapp_conta_tamanho check (char_length(account_ref) between 1 and 64),
  constraint journey_whatsapp_erro_valido check (last_error in ('desconectou', 'app_desconectado', 'outro_provedor', 'sem_aviso', 'removida'))
);
comment on table public.journey_whatsapp is
  'Jornada: números do atendimento ligados pela API oficial. pendente = a loja saiu para conectar; cancelada = desligada ou desistida, guardada até o cron confirmar que nada ficou no provedor. Só service_role.';
comment on column public.journey_whatsapp.status_at is
  'A hora do fato que pôs a situação: um aviso mais velho que ela, atrasado ou repetido, não muda nada.';
comment on column public.journey_whatsapp.lists_ack_at is
  'Quando a loja marcou que entendeu que as listas de transmissão deste número param; lists_ack_by é quem.';
-- Um número só entra numa loja da Girumo. A pendente não conta: qualquer uma pode escrever o telefone de outra, e quem prova
-- que é dono é o cadastro da Meta.
create unique index if not exists journey_whatsapp_um_dono_key on public.journey_whatsapp (phone_key) where status in ('ativa', 'caiu');
create unique index if not exists journey_whatsapp_conta_key on public.journey_whatsapp (account_ref) where account_ref is not null;
alter table public.journey_whatsapp enable row level security;
revoke all on table public.journey_whatsapp from public, anon, authenticated;
grant select, insert, update, delete on table public.journey_whatsapp to service_role;

-- 3) As conversas: só o id da conversa no provedor, as horas e o número da loja. person_id, visit_id, ad_id e ctwa_clid
--    ficam vazias até o W2.
create table if not exists public.journey_talks (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.organizations(id) on delete cascade,
  phone_key           text not null,
  contact_ref         text not null,
  person_id           uuid,
  visit_id            uuid,
  started_at          timestamptz not null,
  first_in_at         timestamptz,
  last_in_at          timestamptz,
  last_out_at         timestamptz,
  last_at             timestamptz not null,
  first_reply_seconds integer,
  reply_marks         timestamptz[] not null default '{}',
  ad_id               text,
  ctwa_clid           text,
  constraint journey_talks_conversa_key unique (tenant_id, contact_ref, started_at),
  constraint journey_talks_person_fk foreign key (tenant_id, person_id)
    references public.journey_people (tenant_id, id) on delete set null (person_id),
  constraint journey_talks_visit_fk foreign key (tenant_id, visit_id)
    references public.journey_visits (tenant_id, id) on delete set null (visit_id),
  constraint journey_talks_telefone_valido check (phone_key ~ '^[1-9][0-9]{9}$'),
  constraint journey_talks_contato_tamanho check (char_length(contact_ref) between 1 and 100),
  constraint journey_talks_horas_validas check (last_at >= started_at),
  constraint journey_talks_resposta_valida check (first_reply_seconds >= 0),
  constraint journey_talks_marcas_teto check (cardinality(reply_marks) <= 200),
  constraint journey_talks_anuncio_tamanho check (char_length(ad_id) <= 64 and char_length(ctwa_clid) <= 500)
);
comment on table public.journey_talks is
  'Jornada: conversas do WhatsApp do atendimento, só com as horas. Sem texto, sem código e sem telefone de quem escreveu. Só service_role.';
comment on column public.journey_talks.contact_ref is 'O id da conversa no provedor (conversation.id). Não é telefone.';
comment on column public.journey_talks.reply_marks is
  'As horas das respostas da loja que ainda podem ser a primeira, se um aviso atrasado trouxer uma pergunta mais antiga.';
create index if not exists journey_talks_numero_idx on public.journey_talks (tenant_id, last_in_at desc) where last_in_at is not null;
create index if not exists journey_talks_vencidas_idx on public.journey_talks (tenant_id, last_at);
create index if not exists journey_talks_pessoa_idx on public.journey_talks (tenant_id, person_id) where person_id is not null;
create index if not exists journey_talks_visita_idx on public.journey_talks (tenant_id, visit_id) where visit_id is not null;
alter table public.journey_talks enable row level security;
revoke all on table public.journey_talks from public, anon, authenticated;
grant select, insert, update, delete on table public.journey_talks to service_role;

-- 4) Uma mensagem. O que fica depende só de QUAIS mensagens existiram, nunca da ordem nem de quantas vezes o aviso veio:
--    conversa é um grupo de mensagens sem 7 dias de silêncio no meio, e a primeira resposta é a primeira saída a partir da
--    primeira entrada. O limite é reply_marks: passou de 200 respostas sem nenhuma pergunta antes, as mais velhas saem da conta.
--    Falso = não é deste número, ou é de antes de ele ser ligado, ou do futuro.
create or replace function public.journey_talk_hit(p_tenant uuid, p_conta text, p_contato text, p_direcao text, p_em timestamptz)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c_silencio constant interval := interval '7 days';
  v_numero   record;
  v_linha    record;
  v_fica     public.journey_talks;
  v_nova     public.journey_talks;
  v_marcas   timestamptz[] := '{}';
  v_resposta timestamptz;
begin
  if p_direcao is null or p_direcao not in ('chegou', 'saiu') then raise exception 'direcao_invalida'; end if;
  if p_em is null or p_em > clock_timestamp() + interval '5 minutes' then return false; end if;
  select w.phone_key, w.last_signal_at into v_numero
    from public.journey_whatsapp w
    join public.tenant_settings s on s.tenant_id = w.tenant_id and s.journey_enabled and s.whatsapp_api_enabled
   where w.tenant_id = p_tenant and w.account_ref = p_conta and w.status in ('ativa', 'caiu') and w.connected_at <= p_em;
  if not found then return false; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('journey_talks:' || p_tenant::text || ':' || p_contato, 0));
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
      v_nova.visit_id := coalesce(v_nova.visit_id, v_linha.visit_id);
      v_nova.ad_id := coalesce(v_nova.ad_id, v_linha.ad_id);
      v_nova.ctwa_clid := coalesce(v_nova.ctwa_clid, v_linha.ctwa_clid);
    end if;
    v_marcas := v_marcas || v_linha.reply_marks;
  end loop;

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
  select min(m) into v_resposta from unnest(v_marcas) as x(m) where m >= v_nova.first_in_at;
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
           ctwa_clid = v_nova.ctwa_clid
     where t.tenant_id = p_tenant and t.id = v_fica.id;
  end if;

  -- O último sinal anda de minuto em minuto: numa conversa corrida, a linha do número não é regravada a cada mensagem.
  if v_numero.last_signal_at is null or v_numero.last_signal_at < p_em - interval '1 minute' then
    update public.journey_whatsapp w set last_signal_at = p_em
     where w.tenant_id = p_tenant and w.account_ref = p_conta and (w.last_signal_at is null or w.last_signal_at < p_em);
  end if;
  return true;
end;
$$;
comment on function public.journey_talk_hit(uuid, text, text, text, timestamptz) is
  'Jornada: conta uma mensagem do WhatsApp do atendimento, só pela direção e pela hora. Repetida ou fora de ordem dá no mesmo. Só service_role.';
revoke all on function public.journey_talk_hit(uuid, text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.journey_talk_hit(uuid, text, text, text, timestamptz) to service_role;

-- 5) As conversas em que a cliente escreveu hoje e nos últimos 7 dias (contando hoje), por número da loja.
create or replace function public.journey_talk_counts(p_tenant uuid)
returns table (phone_key text, hoje bigint, sete bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with dia as (select date_trunc('day', now() at time zone 'America/Sao_Paulo') as d)
  select t.phone_key,
         count(*) filter (where t.last_in_at >= dia.d at time zone 'America/Sao_Paulo'),
         count(*)
    from public.journey_talks t, dia
   where t.tenant_id = p_tenant and t.last_in_at >= (dia.d - interval '6 days') at time zone 'America/Sao_Paulo'
   group by t.phone_key;
$$;
comment on function public.journey_talk_counts(uuid) is
  'Jornada: conversas de WhatsApp com mensagem da cliente hoje e em 7 dias, por número da loja. Só service_role.';
revoke all on function public.journey_talk_counts(uuid) from public, anon, authenticated;
grant execute on function public.journey_talk_counts(uuid) to service_role;

-- 5b) A queda e a volta de um número, com o aviso do sino na mesma transação: sem isso, um erro no meio deixaria o número
--     caído sem ninguém saber. Só vira quem está em p_de e com um fato mais velho que p_em. '{final}' no texto vira os 4
--     últimos dígitos.
create or replace function public.journey_whatsapp_turn(
  p_tenant uuid, p_id uuid, p_caiu boolean, p_motivo text, p_em timestamptz, p_titulo text, p_corpo text, p_href text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_chave text;
begin
  update public.journey_whatsapp w
     set status = case when p_caiu then 'caiu' else 'ativa' end, last_error = case when p_caiu then p_motivo end, status_at = p_em
   where w.tenant_id = p_tenant and w.id = p_id and w.status = case when p_caiu then 'ativa' else 'caiu' end and w.status_at <= p_em
  returning w.phone_key into v_chave;
  if not found then return false; end if;
  delete from public.notifications n where n.tenant_id = p_tenant and n.type = 'whatsapp_api' and n.href = p_href;
  if p_caiu then
    insert into public.notifications (tenant_id, type, title, body, href)
      values (p_tenant, 'whatsapp_api', p_titulo, replace(p_corpo, '{final}', right(v_chave, 4)), p_href);
  end if;
  return true;
end;
$$;
comment on function public.journey_whatsapp_turn(uuid, uuid, boolean, text, timestamptz, text, text, text) is
  'Jornada: o número do WhatsApp do atendimento caiu ou voltou, com o aviso do sino junto. Só service_role.';
revoke all on function public.journey_whatsapp_turn(uuid, uuid, boolean, text, timestamptz, text, text, text) from public, anon, authenticated;
grant execute on function public.journey_whatsapp_turn(uuid, uuid, boolean, text, timestamptz, text, text, text) to service_role;

-- 6) Junção. Corpo do C3 (20261225090000) mais as conversas.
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
  update public.journey_talks t set person_id = v_fica where t.tenant_id = p_tenant and t.person_id = v_sai;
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
  'Jornada: a pessoa p_sai passa a ser a p_fica (chaves, visitantes, visitas, vendas, conversões, conversas, públicos) e aponta para ela. Só service_role.';
revoke all on function public.journey_merge(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.journey_merge(uuid, uuid, uuid) to service_role;

-- 7) Esquecer. Corpo do C3 (20261225090000) mais as conversas.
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
  -- As conversas de WhatsApp dela somem. A de outra pessoa que apontava uma visita dela só perde a visita.
  delete from public.journey_talks t
   where t.tenant_id = p_tenant
     and (t.person_id = any (v_todas) or (t.person_id is null and t.visit_id = any (v_vistas)));
  update public.journey_talks t set visit_id = null where t.tenant_id = p_tenant and t.visit_id = any (v_vistas);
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
  'Jornada: apaga a pessoa e as chaves dela e solta as visitas e as vendas (o valor e a origem ficam), apaga as conversas de WhatsApp dela, marca os cadastros e as conversas do chat (forgotten_at), tira da fila as conversões que não saíram e põe na fila a saída dela dos públicos. Falso quando ela não existe nesta loja. Só service_role.';
revoke all on function public.journey_forget(uuid, uuid) from public, anon, authenticated;
grant execute on function public.journey_forget(uuid, uuid) to service_role;

-- 8) Faxina. Corpo de 20261225120000 mais as conversas.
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
  v_buscas     integer := 0;
  v_conversas  integer := 0;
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
                              'termos', 0, 'cliques', 0, 'conversoes', 0, 'buscas', 0, 'conversas', 0);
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

    with vencidas as materialized (
      select d.day, d.page, d.query from public.organic_queries_daily d
       where d.tenant_id = v_loja and d.day < ((now() at time zone 'America/Sao_Paulo') - interval '16 months')::date
       order by d.day limit p_limite - v_buscas for update skip locked)
    delete from public.organic_queries_daily q using vencidas x
     where q.tenant_id = v_loja and (q.day, q.page, q.query) = (x.day, x.page, x.query);
    get diagnostics v_n = row_count;
    v_buscas := v_buscas + v_n;

    with vencidas as materialized (
      select c.id from public.journey_talks c
       where c.tenant_id = v_loja and c.last_at < v_ate_visita
       order by c.last_at limit p_limite - v_conversas for update skip locked)
    delete from public.journey_talks t using vencidas where t.tenant_id = v_loja and t.id = vencidas.id;
    get diagnostics v_n = row_count;
    v_conversas := v_conversas + v_n;
  end loop;

  return jsonb_build_object('eventos', v_eventos, 'visitas', v_visitas, 'visitantes', v_visitantes,
                            'vendas', v_vendas, 'paginas', v_paginas, 'termos', v_termos, 'cliques', v_cliques,
                            'conversoes', v_conversoes, 'buscas', v_buscas, 'conversas', v_conversas);
end;
$$;
comment on function public.journey_clean(int, int, int) is
  'Jornada: apaga evento e visita vencidos e o visitante que ficou sem visita, menos o de quem respondeu "só medir"; a venda sem nenhum id e a página achada que ninguém visita; o termo e o clique do Google, a conversão e a conversa de WhatsApp tão velhos quanto a visita; a busca de graça com mais de 16 meses. Só service_role (cron).';
revoke all on function public.journey_clean(int, int, int) from public, anon, authenticated;
grant execute on function public.journey_clean(int, int, int) to service_role;
