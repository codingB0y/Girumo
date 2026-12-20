-- 2026-12-20 — Fluxos do Instagram: os números ganham quem clicou no link do grupo (`clicked_at`, gravado pelo /r/<slug>?ig=).
-- Idempotente, sem mudar tabela nem dado. Recria a função de 20261219120000 com `clicaram` no total e em cada bloco.
-- O código do link é por atendimento, não por bloco: em `blocos`, `clicaram` é quem passou pelo bloco e clicou. A tela só
-- mostra nos blocos que levam o link do grupo.

-- O clique não é uma etapa da conversa: gravá-lo não mexe no `updated_at`, que diz ao robô qual atendimento é o mais
-- recente da pessoa e se uma retomada parou no meio. O resto das gravações segue como estava.
create or replace trigger set_updated_at_ig_runs before update on public.ig_runs
  for each row when (new.clicked_at is not distinct from old.clicked_at)
  execute function app.set_updated_at();

create or replace function public.ig_flow_numbers(p_tenant uuid, p_flow uuid, p_since timestamptz)
returns jsonb
language sql
stable
-- `invoker`: só o servidor (service_role) chama, e ele já lê as duas tabelas.
security invoker
set search_path = public, pg_temp
as $$
  with r as (
    select id, node_id, clicked_at is not null as clicou,
      case
        when status = 'done' then 'terminou'
        -- O run não fecha sozinho: espera vencida é quem não respondeu (mesma regra de "Sem resposta" em Atendimentos).
        when status = 'active' and waiting = 'reply' and wake_at < now() then 'parou'
        when status in ('queued', 'active') then 'andando'
        else 'interrompido'
      end as situacao
    from public.ig_runs
    where tenant_id = p_tenant and flow_id = p_flow and started_at >= p_since
  ),
  s as (
    select distinct p.run_id, p.node_id, p."out"
    from public.ig_run_steps p
    join r on r.id = p.run_id
    where p.tenant_id = p_tenant
  ),
  -- Chegou no bloco quem saiu dele ou ainda está nele.
  c as (
    select run_id, node_id from s
    union
    select id, node_id from r where node_id is not null
  )
  select jsonb_build_object(
    'chamaram', (select count(*) from r),
    'terminaram', (select count(*) from r where situacao = 'terminou'),
    'pararam', (select count(*) from r where situacao = 'parou'),
    'andando', (select count(*) from r where situacao = 'andando'),
    'interrompidos', (select count(*) from r where situacao = 'interrompido'),
    'clicaram', (select count(*) from r where clicou),
    'blocos', (
      select coalesce(jsonb_object_agg(b.node_id, jsonb_build_object('chegaram', b.chegaram, 'pararam', b.pararam, 'andando', b.andando, 'clicaram', b.clicaram)), '{}'::jsonb)
      from (
        select c.node_id, count(*) as chegaram,
          count(*) filter (where r.node_id = c.node_id and r.situacao = 'parou') as pararam,
          count(*) filter (where r.node_id = c.node_id and r.situacao = 'andando') as andando,
          count(*) filter (where r.clicou) as clicaram
        from c join r on r.id = c.run_id
        group by c.node_id
      ) b),
    'saidas', (
      select coalesce(jsonb_object_agg(x.chave, x.pessoas), '{}'::jsonb)
      from (select s.node_id || ':' || s."out" as chave, count(*) as pessoas from s group by 1) x)
  );
$$;

comment on function public.ig_flow_numbers(uuid, uuid, timestamptz) is
  'Números de um fluxo do Instagram por bloco e por saída, dos atendimentos iniciados desde p_since.';

revoke all on function public.ig_flow_numbers(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.ig_flow_numbers(uuid, uuid, timestamptz) to service_role;
