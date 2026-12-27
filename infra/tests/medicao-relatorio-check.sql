-- Conferencia das migracoes 20261226120000_acquisition_report.sql e 20261226160000_acquisition_page_report.sql.
-- Tudo entre begin e rollback.
-- As datas sao de 2001: nenhuma outra linha da tabela entra na conta.
begin;

insert into public.acquisition_events
  (event_name, source_path, placement, plan, visit_id, utm_source, referrer, created_at)
values
  -- Visita A: de anuncio, viu o preco, tocou no WhatsApp duas vezes.
  ('page_view',      '/',       null,     null, 'visita-a1', 'anuncio', null, '2001-06-15 12:00Z'),
  ('section_view',   '/',       'planos', null, 'visita-a1', 'anuncio', null, '2001-06-15 12:01Z'),
  ('whatsapp_click', '/',       'rodape', null, 'visita-a1', 'anuncio', null, '2001-06-15 12:02Z'),
  ('whatsapp_click', '/',       'rodape', null, 'visita-a1', 'anuncio', null, '2001-06-15 12:03Z'),
  -- Visita B: veio do Google, abriu uma duvida e tocou no plano M.
  ('page_view',      '/',       null,     null, 'visita-b1', null, 'https://www.google.com', '2001-06-14 12:00Z'),
  ('faq_open',       '/',       'preco-alto', null, 'visita-b1', null, null, '2001-06-14 12:01Z'),
  ('signup_click',   '/',       'planos-m', 'm', 'visita-b1', null, null, '2001-06-14 12:02Z'),
  -- Visita C: direta, meia-noite e um de Brasilia no primeiro dia dos 7.
  ('page_view',      '/',       null,     null, 'visita-c1', null, null, '2001-06-09 03:01Z'),
  -- Visita D: um minuto antes da meia-noite, so entra nos 30 dias.
  ('page_view',      '/',       null,     null, 'visita-d1', null, null, '2001-06-09 02:59Z'),
  -- Visita F: entrou por outra pagina, com anuncio, e depois abriu a principal.
  ('page_view',      '/precos', null,     null, 'visita-f1', 'outra-porta', null, '2001-06-13 12:00Z'),
  ('page_view',      '/',       null,     null, 'visita-f1', null, null, '2001-06-13 12:01Z'),
  -- So outra pagina: nao entra.
  ('page_view',      '/lp4',    null,     null, 'visita-e1', null, null, '2001-06-15 12:00Z'),
  -- Visita G: so a /lp2, viu o preco e tocou no WhatsApp.
  ('page_view',      '/lp2',    null,     null, 'visita-g1', null, null, '2001-06-15 12:00Z'),
  ('section_view',   '/lp2',    'planos', null, 'visita-g1', null, null, '2001-06-15 12:01Z'),
  ('whatsapp_click', '/lp2',    'topo',   null, 'visita-g1', null, null, '2001-06-15 12:02Z'),
  -- Visita I: a busca junto do caminho, como nas linhas antigas.
  ('page_view',      '/lp2?utm_source=x', null, null, 'visita-i1', null, null, '2001-06-15 12:00Z'),
  -- Caminho que so comeca igual: nao e a /lp2.
  ('page_view',      '/lp20',   null,     null, 'visita-h1', null, null, '2001-06-15 12:00Z');

do $$
declare
  sete   jsonb := public.acquisition_report(7,  '2001-06-15 18:00Z');
  trinta jsonb := public.acquisition_report(30, '2001-06-15 18:00Z');
  vazio  jsonb := public.acquisition_report(7,  '1999-01-01 00:00Z');
  raiz   jsonb := public.acquisition_page_report('/', 7, '2001-06-15 18:00Z');
  lp2    jsonb := public.acquisition_page_report('/lp2', 7, '2001-06-15 18:00Z');
  esperado jsonb := jsonb_build_object(
    'visits', 4,
    'reachedPrice', 1,
    'whatsapp',  '[{"name":"rodape","total":2}]'::jsonb,
    'signups',   '[{"name":"m","total":1}]'::jsonb,
    'questions', '[{"name":"preco-alto","total":1}]'::jsonb,
    'sources',   '[{"name":"Direto","total":1},{"name":"anuncio","total":1},{"name":"google.com","total":1},{"name":"outra-porta","total":1}]'::jsonb);
begin
  if (sete <> esperado) is not false then
    raise exception 'FALHOU: 7 dias deu %', sete;
  end if;
  if (raiz <> esperado) is not false then
    raise exception 'FALHOU: a principal pela funcao nova deu %', raiz;
  end if;
  if lp2 is distinct from '{"visits":2,"reachedPrice":1,"whatsapp":[{"name":"topo","total":1}],"signups":[],"questions":[],"sources":[{"name":"Direto","total":2}]}'::jsonb then
    raise exception 'FALHOU: a /lp2 deu %', lp2;
  end if;
  if (trinta ->> 'visits')::int is distinct from 5 then
    raise exception 'FALHOU: 30 dias deu %', trinta;
  end if;
  if vazio is distinct from '{"visits":0,"reachedPrice":0,"whatsapp":[],"signups":[],"questions":[],"sources":[]}'::jsonb then
    raise exception 'FALHOU: janela vazia deu %', vazio;
  end if;
  if exists (
    select 1
      from unnest(array['public.acquisition_report(integer, timestamptz)',
                        'public.acquisition_page_report(text, integer, timestamptz)']) as f(assinatura),
           unnest(array['anon', 'authenticated']) as p(papel)
     where has_function_privilege(p.papel, f.assinatura, 'execute')) then
    raise exception 'FALHOU: o relatorio executa fora do servidor';
  end if;
end $$;

rollback;
