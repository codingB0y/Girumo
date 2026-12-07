-- Funil de anúncios, segunda chave: o pedido casa com o cadastro pelo telefone OU pelo e-mail
-- (Chat do site, PR 11; índice da série, decisão 17 e "E-mail e segunda chave").
--
-- Idempotente. Vai nos DOIS bancos. Depende de 20261207120000_chat_do_site.sql (site_captures.email_hash)
-- e de 20261013120000_integracao_bling.sql (bling_orders, bling_contacts.meta_hashes).
-- Não muda deploy/supabase/schema-baseline.json: as duas funções mantêm argumentos, retorno, security
-- definer e volatilidade, e a assinatura do drift não vê corpo nem índice. Conferir com
-- infra/tests/funil-segunda-chave-check.sql nos dois bancos.
--
-- Regra: vale o último cadastro da pessoa antes do evento (pedido até 90 dias antes, bordas inclusivas).
-- "Da pessoa" = mesma phone_key, OU email_hash do cadastro entre os e-mails em hash (meta_hashes->'em') do
-- contato do Bling daquele pedido (orders.id -> bling_orders.order_id -> bling_contacts), sempre com a loja.
-- Empate de data: vale o que casou por telefone. Um pedido credita no máximo um cadastro (distinct on).
-- Entrada em grupo continua só por telefone (leads não tem e-mail).
-- Pedido sem contato do Bling, contato sem e-mail e cadastro sem email_hash casam só por telefone, e o
-- resultado é o mesmo da versão anterior (20261010130100 e 20261011120000).
--
-- Duas junções e uma união em vez de OR no join: cada braço é uma junção por igualdade.
-- Os CTEs de `cadastros` a `pedido_credito` são CÓPIA entre as duas funções, na mesma ordem e sem
-- comentário dentro: o teste "espelho da regra" (relatorio-anuncios.integration.test.ts) compara o texto.

-- 1) O e-mail do cadastro como chave de busca (ultimoCadastroDaPessoa, lib/stores/site-captures.ts).
create index if not exists site_captures_tenant_email_idx
  on public.site_captures (tenant_id, email_hash)
  where email_hash is not null;

-- 2) attribution_report com a segunda chave. JSON: + total.pedidos_por_email e linhas[].pedidos_por_email
--    (vendas que só casaram pelo e-mail).
create or replace function public.attribution_report(p_tenant uuid, p_de date, p_ate date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  janela_entrada constant interval := interval '7 days';
  janela_venda constant interval := interval '90 days';
  fuso constant text := 'America/Sao_Paulo';
  v_ini timestamptz;
  v_fim timestamptz;
  v_resultado jsonb;
begin
  if p_tenant is null or p_de is null or p_ate is null or p_de > p_ate then
    raise exception 'periodo invalido' using errcode = '22023';
  end if;
  if p_ate - p_de > 400 then
    raise exception 'periodo invalido: mais de 400 dias' using errcode = '22023';
  end if;
  if not exists (select 1 from public.organizations o where o.id = p_tenant) then
    raise exception 'loja inexistente' using errcode = '22023';
  end if;

  v_ini := p_de::timestamp at time zone fuso;
  v_fim := (p_ate + 1)::timestamp at time zone fuso;

  with
  -- Todos os cadastros da loja (o crédito olha para trás, então não só os do período).
  cadastros as (
    select s.id, s.phone_key as chave, s.created_at,
           nullif(btrim(s.utm_source), '') as origem,
           nullif(btrim(s.utm_campaign), '') as campanha,
           nullif(btrim(s.utm_term), '') as conjunto,
           nullif(btrim(s.utm_content), '') as anuncio,
           s.email_hash
      from public.site_captures s
     where s.tenant_id = p_tenant and s.phone_key is not null
    union all
    select c.id, public.phone_key(k.whatsapp), c.created_at,
           nullif(btrim(c.utm_source), ''), nullif(btrim(c.utm_campaign), ''),
           nullif(btrim(c.utm_term), ''), nullif(btrim(c.utm_content), ''),
           null::text
      from public.lp_captures c
      join public.lp_contacts k on k.id = c.contact_id and k.tenant_id = p_tenant
     where c.tenant_id = p_tenant and public.phone_key(k.whatsapp) is not null
  ),
  coorte as (
    select * from cadastros where created_at >= v_ini and created_at < v_fim
  ),
  entradas as (
    select l.id, public.phone_key(l.phone) as chave, l.entered_at
      from public.leads l
     where l.tenant_id = p_tenant
  ),
  entrada_credito as (
    select distinct on (e.id) e.id as lead_id, e.entered_at, c.id as cadastro_id
      from entradas e
      join cadastros c
        on c.chave = e.chave
       and c.created_at <= e.entered_at
       and c.created_at >= e.entered_at - janela_entrada
     order by e.id, c.created_at desc, c.id desc
  ),
  pedidos as (
    select o.id, o.value, o.created_at,
           public.phone_key(coalesce(nullif(btrim(o.phone), ''), l.phone)) as chave,
           case when jsonb_typeof(bc.meta_hashes -> 'em') = 'array'
                then array(select jsonb_array_elements_text(bc.meta_hashes -> 'em')) end as emails
      from public.orders o
      left join public.leads l on l.id = o.lead_id and l.tenant_id = p_tenant
      left join public.bling_orders bo on bo.order_id = o.id and bo.tenant_id = p_tenant
      left join public.bling_contacts bc on bc.tenant_id = p_tenant and bc.bling_contact_id = bo.bling_contact_id
     where o.tenant_id = p_tenant
  ),
  pedido_candidato as (
    select p.id as pedido_id, c.id as cadastro_id, c.created_at, 'telefone'::text as casou_por
      from pedidos p
      join cadastros c
        on c.chave = p.chave
       and c.created_at <= p.created_at
       and c.created_at >= p.created_at - janela_venda
    union all
    select p.id, c.id, c.created_at, 'email'::text
      from pedidos p
      cross join lateral unnest(p.emails) as em(hash)
      join cadastros c
        on c.email_hash = em.hash
       and c.created_at <= p.created_at
       and c.created_at >= p.created_at - janela_venda
  ),
  pedido_credito as (
    select distinct on (pc.pedido_id) pc.pedido_id, pc.cadastro_id, pc.casou_por
      from pedido_candidato pc
     order by pc.pedido_id, pc.created_at desc, (pc.casou_por = 'telefone') desc, pc.cadastro_id desc
  ),
  cliques as (
    select distinct ev.capture_id
      from public.link_click_events ev
     where ev.tenant_id = p_tenant and ev.capture_id is not null
  ),
  entradas_por_cadastro as (
    select ec.cadastro_id, count(*) as n from entrada_credito ec group by ec.cadastro_id
  ),
  primeira_entrada as (
    select e.chave, min(e.entered_at) as entered_at
      from entradas e where e.chave is not null group by e.chave
  ),
  por_cadastro as (
    select k.id, k.chave, k.origem, k.campanha, k.conjunto, k.anuncio, k.created_at,
           (cl.capture_id is not null) as foi,
           coalesce(epc.n, 0) as entrou,
           (pe.entered_at is not null and pe.entered_at < k.created_at) as ja_membro
      from coorte k
      left join cliques cl on cl.capture_id = k.id
      left join entradas_por_cadastro epc on epc.cadastro_id = k.id
      left join primeira_entrada pe on pe.chave = k.chave
  ),
  -- Pedido sem telefone que casou pelo e-mail: a pessoa é a chave do cadastro.
  vendas as (
    select p.id, p.value, coalesce(p.chave, k.chave) as chave, pc.casou_por,
           k.origem, k.campanha, k.conjunto, k.anuncio
      from pedido_credito pc
      join pedidos p on p.id = pc.pedido_id
      join coorte k on k.id = pc.cadastro_id
  ),
  cad_niveis as (
    select 'campanha'::text as nivel, campanha, null::text as conjunto, null::text as anuncio,
           count(*) as cadastros, count(*) filter (where foi) as foram,
           coalesce(sum(entrou), 0) as entraram, count(*) filter (where ja_membro) as ja_membros
      from por_cadastro group by campanha
    union all
    select 'conjunto', campanha, conjunto, null,
           count(*), count(*) filter (where foi), coalesce(sum(entrou), 0), count(*) filter (where ja_membro)
      from por_cadastro group by campanha, conjunto
    union all
    select 'anuncio', campanha, conjunto, anuncio,
           count(*), count(*) filter (where foi), coalesce(sum(entrou), 0), count(*) filter (where ja_membro)
      from por_cadastro group by campanha, conjunto, anuncio
  ),
  venda_niveis as (
    select 'campanha'::text as nivel, campanha, null::text as conjunto, null::text as anuncio,
           count(distinct chave) as compradores, count(*) as pedidos,
           count(*) filter (where casou_por = 'email') as pedidos_por_email, coalesce(sum(value), 0) as vendido
      from vendas group by campanha
    union all
    select 'conjunto', campanha, conjunto, null, count(distinct chave), count(*),
           count(*) filter (where casou_por = 'email'), coalesce(sum(value), 0)
      from vendas group by campanha, conjunto
    union all
    select 'anuncio', campanha, conjunto, anuncio, count(distinct chave), count(*),
           count(*) filter (where casou_por = 'email'), coalesce(sum(value), 0)
      from vendas group by campanha, conjunto, anuncio
  ),
  -- Lançamento de 30 dias num período que pega 7 deles entra como valor × 7/30.
  gasto as (
    select g.utm_campaign as campanha,
           round(sum(g.amount
             * ((least(g.ends_on, p_ate) - greatest(g.starts_on, p_de) + 1)::numeric
                / (g.ends_on - g.starts_on + 1))), 2) as valor
      from public.ad_spend g
     where g.tenant_id = p_tenant and g.starts_on <= p_ate and g.ends_on >= p_de
     group by g.utm_campaign
  ),
  linhas as (
    select c.nivel, c.campanha, c.conjunto, c.anuncio,
           c.cadastros, c.foram, c.entraram, c.ja_membros,
           coalesce(v.compradores, 0) as compradores,
           coalesce(v.pedidos, 0) as pedidos,
           coalesce(v.pedidos_por_email, 0) as pedidos_por_email,
           coalesce(v.vendido, 0) as vendido,
           case when c.nivel = 'campanha' then g.valor end as gasto
      from cad_niveis c
      left join venda_niveis v
        on v.nivel = c.nivel
       and v.campanha is not distinct from c.campanha
       and v.conjunto is not distinct from c.conjunto
       and v.anuncio is not distinct from c.anuncio
      left join gasto g on c.nivel = 'campanha' and g.campanha = c.campanha
    union all
    -- Campanha com gasto e nenhum cadastro no período: aparece só com o gasto.
    select 'campanha', g.campanha, null, null, 0, 0, 0, 0, 0, 0, 0, 0, g.valor
      from gasto g
     where not exists (select 1 from coorte k where k.campanha = g.campanha)
  )
  select jsonb_build_object(
    'periodo', jsonb_build_object('de', p_de, 'ate', p_ate),
    'total', (
      select jsonb_build_object(
        'cadastros', count(*),
        'foram', count(*) filter (where pc.foi),
        'entraram', coalesce(sum(pc.entrou), 0),
        'ja_membros', count(*) filter (where pc.ja_membro),
        'compradores', (select count(distinct v.chave) from vendas v),
        'pedidos', (select count(*) from vendas v),
        'pedidos_por_email', (select count(*) from vendas v where v.casou_por = 'email'),
        'vendido', (select coalesce(sum(v.value), 0) from vendas v),
        'gasto', (select coalesce(sum(g.valor), 0) from gasto g)
      )
      from por_cadastro pc
    ),
    'linhas', coalesce((
      select jsonb_agg(to_jsonb(l) order by l.campanha nulls last, l.conjunto nulls first, l.anuncio nulls first,
                                            case l.nivel when 'campanha' then 0 when 'conjunto' then 1 else 2 end)
        from linhas l
    ), '[]'::jsonb),
    'por_origem', coalesce((
      select jsonb_agg(jsonb_build_object('origem', o.origem, 'cadastros', o.cadastros, 'vendido', o.vendido)
                       order by o.cadastros desc, o.origem nulls last)
        from (
          select pc.origem, count(*) as cadastros,
                 coalesce((select sum(v.value) from vendas v where v.origem is not distinct from pc.origem), 0) as vendido
            from por_cadastro pc group by pc.origem
        ) o
    ), '[]'::jsonb),
    'por_dia', coalesce((
      select jsonb_agg(jsonb_build_object('dia', g.dia::date, 'cadastros', coalesce(c.n, 0), 'entraram', coalesce(e.n, 0)) order by g.dia)
        from generate_series(p_de::timestamp, p_ate::timestamp, interval '1 day') as g(dia)
        left join (select (pc.created_at at time zone fuso)::date as dia, count(*) as n
                     from por_cadastro pc group by 1) c on c.dia = g.dia::date
        left join (select (ec.entered_at at time zone fuso)::date as dia, count(*) as n
                     from entrada_credito ec join coorte k on k.id = ec.cadastro_id group by 1) e on e.dia = g.dia::date
    ), '[]'::jsonb),
    'fora', jsonb_build_object(
      'entradas_sem_cadastro', (
        select count(*) from entradas e
         where e.entered_at >= v_ini and e.entered_at < v_fim
           and not exists (select 1 from entrada_credito ec where ec.lead_id = e.id)
      ),
      'pedidos_sem_origem', (
        select count(*) from pedidos p
         where p.created_at >= v_ini and p.created_at < v_fim
           and not exists (select 1 from pedido_credito pc where pc.pedido_id = p.id)
      ),
      'vendido_sem_origem', (
        select coalesce(sum(p.value), 0) from pedidos p
         where p.created_at >= v_ini and p.created_at < v_fim
           and not exists (select 1 from pedido_credito pc where pc.pedido_id = p.id)
      )
    )
  )
  into v_resultado;

  return v_resultado;
end;
$$;

comment on function public.attribution_report(uuid, date, date) is
  'Funil de anúncios (cadastro → grupo → entrada → pedido) por campanha/conjunto/anúncio. O pedido casa com o cadastro por telefone ou pelo e-mail do contato do Bling (pedidos_por_email). Só service_role; a rota passa o tenant do contexto.';

revoke all on function public.attribution_report(uuid, date, date) from public, anon, authenticated;
grant execute on function public.attribution_report(uuid, date, date) to service_role;

-- 3) attribution_people com a mesma regra. JSON: + compradores[].casou_por ('telefone' | 'email':
--    'email' quando nenhum pedido da pessoa por este anúncio casou pelo telefone).
create or replace function public.attribution_people(
  p_tenant uuid,
  p_de date,
  p_ate date,
  p_campanha text,
  p_conjunto text,
  p_anuncio text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  janela_entrada constant interval := interval '7 days';
  janela_venda constant interval := interval '90 days';
  fuso constant text := 'America/Sao_Paulo';
  v_campanha constant text := nullif(btrim(p_campanha), '');
  v_conjunto constant text := nullif(btrim(p_conjunto), '');
  v_anuncio constant text := nullif(btrim(p_anuncio), '');
  v_ini timestamptz;
  v_fim timestamptz;
  v_resultado jsonb;
begin
  if p_tenant is null or p_de is null or p_ate is null or p_de > p_ate then
    raise exception 'periodo invalido' using errcode = '22023';
  end if;
  if p_ate - p_de > 400 then
    raise exception 'periodo invalido: mais de 400 dias' using errcode = '22023';
  end if;
  if not exists (select 1 from public.organizations o where o.id = p_tenant) then
    raise exception 'loja inexistente' using errcode = '22023';
  end if;

  v_ini := p_de::timestamp at time zone fuso;
  v_fim := (p_ate + 1)::timestamp at time zone fuso;

  -- Todos os cadastros da loja (o crédito olha para trás, então não só os do período).
  with
  cadastros as (
    select s.id, s.phone_key as chave, s.created_at,
           nullif(btrim(s.utm_source), '') as origem,
           nullif(btrim(s.utm_campaign), '') as campanha,
           nullif(btrim(s.utm_term), '') as conjunto,
           nullif(btrim(s.utm_content), '') as anuncio,
           s.email_hash
      from public.site_captures s
     where s.tenant_id = p_tenant and s.phone_key is not null
    union all
    select c.id, public.phone_key(k.whatsapp), c.created_at,
           nullif(btrim(c.utm_source), ''), nullif(btrim(c.utm_campaign), ''),
           nullif(btrim(c.utm_term), ''), nullif(btrim(c.utm_content), ''),
           null::text
      from public.lp_captures c
      join public.lp_contacts k on k.id = c.contact_id and k.tenant_id = p_tenant
     where c.tenant_id = p_tenant and public.phone_key(k.whatsapp) is not null
  ),
  coorte as (
    select * from cadastros where created_at >= v_ini and created_at < v_fim
  ),
  entradas as (
    select l.id, public.phone_key(l.phone) as chave, l.entered_at
      from public.leads l
     where l.tenant_id = p_tenant
  ),
  entrada_credito as (
    select distinct on (e.id) e.id as lead_id, e.entered_at, c.id as cadastro_id
      from entradas e
      join cadastros c
        on c.chave = e.chave
       and c.created_at <= e.entered_at
       and c.created_at >= e.entered_at - janela_entrada
     order by e.id, c.created_at desc, c.id desc
  ),
  pedidos as (
    select o.id, o.value, o.created_at, o.lead_id,
           coalesce(nullif(btrim(o.phone), ''), l.phone) as telefone,
           public.phone_key(coalesce(nullif(btrim(o.phone), ''), l.phone)) as chave,
           case when jsonb_typeof(bc.meta_hashes -> 'em') = 'array'
                then array(select jsonb_array_elements_text(bc.meta_hashes -> 'em')) end as emails
      from public.orders o
      left join public.leads l on l.id = o.lead_id and l.tenant_id = p_tenant
      left join public.bling_orders bo on bo.order_id = o.id and bo.tenant_id = p_tenant
      left join public.bling_contacts bc on bc.tenant_id = p_tenant and bc.bling_contact_id = bo.bling_contact_id
     where o.tenant_id = p_tenant
  ),
  pedido_candidato as (
    select p.id as pedido_id, c.id as cadastro_id, c.created_at, 'telefone'::text as casou_por
      from pedidos p
      join cadastros c
        on c.chave = p.chave
       and c.created_at <= p.created_at
       and c.created_at >= p.created_at - janela_venda
    union all
    select p.id, c.id, c.created_at, 'email'::text
      from pedidos p
      cross join lateral unnest(p.emails) as em(hash)
      join cadastros c
        on c.email_hash = em.hash
       and c.created_at <= p.created_at
       and c.created_at >= p.created_at - janela_venda
  ),
  pedido_credito as (
    select distinct on (pc.pedido_id) pc.pedido_id, pc.cadastro_id, pc.casou_por
      from pedido_candidato pc
     order by pc.pedido_id, pc.created_at desc, (pc.casou_por = 'telefone') desc, pc.cadastro_id desc
  ),
  -- Daqui para baixo é só da gaveta: os cadastros do anúncio pedido.
  do_anuncio as (
    select * from coorte k
     where k.campanha is not distinct from v_campanha
       and k.conjunto is not distinct from v_conjunto
       and k.anuncio is not distinct from v_anuncio
  ),
  -- Pedido sem telefone que casou pelo e-mail: a pessoa é a chave do cadastro.
  vendas as (
    select p.id, p.value, p.created_at, coalesce(p.chave, k.chave) as chave, p.telefone, p.lead_id,
           pc.casou_por, k.origem, k.created_at as cadastro_em
      from pedido_credito pc
      join pedidos p on p.id = pc.pedido_id
      join do_anuncio k on k.id = pc.cadastro_id
  ),
  -- Uma linha por pessoa (chave): soma do que ela comprou por ESTE anúncio.
  compradores as (
    select v.chave,
           sum(v.value) as vendido,
           count(*) as pedidos,
           min(v.cadastro_em) as cadastro_em,
           min(v.created_at) as primeira_compra,
           (array_agg(v.telefone order by v.created_at desc))[1] as telefone,
           (array_agg(v.lead_id order by v.created_at desc) filter (where v.lead_id is not null))[1] as lead_do_pedido,
           case when bool_or(v.casou_por = 'telefone') then 'telefone' else 'email' end as casou_por
      from vendas v
     group by v.chave
  ),
  -- Pedido sem lead_id (só telefone): o contato é o da primeira entrada com a mesma chave.
  lead_da_chave as (
    select distinct on (e.chave) e.chave, e.id
      from entradas e
     where e.chave in (select c.chave from compradores c)
     order by e.chave, e.entered_at, e.id
  ),
  -- Entraram pelo anúncio e não compraram NADA depois de entrar, nem por outro
  -- anúncio: é a lista de remarketing, não pode ter quem já comprou.
  sem_compra as (
    select distinct ec.lead_id
      from entrada_credito ec
      join do_anuncio k on k.id = ec.cadastro_id
      join entradas e on e.id = ec.lead_id
     where not exists (
       select 1 from pedidos p where p.chave = e.chave and p.created_at >= e.entered_at
     )
       -- Pedido ligado ao contato por lead_id, mesmo com outro telefone.
       and not exists (
         select 1 from pedidos p where p.lead_id = e.id and p.created_at >= e.entered_at
       )
       -- Pedido com outro telefone que casou pelo e-mail com um cadastro desta chave.
       and not exists (
         select 1
           from pedido_credito pc
           join pedidos p on p.id = pc.pedido_id
           join cadastros c on c.id = pc.cadastro_id
          where pc.casou_por = 'email' and c.chave = e.chave and p.created_at >= e.entered_at
       )
  )
  select jsonb_build_object(
    'por_origem', coalesce((
      select jsonb_agg(jsonb_build_object('origem', o.origem, 'cadastros', o.cadastros, 'vendido', o.vendido)
                       order by o.cadastros desc, o.origem nulls last)
        from (
          select k.origem, count(*) as cadastros,
                 coalesce((select sum(v.value) from vendas v where v.origem is not distinct from k.origem), 0) as vendido
            from do_anuncio k group by k.origem
        ) o
    ), '[]'::jsonb),
    'compradores', coalesce((
      select jsonb_agg(jsonb_build_object(
               'lead_id', coalesce(l1.id, l2.id),
               'nome', nullif(btrim(case when l1.id is not null then l1.name else l2.name end), ''),
               'telefone', c.telefone,
               'grupo', nullif(btrim(case when l1.id is not null then l1.source_group_name else l2.source_group_name end), ''),
               'cadastro_em', c.cadastro_em,
               'primeira_compra', c.primeira_compra,
               'pedidos', c.pedidos,
               'vendido', c.vendido,
               'casou_por', c.casou_por)
             order by c.vendido desc, c.primeira_compra, c.chave)
        from compradores c
        left join lead_da_chave lc on lc.chave = c.chave
        left join public.leads l1 on l1.id = c.lead_do_pedido and l1.tenant_id = p_tenant
        left join public.leads l2 on l2.id = lc.id and l2.tenant_id = p_tenant
    ), '[]'::jsonb),
    'sem_compra', coalesce((select jsonb_agg(s.lead_id order by s.lead_id) from sem_compra s), '[]'::jsonb)
  )
  into v_resultado;

  return v_resultado;
end;
$$;

comment on function public.attribution_people(uuid, date, date, text, text, text) is
  'Quem veio por um anúncio (compradores, com casou_por, e quem entrou sem comprar nada depois), pela mesma regra de attribution_report. Só service_role; a rota passa o tenant do contexto e mascara o telefone.';

revoke all on function public.attribution_people(uuid, date, date, text, text, text) from public, anon, authenticated;
grant execute on function public.attribution_people(uuid, date, date, text, text, text) to service_role;
