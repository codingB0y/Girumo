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

### Task 1: Token do chat (`lib/chat/token.ts`)

**Files:** Create `apps/web/src/lib/chat/token.ts`, `apps/web/src/lib/chat/token.test.ts`.

**Interfaces:**
- Consumes: `ID_PUBLICO_RE` (PR 2, `@/lib/chat/schema`); `resolveSecret` (`@/lib/runtime-secrets`, o mesmo de `lib/pages/render-context.ts`).
- Produces:

  ```ts
  export const VALIDADE_DO_TOKEN_MS: number;            // 24 h
  export const VALIDADE_DO_TOKEN_DE_TESTE_MS: number;   // 30 min
  export type TokenDoChat = { chat: string; versao: number; teste: boolean };
  export function assinarToken(t: { chat: string; versao: number; teste: boolean; validade: Date }): string;
  export function lerToken(token: string, agora?: Date): TokenDoChat | null;
  ```

- [ ] **Step 1: Teste que falha** — `apps/web/src/lib/chat/token.test.ts`:

```ts
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { beforeEach, test } from "node:test";

import { VALIDADE_DO_TOKEN_DE_TESTE_MS, VALIDADE_DO_TOKEN_MS, assinarToken, lerToken } from "./token";

const CHAT = "gw_0123456789abcdef";
const AGORA = new Date("2026-12-06T12:00:00.000Z");
const daquiA = (ms: number) => new Date(AGORA.getTime() + ms);

beforeEach(() => {
  process.env.AUTH_SECRET = "segredo-de-teste-do-chat-0123456789";
});

test("assina e lê: chat, versão e teste voltam como entraram", () => {
  const token = assinarToken({ chat: CHAT, versao: 3, teste: false, validade: daquiA(VALIDADE_DO_TOKEN_MS) });
  assert.match(token, /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  assert.deepEqual(lerToken(token, AGORA), { chat: CHAT, versao: 3, teste: false });

  const deTeste = assinarToken({ chat: CHAT, versao: 0, teste: true, validade: daquiA(VALIDADE_DO_TOKEN_DE_TESTE_MS) });
  assert.deepEqual(lerToken(deTeste, AGORA), { chat: CHAT, versao: 0, teste: true });
});

test("vale 24 h no publicado e 30 min no de teste; no instante da validade já venceu", () => {
  assert.equal(VALIDADE_DO_TOKEN_MS, 86_400_000);
  assert.equal(VALIDADE_DO_TOKEN_DE_TESTE_MS, 1_800_000);
  const token = assinarToken({ chat: CHAT, versao: 1, teste: false, validade: daquiA(VALIDADE_DO_TOKEN_MS) });
  assert.ok(lerToken(token, daquiA(VALIDADE_DO_TOKEN_MS - 1000)));
  assert.equal(lerToken(token, daquiA(VALIDADE_DO_TOKEN_MS)), null);
  assert.equal(lerToken(token, daquiA(VALIDADE_DO_TOKEN_MS + 1000)), null);
});

test("carga adulterada, assinatura trocada ou outro segredo: null", () => {
  const token = assinarToken({ chat: CHAT, versao: 1, teste: false, validade: daquiA(60_000) });
  const [carga, assinatura] = token.split(".");

  // Troca a versão e o modo teste mantendo a assinatura antiga.
  const forjada = Buffer.from(JSON.stringify({ c: CHAT, v: 2, t: 1, e: Math.floor(daquiA(60_000).getTime() / 1000) })).toString("base64url");
  assert.equal(lerToken(`${forjada}.${assinatura}`, AGORA), null);
  assert.equal(lerToken(`${carga}.${assinatura.slice(0, -2)}AA`, AGORA), null);

  process.env.AUTH_SECRET = "outro-segredo-0123456789-0123456789";
  assert.equal(lerToken(token, AGORA), null);
});

test("o domínio do token é só do chat: a mesma carga assinada sem o domínio não passa", () => {
  const carga = Buffer.from(JSON.stringify({ c: CHAT, v: 1, t: 0, e: Math.floor(daquiA(60_000).getTime() / 1000) })).toString("base64url");
  const semDominio = createHmac("sha256", process.env.AUTH_SECRET as string).update(carga).digest("base64url");
  const dePagina = createHmac("sha256", process.env.AUTH_SECRET as string).update("girumo-lp-render-context.v1").update(".").update(carga).digest("base64url");
  const certa = createHmac("sha256", process.env.AUTH_SECRET as string).update("girumo-chat-token.v1").update(".").update(carga).digest("base64url");
  assert.equal(lerToken(`${carga}.${semDominio}`, AGORA), null);
  assert.equal(lerToken(`${carga}.${dePagina}`, AGORA), null);
  assert.deepEqual(lerToken(`${carga}.${certa}`, AGORA), { chat: CHAT, versao: 1, teste: false });
});

test("lixo nunca lança: vazio, sem ponto, três partes, fora do alfabeto, grande demais, carga com chave a mais", () => {
  for (const lixo of ["", "abc", "a.b.c", "a b.c", "@@@.###", `${"A".repeat(600)}.AAAA`]) {
    assert.equal(lerToken(lixo, AGORA), null, JSON.stringify(lixo.slice(0, 20)));
  }
  assert.equal(lerToken(undefined as unknown as string, AGORA), null);

  const comChaveAMais = Buffer.from(JSON.stringify({ c: CHAT, v: 1, t: 0, e: 4_102_444_800, x: 1 })).toString("base64url");
  const assinada = createHmac("sha256", process.env.AUTH_SECRET as string).update("girumo-chat-token.v1").update(".").update(comChaveAMais).digest("base64url");
  assert.equal(lerToken(`${comChaveAMais}.${assinada}`, AGORA), null);
});

test("não assina id fora do formato nem versão negativa", () => {
  const validade = daquiA(60_000);
  assert.throws(() => assinarToken({ chat: "gw_curto", versao: 1, teste: false, validade }), /inválido/);
  assert.throws(() => assinarToken({ chat: CHAT, versao: -1, teste: false, validade }), /inválido/);
  assert.throws(() => assinarToken({ chat: CHAT, versao: 1.5, teste: false, validade }), /inválido/);
});
```

- [ ] **Step 2: Rodar e ver falhar** — `npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/chat/token.test.ts"` → FAIL: `Cannot find module './token'`.

- [ ] **Step 3: Implementar** — `apps/web/src/lib/chat/token.ts`:

```ts
import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

import { ID_PUBLICO_RE } from "@/lib/chat/schema";
import { resolveSecret } from "@/lib/runtime-secrets";

/**
 * Token do chat do site: prova que a visita recebeu AQUELE roteiro (chat e versão) do documento
 * `/chat/<id>`, e por quanto tempo vale. HMAC-SHA256 no molde de `lib/pages/render-context-core.ts`,
 * com domínio próprio: um token do chat nunca passa por contexto de página, e vice-versa.
 *
 * Não é segredo da loja nem identifica a visita: só amarra as três rotas públicas ao documento.
 */

const DOMINIO = "girumo-chat-token.v1";
const TAMANHO_MAX = 512;
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;
const VERSAO_MAX = 2_147_483_647;

/** Documento publicado: a página do cliente pode ficar aberta o dia inteiro. */
export const VALIDADE_DO_TOKEN_MS = 24 * 60 * 60 * 1000;
/** Conversa de teste (painel). */
export const VALIDADE_DO_TOKEN_DE_TESTE_MS = 30 * 60 * 1000;

export type TokenDoChat = { chat: string; versao: number; teste: boolean };
type Carga = { c: string; v: number; t: 0 | 1; e: number };

function segredo(): string {
  return resolveSecret("AUTH_SECRET", process.env.AUTH_SECRET, process.env.NODE_ENV, "dz-dev-secret-troque-em-producao");
}

function assinatura(carga: string): Buffer {
  return createHmac("sha256", segredo()).update(DOMINIO).update(".").update(carga).digest();
}

function cargaValida(v: unknown): v is Carga {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const c = v as Record<string, unknown>;
  return (
    Object.keys(c).sort().join(",") === "c,e,t,v" &&
    typeof c.c === "string" &&
    ID_PUBLICO_RE.test(c.c) &&
    Number.isInteger(c.v) &&
    (c.v as number) >= 0 &&
    (c.v as number) <= VERSAO_MAX &&
    (c.t === 0 || c.t === 1) &&
    Number.isInteger(c.e) &&
    (c.e as number) > 0
  );
}

export function assinarToken(t: { chat: string; versao: number; teste: boolean; validade: Date }): string {
  const carga: Carga = { c: t.chat, v: t.versao, t: t.teste ? 1 : 0, e: Math.floor(t.validade.getTime() / 1000) };
  if (!cargaValida(carga)) throw new Error("Token do chat inválido.");
  const codificada = Buffer.from(JSON.stringify(carga), "utf8").toString("base64url");
  return `${codificada}.${assinatura(codificada).toString("base64url")}`;
}

/** `null` = forjado, malformado ou vencido. Quem chama ainda confere se o `chat` é o do pedido. */
export function lerToken(token: string, agora: Date = new Date()): TokenDoChat | null {
  if (typeof token !== "string" || token.length === 0 || token.length > TAMANHO_MAX) return null;
  const partes = token.split(".");
  if (partes.length !== 2 || !BASE64URL_RE.test(partes[0]) || !BASE64URL_RE.test(partes[1])) return null;
  try {
    const recebida = Buffer.from(partes[1], "base64url");
    // Base64url não canônico decodifica para os mesmos bytes: só a forma exata passa.
    if (recebida.toString("base64url") !== partes[1]) return null;
    const esperada = assinatura(partes[0]);
    if (recebida.length !== esperada.length || !timingSafeEqual(recebida, esperada)) return null;
    const carga: unknown = JSON.parse(Buffer.from(partes[0], "base64url").toString("utf8"));
    if (!cargaValida(carga)) return null;
    if (carga.e * 1000 <= agora.getTime()) return null;
    return { chat: carga.c, versao: carga.v, teste: carga.t === 1 };
  } catch {
    return null;
  }
}
```

- [ ] **Step 4: Rodar e ver passar** — o comando do Step 2 → PASS, 6 testes.
- [ ] **Step 5: Commit** — `git add apps/web/src/lib/chat/token.ts apps/web/src/lib/chat/token.test.ts`; `git commit -m "feat(chat): signed token that ties the public routes to the served flow"`.

### Task 2: Store dos chats (`lib/stores/chat-flows.ts`)

**Files:** Create `apps/web/src/lib/stores/chat-flows.ts`, `apps/web/src/lib/stores/chat-flows.test.ts`.

**Interfaces:**
- Consumes: tabelas `chat_flows`, `chat_flow_versions` e a coluna `tenant_settings.chat_enabled` (PR 1); `ID_PUBLICO_RE`, `roteiroSchema`, `aparenciaSchema`, `ajustesSchema`, `APARENCIA_PADRAO` (PR 2, `@/lib/chat/schema`); tipos `ChatFlow`, `Aparencia`, `Ajustes` (PR 2); `getOrganizationProfile`, `lerPublicadaDaLoja`, `humanizeName` (nome da loja, a mesma regra de `lib/rastreio/loja.ts`).
- Produces: `ChatPublicado`, `chatPublicado`, `chatParaTeste`, `roteiroDaVersao`, `esquecerChat` (assinaturas do índice) e, a mais, `chatDaSessao(tenantId: string, flowId: string): Promise<ChatPublicado | null>` (ver "Desvios do índice", item 1).

O cache é um `Map` do módulo, não `unstable_cache`: o índice pede memória, e `unstable_cache`/`revalidateTag` não rodam fora do runtime do Next (comentário de `lib/bio/cache.ts`), o que deixaria a store sem teste. `esquecerChat` limpa a instância que recebeu o salvar; as outras alcançam em até 60 s.

- [ ] **Step 1: Teste que falha** — `apps/web/src/lib/stores/chat-flows.test.ts`:

```ts
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, mock, test } from "node:test";

import { AJUSTES_PADRAO, APARENCIA_PADRAO } from "@/lib/chat/schema";
import type { ChatFlow } from "@/lib/chat/tipos";

import { chatDaSessao, chatParaTeste, chatPublicado, esquecerChat, roteiroDaVersao } from "./chat-flows";

/** O cliente real do Supabase contra um PostgREST de mentira (molde de `rastreio-pedidos.test.ts`). */

type Chamada = { metodo: string; url: URL };
type Resposta = { status: number; corpo?: unknown };

const chamadas: Chamada[] = [];
let tabelas: Record<string, (c: Chamada) => Resposta> = {};

const postgrest = createServer((req, res) => {
  req.resume();
  req.on("end", () => {
    const chamada: Chamada = { metodo: req.method ?? "", url: new URL(req.url ?? "/", "http://postgrest.falso") };
    chamadas.push(chamada);
    const responder = tabelas[chamada.url.pathname.replace("/rest/v1/", "")];
    const { status, corpo } = responder ? responder(chamada) : { status: 500, corpo: { message: `inesperado: ${chamada.url.pathname}` } };
    if (corpo !== undefined) res.setHeader("Content-Type", "application/json");
    res.statusCode = status;
    res.end(corpo === undefined ? undefined : JSON.stringify(corpo));
  });
});

before(async () => {
  await new Promise<void>((pronto) => postgrest.listen(0, "127.0.0.1", pronto));
  const { port } = postgrest.address() as AddressInfo;
  process.env.SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
});
after(() => {
  postgrest.close();
});
beforeEach(() => {
  chamadas.length = 0;
});

const filtro = (c: Chamada, coluna: string) => c.url.searchParams.get(coluna);
const lidas = (tabela: string) => chamadas.filter((c) => c.url.pathname === `/rest/v1/${tabela}`);

const PUBLICADO: ChatFlow = {
  v: 1,
  start: "p1",
  nodes: [
    { id: "p1", type: "pergunta", text: "Pra quê?", label: "Pra quê", options: [{ id: "loja", text: "Tenho loja" }, { id: "casa", text: "Pra família" }] },
    { id: "f1", type: "fim", result: "qualificado", name: "Lojista", text: "Tudo certo", tag: "quente", code: "AT-Q" },
    { id: "f2", type: "fim", result: "desqualificado", name: "Só pra família", text: "Obrigada" },
  ],
  edges: [{ from: "p1", out: "loja", to: "f1" }, { from: "p1", out: "casa", to: "f2" }],
};
const RASCUNHO: ChatFlow = { ...PUBLICADO, nodes: [...PUBLICADO.nodes.slice(0, 2), { id: "f2", type: "fim", result: "desqualificado", name: "Rascunho", text: "Obrigada" }] };

function linha(publicId: string, over: Record<string, unknown> = {}) {
  return {
    id: "chat-1",
    tenant_id: "loja-a",
    public_id: publicId,
    status: "published",
    draft: RASCUNHO,
    published_version: 3,
    appearance: { linha: "Atendimento da loja" },
    settings: { horario: "Seg a sex, das 9h às 18h" },
    allowed_domains: ["loja-exemplo.com.br"],
    campaign_id: "camp-1",
    ...over,
  };
}

/** Banco "feliz": um chat publicado na versão 3, loja ligada, sem link da bio. */
function banco(publicId: string, over: { chat?: Record<string, unknown> | null; ligado?: boolean; versao?: unknown; bio?: unknown[]; loja?: string } = {}): void {
  const chat = over.chat === null ? null : linha(publicId, over.chat);
  tabelas = {
    chat_flows: (c) => {
      if (!chat) return { status: 200, corpo: [] };
      const porPublico = filtro(c, "public_id") === `eq.${chat.public_id}`;
      const porId = filtro(c, "id") === `eq.${chat.id}` && filtro(c, "tenant_id") === `eq.${chat.tenant_id}`;
      return { status: 200, corpo: porPublico || porId ? [chat] : [] };
    },
    chat_flow_versions: (c) => ({
      status: 200,
      corpo: filtro(c, "version") === "eq.3" && over.versao !== null ? [{ flow: over.versao ?? PUBLICADO }] : [],
    }),
    tenant_settings: () => ({ status: 200, corpo: [{ chat_enabled: over.ligado ?? true }] }),
    organizations: () => ({ status: 200, corpo: [{ name: over.loja ?? "Loja Exemplo", niche: null }] }),
    bio_pages: () => ({ status: 200, corpo: over.bio ?? [] }),
  };
}

test("chatPublicado: a versão publicada, os padrões preenchidos e a loja da linha", async () => {
  const id = "gw_aaaaaaaaaaaaaaa1";
  banco(id);
  const chat = await chatPublicado(id);
  assert.deepEqual(chat, {
    id: "chat-1",
    tenantId: "loja-a",
    publicId: id,
    versao: 3,
    roteiro: PUBLICADO,
    aparencia: { ...APARENCIA_PADRAO, linha: "Atendimento da loja" },
    ajustes: { ...AJUSTES_PADRAO, horario: "Seg a sex, das 9h às 18h" },
    dominios: ["loja-exemplo.com.br"],
    campaignId: "camp-1",
    nomeDaLoja: "Loja Exemplo",
  });
  // A entrada é pelo id público; dali em diante toda leitura leva a loja da linha.
  assert.equal(filtro(lidas("chat_flows")[0], "public_id"), `eq.${id}`);
  const [versao] = lidas("chat_flow_versions");
  assert.deepEqual(
    [filtro(versao, "tenant_id"), filtro(versao, "flow_id"), filtro(versao, "version")],
    ["eq.loja-a", "eq.chat-1", "eq.3"],
  );
  assert.equal(filtro(lidas("tenant_settings")[0], "tenant_id"), "eq.loja-a");
  assert.equal(filtro(lidas("organizations")[0], "id"), "eq.loja-a");
  assert.equal(filtro(lidas("bio_pages")[0], "tenant_id"), "eq.loja-a");
});

test("chatPublicado: id fora do formato nem consulta", async () => {
  banco("gw_aaaaaaaaaaaaaaa1");
  for (const id of ["", "gw_curto", "GW_AAAAAAAAAAAAAAA1", "gw_aaaaaaaaaaaaaaa1'--", "x".repeat(200)]) {
    assert.equal(await chatPublicado(id), null);
  }
  assert.equal(chamadas.length, 0);
});

test("chatPublicado: rascunho, pausado, loja desligada, versão sumida ou chat inexistente → null", async () => {
  const casos: Array<[string, Parameters<typeof banco>[1]]> = [
    ["gw_bbbbbbbbbbbbbbb1", { chat: { status: "draft", published_version: null } }],
    ["gw_bbbbbbbbbbbbbbb2", { chat: { status: "paused" } }],
    ["gw_bbbbbbbbbbbbbbb3", { ligado: false }],
    ["gw_bbbbbbbbbbbbbbb4", { versao: null }],
    ["gw_bbbbbbbbbbbbbbb5", { chat: null }],
    ["gw_bbbbbbbbbbbbbbb6", { versao: { v: 1, start: "p1", nodes: "lixo", edges: [] } }],
    ["gw_bbbbbbbbbbbbbbb7", { chat: { settings: { destino: { tipo: "pombo" } } } }],
  ];
  const calado = mock.method(console, "error", () => {});
  try {
    for (const [id, over] of casos) {
      banco(id, over);
      assert.equal(await chatPublicado(id), null, id);
    }
  } finally {
    calado.mock.restore();
  }
});

test("chatPublicado: nome da loja vem do link da bio; sem ele, do nome da organização sem cara de e-mail", async () => {
  const comBio = "gw_ccccccccccccccc1";
  banco(comBio, { bio: [{ id: "b1", tenant_id: "loja-a", slug: "loja", publicada: true, bloqueada_em: null, documento: { perfil: { nome: " Ateliê Exemplo " } }, versao: 1, updated_at: "t" }] });
  assert.equal((await chatPublicado(comBio))?.nomeDaLoja, "Ateliê Exemplo");

  const comEmail = "gw_ccccccccccccccc2";
  banco(comEmail, { loja: "ana.exemplo@loja-exemplo.com.br" });
  assert.equal((await chatPublicado(comEmail))?.nomeDaLoja, "Ana exemplo");

  const semNome = "gw_ccccccccccccccc3";
  banco(semNome, { loja: "" });
  assert.equal((await chatPublicado(semNome))?.nomeDaLoja, "Loja");
});

test("chatPublicado: 60 s de cache (inclusive do 'não existe'), e esquecerChat relê na hora", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-06T12:00:00Z").getTime() });
  const id = "gw_ddddddddddddddd1";
  banco(id);
  await chatPublicado(id);
  await chatPublicado(id);
  assert.equal(lidas("chat_flows").length, 1, "a segunda leitura veio do cache");

  t.mock.timers.tick(59_000);
  await chatPublicado(id);
  assert.equal(lidas("chat_flows").length, 1);

  t.mock.timers.tick(1_001);
  await chatPublicado(id);
  assert.equal(lidas("chat_flows").length, 2, "venceu em 60 s");

  banco(id, { chat: { status: "paused" } });
  assert.ok(await chatPublicado(id), "pausou, mas o cache ainda vale");
  esquecerChat(id);
  assert.equal(await chatPublicado(id), null, "esquecerChat relê");

  const fantasma = "gw_ddddddddddddddd2";
  banco(fantasma, { chat: null });
  chamadas.length = 0;
  assert.equal(await chatPublicado(fantasma), null);
  assert.equal(await chatPublicado(fantasma), null);
  assert.equal(lidas("chat_flows").length, 1, "id inventado custa uma consulta por minuto");
});

test("chatPublicado: erro do banco sobe e não entra no cache", async () => {
  const id = "gw_eeeeeeeeeeeeeee1";
  tabelas = { chat_flows: () => ({ status: 500, corpo: { message: "banco fora" } }) };
  await assert.rejects(() => chatPublicado(id), /banco fora/);
  banco(id);
  assert.ok(await chatPublicado(id));
});

test("chatParaTeste: o rascunho, versão 0, sem cache, mesmo nunca publicado; loja desligada → null", async () => {
  const id = "gw_fffffffffffffff1";
  banco(id, { chat: { status: "draft", published_version: null } });
  const chat = await chatParaTeste(id);
  assert.equal(chat?.versao, 0);
  assert.deepEqual(chat?.roteiro, RASCUNHO);
  await chatParaTeste(id);
  assert.equal(lidas("chat_flows").length, 2, "sem cache");
  assert.equal(lidas("chat_flow_versions").length, 0, "o teste não lê versão publicada");

  banco(id, { ligado: false });
  assert.equal(await chatParaTeste(id), null);
  assert.equal(await chatParaTeste("gw_curto"), null);
});

test("roteiroDaVersao: com a loja e o chat; versão que não existe → null", async () => {
  banco("gw_ggggggggggggggg1");
  assert.deepEqual(await roteiroDaVersao("loja-a", "chat-1", 3), PUBLICADO);
  assert.equal(await roteiroDaVersao("loja-a", "chat-1", 2), null);
  for (const c of lidas("chat_flow_versions")) {
    assert.equal(filtro(c, "tenant_id"), "eq.loja-a");
    assert.equal(filtro(c, "flow_id"), "eq.chat-1");
  }
});

test("chatDaSessao: acha pelo id interno COM a loja; chat de outra loja → null", async () => {
  const id = "gw_hhhhhhhhhhhhhhh1";
  banco(id, { chat: { id: "chat-9" } });
  assert.equal((await chatDaSessao("loja-a", "chat-9"))?.publicId, id);
  const [porId] = lidas("chat_flows");
  assert.deepEqual([filtro(porId, "tenant_id"), filtro(porId, "id")], ["eq.loja-a", "eq.chat-9"]);

  chamadas.length = 0;
  assert.equal((await chatDaSessao("loja-a", "chat-9"))?.publicId, id);
  assert.equal(chamadas.length, 0, "id público e chat vieram da memória");

  assert.equal(await chatDaSessao("loja-b", "chat-9"), null);
  assert.equal(filtro(lidas("chat_flows")[0], "tenant_id"), "eq.loja-b");
});
```

- [ ] **Step 2: Rodar e ver falhar** — `npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/stores/chat-flows.test.ts"` → FAIL: `Cannot find module './chat-flows'`.

- [ ] **Step 3: Implementar** — `apps/web/src/lib/stores/chat-flows.ts`:

```ts
import "server-only";

import { APARENCIA_PADRAO, ID_PUBLICO_RE, ajustesSchema, aparenciaSchema, roteiroSchema } from "@/lib/chat/schema";
import type { Ajustes, Aparencia, ChatFlow } from "@/lib/chat/tipos";
import { humanizeName } from "@/lib/email/invite-copy";
import { lerPublicadaDaLoja } from "@/lib/stores/bio-pages";
import { getOrganizationProfile } from "@/lib/stores/organization-profile";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * Chats do site (`chat_flows`, `chat_flow_versions`). Service-role passa por cima do RLS: o filtro
 * `tenant_id` é a proteção real, e toda query leva o seu. As únicas leituras sem loja são as duas
 * entradas por id público (`chatPublicado`, `chatParaTeste`): o id é único no banco, no máximo uma
 * linha casa, e o `tenant_id` dela passa a valer dali em diante.
 */

const CHATS = "chat_flows";
const VERSOES = "chat_flow_versions";
const COLUNAS = "id, tenant_id, public_id, status, draft, published_version, appearance, settings, allowed_domains, campaign_id";
const CACHE_MS = 60_000;
const MAX_ENTRADAS = 500;

export type ChatPublicado = {
  id: string;
  tenantId: string;
  publicId: string;
  versao: number;
  roteiro: ChatFlow;
  aparencia: Aparencia;
  ajustes: Ajustes;
  dominios: string[];
  campaignId: string | null;
  nomeDaLoja: string;
};

type Linha = {
  id: string;
  tenant_id: string;
  public_id: string;
  status: "draft" | "published" | "paused";
  draft: unknown;
  published_version: number | null;
  appearance: unknown;
  settings: unknown;
  allowed_domains: string[] | null;
  campaign_id: string | null;
};

/** Por id público. Guarda também o "não existe": id inventado não vira uma consulta por pedido. */
const cache = new Map<string, { ate: number; valor: ChatPublicado | null }>();
/** `<loja>:<id do chat>` → id público. O id público nunca muda, então não vence. */
const idsPublicos = new Map<string, string>();

function guardar<V>(mapa: Map<string, V>, chave: string, valor: V): void {
  if (!mapa.has(chave) && mapa.size >= MAX_ENTRADAS) mapa.delete(mapa.keys().next().value as string);
  mapa.set(chave, valor);
}

async function linhaPorIdPublico(publicId: string): Promise<Linha | null> {
  const { data, error } = await getSupabaseAdmin().from(CHATS).select(COLUNAS).eq("public_id", publicId).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as Linha | null) ?? null;
}

async function chatLigado(tenantId: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin()
    .from("tenant_settings")
    .select("chat_enabled")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data?.chat_enabled === true;
}

/** Metade das `organizations.name` guarda o e-mail de quem criou a conta: mesma regra de `lib/rastreio/loja.ts`. */
async function nomeDaLoja(tenantId: string): Promise<string> {
  const [perfil, bio] = await Promise.all([getOrganizationProfile(tenantId), lerPublicadaDaLoja(tenantId)]);
  return bio?.documento.perfil.nome.trim() || humanizeName(perfil.storeName) || "Loja";
}

function lerRoteiro(bruto: unknown, onde: string): ChatFlow | null {
  const lido = roteiroSchema.safeParse(bruto);
  if (lido.success) return lido.data as ChatFlow;
  console.error(`[chat] roteiro fora do formato: ${onde}`);
  return null;
}

async function montar(l: Linha, roteiro: ChatFlow, versao: number): Promise<ChatPublicado | null> {
  // Ajustes fora do formato derrubam o chat (o destino mora ali); aparência fora do formato cai no padrão.
  const ajustes = ajustesSchema.safeParse(l.settings ?? {});
  if (!ajustes.success) {
    console.error(`[chat] ajustes fora do formato: chat ${l.id} da loja ${l.tenant_id}`);
    return null;
  }
  const aparencia = aparenciaSchema.safeParse(l.appearance ?? {});
  return {
    id: l.id,
    tenantId: l.tenant_id,
    publicId: l.public_id,
    versao,
    roteiro,
    aparencia: (aparencia.success ? aparencia.data : APARENCIA_PADRAO) as Aparencia,
    ajustes: ajustes.data as Ajustes,
    dominios: l.allowed_domains ?? [],
    campaignId: l.campaign_id,
    nomeDaLoja: await nomeDaLoja(l.tenant_id),
  };
}

async function lerPublicado(publicId: string): Promise<ChatPublicado | null> {
  const l = await linhaPorIdPublico(publicId);
  if (!l || l.status !== "published" || l.published_version === null) return null;
  const [ligado, roteiro] = await Promise.all([
    chatLigado(l.tenant_id),
    roteiroDaVersao(l.tenant_id, l.id, l.published_version),
  ]);
  if (!ligado || !roteiro) return null;
  return montar(l, roteiro, l.published_version);
}

/**
 * Publicado, não pausado, loja com `chat_enabled`. Cache de 60 s em memória, por instância: o painel
 * chama `esquecerChat` ao salvar, e as outras instâncias alcançam em até 60 s. Erro de banco não entra
 * no cache: sobe para quem chamou.
 */
export async function chatPublicado(publicId: string): Promise<ChatPublicado | null> {
  if (!ID_PUBLICO_RE.test(publicId)) return null;
  const guardado = cache.get(publicId);
  if (guardado && guardado.ate > Date.now()) return guardado.valor;
  const valor = await lerPublicado(publicId);
  guardar(cache, publicId, { ate: Date.now() + CACHE_MS, valor });
  return valor;
}

/** Rascunho, para a conversa de teste. `versao` vem 0. Sem cache: o lojista testa o que acabou de salvar. */
export async function chatParaTeste(publicId: string): Promise<ChatPublicado | null> {
  if (!ID_PUBLICO_RE.test(publicId)) return null;
  const l = await linhaPorIdPublico(publicId);
  if (!l || !(await chatLigado(l.tenant_id))) return null;
  const roteiro = lerRoteiro(l.draft, `rascunho do chat ${l.id}`);
  return roteiro ? montar(l, roteiro, 0) : null;
}

/** O roteiro que a visita viu. Versão é imutável (`chat_publicar` só insere). */
export async function roteiroDaVersao(tenantId: string, flowId: string, versao: number): Promise<ChatFlow | null> {
  const { data, error } = await getSupabaseAdmin()
    .from(VERSOES)
    .select("flow")
    .eq("tenant_id", tenantId)
    .eq("flow_id", flowId)
    .eq("version", versao)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? lerRoteiro((data as { flow: unknown }).flow, `versão ${versao} do chat ${flowId}`) : null;
}

/**
 * O chat de uma sessão (`passo` e `concluir`): a sessão guarda o id interno e a loja. Acha o id público
 * com o `tenant_id` e segue por `chatPublicado`, então vale o mesmo cache e a mesma regra (pausado ou
 * loja desligada → `null`).
 */
export async function chatDaSessao(tenantId: string, flowId: string): Promise<ChatPublicado | null> {
  const chave = `${tenantId}:${flowId}`;
  let publicId = idsPublicos.get(chave);
  if (!publicId) {
    const { data, error } = await getSupabaseAdmin()
      .from(CHATS)
      .select("public_id")
      .eq("tenant_id", tenantId)
      .eq("id", flowId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
    publicId = (data as { public_id: string }).public_id;
    guardar(idsPublicos, chave, publicId);
  }
  const chat = await chatPublicado(publicId);
  return chat && chat.tenantId === tenantId && chat.id === flowId ? chat : null;
}

/** Toda gravação do painel que muda o que a visita vê chama isto (PR 7 em diante). */
export function esquecerChat(publicId: string): void {
  cache.delete(publicId);
}
```

- [ ] **Step 4: Rodar e ver passar** — o comando do Step 2 → PASS, 9 testes (o aviso `ExperimentalWarning: The MockTimers API` é esperado). Se o primeiro teste falhar no `deepEqual` de `aparencia` ou `ajustes`, o schema do PR 2 não preenche os padrões campo a campo: conferir `aparenciaSchema.parse({})` contra `APARENCIA_PADRAO` antes de mexer aqui.
- [ ] **Step 5: Commit** — `git add apps/web/src/lib/stores/chat-flows.ts apps/web/src/lib/stores/chat-flows.test.ts`; `git commit -m "feat(chat): store for published and draft chat flows with a 60s cache"`.

### Task 3: Store das conversas (`lib/stores/chat-sessions.ts`)

**Files:** Create `apps/web/src/lib/stores/chat-sessions.ts`, `apps/web/src/lib/stores/chat-sessions.test.ts`.

**Interfaces:**
- Consumes: tabela `chat_sessions` e RPC `public.chat_concluir(p_tenant, p_sessao, p_whatsapp, p_email_hash, p_campos, p_respostas, p_preenchidos, p_fim, p_etiqueta, p_codigo, p_tracked_link) returns table (capture_id uuid, novo boolean)` (PR 1); tipo `OrigemDaVisita` (PR 2).
- Produces: `SessaoDoChat`, `abrirSessao`, `lerSessao`, `registrarPasso`, `marcarEvento`, `concluirSessao` (assinaturas do índice) e, a mais, `class ErroDeConclusao extends Error { motivo: "sessao_desqualificada" | "sessao_nao_encontrada" }` (as duas recusas da RPC, para a rota responder 200 ou 404 em vez de 500).

- [ ] **Step 1: Teste que falha** — `apps/web/src/lib/stores/chat-sessions.test.ts`:

```ts
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import type { OrigemDaVisita } from "@/lib/chat/tipos";

import { ErroDeConclusao, abrirSessao, concluirSessao, lerSessao, marcarEvento, registrarPasso } from "./chat-sessions";

/** O cliente real do Supabase contra um PostgREST de mentira (molde de `rastreio-pedidos.test.ts`). */

type Chamada = { metodo: string; url: URL; corpo: unknown };
type Resposta = { status: number; corpo?: unknown };

const chamadas: Chamada[] = [];
let responder: (c: Chamada) => Resposta = () => ({ status: 500, corpo: { message: "sem resposta" } });

const postgrest = createServer((req, res) => {
  let bruto = "";
  req.on("data", (parte: Buffer) => (bruto += parte));
  req.on("end", () => {
    const chamada: Chamada = {
      metodo: req.method ?? "",
      url: new URL(req.url ?? "/", "http://postgrest.falso"),
      corpo: bruto ? JSON.parse(bruto) : undefined,
    };
    chamadas.push(chamada);
    const { status, corpo } = responder(chamada);
    if (corpo !== undefined) res.setHeader("Content-Type", "application/json");
    res.statusCode = status;
    res.end(corpo === undefined ? undefined : JSON.stringify(corpo));
  });
});

before(async () => {
  await new Promise<void>((pronto) => postgrest.listen(0, "127.0.0.1", pronto));
  const { port } = postgrest.address() as AddressInfo;
  process.env.SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
});
after(() => {
  postgrest.close();
});
beforeEach(() => {
  chamadas.length = 0;
});

const filtros = (url: URL) => Object.fromEntries([...url.searchParams].filter(([chave]) => chave !== "select"));
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SESSAO = "0b9a8c7d-6e5f-4a3b-9c2d-1e0f9a8b7c6d";

const ORIGEM: OrigemDaVisita = {
  pagina: "https://loja-exemplo.com.br/atendimento",
  entrada: "https://loja-exemplo.com.br/?utm_source=ig",
  referrer: "https://l.instagram.com/",
  utm: { source: "ig", medium: "paid", campaign: "C1", content: "A1", term: "S1" },
  fbclid: "IwAR0exemplo",
  gclid: null,
  fbc: "fb.1.1765022400000.IwAR0exemplo",
  fbp: "fb.1.1765022400000.1234567890",
};
const LINHA = {
  id: SESSAO,
  tenant_id: "loja-a",
  flow_id: "chat-1",
  flow_version: 3,
  status: "aberta",
  event_id: "ev-1",
  context: "Kit Verão",
  page_url: ORIGEM.pagina,
  entry_url: ORIGEM.entrada,
  referrer: ORIGEM.referrer,
  utm_source: "ig",
  utm_medium: "paid",
  utm_campaign: "C1",
  utm_content: "A1",
  utm_term: "S1",
  fbclid: ORIGEM.fbclid,
  gclid: null,
  fbc: ORIGEM.fbc,
  fbp: ORIGEM.fbp,
};

test("abrirSessao grava a loja, a versão, a origem e um event_id novo; nenhum valor de campo", async () => {
  responder = () => ({ status: 201, corpo: { id: SESSAO } });

  const aberta = await abrirSessao({
    tenantId: "loja-a",
    flowId: "chat-1",
    versao: 3,
    estado: "aberta",
    escolhas: { p1: "loja" },
    preenchidos: ["n1"],
    ultimoNo: "p2",
    fim: null,
    motivo: null,
    contexto: "Kit Verão",
    origem: ORIGEM,
    site: "https://loja-exemplo.com.br",
  });

  assert.equal(aberta.id, SESSAO);
  assert.match(aberta.eventId, UUID);
  const [{ metodo, url, corpo }] = chamadas;
  assert.deepEqual([metodo, url.pathname], ["POST", "/rest/v1/chat_sessions"]);
  assert.deepEqual(corpo, {
    tenant_id: "loja-a",
    flow_id: "chat-1",
    flow_version: 3,
    status: "aberta",
    answers: { p1: "loja" },
    filled: ["n1"],
    last_node: "p2",
    end_node: null,
    reason: null,
    context: "Kit Verão",
    page_url: ORIGEM.pagina,
    entry_url: ORIGEM.entrada,
    referrer: ORIGEM.referrer,
    utm_source: "ig",
    utm_medium: "paid",
    utm_campaign: "C1",
    utm_content: "A1",
    utm_term: "S1",
    fbclid: ORIGEM.fbclid,
    gclid: null,
    fbc: ORIGEM.fbc,
    fbp: ORIGEM.fbp,
    embed_origin: "https://loja-exemplo.com.br",
    event_id: aberta.eventId,
    ended_at: null,
  });
});

test("abrirSessao já desqualificada fecha a conversa com o motivo", async () => {
  responder = () => ({ status: 201, corpo: { id: SESSAO } });
  await abrirSessao({
    tenantId: "loja-a", flowId: "chat-1", versao: 3, estado: "desqualificado", escolhas: { p1: "casa" }, preenchidos: [],
    ultimoNo: "f2", fim: "f2", motivo: "Só pra família", contexto: null, origem: ORIGEM, site: null,
  });
  const gravado = chamadas[0].corpo as Record<string, unknown>;
  assert.deepEqual([gravado.status, gravado.end_node, gravado.reason], ["desqualificado", "f2", "Só pra família"]);
  assert.match(String(gravado.ended_at), ISO);
});

test("lerSessao entra só pelo id e devolve a loja e a origem; id que não é uuid nem consulta", async () => {
  responder = () => ({ status: 200, corpo: [LINHA] });
  assert.deepEqual(await lerSessao(SESSAO), {
    id: SESSAO, tenantId: "loja-a", flowId: "chat-1", versao: 3, estado: "aberta", eventId: "ev-1", contexto: "Kit Verão", origem: ORIGEM,
  });
  assert.deepEqual(filtros(chamadas[0].url), { id: `eq.${SESSAO}` });

  responder = () => ({ status: 200, corpo: [] });
  assert.equal(await lerSessao(SESSAO), null);

  chamadas.length = 0;
  assert.equal(await lerSessao("teste"), null);
  assert.equal(await lerSessao(`${SESSAO}' or 1=1`), null);
  assert.equal(chamadas.length, 0);
});

test("registrarPasso: com a loja, só em sessão aberta, e diz se gravou", async () => {
  responder = () => ({ status: 200, corpo: [{ id: SESSAO }] });
  const passo = { estado: "aberta" as const, escolhas: { p1: "loja", p2: "sim" }, preenchidos: ["n1"], ultimoNo: "p3", fim: null, motivo: null };
  assert.equal(await registrarPasso("loja-a", SESSAO, passo), true);
  const [{ metodo, url, corpo }] = chamadas;
  assert.equal(metodo, "PATCH");
  assert.deepEqual(filtros(url), { tenant_id: "eq.loja-a", id: `eq.${SESSAO}`, status: "eq.aberta" });
  const gravado = corpo as Record<string, unknown>;
  assert.deepEqual(Object.keys(gravado).sort(), ["answers", "end_node", "filled", "last_node", "reason", "status", "updated_at"]);
  assert.match(String(gravado.updated_at), ISO);

  responder = () => ({ status: 200, corpo: [] });
  assert.equal(await registrarPasso("loja-b", SESSAO, passo), false, "sessão de outra loja ou já fechada: nada gravado");
});

test("registrarPasso desqualificado grava o fim, o motivo e a hora", async () => {
  responder = () => ({ status: 200, corpo: [{ id: SESSAO }] });
  await registrarPasso("loja-a", SESSAO, { estado: "desqualificado", escolhas: { p1: "casa" }, preenchidos: [], ultimoNo: "f2", fim: "f2", motivo: "Só pra família" });
  const gravado = chamadas[0].corpo as Record<string, unknown>;
  assert.deepEqual([gravado.status, gravado.end_node, gravado.reason], ["desqualificado", "f2", "Só pra família"]);
  assert.match(String(gravado.ended_at), ISO);
});

test("marcarEvento: uma coluna por evento, só se ainda nula, só em sessão qualificada, sempre com a loja", async () => {
  responder = () => ({ status: 204 });
  const colunas = { whatsapp: "whatsapp_clicked_at", pixel: "pixel_fired_at", capi: "lead_capi_at" } as const;
  for (const evento of ["whatsapp", "pixel", "capi"] as const) {
    chamadas.length = 0;
    await marcarEvento("loja-a", SESSAO, evento);
    const [{ metodo, url, corpo }] = chamadas;
    assert.equal(metodo, "PATCH");
    assert.deepEqual(filtros(url), { tenant_id: "eq.loja-a", id: `eq.${SESSAO}`, status: "eq.qualificado", [colunas[evento]]: "is.null" });
    assert.deepEqual(Object.keys(corpo as object), [colunas[evento]]);
  }
});

const CONCLUSAO = {
  whatsapp: "+5511900000000",
  emailHash: "a".repeat(64),
  campos: { nome: "Ana", textos: { t1: "Quero o kit de verão" }, email: true as const },
  escolhas: { p1: "loja" },
  preenchidos: ["n1", "w1"],
  fim: "f1",
  etiqueta: "quente",
  codigo: "AT-Q",
  trackedLinkId: null,
};

test("concluirSessao chama a RPC com a loja e devolve o cadastro (linha única de `returns table`)", async () => {
  responder = () => ({ status: 200, corpo: [{ capture_id: "cad-1", novo: true }] });
  assert.deepEqual(await concluirSessao("loja-a", SESSAO, CONCLUSAO), { captureId: "cad-1", novo: true });
  const [{ metodo, url, corpo }] = chamadas;
  assert.deepEqual([metodo, url.pathname], ["POST", "/rest/v1/rpc/chat_concluir"]);
  assert.deepEqual(corpo, {
    p_tenant: "loja-a",
    p_sessao: SESSAO,
    p_whatsapp: "+5511900000000",
    p_email_hash: "a".repeat(64),
    p_campos: { nome: "Ana", textos: { t1: "Quero o kit de verão" }, email: true },
    p_respostas: { p1: "loja" },
    p_preenchidos: ["n1", "w1"],
    p_fim: "f1",
    p_etiqueta: "quente",
    p_codigo: "AT-Q",
    p_tracked_link: null,
  });

  responder = () => ({ status: 200, corpo: [{ capture_id: "cad-1", novo: false }] });
  assert.deepEqual(await concluirSessao("loja-a", SESSAO, CONCLUSAO), { captureId: "cad-1", novo: false });
});

test("concluirSessao: as recusas da RPC viram ErroDeConclusao; o resto sobe como erro comum", async () => {
  const erro = (message: string) => () => ({ status: 400, corpo: { code: "P0001", message, details: null, hint: null } });

  responder = erro("sessao_desqualificada");
  await assert.rejects(() => concluirSessao("loja-a", SESSAO, CONCLUSAO), (e: unknown) => e instanceof ErroDeConclusao && e.motivo === "sessao_desqualificada");

  responder = erro("sessao_nao_encontrada");
  await assert.rejects(() => concluirSessao("loja-b", SESSAO, CONCLUSAO), (e: unknown) => e instanceof ErroDeConclusao && e.motivo === "sessao_nao_encontrada");

  responder = erro("deadlock detected");
  await assert.rejects(() => concluirSessao("loja-a", SESSAO, CONCLUSAO), (e: unknown) => !(e instanceof ErroDeConclusao) && /deadlock/.test((e as Error).message));

  responder = () => ({ status: 200, corpo: [] });
  await assert.rejects(() => concluirSessao("loja-a", SESSAO, CONCLUSAO), /não devolveu o cadastro/);
});
```

- [ ] **Step 2: Rodar e ver falhar** — `npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/stores/chat-sessions.test.ts"` → FAIL: `Cannot find module './chat-sessions'`.

- [ ] **Step 3: Implementar** — `apps/web/src/lib/stores/chat-sessions.ts`:

```ts
import "server-only";

import { randomUUID } from "node:crypto";

import type { OrigemDaVisita } from "@/lib/chat/tipos";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * Conversas do chat do site (`chat_sessions`). Service-role passa por cima do RLS: o filtro `tenant_id`
 * é a proteção real. A única leitura sem loja é `lerSessao`, que entra pelo id (uuid que só a visita
 * conhece) e devolve a loja; toda gravação depois leva `tenant_id`.
 *
 * Nome, número, e-mail e texto livre só passam por `concluirSessao`, que entrega à RPC `chat_concluir`.
 * `abrirSessao` e `registrarPasso` não têm parâmetro para valor de campo, só para os ids preenchidos.
 * Nunca recebe IP nem user-agent.
 */

const SESSOES = "chat_sessions";
const COLUNAS =
  "id, tenant_id, flow_id, flow_version, status, event_id, context, page_url, entry_url, referrer, utm_source, utm_medium, utm_campaign, utm_content, utm_term, fbclid, gclid, fbc, fbp";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type SessaoDoChat = {
  id: string;
  tenantId: string;
  flowId: string;
  versao: number;
  estado: "aberta" | "qualificado" | "desqualificado";
  eventId: string;
  origem: OrigemDaVisita;
  contexto: string | null;
};

type Linha = {
  id: string;
  tenant_id: string;
  flow_id: string;
  flow_version: number;
  status: SessaoDoChat["estado"];
  event_id: string;
  context: string | null;
  page_url: string | null;
  entry_url: string | null;
  referrer: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
  utm_term: string | null;
  fbclid: string | null;
  gclid: string | null;
  fbc: string | null;
  fbp: string | null;
};

/** A RPC recusou: a sessão fechou desqualificada entre a leitura e a gravação, ou sumiu. */
export class ErroDeConclusao extends Error {
  readonly motivo: "sessao_desqualificada" | "sessao_nao_encontrada";
  constructor(motivo: "sessao_desqualificada" | "sessao_nao_encontrada") {
    super(motivo);
    this.motivo = motivo;
  }
}

function paraSessao(l: Linha): SessaoDoChat {
  return {
    id: l.id,
    tenantId: l.tenant_id,
    flowId: l.flow_id,
    versao: l.flow_version,
    estado: l.status,
    eventId: l.event_id,
    contexto: l.context,
    origem: {
      pagina: l.page_url,
      entrada: l.entry_url,
      referrer: l.referrer,
      utm: { source: l.utm_source, medium: l.utm_medium, campaign: l.utm_campaign, content: l.utm_content, term: l.utm_term },
      fbclid: l.fbclid,
      gclid: l.gclid,
      fbc: l.fbc,
      fbp: l.fbp,
    },
  };
}

/** A sessão nasce na primeira resposta. O `event_id` é gerado aqui e é o mesmo do pixel e do CAPI. */
export async function abrirSessao(n: {
  tenantId: string;
  flowId: string;
  versao: number;
  estado: "aberta" | "desqualificado";
  escolhas: Record<string, string>;
  preenchidos: string[];
  ultimoNo: string | null;
  fim: string | null;
  motivo: string | null;
  contexto: string | null;
  origem: OrigemDaVisita;
  site: string | null;
}): Promise<{ id: string; eventId: string }> {
  const eventId = randomUUID();
  const { data, error } = await getSupabaseAdmin()
    .from(SESSOES)
    .insert({
      tenant_id: n.tenantId,
      flow_id: n.flowId,
      flow_version: n.versao,
      status: n.estado,
      answers: n.escolhas,
      filled: n.preenchidos,
      last_node: n.ultimoNo,
      end_node: n.fim,
      reason: n.motivo,
      context: n.contexto,
      page_url: n.origem.pagina,
      entry_url: n.origem.entrada,
      referrer: n.origem.referrer,
      utm_source: n.origem.utm.source,
      utm_medium: n.origem.utm.medium,
      utm_campaign: n.origem.utm.campaign,
      utm_content: n.origem.utm.content,
      utm_term: n.origem.utm.term,
      fbclid: n.origem.fbclid,
      gclid: n.origem.gclid,
      fbc: n.origem.fbc,
      fbp: n.origem.fbp,
      embed_origin: n.site,
      event_id: eventId,
      ended_at: n.estado === "desqualificado" ? new Date().toISOString() : null,
    })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return { id: (data as { id: string }).id, eventId };
}

/** Entra pelo id da sessão (uuid que só a visita conhece) e devolve a loja. */
export async function lerSessao(id: string): Promise<SessaoDoChat | null> {
  if (!UUID.test(id)) return null;
  const { data, error } = await getSupabaseAdmin().from(SESSOES).select(COLUNAS).eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? paraSessao(data as unknown as Linha) : null;
}

/** Só grava se `status = 'aberta'`. Devolve `false` se a sessão já fechou. */
export async function registrarPasso(
  tenantId: string,
  id: string,
  p: {
    estado: "aberta" | "desqualificado";
    escolhas: Record<string, string>;
    preenchidos: string[];
    ultimoNo: string | null;
    fim: string | null;
    motivo: string | null;
  },
): Promise<boolean> {
  const agora = new Date().toISOString();
  const { data, error } = await getSupabaseAdmin()
    .from(SESSOES)
    .update({
      status: p.estado,
      answers: p.escolhas,
      filled: p.preenchidos,
      last_node: p.ultimoNo,
      end_node: p.fim,
      reason: p.motivo,
      updated_at: agora,
      ...(p.estado === "desqualificado" ? { ended_at: agora } : {}),
    })
    .eq("tenant_id", tenantId)
    .eq("id", id)
    .eq("status", "aberta")
    .select("id");
  if (error) throw new Error(error.message);
  return (data ?? []).length > 0;
}

const COLUNA_DO_EVENTO = { whatsapp: "whatsapp_clicked_at", pixel: "pixel_fired_at", capi: "lead_capi_at" } as const;

/** Carimba uma vez só (a coluna ainda nula) e só em sessão qualificada: os três eventos vêm depois do fim. */
export async function marcarEvento(tenantId: string, id: string, evento: "whatsapp" | "pixel" | "capi"): Promise<void> {
  const coluna = COLUNA_DO_EVENTO[evento];
  const { error } = await getSupabaseAdmin()
    .from(SESSOES)
    .update({ [coluna]: new Date().toISOString() })
    .eq("tenant_id", tenantId)
    .eq("id", id)
    .eq("status", "qualificado")
    .is(coluna, null);
  if (error) throw new Error(error.message);
}

/**
 * Fecha a sessão como qualificada e cria o cadastro em `site_captures`, numa transação só (RPC
 * `chat_concluir`, PR 1). Repetido devolve o mesmo cadastro com `novo = false`.
 */
export async function concluirSessao(
  tenantId: string,
  id: string,
  d: {
    whatsapp: string;
    emailHash: string | null;
    campos: { nome?: string; textos?: Record<string, string>; email?: true };
    escolhas: Record<string, string>;
    preenchidos: string[];
    fim: string;
    etiqueta: string | null;
    codigo: string | null;
    trackedLinkId: string | null;
  },
): Promise<{ captureId: string; novo: boolean }> {
  const { data, error } = await getSupabaseAdmin().rpc("chat_concluir", {
    p_tenant: tenantId,
    p_sessao: id,
    p_whatsapp: d.whatsapp,
    p_email_hash: d.emailHash,
    p_campos: d.campos,
    p_respostas: d.escolhas,
    p_preenchidos: d.preenchidos,
    p_fim: d.fim,
    p_etiqueta: d.etiqueta,
    p_codigo: d.codigo,
    p_tracked_link: d.trackedLinkId,
  });
  if (error) {
    if (error.message.includes("sessao_desqualificada")) throw new ErroDeConclusao("sessao_desqualificada");
    if (error.message.includes("sessao_nao_encontrada")) throw new ErroDeConclusao("sessao_nao_encontrada");
    throw new Error(error.message);
  }
  // `returns table` chega como lista de uma linha.
  const linha = (Array.isArray(data) ? data[0] : data) as { capture_id: string | null; novo: boolean } | null | undefined;
  if (!linha?.capture_id) throw new Error("chat: a conclusão não devolveu o cadastro");
  return { captureId: linha.capture_id, novo: linha.novo === true };
}
```

- [ ] **Step 4: Rodar e ver passar** — o comando do Step 2 → PASS, 8 testes.
- [ ] **Step 5: Commit** — `git add apps/web/src/lib/stores/chat-sessions.ts apps/web/src/lib/stores/chat-sessions.test.ts`; `git commit -m "feat(chat): store for chat sessions and the chat_concluir RPC"`.

### Task 4: Lead do Meta (`lib/chat/lead-meta.ts`)

**Files:** Create `apps/web/src/lib/chat/lead-meta.ts`, `apps/web/src/lib/chat/lead-meta.test.ts`.

**Interfaces:**
- Consumes: `sendCapiEvent`, `CapiEvent`, `CapiPayload`, `CapiUserData` (`@/lib/campaigns/meta-capi`); `opcoesDePixel`, `CampanhaComMetadata` (`@/lib/bling/eventos-meta`: pixel, token e código de teste saem de `campaign_groups.metadata.settings.integracoes.meta`); `hashesDoCliente` (`@/lib/meta/dados-do-cliente`); `getCampaignGroupById` (`@/lib/stores/campaign-groups`); `marcarEvento` (Task 3).
- Produces:

  ```ts
  export type LeadDoChat = { tenantId: string; sessaoId: string; campaignId: string | null; eventId: string; quando: Date;
    whatsapp: string; email: string | null; fbc: string | null; fbp: string | null; pagina: string | null;
    ip: string | null; userAgent: string; etiqueta: string | null };
  export type ResultadoDoLead = "enviado" | "sem_pixel" | "falhou";
  export type DepsDoLead = typeof DEPS; // { campanha, enviar, marcar }
  export function eventoLeadDoChat(l: LeadDoChat): CapiEvent;
  export function enviarLeadDoChat(l: LeadDoChat, deps?: DepsDoLead): Promise<ResultadoDoLead>;
  ```

O evento leva só o que o índice lista: `event_id` da sessão, `ph` e `em` em hash, `fbc`, `fbp`, IP e user-agent. Nada de nome, `external_id` ou país. Quem decide se envia (`ajustes.pixel.servidor`, `novo = true`) é o `concluir` (Task 7); aqui só "tem pixel e token?".

- [ ] **Step 1: Teste que falha** — `apps/web/src/lib/chat/lead-meta.test.ts`:

```ts
import assert from "node:assert/strict";
import { mock, test } from "node:test";

import type { CampanhaComMetadata } from "@/lib/bling/eventos-meta";
import type { CapiPayload } from "@/lib/campaigns/meta-capi";
import { sha256Hex } from "@/lib/meta/dados-do-cliente";

import { enviarLeadDoChat, eventoLeadDoChat, type DepsDoLead, type LeadDoChat } from "./lead-meta";

const TOKEN = "T".repeat(60);
const LEAD: LeadDoChat = {
  tenantId: "loja-a",
  sessaoId: "0b9a8c7d-6e5f-4a3b-9c2d-1e0f9a8b7c6d",
  campaignId: "camp-1",
  eventId: "3f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b",
  quando: new Date("2026-12-06T12:00:00.500Z"),
  whatsapp: "+5511900000000",
  email: "ana@loja-exemplo.com.br",
  fbc: "fb.1.1765022400000.IwAR0exemplo",
  fbp: "fb.1.1765022400000.1234567890",
  pagina: "https://loja-exemplo.com.br/atendimento",
  ip: "203.0.113.7",
  userAgent: "Mozilla/5.0 (iPhone)",
  etiqueta: "quente",
};

function campanha(meta: Record<string, unknown>): CampanhaComMetadata {
  return { id: "camp-1", name: "Atacado", metadata: { settings: { integracoes: { meta } } } };
}
const COM_PIXEL = campanha({ pixel_id: "000000000000000", evento: "Lead", capi_token: TOKEN, test_code: "" });

type Envio = { pixelId: string; token: string; payload: CapiPayload };

function cenario(o: { campanha?: CampanhaComMetadata | null | Error; resposta?: { ok: boolean; error?: string } | Error; marcar?: Error } = {}) {
  const envios: Envio[] = [];
  const marcados: [string, string, string][] = [];
  const buscas: [string, string][] = [];
  const deps: DepsDoLead = {
    campanha: async (tenantId, id) => {
      buscas.push([tenantId, id]);
      if (o.campanha instanceof Error) throw o.campanha;
      return o.campanha === undefined ? COM_PIXEL : o.campanha;
    },
    enviar: async (a) => {
      envios.push(a);
      if (o.resposta instanceof Error) throw o.resposta;
      return o.resposta ?? { ok: true, eventsReceived: 1 };
    },
    marcar: async (tenantId, id, evento) => {
      marcados.push([tenantId, id, evento]);
      if (o.marcar) throw o.marcar;
    },
  };
  return { deps, envios, marcados, buscas };
}

test("evento: Lead de site com o event_id da sessão, telefone e e-mail só em hash, fbc/fbp, IP e user-agent", () => {
  const evento = eventoLeadDoChat(LEAD);
  assert.deepEqual(evento, {
    event_name: "Lead",
    event_time: 1_796_558_400,
    event_id: LEAD.eventId,
    action_source: "website",
    event_source_url: "https://loja-exemplo.com.br/atendimento",
    user_data: {
      client_ip_address: "203.0.113.7",
      client_user_agent: "Mozilla/5.0 (iPhone)",
      fbc: LEAD.fbc,
      fbp: LEAD.fbp,
      // Com e sem o nono dígito: não dá para saber qual dos dois o Meta tem.
      ph: [sha256Hex("5511900000000"), sha256Hex("551100000000")],
      em: [sha256Hex("ana@loja-exemplo.com.br")],
    },
    custom_data: { content_name: "quente" },
  });
  const texto = JSON.stringify(evento);
  assert.ok(!texto.includes("11900000000"), "o telefone não vai em texto");
  assert.ok(!texto.includes("ana@"), "o e-mail não vai em texto");
});

test("evento: sem e-mail, sem cookies, sem página e sem etiqueta, os campos nem aparecem", () => {
  const evento = eventoLeadDoChat({ ...LEAD, email: null, fbc: null, fbp: null, pagina: null, ip: null, etiqueta: null });
  assert.deepEqual(Object.keys(evento.user_data).sort(), ["client_user_agent", "ph"]);
  assert.deepEqual(evento.custom_data, {});
  assert.equal("event_source_url" in evento, false);
});

test("envia com o pixel e o token da campanha do chat e carimba a sessão", async () => {
  const { deps, envios, marcados, buscas } = cenario();
  assert.equal(await enviarLeadDoChat(LEAD, deps), "enviado");
  assert.deepEqual(buscas, [["loja-a", "camp-1"]]);
  assert.equal(envios.length, 1);
  assert.equal(envios[0].pixelId, "000000000000000");
  assert.equal(envios[0].token, TOKEN);
  assert.deepEqual(envios[0].payload, { data: [eventoLeadDoChat(LEAD)] });
  assert.deepEqual(marcados, [["loja-a", LEAD.sessaoId, "capi"]]);
});

test("campanha em modo de teste manda o test_event_code", async () => {
  const { deps, envios } = cenario({ campanha: campanha({ pixel_id: "000000000000000", evento: "Lead", capi_token: TOKEN, test_code: "TEST123" }) });
  await enviarLeadDoChat(LEAD, deps);
  assert.equal(envios[0].payload.test_event_code, "TEST123");
});

test("chat sem campanha, campanha apagada, sem pixel ou sem token: nada é enviado nem carimbado", async () => {
  const semCampanha = cenario();
  assert.equal(await enviarLeadDoChat({ ...LEAD, campaignId: null }, semCampanha.deps), "sem_pixel");
  assert.equal(semCampanha.buscas.length, 0);

  for (const c of [null, campanha({ pixel_id: "", capi_token: TOKEN }), campanha({ pixel_id: "000000000000000", capi_token: "" })]) {
    const { deps, envios, marcados } = cenario({ campanha: c });
    assert.equal(await enviarLeadDoChat(LEAD, deps), "sem_pixel");
    assert.deepEqual([envios.length, marcados.length], [0, 0]);
  }
});

test("Meta recusou, rede caiu ou o banco falhou: nunca lança, não carimba, e o log não leva telefone nem e-mail", async () => {
  const avisos: string[] = [];
  const calado = mock.method(console, "warn", (...partes: unknown[]) => void avisos.push(partes.join(" ")));
  try {
    const recusado = cenario({ resposta: { ok: false, error: "Invalid parameter (código 100)" } });
    assert.equal(await enviarLeadDoChat(LEAD, recusado.deps), "falhou");
    assert.equal(recusado.marcados.length, 0);

    const semRede = cenario({ resposta: new Error("fetch failed") });
    assert.equal(await enviarLeadDoChat(LEAD, semRede.deps), "falhou");
    assert.equal(semRede.marcados.length, 0);

    const semBanco = cenario({ campanha: new Error("banco fora") });
    assert.equal(await enviarLeadDoChat(LEAD, semBanco.deps), "falhou");
    assert.equal(semBanco.envios.length, 0);

    const semCarimbo = cenario({ marcar: new Error("banco fora") });
    assert.equal(await enviarLeadDoChat(LEAD, semCarimbo.deps), "enviado", "o Meta já recebeu");
  } finally {
    calado.mock.restore();
  }
  assert.equal(avisos.length, 4);
  for (const aviso of avisos) {
    assert.match(aviso, /^\[chat\/capi\] loja-a: /);
    assert.ok(!/11900000000|ana@|203\.0\.113\.7|iPhone/.test(aviso), aviso);
  }
});
```

- [ ] **Step 2: Rodar e ver falhar** — `npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/chat/lead-meta.test.ts"` → FAIL: `Cannot find module './lead-meta'`.

- [ ] **Step 3: Implementar** — `apps/web/src/lib/chat/lead-meta.ts`:

```ts
import "server-only";

import { opcoesDePixel, type CampanhaComMetadata } from "@/lib/bling/eventos-meta";
import { sendCapiEvent, type CapiEvent, type CapiPayload, type CapiUserData } from "@/lib/campaigns/meta-capi";
import { hashesDoCliente } from "@/lib/meta/dados-do-cliente";
import { getCampaignGroupById } from "@/lib/stores/campaign-groups";
import { marcarEvento } from "@/lib/stores/chat-sessions";

/**
 * Lead do chat do site pela API de Conversões (índice, "API pública"): sai só do `concluir` que criou o
 * cadastro, com o `event_id` da sessão, o mesmo que o carregador manda no `fbq` do site. É por ele que o
 * Meta junta navegador e servidor num Lead só.
 *
 * Pixel e token são os da campanha que o chat aponta (`chat_flows.campaign_id`), lidos como o Bling lê
 * (`opcoesDePixel`). Telefone e e-mail vão em hash (`hashesDoCliente`: com e sem o nono dígito). IP e
 * user-agent são os do pedido, usados aqui e nunca gravados.
 */

export type LeadDoChat = {
  tenantId: string;
  sessaoId: string;
  campaignId: string | null;
  eventId: string;
  quando: Date;
  /** E.164, já validado. */
  whatsapp: string;
  /** Minúsculo, já validado. Só em memória: o banco guarda o hash. */
  email: string | null;
  fbc: string | null;
  fbp: string | null;
  /** Página do site da loja onde a conversa aconteceu. */
  pagina: string | null;
  ip: string | null;
  userAgent: string;
  etiqueta: string | null;
};

export type ResultadoDoLead = "enviado" | "sem_pixel" | "falhou";

const DEPS = {
  campanha: async (tenantId: string, id: string): Promise<CampanhaComMetadata | null> => {
    const c = await getCampaignGroupById(tenantId, id);
    return c ? { id: c.id, name: c.name, metadata: c.metadata } : null;
  },
  enviar: sendCapiEvent,
  marcar: marcarEvento,
};
export type DepsDoLead = typeof DEPS;

/** Puro: o evento como o Meta recebe. */
export function eventoLeadDoChat(l: LeadDoChat): CapiEvent {
  const { em, ph } = hashesDoCliente(
    {
      nome: null,
      pessoaFisica: false,
      emails: l.email ? [l.email] : [],
      telefones: [l.whatsapp],
      nascimento: null,
      sexo: null,
      cidade: null,
      uf: null,
      cep: null,
      pais: null,
    },
    null,
  );
  const user_data: CapiUserData = {};
  if (l.ip) user_data.client_ip_address = l.ip;
  if (l.userAgent) user_data.client_user_agent = l.userAgent;
  if (l.fbc) user_data.fbc = l.fbc;
  if (l.fbp) user_data.fbp = l.fbp;
  if (ph) user_data.ph = ph;
  if (em) user_data.em = em;

  const evento: CapiEvent = {
    event_name: "Lead",
    event_time: Math.floor(l.quando.getTime() / 1000), // a Meta quer SEGUNDOS
    event_id: l.eventId,
    action_source: "website",
    user_data,
    custom_data: l.etiqueta ? { content_name: l.etiqueta } : {},
  };
  if (l.pagina) evento.event_source_url = l.pagina;
  return evento;
}

/**
 * Envia e NUNCA lança: roda no `after()` do `concluir`, depois da resposta. O log leva a loja e o erro
 * do Meta, nunca o telefone. Só carimba `lead_capi_at` quando o Meta aceitou.
 */
export async function enviarLeadDoChat(l: LeadDoChat, deps: DepsDoLead = DEPS): Promise<ResultadoDoLead> {
  try {
    if (!l.campaignId) return "sem_pixel";
    const campanha = await deps.campanha(l.tenantId, l.campaignId);
    // Campanha sem pixel ou sem token não entra em `opcoesDePixel`.
    const pixel = campanha ? opcoesDePixel([campanha])[0] : undefined;
    if (!pixel) return "sem_pixel";

    const payload: CapiPayload = { data: [eventoLeadDoChat(l)] };
    if (pixel.testCode) payload.test_event_code = pixel.testCode;
    const r = await deps.enviar({ pixelId: pixel.pixelId, token: pixel.token, payload });
    if (!r.ok) {
      console.warn(`[chat/capi] ${l.tenantId}: Lead recusado: ${r.error ?? "sem detalhe"}`);
      return "falhou";
    }
  } catch (e) {
    console.warn(`[chat/capi] ${l.tenantId}: Lead não saiu: ${e instanceof Error ? e.message : String(e)}`);
    return "falhou";
  }
  try {
    await deps.marcar(l.tenantId, l.sessaoId, "capi");
  } catch (e) {
    // O Meta já recebeu: a falha é só do carimbo.
    console.warn(`[chat/capi] ${l.tenantId}: Lead enviado, carimbo não gravado: ${e instanceof Error ? e.message : String(e)}`);
  }
  return "enviado";
}
```

- [ ] **Step 4: Rodar e ver passar** — o comando do Step 2 → PASS, 6 testes.
- [ ] **Step 5: Commit** — `git add apps/web/src/lib/chat/lead-meta.ts apps/web/src/lib/chat/lead-meta.test.ts`; `git commit -m "feat(chat): server-side Meta Lead for qualified chat sessions"`.

