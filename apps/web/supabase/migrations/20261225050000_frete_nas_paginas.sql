-- Jornada M9b: frete antes de pagar. A consulta de frete da Yampi pede o número de um pedido que exista: a loja
-- informa um pedido de teste dela, já cancelado (nunca o de uma cliente). Vazio = a página diz que o frete aparece
-- no pagamento. A tabela segue só do service_role; coluna nova herda o privilégio da tabela.
alter table public.yampi_connections add column if not exists quote_order_id bigint;
alter table public.yampi_connections add column if not exists quote_checked_at timestamptz;

comment on column public.yampi_connections.quote_order_id is
  'Pedido de teste (cancelado) da própria loja, usado só para consultar o frete nas páginas.';
comment on column public.yampi_connections.quote_checked_at is
  'Quando a consulta de frete com esse pedido foi conferida pela última vez.';
