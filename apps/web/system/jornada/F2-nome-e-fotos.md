# F2: nome e fotos próprios do produto

## Contrato

`store_products.showcase` ganha, sem migração:
- `nome`: texto de até 60 letras, ou `null`. Vale onde a página escreve o nome. Não muda o `slug`, o `name` do `Product`
  no dado estruturado, nem o que a etiqueta manda (SKU).
- `fotos`: até 8 ids da biblioteca (`lp-media` da loja), sem repetir. Havendo, entram no lugar das da Yampi.

```json
{ "nome": "Conjunto Lua", "fotos": ["<id-da-midia-1>", "<id-da-midia-2>"] }
```

`PATCH /api/site/produtos/<sku>` sem `nome` ou `fotos` mantém o que está salvo. Id novo que não é da loja → 400.

## Passagem

- Muda o que o `M8.md` diz: o nome do produto continua vindo da parte comum dos títulos, mas a loja pode dar outro.
- Onde a página escreve o nome de um SKU só, use `nomeDoSku(p)` (`catalogo/produtos.ts`): com nome próprio e mais de uma
  variação ele vem com ela ao lado (`Conjunto Lua · P`). `Cartao.nomeDaYampi` é o começo comum dos títulos (tamanhos).
- As leituras do servidor já entregam `fotos` trocadas; só a tela Produtos recebe as da Yampi (e a prévia do editor
  troca em `lerRespostaDosProdutos`).
- A ordem (sem `ordem` gravada) continua pelo nome da Yampi, na página e no painel.
- Voltar o código para antes deste PR faz o leitor antigo (estrito) ignorar a vitrine inteira de quem já salvou `nome`
  ou `fotos`, inclusive o `visivel: false`.
