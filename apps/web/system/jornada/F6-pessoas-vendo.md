# F6: quantas pessoas viram este produto

## Contrato

Campos de `site_pages.draft` do modelo `produto`, opcionais; `versao` não muda.

| Campo | Até | Quando aparece na linha de cima | Vazio ou ausente |
|---|---|---|---|
| `status_agora` | 80, `{n}` | 3 ou mais visitantes na última meia hora | a linha não muda |
| `status_hoje` | 80, `{n}` | senão, 10 ou mais desde a meia-noite de Brasília | a linha não muda |

```json
{ "status_agora": "{n} pessoas abriram este produto na última meia hora", "status_hoje": "{n} pessoas viram este produto hoje" }
```

`GET /api/p/site/vistos?pagina=<endereço da página>` → `{ "agora": 5, "hoje": 12 }`. Sempre 200; abaixo do piso, fora
do limite ou em qualquer falha o número é 0. Guardado 60 s por produto, no servidor e no navegador.

`journey_product_viewers(p_tenant, p_skus, p_agora)` → `{agora, hoje}`, só `service_role`.

## Passagem

- `journey_events.product` **não é sempre o SKU**: com mais de um tamanho a página não tem um só, e a etiqueta grava o
  nome do dado estruturado. Por isso `p_skus` leva os SKUs do produto **e** o nome comum (cortado em 80).
- Produtos diferentes da mesma loja com o mesmo nome somam juntos.
- Quem conta é a etiqueta: loja sem a Jornada ligada, ou visitante sem o evento, não entra.
- A prévia do editor não leva as frases e não faz o pedido.
