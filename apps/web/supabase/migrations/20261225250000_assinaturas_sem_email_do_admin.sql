-- O e-mail de quem administra a Girumo sai das linhas antigas de `subscriptions`, que a loja lê (policy
-- subscriptions_select_owner_admin). A concessão manual de plano parou de gravá-lo no #761; aqui o rastro antigo passa a
-- dizer quem fez pelo id do Auth, como o novo.
--
-- Reescreve dado (autorizado em 24/12/2026): só `granted_by` e `revoked_by` dentro de `metadata.manual_grant`. Motivo, datas,
-- plano e status ficam. Eram 2 linhas em prod. E-mail sem conta no Auth: a chave sai, e isso não tem volta.
-- Idempotente: a segunda vez não acha e-mail. Só DML: a assinatura do schema (baseline do drift) não muda.

update public.subscriptions s
   set metadata = jsonb_set(s.metadata, '{manual_grant}',
         (s.metadata->'manual_grant') - 'granted_by' - 'revoked_by' || jsonb_strip_nulls(jsonb_build_object(
           'granted_by', case when g.deu like '%@%'
                              then (select u.id::text from auth.users u where lower(u.email) = lower(g.deu) limit 1)
                              else g.deu end,
           'revoked_by', case when g.tirou like '%@%'
                              then (select u.id::text from auth.users u where lower(u.email) = lower(g.tirou) limit 1)
                              else g.tirou end)))
  from (select id, metadata->'manual_grant'->>'granted_by' as deu, metadata->'manual_grant'->>'revoked_by' as tirou
          from public.subscriptions) g
 where g.id = s.id and (g.deu like '%@%' or g.tirou like '%@%');
