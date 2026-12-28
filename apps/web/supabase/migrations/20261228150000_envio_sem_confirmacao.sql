-- Envio sem confirmação (28/12/2026): mensagem que pode ter saído não é enviada de novo.
--
-- O worker esperava 15 s pela Evolution e, sem resposta, devolvia o comando à fila, até 5 vezes. Só que a
-- Evolution segue com o envio depois que a gente para de esperar: cada nova tentativa podia ser mais uma
-- cópia do mesmo post no grupo. O comando com lease vencido (worker reiniciado no meio do envio, ou banco
-- fora na hora de gravar que saiu) tinha o mesmo defeito.
--
-- Agora a mensagem com lease vencido fecha como `failed`, com a marca `semConfirmacao` no payload (irmã de
-- `foraDoTeto` e `mentionAllCortado`), e o lojista lê que precisa olhar no grupo. O worker usa este mesmo
-- caminho quando a Evolution não responde: deixa o comando sem desfecho (send-command.ts). Erro com
-- resposta continua tentando de novo, em app.complete_engine_command, que agora só aceita falha de comando
-- ainda em `processing`: uma resposta atrasada não devolve à fila um post que já fechou.
--
-- Só corpo de função: a baseline não muda e as permissões ficam como estão.
-- Conferência: infra/tests/envio-sem-confirmacao-check.sql.
-- Desfazer: reaplicar os corpos de 20260713120000 (complete e requeue) e 20260730100000 (reconcile).

create or replace function app.complete_engine_command(
  target_command_id uuid,
  success boolean,
  error_message text default null
)
returns public.engine_commands
language plpgsql
security definer
set search_path = public, app
as $$
declare
  updated public.engine_commands;
begin
  update public.engine_commands
  set
    status = case
      when success then 'done'::public.engine_command_status
      when attempts + 1 < max_attempts then 'queued'::public.engine_command_status
      else 'failed'::public.engine_command_status
    end,
    attempts = case when success then attempts else attempts + 1 end,
    available_at = case
      when not success and attempts + 1 < max_attempts
        then now() + (interval '30 seconds' * power(2, attempts))
      else available_at
    end,
    lease_expires_at = null,
    completed_at = case when success then now() else completed_at end,
    failed_at = case
      when not success and attempts + 1 >= max_attempts then now()
      else failed_at
    end,
    error = case when success then null else error_message end,
    updated_at = now()
  where command_id = target_command_id
    -- "saiu" vale mesmo atrasado; "não saiu" só de quem ainda está em voo, senão reabre um post fechado
    and (success or status = 'processing')
  returning * into updated;

  return updated;
end;
$$;

create or replace function app.requeue_expired_commands()
returns integer
language plpgsql
security definer
set search_path = public, app
as $$
declare
  requeued integer;
begin
  -- mensagem sem desfecho pode ter saído: fecha com aviso, sem mandar de novo
  update public.engine_commands
  set
    status = 'failed',
    attempts = attempts + 1,
    lease_expires_at = null,
    failed_at = now(),
    payload = payload || '{"semConfirmacao": true}'::jsonb,
    error = 'Sem confirmação do WhatsApp: pode ter chegado, então não foi enviado de novo.',
    updated_at = now()
  where status = 'processing'
    and lease_expires_at < now()
    and type in ('send_message', 'send_media', 'send_poll');

  -- exhausted retries: fail them
  update public.engine_commands
  set
    status = 'failed',
    attempts = attempts + 1,
    lease_expires_at = null,
    failed_at = now(),
    error = coalesce(error, 'lease expired'),
    updated_at = now()
  where status = 'processing'
    and lease_expires_at < now()
    and attempts + 1 >= max_attempts;

  -- still has budget: back to the queue
  with r as (
    update public.engine_commands
    set
      status = 'queued',
      attempts = attempts + 1,
      lease_expires_at = null,
      updated_at = now()
    where status = 'processing'
      and lease_expires_at < now()
      and attempts + 1 < max_attempts
    returning 1
  )
  select count(*)::integer into requeued from r;

  return requeued;
end;
$$;

create or replace function app.reconcile_broadcast_progress(max_broadcasts integer default 200)
returns integer
language plpgsql
security definer
set search_path = public, app
as $$
declare
  touched integer := 0;
  r record;
  done_count integer;
  pending_count integer;
  unconfirmed_count integer;
  total_count integer;
  new_status public.broadcast_status;
  new_error text;
begin
  for r in
    select b.id, b.run_id, b.status, b.sent, b.total, b.error
    from public.broadcasts b
    -- `run_id is not null` não é detalhe: sem ele, todo broadcast legado preso em
    -- 'running' seria marcado 'failed' na primeira execução desta função.
    where b.run_id is not null
      and b.status in ('queued', 'running')
    order by b.updated_at asc
    limit greatest(max_broadcasts, 1)
    for update skip locked
  loop
    select
      count(*) filter (where c.status = 'done'),
      count(*) filter (where c.status in ('queued', 'processing')),
      count(*) filter (where c.status = 'failed' and c.payload->>'semConfirmacao' = 'true'),
      count(*)
    into done_count, pending_count, unconfirmed_count, total_count
    from public.engine_commands c
    where c.origin_id = r.id and c.origin_run_id = r.run_id;

    new_error := null;

    if total_count = 0 then
      -- engine_commands.instance_id é ON DELETE CASCADE: apagar a instância
      -- evapora a fila sem disparar trigger nenhum. Só um reconciliador vê isso.
      new_status := 'failed';
      new_error := 'A fila deste disparo desapareceu (número removido?).';
    elsif pending_count > 0 then
      new_status := case when done_count > 0 then 'running' else 'queued' end;
    elsif done_count > 0 then
      new_status := 'sent';
    else
      new_status := 'failed';
      new_error := case
        when unconfirmed_count > 0
          then 'O WhatsApp não confirmou se o post chegou. Olhe no grupo antes de postar de novo.'
        else 'Nenhuma mensagem foi entregue.'
      end;
    end if;

    -- Só escreve se mudou: sem este guard, todo broadcast vivo seria reescrito a
    -- cada poll de 3 s, disparando realtime no painel à toa.
    if r.status is distinct from new_status
       or r.sent is distinct from done_count
       or r.error is distinct from new_error then
      update public.broadcasts
      set
        status = new_status,
        sent = done_count,
        error = new_error,
        last_ack_at = now(),
        dispatched_at = case when new_status in ('sent', 'failed') then now() else dispatched_at end,
        updated_at = now()
      where id = r.id;
      touched := touched + 1;
    end if;
  end loop;

  return touched;
end;
$$;
