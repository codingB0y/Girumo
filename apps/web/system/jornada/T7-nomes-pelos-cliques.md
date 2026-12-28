# T7: a campanha do Google aprende o nome que a loja põe no link — 28/12/2026

A loja escreve o `utm_campaign` à mão, e ele quase nunca é o nome da campanha no Google. No corte por campanha e na aba Anúncios
a mesma campanha saía em duas linhas: uma com o gasto e sem venda, outra com a venda e sem gasto. O Google diz de qual campanha
veio cada clique, e a visita com o mesmo `gclid` diz o texto do link.

## Contrato

- `journey_click_names(p_tenant)` → quantas campanhas mudaram. Só service_role. No app, `aprenderNomes(tenantId)` em
  `lib/stores/jornada-gasto.ts`; a tarefa `google_palavras` chama no fim de cada rodada, quatro vezes por dia.
- O nome entra em `ad_entities.picks`, que `journey_ad_match`, `journey_rel_match` e `journey_spend` já leem. `click_names`
  repete os que vieram dos cliques; o que está em `picks` e não está em `click_names` a loja apontou à mão.
- `journey_spend_pick` (apontar à mão) ganha sempre: o nome sai de `click_names`, os cliques não o levam mais para outra
  campanha, e numa lista cheia ele entra no lugar de um dos cliques. Desfeito, volta a ser dos cliques.

Um texto é da campanha quando:

| Regra | Por quê |
|---|---|
| 90% ou mais dos cliques dele são dela, no mês até o último clique | Link trocado por engano não desfaz; nome reaproveitado passa para a campanha nova |
| 90% ou mais das visitas com ele, desse mês em diante, são do Google ou do YouTube | O texto que também está na Meta levaria a venda dela para cá |
| Cada `gclid` conta uma vez, com o texto da visita mais velha | Link copiado ou alterado não decide |

- Texto sem clique há 90 dias fica onde estava: a campanha parou, e o relatório dos meses dela não.
- São até 30 nomes por campanha, os de mais cliques: texto que muda a cada clique não enche a lista.
- **Gasto repartido entre as visitas** (cortes por origem, página, funil e palavra, e tudo o que é de um funil só): não sai
  quando o período começa antes do dia da primeira visita medida da loja. O gasto de antes cairia todo nas poucas visitas de
  depois. `gasto` vem `null` nas linhas e 0 em `doFunil`. O gasto da loja toda, e o de cada campanha nela, não muda.

## Passagem

- `infra/tests/jornada-nomes-dos-cliques-check.sql` confere as regras. A baseline muda por `ad_entities` e pela função nova.
- Só o Google: a Meta não dá a lista de cliques. O nome dela segue achado pelo número do anúncio ou do conjunto, ou pelo nome.
- `apontarNome` segue sem tela.
