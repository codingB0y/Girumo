-- 22/12/2026: o modelo de pagina "promo-relampago" sai do catalogo.
--
-- Ultimo passo da retirada da Oferta Relampago (docs/decisions/2026-12-20-oferta-relampago-removida.md).
-- As duas paginas publicadas com esse modelo foram apagadas a pedido do Igor em 21/12, e o codigo
-- deixou de conhecer a chave neste mesmo PR. Sobrava a linha do seed de 20260702120000_flow_pages.sql.
--
-- So apaga se nenhuma pagina apontar para a linha (a FK de landing_pages.template_id nao tem cascata
-- e a pagina nao pode ficar sem modelo). Idempotente: rodar de novo nao faz nada.
-- So DML: a assinatura do schema (baseline do drift) nao muda.

delete from public.landing_page_templates t
where t.slug = 'promo-relampago'
  and not exists (select 1 from public.landing_pages p where p.template_id = t.id);
