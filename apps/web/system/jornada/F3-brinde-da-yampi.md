# F3.1 — Brinde da Yampi: leitura

## Contrato

- `store_product_sync.gift` (jsonb, null = sem brinde): `{ sku, nome, foto, minimo, ate, conta }`. Exemplo inventado:
  `{"sku":"9001","nome":"Meia Exemplo","foto":"https://cdn.loja-exemplo.com.br/meia.jpg","minimo":150,"ate":"2026-12-31","conta":"loja-exemplo"}`
- Sem brinde na página, mas com regra na Yampi, `gift` fica sem `sku` e diz por quê:
  `{"recusados":[{"motivo":"restricao","campos":["active:true","rule:products_amount","max_quantity:numero"]}],"conta":"loja-exemplo"}` (até 5).
  Os campos levam nome e forma, nunca valor; `motivo: "produto"` = o que ela dá está esgotado ou fora do catálogo.
- `gift_read_at`: última leitura que deu certo (vale 60 min). `gift_tried_at`: última tentativa (uma a cada 10 min).
- `ContextoDaPagina.brinde: { sku, nome, minimo, foto } | null`, só em modelo com `mostraBrinde` (Loja, Início, Produto).
  `minimo` em reais; null = qualquer pedido. A prévia recebe o mesmo por `RespostaDoEditor.brinde`.
- `GET /api/cron/produtos` responde também `brindes: { lidos, comBrinde, falhas, ignorados: { <motivo>: n } }`.

## O que a documentação da Yampi mostra

`rule`: `always`, `products_quantity`, `products_amount`, `promocode` (este conta como sem brinde). `resource_type`:
`product` ou `sku`. Campo fora da lista conhecida e preenchido conta como restrição (`ignorados.restricao`).
O texto formatado de um campo conhecido (`min_amount_formated`) não conta.

## Passagem

- A página não guarda cache do brinde: lê a cada visita, como os produtos.
- Produto do brinde que a leitura do catálogo não traz vira "sem brinde".
- O mínimo da Yampi é sobre o total já com desconto (Pix, cupom): a frase de "quanto falta" não sabe disso.
