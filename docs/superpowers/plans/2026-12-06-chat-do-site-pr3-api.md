# Chat do site — PR 3: API pública e stores (plano de implementação)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** As três rotas que o chat chama de dentro do iframe (`POST /api/chat/sessao`, `/passo`, `/concluir`) passam a existir: a visita responde, o servidor refaz o caminho no roteiro que ela viu e só quem termina num fim qualificado vira cadastro em `site_captures`, com Lead no Meta pelo servidor.

**Architecture:** Três route handlers finos chamam `lib/chat/api-publica.ts`, que recebe banco, relógio, teto e `after()` por parâmetro (`DEPS`, molde de `lib/bio/rota-publica.ts`), para os testes rodarem sem banco. As stores (`chat-flows.ts`, `chat-sessions.ts`) falam com o Supabase pelo service-role, sempre com `tenant_id`, menos as entradas por id público e `lerSessao`. O token (`lib/chat/token.ts`) amarra as rotas ao documento que a visita recebeu. `lib/chat/lead-meta.ts` monta o Lead do CAPI com o que o Bling e o `/r/` já usam. Nenhuma tela e nenhuma migração neste PR.

**Tech Stack:** Next 15.5 (route handlers em Node, `after()` de `next/server`), Supabase/PostgREST (RPC `chat_concluir` do PR 1), zod 4 (`strictObject`), `node:crypto`, `tsx --test` (node:test) com PostgREST falso em `node:http`.

**Spec:** `docs/superpowers/specs/2026-12-06-chat-do-site-e-modelos-design.md` (fase 1: motor, dados, eventos no Meta, segurança da superfície pública).
**Índice:** `docs/superpowers/plans/2026-12-06-chat-do-site-00-indice.md`. Contrato, Global Constraints e Review Focus do índice valem aqui. Este plano não repete o contrato: as seções "Stores", "API pública" e "Deep link" de lá são a especificação.
**Revisão de segurança:** agente `Security Engineer` sobre `git diff origin/main...HEAD` antes do merge (índice, "Fechamento de cada PR").

## Constantes deste PR (exatas)

- **Corpo:** `MAX_CORPO = 8 * 1024` bytes. Maior → `413 { "error": "corpo" }`. JSON inválido ou fora do schema → `400 { "error": "corpo" }`.
- **Erros (todos `{ "error": "<código>" }`, com `cache-control: no-store`):** `400 corpo` · `401 token` · `403 origem` (o `Origin` não é o do pedido) · `403 site` (`site` fora dos domínios autorizados) · `404 chat` · `404 sessao` · `409 incompleto` · `413 corpo` · `422 campo` (com `no` e `motivo`) · `429 limite` · `500 erro` · `503 indisponivel`.
- **Tetos no middleware (`RATE_LIMITS`, por IP, por minuto):** `/api/chat/sessao` 30 · `/api/chat/passo` 120 · `/api/chat/concluir` 10.
- **Tetos no handler (`checkRateLimit`, `true` = bloqueado):** `chat-sessao:<flowId>` 1.200 por 3.600.000 ms · `chat-passo:<sessao>` 80 por 1.800.000 ms · `chat-concluir:<hash do IP>:<flowId>` 5 por 600.000 ms. O hash é o `hashIp(req)` de `lib/pages/analytics`; sem IP, `sem-ip`.
- **Token:** domínio `girumo-chat-token.v1`, segredo `AUTH_SECRET`, carga `{ c, v, t, e }` (chat, versão, teste 0/1, validade em segundos). `VALIDADE_DO_TOKEN_MS = 86_400_000`, `VALIDADE_DO_TOKEN_DE_TESTE_MS = 1_800_000`, tamanho máximo 512.
- **Cache de `chatPublicado`:** 60.000 ms em memória, por id público, até 500 entradas, com o "não existe" guardado também.
- **Formatos do corpo:** id de nó e de opção `^[a-z0-9_]{1,24}$` (o de `LIMITES`, PR 2); sessão = uuid minúsculo ou a palavra `teste`; até 60 escolhas e 60 campos; valor de campo até 500 caracteres; `contexto` até 120; URL até 2.048; UTM até 200.
- **Sessão de teste:** `"sessao": "teste"` e `"evento": "teste"`.
- **Evento do Meta:** `event_name` `Lead`, `action_source` `website`, `custom_data.content_name` = etiqueta do fim.
- **Log:** prefixo `[chat]` (rotas) e `[chat/capi]` (Meta). Leva `tenantId` e o erro, nunca telefone, nome, e-mail, IP ou user-agent.

## Review Focus deste PR

Itens 2, 3, 4, 5 e 8 do índice.

1. **Resultado forjado (item 2).** `concluir` refaz o caminho: fim desqualificado → `200 { estado: "desqualificado" }` sem RPC, sem CAPI e sem número; opção que não existe ou campo `whatsapp` ausente → `409 incompleto`; `whatsapp` inválido → `422` com o nó. Task 7.
2. **Dado pessoal de quem não passou (item 3).** `sessao` e `passo` recusam valor de campo com 400 (zod estrito); `abrirSessao` e `registrarPasso` não têm parâmetro para valor. Tasks 3, 5 e 6.
3. **Lead em dobro (item 4).** CAPI só com `novo = true` da RPC; `concluir` repetido devolve a mesma resposta e não agenda o Meta. Tasks 4 e 7.
4. **Outra loja (item 5).** `lerSessao` entra pelo id e devolve o `tenantId`; toda gravação depois leva `.eq("tenant_id", …)`; o link do destino `grupo` é lido com o `tenant_id` do chat. Tasks 3 e 7.
5. **Abuso (item 8).** Campo-isca, corpo de 8 KB, `Origin` do próprio pedido, três tetos por IP no middleware e três no handler com o IP em hash. Tasks 5 a 8.
6. **Número da vendedora e link do grupo só no `concluir`.** `abrir` e `passo` não leem `ajustes.destino`. Tasks 5, 6 e 7.
7. **Teste não grava e não chama o Meta.** Dublês que contam chamadas. Tasks 5, 6 e 7.

**Antes de começar** (raiz do checkout principal, PowerShell):

```powershell
git fetch origin main
git ls-tree --name-only origin/main apps/web/src/lib/chat/tipos.ts apps/web/src/lib/chat/schema.ts apps/web/src/lib/chat/motor.ts apps/web/src/lib/chat/campos.ts apps/web/src/lib/chat/resumo.ts apps/web/src/lib/chat/dominios.ts
git grep -c "whatsappSendLinks" origin/main -- apps/web/src/lib/links/deep-link.ts
git grep -c "chat_do_site" origin/main -- deploy/supabase/apply-order.txt
git worktree add .claude/worktrees/chat-pr3-api -b feat/chat-pr3-api origin/main
```

Expected: o `ls-tree` lista os 6 caminhos (PR 2 em `main`), e cada `git grep -c` devolve uma linha com contagem maior que zero (`whatsappSendLinks` do PR 2 e a migração do PR 1 no `apply-order`). Faltou um, parar. `node_modules` por junction (índice, "Ambiente do worktree"). Os comandos de teste abaixo rodam em `apps/web`.

| Arquivo | Responsabilidade |
|---|---|
| `apps/web/src/lib/chat/token.ts` (+ `token.test.ts`) | `assinarToken`, `lerToken`, as duas validades |
| `apps/web/src/lib/stores/chat-flows.ts` (+ `chat-flows.test.ts`) | `chatPublicado` (cache), `chatParaTeste`, `roteiroDaVersao`, `chatDaSessao`, `esquecerChat` |
| `apps/web/src/lib/stores/chat-sessions.ts` (+ `chat-sessions.test.ts`) | `abrirSessao`, `lerSessao`, `registrarPasso`, `marcarEvento`, `concluirSessao` (RPC), `ErroDeConclusao` |
| `apps/web/src/lib/chat/lead-meta.ts` (+ `lead-meta.test.ts`) | `eventoLeadDoChat` (puro) e `enviarLeadDoChat` (acha o pixel, envia, carimba) |
| `apps/web/src/lib/chat/api-publica.ts` (+ `api-publica.test.ts`) | os três corpos em zod estrito, `abrir`, `passo`, `concluir`, `DEPS` |
| `apps/web/src/app/api/chat/sessao/route.ts`, `passo/route.ts`, `concluir/route.ts` | handlers finos |
| `apps/web/src/lib/security/request-access-policy.ts` (+ `.test.ts`) | três entradas `public-rate-limited`, path exato |
| `apps/web/src/middleware.ts` | três entradas em `RATE_LIMITS` |
| `apps/web/system/API_CONTRACTS.md`, `apps/web/system/NEXT.md` | contrato das três rotas e o handoff |

