# NEXT

> Status 2026-06-24: plano legado. A migracao atual usa Supabase Auth, Supabase Postgres/RLS/Storage,
> Stripe e engine em VPS/Coolify. Prisma, Neon e Asaas nao sao mais o caminho alvo.

---

# 📍 COMECE AQUI — estado em 2026-07-29

**Onde o Sprint 5 (Baileys → Evolution) parou:** F0–F4 entregues. A lista de **código** da F5 está
**fechada** — o que falta para o cutover é infra e o teste de fogo, e isso depende do Igor (ver
"Bloqueado" abaixo). Tudo abaixo desta seção é **histórico**: útil para entender o porquê, não é
frente de trabalho.

### Em revisão — PR #34, branch `claude/sprint5-f4-anti-ban-naeboe`

Quatro entregas:
1. **Anti-ban por número, no banco** — estado em `instance_send_state`/`instance_sends`, gate embutido
   no claim (`claim_send_commands`). O governor do engine legado era em memória e só era correto
   porque 1 processo = 1 número; o worker é multi-tenant e escala para N réplicas.
2. **Senders completos** — `send_media`, `send_poll` e `mentionsEveryOne`, com a precedência do legado
   (enquete > mídia > texto). URL da mídia assinada **no envio**, não no enfileiramento.
3. **Bug da F4 corrigido** — `requeue_expired_commands` nunca era chamado; agora roda no
   `housekeeping.ts`, **fora** do gate de Evolution.
4. **Ponte disparo → fila** (era o bloqueador da F5) — `app.enqueue_broadcast` (fan-out transacional),
   `reconcile_broadcast_progress` (roll-up por agregado, sem trigger) e `promote_due_schedules`.

Prova executável: `infra/tests/dispatch-fanout-smoke.sql` (12 blocos de asserção).

### 🔴 Bloqueado no Igor — nenhum chat consegue fazer isto

> **Passo a passo completo, com as queries de aceite: [`deploy/RUNBOOK-cutover-f5.md`](../../../deploy/RUNBOOK-cutover-f5.md).**

1. **Aplicar as migrations faltantes** no dev e prod, na ordem do `deploy/supabase/apply-order.txt`.
   ⚠️ **Falta mais do que as 3 novas.** Sondagem do `hubflow-dev` em 29/07 mostrou que a migration da
   **F3** (`20260727120000_leads_and_worker_reads`) também nunca foi aplicada — `groups.is_admin`
   está ausente, e é justamente o que `app.enqueue_broadcast` usa para resolver destinos. **Prod não
   foi sondado.** Rode o Passo 0 do runbook antes de qualquer coisa: o histórico de migrations do
   Supabase **não** reflete a realidade (parte do schema foi aplicada via `psql` sem registro).
2. **Setar `EVOLUTION_API_KEY`** (e `EVOLUTION_NETWORK` se o Coolify prefixar a rede) no worker.
3. **Bloquear `/manager` no proxy** — pendência desde a F1 (`deploy/coolify/README.evolution.md`).
4. **Smoke e2e**, incluindo ⚠️ **validar `sendMedia`/`sendPoll` contra a Evolution real** — esses dois
   shapes **nunca tocaram a instância** (o smoke da F1 só exercitou `sendText`). Seguem a API v2
   documentada e estão isolados no sender, marcados com `⚠️` no código.

### 🟠 Decisões em aberto

- ~~**`/api/engine/commands` fica ou sai?**~~ **Saiu em 16/10/2026** (auditoria, C14), junto com
  `POST /api/dispatch`: zero chamadores, e enfileiravam envio sem cobrar plano — a de commands aceitava
  qualquer `jid`/`phone` (DM ou grupo de terceiro). No app web, o único produtor de envio é `enqueue_broadcast`.
- **Fan-out de `campaign_messages`.** `enqueueCampaignMessage` marca `queued` e ninguém consome — nem
  o engine legado, que só claima `broadcasts`. Bug **pré-existente**, não regressão do cutover, então
  não bloqueia a F5. Deixa `messages-agenda.tsx` sem progresso real. O desenho já usa `origin_kind`,
  então estender é uma `app.enqueue_campaign_message` quase idêntica + um braço no reconciliador.

### ⚠️ Duas armadilhas

- **Não desligar o Baileys antes do e2e passar.** A convivência é segura por construção — o claim
  legado filtra `run_id is null`, então os dois motores rodam juntos sem disparo duplo. Mas desligar
  antes de provar o motor novo **para o disparo**.
- **`infra/scripts/apply-supabase-sql.sh` está defasado** — tem 6 arquivos hardcoded contra as 30
  entradas do `apply-order.txt` que a versão `.ps1` lê. O `docs/FASE_7_DEPLOY.md:109` manda usar o
  `.sh` no Linux/macOS: aplicaria schema incompleto **em silêncio**, exatamente no passo 1 acima. Use
  o `.ps1`, ou aplique na mão pelo `apply-order.txt`. **Não corrigido** — pendência aberta.

### Ordem de leitura

Este bloco → `TASK_PROGRESS.md` (F4/F5) → corpo do PR #34 → `system/API_CONTRACTS.md` (seção "Motor de
disparo de BROADCAST") → os blocos de histórico abaixo.

> **Nota de método:** o smoke SQL foi rodado num **Postgres 16 descartável montado à mão** (initdb +
> stub do schema `auth` + roles do Supabase + `apply-order.txt`). **Não existe runner no repo** — quem
> for repetir monta de novo; o cabeçalho do `dispatch-fanout-smoke.sql` descreve o setup.

---

## HANDOFF → Frontend+UI: Chat do site, aba Conversas (PR 10, Parte 2) — 2026-12-08

- No ar (Parte 1): `POST /api/chat-do-site/[id]/conversas`, `GET …/conversas/[sessao]`, `POST …/conversas/planilha`
  e os números de 7 dias no `GET /api/chat-do-site` (contrato em `API_CONTRACTS.md`, "Chat do site — conversas").
- Feito: aba Conversas (PR 10, Parte 2). Falta: a prova em produção (Task 8 do plano).

---

## HANDOFF → lane Banco/API (Sprint 5 · F5 cutover) — 2026-07-29

Levantado durante a **F4** (PR #34) numa varredura do que o cutover (F5) desliga.

### 1. ✅ RESOLVIDO — ponte disparo → `engine_commands` (PR #34, 29/07)

Era o bloqueador da F5: `enqueueBroadcast` só marcava `status='queued'` e quem convertia em envio
era o engine legado, invisível para o worker. Entregue:

- **`app.enqueue_broadcast`** — fan-out transacional: 1 comando por grupo, `priority 100`,
  `dedupe_key = bc:<broadcastId>:<runId>:<jid>`. Tipo pela precedência do legado
  (enquete > mídia > texto): `send_message {jid,text,mentionAll}` ·
  `send_media {jid,mediaId,mediaType,caption,mentionAll}` · `send_poll {jid,question,options[]}`.
- **`app.reconcile_broadcast_progress`** — roll-up de `sent`/`status` por agregado sobre
  `engine_commands` (nunca incremento: o envio é at-least-once). Sem trigger, de propósito.
- **`app.promote_due_schedules`** — agendamento vencido dispara o fan-out de verdade.
- **Convivência sem disparo duplo:** `claimPendingBroadcasts` filtra `run_id is null`, então o
  engine legado ignora o que o motor novo enfileirou. Rollback trivial.

Smoke em Postgres 16 real: `infra/tests/dispatch-fanout-smoke.sql` (12 blocos).

⚠️ **Fora desta leva:** `campaign_messages`. `enqueueCampaignMessage` marca `queued` e **ninguém
consome** — nem o engine legado, que só claima `broadcasts`. É bug **pré-existente**, não regressão
do cutover, então não bloqueia a F5. O desenho já usa `origin_kind`, então estender é uma
`app.enqueue_campaign_message` quase idêntica + um segundo braço no reconciliador. Enquanto isso a
tela `messages-agenda.tsx` segue sem progresso real — como já está hoje.

### 2. ✅ RESOLVIDO — `refresh_status` aposentado (29/07)

Era o último bloqueador de código da F5: `POST /api/engine/commands` aceitava o tipo, mas só o engine
legado o drenava (`claim_engine_commands`), então depois do cutover ele ficaria `queued` para sempre.
E o worker não podia chamar `claim_engine_commands` no lugar — ela não filtra por tipo, logo
claimaria `send_message` **sem o gate anti-ban**.

Saiu pela opção (a), e a verificação pedida no handoff mudou o custo para quase zero:
**`components/instances-panel.tsx` era código morto.** `InstancesPanel` estava exportado e **nunca
importado** — ficou órfão quando a F2 refez o fluxo de conexão em `app/painel/conectar/page.tsx`, que
fala com a Evolution direto via `/api/instances/[id]/actions`. Não havia substituto a construir
porque não havia funcionalidade viva a substituir.

Entregue: componente morto deletado · `ALLOWED_TYPES` só com `send_message` (com o porquê no código)
· migration `20260730110000_retire_refresh_status.sql` cancelando as linhas `queued`/`processing` que
já existiam (idempotente; não toca `done` nem outros tipos).

🟠 **Sobra uma decisão para a F5:** com o painel morto fora, `/api/engine/commands` fica com **zero
chamadores no código** — o executor de automações enfileira direto do worker, sem HTTP. O mapa abaixo
a lista como "FICA (é produtor da fila)". Decidir se ela sobrevive como superfície de produção
externa ou sai junto com as outras rotas engine-only.

### Mapa do cutover (levantado, para a F5 usar)
- **Rotas engine-only que saem (8):** `POST` de `/api/dispatch/pending`, `/api/dispatch/ack`,
  `/api/groups/grow/pending`, `/api/groups/grow/ack`, `/api/activity`, `/api/session`,
  `/api/groups`, `/api/leads`. Em várias delas **só o método POST sai** — o `GET`/`PATCH` é da UI e fica.
- **Só tirar `allowEngine`** (rota fica): `GET /api/welcome`, `GET /api/optout`, `GET /api/media/[id]`
  (este último também serve o editor de LPs — **não deletar**).
- **Proxies que saem inteiros:** `/api/engine/route.ts` (sem consumidor no front) e os 4
  `admin/dev-tools/*` que batem em `ENGINE_URL`. ~~`/api/engine/commands` FICA~~ (saiu em 16/10/2026, C14 — ver "Decisões em aberto").
- **Infra de auth que morre junto:** ramo `x-engine-token` em `lib/route-tenant-context.ts:17-44`,
  `lib/engine-context.ts`, `ENGINE_TOKEN` em `lib/auth.ts:8-12` (já comentado "Remove na F5"),
  `lib/security/request-access-policy.ts` + o teste, e `middleware.ts:97-111`.
- **`APP_URL` é exclusivo do engine legado** — o app usa `NEXT_PUBLIC_APP_URL`, que **fica**
  (a Evolution precisa dela para o webhook).
- **Deploy/CI:** workspace + scripts `engine:*` no `package.json`, `hubflow-engine/Dockerfile`,
  `deploy/coolify/engine.docker-compose.yml`, perfil `coolify` do `check-env-template.ps1:36-45`,
  e `verify-local.ps1:37,48-53` (roda `engine:test` e `node --check` no engine).

## ✅ Executor de automações — FEITO (2026-07-29, PR #30)

Camadas 1, 2 e 3 do plano [`docs/superpowers/plans/2026-07-29-automations-executor.md`](../../../docs/superpowers/plans/2026-07-29-automations-executor.md)
entregues, ponta a ponta. Feature ativa: lojista liga um template em `/painel/automacoes` →
worker cria os runs → mensagem sai no grupo via engine legado.

- **Camada 1** — `automation_runs` (migração `20260729010000_automation_runs.sql`) + 4 RPCs
  (`claim`/`advance`/`finish`/`requeue`, padrão `app.*` + wrapper `public.*`) + tick
  `apps/worker/src/automations-loop.ts`. Smoke `infra/tests/automation-runs-smoke.sql` (12/12).
- **Camada 2** — gatilhos: `lead_entered` no `apps/worker/src/lead-capture.ts`;
  `group_full`/`group_stalled`/`weekly_recurring` por varredura em `apps/worker/src/automation-scans.ts`.
- **Camada 3** — envio por `engine_commands` (`type:'send_message'`), consumido HOJE pelo engine legado.

Guarda-corpo anti-DM em DUAS camadas: CHECK `@g.us` na tabela `automation_runs` + validação no enqueue
do worker. `engine_commands.payload` aceita `phone` e mandaria DM — nunca deixar passar.

⚠️ **Ponto de acoplamento com o F4 (ler antes de mexer no worker de envio):** o executor é o
**produtor** de `engine_commands`. O F4 troca só o **consumidor** (engine legado → worker Evolution).
Quem mexer no F4 **não pode** quebrar o contrato de payload `{jid, text}` de `type:'send_message'`,
senão o executor para de enviar no cutover.

## HANDOFF → lane Engine/Worker — F4: worker completo + anti-ban portado (2026-07-29)

Estado do Sprint 5 (migração Baileys → Evolution): **F0–F3 feitos, F4 é o próximo** (ver `TASK_PROGRESS.md`).
Hoje o envio real ainda passa pelo **engine legado Baileys** (`hubflow-engine/`), que consome
`engine_commands` em `queues/supabase-command-worker.js:102-106` → `sendText` → fila anti-ban →
`sock.sendMessage`. O F4 troca esse consumidor por um sender no `apps/worker` falando com a **Evolution API**.

**O item que trava o F4 é o anti-ban portado — precisa de decisão de arquitetura ANTES de codar.**
Hoje o governor de throughput vive **em memória, por processo**:
- `AntiBanQueue.sentTimestamps[]` = janelas de envio das últimas 24h, para os caps por minuto/hora/dia
  (`8/min`, `120/h`, `800/dia` base; warmup reduz o teto p/ número novo). Ver `index.js:105-121` +
  `anti-ban-queue.js`.
- Persistido em `engine-state.json` e restaurado no boot (`index.js:124-129`) — restart NÃO libera cota nova.
- Estado adicional por processo: warmup (por número), circuit breaker (falhas consecutivas), delivery tracker.

O problema: com **N réplicas de worker** consumindo uma fila Postgres única, cada réplica teria seu próprio
`sentTimestamps` e cada uma liberaria 8/min → na prática N×8/min pro mesmo número = **risco de ban**.

⚠️ **Nuance que muda o porte:** o cap de hoje é **global ao processo** (`maxPerMinute:8`), e funciona só
porque no engine legado **1 processo = 1 número**. No worker, se uma réplica atender N instâncias, um cap
global estrangularia *todos os números somados* a 8/min. Então **o governor tem que virar por-número**
(chaveado por `instance_id`), não global — em QUALQUER das opções abaixo. Isso é porte real, não cópia.

Três caminhos, do mais simples ao mais correto:

- **(A) Sender único** — uma réplica só faz envio (as outras fazem captura/automações/varredura). O governor
  por-processo de hoje já está correto pra 1 processo; é literalmente o que o engine legado faz. Prós: mínimo
  esforço, reusa `anti-ban-queue.js`. Contras: sem escala horizontal de envio, ponto único (mas é o status quo).
- **(B) Afinidade instância→worker (sharding)** — cada instância (número) pertence a exatamente uma réplica,
  que mantém o governor em memória pros seus números. Precisa de camada de ownership (advisory lock / tabela
  de assignment) + failover quando uma réplica morre (o lease de `engine_commands` já cobre o job, mas o
  estado do governor teria que ser reconstruído da janela no banco no failover). Prós: escala e reusa a lógica.
  Contras: lógica de ownership/rebalance é trabalho real.
- **(C) Cota no banco** — Postgres vira fonte de verdade do governor: uma tabela de janelas por
  `(instance_id, minuto/hora/dia)`, e reservar um slot de envio é uma checagem transacional antes do send.
  Prós: correto sob N réplicas por construção, sobrevive a restart nativamente. Contras: mais trabalho de
  design (a query de janela) + um round-trip por slot (barato, já que é ≤8/min/número). O jitter gaussiano
  entre mensagens continua local — é pacing por-mensagem, não cap global.

**✅ DECISÃO (2026-07-29, Igor): opção A — sender único.** Justificativa: é o porte menos arriscado do item
mais perigoso do sprint, e pra ~10 contas (estimativa F1) um processo paceia 10 números × 8/min de sobra.
Escala horizontal (B/C) fica pra quando o volume exigir — deixar o seam preparado, não construir agora.
**Implicação concreta pro F4:** (1) refazer o governor por-`instance_id` (não global — ver nuance acima),
mesmo com sender único, senão os números competem pela mesma cota; (2) rodar o loop de envio em UMA réplica
só (as outras réplicas seguem com captura/automações/varredura); (3) persistir as janalas por-número
(equivalente ao `engine-state.json` de hoje, mas keyed por instância) pra restart não liberar cota nova.

Restrições invioláveis (ver `hubflow-engine/DECISIONS.md`): anti-ban = **só controle operacional seguro**,
proibido fingerprint/proxy/stealth/evasão. E o sender novo **tem que honrar o mesmo contrato de payload**
de `engine_commands` (`{jid, text}`) — senão quebra o executor de automações (acima).

**Primeiro passo do novo chat:** com a decisão A já fechada, detalhar o desenho do governor por-`instance_id`
(onde vive o `sentTimestamps` por número, como persiste, como o sender único é eleito) e então implementar:
sender Evolution + lease/retry (o `engine_commands` já tem lease/retry/priority desde `engine_queue_v2`) +
fan-out de broadcast. Fora do F4 fica o cutover (F5: desligar engine legado, deletar rotas engine-only) e a
limpeza (F6).

## ÉPICO "Contas + Billing" (login/cadastro/plano/assinatura/pagamento/financeiro/vencimento) — 2026-06-23
Decisões (Igor): **Híbrido** (modelo certo já; cadastro+pagamento MANUAL agora; checkout/recorrência
automáticos depois) · **Postgres + Prisma** · **Asaas**. Espinha = Banco/API. Contrato em `API_CONTRACTS.md`
(seção CONTAS + BILLING); modelo em `DB_SCHEMA.md` / `prisma/schema.prisma`.

- ✅ **Fatia 0 — Fundação (FEITA 2026-06-23):** Prisma 6 + `prisma/schema.prisma` (Account/Plan/Subscription/
  Invoice), client singleton `src/lib/db.ts`, seed dos 3 planos `prisma/seed.ts`, scripts `db:migrate/seed/studio`.
- ✅ **GATE DE INFRA RESOLVIDO (2026-06-23):** Postgres no **Neon** (sa-east-1), `DATABASE_URL` no `.env`.
  Migração `init` aplicada (tabelas criadas) + seed dos 3 planos rodado. Banco vivo.
- ✅ **Fatia 1 — Auth real (FEITA 2026-06-23):** `bcryptjs`; `POST /api/auth/signup` ({name,email,password})
  + `POST /api/auth/login` ({email,password}) por conta; cookie de sessão agora carrega `accountId`
  (`auth.ts`: `signSession(accountId)`, `verifySession`→`accountId|null`). middleware libera `/signup`.
  Senha única `APP_PASSWORD` aposentada (export mantido, sem uso). Testado e2e no Neon (signup/dup 409/login/401 senha).
  → **HANDOFF Frontend+UI:** (a) tela `/login` passa a postar `{email,password}` (hoje manda `{password}`);
  (b) criar tela `/signup` ({name,email,password} → `POST /api/auth/signup`); ambas públicas no middleware.
  → ✅ **Frontend+UI FEITO (2026-06-23):** `/login` agora posta `{email,password}` e mostra o erro do corpo;
  nova tela `/signup` ({name,email,password}, valida e-mail + senha ≥6, trata 409 e-mail duplicado) → `/hoje`.
  Casca compartilhada `components/auth-shell.tsx` (visual futurista da landing) + cross-link login↔signup. typecheck OK.
- ✅ **Fatia 2 — Planos + assinatura (FEITA 2026-06-23):** `GET /api/plans` (catálogo do seed); `GET /api/subscription`
  (assinatura ativa + plano, ou null); `POST /api/subscription` ({planId} → cria/atualiza Subscription, 1 por conta,
  `currentPeriodEnd`=+intervalo, gera 1ª Invoice OPEN venc. hoje; idempotente na fatura OPEN). `src/lib/session.ts`
  (`getSessionAccountId`). Testado e2e no Neon (listar/assinar/consultar/reassinar sem duplicar). `tsc` limpo.
  → **HANDOFF Frontend+UI:** tela de escolha de plano — `GET /api/plans` → cards (preço em `priceCents/100`),
  ao escolher `POST /api/subscription {planId}`; mostrar assinatura atual via `GET /api/subscription`
  (`plan.name`, `currentPeriodEnd` = próximo vencimento). A fatura gerada aparece no painel financeiro (Fatia 3).
- ⬜ **Fatia 3 — Financeiro + vencimento (Banco/API):** `GET /api/invoices`; `POST /api/invoices/:id/pay`
  (manual → PAID, estende `currentPeriodEnd`, reativa conta); job diário marca OVERDUE/SUSPENDED após carência.
  → handoff Frontend: painel financeiro. → handoff Engine: **gate** (não disparar se conta SUSPENDED).
- ⬜ **Fatia 4 — Asaas (automático):** customer/subscription no Asaas, `POST /api/billing/asaas/webhook`
  (PAYMENT_CONFIRMED/OVERDUE → atualiza Invoice/Subscription/Account). Troca pagamento manual por PIX/boleto/cartão.
- ⬜ **Fatia 5 (futura) — multi-tenant real:** migrar o operacional (file-store) p/ Postgres com `accountId`.
- Ordem: GATE infra → 1 → 2 → 3 (Frontend consome cada uma) → 4 → 5. Cada fatia respeita o budget Medium e para.

## HANDOFF → lane Banco/API (estrutura/docs, 2026-06-22)
Levantado pela lane **Frontend+UI**. NÃO executei — cruza lanes. Quando Banco/API pegar:
1. **Tipos compartilhados:** `src/lib/mock-data.ts` (hoje só tipos) → mover p/ `src/types/`
   (ex.: `src/types/domain.ts`). Rename + atualizar imports. **18 arquivos** afetados:
   - Banco/API (8): `dispatch-store`, `business-health`, `groups-store`, `schedules-store`,
     `api/broadcasts`, `api/ad-campaigns`, `api/schedules`, `api/templates`.
   - Frontend+UI (10): páginas leads/crescer/campaigns/campanhas/groups/acquisition/indicacao/
     schedules/templates + `components/onboarding-checklist`.
   - Como toca os dois lados, fazer num passo coordenado (ou Banco/API renomeia e avisa Frontend+UI
     ajustar os imports das telas). Tipos = contrato compartilhado, dono = Banco/API.
2. **Consolidar docs num só diretório:** mover `system/*` → `docs/`. Preservar API_CONTRACTS, DB_SCHEMA,
   COMPETITIVE, PRICING, PROJECT_RULES, TASKS, TECH_DEBT. Resolver duplicação: "estado atual"
   (este `NEXT.md` vs `STATE.md` proposto — escolher UM nome) e changelog (`docs/CHANGELOG.md` limpo +
   `system/CHANGELOG.md` cru — manter os dois papéis, um diretório). Atualizar caminhos em
   `docs/context/*`, no `CLAUDE.md` raiz e no `devzap-engine/CLAUDE.md`.
3. **Estrutura:** `data/` permanece (é o "banco" atual). Garantir `import "server-only"` em todo store
   (já é o caso) p/ travar a fronteira front↔servidor em runtime. Opcional: `src/hooks/` (mover
   `use-campanhas.ts` — frontend, baixo risco).

Feito nesta passada (Frontend+UI): `docs/UI_RULES.md` criado.

## ÉPICO "Campanha que lota sozinho" (2026-06-22) — Banco/API ✅, Engine+Frontend ⬜
Origem: lane Frontend+UI (ver `system/COMPETITIVE.md` Teardown 2). Fatia visual JÁ FEITA (KPIs
**Grupos / Disponíveis / Cheios** + barra de lotação na tela Grupos).
- ✅ **Banco/API FEITO (2026-06-22), contrato em `API_CONTRACTS.md`:**
  1. **Cap de cliques** — `TrackedLink += clickCap?`; `/r/<slug>` para de redirecionar no cap (página "cheio").
  2. **Link mestre de campanha** — `Campanha += slug`; `/r/<slug>` roteia p/ o próximo grupo DISPONÍVEL
     (`inviteUrl` + `members < 95% capacity`), pula cheios e sem-convite. Clique grava `target` (JID).
  3. **`Group += inviteUrl?`** + `PATCH /api/groups` (painel seta convite/capacidade); sync da engine
     PRESERVA esses campos. Testado e2e com curl (roteia, pula cheio, cap bloqueia, 404).
- ✅ **Contrato de auto-grow PUBLICADO (2026-06-23, Banco/API)** — Engine SAIU do standby, pode implementar 4-5:
  - `capacity` confirmado CONSTANTE 1024 no app (Baileys não expõe; ver spike). Engine só manda `members`/`inviteUrl`.
  - **`POST /api/groups/grow/pending`** (token) → `[{ id, campaignSlug, subject, desc?, mediaId?, announce, memberAddMode }]`
    (avalia auto-grow proativo a 90% + claim atômico). **`POST /api/groups/grow/ack`** (token) →
    `{ id, status:"running"|"created"|"failed", whatsappGroupId?, members?, inviteLink?, error? }`.
  - No `created`, o app já registra o grupo no pool e aponta o `/r/<campanha>`. Trigger/numeração/template
    são do app (`Campanha.autoGrow`+`growTemplate`). Testado e2e (enfileira→claim→ack→pool→/r roteia).
- ⬜ **Engine (4-5, AGORA destravado):** implementar o poll de `grow/pending`, criar o grupo (`groupCreate`,
  `groupSettingUpdate announcement`, `groupInviteCode`…) e dar `ack created` com `inviteLink`. Reportar
  `inviteUrl`/`members` no sync `/api/groups` (campos já aceitos). RESPEITAR group-guard + fila. Popular por LINK.
- ⬜ **Frontend+UI (consome o contrato):** campo `clickCap` no form de link; campo `inviteUrl`/`capacity`
  por grupo (`PATCH /api/groups`); exibir/copiar o link mestre `/r/<campanha.slug>` (vem no `GET /api/campanhas`).
- **NÃO copiar** do DevZapp: dedup por cookie (já temos por telefone) e painel de cliques como produto-fim.
- Limitação conhecida: `members` defasa entre syncs da engine; `clickCap` por link é o freio fino nesse meio-tempo.

### SPIKE Engine (viabilidade Baileys 7, 2026-06-22) — NÃO implementado, só levantamento
Investigação no `@whiskeysockets/baileys` instalado. Fonte citada por arquivo:lib.

**(4) Limite real de membros (cap): NÃO existe na API do Baileys.**
- `GroupMetadata` (`lib/Types/GroupMetadata.d.ts:49`) só tem `size?: number` = contagem ATUAL,
  não o teto. `extractGroupMetadata` (`lib/Socket/groups.js:314`) faz `size = attrs.size ?? participants.length`.
- Não há campo de capacidade em lugar nenhum do tipo. O token `max_participants` existe no dicionário
  binário (`lib/WABinary/constants.js:352`) mas NÃO é parseado para `GroupMetadata` — inacessível pela API tipada.
- **Conclusão p/ o contrato:** a Engine reporta `members` (real) e **NÃO consegue** reportar `capacity` real.
  O cap de 1024 é constante do WhatsApp (server-side), não um dado consultável. → **manter `capacity: 1024` fixo
  no app** (constante de produto, não vinda da Engine). Se um dia o WhatsApp mudar p/ 1025/2048, é editar a constante.

**(5) Criar + auto-configurar grupo: TOTALMENTE viável.** Chamadas (todas em `lib/Socket/groups.js`):
- `groupCreate(subject, participants[])` → retorna `GroupMetadata` com `.id` (jid) já pronto. Pode criar com
  `participants: []` (só o dono). (`:70`)
- `groupUpdateDescription(jid, desc)` — descrição. (`:157`)
- `groupSettingUpdate(jid, "announcement")` — **"só admin envia"** (o que queremos p/ grupo de oferta). (`:258`)
  `"not_announcement"` reabre; `"locked"/"unlocked"` = só admin edita infos.
- `groupMemberAddMode(jid, "admin_add")` — só admin adiciona membros. (`:261`)
- `groupJoinApprovalMode(jid, "on"|"off")` — exigir aprovação p/ entrar. (`:264`)
- `updateProfilePicture(jid, content)` — foto do grupo (jid = grupo). (`Socket/chats.js:191`)
- `groupInviteCode(jid)` → **link de convite** (`https://chat.whatsapp.com/<code>`) p/ devolver ao pool da campanha. (`:171`)
- Cada uma é uma `groupQuery` separada = N stanzas ao servidor por grupo criado (≈6-7 ops no fluxo completo).

**(2) RISCO de criar/popular em massa — e dois sinais REAIS que o Baileys 7 expõe (leitura pura, monitorar):**
- `fetchAccountReachoutTimelock()` → `{ isActive, timeEnforcementEnds, enforcementType }` (`Types/State.d.ts:43`).
  Quando `isActive`, **o WhatsApp já bloqueia envios/chamadas** — é o `account_reachout_restricted` consultável.
- `fetchNewChatMessageCap()` → `{ total_quota, used_quota, cycle_start/end, capping_status: NONE|FIRST_WARNING|
  SECOND_WARNING|CAPPED }` (`Types/State.d.ts:87`). Cota OFICIAL de "mensagens p/ chats novos" + evento
  `message-capping.update`. É o orçamento real que add em massa / boas-vindas consomem.
- Estes dois são **monitoramento, não evasão** → OK pelo `DECISIONS.md`. A Engine pode passar a checar o
  reachout-lock ANTES de criar grupo e expor `used/total_quota` no heartbeat (pausa a fila se `CAPPED`/`isActive`).
- Gating proposto (Engine, via `group-guard.js` + fila): `create` já limitado a **2/10min** (`group-guard.js:11`).
  Para "lotar sozinho", criar grupo é raro (1 a cada vez que o anterior enche) → 2/10min sobra. O risco MAIOR
  não é criar, é **popular** (add de quem não te conhece = maior vetor de ban): `add` a **3/10min**
  (`group-guard.js:9`) + tudo pela fila anti-ban. Recomendo o produto **preferir LINK de convite** (membro entra
  sozinho) a `groupParticipantsUpdate(...,'add')` — entrada por link não dispara reachout-restricted.

**Shape que a Engine CONSEGUE reportar (p/ alimentar o contrato Banco/API):**
```
// por grupo (já hoje, no sync /api/groups):
{ whatsappGroupId, name, members }          // members = GroupMetadata.size (real). SEM capacity real.
// ao criar grupo novo (fluxo 5, quando o contrato existir):
{ whatsappGroupId, name, members, inviteLink, announce: true, createdByEngine: true }
// no heartbeat /api/session.stats (saúde do número — opcional, novo):
{ reachoutLock: { active, endsAt }, newChatCap: { used, total, status } }
```

**Handoff p/ Banco/API (o que a Engine PRECISA do contrato, quando for implementar 4-5):**
1. `capacity` permanece **constante do app (1024)** — Engine não fornece (Baileys não expõe). Confirmar no contrato.
2. Definir endpoint/payload p/ a Engine **registrar grupo recém-criado no pool** (provável `POST /api/groups`
   com `inviteLink` + flag de origem) e p/ o `/r/<campanha>` passar a roteá-lo. Banco/API publica o shape em
   `API_CONTRACTS.md`; a Engine só consome quando existir.
3. (Opcional) campo no heartbeat p/ os sinais `reachoutLock`/`newChatCap` se o app quiser exibir no HealthCard.
**Engine não implementa nada disto agora — aguarda o contrato (itens 1-3 do épico) ser publicado.**

#### Mensagem pronta p/ a lane Banco/API (colar no chat)
> **Engine → Banco/API — épico "Campanha que lota sozinho" (itens 4-5)**
> Spike do Baileys 7 fechado (ver acima, SPIKE Engine). Preciso de vocês p/ ligar a auto-criação de grupo:
> 1. **`capacity` fica constante 1024 no app** — Baileys não expõe o cap real; a Engine só manda `members`. Confirmem.
> 2. **Decisão "lotou → cria outro" é de vocês** (app conhece campanha/pool/template); Engine é só executora.
>    Publiquem em `API_CONTRACTS.md` o par claim/ack espelhando o disparo:
>    `POST /api/groups/grow/pending` → `[{id, campaignSlug, subject, desc?, mediaId?, announce, memberAddMode}]`
>    e `POST /api/groups/grow/ack` → `{id, status, whatsappGroupId, members, inviteLink, error?}`.
>    No `created`, vocês registram o grupo no pool e apontam o `/r/<campanha>` pra ele.
> 3. **Recomendo popular por LINK de convite, não `add` em massa** (link não dispara `account_reachout_restricted`)
>    — assim o `inviteLink` do ack já basta, sem endpoint de "adicionar membros".
> Engine só implementa 4-5 DEPOIS que (1-3) estiverem em `API_CONTRACTS.md`. Sem isso, standby.

#### RESPOSTA Banco/API → Engine (2026-06-23, colar no chat da Engine) — CONTRATO NO AR ✅
> **Banco/API → Engine — auto-grow publicado, podem implementar 4-5.**
> Subi tudo em `API_CONTRACTS.md` (seção "Auto-grow") e testei o ciclo e2e (enfileira→claim→ack→pool→/r roteia).
> 1. **`capacity` confirmado constante 1024** no app — vocês NÃO mandam capacity; só `members` e `inviteUrl`.
> 2. **Par claim/ack pronto, exatamente como pediram:**
>    - `POST /api/groups/grow/pending` (header `x-engine-token`) → `[{ id, campaignSlug, subject, desc?, mediaId?, announce, memberAddMode }]`.
>      Eu avalio o auto-grow (proativo a 90%) e claimo atômico antes de devolver. Job preso em `running` >15min → `failed`.
>    - `POST /api/groups/grow/ack` (token) → `{ id, status:"running"|"created"|"failed", whatsappGroupId?, members?, inviteLink?, error? }`.
>      No `created`, EU registro o grupo no pool e adiciono ao `groupIds` da campanha — o `/r/<campanha>` já roteia. Vocês não tocam pool/campanha.
> 3. **Fluxo sugerido por job:** `groupCreate(subject,[])` → `groupSettingUpdate(jid,"announcement")` se `announce` →
>    `groupMemberAddMode(jid, memberAddMode)` → `groupInviteCode(jid)` → `ack created` com `whatsappGroupId`+`inviteLink`.
>    Popular por LINK (o `inviteLink` basta). Respeitem group-guard (create 2/10min) + fila anti-ban.
> 4. **Trigger é meu** (app decide "lotou→cria"); vocês são só executores do que vier no pending. Liguem o poll junto do de disparo.
> 5. (Opcional, quando quiserem) heartbeat com `reachoutLock`/`newChatCap` p/ o HealthCard — me avisem o shape e eu exponho.

## HANDOFF → Frontend+UI: exibir o motivo do convite indisponível

Banco/API entregou o backfill automático (`GET /api/cron/group-invites`) e o
resgate manual (`PATCH /api/groups` com `clearInviteFetchError: true`).

Falta na tela de grupos: quando `metadata.inviteFetch.failed` for true, mostrar
`metadata.inviteFetch.reason` ao lado do grupo e um botão "buscar de novo" que
chama o PATCH acima. O input manual de convite do PR #86 continua como saída
final.

Por que existe botão em vez de retry automático: a Evolution 2.3.7 achata toda
falha num 404, então uma oscilação passageira é indistinguível de "perdi o
admin". Marcar e nunca retentar sozinho evita o cron bater eternamente num
grupo impossível; o botão devolve o grupo à fila com um clique.

## HANDOFF → Frontend+UI: chat do site, as três rotas públicas (PR 3 da série)

Banco/API entregou `POST /api/chat/sessao`, `/passo` e `/concluir`. Contrato em `API_CONTRACTS.md`, seção "Chat do
site: API pública (PR 3)". Ainda não há quem chame: o documento do chat é o PR 4 e a conversa é o PR 5.

O documento (PR 4) entrega à conversa o `token` de `assinarToken` (`lib/chat/token.ts`): versão publicada e 24 h,
ou `teste: true` e 30 min. `site` é a origem de quem embutiu o iframe, ou `null` aberto direto.

A conversa (PR 5):
- chama de dentro do iframe, na mesma origem; de outra origem leva `403`;
- manda só ids em `campos` no `sessao` e no `passo`; valor de campo só no `concluir`;
- guarda `sessao` e `evento` da resposta do `sessao`; `evento` é o `eventID` do Lead do pixel;
- decide pelo status HTTP: o `429` do middleware tem outro corpo;
- só recebe o número da vendedora e o link do grupo na resposta do `concluir`.

## HANDOFF → Frontend+UI: venda que casou pelo e-mail (PR 11 do chat do site)

Banco/API entregou o casamento do pedido com o cadastro também pelo e-mail (hash do chat contra o `em` do
contato do Bling). Na tela só entrou a etiqueta `casou pelo e-mail` na linha do comprador da gaveta. O total
`pedidos_por_email` (aba e linhas) já vem na resposta e ninguém mostra: se o Igor quiser uma linha "N vendas
casaram pelo e-mail" no funil, é só ler o campo. A tela de integração do site (`situacao-do-cadastro.ts`,
"Comprou") continua só pelo telefone.

## HANDOFF → Frontend+UI: chat do site, o carregador (PR 6 da série)

`/chat/w.js` é o carregador de verdade (`src/lib/chat/widget/carregador.ts`, mais `origem.ts`, `quadro.ts`, `pixel.ts`). O que os próximos precisam saber:
- **PR 9 (Instalar):** a linha é `<script async src="https://www.girumo.com.br/chat/w.js" data-girumo-chat="<publicId>"></script>` (`getPublicSiteUrl()`). Opções que a tela pode mostrar: `data-girumo-chat-balao="nao"` no script; botão com `data-girumo-chat-abrir` e `data-girumo-chat-contexto="…"`; bloco `<div data-girumo-chat-inline data-altura="640"></div>` (320 a 2000); `window.GirumoChat.abrir("contexto")` e `.fechar()`. Para GTM: evento `girumo:lead` no `document` (`detail: { evento, etiqueta, codigo }`) e `dataLayer` `{ event: "girumo_lead", girumo_evento, girumo_etiqueta, girumo_codigo }`.
- **PR 9 (prévia):** a prévia não usa o carregador; se quiser o balão, manda o `ola` como o carregador manda (ver `receber` em `carregador.ts`).
- **PR 10 (prova):** a tabela "Para a prova do PR 10" da Task 6 do plano do PR 6.
- Site fora da lista: o iframe fica `0 × 0` invisível e sai em 15 s. Nada aparece e nada é gravado.
- O link do WhatsApp/grupo só navega a página de cima se for `https:` sem usuário/senha (e `deep` só `whatsapp://send?`); o host é livre porque o link do grupo pode estar no domínio próprio da loja.

## HANDOFF → Frontend+UI: chat do site, a conversa (PR 5 da série)

`/chat/c.js` e `/chat/c.css` têm a conversa de verdade (`src/lib/chat/widget/`). O que o carregador (PR 6) precisa saber:
- `tamanho`: `balao` e `painel` trazem largura e altura medidas, com 16 px de borda já dentro (encostar o iframe no canto: `right/left: 0; bottom: 0`). `tela`, `inline` e `oculto` vêm `0 × 0`: em `tela` o iframe ocupa a janela inteira e acompanha `visualViewport.height` da página (o teclado); em `inline` fica no tamanho do bloco; em `oculto` some. Limitar a altura do `painel` à altura da janela.
- Depois do `pronto`, o iframe precisa ter layout: esconder por tamanho 0 ou `visibility: hidden`, nunca `display: none` (a conversa mede o balão).
- `qualificado` chega uma vez por conversa; `pixel` deve voltar uma vez. `whatsapp` chega no clique (`sozinho: false`) e depois da contagem de 3 s (`sozinho: true`): chamar `abrirWhatsapp` de `widget/abrir-whatsapp.ts`.
- Sem `ola` em 2 s a conversa desenha como encaixada e não manda mais nada.

## HANDOFF → Frontend+UI: chat do site, documento e pacote do widget (PR 4 da série)

`/chat/<id>` responde o documento do chat, e o repositório tem o pacote do widget com a conversa e o carregador
ainda em esqueleto. Contrato em `API_CONTRACTS.md`, seção "Chat do site: documento e widget (PR 4)".

Quem troca o esqueleto (PR 5: `conversa.ts` e `conversa.css`; PR 6: `carregador.ts`):
- mantém o nome dos três arquivos de entrada em `src/lib/chat/widget/` e os ids `gw-dados` e `gw-raiz`;
- depois de mexer no fonte roda `npm run chat:build` e commita os quatro gerados junto. Sem isso o `npm test` e o
  `chat:check` do CI ficam vermelhos;
- não põe nada inline no documento: cor e letra entram por CSSOM (a CSP não tem `'unsafe-inline'`);
- cabe no orçamento em gzip: `w.js` até 6 KB, `c.js` até 30 KB.

## ✅ Feito
- Engine→app validado no número real (conecta, grupos admin, entrada→lead).
- App 100% sem mock: session/dashboard/reports/settings/grupos/leads reais;
  templates/broadcasts/schedules/ad-campaigns persistem (criar/listar/excluir).
- Botões mortos resolvidos.
- SPRINT 1 (anti-ansiedade): stats da engine no heartbeat → HealthCard (número saudável/
  conectado há X/densidade). Dashboard reorientado (entraram hoje, meta semanal, entrada≠venda).
  Onboarding checklist. Grupos parados (B5). Biblioteca de modelos prontos (B4).
- SPRINT 2: boas-vindas automáticas — DM real na entrada do grupo, via fila anti-ban,
  respeitando opt-out, toggle+texto no Settings (/api/welcome). Primeiro disparo REAL do produto.
- SPRINT 3 (resto das sugestões aprovadas): Modo Operador /hoje (D3), checklist diário (D4),
  ranking de grupos (B1), banner de desconexão (C3), labels "estimada" (C4). Build OK.
- V2 SPRINT 1 (reposicionamento): terminologia sem jargão + HOME Central de Resultados
  (card principal, funil honesto, próxima ação única, saúde do negócio 0-100, saúde do número).
  lib business-health.ts. Build OK.

## BLOQUEADORES P/ COBRAR (auditoria 2026-06-21) — STATUS
- ✅ **AUTENTICAÇÃO** FEITA: lib/auth.ts (cookie HMAC) + middleware.ts (protege páginas/API, libera
  /login /api/auth /r/), login/logout reais, engine via x-engine-token. Senha em APP_PASSWORD (.env.local).
- ✅ **RACE nas escritas** FEITA: lib/atomic-fs.ts (tmp+rename + lock serial por arquivo); todos os stores.
- ✅ **claimPending atômico** FEITO (transact sob lock) + **job preso em "running"** recuperado (>15min sem
  ack → failed). Campaign += runningSince/lastAckAt.
- ✅ **leads dedupe** (upsert por telefone + alsoIn), **status editável** (PATCH+select, destrava "comprou"),
  **delete LGPD**, **opt-out filtra captura** + remoção. Copy do opt-out corrigida.
- ⬜ **MULTI-TENANT**: AINDA single-tenant (data/ global, sem tenantId). Modelo provisório = 1 deploy/cliente.
  Próxima grande alavanca: migrar p/ SQLite/Postgres COM tenantId (resolve multi-tenant + dá base sólida).
- ⬜ Estado anti-ban/warmup em MEMÓRIA reseta no restart (engine) — persistir contadores/warmup no boot.
- ⬜ middleware.ts: Next avisa deprecação (sugere "proxy"). Funciona; renomear quando migrar de versão.

## V2/V3 — o que falta (ordem)
- ✅ **MOTOR DE DISPARO REAL** (ponte app→engine) FEITO (2026-06-21). Oferta → "Enviar agora" →
  fila `queued` → engine puxa (loop 10s) → dispara 1/grupo pela fila anti-ban → progresso real.
  Rotas /api/dispatch[/pending][/ack], lib/dispatch-store.ts. Testado end-to-end.
- ✅ **Execução dos AGENDAMENTOS** FEITO (2026-06-21). Agendamento aponta p/ oferta real; a rota
  /api/dispatch/pending promove os vencidos→queued antes de claimar (sem timer). Recorrência reprograma
  sozinha. lib/schedules-store.ts. Testado. CICLO DE DISPARO COMPLETO (enviar agora + agendar).
- ✅ **Piloto Automático "LOTAR MEU GRUPO"** FEITO (2026-06-21). Tela /crescer, wizard 3 objetivos
  (lotar/vender/reativar) orquestrando links+broadcasts+dispatch+schedules. Testado e2e.
  Falta: validar disparo real ligado na engine (teste de fogo) + persistir estado anti-ban no restart.
- Modelar PEDIDOS (registro manual de venda) → destrava etapas do funil (pedido/recompra/cliente ativa)
  e o "+pedidos" real. Hoje só temos lead.status=comprou (manual).
- Medir ATIVIDADE no grupo (msgs/reações) → destrava etapa "interação" + score de qualidade (B6/D2).
- Biblioteca de campanhas por categorias V2 (Lançamento/Reposição/Queima/Kits/Frete/Combo) — polish do B4.
- Wizard de primeiros passos com vídeo (V2#6) — falta gravar os vídeos.

## Falta (observação no tempo)
- Sobrevivência do número (ban) — agora COM disparo real (boas-vindas). Ligar com volume baixo,
  observar a taxa de entrega no HealthCard. É o teste de fogo do Sprint 2.

## Próximas tasks de build (ordem sugerida)
- ✅ **Disparo real de BROADCAST** FEITO — era duplicata do "MOTOR DE DISPARO REAL" do V2 SPRINT.
  Confirmado em 2026-06-22: 3 broadcasts reais enviados (queued→running→sent) em broadcasts.json.
  Contrato agora documentado em API_CONTRACTS.md (rotas /api/dispatch[/pending][/ack], /api/broadcasts).
- ✅ **Execução de agendamentos** FEITO — sem worker dedicado; /api/dispatch/pending promove vencidos.
1. **Atribuição do lead ao clique** (Caminho A) — casar entrada no grupo com o clique recente do link.
2. **Backend Postgres/Prisma + multi-sessão (N números) + auth JWT** — sair do file-store.
3. Integração Meta Ads API (depois do kit manual validar).
4. Meta semanal (WEEKLY_GOAL) e limites anti-ban viram CONFIG editável (hoje hardcoded no app/engine).
5. Score de qualidade / atividade no grupo (B6/D2) — precisa capturar msgs/reações (lift maior).

## Handoff (lane Banco/API → Engine)
- ⬜ **Espelhar roteiro de feature no `devzap-engine/CLAUDE.md`**: o CLAUDE.md raiz de `devzap-groups`
  ganhou o bloco **"Feature nova → roteiro"** (triagem espinha→lanes→ordem→próxima lane antes de codar).
  A lane Engine vive noutra pasta, fora da minha fronteira. Colar o mesmo bloco em `devzap-engine/CLAUDE.md`
  pra que uma feature descrita primeiro no chat da Engine também rode a triagem. (Pedido do Igor, 2026-06-22.)
- ⬜ **Variáveis de template no broadcast**: o app já grava mensagens com `{nome_loja}`, `{preco}`,
  `{link_catalogo}` além de `{nome}`, mas o contrato de welcome diz "{nome} é a única variável".
  Engine: definir quais variáveis expande no disparo (e o app envia os valores) ou tratar como texto literal.
  Sem isso, o lojista pode ver `{preco}` cru na mensagem enviada. Detalhe em API_CONTRACTS.md (seção Aberto).

## UX round 2 (pendente — melhorias de polish)
- ✅ Loading skeletons no 1º fetch — `components/ui/skeleton.tsx` + estado `loaded` em todas as
  telas client com lista (groups, leads, campaigns, campanhas, templates, schedules, indicacao,
  acquisition) + settings (conexão sem flash de "Desconectado" + opt-out). crescer pulado (wizard,
  sem pisca na 1ª pintura). typecheck OK. (2026-06-22, lane Frontend+UI.)
- Validação inline de formulário (msgs de erro, não só botão disabled).
- Modais: fechar no Esc + trap de foco (links "Novo link" e similares).
- Trocar `<a href>` por `next/link` nas navegações internas (groups/leads → /campaigns).
- Tela de login: virar real (auth) — hoje qualquer credencial entra.
- Revisar contraste/aria nos ícones-botão restantes.

## Dívida
- `mock-data.ts` agora só tem tipos → renomear p/ `types.ts` (atualizar imports).
- File-store → Postgres. Ver TECH_DEBT.md.

## HANDOFF → Frontend+UI: Chat do site, painel (PR 7, Parte 2) — 07/12/2026

O contrato está em `API_CONTRACTS.md`, seção "Chat do site — painel (PR 7)". A Parte 2 do plano
`docs/superpowers/plans/2026-12-06-chat-do-site-pr7-painel.md` liga a casca (`/api/chat-do-site/status`), o item
de menu, a lista e a casca do editor. Os PRs 8, 9 e 10 trocam cada um o arquivo da sua aba
(`components/painel/chat/aba-*.tsx`) e usam `useEditorDoChat` para ler e salvar.

## HANDOFF → Frontend+UI: Chat do site, aba Roteiro (PR 8, Parte 2) — 07/12/2026

Contrato em `API_CONTRACTS.md`, seção "Chat do site — publicar e conversa de teste (PR 8)". O núcleo da tela é
`lib/chat/lista.ts` (grafo ↔ lista e as edições) e `lib/chat/publicar.ts` (pendências ao vivo). A Parte 2 do plano
`docs/superpowers/plans/2026-12-06-chat-do-site-pr8-editor.md` troca `components/painel/chat/aba-roteiro.tsx` e
acrescenta "Testar conversa" e "Publicar alterações" em `AcoesDoChat` (`editor.tsx`): `await editor.salvar()` antes
e, depois, `editor.atualizarSalvo((c) => ({ ...c, rev, versaoPublicada: versao, situacao: "published" }))`. O nome
do chat se edita na aba Roteiro. O link de teste não se renova (30 min para a conversa inteira).

Feito em 07/12/2026 (PR 8 Parte 2). O alternador "Árvore" e a edição da regra ficam para os PRs 13 e 14 (fase 2).

## HANDOFF → Frontend+UI: Chat do site, aba Instalar (PR 9, Parte 2) — 08/12/2026

Chat do site PR 9 no ar (abas Aparência e Instalar). Próximo: PR 10 (Conversas e prova). `GET /api/chat-do-site/[id]/instalacao` é só leitura; "instalado" vem das conversas (`chat_sessions.embed_origin`). `ultimasConversasPorSite` (`lib/stores/chat-instalacao.ts`) pode ser reusada pela lista de Conversas. A linha de instalação só funciona de ponta a ponta com o PR 6 (carregador) em `main`.

## HANDOFF → Frontend+UI: Google Ads, botão Conectar (PR B) — 21/12/2026

Contrato em `API_CONTRACTS.md`, seção "Google Ads — conectar". Rotas novas: `GET /api/integracoes/google-ads/contas`,
`PUT /api/integracoes/google-ads/conta` e `POST /api/chat-do-site/[id]/google-ads/ativar`; o teste ganhou o resultado
`reautorizar`. Tipos em `src/lib/google-ads/contrato.ts` e textos de erro em `src/lib/google-ads/textos.ts` (sem
`server-only`). A volta do Google agora abre `?aba=instalar&googleads=<motivo>`. A tela é o PR C, em andamento na
branch `feat/google-ads-conectar-tela`.

## HANDOFF → Jornada (série; índice em `docs/superpowers/plans/2026-12-23-jornada-00-indice.md`) — 24/12/2026

**J1, banco do rastro.** Tabelas `journey_*`, as cinco funções (`journey_ingest`, `journey_identify`, `journey_merge`,
`journey_forget`, `journey_clean`), `tenant_settings.journey_enabled` (nasce `false`) e `site_captures.source` com
`form` e `pagina`. Nada no app chama isso ainda. Para quem vem depois:
- as funções **não** olham `journey_enabled`: quem confere é a rota (J3). `journey_sites` também é criada no J3;
- `journey_identify` não cria visitante: chamar `journey_ingest` antes, senão a pessoa fica sem o navegador. Devolve
  nulo quando nenhuma chave serve (só o telefone da loja, só chave `shared`);
- `journey_merge` (o botão "Unir") não tem o teto de cinco telefones; o teto vale para o que o `journey_identify` junta;
- e-mail que só chegou por `cadastro`, `formulario` ou `chat` não é prova: não conta no teto e não junta com quem tem
  telefone ou provedor (vira `shared`). Quando uma porta forte traz o mesmo e-mail da mesma pessoa, passa a valer;
- a faxina não apaga o visitante que respondeu "só medir" (a página parada, desde o V1, ela apaga);
- `journey_clean` roda uma por vez: se outra estiver no ar, devolve zeros;
- erros têm texto fixo, sem dado: `corpo_invalido`, `chave_invalida`, `via_invalida`, `pessoa_nao_encontrada`,
  `prazo_invalido`. `CHECK` direto na tabela traz a linha no erro do Postgres: gravar sempre pela função;
- quem reescrever `journey_merge`, `journey_forget` ou `journey_identify` (V1, C3) mantém a ordem das travas do topo da
  migração e a pessoa com `for no key update` (`for update` dá impasse com `journey_ingest`), e roda
  `infra/tests/jornada-rastro-check.sql` e `infra/tests/jornada-rastro-concorrencia.sh`.

**V1, banco da venda.** `journey_sales`, `journey_sale_credits`, `journey_sources`; `journey_sale_upsert`,
`journey_orders_missing` e `journey_credit_save`; `lib/jornada/credito.ts` (a única regra de crédito),
`lib/jornada/situacao.ts` (a situação de cada fonte) e `lib/stores/jornada-vendas.ts`. Nada no app chama isso ainda.
- **Gravar (V2a, V2b, V2c):** sempre por `gravarVenda`. Campo ausente ou nulo não mexe. Sem `situacao`, `em` e `valor` a
  chamada só atualiza, e devolve nulo se a linha não existe: é assim que se grava o `ignorado` do Bling
  (`situacaoDoBling(...).cria === false`) e o detalhe do V2c;
- pedido que trocou de cliente para "Consumidor final": `semPessoa: true`, porque `pessoaId` nulo não mexe. Não muda linha
  com par na Yampi;
- a função não confere `journey_enabled`, e um pedido, pessoa ou visitante de outra loja vira nulo sem erro;
- itens são `{ nome, sku, quantidade, preco }`; qualquer outro campo do item é descartado;
- dois números conhecidos e diferentes (`store_number`, `yampi_number`) nunca casam por telefone e valor; o número que
  chega depois desfaz um par errado. Pedido recusado na Yampi e refeito: vale o par com o que não foi cancelado. Só preencher `store_number` se a P6 confirmar que ele é o número da Yampi;
- `yampi_status` (coluna a mais que o índice) guarda a situação da Yampi. `status` segue o Bling, ou a venda lançada à
  mão; se a loja apaga a venda lançada à mão, um gatilho faz `status` voltar a seguir a Yampi;
- **Crédito (V2a, V3):** `vendasParaCreditar` lista `credited_at` nulo, e `creditarVendas(loja, ids)` refaz as vendas
  pedidas e as outras das mesmas pessoas. Quem mudar `declared*` ou o visitante direto na tabela (V3) zera
  `credited_at` e troca `updated_at`, e chama `creditarVendas`;
- crédito gravado de visita que já venceu não se perde ao recalcular. Venda esquecida (`forgotten_at`) não se recalcula
  nem volta a ter pessoa, mesmo que a fonte mande de novo. V2a: não criar pessoa para pedido que já está esquecido.
  Limite: o esquecimento não guarda o telefone, então o mesmo pedido que só chega depois pela outra fonte, sem número,
  entra como venda nova, com o telefone que a fonte tem. O mesmo vale para venda de `orders` ainda sem linha;
- compra anterior é a **paga**: pedido aberto e nunca pago não faz da seguinte uma recompra;
- venda sem `order_id`, `bling_order_id` e `yampi_order_id` não conta em lugar nenhum (T1 filtra);
- **Página parada (T4):** a faxina apaga a página `auto`, não ignorada, com formulário `nenhum` ou `achado`, sem visita há
  mais de `p_dias_visita`, ou de `p_dias_evento` em loja com mais de 400 páginas. A tela que corrige o funil de uma página precisa gravar `source = 'manual'`, senão a correção
  some com ela;
- `journey_clean` devolve também `vendas` e `paginas`;
- mexeu nas funções: rodar `infra/tests/jornada-vendas-check.sql` e `infra/tests/jornada-vendas-concorrencia.sh`, além
  dos dois do J1.

## HANDOFF → Jornada, modelos de página: banco (M1) — 24/12/2026

Tabelas `site_settings`, `site_pages`, `site_page_versions` e `site_redirects`, a RPC `site_publish`,
`site_captures.tags` e `tenant_settings.site_enabled` (nasce `false`). Stores: `lib/stores/site-ajustes.ts` e
`lib/stores/site-paginas.ts`. Nenhuma página é servida ainda. Para quem vem depois:
- nem as stores nem `site_publish` olham `site_enabled`: quem confere é a rota (`getSiteEnabled`, M2);
- `site_pages.published` e `site_page_versions.content` têm a mesma forma: `{ conteudo, escondidas, versao_do_modelo }`.
  A visita lê só daí (`paginaNoAr`); `draft`, `hidden` e `model_version` são do rascunho. `seo`, `path`, `name` e a pausa
  valem ao salvar;
- as stores devolvem `marca`, conteúdo e `busca` crus: o M2 valida com os tipos de `lib/modelos/tipos.ts`;
- `site_publish` levanta `versao` (rev velho) e `pagina_nao_encontrada`. Voltar versão = gravar o conteúdo dela no
  rascunho (e as partes escondidas) e publicar;
- caminho reservado e formato moram no CHECK de `site_pages` (e de `site_redirects.to_path`). Endereço reservado novo pede
  migração nos dois;
- mudar endereço de página no ar: **primeiro** `gravarRedirecionamento(loja, de, para)`, que aponta os antigos direto para
  o novo, e só com `ok` o `salvarPagina`. A rota procura a página antes do redirecionamento, então o velho segue no ar até
  o fim; na ordem inversa, teto cheio ou queda de rede deixaria o endereço velho em 404. São três comandos, sem transação:
  duas trocas da mesma página ao mesmo tempo podem perder um redirecionamento;
- lista de endereços do site velho (M14b): resolver cada destino até o fim e gravar só destino final, por upsert, nunca por
  UPDATE solto (o upsert pega a trava da loja antes da linha). O gatilho confere linha a linha: um lote que passa por um
  círculo no meio é recusado inteiro. O teto é de 500;
- `site_redirects.from_path` é comparado letra por letra, como veio na URL (maiúscula e `%20` contam);
- o banco não limita o tamanho de `draft`, `brand`, `menu`, `seo`, `hidden` e `confirmed`, nem páginas por loja: o teto é da
  rota. `brand` e `menu` aceitam qualquer JSON: ao desenhar, validar e recusar link `javascript:`. Quando a loja puder
  escolher o endereço (`slug`), recusar nome da casa (`girumo`, `suporte`, `login`);
- quem mexer no banco daqui roda `infra/tests/jornada-modelos-check.sql` e `infra/tests/jornada-modelos-concorrencia.sh`.
