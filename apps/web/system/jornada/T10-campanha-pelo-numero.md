# T10: a aba Anúncios acha a campanha pelo número que vem no link — 28/12/2026

A aba perguntava a campanha só pelo texto do `utm_campaign`, que a loja escreve à mão e raramente é o nome que está na Meta. Com
a conta conectada, a campanha do link ficava "sem gasto", e a mesma campanha saía embaixo com o gasto e nenhum cadastro. O funil
já acha pelo número do conjunto ([campanha-pelo-conjunto](campanha-pelo-conjunto.md)). Agora a aba também.

## Contrato

O banco e as rotas não mudam. `relatorioComGastoDaJornada` pergunta a `journey_rel_match` um par por anúncio do relatório: os
números do link (`numerosDoLink`: `utm_content` e `utm_term`, de 10 a 25 dígitos) e o texto. Quem junta é `comGastoDaJornada`
(`lib/resultados/gasto-da-jornada.ts`, puro):

| Caso | A linha da campanha |
|---|---|
| Os cadastros vieram de uma ou mais campanhas da conta | Soma o gasto delas |
| A mesma campanha da conta está em dois textos | O gasto inteiro fica no texto que trouxe mais cadastros **dela**. O outro sai com 0, se não tiver outra campanha |
| A conta não conhece nem metade dos cadastros do texto | `null`: não se sabe o gasto. O que a conta conhece sai em linha própria |
| A conta tem campanha com o mesmo nome do texto | Leva o gasto dela e os cadastros que o banco não ligou, como no gasto lançado à mão |
| Gasto sem nenhum cadastro | Linha própria, como antes |

As conversas seguem o gasto. O total não muda: é a soma de tudo, a do funil.

## Passagem

- Vale para trás: o número já estava guardado no cadastro. A linha se acerta assim que a loja conecta a conta.
- Cadastro sem campanha no link continua em "(sem UTM)", mesmo com número.
- O gasto segue só na linha da campanha. Conjunto e anúncio saem com `null`.
