# T6: o retorno dos anúncios só conta a rede que tem o gasto lido — 28/12/2026

O retorno dividia a venda de todo anúncio pelo gasto que a Girumo conhece. Com a conta de uma rede só, a venda das outras
entrava na conta sem o gasto delas, e o número saía muito maior do que o de verdade.

## Contrato

`journey_report` (mesma assinatura) e `GET /api/jornada/relatorio` ganham `anuncios`: `google`, `meta` e `outra`, da loja toda
em qualquer funil. Cada uma traz:

| Campo | O que é |
|---|---|
| `conta` | `null`: nenhuma conta conectada. `false`: falta gasto dela no período (fora da soma, nunca lida ou parada). `true`: em dia |
| `gasto` | Só o lido da conta, com o imposto. O lançado à mão fica no `gasto` de cima: não se sabe de que rede ele é |
| `vendido`, `pedidos` | Pelo `credito` e pelas `compras` do pedido. `vendido` é só o pago; `pedidos` conta abertos e pagos |
| `visitas` | As medidas que vieram de anúncio |

- A rede sai do canal. `google`: Google e YouTube. `meta`: Meta, Instagram, Facebook, Threads e anúncio no WhatsApp. `outra`: o
  resto (TikTok, fonte escrita pela loja), que não tem conta para conectar.
- Conta em dia: lida depois do fim do período ou, se ele vai até hoje, nos últimos 2 dias (o prazo da tela Rastreamento). Com
  mais de uma conta na rede, basta uma: a que a loja trocou continua na tabela.
- Sem `ads:manage`, `anuncios` é `null`. Também enquanto o banco não tem a função nova.

## Passagem

- `infra/tests/jornada-retorno-check.sql` confere os números. A baseline não muda: a assinatura do banco não olha corpo de função.
- Canal novo de anúncio em `lib/origem/classificar.ts` cai em `outra` até entrar na lista de `journey_report`. O teste de
  `relatorio.test.ts` compara as duas listas.
