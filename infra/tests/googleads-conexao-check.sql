-- Conferência do PR A do Google Ads (migração 20261220120000_googleads_conexao.sql), nos DOIS bancos, depois de
-- aplicar. Rodar de apps\web:
--   supabase link --project-ref <ref> --yes      # dev wfjuwogxaupyadwhvoxy / prod nidoatbxaylrkcgbszns
--   supabase db query --linked -o json -f ..\..\infra\tests\googleads-conexao-check.sql
--
-- Existe porque o gate de drift não vê RLS, policy, ACL nem CHECK. Tudo o que escreve fica entre begin e
-- rollback: duas lojas falsas (TA, TB, ids 7a5d0000-…). Cada bloco levanta 'FALHOU: …' e o script para ali.
-- Sem erro, a última linha traz `r` com a assinatura dos objetos para a baseline.
-- Antes da migração o bloco 1 falha com 'FALHOU: tabela public.googleads_connections ausente' — é o RED.

begin;

insert into public.organizations (id, tenant_id, name, slug) values
  ('7a5d0000-0000-4000-8000-00000000000a', '7a5d0000-0000-4000-8000-00000000000a',
   'Check google ads TA', 'check-googleads-7a5d-ta'),
  ('7a5d0000-0000-4000-8000-00000000000b', '7a5d0000-0000-4000-8000-00000000000b',
   'Check google ads TB', 'check-googleads-7a5d-tb');

-- 1) Contrato: as duas tabelas com RLS e sem policy; nada para anon/authenticated; service_role com CRUD; CHECK de status.
do $$
declare
  v_tabela text;
begin
  foreach v_tabela in array array['public.googleads_connections', 'public.googleads_oauth_states'] loop
    if to_regclass(v_tabela) is null then
      raise exception 'FALHOU: tabela % ausente', v_tabela;
    end if;
    if (select c.relrowsecurity from pg_class c where c.oid = to_regclass(v_tabela)) is not true then
      raise exception 'FALHOU: RLS desligado em %', v_tabela;
    end if;
    if exists (select 1 from pg_policy p where p.polrelid = to_regclass(v_tabela)) then
      raise exception 'FALHOU: % tem policy (contrato: RLS ligado e nenhuma policy)', v_tabela;
    end if;
    if has_table_privilege('anon', v_tabela, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       or has_table_privilege('authenticated', v_tabela, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       or has_any_column_privilege('anon', v_tabela, 'SELECT,INSERT,UPDATE,REFERENCES')
       or has_any_column_privilege('authenticated', v_tabela, 'SELECT,INSERT,UPDATE,REFERENCES') then
      raise exception 'FALHOU: anon/authenticated com privilégio em %', v_tabela;
    end if;
    if (has_table_privilege('service_role', v_tabela, 'SELECT')
               and has_table_privilege('service_role', v_tabela, 'INSERT')
               and has_table_privilege('service_role', v_tabela, 'UPDATE')
               and has_table_privilege('service_role', v_tabela, 'DELETE')) is not true then
      raise exception 'FALHOU: service_role sem SELECT/INSERT/UPDATE/DELETE em %', v_tabela;
    end if;
  end loop;

  if not exists (
    select 1 from pg_constraint c
     where c.conrelid = 'public.googleads_connections'::regclass and c.contype = 'c'
       and pg_get_constraintdef(c.oid) like '%ativa%reautorizar%'
  ) then
    raise exception 'FALHOU: googleads_connections sem CHECK de status (ativa, reautorizar)';
  end if;
end $$;

-- 2) Constraints pelo insert direto. Cada recusa num begin … exception, para o bloco seguir.
do $$
declare
  ta constant uuid := '7a5d0000-0000-4000-8000-00000000000a';
  tb constant uuid := '7a5d0000-0000-4000-8000-00000000000b';
  v_user uuid;
begin
  insert into public.googleads_connections (tenant_id, refresh_token_enc) values (ta, 'v1:selado-r');

  begin
    insert into public.googleads_connections (tenant_id, refresh_token_enc) values (ta, 'v1:x');
    raise exception 'FALHOU: TA ganhou uma segunda conexão';
  exception when unique_violation then
    null;
  end;
  begin
    insert into public.googleads_connections (tenant_id, status, refresh_token_enc) values (tb, 'desconectada', 'v1:x');
    raise exception 'FALHOU: status desconectada aceito';
  exception when check_violation then
    null;
  end;
  begin
    insert into public.googleads_connections (tenant_id) values (tb);
    raise exception 'FALHOU: conexão sem refresh_token_enc aceita';
  exception when not_null_violation then
    null;
  end;
  -- customer_id e login_customer_id: exatamente 10 dígitos.
  begin
    insert into public.googleads_connections (tenant_id, refresh_token_enc, customer_id) values (tb, 'v1:x', '123-456-7890');
    raise exception 'FALHOU: customer_id com hífen aceito';
  exception when check_violation then
    null;
  end;
  begin
    insert into public.googleads_connections (tenant_id, refresh_token_enc, login_customer_id) values (tb, 'v1:x', '12345');
    raise exception 'FALHOU: login_customer_id curto aceito';
  exception when check_violation then
    null;
  end;
  insert into public.googleads_connections (tenant_id, refresh_token_enc, customer_id, login_customer_id)
  values (tb, 'v1:x', '1234567890', '0987654321');

  v_user := (select id from auth.users limit 1);
  if v_user is null then
    raise exception 'FALHOU: nenhum usuário em auth.users para isolar a FK de tenant_id';
  end if;
  insert into public.googleads_oauth_states (state_hash, tenant_id, user_id, expires_at)
  values (repeat('b', 64), ta, v_user, now());
  begin
    insert into public.googleads_oauth_states (state_hash, tenant_id, user_id, expires_at)
    values (repeat('a', 64), '7a5d0000-0000-4000-8000-0000000000ff', v_user, now());
    raise exception 'FALHOU: state com loja inexistente aceito';
  exception when foreign_key_violation then
    null;
  end;
  begin
    insert into public.googleads_oauth_states (state_hash, tenant_id, user_id, expires_at)
    values (repeat('c', 64), ta, gen_random_uuid(), now());
    raise exception 'FALHOU: state com usuário inexistente aceito';
  exception when foreign_key_violation then
    null;
  end;
  begin
    insert into public.googleads_oauth_states (state_hash, tenant_id, user_id, flow_id, expires_at)
    values (repeat('d', 64), ta, v_user, gen_random_uuid(), now());
    raise exception 'FALHOU: state com chat inexistente aceito';
  exception when foreign_key_violation then
    null;
  end;
end $$;

do $$
declare
  v_c public.googleads_connections;
begin
  select * into v_c from public.googleads_connections where tenant_id = '7a5d0000-0000-4000-8000-00000000000a';
  if v_c.status is distinct from 'ativa' or v_c.customer_id is not null or v_c.login_customer_id is not null
     or v_c.created_at is distinct from now() or v_c.updated_at is distinct from now() then
    raise exception 'FALHOU: conexão nova de TA = %', row_to_json(v_c);
  end if;
end $$;

-- Assinaturas para a baseline (dentro da transação, para aparecer também no dry-run).
select json_object_agg(kind || '|' || nome, sig order by kind || '|' || nome collate "C") as r
  from public.schema_signature() where nome like 'googleads\_%';
rollback;
