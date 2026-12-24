-- Quebrado de proposito: prova que script novo entra sozinho e que o passo reprova. Sai no commit seguinte.
begin;
do $$
begin
  raise exception 'FALHOU: quebrado de propósito, para mostrar o vermelho';
end $$;
rollback;
