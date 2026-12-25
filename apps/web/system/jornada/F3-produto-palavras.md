# F3 — Produto: a palavra de cada um e a busca por produto

## Contrato

Tudo opcional, modelo `produto`, `versao` sem mudança. Exemplos inventados.

Em `extras[]` (um item por produto ou variação):

| Campo | Formato | Em branco |
|---|---|---|
| `nome_um` | texto ≤ 40. `"conjunto"` | "peça" |
| `nome_varias` | texto ≤ 40. `"conjuntos"` | "peças" (com `nome_um` escrito, `nome_um` + "s") |
| `feminino` | liga. `false` | com um nome escrito, masculino; sem nome nenhum, feminino |
| `unidade_curta` | texto ≤ 20. `"cada"` | o `unidade` de sempre |

Marcas novas nos textos da página: `{um}`, `{varias}`, `{ordinal}` (23º ou 23ª), `{no}` (no/na), `{do}` (do/da),
`{os_outros}` (os outros/as outras) e `{cada}`. `conta_sobra` e `conta_paga` passaram a aceitar marcas.

Busca (`seo` da página de produto): `titulo` ou `descricao` com pelo menos uma marca vira o modelo de cada produto, com
as marcas do SKU marcado e `{resumo}`. Ex.: `"{produto}: {kit}, {preco_peca} {unidade} · {loja}"`. Cortes de 120 e 300.

## Passagem

- O nome no singular, no plural e o gênero vêm juntos: variação sem nenhum nome pega os três de outra do produto.
- O número do meio da conta é `{ordinal} <em>nome_um</em>`. Sem `nome_um`, a palavra é `conta_peca`: vazia ou "peça",
  no feminino; trocada pela loja ("kit"), continua no masculino, como antes.
- `{ordinal}`, `{no}`, `{do}` e `{os_outros}` sem nome no produto são sempre femininos, mesmo com `conta_peca` trocada.
- Na etiqueta, "50 conjuntos" só com `pecas` e `nome_varias`; a tabela mostra o texto do kit.
- Marca sem valor (ou que não existe) na busca faz só aquele texto voltar à regra de sempre. Texto sem marca não é usado.
- A busca por produto é `produto/busca.ts`, usada pela rota pública e pelo cartão "Página inteira" do editor, que mostra
  o primeiro produto (sem catálogo, o de exemplo).
- Rascunhos salvos mantêm os textos deles. Muda só o ordinal de quem não escreveu nome: "14º peça" vira "14ª peça".
