# Chat do site — PR 7: Painel (liberação, menu, API do painel, lista e criar por modelo) (plano de implementação)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O admin da Girumo liga o Chat do site loja a loja. Com ele ligado, dono, administração e operação veem o item "Chat do site" no menu, a lista dos chats da loja e os três modelos; "Usar este modelo" cria um rascunho e abre a casca do editor, com as quatro abas ainda vazias. As abas ganham conteúdo nos PRs 8, 9 e 10.

**Architecture:** Duas Partes, um PR cada. A Parte 1 é a lane Banco/API: a flag `chat_enabled` (`getChatEnabled`/`setChatEnabled`), a rota de admin, as cinco funções novas em `lib/stores/chat-flows.ts` (todas com `tenant_id`), a validação pura do `PATCH` (`lib/chat/painel-patch.ts`, com os schemas do PR 2), a guarda das rotas (`lib/chat/painel-api.ts`: sessão, permissão, liberação) e as rotas `/api/chat-do-site`. A Parte 2 é a lane Frontend+UI: `Liberacao "chat"`, a casca pergunta `GET /api/chat-do-site/status`, o item de menu, a tela da lista e a casca do editor. O editor tem um estado só (`useEditorDoChat`): a versão salva com `rev`, a edição local, `salvar()` que manda só os pedaços que mudaram. Cada aba é um arquivo próprio que recebe `PropsDaAba`; os PRs 8, 9 e 10 trocam o arquivo da aba deles e não tocam em arquivo comum.

**Tech Stack:** Next 15.5 (route handlers com `params` em `Promise`, páginas cliente com `useParams`), Supabase (service-role, PostgREST), zod 4, `tsx --test` (node:test) com PostgREST falso, `renderToStaticMarkup` nos testes de componente, Playwright só no registro das rotas novas.

**Spec:** `docs/superpowers/specs/2026-12-06-chat-do-site-e-modelos-design.md` (seção "Painel").
**Índice:** `docs/superpowers/plans/2026-12-06-chat-do-site-00-indice.md`. Contrato, Global Constraints e Review Focus do índice valem aqui.
**Mockup:** quadros `Painel-lista` (lista e modelos) e o cabeçalho com abas de `Editor-lista` (link no índice). Valem a estrutura e os textos, que estão transcritos nas tasks; o CSS do mockup não entra, a tela usa as classes do painel (`pn-card`, `pn-chip`, `pn-skeleton`, Tailwind). O nome da loja e os números do mockup não entram em código nem em teste.

## Partes (um PR cada, em ordem)

| Parte | Branch | Entrega | Depende de |
|---|---|---|---|
| 1 · Liberação, store e API | `feat/chat-pr7-painel-p1` | flag, rota e controle do admin, store, validação do `PATCH`, guarda, rotas `/api/chat-do-site`, contrato | PRs 1, 2 e 3 em `main` |
| 2 · Menu e telas | `feat/chat-pr7-painel-p2` | `Liberacao "chat"`, casca, item de menu, lista, criar por modelo, casca do editor com as abas vazias, registros do e2e | Parte 1 em `main` |

Os PRs 8, 9 e 10 dependem da Parte 2 em `main`.

## Constantes deste PR (exatas)

| Nome | Valor | Onde |
|---|---|---|
| `CHAT_DISABLED` | `{ error: "O Chat do site não está liberado para esta loja.", code: "chat_disabled" }` (403) | `lib/chat/painel-api.ts` |
| `MAX_CHATS_POR_LOJA` | `20` | `lib/chat/painel.ts` |
| `MAX_DOMINIOS` | `10` (o mesmo teto do CHECK `chat_flows_dominios_limite`) | `lib/chat/painel.ts` |
| `NOME_MAX` | `80` (o CHECK de `chat_flows.name`) | `lib/chat/painel.ts` |
| `CORPO_MAX` | `256 * 1024` bytes de texto no corpo do `PATCH` | `lib/chat/painel-patch.ts` |
| `TENTATIVAS_DE_ID` | `5` inserts antes de desistir do id público | `lib/stores/chat-flows.ts` |
| Tetos por loja (60 s) | `chat-criar` 10, `chat-salvar` 60, `chat-excluir` 10 | rotas |
| `ABAS_DO_CHAT` | `["roteiro", "aparencia", "instalar", "conversas"]`, padrão `roteiro` | `lib/chat/painel.ts` |
| Permissão | ler: dono, administração e operação (a vendedora para no mapa de `lib/auth/modulos.ts`, que não ganha `/api/chat-do-site`); escrever: `campaign:edit` | `lib/chat/painel-api.ts` |

Mensagens (exatas):

| Situação | Status | Corpo |
|---|---|---|
| Loja sem `chat_enabled` | 403 | `CHAT_DISABLED` |
| Papel sem `campaign:edit` numa escrita | 403 | texto puro `Sem permissão para esta ação.` (o de `assertPermission`) |
| Id que não é uuid, chat que não existe ou é de outra loja | 404 | `{ error: "Chat não encontrado." }` |
| `rev` velho | 409 | `{ error: "Outra pessoa salvou antes. Recarregue pra ver a versão nova.", code: "rev" }` |
| Pausar ou retomar chat nunca publicado | 409 | `{ error: "Publique o chat antes de pausar.", code: "nunca_publicado" }` |
| Excluir chat que já foi publicado | 409 | `{ error: "Chat que já foi publicado não pode ser apagado. Pause o chat.", code: "publicado" }` |
| Loja com 20 chats | 409 | `{ error: "Você chegou ao limite de 20 chats. Apague um rascunho para criar outro.", code: "limite" }` |
| Corpo fora do formato | 400 | `{ error, campo }` (`campo` = caminho: `corpo`, `rev`, `nome`, `rascunho.nodes.2.text`, `dominios.1`, `campaignId`, `ajustes.destino.trackedLinkId`) |
| Corpo acima de `CORPO_MAX` | 413 | `{ error: "Pedido grande demais." }` |
| Teto por loja | 429 | `{ error: "Muitas tentativas. Espere um minuto." }` (o `limiteDaLoja` do bio) |

## Review Focus deste PR

Do Review Focus do índice cai aqui o item 5 (**outra loja**). Com ele, o que este PR precisa provar:

1. **Outra loja:** toda função nova da store recebe `tenantId` e filtra `.eq("tenant_id", …)`; id de chat de outra loja responde 404 em `GET`, `PATCH` e `DELETE`, sem escrita. `campaignId` e `ajustes.destino.trackedLinkId` de outra loja → 400 sem escrita. Tasks 4, 7 e 8.
2. **Trava por `rev`:** `PATCH` com `rev` velho → 409 sem gravar, e o `UPDATE` leva `rev=eq.<lido>` (a conferência antes do update não basta em corrida). Tasks 4 e 8.
3. **Situação:** o `PATCH` só alterna `published` ↔ `paused`, e só com `published_version` não nulo; nunca grava `draft` nem `published` num chat sem versão. Task 8.
4. **Excluir:** só rascunho nunca publicado; o `DELETE` leva `status=eq.draft` e `published_version=is.null` no próprio comando. Tasks 4 e 8.
5. **Sites autorizados:** normalizados por `normalizarDominio`, sem repetição, no máximo 10; um inválido recusa o pedido inteiro. Task 3.
6. **Vendedora e módulo desligado:** a vendedora leva o 403 do mapa em toda rota; loja desligada leva 403 `chat_disabled` (menos `status`), sem ler `chat_flows`; sem item de menu. Tasks 6, 7, 8 e 9.
7. **Cache da visita:** todo `PATCH` e `DELETE` que gravou chama `esquecerChat(publicId)`. Task 8.

## Antes de começar (cada Parte)

PowerShell, na raiz do checkout principal:

```powershell
git fetch origin main
git log HEAD..origin/main --oneline | Measure-Object -Line
git ls-tree --name-only origin/main apps/web/src/lib/chat/tipos.ts apps/web/src/lib/chat/schema.ts apps/web/src/lib/chat/validar.ts apps/web/src/lib/chat/modelos.ts apps/web/src/lib/chat/dominios.ts apps/web/src/lib/stores/chat-flows.ts
git grep -n "chat_do_site" origin/main -- deploy/supabase/apply-order.txt
git grep -n -E "export (async )?function (chatPublicado|chatParaTeste|roteiroDaVersao|esquecerChat)\(" origin/main -- apps/web/src/lib/stores/chat-flows.ts
```

Expected: os seis caminhos do `ls-tree` (PRs 2 e 3), uma linha do `apply-order.txt` com a migração do PR 1 e as quatro funções do PR 3. Faltou um, parar: este PR não começa antes dos PRs 1, 2 e 3 em `main`.

Antes da Parte 2, conferir também a Parte 1:

```powershell
git ls-tree --name-only origin/main apps/web/src/lib/chat/painel.ts apps/web/src/lib/chat/painel-api.ts apps/web/src/app/api/chat-do-site/route.ts apps/web/src/app/api/chat-do-site/status/route.ts "apps/web/src/app/api/chat-do-site/[id]/route.ts"
```

Expected: os cinco caminhos. Faltou um, parar.

Worktree (um por Parte):

```powershell
git worktree add .claude/worktrees/chat-pr7-p1 -b feat/chat-pr7-painel-p1 origin/main
git worktree add .claude/worktrees/chat-pr7-p2 -b feat/chat-pr7-painel-p2 origin/main
```

Ambiente do worktree (`node_modules` por junction, sem `.env.local`): seção "Ambiente do worktree" do índice.

**Teste de um arquivo** (de `apps/web`): `npx tsx --import ./src/test/server-only-shim.mjs --test "src/<caminho>.test.ts"`. Nas tasks, "rodar `<arquivo>`" é este comando.

**Next:** nesta instalação (Next 15.5.24) a pasta `node_modules/next/dist/docs/` não existe. O que as tasks usam foi conferido em rotas vizinhas de `main`: route handler com `ctx: { params: Promise<{ id: string }> }` (`app/api/rastreio/entregas/[id]/reenviar/route.ts`), página cliente com `useParams` (`app/painel/pages/[id]/page.tsx`) e `useSearchParams` dentro de `<Suspense>` (`app/painel/configuracoes/page.tsx`). Se a pasta de guias existir no worktree, ler `route.md` e `dynamic-routes.md` antes da Task 7.

## Arquivos

Caminhos sob `apps/web/src/`, menos onde está escrito.

| Arquivo | P | Responsabilidade |
|---|---|---|
| `lib/stores/tenant-settings.ts` (modifica) + `lib/stores/tenant-settings-chat.test.ts` | 1 | `getChatEnabled`, `setChatEnabled` |
| `app/api/admin/tenants/[id]/chat/route.ts` | 1 | `POST { enabled }`: liga e desliga `chat_enabled` |
| `components/admin/tenant-chat.tsx` | 1 | o interruptor na tela de admin da loja |
| `app/admin/tenants/[id]/page.tsx` (modifica) | 1 | lê a flag e monta o interruptor |
| `lib/chat/painel.ts` + `painel.test.ts` | 1 | tipos do painel (`ResumoDoChat`, `ChatDoPainel`, respostas das rotas), constantes, abas e os textos da lista; puro, o navegador importa |
| `lib/chat/id-publico.ts` + `id-publico.test.ts` | 1 | `gerarIdPublico()`: `gw_` + 16 de `[a-z0-9]` |
| `lib/chat/painel-patch.ts` + `painel-patch.test.ts` | 1 | `lerPatchDoChat`: o corpo do `PATCH` validado pedaço a pedaço com os schemas do PR 2; puro |
| `lib/stores/chat-flows.ts` (modifica) + `lib/stores/chat-flows-painel.test.ts` | 1 | `listarChats`, `contarChats`, `criarChat`, `chatDaLoja`, `salvarChat`, `excluirChat` |
| `lib/chat/painel-api.ts` | 1 | `lojaDoChatNoPainel`, `CHAT_DISABLED`, reexporta `resposta`, `falhou`, `limiteDaLoja` |
| `test/chat-painel-falso.ts` | 1 | PostgREST falso com estado para as rotas do painel do chat (os PRs 8, 9 e 10 reusam) |
| `app/api/chat-do-site/status/route.ts` + `route.test.ts` | 1 | `GET { enabled }` para a casca |
| `app/api/chat-do-site/route.ts` + `route.test.ts` | 1 | `GET` lista, `POST` cria por modelo |
| `app/api/chat-do-site/[id]/route.ts` + `route.test.ts` | 1 | `GET`, `PATCH`, `DELETE` |
| `apps/web/system/API_CONTRACTS.md`, `apps/web/system/NEXT.md` (modificam) | 1 | contrato e handoff para a lane Frontend+UI |
| `lib/painel-nav.ts`, `lib/painel-nav.test.ts` (modificam) | 2 | `Liberacao "chat"`, item `CHAT_DO_SITE` |
| `lib/painel/casca.ts`, `lib/painel/casca.test.ts` (modificam) | 2 | `LeituraDaCasca.chat`, `liberacoesDaCasca` |
| `components/painel/casca-context.tsx` (modifica) | 2 | a casca pergunta `GET /api/chat-do-site/status` |
| `lib/chat/editor.ts` + `editor.test.ts` | 2 | regras puras do editor: `edicaoDe`, `mudancaDe`, `resultadoDoSalvar` |
| `components/painel/chat/use-editor-do-chat.ts` | 2 | estado do editor (`EditorDoChat`): carga, `rev`, edição local, salvar, pausar |
| `components/painel/chat/abas.tsx` | 2 | `PropsDaAba`, `ABAS`, `BarraDeAbas`, `AbaEmBreve` |
| `components/painel/chat/aba-roteiro.tsx`, `aba-aparencia.tsx`, `aba-instalar.tsx`, `aba-conversas.tsx` | 2 | estado vazio de cada aba; o PR dono troca o arquivo |
| `components/painel/chat/editor.tsx` + `editor.test.ts` | 2 | casca do editor: cabeçalho, situação, salvar, abas |
| `components/painel/chat/chats.tsx` + `chats.test.ts` | 2 | lista "Seus chats" e "Começar por um modelo" |
| `app/painel/chat-do-site/page.tsx`, `app/painel/chat-do-site/[id]/page.tsx` | 2 | as duas rotas |
| `apps/web/e2e/conteudo-esperado.ts`, `apps/web/e2e/fixtures-dinamicas.ts` (modificam) | 2 | a varredura do e2e cobra declaração de toda rota nova do painel |

---

## Parte 1 — Liberação, store e API

