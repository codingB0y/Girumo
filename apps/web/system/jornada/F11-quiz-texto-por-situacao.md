# F11 — quiz: o texto certo para cada situação

Continua o F4. Modelo `quiz` (`src/lib/modelos/quiz/`), sem migração. Tudo opcional: quiz sem os campos novos rende o mesmo
HTML (teste `quiz sem os campos novos rende o mesmo HTML, byte a byte`).

## Contrato

| campo | tipo | o que faz |
|---|---|---|
| `perguntas[].opcoes[].outra` | texto ≤140 | a mesma resposta dita de outro jeito: entra em `{o1}`, `{o2}`… Vazio: o de `{fN}` |
| `perguntas[].opcoes[].meio_pulo` | texto ≤320, promessa | o texto da tela do meio de quem **não** vai ver a próxima pergunta |
| `res_porque[].senao` | liga | o motivo só aparece se o de cima não apareceu |
| `res_porque[].quando` = `nao_da_teto` | escolha | não dá conta do ritmo **e** o orçamento marcado não deixa subir |
| `loja_antes` | `chave` de uma resposta | quem a deu vê a loja antes da prova; para os outros a ordem não muda |

- **`meio_pulo`** aceita `{produto}`, `{pecas}`, `{unidade}` e `{total}`: são do produto que as respostas dadas até ali indicam,
  o mesmo do resultado. Ele entra no lugar do `meio_texto` e da escada. Sozinho não cria a tela do meio, e depois da última
  pergunta não vale.
- **Fila de motivos.** Ligar `senao` em vários seguidos faz aparecer só o primeiro que valer. Sem motivo em cima (é o primeiro
  da lista, ou o de cima aponta para resposta apagada), ele é o começo da fila.
- **`nao_da_teto`** só vale com orçamento marcado e sem produto à venda entre o que está à mostra e o teto. Numa fila, vem antes
  de `nao_da`, que vale nos dois casos.
- **Escada.** Mostra os três primeiros produtos e some para quem deu a resposta de um produto que entra no lugar de um deles.
  Antes ela trocava só o degrau, e misturava produtos de tamanhos diferentes na mesma comparação.
- **Convite.** O link que o visitante manda para outra pessoa leva `?utm_source=indicacao`. A visita entra no canal "Indicação",
  o mesmo nome da resposta "Como conheceu a loja?".
- A descrição de uma foto passa a aceitar 500 letras (`ALT_MAX`, era 200): a de um print de conversa transcreve a mensagem, e a de um
  infográfico, os números dele.

## Passagem

- Quem gera o conteúdo por fora: `meio_pulo` é promessa, e a chave a confirmar é `perguntas.opcoes.meio_pulo`.
- No script, a pergunta "esta resposta foi dada?" é uma só (`deu("q:j")`), usada por `data-so`, `data-trocas` e `data-antes`.
