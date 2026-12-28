# Jornada G1a: gasto do Google

## Jornada — Google Ads daily spend (G1a) — 2026-12-24

### GET /api/cron/anuncios

Vercel Cron, 4x/day (`17 3,9,15,21 * * *` UTC), `Authorization: Bearer <CRON_SECRET>`. Reads the daily spend of the Google
Ads account chosen by each store with `journey_enabled` and writes it with `journey_spend_save`. Google calls are read-only.

- 200 `{ ok: true, lojas, feitas: { google_ads: <rows saved> }, limpos: null, erros: 0 }` — counts only, never a store id.
- 200 `{ ok: true, pulado: "indisponivel" }` — `INTEGRATIONS_ENCRYPTION_KEY` or the Google OAuth credentials are missing; the database is not read.
- 401 `{ error: "Unauthorized" }` — missing or wrong secret.
- 500 same body with `ok: false` and `erros > 0` — some store failed; the others ran. 500 `{ error: "falhou" }` — the store list could not be read.

What each store sees: `ad_accounts.status` (`ativa`, `reautorizar`, `erro`), `last_error` (fixed text, never Google's message)
and `last_sync_at`; the task notice goes to `journey_sources.last_error` (`source = google_ads`). An error never deletes spend.

## HANDOFF → Jornada: gasto do Google (G1a) — 24/12/2026

Rota `GET /api/cron/anuncios` (contrato acima), tarefa `lib/jornada/gasto/google.ts`, dias a ler em
`ritmo.ts`, linhas em `casar.ts`, banco em `lib/stores/jornada-gasto.ts`. Para quem vem depois:
- **G1b:** preenche `google_click_keywords` e `ad_keywords_daily`; quem lê a palavra é `palavrasDosCliques(tenantId, gclids)`
  (clique sem palavra fica fora do mapa). Para ler o Google, `pesquisar` **com** `maximoDePaginas` (sobrou página, lança
  `PAGINAS_DEMAIS`) e `tetoBytes`; sem o parâmetro ele corta em 5 páginas em silêncio;
- **G2:** chamar `salvarConta` antes de `gravarGasto`: sem a conta, a chave estrangeira recusa. Passar sempre a janela
  `{ contaId, de, ate }`: ela troca os dias inteiros, e lista vazia limpa. Sem janela só funciona com uma conta na
  plataforma. `linhasDoGasto` serve para a Meta (custo em micros inteiros, sem `perdidos`);
- **G4 e T4:** `contasDeAnuncio(tenantId)` traz `somaNoTotal` e a frase pronta em `aviso`; a rota confere `ads:manage`.
  Gasto dos relatórios só por `journey_spend`, nunca direto de `ad_spend_daily`;
- **imposto:** `ad_accounts.tax_pct` é da loja (nulo = sem imposto) e nenhuma leitura mexe nele. `ad_spend_daily.cost` é sem
  imposto; `journey_spend` já devolve com ele;
- **chaves:** `ad_spend_daily` tem conjunto e anúncio `''` na linha da campanha, que é o que falta para o total dela e pode
  ser negativa em centavos. `journey_spend_campaigns.chaves` são os textos de link que apontam para a campanha (todo nome
  já visto e o id). Nome repetido em duas campanhas: `journey_ad_match` devolve nulo pelo texto, e a tela pede para ligar à mão;
- **à mão e automático nunca somam:** nos dias que a conta já leu (do primeiro dia guardado até `last_sync_at`), o
  lançamento à mão da campanha dela é ignorado, também quando ela não gastou: a plataforma não manda linha zerada. Fora
  desses dias entra pela proporção. Conta que ficou mais de 90 dias trocada e voltou tem um buraco no meio que conta como lido. O G2 com planilha só chama `marcarLeitura` se os dias lidos forem contínuos. `ad_spend`
  não diz a plataforma: lançamento do TikTok com o nome de uma campanha do Google também é trocado, e a tela precisa avisar;
- **conta trocada ou errada:** o gasto da antiga continua somando até a loja a desligar: `incluirConta(tenantId, plataforma,
  contaId, false)`. Quem decide se a conta soma é a coluna `ad_accounts.counts` (moeda, fuso do Brasil em UTC-3 e
  `included`); a regra não se repete em outro lugar;
- **nome repetido:** `apontarNome(tenantId, nome, { plataforma, id })` liga o nome a uma campanha e o tira das outras; `null`
  desfaz. A ordem é: anúncio, `picks`, `keys` (sai sozinha de `known_names`, `name` e do id). `picks` só por essa função e
  pela que aprende com os cliques do Google ([T7](T7-nomes-pelos-cliques.md));
- **limites do Google:** página fixa de 10.000 linhas (`page_size` é recusado); 15.000 operações por dia no projeto inteiro
  (cada fatia de 7 dias gasta três consultas); linha com todas as métricas zeradas não vem; número inteiro vem como texto e
  zero pode ser omitido; a parte de buscas perdidas vai até 0,9, e acima disso vem 0,9001.
