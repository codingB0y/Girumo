-- O e-mail de quem administra a Girumo sai das linhas antigas de `logs`, que dono e admin da loja leem (policy
-- logs_select_admin). As rotas pararam de gravá-lo no #758; quem fez continua em `actor_user_id` e, na impersonation
-- antiga, em `metadata.admin_user_id`.
--
-- Reescreve dado (autorizado em 24/12/2026): só a chave `admin_email` e o mesmo e-mail no texto. A linha, a data, o evento
-- e o autor ficam. Eram 4 linhas em prod. Não tem volta: o e-mail tirado não fica guardado.
-- Idempotente: a segunda vez não acha a chave. Só DML: a assinatura do schema (baseline do drift) não muda.

update public.logs
   set message = case when metadata->>'admin_email' <> ''
                      then replace(message, (metadata->>'admin_email') || ' ', '')
                      else message end,
       metadata = metadata - 'admin_email'
 where metadata ? 'admin_email';
