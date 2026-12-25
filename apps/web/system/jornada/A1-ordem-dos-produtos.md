# Jornada A1: a ordem dos produtos é gravada sozinha

## Contrato

- `PATCH /api/site/produtos/ordem`, corpo `{ ordens: [{ sku, ordem }] }` (estrito; 1 a 500 itens, SKU sem repetir,
  `ordem` de 0 a 9999). Loja da sessão, permissão `campaign:edit`. Responde `200 { salvos: string[] }`; SKU que não
  volta não é da loja. Só a chave `showcase.ordem` muda.
- `PATCH /api/site/produtos/<sku>` sem a chave `ordem`: a do banco fica, e `{ vitrine }` traz o que ficou. Com a chave
  (aba aberta antes da troca de versão): grava a vitrine inteira, como antes.
- Banco: `journey_product_order(p_tenant, p_ordens)` e `journey_product_showcase(p_tenant, p_sku, p_vitrine)`,
  `security definer`, só `service_role` (`20261225240000_jornada_ordem_dos_produtos.sql`).

## Passagem

- Resolve o segundo "Limite conhecido" do M8 (o salvar da ordem passava por cima de um texto, e o contrário).
- A tela manda a ordem em partes de 500 (`ORDENS_POR_PEDIDO`); o andamento anda por parte, e a parte que falha conta
  todos os itens dela. A conta de 10 em 10 (`moverProduto`) não mudou.
- O salvar de textos não grava mais uma ordem pendente: ela continua no "Tentar de novo".
- Continua valendo "o último ganha" entre duas abas no mesmo campo: texto contra texto (inclusive o `visivel` não
  tocado, que vai com o valor que a aba leu) e ordem contra ordem.
- Provas: `lib/produtos/gravacao.test.ts` (duas abas), `app/api/site/produtos/route.test.ts` e
  `infra/tests/jornada-ordem-dos-produtos-check.sql`.
