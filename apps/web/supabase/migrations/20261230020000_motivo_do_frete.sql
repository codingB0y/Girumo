-- Jornada F32: por que o frete não saiu. Quando a Yampi recusa a consulta (ou responde de um jeito que não se lê), o
-- motivo só existia numa linha de log. Fica aqui o da última consulta, já sem CEP, pedido, e-mail nem link; a consulta
-- que dá certo apaga. A tabela segue só do service_role; coluna nova herda o privilégio da tabela.
alter table public.yampi_connections add column if not exists quote_error text;
alter table public.yampi_connections add column if not exists quote_error_at timestamptz;

comment on column public.yampi_connections.quote_error is
  'Por que a última consulta de frete não saiu, na frase da Yampi e sem dado de quem perguntou. Vazio = a última saiu.';
comment on column public.yampi_connections.quote_error_at is
  'Quando a última consulta de frete deixou de sair.';
