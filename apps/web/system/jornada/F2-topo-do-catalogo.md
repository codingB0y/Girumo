# F2: carrinho no topo do Catálogo e contas nos números da loja

## Contrato

Sem campo novo e sem migração.

- **Atalho do carrinho:** com a Loja no ar e algo à venda no Catálogo, o topo ganha um link para `<loja>#carrinho` com o
  número de peças guardadas no navegador (mesma chave da sacola). Sem JavaScript é só o link.
- **`#carrinho`:** toda página com a gaveta abre a sacola quando chega com ele.
- **`fatos[].valor` do Catálogo** aceita `{itens}` (cartões da página geral) e `{menor}` (menor preço por peça entre os à
  venda; sem peças em nenhum, o menor preço). Marca sem valor some com o fato inteiro.

```json
{ "fatos": [{ "rotulo": "Opções", "valor": "{itens} opções" }, { "rotulo": "A peça, a partir de", "valor": "{menor}" }] }
```

## Passagem

- `sacola/contador.ts` é gerado por `npm run chat:build` em `contador.gerado.ts` (teto de 1 KB em gzip).
- O Catálogo passou a ler a Loja publicada (`prateleirasDaLoja`) só para saber o caminho dela.
- Limite: a Loja só desenha a gaveta quando tem produto com link de pagamento. Loja que vende só pelo WhatsApp mostra o
  atalho, e o toque abre a Loja sem sacola.
