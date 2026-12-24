# Jornada G1b: a palavra comprada de cada clique

## Contrato

`GET /api/cron/anuncios` ganhou a tarefa `google_palavras` (fonte própria em `journey_sources`), depois de `google_ads`.
Mesma resposta, com `feitas.google_palavras`. Sem rota, migração nem função de banco nova. Prazos: 140 s do gasto, 100 s
das palavras.

Por loja com a Jornada ligada e a conta escolhida, nesta ordem:
1. preenche com o que já sabe a visita que chegou depois (só banco, cliques dos últimos 3 dias);
2. `click_view`, um dia por consulta: ontem, hoje e o que faltar;
3. `keyword_view` e `search_term_view`, nas mesmas fatias do gasto (custo sem imposto);
4. histórico de `click_view`, para trás, até 90 dias.

O dia só é marcado como lido depois de gravado. Um erro do Google num passo não segura os outros (login perdido e cota
param tudo). A palavra que veio no link nunca é apagada. Venda atribuída a uma visita que ganhou palavra volta para a
fila do crédito (`credited_at` nulo); o valor não muda.

**Quem fica com o clique:** o navegador da visita mais velha entre a véspera e o dia seguinte ao clique. O mesmo gclid em
outro navegador (link copiado) fica sem palavra.

## Passagem

- **G4 (tela Palavras) lê:** venda por palavra pelo corte que já existe (`cortesDaJornada`, `por=palavra`); visitas sem
  palavra por `motivosSemPalavra(tenantId, desde, ate, agora)` (`lib/stores/jornada-palavras.ts`): `iphone` (gbraid ou
  wbraid), `sem_palavra` (a campanha não compra), `link_repetido`, `esperando` (ontem ou hoje), `nao_encontrado` (conta de
  outro, ou mais de 90 dias). Custo por palavra em `ad_keywords_daily` e termos em `search_terms_daily`: **ainda não há
  função de leitura**, e a G4 escreve a dela. Essas tabelas não têm a conta: para somar só o que vale, cruzar `campaign_id`
  com `ad_entities.account_id` e `ad_accounts.counts`. Performance Max não tem palavra nem termo aqui.
- **Consultas ao Google por loja por dia** (4 rodadas): `google_palavras` cerca de 24; com o gasto, cerca de 52. Primeiro
  dia: cerca de 116 das palavras. O teto é 15.000 por dia no projeto inteiro. O prazo da rodada aperta antes da cota: com
  muitas lojas, cada uma é lida menos de 4 vezes por dia.
- **Privacidade, em aberto:** o termo pesquisado perde telefone, CPF, e-mail e @, mas nome de pessoa não dá para tirar, e
  `search_terms_daily` e `google_click_keywords` ainda não têm prazo de limpeza.

### Conferir no dia em que a primeira conta for ligada (prova P8)

Nada disto foi provado contra o Google: os nomes dos campos vieram do pacote oficial (v26) e o resto é simulado.

1. No dia seguinte, `select day, count(*), count(keyword) from google_click_keywords where tenant_id = '<loja>' group by
   day order by day desc limit 10;`. Esperado: linhas dos últimos dias, com palavra nos cliques de pesquisa. No painel do
   Google, a soma de cliques do dia (campanhas de pesquisa) deve ficar perto do `count(*)`.
2. `select keyword, sum(clicks), sum(cost) from ad_keywords_daily where tenant_id = '<loja>' and day between '<de>' and
   '<até>' group by 1 order by 3 desc limit 10;` contra o painel em Palavras-chave de pesquisa, mesmo período e sem imposto.
3. `select term, sum(clicks) from search_terms_daily …` contra Termos de pesquisa (só os com clique).
4. `journey_sources` da fonte `google_palavras`: `last_ok_at` recente e `last_error` nulo. Erro na primeira consulta quer
   dizer campo recusado: ver `[jornada/gasto]` no log da Vercel.
5. Uma visita com `gclid` de ontem deve ganhar `keyword`, e a venda dela, a palavra no crédito na rodada seguinte.
