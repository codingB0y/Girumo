# F6: produto esgotado que ainda vende

## Contrato

Campos de `site_pages.draft`, todos opcionais e de texto; `versao` não muda.

| Campo | Modelos | Até | Vazio ou ausente |
|---|---|---|---|
| `botao_esgotado` | Loja, Produto | 30 | só o aviso de esgotado |
| `botao_esgotado_curto` | Produto (barra e vídeo) | 14 | `botao_esgotado` |
| `mensagem_esgotado` | Loja, Produto | 200, `{produto}` `{codigo}` | link sem texto pronto |
| `status_esgotado` | Produto | 70 | a linha de cima some no esgotado |
| `nota_esgotado` | Produto | 200, marcas de `nota_compra` | sem nota |
| `carimbo_um` / `carimbo_ultimos` / `carimbo_restam` / `carimbo_prontos` | Loja, Produto | 24, `{n}` | sem carimbo na faixa (1 / 2 a 5 / 6 a 15 / 16+) |

```json
{ "botao_esgotado": "Perguntar quando volta", "botao_esgotado_curto": "Quando volta?",
  "mensagem_esgotado": "Olá! Quando o {produto} (código {codigo}) volta?", "status_esgotado": "Esgotado no momento",
  "nota_esgotado": "Fale com a loja para saber da próxima reposição.", "carimbo_um": "Última unidade",
  "carimbo_ultimos": "Últimas {n}", "carimbo_restam": "Restam {n}", "carimbo_prontos": "{n} em estoque" }
```

`status_esgotado` e `nota_esgotado` pedem confirmação ao publicar, como `status` e `nota_compra`.

## Passagem

- `ProdutoNaPagina.estoque` (número ou null) sai de `store_products.stock` e agora também chega ao editor, para a
  prévia mostrar o carimbo. No HTML público o número só aparece dentro de um carimbo escrito.
- No zero o carimbo é o texto de `esgotado`, e só com o botão em uso (nome escrito e WhatsApp cadastrado).
- No Produto, com o botão em uso, o tamanho esgotado passa a ser escolhível (riscado), também quando acabou tudo.
- A barra de compra só entra quando o botão do começo ficou **para cima**. Antes, um botão ainda abaixo da dobra já a
  abria (o carimbo deixou isso visível em 360×740).
