-- O brinde ligado na Yampi (GET /pricing/freebies), lido pelo cron dos produtos. Só o que a página usa.
-- gift null = sem brinde; gift_read_at = última leitura que deu certo (mais de 60 min, a página não mostra);
-- gift_tried_at = última tentativa (uma a cada 10 min por loja, também quando falha).
-- A tabela já é só do service_role. Só acrescenta. Idempotente.

alter table public.store_product_sync
  add column if not exists gift jsonb,
  add column if not exists gift_read_at timestamptz,
  add column if not exists gift_tried_at timestamptz;
