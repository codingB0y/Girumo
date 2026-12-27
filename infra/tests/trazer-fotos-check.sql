-- Conferência da fila que traz as fotos do site da loja (20261225270000_trazer_fotos.sql), nos DOIS bancos, depois de
-- aplicar. Rodar de apps\web:
--   supabase link --project-ref <ref> --yes      # dev wfjuwogxaupyadwhvoxy / prod nidoatbxaylrkcgbszns
--   supabase db query --linked -o json -f ..\..\infra\tests\trazer-fotos-check.sql
--
-- O gate de drift não vê ACL. Tudo o que escreve fica entre begin e rollback, em quatro lojas falsas. As linhas falsas
-- vencem em 2000-01-01 para saírem antes de qualquer linha de verdade. Sem erro, a última linha traz `r`. Dado inventado.

begin;

insert into public.organizations (id, tenant_id, name, slug, status) values
  ('f5000000-0000-4000-8000-0000000000a1', 'f5000000-0000-4000-8000-0000000000a1', 'Loja Exemplo', 'check-fotos-a1', 'active'),
  ('f5000000-0000-4000-8000-0000000000a2', 'f5000000-0000-4000-8000-0000000000a2', 'Loja Suspensa', 'check-fotos-a2', 'suspended'),
  ('f5000000-0000-4000-8000-0000000000a3', 'f5000000-0000-4000-8000-0000000000a3', 'Loja Cancelada', 'check-fotos-a3', 'canceled'),
  ('f5000000-0000-4000-8000-0000000000a4', 'f5000000-0000-4000-8000-0000000000a4', 'Loja Desligada', 'check-fotos-a4', 'active'),
  ('f5000000-0000-4000-8000-0000000000a5', 'f5000000-0000-4000-8000-0000000000a5', 'Loja Sem Ajuste', 'check-fotos-a5', 'active');

delete from public.tenant_settings where tenant_id::text like 'f5000000-%';
insert into public.tenant_settings (tenant_id, site_enabled) values
  ('f5000000-0000-4000-8000-0000000000a1', true),
  ('f5000000-0000-4000-8000-0000000000a2', true),
  ('f5000000-0000-4000-8000-0000000000a3', true),
  ('f5000000-0000-4000-8000-0000000000a4', false);

-- RLS sem policy, tabela e função só do servidor.
do $$
declare
  c_tabela constant text := 'public.site_photo_imports';
  c_funcao constant text := 'public.site_photo_claim(integer)';
  v_p text;
  v_r text;
begin
  if to_regclass(c_tabela) is null then raise exception 'FALHOU: tabela ausente'; end if;
  if (select relrowsecurity from pg_class where oid = to_regclass(c_tabela)) is not true then
    raise exception 'FALHOU: RLS desligado';
  end if;
  if exists (select 1 from pg_policy where polrelid = to_regclass(c_tabela)) then
    raise exception 'FALHOU: a fila não tem policy';
  end if;
  foreach v_r in array array['anon', 'authenticated'] loop
    foreach v_p in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] loop
      if has_table_privilege(v_r, c_tabela, v_p) then raise exception 'FALHOU: % tem % na fila', v_r, v_p; end if;
    end loop;
  end loop;
  foreach v_p in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE'] loop
    if not has_table_privilege('service_role', c_tabela, v_p) then raise exception 'FALHOU: service_role sem %', v_p; end if;
  end loop;
  if to_regprocedure(c_funcao) is null then raise exception 'FALHOU: função ausente'; end if;
  if has_function_privilege('anon', c_funcao, 'EXECUTE') or has_function_privilege('authenticated', c_funcao, 'EXECUTE') then
    raise exception 'FALHOU: anon ou authenticated executa a função';
  end if;
  if not has_function_privilege('service_role', c_funcao, 'EXECUTE') then
    raise exception 'FALHOU: service_role não executa a função';
  end if;
  if (select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p where p.oid = to_regprocedure(c_funcao)) is not true then
    raise exception 'FALHOU: função sem security definer com search_path vazio';
  end if;
end $$;

-- Os CHECKs, o unique por loja e a cascata.
do $$
declare
  c_loja constant uuid := 'f5000000-0000-4000-8000-0000000000a1';
  c_outra constant uuid := 'f5000000-0000-4000-8000-0000000000a4';
  c_arquivo constant uuid := 'f5000000-0000-4000-8000-00000000f001';
  v_ruim text;
begin
  foreach v_ruim in array array[
    $q$url, kind, ext) values ('http://loja-exemplo.com.br/a.jpg', 'lp-media', 'jpg') $q$,
    $q$url, kind, ext) values ('https://loja-exemplo.com.br/' || repeat('a', 2048), 'lp-media', 'jpg') $q$,
    $q$url, kind, ext) values ('https://loja-exemplo.com.br/a.gif', 'lp-media', 'gif') $q$,
    $q$url, kind, ext) values ('https://loja-exemplo.com.br/a.jpg', 'media', 'jpg') $q$,
    $q$url, kind, ext, status) values ('https://loja-exemplo.com.br/a.jpg', 'lp-media', 'jpg', 'outra') $q$,
    $q$url, kind, ext, tries) values ('https://loja-exemplo.com.br/a.jpg', 'lp-media', 'jpg', -1) $q$,
    $q$url, kind, ext, error) values ('https://loja-exemplo.com.br/a.jpg', 'lp-media', 'jpg', 'Falhou em https://x') $q$
  ] loop
    begin
      execute 'insert into public.site_photo_imports (tenant_id, file_id, '
        || replace(v_ruim, 'values (', format('values (%L, gen_random_uuid(), ', c_loja));
      raise exception 'FALHOU: aceitou %', v_ruim;
    exception when check_violation then null;
    end;
  end loop;

  insert into public.site_photo_imports (tenant_id, url, kind, file_id, ext)
  values (c_loja, 'https://loja-exemplo.com.br/a.jpg', 'lp-media', c_arquivo, 'jpg'),
         (c_outra, 'https://loja-exemplo.com.br/a.jpg', 'lp-logo', c_arquivo, 'png');
  begin
    insert into public.site_photo_imports (tenant_id, url, kind, file_id, ext)
    values (c_loja, 'https://loja-exemplo.com.br/b.jpg', 'lp-media', c_arquivo, 'jpg');
    raise exception 'FALHOU: aceitou o mesmo arquivo duas vezes na loja';
  exception when unique_violation then null;
  end;
  delete from public.site_photo_imports where tenant_id in (c_loja, c_outra);
end $$;

-- A reserva: quem pode, o empréstimo de 10 minutos, o teto e a quinta tentativa que morreu.
do $$
declare
  c_loja constant uuid := 'f5000000-0000-4000-8000-0000000000a1';
  c_outra constant uuid := 'f5000000-0000-4000-8000-0000000000a2';
  v_n integer;
  v_linha public.site_photo_imports;
begin
  insert into public.site_photo_imports (tenant_id, url, kind, file_id, ext, next_try_at)
  select o.id, 'https://loja-exemplo.com.br/' || n || '.jpg', 'lp-media', gen_random_uuid(), 'jpg', timestamptz '2000-01-01'
    from public.organizations o, generate_series(1, 3) n
   where o.id::text like 'f5000000-%';
  insert into public.site_photo_imports (tenant_id, url, kind, file_id, ext, tries, error, next_try_at)
  values (c_loja, 'https://loja-exemplo.com.br/morta.jpg', 'lp-media', gen_random_uuid(), 'jpg', 5, null, timestamptz '2000-01-01'),
         (c_loja, 'https://loja-exemplo.com.br/morta2.jpg', 'lp-media', gen_random_uuid(), 'jpg', 5, 'demora', timestamptz '2000-01-01'),
         (c_loja, 'https://loja-exemplo.com.br/viva5.jpg', 'lp-media', gen_random_uuid(), 'jpg', 5, null, now() + interval '1 minute');

  select count(*) into v_n from public.site_photo_claim(0);
  if v_n <> 0 then raise exception 'FALHOU: limite 0 devolveu %', v_n; end if;
  if not exists (select 1 from public.site_photo_imports where url like '%/morta.jpg' and status = 'recusada'
                    and error = 'interrompida' and done_at is not null) then
    raise exception 'FALHOU: a quinta tentativa morta não virou recusada';
  end if;
  if not exists (select 1 from public.site_photo_imports where url like '%/morta2.jpg' and status = 'recusada' and error = 'demora') then
    raise exception 'FALHOU: perdeu o código da quinta tentativa';
  end if;
  if not exists (select 1 from public.site_photo_imports where url like '%/viva5.jpg' and status = 'na_fila') then
    raise exception 'FALHOU: recusou a quinta tentativa que ainda está em andamento';
  end if;

  select count(*) into v_n from public.site_photo_claim(2) c where c.tenant_id = c_loja;
  if v_n <> 2 then raise exception 'FALHOU: limite 2 devolveu %', v_n; end if;
  select * into v_linha from public.site_photo_claim(50) c where c.tenant_id = c_loja;
  if v_linha.tries is distinct from 1 or v_linha.next_try_at is distinct from now() + interval '10 minutes' then
    raise exception 'FALHOU: a reserva não contou a tentativa ou não emprestou por 10 minutos';
  end if;
  select count(*) into v_n from public.site_photo_claim(50) c where c.tenant_id::text like 'f5000000-%';
  if v_n <> 0 then raise exception 'FALHOU: reservou de novo o que já estava reservado (%)', v_n; end if;
  if (select count(*) from public.site_photo_imports
       where tenant_id::text like 'f5000000-%' and tenant_id <> c_loja and tries = 0 and status = 'na_fila') is distinct from 12 then
    raise exception 'FALHOU: reservou loja suspensa, cancelada, desligada ou sem ajuste';
  end if;

  -- A loja com fila longa não segura a outra: a vez alterna, mesmo com a foto da outra pedida por último.
  update public.organizations set status = 'active' where id = c_outra;
  insert into public.tenant_settings (tenant_id, site_enabled) values (c_outra, true)
    on conflict (tenant_id) do update set site_enabled = true;
  delete from public.site_photo_imports where tenant_id in (c_loja, c_outra);
  insert into public.site_photo_imports (tenant_id, url, kind, file_id, ext, next_try_at)
  select c_loja, 'https://loja-exemplo.com.br/' || n || '.jpg', 'lp-media', gen_random_uuid(), 'jpg', timestamptz '2000-01-01'
    from generate_series(1, 20) n;
  insert into public.site_photo_imports (tenant_id, url, kind, file_id, ext, next_try_at)
  values (c_outra, 'https://loja-exemplo.com.br/unica.jpg', 'lp-media', gen_random_uuid(), 'jpg', timestamptz '2000-01-02');
  select count(*) into v_n from public.site_photo_claim(8) c where c.tenant_id = c_outra;
  if v_n <> 1 then raise exception 'FALHOU: a fila de uma loja segurou a da outra'; end if;

  delete from public.organizations where id = c_loja;
  if exists (select 1 from public.site_photo_imports where tenant_id = c_loja) then
    raise exception 'FALHOU: sem cascata';
  end if;
end $$;

select 'trazer-fotos ok' as r;

rollback;
