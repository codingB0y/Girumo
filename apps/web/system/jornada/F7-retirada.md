# Jornada F7: retirar na loja

## Contrato

`site_settings.brand.retirada`, opcional: `{ "nome": string, "prazo": string }`, `null` ou ausente. Os dois até 60;
`prazo` pode ser `""`. Sem `nome`, não há retirada (`Marca.retirada = null`). Sem migração; `versao` não sobe e
`site_pages.draft` não muda.

```json
{ "retirada": { "nome": "Retirar na loja", "prazo": "Pronto para retirar em 1 dia útil" } }
```

`POST /api/p/site/frete` → `{ opcoes: [{ nome, preco, prazo, retirada?: true }] }`. A retirada vem no fim, com `preco: 0` e
`prazo` `null` quando vazio, em toda sacola que dá para comprar num pagamento só, mesmo sem cotação (sem conexão ou pedido de
teste, pausada, recusada, teto, sem opção). Itens que não dão, ou dois pagamentos: lista vazia. Opção da Yampi com "retir" no
nome e preço 0 dá lugar à da loja; loja sem o campo fica com a da Yampi, também no fim e com `retirada: true` (desde a F31). Ela
não fica no cache da cotação.

`PUT /api/site/loja`: `form.retirada` opcional; ausente = fica o gravado. Erros em `retirada.nome` (prazo sem nome, ou mais de
60) e `retirada.prazo`.

## Passagem

- **Bloco da página:** três entregas mais baratas e a retirada. Só a retirada: "O frete aparece na tela de pagamento, antes de
  você pagar." em cima dela.
- **Gaveta com as contas:** a retirada é a primeira; marcada ao abrir, a primeira entrega; só ela, nenhuma, com a frase.
- O evento `frete` leva a entrega mais barata; só com a retirada, não sai.
- Resultado sem entrega (só a retirada) é consultado de novo no próximo toque ou conferência: pode ter sido cotação que falhou.
- `sacola/script.gerado.ts`: 6.012 de 6.144 bytes em gzip.
