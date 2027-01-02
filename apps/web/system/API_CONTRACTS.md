# API_CONTRACTS

> Status 2026-06-24: partes deste documento registram o legado Prisma/Asaas.
> O caminho ativo usa Supabase Auth, Supabase Postgres/RLS e Stripe. As rotas
> `/api/auth/*`, `/api/plans` e `/api/subscription` foram migradas para Supabase.

> **Série Jornada:** o contrato das rotas novas está em [`jornada/`](jornada/README.md), um arquivo por PR.

> **Trava de plano (contrato 4 dos planos P, M e G):** recurso que o plano não dá leva
> `403 { code: "fora_do_plano", size: "m" | "g", error }`, sem cache, depois da permissão. Loja com `plan_features`
> nulo nunca leva. Erro ao ler a lista é o `500` da própria rota. Rotas que devolvem:
> - Anúncios (`size: "m"`): `GET /api/resultados/anuncios` e `/pessoas`, `GET|POST /api/anuncios/gasto`,
>   `PATCH /api/anuncios/gasto/[id]` (o `DELETE` nunca trava).
> - Meta (`size: "m"`): `POST /api/anuncios/meta/conectar` e `GET /api/anuncios/meta` só sem conexão;
>   `PATCH /api/anuncios/meta` sempre; `DELETE` nunca. O `GET` com conexão responde `200` com `foraDoPlano: "m"`
>   e listas vazias, e a volta (`/volta`) de conexão nova termina em `?meta=erro_liberacao`.
> - Yampi (`size: "m"`): `POST /api/integracoes/yampi`, menos para quem já tem conexão, Recuperar ou Rastreio; o
>   `GET` traz `fora_do_plano: "m"` nesse mesmo caso.
> - Bling (`size: "g"`): `POST /api/integracoes/bling/conectar`, menos para quem já tem conexão (mesmo pedindo para
>   reconectar); o `GET /api/integracoes/bling` traz `fora_do_plano: "g"` nesse mesmo caso.
> - Site completo (`size: "m"`), só em página de modelo diferente de `grupo-vip`: `POST /api/site/paginas`,
>   `POST /api/site/paginas/[id]/publicar` (também com a página já no ar) e `…/versoes/[versao]` (antes de trocar o
>   rascunho) e `…/teste` (começar). Parar teste A/B, rascunho, situação, endereço, busca e apagar nunca travam. `GET /api/site` traz
>   `foraDoPlano: "m"` nesses modelos, com `grupo-vip` em primeiro; `GET /api/site/paginas/[id]`, na página deles; e
>   `GET /api/site/status` só responde `enabled: true` se a loja tem uma delas no ar ou pausada.
> - Domínio do site (`size: "m"`): `POST /api/dominio?uso=site` e `/verificar?uso=site` (domínio já ativo responde como
>   sempre); o `GET` traz `foraDoPlano: "m"`; `DELETE` nunca trava, e `uso=links` não consulta o plano.
> - Lista de compradoras (`size: "g"`): `POST /api/jornada/publicos`, `PATCH /api/jornada/publicos` com `ligado: true`
>   (desligar, mudar, parar e apagar nunca travam) e `POST /api/anuncios/meta/conectar` com `publicos: true` quando a
>   conexão atual não escreve e a loja nunca criou lista na Meta. O corpo dos públicos traz `foraDoPlano: "g"`, e a rodada não põe mais ninguém em lista
>   nenhuma (quem tem de sair sai).

## Existente (devzap-groups, Next route handlers)

### GET /r/:slug
Resolve um clique p/ um grupo. Conta o clique humano (UTM/referer/UA → clicks.ndjson; bots não contam).
Dois modos, nesta ordem:
- **slug de LINK** → destino fixo. Se `clickCap` definido e já atingido → `200` página "grupo cheio"
  (NÃO redireciona). Senão `302` → `destinationUrl` (ou intersticial do Pixel, se houver).
- **slug de CAMPANHA** (link mestre) → `302` → convite do **próximo grupo disponível** do pool
  (preenchimento sequencial, pula cheios e sem-convite). Todos cheios → `200` página "grupos cheios".
- slug inexistente → `404`. O clique do mestre grava `target` (JID do grupo escolhido) p/ atribuição.

### GET /api/links
→ `200` `TrackedLink[]` com `clicks: number`, ordenado por cliques desc.
`TrackedLink = { id, slug, destinationUrl, targetGroupName, campaignName, pixelId?, clickCap?, createdAt }`

### POST /api/links
Body: `{ destinationUrl (https, obrigatório), slug?, targetGroupName?, campaignName?, pixelId?, clickCap? }`
→ `201` TrackedLink | `400` inválido | `409` slug duplicado.
Slug é normalizado (slugify) a partir de slug/campaign/group. `clickCap` = inteiro > 0 (teto de cliques humanos).

## Campanha que lota sozinho (cap + roteamento) — FEITO (Banco/API)
Roteamento por lotação: o link mestre da campanha distribui os cliques pelo pool de grupos, enchendo um
até ~95% da capacidade e transbordando pro próximo. "Disponível" = grupo TEM `inviteUrl` E `members <
capacity * 0.95`. Sem `inviteUrl` o grupo nunca recebe (não há p/ onde mandar). Member count vem do último
sync da engine (pode estar defasado — o `clickCap` por link é o freio fino entre syncs).

**`capacity` é CONSTANTE de produto = 1024** (`DEFAULT_CAPACITY` em `groups-store.ts`). O spike Baileys 7
(NEXT.md) confirmou que `GroupMetadata` só expõe `size` (membros atuais), nunca o teto — a engine **não**
reporta `capacity`. O campo aceito no sync/PATCH existe só p/ ajuste manual; se o WhatsApp mudar o limite,
edita-se a constante. A engine reporta apenas `members` e `inviteUrl`.

### GET /api/groups  (navegador GET; engine via `x-engine-token`)
→ `Group[] = { id, name, whatsappGroupId, members, capacity, selected, engagement, inviteUrl? }`.

### POST /api/groups  (ENGINE, sync)
Body `{ groups: [{ whatsappGroupId, name, members, inviteUrl?, capacity? }] }`. Substitui a lista, mas
**preserva** `inviteUrl`/`capacity`/`selected` definidos no painel p/ grupos que ainda existem (sync não apaga config).
→ `201 { count }`.

### PATCH /api/groups  (navegador)
Painel define convite/capacidade de um grupo (necessário p/ o roteamento). Body `{ id, inviteUrl?, capacity? }`
→ `200 Group` | `400` id ausente | `404` não encontrado.

### GET/POST/PATCH/DELETE /api/campanhas  (navegador) — atualizado
`Campanha = { id, name, loja, groupIds[], slug, autoGrow?, growTemplate?, growCounter?, createdAt }`.
O `slug` é o link mestre: `/r/<slug>` roteia. Gerado no POST (único no namespace `/r/`, compartilhado com
links) e backfillado no GET p/ campanhas antigas. PATCH aceita também `autoGrow` (bool) e
`growTemplate = { subjectPattern("...{n}..."), desc?, mediaId?, announce?(=true), memberAddMode?("admin_add"|"all_member_add") }`.

## Auto-grow: campanha cria o próximo grupo sozinho — FEITO (Banco/API); Engine consome
Quando `autoGrow` está ligado e o pool da campanha não tem mais nenhum grupo com folga (com `inviteUrl`
e `members < 90% capacity`), o app enfileira a criação do próximo grupo. A engine puxa, cria no WhatsApp e
devolve o convite; o app registra o grupo no pool e o `/r/<campanha>` passa a roteá-lo. **Trigger proativo a
90%** (cria antes do pool esgotar, p/ o visitante nunca ver "cheio"). Espelha o motor de disparo (claim/ack
atômico, job preso em `running` >15min → `failed`). Fila em `data/group-grow.json`.

### POST /api/groups/grow/pending  (ENGINE, header `x-engine-token`)
Avalia o auto-grow (enfileira o que falta) e reivindica os jobs numa transação atômica (sem criação dupla).
→ `GrowClaim[] = { id, campaignSlug, subject, desc?, mediaId?, announce, memberAddMode }`.
A engine recomenda popular por LINK de convite (não `add` em massa — link não dispara `account_reachout_restricted`).

### POST /api/groups/grow/ack  (ENGINE, header `x-engine-token`)
A engine reporta a criação. Body `{ id, status:"running"|"created"|"failed", whatsappGroupId?, members?, inviteLink?, error? }`.
→ `200 GrowJob` | `400` id/status inválidos | `404` job não encontrado.
Em `created` (com `whatsappGroupId` + `inviteLink`): o app **registra o grupo no pool** (upsert, sem apagar os
demais) e **adiciona o JID ao `groupIds` da campanha** — daí o `/r/<campanha>` já o roteia.

### GET/POST /api/session
GET → status + `live` (heartbeat <90s) + `connectedSince` + `stats` (EngineStats).
POST (engine heartbeat 30s): `{ status, phone, profileName, connectedSince, stats }`.
`EngineStats = { queue:{pendentes,enviadasUltimoMinuto/Hora/Hoje,pausada}, delivery:{sentInWindow,deliveredInWindow,deliveryRate}, warmup:{phase,day,totalDays,todayLimit,todaySent} }`

### GET/POST /api/welcome  (Sprint 2)
GET → `{ enabled, message, updatedAt }` (a engine lê p/ decidir boas-vindas).
POST: `{ enabled?, message? }` → `201` config. {nome} é a única variável.

### GET /api/optout
→ `OptOut[] = { id, phone, reason, date }`. A engine lê e nunca dá boas-vindas a esses números.

## Motor de disparo de BROADCAST — FEITO (motor novo: fan-out em `engine_commands`)

**O que mudou na F5.** Antes, `queued` só sinalizava intenção e quem convertia isso em envio era o
engine legado (`/api/dispatch/pending`). Agora a RPC `enqueue_broadcast` faz o **fan-out** na hora,
dentro de uma transação: cria **1 comando por grupo** em `engine_commands`, que é o que o worker
consome. Quem a chama é `POST /api/campanhas/[slug]/messages`, depois de cobrar os tetos do plano.
(`POST /api/dispatch` e `POST /api/engine/commands` faziam o mesmo sem cobrar plano e sem chamador —
saíram em 16/10/2026.)

Estados do `status`:
`draft`/`failed`/`sent` = parado (pode ser (re)enfileirado) · `queued` = fan-out feito, nenhum comando
concluído ainda · `running` = ≥1 comando concluído e ainda há pendentes · `sent` = 0 pendentes e ≥1
entregue · `failed` = 0 pendentes e nenhum entregue, ou o fan-out foi impossível (sem número
conectado, sem grupo admin, oferta sem conteúdo, todos os grupos de destino já no teto do dia).

`total` = comandos criados; `sent` = comandos `done`. Quem escreve esses dois é
`reconcile_broadcast_progress`, **agregando** `engine_commands` no housekeeping do worker — nunca
incrementando: `count(*) filter (where status='done')` é idempotente por construção.

**Sem confirmação.** Envio que o WhatsApp não respondeu fecha como `failed` com `payload.semConfirmacao = true` e
não é repetido, porque pode ter chegado (`docs/superpowers/specs/2026-12-28-envio-sem-confirmacao-design.md`).
Sem nenhum entregue e com algum nessa situação, `broadcasts.error` pede para olhar no grupo antes de postar de novo.
Cancelar um post com envio `processing` ou `done` na corrida atual não o devolve a `draft`: quem fecha é o reconciliador.

**Sem watchdog de 15 min.** A regra antiga ("preso em `running` sem ack há >15min → `failed`") foi
**removida**: ela é incompatível com o anti-ban. Com cap de 8/min um disparo de 300 grupos leva ~40
minutos, e no warmup de dia 1 (cap 20/dia) leva **dias** — legitimamente. O timeout mataria disparo
saudável. Quem detecta disparo morto agora é o reconciliador, por ausência de comandos pendentes.

**Destinos.** `groupIds` vazio = todos os grupos **admin** do tenant (regra do legado: "nunca dispara
em grupo onde não somos admin"). Lista explícita é interseccionada com os grupos admin — o sync novo
grava também os grupos não-admin, e disparar neles queimaria cota anti-ban com envio que o WhatsApp
recusa, além de alimentar o breaker do número.

**Teto de posts por grupo por dia.** `enqueue_broadcast` conta, por grupo, os posts do dia de Brasília
(`app.posts_hoje_por_grupo`) contra o teto de `app.posts_por_grupo_dia()` — o número vive só nessa função,
nunca no código. A contagem roda sob advisory lock da loja, então dois posts enfileirados juntos não leem o
mesmo total. Grupo no teto **não sai**: a rodada ganha, para ele, uma linha em `engine_commands` já
`canceled`, com `payload.foraDoTeto = true` e o motivo em `error`. Essa linha entra em `total` (a coluna do
post mostra "limite do dia" naquele grupo), não conta como entregue e nunca é reivindicada pelo worker.
Se **todos** os grupos de destino estão no teto, nenhum comando sai: o post vira `failed`, numa rodada nova
(`run_id` novo, com as linhas de fora), com o motivo em `error`. `POST /api/campanhas/[slug]/messages`
("postar agora") responde `422 { error }` quando o post volta `failed` — o motivo vem do banco, pronto pra
tela; sem isso a rota diria `201` e a tela "Postado" de um post que não saiu. Post agendado cortado inteiro
não tem tela aberta: `promote_due_schedules` grava uma notificação `teto_posts_grupo` pro lojista.

**Corte do @todos.** No claim, `app.claim_send_commands` tira a marcação de post com `mentionAll` acima de
`app.mention_all_daily_budget()` posts com @todos por número em 24 h (zero desde 03/11/2026: todo @todos é
cortado). O comando sai com `mentionAll = false` e `mentionAllCortado = true` no `payload`; a decisão é do
post inteiro (cortado segue cortado). `GET /api/disparos/[id]/grupos` devolve `semTodos: true` no grupo
cujo comando tem a marca, e a Visão geral da campanha avisa o lojista. Comando ainda na fila não tem a marca.

**Tipo do comando**, com a precedência do legado — enquete > mídia > texto:
- `send_message` → `{ jid, text, mentionAll }`
- `send_media` → `{ jid, mediaId, mediaType, caption, mentionAll }`
- `send_poll` → `{ jid, question, options[] }` (enquete exige ≥2 opções; com menos, cai para texto)

**Arquivo que não está mais guardado.** Post com `mediaId` só é criado ou agendado com o arquivo ainda guardado, ou seja, com a
linha da loja em `uploads` (`arquivoExiste`, em `lib/media-store.ts`). Sem ela, `POST /api/campanhas/[slug]/messages`,
`POST /api/broadcasts` e `POST /api/schedules` respondem `400 { error }`, com a frase pronta para a tela, e nada é gravado. Aceito, o
post só falharia na hora de sair, cinco tentativas em cada grupo.

**Reenvio.** `dedupe_key = bc:<broadcastId>:<runId>:<jid>`. O `runId` (coluna `broadcasts.run_id`)
muda a cada enfileiramento — sem ele, reenviar a mesma oferta bateria no índice único de dedupe,
inseriria 0 comandos e o disparo sumiria em silêncio.

**Convivência com o motor legado.** `run_id` não-nulo marca a oferta como sendo do motor novo, e o
claim legado filtra `run_id is null`. Os dois consumidores podem ficar vivos ao mesmo tempo sem
disparo duplo, e o rollback é trivial.

`Campaign = { id, name, status, message, groupIds, mediaId?, mediaType?("image"|"video"), mentionAll?, poll?{question,options}, runId?, sent, total, createdAt, error?, dispatchedAt?, runningSince?, lastAckAt? }`

### GET/POST/DELETE /api/broadcasts  (navegador, cookie)
GET → `Campaign[]`. POST cria oferta (`status:"draft"`): body exige `name` + (`message` OU `mediaId` OU
`poll` válida {question, ≥2 options}); aceita `groupIds[]`, `mediaId`, `mediaType`, `mentionAll`. → `201 Campaign`.
`400` quando o arquivo de `mediaId` não está mais guardado.
DELETE `?id=` → `{ ok:true }`.

### POST /api/dispatch/pending  (ENGINE, header `x-engine-token`) — LEGADO, sai na F5
Claim do engine antigo. Filtra `run_id is null`, então **ignora** o que o motor novo enfileirou.

### POST /api/dispatch/ack  (ENGINE, header `x-engine-token`) — LEGADO, sai na F5
Ack do engine antigo. No motor novo o progresso vem do reconciliador, não deste endpoint.

### GET/POST/DELETE /api/schedules  (navegador, cookie)
Agendamento aponta p/ uma oferta real (`campaignId`). POST exige `campaignName` + `scheduledAt`;
aceita `campaignId`, `recurrence:"none"|"daily"|"weekly"` (default `none`). `status` inicia `pending`.
`400` quando a oferta tem um arquivo que não está mais guardado.
A execução é do worker (`promote_due_schedules`, no housekeeping): vencidos disparam o **fan-out** e
então viram `done` (uma vez) ou reprogramam (recorrência). Recorrente atrasado avança até o futuro —
worker parado 3 dias gera 1 disparo, não 3. `Schedule = { id, campaignId?, campaignName, scheduledAt,
recurrence, status, lastRunAt? }`.

### GET/POST/PATCH/DELETE /api/campanhas  (navegador, cookie)
Campanha = ESCOPO de grupos (loja → campanhas → grupos), **não** é disparo. POST exige `name`
(`loja` default "Minha loja", `groupIds[]`). PATCH `{ id, name?, loja?, groupIds? }`. DELETE `?id=`.
`Campanha = { id, name, loja, groupIds, createdAt }`. A campanha ativa vive no cookie `dz_campanha`.

### GET /api/campanhas/[slug]/entradas  (navegador, cookie)
→ `200 { entradas, ultimas }`, tudo lido no banco (`leads.source_group_id` no pool
da campanha), porque a lista de `/api/leads` para em 1000 linhas:
- `entradas: number` — quem entrou desde a criação da campanha (`entered_at >= created_at`).
- `ultimas: { id, nome, grupo, entrouEm }[]` — as 5 entradas mais recentes, de qualquer dia. `nome` já
  vem abreviado ("Daiane S."); telefone e nome inteiro não saem do servidor (LGPD).

`404` se a campanha não é do tenant · `500` se qualquer leitura falhar.

### GET /api/leads/contagem  (navegador, cookie)
→ `200 { total: number, clientes: number }`: quantos leads o tenant tem, e quantos têm
`status = 'comprou'`. Contado no banco (HEAD + `count=exact`), porque a lista de `/api/leads` para em
1000 linhas. Consumida por `/painel/resultados` e `/painel/configuracoes/cancelar`. Engine não entra
(`403`, embora o prefixo `/api/leads` seja compartilhado no middleware) · `500` se a contagem falhar.

> ⚠️ **Aberto (handoff Engine):** as mensagens já usam variáveis além de `{nome}`
> (`{nome_loja}`, `{preco}`, `{link_catalogo}` etc.), mas o contrato de welcome diz "{nome} é a única
> variável". Definir/registrar quem expande quais variáveis no disparo de broadcast — hoje não documentado.

## CONTAS + BILLING (épico — fundação + Fatias 1-2 FEITAS; 3-4 em fatias)
Domínio em Postgres/Prisma (`prisma/schema.prisma`, `src/lib/db.ts`). Modelo: Account(tenant)/Plan/
Subscription/Invoice (ver DB_SCHEMA.md). Auth real (e-mail+senha por conta) substitui a senha única.
Escopo fase 1 = híbrido: cadastro/pagamento MANUAL; checkout/recorrência Asaas automáticos vêm depois.
`accountId` da sessão lido por `src/lib/session.ts` (`getSessionClaims()`).

### POST /api/auth/signup  ✅ (público)
Body `{ name, email, password(≥6) }` → cria `Account` (passwordHash bcrypt) + assina cookie de sessão (`sub=accountId`).
→ `201 { id, name, email }` | `409` e-mail já existe | `400` inválido.
Grava o registro de acesso (abaixo, em "Registros de acesso").
Pedido que o navegador diz ter vindo de outro site → `403 { error }`, antes de ler o corpo (`lib/security/outro-site.ts`). Sem
`Sec-Fetch-Site` nem `Origin` (servidor, curl), passa.

### POST /api/auth/login  ✅ (público) — substituiu o login por senha única
Body `{ email, password }` → valida hash, assina sessão. → `200 { id, name, email }` | `401` | `403` conta CANCELED.
Grava o registro de acesso. Pedido de outro site → `403 { error }`, como no cadastro.

### POST /api/auth/forgot-password  ✅ (público)
Body `{ email }` → `200 { ok: true }`, com ou sem conta: a resposta não diz se ela existe. O app manda o e-mail (`sendEmail`, `kind`
`senha_nova`), com o link `/reset-password#token_hash=…`, que vale 1 hora e uma vez. Até 3 por e-mail por hora; acima disso nada é
enviado e a resposta é a mesma. Conta sem loja recebe o e-mail sem linha em `logs`. `400` e-mail inválido · `403` outro site · `429`.

### POST /api/auth/reset-password  ✅ (público, com o token do link)
A senha nova pelo link de "esqueci a senha". `Authorization: Bearer <token da sessão do link>`, body `{ password(≥6) }` → `200 { ok: true }`.
Encerra todas as entradas da pessoa (Supabase e `dz_session`) e apaga `dz_session` e `dz_impersonate` deste navegador. Não abre
sessão nem grava registro de acesso. Recusas, sempre `{ error }`: `400` senha curta, fácil ou igual à atual (dá para tentar de novo com
o mesmo link) · `401` sem token ou link vencido · `403` sessão que não nasceu do link, ou pedido de outro site · `429` · `503`.

Grava também que o e-mail foi provado (abaixo, em `oauth-complete`).

### POST /api/auth/oauth-complete  ✅ (público, com o token da volta do Google)
Fecha a entrada com Google. `Authorization: Bearer <access token do Supabase>`, body opcional `{ legalVersion }` (obrigatório para quem ainda não tem loja) →
`200 { id, email, tenantId, role, created: false, joinedViaInvite? }`, ou `201` com `name` e `created: true` no primeiro acesso. Grava o `dz_session` e o registro de acesso.
Conta aberta com senha, com o e-mail que ninguém tinha provado: a senha antiga deixa de valer, todas as entradas da pessoa caem (Supabase, inclusive a do token
enviado, e `dz_session`), `public.logs` guarda `auth.password.cancelled`, e a resposta leva também `passwordCancelled: true, accessToken, refreshToken`. O navegador
troca a sessão guardada por esta; `null` nos dois: apaga a guardada, e o cookie basta. O e-mail da conta passa a ser o do Google, se era outro. Leva uns 2 s a mais. Acontece uma vez por endereço, e só com sessão nascida no Google (`amr` `oauth`).
Provam o e-mail: o link de "esqueci a senha", o convite da loja, a troca de e-mail e o Google. A marca é `app_metadata.email_provado`, com o endereço
(`lib/auth/email-provado.ts`); o cadastro não grava. Recusas, sempre `{ error }`: `401` token que não vale · `400` e `409` termos (`code`) · `429` · `500` ·
`503` o cancelamento parou no meio: sem cookie, e a próxima volta do Google refaz.

### PATCH /api/auth/account com `email`  ✅ (sessão + senha atual) — pede a troca do e-mail de entrada
Body `{ email, currentPassword }` → `200 { ok: true }`: o app mandou o primeiro link para o e-mail ATUAL (`kind` `troca_de_email_atual`).
Nada muda ainda. Até 3 por pessoa por hora. Recusas, sempre `{ error }`: `400` sem a senha atual, junto com `password`, inválido, igual ao atual ou de outra conta · `403` senha
atual errada, ou admin no lugar da loja · `429` · `503` o e-mail não saiu ou o Auth não respondeu.

### POST /api/auth/confirm-email  ✅ (público, com o código do link)
O botão de `/confirm-email#codigo=…`, nos dois links da troca. `Authorization: Bearer <código>`, sem corpo → `200 { ok: true, etapa, email }`,
com o endereço novo em `email`. `etapa` `atual`: o segundo link saiu para o endereço novo (`kind` `troca_de_email_novo`), e nada mudou.
`etapa` `novo`: o login trocou, e junto, em todas as lojas da pessoa, `public.users.email`, `memberships.invited_email` (se preenchido) e
`platform_admins.email` (se houver linha). O convite pendente para o endereço antigo fica. Depois da resposta, o cliente do Stripe de cada
loja em que ela é dona ou admin passa para o endereço novo, se ainda estava com o antigo; `public.logs` guarda `billing.customer_email.updated` ou `.failed`. As sessões abertas continuam. Não pede nem abre
sessão, e não mexe em cookie. O segundo tocado de novo depois da troca responde igual: não mexe no login, e refaz o que faltou das cópias e da cobrança. O código é assinado por nós (`lib/auth/codigo-da-troca-de-email.ts`), vale 1 hora e morre se o e-mail do login
mudou ou se outro endereço foi pedido depois, e também se a senha mudou ou a pessoa saiu da conta depois de ele sair. O segundo e-mail sai até 3 vezes por hora
por pessoa e por endereço. Recusas,
sempre `{ error }`: `401` código que não vale · `403` outro site · `409` o endereço virou de outra conta · `429` · `503`.

### POST /api/auth/accept-invite  ✅ (público, com o código do convite)
O botão de `/accept-invite#codigo=…`, de quem ganhou a loja pelo admin. `Authorization: Bearer <código>`, body `{ name, password(≥6), legalVersion }` →
`200 { tenantId, accessToken, refreshToken }`: grava a senha, o nome (em `public.users`, em todas as lojas da pessoa) e o aceite dos termos
(`source` `signup`), abre a sessão e grava o registro de acesso. `tenantId` é a loja mais antiga da pessoa, a que o login abre. O código é assinado por nós
(`lib/auth/codigo-do-convite.ts`), vale 7 dias e só para quem nunca entrou: a primeira entrada, por qualquer caminho, mata todos. O admin no lugar da loja não
conta como entrada. Recusas, sempre `{ error }`: `401` código que não vale, igual para todo motivo, seja qual for o corpo · `400` sem nome, senha curta ou
fácil, sem aceite (`code: legal_required`) · `409` termos antigos (`code: legal_outdated`) · `403` outro site · `429` · `503`. Fora o `401`, dá para tentar de novo com o mesmo link.

### POST /api/admin/tenants/create  ✅ (admin da Girumo)
Body `{ name, slug, ownerEmail, planId?, sendInvite?, confirmedAccountId? }` → `200 { success, tenantId, billing, aviso, attention, message }`. O e-mail só sai com `sendInvite: true`.
E-mail que já tem conta → `409 { error, code: "conta_existente", account: { id, createdAt, lastSignInAt, entered, stores } }`, e nada nasce: quem cria confere com a pessoa e repete
o pedido com `confirmedAccountId` = `account.id`. Outra conta no segundo pedido: pergunta de novo. `lastSignInAt` pode ser `null` com `entered: true` (chegou pelo convite de uma
equipe). `stores`: os nomes das lojas da pessoa, da mais antiga para a mais nova.
`aviso`: `convite` · `convite_falhou` · `convite_nao_pedido` (nunca entrou) · `tem_conta` · `tem_conta_falhou` · `tem_conta_nao_pedido` (já entrou: o e-mail leva
ao login, sem código) · `outra_loja` (já tem outra: não sai e-mail) · `null` (a adesão não gravou, e a pessoa ficou sem acesso). `attention: true`: `message` diz algo
que precisa ser lido. Recusas `{ error }`: `400` · `401` · `409` endereço em uso (sem `code`) · `503` não deu para ler a conta do e-mail · `500` a loja não nasceu, e o login criado no pedido some. E-mails: `kind` `convite_da_loja` e `loja_na_conta`.

### POST /api/admin/tenants/[id]/owner-invite  ✅ (admin da Girumo)
Sem corpo → `200 { message }`: o convite saiu para quem é dono da loja e nunca entrou (log `admin.owner.invite`). A resposta não leva o link. O e-mail fala da loja
mais antiga da pessoa. Recusas `{ error }`: `401` · `404` · `409` quem é dono já entrou, ou não há dono · `503` o e-mail não saiu.

### GET /api/plans  ✅ (navegador, sessão)
→ `{ id, code, name, limits, price_cents, stripe_price_id, sort_order }[]`, os ativos, por `sort_order`. `stripe_price_id` nulo = não
se assina sozinho: é sempre o caso do G (`PERFORMANCE_MAX`). Número negativo em `limits` = sem teto (grupo, pessoa e campanha, nos três).

### POST /api/billing/checkout  ✅ (dono ou admin)
Body `{ planCode, semTeste? }` → `200 { url }` do Checkout do Stripe. `409` para o G ("O G a gente fecha com você no WhatsApp."), para
quem está no teste e para quem já tem assinatura (aí é `/api/billing/trocar`, em [`planos/C7.md`](planos/C7.md)). `404` plano fora do catálogo · `400` plano sem preço no Stripe.

### GET /api/subscription  ✅ (navegador, sessão)
→ `{ status, current_period_end, cancel_at_period_end, metadata: { stripe_status, cancel_reason }, plans: { code, name, price_cents } }`,
ou `null` sem assinatura. `401` sem sessão. Só o que as telas usam: a linha guarda também a concessão manual e os ids do Stripe.

### POST /api/subscription  ✅ (navegador, sessão)
`{ planId }` → cria/atualiza a `Subscription` (1 por conta, `currentPeriodEnd` = agora + intervalo) e gera a
1ª `Invoice` OPEN (vencimento hoje, `amountCents` = preço do plano). Idempotente: não duplica fatura OPEN.
→ `201 { subscription, invoice }` | `400` plano inválido | `401`. Fase 4 troca por cobrança recorrente Asaas.

### GET /api/invoices  (navegador, sessão) — "financeiro"
→ `Invoice[]` da conta `{ amountCents, dueDate, status, method?, invoiceUrl? }`, ordenado por dueDate desc.

### POST /api/invoices/:id/pay  (admin, fase 1 manual)
Marca `Invoice` como `PAID` (method `MANUAL`), estende `currentPeriodEnd`, reativa `Account` se suspensa.

### POST /api/billing/asaas/webhook  (Asaas, fase 2) — header de token próprio
Recebe eventos (`PAYMENT_CONFIRMED`/`PAYMENT_OVERDUE`/…) → atualiza Invoice/Subscription/Account.
Vencimento/corte: job diário marca `OVERDUE` o que passou de `dueDate` e `SUSPENDED` a conta após carência.

> **Gate de acesso (handoff Engine + middleware):** conta `SUSPENDED` → middleware bloqueia o painel e a
> engine não dispara. A engine deve checar status da conta antes de operar (definir no contrato da fatia de gate).

## Planejado (outros)
Webhook Meta Ads. Migração do operacional (file-store→Postgres) com `accountId` (multi-tenant real).

## FLOW PAGES (LPs de captação pra grupos — Sessão 1 publicada 2026-07-02)
Tabelas `landing_page_templates` / `landing_pages` / `lp_leads` / `lp_tracking_events`
(migração `20260702120000_flow_pages.sql`; prefixo lp_ evita colisão com leads/eventos legados).
Multi-tenant: FK `organizations(id)` + RLS `current_setting('app.tenant_id')` + filtro explícito no store.
Shapes TS: `src/lib/pages/schema.ts` (fonte da verdade). Destino do lead: `campaign_slug` → `/r/{slug}`
(rotação de grupos) com `target_group_url` (chat.whatsapp.com|wa.me, https) como fallback.

### GET /api/pages  ✅ (painel, tenant via getTenantContext)
→ `LandingPage[]` do tenant, created_at desc.

### POST /api/pages  ✅ (painel, tenant)
Body `{ template_id, content: LpContent, campaign_slug?, target_group_url?, meta_pixel_id?, ga4_id? }`.
`LpContent = { store_name, photo_url(https), headline, description, group_topic, primary_color: iris|emerald|amber }`.
Valida content (limites/enum), gera slug `{nome}-{sufixo4}`, cria `status='draft'`.
→ `201 LandingPage` | `400 {error, details[]}` | `404` template.

### GET /api/pages/templates  ✅ (painel, tenant)
→ `LpTemplate[]` (catálogo seedado: sorteio-premio, catalogo-grupo, e os modelos v3). O modelo `promo-relampago` saiu do catálogo e do código em 22/12/2026.

### GET /api/p/{slug}  ✅ (PÚBLICO — fora do middleware)
→ LP `published` (sem tenant_id/contadores) | `404`. Regex de slug validada.

### GET /api/p/health  ✅ (PÚBLICO)
→ `{ ok, db: up|down, templates_count }` · 503 se db down ou seed ausente.

### GET /p/{slug}  ✅ (página pública, ISR)
`unstable_cache` tag `lp:{slug}` + revalidate 300s. Publish/edit (sessão 3) chama `revalidateTag`.
Render escolhe componente por `template.component_key` (registry em `components/pages/templates`).

### GET /api/pages/{id}  ✅ (painel, tenant)
→ `{ page: LandingPage, metrics: {views, leads, conversion%}, leads: LpLeadRow[≤20] }`.
Métricas derivadas de `lp_tracking_events` (contadores nas colunas = cache).

### PATCH /api/pages/{id}  ✅ (painel, tenant)
Body parcial `{ content?, target_group_url?, campaign_slug?, meta_pixel_id?, ga4_id?, status? }`.
Publicar exige destino (campanha ou URL); 1ª publicação seta `published_at`.
Sempre chama `revalidateTag(lp:{slug})` → página no ar atualiza em segundos.

### POST /api/p/track  ✅ (PÚBLICO, rate-limit 30/min/ip, filtro de bot UA)
`{slug, event: PageView|GroupJoin, utm_*, fbclid, gclid, ttclid, referrer}` → grava `lp_tracking_events`
(+RPC views em PageView). Responde 204 sempre (sendBeacon não lê corpo; bot não ganha dica).
`Lead` NÃO é aceito aqui — só via /api/p/lead (exige consent).

### POST /api/p/lead  ✅ (PÚBLICO, rate-limit 5/min/ip, honeypot `website`)
`{slug, name(≥2), whatsapp, consent: true, utm_*...}` → normaliza E.164 BR (400 se inválido),
snapshot `consent_text` + `consent_at`, `ip_hash` sha256(ip+salt), upsert dedup (landing_page_id, whatsapp)
→ `{ ok, redirect_url, duplicated }`. Evento `Lead` + contador SÓ na 1ª captura.

### Client-side (LP pública)
`TrackingScripts`: captura UTMs/fbclid/gclid/ttclid+referrer da URL → sessionStorage (1ª origem da sessão
vence) + beacon PageView + injeta Meta Pixel/GA4 só se IDs configurados. `LeadForm`: form nome+zap+consent,
sucesso → botão "Entrar no grupo" (beacon GroupJoin + fbq Lead/gtag generate_lead) → navega pro destino.
CSP: /p/* tem política própria no next.config (img https:, vendors de pixel; 'unsafe-eval' SÓ em dev — Turbopack).

### Painel  ✅
`/painel/pages` (lista) · `/painel/pages/nova` (form 7 campos + preview ao vivo com o MESMO componente
da LP pública) · `/painel/pages/{id}` (publicar/pausar, copiar link, métricas, últimos 20 leads c/ UTM, edição).
Item "Páginas" na sidebar.

### Fora do MVP (registrado)
Componentes visuais distintos por template (os 3 usam BasicTemplate — decisão Igor 2026-07-02) ·
TikTok pixel client · captcha · custom domain · retenção automatizada de lp_tracking_events (90d, cron manual).

---

## Playbook "Primeiros 30 dias" (P1.8)  ✅

`GET /api/playbook` → estado do checklist do tenant:
```
{ steps: { key, title, description, auto:boolean, done:boolean, doneAt:string|null, ctaHref, ctaLabel }[],
  completed:number, total:8, nextStepKey:string|null, graduated:boolean }
```
Passos AUTO são computados server-side agregando stores existentes (session/campanhas/broadcasts/
automations/leads count/orders count/tenant_settings); o passo manual (`share_link`) vem de
`playbook_progress`. GET faz write-through sticky dos autos já atingidos → progresso não regride.

`POST /api/playbook` body `{ stepKey }` → marca um passo MANUAL (valida `MANUAL_STEP_KEYS`, 400 senão);
retorna o mesmo shape recomputado. Passos definidos em `lib/playbook/steps.ts` (contrato só-leitura pro Frontend).

### GET /api/cron/group-invites

Cron do Vercel, uma vez por dia (`0 6 * * *`). `Authorization: Bearer <CRON_SECRET>`.
Cadência diária porque o plano Hobby da Vercel só libera cron uma vez por dia —
`*/10 * * * *` é rejeitado no deploy.

Preenche `groups.invite_url` de até 10 grupos por TENANT conectado onde
`is_admin = true` e o convite está vazio, buscando na Evolution
(`GET /group/inviteCode/{instance}?groupJid=`).

Um tenant tem várias linhas em `instances`; a sessão usada é UMA por tenant,
escolhida por `selectSessionRow`/`isConnectedStatus` (`lib/session-select.ts`) —
a mesma regra do painel. Tenant cuja linha escolhida não está viva é pulado.

A cadência do cron × o teto de 10 por execução É o rate limiter: até 10 convites
por instância por dia, por conta de WhatsApp — mais conservador que o desenho
original de 10/10min, não menos. Alterar um sem o outro quebra a política anti-ban.

Com muitas tenants o loop serial pode não caber no `maxDuration` de um único
run; a ordem dos tenants gira por dia (`rotateByDay`, em `invite-backfill.ts`)
para que ninguém fique preso no fim da fila pra sempre — cada tenant lidera o
run em algum dia dentro de um ciclo de N dias (N = número de tenants).

Resposta: `{ ok: true, filled, failed, skipped, remaining, timestamp }`

- `filled` — convites gravados
- `failed` — dois casos diferentes por trás do mesmo contador: quando a Evolution responde sem
  convite válido ou devolve erro permanente **marcável** (ver abaixo), grava
  `groups.metadata.inviteFetch = { failed, reason, at }` e o grupo sai da fila até um resgate manual;
  nos demais (falha ao listar `groups` do tenant, convite obtido mas não gravado, erro inesperado) só
  conta como falha — o grupo continua na fila e tenta de novo na próxima execução
  - **Nota:** resposta HTTP 200 sem convite utilizável não tem proteção do breaker instance-wide — é
    marcado de imediato como falha permanente, pois 200 é sinal inequívoco de que a instância está
    viva e o grupo é que tem problema irrecuperável (admin perdido, revogação, etc.)
- `skipped` — o grupo continua na fila e volta na próxima execução (diária). Dois casos: falha
  passageira (rede/5xx) e falha permanente **não reconhecida** ainda não marcada (ver abaixo)
- `remaining` — quantos ainda esperam vez. Inclui grupos não tentados quando o breaker instance-wide
  dispara (3 falhas seguidas sem preenchimento algum), pois eles não foram processados neste run e
  retentarão na próxima execução

Erro permanente marcável × não reconhecido: a Evolution 2.3.7 achata toda falha
de grupo num 404 igual, então um 404 sem padrão conhecido tanto pode ser "este
grupo perdeu admin" quanto "esta instância sumiu". Só é marcado na hora o erro
**reconhecido** (403/forbidden/not-authorized, travado, revogado). O 404 genérico
só vira marca depois que a instância provou que responde — pelo menos um convite
preenchido no mesmo run. Enquanto não provar, ele conta como `skipped`; e 3
seguidos sem nenhum convite param o loop daquele tenant (log `console.error`) e o
run segue para os outros tenants.

## Settings do tenant + segmento (GET/PATCH /api/settings) — 30/08/2026

GET → `200` `{ tenantId, weeklyReportEnabled, disconnectAlertEnabled, broadcastAlertEnabled,
monthlyGoalContacts, monthlyGoalRevenue, segment, onboardingDismissedAt, onboardingCompletedAt, updatedAt? }`

PATCH body (todos opcionais): os campos acima, sendo `segment: SegmentId | null` — ids canônicos em
`src/lib/segments.ts` (`moda_atacado`, `calcados`, `beleza`, `mercado`, `moveis`, `outro`); valor fora do
catálogo → `400`; `null`/`""` limpam. `segment` alimenta os packs de conteúdo (`src/lib/content-packs.ts`):
`moda_atacado` → copies originais da biblioteca; `mercado` → pack próprio; demais/`null` → pack neutro.
`POST /api/auth/signup` aceita `segment` opcional e grava best-effort após criar o tenant (conta > ramo).
Tenants anteriores à migração `20260830233000` foram backfillados como `moda_atacado`.

## Posts de hoje por grupo (GET /api/groups/posts-hoje) — 26/10/2026

Rota de painel (`allowEngine: false`: sessão por Bearer ou cookie; a engine leva 403). Sem corpo e sem
parâmetro: o tenant é sempre o da sessão, nunca um da query.

Permissão: `message:send`, a mesma de `POST /api/campanhas/[slug]/messages` — dono, admin, operador e a
vendedora com o módulo `postar` (a rota está no mapa `postar` de `lib/auth/modulos.ts`; sem o módulo, 403).

`200` → `{ teto, grupos }`, o retorno de `public.posts_hoje_por_grupo(p_tenant)` repassado sem mexer:
- `teto` — inteiro > 0, o limite de posts por grupo por dia de Brasília (`app.posts_por_grupo_dia()`)
- `grupos` — `{ "<jid do grupo>": <posts de hoje> }`; grupo sem post hoje não aparece, e sem nenhum post
  é `{}`

**O teto vem do banco; a tela nunca guarda o número.** Nenhum arquivo do app repete o valor: o composer
lê `teto` desta resposta. Resposta do RPC fora do formato (`teto` não inteiro > 0, `grupos` que não seja
objeto de inteiros ≥ 0) é erro, não zero: a tela fica sem a linha do teto em vez de mostrar contagem errada.

Erros:
- `403` — papel sem `message:send`, vendedora sem o módulo de postar, ou chamada da engine
- `501 { error: "A contagem de posts de hoje precisa do banco." }` — sem `USE_SUPABASE` (modo JSON não tem contagem)
- `500 { error: "Não deu para ler os posts de hoje." }` — o RPC falhou ou devolveu formato inesperado

## Rastreio do pedido — 31/10/2026

Contrato das rotas do Rastreio; cada uma diz o PR que a cria. Nenhuma existe ainda: a Parte 2 do PR 1 só publica
os tipos (`lib/rastreio/tipos.ts`) e as stores (`lib/stores/rastreio-*.ts`).

**Rotas de painel** (`/api/rastreio/*`): `allowEngine: false`, o tenant é sempre o da sessão (nunca da query ou do
corpo), permissão `settings:connection` (a vendedora leva 403). Loja sem `rastreio_enabled` leva
`403 { error: "O Rastreio de pedidos não está liberado para esta loja.", code: "rastreio_disabled" }` (molde de
`lib/ig/access.ts`). Nada da compradora sai além do primeiro nome.

### Cron

`GET /api/cron/rastreio` (PR 2, a cada 5 min, `isCronAuthorized`) → `200 { ok: true, lojas, falhas, purgados }`.
`purgados` é `number` só na execução das 06:00 UTC (`purgarVencidos()`); nas outras é `null`.

### Configuração

`GET|PATCH /api/rastreio/config` (PR 6, no ar) — `settings:connection` + `rastreio_enabled`. O `GET` cria a config na
primeira leitura (`garantirConfig`). `200` → `RespostaDaConfig` (`lib/rastreio/config-painel.ts`):
`{ config, linkDaBusca, loja, yampi, linksDeConvite }`
- `config` — `Omit<RastreioConfig, "tenantId" | "sweepCursor">`
- `linkDaBusca` — `linkDaBusca()` da loja (domínio próprio ativo, senão o www com o slug); `loja` — o nome exibido
- `yampi` — `status` de `conexaoYampiAtiva` (`ativa` | `aviso_desativado`); sem conexão, `credencial_invalida` e
  `desconectada` vêm `null`
- `linksDeConvite` — `{ id, slug }[]` dos `tracked_links` da loja com `campaign_group_id`, por `slug`, máx. 200

`PATCH` — qualquer parte (≥ 1) de `{ publicSlug, matrix, notifyStoreOnProblem, vipLinkId, storeWhatsapp }`, chave
desconhecida recusada; responde como o `GET`. `matrix` vai **completa** (as 5 etapas de `ETAPAS_COM_AVISO`, cada uma
`{ whatsapp, email }`). `storeWhatsapp`: `""`/`null` limpa; senão vira `55`+DDD+número.
- `400 { error, campo }` — `campo` = `publicSlug` (formato ou reservado), `matrix` (incompleta), `vipLinkId` (link que
  não é da loja ou não é de campanha), `storeWhatsapp` (inválido, ou número de instância da loja:
  `NUMERO_DA_LOJA_CONECTADO`), `corpo` (JSON inválido, vazio ou com chave desconhecida)
- `409 { error: "Esse endereço já está em uso. Escolha outro.", campo: "publicSlug" }` — `SlugEmUso`

### Entregas

Todas exigem `settings:connection` (dono e admin; a vendedora leva o 403 do mapa) e `rastreio_enabled`; desligado →
`403 { error, code: "rastreio_disabled" }`. Resposta sempre com `Cache-Control: no-store`.

`GET|POST /api/rastreio/entregas` (PR 6) — corpo do `POST`: `{ filtro?, busca?, pagina?, pedido? }`. `filtro` (`todos` ·
`a_caminho` · `sem_codigo` · `problema` · `whatsapp_falhou` · `entregues`), `busca` (nº do pedido, nome ou CPF/CNPJ via
`doc_hmac`), `pagina` (1-400), `pedido` (uuid, abre um pedido). O `GET` lê `filtro`, `pagina` e `pedido` da query e
**ignora `busca`**: o documento nunca vai em URL nem em log. `400 { error }` se `pedido` não for uuid (`pedido` vazio
conta como ausente). Com `pedido`, `pagina` é ignorada. Busca com cara de CPF/CNPJ que não valida (documento digitado
errado) ou nome de 1 letra → lista vazia (`total: 0`), sem consultar o banco. Página depois do fim → `linhas: []` com o
`total` certo. `429 { error }` acima de 60 consultas por minuto por loja.

`200` → `RespostaDeEntregas`: `{ numeros, filtro, pagina, porPagina, total, linhas, atualizadoEm }`
- `numeros` — `{ todos, aCaminho, semCodigo, problema, whatsappFalhou, entreguesEm7Dias, avisosHoje: { whatsapp, email } }`
- `linhas` — uma por pedido: `{ id, numero, primeiroNome, etapa, etapaAt, semCodigoHaDias, trackingCode,
  avisos: [{ texto, falhou }], link, telefone, podeReenviar }`. Só o primeiro nome da compradora; `telefone` só na
  linha `problema` (para "Chamar compradora", `null` nas outras); `link` é `null` quando os dados da loja não vêm;
  nunca e-mail, documento ou endereço.

`POST /api/rastreio/entregas/[id]/reenviar` (PR 6; `reabrirAvisos` da etapa atual) → `200 { reabertos, canais }`.
Avisos em `pendente`/`enviando` não são reabertos; quem envia é o cron (até 5 min), a rota não envia. `reabertos: 0`
quer dizer que o aviso já está a caminho (nada a reabrir), não erro.
- `400` — `id` que não é uuid · `404` — pedido que não é da loja
- `409 { error, code }` com `code`: `avisos_parados` (compradora pediu para parar) · `etapa_sem_aviso` · `sem_canal`
- `429 { error }` — acima de 10 reenvios por minuto por loja

`GET /api/rastreio/saude` (PR 6) → `{ enviados, comCodigo, maisAntigoSemCodigo: { id, numero, desde } | null }`,
sobre os pedidos postados nos últimos 7 dias.

`GET /api/rastreio/status` (PR 6) → `200 { enabled: boolean }`. A única rota do painel que não exige o módulo ligado
(`settings:connection` continua valendo): é por ela que a tela decide entre o painel e o aviso de "não liberado".

### Melhor Envio (PR 8)

- `POST /api/integracoes/melhor-envio/conectar` → `200 { url }` + cookie do state · `403` · `429 { error: "Muitas tentativas. Tente de novo em alguns minutos." }` (10 por 10 min por loja) · `503`.
- `GET /api/integracoes/melhor-envio/retorno` (público, 20/min por IP) → `302` para `/painel/configuracoes?secao=integracoes&melhorenvio=<motivo>`, motivo em `conectado | conta_vazia | recusado | sessao | erro | indisponivel`.
- `GET /api/integracoes/melhor-envio` → `200 CartaoMelhorEnvio` = `{ liberado, disponivel, conexao: null | { status: "ativa" | "reautorizar", contaNome, contaEmail, temEtiqueta, primeiraPassadaFeita, ultimaConsultaEm, ultimoErro }, entreguesEm7Dias }`. Nunca traz token.
- `DELETE /api/integracoes/melhor-envio` → `200 { ok: true }`.
- `GET`/`DELETE`: `settings:connection` (`403 { error: "Sem permissão para esta ação." }`), `allowEngine: false`, `cache-control: no-store`, erro → `500` com mensagem fixa.

### Google Ads — conectar (PR A)

Spec: `docs/superpowers/specs/2026-12-20-google-ads-conectar-design.md`. Entra apagado: sem `GOOGLE_OAUTH_CLIENT_ID` e `GOOGLE_OAUTH_CLIENT_SECRET`, ou com o ID fora do formato do Google (`….apps.googleusercontent.com`), o `conectar` responde `503` (`code: "indisponivel"`) e o retorno volta com `indisponivel`; o estado e o desconectar funcionam sem elas. Tipos das respostas em `src/lib/google-ads/contrato.ts` e textos em `textos.ts` (os dois podem ser importados pela tela).

- `POST /api/integracoes/google-ads/conectar` (corpo opcional `{ chat: "<id do chat da loja>" }`) → `200 { url }` + cookie `googleads_oauth_state` (Path `/api/integracoes/google-ads`, 10 min) · `400` corpo inválido · `403` sem `settings:connection` ou loja sem o chat do site nem a Jornada liberados (`code: "chat_disabled"`) · `404` chat que não é desta loja · `429` (10 por 10 min por loja) · `503 { error, code: "indisponivel" }`. A tela do Google pede para escolher a conta (`prompt=select_account consent`).
- `GET /api/integracoes/google-ads/retorno` (público, 20/min por IP) → sempre `302`, apagando o cookie: com chat para `/painel/chat-do-site/<id>?aba=instalar&googleads=<motivo>`, sem chat para `/painel/configuracoes?secao=integracoes&googleads=<motivo>`; motivo em `conectado | recusado | faltou_permissao | sessao | erro | indisponivel`. Autentica por state + cookie; nada da query vira destino. Recusar na tela do Google volta ao chat de origem quando state e cookie conferem.
- `GET /api/integracoes/google-ads` → `200 { disponivel, conexao: null | { status: "ativa" | "reautorizar", email, conta: { id, nome } | null, conectadaPorMim, leGasto, contasComListas } }`. `leGasto`: Resultados lê gasto e palavras por ela; `contasComListas`: as contas em que a loja já tem lista de clientes (`null` = não deu para ler). Nunca traz token. Quem pode editar o chat (`campaign:edit`), com o chat ou a Jornada liberados.
- `DELETE /api/integracoes/google-ads` → `200 { ok: true }`; apaga a linha e revoga no Google (melhor esforço) só se nenhuma outra loja usa o mesmo login. `settings:connection`; não exige o chat liberado.

Contas, ação de conversão e envio (PR B). Erro: `{ error, code, detalhe? }` (`ErroDoGoogleAds`); `error` já é o texto da tela. Códigos: `indisponivel` 503 · `acesso_pendente` 503 · `sem_conexao` 409 · `reautorizar` 409 · `outra_pessoa` 403 · `sem_conta` 409 · `conta_invalida` 422 · `google` 502 (`detalhe` = código do Google ou `HTTP <status>`).

- `GET /api/integracoes/google-ads/contas` → `200 { contas: [{ id, nome, viaGerente }], truncado }`. `settings:connection` + chat ou Jornada liberados (`403 chat_disabled`) + ser quem conectou (`403 outra_pessoa`). `429 { error }` acima de 6 por minuto por loja.
- `PUT /api/integracoes/google-ads/conta` (`{ conta, viaGerente? }`, ids de 10 dígitos) → `200 { conta: { id, nome } }`. Mesmas guardas. `400` corpo inválido · `422 conta_invalida` (o login não alcança, ou é gerente) · `429` acima de 10 por minuto por loja.
- `POST /api/chat-do-site/[id]/google-ads/ativar` (sem corpo) → `200 { googleAds: { conta, conversao }, rev, acao: { id, nome, criada } }`; cria ou reaproveita a ação `Girumo: conversa do chat` (importação por clique, secundária) e grava nos ajustes do chat. Quem edita o chat · `404` chat · `409` `sem_conexao` | `reautorizar` | `sem_conta` | `rev` · `429` acima de 6 por minuto por loja.
- `POST …/google-ads/teste`: resultado novo `reautorizar` ("O Google pediu para conectar de novo."). Quando a conta do chat é a conectada pela loja, o teste e o envio usam a autorização dela, e `sem_acesso` diz "O Google recusou o acesso. Confira se a conta escolhida é a certa ou conecte de novo."
- `allowEngine: false`, `cache-control: no-store`, erro → `500` com mensagem fixa.

### Página pública (PR 3)

`GET/POST /rastreio/[slug]` (busca), `GET /rastreio/[slug]/[token]` (um pedido) e
`POST /rastreio/[slug]/[token]/parar` — no domínio do lojista, sem o `[slug]`.
- HTML com `x-robots-tag: noindex`, `cache-control: private, no-store` e CSP com nonce
- loja sem o Rastreio ligado → `404`
- textos fixos do índice; `429` acima de 5/min ou 20/h por IP + loja
- o token mostra um pedido só; token desconhecido → `404` com a busca
- parar avisos só por `POST` (`303`); `GET` no `/parar` → `405` sem gravar; nunca escreve em `optouts`

## Chat do site: API pública (PR 3) — 06/12/2026

As três rotas que a conversa do chat chama de dentro do iframe, na mesma origem (`lib/chat/api-publica.ts`). Sem
sessão e sem CORS. `POST`, JSON de até 8 KB, zod estrito (chave a mais → `400`), `cache-control: no-store`. O
`Origin` tem de ser o do próprio pedido. Classificadas `public-rate-limited` com path exato: nenhuma outra rota de
`/api/chat/` é pública.

Erro é sempre `{ error: "<código>" }`. Comuns às três: `400 corpo` · `403 origem` · `413 corpo` · `429 limite` ·
`500 erro` · `503 indisponivel` (sem Supabase). O `429` do teto por IP sai do middleware com outro corpo
(`{ error: "Muitas tentativas. Aguarde 1 minuto." }`): quem chama decide pelo status.

O servidor refaz o caminho: anda no roteiro da versão que a visita viu, com as respostas do corpo, e ignora o que
não está nesse caminho. Nome, número, e-mail e texto livre só entram no `concluir`.

### POST /api/chat/sessao (30/min por IP · 20 em 10 min por pessoa e por chat · 1.200/h por chat)

A primeira resposta da visita. Abre a conversa em `chat_sessions`.

```jsonc
{ "chat": "gw_…", "token": "…", "escolhas": { "p1": "loja" }, "campos": ["n1"],
  "origem": { "pagina": "https://…", "entrada": "https://…", "referrer": "https://…",
              "utm": { "source": null, "medium": null, "campaign": null, "content": null, "term": null },
              "fbclid": null, "gclid": null, "fbc": null, "fbp": null },
  "contexto": "Kit Verão", "site": "https://loja-exemplo.com.br", "hp": "" }
// 200
{ "sessao": "<uuid>", "evento": "<uuid>", "estado": "aberta" }   // ou "desqualificado"
```

- `campos` é a lista dos ids por onde a pessoa já passou, preenchendo ou pulando, sem valor. `contexto`, `site` e
  `hp` são opcionais; `origem` leva as oito chaves, e `utm` as cinco.
- Valor de `origem` que não serve é gravado como `null`, sem recusar o pedido: URL que não é `http(s)` ou passa de
  2.048, `fbc`/`fbp` fora do formato do Meta. UTM é cortada em 200 e `contexto` em 120.
- `origem.pagina`, `entrada` e `referrer` são gravados sem query string, sem fragmento e sem usuário/senha; UTMs, `fbclid` e
  `gclid` chegam em campos próprios.
- `evento` é o `event_id` do Lead: o mesmo no pixel do navegador e no CAPI.
- `hp` (campo-isca) preenchido → `200` com uma sessão que não existe; nada é gravado.
- `401 token` (inválido, vencido ou de outro chat) · `403 site` (`site` fora dos domínios do chat; `null` = aberto
  direto, sem iframe) · `404 chat` (pausado, apagado, loja sem o chat liberado, ou versão do token que não existe
  mais) · `409 incompleto` (roteiro que não fecha) · `400 corpo` também quando nenhuma resposta está no caminho.

### POST /api/chat/passo (120/min por IP · 80 por 30 min por sessão)

As respostas seguintes e os avisos de clique e de pixel. Serve para `sendBeacon` e `fetch` com `keepalive`.

```jsonc
{ "sessao": "<uuid>", "escolhas": { "p1": "loja" }, "campos": ["n1", "n7"], "evento": "whatsapp" }
// 200
{ "estado": "aberta" }   // "desqualificado" | "qualificado"
```

- `evento` é opcional (`whatsapp` | `pixel`) e só carimba sessão já qualificada, uma vez por coluna
  (`whatsapp_clicked_at`, `pixel_fired_at`).
- Caminho que chega num fim desqualificado fecha a sessão com `end_node` e `reason`. Sessão fechada não muda mais:
  a resposta devolve o estado gravado.
- `404 sessao` · `404 chat` (chat pausado ou apagado depois de a conversa começar) · `409 incompleto`.

### POST /api/chat/concluir (10/min por IP · 5 por 10 min por pessoa e por chat)

O único pedido com dado pessoal. `campos` aqui leva os valores (até 500 caracteres cada). Valor `""` quer dizer
"pulou" e só vale em campo `opcional`: nada é guardado e o campo não entra no resumo.

```jsonc
{ "sessao": "<uuid>", "escolhas": { "p1": "loja" }, "campos": { "n1": "Ana", "n7": "(11) 90000-0000" } }
// 200
{ "estado": "qualificado", "evento": "<uuid>", "etiqueta": "quente", "codigo": "AT-Q",
  "resumo": [ { "rotulo": "Pra quê", "valor": "Tenho loja física" } ],
  "destino": { "tipo": "whatsapp", "https": "https://wa.me/55…?text=…", "deep": "whatsapp://send?phone=55…&text=…" } }
```

- `destino`: `{ tipo: "whatsapp", https, deep }` (`deep` é `null` com o deep link desligado) ·
  `{ tipo: "grupo", https, deep: null }` (o link de campanha da loja com `?cid=<capture_id>`; no domínio próprio da
  loja quando ativo) · `{ tipo: "mensagem" }` (também quando o número ou o link do destino não dá para montar).
- O número da vendedora e o link do grupo só aparecem nesta resposta.
- `200 { "estado": "desqualificado" }` quando o caminho refeito termina desqualificado ou a sessão já fechou assim:
  nada de cadastro, de Meta ou de destino.
- `409 incompleto` (o caminho não chega num fim, opção que não existe, campo obrigatório vazio, fim qualificado
  sem campo de WhatsApp) ·
  `422 { "error": "campo", "no": "n7", "motivo": "vazio" | "curto" | "longo" | "formato" }` · `404 sessao` · `404 chat`.
- Repetir o pedido devolve a mesma resposta: um cadastro (`site_captures`, `source = 'chat'`) e um Lead no Meta.
- E-mail preenchido vai para o banco só em hash (`site_captures.email_hash`, sha256 do e-mail com trim e em
  minúsculas) e para o Meta como `user_data.em`. O texto do e-mail só aparece no `resumo`.
- O Lead do servidor sai depois da resposta (`after()`), só no primeiro `concluir`, com o `evento` da sessão, e só
  quando o chat tem `pixel.servidor` ligado e a campanha dele tem pixel e token. IP e user-agent são usados na hora
  e não são gravados.

### Teste (painel)

Token com `teste: true` (30 min): `sessao` devolve `{ "sessao": "teste", "evento": "teste", "estado": … }` sem
gravar; `passo` com `"sessao": "teste"` devolve `{ "estado": "aberta" }`; `concluir` com `"sessao": "teste"` leva
também `"token"`, anda no rascunho e devolve `resumo` e `destino` (o link de grupo sem `cid`). Nenhum dos três grava
linha, gasta teto do handler ou chama o Meta.

## Aba Anúncios: segunda chave do pedido (chat do site, PR 11) — 08/12/2026

O pedido do Bling casa com o cadastro pelo telefone ou pelo e-mail em hash do contato do Bling
(`attribution_report` e `attribution_people`, migração `20261208120000_funil_segunda_chave.sql`). Campos novos,
opcionais no zod (somem enquanto a função antiga responde):

- `GET /api/resultados/anuncios` → `relatorio.total.pedidos_por_email` e `relatorio.linhas[].pedidos_por_email`:
  quantos dos `pedidos` só casaram pelo e-mail. Contam também em `pedidos`, `compradores` e `vendido`.
- `GET /api/resultados/anuncios/pessoas` (sem `lista`) → `compradores[].casou_por`: `"telefone"` | `"email"`
  (`email` quando nenhum pedido da pessoa por aquele anúncio casou pelo telefone). Nenhum hash nem e-mail sai.

## Chat do site — painel (PR 7) — 07/12/2026

Tipos em `lib/chat/painel.ts` (puro; a tela importa daqui). Guarda em `lib/chat/painel-api.ts`.

**Todas as rotas `/api/chat-do-site/*`:** `allowEngine: false`, tenant sempre o da sessão. Ler: dono, administração
e operação. Escrever: `campaign:edit`. A vendedora leva o 403 do mapa (`lib/auth/modulos.ts` não tem a rota). Loja
sem `tenant_settings.chat_enabled` → `403 { error: "O Chat do site não está liberado para esta loja.", code:
"chat_disabled" }`, menos em `status`. Id que não é uuid, que não existe ou de outra loja → `404 { error: "Chat não
encontrado." }`. Erro: `{ error, code?, campo? }` (`ErroDoChat`). Respostas `cache-control: no-store`.

- `GET /api/chat-do-site/status` → `200 { enabled: boolean }` (a casca pergunta para montar o menu).
- `GET /api/chat-do-site` → `200 { chats: ResumoDoChat[] }`, do mais novo ao mais velho, no máximo 20. `numeros` é
  `null` até o PR 10.
- `POST /api/chat-do-site` `{ modelo: "pre-atendimento-atacado" | "simples" | "em-branco", nome?: string }` → `201
  { id }`. `400 { campo: "modelo" | "nome" | "corpo" }`; `409 { code: "limite" }` com 20 chats; `429` acima de 10/min
  por loja.
- `GET /api/chat-do-site/[id]` → `200 { chat: ChatDoPainel, pendencias: Pendencia[] }` (pendências do rascunho salvo).
- `PATCH /api/chat-do-site/[id]` `{ rev, nome?, rascunho?, aparencia?, ajustes?, dominios?, campaignId?, pausado? }`
  (pelo menos um pedaço; chave desconhecida é 400) → `200 { rev }`.
  - `400 { error, campo }`: `campo` é o caminho (`rascunho.nodes.2.text`, `aparencia.cores.topo`, `dominios.1`,
    `campaignId`, `ajustes.destino.trackedLinkId`, `nome`, `rev`, `corpo`). O rascunho salva com pendência; só a
    forma é cobrada.
  - `dominios`: cada um por `normalizarDominio`, sem repetição, até 10. A resposta não devolve a lista normalizada:
    quem quer ver o resultado relê o `GET`.
  - `409 { code: "rev" }`: outra pessoa salvou; `409 { code: "nunca_publicado" }`: `pausado` em chat sem versão.
  - `413` acima de 256 KB; `429` acima de 60/min por loja.
- `DELETE /api/chat-do-site/[id]` → `200 { ok: true }`. Só rascunho nunca publicado; senão `409 { code: "publicado" }`.
- `POST /api/admin/tenants/[id]/chat` `{ enabled }` → `200 { enabled }` (admin da Girumo; log `admin.chat.liberacao`). Sai de `plan_features`: o plano não desfaz.

## Chat do site: documento e widget (PR 4) — 07/12/2026

`GET|HEAD /chat/[id]` (`lib/chat/rota-publica.ts`): o documento que o carregador põe num iframe no site do cliente.
Também abre direto. Só nos hosts do Girumo, e só no `www` (`app.` e o apex respondem 308).

- `200` publicado: HTML sem script nem estilo inline; `cache-control: public, max-age=0, s-maxage=60,
  stale-while-revalidate=300`; `x-robots-tag: noindex`; CSP própria (`cspDoChat`), em que `frame-ancestors` são os
  sites autorizados do chat (`allowed_domains`). Lista vazia = `'none'`. Sem `X-Frame-Options`.
- `404` de corpo vazio: id fora do formato, chat que não existe, rascunho, pausado, loja sem `chat_enabled`, host de
  lojista. Mesmo cache, `frame-ancestors 'none'`.
- `?teste=<token>`: mostra o rascunho, `cache-control: private, no-store`, `frame-ancestors 'self'
  https://app.girumo.com.br`. Token inválido, vencido, de outro chat ou que não é de teste → `404` (nunca o
  publicado). O documento devolve o mesmo token, sem renovar: a prévia vence quando o painel marcou.
- `503` de texto quando a store lança; `no-store`.
- O bloco `gw-dados` (`DadosDoChat`, `lib/chat/tipos.ts`) leva roteiro, aparência e o token das rotas. Do destino
  vai só o tipo: o número da vendedora e o link do grupo só saem no `concluir`.

Arquivos do widget, estáticos em `public/chat/`, gerados por `npm run chat:build` e commitados: `/chat/w.js`
(carregador, 10 min de cache) e `/chat/c.js` com `/chat/c.css` (conversa, um ano de cache, sempre pedidos com
`?v=<VERSAO_DO_WIDGET>`). As mensagens entre os dois estão em `lib/chat/widget/mensagens.ts`.
O `w.js` leva dentro a etiqueta da Jornada (`system/jornada/J4.md`).

## Chat do site — publicar e conversa de teste (PR 8) — 07/12/2026

Mesma guarda e mesmos erros das rotas do PR 7 (`lojaDoChatNoPainel`: 403 da vendedora, 403 `chat_disabled`, 404
`{ error: "Chat não encontrado." }` para id fora do formato, inexistente ou de outra loja). Respostas `no-store`.
Tipos em `lib/chat/publicar.ts`.

- `POST /api/chat-do-site/[id]/publicar` `{ rev }` (estrito, até 1 KB; escrever: `campaign:edit`) → `200 { versao,
  rev, nova }`. Publica o rascunho **salvo** (a tela salva antes). `nova: false` = o rascunho é igual à versão no
  ar: nada gravado, `versao` e `rev` são os de agora.
  - `422 { error, code: "pendencias", pendencias: Pendencia[] }`: pendência de nível `erro` do roteiro
    (`pendenciasDoRoteiro`) ou dos ajustes (`destino-whatsapp`, `destino-grupo`); `sem-site` é aviso e não barra.
  - `409 { code: "rev" }`: outra pessoa salvou. O `rev` é conferido também dentro da RPC `chat_publicar`
    (`p_rev`), sob a trava de linha: um salvar entre a leitura e a publicação dá `rev_conflito` → 409, sem
    gravar nada (08/12). `400 { campo: "rev" }`: corpo fora do formato ou acima de 1 KB
    (lido com `textoAte`). `429` acima de 10/min por loja.
  - Versão nova chama `esquecerChat(publicId)`.
- `POST /api/chat-do-site/[id]/teste` (sem corpo; ler) → `200 { url }`, com `url =
  https://www.girumo.com.br/chat/<publicId>?teste=<token>` (origem de `getPublicSiteUrl()`), token `teste: true`
  de 30 min (PR 3), que **não se renova**: o documento `/chat/<id>` devolve o mesmo token (PR 4, desvio 13), então
  os 30 min valem para a conversa de teste inteira. Abre o rascunho salvo; nada é gravado. `429` acima de 30/min
  por loja.

## Chat do site — conversas (PR 10) — 2026-12-08

Rotas do painel, atrás de `lojaDoChatNoPainel(req, "ler")` (`lib/chat/painel-api.ts`): sessão do painel, a vendedora
leva o 403 do mapa, loja sem `chat_enabled` leva `403 { error, code: "chat_disabled" }`. Id fora do formato ou chat
de outra loja → `404 { error: "Chat não encontrado." }`, antes de ler qualquer conversa. Respostas `no-store`. Tipos em
`lib/chat/conversas.ts`. Nome e número só de conversa `qualificado`; desqualificada e largada nunca trazem contato.

`GET /api/chat-do-site` (PR 7) — `numeros` passa a vir preenchido nos chats já publicados:
`{ conversas, qualificados, ultimaConversa }` dos últimos 7 dias (contando hoje, em Brasília); `ultimaConversa` é a
mais recente de sempre. Rascunho nunca publicado, ou falha na leitura dos números: `null`.

`POST /api/chat-do-site/[id]/conversas` — corpo (todas opcionais, chave a mais → `400 { error: "Filtro inválido." }`,
até 4.096 caracteres):
`{ periodo: "hoje"|"7d"|"30d"|"90d" = "7d", situacao: "qualificado"|"desqualificado"|"largou" = "qualificado",
etiqueta: string|null, anuncio: { campanha, conjunto, anuncio: string|null } | null, pedido: "todos"|"com"|"sem",
cursor: { em: <created_at>, id: <uuid> } | null }`. `etiqueta` e `pedido` só valem com `qualificado`. "Largou" =
`aberta` sem mudança há mais de 30 min. → `200 RespostaDasConversas`:
`{ contadores: { qualificados, desqualificados, largaram } | null, opcoes: { etiquetas, anuncios } | null,
linhas: LinhaDaConversa[], cursor: CursorDasConversas | null, atualizadoEm }`. Com `cursor` no corpo, `contadores` e
`opcoes` vêm `null`. `linhas[].lead` = `{ nome: "Ana E.", telefone: "(11) 9••••-0000" }` ou `null`; `pedido` =
`{ valor: "R$ 2.310", quando: "pedido no dia seguinte" }` ou `null`. A página pode ter mais ou menos de 50 linhas com
o filtro de pedido; acabou quando `cursor` é `null`. 429 acima de 60/min por loja.

`GET /api/chat-do-site/[id]/conversas/[sessao]` → `200 { conversa: DetalheDaConversa }`: `lead` (com o número
inteiro e `chamar` = `https://wa.me/<dígitos>`) e `email` (`"deu"` | `"pulou"`; o texto não existe no banco) só na
qualificada; `respostas` pelo `label` do roteiro da versão da sessão; `origem` com o caminho da página de entrada (sem
query) e `cliqueDoMeta`; `linhaDoTempo`; `pedido`. Sessão inexistente ou de outro chat → `404 { error: "Conversa não
encontrada." }`. 429 acima de 120/min.

`POST /api/chat-do-site/[id]/conversas/planilha` — mesmo corpo (`situacao` e `cursor` ignorados) → `200 text/csv;
charset=utf-8`, `content-disposition: attachment; filename="conversas-do-chat-<AAAA-MM-DD>.csv"`. Só qualificados;
UTF-8 com BOM, `;`, CRLF; colunas `Quando;Nome;WhatsApp;E-mail;Etiqueta;Campanha;Conjunto;Anúncio;Pedido no
Bling;Dias até o pedido;Respostas`; célula que começa com `= + - @` ganha `'`. Até 2.000 linhas (as mais novas); passou,
cabeçalho `x-planilha-cortada: sim`. 429 acima de 6/min.

### GET /api/chat-do-site/[id]/instalacao

Panel only (`lojaDoChatNoPainel(req, "ler")`: owner, admin, operator; seller gets the module map 403). Read-only.

- 200 `RespostaDaInstalacao` (`lib/chat/instalar.ts`), `cache-control: no-store`:
  - `sites: { dominio: string; ultimaConversa: string | null }[]` — one per `allowed_domains` entry, in order; `ultimaConversa` is the `created_at` of the newest `chat_sessions` row of this chat whose `embed_origin` is the site with or without `www.`.
  - `campanhasComPixel: { id: string; nome: string }[]` — store campaigns with Meta pixel and CAPI token.
  - `links: { id: string; campanhaId: string; nome: string; mandaLeadNoLink: boolean }[]` — campaign master links (`/r/<campaign slug>`); `mandaLeadNoLink` = the link click already fires Lead.
- 404 `{ error: "Chat não encontrado." }` — id of another store, unknown or malformed (checked before any other read).
- 403 `{ error, code: "chat_disabled" }` — module off.

## Jornada: coletor (J3) — 24/12/2026

Rotas da etiqueta da Jornada (`lib/jornada/coletor.ts`), chamadas do site da loja. Públicas, fora do middleware no host
da Girumo e liberadas no domínio do lojista: o teto mora no handler. Contrato da série em
`docs/superpowers/plans/2026-12-23-jornada-00-indice.md`, "Coletor (J3)".

`POST /api/p/j` e `POST /api/p/j/contato` respondem **sempre** `204`, corpo vazio, `cache-control: no-store`, aceitando ou
recusando. Corpo `text/plain` com JSON, até 8.192 bytes, estrito (chave a mais recusa tudo). Antes da resposta só se
decide robô, tamanho e formato (chave fora do cache: 120/min por IP); em `after()`, nesta ordem: loja pela chave (`gs_` ou `gw_`) e ligada, `Origin`, teto,
gravação. `Origin` aceito: `https://` + site de `journey_sites.allowed_domains` ou de um chat da loja (com o par `www.`),
domínio próprio ativo, ou o host público da Girumo; `null`, `http`, porta e subdomínio não listado são recusados.

- `POST /api/p/j`: `Pacote` (`lib/jornada/pacote.ts`). 60/min por IP e loja, 3.000/min por loja. Evento de host que não é
  da loja é jogado fora; sem nenhum evento da loja, nada é gravado. Referrer da loja ou do pagamento não vira origem.
  E-mail em rótulo, produto e UTM, e telefone e CPF em rótulo, viram `:id`.
- `POST /api/p/j/contato`: `PacoteDeContato`, `{ v:1, k, g, s, c, cv?, o?, i, h, p, t?, m?, n? }`
  (`cv` e `o` como no `Pacote`; `o` evita perder a origem se o contato chegar antes do primeiro pacote). 6/min por IP e loja, 300/min por loja,
  5/h por telefone. Só página
  com `journey_pages.form = 'ligado'`. Telefone ou e-mail inválido é ignorado. Com telefone grava `site_captures`
  (`source = 'form'`, `event_id = i`); só com e-mail, identifica sem linha. O nome não é guardado. `fbclid`,
  `fbc` e `fbp` só entram na linha se o consentimento deixa (com o aviso ligado, `c: 1` com `cv`; "só medir", nunca): o
  Purchase do Bling os manda ao Meta.
- `GET /api/p/j/c/<chave>`: `access-control-allow-origin: *`, `s-maxage=300`. `{ ligado: true, loja, dominios, aviso:
  null | { versao, texto, link }, forms, checkout }`. Chave torta, desconhecida ou de loja desligada: `{ "ligado": false }`.
  Falha nossa ou mais de 120/min por IP fora da CDN: o mesmo corpo, com `no-store`.

`POST /api/admin/tenants/[id]/jornada` `{ enabled }` → `200 { enabled }` (admin da Girumo; log `admin.jornada.liberacao`). Sai de `plan_features`: o plano não desfaz.
Leva até 10 minutos para valer nos sites.

## Páginas prontas: liberação por loja (Jornada, M1) — 24/12/2026

- `POST /api/admin/tenants/[id]/site` `{ enabled }` → `200 { enabled }` (admin da Girumo; log `admin.site.liberacao`).
  Grava `tenant_settings.site_enabled`. `400` corpo inválido, `401` sem admin, `404` loja que não existe.
- Desde 24/12/2026 está ligada em todas as lojas, e loja nova nasce com ela: as três portas que criam loja (cadastro por
  senha, entrada com o Google e admin) chamam `liberarPaginasDaLojaNova`. A coluna continua nascendo `false` no banco.

## Loja encerrada: prazo de 90 dias — 25/12/2026

Spec: `docs/superpowers/specs/2026-12-25-exclusao-de-loja-encerrada-design.md`. `organizations.closed_at` é do banco (trigger):
nenhuma rota grava. Os 90 dias contam dela (`lib/encerramento/prazo.ts`).

- `GET /api/cron/encerramentos` (uma vez por dia, `isCronAuthorized`) → `200 { ok: true, vencidas, aVencer, comPlano,
  avisosNovos, email, semToque, acessosApagados, paradas, acessosVencidos, montagens }` · `401` · `500 { error: "falhou" }`. Avisa
  no sino do admin (`admin_alerts`, uma vez por loja e por semana) e por e-mail. A encerrada com um plano valendo só conta em
  `comPlano`: o aviso diz para reativar ou tirar o plano. `semToque` é `null` com a chave desligada, e então nenhuma loja é apagada;
  ligada, é `{ lojas, ficaram }`, o que a rotina apagou sozinha. As que `ficaram`, por falha ou por falta de tempo, vão para o
  sino com o motivo. `acessosApagados`: os registros de acesso com mais de 184 dias que saíram, de todas as lojas, com a chave
  ligada ou não. `paradas` e `acessosVencidos` são o que ainda espera alguém depois dela, e vão para o sino uma vez por semana: as
  exclusões que não terminaram, contando a de loja já apagada em que apareceu dado depois, e os registros de acesso que ela já
  devia ter apagado (mais de 186 dias; o normal é zero). Dá `500` também quando não leu a chave (e então nenhuma loja saiu), quando
  não apagou os registros vencidos ou quando o sino não guardou um aviso da rotina (e as lojas já saíram).
  Ao lado, sem um segurar o outro, passa pelas montagens do G: `montagens` é `{ avisadas, encerradas, erros }`, e com `erros` a
  resposta inteira vem com `500`.
- `POST /api/admin/encerramentos/chave` `{ ligada: boolean }` → `200 { success: true, message }` · `400` · `401` · `500`. A chave
  "apagar sem o toque" (`store_deletion_settings`), com quem mudou e quando.
- `POST /api/admin/encerramentos/acessos` → `200 { success: true, message }` · `401` · `500`. Apaga os registros de acesso com mais
  de 6 meses (184 dias), para quando a rotina não conseguiu.
- `DELETE /api/auth/account`: antes de tudo, completa os registros de acesso do login em `access_records` com o que só a sessão
  aberta e o aceite dos termos têm, mais o acesso de agora. Se falhar, `500`
  e nada muda. Encerra toda loja em que só este login é dono. A que tem outro dono segue
  inteira, e a que já estava suspensa continua suspensa.
- `POST /api/admin/tenants/[id]/actions` `{ action: "delete", nome, ativa }` → `200 { success: true, message, faltou }` (admin da
  Girumo). Apaga a loja inteira por `lib/encerramento/apagar-loja.ts`, o único caminho que apaga uma loja. `nome` é o nome da
  loja digitado, conferido no servidor. `ativa`: a tela mostrava a loja ativa; ausente vale como não. `faltou`: algum parceiro
  que não trava não respondeu, e `message` diz qual conferir por lá. Recusas, sempre `{ error }`: `400` nome diferente · `404`
  loja que não existe · `409` não pode sair, ou ainda não (plano valendo, assinatura viva no Stripe, loja do sistema, número
  oficial que acabou de sair, tabela nova sem destino, ativa sem a tela saber, reativada ou assinada no meio) · `502` parou, e
  tentar de novo continua de onde parou. Toda recusa diz se algo já saiu, e qual parceiro conferir.
- `{ action: "activate" }` na mesma rota: `404` se a loja já saiu, `409` se começou a ser apagada. Quem recusa é o banco
  (`EN002`), por qualquer caminho que a tente pôr em `active`.
- `POST /api/admin/tenants/bulk` só tem `suspend` e `activate`: apagar em massa saiu. Reativar vai uma por uma: se alguma for
  recusada, `409 { error, affected }`, e as outras voltaram.
- Encerrar uma loja (suspender, uma ou várias, ou o dono apagar a conta) cancela também o plano que não tem assinatura no Stripe.
  Suspender avisa em `message` quando era um plano dado à mão: reativar não o traz de volta.
- Tabela nova com `tenant_id` entra em `lib/encerramento/destinos.ts`, senão o botão recusa e o CI reprova.

## Registros de acesso — 26/12/2026

Spec: `docs/superpowers/specs/2026-12-26-registros-de-acesso-design.md`. IP, data e hora em `access_records`, por 6 meses. Nenhuma
resposta mudou: sem registro, a rota responde igual e o motivo vai para o log.

- `POST /api/auth/login`, `/api/auth/signup` e `/api/auth/oauth-complete` gravam a entrada antes de responder (até 3 s). Rota nova
  que abrir sessão chama `abrirSessao` (`lib/auth/abrir-sessao.ts`): grava o cookie e a entrada, e tira o `dz_impersonate`.
- `getTenantContext`, `getAdminContext` e `findMembershipTenantId` gravam o uso com a sessão aberta, um por pessoa, IP e dia, depois
  da resposta. Rota nova que conferir a sessão passa por um deles.
- O cookie `dz_session` leva em `imp` o código do admin da Girumo que usa no lugar da pessoa (`impersonatedBy`, em `SessionClaims` e
  `TenantContext`), e em `ten` a loja da troca: o registro é dele, e não dela. Com `imp`, `getAdminContext`
  recusa (`401`), mesmo que a pessoa também seja admin: é preciso encerrar a troca antes. Com `imp` o cookie vale 2 horas, cobradas no
  servidor (`parseSession`); sem ele, 30 dias.
- Durante a troca, `getTenantContext` e `findMembershipTenantId` usam a pessoa e a loja da troca: o token de quem a começou e o
  `x-tenant-id` não contam. Troca encerrada, vencida ou sem `ten` responde `401`, e não a loja do admin. O token de outra pessoa
  continua valendo por ela.
- No navegador, `authenticatedFetch` não manda o token nem a loja enquanto houver a marca `hubflow_impersonating`
  (`lib/supabase/troca-no-navegador.ts`). Porta de entrada nova tira a marca (`setImpersonating(false)`).
- `TenantContext` e `RouteTenantContext` trazem dois campos: `authUserId` é a pessoa (papel, limite, o que ela vê e edita, conexões)
  e `actorUserId` é quem fez de verdade (o admin na troca, a própria pessoa fora dela). Coluna de autoria (`logs.actor_user_id`,
  `created_by`, `invited_by`, `published_by`…) grava `actorUserId`; a exceção é `orders.created_by`, que diz de quem é a venda.
  `lib/auth/autoria-com-actor.test.ts` reprova leitura nova de `authUserId` sem motivo.
- `POST /api/admin/impersonate` com `userId` de quem não tem adesão aceita na loja responde `404`. O começo é gravado em `logs` antes
  de qualquer cookie: se não gravar, responde `503 { error }` e a troca não abre.
- O começo (`admin.impersonate.start`), o fim (`…end`) e a recusa (`…revoked`) ficam em `logs` na loja da troca; o motivo
  da recusa vai só para o log do servidor. O fim que não grava
  não prende o admin: ele volta, ou sai, do mesmo jeito.
- O fim é gravado nas duas saídas: "Voltar ao Admin" e "Sair da conta", esta com `metadata.via: "sair"`. Começo sem fim, nas primeiras
  2 horas, pode ser uma troca ainda aberta. Depois disso, ela acabou de outro jeito: pelo prazo, pela sessão encerrada em outro
  aparelho, porque alguém entrou por cima dela no mesmo navegador ou porque quem a começou deixou de ser admin. Se o banco recusou a
  linha do fim, o motivo está no log do servidor.
- Na troca, `POST /api/testimonials` responde `403 { error }`: o depoimento é da pessoa.
- Na troca, `PATCH /api/auth/account` com e-mail ou senha e `DELETE /api/auth/account` respondem `403 { error }`. O nome pode.
- Na troca, todo pedido a `/api/billing/*` que não seja `GET` ou `HEAD` responde `403 { error }`, antes do Stripe e do banco; as leituras
  continuam. A regra mora em `getTenantContext` (`lib/billing/trava-na-troca.ts`): rota nova de cobrança que passa por ele já nasce
  travada, e `api/billing/na-troca.test.ts` reprova a que não passar.
- A sessão com `imp` é dos dois: cai quando a pessoa encerra as sessões dela, quando o admin encerra as dele e quando ele deixa de
  ser admin; se o banco não responder se ele é admin, cai também (`isSessionEnded`,
  em `lib/auth/session-revocation-store.ts`; leitor novo do `dz_session` passa por ele).
- `POST /api/auth/logout` responde `200` e apaga `dz_session` e `dz_impersonate`, com ou sem sessão. Com `imp`, encerra as sessões
  do admin, e não as da pessoa. Grava `admin.impersonate.end` na loja da troca, uma vez por troca; fora dela,
  nada em `logs`. Um cookie já encerrado só é apagado: não encerra as sessões abertas depois nem grava o fim de novo.
- O `401` de `getTenantContext` por sessão encerrada também apaga os dois cookies.
- `DELETE /api/admin/impersonate` responde `403 { error, redirectTo: "/login" }` e apaga os dois cookies quando quem começou a troca
  não é mais admin ou encerrou as sessões dele depois do início. Se a sessão deste navegador não é a da troca que ele começou,
  `403 { error, redirectTo: "/painel" }`, e só o `dz_impersonate` sai. `GET /api/admin/impersonate/status` só responde
  `impersonating: true` na mesma condição (`lib/admin/current-impersonation.ts`).
