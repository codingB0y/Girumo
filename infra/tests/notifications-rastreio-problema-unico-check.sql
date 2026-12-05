-- Conferência da migração 20261205120000_notifications_rastreio_problema_unico.sql, nos DOIS bancos.
-- Só lê: não grava nada.
--   cd apps\web
--   supabase link --project-ref <ref> --yes   # dev wfjuwogxaupyadwhvoxy / prod nidoatbxaylrkcgbszns
--   supabase db query --linked -f ..\..\infra\tests\notifications-rastreio-problema-unico-check.sql
--
-- Esperado: termina sem erro (exit 0). Rodado ANTES de aplicar a migração, levanta
-- 'FALHOU índice' (é a prova de que a conferência pega a falta dela).
--
-- Existe porque o gate de drift não vê índice. Sem ele, `avisarLojaDoProblema` volta a poder gravar
-- dois sininhos quando o webhook da Yampi e a passada do Melhor Envio pegam o mesmo problema juntos.

do $$
begin
  if not exists (
    select 1
    from pg_index x
    where x.indexrelid = to_regclass('public.notifications_rastreio_problema_unico')
      and x.indrelid = 'public.notifications'::regclass
      and x.indisunique
      and x.indisvalid
      and pg_get_indexdef(x.indexrelid) like '%(tenant_id, href) WHERE (type = ''rastreio_problema''::text)'
  ) then
    raise exception 'FALHOU índice: public.notifications_rastreio_problema_unico unique (tenant_id, href) where type = rastreio_problema ausente ou inválido (migração não aplicada aqui)';
  end if;

  if exists (
    select 1 from public.notifications
    where type = 'rastreio_problema'
    group by tenant_id, href
    having count(*) > 1
  ) then
    raise exception 'FALHOU duplicados: há sininho rastreio_problema repetido por (tenant_id, href)';
  end if;
end $$;
