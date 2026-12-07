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
- **Formatos do corpo:** id de nó e de opção `^[a-z0-9_]{1,24}$` (o de `LIMITES`, PR 2); sessão = uuid minúsculo ou a palavra `teste`; até 60 escolhas e 60 campos; valor de campo de 0 a 500 caracteres (`""` quer dizer "pulou" e só vale em campo `opcional`); `contexto` até 120; URL até 2.048; UTM até 200.
- **Sessão de teste:** `"sessao": "teste"` e `"evento": "teste"`.
- **Evento do Meta:** `event_name` `Lead`, `action_source` `website`, `custom_data.content_name` = etiqueta do fim.
- **Log:** prefixo `[chat]` (rotas) e `[chat/capi]` (Meta). Leva `tenantId` e o erro, nunca telefone, nome, e-mail, IP ou user-agent.

## Review Focus deste PR

Itens 2, 3, 4, 5 e 8 do índice.

1. **Resultado forjado (item 2).** `concluir` refaz o caminho: fim desqualificado → `200 { estado: "desqualificado" }` sem RPC, sem CAPI e sem número; opção que não existe, campo obrigatório vazio ou campo `whatsapp` ausente → `409 incompleto`; `whatsapp` inválido → `422` com o nó. Task 7.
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
- Consumes: tabela `chat_sessions` (com o default de `event_id` e sem trigger de `updated_at`) e RPC `public.chat_concluir(p_tenant, p_sessao, p_whatsapp, p_email_hash, p_campos, p_respostas, p_preenchidos, p_fim, p_etiqueta, p_codigo, p_tracked_link) returns table (capture_id uuid, novo boolean)`, que recusa com `sessao_nao_encontrada`, `sessao_desqualificada` ou `whatsapp_invalido` (PR 1, "Interface com os outros PRs"); tipo `OrigemDaVisita` (PR 2).
- Produces: `SessaoDoChat`, `abrirSessao`, `lerSessao`, `registrarPasso`, `marcarEvento`, `concluirSessao` (assinaturas do índice) e, a mais, `class ErroDeConclusao extends Error { motivo: "sessao_desqualificada" | "sessao_nao_encontrada" | "whatsapp_invalido" }` (as três recusas da RPC, para a rota responder 200, 404 ou 422 em vez de 500). `concluirSessao` devolve `{ captureId: string | null; novo: boolean }`: `captureId` vem nulo, com `novo = false`, quando o cadastro foi apagado depois da conclusão.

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

const EVENTO = "5f0c1e2d-3b4a-4c5d-8e6f-7a8b9c0d1e2f";

test("abrirSessao grava a loja, a versão e a origem, e lê de volta o event_id que o banco gerou; nenhum valor de campo", async () => {
  responder = () => ({ status: 201, corpo: { id: SESSAO, event_id: EVENTO } });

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

  assert.deepEqual(aberta, { id: SESSAO, eventId: EVENTO });
  const [{ metodo, url, corpo }] = chamadas;
  assert.deepEqual([metodo, url.pathname], ["POST", "/rest/v1/chat_sessions"]);
  assert.equal(url.searchParams.get("select"), "id,event_id");
  // Sem `event_id` no corpo: quem gera é o default da coluna.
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
    ended_at: null,
  });
});

test("abrirSessao já desqualificada fecha a conversa com o motivo", async () => {
  responder = () => ({ status: 201, corpo: { id: SESSAO, event_id: EVENTO } });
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
    // Sem trigger no banco: o carimbo leva `updated_at` junto, e mais nada.
    assert.deepEqual(Object.keys(corpo as object).sort(), [colunas[evento], "updated_at"].sort());
    assert.equal((corpo as Record<string, string>)[colunas[evento]], (corpo as Record<string, string>).updated_at);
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

  // Cadastro apagado depois da conclusão (FK `on delete set null`): a RPC devolve nulo e não recria.
  responder = () => ({ status: 200, corpo: [{ capture_id: null, novo: false }] });
  assert.deepEqual(await concluirSessao("loja-a", SESSAO, CONCLUSAO), { captureId: null, novo: false });
});

test("concluirSessao: as recusas da RPC viram ErroDeConclusao; o resto sobe como erro comum", async () => {
  const erro = (message: string) => () => ({ status: 400, corpo: { code: "P0001", message, details: null, hint: null } });

  responder = erro("sessao_desqualificada");
  await assert.rejects(() => concluirSessao("loja-a", SESSAO, CONCLUSAO), (e: unknown) => e instanceof ErroDeConclusao && e.motivo === "sessao_desqualificada");

  responder = erro("sessao_nao_encontrada");
  await assert.rejects(() => concluirSessao("loja-b", SESSAO, CONCLUSAO), (e: unknown) => e instanceof ErroDeConclusao && e.motivo === "sessao_nao_encontrada");

  responder = erro("whatsapp_invalido");
  await assert.rejects(() => concluirSessao("loja-a", SESSAO, CONCLUSAO), (e: unknown) => e instanceof ErroDeConclusao && e.motivo === "whatsapp_invalido");

  responder = erro("deadlock detected");
  await assert.rejects(() => concluirSessao("loja-a", SESSAO, CONCLUSAO), (e: unknown) => !(e instanceof ErroDeConclusao) && /deadlock/.test((e as Error).message));

  responder = () => ({ status: 200, corpo: [] });
  await assert.rejects(() => concluirSessao("loja-a", SESSAO, CONCLUSAO), /não devolveu linha/);
});
```

- [ ] **Step 2: Rodar e ver falhar** — `npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/stores/chat-sessions.test.ts"` → FAIL: `Cannot find module './chat-sessions'`.

- [ ] **Step 3: Implementar** — `apps/web/src/lib/stores/chat-sessions.ts`:

```ts
import "server-only";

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

/** Os três nomes que a RPC `chat_concluir` levanta (PostgREST `P0001`, nome em `message`). */
const RECUSAS = ["sessao_desqualificada", "sessao_nao_encontrada", "whatsapp_invalido"] as const;
type Recusa = (typeof RECUSAS)[number];

/**
 * A RPC recusou: a sessão fechou desqualificada entre a leitura e a gravação, sumiu, ou o número não dá
 * chave de telefone (`public.phone_key`). A rota responde 200, 404 ou 422 em vez de 500.
 */
export class ErroDeConclusao extends Error {
  readonly motivo: Recusa;
  constructor(motivo: Recusa) {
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

/**
 * A sessão nasce na primeira resposta. O `event_id` nasce no banco (default da coluna, PR 1) e é lido de
 * volta: é o mesmo do pixel, do CAPI e do cadastro.
 */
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
      ended_at: n.estado === "desqualificado" ? new Date().toISOString() : null,
    })
    .select("id, event_id")
    .single();
  if (error) throw new Error(error.message);
  const nova = data as { id: string; event_id: string };
  return { id: nova.id, eventId: nova.event_id };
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
  // Sem trigger de `updated_at` no banco: a store grava em todo update.
  const agora = new Date().toISOString();
  const { error } = await getSupabaseAdmin()
    .from(SESSOES)
    .update({ [coluna]: agora, updated_at: agora })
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
): Promise<{ captureId: string | null; novo: boolean }> {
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
    const recusa = RECUSAS.find((nome) => error.message.includes(nome));
    if (recusa) throw new ErroDeConclusao(recusa);
    throw new Error(error.message);
  }
  // `returns table` chega como lista de uma linha.
  const linha = (Array.isArray(data) ? data[0] : data) as { capture_id: string | null; novo: boolean } | null | undefined;
  if (!linha) throw new Error("chat: a conclusão não devolveu linha");
  // `capture_id` nulo só com `novo = false`: o cadastro foi apagado depois da conclusão (FK `on delete set null`).
  return { captureId: linha.capture_id ?? null, novo: linha.novo === true };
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


### Task 5: `POST /api/chat/sessao` (`abrir` em `lib/chat/api-publica.ts`)

**Files:** Create `apps/web/src/lib/chat/api-publica.ts`, `apps/web/src/lib/chat/api-publica.test.ts`.

**Interfaces:**
- Consumes: `lerToken` (Task 1); `chatPublicado`, `chatParaTeste`, `chatDaSessao`, `roteiroDaVersao` (Task 2); `abrirSessao`, `lerSessao`, `registrarPasso`, `marcarEvento`, `concluirSessao` (Task 3); `enviarLeadDoChat` (Task 4); `andar`, `origemAutorizada`, `ID_PUBLICO_RE` e os tipos `Andamento`, `ChatFlow`, `OrigemDaVisita` (PR 2); `checkRateLimit`, `getTrackedLinkById`, `getCustomDomain`, `USE_SUPABASE` (já em `main`); `after` de `next/server`.
- Produces: `abrir(req: Request, deps?: DepsDoChat): Promise<Response>` e `type DepsDoChat`. O `DEPS` já nasce completo aqui: as Tasks 6 e 7 só acrescentam funções ao fim do arquivo.

Ordem das conferências, igual nas três funções: sem Supabase → 503; `Origin` que não é o do pedido → 403; corpo grande → 413; corpo fora do schema → 400. Só depois disso alguma coisa é lida. O dublê de `lerToken` nos testes é uma tabela de tokens: a assinatura de verdade já está provada na Task 1.

- [ ] **Step 1: Teste que falha** — `apps/web/src/lib/chat/api-publica.test.ts`:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";

import { AJUSTES_PADRAO, APARENCIA_PADRAO } from "@/lib/chat/schema";
import type { ChatFlow } from "@/lib/chat/tipos";
import type { TokenDoChat } from "@/lib/chat/token";
import type { ChatPublicado } from "@/lib/stores/chat-flows";

import { abrir, type DepsDoChat } from "./api-publica";

// As três funções rodam com dublês no lugar do banco, do teto, do relógio e do Meta: o que se prova
// aqui é a ordem das conferências e o que cada pedido grava (ou deixa de gravar).

const LOJA = "11111111-1111-4111-8111-111111111111";
const CHAT_ID = "33333333-3333-4333-8333-333333333333";
const SESSAO = "44444444-4444-4444-8444-444444444444";
const EVENTO = "55555555-5555-4555-8555-555555555555";
const CAMPANHA = "66666666-6666-4666-8666-666666666666";
const CADASTRO = "77777777-7777-4777-8777-777777777777";
const PUBLICO = "gw_abcdefgh12345678";
const ORIGEM = "https://app.exemplo.test";
const AGORA = new Date("2026-12-06T12:00:00.000Z");

/** Publicado (versão 3): quem revende deixa nome e WhatsApp; uso próprio é desqualificado. */
const ROTEIRO: ChatFlow = {
  v: 1,
  start: "oi",
  nodes: [
    { id: "oi", type: "mensagem", text: "Olá! São só três perguntas." },
    {
      id: "perfil",
      type: "pergunta",
      text: "Você compra para revender?",
      label: "Perfil",
      options: [
        { id: "revenda", text: "Sim, tenho loja" },
        { id: "proprio", text: "Não, é para mim" },
      ],
    },
    { id: "nome", type: "campo", field: "nome", text: "Qual é o seu nome?", label: "Nome" },
    { id: "zap", type: "campo", field: "whatsapp", text: "E o seu WhatsApp?", label: "WhatsApp" },
    { id: "ok", type: "fim", result: "qualificado", name: "Lojista", text: "Pronto, {nome}!", tag: "lojista", code: "LOJ" },
    { id: "fora", type: "fim", result: "desqualificado", name: "Uso próprio", text: "Aqui o atendimento é só para lojistas." },
  ],
  edges: [
    { from: "oi", out: "next", to: "perfil" },
    { from: "perfil", out: "revenda", to: "nome" },
    { from: "perfil", out: "proprio", to: "fora" },
    { from: "nome", out: "next", to: "zap" },
    { from: "zap", out: "next", to: "ok" },
  ],
};

/** Versão 2, a que uma página aberta há horas ainda mostra: não tinha a pergunta de perfil. */
const ROTEIRO_ANTIGO: ChatFlow = {
  v: 1,
  start: "nome",
  nodes: ROTEIRO.nodes.filter((n) => n.id === "nome" || n.id === "zap" || n.id === "ok"),
  edges: ROTEIRO.edges.filter((e) => e.from === "nome" || e.from === "zap"),
};

/** O rascunho que a loja está testando: ganhou a opção "atacado", que o publicado não tem. */
const RASCUNHO: ChatFlow = {
  ...ROTEIRO,
  nodes: ROTEIRO.nodes.map((n) =>
    n.type === "pergunta" ? { ...n, options: [...n.options, { id: "atacado", text: "Compro no atacado" }] } : n,
  ),
  edges: [...ROTEIRO.edges, { from: "perfil", out: "atacado", to: "nome" }],
};

const CHAT: ChatPublicado = {
  id: CHAT_ID,
  tenantId: LOJA,
  publicId: PUBLICO,
  versao: 3,
  roteiro: ROTEIRO,
  aparencia: APARENCIA_PADRAO,
  ajustes: {
    ...AJUSTES_PADRAO,
    destino: { tipo: "whatsapp", numero: "+5511900000000" },
    deepLink: true,
    pixel: { navegador: true, servidor: true },
  },
  dominios: ["loja-exemplo.com.br"],
  campaignId: CAMPANHA,
  nomeDaLoja: "Loja Exemplo",
};

const TOKENS: Record<string, TokenDoChat> = {
  "t-publicado": { chat: PUBLICO, versao: 3, teste: false },
  "t-antigo": { chat: PUBLICO, versao: 2, teste: false },
  "t-sumido": { chat: PUBLICO, versao: 9, teste: false },
  "t-teste": { chat: PUBLICO, versao: 0, teste: true },
  "t-de-outro-chat": { chat: "gw_zzzzzzzzzzzzzzzz", versao: 3, teste: false },
};

type Chamada = [nome: string, ...args: unknown[]];

/** Tudo que grava no banco ou sai para o Meta. */
const ESCRITAS = ["abrirSessao", "registrarPasso", "marcarEvento", "concluirSessao", "depois", "enviarLead"];

function dubles(troca: Partial<DepsDoChat> = {}) {
  const chamadas: Chamada[] = [];
  const tarefas: (() => Promise<unknown>)[] = [];
  const deps: DepsDoChat = {
    comBanco: () => true,
    agora: () => AGORA,
    limitar: async (...a) => {
      chamadas.push(["limitar", ...a]);
      return false;
    },
    lerToken: (token) => TOKENS[token] ?? null,
    chatPublicado: async (publicId) => {
      chamadas.push(["chatPublicado", publicId]);
      return publicId === PUBLICO ? CHAT : null;
    },
    chatParaTeste: async (publicId) => {
      chamadas.push(["chatParaTeste", publicId]);
      return publicId === PUBLICO ? { ...CHAT, versao: 0, roteiro: RASCUNHO } : null;
    },
    chatDaSessao: async (tenantId, flowId) => {
      chamadas.push(["chatDaSessao", tenantId, flowId]);
      return tenantId === LOJA && flowId === CHAT_ID ? CHAT : null;
    },
    roteiroDaVersao: async (tenantId, flowId, versao) => {
      chamadas.push(["roteiroDaVersao", tenantId, flowId, versao]);
      return tenantId === LOJA && flowId === CHAT_ID && versao === 2 ? ROTEIRO_ANTIGO : null;
    },
    abrirSessao: async (nova) => {
      chamadas.push(["abrirSessao", nova]);
      return { id: SESSAO, eventId: EVENTO };
    },
    lerSessao: async (id) => {
      chamadas.push(["lerSessao", id]);
      return null;
    },
    registrarPasso: async (...a) => {
      chamadas.push(["registrarPasso", ...a]);
      return true;
    },
    marcarEvento: async (...a) => {
      chamadas.push(["marcarEvento", ...a]);
    },
    concluirSessao: async (...a) => {
      chamadas.push(["concluirSessao", ...a]);
      return { captureId: CADASTRO, novo: true };
    },
    linkDoGrupo: async (...a) => {
      chamadas.push(["linkDoGrupo", ...a]);
      return null;
    },
    enviarLead: async (lead) => {
      chamadas.push(["enviarLead", lead]);
      return "enviado";
    },
    depois: (tarefa) => {
      chamadas.push(["depois"]);
      tarefas.push(tarefa);
    },
    ...troca,
  };
  return {
    deps,
    chamadas,
    tarefas,
    de: (nome: string) => chamadas.filter((c) => c[0] === nome),
    escritas: () => chamadas.map((c) => c[0]).filter((nome) => ESCRITAS.includes(nome)),
  };
}

/** Um POST como o da conversa: mesma origem, com IP e navegador. `null` tira o cabeçalho. */
function pedido(rota: "sessao" | "passo" | "concluir", corpo: unknown, cabecalhos: Record<string, string | null> = {}): Request {
  const headers = new Headers({
    host: "app.exemplo.test",
    origin: ORIGEM,
    "sec-fetch-site": "same-origin",
    "content-type": "application/json",
    "x-forwarded-for": "203.0.113.7",
    "user-agent": "Navegador de teste",
  });
  for (const [nome, valor] of Object.entries(cabecalhos)) {
    if (valor === null) headers.delete(nome);
    else headers.set(nome, valor);
  }
  return new Request(`${ORIGEM}/api/chat/${rota}`, {
    method: "POST",
    headers,
    body: typeof corpo === "string" ? corpo : JSON.stringify(corpo),
  });
}

async function lida(r: Response): Promise<{ status: number; corpo: Record<string, unknown> }> {
  return { status: r.status, corpo: (await r.json()) as Record<string, unknown> };
}

// --- POST /api/chat/sessao ----------------------------------------------------------------------

const VISITA = {
  pagina: "https://loja-exemplo.com.br/kits?utm_source=meta",
  entrada: "https://loja-exemplo.com.br/",
  referrer: "https://www.instagram.com/",
  utm: { source: "meta", medium: "cpc", campaign: "verao", content: null, term: null },
  fbclid: "abc123",
  gclid: null,
  fbc: "fb.1.1765000000000.abc123",
  fbp: "fb.1.1765000000000.987654321",
};

function primeira(mudancas: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    chat: PUBLICO,
    token: "t-publicado",
    escolhas: { perfil: "revenda" },
    campos: [],
    origem: VISITA,
    contexto: "Kit Verão",
    site: "https://loja-exemplo.com.br",
    hp: "",
    ...mudancas,
  };
}

test("sessao: a primeira resposta abre a sessão com o caminho refeito e a versão do token", async () => {
  const d = dubles();
  const r = await abrir(pedido("sessao", primeira()), d.deps);

  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual(await r.json(), { sessao: SESSAO, evento: EVENTO, estado: "aberta" });
  assert.deepEqual(d.de("abrirSessao"), [
    [
      "abrirSessao",
      {
        tenantId: LOJA,
        flowId: CHAT_ID,
        versao: 3,
        estado: "aberta",
        escolhas: { perfil: "revenda" },
        preenchidos: [],
        ultimoNo: "nome",
        fim: null,
        motivo: null,
        contexto: "Kit Verão",
        origem: VISITA,
        site: "https://loja-exemplo.com.br",
      },
    ],
  ]);
  assert.deepEqual(d.de("limitar"), [["limitar", `chat-sessao:${CHAT_ID}`, 1_200, 3_600_000]]);
  assert.deepEqual(d.de("roteiroDaVersao"), [], "a versão do token é a publicada: usa o roteiro em cache");
});

test("sessao: resposta que desqualifica já nasce fechada, com o fim e o motivo", async () => {
  const d = dubles();
  const r = await lida(await abrir(pedido("sessao", primeira({ escolhas: { perfil: "proprio" } })), d.deps));

  assert.deepEqual(r, { status: 200, corpo: { sessao: SESSAO, evento: EVENTO, estado: "desqualificado" } });
  const [, nova] = d.de("abrirSessao")[0] as [string, Record<string, unknown>];
  assert.equal(nova.estado, "desqualificado");
  assert.equal(nova.ultimoNo, "fora");
  assert.equal(nova.fim, "fora");
  assert.equal(nova.motivo, "Uso próprio");
});

test("sessao: só entra no banco o que está no caminho refeito", async () => {
  const d = dubles();
  const corpo = primeira({ escolhas: { perfil: "revenda", inventada: "x", constructor: "y" }, campos: ["nome", "zap", "inventado"] });
  const r = await lida(await abrir(pedido("sessao", corpo), d.deps));

  // Chegar no fim qualificado ainda é "aberta": quem qualifica é o concluir, com os valores.
  assert.deepEqual(r, { status: 200, corpo: { sessao: SESSAO, evento: EVENTO, estado: "aberta" } });
  const [, nova] = d.de("abrirSessao")[0] as [string, Record<string, unknown>];
  assert.deepEqual(nova.escolhas, { perfil: "revenda" });
  assert.deepEqual(nova.preenchidos, ["nome", "zap"]);
  assert.equal(nova.ultimoNo, "ok");
  assert.equal(nova.fim, null);
});

test("sessao: opção que não existe não vale como resposta, e sem resposta não há sessão", async () => {
  for (const corpo of [primeira({ escolhas: { perfil: "nao_existe" } }), primeira({ escolhas: {}, campos: ["nome"] }), primeira({ escolhas: {} })]) {
    const d = dubles();
    const r = await lida(await abrir(pedido("sessao", corpo), d.deps));
    assert.deepEqual(r, { status: 400, corpo: { error: "corpo" } });
    assert.deepEqual(d.escritas(), []);
  }
});

test("sessao: valor de campo e chave a mais são 400, antes de qualquer leitura", async () => {
  const ruins = [
    primeira({ campos: { nome: "Ana" } }),
    primeira({ campos: ["nome"], whatsapp: "+5511900000000" }),
    primeira({ origem: { ...VISITA, email: "ana@exemplo.com.br" } }),
    primeira({ chat: "gw_curto" }),
    primeira({ escolhas: { "perfil;drop": "revenda" } }),
    "{ isto não é json",
  ];
  for (const corpo of ruins) {
    const d = dubles();
    const r = await lida(await abrir(pedido("sessao", corpo), d.deps));
    assert.deepEqual(r, { status: 400, corpo: { error: "corpo" } });
    assert.deepEqual(d.chamadas, []);
  }
});

test("sessao: corpo acima de 8 KB é 413, declarado ou de verdade", async () => {
  const d = dubles();
  const grande = await lida(await abrir(pedido("sessao", primeira({ contexto: "x".repeat(9_000) })), d.deps));
  assert.deepEqual(grande, { status: 413, corpo: { error: "corpo" } });

  const declarado = await lida(await abrir(pedido("sessao", primeira(), { "content-length": "9000" }), d.deps));
  assert.deepEqual(declarado, { status: 413, corpo: { error: "corpo" } });
  assert.deepEqual(d.chamadas, []);
});

test("sessao: pedido de outra origem é 403, sem ler o corpo", async () => {
  const casos: Record<string, string | null>[] = [
    { origin: null },
    { origin: "https://loja-exemplo.com.br" },
    { origin: "null" },
    { origin: "https://app.exemplo.test:8443" },
    { "sec-fetch-site": "cross-site" },
    { "sec-fetch-site": "same-site" },
  ];
  for (const cabecalhos of casos) {
    const d = dubles();
    const r = await lida(await abrir(pedido("sessao", primeira(), cabecalhos), d.deps));
    assert.deepEqual(r, { status: 403, corpo: { error: "origem" } }, JSON.stringify(cabecalhos));
    assert.deepEqual(d.chamadas, []);
  }
  // Navegador antigo não manda Sec-Fetch-Site: vale o Origin.
  const semSecFetch = await abrir(pedido("sessao", primeira(), { "sec-fetch-site": null }), dubles().deps);
  assert.equal(semSecFetch.status, 200);
});

test("sessao: sem Supabase responde 503", async () => {
  const d = dubles({ comBanco: () => false });
  const r = await lida(await abrir(pedido("sessao", primeira()), d.deps));
  assert.deepEqual(r, { status: 503, corpo: { error: "indisponivel" } });
  assert.deepEqual(d.chamadas, []);
});

test("sessao: token inválido ou de outro chat é 401, sem procurar o chat", async () => {
  for (const token of ["lixo", "t-de-outro-chat"]) {
    const d = dubles();
    const r = await lida(await abrir(pedido("sessao", primeira({ token })), d.deps));
    assert.deepEqual(r, { status: 401, corpo: { error: "token" } });
    assert.deepEqual(d.chamadas, []);
  }
});

test("sessao: o relógio do token é o do pedido", async () => {
  const vistos: (Date | undefined)[] = [];
  const d = dubles({
    lerToken: (token, agora) => {
      vistos.push(agora);
      return TOKENS[token] ?? null;
    },
  });
  await abrir(pedido("sessao", primeira()), d.deps);
  assert.deepEqual(vistos, [AGORA]);
});

test("sessao: chat pausado, apagado ou de loja desligada é 404", async () => {
  const d = dubles({ chatPublicado: async () => null });
  const r = await lida(await abrir(pedido("sessao", primeira()), d.deps));
  assert.deepEqual(r, { status: 404, corpo: { error: "chat" } });
  assert.deepEqual(d.escritas(), []);
});

test("sessao: site que não está na lista do chat é 403; aberto direto (sem iframe) passa", async () => {
  const d = dubles();
  const r = await lida(await abrir(pedido("sessao", primeira({ site: "https://outra-loja.com.br" })), d.deps));
  assert.deepEqual(r, { status: 403, corpo: { error: "site" } });
  assert.deepEqual(d.escritas(), []);
  assert.deepEqual(d.de("limitar"), [], "site recusado não gasta o teto do chat");

  for (const site of [null, undefined]) {
    const direto = dubles();
    const corpo = primeira({ site });
    if (site === undefined) delete corpo.site;
    assert.equal((await abrir(pedido("sessao", corpo), direto.deps)).status, 200);
    const [, nova] = direto.de("abrirSessao")[0] as [string, Record<string, unknown>];
    assert.equal(nova.site, null);
  }
});

test("sessao: página aberta antes da publicação termina no roteiro que ela viu", async () => {
  const d = dubles();
  const r = await lida(await abrir(pedido("sessao", primeira({ token: "t-antigo", escolhas: {}, campos: ["nome"] })), d.deps));

  assert.deepEqual(r, { status: 200, corpo: { sessao: SESSAO, evento: EVENTO, estado: "aberta" } });
  assert.deepEqual(d.de("roteiroDaVersao"), [["roteiroDaVersao", LOJA, CHAT_ID, 2]]);
  const [, nova] = d.de("abrirSessao")[0] as [string, Record<string, unknown>];
  assert.equal(nova.versao, 2);
  assert.deepEqual(nova.preenchidos, ["nome"]);
  assert.equal(nova.ultimoNo, "zap");

  const sumida = dubles();
  const semVersao = await lida(await abrir(pedido("sessao", primeira({ token: "t-sumido" })), sumida.deps));
  assert.deepEqual(semVersao, { status: 404, corpo: { error: "chat" } });
  assert.deepEqual(sumida.escritas(), []);
});

test("sessao: teto do chat estourado é 429 e nada é gravado", async () => {
  const d = dubles({ limitar: async () => true });
  const r = await lida(await abrir(pedido("sessao", primeira()), d.deps));
  assert.deepEqual(r, { status: 429, corpo: { error: "limite" } });
  assert.deepEqual(d.escritas(), []);
});

test("sessao: a origem da visita é limpa antes de gravar", async () => {
  const d = dubles();
  const suja = {
    ...VISITA,
    pagina: "javascript:alert(1)",
    entrada: "nao-e-url",
    referrer: `https://exemplo.test/${"r".repeat(2_100)}`,
    utm: { source: "  meta  ", medium: "", campaign: "c".repeat(300), content: null, term: null },
    fbc: "<script>",
    fbp: null,
  };
  const r = await abrir(pedido("sessao", primeira({ origem: suja, contexto: `  ${"k".repeat(200)}` })), d.deps);

  assert.equal(r.status, 200);
  const [, nova] = d.de("abrirSessao")[0] as [string, { origem: typeof VISITA; contexto: string }];
  assert.equal(nova.origem.pagina, null);
  assert.equal(nova.origem.entrada, null);
  assert.equal(nova.origem.referrer, null);
  assert.deepEqual(nova.origem.utm, { source: "meta", medium: null, campaign: "c".repeat(200), content: null, term: null });
  assert.equal(nova.origem.fbc, null);
  assert.equal(nova.origem.fbp, null);
  assert.equal(nova.contexto, "k".repeat(120));
});

test("sessao: campo-isca preenchido recebe uma sessão falsa e nada é lido nem gravado", async () => {
  const d = dubles();
  const r = await lida(await abrir(pedido("sessao", primeira({ hp: "https://spam.exemplo.test" })), d.deps));

  assert.equal(r.status, 200);
  assert.equal(r.corpo.estado, "aberta");
  assert.match(String(r.corpo.sessao), /^[0-9a-f-]{36}$/);
  assert.notEqual(r.corpo.sessao, SESSAO);
  assert.deepEqual(d.chamadas, []);
});

test("sessao: token de teste anda no rascunho e não grava linha nem gasta teto", async () => {
  const d = dubles();
  const corpo = primeira({ token: "t-teste", escolhas: { perfil: "atacado" }, site: "https://painel.exemplo.test" });
  const r = await lida(await abrir(pedido("sessao", corpo), d.deps));

  assert.deepEqual(r, { status: 200, corpo: { sessao: "teste", evento: "teste", estado: "aberta" } });
  assert.deepEqual(d.chamadas, [["chatParaTeste", PUBLICO]]);

  const fora = dubles();
  const desqualificado = await lida(await abrir(pedido("sessao", primeira({ token: "t-teste", escolhas: { perfil: "proprio" } })), fora.deps));
  assert.deepEqual(desqualificado, { status: 200, corpo: { sessao: "teste", evento: "teste", estado: "desqualificado" } });
  assert.deepEqual(fora.escritas(), []);
});

test("sessao: erro do banco vira 500 e o log leva só a rota e o erro", async (t) => {
  const erros = t.mock.method(console, "error", () => {});
  const d = dubles({
    abrirSessao: async () => {
      throw new Error("banco fora do ar");
    },
  });
  const r = await lida(await abrir(pedido("sessao", primeira()), d.deps));

  assert.deepEqual(r, { status: 500, corpo: { error: "erro" } });
  assert.deepEqual(
    erros.mock.calls.map((c) => c.arguments),
    [["[chat] sessao: banco fora do ar"]],
  );
});
```

- [ ] **Step 2: Rodar e ver falhar** — `npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/chat/api-publica.test.ts"` → FAIL: `Cannot find module './api-publica'`.

- [ ] **Step 3: Implementar** — `apps/web/src/lib/chat/api-publica.ts`:

```ts
import "server-only";

import { randomUUID } from "node:crypto";

import { after } from "next/server";
import { z } from "zod";

import { origemAutorizada } from "@/lib/chat/dominios";
import { enviarLeadDoChat } from "@/lib/chat/lead-meta";
import { andar } from "@/lib/chat/motor";
import { ID_PUBLICO_RE } from "@/lib/chat/schema";
import type { Andamento, ChatFlow, OrigemDaVisita } from "@/lib/chat/tipos";
import { lerToken } from "@/lib/chat/token";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { chatDaSessao, chatParaTeste, chatPublicado, roteiroDaVersao } from "@/lib/stores/chat-flows";
import { abrirSessao, concluirSessao, lerSessao, marcarEvento, registrarPasso } from "@/lib/stores/chat-sessions";
import { getCustomDomain } from "@/lib/stores/custom-domains";
import { getTrackedLinkById } from "@/lib/stores/tracked-links";
import { USE_SUPABASE } from "@/lib/stores/use-supabase";

/**
 * As três rotas públicas do chat do site (índice, "API pública"): `POST /api/chat/sessao`, `/passo` e
 * `/concluir`. Quem chama é a conversa, de dentro do iframe, na mesma origem: sem CORS e sem sessão.
 *
 * Regra central: o servidor REFAZ o caminho. O navegador manda as respostas; `andar()` roda de novo
 * sobre o roteiro da versão que a visita viu e decide o estado. Nada do que o navegador afirma é aceito.
 * `sessao` e `passo` não aceitam valor de campo (zod estrito): nome, número, e-mail e texto livre só
 * chegam no `concluir`, e só são gravados se o caminho refeito termina num fim qualificado.
 *
 * Banco, relógio, teto e `after()` entram por parâmetro para o teste trocá-los (molde de
 * `lib/bio/rota-publica.ts`).
 */

const DEPS = {
  comBanco: (): boolean => USE_SUPABASE,
  agora: (): Date => new Date(),
  /** `true` = bloqueado. */
  limitar: (id: string, max: number, janelaMs: number): Promise<boolean> => checkRateLimit(id, max, janelaMs),
  lerToken,
  chatPublicado,
  chatParaTeste,
  chatDaSessao,
  roteiroDaVersao,
  abrirSessao,
  lerSessao,
  registrarPasso,
  marcarEvento,
  concluirSessao,
  /** O link de campanha do destino `grupo`, lido COM a loja do chat: link de outra loja volta `null`. */
  linkDoGrupo: async (tenantId: string, id: string): Promise<{ id: string; slug: string; dominioAtivo: string | null } | null> => {
    const [link, dominio] = await Promise.all([getTrackedLinkById(tenantId, id), getCustomDomain(tenantId)]);
    if (!link) return null;
    return { id: link.id, slug: link.slug, dominioAtivo: dominio?.status === "active" ? dominio.hostname : null };
  },
  enviarLead: enviarLeadDoChat,
  /** Roda depois da resposta: a visita nunca espera o Meta. */
  depois: (tarefa: () => Promise<unknown>): void => after(tarefa),
};
export type DepsDoChat = typeof DEPS;

const MAX_CORPO = 8 * 1024;
const MAX_RESPOSTAS = 60;
const MAX_URL = 2_048;
const MAX_UTM = 200;
const MAX_CONTEXTO = 120;
const SESSAO_DE_TESTE = "teste";
/** Id de nó e de opção: o formato de `LIMITES` (PR 2). */
const ID = /^[a-z0-9_]{1,24}$/;
/** O mesmo formato de `lib/integracoes/cadastro-do-site.ts`. */
const COOKIE_DO_META = /^fb\.\d\.\d+\.[A-Za-z0-9_.-]{1,200}$/;

// --- Corpos (zod estrito: chave a mais → 400) ---------------------------------------------------

const id = z.string().regex(ID);
const escolhasSchema = z.record(id, id).refine((e) => Object.keys(e).length <= MAX_RESPOSTAS);
const idsDeCampo = z.array(id).max(MAX_RESPOSTAS);
const textoOuNulo = z.string().nullable();

const corpoDaSessao = z.strictObject({
  chat: z.string().regex(ID_PUBLICO_RE),
  token: z.string().min(1).max(512),
  escolhas: escolhasSchema,
  /** Lista de IDS dos campos por onde a pessoa já passou, preenchendo ou pulando. Valor aqui é erro. */
  campos: idsDeCampo,
  origem: z.strictObject({
    pagina: textoOuNulo,
    entrada: textoOuNulo,
    referrer: textoOuNulo,
    utm: z.strictObject({ source: textoOuNulo, medium: textoOuNulo, campaign: textoOuNulo, content: textoOuNulo, term: textoOuNulo }),
    fbclid: textoOuNulo,
    gclid: textoOuNulo,
    fbc: textoOuNulo,
    fbp: textoOuNulo,
  }),
  contexto: z.string().nullable().optional(),
  site: z.string().max(300).nullable().optional(),
  /** Campo-isca: gente não vê, robô preenche. */
  hp: z.string().max(200).optional(),
});

// --- Respostas e guardas comuns -----------------------------------------------------------------

function resposta(corpo: unknown, status = 200): Response {
  return Response.json(corpo, { status, headers: { "cache-control": "no-store" } });
}

function erro(codigo: string, status: number, extra: Record<string, string> = {}): Response {
  return resposta({ error: codigo, ...extra }, status);
}

/** Só a rota e o erro: o corpo (que no `concluir` tem nome e número) nunca vai para o log. */
function falha(rota: string, e: unknown): Response {
  console.error(`[chat] ${rota}: ${e instanceof Error ? e.message : String(e)}`);
  return erro("erro", 500);
}

/**
 * O pedido tem de vir da própria origem: é a conversa, servida pelo mesmo host, quem chama. `Origin` é
 * obrigatório (todo POST de navegador manda, inclusive `sendBeacon`) e o host dele tem de ser o `Host`
 * do pedido; `Sec-Fetch-Site`, se vier, só `same-origin`. Página de outro site não consegue forjar
 * nenhum dos dois. Mesma comparação de `deOutroSite` em `lib/rastreio/rota-publica.ts`, com a porta.
 */
function deOutraOrigem(req: Request): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return true;
  const origem = req.headers.get("origin");
  if (!origem) return true;
  try {
    return new URL(origem).host !== (req.headers.get("host") ?? "").trim().toLowerCase();
  } catch {
    return true; // `null` (iframe em sandbox) e lixo
  }
}

/** O que as três rotas conferem antes de ler o corpo. */
function barrar(req: Request, deps: DepsDoChat): Response | null {
  if (!deps.comBanco()) return erro("indisponivel", 503);
  if (deOutraOrigem(req)) return erro("origem", 403);
  return null;
}

async function lerCorpo<T>(req: Request, schema: z.ZodType<T>): Promise<{ ok: true; corpo: T } | { ok: false; resposta: Response }> {
  // Corpo declarado grande nem é lido; o tamanho de verdade é conferido depois de ler.
  const declarado = Number(req.headers.get("content-length") ?? "0");
  if (!Number.isFinite(declarado) || declarado > MAX_CORPO) return { ok: false, resposta: erro("corpo", 413) };
  const texto = await req.text();
  if (Buffer.byteLength(texto, "utf8") > MAX_CORPO) return { ok: false, resposta: erro("corpo", 413) };
  let bruto: unknown;
  try {
    bruto = JSON.parse(texto);
  } catch {
    return { ok: false, resposta: erro("corpo", 400) };
  }
  const lido = schema.safeParse(bruto);
  return lido.success ? { ok: true, corpo: lido.data } : { ok: false, resposta: erro("corpo", 400) };
}

// --- O caminho refeito --------------------------------------------------------------------------

/**
 * Cópia sem protótipo: as chaves vêm do navegador e os ids do roteiro, e `{}["constructor"]` devolveria
 * uma função onde o motor espera "sem resposta".
 */
function semPrototipo<V>(o: Record<string, V>): Record<string, V> {
  return Object.assign(Object.create(null) as Record<string, V>, o);
}

type Caminho = {
  andamento: Andamento;
  /** Só as perguntas da trilha, com a opção escolhida (que existe). É o que vai para `answers`. */
  escolhas: Record<string, string>;
  /** Ids dos campos da trilha por onde a pessoa já passou (preencheu ou pulou), sem valor. Vai para `filled`. */
  preenchidos: string[];
};

function refazer(roteiro: ChatFlow, escolhas: Record<string, string>, campos: Record<string, string | true>): Caminho {
  const dadas = semPrototipo(escolhas);
  const andamento = andar(roteiro, { escolhas: dadas, campos: semPrototipo(campos) });
  const nos = new Map(roteiro.nodes.map((n) => [n.id, n]));
  const parado = andamento.tipo === "aguardando" ? andamento.no.id : null;
  const feitas: Record<string, string> = {};
  const preenchidos: string[] = [];
  for (const noId of andamento.trilha) {
    if (noId === parado) continue;
    const no = nos.get(noId);
    if (no?.type === "pergunta") feitas[noId] = dadas[noId];
    if (no?.type === "campo") preenchidos.push(noId);
  }
  return { andamento, escolhas: feitas, preenchidos };
}

/** Em `sessao` e `passo` os campos chegam como lista de ids: o motor recebe `true` no lugar do valor. */
function marcados(ids: string[]): Record<string, true> {
  const campos: Record<string, true> = {};
  for (const noId of ids) campos[noId] = true;
  return campos;
}

type Situacao = { estado: "aberta" | "desqualificado"; ultimoNo: string | null; fim: string | null; motivo: string | null };

/** `null` = roteiro quebrado (só acontece com rascunho, no teste). */
function situacao(c: Caminho): Situacao | null {
  const a = c.andamento;
  if (a.tipo === "quebrado") return null;
  if (a.tipo === "fim" && a.no.result === "desqualificado") {
    return { estado: "desqualificado", ultimoNo: a.no.id, fim: a.no.id, motivo: a.no.name };
  }
  // Chegar num fim qualificado aqui ainda é "aberta": quem qualifica é o `concluir`, com os valores.
  return { estado: "aberta", ultimoNo: a.no.id, fim: null, motivo: null };
}

// --- Origem da visita ---------------------------------------------------------------------------

function curto(v: string | null | undefined, max: number): string | null {
  const limpo = (v ?? "").trim();
  return limpo ? limpo.slice(0, max) : null;
}

function urlOuNulo(v: string | null): string | null {
  if (!v || v.length > MAX_URL) return null;
  try {
    const url = new URL(v);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function cookieDoMeta(v: string | null): string | null {
  return v && COOKIE_DO_META.test(v) ? v : null;
}

/** Tolerante: o que não serve vira `null` em vez de derrubar a conversa. É o que vai para o banco. */
function origemLimpa(o: OrigemDaVisita): OrigemDaVisita {
  return {
    pagina: urlOuNulo(o.pagina),
    entrada: urlOuNulo(o.entrada),
    referrer: urlOuNulo(o.referrer),
    utm: {
      source: curto(o.utm.source, MAX_UTM),
      medium: curto(o.utm.medium, MAX_UTM),
      campaign: curto(o.utm.campaign, MAX_UTM),
      content: curto(o.utm.content, MAX_UTM),
      term: curto(o.utm.term, MAX_UTM),
    },
    fbclid: curto(o.fbclid, 500),
    gclid: curto(o.gclid, 500),
    fbc: cookieDoMeta(o.fbc),
    fbp: cookieDoMeta(o.fbp),
  };
}

// --- POST /api/chat/sessao ----------------------------------------------------------------------

/** A primeira resposta da visita: confere token, chat e site, refaz o caminho e abre a sessão. */
export async function abrir(req: Request, deps: DepsDoChat = DEPS): Promise<Response> {
  const barrado = barrar(req, deps);
  if (barrado) return barrado;
  try {
    const lido = await lerCorpo(req, corpoDaSessao);
    if (!lido.ok) return lido.resposta;
    const c = lido.corpo;
    // Campo-isca preenchido: resposta com cara de certa, sessão que não existe, nada gravado.
    if (c.hp) return resposta({ sessao: randomUUID(), evento: randomUUID(), estado: "aberta" });

    const token = deps.lerToken(c.token, deps.agora());
    if (!token || token.chat !== c.chat) return erro("token", 401);
    const chat = token.teste ? await deps.chatParaTeste(c.chat) : await deps.chatPublicado(c.chat);
    if (!chat) return erro("chat", 404);

    const site = c.site ?? null;
    if (!token.teste) {
      // Aberto direto (sem iframe) vem `null`. No teste o iframe mora no painel: não confere nem grava.
      if (site !== null && !origemAutorizada(site, chat.dominios)) return erro("site", 403);
      if (await deps.limitar(`chat-sessao:${chat.id}`, 1_200, 3_600_000)) return erro("limite", 429);
    }

    // A visita termina no roteiro que ela viu: a versão é a do token, não a publicada agora.
    const roteiro =
      token.teste || token.versao === chat.versao
        ? chat.roteiro
        : await deps.roteiroDaVersao(chat.tenantId, chat.id, token.versao);
    if (!roteiro) return erro("chat", 404);

    const caminho = refazer(roteiro, c.escolhas, marcados(c.campos));
    const s = situacao(caminho);
    if (!s) return erro("incompleto", 409);
    // A sessão nasce na primeira resposta: abrir o balão não grava nada.
    if (Object.keys(caminho.escolhas).length + caminho.preenchidos.length === 0) return erro("corpo", 400);
    if (token.teste) return resposta({ sessao: SESSAO_DE_TESTE, evento: SESSAO_DE_TESTE, estado: s.estado });

    const aberta = await deps.abrirSessao({
      tenantId: chat.tenantId,
      flowId: chat.id,
      versao: token.versao,
      estado: s.estado,
      escolhas: caminho.escolhas,
      preenchidos: caminho.preenchidos,
      ultimoNo: s.ultimoNo,
      fim: s.fim,
      motivo: s.motivo,
      contexto: curto(c.contexto, MAX_CONTEXTO),
      origem: origemLimpa(c.origem),
      site,
    });
    return resposta({ sessao: aberta.id, evento: aberta.eventId, estado: s.estado });
  } catch (e) {
    return falha("sessao", e);
  }
}
```

- [ ] **Step 4: Rodar e ver passar** — o comando do Step 2 → PASS, 18 testes.
- [ ] **Step 5: Commit** — `git add apps/web/src/lib/chat/api-publica.ts apps/web/src/lib/chat/api-publica.test.ts`; `git commit -m "feat(chat): open a chat session from the first answer, path redone on the server"`.


### Task 6: `POST /api/chat/passo` (`passo`)

**Files:** Modify `apps/web/src/lib/chat/api-publica.ts`, `apps/web/src/lib/chat/api-publica.test.ts`.

**Interfaces:**
- Consumes: o que a Task 5 deixou no arquivo (`DEPS`, `barrar`, `lerCorpo`, `refazer`, `marcados`, `situacao`, `escolhasSchema`, `idsDeCampo`); tipos `ChatPublicado` (Task 2) e `SessaoDoChat` (Task 3).
- Produces: `passo(req: Request, deps?: DepsDoChat): Promise<Response>`.

`campos` é a lista dos ids por onde a pessoa já passou, preenchendo ou pulando (índice, "E-mail e segunda chave"): o motor recebe `true` em cada um e nenhum valor chega aqui. O teto `chat-passo:<sessao>` é conferido antes de ler a sessão. Sessão fechada não é regravada: `registrarPasso` só escreve com `status = 'aberta'`, e aqui a função nem chega a chamar. `"sessao": "teste"` devolve `{ "estado": "aberta" }` fixo, porque sem token o servidor não sabe qual é o chat: a conversa de teste mostra o que o `andar()` dela decidir.

- [ ] **Step 1: Teste que falha** — em `apps/web/src/lib/chat/api-publica.test.ts`, trocar o bloco de imports do topo por este (entram `SessaoDoChat` e `passo`):

```ts
import assert from "node:assert/strict";
import { test } from "node:test";

import { AJUSTES_PADRAO, APARENCIA_PADRAO } from "@/lib/chat/schema";
import type { ChatFlow } from "@/lib/chat/tipos";
import type { TokenDoChat } from "@/lib/chat/token";
import type { ChatPublicado } from "@/lib/stores/chat-flows";
import type { SessaoDoChat } from "@/lib/stores/chat-sessions";

import { abrir, passo, type DepsDoChat } from "./api-publica";
```

e acrescentar ao fim do arquivo:

```ts

// --- POST /api/chat/passo -----------------------------------------------------------------------

const OUTRA_LOJA = "22222222-2222-4222-8222-222222222222";

function sessao(mudancas: Partial<SessaoDoChat> = {}): SessaoDoChat {
  return {
    id: SESSAO,
    tenantId: LOJA,
    flowId: CHAT_ID,
    versao: 3,
    estado: "aberta",
    eventId: EVENTO,
    origem: VISITA,
    contexto: "Kit Verão",
    ...mudancas,
  };
}

/** Dublês com a sessão já no banco. */
function comSessao(s: SessaoDoChat | null, troca: Partial<DepsDoChat> = {}) {
  const d = dubles({
    lerSessao: async (id) => {
      d.chamadas.push(["lerSessao", id]);
      return s;
    },
    ...troca,
  });
  return d;
}

test("passo: grava o caminho refeito, com a loja que veio da sessão", async () => {
  const d = comSessao(sessao());
  const r = await passo(pedido("passo", { sessao: SESSAO, escolhas: { perfil: "revenda", inventada: "x" }, campos: ["nome", "inventado"] }), d.deps);

  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual(await r.json(), { estado: "aberta" });
  assert.deepEqual(d.de("limitar"), [["limitar", `chat-passo:${SESSAO}`, 80, 1_800_000]]);
  assert.deepEqual(d.de("chatDaSessao"), [["chatDaSessao", LOJA, CHAT_ID]]);
  assert.deepEqual(d.de("registrarPasso"), [
    [
      "registrarPasso",
      LOJA,
      SESSAO,
      { estado: "aberta", escolhas: { perfil: "revenda" }, preenchidos: ["nome"], ultimoNo: "zap", fim: null, motivo: null },
    ],
  ]);
});

test("passo: chegar num fim desqualificado fecha a sessão com o fim e o motivo", async () => {
  const d = comSessao(sessao());
  const r = await lida(await passo(pedido("passo", { sessao: SESSAO, escolhas: { perfil: "proprio" }, campos: [] }), d.deps));

  assert.deepEqual(r, { status: 200, corpo: { estado: "desqualificado" } });
  assert.deepEqual(d.de("registrarPasso"), [
    [
      "registrarPasso",
      LOJA,
      SESSAO,
      { estado: "desqualificado", escolhas: { perfil: "proprio" }, preenchidos: [], ultimoNo: "fora", fim: "fora", motivo: "Uso próprio" },
    ],
  ]);
});

test("passo: valor de campo, evento desconhecido e sessão malformada são 400, antes de qualquer leitura", async () => {
  const ruins = [
    { sessao: SESSAO, escolhas: {}, campos: { nome: "Ana" } },
    { sessao: SESSAO, escolhas: {}, campos: ["nome"], nome: "Ana" },
    { sessao: SESSAO, escolhas: {}, campos: ["nome"], evento: "capi" },
    { sessao: "44444444", escolhas: {}, campos: [] },
    { sessao: "ABCDEF12-3456-4789-8ABC-DEF123456789", escolhas: {}, campos: [] },
    { sessao: SESSAO, escolhas: {}, campos: [], token: "t-publicado" },
  ];
  for (const corpo of ruins) {
    const d = comSessao(sessao());
    const r = await lida(await passo(pedido("passo", corpo), d.deps));
    assert.deepEqual(r, { status: 400, corpo: { error: "corpo" } }, JSON.stringify(corpo));
    assert.deepEqual(d.chamadas, []);
  }
});

test("passo: as guardas comuns valem aqui (503, 403, 413)", async () => {
  const corpo = { sessao: SESSAO, escolhas: { perfil: "revenda" }, campos: [] };

  const semBanco = comSessao(sessao(), { comBanco: () => false });
  assert.deepEqual(await lida(await passo(pedido("passo", corpo), semBanco.deps)), { status: 503, corpo: { error: "indisponivel" } });

  const deFora = comSessao(sessao());
  const r = await lida(await passo(pedido("passo", corpo, { origin: "https://loja-exemplo.com.br" }), deFora.deps));
  assert.deepEqual(r, { status: 403, corpo: { error: "origem" } });

  const grande = comSessao(sessao());
  const cheio = { ...corpo, campos: Array.from({ length: 60 }, () => "a".repeat(24)), escolhas: Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`p${i}`, "b".repeat(24)])) };
  assert.deepEqual(await lida(await passo(pedido("passo", cheio), grande.deps)), { status: 413, corpo: { error: "corpo" } });

  for (const d of [semBanco, deFora, grande]) assert.deepEqual(d.chamadas, []);
});

test("passo: sessão que não existe é 404", async () => {
  const d = comSessao(null);
  const r = await lida(await passo(pedido("passo", { sessao: SESSAO, escolhas: { perfil: "revenda" }, campos: [] }), d.deps));
  assert.deepEqual(r, { status: 404, corpo: { error: "sessao" } });
  assert.deepEqual(d.escritas(), []);
});

test("passo: o chat é procurado com a loja da sessão; chat pausado ou de outra loja é 404", async () => {
  const d = comSessao(sessao({ tenantId: OUTRA_LOJA }));
  const r = await lida(await passo(pedido("passo", { sessao: SESSAO, escolhas: { perfil: "revenda" }, campos: [] }), d.deps));

  assert.deepEqual(r, { status: 404, corpo: { error: "chat" } });
  assert.deepEqual(d.de("chatDaSessao"), [["chatDaSessao", OUTRA_LOJA, CHAT_ID]]);
  assert.deepEqual(d.escritas(), []);
});

test("passo: a sessão anda no roteiro da versão que ela guardou", async () => {
  const d = comSessao(sessao({ versao: 2 }));
  const r = await lida(await passo(pedido("passo", { sessao: SESSAO, escolhas: {}, campos: ["nome", "zap"] }), d.deps));

  assert.deepEqual(r, { status: 200, corpo: { estado: "aberta" } });
  assert.deepEqual(d.de("roteiroDaVersao"), [["roteiroDaVersao", LOJA, CHAT_ID, 2]]);
  const [, , , gravado] = d.de("registrarPasso")[0] as [string, string, string, Record<string, unknown>];
  assert.deepEqual(gravado.preenchidos, ["nome", "zap"]);
  assert.equal(gravado.ultimoNo, "ok");
  assert.equal(gravado.estado, "aberta", "fim qualificado sem valores ainda é aberta");
});

test("passo: roteiro que não fecha é 409 e nada é gravado", async () => {
  const quebrado = { ...CHAT, roteiro: { ...ROTEIRO, edges: ROTEIRO.edges.filter((e) => e.from !== "nome") } };
  const d = comSessao(sessao(), { chatDaSessao: async () => quebrado });
  const r = await lida(await passo(pedido("passo", { sessao: SESSAO, escolhas: { perfil: "revenda" }, campos: ["nome"] }), d.deps));
  assert.deepEqual(r, { status: 409, corpo: { error: "incompleto" } });
  assert.deepEqual(d.escritas(), []);
});

test("passo: clique e pixel só carimbam sessão qualificada", async () => {
  const qualificada = comSessao(sessao({ estado: "qualificado" }));
  const corpo = { sessao: SESSAO, escolhas: { perfil: "revenda" }, campos: ["nome", "zap"], evento: "whatsapp" };
  assert.deepEqual(await lida(await passo(pedido("passo", corpo), qualificada.deps)), { status: 200, corpo: { estado: "qualificado" } });
  assert.deepEqual(qualificada.escritas(), ["marcarEvento"]);
  assert.deepEqual(qualificada.de("marcarEvento"), [["marcarEvento", LOJA, SESSAO, "whatsapp"]]);

  // Aberta: o evento é ignorado (ninguém clicou no WhatsApp antes do fim), o passo é gravado.
  const aberta = comSessao(sessao());
  assert.deepEqual(await lida(await passo(pedido("passo", { ...corpo, evento: "pixel" }), aberta.deps)), { status: 200, corpo: { estado: "aberta" } });
  assert.deepEqual(aberta.escritas(), ["registrarPasso"]);

  // Desqualificada: nem evento, nem passo. Resposta nova não reabre a conversa.
  const fechada = comSessao(sessao({ estado: "desqualificado" }));
  assert.deepEqual(await lida(await passo(pedido("passo", corpo), fechada.deps)), { status: 200, corpo: { estado: "desqualificado" } });
  assert.deepEqual(fechada.escritas(), []);
  assert.deepEqual(fechada.de("chatDaSessao"), []);
});

test("passo: se a sessão fechou no meio do caminho, vale o estado gravado", async () => {
  const leituras: SessaoDoChat[] = [sessao(), sessao({ estado: "qualificado" })];
  const d = dubles({ lerSessao: async () => leituras.shift() ?? null, registrarPasso: async () => false });
  const r = await lida(await passo(pedido("passo", { sessao: SESSAO, escolhas: { perfil: "proprio" }, campos: [] }), d.deps));
  assert.deepEqual(r, { status: 200, corpo: { estado: "qualificado" } });
});

test("passo: teto da sessão estourado é 429, antes de ler a sessão", async () => {
  const d = comSessao(sessao(), { limitar: async () => true });
  const r = await lida(await passo(pedido("passo", { sessao: SESSAO, escolhas: { perfil: "revenda" }, campos: [] }), d.deps));
  assert.deepEqual(r, { status: 429, corpo: { error: "limite" } });
  assert.deepEqual(d.chamadas, []);
});

test("passo: sessão de teste responde 200 sem ler, gravar ou contar", async () => {
  const d = comSessao(sessao());
  const r = await lida(await passo(pedido("passo", { sessao: "teste", escolhas: { perfil: "atacado" }, campos: ["nome"], evento: "whatsapp" }), d.deps));
  assert.deepEqual(r, { status: 200, corpo: { estado: "aberta" } });
  assert.deepEqual(d.chamadas, []);
});

test("passo: erro do banco vira 500 e o log leva só a rota e o erro", async (t) => {
  const erros = t.mock.method(console, "error", () => {});
  const d = comSessao(sessao(), {
    registrarPasso: async () => {
      throw new Error("banco fora do ar");
    },
  });
  const r = await lida(await passo(pedido("passo", { sessao: SESSAO, escolhas: { perfil: "revenda" }, campos: [] }), d.deps));

  assert.deepEqual(r, { status: 500, corpo: { error: "erro" } });
  assert.deepEqual(
    erros.mock.calls.map((c) => c.arguments),
    [["[chat] passo: banco fora do ar"]],
  );
});
```

- [ ] **Step 2: Rodar e ver falhar** — `npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/chat/api-publica.test.ts"` → FAIL: os 13 testes novos falham com `TypeError: (0 , import_api_publica.passo) is not a function`; os 18 da Task 5 seguem passando.

- [ ] **Step 3: Implementar** — em `apps/web/src/lib/chat/api-publica.ts`, trocar as duas linhas de import das stores por:

```ts
import { chatDaSessao, chatParaTeste, chatPublicado, roteiroDaVersao, type ChatPublicado } from "@/lib/stores/chat-flows";
import { abrirSessao, concluirSessao, lerSessao, marcarEvento, registrarPasso, type SessaoDoChat } from "@/lib/stores/chat-sessions";
```

e acrescentar ao fim do arquivo:

```ts

// --- POST /api/chat/passo -----------------------------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const sessaoId = z.union([z.literal(SESSAO_DE_TESTE), z.string().regex(UUID)]);

const corpoDoPasso = z.strictObject({
  sessao: sessaoId,
  escolhas: escolhasSchema,
  /** Lista de IDS, como no `sessao`. Valor aqui é erro. */
  campos: idsDeCampo,
  evento: z.enum(["whatsapp", "pixel"]).optional(),
});

/** O chat e o roteiro da versão que a sessão guardou. Chat pausado, apagado ou loja desligada → `null`. */
async function chatERoteiro(s: SessaoDoChat, deps: DepsDoChat): Promise<{ chat: ChatPublicado; roteiro: ChatFlow } | null> {
  // A loja vem da SESSÃO (lida pelo id): é com ela que o chat é procurado e que tudo é gravado depois.
  const chat = await deps.chatDaSessao(s.tenantId, s.flowId);
  if (!chat) return null;
  const roteiro = s.versao === chat.versao ? chat.roteiro : await deps.roteiroDaVersao(s.tenantId, s.flowId, s.versao);
  return roteiro ? { chat, roteiro } : null;
}

/** As respostas seguintes e os avisos de clique e de pixel. Feita para `sendBeacon`: a resposta é curta. */
export async function passo(req: Request, deps: DepsDoChat = DEPS): Promise<Response> {
  const barrado = barrar(req, deps);
  if (barrado) return barrado;
  try {
    const lido = await lerCorpo(req, corpoDoPasso);
    if (!lido.ok) return lido.resposta;
    const c = lido.corpo;
    // Teste não tem linha: nada a ler, nada a gravar. A conversa de teste decide sozinha com `andar()`.
    if (c.sessao === SESSAO_DE_TESTE) return resposta({ estado: "aberta" });
    if (await deps.limitar(`chat-passo:${c.sessao}`, 80, 1_800_000)) return erro("limite", 429);

    const s = await deps.lerSessao(c.sessao);
    if (!s) return erro("sessao", 404);
    if (s.estado !== "aberta") {
      // Sessão fechada não muda mais. O que ainda chega depois do fim é o aviso de clique e de pixel.
      if (s.estado === "qualificado" && c.evento) await deps.marcarEvento(s.tenantId, s.id, c.evento);
      return resposta({ estado: s.estado });
    }

    const achado = await chatERoteiro(s, deps);
    if (!achado) return erro("chat", 404);
    const caminho = refazer(achado.roteiro, c.escolhas, marcados(c.campos));
    const agora = situacao(caminho);
    if (!agora) return erro("incompleto", 409);
    const gravou = await deps.registrarPasso(s.tenantId, s.id, {
      estado: agora.estado,
      escolhas: caminho.escolhas,
      preenchidos: caminho.preenchidos,
      ultimoNo: agora.ultimoNo,
      fim: agora.fim,
      motivo: agora.motivo,
    });
    if (gravou) return resposta({ estado: agora.estado });
    // Fechou entre a leitura e a gravação (outra aba, pedido repetido): vale o que está gravado.
    const fechada = await deps.lerSessao(s.id);
    return resposta({ estado: fechada?.estado ?? agora.estado });
  } catch (e) {
    return falha("passo", e);
  }
}
```

- [ ] **Step 4: Rodar e ver passar** — o comando do Step 2 → PASS, 31 testes (18 da Task 5 e 13 novos).
- [ ] **Step 5: Commit** — `git add apps/web/src/lib/chat/api-publica.ts apps/web/src/lib/chat/api-publica.test.ts`; `git commit -m "feat(chat): record later answers and click/pixel marks without field values"`.


### Task 7: `POST /api/chat/concluir` (`concluir`)

**Files:** Modify `apps/web/src/lib/chat/api-publica.ts`, `apps/web/src/lib/chat/api-publica.test.ts`.

**Interfaces:**
- Consumes: o que as Tasks 5 e 6 deixaram no arquivo (`DEPS`, `barrar`, `lerCorpo`, `refazer`, `semPrototipo`, `chatERoteiro`, `sessaoId`, `escolhasSchema`, `id`); `validarCampo`, `montarResumo`, `whatsappSendLinks` e os tipos `NoFim`, `Resumo` (PR 2); `ErroDeConclusao` (Task 3); `LeadDoChat` (Task 4); `redirectDoCadastro`, `sha256Hex`, `hashIp`, `firstForwardedIp` (já em `main`).
- Produces: `concluir(req: Request, deps?: DepsDoChat): Promise<Response>`.

Os valores do corpo só são conferidos depois que `andar()` chega num fim qualificado, e só os dos campos que estão na trilha. Valor `""` quer dizer "pulou": em campo `opcional` (nunca no `whatsapp`) o campo não passa por `validarCampo`, não é guardado, fica fora de `p_preenchidos` e não vira linha do resumo; em campo obrigatório é `409 incompleto`. E-mail preenchido vira `emailHash = sha256Hex(valor)`, com o `valor` que `validarCampo` devolve (trim e minúsculas); pulado ou ausente, `null`. O `em` do Lead sai do mesmo e-mail, na Task 4. `destinoDaResposta` é a única função que lê `ajustes.destino`. O link do destino `grupo` sai do mesmo `redirectDoCadastro` que o cadastro do site já usa (domínio próprio da loja se ativo, senão `/r/<slug>` no app, com `?cid=<capture_id>`).

Os testes calculam o resumo, o link do WhatsApp e o número normalizado com as funções puras do PR 2 (`esperado`), em vez de fixar texto: mudar a redação do resumo no PR 2 não quebra este arquivo.

- [ ] **Step 1: Teste que falha** — em `apps/web/src/lib/chat/api-publica.test.ts`, trocar o bloco de imports do topo por este:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";

import { validarCampo } from "@/lib/chat/campos";
import { andar } from "@/lib/chat/motor";
import { montarResumo } from "@/lib/chat/resumo";
import { AJUSTES_PADRAO, APARENCIA_PADRAO } from "@/lib/chat/schema";
import type { Ajustes, ChatFlow, Resumo } from "@/lib/chat/tipos";
import type { TokenDoChat } from "@/lib/chat/token";
import { whatsappSendLinks } from "@/lib/links/deep-link";
import { sha256Hex } from "@/lib/meta/dados-do-cliente";
import { hashIp } from "@/lib/pages/analytics";
import type { ChatPublicado } from "@/lib/stores/chat-flows";
import { ErroDeConclusao, type SessaoDoChat } from "@/lib/stores/chat-sessions";

import { abrir, concluir, passo, type DepsDoChat } from "./api-publica";
```

e acrescentar ao fim do arquivo:

```ts

// --- POST /api/chat/concluir --------------------------------------------------------------------

const LINK = "88888888-8888-4888-8888-888888888888";
const NOME = "Ana Souza";
const ZAP = "(11) 91111-1111";
/** O que o concluir recebe de quem respondeu "revenda" e deixou nome e WhatsApp. */
const FINAL = { sessao: SESSAO, escolhas: { perfil: "revenda" }, campos: { nome: NOME, zap: ZAP } };

/** Dublês com a sessão no banco e o chat com os ajustes trocados. */
function paraConcluir(ajustes: Partial<Ajustes> = {}, troca: Partial<DepsDoChat> = {}, s: SessaoDoChat | null = sessao(), roteiro: ChatFlow = ROTEIRO) {
  const chat: ChatPublicado = { ...CHAT, roteiro, ajustes: { ...CHAT.ajustes, ...ajustes } };
  const d = comSessao(s, {
    chatDaSessao: async (tenantId, flowId) => {
      d.chamadas.push(["chatDaSessao", tenantId, flowId]);
      return tenantId === LOJA && flowId === CHAT_ID ? chat : null;
    },
    chatParaTeste: async (publicId) => {
      d.chamadas.push(["chatParaTeste", publicId]);
      return publicId === PUBLICO ? { ...chat, versao: 0, roteiro: RASCUNHO } : null;
    },
    ...troca,
  });
  return d;
}

/**
 * O que o servidor tem de montar, calculado com as mesmas funções puras do PR 2: o teste não fixa o
 * texto do resumo nem o formato do número, só confere que a rota usa o caminho e os valores certos.
 */
function esperado(roteiro: ChatFlow, escolhas: Record<string, string>, brutos: Record<string, string>, contexto: string | null) {
  const validos: Record<string, string> = {};
  for (const [noId, bruto] of Object.entries(brutos)) {
    if (bruto === "") continue; // campo opcional pulado: sem valor, sem linha no resumo
    const no = roteiro.nodes.find((n) => n.id === noId);
    assert.ok(no?.type === "campo");
    const conferido = validarCampo(no.field, bruto);
    assert.ok(conferido.ok, `${noId} devia ser válido`);
    validos[noId] = conferido.valor;
  }
  const a = andar(roteiro, { escolhas, campos: brutos });
  assert.ok(a.tipo === "fim");
  const resumo: Resumo = montarResumo(roteiro, a.trilha, { escolhas, campos: validos }, a.no, contexto);
  return { validos, resumo };
}

test("concluir: caminho qualificado vira cadastro e devolve resumo e destino", async () => {
  const d = paraConcluir();
  const req = pedido("concluir", FINAL);
  const r = await concluir(req, d.deps);
  const { validos, resumo } = esperado(ROTEIRO, { perfil: "revenda" }, { nome: NOME, zap: ZAP }, "Kit Verão");
  const links = whatsappSendLinks("+5511900000000", resumo.texto);
  assert.ok(links);

  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual(await r.json(), {
    estado: "qualificado",
    evento: EVENTO,
    etiqueta: "lojista",
    codigo: "LOJ",
    resumo: resumo.linhas,
    destino: { tipo: "whatsapp", https: links.https, deep: links.deep },
  });
  assert.deepEqual(d.de("concluirSessao"), [
    [
      "concluirSessao",
      LOJA,
      SESSAO,
      {
        whatsapp: validos.zap,
        emailHash: null,
        campos: { nome: validos.nome },
        escolhas: { perfil: "revenda" },
        preenchidos: ["nome", "zap"],
        fim: "ok",
        etiqueta: "lojista",
        codigo: "LOJ",
        trackedLinkId: null,
      },
    ],
  ]);
  // O teto é por pessoa e por chat, com o IP em hash.
  assert.deepEqual(d.de("limitar"), [["limitar", `chat-concluir:${hashIp(req)}:${CHAT_ID}`, 5, 600_000]]);
  assert.ok(!String(d.de("limitar")[0][1]).includes("203.0.113.7"));
  assert.deepEqual(d.de("linkDoGrupo"), [], "destino whatsapp não procura link");
});

test("concluir: o Lead vai para o Meta depois da resposta, com o evento da sessão e os dados do pedido", async () => {
  const d = paraConcluir();
  const r = await concluir(pedido("concluir", FINAL), d.deps);
  const { validos } = esperado(ROTEIRO, { perfil: "revenda" }, { nome: NOME, zap: ZAP }, "Kit Verão");

  assert.equal(r.status, 200);
  assert.equal(d.tarefas.length, 1);
  assert.deepEqual(d.de("enviarLead"), [], "nada sai para o Meta antes da resposta");
  await d.tarefas[0]();
  assert.deepEqual(d.de("enviarLead"), [
    [
      "enviarLead",
      {
        tenantId: LOJA,
        sessaoId: SESSAO,
        campaignId: CAMPANHA,
        eventId: EVENTO,
        quando: AGORA,
        whatsapp: validos.zap,
        email: null,
        fbc: VISITA.fbc,
        fbp: VISITA.fbp,
        pagina: VISITA.pagina,
        ip: "203.0.113.7",
        userAgent: "Navegador de teste",
        etiqueta: "lojista",
      },
    ],
  ]);
});

test("concluir: repetido devolve a mesma resposta e não chama o Meta de novo", async () => {
  const respostasDaRpc = [
    { captureId: CADASTRO, novo: true },
    { captureId: CADASTRO, novo: false },
  ];
  const d = paraConcluir({}, {
    concluirSessao: async (...a) => {
      d.chamadas.push(["concluirSessao", ...a]);
      return respostasDaRpc.shift() ?? { captureId: CADASTRO, novo: false };
    },
  });
  const primeiro = await lida(await concluir(pedido("concluir", FINAL), d.deps));
  // Na segunda vez a sessão já está qualificada no banco.
  const repetido = paraConcluir({}, { concluirSessao: d.deps.concluirSessao, depois: d.deps.depois }, sessao({ estado: "qualificado" }));
  const segundo = await lida(await concluir(pedido("concluir", FINAL), repetido.deps));

  assert.equal(primeiro.status, 200);
  assert.deepEqual(segundo, primeiro);
  assert.equal(d.de("concluirSessao").length, 2, "a RPC é chamada de novo e devolve o mesmo cadastro");
  assert.equal(d.de("depois").length, 1, "um Lead só");
  assert.equal(d.tarefas.length, 1);
});

test("concluir: caminho refeito que desqualifica não vira cadastro, não chama o Meta e não devolve número", async () => {
  const d = paraConcluir();
  const r = await concluir(pedido("concluir", { ...FINAL, escolhas: { perfil: "proprio" } }), d.deps);
  const texto = await r.text();

  assert.equal(r.status, 200);
  assert.deepEqual(JSON.parse(texto), { estado: "desqualificado" });
  assert.ok(!texto.includes("5511900000000"));
  // A sessão fecha desqualificada, sem os valores que vieram no corpo.
  assert.deepEqual(d.escritas(), ["registrarPasso"]);
  assert.deepEqual(d.de("registrarPasso"), [
    [
      "registrarPasso",
      LOJA,
      SESSAO,
      { estado: "desqualificado", escolhas: { perfil: "proprio" }, preenchidos: [], ultimoNo: "fora", fim: "fora", motivo: "Uso próprio" },
    ],
  ]);
  assert.equal(d.tarefas.length, 0);
});

test("concluir: sessão que já fechou desqualificada não reabre, mesmo com respostas que qualificam", async () => {
  const d = paraConcluir({}, {}, sessao({ estado: "desqualificado" }));
  const r = await lida(await concluir(pedido("concluir", FINAL), d.deps));

  assert.deepEqual(r, { status: 200, corpo: { estado: "desqualificado" } });
  assert.deepEqual(d.escritas(), []);
  assert.deepEqual(d.de("chatDaSessao"), []);
});

test("concluir: opção que não existe ou caminho que não chega num fim é 409", async () => {
  const incompletos = [
    { ...FINAL, escolhas: { perfil: "nao_existe" } },
    { ...FINAL, escolhas: {} },
    { ...FINAL, campos: { nome: NOME } },
    { ...FINAL, campos: {} },
  ];
  for (const corpo of incompletos) {
    const d = paraConcluir();
    const r = await lida(await concluir(pedido("concluir", corpo), d.deps));
    assert.deepEqual(r, { status: 409, corpo: { error: "incompleto" } }, JSON.stringify(corpo.escolhas));
    assert.deepEqual(d.escritas(), []);
  }
});

test("concluir: fim qualificado sem campo de WhatsApp no caminho é 409", async () => {
  const semZap: ChatFlow = { ...ROTEIRO, edges: ROTEIRO.edges.map((e) => (e.from === "nome" ? { ...e, to: "ok" } : e)) };
  const d = paraConcluir({}, {}, sessao(), semZap);
  const r = await lida(await concluir(pedido("concluir", { ...FINAL, campos: { nome: NOME } }), d.deps));

  assert.deepEqual(r, { status: 409, corpo: { error: "incompleto" } });
  assert.deepEqual(d.escritas(), []);
});

test("concluir: WhatsApp inválido é 422 com o nó e o motivo, e nada é gravado", async () => {
  const invalido = validarCampo("whatsapp", "123");
  assert.ok(!invalido.ok);
  const d = paraConcluir();
  const r = await lida(await concluir(pedido("concluir", { ...FINAL, campos: { nome: NOME, zap: "123" } }), d.deps));

  assert.deepEqual(r, { status: 422, corpo: { error: "campo", no: "zap", motivo: invalido.motivo } });
  assert.deepEqual(d.escritas(), []);
});

/** Como nos modelos: depois do WhatsApp, um e-mail que dá para pular; e uma observação obrigatória. */
const COM_EMAIL: ChatFlow = {
  ...ROTEIRO,
  nodes: [
    ...ROTEIRO.nodes,
    { id: "email", type: "campo", field: "email", text: "Qual é o seu e-mail?", label: "E-mail", opcional: true },
    { id: "obs", type: "campo", field: "texto", text: "Quer contar mais alguma coisa?", label: "Observação" },
  ],
  edges: [
    ...ROTEIRO.edges.filter((e) => e.from !== "zap"),
    { from: "zap", out: "next", to: "email" },
    { from: "email", out: "next", to: "obs" },
    { from: "obs", out: "next", to: "ok" },
  ],
};

test("concluir: e-mail preenchido vai em hash para o banco e texto livre vai em `textos`", async () => {
  const brutos = { nome: NOME, zap: ZAP, email: " Ana@Exemplo.com.br ", obs: "Quero o catálogo de verão" };
  const { validos } = esperado(COM_EMAIL, { perfil: "revenda" }, brutos, "Kit Verão");
  const d = paraConcluir({}, {}, sessao(), COM_EMAIL);
  const r = await concluir(pedido("concluir", { ...FINAL, campos: brutos }), d.deps);

  assert.equal(r.status, 200);
  const [, , , gravado] = d.de("concluirSessao")[0] as [string, string, string, Record<string, unknown>];
  // `validarCampo` devolve o e-mail com trim e em minúsculas: é o `em` do Meta e do contato do Bling.
  assert.equal(gravado.emailHash, sha256Hex(validos.email));
  assert.match(String(gravado.emailHash), /^[0-9a-f]{64}$/);
  assert.deepEqual(gravado.campos, { nome: validos.nome, textos: { obs: validos.obs }, email: true });
  assert.deepEqual(gravado.preenchidos, ["nome", "zap", "email", "obs"]);
  assert.ok(!JSON.stringify(gravado).toLowerCase().includes("exemplo.com.br"), "o e-mail não vai em claro para o banco");
  // O Meta recebe o e-mail em memória (o hash dele é feito na Task 4).
  await d.tarefas[0]();
  const [, lead] = d.de("enviarLead")[0] as [string, { email: string | null }];
  assert.equal(lead.email, validos.email);
});

test("concluir: e-mail pulado ainda qualifica, sem hash, fora dos preenchidos e fora do resumo", async () => {
  const brutos = { nome: NOME, zap: ZAP, email: "", obs: "Quero o catálogo de verão" };
  const { validos, resumo } = esperado(COM_EMAIL, { perfil: "revenda" }, brutos, "Kit Verão");
  const d = paraConcluir({}, {}, sessao(), COM_EMAIL);
  const r = await lida(await concluir(pedido("concluir", { ...FINAL, campos: brutos }), d.deps));

  assert.equal(r.status, 200);
  assert.equal(r.corpo.estado, "qualificado");
  assert.deepEqual(r.corpo.resumo, resumo.linhas);
  const [, , , gravado] = d.de("concluirSessao")[0] as [string, string, string, Record<string, unknown>];
  assert.equal(gravado.emailHash, null);
  assert.deepEqual(gravado.preenchidos, ["nome", "zap", "obs"]);
  assert.deepEqual(gravado.campos, { nome: validos.nome, textos: { obs: validos.obs } });
  await d.tarefas[0]();
  const [, lead] = d.de("enviarLead")[0] as [string, { email: string | null }];
  assert.equal(lead.email, null);
});

test("concluir: vazio em campo obrigatório é 409; o WhatsApp nunca dá para pular", async () => {
  const cheios = { nome: NOME, zap: ZAP, email: "", obs: "Quero o catálogo de verão" };
  // Roteiro forjado com o WhatsApp marcado como opcional: a regra do servidor não depende do schema.
  const zapOpcional: ChatFlow = {
    ...COM_EMAIL,
    nodes: COM_EMAIL.nodes.map((n) => (n.id === "zap" ? { ...n, opcional: true } : n)),
  };
  const casos: [ChatFlow, Record<string, string>][] = [
    [COM_EMAIL, { ...cheios, nome: "" }],
    [COM_EMAIL, { ...cheios, obs: "" }],
    [COM_EMAIL, { ...cheios, zap: "" }],
    [zapOpcional, { ...cheios, zap: "" }],
  ];
  for (const [roteiro, campos] of casos) {
    const d = paraConcluir({}, {}, sessao(), roteiro);
    const r = await lida(await concluir(pedido("concluir", { ...FINAL, campos }), d.deps));
    assert.deepEqual(r, { status: 409, corpo: { error: "incompleto" } }, JSON.stringify(campos));
    assert.deepEqual(d.escritas(), []);
  }
});

test("concluir: destino grupo usa o link da loja do chat e leva o cadastro no cid", async () => {
  const grupo: Partial<Ajustes> = { destino: { tipo: "grupo", trackedLinkId: LINK } };
  const comLink = (dominioAtivo: string | null) =>
    paraConcluir(grupo, {
      linkDoGrupo: async (tenantId, linkId) => {
        d.chamadas.push(["linkDoGrupo", tenantId, linkId]);
        return tenantId === LOJA && linkId === LINK ? { id: LINK, slug: "grupo-vip", dominioAtivo } : null;
      },
    });

  let d = comLink("links.loja-exemplo.com.br");
  const r = await lida(await concluir(pedido("concluir", FINAL), d.deps));
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo.destino, { tipo: "grupo", https: `https://links.loja-exemplo.com.br/grupo-vip?cid=${CADASTRO}`, deep: null });
  assert.deepEqual(d.de("linkDoGrupo"), [["linkDoGrupo", LOJA, LINK]]);
  const [, , , gravado] = d.de("concluirSessao")[0] as [string, string, string, Record<string, unknown>];
  assert.equal(gravado.trackedLinkId, LINK);

  // Sem domínio próprio ativo, o link é o /r/ do Girumo.
  d = comLink(null);
  const semDominio = await lida(await concluir(pedido("concluir", FINAL), d.deps));
  const url = new URL((semDominio.corpo.destino as { https: string }).https);
  assert.equal(url.pathname, "/r/grupo-vip");
  assert.equal(url.searchParams.get("cid"), CADASTRO);
});

test("concluir: link de grupo que não é da loja do chat cai em mensagem, e o cadastro fica sem link", async (t) => {
  const avisos = t.mock.method(console, "warn", () => {});
  // O dublê padrão de `linkDoGrupo` devolve null: é o que a store devolve para link de outra loja.
  const d = paraConcluir({ destino: { tipo: "grupo", trackedLinkId: LINK } });
  const r = await lida(await concluir(pedido("concluir", FINAL), d.deps));

  assert.equal(r.status, 200);
  assert.equal(r.corpo.estado, "qualificado");
  assert.deepEqual(r.corpo.destino, { tipo: "mensagem" });
  const [, , , gravado] = d.de("concluirSessao")[0] as [string, string, string, Record<string, unknown>];
  assert.equal(gravado.trackedLinkId, null);
  assert.equal(avisos.mock.callCount(), 1);

  // Destino grupo ainda sem link escolhido (o rascunho aceita vazio): nem consulta o banco.
  const vazio = paraConcluir({ destino: { tipo: "grupo", trackedLinkId: "" } });
  const semLink = await lida(await concluir(pedido("concluir", FINAL), vazio.deps));
  assert.deepEqual(semLink.corpo.destino, { tipo: "mensagem" });
  assert.deepEqual(vazio.de("linkDoGrupo"), []);
});

test("concluir: deep link desligado devolve deep null; destino mensagem não devolve link", async (t) => {
  t.mock.method(console, "warn", () => {});
  const semDeep = paraConcluir({ deepLink: false });
  const r = await lida(await concluir(pedido("concluir", FINAL), semDeep.deps));
  const destino = r.corpo.destino as { tipo: string; https: string; deep: string | null };
  assert.equal(destino.tipo, "whatsapp");
  assert.equal(destino.deep, null);
  assert.match(destino.https, /^https:\/\//);

  const mensagem = paraConcluir({ destino: { tipo: "mensagem" } });
  assert.deepEqual((await lida(await concluir(pedido("concluir", FINAL), mensagem.deps))).corpo.destino, { tipo: "mensagem" });

  // Número que não dá para montar: a pessoa já é cadastro e vê a mensagem do fim.
  const semNumero = paraConcluir({ destino: { tipo: "whatsapp", numero: "" } });
  const caiu = await lida(await concluir(pedido("concluir", FINAL), semNumero.deps));
  assert.equal(caiu.status, 200);
  assert.deepEqual(caiu.corpo.destino, { tipo: "mensagem" });
  assert.deepEqual(semNumero.de("concluirSessao").length, 1);
});

test("concluir: pixel do servidor desligado não agenda o Meta", async () => {
  const d = paraConcluir({ pixel: { navegador: true, servidor: false } });
  const r = await concluir(pedido("concluir", FINAL), d.deps);
  assert.equal(r.status, 200);
  assert.deepEqual(d.de("depois"), []);
});

test("concluir: erro do Meta ou do agendamento nunca quebra a resposta, e o log não leva o número", async (t) => {
  const avisos = t.mock.method(console, "warn", () => {});
  const semAgenda = paraConcluir({}, {
    depois: () => {
      throw new Error("fora do escopo do pedido");
    },
  });
  assert.equal((await concluir(pedido("concluir", FINAL), semAgenda.deps)).status, 200);

  const metaFora = paraConcluir({}, {
    enviarLead: async () => {
      throw new Error("graph fora do ar");
    },
  });
  assert.equal((await concluir(pedido("concluir", FINAL), metaFora.deps)).status, 200);
  await assert.doesNotReject(metaFora.tarefas[0]());

  const linhas = avisos.mock.calls.map((c) => String(c.arguments[0]));
  assert.deepEqual(linhas, [
    `[chat/capi] ${LOJA}: Lead não agendado: fora do escopo do pedido`,
    `[chat/capi] ${LOJA}: graph fora do ar`,
  ]);
});

test("concluir: a RPC recusando vira 200 desqualificado, 404 ou 422 no campo do WhatsApp, sem Meta", async () => {
  const fechou = paraConcluir({}, {
    concluirSessao: async () => {
      throw new ErroDeConclusao("sessao_desqualificada");
    },
  });
  assert.deepEqual(await lida(await concluir(pedido("concluir", FINAL), fechou.deps)), { status: 200, corpo: { estado: "desqualificado" } });
  assert.deepEqual(fechou.de("depois"), []);

  const sumiu = paraConcluir({}, {
    concluirSessao: async () => {
      throw new ErroDeConclusao("sessao_nao_encontrada");
    },
  });
  assert.deepEqual(await lida(await concluir(pedido("concluir", FINAL), sumiu.deps)), { status: 404, corpo: { error: "sessao" } });
  assert.deepEqual(sumiu.de("depois"), []);

  // O banco não tirou chave de telefone de um número que a validação aceitou: é erro do campo, não 500.
  const semChave = paraConcluir({}, {
    concluirSessao: async () => {
      throw new ErroDeConclusao("whatsapp_invalido");
    },
  });
  assert.deepEqual(await lida(await concluir(pedido("concluir", FINAL), semChave.deps)), {
    status: 422,
    corpo: { error: "campo", no: "zap", motivo: "formato" },
  });
  assert.deepEqual(semChave.de("depois"), []);
});

test("concluir: cadastro apagado depois da conclusão responde como repetido, sem Meta e sem cid", async () => {
  const apagado = { concluirSessao: async () => ({ captureId: null, novo: false }) };
  const d = paraConcluir({}, apagado, sessao({ estado: "qualificado" }));
  const r = await lida(await concluir(pedido("concluir", FINAL), d.deps));
  assert.equal(r.status, 200);
  assert.equal(r.corpo.estado, "qualificado");
  assert.equal(r.corpo.evento, EVENTO);
  assert.equal((r.corpo.destino as { tipo: string }).tipo, "whatsapp");
  assert.deepEqual(d.de("depois"), []);

  const grupo = paraConcluir({ destino: { tipo: "grupo", trackedLinkId: LINK } }, {
    ...apagado,
    linkDoGrupo: async () => ({ id: LINK, slug: "grupo-vip", dominioAtivo: "links.loja-exemplo.com.br" }),
  }, sessao({ estado: "qualificado" }));
  const comGrupo = await lida(await concluir(pedido("concluir", FINAL), grupo.deps));
  assert.deepEqual(comGrupo.corpo.destino, { tipo: "grupo", https: "https://links.loja-exemplo.com.br/grupo-vip", deep: null });
  assert.deepEqual(grupo.de("depois"), []);
});

test("concluir: sessão que não existe é 404; chat pausado ou de outra loja é 404", async () => {
  const semSessao = paraConcluir({}, {}, null);
  assert.deepEqual(await lida(await concluir(pedido("concluir", FINAL), semSessao.deps)), { status: 404, corpo: { error: "sessao" } });
  assert.deepEqual(semSessao.de("limitar"), []);

  const outraLoja = paraConcluir({}, {}, sessao({ tenantId: OUTRA_LOJA }));
  assert.deepEqual(await lida(await concluir(pedido("concluir", FINAL), outraLoja.deps)), { status: 404, corpo: { error: "chat" } });
  assert.deepEqual(outraLoja.de("chatDaSessao"), [["chatDaSessao", OUTRA_LOJA, CHAT_ID]]);
  for (const d of [semSessao, outraLoja]) assert.deepEqual(d.escritas(), []);
});

test("concluir: teto por pessoa e por chat estourado é 429; sem IP a chave é sem-ip", async () => {
  const chaves: string[] = [];
  const d = paraConcluir({}, {
    limitar: async (chave) => {
      chaves.push(chave);
      return true;
    },
  });
  const r = await lida(await concluir(pedido("concluir", FINAL, { "x-forwarded-for": null }), d.deps));

  assert.deepEqual(r, { status: 429, corpo: { error: "limite" } });
  assert.deepEqual(chaves, [`chat-concluir:sem-ip:${CHAT_ID}`]);
  assert.deepEqual(d.escritas(), []);
});

test("concluir: chave a mais, token fora do teste e valor grande demais são 400, antes de qualquer leitura", async () => {
  const ruins = [
    { ...FINAL, telefone: "+5511911111111" },
    { ...FINAL, token: "t-publicado" },
    { ...FINAL, campos: ["nome", "zap"] },
    { ...FINAL, campos: { nome: "a".repeat(501), zap: ZAP } },
    { ...FINAL, campos: { nome: 7, zap: ZAP } },
    { ...FINAL, sessao: "nao-e-uuid" },
  ];
  for (const corpo of ruins) {
    const d = paraConcluir();
    const r = await lida(await concluir(pedido("concluir", corpo), d.deps));
    assert.deepEqual(r, { status: 400, corpo: { error: "corpo" } }, JSON.stringify(corpo).slice(0, 80));
    assert.deepEqual(d.chamadas, []);
  }
});

test("concluir: pedido de outra origem é 403 e o corpo com os dados nem é lido", async () => {
  const d = paraConcluir();
  const r = await lida(await concluir(pedido("concluir", FINAL, { origin: "https://loja-exemplo.com.br", "sec-fetch-site": "cross-site" }), d.deps));
  assert.deepEqual(r, { status: 403, corpo: { error: "origem" } });
  assert.deepEqual(d.chamadas, []);
});

test("concluir de teste: anda no rascunho, devolve destino e resumo, não grava e não chama o Meta", async () => {
  const d = paraConcluir();
  const corpo = { sessao: "teste", token: "t-teste", escolhas: { perfil: "atacado" }, campos: { nome: NOME, zap: ZAP } };
  const r = await lida(await concluir(pedido("concluir", corpo), d.deps));
  const { resumo } = esperado(RASCUNHO, { perfil: "atacado" }, { nome: NOME, zap: ZAP }, null);
  const links = whatsappSendLinks("+5511900000000", resumo.texto);
  assert.ok(links);

  assert.deepEqual(r, {
    status: 200,
    corpo: {
      estado: "qualificado",
      evento: "teste",
      etiqueta: "lojista",
      codigo: "LOJ",
      resumo: resumo.linhas,
      destino: { tipo: "whatsapp", https: links.https, deep: links.deep },
    },
  });
  // Nem sessão lida, nem teto gasto, nem RPC, nem Meta: só o rascunho foi buscado.
  assert.deepEqual(d.chamadas, [["chatParaTeste", PUBLICO]]);
  assert.equal(d.tarefas.length, 0);
});

test("concluir de teste: exige token de teste; desqualificado e campo inválido respondem como o de verdade", async () => {
  const base = { sessao: "teste", escolhas: { perfil: "atacado" }, campos: { nome: NOME, zap: ZAP } };
  for (const corpo of [base, { ...base, token: "t-publicado" }, { ...base, token: "lixo" }]) {
    const d = paraConcluir();
    assert.deepEqual(await lida(await concluir(pedido("concluir", corpo), d.deps)), { status: 401, corpo: { error: "token" } });
    assert.deepEqual(d.chamadas, []);
  }

  const fora = paraConcluir();
  const desqualificado = await lida(await concluir(pedido("concluir", { ...base, token: "t-teste", escolhas: { perfil: "proprio" } }), fora.deps));
  assert.deepEqual(desqualificado, { status: 200, corpo: { estado: "desqualificado" } });

  const ruim = paraConcluir();
  const invalido = await lida(await concluir(pedido("concluir", { ...base, token: "t-teste", campos: { nome: NOME, zap: "123" } }), ruim.deps));
  assert.equal(invalido.status, 422);
  assert.equal(invalido.corpo.no, "zap");
  for (const d of [fora, ruim]) assert.deepEqual(d.escritas(), []);
});

test("concluir de teste: destino grupo vem sem cid, porque não há cadastro", async () => {
  const d = paraConcluir({ destino: { tipo: "grupo", trackedLinkId: LINK } }, {
    linkDoGrupo: async () => ({ id: LINK, slug: "grupo-vip", dominioAtivo: "links.loja-exemplo.com.br" }),
  });
  const corpo = { sessao: "teste", token: "t-teste", escolhas: { perfil: "revenda" }, campos: { nome: NOME, zap: ZAP } };
  const r = await lida(await concluir(pedido("concluir", corpo), d.deps));

  assert.deepEqual(r.corpo.destino, { tipo: "grupo", https: "https://links.loja-exemplo.com.br/grupo-vip", deep: null });
  assert.deepEqual(d.escritas(), []);
});

test("concluir: erro do banco vira 500 e o log leva só a rota e o erro", async (t) => {
  const erros = t.mock.method(console, "error", () => {});
  const d = paraConcluir({}, {
    concluirSessao: async () => {
      throw new Error("banco fora do ar");
    },
  });
  const r = await lida(await concluir(pedido("concluir", FINAL), d.deps));

  assert.deepEqual(r, { status: 500, corpo: { error: "erro" } });
  assert.deepEqual(
    erros.mock.calls.map((c) => c.arguments),
    [["[chat] concluir: banco fora do ar"]],
  );
  assert.deepEqual(d.de("depois"), []);
});
```

- [ ] **Step 2: Rodar e ver falhar** — `npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/chat/api-publica.test.ts"` → FAIL: os 26 testes novos falham com `TypeError: (0 , import_api_publica.concluir) is not a function`; os 31 das Tasks 5 e 6 seguem passando.

- [ ] **Step 3: Implementar** — em `apps/web/src/lib/chat/api-publica.ts`, trocar o bloco de imports do topo por este:

```ts
import "server-only";

import { randomUUID } from "node:crypto";

import { after } from "next/server";
import { z } from "zod";

import { firstForwardedIp } from "@/lib/campaigns/meta-capi";
import { validarCampo } from "@/lib/chat/campos";
import { origemAutorizada } from "@/lib/chat/dominios";
import { enviarLeadDoChat, type LeadDoChat } from "@/lib/chat/lead-meta";
import { andar } from "@/lib/chat/motor";
import { montarResumo } from "@/lib/chat/resumo";
import { ID_PUBLICO_RE } from "@/lib/chat/schema";
import type { Andamento, ChatFlow, NoFim, OrigemDaVisita, Resumo } from "@/lib/chat/tipos";
import { lerToken } from "@/lib/chat/token";
import { redirectDoCadastro } from "@/lib/integracoes/redirect-do-cadastro";
import { whatsappSendLinks } from "@/lib/links/deep-link";
import { sha256Hex } from "@/lib/meta/dados-do-cliente";
import { hashIp } from "@/lib/pages/analytics";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { chatDaSessao, chatParaTeste, chatPublicado, roteiroDaVersao, type ChatPublicado } from "@/lib/stores/chat-flows";
import {
  abrirSessao,
  concluirSessao,
  ErroDeConclusao,
  lerSessao,
  marcarEvento,
  registrarPasso,
  type SessaoDoChat,
} from "@/lib/stores/chat-sessions";
import { getCustomDomain } from "@/lib/stores/custom-domains";
import { getTrackedLinkById } from "@/lib/stores/tracked-links";
import { USE_SUPABASE } from "@/lib/stores/use-supabase";
```

e acrescentar ao fim do arquivo:

```ts

// --- POST /api/chat/concluir --------------------------------------------------------------------

const corpoDoConcluir = z.strictObject({
  sessao: sessaoId,
  escolhas: escolhasSchema,
  /** O único lugar onde valor de campo é aceito. `""` quer dizer "pulou" e só vale em campo opcional. */
  campos: z.record(id, z.string().max(500)).refine((c) => Object.keys(c).length <= MAX_RESPOSTAS),
  /** Só no pedido de teste, que não tem sessão para dizer qual é o chat. */
  token: z.string().min(1).max(512).optional(),
});

type Qualificado = {
  tipo: "qualificado";
  caminho: Caminho;
  fim: NoFim;
  /** E.164, como `validarCampo` devolve. */
  whatsapp: string;
  /** O nó do campo de WhatsApp: é ele que vai no 422 se o banco recusar o número. */
  noDoWhatsapp: string;
  /** Só em memória (resumo e Meta). O banco recebe o hash. */
  email: string | null;
  /** Ids dos campos com valor. Campo opcional pulado fica fora: é o `p_preenchidos` da RPC. */
  preenchidos: string[];
  /** O que vai para `site_captures.fields`: nome e textos livres. Do e-mail, só a marca de que veio. */
  campos: { nome?: string; textos?: Record<string, string>; email?: true };
  resumo: Resumo;
};

type Fechamento =
  | { tipo: "recusado"; resposta: Response }
  | { tipo: "desqualificado"; caminho: Caminho; fim: NoFim }
  | Qualificado;

/**
 * Refaz o caminho com os valores e decide. Os valores só são conferidos, e só saem daqui, quando o
 * caminho refeito chega num fim qualificado: quem desqualifica não deixa nome nem número em lugar nenhum.
 */
function fechar(roteiro: ChatFlow, escolhas: Record<string, string>, valores: Record<string, string>, contexto: string | null): Fechamento {
  const dados = semPrototipo(valores);
  const caminho = refazer(roteiro, escolhas, dados);
  const a = caminho.andamento;
  // Opção que não existe, campo obrigatório sem valor, roteiro quebrado: o caminho não chega num fim.
  if (a.tipo !== "fim") return { tipo: "recusado", resposta: erro("incompleto", 409) };
  if (a.no.result === "desqualificado") return { tipo: "desqualificado", caminho, fim: a.no };

  const nos = new Map(roteiro.nodes.map((n) => [n.id, n]));
  const validos: Record<string, string> = {};
  const preenchidos: string[] = [];
  const textos: Record<string, string> = {};
  let whatsapp: string | null = null;
  let noDoWhatsapp = "";
  let email: string | null = null;
  let nome: string | null = null;
  for (const noId of a.trilha) {
    const no = nos.get(noId);
    if (no?.type !== "campo") continue;
    const bruto = dados[noId] ?? "";
    if (bruto === "") {
      // Vazio é "pulou", e só vale em campo opcional (nunca no WhatsApp): nada é guardado.
      if (no.opcional === true && no.field !== "whatsapp") continue;
      return { tipo: "recusado", resposta: erro("incompleto", 409) };
    }
    const conferido = validarCampo(no.field, bruto);
    if (!conferido.ok) return { tipo: "recusado", resposta: erro("campo", 422, { no: noId, motivo: conferido.motivo }) };
    validos[noId] = conferido.valor;
    preenchidos.push(noId);
    if (no.field === "whatsapp") {
      whatsapp = conferido.valor;
      noDoWhatsapp = noId;
    } else if (no.field === "email") email = conferido.valor;
    else if (no.field === "nome") nome = conferido.valor;
    else textos[noId] = conferido.valor;
  }
  // Fim qualificado sem campo de WhatsApp no caminho: a publicação barra, mas quem decide é o servidor.
  if (!whatsapp) return { tipo: "recusado", resposta: erro("incompleto", 409) };

  return {
    tipo: "qualificado",
    caminho,
    fim: a.no,
    whatsapp,
    noDoWhatsapp,
    email,
    preenchidos,
    campos: {
      ...(nome ? { nome } : {}),
      ...(Object.keys(textos).length > 0 ? { textos } : {}),
      ...(email ? { email: true as const } : {}),
    },
    resumo: montarResumo(roteiro, a.trilha, { escolhas: caminho.escolhas, campos: validos }, a.no, contexto),
  };
}

type DestinoDaResposta =
  | { tipo: "whatsapp"; https: string; deep: string | null }
  | { tipo: "grupo"; https: string; deep: null }
  | { tipo: "mensagem" };

type LinkDoGrupo = Awaited<ReturnType<DepsDoChat["linkDoGrupo"]>>;

/**
 * O link do destino `grupo`, procurado com a loja DO CHAT. Destino que não é grupo → `null`. O rascunho
 * aceita `trackedLinkId` vazio (o lojista escolhe o tipo e preenche depois): sem uuid, nem consulta.
 */
async function linkDoDestino(chat: ChatPublicado, deps: DepsDoChat): Promise<LinkDoGrupo> {
  const d = chat.ajustes.destino;
  return d.tipo === "grupo" && UUID.test(d.trackedLinkId) ? deps.linkDoGrupo(chat.tenantId, d.trackedLinkId) : null;
}

/**
 * Para onde a pessoa vai. É a única função deste arquivo que lê o número da vendedora e o link do
 * grupo, e só é chamada com o caminho qualificado. Destino que não dá para montar cai em `mensagem`:
 * a pessoa já é cadastro e vê a mensagem do fim.
 */
function destinoDaResposta(chat: ChatPublicado, resumo: Resumo, link: LinkDoGrupo, captureId: string | null): DestinoDaResposta {
  const d = chat.ajustes.destino;
  if (d.tipo === "whatsapp") {
    const links = whatsappSendLinks(d.numero, resumo.texto);
    if (links) return { tipo: "whatsapp", https: links.https, deep: chat.ajustes.deepLink ? links.deep : null };
    console.warn(`[chat] ${chat.tenantId}: chat ${chat.id} com número de destino inválido`);
    return { tipo: "mensagem" };
  }
  if (d.tipo === "grupo") {
    if (link) {
      // O mesmo link que o cadastro do site devolve: domínio da loja se ativo, `cid` para o /r/ amarrar o clique.
      const url = new URL(redirectDoCadastro({ dominioAtivo: link.dominioAtivo, slug: link.slug, captureId: captureId ?? SESSAO_DE_TESTE }));
      // Sem cadastro para amarrar ao clique: teste, ou cadastro apagado depois da conclusão.
      if (!captureId) url.searchParams.delete("cid");
      return { tipo: "grupo", https: url.toString(), deep: null };
    }
    console.warn(`[chat] ${chat.tenantId}: chat ${chat.id} com link de grupo que não é desta loja`);
    return { tipo: "mensagem" };
  }
  return { tipo: "mensagem" };
}

function respostaQualificada(q: Qualificado, evento: string, destino: DestinoDaResposta): Response {
  return resposta({
    estado: "qualificado",
    evento,
    etiqueta: q.fim.tag ?? null,
    codigo: q.fim.code ?? null,
    resumo: q.resumo.linhas,
    destino,
  });
}

/** O Lead do servidor, depois da resposta. Falha aqui, do Meta ou do agendamento, nunca chega na visita. */
function agendarLead(lead: LeadDoChat, deps: DepsDoChat): void {
  try {
    deps.depois(async () => {
      try {
        await deps.enviarLead(lead);
      } catch (e) {
        console.warn(`[chat/capi] ${lead.tenantId}: ${e instanceof Error ? e.message : String(e)}`);
      }
    });
  } catch (e) {
    console.warn(`[chat/capi] ${lead.tenantId}: Lead não agendado: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** `concluir` de teste: anda no RASCUNHO, devolve destino e resumo, não grava e não chama o Meta. */
async function concluirTeste(c: z.infer<typeof corpoDoConcluir>, deps: DepsDoChat): Promise<Response> {
  const token = c.token ? deps.lerToken(c.token, deps.agora()) : null;
  if (!token?.teste) return erro("token", 401);
  const chat = await deps.chatParaTeste(token.chat);
  if (!chat) return erro("chat", 404);
  const f = fechar(chat.roteiro, c.escolhas, c.campos, null);
  if (f.tipo === "recusado") return f.resposta;
  if (f.tipo === "desqualificado") return resposta({ estado: "desqualificado" });
  return respostaQualificada(f, SESSAO_DE_TESTE, destinoDaResposta(chat, f.resumo, await linkDoDestino(chat, deps), null));
}

/**
 * O único pedido com dado pessoal. Refaz o caminho com os valores; só o fim qualificado vira cadastro
 * (RPC `chat_concluir`), devolve o destino e agenda o Lead. Repetir devolve a mesma resposta: a RPC
 * devolve o mesmo cadastro com `novo = false` (ou nulo, se ele foi apagado) e o Meta não é chamado de novo.
 */
export async function concluir(req: Request, deps: DepsDoChat = DEPS): Promise<Response> {
  const barrado = barrar(req, deps);
  if (barrado) return barrado;
  try {
    const lido = await lerCorpo(req, corpoDoConcluir);
    if (!lido.ok) return lido.resposta;
    const c = lido.corpo;
    if (c.sessao === SESSAO_DE_TESTE) return await concluirTeste(c, deps);
    if (c.token !== undefined) return erro("corpo", 400);

    const s = await deps.lerSessao(c.sessao);
    if (!s) return erro("sessao", 404);
    // O IP entra na chave em hash; o teto é por pessoa e por chat.
    if (await deps.limitar(`chat-concluir:${hashIp(req) ?? "sem-ip"}:${s.flowId}`, 5, 600_000)) return erro("limite", 429);
    // Fechou desqualificada: não reabre, e o corpo (com nome e número) é descartado.
    if (s.estado === "desqualificado") return resposta({ estado: "desqualificado" });

    const achado = await chatERoteiro(s, deps);
    if (!achado) return erro("chat", 404);
    const { chat, roteiro } = achado;
    const f = fechar(roteiro, c.escolhas, c.campos, s.contexto);
    if (f.tipo === "recusado") return f.resposta;
    if (f.tipo === "desqualificado") {
      // O caminho refeito desqualifica: fecha a sessão sem os valores. Nada de cadastro, Meta ou número.
      if (s.estado === "aberta") {
        await deps.registrarPasso(s.tenantId, s.id, {
          estado: "desqualificado",
          escolhas: f.caminho.escolhas,
          preenchidos: f.caminho.preenchidos,
          ultimoNo: f.fim.id,
          fim: f.fim.id,
          motivo: f.fim.name,
        });
      }
      return resposta({ estado: "desqualificado" });
    }

    const link = await linkDoDestino(chat, deps);
    let gravado: { captureId: string | null; novo: boolean };
    try {
      gravado = await deps.concluirSessao(s.tenantId, s.id, {
        whatsapp: f.whatsapp,
        emailHash: f.email ? sha256Hex(f.email) : null,
        campos: f.campos,
        escolhas: f.caminho.escolhas,
        preenchidos: f.preenchidos,
        fim: f.fim.id,
        etiqueta: f.fim.tag ?? null,
        codigo: f.fim.code ?? null,
        trackedLinkId: link?.id ?? null,
      });
    } catch (e) {
      if (!(e instanceof ErroDeConclusao)) throw e;
      // A sessão fechou desqualificada (ou sumiu) entre a leitura e a gravação.
      if (e.motivo === "sessao_desqualificada") return resposta({ estado: "desqualificado" });
      if (e.motivo === "sessao_nao_encontrada") return erro("sessao", 404);
      // `whatsapp_invalido`: o banco não tirou chave de telefone de um número que `validarCampo` aceitou.
      return erro("campo", 422, { no: f.noDoWhatsapp, motivo: "formato" });
    }

    // Lead no Meta: só no primeiro concluir (quem diz é a RPC) e só depois da resposta. IP e user-agent
    // são os deste pedido, usados na hora e nunca gravados.
    if (gravado.novo && chat.ajustes.pixel.servidor) {
      agendarLead(
        {
          tenantId: s.tenantId,
          sessaoId: s.id,
          campaignId: chat.campaignId,
          eventId: s.eventId,
          quando: deps.agora(),
          whatsapp: f.whatsapp,
          email: f.email,
          fbc: s.origem.fbc,
          fbp: s.origem.fbp,
          pagina: s.origem.pagina,
          ip: firstForwardedIp(req.headers.get("x-forwarded-for")),
          userAgent: req.headers.get("user-agent") ?? "",
          etiqueta: f.fim.tag ?? null,
        },
        deps,
      );
    }
    return respostaQualificada(f, s.eventId, destinoDaResposta(chat, f.resumo, link, gravado.captureId));
  } catch (e) {
    return falha("concluir", e);
  }
}
```

- [ ] **Step 4: Rodar e ver passar** — o comando do Step 2 → PASS, 57 testes. Se um `deepEqual` de `whatsapp`, `resumo` ou `destino` falhar, a diferença está em como `validarCampo`, `montarResumo` ou `whatsappSendLinks` do PR 2 se comportam com estes dados: ler a mensagem antes de mexer na rota. Se falharem só os dois testes de e-mail pulado e de campo obrigatório vazio, o `andar` em `main` ainda não trata `""` como "pulou" em campo `opcional`: a regra é do PR 2 (índice, "E-mail e segunda chave") e tem de estar em `main` antes deste PR.
- [ ] **Step 5: Conferir que os testes mordem** — tirar `gravado.novo &&` da condição do Lead e rodar de novo → FAIL em "concluir: repetido devolve a mesma resposta e não chama o Meta de novo". Desfazer, rodar → PASS, 57 testes.
- [ ] **Step 6: Commit** — `git add apps/web/src/lib/chat/api-publica.ts apps/web/src/lib/chat/api-publica.test.ts`; `git commit -m "feat(chat): conclude qualified sessions into site captures with a server-side Lead"`.


### Task 8: As três rotas, a política de acesso e os tetos por IP

**Files:** Create `apps/web/src/app/api/chat/sessao/route.ts`, `apps/web/src/app/api/chat/passo/route.ts`, `apps/web/src/app/api/chat/concluir/route.ts`, `apps/web/src/app/api/chat/rotas.test.ts`. Modify `apps/web/src/lib/security/request-access-policy.ts`, `apps/web/src/lib/security/request-access-policy.test.ts`, `apps/web/src/middleware.ts`.

**Interfaces:**
- Consumes: `abrir`, `passo`, `concluir` (Tasks 5 a 7); `classifyRequest` e o teste estrutural de `request-access-policy.test.ts`; `RATE_LIMITS` do middleware.
- Produces: `POST /api/chat/sessao`, `POST /api/chat/passo`, `POST /api/chat/concluir`, sem sessão, com teto por IP no middleware. Nenhum outro método e nenhum outro caminho de `/api/chat/` fica aberto.

Antes de escrever as rotas: se `apps/web/node_modules/next/dist/docs/` existir no checkout, ler o guia de route handlers. No Next 15.5.24 deste repo a pasta não existe; a referência é a rota vizinha `apps/web/src/app/api/integracoes/cadastro/route.ts` e a assinatura de `after` em `apps/web/node_modules/next/dist/server/after/after.d.ts`.

A ordem dos passos mostra o porquê da entrada em `RATE_LIMITS`: com a política aberta e sem o teto, o teste estrutural que já existe fica vermelho.

- [ ] **Step 1: Teste da política que falha** — em `apps/web/src/lib/security/request-access-policy.test.ts`, logo antes da linha `// --- Estrutural: rota sem sessão com teto precisa do teto ------------------------------`, acrescentar (com uma linha em branco depois):

```ts
test("as três rotas do chat do site entram sem sessão e com teto, só no POST e só no path exato", () => {
  for (const rota of ["sessao", "passo", "concluir"]) {
    assert.equal(classifyRequest(`/api/chat/${rota}`, "POST"), "public-rate-limited");
    assert.equal(classifyRequest(`/api/chat/${rota}`, "GET"), "user");
    assert.equal(classifyRequest(`/api/chat/${rota}`, "DELETE"), "user");
    assert.equal(classifyRequest(`/api/chat/${rota}/outra`, "POST"), "user");
  }
  // O prefixo NÃO abre a família: rota nova em /api/chat/ nasce atrás do gate de sessão.
  assert.equal(classifyRequest("/api/chat", "POST"), "user");
  assert.equal(classifyRequest("/api/chat/qualquer-outra", "POST"), "user");
});
```

- [ ] **Step 2: Rodar e ver falhar** — `npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/security/request-access-policy.test.ts"` → FAIL em "as três rotas do chat do site entram sem sessão e com teto…": `'user' !== 'public-rate-limited'`. Os outros passam.

- [ ] **Step 3: Abrir as três rotas na política** — em `apps/web/src/lib/security/request-access-policy.ts`, logo depois da linha `if (key === "GET /api/integracoes/melhor-envio/retorno") return "public-rate-limited";`, acrescentar:

```ts
  // Chat do site: as três rotas que a conversa chama de dentro do iframe, na mesma origem. Sem sessão
  // por natureza: quem responde é a visita do site da loja. O handler confere o `Origin`, o token
  // assinado do documento e os tetos por chat, por sessão e por pessoa. Path EXATO e só POST, pelo
  // mesmo motivo do beacon: rota nova em /api/chat/ não nasce aberta.
  if (key === "POST /api/chat/sessao") return "public-rate-limited";
  if (key === "POST /api/chat/passo") return "public-rate-limited";
  if (key === "POST /api/chat/concluir") return "public-rate-limited";
```

- [ ] **Step 4: Rodar e ver o teste estrutural reclamar** — o comando do Step 2 → o teste do Step 1 passa e agora falha "toda rota pública com teto e todo webhook têm entrada em RATE_LIMITS…", com a lista `/api/chat/concluir`, `/api/chat/passo`, `/api/chat/sessao` ("rota sem entrada em RATE_LIMITS (middleware.ts)"). É a falha esperada: sem o Step 5 as três ficariam sem sessão e sem teto.

- [ ] **Step 5: Tetos por IP no middleware** — em `apps/web/src/middleware.ts`, dentro de `RATE_LIMITS`, logo depois da linha `"/api/integracoes/melhor-envio/retorno": 20,`, acrescentar:

```ts
  // Chat do site, por IP e por minuto. Aqui o IP é o da visita (não o de um servidor): 30 conversas
  // novas, 120 passos e 10 conclusões sobram para uma pessoa e para um escritório atrás do mesmo NAT.
  // Os tetos de verdade ficam no handler: por chat, por sessão e por pessoa.
  "/api/chat/sessao": 30,
  "/api/chat/passo": 120,
  "/api/chat/concluir": 10,
```

- [ ] **Step 6: Rodar e ver passar** — o comando do Step 2 → PASS, todos os testes do arquivo (32 em 06/12/2026: os 31 que havia e o novo).

- [ ] **Step 7: Teste das rotas que falha** — `apps/web/src/app/api/chat/rotas.test.ts`:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";

import * as concluir from "./concluir/route";
import * as passo from "./passo/route";
import * as sessao from "./sessao/route";

// As três rotas são cascas: o que se prova aqui é que cada arquivo chama a função certa, sem banco.
// Cada corpo abaixo só é válido na rota dele, e a resposta sai antes de qualquer leitura:
// campo-isca (sessao), sessão de teste (passo) e teste sem token (concluir).

function pedido(rota: string, corpo: unknown, origem = "https://app.exemplo.test"): Request {
  return new Request(`https://app.exemplo.test/api/chat/${rota}`, {
    method: "POST",
    headers: { host: "app.exemplo.test", origin: origem, "content-type": "application/json" },
    body: JSON.stringify(corpo),
  });
}

const VISITA = {
  pagina: null,
  entrada: null,
  referrer: null,
  utm: { source: null, medium: null, campaign: null, content: null, term: null },
  fbclid: null,
  gclid: null,
  fbc: null,
  fbp: null,
};
const ISCA = { chat: "gw_abcdefgh12345678", token: "qualquer", escolhas: {}, campos: [], origem: VISITA, hp: "preenchido por robô" };
const PASSO_DE_TESTE = { sessao: "teste", escolhas: {}, campos: [] };
const CONCLUIR_DE_TESTE = { sessao: "teste", escolhas: {}, campos: {} };

test("as três rotas do chat são POST em Node, dinâmicas, e mais nada", () => {
  for (const rota of [sessao, passo, concluir]) {
    assert.deepEqual(Object.keys(rota).sort(), ["POST", "dynamic", "runtime"]);
    assert.equal(rota.runtime, "nodejs");
    assert.equal(rota.dynamic, "force-dynamic");
  }
});

test("POST /api/chat/sessao chama abrir", async () => {
  const r = await sessao.POST(pedido("sessao", ISCA));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  const corpo = (await r.json()) as Record<string, string>;
  assert.equal(corpo.estado, "aberta");
  assert.match(corpo.sessao, /^[0-9a-f-]{36}$/);
  for (const outro of [PASSO_DE_TESTE, CONCLUIR_DE_TESTE]) assert.equal((await sessao.POST(pedido("sessao", outro))).status, 400);
});

test("POST /api/chat/passo chama passo", async () => {
  const r = await passo.POST(pedido("passo", PASSO_DE_TESTE));
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { estado: "aberta" });
  for (const outro of [ISCA, CONCLUIR_DE_TESTE]) assert.equal((await passo.POST(pedido("passo", outro))).status, 400);
});

test("POST /api/chat/concluir chama concluir", async () => {
  const r = await concluir.POST(pedido("concluir", CONCLUIR_DE_TESTE));
  assert.equal(r.status, 401);
  assert.deepEqual(await r.json(), { error: "token" });
  for (const outro of [ISCA, PASSO_DE_TESTE]) assert.equal((await concluir.POST(pedido("concluir", outro))).status, 400);
});

test("as três recusam pedido de outra origem", async () => {
  const deFora = "https://loja-exemplo.com.br";
  for (const [nome, rota, corpo] of [
    ["sessao", sessao, ISCA],
    ["passo", passo, PASSO_DE_TESTE],
    ["concluir", concluir, CONCLUIR_DE_TESTE],
  ] as const) {
    const r = await rota.POST(pedido(nome, corpo, deFora));
    assert.equal(r.status, 403);
    assert.deepEqual(await r.json(), { error: "origem" });
  }
});
```

- [ ] **Step 8: Rodar e ver falhar** — `npx tsx --import ./src/test/server-only-shim.mjs --test "src/app/api/chat/rotas.test.ts"` → FAIL: `Cannot find module './concluir/route'`.

- [ ] **Step 9: Implementar** — `apps/web/src/app/api/chat/sessao/route.ts`:

```ts
import { abrir } from "@/lib/chat/api-publica";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/chat/sessao: a primeira resposta da visita. Sem sessão por natureza (quem chama é a conversa,
 * de dentro do iframe). Conferências, tetos e contrato em `lib/chat/api-publica.ts`.
 */
export async function POST(req: Request): Promise<Response> {
  return abrir(req);
}
```

`apps/web/src/app/api/chat/passo/route.ts`:

```ts
import { passo } from "@/lib/chat/api-publica";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/chat/passo: as respostas seguintes e os avisos de clique e de pixel. Sem sessão por natureza
 * (quem chama é a conversa, de dentro do iframe). Conferências, tetos e contrato em
 * `lib/chat/api-publica.ts`.
 */
export async function POST(req: Request): Promise<Response> {
  return passo(req);
}
```

`apps/web/src/app/api/chat/concluir/route.ts`:

```ts
import { concluir } from "@/lib/chat/api-publica";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/chat/concluir: o único pedido com dado pessoal. Sem sessão por natureza (quem chama é a
 * conversa, de dentro do iframe). Conferências, tetos e contrato em `lib/chat/api-publica.ts`.
 */
export async function POST(req: Request): Promise<Response> {
  return concluir(req);
}
```

- [ ] **Step 10: Rodar e ver passar** — o comando do Step 8 → PASS, 5 testes. O teste roda com o Supabase ligado no ambiente (o padrão; `HUBFLOW_USE_SUPABASE=0` no shell faz as três responderem 503) e não toca em banco: as respostas saem antes de qualquer leitura.
- [ ] **Step 11: Commit** — `git add apps/web/src/app/api/chat apps/web/src/lib/security/request-access-policy.ts apps/web/src/lib/security/request-access-policy.test.ts apps/web/src/middleware.ts`; `git commit -m "feat(chat): expose the three public chat routes with per-IP rate limits"`.


### Task 9: Contrato e handoff

**Files:** Modify `apps/web/system/API_CONTRACTS.md`, `apps/web/system/NEXT.md`.

**Interfaces:**
- Consumes: o comportamento das Tasks 5 a 8, como os testes fixaram.
- Produces: a seção "Chat do site: API pública (PR 3)" do contrato e o bloco de handoff para quem escreve o documento (PR 4) e a conversa (PR 5).

- [ ] **Step 1: Contrato** — acrescentar ao fim de `apps/web/system/API_CONTRACTS.md` (a data do título é a do dia do commit):

````md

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

### POST /api/chat/sessao (30/min por IP · 1.200/h por chat)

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
````

- [ ] **Step 2: Handoff** — em `apps/web/system/NEXT.md`, logo antes da linha `## ✅ Feito`, acrescentar (com uma linha em branco depois):

```md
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
```

- [ ] **Step 3: Conferir** — da raiz do worktree: `git diff --stat -- apps/web/system` → dois arquivos, só linhas acrescentadas.
- [ ] **Step 4: Commit** — `git add apps/web/system/API_CONTRACTS.md apps/web/system/NEXT.md`; `git commit -m "docs(chat): contract and handoff for the public chat routes"`.

### Task 10: Gate, PR, revisão de segurança, merge e card

**Files:** nenhum arquivo novo.

**Interfaces:**
- Consumes: as Tasks 1 a 9 commitadas na branch `feat/chat-pr3-api`.
- Produces: o PR em `main`, as três rotas no ar e o `blocker` do card `chat-do-site` reescrito.

- [ ] **Step 1: Defasagem e gate local** — da raiz do worktree (PowerShell):

```powershell
git fetch origin main
git log HEAD..origin/main --oneline | Measure-Object -Line
npm --workspace apps/web test
npm --workspace apps/web exec tsc -- --noEmit --project tsconfig.json
npm --workspace apps/web exec tsc -- --noEmit --project tsconfig.e2e.json
npm --workspace apps/web run lint
powershell -ExecutionPolicy Bypass -File infra/scripts/verify-local.ps1
```

Expected: mais de ~20 commits atrás, `git rebase origin/main` e rodar tudo de novo. Testes sem falha (entram 92 deste PR: 6 do token, 9 e 8 das stores, 6 do Lead, 57 de `api-publica`, 5 das rotas e 1 da política; os 31 que a política já tinha continuam passando). `tsc` e lint sem erro e sem aviso novo nos arquivos deste PR. `verify-local.ps1` verde.

- [ ] **Step 2: Conferir o diff** — da raiz do worktree:

```powershell
git diff origin/main...HEAD --stat
git grep -nE "console\.[a-z]+\(.*\b(whatsapp|email|nome|ip|userAgent|campos)\b" -- apps/web/src/lib/chat apps/web/src/lib/stores/chat-flows.ts apps/web/src/lib/stores/chat-sessions.ts
git grep -n "ajustes\.destino" -- apps/web/src/lib/chat/api-publica.ts
git grep -n "from(SESSOES)" -- apps/web/src/lib/stores/chat-sessions.ts
```

Expected: 19 arquivos no `--stat` (os da tabela do começo, mais `rotas.test.ts`), nenhuma migração e nada fora de `apps/web`. O primeiro `git grep` não devolve nada: nenhum log leva dado da visita. O segundo devolve duas linhas, em `linkDoDestino` e em `destinoDaResposta`: `abrir` e `passo` não leem o destino. O terceiro lista as leituras e gravações de `chat_sessions`: todas têm `.eq("tenant_id", …)` logo abaixo, menos o insert de `abrirSessao` (que grava `tenant_id`) e a leitura de `lerSessao`.

- [ ] **Step 3: Push e PR** —

```powershell
git push -u origin feat/chat-pr3-api
$corpo = @'
## Summary
- Three public routes the site chat calls from inside its iframe: `POST /api/chat/sessao`, `/passo`, `/concluir` (thin handlers over `lib/chat/api-publica.ts`).
- Stores for chat flows (60s in-memory cache of the published flow) and chat sessions (`chat_concluir` RPC from PR 1).
- Signed token (`lib/chat/token.ts`) that ties the routes to the flow version the visitor was served.
- Server-side Meta `Lead` after the response, only on the first conclusion, same `event_id` as the browser pixel.
- Access policy: the three exact paths are `public-rate-limited`, with per-IP limits in the middleware.

## Why it is safe to review in isolation
- The server redoes the path with `andar()`; nothing the browser claims is trusted.
- `sessao` and `passo` reject field values (strict zod); personal data only enters through `concluir`, and only when the redone path ends in a qualified end.
- The seller number and the group link appear only in the `concluir` response.
- No UI and no migration in this PR. Nothing calls these routes until PR 4 (document) and PR 5 (conversation).

## Plan and spec
- Plan: `docs/superpowers/plans/2026-12-06-chat-do-site-pr3-api.md`
- Index: `docs/superpowers/plans/2026-12-06-chat-do-site-00-indice.md`
- Spec: `docs/superpowers/specs/2026-12-06-chat-do-site-e-modelos-design.md`

## Test plan
- [ ] `npm --workspace apps/web test` (92 new tests: token, stores against a fake PostgREST, the three route functions with counting doubles, route wiring, access policy)
- [ ] `tsc` (app and e2e projects) and lint
- [ ] After deploy: `POST /api/chat/passo` without `Origin` answers 403, `GET` answers 401, the test session answers `{"estado":"aberta"}`

🤖 Generated with [Claude Code](https://claude.com/claude-code)
'@
gh pr create --base main --title "feat(chat): public API and stores for the site chat (chat PR 3)" --body $corpo
```

Anotar o número do PR (`<N>`). Sem migração: o `migrate-dev` não tem o que aplicar e o `drift` não pede baseline.

- [ ] **Step 4: Revisão de segurança** — agente `Security Engineer` sobre `git diff origin/main...HEAD`. Pontos para ele olhar:
  - `concluir`: algum caminho devolve `destino`, grava cadastro ou agenda o Meta sem o `andar()` ter chegado num fim qualificado?
  - `sessao` e `passo`: alguma forma de mandar valor de campo passa pelo zod? `abrirSessao` e `registrarPasso` gravam algo além de ids?
  - `deOutraOrigem`: `Origin` ausente, `null`, com outra porta, e `Sec-Fetch-Site` diferente de `same-origin`. O `Host` atrás do proxy da Vercel é o host público?
  - Loja: depois de `lerSessao`, toda leitura e gravação usa o `tenantId` da sessão; `linkDoGrupo` e a campanha do Lead são lidos com a loja do chat.
  - Token: comparação em tempo constante, validade, `chat` do token igual ao do corpo, token de teste não abre sessão de verdade e token publicado não entra no `concluir` de teste.
  - Tetos: as três chaves do handler, o IP só em hash na chave do `concluir`, e o que acontece com o balde quando a sessão não existe.
  - Logs: nada de telefone, nome, e-mail, IP ou user-agent.
  - Cache de `chatPublicado`: o "não existe" guardado por 60 s dá para ser usado para negar serviço a um chat que acabou de ser publicado?

  Achado que muda código: corrigir com teste, commitar (`fix(chat): …`) e rodar o Step 1 de novo.

- [ ] **Step 5: CI e merge** —

```powershell
gh pr checks <N> --watch
gh pr merge <N> --squash --delete-branch
git worktree remove .claude/worktrees/chat-pr3-api
```

Expected: tudo verde antes do merge. Cascata de 401/500 em specs de e2e que não são do chat é corrida no banco de dev: `gh run rerun <id> --failed`.

- [ ] **Step 6: Prova depois do deploy** — com o sha do merge em `/admin/configuracoes` ("Deploy"), no PowerShell:

```powershell
curl.exe -s -o NUL -w "%{http_code}`n" https://www.girumo.com.br/api/chat/passo
curl.exe -s -o NUL -w "%{http_code}`n" -X POST https://www.girumo.com.br/api/chat/passo
Invoke-RestMethod -Method Post -Uri https://www.girumo.com.br/api/chat/passo -Headers @{ Origin = "https://www.girumo.com.br" } -ContentType "application/json" -Body '{"sessao":"teste","escolhas":{},"campos":[]}'
```

Expected: `401` (GET fica no gate de sessão), `403` (POST passou do gate e o handler recusou a falta de `Origin`) e `estado : aberta` (a rota responde na origem certa). O host é o `www` porque é nele que o chat mora (índice, decisão 1): se o `www` redirecionar `/api/chat/*` em vez de responder, parar e resolver antes do PR 4. Sessão de verdade só abre com o documento do PR 4, que assina o token: a prova de ponta a ponta é do PR 6 e do PR 10.

- [ ] **Step 7: Card** — em prod (`nidoatbxaylrkcgbszns`), com os PRs da série que ainda faltarem:

```sql
update public.board_features
   set blocker = 'PRs 1 a 3 em main (banco, núcleo, API pública). Faltam os PRs 4 a 10 da fase 1: nada chama as rotas ainda. Nenhuma loja com chat_enabled.'
 where key = 'chat-do-site';
```

O card segue `em_construcao`. Se o classificador recusar a escrita em prod, vai para a lista do Igor.

- [ ] **Step 8: Encerrar** — reportar "PRs que deixei abertos: nenhum", ou o número e o motivo. Sugerir o registro da decisão:

```powershell
rag insert "decisão: as rotas públicas do chat do site (POST /api/chat/sessao, /passo, /concluir) refazem o caminho no servidor com andar() sobre o roteiro da versão do token; valor de campo só entra no concluir; o número da vendedora e o link do grupo só saem na resposta do concluir; o Lead do CAPI sai em after() só com novo = true da RPC chat_concluir. O chat publicado fica 60 s em cache de memória por instância (esquecerChat limpa a instância que salvou)." --source decisao-2026-12-06
```

## Interface com os outros PRs

**Consome do PR 1 (banco):** `chat_flows`, `chat_flow_versions`, `chat_sessions`, `tenant_settings.chat_enabled` e a RPC `chat_concluir`. O que este plano assume, como o plano do PR 1 fixou:
- `chat_sessions.event_id` tem default: `abrirSessao` insere sem ele e lê de volta.
- Não há trigger de `updated_at`: `registrarPasso` e `marcarEvento` gravam a coluna.
- `chat_concluir` recusa com `sessao_nao_encontrada`, `sessao_desqualificada` ou `whatsapp_invalido` (PostgREST `P0001`, nome em `message`). A store devolve os três como `ErroDeConclusao`; a rota responde 404, 200 `desqualificado` e 422 no campo do WhatsApp.
- `capture_id` pode vir nulo com `novo = false` (cadastro apagado depois da conclusão). A store devolve `captureId: null`; a rota responde como conclusão repetida, sem Meta, e o link de grupo sai sem `cid`.
- `chat_flows.campaign_id` aponta para `campaign_groups` e a FK não confere a loja: `lead-meta.ts` lê a campanha com o `tenant_id` do chat (`getCampaignGroupById(tenantId, id)`).

**Consome do PR 2 (núcleo):** `ID_PUBLICO_RE`, `roteiroSchema`, `aparenciaSchema`, `ajustesSchema`, `APARENCIA_PADRAO`, `AJUSTES_PADRAO`, `andar`, `validarCampo`, `montarResumo`, `origemAutorizada`, `whatsappSendLinks` e os tipos de `chat/tipos.ts`. O que este plano assume: `NoCampo` tem `opcional?: boolean` (nunca em `whatsapp`) e o `andar` trata `campos[id] === ""` como "pulou" só em campo `opcional` (índice, "E-mail e segunda chave"; quando este plano foi escrito o plano do PR 2 ainda ia receber esse ajuste); a `trilha` do `andar` e os valores de `validarCampo` são o que `montarResumo` recebe, sem o campo pulado; o `valor` do e-mail vem com trim e em minúsculas; `whatsappSendLinks` devolve `null` com número fora do formato (o rascunho aceita destino `whatsapp` sem número e destino `grupo` sem link).

**Consome de `main`:** `getSupabaseAdmin`, `resolveSecret`, `checkRateLimit`, `hashIp`, `sendCapiEvent`, `opcoesDePixel`, `firstForwardedIp`, `hashesDoCliente`, `sha256Hex`, `getCampaignGroupById`, `getTrackedLinkById`, `getCustomDomain`, `redirectDoCadastro`, `getOrganizationProfile`, `lerPublicadaDaLoja`, `humanizeName`, `USE_SUPABASE`.

**Entrega:**

| Nome | Arquivo | Quem consome |
|---|---|---|
| `assinarToken`, `lerToken`, `VALIDADE_DO_TOKEN_MS`, `VALIDADE_DO_TOKEN_DE_TESTE_MS`, tipo `TokenDoChat` | `lib/chat/token.ts` | PR 4 (o documento assina), PR 7 e PR 8 (documento de teste) |
| `chatPublicado`, `chatParaTeste`, `roteiroDaVersao`, `chatDaSessao`, `esquecerChat`, tipo `ChatPublicado` | `lib/stores/chat-flows.ts` | PR 4 (`responderDocumento`), PR 7 (`esquecerChat` depois de gravar) |
| `abrirSessao`, `lerSessao`, `registrarPasso`, `marcarEvento`, `concluirSessao`, `ErroDeConclusao`, tipo `SessaoDoChat` | `lib/stores/chat-sessions.ts` | só este PR; o PR 10 lê `chat_sessions` com consultas próprias |
| `eventoLeadDoChat`, `enviarLeadDoChat`, tipos `LeadDoChat`, `ResultadoDoLead`, `DepsDoLead` | `lib/chat/lead-meta.ts` | só este PR |
| `abrir`, `passo`, `concluir`, tipo `DepsDoChat` | `lib/chat/api-publica.ts` | as três rotas |
| `POST /api/chat/sessao`, `/passo`, `/concluir` | `app/api/chat/*/route.ts` | PR 5 (conversa), PR 8 (conversa de teste) |

**O que quem consome precisa saber:**

- **PR 4 (documento).** Assinar o token com `chat.versao` e `VALIDADE_DO_TOKEN_MS`; no documento de teste, `teste: true` e `VALIDADE_DO_TOKEN_DE_TESTE_MS` (a versão do token não é lida no teste). `chatPublicado` devolve `null` para chat em rascunho, pausado ou de loja sem `chat_enabled`, e guarda esse "não existe" por 60 s. `ChatPublicado.ajustes.destino` tem o número da vendedora: não vai para o documento.
- **PR 5 (conversa).** Chamar de dentro do iframe, na mesma origem (`fetch` com `keepalive` ou `sendBeacon` com corpo JSON). Campo pulado: no `sessao` e no `passo` o id entra na lista `campos` como os outros; no `concluir` vai `campos[id] = ""` (chave ausente é campo não respondido, `409`). Decidir pelo status HTTP: o `429` do middleware não tem `error: "limite"`. O `422` traz `no` e `motivo` (`TEXTO_DO_ERRO[motivo]` do PR 2). `passo` com `evento` só carimba depois que o `concluir` respondeu `qualificado`. Chegar num fim qualificado no `passo` ainda devolve `aberta`: quem qualifica é o `concluir`. `destino` pode ser `{ tipo: "mensagem" }` mesmo com o chat configurado para WhatsApp ou grupo, quando o destino não dá para montar. O teto do `concluir` (5 em 10 min por pessoa e por chat) conta tentativa recusada com 422: validar o campo no navegador antes de enviar.
- **PR 7 (painel).** Chamar `esquecerChat(publicId)` depois de toda gravação que muda o que `chatPublicado` devolve: publicar, pausar, aparência, ajustes, domínios, campanha. Outras instâncias alcançam em até 60 s. Ligar ou desligar `chat_enabled` de uma loja também leva até 60 s para valer.
- **PR 8 (conversa de teste).** As três rotas com token de teste não gravam linha, não gastam o teto do handler e não chamam o Meta. `passo` de teste devolve sempre `{ estado: "aberta" }`: a conversa de teste mostra o que o `andar()` dela decidir. O `concluir` de teste leva o `token` no corpo e devolve o link de grupo de verdade, sem `cid`.
- **PR 10 (conversas).** `chat_sessions.filled` de conversa aberta ou desqualificada lista os campos por onde a pessoa passou, preenchendo ou pulando; na qualificada a RPC regrava com os campos que têm valor (o pulado sai). Uma conversa qualificada tem `capture_id`, `fields`, `label` e `code` gravados pela RPC; `whatsapp_clicked_at` e `pixel_fired_at` vêm do `passo`; `lead_capi_at` só existe quando o Meta aceitou o Lead.

- **PR 11 (casamento por e-mail).** `site_captures.email_hash` dos cadastros do chat é `sha256Hex` (`lib/meta/dados-do-cliente.ts`) do `valor` de `validarCampo`: 64 hexadecimais minúsculos, o mesmo formato de `bling_contacts.meta_hashes.em`. E-mail pulado ou roteiro sem e-mail: `null`. O texto do e-mail não é gravado em lugar nenhum: `fields` leva só `email: true`.

### Desvios do índice

1. **`chatDaSessao(tenantId, flowId)` a mais em `chat-flows.ts`.** `SessaoDoChat` não tem o id público, e `passo` e `concluir` precisam do chat (versão publicada, ajustes, campanha). A função acha o `public_id` pela loja e pelo id e passa por `chatPublicado`, para valer o mesmo cache e as mesmas regras (pausado e loja desligada devolvem `null`).
2. **`ErroDeConclusao` a mais em `chat-sessions.ts`, e `concluirSessao` devolve `captureId: string | null`.** O índice dá `{ captureId: string; novo: boolean }` e não fala das recusas. Segue o plano do PR 1 (`whatsapp_invalido`, `capture_id` nulo com `novo = false`).
3. **`abrirSessao` não gera o `event_id`.** O default da coluna gera (PR 1) e a store lê de volta. A assinatura do índice não muda.
4. **O cache de `chatPublicado` é um `Map` do módulo.** O índice cita `lib/bio/cache.ts` como molde, mas ele usa `unstable_cache`, que não é memória do processo e não roda fora do Next. Consequência: `esquecerChat` vale na instância que gravou; as outras alcançam em 60 s.
5. **Códigos de erro que o índice não lista:** `403 origem`, `403 site`, `413 corpo`; `409 incompleto` também no `sessao` e no `passo` (roteiro que não fecha); `400 corpo` no `sessao` sem nenhuma resposta no caminho; `404 chat` no `passo` e no `concluir` (chat pausado ou apagado com a conversa aberta); `422` também quando o banco recusa o número.
6. **`contexto`, `site` e `hp` são opcionais no corpo do `sessao`,** e valor de `origem` que não serve vira `null` em vez de 400. A conversa não deve cair por causa de um `referrer` estranho.
7. **`passo` de teste devolve `{ "estado": "aberta" }` fixo.** Sem token no corpo o servidor não sabe qual é o chat. O índice diz só "200 sem gravar".
8. **O link do destino `grupo` sai de `redirectDoCadastro`,** o mesmo do cadastro do site: no domínio próprio da loja quando ativo (`/<slug>`), senão `/r/<slug>` no app, sempre com `?cid=`. O índice escreve "link /r/ da campanha". Sem cadastro (teste, ou cadastro apagado) o link sai sem `cid`.
9. **Destino que não dá para montar vira `{ "tipo": "mensagem" }`,** com aviso no log: número fora do formato, link de grupo vazio ou de outra loja. A pessoa já é cadastro e vê a mensagem do fim.
10. **"IP sempre em hash na chave" vale para as chaves do handler.** O teto do middleware usa `${ip}:${route}` para todas as rotas públicas (`isRateLimited` em `middleware.ts`); mudar isso mexe em todas e não é deste PR.
11. **Nomes a mais:** `VALIDADE_DO_TOKEN_MS`, `VALIDADE_DO_TOKEN_DE_TESTE_MS`, `TokenDoChat`, `LeadDoChat`, `ResultadoDoLead`, `DepsDoLead`, `eventoLeadDoChat`, `DepsDoChat`. Arquivo a mais: `apps/web/src/app/api/chat/rotas.test.ts`. Texto a mais: o handoff em `apps/web/system/NEXT.md`.
12. **Ids e tamanhos do corpo são constantes locais de `api-publica.ts`** (`^[a-z0-9_]{1,24}$`, 60 respostas, 500 caracteres), não leituras de `LIMITES`: o índice dá os valores e o PR 2 escolheu os nomes das chaves depois.
13. **Guia do Next:** `apps/web/node_modules/next/dist/docs/` não existe no Next 15.5.24 deste repo. As rotas seguem `app/api/integracoes/cadastro/route.ts` e a assinatura de `after` em `next/dist/server/after/after.d.ts`.
14. **Vazio em campo `opcional` com espaços (`"  "`) não é "pulou".** O índice define o pulo como `""`. Valor só com espaços passa pelo motor como preenchido e `validarCampo` responde `422` com motivo `vazio`.
15. **O WhatsApp nunca dá para pular no servidor,** mesmo que um roteiro chegue com `opcional: true` nele: `""` no campo `whatsapp` é `409`. O índice proíbe isso no schema; aqui a regra não depende do schema.
16. **A rota limpa a URL antes de gravar.** `urlOuNulo` em `api-publica.ts` tira query string, fragmento e usuário/senha de `pagina`, `entrada` e `referrer` (o PR 1 não tem CHECK nessas colunas). UTMs, `fbclid` e `gclid` chegam em campos próprios. O plano original gravava a URL com a query.
17. **Achados da revisão de segurança, corrigidos aqui.** (a) Teto a mais no `sessao`, antes do teto do chat: `chat-sessao-ip:<hash do IP>:<flowId>`, 20 em 10 min, para um IP sozinho não esgotar os 1.200/h do chat para as outras visitas. (b) O teto do `passo` conta depois de `lerSessao` achar a sessão (uuid inventado não cria balde). (c) Sem `content-length`, o corpo é lido em partes e a leitura para ao passar de 8 KB.

### Decisões para conferir (Igor)

1. **`concluir` numa sessão já qualificada, com respostas que agora desqualificam,** responde `desqualificado` e não muda a sessão. Não devolve número. Só acontece com pedido forjado.
2. **Tentativa recusada com 422 conta no teto do `concluir`** (5 em 10 min por pessoa e por chat). Quem erra o número cinco vezes seguidas espera. O teto vem antes da validação para a rota não virar oráculo de formato.
3. **Pausar um chat leva até 60 s para valer** em instância que não recebeu o `esquecerChat`. Conversa aberta em chat pausado recebe `404 chat` no passo seguinte.
4. **No teste, o link de grupo é o de verdade.** Clicar nele conta um clique no link da campanha (sem `cid`).
5. **Sem `Origin`, 403.** Todo navegador manda `Origin` em POST, inclusive no `sendBeacon`. Ferramenta de linha de comando precisa mandar o cabeçalho.
