# F2: a foto e o selo do cartão em cada página

## Contrato

Campos novos, todos opcionais, sem migração e sem subir a `versao`, na linha do produto de `site_pages.draft`:

```json
{ "extras": [{ "produto": ["101"], "foto": { "midia": "<id-da-midia>", "alt": "Conjunto" }, "selo": "Mais pedido" }] }
{ "indicados": [{ "produto": ["101"], "foto": { "midia": "<id-da-midia>", "alt": "Conjunto" } }] }
```

| Modelo | Lista | `foto` (proporção) | `selo` (até 40) |
|---|---|---|---|
| `loja` | `extras` | 4:5 | não |
| `catalogo` | `extras` | 20:21 | sim |
| `inicio` | `extras` | 4:5 | sim |
| `quiz` | `indicados` | 9:16 | não |

- `foto` troca só a foto do cartão (e a da esteira, no Catálogo e no Início). Ficha, página do produto, vídeo e pôster não
  mudam. O `alt` no cartão fica vazio.
- `selo` entra no cartão daquela página no lugar do selo do produto.
- Na `linha` de outra variação vale o empréstimo de sempre. Na Loja e no Início, só entre os tamanhos que a página
  mostra.
- `catalogo.extras[].pecas` deixou de ser obrigatório: a linha pode existir só pela foto, pelo selo ou pela quantidade.

## Passagem

- `fotoDoCartao` e `textoDaLinha` (`partes.ts`) são o ponto único.
- O selo do produto (`showcase.selo`) passou de 30 para 40 letras. O leitor da vitrine é estrito: voltar o código depois de
  alguém gravar um selo de 31 a 40 letras faz o leitor antigo ignorar a vitrine inteira daquele produto.
