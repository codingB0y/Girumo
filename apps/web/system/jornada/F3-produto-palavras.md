# F3 — Produto: a palavra de cada um e a busca por produto

## Contrato

Tudo opcional, modelo `produto`, `versao` sem mudança. Exemplos inventados.

Em `extras[]` (um item por produto ou variação):

| Campo | Formato | Em branco |
|---|---|---|
| `nome_um` | texto ≤ 40. `"conjunto"` | "peça", no feminino |
| `nome_varias` | texto ≤ 40. `"conjuntos"` | `nome_um` + "s" |
| `feminino` | liga. `false` | masculino (só vale com `nome_um`) |
| `unidade_curta` | texto ≤ 20. `"cada"` | o `unidade` de sempre |

Marcas novas nos textos da página: `{um}`, `{varias}`, `{ordinal}` (23º ou 23ª), `{no}` (no/na), `{do}` (do/da),
`{os_outros}` (os outros/as outras) e `{cada}`. `conta_sobra` e `conta_paga` passaram a aceitar marcas.

Busca (`seo` da página de produto): `titulo` ou `descricao` com pelo menos uma marca do produto vira o modelo de cada um, com
as marcas do SKU marcado e `{resumo}`. Ex.: `"{produto}: {kit}, {preco_peca} {unidade} · {loja}"`. Cortes de 120 e 300.

## Passagem

- O nome no singular, no plural e o gênero vêm juntos: variação sem `nome_um` pega os três de outra do produto.
- Só `nome_varias`, sem `nome_um`, não muda palavra nem gênero; vale apenas na etiqueta (com mais de uma peça).
- `unidade_curta` de outra variação só vale para quem mostra o mesmo `unidade` embaixo do preço.
- O número do meio da conta é `{ordinal} <em>nome_um</em>`. Sem `nome_um`, a palavra é `conta_peca`: vazia ou "peça",
  no feminino; trocada pela loja ("kit"), continua no masculino, como antes.
- `{ordinal}`, `{no}`, `{do}` e `{os_outros}` sem `nome_um` são sempre femininos, mesmo com `conta_peca` trocada.
- Na etiqueta, "50 conjuntos" só com `pecas` e `nome_varias`; a tabela mostra o texto do kit.
- Na busca, cada texto volta sozinho à regra de sempre quando: não tem marca do produto (só `{loja}` e `{cnpj}` não
  contam), tem marca sem valor ou digitada errada (`{preço}`, `{Kit}`), tem chave sobrando, ou o corte não deixaria nada.
- O corte é no fim de uma palavra e nunca no meio do valor de uma marca; só o `{resumo}`, texto corrido, é cortado por dentro.
- A miniatura do cartão no editor é a primeira foto do produto, como na página pública.
- A busca por produto é `produto/busca.ts`, usada pela rota pública e pelo cartão "Página inteira" do editor, que mostra
  o primeiro produto (sem catálogo, o de exemplo).
- Rascunhos salvos mantêm os textos deles. Muda só o ordinal de quem não escreveu nome: "14º peça" vira "14ª peça".
