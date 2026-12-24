# Jornada V2a: cron das vendas

## GET /api/cron/jornada

Vercel Cron only (`Authorization: Bearer <CRON_SECRET>`, else 401). Two schedules, told apart by `x-vercel-cron-schedule`:

- `*/5 * * * *`: for each store with `tenant_settings.journey_enabled`, the tasks in `TAREFAS` (`lib/jornada/vendas/rodada.ts`): `bling` (changed `bling_orders` → `journey_sales`), `vendas` (rows of `orders` from the last 90 days with no sale yet) and `credito` (new or changed sales, plus the last 7 days once a day). Each task has its own lock, cursor and health in `journey_sources`, and its own deadline. No call to the Bling API.
- `0 7 * * *`: only `journey_clean(90, 400, …)`.

→ `200 { ok: true, lojas, feitas: { <tarefa>: number }, limpos: Record<string, number> | null, erros: 0 }`; any task that failed → `500` with the same body and `ok: false` (the others still ran); store list unavailable → `500 { error: "falhou" }`. Counts only, never a store id.

## Passagem de bastão

`GET /api/cron/jornada`. Tarefa nova (V2b, G1a): um arquivo em `lib/jornada/vendas/` que devolve
uma `Tarefa` e uma linha em `TAREFAS` (`rodada.ts`), antes de `credito`. Ela recebe `cursor` e `estado` de `journey_sources`, para
quando `acabou()` diz, chama `avancar(cursor)` só depois de gravar, e devolve `{ feitas, aviso }`; `aviso` vai para `last_error`,
que a loja lê: texto fixo, sem dado de pessoa. A soma dos `prazoMs` tem de caber em 240 s: quem chega diminui os outros. O V2a não
liga `detail_pending`: é do V2c.

`gravarManual` (`lib/jornada/vendas/manuais.ts`) grava uma venda de `orders` lançada à mão, com a pessoa do telefone; o V3 usa. O
terceiro parâmetro é a venda no formato de `vendasSemLinha`, e o quarto, as chaves de telefone da própria loja (`lerSite`).
