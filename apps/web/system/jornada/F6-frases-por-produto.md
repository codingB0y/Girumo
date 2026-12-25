# F6: frases que mudam por produto e por mês

## Contrato

Todos os campos são opcionais; a versão dos modelos não muda. Página que não os preenche sai igual, byte a byte.

| Modelo | Campo do conteúdo | Formato | Vazio ou ausente |
|---|---|---|---|
| Loja | `extras[].selo` | texto, até 40 | o selo do produto (tela Produtos) |
| Produto | `extras[].nota_fotos` | texto, até 200, confirmado pela loja | `galeria_nota`, e só quando o produto tem foto |
| Loja, Início | `{mes}` em qualquer texto com contas (`nota_preco`…) | vira `dezembro de 2026` | |
| Catálogo | `{mes}` em `nota` | idem | |

```json
{ "extras": [{ "produto": ["101"], "selo": "Mais vendido", "destaque": true }] }
```

```json
{ "extras": [{ "produto": ["101"], "nota_fotos": "As fotos deste kit a vendedora te manda: peça no [WhatsApp]." }] }
```

- `selo`: o mesmo campo que o Catálogo e o Início já tinham (#817). Assim a etiqueta da página do produto pode ser uma, e a
  do cartão de cada página, outra.
- `nota_fotos`: aceita as marcas do produto (`{kit}`, `{idades}`…) e `[trecho]` como link do WhatsApp. Uma variação empresta
  para as outras, como os outros textos da linha.
- `{mes}`: o mês de Brasília na hora da visita. O preço da página também é o da hora da visita, então a frase não envelhece.
- Oferta: o campo do frete diz "Seu CEP" por dentro, como o do Produto. É a única mudança para quem não preenche nada.
