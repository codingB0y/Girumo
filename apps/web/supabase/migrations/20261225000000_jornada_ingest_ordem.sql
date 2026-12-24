-- 2026-12-25 — Jornada, J1b: a ordem em que os pacotes chegam não muda a linha (ficha "J1b" em
-- docs/superpowers/plans/2026-12-23-jornada-entrega-1-funil.md). Só o corpo de journey_ingest, com a mesma assinatura:
--   * o aparelho que faltava é completado pelo pacote atrasado;
--   * entrada `direto` ou vazia dá lugar, em bloco, à que chega depois com origem (`fbp` e `fbc` ficam: são do navegador);
--   * a resposta do aviso vale pela hora dela (`consent_at` no corpo, opcional), e não pela do pacote;
--   * "só medir" sem versão não apaga a versão guardada.
-- `consent_at` é opcional: serve ao código de antes e ao de depois, em qualquer ordem de entrada em produção.
-- Prova: infra/tests/jornada-rastro-check.sql, bloco 4b.

create or replace function public.journey_ingest(p_tenant uuid, p_corpo jsonb)
returns table (visit_id uuid, visitor_id uuid, person_id uuid)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  c_eventos constant integer := 200;
  c_listas  constant integer := 40;
  c_paginas constant integer := 500;
  v_teto    constant timestamptz := now() + interval '5 minutes';
  v_at      timestamptz;
  v_consent constant text := p_corpo ->> 'consent';
  v_versao  integer;
  -- A hora da resposta ao aviso, e quem vale: a deste pacote ou a que já estava.
  v_dita    timestamptz;
  v_vence   boolean;
  v_empata  boolean;
  -- O que o pacote disse da entrada, e o que dela vai para as colunas da visita.
  v_dele    constant jsonb := coalesce(nullif(p_corpo -> 'entry', 'null'::jsonb), '{}'::jsonb);
  v_e       jsonb := v_dele;
  -- Origem que toma o lugar do `direto`, e `direto` que chegou depois de uma origem.
  v_troca   boolean;
  v_sobra   boolean;
  v_g       public.journey_visitors;
  v_v       public.journey_visits;
  v_eventos jsonb;
  v_guarda  integer;
  v_novas   integer;
begin
  -- least() ignora nulo e aceita -infinity: data ausente ou infinita é recusada aqui.
  if p_tenant is null or not coalesce(isfinite((p_corpo ->> 'at')::timestamptz), false)
     or not coalesce(isfinite((p_corpo ->> 'consent_at')::timestamptz), true)
     or exists (select 1 from jsonb_to_recordset(p_corpo -> 'events') as e(at timestamptz)
                 where not coalesce(isfinite(e.at), false)) then
    raise exception 'corpo_invalido';
  end if;
  -- Conversão aqui dentro, e não no declare: só o corpo do bloco passa pelo tratamento de erro lá embaixo.
  v_at := least((p_corpo ->> 'at')::timestamptz, v_teto);
  v_versao := (p_corpo ->> 'consent_version')::integer;
  -- Sem a hora da resposta (etiqueta antiga, GPC), vale a do pacote. É relógio do aparelho: no futuro, vale agora.
  v_dita := least(coalesce((p_corpo ->> 'consent_at')::timestamptz, v_at), now());

  insert into public.journey_visitors as g
    (tenant_id, visitor_key, device, consent, consent_at, consent_version, first_seen_at, last_seen_at)
  values (p_tenant, p_corpo ->> 'visitor_key', p_corpo ->> 'device', v_consent,
          case when v_consent <> 'sem_resposta' then v_dita end,
          case when v_consent <> 'sem_resposta' then v_versao end, v_at, v_at)
  on conflict (tenant_id, visitor_key) do update
    -- Vale o do pacote mais novo; o atrasado só completa. No mesmo instante, qualquer um serve, desde que o mesmo.
    set device = case when v_at > g.last_seen_at then coalesce(excluded.device, g.device)
                      when v_at = g.last_seen_at then least(excluded.device, g.device)
                      else coalesce(g.device, excluded.device) end,
        first_seen_at = least(g.first_seen_at, v_at),
        last_seen_at = greatest(g.last_seen_at, v_at)
  returning g.* into v_g;

  -- A resposta ao aviso: silêncio não apaga; vale a mais nova, pela hora em que foi dada, e não pela ordem de chegada.
  -- A hora da etiqueta é em segundos: no mesmo segundo é empate, e empate vale "só medir".
  -- A versão: "pode" só vale para o aviso que a pessoa leu, então fica com a dele (na mesma hora, a menor); "só medir"
  -- pode vir sem versão (GPC) e guarda a maior já respondida.
  if v_consent <> 'sem_resposta' then
    v_vence := v_g.consent = 'sem_resposta'
      or (date_trunc('second', v_dita), v_consent = 'so_medir', v_dita)
       > (date_trunc('second', v_g.consent_at), v_g.consent = 'so_medir', v_g.consent_at);
    v_empata := (v_consent, v_dita) = (v_g.consent, v_g.consent_at);
    -- A condição fica aqui, e não no where: update sem linha esvaziaria v_g.
    if v_vence or (v_versao is distinct from v_g.consent_version and (v_empata or v_g.consent = 'so_medir')) then
      update public.journey_visitors g
         set consent = case when v_vence then v_consent else g.consent end,
             consent_at = case when v_vence then v_dita else g.consent_at end,
             consent_version = case
               when (case when v_vence then v_consent else g.consent end) = 'so_medir' then greatest(g.consent_version, v_versao)
               when v_vence then v_versao
               else least(g.consent_version, v_versao) end
       where g.id = v_g.id
      returning g.* into v_g;
    end if;
  end if;

  insert into public.journey_visits
    (tenant_id, visitor_id, visit_key, person_id, person_via, person_at, started_at, last_at, surface, origin)
  values (p_tenant, v_g.id, p_corpo ->> 'visit_key', v_g.person_id, v_g.person_via, v_g.person_at, v_at, v_at,
          p_corpo ->> 'surface', p_corpo ->> 'origin')
  on conflict (tenant_id, visit_key) do nothing;

  select v.* into v_v
    from public.journey_visits v
   where v.tenant_id = p_tenant and v.visit_key = p_corpo ->> 'visit_key'
     for update;
  if v_v.visitor_id <> v_g.id then
    raise exception 'visita_de_outro_visitante' using errcode = 'JV001';
  end if;

  -- A entrada é um bloco: metade de uma e metade de outra é uma origem que não existiu. `direto` não tranca a visita: a
  -- que chega com origem toma o lugar dela inteira; `direto` depois de uma com origem não acrescenta nada. De duas com
  -- origem, vale a primeira, e a outra só completa (a etiqueta manda a mesma de novo quando `fbc` ou `fbp` aparecem).
  -- Fora do bloco, `fbp` e `fbc`: são cookies do navegador, e na visita aberta pelo servidor só a etiqueta os traz, numa
  -- entrada `direto`. O `fbc` guarda o clique, no fim: se a origem tem `fbclid`, só entra o do mesmo clique.
  v_troca := coalesce(v_v.kind, 'direto') = 'direto' and coalesce(v_dele ->> 'kind', 'direto') <> 'direto';
  v_sobra := coalesce(v_v.kind, 'direto') <> 'direto' and coalesce(v_dele ->> 'kind', 'direto') = 'direto';
  if v_troca then
    v_e := v_dele || jsonb_build_object(
      'fbp', coalesce(nullif(v_dele ->> 'fbp', ''), v_v.fbp),
      'fbc', coalesce(nullif(v_dele ->> 'fbc', ''),
                      case when right(v_v.fbc, length(v_dele ->> 'fbclid')) = v_dele ->> 'fbclid'
                             or nullif(v_dele ->> 'fbclid', '') is null then v_v.fbc end));
    update public.journey_visits v
       set landing_host = null, landing_path = null, referrer_host = null,
           utm_source = null, utm_medium = null, utm_campaign = null, utm_term = null, utm_content = null,
           channel = null, kind = null, campaign = null, adset = null, ad = null, ad_id = null, keyword = null,
           fbclid = null, gclid = null, gbraid = null, wbraid = null, ttclid = null, fbc = null, fbp = null
     where v.id = v_v.id
    returning v.* into v_v;
  elsif v_sobra then
    v_e := jsonb_build_object(
      'fbp', v_dele ->> 'fbp',
      'fbc', case when v_v.fbclid is null or right(v_dele ->> 'fbc', length(v_v.fbclid)) = v_v.fbclid
                  then v_dele ->> 'fbc' end);
  end if;

  -- Os eventos do pacote, já com teto de tamanho. Evento que já é de outra visita da loja não conta aqui.
  select coalesce(jsonb_agg(to_jsonb(x) order by x.at, x.event_key), '[]'::jsonb) into v_eventos
    from (
      select distinct on (e.event_key)
             e.event_key, e.kind, least(e.at, v_teto) as at, lower(left(e.host, 253)) as host, left(e.path, 300) as path,
             nullif(left(e.label, 120), '') as label, nullif(left(e.product, 80), '') as product,
             case when e.value between 0 and 9999999999 then round(e.value, 2) end as value
        from jsonb_to_recordset(p_corpo -> 'events') as e(event_key text, kind text, at timestamptz, host text,
                                                          path text, label text, product text, value numeric)
       order by e.event_key, e.at
    ) x
   where not exists (
     select 1 from public.journey_events j
      where j.tenant_id = p_tenant and j.event_key = x.event_key and j.visit_id <> v_v.id);

  select c_eventos - count(*) into v_guarda
    from public.journey_events j where j.tenant_id = p_tenant and j.visit_id = v_v.id;

  -- Gravados em ordem de chave: dois pacotes com as mesmas chaves não se travam.
  insert into public.journey_events (tenant_id, visit_id, event_key, kind, at, host, path, label, product, value)
  select p_tenant, v_v.id, n.event_key, n.kind, n.at, n.host, n.path, n.label, n.product, n.value
    from (
      select e.*
        from jsonb_to_recordset(v_eventos) as e(event_key text, kind text, at timestamptz, host text, path text,
                                                label text, product text, value numeric)
       where not exists (
         select 1 from public.journey_events j where j.tenant_id = p_tenant and j.event_key = e.event_key)
       order by e.at, e.event_key
       limit greatest(v_guarda, 0)
    ) n
   order by n.event_key
  on conflict (tenant_id, event_key) do nothing;

  update public.journey_visits v
     set started_at = least(v.started_at, v_at, r.menor),
         last_at = greatest(v.last_at, v_at, r.maior),
         consent = case when v_g.consent = 'so_medir' then 'so_medir'
                        when v_consent = 'sem_resposta' then v.consent else v_g.consent end,
         landing_host = coalesce(v.landing_host, nullif(lower(left(v_e ->> 'landing_host', 253)), '')),
         landing_path = coalesce(v.landing_path, nullif(left(v_e ->> 'landing_path', 300), '')),
         referrer_host = coalesce(v.referrer_host, nullif(lower(left(v_e ->> 'referrer_host', 253)), '')),
         utm_source = coalesce(v.utm_source, nullif(left(v_e ->> 'utm_source', 300), '')),
         utm_medium = coalesce(v.utm_medium, nullif(left(v_e ->> 'utm_medium', 300), '')),
         utm_campaign = coalesce(v.utm_campaign, nullif(left(v_e ->> 'utm_campaign', 300), '')),
         utm_term = coalesce(v.utm_term, nullif(left(v_e ->> 'utm_term', 300), '')),
         utm_content = coalesce(v.utm_content, nullif(left(v_e ->> 'utm_content', 300), '')),
         channel = coalesce(v.channel, nullif(left(v_e ->> 'channel', 120), '')),
         kind = coalesce(v.kind, v_e ->> 'kind'),
         campaign = coalesce(v.campaign, nullif(left(v_e ->> 'campaign', 300), '')),
         adset = coalesce(v.adset, nullif(left(v_e ->> 'adset', 300), '')),
         ad = coalesce(v.ad, nullif(left(v_e ->> 'ad', 300), '')),
         ad_id = coalesce(v.ad_id, nullif(left(v_e ->> 'ad_id', 64), '')),
         keyword = coalesce(v.keyword, nullif(left(v_e ->> 'keyword', 300), '')),
         fbclid = coalesce(v.fbclid, nullif(left(v_e ->> 'fbclid', 500), '')),
         gclid = coalesce(v.gclid, nullif(left(v_e ->> 'gclid', 500), '')),
         gbraid = coalesce(v.gbraid, nullif(left(v_e ->> 'gbraid', 500), '')),
         wbraid = coalesce(v.wbraid, nullif(left(v_e ->> 'wbraid', 500), '')),
         ttclid = coalesce(v.ttclid, nullif(left(v_e ->> 'ttclid', 500), '')),
         fbc = coalesce(v.fbc, nullif(left(v_e ->> 'fbc', 500), '')),
         fbp = coalesce(v.fbp, nullif(left(v_e ->> 'fbp', 200), '')),
         city = coalesce(v.city, nullif(left(p_corpo ->> 'city', 120), '')),
         region = coalesce(v.region, nullif(left(p_corpo ->> 'region', 120), '')),
         did = array(select distinct t.k collate "C"
                       from unnest(v.did || coalesce(r.tipos, '{}')) as t(k) order by 1),
         pages = array(select t.x from unnest(v.pages || r.enderecos) with ordinality as t(x, n)
                        group by t.x order by min(t.n) limit c_listas),
         products = array(select t.x from unnest(v.products || coalesce(r.produtos, '{}')) with ordinality as t(x, n)
                           group by t.x order by min(t.n) limit c_listas),
         -- least() ignora nulo: sem o evento no pacote, fica o que já estava.
         contact_at = least(v.contact_at, r.contato),
         whatsapp_at = least(v.whatsapp_at, r.whatsapp),
         cart_at = least(v.cart_at, r.sacola),
         checkout_at = least(v.checkout_at, r.checkout)
    from (
      select min(e.at) as menor, max(e.at) as maior,
             array_agg(e.kind) as tipos,
             array_agg(e.product order by e.at, e.event_key) filter (where e.product is not null) as produtos,
             min(e.at) filter (where e.kind = 'form') as contato,
             min(e.at) filter (where e.kind = 'whatsapp') as whatsapp,
             min(e.at) filter (where e.kind = 'sacola') as sacola,
             min(e.at) filter (where e.kind = 'checkout') as checkout,
             array(select lower(left(p.host, 253)) || left(p.path, 300)
                     -- A chegada do `direto` que ficou de fora conta como página: na outra ordem ela já estaria na lista.
                     from (select case when v_sobra then v_dele ->> 'landing_host'
                                       else coalesce(v_v.landing_host, v_e ->> 'landing_host') end as host,
                                  case when v_sobra then v_dele ->> 'landing_path'
                                       else coalesce(v_v.landing_path, v_e ->> 'landing_path') end as path, 0 as parte, 0::bigint as n
                           union all
                           select g.x ->> 'host', g.x ->> 'path', 1, g.n
                             from jsonb_array_elements(p_corpo -> 'pages') with ordinality as g(x, n)
                           union all
                           select g.x ->> 'host', g.x ->> 'path', 2, g.n
                             from jsonb_array_elements(v_eventos) with ordinality as g(x, n)) p
                    where p.host is not null and p.path is not null
                    order by p.parte, p.n) as enderecos
        from jsonb_to_recordset(v_eventos) as e(event_key text, kind text, at timestamptz, product text)
    ) r
   where v.id = v_v.id
  returning v.* into v_v;

  -- Páginas novas, até o teto da loja. A trava (só quando há página nova) impede dois pacotes de passarem do teto.
  if exists (
    select 1 from jsonb_to_recordset(p_corpo -> 'pages') as p(host text, path text)
     where not exists (
       select 1 from public.journey_pages g
        where g.tenant_id = p_tenant and g.host = lower(left(p.host, 253)) and g.path = left(p.path, 300))) then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('journey_pages:' || p_tenant::text, 0));
    select c_paginas - count(*) into v_novas from public.journey_pages g where g.tenant_id = p_tenant;
    insert into public.journey_pages (tenant_id, host, path, funnel, source, first_seen_at, last_seen_at)
    select p_tenant, n.host, n.path, n.funnel, n.source, v_at, v_at
      from (
        select distinct on (1, 2) lower(left(p.host, 253)) as host, left(p.path, 300) as path, p.funnel,
               coalesce(p.source, 'auto') as source
          from jsonb_to_recordset(p_corpo -> 'pages') as p(host text, path text, funnel text, source text)
         where not exists (
           select 1 from public.journey_pages g
            where g.tenant_id = p_tenant and g.host = lower(left(p.host, 253)) and g.path = left(p.path, 300))
         order by 1, 2
         limit greatest(v_novas, 0)
      ) n
    on conflict (tenant_id, host, path) do nothing;
  end if;

  -- As que já existem: só a data e o formulário achado, travadas em ordem. O funil é da loja.
  perform 1
    from public.journey_pages g
   where g.tenant_id = p_tenant
     and (g.host, g.path) in (
       select lower(left(x.p ->> 'host', 253)), left(x.p ->> 'path', 300)
         from (select jsonb_array_elements(p_corpo -> 'pages') as p
               union all select jsonb_array_elements(v_eventos)) x)
   order by g.host, g.path
     for update;
  update public.journey_pages g
     set last_seen_at = greatest(g.last_seen_at, v_at),
         form = case when g.form = 'nenhum' and m.form then 'achado' else g.form end
    from (
      select lower(left(x.p ->> 'host', 253)) as host, left(x.p ->> 'path', 300) as path,
             coalesce(bool_or(x.p ->> 'kind' in ('form', 'form_inicio')), false) as form
        from (select jsonb_array_elements(p_corpo -> 'pages') as p
              union all select jsonb_array_elements(v_eventos)) x
       group by 1, 2
    ) m
   where g.tenant_id = p_tenant and g.host = m.host and g.path = m.path
     and (g.last_seen_at < v_at or (g.form = 'nenhum' and m.form));

  visit_id := v_v.id;
  visitor_id := v_g.id;
  person_id := v_v.person_id;
  return next;
exception
  when sqlstate 'JV001' then
    visit_id := null;
    visitor_id := null;
    person_id := null;
    return next;
  when check_violation or not_null_violation or invalid_text_representation or invalid_parameter_value
    or invalid_datetime_format or datetime_field_overflow or invalid_time_zone_displacement_value
    or numeric_value_out_of_range or program_limit_exceeded then
    raise exception 'corpo_invalido';
end;
$$;
comment on function public.journey_ingest(uuid, jsonb) is
  'Jornada: grava um pacote (visitante, visita, eventos, páginas) numa transação. Repetido não conta. Só service_role; a rota confere a loja e a origem.';
revoke all on function public.journey_ingest(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.journey_ingest(uuid, jsonb) to service_role;
