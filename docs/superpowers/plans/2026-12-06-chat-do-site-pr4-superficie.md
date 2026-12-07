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
- **Cabeçalhos do documento publicado (200) e do 404:** o handler põe quatro: `content-type: text/html; charset=utf-8`, `x-robots-tag: noindex`, `cache-control: public, max-age=0, s-maxage=60, stale-while-revalidate=300` e `content-security-policy`. `referrer-policy: strict-origin-when-cross-origin`, `x-content-type-options: nosniff` e o HSTS chegam pela regra `/chat/:path*` do `next.config.ts` (um dono por cabeçalho, para nenhum sair em dobro). Nunca `x-frame-options`. O 404 tem corpo vazio.
- **Teste (`?teste=<token>`):** os mesmos cabeçalhos com `cache-control: private, no-store`, e o documento mostra o **rascunho** com `versao: 0`. Token inválido, vencido, de outro chat ou sem `teste: true` → 404 de corpo vazio com `private, no-store` (nunca cai no publicado: a conversa "de teste" gravaria de verdade).
- **503** (store lançou): texto `Não conseguimos abrir agora. Tente de novo em instantes.`, `content-type: text/plain; charset=utf-8`, `cache-control: no-store`, `frame-ancestors 'none'`.
- **Validade do token que vai no documento:** `VALIDADE_DO_TOKEN_MS` (24 h) no publicado e `VALIDADE_DO_TOKEN_DE_TESTE_MS` (30 min) no teste, as duas de `lib/chat/token.ts` (PR 3).
- **Ids do HTML:** `gw-dados` (o bloco `application/json`) e `gw-raiz` (onde a conversa desenha).
- **Endereços no documento:** `/chat/c.css?v=<VERSAO_DO_WIDGET>` e `/chat/c.js?v=<VERSAO_DO_WIDGET>`, relativos (a origem é a do documento).
- **Sem sessão** (`lib/public-pages.ts`): `isPublicPage` aceita `/^\/chat\/[^/]+$/`, um segmento só. `/chat` puro e `/chat/a/b` continuam no gate.
- **Regra global de headers** (`next.config.ts`): a `source` ganha `chat/` e fica `/((?!$|p/|p$|r/|r$|c/|c$|bio/|bio$|rastreio/|rastreio$|chat/|editor-preview).*)`. A regra do chat é `/chat/:path*` com `headersDoChat` (a lista geral sem `X-Frame-Options` e sem `Content-Security-Policy`).
- **Só no `www`** (`chatDomainRedirects`): 308 de `app.girumo.com.br` e de `girumo.com.br`, `source` `/chat/:path+`, destino `https://www.girumo.com.br/chat/:path*`.
- **Cache dos estáticos** (`next.config.ts`): `/chat/w.js` → `public, max-age=600, stale-while-revalidate=86400`; `/chat/c.js` e `/chat/c.css` → `public, max-age=31536000, immutable`.
- **Pacote:** esbuild `0.28.1` (versão exata, sem `^`), alvo `es2017`, formato IIFE, minificado, sem sourcemap, `legalComments: "none"`, charset padrão do esbuild (ASCII: acento vira escape, e o `w.js` roda igual em página de cliente com qualquer codificação). `VERSAO_DO_WIDGET` = 10 primeiros caracteres hex do sha256 de `c.js` seguido de `c.css`.
- **Orçamento (gzip nível 9):** `w.js` até `6 * 1024` bytes; `c.js` até `30 * 1024` bytes.
- **Mensagens** (`widget/mensagens.ts`): `girumoChat: 1`; URL de origem até 1.000 caracteres, UTM até 200, `fbclid`/`gclid`/`fbc`/`fbp` até 300, `contexto` até 120 (o do banco), `evento` até 64, `etiqueta` até 24 e `codigo` até 12 (os de `LIMITES`), endereço do WhatsApp até 4.096; `largura` e `altura` inteiros de 0 a 10.000. `https` só `https://…`; `deep` só `whatsapp://send?…` ou `null`.

## Review Focus deste PR

Item 1 do índice (site não autorizado e clickjacking), mais os da rota.

1. **`frame-ancestors` por chat.** Lista vazia sai `'none'`; valor fora do formato (espaço, `;`, `http:`, curinga) nunca chega ao cabeçalho; o teste só abre no próprio site e no painel. Tasks 1 e 5.
2. **`/chat/<id>` é a única rota sem `X-Frame-Options`.** O resto do app continua com `DENY`, inclusive `/chat` sem id (no domínio do lojista esse caminho é link de campanha). Task 6, em `csp.test.ts`, onde as regras do `next.config.ts` já são testadas.
3. **Uma CSP só.** A do handler. O middleware não põe CSP em `/chat` e o `next.config.ts` não manda a estática. `next start` junta cabeçalhos iguais: só a Vercel mostra o duplicado, então a prova é o `curl` depois do deploy. Tasks 6 e 7.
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

Guias do Next: o `apps/web/AGENTS.md` manda ler `node_modules/next/dist/docs/` antes de escrever handler, middleware ou `next.config`. Na instalação em que este plano foi escrito (Next 15.5.24) essa pasta não existe. O que o plano usa foi conferido no próprio pacote e nos testes do repo: a ordem `headers()` → `redirects()` → middleware → arquivos → rotas dinâmicas; `:path*` casa zero segmentos e `:path+` um ou mais (`getPathMatch`, de `next/dist/shared/lib/router/utils/path-match`, o mesmo que `csp.test.ts` já usa); `params` chega como `Promise` no handler (molde de `src/app/bio/[slug]/route.ts`). Se a pasta existir no seu `node_modules`, leia os guias de `headers`, `redirects`, `route` e da pasta `public` antes das Tasks 5 e 6.

| Arquivo | Responsabilidade |
|---|---|
| `apps/web/src/lib/security/csp.ts` (+ `csp.test.ts`) | `cspDoChat` (Task 1); os testes das regras do `next.config.ts` (Task 6) |
| `apps/web/src/lib/chat/widget/mensagens.ts` (+ `.test.ts`) | tipos das mensagens entre janelas e os validadores (Task 2) |
| `apps/web/src/lib/chat/documento.ts` (+ `.test.ts`) | `documentoDoChat` e `jsonParaBloco` (Task 3) |
| `apps/web/scripts/build-chat-widget.mjs` | empacota, grava e confere o pacote (Task 4) |
| `apps/web/src/lib/chat/widget/conversa.ts`, `conversa.css`, `carregador.ts` | esqueletos; os PRs 5 e 6 trocam (Task 4) |
| `apps/web/public/chat/w.js`, `c.js`, `c.css`, `apps/web/src/lib/chat/widget/versao.gerada.ts` | gerados e commitados (Task 4) |
| `apps/web/src/lib/chat/widget/pacote.test.ts` | refaz o pacote, compara byte a byte, orçamento, o que entrou (Task 4) |
| `apps/web/package.json`, `package-lock.json` | `chat:build`, `chat:check`, `esbuild` em `devDependencies` (Task 4) |
| `.gitattributes`, `apps/web/eslint.config.mjs`, `.github/workflows/verify.yml` | fim de linha `lf` nos gerados, gerados fora do lint, `chat:check` no CI (Task 4) |
| `apps/web/src/lib/chat/rota-publica.ts` (+ `.test.ts`) | `responderDocumento` (Task 5) |
| `apps/web/src/app/chat/[id]/route.ts` | handler fino (Task 5) |
| `apps/web/src/lib/public-pages.ts` (+ `.test.ts`) | `/chat/<id>` abre sem sessão (Task 6) |
| `apps/web/src/lib/domain-redirects.ts` (+ `.test.ts`) | `chatDomainRedirects` (Task 6) |
| `apps/web/next.config.ts` | `chat/` fora da regra global, `/chat/:path*` sem `X-Frame-Options` e sem CSP, cache dos estáticos, redirects (Task 6) |
| `apps/web/src/middleware.ts` | só comentário: por que `/chat` não tem CSP nem entrada no `matcher` (Task 6) |
| `apps/web/src/lib/custom-domains/host.test.ts` | no domínio do lojista `/chat/<id>` é 404 (Task 6) |
| `apps/web/src/app/robots.ts`, `apps/web/src/app/brand-routes.test.ts` | `/chat/` fora do rastreio dos buscadores (Task 6) |
| `apps/web/system/API_CONTRACTS.md`, `apps/web/system/NEXT.md` | contrato da rota e handoff (Task 7) |

## Caminho de um pedido (traçado no código de `main`)

A ordem do Next é: `headers()` → `redirects()` → middleware → arquivos (`public/`, `_next/static`) → rotas dinâmicas. Com as mudanças deste PR:

| Pedido | `headers()` | `redirects()` | Middleware | Quem responde |
|---|---|---|---|---|
| `www` `/chat/gw_…` | só a regra `/chat/:path*` (sem `X-Frame-Options`, sem CSP) | nada | roda pela entrada geral do `matcher`; `surfaceForPath` é `null` (nenhuma CSP de nonce); sai em `isPublicPage` | `app/chat/[id]/route.ts` (CSP e cache do handler) |
| `app.` ou apex `/chat/gw_…` | não importa | 308 para o `www` | não roda | o `www`, no segundo pedido |
| domínio do lojista `/chat/gw_…` | regra `/chat/:path*` | nada (o `has` é de host) | `customHostRoute` = `not-found` | o middleware: 404 `Link não encontrado.` |
| `/chat/w.js`, `/chat/c.js`, `/chat/c.css` em qualquer host | `/chat/:path*` mais a regra de cache do arquivo | 308 em `app.` e no apex | não roda (caminho com ponto fica fora do `matcher`) | o arquivo de `public/chat/` |
| `/chat` puro em host do Girumo | regra global (`DENY` e CSP estática) e `/chat/:path*` (mesmos valores) | nada | gate de sessão, como hoje | como hoje |
| `/chat` puro no domínio do lojista | as mesmas | nada | `root-link`: vira `/r/chat` | o link da campanha de slug `chat`, como hoje |

Três coisas que o traçado mostra e que os testes travam:

- O `matcher` do middleware exclui todo caminho com ponto, na entrada geral e na de domínio próprio. Os três arquivos do widget nunca passam por ele e são servidos também no domínio do lojista. São públicos e iguais para todos: não há o que proteger ali.
- `/chat/gw_…` não tem ponto e cai na entrada geral. Não precisa de entrada própria no `matcher` e não ganha CSP do middleware.
- Arquivo de `public/` vem antes de rota dinâmica: `/chat/w.js` nunca chega em `app/chat/[id]/route.ts`. Se chegasse, o handler responderia 404, porque `w.js` não tem o formato do id.

---

### Task 1: `cspDoChat`

**Files:**
- Modify: `apps/web/src/lib/security/csp.ts`
- Modify: `apps/web/src/lib/security/csp.test.ts`

**Interfaces:**
- Consumes: nada.
- Produces: `cspDoChat({ ancestrais }: { ancestrais: readonly string[] }): string` (a Task 5 usa; o PR 9 não chama, mas depende do `frame-ancestors` do teste).

- [ ] **Step 1: Teste que falha.** Em `csp.test.ts`, trocar a linha do import por:

```ts
import { buildCsp, cspDoChat, generateNonce, nonceAttribute, surfaceForPath } from "./csp";
```

E acrescentar ao fim do arquivo:

```ts
const diretiva = (csp: string, nome: string): string => csp.split("; ").find((d) => d.startsWith(`${nome} `)) ?? "";

test("CSP do chat do site: sem nonce, sem inline, sem terceiros, e quem embute são os sites do chat", () => {
  const csp = cspDoChat({ ancestrais: ["https://loja-exemplo.com.br", "https://www.loja-exemplo.com.br"] });
  assert.deepEqual(csp.split("; "), [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data: https://*.supabase.co",
    "font-src 'self'",
    "connect-src 'self'",
    "frame-ancestors https://loja-exemplo.com.br https://www.loja-exemplo.com.br",
    "base-uri 'none'",
    "form-action 'none'",
  ]);
  for (const proibido of ["'unsafe-inline'", "'unsafe-eval'", "nonce-", "strict-dynamic", "*.com", "http:"]) {
    assert.equal(csp.includes(proibido), false, proibido);
  }
});

test("chat sem site autorizado: frame-ancestors 'none' (só abre direto)", () => {
  assert.equal(diretiva(cspDoChat({ ancestrais: [] }), "frame-ancestors"), "frame-ancestors 'none'");
});

test("conversa de teste: o próprio site e o painel; origem repetida sai uma vez", () => {
  const csp = cspDoChat({ ancestrais: ["'self'", "https://app.girumo.com.br", "https://app.girumo.com.br"] });
  assert.equal(diretiva(csp, "frame-ancestors"), "frame-ancestors 'self' https://app.girumo.com.br");
});

test("ancestral fora do formato nunca chega ao header (a lista vem do banco)", () => {
  const tortos = [
    "https://loja-exemplo.com.br; script-src *",
    "https://loja-exemplo.com.br https://outro-site.test",
    "https://loja-exemplo.com.br\nx-injetado: 1",
    "*",
    "https://*.loja-exemplo.com.br",
    "http://loja-exemplo.com.br",
    "https://loja-exemplo.com.br:8443",
    "https://loja-exemplo.com.br/",
    "https://loja-exemplo.com.br/pagina",
    "https://LOJA-EXEMPLO.com.br",
    "https://localhost",
    "https://-loja.com.br",
    "loja-exemplo.com.br",
    "'none'",
    "'unsafe-inline'",
    "data:",
    "",
  ];
  assert.equal(diretiva(cspDoChat({ ancestrais: tortos }), "frame-ancestors"), "frame-ancestors 'none'");
  const misto = cspDoChat({ ancestrais: [...tortos, "https://xn--loja-exemplo-9db.com.br"] });
  assert.equal(diretiva(misto, "frame-ancestors"), "frame-ancestors https://xn--loja-exemplo-9db.com.br");
  // Nada do que foi recusado aparece em lugar nenhum da política.
  assert.equal(misto.split("; ").length, 9);
  assert.equal(misto.includes("script-src *"), false);
});

test("/chat não é superfície de nonce: o middleware não põe CSP no documento do chat", () => {
  for (const p of ["/chat", "/chat/gw_0123456789abcdef", "/chat/w.js", "/api/chat/sessao", "/painel/chat-do-site"]) {
    assert.equal(surfaceForPath(p), null, p);
  }
});
```

- [ ] **Step 2: Rodar e ver falhar.** Em `apps/web`: `npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/security/csp.test.ts"`. Expected: FAIL nos quatro testes que chamam `cspDoChat` (`cspDoChat is not a function`). O quinto, `/chat não é superfície de nonce`, já passa: ele trava um comportamento que existe e que este PR não pode mudar. Se o arquivo inteiro cair no import (`does not provide an export named 'cspDoChat'`), também é a falha esperada.

- [ ] **Step 3: Implementar.** Acrescentar ao fim de `csp.ts`:

```ts
/**
 * O que pode embutir o chat: `'self'` ou uma origem `https://<host>`, em minúsculas, sem porta e sem
 * caminho (o formato que `ancestraisDoChat` de `lib/chat/dominios.ts` devolve). Host precisa de ponto.
 */
const ANCESTRAL_DO_CHAT_RE = /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

/**
 * CSP do documento do chat do site (`GET /chat/<id>`, plano chat-do-site PR 4). NÃO é superfície de
 * nonce e não passa por `surfaceForPath`/`buildCsp`: o documento não tem script nem estilo inline (só
 * `/chat/c.js`, `/chat/c.css` e um bloco `application/json`), então a política é a mesma em toda
 * request e o HTML pode ficar em cache na CDN. Quem a põe na resposta é o route handler, porque o
 * `frame-ancestors` muda por chat: são os sites que a loja autorizou. O middleware não põe CSP em
 * `/chat` e o next.config não manda a estática (duas CSP = o navegador exige as duas).
 *
 * Lista vazia sai `'none'`: chat sem site autorizado só abre direto. Valor fora do formato é
 * descartado em vez de escapado: a lista vem do banco e vira header, e um `;` ou um espaço ali
 * abriria outra diretiva.
 */
export function cspDoChat({ ancestrais }: { ancestrais: readonly string[] }): string {
  const aceitos = [...new Set(ancestrais.filter((a) => a === "'self'" || ANCESTRAL_DO_CHAT_RE.test(a)))];
  return [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data: https://*.supabase.co",
    "font-src 'self'",
    "connect-src 'self'",
    `frame-ancestors ${aceitos.length > 0 ? aceitos.join(" ") : "'none'"}`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
}
```

- [ ] **Step 4: Rodar e ver passar.** O comando do Step 2. Expected: PASS, todos (no rascunho deste plano: 28 testes, 23 que já existiam e os 5 novos).

- [ ] **Step 5: Commit.** `git add apps/web/src/lib/security/csp.ts apps/web/src/lib/security/csp.test.ts; git commit -m "feat(chat): per-chat CSP for the embeddable chat document"`

---

### Task 2: `widget/mensagens.ts`

**Files:**
- Create: `apps/web/src/lib/chat/widget/mensagens.ts`
- Create: `apps/web/src/lib/chat/widget/mensagens.test.ts`

**Interfaces:**
- Consumes: o tipo `OrigemDaVisita` de `lib/chat/tipos.ts` (PR 2). O teste consome `ID_PUBLICO_RE` de `lib/chat/schema.ts` (PR 2).
- Produces (PRs 5 e 6 importam daqui):
  - `type DoCarregador`, `type DaConversa`: iguais aos do índice.
  - `ID_DO_CHAT_RE: RegExp`: o formato do id público, sem trazer o zod do `schema.ts` para o navegador.
  - `LIMITES_DA_MENSAGEM = { url: 1000, utm: 200, clique: 300, contexto: 120, evento: 64, etiqueta: 24, codigo: 12, endereco: 4096, lado: 10_000 }`.
  - `origemLimpa(bruto: unknown): OrigemDaVisita`: sempre com todas as chaves; texto cortado no teto; o que não é texto vira `null`.
  - `lerDoCarregador(dado: unknown): DoCarregador | null` e `lerDaConversa(dado: unknown): DaConversa | null`: objeto novo, só com as chaves do contrato, ou `null`.

O arquivo não importa valor nenhum (só um tipo), então entra nos dois pacotes sem arrastar nada.

- [ ] **Step 1: Teste que falha.** Criar `mensagens.test.ts`:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";

import { ID_PUBLICO_RE } from "@/lib/chat/schema";
import type { OrigemDaVisita } from "@/lib/chat/tipos";

import { ID_DO_CHAT_RE, LIMITES_DA_MENSAGEM, lerDaConversa, lerDoCarregador, origemLimpa } from "./mensagens";

const ORIGEM: OrigemDaVisita = {
  pagina: "https://loja-exemplo.com.br/kits?utm_source=meta",
  entrada: "https://loja-exemplo.com.br/",
  referrer: "https://l.instagram.com/",
  utm: { source: "meta", medium: "cpc", campaign: "Atacado dezembro", content: "Video 1", term: "Conjunto 1" },
  fbclid: "IwAR0exemplo",
  gclid: null,
  fbc: "fb.1.1765022400000.IwAR0exemplo",
  fbp: "fb.1.1765022400000.1234567890",
};
const VAZIA: OrigemDaVisita = {
  pagina: null,
  entrada: null,
  referrer: null,
  utm: { source: null, medium: null, campaign: null, content: null, term: null },
  fbclid: null,
  gclid: null,
  fbc: null,
  fbp: null,
};
const WA = "https://wa.me/5511900000000?text=Oi";
const DEEP = "whatsapp://send?phone=5511900000000&text=Oi";

test("o id do chat no navegador é o ID_PUBLICO_RE do schema", () => {
  assert.equal(ID_DO_CHAT_RE.source, ID_PUBLICO_RE.source);
  assert.equal(ID_DO_CHAT_RE.flags, ID_PUBLICO_RE.flags);
  assert.equal(ID_DO_CHAT_RE.test("gw_0123456789abcdef"), true);
  for (const ruim of ["gw_0123456789abcde", "gw_0123456789ABCDEF", "gw_0123456789abcdef/x", "../gw_0123456789abcdef"]) {
    assert.equal(ID_DO_CHAT_RE.test(ruim), false, ruim);
  }
});

test("do carregador: as quatro mensagens do contrato passam e saem só com as chaves do contrato", () => {
  const ola = { girumoChat: 1, tipo: "ola", origem: ORIGEM, celular: true, inline: false, largura: 390 };
  assert.deepEqual(lerDoCarregador({ ...ola, extra: "x" }), ola);
  assert.deepEqual(lerDoCarregador({ girumoChat: 1, tipo: "abrir", contexto: "Kit Verão" }), { girumoChat: 1, tipo: "abrir", contexto: "Kit Verão" });
  assert.deepEqual(lerDoCarregador({ girumoChat: 1, tipo: "abrir" }), { girumoChat: 1, tipo: "abrir", contexto: null });
  assert.deepEqual(lerDoCarregador({ girumoChat: 1, tipo: "fechar", lixo: 1 }), { girumoChat: 1, tipo: "fechar" });
  assert.deepEqual(lerDoCarregador({ girumoChat: 1, tipo: "pixel", lead: true }), { girumoChat: 1, tipo: "pixel", lead: true });
});

test("do carregador: sem a marca, tipo desconhecido ou campo de tipo errado é null", () => {
  const ola = { girumoChat: 1, tipo: "ola", origem: ORIGEM, celular: true, inline: false, largura: 390 };
  for (const ruim of [
    null,
    undefined,
    "ola",
    42,
    [],
    {},
    { tipo: "fechar" },
    { girumoChat: "1", tipo: "fechar" },
    { girumoChat: 2, tipo: "fechar" },
    { girumoChat: 1, tipo: "pronto" }, // é da conversa, não do carregador
    { girumoChat: 1, tipo: "roteiro" },
    { ...ola, celular: "sim" },
    { ...ola, inline: 0 },
    { ...ola, largura: "390" },
    { ...ola, largura: -1 },
    { ...ola, largura: Infinity },
    { ...ola, largura: 10_001 },
    { girumoChat: 1, tipo: "pixel" },
    { girumoChat: 1, tipo: "pixel", lead: 1 },
  ]) {
    assert.equal(lerDoCarregador(ruim), null, JSON.stringify(ruim));
  }
});

test("origem: sempre com todas as chaves, texto cortado no teto, o que não é texto vira null", () => {
  assert.deepEqual(origemLimpa(ORIGEM), ORIGEM);
  for (const torta of [null, undefined, "x", 7, [], { utm: "meta" }, { pagina: 1, fbclid: {}, utm: { source: [] } }]) {
    assert.deepEqual(origemLimpa(torta), VAZIA, JSON.stringify(torta));
  }
  const longa = origemLimpa({ pagina: `https://loja-exemplo.com.br/?q=${"a".repeat(3000)}`, utm: { campaign: "c".repeat(500) }, fbclid: "f".repeat(900), extra: "x" });
  assert.equal(longa.pagina?.length, LIMITES_DA_MENSAGEM.url);
  assert.equal(longa.utm.campaign?.length, LIMITES_DA_MENSAGEM.utm);
  assert.equal(longa.fbclid?.length, LIMITES_DA_MENSAGEM.clique);
  assert.deepEqual(Object.keys(longa).sort(), Object.keys(VAZIA).sort());
  assert.equal(origemLimpa({ pagina: "" }).pagina, null);
  // O `ola` com origem torta continua valendo: a conversa abre, só sem origem.
  assert.deepEqual(lerDoCarregador({ girumoChat: 1, tipo: "ola", origem: "x", celular: false, inline: true, largura: 1280.4 }), {
    girumoChat: 1, tipo: "ola", origem: VAZIA, celular: false, inline: true, largura: 1280,
  });
  // Tudo no teto ainda cabe com folga no corpo de 8 KB das rotas (PR 3).
  const cheia = origemLimpa({
    pagina: "p".repeat(5000), entrada: "e".repeat(5000), referrer: "r".repeat(5000),
    utm: { source: "s".repeat(999), medium: "m".repeat(999), campaign: "c".repeat(999), content: "o".repeat(999), term: "t".repeat(999) },
    fbclid: "f".repeat(999), gclid: "g".repeat(999), fbc: "b".repeat(999), fbp: "p".repeat(999),
  });
  assert.ok(JSON.stringify(cheia).length < 6 * 1024, `${JSON.stringify(cheia).length} bytes`);
});

test("contexto do botão: cortado em 120; o que não é texto vira null", () => {
  assert.equal((lerDoCarregador({ girumoChat: 1, tipo: "abrir", contexto: "k".repeat(300) }) as { contexto: string }).contexto.length, 120);
  assert.deepEqual(lerDoCarregador({ girumoChat: 1, tipo: "abrir", contexto: { a: 1 } }), { girumoChat: 1, tipo: "abrir", contexto: null });
});

test("da conversa: as quatro mensagens do contrato passam", () => {
  assert.deepEqual(lerDaConversa({ girumoChat: 1, tipo: "pronto", x: 1 }), { girumoChat: 1, tipo: "pronto" });
  const tamanho = { girumoChat: 1, tipo: "tamanho", modo: "painel", largura: 380, altura: 620, lado: "direita" };
  assert.deepEqual(lerDaConversa(tamanho), tamanho);
  for (const modo of ["oculto", "balao", "painel", "tela", "inline"]) assert.ok(lerDaConversa({ ...tamanho, modo }), modo);
  const qualificado = { girumoChat: 1, tipo: "qualificado", evento: "0d6f1f0e-4a57-4c0b-9d0e-2f3a4b5c6d7e", etiqueta: "quente", codigo: "AT-Q", pixel: true };
  assert.deepEqual(lerDaConversa(qualificado), qualificado);
  assert.deepEqual(lerDaConversa({ ...qualificado, etiqueta: null, codigo: null }), { ...qualificado, etiqueta: null, codigo: null });
  const whatsapp = { girumoChat: 1, tipo: "whatsapp", https: WA, deep: DEEP, sozinho: false };
  assert.deepEqual(lerDaConversa(whatsapp), whatsapp);
  assert.deepEqual(lerDaConversa({ ...whatsapp, deep: null }), { ...whatsapp, deep: null });
  // Destino "grupo": o link /r/ da campanha, que pode estar no domínio da loja.
  assert.ok(lerDaConversa({ ...whatsapp, https: "https://links.loja-exemplo.com.br/vip?cid=1", deep: null }));
});

test("da conversa: tamanho fora da lista ou do teto, evento sem id e campo de tipo errado são null", () => {
  const tamanho = { girumoChat: 1, tipo: "tamanho", modo: "painel", largura: 380, altura: 620, lado: "direita" };
  const qualificado = { girumoChat: 1, tipo: "qualificado", evento: "e-1", etiqueta: "quente", codigo: "AT-Q", pixel: true };
  for (const ruim of [
    { girumoChat: 1, tipo: "ola" }, // é do carregador
    { ...tamanho, modo: "gigante" },
    { ...tamanho, lado: "cima" },
    { ...tamanho, largura: "100%" },
    { ...tamanho, altura: NaN },
    { ...tamanho, altura: 99_999 },
    { ...qualificado, evento: "" },
    { ...qualificado, evento: "e".repeat(65) },
    { ...qualificado, etiqueta: "e".repeat(25) },
    { ...qualificado, codigo: 7 },
    { ...qualificado, etiqueta: undefined },
    { ...qualificado, pixel: "sim" },
  ]) {
    assert.equal(lerDaConversa(ruim), null, JSON.stringify(ruim));
  }
  assert.equal(lerDaConversa({ ...tamanho, largura: 379.6 })?.tipo === "tamanho", true);
});

test("whatsapp: só https:// e whatsapp://send? chegam ao location da página do cliente", () => {
  const base = { girumoChat: 1, tipo: "whatsapp", https: WA, deep: DEEP, sozinho: true };
  for (const https of ["javascript:alert(1)", "http://wa.me/5511900000000", "//wa.me/5511900000000", " https://wa.me/5511900000000", "data:text/html,x", "", "HTTPS://wa.me/1"]) {
    assert.equal(lerDaConversa({ ...base, https }), null, https);
  }
  for (const deep of ["javascript:alert(1)", "whatsapp://call?phone=1", "intent://send?phone=1", "https://wa.me/1", "", 0, undefined]) {
    assert.equal(lerDaConversa({ ...base, deep }), null, String(deep));
  }
  assert.equal(lerDaConversa({ ...base, https: `https://wa.me/1?text=${"a".repeat(5000)}` }), null);
  assert.equal(lerDaConversa({ ...base, sozinho: "sim" }), null);
});
```

- [ ] **Step 2: Rodar e ver falhar.** `npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/chat/widget/mensagens.test.ts"`. Expected: FAIL, `Cannot find module './mensagens'`.

- [ ] **Step 3: Implementar.** Criar `mensagens.ts`:

```ts
/**
 * Mensagens entre o carregador (`/chat/w.js`, na página do cliente) e a conversa (`/chat/c.js`, dentro
 * do iframe). Puro e sem import de valor: entra nos dois pacotes.
 *
 * Os dois validadores devolvem um objeto NOVO, só com as chaves do contrato, ou `null`. Quem recebe
 * confere antes a janela e a origem (`event.source`, `event.origin`); aqui só a forma. Texto de origem e
 * de contexto vem da página do cliente e é cortado no teto; id, etiqueta e endereço fora do teto
 * derrubam a mensagem. O carregador navega a página do cliente com `https` e `deep`: por isso só
 * passam `https://…` e `whatsapp://send?…`.
 */
import type { OrigemDaVisita } from "../tipos";

export type DoCarregador =
  | { girumoChat: 1; tipo: "ola"; origem: OrigemDaVisita; celular: boolean; inline: boolean; largura: number }
  | { girumoChat: 1; tipo: "abrir"; contexto: string | null }
  | { girumoChat: 1; tipo: "fechar" }
  | { girumoChat: 1; tipo: "pixel"; lead: boolean }; // o fbq existia e foi chamado

export type DaConversa =
  | { girumoChat: 1; tipo: "pronto" }
  | { girumoChat: 1; tipo: "tamanho"; modo: "oculto" | "balao" | "painel" | "tela" | "inline";
      largura: number; altura: number; lado: "direita" | "esquerda" }
  | { girumoChat: 1; tipo: "qualificado"; evento: string; etiqueta: string | null; codigo: string | null; pixel: boolean }
  | { girumoChat: 1; tipo: "whatsapp"; https: string; deep: string | null; sozinho: boolean };

/** O `ID_PUBLICO_RE` de `lib/chat/schema.ts`, repetido aqui porque o schema traz o zod (o teste trava os dois iguais). */
export const ID_DO_CHAT_RE = /^gw_[a-z0-9]{16}$/;

/** Tetos de cada texto. Os de origem cabem, somados, no corpo de 8 KB das rotas do chat (PR 3). */
export const LIMITES_DA_MENSAGEM = {
  url: 1000,
  utm: 200,
  clique: 300,
  contexto: 120,
  evento: 64,
  etiqueta: 24,
  codigo: 12,
  endereco: 4096,
  lado: 10_000,
} as const;

const L = LIMITES_DA_MENSAGEM;
const MODOS = ["oculto", "balao", "painel", "tela", "inline"] as const;
const LADOS = ["direita", "esquerda"] as const;

type Solto = Record<string, unknown>;

function objeto(v: unknown): Solto | null {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Solto) : null;
}

/** Texto cortado no teto. Vazio e o que não é texto viram `null`. */
function cortado(v: unknown, max: number): string | null {
  return typeof v === "string" && v !== "" ? v.slice(0, max) : null;
}

/** Texto inteiro dentro do teto, ou `undefined` (derruba a mensagem). */
function exato(v: unknown, max: number): string | undefined {
  return typeof v === "string" && v !== "" && v.length <= max ? v : undefined;
}

/** `null`, ou texto inteiro dentro do teto; qualquer outra coisa é `undefined`. */
function exatoOuNulo(v: unknown, max: number): string | null | undefined {
  return v === null ? null : exato(v, max);
}

function inteiro(v: unknown): number | undefined {
  return typeof v === "number" && isFinite(v) && v >= 0 && v <= L.lado ? Math.round(v) : undefined;
}

function umDe<T extends string>(v: unknown, lista: readonly T[]): T | undefined {
  return lista.indexOf(v as T) >= 0 ? (v as T) : undefined;
}

/** A origem da visita com todas as chaves, cada texto no seu teto. Entrada torta vira `null` no campo. */
export function origemLimpa(bruto: unknown): OrigemDaVisita {
  const o = objeto(bruto) || {};
  const utm = objeto(o.utm) || {};
  return {
    pagina: cortado(o.pagina, L.url),
    entrada: cortado(o.entrada, L.url),
    referrer: cortado(o.referrer, L.url),
    utm: {
      source: cortado(utm.source, L.utm),
      medium: cortado(utm.medium, L.utm),
      campaign: cortado(utm.campaign, L.utm),
      content: cortado(utm.content, L.utm),
      term: cortado(utm.term, L.utm),
    },
    fbclid: cortado(o.fbclid, L.clique),
    gclid: cortado(o.gclid, L.clique),
    fbc: cortado(o.fbc, L.clique),
    fbp: cortado(o.fbp, L.clique),
  };
}

/** O que a conversa aceita do carregador. */
export function lerDoCarregador(dado: unknown): DoCarregador | null {
  const m = objeto(dado);
  if (!m || m.girumoChat !== 1) return null;
  if (m.tipo === "ola") {
    const largura = inteiro(m.largura);
    if (typeof m.celular !== "boolean" || typeof m.inline !== "boolean" || largura === undefined) return null;
    return { girumoChat: 1, tipo: "ola", origem: origemLimpa(m.origem), celular: m.celular, inline: m.inline, largura };
  }
  if (m.tipo === "abrir") return { girumoChat: 1, tipo: "abrir", contexto: cortado(m.contexto, L.contexto) };
  if (m.tipo === "fechar") return { girumoChat: 1, tipo: "fechar" };
  if (m.tipo === "pixel") return typeof m.lead === "boolean" ? { girumoChat: 1, tipo: "pixel", lead: m.lead } : null;
  return null;
}

/** O que o carregador aceita da conversa. */
export function lerDaConversa(dado: unknown): DaConversa | null {
  const m = objeto(dado);
  if (!m || m.girumoChat !== 1) return null;
  if (m.tipo === "pronto") return { girumoChat: 1, tipo: "pronto" };
  if (m.tipo === "tamanho") {
    const modo = umDe(m.modo, MODOS);
    const lado = umDe(m.lado, LADOS);
    const largura = inteiro(m.largura);
    const altura = inteiro(m.altura);
    if (!modo || !lado || largura === undefined || altura === undefined) return null;
    return { girumoChat: 1, tipo: "tamanho", modo, largura, altura, lado };
  }
  if (m.tipo === "qualificado") {
    const evento = exato(m.evento, L.evento);
    const etiqueta = exatoOuNulo(m.etiqueta, L.etiqueta);
    const codigo = exatoOuNulo(m.codigo, L.codigo);
    if (!evento || etiqueta === undefined || codigo === undefined || typeof m.pixel !== "boolean") return null;
    return { girumoChat: 1, tipo: "qualificado", evento, etiqueta, codigo, pixel: m.pixel };
  }
  if (m.tipo === "whatsapp") {
    const https = exato(m.https, L.endereco);
    const deep = exatoOuNulo(m.deep, L.endereco);
    if (!https || deep === undefined || typeof m.sozinho !== "boolean") return null;
    // O carregador põe estes dois no `location` da página do cliente: esquema fechado.
    if (https.indexOf("https://") !== 0 || (deep !== null && deep.indexOf("whatsapp://send?") !== 0)) return null;
    return { girumoChat: 1, tipo: "whatsapp", https, deep, sozinho: m.sozinho };
  }
  return null;
}
```

- [ ] **Step 4: Rodar e ver passar.** O comando do Step 2. Expected: PASS, 8 testes.

- [ ] **Step 5: Commit.** `git add apps/web/src/lib/chat/widget/mensagens.ts apps/web/src/lib/chat/widget/mensagens.test.ts; git commit -m "feat(chat): message contract between the loader and the conversation"`

---

### Task 3: `documentoDoChat`

**Files:**
- Create: `apps/web/src/lib/chat/documento.ts`
- Create: `apps/web/src/lib/chat/documento.test.ts`

**Interfaces:**
- Consumes: `DadosDoChat` de `lib/chat/tipos.ts` (PR 2); `escapeHtml` de `lib/campaigns/entry-page.ts` (já em `main`).
- Produces:
  - `documentoDoChat(d: DadosDoChat, versaoDoWidget: string): string`. Lança se a versão não for 10 caracteres hex.
  - `jsonParaBloco(valor: unknown): string`: JSON seguro para dentro de `<script type="application/json">`.

Cuidado ao digitar este arquivo e o teste: os dois separadores de linha (U+2028 e U+2029) são escritos **por código** (`String.fromCharCode(0x2028, 0x2029)`), nunca como caractere nem como escape dentro de uma regex literal. Um editor ou uma ferramenta que converta o escape no caractere cru quebra a linha do fonte no meio (foi o que aconteceu ao escrever este plano). Copie os blocos abaixo como estão.

- [ ] **Step 1: Teste que falha.** Criar `documento.test.ts`:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";

import type { DadosDoChat } from "@/lib/chat/tipos";

import { documentoDoChat, jsonParaBloco } from "./documento";

const VERSAO = "0123456789";

function dados(over: Partial<DadosDoChat> = {}): DadosDoChat {
  return {
    chat: "gw_0123456789abcdef",
    versao: 3,
    token: "token-de-exemplo",
    teste: false,
    roteiro: {
      v: 1,
      start: "m1",
      nodes: [
        { id: "m1", type: "mensagem", text: "Oi! Sou da Loja Exemplo." },
        { id: "p1", type: "pergunta", text: "Você compra pra revender?", label: "Pra quê", options: [{ id: "loja", text: "Tenho loja" }, { id: "eu", text: "É pra mim" }] },
        { id: "w1", type: "campo", field: "whatsapp", text: "Qual o seu WhatsApp?", label: "WhatsApp" },
        { id: "f1", type: "fim", result: "qualificado", name: "Lojista", text: "Pronto, {nome}!", tag: "quente", code: "AT-Q" },
        { id: "f2", type: "fim", result: "desqualificado", name: "Só pra família", text: "Aqui é só atacado." },
      ],
      edges: [
        { from: "m1", out: "next", to: "p1" },
        { from: "p1", out: "loja", to: "w1" },
        { from: "p1", out: "eu", to: "f2" },
        { from: "w1", out: "next", to: "f1" },
      ],
    },
    aparencia: {
      nome: "",
      linha: "Atendimento",
      foto: null,
      cores: { topo: "#075E54", botoes: "#25D366", respostas: "#DCF8C6" },
      letra: "sistema",
      balao: { ligado: true, texto: "Fale com a gente", lado: "direita", abrirSozinhoSeg: null, telaCheiaNoCelular: true },
    },
    loja: "Loja Exemplo",
    destino: "whatsapp",
    abrirWhatsappSozinho: true,
    reconhecerRetorno: true,
    horario: "Seg a sex, 9h às 18h",
    pixel: true,
    privacidadeUrl: null,
    ...over,
  };
}

/** O que a conversa faz no navegador: lê o texto do bloco e dá `JSON.parse`. */
function lerBloco(html: string): unknown {
  const m = /<script type="application\/json" id="gw-dados">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(m, "bloco gw-dados não encontrado");
  return JSON.parse(m[1]);
}

/** U+2028 e U+2029, por código (cru, o caractere quebraria a linha do arquivo). */
const LS = String.fromCharCode(0x2028);
const PS = String.fromCharCode(0x2029);
const temSeparador = (texto: string): boolean => texto.includes(LS) || texto.includes(PS);

const quantos = (html: string, re: RegExp): number => (html.match(re) ?? []).length;

test("documento: folha e script por endereço com a versão, raiz e bloco de dados", () => {
  const html = documentoDoChat(dados(), VERSAO);
  assert.ok(html.startsWith('<!doctype html>\n<html lang="pt-BR">'));
  assert.ok(html.includes('<meta charset="utf-8">'));
  assert.ok(html.includes('<meta name="robots" content="noindex">'));
  assert.ok(html.includes("<title>Loja Exemplo</title>"));
  assert.ok(html.includes('<link rel="stylesheet" href="/chat/c.css?v=0123456789">'));
  assert.ok(html.includes('<script src="/chat/c.js?v=0123456789" defer></script>'));
  assert.ok(html.includes('<div id="gw-raiz"></div>'));
  assert.deepEqual(lerBloco(html), dados());
});

test("documento: nada inline (a CSP não tem nonce nem 'unsafe-inline')", () => {
  const html = documentoDoChat(dados({ aparencia: { ...dados().aparencia, nome: "Ateliê Exemplo", foto: "https://exemplo.supabase.co/storage/v1/object/public/chat/foto.jpg" } }), VERSAO);
  assert.equal(quantos(html, /<style/gi), 0, "<style> no documento");
  assert.equal(quantos(html, /\sstyle\s*=/gi), 0, "atributo style= no documento");
  assert.equal(quantos(html, /\son[a-z]+\s*=/gi), 0, "atributo on*= no documento");
  // Dois <script>: o bloco de dados (não executa) e o arquivo da conversa.
  assert.deepEqual(html.match(/<script[^>]*>/g), ['<script type="application/json" id="gw-dados">', '<script src="/chat/c.js?v=0123456789" defer>']);
  // Nenhum endereço de fora: tudo relativo à origem do documento.
  assert.equal(quantos(html, /(?:src|href)="(?:https?:)?\/\//g), 0);
  assert.ok(html.includes("<title>Ateliê Exemplo</title>"), "o título é o nome do topo quando a loja preencheu");
});

test("documento: texto de fora não fecha o bloco nem vira marcação", () => {
  const ataque = "</script><script>alert(1)</script>";
  const d = dados({
    loja: ataque,
    horario: `<!-- <script> ]]> & "aspas" ${LS} ${PS} </SCRIPT>`,
    aparencia: { ...dados().aparencia, linha: "<img src=x onerror=alert(1)>" },
  });
  const html = documentoDoChat(d, VERSAO);
  assert.equal(html.includes("<script>alert(1)"), false);
  assert.equal(html.includes("<img"), false);
  assert.equal(html.includes("<!--"), false);
  assert.equal(quantos(html, /<script/gi), 2);
  assert.equal(quantos(html, /<\/script>/gi), 2);
  assert.ok(html.includes("<title>&lt;/script&gt;&lt;script&gt;alert(1)&lt;/script&gt;</title>"));
  assert.equal(temSeparador(html), false);
  // O que a conversa lê é exatamente o que o servidor mandou.
  assert.deepEqual(lerBloco(html), d);
});

test("jsonParaBloco: escapa <, >, &, U+2028 e U+2029 e continua sendo o mesmo JSON", () => {
  const valor = { a: "<b>&</b>", b: [LS, PS], c: 'aspas " e barra \\' };
  const texto = jsonParaBloco(valor);
  assert.equal(/[<>&]/.test(texto) || temSeparador(texto), false);
  assert.ok(texto.includes("\\u003cb\\u003e\\u0026\\u003c/b\\u003e"));
  assert.ok(texto.includes("\\u2028") && texto.includes("\\u2029"));
  assert.deepEqual(JSON.parse(texto), valor);
});

test("versão do widget fora do formato não vira endereço", () => {
  for (const ruim of ["", "abc", "0123456789a", "012345678G", '0123456789" onload="x', "../../../x"]) {
    assert.throws(() => documentoDoChat(dados(), ruim), /Versão do widget/, ruim);
  }
});
```

- [ ] **Step 2: Rodar e ver falhar.** `npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/chat/documento.test.ts"`. Expected: FAIL, `Cannot find module './documento'`.

- [ ] **Step 3: Implementar.** Criar `documento.ts`:

```ts
/**
 * HTML do documento do chat do site (`GET /chat/<id>`). Puro, para o `tsx --test` cobrir.
 *
 * Nada de inline: a CSP do documento (`cspDoChat`) não tem nonce nem 'unsafe-inline'. Entram um
 * `<link rel="stylesheet">`, um `<script src defer>` e o bloco `application/json` com os dados (dado,
 * não executa). Cor e letra da loja chegam pelo bloco e a conversa aplica por CSSOM. Texto de fora só
 * entra por `escapeHtml` (título) ou por `jsonParaBloco` (dados).
 */
import { escapeHtml } from "@/lib/campaigns/entry-page";
import type { DadosDoChat } from "@/lib/chat/tipos";

/** Os 10 caracteres hex de `VERSAO_DO_WIDGET`. Fora disso o endereço não é montado. */
const VERSAO_RE = /^[0-9a-f]{10}$/;

/** U+2028 e U+2029 escritos por código: como caractere cru quebrariam a linha deste arquivo. */
const SEPARADORES = String.fromCharCode(0x2028, 0x2029);
const PERIGOSOS = new RegExp(`[<>&${SEPARADORES}]`, "g");

/**
 * JSON para dentro de `<script type="application/json">`. Sem `<` o texto não fecha o bloco
 * (`</script>`) nem abre comentário (`<!--`); `>` e `&` vão juntos por garantia, e os dois separadores
 * de linha porque o bloco pode um dia ser lido como JavaScript. `JSON.parse` devolve o mesmo valor.
 */
export function jsonParaBloco(valor: unknown): string {
  return JSON.stringify(valor).replace(PERIGOSOS, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

export function documentoDoChat(d: DadosDoChat, versaoDoWidget: string): string {
  if (!VERSAO_RE.test(versaoDoWidget)) throw new Error("Versão do widget fora do formato.");
  const titulo = escapeHtml(d.aparencia.nome || d.loja || "Chat");
  return [
    "<!doctype html>",
    '<html lang="pt-BR">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">',
    '<meta name="robots" content="noindex">',
    `<title>${titulo}</title>`,
    '<link rel="icon" href="data:,">',
    `<link rel="stylesheet" href="/chat/c.css?v=${versaoDoWidget}">`,
    "</head>",
    "<body>",
    '<div id="gw-raiz"></div>',
    "<noscript>Este chat precisa de JavaScript para funcionar.</noscript>",
    `<script type="application/json" id="gw-dados">${jsonParaBloco(d)}</script>`,
    `<script src="/chat/c.js?v=${versaoDoWidget}" defer></script>`,
    "</body>",
    "</html>",
    "",
  ].join("\n");
}
```

- [ ] **Step 4: Rodar e ver passar.** O comando do Step 2. Expected: PASS, 5 testes.

- [ ] **Step 5: Commit.** `git add apps/web/src/lib/chat/documento.ts apps/web/src/lib/chat/documento.test.ts; git commit -m "feat(chat): chat document HTML with no inline script or style"`

---

### Task 4: Pacote do widget (esqueleto, gerados e orçamento)

**Files:**
- Modify: `apps/web/package.json`, `package-lock.json`
- Create: `apps/web/scripts/build-chat-widget.mjs`
- Create: `apps/web/src/lib/chat/widget/conversa.ts`, `apps/web/src/lib/chat/widget/conversa.css`, `apps/web/src/lib/chat/widget/carregador.ts`
- Create: `apps/web/src/lib/chat/widget/pacote.test.ts`
- Create (gerados pelo script, commitados): `apps/web/public/chat/w.js`, `apps/web/public/chat/c.js`, `apps/web/public/chat/c.css`, `apps/web/src/lib/chat/widget/versao.gerada.ts`
- Modify: `.gitattributes`, `apps/web/eslint.config.mjs`, `.github/workflows/verify.yml`

**Interfaces:**
- Consumes: `mensagens.ts` (Task 2); o tipo `DadosDoChat` (PR 2).
- Produces:
  - `VERSAO_DO_WIDGET: string` em `src/lib/chat/widget/versao.gerada.ts` (a Task 5 importa).
  - `npm run chat:build` (grava os quatro gerados) e `npm run chat:check` (compara com o commitado e confere o orçamento; sai com 1 se houver problema).
  - Do script, para o teste: `CARREGADOR`, `CONVERSA`, `FOLHA`, `VERSAO` (caminhos relativos a `apps/web`), `ORCAMENTO_GZIP`, `tamanhoGzip(bytes)`, `montarPacote(raiz?)` → `{ versao, arquivos, entradas }`, `conferirPacote(pacote, { raiz?, orcamento? })` → `string[]`, `gravarPacote(pacote, raiz?)`.

Por que os gerados entram no git: o build da Vercel roda `next build` e não roda este script. O que garante que `public/chat/` é o que o fonte gera é a comparação byte a byte, no `npm test` (`pacote.test.ts`) e no `chat:check`. Três coisas mantêm a comparação estável entre máquinas: a versão do esbuild é exata, o script não lê o `tsconfig` do app (`tsconfigRaw: "{}"`) e o `.gitattributes` fixa `lf` nos gerados.

- [ ] **Step 1: Dependência e scripts.** Na raiz do worktree: `npm ls esbuild`. Expected: `esbuild@0.28.1` debaixo de `tsx`. Se o `tsx` de `main` já carregar outra versão, use essa mesma em todo este PR (a ideia é declarar o binário que já está instalado, sem baixar outro) e anote no PR.

Em `apps/web/package.json`, depois da linha `"painel:check": "tsx scripts/check-painel-vitrine.ts",`:

```json
    "chat:build": "node scripts/build-chat-widget.mjs",
    "chat:check": "node scripts/build-chat-widget.mjs --check",
```

E em `devDependencies`, entre `"dotenv"` e `"eslint"` (versão exata, sem `^`):

```json
    "esbuild": "0.28.1",
```

Atualizar só o lockfile (o `node_modules` do worktree é junction do checkout principal, e o esbuild já está lá): na raiz, `npm install --package-lock-only --ignore-scripts`. Expected: `git diff --stat` mostra `apps/web/package.json` e `package-lock.json`; no lockfile muda só a lista de `devDependencies` do workspace `apps/web` (a entrada `node_modules/esbuild` já existia em 0.28.1). Se o diff do lockfile trouxer outras versões mudando, pare: é o lockfile de `main` fora de sincronia, e isso se resolve em outro PR.

- [ ] **Step 2: Teste que falha.** Criar `apps/web/src/lib/chat/widget/pacote.test.ts`:

```ts
// apps/web/src/lib/chat/widget/pacote.test.ts
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import {
  CARREGADOR,
  CONVERSA,
  FOLHA,
  ORCAMENTO_GZIP,
  VERSAO,
  conferirPacote,
  gravarPacote,
  montarPacote,
  tamanhoGzip,
} from "../../../../scripts/build-chat-widget.mjs";
import { VERSAO_DO_WIDGET } from "./versao.gerada";

/**
 * O que o navegador baixa (`public/chat/*`) está commitado, e o build da Vercel não roda o
 * empacotador. Este teste refaz o pacote a partir do fonte e compara: fonte alterado sem
 * `npm run chat:build` deixa o `npm test` vermelho.
 */
const pacote = montarPacote();

/** De fora de `lib/chat` só entram estes dois, puros (a mesma lista de `lib/chat/navegador.test.ts`). */
const DE_FORA = ["src/lib/pages/phone.ts", "src/lib/custom-domains/host.ts"];

test("o pacote commitado é exatamente o que o fonte gera, dentro do orçamento", async () => {
  assert.deepEqual(conferirPacote(await pacote), []);
});

test("orçamento em gzip: carregador até 6 KB, conversa até 30 KB", async () => {
  const { arquivos } = await pacote;
  assert.equal(ORCAMENTO_GZIP[CARREGADOR], 6 * 1024);
  assert.equal(ORCAMENTO_GZIP[CONVERSA], 30 * 1024);
  assert.ok(tamanhoGzip(arquivos[CARREGADOR]) <= ORCAMENTO_GZIP[CARREGADOR], `w.js: ${tamanhoGzip(arquivos[CARREGADOR])}`);
  assert.ok(tamanhoGzip(arquivos[CONVERSA]) <= ORCAMENTO_GZIP[CONVERSA], `c.js: ${tamanhoGzip(arquivos[CONVERSA])}`);
});

test("a versão é o sha256 de c.js + c.css (10 hex) e é a que o documento usa", async () => {
  const { versao, arquivos } = await pacote;
  assert.match(versao, /^[0-9a-f]{10}$/);
  assert.equal(VERSAO_DO_WIDGET, versao);
  assert.ok(arquivos[VERSAO].toString("utf8").includes(`export const VERSAO_DO_WIDGET = "${versao}";`));
});

test("só entra no pacote o que é do navegador: nada de zod, schema, validar, server-only ou node_modules", async () => {
  const { entradas } = await pacote;
  for (const saida of [CARREGADOR, CONVERSA]) {
    assert.ok(entradas[saida].length > 0, saida);
    for (const fonte of entradas[saida]) {
      const daPasta = /^src\/lib\/chat\/[a-z0-9./-]+\.ts$/.test(fonte) && !/\/(schema|validar)\.ts$/.test(fonte);
      assert.ok(daPasta || DE_FORA.includes(fonte), `${saida} empacota ${fonte}`);
    }
  }
  for (const fonte of entradas[FOLHA]) assert.match(fonte, /^src\/lib\/chat\/widget\/[a-z0-9.-]+\.css$/);
});

test("arquivos do navegador: IIFE, só ASCII, sem eval, sem sourcemap e sem import em tempo de execução", async () => {
  const { arquivos } = await pacote;
  for (const saida of [CARREGADOR, CONVERSA]) {
    const texto = arquivos[saida].toString("utf8");
    assert.ok(texto.startsWith("(()=>{"), `${saida} não é IIFE`);
    // ASCII: o w.js roda em página de cliente com qualquer codificação.
    assert.equal(arquivos[saida].every((b) => b < 128), true, `${saida} tem byte fora do ASCII`);
    for (const proibido of ["eval(", "new Function", "sourceMappingURL", "import(", "require("]) {
      assert.equal(texto.includes(proibido), false, `${saida}: ${proibido}`);
    }
  }
});

test("a conferência acusa arquivo que falta, arquivo diferente e pacote acima do orçamento", async () => {
  const p = await pacote;
  const raiz = mkdtempSync(path.join(tmpdir(), "chat-pacote-"));
  try {
    const faltando = conferirPacote(p, { raiz });
    assert.equal(faltando.length, 4);
    assert.ok(faltando.every((f) => f.includes("não existe")));

    gravarPacote(p, raiz);
    assert.deepEqual(conferirPacote(p, { raiz }), []);

    // O fonte mudou (um byte a mais no carregador) e ninguém rodou o chat:build.
    const mudou = { arquivos: { ...p.arquivos, [CARREGADOR]: Buffer.concat([p.arquivos[CARREGADOR], Buffer.from(";")]) } };
    const diferente = conferirPacote(mudou, { raiz });
    assert.equal(diferente.length, 1);
    assert.ok(diferente[0].startsWith(`${CARREGADOR}: diferente do que o fonte gera`));

    const estourou = conferirPacote(p, { raiz, orcamento: { [CARREGADOR]: 10 } });
    assert.equal(estourou.length, 1);
    assert.match(estourou[0], /w\.js: \d+ bytes em gzip, acima do orçamento de 10\./);
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});
```

- [ ] **Step 3: Rodar e ver falhar.** Em `apps/web`: `npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/chat/widget/pacote.test.ts"`. Expected: FAIL, `Cannot find module '../../../../scripts/build-chat-widget.mjs'`.

- [ ] **Step 4: O script.** Criar `apps/web/scripts/build-chat-widget.mjs`:

```js
// apps/web/scripts/build-chat-widget.mjs
/**
 * Pacote do widget do chat do site: o TypeScript de `src/lib/chat/widget/` vira os três arquivos
 * estáticos que o navegador baixa, mais a versão que o documento `/chat/<id>` põe no `?v=`.
 *
 *   npm run chat:build   empacota e GRAVA os quatro arquivos (commitar junto com o fonte)
 *   npm run chat:check   empacota em memória e compara com o que está commitado; confere o orçamento
 *
 * Os gerados entram no git de propósito: o build da Vercel não roda este script. Quem garante que
 * eles são o que o fonte gera é a comparação byte a byte (aqui e em `widget/pacote.test.ts`), e por
 * isso a versão do esbuild em `package.json` é exata e o `.gitattributes` fixa `eol=lf` nos gerados.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

import { build } from "esbuild";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FONTE = "src/lib/chat/widget";

/** Caminhos dos gerados, relativos a `apps/web`. */
export const CARREGADOR = "public/chat/w.js";
export const CONVERSA = "public/chat/c.js";
export const FOLHA = "public/chat/c.css";
export const VERSAO = "src/lib/chat/widget/versao.gerada.ts";

/** Teto de cada arquivo depois do gzip (nível 9), em bytes. */
export const ORCAMENTO_GZIP = { [CARREGADOR]: 6 * 1024, [CONVERSA]: 30 * 1024 };

/** @param {Uint8Array} bytes */
export function tamanhoGzip(bytes) {
  return gzipSync(bytes, { level: 9 }).length;
}

/**
 * Um arquivo de entrada, um de saída, nada gravado em disco.
 * @param {string} raiz
 * @param {string} entrada
 * @param {import("esbuild").BuildOptions} extra
 */
async function empacotar(raiz, entrada, extra) {
  const resultado = await build({
    absWorkingDir: raiz,
    entryPoints: [`${FONTE}/${entrada}`],
    bundle: true,
    write: false,
    minify: true,
    sourcemap: false,
    legalComments: "none",
    metafile: true,
    logLevel: "silent",
    // O alias do app (`@/` = `src/`), escrito aqui: `lib/chat/campos.ts` e `dominios.ts` importam por ele.
    // `tsconfigRaw` vazio: o pacote não muda quando o tsconfig do app muda.
    alias: { "@": path.join(raiz, "src") },
    tsconfigRaw: "{}",
    ...extra,
  });
  return {
    bytes: Buffer.from(resultado.outputFiles[0].contents),
    // Os fontes que entraram no arquivo, relativos a `apps/web`.
    entradas: Object.keys(resultado.metafile.inputs).sort(),
  };
}

/**
 * Empacota tudo em memória.
 * @param {string} [raiz] pasta do app (`apps/web`)
 */
export async function montarPacote(raiz = RAIZ) {
  const navegador = { format: /** @type {const} */ ("iife"), platform: /** @type {const} */ ("browser"), target: "es2017" };
  const carregador = await empacotar(raiz, "carregador.ts", navegador);
  const conversa = await empacotar(raiz, "conversa.ts", navegador);
  // Endereço absoluto (`url(/fonts/...)`) fica como está: quem serve é o próprio site.
  const folha = await empacotar(raiz, "conversa.css", { external: ["/*"] });

  const versao = createHash("sha256").update(conversa.bytes).update(folha.bytes).digest("hex").slice(0, 10);
  const moduloDaVersao = Buffer.from(
    [
      "// Gerado por `npm run chat:build` (scripts/build-chat-widget.mjs). Não editar à mão.",
      "/** 10 primeiros caracteres do sha256 de `public/chat/c.js` seguido de `public/chat/c.css`. */",
      `export const VERSAO_DO_WIDGET = "${versao}";`,
      "",
    ].join("\n"),
    "utf8",
  );

  return {
    versao,
    /** @type {Record<string, Buffer>} */
    arquivos: { [CARREGADOR]: carregador.bytes, [CONVERSA]: conversa.bytes, [FOLHA]: folha.bytes, [VERSAO]: moduloDaVersao },
    /** @type {Record<string, string[]>} */
    entradas: { [CARREGADOR]: carregador.entradas, [CONVERSA]: conversa.entradas, [FOLHA]: folha.entradas },
  };
}

/**
 * O que está errado, uma frase por problema. Lista vazia = pacote em dia e dentro do orçamento.
 * @param {{ arquivos: Record<string, Buffer> }} pacote
 * @param {{ raiz?: string, orcamento?: Record<string, number> }} [opcoes]
 * @returns {string[]}
 */
export function conferirPacote(pacote, { raiz = RAIZ, orcamento = ORCAMENTO_GZIP } = {}) {
  const problemas = [];
  for (const [caminho, bytes] of Object.entries(pacote.arquivos)) {
    const noDisco = path.join(raiz, caminho);
    if (!existsSync(noDisco)) problemas.push(`${caminho}: não existe. Rode npm run chat:build e commite.`);
    else if (!readFileSync(noDisco).equals(bytes)) {
      problemas.push(`${caminho}: diferente do que o fonte gera. Rode npm run chat:build e commite.`);
    }
    const teto = orcamento[caminho];
    if (teto !== undefined && tamanhoGzip(bytes) > teto) {
      problemas.push(`${caminho}: ${tamanhoGzip(bytes)} bytes em gzip, acima do orçamento de ${teto}.`);
    }
  }
  return problemas;
}

/**
 * @param {{ arquivos: Record<string, Buffer> }} pacote
 * @param {string} [raiz]
 */
export function gravarPacote(pacote, raiz = RAIZ) {
  for (const [caminho, bytes] of Object.entries(pacote.arquivos)) {
    const noDisco = path.join(raiz, caminho);
    mkdirSync(path.dirname(noDisco), { recursive: true });
    writeFileSync(noDisco, bytes);
  }
}

async function principal() {
  const conferir = process.argv.includes("--check");
  const pacote = await montarPacote();
  if (!conferir) gravarPacote(pacote);
  for (const [caminho, bytes] of Object.entries(pacote.arquivos)) {
    if (caminho === VERSAO) continue;
    const teto = ORCAMENTO_GZIP[caminho];
    console.log(`${caminho}  ${bytes.length} bytes, ${tamanhoGzip(bytes)} em gzip${teto ? ` (teto ${teto})` : ""}`);
  }
  console.log(`VERSAO_DO_WIDGET  ${pacote.versao}`);
  const problemas = conferirPacote(pacote);
  for (const problema of problemas) console.error(problema);
  process.exitCode = problemas.length === 0 ? 0 : 1;
}

// Só roda quando chamado direto (`node scripts/build-chat-widget.mjs`), não quando o teste importa.
// Sem `await` no topo do arquivo: o tsx carrega este módulo como CommonJS quando o teste o importa.
if (process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) {
  principal().catch((erro) => {
    console.error(erro);
    process.exitCode = 1;
  });
}
```

Dois detalhes que o teste depende e que não são óbvios:

- Não há `await` no topo do arquivo. O `tsx` carrega este módulo como CommonJS quando o teste o importa (o `apps/web/package.json` não tem `"type": "module"`), e `await` no topo falha ali com `Top-level await is currently not supported with the "cjs" output format`.
- O bloco do fim só roda quando o arquivo é o próprio comando (`node scripts/build-chat-widget.mjs`). A comparação é sem diferenciar maiúscula por causa da letra do drive no Windows.

- [ ] **Step 5: Os três fontes.** São esqueletos: provam o caminho inteiro (documento, bloco de dados, `pronto`, `ola`, `tamanho`) e seguram os nomes. O PR 5 troca `conversa.ts` e `conversa.css` inteiros; o PR 6 troca `carregador.ts` inteiro.

`apps/web/src/lib/chat/widget/conversa.ts`:

```ts
/**
 * Conversa (`/chat/c.js`): ESQUELETO do PR 4. O PR 5 troca este arquivo inteiro.
 *
 * Roda dentro do documento `/chat/<id>`, carregada com `defer`. O que este esqueleto já prova de ponta
 * a ponta: lê o bloco `gw-dados`, desenha em `gw-raiz` sem tocar em `innerHTML`, avisa `pronto` à
 * página de cima e, depois do `ola`, pede um `tamanho` só para a origem que embutiu.
 */
import type { DadosDoChat } from "../tipos";
import { lerDoCarregador, type DaConversa } from "./mensagens";

function lerDados(): DadosDoChat | null {
  const bloco = document.getElementById("gw-dados");
  if (!bloco) return null;
  try {
    return JSON.parse(bloco.textContent || "") as DadosDoChat;
  } catch {
    return null;
  }
}

function linha(tag: string, classe: string, texto: string): HTMLElement {
  const el = document.createElement(tag);
  el.className = classe;
  el.textContent = texto;
  return el;
}

function iniciar(): void {
  const dados = lerDados();
  const raiz = document.getElementById("gw-raiz");
  if (!dados || !raiz) return;

  raiz.appendChild(linha("h1", "gw-topo", dados.aparencia.nome || dados.loja));
  if (dados.teste) raiz.appendChild(linha("p", "gw-teste", "Conversa de teste: nada é gravado."));

  // Aberto direto (sem iframe): página inteira, sem ninguém para avisar.
  const cima = window.parent;
  if (cima === window) return;

  /** A origem de quem embutiu. Só existe depois do `ola`. */
  let site: string | null = null;
  const enviar = (m: DaConversa, destino: string): void => cima.postMessage(m, destino);

  window.addEventListener("message", (e: MessageEvent) => {
    if (e.source !== cima) return;
    const m = lerDoCarregador(e.data);
    if (!m || m.tipo !== "ola" || site !== null) return;
    // Página de cima sem origem (sandbox, `data:`): não há para onde responder com endereço certo.
    if (e.origin === "null") return;
    site = e.origin;
    enviar(
      { girumoChat: 1, tipo: "tamanho", modo: m.inline ? "inline" : "painel", largura: 380, altura: 560, lado: dados.aparencia.balao.lado },
      site,
    );
  });

  // Antes do `ola` a conversa não sabe quem embutiu. `pronto` não leva dado nenhum e é a única
  // mensagem com "*": site fora da lista nem chega aqui, o `frame-ancestors` barra o documento.
  enviar({ girumoChat: 1, tipo: "pronto" }, "*");
}

iniciar();
```

`apps/web/src/lib/chat/widget/conversa.css`:

```css
/*
 * Conversa do chat do site (`/chat/c.css`): ESQUELETO do PR 4. O PR 5 troca este arquivo inteiro.
 * Fica o que o documento exige: página sem margem e a raiz ocupando a janela (ou o iframe) toda.
 */
html,
body {
  height: 100%;
  margin: 0;
}

body {
  background: #ffffff;
  color: #111b21;
  font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  font-size: 16px;
  line-height: 1.4;
}

#gw-raiz {
  display: flex;
  flex-direction: column;
  min-height: 100%;
}

.gw-topo {
  margin: 0;
  padding: 14px 16px;
  background: #075e54;
  color: #ffffff;
  font-size: 16px;
  font-weight: 600;
}

.gw-teste {
  margin: 0;
  padding: 8px 16px;
  background: #fff3c4;
  color: #5c4400;
  font-size: 13px;
}
```

`apps/web/src/lib/chat/widget/carregador.ts`:

```ts
/**
 * Carregador (`/chat/w.js`): ESQUELETO do PR 4. O PR 6 troca este arquivo inteiro.
 *
 * Roda na página do cliente, pela linha `<script async src=".../chat/w.js" data-girumo-chat="gw_…">`.
 * O que este esqueleto já prova de ponta a ponta: cria o iframe do documento na origem do próprio
 * script, só mostra depois do `pronto` e só obedece mensagem que vem daquele iframe e daquela origem.
 * Origem do anúncio, balão, encaixado, botões, pixel e WhatsApp são do PR 6.
 */
import { ID_DO_CHAT_RE, lerDaConversa, origemLimpa, type DoCarregador } from "./mensagens";

function iniciar(): void {
  const script = document.currentScript as HTMLScriptElement | null;
  const id = (script && script.getAttribute("data-girumo-chat")) || "";
  if (!script || !ID_DO_CHAT_RE.test(id)) return;

  let origem: string;
  try {
    origem = new URL(script.src).origin;
  } catch {
    return;
  }

  const quadro = document.createElement("iframe");
  quadro.src = `${origem}/chat/${id}`;
  quadro.title = "Chat";
  // Escondido até o `pronto`: site fora da lista do chat nunca vê nada (o navegador barra o documento).
  quadro.style.cssText = "position:fixed;right:16px;bottom:16px;width:0;height:0;border:0;display:none;z-index:2147483000";

  window.addEventListener("message", (e: MessageEvent) => {
    const janela = quadro.contentWindow;
    if (!janela || e.source !== janela || e.origin !== origem) return;
    const m = lerDaConversa(e.data);
    if (!m) return;
    if (m.tipo === "pronto") {
      const ola: DoCarregador = {
        girumoChat: 1,
        tipo: "ola",
        origem: origemLimpa({ pagina: location.href, entrada: location.href, referrer: document.referrer }),
        celular: /Android|iPhone|iPad|iPod/i.test(navigator.userAgent),
        inline: false,
        largura: window.innerWidth,
      };
      janela.postMessage(ola, origem);
    } else if (m.tipo === "tamanho") {
      quadro.style.width = `${m.largura}px`;
      quadro.style.height = `${m.altura}px`;
      quadro.style.left = m.lado === "esquerda" ? "16px" : "auto";
      quadro.style.right = m.lado === "esquerda" ? "auto" : "16px";
      quadro.style.display = m.modo === "oculto" ? "none" : "block";
    }
  });

  const colocar = (): void => void document.body.appendChild(quadro);
  if (document.body) colocar();
  else document.addEventListener("DOMContentLoaded", colocar);
}

iniciar();
```

- [ ] **Step 6: Fim de linha e lint.** Acrescentar ao fim do `.gitattributes` (raiz):

```gitattributes

# Pacote do widget do chat do site: gerado e comparado byte a byte com o que o fonte gera
# (apps/web/scripts/build-chat-widget.mjs). Com CRLF no checkout a comparação falharia.
apps/web/public/chat/* text eol=lf
apps/web/src/lib/chat/widget/versao.gerada.ts text eol=lf
```

Em `apps/web/eslint.config.mjs`, dentro de `globalIgnores([...])`, depois de `"e2e-results/**",`:

```js
    // Pacote do widget do chat do site: saída minificada do esbuild (scripts/build-chat-widget.mjs).
    // O fonte, em src/lib/chat/widget/, é que passa pelo lint.
    "public/chat/**",
```

- [ ] **Step 7: Gerar.** Em `apps/web`: `npm run chat:build`. Expected (números do rascunho deste plano, com os fontes copiados como estão acima):

```text
public/chat/w.js  2878 bytes, 1357 em gzip (teto 6144)
public/chat/c.js  2028 bytes, 971 em gzip (teto 30720)
public/chat/c.css  402 bytes, 258 em gzip
VERSAO_DO_WIDGET  07c5e2fa18
```

Comentário diferente não muda nada (o minificador tira). Uma letra diferente num texto muda o tamanho e a versão, e isso não é erro: o que vale é o que o seu fonte gera. Conferir que nasceram os quatro: `git status --short apps/web/public/chat apps/web/src/lib/chat/widget/versao.gerada.ts`.

- [ ] **Step 8: Rodar e ver passar.** O comando do Step 3. Expected: PASS, 6 testes. Depois `npm run chat:check`. Expected: as mesmas quatro linhas e código de saída 0.

Prova de que a conferência acusa (um minuto, e é o que o CI vai fazer por você): troque uma letra do texto `Conversa de teste: nada é gravado.` em `conversa.ts` e rode `npm run chat:check`. Expected: código de saída 1 e as duas linhas `public/chat/c.js: diferente do que o fonte gera. Rode npm run chat:build e commite.` e `src/lib/chat/widget/versao.gerada.ts: diferente do que o fonte gera. Rode npm run chat:build e commite.`. Desfaça a troca e rode de novo: 0.

Lint dos arquivos novos: `npx eslint scripts/build-chat-widget.mjs src/lib/chat/widget`. Expected: sem saída.

- [ ] **Step 9: CI.** Em `.github/workflows/verify.yml`, no job `verify`, depois do passo `- run: npm run --workspace apps/web painel:check`:

```yaml

      # Pacote do widget do chat do site: o que esta commitado em apps/web/public/chat/ tem de
      # ser exatamente o que o fonte gera, e caber no orcamento em gzip. O `npm test` cobre o
      # mesmo (widget/pacote.test.ts); aqui falha em ~1s, antes do verify-local.
      - run: npm run --workspace apps/web chat:check
```

- [ ] **Step 10: Commit.**

```powershell
git add apps/web/package.json package-lock.json apps/web/scripts/build-chat-widget.mjs apps/web/src/lib/chat/widget apps/web/public/chat .gitattributes apps/web/eslint.config.mjs .github/workflows/verify.yml
git commit -m "feat(chat): widget bundle skeleton with committed build output and gzip budget"
```

Depois do commit: `git ls-files --eol apps/web/public/chat apps/web/src/lib/chat/widget/versao.gerada.ts`. Expected: `i/lf` e `attr/text eol=lf` nos quatro.

---

### Task 5: `responderDocumento` e a rota `/chat/[id]`

**Files:**
- Create: `apps/web/src/lib/chat/rota-publica.ts`
- Create: `apps/web/src/lib/chat/rota-publica.test.ts`
- Create: `apps/web/src/app/chat/[id]/route.ts`

**Interfaces:**
- Consumes: `documentoDoChat` (Task 3), `cspDoChat` (Task 1), `VERSAO_DO_WIDGET` (Task 4); do PR 2, `ancestraisDoChat` (`lib/chat/dominios.ts`), `ID_PUBLICO_RE` (`lib/chat/schema.ts`) e `DadosDoChat`; do PR 3, `assinarToken`, `lerToken`, `VALIDADE_DO_TOKEN_MS`, `VALIDADE_DO_TOKEN_DE_TESTE_MS` (`lib/chat/token.ts`), `chatPublicado`, `chatParaTeste` e `ChatPublicado` (`lib/stores/chat-flows.ts`); de `main`, `isFirstPartyHost` e `hostnameFromHostHeader` (`lib/custom-domains/host.ts`) e `APP_HOST` (`lib/domain-redirects.ts`).
- Produces:
  - `responderDocumento(req: Request, id: string, deps?: DepsDoDocumento): Promise<Response>`.
  - `type DepsDoDocumento = { publicado; paraTeste; lerToken; assinarToken; agora }` (as funções da store e do token, mais o relógio).
  - `GET` e `HEAD` em `/chat/[id]`.

O que o handler decide, na ordem:

1. `?teste` presente (mesmo vazio) muda o cache da resposta inteira para `private, no-store`, inclusive o do 404.
2. Host que não é do Girumo ou id fora de `ID_PUBLICO_RE`: 404 sem consultar nada.
3. Com `?teste`: `lerToken` tem de devolver um token com `teste: true` e `chat` igual ao id. Qualquer outra coisa é 404. **Nunca cai no publicado.** Token bom: `chatParaTeste(id)`.
4. Sem `?teste`: `chatPublicado(id)` (a store já devolve `null` para rascunho, pausado e loja sem `chat_enabled`).
5. Assina o token do documento (24 h e a versão publicada; ou 30 min, `teste: true` e versão 0).
6. `frame-ancestors`: `ancestraisDoChat(chat.dominios)` no publicado; `'self'` e `https://app.girumo.com.br` no teste.
7. Store lançou: 503 de texto, `no-store`, `frame-ancestors 'none'`, e uma linha de log com o id público (ou `id fora do formato`), sem dado de pessoa.

A rota fica pronta nesta task, mas ainda não abre: até a Task 6 o middleware manda `/chat/<id>` para o login e a regra global põe `X-Frame-Options: DENY`. É de propósito: a rota só fica alcançável quando os registros entram, de uma vez.

- [ ] **Step 1: Teste que falha.** Criar `rota-publica.test.ts`:

```ts
// apps/web/src/lib/chat/rota-publica.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";

import { ancestraisDoChat } from "@/lib/chat/dominios";
import type { DadosDoChat } from "@/lib/chat/tipos";
import { VERSAO_DO_WIDGET } from "@/lib/chat/widget/versao.gerada";
import type { ChatPublicado } from "@/lib/stores/chat-flows";

import { responderDocumento, type DepsDoDocumento } from "./rota-publica";

/** `responderDocumento` com store, token e relógio trocados por funções (`DepsDoDocumento`). */

const ID = "gw_0123456789abcdef";
const OUTRO = "gw_fedcba9876543210";
const AGORA = new Date("2026-12-07T15:00:00Z");
const NUMERO = "+5511900000000";
const CACHE_PUBLICO = "public, max-age=0, s-maxage=60, stale-while-revalidate=300";

function chat(over: Partial<ChatPublicado> = {}): ChatPublicado {
  return {
    id: "3f2a1b4c-5d6e-4f70-8a91-b2c3d4e5f607",
    tenantId: "loja-a",
    publicId: ID,
    versao: 3,
    roteiro: {
      v: 1,
      start: "w1",
      nodes: [
        { id: "w1", type: "campo", field: "whatsapp", text: "Qual o seu WhatsApp?", label: "WhatsApp" },
        { id: "f1", type: "fim", result: "qualificado", name: "Lojista", text: "Pronto!", tag: "quente", code: "AT-Q" },
      ],
      edges: [{ from: "w1", out: "next", to: "f1" }],
    },
    aparencia: {
      nome: "",
      linha: "Atendimento",
      foto: null,
      cores: { topo: "#075E54", botoes: "#25D366", respostas: "#DCF8C6" },
      letra: "sistema",
      balao: { ligado: true, texto: "", lado: "direita", abrirSozinhoSeg: null, telaCheiaNoCelular: true },
    },
    ajustes: {
      destino: { tipo: "whatsapp", numero: NUMERO },
      deepLink: true,
      abrirWhatsappSozinho: true,
      reconhecerRetorno: false,
      horario: "Seg a sex, 9h às 18h",
      pixel: { navegador: true, servidor: false },
      privacidadeUrl: "https://loja-exemplo.com.br/privacidade",
    },
    dominios: ["loja-exemplo.com.br"],
    campaignId: null,
    nomeDaLoja: "Loja Exemplo",
    ...over,
  };
}

type Opcoes = { publicado?: ChatPublicado | null | Error; rascunho?: ChatPublicado | null | Error; tokens?: Record<string, { chat: string; versao: number; teste: boolean }> };

function cenario(o: Opcoes = {}) {
  const chamadas: string[] = [];
  const assinados: { chat: string; versao: number; teste: boolean; validade: Date }[] = [];
  const valor = (v: ChatPublicado | null | Error | undefined, padrao: ChatPublicado | null): ChatPublicado | null => {
    if (v instanceof Error) throw v;
    return v === undefined ? padrao : v;
  };
  const deps: DepsDoDocumento = {
    publicado: async (id) => {
      chamadas.push(`publicado:${id}`);
      return valor(o.publicado, chat());
    },
    paraTeste: async (id) => {
      chamadas.push(`teste:${id}`);
      return valor(o.rascunho, chat({ versao: 0 }));
    },
    lerToken: (token, agora) => {
      chamadas.push(`token:${token}:${agora?.toISOString()}`);
      return o.tokens?.[token] ?? null;
    },
    assinarToken: (t) => {
      assinados.push(t);
      return `assinado-${assinados.length}`;
    },
    agora: () => AGORA,
  };
  return { deps, chamadas, assinados };
}

function pedido(caminho: string, i: { metodo?: string; host?: string } = {}): Request {
  return new Request(`https://www.girumo.com.br${caminho}`, { method: i.metodo ?? "GET", headers: { host: i.host ?? "www.girumo.com.br" } });
}

function dadosDe(html: string): DadosDoChat {
  const m = /<script type="application\/json" id="gw-dados">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(m, "bloco gw-dados não encontrado");
  return JSON.parse(m[1]) as DadosDoChat;
}

const ancestrais = (res: Response): string =>
  (res.headers.get("content-security-policy") ?? "").split("; ").find((d) => d.startsWith("frame-ancestors ")) ?? "";

test("publicado: 200, cache de 60 s na CDN, CSP com os sites do chat, sem X-Frame-Options", async () => {
  const { deps, chamadas, assinados } = cenario();
  const res = await responderDocumento(pedido(`/chat/${ID}`), ID, deps);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal(res.headers.get("x-robots-tag"), "noindex");
  assert.equal(res.headers.get("cache-control"), CACHE_PUBLICO);
  assert.equal(res.headers.get("x-frame-options"), null);
  assert.ok(res.headers.get("content-security-policy")?.startsWith("default-src 'none'; script-src 'self'; style-src 'self'; "));
  assert.equal(ancestrais(res), `frame-ancestors ${ancestraisDoChat(["loja-exemplo.com.br"]).join(" ")}`);
  assert.ok(ancestrais(res).includes("https://loja-exemplo.com.br"));
  assert.deepEqual(chamadas, [`publicado:${ID}`]);
  // O token do documento: daquele chat, da versão publicada, 24 h.
  assert.deepEqual(assinados, [{ chat: ID, versao: 3, teste: false, validade: new Date("2026-12-08T15:00:00Z") }]);

  const html = await res.text();
  assert.ok(html.includes(`<script src="/chat/c.js?v=${VERSAO_DO_WIDGET}" defer></script>`));
  assert.ok(html.includes(`<link rel="stylesheet" href="/chat/c.css?v=${VERSAO_DO_WIDGET}">`));
  const c = chat();
  assert.deepEqual(dadosDe(html), {
    chat: ID,
    versao: 3,
    token: "assinado-1",
    teste: false,
    roteiro: c.roteiro,
    aparencia: c.aparencia,
    loja: "Loja Exemplo",
    destino: "whatsapp",
    abrirWhatsappSozinho: true,
    reconhecerRetorno: false,
    horario: "Seg a sex, 9h às 18h",
    pixel: true,
    privacidadeUrl: "https://loja-exemplo.com.br/privacidade",
  });
});

test("o número da vendedora, a loja e a campanha não vão no documento", async () => {
  const { deps } = cenario({ publicado: chat({ campaignId: "9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a" }) });
  const html = await (await responderDocumento(pedido(`/chat/${ID}`), ID, deps)).text();
  for (const segredo of ["5511900000000", "loja-a", "3f2a1b4c-5d6e-4f70-8a91-b2c3d4e5f607", "9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a", "deepLink", "servidor"]) {
    assert.equal(html.includes(segredo), false, segredo);
  }
});

test("chat sem site autorizado: abre direto, mas ninguém embute", async () => {
  const { deps } = cenario({ publicado: chat({ dominios: [] }) });
  const res = await responderDocumento(pedido(`/chat/${ID}`), ID, deps);
  assert.equal(res.status, 200);
  assert.equal(ancestrais(res), "frame-ancestors 'none'");
});

test("404: id fora do formato nem consulta; chat que não existe, rascunho, pausado ou loja sem liberação", async () => {
  for (const ruim of ["abc", "gw_0123456789ABCDEF", "gw_0123456789abcde", `${ID}x`, "w.js"]) {
    const { deps, chamadas } = cenario();
    const res = await responderDocumento(pedido(`/chat/${ruim}`), ruim, deps);
    assert.equal(res.status, 404, ruim);
    assert.deepEqual(chamadas, [], ruim);
  }
  // A store devolve null para rascunho, pausado e loja sem `chat_enabled` (PR 3).
  const { deps, assinados } = cenario({ publicado: null });
  const res = await responderDocumento(pedido(`/chat/${ID}`), ID, deps);
  assert.equal(res.status, 404);
  assert.equal(await res.text(), "");
  assert.equal(res.headers.get("cache-control"), CACHE_PUBLICO);
  assert.equal(res.headers.get("x-robots-tag"), "noindex");
  assert.equal(ancestrais(res), "frame-ancestors 'none'");
  assert.equal(res.headers.get("x-frame-options"), null);
  assert.deepEqual(assinados, []);
  // Store que devolve outro chat: não vira documento.
  const trocado = cenario({ publicado: chat({ publicId: OUTRO }) });
  assert.equal((await responderDocumento(pedido(`/chat/${ID}`), ID, trocado.deps)).status, 404);
});

test("domínio do lojista: 404 sem consultar (o chat só mora nos hosts do Girumo)", async () => {
  const { deps, chamadas } = cenario();
  const res = await responderDocumento(pedido(`/chat/${ID}`, { host: "links.loja-exemplo.com.br" }), ID, deps);
  assert.equal(res.status, 404);
  assert.deepEqual(chamadas, []);
  // Preview da Vercel e dev local continuam abrindo.
  for (const host of ["girumo-git-main-time.vercel.app", "localhost:3000"]) {
    assert.equal((await responderDocumento(pedido(`/chat/${ID}`, { host }), ID, cenario().deps)).status, 200, host);
  }
});

test("teste: token daquele chat mostra o rascunho, sem cache, só no próprio site e no painel", async () => {
  const { deps, chamadas, assinados } = cenario({ tokens: { bom: { chat: ID, versao: 0, teste: true } } });
  const res = await responderDocumento(pedido(`/chat/${ID}?teste=bom`), ID, deps);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "private, no-store");
  assert.equal(ancestrais(res), "frame-ancestors 'self' https://app.girumo.com.br");
  assert.equal(res.headers.get("x-frame-options"), null);
  assert.deepEqual(chamadas, [`token:bom:${AGORA.toISOString()}`, `teste:${ID}`]);
  // Token novo de 30 min, de teste e com versão 0, para as rotas responderem sem gravar.
  assert.deepEqual(assinados, [{ chat: ID, versao: 0, teste: true, validade: new Date("2026-12-07T15:30:00Z") }]);
  const dados = dadosDe(await res.text());
  assert.equal(dados.teste, true);
  assert.equal(dados.versao, 0);
  assert.equal(dados.token, "assinado-1");
});

test("teste com token ruim é 404 sem cache e NUNCA cai no publicado", async () => {
  const tokens = { "de-outro": { chat: OUTRO, versao: 0, teste: true }, "de-visita": { chat: ID, versao: 3, teste: false } };
  for (const token of ["", "lixo", "de-outro", "de-visita"]) {
    const { deps, chamadas, assinados } = cenario({ tokens });
    const res = await responderDocumento(pedido(`/chat/${ID}?teste=${token}`), ID, deps);
    assert.equal(res.status, 404, token);
    assert.equal(await res.text(), "", token);
    assert.equal(res.headers.get("cache-control"), "private, no-store", token);
    assert.equal(ancestrais(res), "frame-ancestors 'none'", token);
    assert.equal(chamadas.some((c) => c.startsWith("publicado:") || c.startsWith("teste:")), false, token);
    assert.deepEqual(assinados, [], token);
  }
  // Token bom, mas o chat sumiu ou a loja perdeu a liberação.
  const sumiu = cenario({ tokens: { bom: { chat: ID, versao: 0, teste: true } }, rascunho: null });
  const res = await responderDocumento(pedido(`/chat/${ID}?teste=bom`), ID, sumiu.deps);
  assert.equal(res.status, 404);
  assert.equal(res.headers.get("cache-control"), "private, no-store");
});

test("banco fora: 503 de texto, sem cache e sem deixar embutir", async (t) => {
  t.mock.method(console, "error", () => {});
  const { deps } = cenario({ publicado: new Error("banco fora") });
  const res = await responderDocumento(pedido(`/chat/${ID}`), ID, deps);
  assert.equal(res.status, 503);
  assert.equal(res.headers.get("content-type"), "text/plain; charset=utf-8");
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(ancestrais(res), "frame-ancestors 'none'");
  assert.equal(await res.text(), "Não conseguimos abrir agora. Tente de novo em instantes.");
});

test("HEAD responde como o GET", async () => {
  const res = await responderDocumento(pedido(`/chat/${ID}`, { metodo: "HEAD" }), ID, cenario().deps);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), CACHE_PUBLICO);
});
```

- [ ] **Step 2: Rodar e ver falhar.** `npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/chat/rota-publica.test.ts"`. Expected: FAIL, `Cannot find module './rota-publica'`.

- [ ] **Step 3: Implementar.** Criar `rota-publica.ts`:

```ts
// apps/web/src/lib/chat/rota-publica.ts
import "server-only";

import { documentoDoChat } from "@/lib/chat/documento";
import { ancestraisDoChat } from "@/lib/chat/dominios";
import { ID_PUBLICO_RE } from "@/lib/chat/schema";
import type { DadosDoChat } from "@/lib/chat/tipos";
import { VALIDADE_DO_TOKEN_DE_TESTE_MS, VALIDADE_DO_TOKEN_MS, assinarToken, lerToken } from "@/lib/chat/token";
import { VERSAO_DO_WIDGET } from "@/lib/chat/widget/versao.gerada";
import { hostnameFromHostHeader, isFirstPartyHost } from "@/lib/custom-domains/host";
import { APP_HOST } from "@/lib/domain-redirects";
import { cspDoChat } from "@/lib/security/csp";
import { chatParaTeste, chatPublicado, type ChatPublicado } from "@/lib/stores/chat-flows";

/**
 * `GET|HEAD /chat/<id>` — o documento que o carregador põe num iframe no site do cliente (plano
 * chat-do-site PR 4). Também abre direto, em página inteira.
 *
 * A CSP sai DAQUI, não do middleware: o `frame-ancestors` são os sites que aquele chat autorizou. O
 * documento não tem nada inline, então é o mesmo para toda visita e fica 60 s na CDN. Os outros
 * headers de segurança (`X-Content-Type-Options`, `Referrer-Policy`, HSTS) vêm da regra `/chat/:path*`
 * do next.config: um dono por header, para nenhum sair em dobro.
 *
 * Store, token e relógio entram por parâmetro para o teste trocá-los sem rede (o desenho de
 * `lib/bio/rota-publica.ts`).
 */
const DEPS = {
  publicado: chatPublicado,
  paraTeste: chatParaTeste,
  lerToken,
  assinarToken,
  agora: (): Date => new Date(),
};
export type DepsDoDocumento = typeof DEPS;

const CACHE_PUBLICO = "public, max-age=0, s-maxage=60, stale-while-revalidate=300";
/** O documento de teste mostra o rascunho e depende do token da query: nunca em cache compartilhado. */
const CACHE_DO_TESTE = "private, no-store";
const NINGUEM: readonly string[] = [];
/** A conversa de teste abre direto e na prévia do painel (PR 9), que mora em `app.`. */
const QUEM_EMBUTE_O_TESTE: readonly string[] = ["'self'", `https://${APP_HOST}`];

function cabecalho(cache: string, ancestrais: readonly string[], tipo = "text/html; charset=utf-8"): Record<string, string> {
  return {
    "content-type": tipo,
    "x-robots-tag": "noindex",
    "cache-control": cache,
    "content-security-policy": cspDoChat({ ancestrais }),
  };
}

/** Corpo vazio e `frame-ancestors 'none'`: dentro de um iframe o navegador nem desenha, e o carregador nunca recebe `pronto`. */
function naoEncontrado(cache: string): Response {
  return new Response(null, { status: 404, headers: cabecalho(cache, NINGUEM) });
}

/** O bloco `gw-dados`. Do destino vai só o tipo: o número da vendedora e o link do grupo só saem no `concluir`. */
function dadosDoDocumento(chat: ChatPublicado, token: string, teste: boolean): DadosDoChat {
  return {
    chat: chat.publicId,
    versao: teste ? 0 : chat.versao,
    token,
    teste,
    roteiro: chat.roteiro,
    aparencia: chat.aparencia,
    loja: chat.nomeDaLoja,
    destino: chat.ajustes.destino.tipo,
    abrirWhatsappSozinho: chat.ajustes.abrirWhatsappSozinho,
    reconhecerRetorno: chat.ajustes.reconhecerRetorno,
    horario: chat.ajustes.horario,
    pixel: chat.ajustes.pixel.navegador,
    privacidadeUrl: chat.ajustes.privacidadeUrl,
  };
}

export async function responderDocumento(req: Request, id: string, deps: DepsDoDocumento = DEPS): Promise<Response> {
  const tokenDeTeste = new URL(req.url).searchParams.get("teste");
  const teste = tokenDeTeste !== null;
  const cache = teste ? CACHE_DO_TESTE : CACHE_PUBLICO;
  try {
    // Só nos hosts do Girumo (o middleware já responde 404 no domínio do lojista; aqui é a segunda trava).
    // Fora do formato nem consulta: id inventado não vira chave de cache da store.
    if (!isFirstPartyHost(hostnameFromHostHeader(req.headers.get("host"))) || !ID_PUBLICO_RE.test(id)) {
      return naoEncontrado(cache);
    }
    const agora = deps.agora();
    let chat: ChatPublicado | null;
    if (teste) {
      // Token ruim NUNCA cai no publicado: a pessoa acharia que está testando e gravaria conversa de verdade.
      const lido = deps.lerToken(tokenDeTeste, agora);
      if (!lido || !lido.teste || lido.chat !== id) return naoEncontrado(cache);
      chat = await deps.paraTeste(id);
    } else {
      chat = await deps.publicado(id);
    }
    if (!chat || chat.publicId !== id) return naoEncontrado(cache);

    const validade = new Date(agora.getTime() + (teste ? VALIDADE_DO_TOKEN_DE_TESTE_MS : VALIDADE_DO_TOKEN_MS));
    const token = deps.assinarToken({ chat: id, versao: teste ? 0 : chat.versao, teste, validade });
    const html = documentoDoChat(dadosDoDocumento(chat, token, teste), VERSAO_DO_WIDGET);
    const ancestrais = teste ? QUEM_EMBUTE_O_TESTE : ancestraisDoChat(chat.dominios);
    return new Response(html, { status: 200, headers: cabecalho(cache, ancestrais) });
  } catch (e) {
    // O id é público; o que veio fora do formato não vai para o log.
    console.error(`[chat] ${ID_PUBLICO_RE.test(id) ? id : "id fora do formato"}: documento não abriu`, e);
    return new Response("Não conseguimos abrir agora. Tente de novo em instantes.", {
      status: 503,
      headers: cabecalho("no-store", NINGUEM, "text/plain; charset=utf-8"),
    });
  }
}
```

E `apps/web/src/app/chat/[id]/route.ts`:

```ts
// apps/web/src/app/chat/[id]/route.ts
import { responderDocumento } from "@/lib/chat/rota-publica";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /chat/:id — documento do chat do site, embutido por iframe no site do cliente (ver responderDocumento).
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return responderDocumento(req, id);
}

// Explícito (o Next já faria o mesmo): HEAD cai no GET.
export const HEAD = GET;
```

- [ ] **Step 4: Rodar e ver passar.** O comando do Step 2. Expected: PASS, 9 testes.

- [ ] **Step 5: Commit.** `git add apps/web/src/lib/chat/rota-publica.ts apps/web/src/lib/chat/rota-publica.test.ts "apps/web/src/app/chat/[id]/route.ts"; git commit -m "feat(chat): serve the chat document at /chat/[id] with per-chat frame-ancestors"`

---

### Task 6: Registros (sem sessão, só no `www`, headers, cache, robots)

Fica por último de propósito: é aqui que `/chat/<id>` passa a abrir. Antes desta task a rota existe e ninguém chega nela.

**Files:**
- Modify: `apps/web/src/lib/public-pages.ts`, `apps/web/src/lib/public-pages.test.ts`
- Modify: `apps/web/src/lib/domain-redirects.ts`, `apps/web/src/lib/domain-redirects.test.ts`
- Modify: `apps/web/next.config.ts`
- Modify: `apps/web/src/middleware.ts` (só comentário)
- Modify: `apps/web/src/app/robots.ts`
- Modify (só teste): `apps/web/src/lib/security/csp.test.ts`, `apps/web/src/lib/custom-domains/host.test.ts`, `apps/web/src/app/brand-routes.test.ts`

**Interfaces:**
- Consumes: `soNoWww`, `APP_HOST`, `APEX_HOST`, `PUBLIC_SITE_HOST` (`lib/domain-redirects.ts`); `securityHeaders` (`next.config.ts`); `regraGlobal`, `NEXT_CONFIG` e `MIDDLEWARE` (`csp.test.ts`).
- Produces: `chatDomainRedirects(): HostRedirect[]`; `isPublicPage("/chat/<um segmento>") === true`; em `next.config.ts`, as constantes `headersDoChat`, `cacheDoCarregador` e `cacheDaConversa` e as quatro regras de `/chat`.

O `middleware.ts` muda só num comentário, e em outra região do arquivo que não a `RATE_LIMITS` (que o PR 3 editou). Se o PR 3 ainda não estiver em `main` quando você chegar aqui, o `ls-tree` do começo já teria parado o plano.

- [ ] **Step 1: Testes que falham.** Cinco arquivos.

Fim de `apps/web/src/lib/public-pages.test.ts` (o arquivo é sem acento; o teste novo segue):

```ts
test("o documento do chat do site abre sem sessao; o resto de /chat continua no gate", () => {
  // Fora daqui o iframe no site do cliente receberia um 307 para o login.
  for (const rota of ["/chat/gw_0123456789abcdef", "/chat/id-que-nao-existe"]) {
    assert.equal(isPublicPage(rota), true, `${rota} precisa abrir sem sessao (o handler responde 404 se nao existir)`);
  }
  // Um segmento so: nada de liberar uma familia de rotas por prefixo.
  for (const rota of ["/chat", "/chat/", "/chat/gw_0123456789abcdef/extra", "/chats/gw_0123456789abcdef", "/painel/chat/gw_0123456789abcdef", "/Chat/gw_0123456789abcdef"]) {
    assert.equal(isPublicPage(rota), false, `${rota} nao pode ser publica`);
  }
  // E nao entra no 308 de grafia: esse so conhece as paginas de PUBLIC_PAGES.
  assert.equal(publicPageCaseAlias("/chat/gw_0123456789abcdef"), null);
  assert.equal(publicPageCaseAlias("/Chat/gw_0123456789abcdef"), null);
});
```

Em `apps/web/src/lib/domain-redirects.test.ts`, trocar a linha do import de `./domain-redirects` por estas duas:

```ts
import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match";
import { APEX_HOST, APP_HOST, APP_ONLY_PATHS, PUBLIC_SITE_HOST, appDomainRedirects, bioDomainRedirects, chatDomainRedirects, rastreioDomainRedirects } from "./domain-redirects";
```

E acrescentar ao fim:

```ts
test("o chat do site sai de app. e do apex para o www com 308; /chat puro fica onde está", () => {
  const regras = chatDomainRedirects();
  assert.deepEqual(regras.map((r) => r.has[0].value).sort(), [APEX_HOST, APP_HOST].sort());
  for (const r of regras) {
    assert.equal(r.has.length, 1);
    assert.equal(r.source, "/chat/:path+");
    assert.equal(r.destination, `https://${PUBLIC_SITE_HOST}/chat/:path*`);
    assert.equal(r.permanent, true, "308 mantém a query (?teste=<token>)");
    // Casado com o matcher do próprio Next: documento e arquivos do widget vão, `/chat` puro não.
    const casa = getPathMatch(r.source, { strict: true });
    assert.deepEqual(casa("/chat/gw_0123456789abcdef"), { path: ["gw_0123456789abcdef"] });
    for (const caminho of ["/chat/w.js", "/chat/c.js", "/chat/c.css"]) assert.notEqual(casa(caminho), false, caminho);
    // Com `:path*` aqui, quem está logado em app. e digita /chat entraria num laço www → login → app.
    for (const caminho of ["/chat", "/chats", "/chat-do-site", "/painel/chat/x", "/api/chat/sessao"]) assert.equal(casa(caminho), false, caminho);
  }
  // O bio e o rastreio continuam com `:path*` (a raiz deles é página).
  assert.equal(bioDomainRedirects()[0].source, "/bio/:path*");
  assert.equal(rastreioDomainRedirects()[0].source, "/rastreio/:path*");
});
```

Fim de `apps/web/src/lib/security/csp.test.ts` (é onde as regras do `next.config.ts` já são lidas e casadas com o matcher do Next; o `brand-routes.test.ts` só confere o `robots`):

```ts
/** Uma `source` do next.config como função de casar caminho, com o matcher do próprio Next. */
function regra(fonte: string): (caminho: string) => boolean {
  const casa = getPathMatch(fonte, { strict: true, removeUnnamedParams: true });
  return (caminho) => casa(caminho) !== false;
}

const DO_CHAT = ["/chat/gw_0123456789abcdef", "/chat/x", "/chat/w.js", "/chat/c.js", "/chat/c.css"];

test("o chat do site sai sem X-Frame-Options e sem a CSP estática; o resto do app continua com DENY", () => {
  const global = regraGlobal();
  for (const p of DO_CHAT) assert.equal(global(p), false, `${p} sairia com X-Frame-Options: DENY e com duas CSP`);
  // `/chat` puro não é o chat (no domínio do lojista é slug de campanha): nada muda para ele.
  for (const p of ["/chat", "/chats", "/chat-do-site", "/painel/chat-do-site", "/api/chat/sessao", "/painel", "/login", "/termos"]) {
    assert.equal(global(p), true, `${p} ficou sem o DENY e sem a CSP estática`);
  }
  // A regra do chat: os headers de segurança, menos os dois que o documento decide por chat.
  assert.match(NEXT_CONFIG, /source:\s*"\/chat\/:path\*",\s*headers:\s*headersDoChat/);
  assert.match(
    NEXT_CONFIG,
    /const headersDoChat = securityHeaders\.filter\(\s*\(h\) => h\.key !== "X-Frame-Options" && h\.key !== "Content-Security-Policy",\s*\);/,
  );
  const doChat = regra("/chat/:path*");
  for (const p of DO_CHAT) assert.equal(doChat(p), true, `${p} ficou sem nosniff, Referrer-Policy e HSTS`);
  for (const p of ["/chats", "/chat-do-site", "/painel/chat/x", "/api/chat/sessao"]) assert.equal(doChat(p), false, p);
  // `X-Frame-Options` só existe em dois lugares: a lista geral (DENY) e a prévia do editor (SAMEORIGIN).
  assert.equal(NEXT_CONFIG.match(/key:\s*"X-Frame-Options"/g)?.length, 2);
});

test("o middleware não põe CSP no chat, e o next.config manda o chat para o www", () => {
  // A CSP do documento sai do handler; uma entrada de /chat no matcher não teria o que fazer.
  assert.equal(MIDDLEWARE.includes('"/chat/:path*"'), false);
  assert.match(NEXT_CONFIG, /\.\.\.chatDomainRedirects\(\)/);
});

test("cache dos arquivos do widget: carregador 10 min, conversa um ano, cada um na sua regra", () => {
  assert.match(NEXT_CONFIG, /\{ source: "\/chat\/w\.js", headers: cacheDoCarregador \}/);
  assert.match(NEXT_CONFIG, /\{ source: "\/chat\/c\.js", headers: cacheDaConversa \}/);
  assert.match(NEXT_CONFIG, /\{ source: "\/chat\/c\.css", headers: cacheDaConversa \}/);
  assert.match(NEXT_CONFIG, /const cacheDoCarregador = \[\{ key: "Cache-Control", value: "public, max-age=600, stale-while-revalidate=86400" \}\];/);
  assert.match(NEXT_CONFIG, /const cacheDaConversa = \[\{ key: "Cache-Control", value: "public, max-age=31536000, immutable" \}\];/);
  // Cada regra casa só o seu arquivo (o ponto é literal, não "qualquer caractere").
  const arquivos = ["/chat/w.js", "/chat/c.js", "/chat/c.css"];
  for (const arquivo of arquivos) {
    const casa = regra(arquivo);
    for (const p of [...arquivos, "/chat/wxjs", "/chat/cxjs", "/chat/gw_0123456789abcdef", `${arquivo}/x`]) {
      assert.equal(casa(p), p === arquivo, `${arquivo} x ${p}`);
    }
  }
});
```

Fim de `apps/web/src/lib/custom-domains/host.test.ts`:

```ts
test("no domínio do lojista não existe chat do site: /chat/<id> é 404 e /chat é slug de campanha", () => {
  for (const p of ["/chat/gw_0123456789abcdef", "/chat/gw_0123456789abcdef/x", "/api/chat/sessao", "/api/chat/passo"]) {
    assert.equal(customHostRoute(p), "not-found", p);
  }
  // Um segmento solto continua sendo link de campanha, como qualquer outro slug.
  assert.equal(customHostRoute("/chat"), "root-link");
});
```

Em `apps/web/src/app/brand-routes.test.ts`, no teste `mantém as páginas de terceiros fora do rastreio`, a linha do `/rastreio/` ganha uma vizinha (a primeira já existe, a segunda é nova):

```ts
  assert.ok(paths.includes("/rastreio/"), "a página de pedido da compradora precisa sair do índice");
  assert.ok(paths.includes("/chat/"), "o chat do site (documento do iframe e arquivos do widget) precisa sair do rastreio");
```

- [ ] **Step 2: Rodar e ver falhar.** Em `apps/web`:

```powershell
npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/public-pages.test.ts" "src/lib/domain-redirects.test.ts" "src/lib/security/csp.test.ts" "src/lib/custom-domains/host.test.ts" "src/app/brand-routes.test.ts"
```

Expected: FAIL em `public-pages` (o teste novo), em `domain-redirects` (`chatDomainRedirects is not a function`), nos três testes novos de `csp.test.ts` e no do `robots` em `brand-routes`. O teste novo de `host.test.ts` **passa**: ele trava o que o middleware já faz no domínio do lojista, e continua tendo de passar depois.

- [ ] **Step 3: `public-pages.ts`.** Trocar:

```ts
/**
 * Casa por caminho exato, não por prefixo.
 *
 * Prefixo abriria `/termos-secretos` e qualquer rota futura que comece igual —
 * numa lista de bypass de autenticação isso é a diferença entre liberar duas
 * páginas e liberar uma família inteira delas por acidente.
 */
export function isPublicPage(pathname: string): boolean {
  return PUBLIC_PAGES.includes(pathname);
}
```

por:

```ts
/**
 * Documento do chat do site (`/chat/<id>`, plano chat-do-site PR 4): abre sem sessão, dentro de um
 * iframe no site do cliente. É a única família desta lista, e casa por formato: um segmento só
 * depois de `/chat/`. `/chat` puro e `/chat/a/b` continuam no gate. Se o id existe, quem decide é o
 * handler (`lib/chat/rota-publica.ts`), que responde 404.
 */
const DOCUMENTO_DO_CHAT = /^\/chat\/[^/]+$/;

/**
 * Casa por caminho exato, não por prefixo.
 *
 * Prefixo abriria `/termos-secretos` e qualquer rota futura que comece igual —
 * numa lista de bypass de autenticação isso é a diferença entre liberar duas
 * páginas e liberar uma família inteira delas por acidente.
 */
export function isPublicPage(pathname: string): boolean {
  return PUBLIC_PAGES.includes(pathname) || DOCUMENTO_DO_CHAT.test(pathname);
}
```

- [ ] **Step 4: `domain-redirects.ts`.** Trocar a função `soNoWww`, no fim do arquivo:

```ts
function soNoWww(prefixo: "/bio" | "/rastreio"): HostRedirect[] {
  return [APP_HOST, APEX_HOST].map((host) => ({
    source: `${prefixo}/:path*`,
    has: [{ type: "host" as const, value: host }],
    destination: `https://${PUBLIC_SITE_HOST}${prefixo}/:path*`,
    permanent: true as const,
  }));
}
```

por:

```ts
/**
 * Chat do site (plano chat-do-site PR 4): o documento `/chat/<id>` e os arquivos do widget só no
 * www. O snippet que o lojista cola aponta para o www, e em `app.` o documento dividiria a origem
 * com a sessão do painel. Cobre `/chat/w.js`, `/chat/c.js` e `/chat/c.css`: `redirects()` roda
 * antes dos arquivos de `public/`.
 *
 * `:path+` (um segmento ou mais), não `:path*`: `/chat` puro não é rota do chat. Com `:path*`, quem
 * está logado e digita `app.girumo.com.br/chat` iria para o www, de lá para o login (o cookie de
 * sessão é só de `app.`), de volta para `app.` e de novo para o www, sem parar.
 */
export function chatDomainRedirects(): HostRedirect[] {
  return soNoWww("/chat", ":path+");
}

function soNoWww(prefixo: "/bio" | "/rastreio" | "/chat", resto: ":path*" | ":path+" = ":path*"): HostRedirect[] {
  return [APP_HOST, APEX_HOST].map((host) => ({
    source: `${prefixo}/${resto}`,
    has: [{ type: "host" as const, value: host }],
    destination: `https://${PUBLIC_SITE_HOST}${prefixo}/:path*`,
    permanent: true as const,
  }));
}
```

- [ ] **Step 5: `next.config.ts`.** Cinco mudanças.

(a) A linha do import de `./src/lib/domain-redirects` passa a ser:

```ts
import { appDomainRedirects, bioDomainRedirects, chatDomainRedirects, rastreioDomainRedirects } from "./src/lib/domain-redirects";
```

(b) Logo antes de `const nextConfig: NextConfig = {`, depois do fecho de `previewFrameHeaders`:

```ts
/**
 * Chat do site (`/chat/<id>` e os arquivos do widget): a rota feita para ser embutida no site do
 * cliente. Sai SEM `X-Frame-Options` e SEM CSP daqui: quem pode embutir muda por chat, então o
 * `frame-ancestors` sai do handler (`src/lib/chat/rota-publica.ts`, com `cspDoChat`). Header estático
 * aqui sairia junto com o do handler, e o navegador exigiria os dois. Os outros headers de segurança
 * continuam vindo desta lista, e o handler não os repete.
 */
const headersDoChat = securityHeaders.filter(
  (h) => h.key !== "X-Frame-Options" && h.key !== "Content-Security-Policy",
);

/**
 * O carregador que o lojista cola no site (`/chat/w.js`): o nome não tem versão, então fica 10 min no
 * navegador e pode ser servido vencido por um dia enquanto revalida. Uma correção chega em minutos.
 */
const cacheDoCarregador = [{ key: "Cache-Control", value: "public, max-age=600, stale-while-revalidate=86400" }];

/**
 * A conversa (`/chat/c.js` e `/chat/c.css`): o documento pede sempre com `?v=<VERSAO_DO_WIDGET>`, e a
 * versão é o hash do conteúdo. Endereço novo a cada mudança, então pode ficar um ano em cache.
 */
const cacheDaConversa = [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }];
```

(c) Em `redirects()`, depois de `...rastreioDomainRedirects(),`:

```ts
      // Chat do site só no www: documento e arquivos do widget. Lista e teste em domain-redirects.ts.
      ...chatDomainRedirects(),
```

(d) A regra global de `headers()`. Trocar:

```ts
        // tudo, exceto /p/*, /r/*, /c/*, /bio/*, /rastreio/* e a prévia do editor (todas com
        // regra própria abaixo). Ficam FORA do match global pra não sair header
        // duplicado. `p$`/`r$`/`c$`/`bio$`/`rastreio$` cobrem os paths exatos: `:path*` na
        // regra dedicada casa zero segmentos, então sem eles esses sairiam com
        // dois headers de CSP. `$` tira a raiz, que se divide por host logo abaixo.
        source: "/((?!$|p/|p$|r/|r$|c/|c$|bio/|bio$|rastreio/|rastreio$|editor-preview).*)",
        headers: securityHeaders,
```

por:

```ts
        // tudo, exceto /p/*, /r/*, /c/*, /bio/*, /rastreio/*, /chat/* e a prévia do editor (todas com
        // regra própria abaixo). Ficam FORA do match global pra não sair header
        // duplicado. `p$`/`r$`/`c$`/`bio$`/`rastreio$` cobrem os paths exatos: `:path*` na
        // regra dedicada casa zero segmentos, então sem eles esses sairiam com
        // dois headers de CSP. `$` tira a raiz, que se divide por host logo abaixo.
        // `chat/` entra SEM `chat$` de propósito: `/chat` puro não é o chat do site (no domínio do
        // lojista é o link da campanha de slug "chat") e continua com `X-Frame-Options: DENY`.
        source: "/((?!$|p/|p$|r/|r$|c/|c$|bio/|bio$|rastreio/|rastreio$|chat/|editor-preview).*)",
        headers: securityHeaders,
```

(e) Depois da regra de `/rastreio/:path*` e antes da de `/fonts/bio/:path*`:

```ts
      {
        // Chat do site: sem X-Frame-Options e sem CSP estática (a CSP sai do handler, por chat).
        // Em `/chat` puro esta regra também casa (`:path*` aceita zero segmentos), mas só repete,
        // com o mesmo valor, headers que a regra global já pôs.
        source: "/chat/:path*",
        headers: headersDoChat,
      },
      // Cache dos três arquivos do widget. Chaves diferentes das de `headersDoChat`: as duas
      // regras somam, nenhuma sobrescreve a outra.
      { source: "/chat/w.js", headers: cacheDoCarregador },
      { source: "/chat/c.js", headers: cacheDaConversa },
      { source: "/chat/c.css", headers: cacheDaConversa },
```

- [ ] **Step 6: `middleware.ts` (comentário) e `robots.ts`.** No `middleware.ts`, o comentário que termina em `o estado até 26/08.` ganha estas linhas, logo antes de `if (isPublicPage(pathname)) return NextResponse.next();`:

```ts
  //
  // O documento do chat do site (`/chat/<id>`) também sai por aqui: sem sessão e SEM CSP do
  // middleware. A CSP dele sai do handler, porque o `frame-ancestors` muda por chat
  // (lib/chat/rota-publica.ts). `/chat` não ganha entrada no `matcher`: os arquivos do widget
  // (`/chat/w.js`, `c.js`, `c.css`) têm ponto no nome, são estáticos e não passam pelo middleware.
  // No domínio do lojista `/chat/<id>` nem chega aqui: `customHostRoute` responde 404 lá em cima.
```

Nenhuma linha de código do middleware muda, e o `matcher` não ganha entrada.

Em `apps/web/src/app/robots.ts`, trocar:

```ts
      // Os dois juntos são de propósito: Disallow sozinho impediria o robô de
      // LER o noindex de uma URL que ele já conhecesse por link externo.
      disallow: ["/painel", "/api", "/p/", "/r/", "/c/", "/bio/", "/rastreio/"],
```

por:

```ts
      // Os dois juntos são de propósito: Disallow sozinho impediria o robô de
      // LER o noindex de uma URL que ele já conhecesse por link externo.
      //
      // `/chat/` é o chat do site (documento do iframe e arquivos do widget): não é
      // página para busca, e o documento também responde `X-Robots-Tag: noindex`.
      disallow: ["/painel", "/api", "/p/", "/r/", "/c/", "/bio/", "/rastreio/", "/chat/"],
```

- [ ] **Step 7: Rodar e ver passar.** O comando do Step 2. Expected: PASS nos cinco arquivos.

- [ ] **Step 8: Fumaça local (se a máquina sobe o app).** Em `apps/web`: `npm run build; npx next start -p 3100`, e em outro terminal:

```powershell
curl.exe -sI http://localhost:3100/chat/w.js
curl.exe -sI http://localhost:3100/chat/c.js
curl.exe -sI http://localhost:3100/chat/gw_0123456789abcdef
curl.exe -sI http://localhost:3100/painel
```

Expected: `w.js` com `cache-control: public, max-age=600, stale-while-revalidate=86400` e `content-type` de JavaScript; `c.js` com `public, max-age=31536000, immutable`; nenhum dos dois com `x-frame-options`. O documento responde 404 ou 503 (sem banco nesta máquina tanto faz), com `content-security-policy: default-src 'none'; … frame-ancestors 'none'; …`, `x-content-type-options: nosniff` e **sem** `x-frame-options`. `/painel` responde o redirect do gate **com** `x-frame-options: DENY`. O `next start` junta headers repetidos: cabeçalho em dobro só aparece na Vercel, e essa prova é a da Task 7. Sem `.env.local` o build pode não subir; nesse caso pule este passo, o job `verify` do PR faz o build.

- [ ] **Step 9: Commit.**

```powershell
git add apps/web/src/lib/public-pages.ts apps/web/src/lib/public-pages.test.ts apps/web/src/lib/domain-redirects.ts apps/web/src/lib/domain-redirects.test.ts apps/web/next.config.ts apps/web/src/middleware.ts apps/web/src/app/robots.ts apps/web/src/lib/security/csp.test.ts apps/web/src/lib/custom-domains/host.test.ts apps/web/src/app/brand-routes.test.ts
git commit -m "feat(chat): open /chat/[id] without session, www only, with its own header and cache rules"
```

---

### Task 7: Contrato, gate, PR, revisão de segurança e prova depois do deploy

**Files:**
- Modify: `apps/web/system/API_CONTRACTS.md`
- Modify: `apps/web/system/NEXT.md`

**Interfaces:**
- Consumes: tudo das Tasks 1 a 6.
- Produces: o contrato escrito da rota, o PR em `main` e a prova de que a Vercel serve uma CSP só.

- [ ] **Step 1: Contrato.** Acrescentar ao fim de `apps/web/system/API_CONTRACTS.md` (a data do título é a do dia do commit):

````md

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
  publicado).
- `503` de texto quando a store lança; `no-store`.
- O bloco `gw-dados` (`DadosDoChat`, `lib/chat/tipos.ts`) leva roteiro, aparência e o token das rotas. Do destino
  vai só o tipo: o número da vendedora e o link do grupo só saem no `concluir`.

Arquivos do widget, estáticos em `public/chat/`, gerados por `npm run chat:build` e commitados: `/chat/w.js`
(carregador, 10 min de cache) e `/chat/c.js` com `/chat/c.css` (conversa, um ano de cache, sempre pedidos com
`?v=<VERSAO_DO_WIDGET>`). As mensagens entre os dois estão em `lib/chat/widget/mensagens.ts`.
````

- [ ] **Step 2: Handoff.** Em `apps/web/system/NEXT.md`, logo antes da linha `## ✅ Feito`, acrescentar (com uma linha em branco depois):

```md
## HANDOFF → Frontend+UI: chat do site, documento e pacote do widget (PR 4 da série)

`/chat/<id>` responde o documento do chat, e o repositório tem o pacote do widget com a conversa e o carregador
ainda em esqueleto. Contrato em `API_CONTRACTS.md`, seção "Chat do site: documento e widget (PR 4)".

Quem troca o esqueleto (PR 5: `conversa.ts` e `conversa.css`; PR 6: `carregador.ts`):
- mantém o nome dos três arquivos de entrada em `src/lib/chat/widget/` e os ids `gw-dados` e `gw-raiz`;
- depois de mexer no fonte roda `npm run chat:build` e commita os quatro gerados junto. Sem isso o `npm test` e o
  `chat:check` do CI ficam vermelhos;
- não põe nada inline no documento: cor e letra entram por CSSOM (a CSP não tem `'unsafe-inline'`);
- cabe no orçamento em gzip: `w.js` até 6 KB, `c.js` até 30 KB.
```

- [ ] **Step 3: Commit.** `git add apps/web/system/API_CONTRACTS.md apps/web/system/NEXT.md; git commit -m "docs(chat): contract and handoff for the chat document and widget bundle"`

- [ ] **Step 4: Gate.** Na raiz do worktree:

```powershell
git fetch origin main
git log HEAD..origin/main --oneline | Measure-Object -Line
npm --workspace apps/web test
npm --workspace apps/web exec tsc -- --noEmit --project tsconfig.json
npm --workspace apps/web exec tsc -- --noEmit --project tsconfig.e2e.json
npm --workspace apps/web run lint
npm --workspace apps/web run chat:check
powershell -ExecutionPolicy Bypass -File infra/scripts/verify-local.ps1
```

Expected: tudo verde. Mais de ~20 commits atrás de `main`: `git merge origin/main` antes de seguir, e rodar tudo de novo. Se o merge trouxer mudança em `src/lib/chat/` que entra no pacote (os PRs 5 e 6 ainda não existem, então não deve), `npm run chat:build` e commit.

- [ ] **Step 5: Push e PR.**

```powershell
git push -u origin feat/chat-pr4-superficie
$corpo = @'
## What
- `GET /chat/[id]`: the chat document that the loader embeds in an iframe on the store's own site. HTML with no inline script or style, its own CSP (`cspDoChat`) with a per-chat `frame-ancestors`, 60 s on the CDN. `?teste=<token>` shows the draft, never cached.
- Widget bundle: `scripts/build-chat-widget.mjs` (esbuild), `npm run chat:build` / `chat:check`, committed output in `public/chat/` (`w.js`, `c.js`, `c.css`) and `VERSAO_DO_WIDGET`. The conversation and the loader are skeletons; PRs 5 and 6 replace them.
- Registrations: `/chat/<id>` opens without a session, lives on `www` only, leaves the global header rule (no `X-Frame-Options`, no static CSP), cache rules for the three static files, `robots.txt`.

## Why it is safe to review in isolation
- `/chat/<id>` is the only route without `X-Frame-Options`; every other route keeps `DENY`, including bare `/chat` (tests in `csp.test.ts`).
- One CSP only: the handler's. The middleware adds none for `/chat` and `next.config.ts` sends no static one.
- An empty allow-list renders `frame-ancestors 'none'`; anything that is not `'self'` or `https://<host>` never reaches the header.
- The seller number is not in the document: `gw-dados` carries only the destination type.
- A bad test token answers 404 and never falls back to the published chat.
- No store has `chat_enabled` and no screen creates a chat yet: in production the route answers 404 until PR 7.

## Plan and spec
- Plan: `docs/superpowers/plans/2026-12-06-chat-do-site-pr4-superficie.md`
- Index: `docs/superpowers/plans/2026-12-06-chat-do-site-00-indice.md`
- Spec: `docs/superpowers/specs/2026-12-06-chat-do-site-e-modelos-design.md`

## Test plan
- [ ] `npm --workspace apps/web test` (new: chat CSP, message validators, document HTML, bundle equality and gzip budget, document handler, header/redirect/robots rules)
- [ ] `tsc` (app and e2e projects), lint and `chat:check`
- [ ] After deploy: one `content-security-policy` header on `/chat/<id>`, no `x-frame-options` there, `DENY` on `/painel`, `x-vercel-cache: HIT` on the second request, 308 from `app.` to `www`

🤖 Generated with [Claude Code](https://claude.com/claude-code)
'@
gh pr create --base main --title "feat(chat): /chat/[id] document surface and widget bundle skeleton (chat PR 4)" --body $corpo
```

Anotar o número do PR (`<N>`). Sem migração: o `migrate-dev` não tem o que aplicar e o `drift` não pede baseline.

- [ ] **Step 6: Revisão de segurança.** Agente `Security Engineer` sobre `git diff origin/main...HEAD`. Pontos para ele olhar:
  - `cspDoChat`: algum valor de `allowed_domains` consegue abrir outra diretiva ou outro header? A lista vazia e a lista só com valor recusado dão `'none'`?
  - `/chat/<id>` é o único caminho que perdeu `X-Frame-Options`? A regra global, a de `/chat/:path*` e o `isPublicPage` (um segmento só) abrem alguma outra rota para iframe ou sem sessão?
  - Uma CSP só: existe algum caminho em que o middleware ou o `next.config.ts` ponha uma segunda em `/chat/<id>`?
  - `documentoDoChat`: algum texto da loja (nome, linha, texto do roteiro, URL de privacidade) fecha o bloco `gw-dados` ou vira marcação? Sobrou `<style>`, `style=` ou `<script>` sem `src`?
  - `responderDocumento`: o token de teste de um chat abre o rascunho de outro? Token publicado abre rascunho? Token ruim cai no publicado? A resposta de teste pode parar na CDN?
  - O bloco `gw-dados` leva alguma coisa além do contrato (`tenantId`, id interno, número, link do grupo, campanha)?
  - `mensagens.ts`: `lerDaConversa` deixa passar `javascript:`, `data:` ou `http:` em `https`/`deep`? Os esqueletos usam `"*"` em alguma mensagem além do `pronto`? O carregador confere `source` **e** `origin`?
  - Cache: 404 em cache por 60 s permite a alguém manter "fora do ar" um chat recém-publicado? O `frame-ancestors` antigo continua valendo por quanto tempo depois de a loja tirar um site da lista?
  - Pacote: algo do servidor (zod, `schema.ts`, `server-only`, segredo) entra em `w.js` ou `c.js`? O `chat:check` tem como passar com `public/chat/` diferente do fonte?

  Achado que muda código: corrigir com teste, commitar (`fix(chat): …`) e rodar o Step 4 de novo.

- [ ] **Step 7: CI e merge.**

```powershell
gh pr checks <N> --watch
gh pr merge <N> --squash --delete-branch
git worktree remove .claude/worktrees/chat-pr4-superficie
```

Expected: tudo verde antes do merge, inclusive o passo `chat:check` do job `verify`. Cascata de 401/500 em specs de e2e que não são do chat é corrida no banco de dev: `gh run rerun <id> --failed`.

- [ ] **Step 8: Prova depois do deploy.** Com o sha do merge em `/admin/configuracoes` ("Deploy"), no PowerShell. Ainda não existe chat publicado (não há tela até o PR 7), então a prova desta rota é pelo 404, que passa pelo mesmo handler, pelos mesmos headers e pelo mesmo cache. A prova do 200 dentro de um iframe num site de verdade é do PR 10.

```powershell
$doc = "https://www.girumo.com.br/chat/gw_0000000000000000"
curl.exe -sI $doc
curl.exe -sI $doc
curl.exe -sI https://www.girumo.com.br/chat/w.js
curl.exe -sI "https://www.girumo.com.br/chat/c.js?v=0000000000"
curl.exe -sI https://www.girumo.com.br/chat/c.css
curl.exe -sI https://app.girumo.com.br/chat/w.js
curl.exe -sI https://app.girumo.com.br/chat/gw_0000000000000000
curl.exe -sI https://app.girumo.com.br/painel
curl.exe -s https://www.girumo.com.br/robots.txt | Select-String "chat"
```

Expected, na ordem:

1. Documento: `HTTP 404`; **uma** linha `content-security-policy`, começando por `default-src 'none'; script-src 'self'` e com `frame-ancestors 'none'`; **nenhuma** linha `x-frame-options`; `x-robots-tag: noindex`; `x-content-type-options: nosniff` e `strict-transport-security` uma vez cada. Duas linhas de CSP, ou a CSP estática do app (`default-src 'self'`), é o defeito que este plano existe para evitar: parar e corrigir a regra do `next.config.ts` antes de qualquer outro PR da série.
2. O mesmo pedido de novo: `x-vercel-cache: HIT` (ou `STALE`). O `cache-control` que chega ao `curl` pode vir sem `s-maxage` (a CDN consome a diretiva); quem prova o cache é o `x-vercel-cache`. Se vier `MISS` nas duas, a CDN não está guardando o 404: anotar no PR e conferir o 200 no PR 10 antes de contar com o cache.
3. `w.js`: `HTTP 200`, `content-type` de JavaScript, `cache-control` com `max-age=600`, sem `x-frame-options` e sem `content-security-policy`.
4. `c.js` e `c.css`: `cache-control: public, max-age=31536000, immutable`.
5. `app.` nos dois caminhos: `HTTP 308` com `location: https://www.girumo.com.br/chat/…`.
6. `/painel`: tem `x-frame-options: DENY`.
7. `robots.txt`: a linha `Disallow: /chat/`.

- [ ] **Step 9: Card.** Em prod (`nidoatbxaylrkcgbszns`), com os PRs da série que ainda faltarem:

```sql
update public.board_features
   set blocker = 'PRs 1 a 4 em main (banco, núcleo, API pública, documento /chat/<id> e pacote do widget). A conversa e o carregador ainda são esqueleto e não há tela para criar chat: faltam os PRs 5 a 10 da fase 1. Nenhuma loja com chat_enabled.'
 where key = 'chat-do-site';
```

O card segue `em_construcao`. Se o classificador recusar a escrita em prod, vai para a lista do Igor.

- [ ] **Step 10: Encerrar.** Reportar "PRs que deixei abertos: nenhum", ou o número e o motivo. Sugerir o registro da decisão:

```powershell
rag insert "decisão: o documento do chat do site (GET /chat/<id>) não tem script nem estilo inline e por isso não usa nonce: a CSP sai do route handler (cspDoChat), com frame-ancestors igual aos sites autorizados do chat, e o HTML fica 60 s na CDN. /chat/<id> é a única rota sem X-Frame-Options; o middleware não põe CSP em /chat e o next.config não manda a estática. O pacote do widget (public/chat/w.js, c.js, c.css) é gerado pelo esbuild e commitado; o npm test e o chat:check refazem o pacote e comparam byte a byte." --source decisao-2026-12-07
```

## Interface com os outros PRs

**Consome do PR 2 (núcleo):** `DadosDoChat`, `OrigemDaVisita` e os tipos do roteiro (`lib/chat/tipos.ts`); `ID_PUBLICO_RE` (`lib/chat/schema.ts`, só no servidor e em teste); `ancestraisDoChat(dominios)` (`lib/chat/dominios.ts`), que devolve origens `https://<host>` e `[]` para lista vazia. O pacote do navegador não importa `schema.ts` nem `validar.ts` (trazem o zod), e o `pacote.test.ts` trava isso.

**Consome do PR 3 (API):** `assinarToken`, `lerToken`, `VALIDADE_DO_TOKEN_MS`, `VALIDADE_DO_TOKEN_DE_TESTE_MS` (`lib/chat/token.ts`); `chatPublicado` (com o cache de 60 s em memória), `chatParaTeste` e o tipo `ChatPublicado` (`lib/stores/chat-flows.ts`).

**Entrega ao PR 5 (conversa).** O PR 5 troca `conversa.ts` e `conversa.css` inteiros. O que ele tem de manter:

- Os nomes dos arquivos de entrada: `src/lib/chat/widget/conversa.ts` vira `/chat/c.js` e `conversa.css` vira `/chat/c.css`. O script de build não muda.
- O documento: `#gw-dados` é o JSON de `DadosDoChat`; `#gw-raiz` é um `div` vazio; o script chega com `defer`, então o DOM já existe quando ele roda.
- Nada inline. A CSP é `style-src 'self'`: `<style>` criado por código e `setAttribute("style", …)` são bloqueados. Cor e letra da loja entram por CSSOM (`el.style.setProperty(…)`), que a CSP permite.
- `connect-src 'self'`: a conversa só fala com `/api/chat/*` da própria origem. `img-src 'self' data: https://*.supabase.co` cobre a foto da aparência. `font-src 'self'`: letra só de `/fonts/…` do próprio site; `url(/…)` no CSS fica como está no pacote.
- Nenhum script de terceiro no iframe. O pixel roda na página do cliente, pelo carregador (PR 6).
- Mensagens: só aceita de `window.parent` e valida com `lerDoCarregador`. O primeiro `ola` fixa `event.origin` como o site que embutiu; `pronto` é a única mensagem com `"*"` (não leva dado); todas as outras vão para a origem guardada. `event.origin === "null"` não vira destino.
- Aberto direto (`window.parent === window`): página inteira, sem mensagens.
- Documento antigo com `c.js` novo pode acontecer por alguns minutos depois de um deploy (o HTML fica em cache): o leitor do `gw-dados` tem de tolerar campo que ainda não existe.
- Orçamento: `c.js` até 30 KB em gzip. O alvo `es2017` só rebaixa sintaxe; API nova do navegador não ganha polyfill.
- O `pacote.test.ts` só deixa entrar no pacote arquivo de `src/lib/chat/` (menos `schema.ts` e `validar.ts`) e os dois de fora que o núcleo já usa (`lib/pages/phone.ts`, `lib/custom-domains/host.ts`). Import novo de outro lugar pede mudança consciente nessa lista e na `DO_NAVEGADOR` de `lib/chat/navegador.test.ts`. O alias `@/` funciona no pacote (provado com `lib/chat/campos.ts` importando `@/lib/pages/phone`).
- Depois de mexer no fonte: `npm run chat:build` e commit dos quatro gerados no mesmo commit.

**Entrega ao PR 6 (carregador).** O PR 6 troca `carregador.ts` inteiro. O que ele tem de manter:

- `src/lib/chat/widget/carregador.ts` vira `/chat/w.js`.
- O `src` do iframe é exatamente `<origem do script>/chat/<id>`, **sem query**: é a chave do cache da CDN, igual para toda visita. Tudo o que é da visita (origem do anúncio, contexto, largura) vai no `ola` e nas mensagens seguintes.
- Só obedece mensagem com `event.source === iframe.contentWindow` **e** `event.origin` igual à origem do script, validada por `lerDaConversa`. O iframe fica escondido até o `pronto`: em site fora da lista o navegador barra o documento e nada aparece.
- `origemLimpa` monta a origem do `ola` (corta cada texto no teto que as rotas aceitam); `ID_DO_CHAT_RE` valida o `data-girumo-chat`.
- `lerDaConversa` garante só o esquema de `https` (`https://`) e de `deep` (`whatsapp://send?`). Se o PR 6 quiser limitar o host (`wa.me`, `api.whatsapp.com`, `chat.whatsapp.com`), limita lá, na hora de navegar.
- O `w.js` fica até 10 min no navegador e pode ser servido vencido por um dia: carregador antigo conversa com conversa nova. O contrato de mensagens só cresce (campo novo opcional, `tipo` novo ignorado por quem não conhece); os validadores já devolvem `null` para `tipo` desconhecido.
- Orçamento: `w.js` até 6 KB em gzip. Saída só ASCII (o padrão do esbuild), porque a página do cliente pode ter qualquer codificação.
- A linha que o lojista cola aponta para o `www` (`getPublicSiteUrl()`): `<script async src="https://www.girumo.com.br/chat/w.js" data-girumo-chat="gw_…"></script>`.

**Entrega ao PR 9 (instalar e testar no painel):**

- Endereço da conversa de teste: `https://www.girumo.com.br/chat/<publicId>?teste=<token>`, com `token = assinarToken({ chat: publicId, versao: 0, teste: true, validade })` e `validade` = agora mais `VALIDADE_DO_TOKEN_DE_TESTE_MS`. O handler exige `teste: true` e `chat` igual ao id; o documento devolve **o mesmo** token, sem renovar (desvio 13): a prévia vence na hora que o painel marcou, e o painel assina um novo para abrir de novo.
- A prévia dentro do painel funciona por `frame-ancestors 'self' https://app.girumo.com.br`. Em preview da Vercel e em `localhost` painel e chat têm a mesma origem, e vale o `'self'`.
- Montar o endereço com `getPublicSiteUrl()`. Um `/chat/…` relativo dentro de `app.` também chega (308 para o `www`), com um salto a mais.
- Tirar um site da lista de autorizados, ou pausar o chat, não vale na hora para o documento: o HTML em cache dura 60 s e pode ser servido vencido por mais 300 s. O texto da tela deve dizer "pode levar alguns minutos". As rotas de `/api/chat/*` param antes (cache de 60 s da store).

**Entrega ao PR 10 (prova):** a lista de `curl` do Step 8 da Task 7 vale de novo com um chat publicado: `HTTP 200`, `frame-ancestors` com os sites do chat, uma CSP só e `x-vercel-cache: HIT` no segundo pedido.

### Desvios do índice

1. **Regra global de headers:** o índice diz `chat/|chat$` fora da regra global. Sai só `chat/`. `/chat` puro não é rota do chat, e no domínio do lojista é o link da campanha de slug `chat`: fora da regra global ele perderia o `X-Frame-Options: DENY`. A regra `/chat/:path*` casa `/chat` também, mas só repete headers que a global já pôs, com o mesmo valor.
2. **`chatDomainRedirects`:** o índice diz `soNoWww("/chat")`. Ficou `soNoWww("/chat", ":path+")`: a `source` é `/chat/:path+` e `/chat` puro não redireciona. Com `:path*`, quem está logado em `app.` e digita `/chat` entraria num laço (`www` → login → `app.` → `www`). `soNoWww` ganhou o segundo parâmetro, com padrão `:path*` (bio e rastreio não mudam).
3. **Escape do bloco de dados:** o índice diz que `documentoDoChat` escapa `<` como `\u003c`. `jsonParaBloco` escapa também `>`, `&`, U+2028 e U+2029. É um superconjunto, e `JSON.parse` devolve o mesmo valor.
4. **Cabeçalhos do documento:** o índice lista `referrer-policy` e `x-content-type-options` entre os do documento. Na resposta eles estão, mas quem os põe é a regra `/chat/:path*` do `next.config.ts`, não o handler (um dono por header; se os dois pusessem, a Vercel poderia mandar em dobro). O teste do handler confere só os quatro que são dele.
5. **Sem sessão:** o índice diz "`lib/public-pages.ts` (o `/chat` não pede sessão)". `isPublicPage` continua exata para a lista e ganhou um formato: `/^\/chat\/[^/]+$/`. `/chat` puro continua no gate.
6. **Middleware:** nenhuma linha de código mudou, só um comentário. O que o índice pede ("nenhuma CSP em `/chat`; domínio de lojista continua 404") já era o comportamento, e agora está travado em teste (`csp.test.ts` e `host.test.ts`). O handler também recusa host que não é do Girumo.
7. **Token de teste ruim:** o índice não diz o que acontece. Ficou 404 `private, no-store`, sem cair no publicado.
8. **Cache dos estáticos:** três regras de caminho literal (`/chat/w.js`, `/chat/c.js`, `/chat/c.css`) em vez de uma com padrão, e as constantes `cacheDoCarregador` e `cacheDaConversa`.
9. **Onde o teste das regras mora:** o índice cita `src/app/brand-routes.test.ts` para o `DENY` do resto do app. As regras do `next.config.ts` já são testadas em `lib/security/csp.test.ts` (`regraGlobal`, com o matcher do Next), e é lá que entraram os testes novos. O `brand-routes.test.ts` ganhou só a linha do `robots`.
10. **Nomes a mais:** `ID_DO_CHAT_RE`, `LIMITES_DA_MENSAGEM`, `origemLimpa`, `lerDoCarregador`, `lerDaConversa` (`widget/mensagens.ts`); `jsonParaBloco` (`documento.ts`); `DepsDoDocumento` (`rota-publica.ts`); `headersDoChat`, `cacheDoCarregador`, `cacheDaConversa` (`next.config.ts`); as exportações do script de build; o id `gw-raiz`.
11. **Arquivos a mais:** `pacote.test.ts`, `.gitattributes`, `apps/web/eslint.config.mjs`, `.github/workflows/verify.yml`, `apps/web/src/lib/custom-domains/host.test.ts`, `package-lock.json`, `apps/web/system/API_CONTRACTS.md` e `NEXT.md`.
12. **esbuild:** versão exata (`0.28.1`), a que o `tsx` já instala, e charset padrão (ASCII). O índice não fixa nenhum dos dois.
13. **Token de teste não se renova** (achado da revisão de segurança, 07/12). O plano mandava o documento de teste assinar um token novo de 30 min a cada GET: um link de teste vazado (log, print, `Referer`) abriria o rascunho para sempre, bastando pedir o documento de novo a cada meia hora. O documento devolve o token recebido, já conferido (`teste: true`, mesmo id), e ele vence quando o painel marcou. `VALIDADE_DO_TOKEN_DE_TESTE_MS` continua sendo a validade que o painel (PR 9) usa ao assinar.

### Conferido ao escrever este plano, e o que ficou por conferir

Rodou de verdade, num rascunho fora do git com dublês dos módulos dos PRs 2 e 3 (assinaturas copiadas dos planos deles): os testes de `cspDoChat`, `mensagens.ts`, `documento.ts`, `rota-publica.ts`, `pacote.test.ts`, `public-pages`, `domain-redirects` e as regras do `next.config.ts` em `csp.test.ts`; o script de build com o esbuild 0.28.1 (tamanhos do Step 7 da Task 4) e o `--check` com saída 0; a conferência acusando arquivo que falta, arquivo diferente e orçamento estourado; o alias `@/` no pacote; `tsc --noEmit` estrito e o ESLint do projeto sobre os arquivos novos.

Não foi conferido, e a Task 7 cobre: o comportamento na Vercel (uma CSP só, `x-vercel-cache`, o `cache-control` que chega ao navegador, 404 em cache); um `next build` com as regras novas; o diff do `package-lock.json`; o `brand-routes.test.ts` e o `host.test.ts` inteiros com a linha nova (rodaram só as asserções novas, contra o código real); o checkout com CRLF no Windows.

### Em aberto (para o Igor)

- `Disallow: /chat/` no `robots.txt` também impede o robô do Google de baixar o `w.js` quando ele renderiza o site do lojista: o chat não aparece para o robô. Parece o certo (o chat não é conteúdo), mas é uma escolha.
- Chat pausado ou site tirado da lista continua valendo no documento em cache por até uns 6 minutos (60 s mais 300 s de `stale-while-revalidate`, do índice). Se isso incomodar, a saída é tirar o `stale-while-revalidate`.
- Os três arquivos do widget são servidos também no domínio próprio dos lojistas (arquivo com ponto não passa pelo middleware). São públicos; fica assim, a não ser que se queira 404 lá.
