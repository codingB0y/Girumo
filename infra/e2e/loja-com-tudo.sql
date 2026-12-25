-- Uma linha em cada tabela com tenant_id, para o teste da exclusão de loja
-- (apps/web/src/lib/encerramento/apagar-loja.banco-local.test.ts):
--   select pg_temp.encher(<loja>, <texto que marca o que é dela>, <login>, <tabelas que ficam de fora>);
--
-- As colunas vêm do catálogo, então tabela nova entra sozinha. O valor de cada coluna sai, nesta ordem: do que está em
-- `na_mao`, da linha do pai (FK), do default, da primeira opção do CHECK, ou de um valor qualquer do tipo, com o texto da
-- loja nas colunas de texto (é por ele que o teste procura sobra). Coluna que o CHECK recusa e aceita nulo fica nula.
-- Se uma tabela nova reprovar aqui, a mensagem diz qual regra: escreva o valor certo em `na_mao`.

create temp table na_mao (tabela text, coluna text, valor text, primary key (tabela, coluna));
insert into na_mao values
  ('audience_blocks', 'member', $$encode(sha256('{marca}'), 'hex')$$),
  ('audience_members', 'member', $$encode(sha256('{marca}'), 'hex')$$),
  ('audience_members', 'sent_hashes', $$array['ph:' || encode(sha256('{marca}'), 'hex')]$$),
  ('audience_removals', 'hashes', $$array['ph:' || encode(sha256('{marca}'), 'hex')]$$),
  ('automation_runs', 'target_group_jid', $$'{marca}@g.us'$$),
  ('bio_contagens', 'alvo', $$'visita'$$),
  ('chat_flows', 'public_id', $$'gw_' || left(md5('{marca}'), 16)$$),
  ('journey_ad_codes', 'code', $$'A1B2C'$$),
  ('journey_keys', 'kind', $$'instagram'$$),
  ('journey_sites', 'site_key', $$'gs_' || left(md5('{marca}'), 16)$$),
  ('journey_sources', 'source', $$'instagram'$$),
  ('journey_talk_blocks', 'contact_hash', $$encode(sha256('{marca}'), 'hex')$$),
  ('journey_talks', 'phone_key', $$'{telefone}'$$),
  ('journey_visitors', 'visitor_key', $$left(md5('{marca}'), 26)$$),
  ('journey_visits', 'visit_key', $$left(md5('{marca}'), 26)$$),
  ('journey_whatsapp', 'phone_key', $$'{telefone}'$$),
  ('organic_properties', 'host', $$'{marca}.com.br'$$),
  ('organic_properties', 'property', $$'sc-domain:{marca}.com.br'$$),
  ('private_messages', 'phone', $$'55{telefone}'$$),
  ('private_optouts', 'phone', $$'55{telefone}'$$),
  ('recovery_cases', 'phone', $$'55{telefone}'$$),
  ('recovery_scripts', 'key', $$'recuperar.mensagem'$$),
  ('recovery_testimonials', 'storage_path', $$'{loja}/{marca}.png'$$),
  ('site_integrations', 'key_hash', $$encode(sha256('{marca}'), 'hex')$$),
  ('site_pages', 'model', $$'sacola'$$),
  ('site_pages', 'path', $$'/{marca}'$$),
  ('site_photo_imports', 'url', $$'https://{marca}.com.br/a.jpg'$$),
  ('site_redirects', 'from_path', $$'/antigo-{marca}'$$),
  ('site_redirects', 'to_path', $$'/{marca}'$$),
  ('site_tests', 'addresses', $$array['{marca}/x']$$),
  ('site_tests', 'field', $$'titulo'$$),
  ('site_tests', 'options', $$jsonb_build_array('a', '{marca}')$$),
  ('uploads', 'path', $$'uploads/{loja}/{marca}'$$),
  ('yampi_connections', 'user_secret_key', $$'v1.a.b.{marca}'$$),
  ('yampi_connections', 'user_token', $$'v1.a.b.{marca}'$$);

create function pg_temp.valor(p_tabela oid, p_coluna smallint, p_tipo oid, p_marca text) returns text language plpgsql as $$
declare
  v_regra text;
  v_tipo pg_type := (select t from pg_type t where t.oid = p_tipo);
begin
  if v_tipo.typtype = 'e' then
    return (select quote_literal(enumlabel) from pg_enum where enumtypid = p_tipo order by enumsortorder limit 1);
  end if;
  if v_tipo.typname = 'text' then
    -- CHECK de lista: a primeira opção.
    select substring(pg_get_constraintdef(k.oid) from 'ARRAY\[''([^'']*)''::text') into v_regra
      from pg_constraint k where k.conrelid = p_tabela and k.contype = 'c' and k.conkey = array[p_coluna] and pg_get_constraintdef(k.oid) ~ '= ANY \(ARRAY\[''';
    return quote_literal(coalesce(v_regra, p_marca));
  end if;
  return case v_tipo.typname
    when 'uuid' then 'gen_random_uuid()'
    when 'timestamptz' then 'now()'
    when 'date' then 'current_date'
    when 'bool' then 'true'
    when 'int2' then '1' when 'int4' then '1' when 'int8' then '1' when 'numeric' then '1'
    when 'jsonb' then format('jsonb_build_object(%L, %L::text)', 'marca', p_marca)
    when 'inet' then '''203.0.113.7'''
    when '_text' then format('array[%L]', p_marca)
    when '_int8' then 'array[1]' when '_timestamptz' then 'array[now()]'
  end;
end $$;

create function pg_temp.encher(p_loja uuid, p_marca text, p_login uuid, p_fora text[] default '{}') returns void language plpgsql as $$
declare
  t record; c record; k record; i int;
  v_faltam text[]; v_antes int; v_valores jsonb; v_valor text; v_regra text; v_existe boolean; v_tabela text; v_culpadas text[]; v_solta boolean := false;
begin
  select array_agg(c1.oid::regclass::text order by c1.oid) into v_faltam
    from pg_class c1 join pg_namespace n on n.oid = c1.relnamespace
    join pg_attribute a on a.attrelid = c1.oid and a.attname = 'tenant_id' and not a.attisdropped
   where n.nspname in ('public', 'app') and c1.relkind in ('r', 'p') and not c1.relispartition and not c1.oid::regclass::text = any (p_fora);

  while cardinality(v_faltam) > 0 loop
    v_antes := cardinality(v_faltam);
    foreach v_tabela in array v_faltam loop
      -- Só depois dos pais.
      continue when exists (select 1 from pg_constraint f where f.contype = 'f' and f.conrelid = v_tabela::regclass and f.confrelid <> f.conrelid
                              and f.confrelid::regclass::text = any (v_faltam)
                              and (not v_solta or exists (select 1 from pg_attribute a where a.attrelid = f.conrelid and a.attnum = any (f.conkey) and a.attname <> 'tenant_id' and a.attnotnull)));
      v_faltam := array_remove(v_faltam, v_tabela);
      execute format('select exists (select 1 from %s where tenant_id = $1)', v_tabela) into v_existe using p_loja;
      continue when v_existe;

      v_valores := '{}';
      for c in
        select a.attname, a.attnum, a.atttypid, a.attnotnull, a.atthasdef, m.valor as na_mao
          from pg_attribute a left join na_mao m on m.tabela = v_tabela and m.coluna = a.attname
         where a.attrelid = v_tabela::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = '' and a.attidentity = ''
      loop
        if c.na_mao is not null then
          v_valores := v_valores || jsonb_build_object(c.attname, replace(replace(replace(c.na_mao, '{marca}', p_marca), '{loja}', p_loja::text),
                                                                         '{telefone}', '11' || lpad((abs(hashtext(p_marca)) % 100000000)::text, 8, '0')));
        elsif c.attname = 'tenant_id' or (v_tabela = 'organizations' and c.attname = 'id') then
          v_valores := v_valores || jsonb_build_object(c.attname, quote_literal(p_loja));
        elsif not c.atthasdef and not exists (select 1 from pg_constraint f where f.contype = 'f' and f.conrelid = v_tabela::regclass and c.attnum = any (f.conkey)) then
          v_valores := v_valores || jsonb_build_object(c.attname, pg_temp.valor(v_tabela::regclass, c.attnum, c.atttypid, p_marca));
        end if;
      end loop;
      for k in
        select f.confrelid::regclass::text as pai, a.attname as filha, b.attname as mae,
               exists (select 1 from pg_attribute x where x.attrelid = f.confrelid and x.attname = 'tenant_id') as da_loja
          from pg_constraint f, unnest(f.conkey, f.confkey) as u(filha, mae)
          join pg_attribute a on true join pg_attribute b on true
         where f.contype = 'f' and f.conrelid = v_tabela::regclass and f.confrelid <> f.conrelid
           and a.attrelid = f.conrelid and a.attnum = u.filha and b.attrelid = f.confrelid and b.attnum = u.mae and a.attname <> 'tenant_id'
      loop
        continue when exists (select 1 from na_mao m where m.tabela = v_tabela and m.coluna = k.filha);
        if k.pai = 'auth.users' then v_valor := quote_literal(p_login);
        else
          -- Da própria loja: pai de outra cairia junto com ela. O que ficou de fora (os planos) é de todas.
          execute format('select %I::text from %s %s limit 1', k.mae, k.pai,
                         case when k.da_loja and not k.pai = any (p_fora) then format('where tenant_id = %L', p_loja) else '' end) into v_valor;
          v_valor := coalesce(quote_literal(v_valor), 'null');
        end if;
        v_valores := v_valores || jsonb_build_object(k.filha, v_valor);
      end loop;

      for i in 1 .. 30 loop
        begin
          execute format('insert into %s (%s) values (%s)', v_tabela,
                         (select string_agg(quote_ident(key), ', ' order by key) from jsonb_each_text(v_valores)),
                         (select string_agg(value, ', ' order by key) from jsonb_each_text(v_valores)));
          exit;
        exception when check_violation then
          get stacked diagnostics v_regra = constraint_name;
          select array_agg(a.attname) into v_culpadas
            from pg_constraint r join pg_attribute a on a.attrelid = r.conrelid and a.attnum = any (r.conkey)
           where r.conrelid = v_tabela::regclass and r.conname = v_regra and not a.attnotnull and v_valores ? a.attname and v_valores ->> a.attname <> 'null'
             and not exists (select 1 from na_mao m where m.tabela = v_tabela and m.coluna = a.attname);
          if v_culpadas is null or i = 30 then
            raise exception '% recusou a linha: %', v_tabela,
              coalesce((select v_regra || ' ' || pg_get_constraintdef(oid) from pg_constraint where conrelid = v_tabela::regclass and conname = v_regra), sqlerrm);
          end if;
          foreach v_valor in array v_culpadas loop v_valores := v_valores || jsonb_build_object(v_valor, 'null'); end loop;
        end;
      end loop;
    end loop;
    -- FK em círculo: na segunda volta entra quem só espera por coluna que aceita nulo.
    if cardinality(v_faltam) = v_antes and v_solta then raise exception 'FK em círculo, sem coluna que aceite nulo: %', v_faltam; end if;
    v_solta := cardinality(v_faltam) = v_antes;
  end loop;
end $$;
