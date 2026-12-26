-- Medicao da pagina principal: qual botao ou bloco, qual plano e qual visita.
--
-- `visit_id` e um numero aleatorio que mora so na memoria da pagina ou no
-- sessionStorage: sem cookie e sem nada que identifique a pessoa. Sem ele nao ha
-- como contar visitas, so cliques.
--
-- RLS e privilegios ficam como estao (20260829140000): so o service-role escreve e le.
-- A lista de eventos continua no app (`OUTBOUND_EVENTS`).
alter table public.acquisition_events
  add column if not exists placement text,
  add column if not exists plan      text,
  add column if not exists visit_id  text;

alter table public.acquisition_events
  drop constraint if exists acquisition_events_placement_check,
  add constraint acquisition_events_placement_check
    check (placement is null or placement ~ '^[a-z0-9-]{1,40}$'),
  drop constraint if exists acquisition_events_plan_check,
  add constraint acquisition_events_plan_check
    check (plan is null or plan in ('p', 'm', 'g')),
  drop constraint if exists acquisition_events_visit_id_check,
  add constraint acquisition_events_visit_id_check
    check (visit_id is null or visit_id ~ '^[A-Za-z0-9-]{8,64}$');

-- O relatorio do admin le uma janela de datas e conta visitas distintas por evento.
create index if not exists acquisition_events_created_visit_idx
  on public.acquisition_events (created_at, event_name, visit_id);
