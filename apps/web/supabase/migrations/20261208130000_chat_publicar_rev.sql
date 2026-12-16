-- 2026-12-08 — Chat do site: publicar confere o rev do rascunho dentro da trava.
--
-- O defeito: a store lia o chat, conferia rev em TypeScript e só depois chamava public.chat_publicar, que não
-- recebia rev. Um salvar (PATCH) que entrasse entre a leitura e a RPC era sobrescrito pelo rascunho velho
-- (draft = p_roteiro) sem 409: perda silenciosa de edição dentro da mesma loja.
--
-- A correção: chat_publicar ganha p_rev (default null). Com p_rev, a função lê f.rev junto com a trava de linha
-- (select ... for update) e, se mudou, levanta 'rev_conflito' ANTES de gravar qualquer coisa. p_rev nulo = sem
-- conferência, para os chamadores de 4 argumentos (e2e, infra/tests/chat-do-site-check.sql e o código de main
-- na janela entre o migrate e o deploy).
--
-- Só função: não apaga nem reescreve dado. Idempotente (drop if exists da assinatura velha + create or replace),
-- numa transação para não existir instante sem a função. Muda a baseline: a chave f|chat_publicar passa a ter
-- p_rev integer (retorno, security definer e volatilidade iguais). O drift não vê corpo nem ACL: conferir com
-- infra/tests/chat-do-site-check.sql nos dois bancos.

begin;

drop function if exists public.chat_publicar(uuid, uuid, jsonb, uuid);

create or replace function public.chat_publicar(
  p_tenant  uuid,
  p_flow    uuid,
  p_roteiro jsonb,
  p_por     uuid,
  p_rev     integer default null
)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_versao integer;
  v_rev    integer;
begin
  select coalesce(f.published_version, 0) + 1, f.rev into v_versao, v_rev
    from public.chat_flows f
   where f.tenant_id = p_tenant and f.id = p_flow
     for update;
  if not found then
    raise exception 'chat_nao_encontrado';
  end if;
  -- Conferida sob a trava: um salvar concorrente já subiu o rev ou espera esta transação terminar.
  if p_rev is not null and v_rev <> p_rev then
    raise exception 'rev_conflito';
  end if;

  insert into public.chat_flow_versions (flow_id, version, tenant_id, flow, published_by)
  values (p_flow, v_versao, p_tenant, p_roteiro, p_por);

  update public.chat_flows f
     set draft = p_roteiro,
         published_version = v_versao,
         status = 'published',
         rev = f.rev + 1,
         updated_at = now()
   where f.tenant_id = p_tenant and f.id = p_flow;

  return v_versao;
end;
$$;

comment on function public.chat_publicar(uuid, uuid, jsonb, uuid, integer) is
  'Chat do site: grava a próxima versão do roteiro e publica o chat, sob trava de linha. Com p_rev, confere o rev do rascunho sob a trava e levanta rev_conflito sem gravar nada se mudou; p_rev nulo não confere. Só service_role; a rota passa o tenant da sessão do painel.';

revoke all on function public.chat_publicar(uuid, uuid, jsonb, uuid, integer) from public, anon, authenticated;
grant execute on function public.chat_publicar(uuid, uuid, jsonb, uuid, integer) to service_role;

commit;
