-- Um sininho de problema de entrega por pedido, garantido pelo banco.
--
-- `avisarLojaDoProblema` (apps/web/src/lib/rastreio/registrar.ts) busca e depois insere. O webhook da Yampi
-- e a passada do Melhor Envio no cron chegam nela perto um do outro, as duas buscas voltam vazias e saem dois
-- sininhos (e dois e-mails). O índice fecha a corrida; quem perde recebe 23505 e não avisa de novo.
--
-- `type` fica no predicado e não nas colunas: é constante dentro do índice. `href` NULL escaparia (NULL é
-- distinto no índice único), mas o código sempre grava href.
-- Em 05/12/2026 eram 0 linhas `rastreio_problema` em dev e em prod; o delete cobre as que a corrida criar até
-- o merge (fica a mais antiga), senão o `create unique index` falha no migrate-prod.
-- O gate de drift não hasheia índice: conferir nos dois bancos com pg_indexes depois de aplicar.
-- Reversão: drop index if exists public.notifications_rastreio_problema_unico;

delete from public.notifications n
using public.notifications mais_antiga
where n.type = 'rastreio_problema'
  and mais_antiga.type = 'rastreio_problema'
  and mais_antiga.tenant_id = n.tenant_id
  and mais_antiga.href = n.href
  and (mais_antiga.created_at, mais_antiga.id) < (n.created_at, n.id);

create unique index if not exists notifications_rastreio_problema_unico
  on public.notifications (tenant_id, href)
  where type = 'rastreio_problema';
