-- 20/12/2026 - A Oferta Relampago saiu do produto (PRs #683 site, #685 painel, #687 modelo de pagina).
-- Esta migracao tira o que sobrou no banco. Roda DEPOIS do codigo novo estar no ar: o painel e o
-- webhook ja nao leem nem escrevem nenhuma destas tabelas.
--
-- 1. app.promote_due_schedules perde o bloco "Funil: etapa relampago", que abria a oferta-rascunho
--    ligada ao post quando o agendamento disparava. O resto do corpo e o de prod em 20/12/2026, sem
--    mudanca (mesmo retorno, SECURITY DEFINER, search_path e grants: create or replace mantem o ACL).
-- 2. Saem as funcoes que so a oferta usava: claim_next_flash_entry, release_expired_flash_claims e
--    app.lid_map_from_history (chamada so pelo bloco do item 1).
-- 3. Saem as quatro tabelas flash_offer*. Nenhuma tabela de fora aponta para elas (conferido em prod
--    por pg_constraint em 20/12/2026); a ordem abaixo vai das filhas para a mae. Em prod eram 8 ofertas,
--    nenhuma aberta, a ultima de 22/09/2026. Apagar foi decisao do Igor (20/12/2026).
--
-- Idempotente: create or replace + drop ... if exists. Rodar duas vezes nao falha.

create or replace function app.promote_due_schedules(max_schedules integer default 50)
returns integer
language plpgsql
security definer
set search_path to 'public', 'app'
as $function$
declare
  promoted integer := 0;
  s record;
  step interval;
  next_at timestamptz;
  v_broadcast public.broadcasts;
  v_missed boolean;
  v_sem_plano boolean;
  v_run_antes uuid;
begin
  for s in
    select sc.id, sc.tenant_id, sc.broadcast_id, sc.campaign_message_id, sc.name, sc.scheduled_at, sc.recurrence
    from public.schedules sc
    where sc.status = 'pending'
      and sc.scheduled_at <= now()
      -- Horario cravado (10:00:00) e assinatura de robo: cada ocorrencia espera mais 0 a 7 min,
      -- o mesmo atraso em todas as rodadas do housekeeping e diferente de um dia para o outro no
      -- recorrente. "Perdeu a hora" segue contado do scheduled_at: o atraso so gasta parte da folga.
      and sc.scheduled_at + app.atraso_do_agendamento(sc.id, sc.scheduled_at) <= now()
    order by sc.scheduled_at asc
    limit greatest(max_schedules, 1)
    for update skip locked
  loop
    -- Agendamento sem post (20261109120000): schedules.broadcast_id e um FK com ON DELETE SET NULL, entao
    -- apagar o post deixa o agendamento pendente e sem destino. Antes, a rodada nao fazia nada e so
    -- avancava a data, todo dia, em silencio: a loja acreditava num post diario que nao existia (dois
    -- recorrentes em prod, 2026-11). Encerra, avisa a loja e registra; o recorrente nao volta sozinho.
    if s.broadcast_id is null and s.campaign_message_id is null then
      update public.schedules
      set status = 'failed'::public.schedule_status, last_run_at = now(), updated_at = now()
      where id = s.id;
      insert into public.notifications (tenant_id, type, title, body, href)
      values (
        s.tenant_id,
        'agendamento_sem_post',
        'Agendamento encerrado: o post foi apagado',
        format('O agendamento "%s" (%s) não tem mais post para enviar, porque o post foi apagado. Ele foi encerrado e não vai mais sair. Para voltar a postar nesse horário, agende de novo a partir de um post.',
               s.name,
               case s.recurrence::text when 'daily' then 'diário' when 'weekly' then 'semanal' else 'único' end),
        '/painel/disparos');
      insert into public.logs (tenant_id, level, event, message, metadata)
      values (
        s.tenant_id, 'warn', 'agendamento_sem_post',
        format('Agendamento "%s" encerrado: o post vinculado foi apagado', s.name),
        jsonb_build_object('schedule_id', s.id, 'recurrence', s.recurrence, 'scheduled_at', s.scheduled_at));
      continue;
    end if;
    -- Perdeu a hora (worker/VPS fora do ar): nao dispara atrasado. Mensagem de
    -- oferta fora do horario e pior que mensagem nenhuma.
    v_missed := now() - s.scheduled_at > app.missed_send_tolerance();
    -- Loja sem plano (cancelou, inadimplente, boleto vencido) nao dispara
    -- sozinha. O recorrente fica pendente e volta se ela reassinar.
    v_sem_plano := not app.tenant_concede_plano(s.tenant_id);

    if (v_missed or v_sem_plano) and s.recurrence = 'none' and s.broadcast_id is not null then
      update public.broadcasts
      set status = 'failed',
          error = case
            when v_sem_plano then 'Não enviado: a assinatura não está ativa.'
            else 'Não enviado: perdeu o horário agendado (servidor fora do ar).'
          end,
          updated_at = now()
      where id = s.broadcast_id
        and tenant_id = s.tenant_id
        and status in ('draft', 'sent', 'failed');
    end if;

    if not v_missed and not v_sem_plano and s.broadcast_id is not null then
      -- A rodada do post antes do enqueue: so uma rodada NOVA com status failed e o corte do teto
      -- (os outros failed do enqueue nao trocam o run_id).
      select b.run_id into v_run_antes
      from public.broadcasts b
      where b.id = s.broadcast_id
        and b.tenant_id = s.tenant_id;

      v_broadcast := app.enqueue_broadcast(s.tenant_id, s.broadcast_id);
      -- Contagem inalterada de proposito: "promovido" sempre quis dizer
      -- "agendamento com broadcast que chegou na hora", nao "mensagem que saiu".
      promoted := promoted + 1;

      -- Teto de posts por grupo (20261026120000): se TODOS os grupos ja estavam no teto, o post
      -- voltou failed numa rodada nova, so com as linhas de fora (payload.foraDoTeto). O lojista nao
      -- estava olhando: avisa. Corte parcial nao avisa, o post saiu para os outros grupos.
      if v_broadcast.id is not null
         and v_broadcast.status = 'failed'
         and v_broadcast.run_id is distinct from v_run_antes
         and exists (
           select 1
           from public.engine_commands c
           where c.tenant_id = s.tenant_id
             and c.origin_kind = 'broadcast'
             and c.origin_id = s.broadcast_id
             and c.origin_run_id = v_broadcast.run_id
             and c.payload ->> 'foraDoTeto' = 'true'
         ) then
        insert into public.notifications (tenant_id, type, title, body, href)
        values (
          s.tenant_id,
          'teto_posts_grupo',
          'Post agendado não saiu',
          format(
            'O post agendado "%s" não saiu: todos os grupos já tinham recebido %s posts hoje. O limite volta à meia-noite.',
            v_broadcast.name, app.posts_por_grupo_dia()),
          '/painel/disparos');
      end if;
    end if;

    if s.recurrence = 'none' then
      update public.schedules
      set status = case
            when v_missed or v_sem_plano then 'failed'::public.schedule_status
            else 'done'::public.schedule_status
          end,
          last_run_at = now(), updated_at = now()
      where id = s.id;
    else
      step := case when s.recurrence = 'daily' then interval '1 day' else interval '7 days' end;
      -- Avanca ate o futuro: um worker parado 3 dias nao pode gerar 3 disparos.
      next_at := s.scheduled_at;
      while next_at <= now() loop
        next_at := next_at + step;
      end loop;
      update public.schedules
      set scheduled_at = next_at, last_run_at = now(), updated_at = now()
      where id = s.id;
    end if;
  end loop;

  return promoted;
end;
$function$;

drop function if exists public.claim_next_flash_entry(uuid, uuid, uuid);
drop function if exists public.release_expired_flash_claims(uuid, uuid);
drop function if exists app.lid_map_from_history(uuid, text);

drop table if exists public.flash_offer_claims;
drop table if exists public.flash_offer_entries;
drop table if exists public.flash_offer_groups;
drop table if exists public.flash_offers;
