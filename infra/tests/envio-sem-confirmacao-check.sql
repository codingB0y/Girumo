-- Conferência de 20261228150000_envio_sem_confirmacao.sql: envio que ficou sem desfecho (a Evolution não
-- respondeu, ou o worker caiu no meio) fecha com aviso e NÃO volta para a fila, senão o grupo recebe o
-- mesmo post de novo.
--
-- Roda em todo PR contra o banco local (infra/e2e/conferencias-sql.sh). Não rode em produção: as duas
-- funções varrem a fila de todas as lojas. Tudo o que escreve fica entre begin e rollback.

begin;

insert into public.organizations (id, tenant_id, name, slug) values
  ('5ecf0000-0000-4000-8000-000000000001', '5ecf0000-0000-4000-8000-000000000001',
   'Check sem confirmacao', 'check-sem-confirmacao-5ecf');
insert into public.instances (id, tenant_id, name, status, provider_instance_id, connected_at) values
  ('5ecf0000-0000-4000-8000-0000000000e1', '5ecf0000-0000-4000-8000-000000000001',
   'Check', 'connected', 'gr_check_sem_confirmacao', now());

-- 1) Lease vencido: mensagem fecha na primeira vez, com a marca; o resto da fila continua voltando.
do $$
declare
  t constant uuid := '5ecf0000-0000-4000-8000-000000000001';
  i constant uuid := '5ecf0000-0000-4000-8000-0000000000e1';
  c public.engine_commands;
  v_tipo text;
begin
  insert into public.engine_commands (tenant_id, instance_id, type, status, payload, claimed_at, lease_expires_at)
  select t, i, x, 'processing', jsonb_build_object('jid', x || '@g.us'), now() - interval '3 minutes', now() - interval '1 minute'
  from unnest(array['send_message', 'send_media', 'send_poll', 'refresh_status']) x;
  insert into public.engine_commands (tenant_id, instance_id, type, status, payload, claimed_at, lease_expires_at)
  values (t, i, 'send_media', 'processing', '{"jid": "no-prazo@g.us"}', now(), now() + interval '1 minute');

  perform app.requeue_expired_commands();

  foreach v_tipo in array array['send_message', 'send_media', 'send_poll'] loop
    select * into c from public.engine_commands where tenant_id = t and payload->>'jid' = v_tipo || '@g.us';
    if c.status is distinct from 'failed' then
      raise exception 'FALHOU: % com lease vencido deveria fechar sem reenviar, ficou %', v_tipo, c.status;
    end if;
    if c.payload->>'semConfirmacao' is distinct from 'true' or c.failed_at is null or c.lease_expires_at is not null
       or c.attempts is distinct from 1 or c.error is null then
      raise exception 'FALHOU: % fechou sem a marca, a data ou o motivo: %', v_tipo, to_jsonb(c);
    end if;
  end loop;

  select * into c from public.engine_commands where tenant_id = t and type = 'refresh_status';
  if c.status is distinct from 'queued' or c.payload ? 'semConfirmacao' then
    raise exception 'FALHOU: comando que não é mensagem deveria voltar para a fila, ficou %', c.status;
  end if;

  select * into c from public.engine_commands where tenant_id = t and payload->>'jid' = 'no-prazo@g.us';
  if c.status is distinct from 'processing' or c.payload ? 'semConfirmacao' then
    raise exception 'FALHOU: envio ainda no prazo foi mexido, ficou %', c.status;
  end if;
end $$;

-- 2) Quando a Evolution responde que não mandou, continua tentando de novo. Resposta que chega depois de o
-- post fechar não reabre o envio.
do $$
declare
  v_id uuid;
  v_quando timestamptz;
  c public.engine_commands;
begin
  insert into public.engine_commands (tenant_id, instance_id, type, status, payload, lease_expires_at)
  values ('5ecf0000-0000-4000-8000-000000000001', '5ecf0000-0000-4000-8000-0000000000e1',
          'send_media', 'processing', '{"jid": "erro@g.us"}', now() + interval '1 minute')
  returning command_id into v_id;
  c := app.complete_engine_command(v_id, false, 'Envio pela Evolution falhou (500)');
  if c.status is distinct from 'queued' or c.available_at <= now() then
    raise exception 'FALHOU: erro com resposta deveria tentar de novo mais tarde, ficou %', c.status;
  end if;

  -- o worker repete a gravação quando o banco não responde: a segunda não gasta outra tentativa
  v_quando := c.available_at;
  perform app.complete_engine_command(v_id, false, 'Envio pela Evolution falhou (500)');
  select * into c from public.engine_commands where command_id = v_id;
  if c.status is distinct from 'queued' or c.attempts is distinct from 1 or c.available_at is distinct from v_quando then
    raise exception 'FALHOU: gravar a mesma falha duas vezes contou duas: % / %', c.attempts, c.available_at;
  end if;

  insert into public.engine_commands (tenant_id, instance_id, type, status, payload, lease_expires_at)
  values ('5ecf0000-0000-4000-8000-000000000001', '5ecf0000-0000-4000-8000-0000000000e1',
          'send_media', 'processing', '{"jid": "atrasado@g.us"}', now() - interval '1 second')
  returning command_id into v_id;
  perform app.requeue_expired_commands();
  perform app.complete_engine_command(v_id, false, 'Envio pela Evolution falhou (500)');
  select * into c from public.engine_commands where command_id = v_id;
  if c.status is distinct from 'failed' or c.attempts is distinct from 1 or c.error not like 'Sem confirmação%' then
    raise exception 'FALHOU: falha atrasada mexeu em post já fechado como sem confirmação: % / %', c.status, c.error;
  end if;

  -- o contrário vale: se a confirmação chegar atrasada, saiu
  perform app.complete_engine_command(v_id, true);
  select * into c from public.engine_commands where command_id = v_id;
  if c.status is distinct from 'done' or c.error is not null then
    raise exception 'FALHOU: confirmação atrasada deveria valer: % / %', c.status, c.error;
  end if;
end $$;

-- 3) O que o lojista lê: post sem confirmação não diz "nenhuma mensagem foi entregue".
do $$
declare
  t constant uuid := '5ecf0000-0000-4000-8000-000000000001';
  v_sem uuid;
  v_erro uuid;
  v_parte uuid;
  b public.broadcasts;
begin
  insert into public.broadcasts (tenant_id, name, status, run_id, total) values (t, 'sem confirmacao', 'queued', gen_random_uuid(), 2) returning id into v_sem;
  insert into public.broadcasts (tenant_id, name, status, run_id, total) values (t, 'erro', 'queued', gen_random_uuid(), 1) returning id into v_erro;
  insert into public.broadcasts (tenant_id, name, status, run_id, total) values (t, 'em parte', 'queued', gen_random_uuid(), 2) returning id into v_parte;

  insert into public.engine_commands (tenant_id, instance_id, type, status, payload, origin_kind, origin_id, origin_run_id)
  select t, '5ecf0000-0000-4000-8000-0000000000e1', 'send_media', x.st::public.engine_command_status, x.p::jsonb, 'broadcast', b0.id, b0.run_id
  from (values
    (v_sem,   'failed', '{"jid": "a@g.us", "semConfirmacao": true}'),
    (v_sem,   'failed', '{"jid": "b@g.us"}'),
    (v_erro,  'failed', '{"jid": "a@g.us"}'),
    (v_parte, 'done',   '{"jid": "a@g.us"}'),
    (v_parte, 'failed', '{"jid": "b@g.us", "semConfirmacao": true}')) as x(id, st, p)
  join public.broadcasts b0 on b0.id = x.id;

  perform app.reconcile_broadcast_progress(100000);

  select * into b from public.broadcasts where id = v_sem;
  if b.status is distinct from 'failed' or b.error is null or b.error not like 'O WhatsApp não confirmou%' then
    raise exception 'FALHOU: post sem confirmação deveria pedir para olhar no grupo: % / %', b.status, b.error;
  end if;
  select * into b from public.broadcasts where id = v_erro;
  if b.status is distinct from 'failed' or b.error is distinct from 'Nenhuma mensagem foi entregue.' then
    raise exception 'FALHOU: post com erro certo mudou de texto: % / %', b.status, b.error;
  end if;
  select * into b from public.broadcasts where id = v_parte;
  if b.status is distinct from 'sent' or b.sent is distinct from 1 or b.error is not null then
    raise exception 'FALHOU: post que chegou em parte dos grupos deveria ficar como enviado: % / % / %', b.status, b.sent, b.error;
  end if;
end $$;

-- 4) Só o worker (service_role) chama as funções.
do $$
begin
  if exists (
    select 1
      from (values ('public.complete_engine_command(uuid,boolean,text)'), ('app.complete_engine_command(uuid,boolean,text)'),
                   ('public.requeue_expired_commands()'), ('app.requeue_expired_commands()'),
                   ('public.reconcile_broadcast_progress(integer)'), ('app.reconcile_broadcast_progress(integer)')) as f(sig)
      left join pg_proc p on p.oid = to_regprocedure(f.sig)
     where p.oid is null or not p.prosecdef
        or not exists (select 1 from unnest(p.proconfig) as c(cfg) where c.cfg like 'search_path=%')
        or (f.sig like 'public.%' and (has_function_privilege('anon', p.oid, 'EXECUTE')
                                       or has_function_privilege('authenticated', p.oid, 'EXECUTE')
                                       or not has_function_privilege('service_role', p.oid, 'EXECUTE')))
  ) then
    raise exception 'FALHOU: funções da fila fora do contrato (security definer, search_path, só service_role)';
  end if;
end $$;

rollback;

select 'ok' as r;
