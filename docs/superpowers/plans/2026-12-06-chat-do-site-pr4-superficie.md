# Chat do site — PR 4: Superfície `/chat/<id>` (plano de implementação)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `https://www.girumo.com.br/chat/<id>` passa a responder o documento do chat publicado (HTML sem script nem estilo inline, com a CSP do próprio handler e `frame-ancestors` igual aos sites autorizados daquele chat), e o repositório ganha o pacote do widget: o script que empacota, os três arquivos estáticos commitados (`/chat/w.js`, `/chat/c.js`, `/chat/c.css`) e o teste que refaz o pacote e compara. A conversa e o carregador entram aqui só como esqueleto; os PRs 5 e 6 trocam o recheio.

**Architecture:** Um route handler fino (`app/chat/[id]/route.ts`) chama `responderDocumento` (`lib/chat/rota-publica.ts`), que recebe store, token e relógio por parâmetro (molde de `lib/bio/rota-publica.ts`). O HTML sai de `documentoDoChat` (`lib/chat/documento.ts`), puro: um `<link rel="stylesheet">`, um `<script src defer>` e o bloco `application/json` com os dados, escapado. A CSP sai de `cspDoChat` (`lib/security/csp.ts`), sem nonce, e por isso o documento publicado pode ficar 60 s na CDN. O middleware não põe CSP em `/chat`: o caminho só entra na lista de páginas sem sessão. O `next.config.ts` tira `/chat/*` da regra global (sem `X-Frame-Options`, sem CSP estática), dá cache aos três estáticos e manda `app.` e o apex para o `www`. O widget é TypeScript em `src/lib/chat/widget/`, empacotado pelo esbuild em arquivos commitados; a versão do pacote (`VERSAO_DO_WIDGET`) vai no `?v=` dos endereços que o documento aponta.

**Tech Stack:** Next 15.5 (route handler em Node, `headers()`/`redirects()` do config, arquivos de `public/`), esbuild 0.28.1 (o mesmo que o `tsx` já instala), `node:test` via tsx, `node:zlib` (orçamento em gzip).

**Spec:** `docs/superpowers/specs/2026-12-06-chat-do-site-e-modelos-design.md` (fase 1: "Como funciona", "Segurança da superfície pública").
**Índice:** `docs/superpowers/plans/2026-12-06-chat-do-site-00-indice.md`. Contrato, Global Constraints e Review Focus do índice valem aqui. As seções "Superfície (PR 4)" e "Mensagens entre carregador e conversa" de lá são a especificação; este plano não as repete.
**Mockup:** este PR não tem tela. O esqueleto da conversa mostra só o nome da loja; o desenho do chat (quadros `Main`, `Chat-parou`, `Chat-passou`, `Chat-desktop`) é do PR 5.
**Revisão de segurança:** agente `Security Engineer` sobre `git diff origin/main...HEAD` antes do merge (índice, "Fechamento de cada PR").

## Constantes deste PR (exatas)

- **CSP do documento** (`cspDoChat`, uma linha, nesta ordem): `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: https://*.supabase.co; font-src 'self'; connect-src 'self'; frame-ancestors <lista>; base-uri 'none'; form-action 'none'`. `<lista>` = os ancestrais separados por espaço, ou `'none'` quando não sobra nenhum. Só entram `'self'` e origens `https://<host>` (host em minúsculas, sem porta, sem caminho); o resto é descartado.
- **Ancestrais:** publicado = `ancestraisDoChat(chat.dominios)` (PR 2; lista vazia → `'none'`). Teste = `'self'` e `https://app.girumo.com.br` (`APP_HOST` de `lib/domain-redirects.ts`). 404 e 503 = `'none'`.
- **Cabeçalhos do documento publicado (200) e do 404:** `content-type: text/html; charset=utf-8`, `x-robots-tag: noindex`, `cache-control: public, max-age=0, s-maxage=60, stale-while-revalidate=300`, `referrer-policy: strict-origin-when-cross-origin`, `x-content-type-options: nosniff`, `content-security-policy`. Nunca `x-frame-options`. O 404 tem corpo vazio.
- **Teste (`?teste=<token>`):** os mesmos cabeçalhos com `cache-control: private, no-store`. Token inválido, vencido, de outro chat ou sem `teste: true` → 404 de corpo vazio com `private, no-store` (nunca cai no publicado: a conversa "de teste" gravaria de verdade).
- **503** (store lançou): texto `Não conseguimos abrir agora. Tente de novo em instantes.`, `content-type: text/plain; charset=utf-8`, `cache-control: no-store`, `frame-ancestors 'none'`.
- **Validade do token que vai no documento:** `VALIDADE_DO_TOKEN_MS` (24 h) no publicado e `VALIDADE_DO_TOKEN_DE_TESTE_MS` (30 min) no teste, as duas de `lib/chat/token.ts` (PR 3).
- **Ids do HTML:** `gw-dados` (o bloco `application/json`) e `gw-raiz` (onde a conversa desenha).
- **Endereços no documento:** `/chat/c.css?v=<VERSAO_DO_WIDGET>` e `/chat/c.js?v=<VERSAO_DO_WIDGET>`, relativos (a origem é a do documento).
- **Cache dos estáticos** (`next.config.ts`): `/chat/w.js` → `public, max-age=600, stale-while-revalidate=86400`; `/chat/c.js` e `/chat/c.css` → `public, max-age=31536000, immutable`.
- **Pacote:** esbuild `0.28.1` (versão exata, sem `^`), alvo `es2017`, formato IIFE, minificado, sem sourcemap, `charset: "utf8"`, `legalComments: "none"`. `VERSAO_DO_WIDGET` = 10 primeiros caracteres hex do sha256 de `c.js` seguido de `c.css`.
- **Orçamento (gzip nível 9):** `w.js` até `6 * 1024` bytes; `c.js` até `30 * 1024` bytes.
- **Mensagens** (`widget/mensagens.ts`): `girumoChat: 1`; URL de origem até 1.000 caracteres, UTM até 200, `fbclid`/`gclid`/`fbc`/`fbp` até 300, `contexto` até 120 (o do banco), `evento` até 64, `etiqueta` até 24 e `codigo` até 12 (os de `LIMITES`), endereço do WhatsApp até 4.096; `largura` e `altura` inteiros de 0 a 10.000. `https` só `https://…`; `deep` só `whatsapp://send?…` ou `null`.

## Review Focus deste PR

Item 1 do índice (site não autorizado e clickjacking), mais os da rota.

1. **`frame-ancestors` por chat.** Lista vazia sai `'none'`; valor fora do formato (espaço, `;`, `http:`, curinga) nunca chega ao cabeçalho; o teste só abre no próprio site e no painel. Tasks 1 e 5.
2. **`/chat/<id>` é a única rota sem `X-Frame-Options`.** O resto do app continua com `DENY`, inclusive `/chat` sem id (no domínio do lojista esse caminho é link de campanha). Task 1, `brand-routes.test.ts`.
3. **Uma CSP só.** A do handler. O middleware não põe CSP em `/chat` e o `next.config.ts` não manda a estática. `next start` junta cabeçalhos iguais: só a Vercel mostra o duplicado, então a prova é o `curl` depois do deploy. Tasks 1 e 6.
4. **Documento sem inline.** Nenhum `<style>`, nenhum atributo `style=`, nenhum `<script>` sem `src` além do bloco de dados; o JSON escapa `<`, `>`, `&`, U+2028 e U+2029. Nome de loja `</script><script>alert(1)</script>` não fecha o bloco. Task 3.
5. **O número da vendedora não vai no documento.** `DadosDoChat.destino` leva só o tipo. Task 5.
6. **Token de teste.** Tem de ser daquele id e `teste: true`; a resposta é `private, no-store` e nunca entra na CDN. Task 5.
7. **Mensagem entre janelas com endereço.** O validador recusa `https` que não é `https://` e `deep` que não é `whatsapp://send?`: o carregador navega a página do cliente com esses valores. Task 2.
8. **Pacote reprodutível.** O que está em `public/chat/` é exatamente o que o fonte gera (comparação byte a byte no `npm test` e no `chat:check`), com fim de linha `lf` fixado no `.gitattributes`. Task 4.

**Antes de começar** (raiz do checkout principal, PowerShell):

```powershell
git fetch origin main
git ls-tree --name-only origin/main apps/web/src/lib/chat/tipos.ts apps/web/src/lib/chat/schema.ts apps/web/src/lib/chat/dominios.ts apps/web/src/lib/chat/navegador.test.ts apps/web/src/lib/chat/token.ts apps/web/src/lib/stores/chat-flows.ts
git worktree add .claude/worktrees/chat-pr4-superficie -b feat/chat-pr4-superficie origin/main
```

Expected: o `ls-tree` lista os 6 caminhos (PRs 2 e 3 em `main`); faltou um, parar. `node_modules` por junction (índice, "Ambiente do worktree"). Os comandos de teste abaixo rodam em `apps/web`.

Guias do Next para ler antes das Tasks 1 e 5 (regra do `apps/web/AGENTS.md`), em `apps/web/node_modules/next/dist/docs/01-app/`: `03-api-reference/05-config/01-next-config-js/headers.md` (ordem e sobreposição das regras), `…/redirects.md`, `03-api-reference/03-file-conventions/route.md` e `…/public-folder.md`.

| Arquivo | Responsabilidade |
|---|---|
| `apps/web/src/lib/security/csp.ts` (+ `csp.test.ts`) | `cspDoChat` |
| `apps/web/src/lib/public-pages.ts` (+ `public-pages.test.ts`) | `/chat/<id>` abre sem sessão |
| `apps/web/src/middleware.ts` | só comentário: por que `/chat` não tem entrada no `matcher` nem CSP |
| `apps/web/src/lib/custom-domains/host.test.ts` | no domínio do lojista `/chat/<id>` é 404 |
| `apps/web/next.config.ts` | `chat/` fora da regra global, `/chat/:path*` sem `X-Frame-Options` e sem CSP, cache dos estáticos, `chatDomainRedirects()` |
| `apps/web/src/lib/domain-redirects.ts` (+ `.test.ts`) | `chatDomainRedirects` (308 de `app.` e do apex para o `www`) |
| `apps/web/src/app/robots.ts`, `apps/web/src/app/brand-routes.test.ts` | `/chat/` fora do índice; `DENY` em todo o resto |
| `apps/web/src/lib/chat/widget/mensagens.ts` (+ `.test.ts`) | tipos das mensagens e os dois validadores |
| `apps/web/src/lib/chat/documento.ts` (+ `.test.ts`) | `documentoDoChat` |
| `apps/web/scripts/build-chat-widget.mjs` | empacota, grava e confere o pacote |
| `apps/web/src/lib/chat/widget/conversa.ts`, `conversa.css`, `carregador.ts` | esqueletos (PRs 5 e 6 trocam) |
| `apps/web/public/chat/w.js`, `c.js`, `c.css`, `apps/web/src/lib/chat/widget/versao.gerada.ts` | gerados e commitados |
| `apps/web/src/lib/chat/widget/pacote.test.ts` | refaz o pacote, compara, orçamento, entradas |
| `apps/web/package.json`, `package-lock.json` | `chat:build`, `chat:check`, `esbuild` em `devDependencies` |
| `apps/web/eslint.config.mjs`, `.gitattributes`, `.github/workflows/verify.yml` | gerados fora do lint, fim de linha `lf`, `chat:check` no CI |
| `apps/web/src/lib/chat/rota-publica.ts` (+ `.test.ts`) | `responderDocumento` |
| `apps/web/src/app/chat/[id]/route.ts` | handler fino |

## Caminho de um pedido (traçado no código de `main`)

A ordem do Next é: `headers()` → `redirects()` → middleware → arquivos (`public/`, `_next/static`) → rotas dinâmicas.

