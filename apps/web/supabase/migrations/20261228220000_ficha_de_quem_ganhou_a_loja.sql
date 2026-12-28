-- A loja criada pelo admin nascia sem a linha de quem é dono em public.users: o upsert usava uma chave única que não existe, e o
-- erro não era lido. A rota passou a gravar certo; aqui entra a linha que falta para cada adesão aceita.
--
-- Só insert, e pode rodar de novo: quem já tem linha fica como está.
insert into public.users (tenant_id, auth_user_id, name, email)
select
  m.tenant_id,
  m.user_id,
  coalesce(nullif(btrim(u.raw_user_meta_data ->> 'name'), ''), split_part(u.email, '@', 1)),
  lower(u.email)
from public.memberships m
join auth.users u on u.id = m.user_id
where m.accepted_at is not null
  and coalesce(u.email, '') <> ''
  and not exists (
    select 1 from public.users f where f.tenant_id = m.tenant_id and f.auth_user_id = m.user_id
  )
on conflict do nothing;
