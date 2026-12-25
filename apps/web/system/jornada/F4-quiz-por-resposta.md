# F4 — quiz que muda com a resposta

Modelo `quiz` (`src/lib/modelos/quiz/`). Sem migração e tudo opcional: quiz sem os campos novos rende o mesmo HTML
(teste `quiz sem os campos novos rende o mesmo HTML`; o texto do `<script>` mudou).

## O contrato

**Apontar para uma resposta.** `so_para` guarda a `chave` da resposta (`perguntas[].opcoes[].chave`, ≤16). Quem gera o
conteúdo escreve a mesma string nos dois lados.

**Produto que entra no lugar de outro** (`indicados[]`, com `no_lugar` **e** `so_para`; um só não vale nada):

- não concorre na posição dele (os `pontos_N` dela não contam e ele não é degrau do orçamento);
- para quem deu a resposta, **é** a posição N: mesmos pontos, teto e degrau; cartão, preço, peças, botão (SKU) e
  mensagem são dele;
- dois para a mesma posição: vale o primeiro cuja resposta foi dada;
- sem estoque, escondido ou com a resposta não dada ou apagada: fica o produto normal. O `data-precos` (o "até") lê
  sempre o preço do normal;
- se **nenhum** produto normal está à venda, sai a tela "sem produto disponível", mesmo com troca em estoque.

**Limite.** `indicados` tem no máximo 6 itens, contando os de troca.

**Motivos** (`res_porque[]`, até 16). Somem quando: a resposta de `so_para` não foi dada (ou foi apagada); `quando` não
vale; citam pergunta pulada; citam o orçamento e o produto à mostra passa do teto; usam `{base_diferenca}` sem valor.

| `quando` | vale quando |
|---|---|
| `da_conta` / `nao_da` | o produto à mostra tem pelo menos / menos que o maior `minimo` das respostas dadas |
| `nao_da_teto` | `nao_da`, e o orçamento marcado não deixa subir (F11) |
| `economiza` / `nao_economiza` | a peça sai mais barata que na 1ª posição / não sai (igual não economiza) |

Sem `minimo` em nenhuma resposta, ou produto sem `pecas`: as linhas com essas condições não aparecem.
`{base}` e `{base_diferenca}` só valem em `res_porque[].texto`, `indicados[].porque` e `fecho_frases[].texto`.
A 1ª posição é a primeira à venda, já com a troca.

**Motivo do produto** (`indicados[].porque`): toma o lugar do primeiro motivo **visível**; sem nenhum, aparece sozinho.

**Frase de fecho** (`fecho_frases[]`): vale a primeira cuja resposta foi dada; nenhuma, `fecho_sucesso`.

## Campos para quem gera o conteúdo

| campo | tipo | observação |
|---|---|---|
| `perguntas[].opcoes[].chave` | texto ≤16 | nome estável da resposta |
| `perguntas[].opcoes[].minimo` | 0 a 6 dígitos | "o produto dá conta a partir de quantas peças"; vazio não conta |
| `indicados[].no_lugar` | `"1"` a `"6"` | posição que ele toma |
| `indicados[].so_para` | chave | vai junto com `no_lugar` |
| `indicados[].grade_rotulo` / `grade_valor` | ≤30 / ≤80 | no lugar de `res_grade_*` no cartão dele |
| `indicados[].porque` | ≤200 | pede confirmação ao publicar (`indicados.porque`) |
| `res_porque[].texto` | ≤200 | promessa; aceita `{r3}`, `{f3}`, `{pecas}`, `{base}`… |
| `res_porque[].so_para` | chave | vazio: para todos |
| `res_porque[].quando` | `da_conta`, `nao_da`, `nao_da_teto`, `economiza`, `nao_economiza` | vazio: sempre |
| `res_porque[].senao` | liga | só se o motivo de cima não aparecer (F11) |
| `fecho_frases[].so_para` | chave | obrigatório; até 8 frases |
| `fecho_frases[].texto` | ≤140 | obrigatório; promessa (`fecho_frases.texto`) |

## Limites

- A linha some acima do teto quando **cita** o orçamento (`{rN}`/`{fN}`); linha só ligada por `so_para` fica.
- A escada da tela do meio some para quem deu a resposta de uma troca nos três primeiros (F11).
- `{pecas}` e `{unidade}` num produto sem peças deixam o lugar vazio: preencha `pecas` nos itens que usam essas marcas.
- A sugestão de pedido maior ou menor compara o preço: de cima custa mais que o produto à mostra, de baixo custa menos.
