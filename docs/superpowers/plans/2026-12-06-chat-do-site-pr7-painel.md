# Chat do site — PR 7: Painel (liberação, menu, API do painel, lista e criar por modelo) (plano de implementação)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O admin da Girumo liga o Chat do site loja a loja. Com ele ligado, dono, administração e operação veem o item "Chat do site" no menu, a lista dos chats da loja e os três modelos; "Usar este modelo" cria um rascunho e abre a casca do editor, com as quatro abas ainda vazias. As abas ganham conteúdo nos PRs 8, 9 e 10.

**Architecture:** Duas Partes, um PR cada. A Parte 1 é a lane Banco/API: a flag `chat_enabled` (`getChatEnabled`/`setChatEnabled`), a rota de admin, as cinco funções novas em `lib/stores/chat-flows.ts` (todas com `tenant_id`), a validação pura do `PATCH` (`lib/chat/painel-patch.ts`, com os schemas do PR 2), a guarda das rotas (`lib/chat/painel-api.ts`: sessão, permissão, liberação) e as rotas `/api/chat-do-site`. A Parte 2 é a lane Frontend+UI: `Liberacao "chat"`, a casca pergunta `GET /api/chat-do-site/status`, o item de menu, a tela da lista e a casca do editor. O editor tem um estado só (`useEditorDoChat`): a versão salva com `rev`, a edição local, `salvar()` que manda só os pedaços que mudaram. Cada aba é um arquivo próprio que recebe `PropsDaAba`; os PRs 8, 9 e 10 trocam o arquivo da aba deles e não tocam em arquivo comum.

**Tech Stack:** Next 15.5 (route handlers com `params` em `Promise`, páginas cliente com `useParams`), Supabase (service-role, PostgREST), zod 4, `tsx --test` (node:test) com PostgREST falso (`servirRastreio` de `src/test/rastreio-painel-falso.ts`, que já é genérico: sessão, membership e tabelas por `"<MÉTODO> /rest/v1/<tabela>"`), `renderToStaticMarkup` nos testes de componente, Playwright só no registro das rotas novas.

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

1. **Outra loja:** toda função nova da store recebe `tenantId` e filtra `.eq("tenant_id", …)`; id de chat de outra loja responde 404 em `GET`, `PATCH` e `DELETE`, sem escrita. `campaignId` e `ajustes.destino.trackedLinkId` de outra loja → 400 sem escrita. Tasks 5, 7 e 8.
2. **Trava por `rev`:** `PATCH` com `rev` velho → 409 sem gravar, e o `UPDATE` leva `rev=eq.<lido>` (a conferência antes do update não basta em corrida). Tasks 5 e 8.
3. **Situação:** o `PATCH` só alterna `published` ↔ `paused`, e só com `published_version` não nulo (na rota e no próprio `UPDATE`); nunca grava `draft`. Tasks 4, 5 e 8.
4. **Excluir:** só rascunho nunca publicado; o `DELETE` leva `status=eq.draft` e `published_version=is.null` no próprio comando. Tasks 5 e 8.
5. **Sites autorizados:** normalizados por `normalizarDominio`, sem repetição, no máximo 10; um inválido recusa o pedido inteiro. Task 4.
6. **Vendedora e módulo desligado:** a vendedora leva o 403 do mapa em toda rota; loja desligada leva 403 `chat_disabled` (menos `status`), sem ler `chat_flows`; sem item de menu. Tasks 6, 7, 8 e 14.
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
| `lib/stores/chat-flows.ts` (modifica) + `lib/stores/chat-flows-painel.test.ts` | 1 | `listarChats`, `contarChats`, `criarChat`, `chatDaLoja`, `salvarChat`, `excluirChat`, tipo `MudancaDoChat` |
| `lib/chat/painel-api.ts` | 1 | `lojaDoChatNoPainel`, `CHAT_DISABLED`, `idDoChat`, `recusa`; reexporta `resposta`, `falhou`, `limiteDaLoja` do bio |
| `app/api/chat-do-site/status/route.ts` + `route.test.ts` | 1 | `GET { enabled }` para a casca |
| `app/api/chat-do-site/route.ts` + `route.test.ts` | 1 | `GET` lista, `POST` cria por modelo |
| `app/api/chat-do-site/[id]/route.ts` + `route.test.ts` | 1 | `GET`, `PATCH`, `DELETE` |
| `apps/web/system/API_CONTRACTS.md`, `apps/web/system/NEXT.md` (modificam) | 1 | contrato e handoff para a lane Frontend+UI |
| `lib/painel-nav.ts`, `lib/painel-nav.test.ts` (modificam) | 2 | `Liberacao "chat"`, item `CHAT_DO_SITE` |
| `lib/painel/casca.ts`, `lib/painel/casca.test.ts` (modificam) | 2 | `LeituraDaCasca.chat`, `liberacoesDaCasca` |
| `components/painel/casca-context.tsx` (modifica) | 2 | a casca pergunta `GET /api/chat-do-site/status` |
| `lib/chat/editor.ts` + `editor.test.ts` | 2 | regras puras do editor: `edicaoDe`, `mudancaDe`, `estaSujo`, `aplicarSalvo`, `resultadoDoSalvar`, `abaDoCampo` |
| `components/painel/chat/use-editor-do-chat.ts` | 2 | estado do editor (`EditorDoChat`): carga, `rev`, edição local, salvar, pausar |
| `components/painel/chat/abas.tsx` | 2 | `PropsDaAba`, `ROTULO_DA_ABA`, `BarraDeAbas`, `AbaEmBreve` |
| `components/painel/chat/aba-roteiro.tsx`, `aba-aparencia.tsx`, `aba-instalar.tsx`, `aba-conversas.tsx` | 2 | estado vazio de cada aba; o PR dono troca o arquivo |
| `components/painel/chat/editor.tsx` + `editor.test.ts` | 2 | casca do editor: cabeçalho, situação, salvar, pausar, excluir, abas |
| `components/painel/chat/chats.tsx` + `chats.test.ts` | 2 | lista "Seus chats" e "Começar por um modelo" |
| `app/painel/chat-do-site/page.tsx`, `app/painel/chat-do-site/[id]/page.tsx` | 2 | as duas rotas |
| `apps/web/e2e/conteudo-esperado.ts`, `apps/web/e2e/fixtures-dinamicas.ts` (modificam) | 2 | a varredura do e2e cobra declaração de toda rota nova do painel |

---

## Parte 1 — Liberação, store e API


### Task 1: Liberação `chat_enabled` na store

**Files:**
- Modify: `apps/web/src/lib/stores/tenant-settings.ts`
- Test: `apps/web/src/lib/stores/tenant-settings-chat.test.ts`

**Interfaces:**
- Consome: `tenant_settings.chat_enabled` (PR 1; a linha pode não existir; a guarda `tenant_settings_guard_chat_flag` impede `authenticated` de mexer na coluna).
- Produz: `getChatEnabled(tenantId: string): Promise<boolean>` e `setChatEnabled(tenantId: string, enabled: boolean): Promise<void>`.

A leitura mora em `tenant-settings.ts`, junto da escrita (o Rastreio lê em `rastreio-config.ts` porque tem tabela própria; o chat não tem). A store do PR 3 tem a sua leitura privada (`chatLigado`) e fica como está.

- [ ] **Step 1: Escrever o teste**

```ts
// apps/web/src/lib/stores/tenant-settings-chat.test.ts
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import type * as Store from "./tenant-settings";

/** PostgREST falso: a query é a de produção, só a rede é trocada. */

type Pedido = { metodo: string; url: URL; prefer: string; corpo: unknown };
const pedidos: Pedido[] = [];
let status = 200;
let linhas: unknown[] = [];

const postgrest = createServer((req, res) => {
  const partes: Buffer[] = [];
  req.on("data", (p: Buffer) => partes.push(p));
  req.on("end", () => {
    const texto = Buffer.concat(partes).toString();
    pedidos.push({
      metodo: req.method ?? "",
      url: new URL(req.url ?? "/", "http://postgrest.falso"),
      prefer: String(req.headers.prefer ?? ""),
      corpo: texto ? JSON.parse(texto) : undefined,
    });
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json");
    if (status >= 400) res.end(JSON.stringify({ message: "banco fora" }));
    else res.end(req.method === "GET" ? JSON.stringify(linhas) : undefined);
  });
});

let store: typeof Store;

before(async () => {
  await new Promise<void>((pronto) => postgrest.listen(0, "127.0.0.1", pronto));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(postgrest.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
  store = await import("./tenant-settings");
});

after(() => {
  postgrest.close();
});

beforeEach(() => {
  pedidos.length = 0;
  status = 200;
  linhas = [];
});

test("getChatEnabled lê a coluna da loja", async () => {
  linhas = [{ chat_enabled: true }];
  assert.equal(await store.getChatEnabled("loja-a"), true);
  const [p] = pedidos;
  assert.equal(p.url.pathname, "/rest/v1/tenant_settings");
  assert.equal(p.url.searchParams.get("select"), "chat_enabled");
  assert.equal(p.url.searchParams.get("tenant_id"), "eq.loja-a");
});

test("getChatEnabled: sem linha ou com false, desligado", async () => {
  assert.equal(await store.getChatEnabled("loja-a"), false);
  linhas = [{ chat_enabled: false }];
  assert.equal(await store.getChatEnabled("loja-a"), false);
});

test("setChatEnabled faz upsert por tenant_id (a linha pode não existir)", async () => {
  status = 201;
  await store.setChatEnabled("loja-a", true);
  const [p] = pedidos;
  assert.equal(p.metodo, "POST");
  assert.equal(p.url.pathname, "/rest/v1/tenant_settings");
  assert.equal(p.url.searchParams.get("on_conflict"), "tenant_id");
  assert.match(p.prefer, /resolution=merge-duplicates/);
  const corpo = p.corpo as Record<string, unknown>;
  assert.deepEqual(Object.keys(corpo).sort(), ["chat_enabled", "tenant_id", "updated_at"]);
  assert.equal(corpo.chat_enabled, true);
});

test("erro do banco rejeita com a mensagem", async () => {
  status = 500;
  await assert.rejects(store.getChatEnabled("loja-a"), /banco fora/);
  await assert.rejects(store.setChatEnabled("loja-a", false), /banco fora/);
});
```

- [ ] **Step 2: Rodar e ver falhar**

Rodar `src/lib/stores/tenant-settings-chat.test.ts`. Expected: FAIL, `store.getChatEnabled is not a function`.

- [ ] **Step 3: Implementar**

Em `apps/web/src/lib/stores/tenant-settings.ts`, logo depois de `setRastreioEnabled`:

```ts
/** Chat do site liberado para a loja (PR 7). Sem linha em `tenant_settings`: desligado. */
export async function getChatEnabled(tenantId: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin()
    .from("tenant_settings")
    .select("chat_enabled")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as { chat_enabled?: boolean } | null)?.chat_enabled === true;
}

/**
 * Liberação do Chat do site. Só o servidor chama (a rota do admin): o trigger
 * `tenant_settings_guard_chat_flag` (PR 1) impede `authenticated` de mexer na coluna.
 */
export async function setChatEnabled(tenantId: string, enabled: boolean): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("tenant_settings")
    .upsert({ tenant_id: tenantId, chat_enabled: enabled, updated_at: new Date().toISOString() }, { onConflict: "tenant_id" });
  if (error) throw new Error(error.message);
}
```

- [ ] **Step 4: Rodar e ver passar**

Rodar `src/lib/stores/tenant-settings-chat.test.ts`. Expected: 4 testes, PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/lib/stores/tenant-settings.ts apps/web/src/lib/stores/tenant-settings-chat.test.ts
git commit -m "feat(chat): read and write tenant_settings.chat_enabled"
```

### Task 2: Interruptor do admin

**Files:**
- Create: `apps/web/src/app/api/admin/tenants/[id]/chat/route.ts`
- Create: `apps/web/src/components/admin/tenant-chat.tsx`
- Modify: `apps/web/src/app/admin/tenants/[id]/page.tsx`

**Interfaces:**
- Consome: `setChatEnabled`, `getChatEnabled` (Task 1); `getAdminContext` (`lib/admin-guard`).
- Produz: `POST /api/admin/tenants/[id]/chat` `{ enabled: boolean }` → `200 { enabled }`; `401 { error: "Unauthorized" }`; `404 { error: "Tenant não encontrado." }`; `400 { error: "Corpo inválido." }`; `500 { error: "Não deu para salvar. Tente de novo." }`. Log de auditoria `admin.chat.liberacao`. Componente `TenantChat({ tenantId, enabled: boolean | null })`.

Cópia do molde do Rastreio (`app/api/admin/tenants/[id]/rastreio/route.ts`, que não tem teste de rota em `main`). A rota não ganha teste próprio: o que ela faz de novo é chamar `setChatEnabled`, testada na Task 1. A prova é o Step 4.

- [ ] **Step 1: A rota**

```ts
// apps/web/src/app/api/admin/tenants/[id]/chat/route.ts
import { NextRequest, NextResponse } from "next/server";
import { getAdminContext } from "@/lib/admin-guard";
import { setChatEnabled } from "@/lib/stores/tenant-settings";
import { getSupabaseAdmin } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// POST { enabled } — libera ou tira o Chat do site da loja. Leva até 60 s para valer nos sites
// (cache de `chatPublicado`, PR 3); o painel da loja vê na próxima carga.
export async function POST(req: NextRequest, { params }: Params) {
  const admin = await getAdminContext();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Tenant não encontrado." }, { status: 404 });

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length !== 1 || typeof body.enabled !== "boolean") {
    return NextResponse.json({ error: "Corpo inválido." }, { status: 400 });
  }
  const enabled = body.enabled;

  try {
    const supabase = getSupabaseAdmin();
    const { data: loja, error: lojaErro } = await supabase.from("organizations").select("id").eq("id", id).maybeSingle();
    if (lojaErro) throw new Error(lojaErro.message);
    if (!loja) return NextResponse.json({ error: "Tenant não encontrado." }, { status: 404 });

    await setChatEnabled(id, enabled);

    const { error } = await supabase.from("logs").insert({
      tenant_id: id,
      actor_user_id: admin.authUserId,
      level: "warn",
      event: "admin.chat.liberacao",
      message: enabled ? "Chat do site liberado" : "Chat do site retirado",
      metadata: { admin_email: admin.email, enabled },
    });
    // A liberação já mudou: falhar a resposta faria o admin repetir. Fica no console.
    if (error) console.error("[admin/tenants/chat] log de auditoria falhou:", error.message);

    return NextResponse.json({ enabled });
  } catch (error) {
    console.error("[admin/tenants/chat] falhou:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Não deu para salvar. Tente de novo." }, { status: 500 });
  }
}
```

- [ ] **Step 2: O interruptor**

```tsx
// apps/web/src/components/admin/tenant-chat.tsx
"use client";

import { useRouter } from "next/navigation";
import React, { useState } from "react";

/** Liberação do Chat do site por loja. `enabled === null`: a leitura falhou. */
export function TenantChat({ tenantId, enabled }: { tenantId: string; enabled: boolean | null }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function alternar() {
    if (enabled === null) return;
    setLoading(true);
    setErro(null);
    try {
      const r = await fetch(`/api/admin/tenants/${tenantId}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !enabled }),
      });
      const corpo = (await r.json().catch(() => null)) as { error?: string } | null;
      if (!r.ok) {
        setErro(corpo?.error ?? "Não deu certo. Tente de novo.");
        return;
      }
      router.refresh();
    } catch {
      setErro("Sem conexão. Tente de novo.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="pn-card p-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-15 font-semibold">Chat do site</h2>
          <p className="mt-1 text-13 text-neutral-600">
            Libera Lotar › Chat do site no painel da loja. Desligar tira o chat de todos os sites dela em até um minuto; os chats e as conversas ficam guardados.
          </p>
          {enabled === null && <p className="mt-2 text-13 text-danger-700">Não deu para ler o estado.</p>}
          {erro && (
            <p role="alert" className="mt-2 text-13 text-danger-700">
              {erro}
            </p>
          )}
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled === true}
          aria-label="Chat do site liberado"
          disabled={enabled === null || loading}
          onClick={alternar}
          className="pn-interruptor shrink-0"
        >
          <span className="pn-interruptor__bolinha" />
        </button>
      </div>
    </section>
  );
}
```

- [ ] **Step 3: A tela do admin lê a flag e monta o interruptor**

Em `apps/web/src/app/admin/tenants/[id]/page.tsx`:

1. Imports, junto dos outros do admin e das stores:

```tsx
import { TenantChat } from "@/components/admin/tenant-chat";
import { getChatEnabled, getTenantSettings } from "@/lib/stores/tenant-settings";
```

(a linha `import { getTenantSettings } from "@/lib/stores/tenant-settings";` que já existe é substituída pela de cima).

2. Logo abaixo de `const rastreio = await rastreioLigado(id).catch(() => null);`:

```tsx
  const chat = await getChatEnabled(id).catch(() => null);
```

3. Logo abaixo de `<TenantRastreio tenantId={org.id} enabled={rastreio} />`:

```tsx
          <TenantChat tenantId={org.id} enabled={chat} />
```

- [ ] **Step 4: Conferir tipos e lint dos arquivos tocados**

```powershell
cd apps/web
npx tsc --noEmit --project tsconfig.json
npx eslint "src/app/api/admin/tenants/[id]/chat/route.ts" src/components/admin/tenant-chat.tsx "src/app/admin/tenants/[id]/page.tsx"
```

Expected: nenhum erro.

- [ ] **Step 5: Commit**

```powershell
git add "apps/web/src/app/api/admin/tenants/[id]/chat/route.ts" apps/web/src/components/admin/tenant-chat.tsx "apps/web/src/app/admin/tenants/[id]/page.tsx"
git commit -m "feat(chat): admin switch to enable the site chat per store"
```


### Task 3: Tipos do painel e id público

**Files:**
- Create: `apps/web/src/lib/chat/painel.ts`
- Create: `apps/web/src/lib/chat/id-publico.ts`
- Test: `apps/web/src/lib/chat/painel.test.ts`, `apps/web/src/lib/chat/id-publico.test.ts`

**Interfaces:**
- Consome: `ChaveDoModelo` (`lib/chat/modelos.ts`), `Ajustes`, `Aparencia`, `ChatFlow`, `Pendencia` (`lib/chat/tipos.ts`), `ID_PUBLICO_RE` (`lib/chat/schema.ts`, só no teste), `numero` e `conferidoHa` (`lib/painel/grupos.ts`, já em `main`).
- Produz (contrato para os PRs 8, 9 e 10): `MAX_CHATS_POR_LOJA`, `MAX_DOMINIOS`, `NOME_MAX`, `ABAS_DO_CHAT`, `AbaDoChat`, `abaDoChat`, `SituacaoDoChat`, `ROTULO_DA_SITUACAO`, `NumerosDoChat`, `ResumoDoChat`, `ChatDoPainel`, `RespostaDaListaDeChats`, `RespostaDoChat`, `CorpoDoNovoChat`, `RespostaDoNovoChat`, `CorpoDoPatchDoChat`, `RespostaDoPatchDoChat`, `CodigoDoErroDoChat`, `ErroDoChat`, `TEXTO_DO_ERRO_DO_CHAT`, `NOME_PADRAO`, `contagemDoRoteiro`, `linhaDoChat`, `instaladoEm`, `numerosDaLinha`, `situacaoNoCabecalho`; `gerarIdPublico(): string`.

`painel.ts` não importa zod nem `server-only`: a tela importa os tipos e os textos daqui. `id-publico.ts` usa `node:crypto` e só o servidor importa (a store).

O que conta na lista (mockup): "perguntas" são os blocos `pergunta` (campo não conta: o modelo de atacado mostra "5 perguntas" com sete passos); "finais desqualificados" são os `fim` com `result: "desqualificado"`. Rascunho mostra só as perguntas. `numeros` é `null` até o PR 10, e as quatro colunas mostram "—".

- [ ] **Step 1: Escrever os testes**

```ts
// apps/web/src/lib/chat/painel.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";

import { abaDoChat, contagemDoRoteiro, instaladoEm, linhaDoChat, numerosDaLinha, situacaoNoCabecalho } from "./painel";

const AGORA = new Date("2026-12-07T15:00:00.000Z");

test("abaDoChat: as quatro abas; o resto cai no roteiro", () => {
  for (const a of ["roteiro", "aparencia", "instalar", "conversas"]) assert.equal(abaDoChat(a), a);
  for (const lixo of [null, undefined, "", "resultados", "ROTEIRO"]) assert.equal(abaDoChat(lixo), "roteiro");
});

test("contagemDoRoteiro conta perguntas e finais que param, e tolera lixo", () => {
  const flow = {
    nodes: [
      { id: "a", type: "pergunta" },
      { id: "b", type: "pergunta" },
      { id: "c", type: "campo" },
      { id: "d", type: "fim", result: "desqualificado" },
      { id: "e", type: "fim", result: "qualificado" },
    ],
  };
  assert.deepEqual(contagemDoRoteiro(flow), { perguntas: 2, finaisDesqualificados: 1 });
  for (const lixo of [null, undefined, "x", {}, { nodes: "x" }, { nodes: [null, 3] }]) {
    assert.deepEqual(contagemDoRoteiro(lixo), { perguntas: 0, finaisDesqualificados: 0 }, JSON.stringify(lixo));
  }
});

test("linhaDoChat: textos da lista", () => {
  assert.equal(linhaDoChat({ situacao: "published", perguntas: 5, finaisDesqualificados: 3 }), "5 perguntas · 3 finais desqualificados");
  assert.equal(linhaDoChat({ situacao: "paused", perguntas: 2, finaisDesqualificados: 1 }), "2 perguntas · 1 final desqualificado");
  assert.equal(linhaDoChat({ situacao: "published", perguntas: 1, finaisDesqualificados: 0 }), "1 pergunta");
  assert.equal(linhaDoChat({ situacao: "published", perguntas: 0, finaisDesqualificados: 0 }), "Sem perguntas");
  assert.equal(linhaDoChat({ situacao: "draft", perguntas: 7, finaisDesqualificados: 2 }), "Rascunho · 7 perguntas");
  assert.equal(linhaDoChat({ situacao: "draft", perguntas: 0, finaisDesqualificados: 0 }), "Rascunho · sem perguntas");
});

test("instaladoEm: primeiro site, e quantos mais", () => {
  assert.equal(instaladoEm([]), "ainda não instalado");
  assert.equal(instaladoEm(["loja-exemplo.com.br"]), "loja-exemplo.com.br");
  assert.equal(instaladoEm(["loja-exemplo.com.br", "www.loja-exemplo.com.br", "b.loja-exemplo.com.br"]), "loja-exemplo.com.br e mais 2");
});

test("numerosDaLinha: sem números, travessão em todas; com números, contagem, taxa e tempo", () => {
  assert.deepEqual(numerosDaLinha(null, AGORA), { conversas: "—", qualificados: "—", passam: "—", ultimaConversa: "—" });
  assert.deepEqual(numerosDaLinha({ conversas: 1212, qualificados: 61, ultimaConversa: "2026-12-07T14:56:00.000Z" }, AGORA), {
    conversas: "1.212",
    qualificados: "61",
    passam: "5%",
    ultimaConversa: "há 4 min",
  });
  assert.deepEqual(numerosDaLinha({ conversas: 0, qualificados: 0, ultimaConversa: null }, AGORA), {
    conversas: "0",
    qualificados: "0",
    passam: "—",
    ultimaConversa: "—",
  });
});

test("situacaoNoCabecalho: rascunho, pausado, no ar com e sem site", () => {
  assert.equal(situacaoNoCabecalho({ situacao: "draft", dominios: ["loja-exemplo.com.br"] }), "Rascunho · ainda não publicado");
  assert.equal(situacaoNoCabecalho({ situacao: "paused", dominios: [] }), "Pausado · o chat não abre nos sites");
  assert.equal(situacaoNoCabecalho({ situacao: "published", dominios: ["loja-exemplo.com.br"] }), "No ar em loja-exemplo.com.br");
  assert.equal(situacaoNoCabecalho({ situacao: "published", dominios: [] }), "No ar · ainda não instalado");
});
```

```ts
// apps/web/src/lib/chat/id-publico.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";

import { ID_PUBLICO_RE } from "@/lib/chat/schema";

import { gerarIdPublico } from "./id-publico";

test("gerarIdPublico: gw_ + 16 de [a-z0-9], no formato que o banco e as rotas aceitam", () => {
  for (let i = 0; i < 200; i++) assert.match(gerarIdPublico(), ID_PUBLICO_RE);
});

test("gerarIdPublico: não repete em 2.000 chamadas e usa o alfabeto inteiro", () => {
  const ids = new Set<string>();
  const letras = new Set<string>();
  for (let i = 0; i < 2000; i++) {
    const id = gerarIdPublico();
    ids.add(id);
    for (const c of id.slice(3)) letras.add(c);
  }
  assert.equal(ids.size, 2000);
  assert.equal(letras.size, 36);
});
```

- [ ] **Step 2: Rodar e ver falhar**

Rodar `src/lib/chat/painel.test.ts` e `src/lib/chat/id-publico.test.ts`. Expected: FAIL, `Cannot find module './painel'` e `'./id-publico'`.

- [ ] **Step 3: Implementar**

```ts
// apps/web/src/lib/chat/painel.ts
import type { ChaveDoModelo } from "@/lib/chat/modelos";
import type { Ajustes, Aparencia, ChatFlow, Pendencia } from "@/lib/chat/tipos";
import { conferidoHa, numero } from "@/lib/painel/grupos";

/**
 * O painel do Chat do site (PR 7): tipos das respostas das rotas `/api/chat-do-site`, as constantes e os
 * textos da lista. Puro e sem zod: a tela importa daqui. A store e as rotas também.
 */

export const MAX_CHATS_POR_LOJA = 20;
/** O mesmo teto do CHECK `chat_flows_dominios_limite`. */
export const MAX_DOMINIOS = 10;
/** O CHECK de `chat_flows.name`. */
export const NOME_MAX = 80;

export const ABAS_DO_CHAT = ["roteiro", "aparencia", "instalar", "conversas"] as const;
export type AbaDoChat = (typeof ABAS_DO_CHAT)[number];

/** `?aba=` da rota do editor; qualquer outra coisa cai no roteiro. */
export function abaDoChat(valor: string | null | undefined): AbaDoChat {
  return (ABAS_DO_CHAT as readonly string[]).includes(valor ?? "") ? (valor as AbaDoChat) : "roteiro";
}

/** `chat_flows.status`. */
export type SituacaoDoChat = "draft" | "published" | "paused";

export const ROTULO_DA_SITUACAO: Record<SituacaoDoChat, string> = {
  draft: "Rascunho",
  published: "No ar",
  paused: "Pausado",
};

/** Números dos últimos 7 dias de um chat. `null` até o PR 10 (a lista mostra "—"). */
export type NumerosDoChat = { conversas: number; qualificados: number; ultimaConversa: string | null };

/** Uma linha de "Seus chats" (`GET /api/chat-do-site`). */
export type ResumoDoChat = {
  id: string;
  publicId: string;
  nome: string;
  situacao: SituacaoDoChat;
  /** `null` = nunca publicado. */
  versaoPublicada: number | null;
  dominios: string[];
  /** Blocos `pergunta` do rascunho. */
  perguntas: number;
  /** Finais `desqualificado` do rascunho. */
  finaisDesqualificados: number;
  criadoEm: string;
  atualizadoEm: string;
  numeros: NumerosDoChat | null;
};

/** O chat inteiro, para o editor (`GET /api/chat-do-site/[id]`). */
export type ChatDoPainel = {
  id: string;
  publicId: string;
  nome: string;
  situacao: SituacaoDoChat;
  versaoPublicada: number | null;
  /** Trava otimista: todo `PATCH` manda o `rev` que leu. */
  rev: number;
  rascunho: ChatFlow;
  aparencia: Aparencia;
  ajustes: Ajustes;
  dominios: string[];
  campaignId: string | null;
  criadoEm: string;
  atualizadoEm: string;
};

export type RespostaDaListaDeChats = { chats: ResumoDoChat[] };
export type RespostaDoChat = { chat: ChatDoPainel; pendencias: Pendencia[] };
export type CorpoDoNovoChat = { modelo: ChaveDoModelo; nome?: string };
export type RespostaDoNovoChat = { id: string };

/** Corpo do `PATCH`: `rev` e pelo menos um pedaço. `pausado` só alterna `published` ↔ `paused`. */
export type CorpoDoPatchDoChat = {
  rev: number;
  nome?: string;
  rascunho?: ChatFlow;
  aparencia?: Aparencia;
  ajustes?: Ajustes;
  dominios?: string[];
  campaignId?: string | null;
  pausado?: boolean;
};
export type RespostaDoPatchDoChat = { rev: number };

export type CodigoDoErroDoChat = "chat_disabled" | "rev" | "nunca_publicado" | "publicado" | "limite";
/** Erro das rotas do painel. Os 401/403 de sessão e da vendedora saem em texto, como no resto do painel. */
export type ErroDoChat = { error: string; code?: CodigoDoErroDoChat; campo?: string };

export const TEXTO_DO_ERRO_DO_CHAT = {
  naoEncontrado: "Chat não encontrado.",
  rev: "Outra pessoa salvou antes. Recarregue pra ver a versão nova.",
  nuncaPublicado: "Publique o chat antes de pausar.",
  publicado: "Chat que já foi publicado não pode ser apagado. Pause o chat.",
  limite: `Você chegou ao limite de ${MAX_CHATS_POR_LOJA} chats. Apague um rascunho para criar outro.`,
} as const;

/** Nome que o chat ganha quando o `POST` vem sem `nome`. */
export const NOME_PADRAO: Record<ChaveDoModelo, string> = {
  "pre-atendimento-atacado": "Pré-atendimento atacado",
  simples: "Chat simples",
  "em-branco": "Chat novo",
};

/** Perguntas e finais que param. Tolera rascunho fora do formato: a lista nunca cai por causa de um chat. */
export function contagemDoRoteiro(bruto: unknown): { perguntas: number; finaisDesqualificados: number } {
  const nos = (bruto as { nodes?: unknown } | null)?.nodes;
  if (!Array.isArray(nos)) return { perguntas: 0, finaisDesqualificados: 0 };
  let perguntas = 0;
  let finaisDesqualificados = 0;
  for (const no of nos as { type?: unknown; result?: unknown }[]) {
    if (no?.type === "pergunta") perguntas++;
    if (no?.type === "fim" && no.result === "desqualificado") finaisDesqualificados++;
  }
  return { perguntas, finaisDesqualificados };
}

function textoDasPerguntas(n: number): string {
  if (n === 0) return "Sem perguntas";
  return n === 1 ? "1 pergunta" : `${n} perguntas`;
}

/** Linha de baixo do nome na lista: "5 perguntas · 3 finais desqualificados"; rascunho: "Rascunho · 7 perguntas". */
export function linhaDoChat(r: Pick<ResumoDoChat, "situacao" | "perguntas" | "finaisDesqualificados">): string {
  const perguntas = textoDasPerguntas(r.perguntas);
  if (r.situacao === "draft") return `Rascunho · ${perguntas.charAt(0).toLowerCase()}${perguntas.slice(1)}`;
  if (r.finaisDesqualificados === 0) return perguntas;
  const finais = r.finaisDesqualificados === 1 ? "1 final desqualificado" : `${r.finaisDesqualificados} finais desqualificados`;
  return `${perguntas} · ${finais}`;
}

/** Coluna "Instalado em": o primeiro site autorizado. */
export function instaladoEm(dominios: string[]): string {
  if (dominios.length === 0) return "ainda não instalado";
  return dominios.length === 1 ? dominios[0] : `${dominios[0]} e mais ${dominios.length - 1}`;
}

/** As quatro colunas de número. Sem números (até o PR 10), "—" em todas. */
export function numerosDaLinha(
  n: NumerosDoChat | null,
  agora: Date,
): { conversas: string; qualificados: string; passam: string; ultimaConversa: string } {
  if (!n) return { conversas: "—", qualificados: "—", passam: "—", ultimaConversa: "—" };
  return {
    conversas: numero(n.conversas),
    qualificados: numero(n.qualificados),
    passam: n.conversas > 0 ? `${Math.round((n.qualificados / n.conversas) * 100)}%` : "—",
    ultimaConversa: conferidoHa(n.ultimaConversa, agora) || "—",
  };
}

/** Linha de baixo do título no editor. */
export function situacaoNoCabecalho(c: Pick<ChatDoPainel, "situacao" | "dominios">): string {
  if (c.situacao === "draft") return "Rascunho · ainda não publicado";
  if (c.situacao === "paused") return "Pausado · o chat não abre nos sites";
  return c.dominios.length > 0 ? `No ar em ${instaladoEm(c.dominios)}` : "No ar · ainda não instalado";
}
```

```ts
// apps/web/src/lib/chat/id-publico.ts
import { randomBytes } from "node:crypto";

const ALFABETO = "abcdefghijklmnopqrstuvwxyz0123456789";
/** 252 = 7 × 36: byte de 252 a 255 é descartado, para as 36 letras saírem com a mesma chance. */
const TETO = 252;

/** `gw_` + 16 de `[a-z0-9]` (o CHECK de `chat_flows.public_id` e o `ID_PUBLICO_RE`). Só o servidor gera. */
export function gerarIdPublico(): string {
  let id = "";
  while (id.length < 16) {
    for (const b of randomBytes(24)) {
      if (b < TETO && id.length < 16) id += ALFABETO[b % 36];
    }
  }
  return `gw_${id}`;
}
```

- [ ] **Step 4: Rodar e ver passar**

Rodar os dois arquivos. Expected: 6 + 2 testes, PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/lib/chat/painel.ts apps/web/src/lib/chat/painel.test.ts apps/web/src/lib/chat/id-publico.ts apps/web/src/lib/chat/id-publico.test.ts
git commit -m "feat(chat): panel types, list texts and public id generator"
```

### Task 4: Validação do `PATCH`

**Files:**
- Create: `apps/web/src/lib/chat/painel-patch.ts`
- Test: `apps/web/src/lib/chat/painel-patch.test.ts`

**Interfaces:**
- Consome: `roteiroSchema`, `aparenciaSchema`, `ajustesSchema`, `AJUSTES_PADRAO`, `APARENCIA_PADRAO` (`lib/chat/schema.ts`); `normalizarDominio` (`lib/chat/dominios.ts`); `MODELOS` (só no teste); `MAX_DOMINIOS`, `NOME_MAX`, `CorpoDoPatchDoChat` (Task 3).
- Produz: `CORPO_MAX`, `TEXTO_DO_PATCH`, `LeituraDoPatch`, `lerPatchDoChat(bruto: unknown): LeituraDoPatch`, `linkDoDestino(patch: CorpoDoPatchDoChat): string | null`.

Puro: o que depende do banco (campanha e link do destino serem da loja) fica para a rota (Task 8). O envelope é estrito: chave desconhecida, `status` inclusive, é 400. O `campo` do erro é o caminho do zod prefixado pelo pedaço (`rascunho.nodes.1.type`, `aparencia.cores.topo`), como o `campoDo` do Link da bio. `trackedLinkId` vazio passa (o PR 2 aceita destino `grupo` sem link no rascunho); preenchido tem de ser uuid antes de virar consulta, senão o Postgres daria `22P02` (500).

- [ ] **Step 1: Escrever o teste**

```ts
// apps/web/src/lib/chat/painel-patch.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";

import { MODELOS } from "@/lib/chat/modelos";
import { AJUSTES_PADRAO, APARENCIA_PADRAO } from "@/lib/chat/schema";

import { lerPatchDoChat, linkDoDestino, TEXTO_DO_PATCH } from "./painel-patch";

const CAMPANHA = "3f0c9a2e-1b4d-4c6e-8a7f-0d1e2f3a4b5c";
const LINK = "7a6b5c4d-3e2f-4a1b-9c8d-7e6f5a4b3c2d";
const roteiro = () => JSON.parse(JSON.stringify(MODELOS[0].roteiro));

test("aceita cada pedaço e devolve só o que veio", () => {
  const r = lerPatchDoChat({ rev: 3, nome: "  Chat da Loja Exemplo  " });
  assert.deepEqual(r, { ok: true, patch: { rev: 3, nome: "Chat da Loja Exemplo" } });
  const tudo = lerPatchDoChat({
    rev: 1,
    rascunho: roteiro(),
    aparencia: APARENCIA_PADRAO,
    ajustes: AJUSTES_PADRAO,
    dominios: ["https://www.Loja-Exemplo.com.br/comprar", "loja-exemplo.com.br", "www.loja-exemplo.com.br"],
    campaignId: CAMPANHA,
    pausado: true,
  });
  assert.ok(tudo.ok);
  assert.deepEqual(tudo.patch.rascunho, roteiro());
  assert.deepEqual(tudo.patch.dominios, ["www.loja-exemplo.com.br", "loja-exemplo.com.br"]);
  assert.equal(tudo.patch.campaignId, CAMPANHA);
  assert.equal(tudo.patch.pausado, true);
});

test("aparência e ajustes parciais saem com os padrões", () => {
  const r = lerPatchDoChat({ rev: 1, aparencia: { nome: "Loja Exemplo" }, ajustes: {} });
  assert.ok(r.ok);
  assert.deepEqual(r.patch.aparencia, { ...APARENCIA_PADRAO, nome: "Loja Exemplo" });
  assert.deepEqual(r.patch.ajustes, AJUSTES_PADRAO);
});

test("envelope: rev, chave desconhecida, JSON que não é objeto e corpo sem pedaço", () => {
  assert.deepEqual(lerPatchDoChat(undefined), { ok: false, error: TEXTO_DO_PATCH.corpo, campo: "corpo" });
  assert.deepEqual(lerPatchDoChat({ nome: "x" }), { ok: false, error: TEXTO_DO_PATCH.corpo, campo: "rev" });
  assert.deepEqual(lerPatchDoChat({ rev: 0, nome: "x" }), { ok: false, error: TEXTO_DO_PATCH.corpo, campo: "rev" });
  assert.deepEqual(lerPatchDoChat({ rev: 1.5, nome: "x" }), { ok: false, error: TEXTO_DO_PATCH.corpo, campo: "rev" });
  assert.equal((lerPatchDoChat({ rev: 1, status: "published" }) as { ok: false }).ok, false);
  assert.deepEqual(lerPatchDoChat({ rev: 1 }), { ok: false, error: TEXTO_DO_PATCH.vazio, campo: "corpo" });
});

test("nome: aparado, de 1 a 80", () => {
  assert.deepEqual(lerPatchDoChat({ rev: 1, nome: "   " }), { ok: false, error: TEXTO_DO_PATCH.nome, campo: "nome" });
  assert.deepEqual(lerPatchDoChat({ rev: 1, nome: "x".repeat(81) }), { ok: false, error: TEXTO_DO_PATCH.nome, campo: "nome" });
  assert.ok(lerPatchDoChat({ rev: 1, nome: "x".repeat(80) }).ok);
});

test("rascunho fora da forma: 400 com o caminho dentro do rascunho", () => {
  const r = roteiro();
  r.nodes[1].type = "inventado";
  const lido = lerPatchDoChat({ rev: 1, rascunho: r });
  assert.equal(lido.ok, false);
  assert.match((lido as { campo: string }).campo, /^rascunho\.nodes\.1/);
  assert.equal((lerPatchDoChat({ rev: 1, rascunho: "x" }) as { campo: string }).campo, "rascunho");
});

test("aparência e ajustes fora da forma: o caminho do campo", () => {
  assert.equal((lerPatchDoChat({ rev: 1, aparencia: { cores: { topo: "azul" } } }) as { campo: string }).campo, "aparencia.cores.topo");
  assert.equal((lerPatchDoChat({ rev: 1, ajustes: { destino: { tipo: "pombo" } } }) as { campo: string }).campo, "ajustes.destino.tipo");
});

test("destino grupo: link vazio passa (rascunho); preenchido tem de ser uuid", () => {
  const grupo = (trackedLinkId: string) => ({ rev: 1, ajustes: { ...AJUSTES_PADRAO, destino: { tipo: "grupo", trackedLinkId } } });
  const vazio = lerPatchDoChat(grupo(""));
  assert.ok(vazio.ok);
  assert.equal(linkDoDestino(vazio.patch), null);
  const certo = lerPatchDoChat(grupo(LINK));
  assert.ok(certo.ok);
  assert.equal(linkDoDestino(certo.patch), LINK);
  assert.deepEqual(lerPatchDoChat(grupo("nao-e-uuid")), { ok: false, error: TEXTO_DO_PATCH.link, campo: "ajustes.destino.trackedLinkId" });
  assert.equal(linkDoDestino({ rev: 1, ajustes: { ...AJUSTES_PADRAO, destino: { tipo: "mensagem" } } }), null);
});

test("sites: um inválido recusa tudo; host do Girumo não entra; repetidos contam uma vez; no máximo 10", () => {
  assert.deepEqual(lerPatchDoChat({ rev: 1, dominios: ["loja-exemplo.com.br", "não é site"] }), {
    ok: false,
    error: TEXTO_DO_PATCH.dominio,
    campo: "dominios.1",
  });
  assert.equal((lerPatchDoChat({ rev: 1, dominios: ["www.girumo.com.br"] }) as { campo: string }).campo, "dominios.0");
  assert.equal((lerPatchDoChat({ rev: 1, dominios: ["loja-exemplo.vercel.app"] }) as { campo: string }).campo, "dominios.0");
  const onze = Array.from({ length: 11 }, (_, i) => `s${i}.loja-exemplo.com.br`);
  assert.deepEqual(lerPatchDoChat({ rev: 1, dominios: onze }), { ok: false, error: TEXTO_DO_PATCH.dominios, campo: "dominios" });
  const dezComRepetido = [...onze.slice(0, 10), "S0.loja-exemplo.com.br"];
  assert.equal((lerPatchDoChat({ rev: 1, dominios: dezComRepetido }) as { ok: true; patch: { dominios: string[] } }).patch.dominios.length, 10);
  assert.deepEqual((lerPatchDoChat({ rev: 1, dominios: [] }) as { ok: true; patch: { dominios: string[] } }).patch.dominios, []);
});

test("campanha: uuid ou null", () => {
  assert.deepEqual((lerPatchDoChat({ rev: 1, campaignId: null }) as { ok: true; patch: unknown }).patch, { rev: 1, campaignId: null });
  assert.deepEqual(lerPatchDoChat({ rev: 1, campaignId: "1" }), { ok: false, error: TEXTO_DO_PATCH.campanha, campo: "campaignId" });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Rodar `src/lib/chat/painel-patch.test.ts`. Expected: FAIL, `Cannot find module './painel-patch'`.

- [ ] **Step 3: Implementar**

```ts
// apps/web/src/lib/chat/painel-patch.ts
import { z } from "zod";

import { normalizarDominio } from "@/lib/chat/dominios";
import { MAX_DOMINIOS, NOME_MAX, type CorpoDoPatchDoChat } from "@/lib/chat/painel";
import { ajustesSchema, aparenciaSchema, roteiroSchema } from "@/lib/chat/schema";
import type { Ajustes, Aparencia, ChatFlow } from "@/lib/chat/tipos";

/** Teto do corpo do `PATCH`, lido como texto antes do parse. O roteiro sozinho vai até 128 KB na forma. */
export const CORPO_MAX = 256 * 1024;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Envelope: cada pedaço é validado à parte, para o `campo` sair com o caminho dele ("rascunho.nodes.2.text"). */
const envelope = z.strictObject({
  // `chat_flows.rev` é integer e a store grava `rev + 1`.
  rev: z.number().int().positive().max(2147483646),
  nome: z.string().optional(),
  rascunho: z.unknown().optional(),
  aparencia: z.unknown().optional(),
  ajustes: z.unknown().optional(),
  dominios: z.array(z.string().max(300)).max(50).optional(),
  campaignId: z.string().nullable().optional(),
  pausado: z.boolean().optional(),
});

export const TEXTO_DO_PATCH = {
  corpo: "Pedido inválido.",
  vazio: "Nada para salvar.",
  nome: `O nome vai de 1 a ${NOME_MAX} caracteres.`,
  dominio: "Endereço de site inválido. Use só o domínio, como loja-exemplo.com.br.",
  dominios: `No máximo ${MAX_DOMINIOS} sites.`,
  campanha: "Campanha não encontrada.",
  link: "Link de campanha não encontrado.",
} as const;

export type LeituraDoPatch =
  | { ok: true; patch: CorpoDoPatchDoChat }
  | { ok: false; error: string; campo: string };

function caminho(raiz: string, e: z.ZodError): string {
  const resto = e.issues[0]?.path.map(String).join(".");
  return resto ? `${raiz}.${resto}` : raiz;
}

function recusa(error: string, campo: string): LeituraDoPatch {
  return { ok: false, error, campo };
}

/**
 * O corpo do `PATCH /api/chat-do-site/[id]`, validado pedaço a pedaço com os schemas do PR 2. O rascunho
 * passa se a FORMA passa, mesmo com pendência (quem barra pendência é o publicar, PR 8). Sites:
 * `normalizarDominio` em cada um, sem repetição, no máximo 10; um inválido recusa o pedido inteiro.
 * O que depende do banco (campanha e link do destino da loja) fica para a rota.
 */
export function lerPatchDoChat(bruto: unknown): LeituraDoPatch {
  const env = envelope.safeParse(bruto);
  if (!env.success) return recusa(TEXTO_DO_PATCH.corpo, env.error.issues[0]?.path.map(String).join(".") || "corpo");
  const e = env.data;
  const patch: CorpoDoPatchDoChat = { rev: e.rev };

  if (e.nome !== undefined) {
    const nome = e.nome.trim();
    if (nome.length < 1 || nome.length > NOME_MAX) return recusa(TEXTO_DO_PATCH.nome, "nome");
    patch.nome = nome;
  }
  if (e.rascunho !== undefined) {
    const r = roteiroSchema.safeParse(e.rascunho);
    if (!r.success) return recusa(r.error.issues[0]?.message ?? TEXTO_DO_PATCH.corpo, caminho("rascunho", r.error));
    patch.rascunho = r.data as ChatFlow;
  }
  if (e.aparencia !== undefined) {
    const a = aparenciaSchema.safeParse(e.aparencia);
    if (!a.success) return recusa(a.error.issues[0]?.message ?? TEXTO_DO_PATCH.corpo, caminho("aparencia", a.error));
    patch.aparencia = a.data as Aparencia;
  }
  if (e.ajustes !== undefined) {
    const a = ajustesSchema.safeParse(e.ajustes);
    if (!a.success) return recusa(a.error.issues[0]?.message ?? TEXTO_DO_PATCH.corpo, caminho("ajustes", a.error));
    const ajustes = a.data as Ajustes;
    // Vazio é "ainda não escolheu" (o rascunho aceita); preenchido tem de ser uuid antes de ir ao banco.
    if (ajustes.destino.tipo === "grupo" && ajustes.destino.trackedLinkId !== "" && !UUID.test(ajustes.destino.trackedLinkId)) {
      return recusa(TEXTO_DO_PATCH.link, "ajustes.destino.trackedLinkId");
    }
    patch.ajustes = ajustes;
  }
  if (e.dominios !== undefined) {
    const dominios: string[] = [];
    for (const [i, bruto] of e.dominios.entries()) {
      const host = normalizarDominio(bruto);
      if (!host) return recusa(TEXTO_DO_PATCH.dominio, `dominios.${i}`);
      if (!dominios.includes(host)) dominios.push(host);
    }
    if (dominios.length > MAX_DOMINIOS) return recusa(TEXTO_DO_PATCH.dominios, "dominios");
    patch.dominios = dominios;
  }
  if (e.campaignId !== undefined) {
    if (e.campaignId !== null && !UUID.test(e.campaignId)) return recusa(TEXTO_DO_PATCH.campanha, "campaignId");
    patch.campaignId = e.campaignId;
  }
  if (e.pausado !== undefined) patch.pausado = e.pausado;

  if (Object.keys(patch).length === 1) return recusa(TEXTO_DO_PATCH.vazio, "corpo");
  return { ok: true, patch };
}

/** Link do destino `grupo` que a rota precisa conferir no banco; `null` quando não há o que conferir. */
export function linkDoDestino(patch: CorpoDoPatchDoChat): string | null {
  const d = patch.ajustes?.destino;
  return d?.tipo === "grupo" && d.trackedLinkId !== "" ? d.trackedLinkId : null;
}
```

- [ ] **Step 4: Rodar e ver passar**

Rodar `src/lib/chat/painel-patch.test.ts`. Expected: 9 testes, PASS. Se o caminho de um erro de forma vier diferente (`aparencia.cores.topo`, `ajustes.destino.tipo`), é o zod do `schema.ts` do PR 2 reportando outro `path`: ajustar a asserção ao caminho que o schema real devolve, não o código.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/lib/chat/painel-patch.ts apps/web/src/lib/chat/painel-patch.test.ts
git commit -m "feat(chat): validate the panel PATCH body piece by piece"
```


### Task 5: Store do painel em `chat-flows.ts`

**Files:**
- Modify: `apps/web/src/lib/stores/chat-flows.ts`
- Test: `apps/web/src/lib/stores/chat-flows-painel.test.ts`

**Interfaces:**
- Consome: o que o PR 3 já pôs no arquivo (`CHATS`, `getSupabaseAdmin`, os imports de `schema.ts` e `tipos.ts`); `gerarIdPublico`, `contagemDoRoteiro`, `MAX_CHATS_POR_LOJA`, `ChatDoPainel`, `ResumoDoChat`, `SituacaoDoChat` (Task 3); `AJUSTES_PADRAO` (PR 2).
- Produz:
  - `listarChats(tenantId: string): Promise<ResumoDoChat[]>`
  - `contarChats(tenantId: string): Promise<number>`
  - `criarChat(tenantId: string, n: { nome: string; roteiro: ChatFlow; criadoPor: string | null }): Promise<{ id: string; publicId: string }>`
  - `chatDaLoja(tenantId: string, id: string): Promise<ChatDoPainel | null>`
  - `type MudancaDoChat = { nome?; rascunho?; aparencia?; ajustes?; dominios?; campaignId?; situacao?: "published" | "paused" }`
  - `salvarChat(tenantId: string, id: string, rev: number, m: MudancaDoChat): Promise<{ ok: true; rev: number } | { ok: false }>`
  - `excluirChat(tenantId: string, id: string): Promise<boolean>`

Todas com `.eq("tenant_id", tenantId)`. `publicarChat` é do PR 8 e entra neste mesmo arquivo, no mesmo estilo (`rev` conferido antes da RPC). A trava de `rev` e as condições de situação e de exclusão vão no próprio comando: a rota confere antes para dar a mensagem certa, e o comando condicional fecha a corrida. Mapeamento: a lista não lê `appearance` nem `settings`; o editor lê tudo e passa aparência e ajustes pelos schemas do PR 2 (fora do formato cai no padrão). Rascunho fora da forma é erro com o id no log, e não um roteiro vazio que o próximo salvar gravaria por cima.

- [ ] **Step 1: Escrever o teste**

```ts
// apps/web/src/lib/stores/chat-flows-painel.test.ts
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import { MODELOS } from "@/lib/chat/modelos";
import { AJUSTES_PADRAO, APARENCIA_PADRAO, ID_PUBLICO_RE } from "@/lib/chat/schema";

import type * as Store from "./chat-flows";

/** PostgREST falso: a query é a de produção, só a rede é trocada. Dados inventados (repo público). */

type Pedido = { metodo: string; url: URL; prefer: string; corpo: unknown };
type Resposta = { status: number; corpo?: unknown; contentRange?: string };
const pedidos: Pedido[] = [];
let responder: (p: Pedido) => Resposta = () => ({ status: 500, corpo: { message: "sem resposta" } });

const postgrest = createServer((req, res) => {
  const partes: Buffer[] = [];
  req.on("data", (p: Buffer) => partes.push(p));
  req.on("end", () => {
    const texto = Buffer.concat(partes).toString();
    const p = {
      metodo: req.method ?? "",
      url: new URL(req.url ?? "/", "http://postgrest.falso"),
      prefer: String(req.headers.prefer ?? ""),
      corpo: texto ? JSON.parse(texto) : undefined,
    };
    pedidos.push(p);
    const r = responder(p);
    res.statusCode = r.status;
    res.setHeader("Content-Type", "application/json");
    if (r.contentRange) res.setHeader("Content-Range", r.contentRange);
    res.end(r.corpo === undefined ? undefined : JSON.stringify(r.corpo));
  });
});

let store: typeof Store;

before(async () => {
  await new Promise<void>((pronto) => postgrest.listen(0, "127.0.0.1", pronto));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(postgrest.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
  store = await import("./chat-flows");
});

after(() => {
  postgrest.close();
});

beforeEach(() => {
  pedidos.length = 0;
});

const LOJA = "0b7e2d4c-1a3f-4e5d-9c8b-7a6f5e4d3c2b";
const CHAT = "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a";
const roteiro = () => JSON.parse(JSON.stringify(MODELOS[0].roteiro));

const LINHA = {
  id: CHAT,
  public_id: "gw_abcdefgh12345678",
  name: "Chat da Loja Exemplo",
  status: "published",
  draft: roteiro(),
  published_version: 2,
  appearance: { nome: "Loja Exemplo" },
  settings: { destino: { tipo: "whatsapp", numero: "+5511900000000" } },
  allowed_domains: ["loja-exemplo.com.br"],
  campaign_id: null,
  rev: 7,
  created_at: "2026-12-01T12:00:00.000Z",
  updated_at: "2026-12-02T12:00:00.000Z",
};

/** O filtro `chave=op.valor` da URL. */
const filtro = (p: Pedido, chave: string) => p.url.searchParams.getAll(chave);

test("listarChats: só a loja, do mais novo ao mais velho, com a contagem do rascunho e numeros null", async () => {
  responder = () => ({ status: 200, corpo: [{ ...LINHA, appearance: undefined, settings: undefined }] });
  const chats = await store.listarChats(LOJA);
  const [p] = pedidos;
  assert.equal(p.metodo, "GET");
  assert.equal(p.url.pathname, "/rest/v1/chat_flows");
  assert.deepEqual(filtro(p, "tenant_id"), [`eq.${LOJA}`]);
  assert.equal(p.url.searchParams.get("order"), "created_at.desc");
  assert.equal(p.url.searchParams.get("limit"), "20");
  assert.doesNotMatch(p.url.searchParams.get("select") ?? "", /settings|appearance/);
  assert.deepEqual(chats, [
    {
      id: CHAT,
      publicId: "gw_abcdefgh12345678",
      nome: "Chat da Loja Exemplo",
      situacao: "published",
      versaoPublicada: 2,
      dominios: ["loja-exemplo.com.br"],
      perguntas: MODELOS[0].roteiro.nodes.filter((n) => n.type === "pergunta").length,
      finaisDesqualificados: MODELOS[0].roteiro.nodes.filter((n) => n.type === "fim" && n.result === "desqualificado").length,
      criadoEm: "2026-12-01T12:00:00.000Z",
      atualizadoEm: "2026-12-02T12:00:00.000Z",
      numeros: null,
    },
  ]);
});

test("contarChats: HEAD com count exato, filtrado pela loja", async () => {
  responder = () => ({ status: 200, contentRange: "*/3" });
  assert.equal(await store.contarChats(LOJA), 3);
  const [p] = pedidos;
  assert.equal(p.metodo, "HEAD");
  assert.deepEqual(filtro(p, "tenant_id"), [`eq.${LOJA}`]);
  assert.match(p.prefer, /count=exact/);
});

test("criarChat: rascunho com id público novo, aparência e ajustes padrão e o autor", async () => {
  responder = (p) => ({ status: 201, corpo: { id: CHAT, public_id: (p.corpo as { public_id: string }).public_id } });
  const criado = await store.criarChat(LOJA, { nome: "Chat novo", roteiro: roteiro(), criadoPor: "usuario-1" });
  const [p] = pedidos;
  assert.equal(p.metodo, "POST");
  const corpo = p.corpo as Record<string, unknown>;
  assert.equal(corpo.tenant_id, LOJA);
  assert.match(corpo.public_id as string, ID_PUBLICO_RE);
  assert.equal(corpo.status, "draft");
  assert.equal(corpo.name, "Chat novo");
  assert.deepEqual(corpo.draft, roteiro());
  assert.deepEqual(corpo.appearance, APARENCIA_PADRAO);
  assert.deepEqual(corpo.settings, AJUSTES_PADRAO);
  assert.equal(corpo.created_by, "usuario-1");
  assert.deepEqual(criado, { id: CHAT, publicId: corpo.public_id });
});

test("criarChat: colisão no id público gera outro; outro 23505 sobe", async () => {
  let vez = 0;
  responder = (p) =>
    ++vez === 1
      ? { status: 409, corpo: { code: "23505", message: 'duplicate key value violates unique constraint "chat_flows_public_id_key"' } }
      : { status: 201, corpo: { id: CHAT, public_id: (p.corpo as { public_id: string }).public_id } };
  const criado = await store.criarChat(LOJA, { nome: "Chat novo", roteiro: roteiro(), criadoPor: null });
  assert.equal(pedidos.length, 2);
  const [a, b] = pedidos.map((p) => (p.corpo as { public_id: string }).public_id);
  assert.notEqual(a, b);
  assert.equal(criado.publicId, b);

  responder = () => ({ status: 409, corpo: { code: "23505", message: 'duplicate key value violates unique constraint "chat_flows_pkey"' } });
  await assert.rejects(store.criarChat(LOJA, { nome: "x", roteiro: roteiro(), criadoPor: null }), /chat_flows_pkey/);

  pedidos.length = 0;
  responder = () => ({ status: 409, corpo: { code: "23505", message: "chat_flows_public_id_key" } });
  await assert.rejects(store.criarChat(LOJA, { nome: "x", roteiro: roteiro(), criadoPor: null }), /5 colisões/);
  assert.equal(pedidos.length, 5);
});

test("chatDaLoja: filtra loja e id e mapeia a linha; aparência e ajustes com os padrões", async () => {
  responder = () => ({ status: 200, corpo: [LINHA] });
  const chat = await store.chatDaLoja(LOJA, CHAT);
  const [p] = pedidos;
  assert.deepEqual(filtro(p, "tenant_id"), [`eq.${LOJA}`]);
  assert.deepEqual(filtro(p, "id"), [`eq.${CHAT}`]);
  assert.deepEqual(chat, {
    id: CHAT,
    publicId: "gw_abcdefgh12345678",
    nome: "Chat da Loja Exemplo",
    situacao: "published",
    versaoPublicada: 2,
    rev: 7,
    rascunho: roteiro(),
    aparencia: { ...APARENCIA_PADRAO, nome: "Loja Exemplo" },
    ajustes: { ...AJUSTES_PADRAO, destino: { tipo: "whatsapp", numero: "+5511900000000" } },
    dominios: ["loja-exemplo.com.br"],
    campaignId: null,
    criadoEm: "2026-12-01T12:00:00.000Z",
    atualizadoEm: "2026-12-02T12:00:00.000Z",
  });
});

test("chatDaLoja: outra loja ou id que não existe → null; aparência fora do formato cai no padrão; rascunho fora do formato é erro", async () => {
  responder = () => ({ status: 200, corpo: [] });
  assert.equal(await store.chatDaLoja(LOJA, CHAT), null);
  responder = () => ({ status: 200, corpo: [{ ...LINHA, appearance: { cores: { topo: "azul" } }, settings: "x" }] });
  const chat = await store.chatDaLoja(LOJA, CHAT);
  assert.deepEqual(chat?.aparencia, APARENCIA_PADRAO);
  assert.deepEqual(chat?.ajustes, AJUSTES_PADRAO);
  responder = () => ({ status: 200, corpo: [{ ...LINHA, draft: { v: 2 } }] });
  await assert.rejects(store.chatDaLoja(LOJA, CHAT), new RegExp(`rascunho fora do formato: chat ${CHAT}`));
});

test("salvarChat: UPDATE com loja, id e rev lido; grava rev + 1 e só as colunas que vieram", async () => {
  responder = () => ({ status: 200, corpo: [{ rev: 8 }] });
  const r = await store.salvarChat(LOJA, CHAT, 7, { nome: "Novo nome", dominios: ["loja-exemplo.com.br"], campaignId: null });
  assert.deepEqual(r, { ok: true, rev: 8 });
  const [p] = pedidos;
  assert.equal(p.metodo, "PATCH");
  assert.deepEqual(filtro(p, "tenant_id"), [`eq.${LOJA}`]);
  assert.deepEqual(filtro(p, "id"), [`eq.${CHAT}`]);
  assert.deepEqual(filtro(p, "rev"), ["eq.7"]);
  assert.deepEqual(filtro(p, "published_version"), []);
  const corpo = p.corpo as Record<string, unknown>;
  assert.deepEqual(Object.keys(corpo).sort(), ["allowed_domains", "campaign_id", "name", "rev", "updated_at"]);
  assert.equal(corpo.rev, 8);
});

test("salvarChat: rev velho (nenhuma linha) → ok false; mudar a situação exige versão publicada no comando", async () => {
  responder = () => ({ status: 200, corpo: [] });
  assert.deepEqual(await store.salvarChat(LOJA, CHAT, 6, { nome: "x" }), { ok: false });
  pedidos.length = 0;
  responder = () => ({ status: 200, corpo: [{ rev: 8 }] });
  await store.salvarChat(LOJA, CHAT, 7, { situacao: "paused" });
  const [p] = pedidos;
  assert.deepEqual(filtro(p, "published_version"), ["not.is.null"]);
  assert.equal((p.corpo as Record<string, unknown>).status, "paused");
});

test("excluirChat: DELETE só de rascunho nunca publicado, da loja", async () => {
  responder = () => ({ status: 200, corpo: [{ id: CHAT }] });
  assert.equal(await store.excluirChat(LOJA, CHAT), true);
  const [p] = pedidos;
  assert.equal(p.metodo, "DELETE");
  assert.deepEqual(filtro(p, "tenant_id"), [`eq.${LOJA}`]);
  assert.deepEqual(filtro(p, "id"), [`eq.${CHAT}`]);
  assert.deepEqual(filtro(p, "status"), ["eq.draft"]);
  assert.deepEqual(filtro(p, "published_version"), ["is.null"]);
  responder = () => ({ status: 200, corpo: [] });
  assert.equal(await store.excluirChat(LOJA, CHAT), false);
});

test("erro do banco sobe com a mensagem", async () => {
  responder = () => ({ status: 500, corpo: { message: "banco fora" } });
  await assert.rejects(store.listarChats(LOJA), /banco fora/);
  await assert.rejects(store.chatDaLoja(LOJA, CHAT), /banco fora/);
  await assert.rejects(store.salvarChat(LOJA, CHAT, 1, { nome: "x" }), /banco fora/);
  await assert.rejects(store.excluirChat(LOJA, CHAT), /banco fora/);
});
```

- [ ] **Step 2: Rodar e ver falhar**

Rodar `src/lib/stores/chat-flows-painel.test.ts`. Expected: FAIL, `store.listarChats is not a function`.

- [ ] **Step 3: Implementar**

Imports no topo de `apps/web/src/lib/stores/chat-flows.ts`. A linha do PR 3 que importa de `@/lib/chat/schema` ganha `AJUSTES_PADRAO`, e entram duas linhas:

```ts
import { gerarIdPublico } from "@/lib/chat/id-publico";
import { contagemDoRoteiro, MAX_CHATS_POR_LOJA, type ChatDoPainel, type ResumoDoChat, type SituacaoDoChat } from "@/lib/chat/painel";
import { AJUSTES_PADRAO, APARENCIA_PADRAO, ID_PUBLICO_RE, ajustesSchema, aparenciaSchema, roteiroSchema } from "@/lib/chat/schema";
```

(o import de tipos do PR 3, `import type { Ajustes, Aparencia, ChatFlow } from "@/lib/chat/tipos";`, já cobre o que o bloco usa). No fim do arquivo, depois de `esquecerChat`:

```ts
// ---------------------------------------------------------------- painel (PR 7)

const COLUNAS_DA_LISTA = "id, public_id, name, status, draft, published_version, allowed_domains, created_at, updated_at";
const COLUNAS_DO_PAINEL =
  "id, public_id, name, status, draft, published_version, appearance, settings, allowed_domains, campaign_id, rev, created_at, updated_at";
const UNIQUE_VIOLATION = "23505";
/** Inserts antes de desistir do id público. Com 36^16 ids, a segunda tentativa já é teoria. */
const TENTATIVAS_DE_ID = 5;

type LinhaDoPainel = {
  id: string;
  public_id: string;
  name: string;
  status: SituacaoDoChat;
  draft: unknown;
  published_version: number | null;
  appearance?: unknown;
  settings?: unknown;
  allowed_domains: string[] | null;
  campaign_id?: string | null;
  rev?: number;
  created_at: string;
  updated_at: string;
};

function paraResumo(l: LinhaDoPainel): ResumoDoChat {
  return {
    id: l.id,
    publicId: l.public_id,
    nome: l.name,
    situacao: l.status,
    versaoPublicada: l.published_version,
    dominios: l.allowed_domains ?? [],
    ...contagemDoRoteiro(l.draft),
    criadoEm: l.created_at,
    atualizadoEm: l.updated_at,
    numeros: null,
  };
}

/**
 * Rascunho fora da forma não abre o editor: o `PATCH` só grava o que passa no `roteiroSchema`, então isso
 * só acontece se a forma apertar depois. Erro com o id no log, nunca um roteiro vazio que o salvar gravaria.
 */
function paraChatDoPainel(l: LinhaDoPainel): ChatDoPainel {
  const rascunho = roteiroSchema.safeParse(l.draft);
  if (!rascunho.success) throw new Error(`rascunho fora do formato: chat ${l.id}`);
  const aparencia = aparenciaSchema.safeParse(l.appearance ?? {});
  const ajustes = ajustesSchema.safeParse(l.settings ?? {});
  return {
    id: l.id,
    publicId: l.public_id,
    nome: l.name,
    situacao: l.status,
    versaoPublicada: l.published_version,
    rev: l.rev ?? 1,
    rascunho: rascunho.data as ChatFlow,
    // Fora do formato cai no padrão: o painel mostra o padrão e o próximo salvar conserta.
    aparencia: (aparencia.success ? aparencia.data : APARENCIA_PADRAO) as Aparencia,
    ajustes: (ajustes.success ? ajustes.data : AJUSTES_PADRAO) as Ajustes,
    dominios: l.allowed_domains ?? [],
    campaignId: l.campaign_id ?? null,
    criadoEm: l.created_at,
    atualizadoEm: l.updated_at,
  };
}

/** "Seus chats": os da loja, do mais novo para o mais velho. `numeros` vem `null` (o PR 10 preenche). */
export async function listarChats(tenantId: string): Promise<ResumoDoChat[]> {
  const { data, error } = await getSupabaseAdmin()
    .from(CHATS)
    .select(COLUNAS_DA_LISTA)
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false })
    .limit(MAX_CHATS_POR_LOJA);
  if (error) throw new Error(error.message);
  return ((data ?? []) as LinhaDoPainel[]).map(paraResumo);
}

/** Quantos chats a loja tem (o teto de `MAX_CHATS_POR_LOJA` do `POST`). */
export async function contarChats(tenantId: string): Promise<number> {
  const { count, error } = await getSupabaseAdmin()
    .from(CHATS)
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", tenantId);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

/**
 * Rascunho novo. O id público nasce aqui; colisão no unique (`23505` em `chat_flows_public_id_key`) gera
 * outro. `roteiro` tem de ser uma cópia: `MODELOS[i].roteiro` é compartilhado (PR 2).
 */
export async function criarChat(
  tenantId: string,
  n: { nome: string; roteiro: ChatFlow; criadoPor: string | null },
): Promise<{ id: string; publicId: string }> {
  for (let i = 0; i < TENTATIVAS_DE_ID; i++) {
    const publicId = gerarIdPublico();
    const agora = new Date().toISOString();
    const { data, error } = await getSupabaseAdmin()
      .from(CHATS)
      .insert({
        tenant_id: tenantId,
        public_id: publicId,
        name: n.nome,
        status: "draft",
        draft: n.roteiro,
        appearance: APARENCIA_PADRAO,
        settings: AJUSTES_PADRAO,
        created_by: n.criadoPor,
        created_at: agora,
        updated_at: agora,
      })
      .select("id, public_id")
      .single();
    if (!error) {
      const l = data as { id: string; public_id: string };
      return { id: l.id, publicId: l.public_id };
    }
    if (error.code === UNIQUE_VIOLATION && `${error.message} ${error.details ?? ""}`.includes("chat_flows_public_id_key")) continue;
    throw new Error(error.message);
  }
  throw new Error(`id público: ${TENTATIVAS_DE_ID} colisões seguidas`);
}

/** O chat inteiro para o editor. `null` = não existe ou é de outra loja (a rota responde 404 nos dois). */
export async function chatDaLoja(tenantId: string, id: string): Promise<ChatDoPainel | null> {
  const { data, error } = await getSupabaseAdmin()
    .from(CHATS)
    .select(COLUNAS_DO_PAINEL)
    .eq("tenant_id", tenantId)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? paraChatDoPainel(data as LinhaDoPainel) : null;
}

/** O que o `PATCH` grava. `situacao` só `published` ↔ `paused` (a rota confere antes). */
export type MudancaDoChat = {
  nome?: string;
  rascunho?: ChatFlow;
  aparencia?: Aparencia;
  ajustes?: Ajustes;
  dominios?: string[];
  campaignId?: string | null;
  situacao?: "published" | "paused";
};

/**
 * Trava otimista: o `UPDATE` leva `rev=eq.<lido>` e grava `rev + 1`; nenhuma linha → `{ ok: false }`
 * (outra pessoa salvou, ou o chat sumiu). Mudar a situação leva também `published_version=not.is.null`:
 * chat nunca publicado não pausa nem "volta" para no ar, nem em corrida com a conferência da rota.
 */
export async function salvarChat(
  tenantId: string,
  id: string,
  rev: number,
  m: MudancaDoChat,
): Promise<{ ok: true; rev: number } | { ok: false }> {
  const campos: Record<string, unknown> = { rev: rev + 1, updated_at: new Date().toISOString() };
  if (m.nome !== undefined) campos.name = m.nome;
  if (m.rascunho !== undefined) campos.draft = m.rascunho;
  if (m.aparencia !== undefined) campos.appearance = m.aparencia;
  if (m.ajustes !== undefined) campos.settings = m.ajustes;
  if (m.dominios !== undefined) campos.allowed_domains = m.dominios;
  if (m.campaignId !== undefined) campos.campaign_id = m.campaignId;
  if (m.situacao !== undefined) campos.status = m.situacao;
  let q = getSupabaseAdmin().from(CHATS).update(campos).eq("tenant_id", tenantId).eq("id", id).eq("rev", rev);
  if (m.situacao !== undefined) q = q.not("published_version", "is", null);
  const { data, error } = await q.select("rev").maybeSingle();
  if (error) throw new Error(error.message);
  return data ? { ok: true, rev: (data as { rev: number }).rev } : { ok: false };
}

/**
 * Apaga só rascunho nunca publicado: o `DELETE` leva `status=eq.draft` e `published_version=is.null` no
 * próprio comando. Chat publicado tem versões e conversas (cascade) e cadastros apontando para elas.
 * `false` = nada apagado (sumiu, é de outra loja ou já foi publicado).
 */
export async function excluirChat(tenantId: string, id: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin()
    .from(CHATS)
    .delete()
    .eq("tenant_id", tenantId)
    .eq("id", id)
    .eq("status", "draft")
    .is("published_version", null)
    .select("id");
  if (error) throw new Error(error.message);
  return (data ?? []).length > 0;
}
```

- [ ] **Step 4: Rodar e ver passar**

Rodar `src/lib/stores/chat-flows-painel.test.ts`. Expected: 10 testes, PASS. Rodar também o teste da store do PR 3 (`src/lib/stores/chat-flows.test.ts`) para ver que nada do que já estava mudou. Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/lib/stores/chat-flows.ts apps/web/src/lib/stores/chat-flows-painel.test.ts
git commit -m "feat(chat): panel store with optimistic lock and draft-only delete"
```

### Task 6: Guarda das rotas e `GET /api/chat-do-site/status`

**Files:**
- Create: `apps/web/src/lib/chat/painel-api.ts`
- Create: `apps/web/src/app/api/chat-do-site/status/route.ts`
- Test: `apps/web/src/app/api/chat-do-site/status/route.test.ts`

**Interfaces:**
- Consome: `getRouteTenantContext`, `assertPermission`, `resposta`, `falhou`, `limiteDaLoja` (`lib/bio/painel-api.ts`), `getChatEnabled` (Task 1), `ErroDoChat` (Task 3), `servirRastreio` (`src/test/rastreio-painel-falso.ts`, no teste).
- Produz: `CHAT_DISABLED`; `idDoChat(id: string): boolean`; `recusa(error: string, status: number, extra?: Omit<ErroDoChat, "error">): Response`; `lojaDoChatNoPainel(req: Request, acao: "ler" | "editar", opcoes?: { exigirLigado?: boolean }): Promise<{ tenantId: string; userId: string | null } | Response>`; reexporta `resposta`, `falhou`, `limiteDaLoja`. Rota `GET /api/chat-do-site/status` → `200 { enabled: boolean }`.

Permissão (índice: "igual à do Link da bio"): ler é de quem o guard de módulo deixa passar (dono, administração, operação); escrever pede `campaign:edit`. A vendedora para antes, no mapa fechado de `lib/auth/modulos.ts`, que **não** ganha `/api/chat-do-site`: a `Response` lançada pelo contexto volta como está (texto `Área não liberada para o seu acesso.`). A liberação é conferida depois da sessão e antes de qualquer leitura de `chat_flows`. A rota `status` é a única que responde com o módulo desligado (molde `/api/rastreio/status`); como lê, o operador também pergunta (no Rastreio só dono e admin perguntam porque a rota é `settings:connection`).

- [ ] **Step 1: Escrever o teste da rota `status`**

```ts
// apps/web/src/app/api/chat-do-site/status/route.test.ts
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { MENSAGEM_BLOQUEIO } from "@/lib/auth/modulos";
import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { GET } from "./route";

/** O estado do módulo com o dono logado por Bearer contra um PostgREST de mentira. */

const chamadas: Chamada[] = [];
let papel = "owner";
let tabelas: Record<string, Resposta> = {};

const mundo = servirRastreio({ chamadas, papel: () => papel, tabelas: () => tabelas });

const comFlag = (ligado: boolean) => ({ "GET /rest/v1/tenant_settings": [{ chat_enabled: ligado }] });

beforeEach(() => {
  chamadas.length = 0;
  papel = "owner";
  tabelas = comFlag(true);
});

const pedir = () =>
  GET(new Request("http://girumo.test/api/chat-do-site/status", { headers: { authorization: "Bearer token-falso", "x-tenant-id": "loja-b" } }));

test("dono com a flag ligada", async () => {
  const r = await pedir();
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual(await r.json(), { enabled: true });
  assert.deepEqual(mundo.doBanco().map((c) => c.url.pathname), ["/rest/v1/tenant_settings"]);
});

test("flag desligada responde 200 enabled false (a única rota que responde desligada)", async () => {
  tabelas = comFlag(false);
  const r = await pedir();
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { enabled: false });
});

test("operador pergunta também", async () => {
  papel = "operator";
  assert.deepEqual(await (await pedir()).json(), { enabled: true });
});

test("vendedora recebe o 403 do mapa, sem consulta à loja", async () => {
  papel = "seller";
  const r = await pedir();
  assert.equal(r.status, 403);
  assert.equal(await r.text(), MENSAGEM_BLOQUEIO);
  assert.deepEqual(mundo.doBanco(), []);
});
```

- [ ] **Step 2: Rodar e ver falhar**

Rodar `src/app/api/chat-do-site/status/route.test.ts`. Expected: FAIL, `Cannot find module './route'`.

- [ ] **Step 3: A guarda**

```ts
// apps/web/src/lib/chat/painel-api.ts
import "server-only";

import { falhou, limiteDaLoja, resposta } from "@/lib/bio/painel-api";
import type { ErroDoChat } from "@/lib/chat/painel";
import { assertPermission } from "@/lib/permissions";
import { getRouteTenantContext } from "@/lib/route-tenant-context";
import { getChatEnabled } from "@/lib/stores/tenant-settings";

/**
 * O que as rotas `app/api/chat-do-site/*` repartem (PRs 7 a 10). `resposta`, `falhou` e `limiteDaLoja`
 * são os do Link da bio: JSON `no-store`, 500 com a mensagem nossa e o erro só no log, 429 por loja.
 */
export { falhou, limiteDaLoja, resposta };

/** O 403 do módulo desligado (molde `RASTREIO_DISABLED`). */
export const CHAT_DISABLED = {
  error: "O Chat do site não está liberado para esta loja.",
  code: "chat_disabled",
} as const satisfies ErroDoChat;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Id de chat bem formado. Fora disso a rota responde 404 sem consultar (o Postgres daria 22P02). */
export function idDoChat(id: string): boolean {
  return UUID.test(id);
}

export function recusa(error: string, status: number, extra: Omit<ErroDoChat, "error"> = {}): Response {
  return resposta({ error, ...extra } satisfies ErroDoChat, status);
}

/**
 * Sessão (Bearer do painel ou cookie), loja e liberação. A vendedora para antes, no guard de módulo do
 * `getTenantContext`: `/api/chat-do-site` não está em `lib/auth/modulos.ts`, e o mapa é fechado por
 * padrão. Ler é de quem o guard deixa passar (dono, administração, operação); escrever pede
 * `campaign:edit`, como o Link da bio. Loja sem `chat_enabled`: 403 `chat_disabled` antes de qualquer
 * leitura de chat; só a rota `status` passa `exigirLigado: false`.
 */
export async function lojaDoChatNoPainel(
  req: Request,
  acao: "ler" | "editar",
  opcoes: { exigirLigado?: boolean } = {},
): Promise<{ tenantId: string; userId: string | null } | Response> {
  try {
    const ctx = await getRouteTenantContext(req, { allowEngine: false });
    if (acao === "editar") {
      // `role` só é nulo para a engine, que `allowEngine: false` já recusou.
      if (!ctx.role) return new Response("Sem permissão para esta ação.", { status: 403 });
      assertPermission(ctx.role, "campaign:edit");
    }
    if ((opcoes.exigirLigado ?? true) && !(await getChatEnabled(ctx.tenantId))) return resposta(CHAT_DISABLED, 403);
    return { tenantId: ctx.tenantId, userId: ctx.authUserId };
  } catch (e) {
    if (e instanceof Response) return e;
    console.error(`[api/chat-do-site] sessão: ${(e as Error).message}`);
    return resposta({ error: "Não deu pra abrir o Chat do site." } satisfies ErroDoChat, 500);
  }
}
```

- [ ] **Step 4: A rota `status`**

```ts
// apps/web/src/app/api/chat-do-site/status/route.ts
import { falhou, lojaDoChatNoPainel, resposta } from "@/lib/chat/painel-api";
import { getChatEnabled } from "@/lib/stores/tenant-settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Se o módulo está liberado, para a casca do painel montar o menu. Responde também com ele desligado. */
export async function GET(req: Request): Promise<Response> {
  const loja = await lojaDoChatNoPainel(req, "ler", { exigirLigado: false });
  if (loja instanceof Response) return loja;
  try {
    return resposta({ enabled: await getChatEnabled(loja.tenantId) }, 200);
  } catch (e) {
    return falhou("api/chat-do-site/status", loja.tenantId, e, "Não deu para ler o estado do Chat do site.");
  }
}
```

- [ ] **Step 5: Rodar e ver passar**

Rodar `src/app/api/chat-do-site/status/route.test.ts`. Expected: 4 testes, PASS.

- [ ] **Step 6: Commit**

```powershell
git add apps/web/src/lib/chat/painel-api.ts apps/web/src/app/api/chat-do-site/status
git commit -m "feat(chat): panel route guard and module status route"
```

### Task 7: `GET` e `POST /api/chat-do-site`

**Files:**
- Create: `apps/web/src/app/api/chat-do-site/route.ts`
- Test: `apps/web/src/app/api/chat-do-site/route.test.ts`

**Interfaces:**
- Consome: `lojaDoChatNoPainel`, `recusa`, `resposta`, `falhou`, `limiteDaLoja` (Task 6); `listarChats`, `contarChats`, `criarChat` (Task 5); `MODELOS` (PR 2); `MAX_CHATS_POR_LOJA`, `NOME_MAX`, `NOME_PADRAO`, `TEXTO_DO_ERRO_DO_CHAT`, `RespostaDaListaDeChats`, `RespostaDoNovoChat` (Task 3); `TEXTO_DO_PATCH` (Task 4).
- Produz: `GET /api/chat-do-site` → `200 RespostaDaListaDeChats`; `POST /api/chat-do-site` `{ modelo, nome? }` → `201 { id }`, `400 { error, campo }` (`modelo`, `nome`, `corpo`), `409 { code: "limite" }`, `429`.

O rascunho nasce de uma cópia de `MODELOS[i].roteiro` (o objeto é compartilhado, PR 2). O teto de 20 chats é contado antes do insert; duas criações ao mesmo tempo podem passar de 20 por um, e o banco não trava isso (aceito: o teto é de arrumação, não de segurança).

- [ ] **Step 1: Escrever o teste**

```ts
// apps/web/src/app/api/chat-do-site/route.test.ts
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { MENSAGEM_BLOQUEIO } from "@/lib/auth/modulos";
import { MODELOS } from "@/lib/chat/modelos";
import { CHAT_DISABLED } from "@/lib/chat/painel-api";
import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { GET, POST } from "./route";

/** Lista e criação por modelo, com o dono logado por Bearer contra um PostgREST de mentira. Dados inventados. */

const chamadas: Chamada[] = [];
let papel = "owner";
let tabelas: Record<string, Resposta> = {};
const mundo = servirRastreio({ chamadas, papel: () => papel, tabelas: () => tabelas });

const CHAT = "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a";
const LINHA = {
  id: CHAT,
  public_id: "gw_abcdefgh12345678",
  name: "Chat da Loja Exemplo",
  status: "draft",
  draft: MODELOS[1].roteiro,
  published_version: null,
  allowed_domains: [],
  created_at: "2026-12-01T12:00:00.000Z",
  updated_at: "2026-12-01T12:00:00.000Z",
};

function mundoDaLoja(o: { ligado?: boolean; total?: number } = {}): Record<string, Resposta> {
  return {
    "GET /rest/v1/tenant_settings": [{ chat_enabled: o.ligado ?? true }],
    // Só a loja do pedido tem chat: outra loja vê lista vazia.
    "GET /rest/v1/chat_flows": (c: Chamada) => ({
      status: 200,
      corpo: c.url.searchParams.get("tenant_id") === "eq.loja-b" ? [LINHA] : [],
    }),
    "HEAD /rest/v1/chat_flows": () => ({ status: 200, contentRange: `*/${o.total ?? 1}` }),
    "POST /rest/v1/chat_flows": (c: Chamada) => ({
      status: 201,
      corpo: { id: CHAT, public_id: (c.corpo as { public_id: string }).public_id },
    }),
  };
}

beforeEach(() => {
  chamadas.length = 0;
  papel = "owner";
  tabelas = mundoDaLoja();
});

const cabecalhos = (loja = "loja-b") => ({ authorization: "Bearer token-falso", "x-tenant-id": loja, "content-type": "application/json" });
const listar = (loja?: string) => GET(new Request("http://girumo.test/api/chat-do-site", { headers: cabecalhos(loja) }));
const criar = (corpo: unknown, loja?: string) =>
  POST(new Request("http://girumo.test/api/chat-do-site", { method: "POST", headers: cabecalhos(loja), body: JSON.stringify(corpo) }));

test("GET: os chats da loja, no-store, com o filtro da loja", async () => {
  const r = await listar();
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  const { chats } = (await r.json()) as { chats: { id: string; nome: string; situacao: string; numeros: unknown }[] };
  assert.equal(chats.length, 1);
  assert.equal(chats[0].id, CHAT);
  assert.equal(chats[0].nome, "Chat da Loja Exemplo");
  assert.equal(chats[0].situacao, "draft");
  assert.equal(chats[0].numeros, null);
  const consulta = mundo.doBanco().find((c) => c.url.pathname === "/rest/v1/chat_flows");
  assert.equal(consulta?.url.searchParams.get("tenant_id"), "eq.loja-b");
});

test("GET de outra loja não traz o chat desta", async () => {
  const r = await listar("loja-c");
  assert.deepEqual(await r.json(), { chats: [] });
});

test("módulo desligado: 403 chat_disabled sem ler chat_flows", async () => {
  tabelas = mundoDaLoja({ ligado: false });
  for (const r of [await listar(), await criar({ modelo: "simples" })]) {
    assert.equal(r.status, 403);
    assert.deepEqual(await r.json(), CHAT_DISABLED);
  }
  assert.ok(!mundo.doBanco().some((c) => c.url.pathname === "/rest/v1/chat_flows"));
});

test("vendedora: 403 do mapa no GET e no POST, sem consulta à loja", async () => {
  papel = "seller";
  for (const r of [await listar(), await criar({ modelo: "simples" })]) {
    assert.equal(r.status, 403);
    assert.equal(await r.text(), MENSAGEM_BLOQUEIO);
  }
  assert.deepEqual(mundo.doBanco(), []);
});

test("POST cria o rascunho com a cópia do roteiro do modelo e o nome padrão", async () => {
  const r = await criar({ modelo: "simples" });
  assert.equal(r.status, 201);
  assert.deepEqual(await r.json(), { id: CHAT });
  const [insert] = mundo.escritas();
  const corpo = insert.corpo as Record<string, unknown>;
  assert.equal(corpo.tenant_id, "loja-b");
  assert.equal(corpo.status, "draft");
  assert.equal(corpo.name, "Chat simples");
  assert.deepEqual(corpo.draft, MODELOS[1].roteiro);
  assert.equal(corpo.created_by, "usuario-1");
});

test("POST com nome: aparado; vazio ou acima de 80 é 400 nome", async () => {
  await criar({ modelo: "em-branco", nome: "  Chat da vitrine  " });
  assert.equal((mundo.escritas()[0].corpo as { name: string }).name, "Chat da vitrine");
  for (const nome of ["   ", "x".repeat(81)]) {
    const r = await criar({ modelo: "em-branco", nome });
    assert.equal(r.status, 400);
    assert.equal(((await r.json()) as { campo: string }).campo, "nome");
  }
});

test("POST fora do formato: modelo que não existe, chave a mais, sem corpo", async () => {
  const modelo = await criar({ modelo: "inventado" });
  assert.equal(modelo.status, 400);
  assert.deepEqual(await modelo.json(), { error: "Modelo não encontrado.", campo: "modelo" });
  const extra = await criar({ modelo: "simples", tenantId: "loja-c" });
  assert.equal(extra.status, 400);
  assert.equal(((await extra.json()) as { campo: string }).campo, "corpo");
  const vazio = await criar(null);
  assert.equal(vazio.status, 400);
  assert.deepEqual(mundo.escritas(), []);
});

test("POST com 20 chats: 409 limite sem insert", async () => {
  tabelas = mundoDaLoja({ total: 20 });
  const r = await criar({ modelo: "simples" });
  assert.equal(r.status, 409);
  assert.deepEqual(await r.json(), {
    error: "Você chegou ao limite de 20 chats. Apague um rascunho para criar outro.",
    code: "limite",
  });
  assert.deepEqual(mundo.escritas(), []);
});

test("POST: 10 por minuto por loja, o 11º é 429", async () => {
  // Loja só deste teste: balde próprio. Corpo inválido, para não inserir nada.
  for (let i = 0; i < 10; i++) assert.equal((await criar({ modelo: "inventado" }, "loja-limite")).status, 400);
  const r = await criar({ modelo: "inventado" }, "loja-limite");
  assert.equal(r.status, 429);
  assert.deepEqual(await r.json(), { error: "Muitas tentativas. Espere um minuto." });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Rodar `src/app/api/chat-do-site/route.test.ts`. Expected: FAIL, `Cannot find module './route'`.

- [ ] **Step 3: Implementar**

```ts
// apps/web/src/app/api/chat-do-site/route.ts
import { z } from "zod";

import { MODELOS } from "@/lib/chat/modelos";
import {
  MAX_CHATS_POR_LOJA,
  NOME_MAX,
  NOME_PADRAO,
  TEXTO_DO_ERRO_DO_CHAT,
  type RespostaDaListaDeChats,
  type RespostaDoNovoChat,
} from "@/lib/chat/painel";
import { falhou, limiteDaLoja, lojaDoChatNoPainel, recusa, resposta } from "@/lib/chat/painel-api";
import { TEXTO_DO_PATCH } from "@/lib/chat/painel-patch";
import type { ChatFlow } from "@/lib/chat/tipos";
import { contarChats, criarChat, listarChats } from "@/lib/stores/chat-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/chat-do-site — "Seus chats" (PR 7). `numeros` vem `null` até o PR 10. */
export async function GET(req: Request): Promise<Response> {
  const loja = await lojaDoChatNoPainel(req, "ler");
  if (loja instanceof Response) return loja;
  try {
    return resposta({ chats: await listarChats(loja.tenantId) } satisfies RespostaDaListaDeChats, 200);
  } catch (e) {
    return falhou("api/chat-do-site GET", loja.tenantId, e, "Não deu pra carregar os chats.");
  }
}

const corpoDoNovo = z.strictObject({ modelo: z.string(), nome: z.string().optional() });
/** Criações por minuto por loja: o painel cria por clique. */
const CRIAR_POR_MINUTO = 10;

/** POST /api/chat-do-site — "Usar este modelo": rascunho novo com uma cópia do roteiro do modelo. */
export async function POST(req: Request): Promise<Response> {
  const loja = await lojaDoChatNoPainel(req, "editar");
  if (loja instanceof Response) return loja;
  const { tenantId } = loja;
  const limitado = await limiteDaLoja("chat-criar", tenantId, CRIAR_POR_MINUTO);
  if (limitado) return limitado;

  const lido = corpoDoNovo.safeParse(await req.json().catch(() => undefined));
  if (!lido.success) return recusa("Pedido inválido.", 400, { campo: lido.error.issues[0]?.path.map(String).join(".") || "corpo" });
  const modelo = MODELOS.find((m) => m.chave === lido.data.modelo);
  if (!modelo) return recusa("Modelo não encontrado.", 400, { campo: "modelo" });
  const nome = (lido.data.nome ?? NOME_PADRAO[modelo.chave]).trim();
  if (nome.length < 1 || nome.length > NOME_MAX) return recusa(TEXTO_DO_PATCH.nome, 400, { campo: "nome" });

  try {
    if ((await contarChats(tenantId)) >= MAX_CHATS_POR_LOJA) {
      return recusa(TEXTO_DO_ERRO_DO_CHAT.limite, 409, { code: "limite" });
    }
    // `MODELOS[i].roteiro` é compartilhado entre pedidos (PR 2): o rascunho é uma cópia.
    const roteiro = JSON.parse(JSON.stringify(modelo.roteiro)) as ChatFlow;
    const { id } = await criarChat(tenantId, { nome, roteiro, criadoPor: loja.userId });
    return resposta({ id } satisfies RespostaDoNovoChat, 201);
  } catch (e) {
    return falhou("api/chat-do-site POST", tenantId, e, "Não deu pra criar o chat.");
  }
}
```

- [ ] **Step 4: Rodar e ver passar**

Rodar `src/app/api/chat-do-site/route.test.ts`. Expected: 9 testes, PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/app/api/chat-do-site/route.ts apps/web/src/app/api/chat-do-site/route.test.ts
git commit -m "feat(chat): list chats and create one from a template"
```

### Task 8: `GET`, `PATCH` e `DELETE /api/chat-do-site/[id]`

**Files:**
- Create: `apps/web/src/app/api/chat-do-site/[id]/route.ts`
- Test: `apps/web/src/app/api/chat-do-site/[id]/route.test.ts`

**Interfaces:**
- Consome: `lojaDoChatNoPainel`, `idDoChat`, `recusa`, `resposta`, `falhou`, `limiteDaLoja` (Task 6); `chatDaLoja`, `salvarChat`, `excluirChat` (Task 5) e `esquecerChat`, `chatPublicado` (PR 3, o segundo só no teste); `lerPatchDoChat`, `linkDoDestino`, `CORPO_MAX`, `TEXTO_DO_PATCH` (Task 4); `pendenciasDoRoteiro` (PR 2); `getCampaignGroupById` (`lib/stores/campaign-groups.ts`), `getTrackedLinkById` (`lib/stores/tracked-links.ts`).
- Produz: `GET` → `200 RespostaDoChat`; `PATCH` → `200 { rev }`; `DELETE` → `200 { ok: true }`. Erros na tabela "Mensagens" do topo.

Ordem do `PATCH`: guarda (sessão, permissão, liberação) → id bem formado → teto por loja → tamanho → `lerPatchDoChat` → `chatDaLoja` (404) → `rev` igual ao lido (409) → `pausado` só com versão publicada (409) → campanha e link do destino da loja (400) → `salvarChat` condicional (409 se perdeu a corrida) → `esquecerChat(publicId)`. O `esquecerChat` roda em todo `PATCH` que gravou, mesmo que só o nome tenha mudado: decidir o que a visita vê pedaço a pedaço é onde um esquecimento entraria.

- [ ] **Step 1: Escrever o teste**

```ts
// apps/web/src/app/api/chat-do-site/[id]/route.test.ts
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { MENSAGEM_BLOQUEIO } from "@/lib/auth/modulos";
import { MODELOS } from "@/lib/chat/modelos";
import { CHAT_DISABLED } from "@/lib/chat/painel-api";
import { AJUSTES_PADRAO } from "@/lib/chat/schema";
import { chatPublicado } from "@/lib/stores/chat-flows";
import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { DELETE, GET, PATCH } from "./route";

/** O editor do chat contra um PostgREST de mentira. O chat é da "loja-b"; a "loja-c" é a outra loja. Dados inventados. */

const chamadas: Chamada[] = [];
let papel = "owner";
let tabelas: Record<string, Resposta> = {};
const mundo = servirRastreio({ chamadas, papel: () => papel, tabelas: () => tabelas });

const CHAT = "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a";
const PUBLICO = "gw_abcdefgh12345678";
const CAMPANHA = "3f0c9a2e-1b4d-4c6e-8a7f-0d1e2f3a4b5c";
const LINK = "7a6b5c4d-3e2f-4a1b-9c8d-7e6f5a4b3c2d";

const PUBLICADO = {
  id: CHAT,
  public_id: PUBLICO,
  name: "Chat da Loja Exemplo",
  status: "published",
  draft: MODELOS[1].roteiro,
  published_version: 1,
  appearance: {},
  settings: {},
  allowed_domains: ["loja-exemplo.com.br"],
  campaign_id: null,
  rev: 7,
  created_at: "2026-12-01T12:00:00.000Z",
  updated_at: "2026-12-01T12:00:00.000Z",
};
const RASCUNHO = { ...PUBLICADO, status: "draft", published_version: null };

const daLoja = (c: Chamada, loja = "loja-b") => c.url.searchParams.get("tenant_id") === `eq.${loja}`;

function mundoDaLoja(linha: typeof PUBLICADO | typeof RASCUNHO, o: { ligado?: boolean; corrida?: boolean } = {}): Record<string, Resposta> {
  return {
    "GET /rest/v1/tenant_settings": [{ chat_enabled: o.ligado ?? true }],
    "GET /rest/v1/chat_flows": (c: Chamada) => {
      // Entrada pública (PR 3): por `public_id`, sem loja. O rascunho devolve "não publicado" e vai para o cache.
      if (c.url.searchParams.get("public_id") === `eq.${PUBLICO}`) return { status: 200, corpo: [{ ...linha, status: "draft" }] };
      return { status: 200, corpo: daLoja(c) && c.url.searchParams.get("id") === `eq.${CHAT}` ? [linha] : [] };
    },
    "PATCH /rest/v1/chat_flows": (c: Chamada) => ({
      status: 200,
      corpo: !o.corrida && daLoja(c) && c.url.searchParams.get("rev") === `eq.${linha.rev}` ? [{ rev: linha.rev + 1 }] : [],
    }),
    "DELETE /rest/v1/chat_flows": (c: Chamada) => ({
      status: 200,
      corpo: daLoja(c) && c.url.searchParams.get("published_version") === "is.null" ? [{ id: CHAT }] : [],
    }),
    "GET /rest/v1/campaign_groups": (c: Chamada) => ({
      status: 200,
      corpo: daLoja(c) && c.url.searchParams.get("id") === `eq.${CAMPANHA}` ? [{ id: CAMPANHA, tenant_id: "loja-b", name: "Campanha Exemplo" }] : [],
    }),
    "GET /rest/v1/tracked_links": (c: Chamada) => ({
      status: 200,
      corpo: daLoja(c) && c.url.searchParams.get("id") === `eq.${LINK}` ? [{ id: LINK, tenant_id: "loja-b", slug: "grupo-exemplo" }] : [],
    }),
  };
}

beforeEach(() => {
  chamadas.length = 0;
  papel = "owner";
  tabelas = mundoDaLoja(PUBLICADO);
});

const cabecalhos = (loja = "loja-b") => ({ authorization: "Bearer token-falso", "x-tenant-id": loja, "content-type": "application/json" });
const url = (id: string) => `http://girumo.test/api/chat-do-site/${id}`;
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const ler = (id = CHAT, loja?: string) => GET(new Request(url(id), { headers: cabecalhos(loja) }), ctx(id));
const salvar = (corpo: unknown, o: { id?: string; loja?: string; cru?: string } = {}) =>
  PATCH(
    new Request(url(o.id ?? CHAT), { method: "PATCH", headers: cabecalhos(o.loja), body: o.cru ?? JSON.stringify(corpo) }),
    ctx(o.id ?? CHAT),
  );
const apagar = (id = CHAT, loja?: string) => DELETE(new Request(url(id), { method: "DELETE", headers: cabecalhos(loja) }), ctx(id));
const corpo = async (r: Response) => (await r.json()) as Record<string, unknown>;
const consultasDeChat = () => mundo.doBanco().filter((c) => c.url.pathname === "/rest/v1/chat_flows");

test("GET: o chat inteiro com rev e pendências", async () => {
  const r = await ler();
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  const { chat, pendencias } = (await r.json()) as { chat: Record<string, unknown>; pendencias: unknown[] };
  assert.equal(chat.id, CHAT);
  assert.equal(chat.publicId, PUBLICO);
  assert.equal(chat.rev, 7);
  assert.equal(chat.situacao, "published");
  assert.deepEqual(chat.ajustes, AJUSTES_PADRAO);
  assert.ok(Array.isArray(pendencias));
});

test("id de outra loja, inexistente ou malformado: 404 em GET, PATCH e DELETE, sem escrita", async () => {
  const naoAchou = { error: "Chat não encontrado." };
  for (const r of [await ler(CHAT, "loja-c"), await salvar({ rev: 7, nome: "x" }, { loja: "loja-c" }), await apagar(CHAT, "loja-c")]) {
    assert.equal(r.status, 404);
    assert.deepEqual(await r.json(), naoAchou);
  }
  chamadas.length = 0;
  for (const r of [await ler("1"), await salvar({ rev: 7, nome: "x" }, { id: "1" }), await apagar("1")]) assert.equal(r.status, 404);
  assert.deepEqual(consultasDeChat(), []);
  assert.deepEqual(mundo.escritas(), []);
});

test("módulo desligado: 403 chat_disabled sem ler chat_flows", async () => {
  tabelas = mundoDaLoja(PUBLICADO, { ligado: false });
  for (const r of [await ler(), await salvar({ rev: 7, nome: "x" }), await apagar()]) {
    assert.equal(r.status, 403);
    assert.deepEqual(await r.json(), CHAT_DISABLED);
  }
  assert.deepEqual(consultasDeChat(), []);
});

test("vendedora: 403 do mapa em toda rota", async () => {
  papel = "seller";
  for (const r of [await ler(), await salvar({ rev: 7, nome: "x" }), await apagar()]) {
    assert.equal(r.status, 403);
    assert.equal(await r.text(), MENSAGEM_BLOQUEIO);
  }
  assert.deepEqual(mundo.doBanco(), []);
});

test("PATCH: grava com o rev lido, devolve o novo e esquece o cache da visita", async () => {
  // Enche o cache de `chatPublicado` com o "não publicado" deste id.
  assert.equal(await chatPublicado(PUBLICO), null);
  assert.equal(await chatPublicado(PUBLICO), null);
  const pelaVisita = () => chamadas.filter((c) => c.url.searchParams.get("public_id") === `eq.${PUBLICO}`).length;
  assert.equal(pelaVisita(), 1);

  const r = await salvar({ rev: 7, nome: "  Chat novo  ", dominios: ["www.loja-exemplo.com.br"] });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { rev: 8 });
  const [update] = mundo.escritas();
  assert.equal(update.metodo, "PATCH");
  assert.equal(update.url.searchParams.get("rev"), "eq.7");
  assert.equal(update.url.searchParams.get("tenant_id"), "eq.loja-b");
  const gravado = update.corpo as Record<string, unknown>;
  assert.equal(gravado.name, "Chat novo");
  assert.deepEqual(gravado.allowed_domains, ["www.loja-exemplo.com.br"]);
  assert.equal(gravado.rev, 8);
  assert.equal("status" in gravado, false);

  await chatPublicado(PUBLICO);
  assert.equal(pelaVisita(), 2);
});

test("PATCH com rev velho: 409 rev sem gravar; corrida perdida no UPDATE: 409 rev", async () => {
  const velho = await salvar({ rev: 6, nome: "x" });
  assert.equal(velho.status, 409);
  assert.deepEqual(await velho.json(), { error: "Outra pessoa salvou antes. Recarregue pra ver a versão nova.", code: "rev" });
  assert.deepEqual(mundo.escritas(), []);

  tabelas = mundoDaLoja(PUBLICADO, { corrida: true });
  const corrida = await salvar({ rev: 7, nome: "x" });
  assert.equal(corrida.status, 409);
  assert.equal((await corpo(corrida)).code, "rev");
});

test("PATCH pausado: só alterna com versão publicada, e o UPDATE exige a versão", async () => {
  const pausar = await salvar({ rev: 7, pausado: true });
  assert.equal(pausar.status, 200);
  const [update] = mundo.escritas();
  assert.equal((update.corpo as { status: string }).status, "paused");
  assert.equal(update.url.searchParams.get("published_version"), "not.is.null");

  chamadas.length = 0;
  await salvar({ rev: 7, pausado: false });
  assert.equal((mundo.escritas()[0].corpo as { status: string }).status, "published");

  tabelas = mundoDaLoja(RASCUNHO);
  chamadas.length = 0;
  const nunca = await salvar({ rev: 7, pausado: true });
  assert.equal(nunca.status, 409);
  assert.deepEqual(await nunca.json(), { error: "Publique o chat antes de pausar.", code: "nunca_publicado" });
  assert.deepEqual(mundo.escritas(), []);
});

test("PATCH: campanha e link do destino têm de ser da loja", async () => {
  const outraCampanha = await salvar({ rev: 7, campaignId: "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b" });
  assert.equal(outraCampanha.status, 400);
  assert.deepEqual(await outraCampanha.json(), { error: "Campanha não encontrada.", campo: "campaignId" });

  const grupo = (trackedLinkId: string) => ({ rev: 7, ajustes: { ...AJUSTES_PADRAO, destino: { tipo: "grupo", trackedLinkId } } });
  const outroLink = await salvar(grupo("9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b"));
  assert.equal(outroLink.status, 400);
  assert.equal((await corpo(outroLink)).campo, "ajustes.destino.trackedLinkId");
  assert.deepEqual(mundo.escritas(), []);

  assert.equal((await salvar({ rev: 7, campaignId: CAMPANHA })).status, 200);
  assert.equal((mundo.escritas()[0].corpo as { campaign_id: string }).campaign_id, CAMPANHA);
  const consultaDaCampanha = mundo.doBanco().find((c) => c.url.pathname === "/rest/v1/campaign_groups");
  assert.equal(consultaDaCampanha?.url.searchParams.get("tenant_id"), "eq.loja-b");
  assert.equal((await salvar(grupo(LINK))).status, 200);
  assert.equal((await salvar({ rev: 7, campaignId: null })).status, 200);
});

test("PATCH fora do formato: 400 com o campo; corpo grande: 413; nada gravado", async () => {
  const sites = await salvar({ rev: 7, dominios: ["loja-exemplo.com.br", "www.girumo.com.br"] });
  assert.equal(sites.status, 400);
  assert.equal((await corpo(sites)).campo, "dominios.1");
  const situacao = await salvar({ rev: 7, status: "published" });
  assert.equal(situacao.status, 400);
  const json = await salvar(null, { cru: "{nao é json" });
  assert.equal(json.status, 400);
  assert.deepEqual(await json.json(), { error: "Pedido inválido.", campo: "corpo" });
  const grande = await salvar(null, { cru: JSON.stringify({ rev: 7, nome: "x".repeat(256 * 1024) }) });
  assert.equal(grande.status, 413);
  assert.deepEqual(await grande.json(), { error: "Pedido grande demais." });
  assert.deepEqual(mundo.escritas(), []);
});

test("DELETE: apaga rascunho nunca publicado com as condições no próprio comando", async () => {
  tabelas = mundoDaLoja(RASCUNHO);
  const r = await apagar();
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true });
  const [del] = mundo.escritas();
  assert.equal(del.metodo, "DELETE");
  assert.equal(del.url.searchParams.get("tenant_id"), "eq.loja-b");
  assert.equal(del.url.searchParams.get("status"), "eq.draft");
  assert.equal(del.url.searchParams.get("published_version"), "is.null");
});

test("DELETE de chat que já foi publicado: 409, sem apagar", async () => {
  const r = await apagar();
  assert.equal(r.status, 409);
  assert.deepEqual(await r.json(), { error: "Chat que já foi publicado não pode ser apagado. Pause o chat.", code: "publicado" });
  assert.deepEqual(mundo.escritas(), []);
});
```

- [ ] **Step 2: Rodar e ver falhar**

Rodar `src/app/api/chat-do-site/[id]/route.test.ts`. Expected: FAIL, `Cannot find module './route'`.

- [ ] **Step 3: Implementar**

```ts
// apps/web/src/app/api/chat-do-site/[id]/route.ts
import { TEXTO_DO_ERRO_DO_CHAT, type RespostaDoChat, type RespostaDoPatchDoChat } from "@/lib/chat/painel";
import { falhou, idDoChat, limiteDaLoja, lojaDoChatNoPainel, recusa, resposta } from "@/lib/chat/painel-api";
import { CORPO_MAX, lerPatchDoChat, linkDoDestino, TEXTO_DO_PATCH } from "@/lib/chat/painel-patch";
import { pendenciasDoRoteiro } from "@/lib/chat/validar";
import { getCampaignGroupById } from "@/lib/stores/campaign-groups";
import { chatDaLoja, esquecerChat, excluirChat, salvarChat, type MudancaDoChat } from "@/lib/stores/chat-flows";
import { getTrackedLinkById } from "@/lib/stores/tracked-links";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Contexto = { params: Promise<{ id: string }> };

/** Salvamentos por minuto por loja: o editor salva por clique, não por tecla. */
const SALVAR_POR_MINUTO = 60;
const EXCLUIR_POR_MINUTO = 10;

const naoAchou = () => recusa(TEXTO_DO_ERRO_DO_CHAT.naoEncontrado, 404);

/** JSON inválido vira `undefined`: `lerPatchDoChat` recusa com 400, como corpo fora do formato. */
function lerJson(bruto: string): unknown {
  try {
    return JSON.parse(bruto);
  } catch {
    return undefined;
  }
}

/** GET /api/chat-do-site/[id] — o chat inteiro para o editor, com `rev` e as pendências do rascunho. */
export async function GET(req: Request, { params }: Contexto): Promise<Response> {
  const loja = await lojaDoChatNoPainel(req, "ler");
  if (loja instanceof Response) return loja;
  const { id } = await params;
  if (!idDoChat(id)) return naoAchou();
  try {
    const chat = await chatDaLoja(loja.tenantId, id);
    if (!chat) return naoAchou();
    return resposta({ chat, pendencias: pendenciasDoRoteiro(chat.rascunho) } satisfies RespostaDoChat, 200);
  } catch (e) {
    return falhou("api/chat-do-site/[id] GET", loja.tenantId, e, "Não deu pra abrir o chat.");
  }
}

/**
 * PATCH /api/chat-do-site/[id] — salvar. Cada pedaço validado com os schemas do PR 2 (`lerPatchDoChat`);
 * campanha e link do destino conferidos na loja; trava por `rev`; `pausado` só alterna `published` ↔
 * `paused` em chat que já foi publicado. Depois de gravar, `esquecerChat`: a visita vê o novo em até
 * 60 s nas outras instâncias (PR 3).
 */
export async function PATCH(req: Request, { params }: Contexto): Promise<Response> {
  const loja = await lojaDoChatNoPainel(req, "editar");
  if (loja instanceof Response) return loja;
  const { tenantId } = loja;
  const { id } = await params;
  if (!idDoChat(id)) return naoAchou();
  const limitado = await limiteDaLoja("chat-salvar", tenantId, SALVAR_POR_MINUTO);
  if (limitado) return limitado;

  const bruto = await req.text();
  if (Buffer.byteLength(bruto, "utf8") > CORPO_MAX) return recusa("Pedido grande demais.", 413);
  const lido = lerPatchDoChat(lerJson(bruto));
  if (!lido.ok) return recusa(lido.error, 400, { campo: lido.campo });
  const { rev, pausado, ...pedacos } = lido.patch;

  try {
    const atual = await chatDaLoja(tenantId, id);
    if (!atual) return naoAchou();
    if (atual.rev !== rev) return recusa(TEXTO_DO_ERRO_DO_CHAT.rev, 409, { code: "rev" });
    if (pausado !== undefined && atual.versaoPublicada === null) {
      return recusa(TEXTO_DO_ERRO_DO_CHAT.nuncaPublicado, 409, { code: "nunca_publicado" });
    }
    // A FK de `campaign_id` não confere a loja (PR 1): quem confere é aqui.
    if (pedacos.campaignId && !(await getCampaignGroupById(tenantId, pedacos.campaignId))) {
      return recusa(TEXTO_DO_PATCH.campanha, 400, { campo: "campaignId" });
    }
    const link = linkDoDestino(lido.patch);
    if (link && !(await getTrackedLinkById(tenantId, link))) {
      return recusa(TEXTO_DO_PATCH.link, 400, { campo: "ajustes.destino.trackedLinkId" });
    }

    const mudanca: MudancaDoChat = { ...pedacos };
    if (pausado !== undefined) mudanca.situacao = pausado ? "paused" : "published";
    const salvo = await salvarChat(tenantId, id, rev, mudanca);
    if (!salvo.ok) return recusa(TEXTO_DO_ERRO_DO_CHAT.rev, 409, { code: "rev" });
    esquecerChat(atual.publicId);
    return resposta({ rev: salvo.rev } satisfies RespostaDoPatchDoChat, 200);
  } catch (e) {
    return falhou("api/chat-do-site/[id] PATCH", tenantId, e, "Não deu pra salvar o chat.");
  }
}

/**
 * DELETE /api/chat-do-site/[id] — só rascunho nunca publicado. Chat publicado tem conversas e cadastros
 * apontando para ele: a saída é pausar.
 */
export async function DELETE(req: Request, { params }: Contexto): Promise<Response> {
  const loja = await lojaDoChatNoPainel(req, "editar");
  if (loja instanceof Response) return loja;
  const { tenantId } = loja;
  const { id } = await params;
  if (!idDoChat(id)) return naoAchou();
  const limitado = await limiteDaLoja("chat-excluir", tenantId, EXCLUIR_POR_MINUTO);
  if (limitado) return limitado;

  try {
    const atual = await chatDaLoja(tenantId, id);
    if (!atual) return naoAchou();
    const publicado = () => recusa(TEXTO_DO_ERRO_DO_CHAT.publicado, 409, { code: "publicado" });
    if (atual.versaoPublicada !== null) return publicado();
    // Publicado entre a leitura e o DELETE: o comando condicional não apaga.
    if (!(await excluirChat(tenantId, id))) return publicado();
    esquecerChat(atual.publicId);
    return resposta({ ok: true }, 200);
  } catch (e) {
    return falhou("api/chat-do-site/[id] DELETE", tenantId, e, "Não deu pra apagar o chat.");
  }
}
```

- [ ] **Step 4: Rodar e ver passar**

Rodar `src/app/api/chat-do-site/[id]/route.test.ts`. Expected: 11 testes, PASS.

- [ ] **Step 5: Commit**

```powershell
git add "apps/web/src/app/api/chat-do-site/[id]"
git commit -m "feat(chat): editor read, optimistic save, pause and draft delete routes"
```

### Task 9: Contrato, gate e PR da Parte 1

**Files:**
- Modify: `apps/web/system/API_CONTRACTS.md`
- Modify: `apps/web/system/NEXT.md`

**Interfaces:**
- Produz: o contrato das rotas do painel (lane Banco/API publica; a Parte 2 e os PRs 8, 9 e 10 tratam como somente leitura).

- [ ] **Step 1: Contrato**

No fim de `apps/web/system/API_CONTRACTS.md` (depois das seções que os PRs 3 e 4 acrescentaram), acrescentar:

````markdown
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
- `POST /api/admin/tenants/[id]/chat` `{ enabled }` → `200 { enabled }` (admin da Girumo; log `admin.chat.liberacao`).
````

- [ ] **Step 2: Handoff**

No fim de `apps/web/system/NEXT.md`:

````markdown
## HANDOFF → Frontend+UI: Chat do site, painel (PR 7, Parte 2) — 07/12/2026

O contrato está em `API_CONTRACTS.md`, seção "Chat do site — painel (PR 7)". A Parte 2 do plano
`docs/superpowers/plans/2026-12-06-chat-do-site-pr7-painel.md` liga a casca (`/api/chat-do-site/status`), o item
de menu, a lista e a casca do editor. Os PRs 8, 9 e 10 trocam cada um o arquivo da sua aba
(`components/painel/chat/aba-*.tsx`) e usam `useEditorDoChat` para ler e salvar.
````

- [ ] **Step 3: Gate**

Na raiz do worktree:

```powershell
npm --workspace apps/web test
npm --workspace apps/web exec tsc -- --noEmit --project tsconfig.json
npm --workspace apps/web exec tsc -- --noEmit --project tsconfig.e2e.json
npm --workspace apps/web run lint
npm --workspace apps/web run chat:check
powershell -ExecutionPolicy Bypass -File infra/scripts/verify-local.ps1
```

Expected: tudo verde. Os testes novos rodam no `npm test` (o padrão de arquivo é `*.test.ts`).

- [ ] **Step 4: Commit e PR**

```powershell
git add apps/web/system/API_CONTRACTS.md apps/web/system/NEXT.md
git commit -m "docs(chat): panel API contract and frontend handoff"
git push -u origin feat/chat-pr7-painel-p1
gh pr create --base main --title "feat(chat): site chat panel, part 1 (flag, store and API)" --body-file -
```

Corpo do PR (pelo stdin do `gh`):

```markdown
Chat do site, PR 7, Parte 1 (plano `docs/superpowers/plans/2026-12-06-chat-do-site-pr7-painel.md`).

- `tenant_settings.chat_enabled`: `getChatEnabled`/`setChatEnabled` e o interruptor na tela de admin da loja.
- Store do painel em `lib/stores/chat-flows.ts`: listar, contar, criar (id público com nova tentativa em colisão), ler, salvar com trava por `rev`, excluir só rascunho nunca publicado. Tudo com `tenant_id`.
- `lib/chat/painel-patch.ts`: o `PATCH` validado pedaço a pedaço com os schemas do núcleo; sites por `normalizarDominio`, até 10.
- Rotas `/api/chat-do-site`, `/api/chat-do-site/status` e `/api/chat-do-site/[id]`, com a guarda `lojaDoChatNoPainel` (vendedora fora pelo mapa de módulos, 403 `chat_disabled`, 404 para chat de outra loja). Todo `PATCH`/`DELETE` que gravou chama `esquecerChat`.
- Contrato em `apps/web/system/API_CONTRACTS.md`.

Sem tela nesta parte: a Parte 2 traz o menu, a lista e a casca do editor.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
```

- [ ] **Step 5: Fechar**

CI verde → mergear → apagar a branch (CLAUDE.md, "Regra de PR"). Card `chat-do-site` em prod: reescrever o `blocker` (nada de `move_card`; o card continua `em_construcao`):

```sql
update public.board_features set blocker = 'PR 7 Parte 1 em main (API do painel). Falta a Parte 2 (telas) e os PRs 8 a 10.' where key = 'chat-do-site';
```

---

## Parte 2 — Menu e telas

Antes de começar, o bloco "Antes da Parte 2" de "Antes de começar" (os cinco caminhos da Parte 1 em `origin/main`). Lane Frontend+UI: ler `apps/web/docs/context/frontend-ui.md`.

### Task 10: `Liberacao "chat"` e a casca

**Files:**
- Modify: `apps/web/src/lib/painel-nav.ts`, `apps/web/src/lib/painel-nav.test.ts`
- Modify: `apps/web/src/lib/painel/casca.ts`, `apps/web/src/lib/painel/casca.test.ts`
- Modify: `apps/web/src/components/painel/casca-context.tsx`

**Interfaces:**
- Consome: `GET /api/chat-do-site/status` (Parte 1).
- Produz: `Liberacao` com `"chat"`; `Liberacoes.chat: boolean`; `LeituraDaCasca.chat: boolean`. O item de menu entra na Task 13, junto da página: o teste `every navigation destination is a route that exists` cobra o `page.tsx`.

O Chat do site segue o Rastreio na casca: não segura o menu (fica falso até responder) e a pergunta não tem recarga. Quem pergunta é quem tem o módulo (dono, administração, operação: o mesmo `pergunta` do Instagram); a vendedora tomaria 403.

- [ ] **Step 1: Teste da casca**

Em `apps/web/src/lib/painel/casca.test.ts`, no objeto `base` (logo abaixo de `rastreio: false,`), acrescentar `chat: false,`. Depois, no fim do arquivo:

```ts
test("liberacoesDaCasca: o Chat do site passa adiante e não segura o menu", () => {
  assert.deepEqual(liberacoesDaCasca({ ...base, chat: true }), { instagram: true, recuperar: true, rastreio: false, chat: true });
  assert.equal(liberacoesDaCasca({ ...base, chat: true, instagram: null }), null);
});
```

E o `chat` nos `Liberacoes` literais dos dois testes (doze em `painel-nav.test.ts`, seis em `casca.test.ts`), de `apps/web`:

```powershell
node -e "const fs=require('fs');for(const f of ['src/lib/painel-nav.test.ts','src/lib/painel/casca.test.ts']){const s=fs.readFileSync(f,'utf8');fs.writeFileSync(f,s.replace(/rastreio: (true|false) \}/g,'rastreio: $1, chat: false }'))}"
git diff --stat
```

Expected: os dois arquivos de teste mudados, nenhum outro.

- [ ] **Step 2: Rodar e ver falhar**

Rodar `src/lib/painel/casca.test.ts`. Expected: FAIL nos `deepEqual` de `liberacoesDaCasca` (o objeto devolvido ainda não tem `chat`).

- [ ] **Step 3: Implementar**

Em `apps/web/src/lib/painel-nav.ts`:

```ts
/** Add-ons: o item só aparece pra loja com a liberação ligada. */
export type Liberacao = "instagram" | "recuperar" | "rastreio" | "chat";
```

Em `apps/web/src/lib/painel/casca.ts`, no fim de `LeituraDaCasca`:

```ts
  /** Rastreio de pedidos: só dono e admin perguntam; não segura o menu (fica falso até responder). */
  rastreio: boolean;
  /** Chat do site: dono, admin e operador perguntam; não segura o menu (fica falso até responder). */
  chat: boolean;
};
```

e a última linha de `liberacoesDaCasca`:

```ts
  return { instagram: i.instagram?.enabled ?? false, recuperar: i.recuperar?.enabled ?? false, rastreio: i.rastreio, chat: i.chat };
```

Em `apps/web/src/components/painel/casca-context.tsx`:

1. Logo abaixo de `const [rastreio, setRastreio] = useState(false);`:

```tsx
  const [chat, setChat] = useState(false);
```

2. Logo depois do `useEffect` do Rastreio:

```tsx
  // Chat do site: quem tem o módulo pergunta (o mesmo `pergunta` do Instagram); a vendedora tomaria 403.
  useEffect(() => {
    if (!pergunta) return;
    let cancelado = false;
    fetch("/api/chat-do-site/status", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((raw: { enabled?: unknown } | null) => {
        if (!cancelado) setChat(raw?.enabled === true);
      })
      .catch(() => {
        if (!cancelado) setChat(false);
      });
    return () => {
      cancelado = true;
    };
  }, [pergunta]);
```

3. No `useMemo`, `liberacoesDaCasca({ …, rastreio, chat })` e `chat` na lista de dependências:

```tsx
      liberacoes: liberacoesDaCasca({
        perguntouInstagram: pergunta,
        instagram,
        perguntouRecuperar: perguntaRecuperar,
        recuperar,
        recuperarFalhou,
        rastreio,
        chat,
      }),
      recarregarInstagram,
      recarregarRecuperar: buscarRecuperar,
    }),
    [foco, instagram, recuperar, recuperarFalhou, rastreio, chat, pergunta, perguntaRecuperar, recarregarInstagram, buscarRecuperar],
```

- [ ] **Step 4: Rodar e ver passar**

Rodar `src/lib/painel/casca.test.ts` e `src/lib/painel-nav.test.ts`. Expected: PASS. Depois `npx tsc --noEmit --project tsconfig.json` (de `apps/web`): nenhum erro (todo `Liberacoes` literal do app agora tem `chat`).

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/lib/painel-nav.ts apps/web/src/lib/painel-nav.test.ts apps/web/src/lib/painel/casca.ts apps/web/src/lib/painel/casca.test.ts apps/web/src/components/painel/casca-context.tsx
git commit -m "feat(chat): panel shell asks whether the site chat is enabled"
```


### Task 11: Regras puras do editor

**Files:**
- Create: `apps/web/src/lib/chat/editor.ts`
- Test: `apps/web/src/lib/chat/editor.test.ts`

**Interfaces:**
- Consome: `ChatDoPainel`, `CorpoDoPatchDoChat`, `ErroDoChat` (Task 3).
- Produz (contrato para os PRs 8, 9 e 10): `EdicaoDoChat`, `PedacoDoChat`, `edicaoDe`, `mudancaDe`, `estaSujo`, `aplicarSalvo`, `ResultadoDoSalvar`, `FALHA_AO_SALVAR`, `resultadoDoSalvar`, `abaDoCampo`.

Comparação por `JSON.stringify` pedaço a pedaço: o rascunho tem até 64 KB e a comparação roda a cada edição, o que é barato nesse tamanho. A ordem das chaves é estável porque toda edição parte de `edicaoDe` (cópia do mesmo JSON).

- [ ] **Step 1: Escrever o teste**

```ts
// apps/web/src/lib/chat/editor.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";

import { MODELOS } from "@/lib/chat/modelos";
import { AJUSTES_PADRAO, APARENCIA_PADRAO } from "@/lib/chat/schema";
import type { ChatDoPainel } from "@/lib/chat/painel";

import { abaDoCampo, aplicarSalvo, edicaoDe, estaSujo, FALHA_AO_SALVAR, mudancaDe, resultadoDoSalvar } from "./editor";

const SALVO: ChatDoPainel = {
  id: "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a",
  publicId: "gw_abcdefgh12345678",
  nome: "Chat da Loja Exemplo",
  situacao: "published",
  versaoPublicada: 1,
  rev: 4,
  rascunho: JSON.parse(JSON.stringify(MODELOS[1].roteiro)),
  aparencia: APARENCIA_PADRAO,
  ajustes: AJUSTES_PADRAO,
  dominios: ["loja-exemplo.com.br"],
  campaignId: null,
  criadoEm: "2026-12-01T12:00:00.000Z",
  atualizadoEm: "2026-12-01T12:00:00.000Z",
};

test("edicaoDe copia fundo: mexer na edição não mexe no salvo", () => {
  const e = edicaoDe(SALVO);
  e.dominios.push("www.loja-exemplo.com.br");
  e.rascunho.nodes[0].id = "trocado";
  assert.deepEqual(SALVO.dominios, ["loja-exemplo.com.br"]);
  assert.notEqual(SALVO.rascunho.nodes[0].id, "trocado");
});

test("mudancaDe manda só o que mudou; sem mudança, vazio e não sujo", () => {
  const e = edicaoDe(SALVO);
  assert.deepEqual(mudancaDe(SALVO, e), {});
  assert.equal(estaSujo(SALVO, e), false);
  e.nome = "Outro nome";
  e.campaignId = "3f0c9a2e-1b4d-4c6e-8a7f-0d1e2f3a4b5c";
  assert.deepEqual(mudancaDe(SALVO, e), { nome: "Outro nome", campaignId: "3f0c9a2e-1b4d-4c6e-8a7f-0d1e2f3a4b5c" });
  assert.equal(estaSujo(SALVO, e), true);
});

test("aplicarSalvo: o enviado vira o salvo com o rev novo; pausado vira situação", () => {
  const novo = aplicarSalvo(SALVO, { nome: "Outro nome" }, 5, "2026-12-07T12:00:00.000Z");
  assert.equal(novo.nome, "Outro nome");
  assert.equal(novo.rev, 5);
  assert.equal(novo.atualizadoEm, "2026-12-07T12:00:00.000Z");
  assert.equal(novo.situacao, "published");
  const pausado = aplicarSalvo(SALVO, { pausado: true }, 5, "2026-12-07T12:00:00.000Z");
  assert.equal(pausado.situacao, "paused");
  assert.equal("pausado" in pausado, false);
  assert.equal(aplicarSalvo(pausado, { pausado: false }, 6, "2026-12-07T12:00:00.000Z").situacao, "published");
});

test("resultadoDoSalvar: ok, rev, campo e o resto", () => {
  assert.deepEqual(resultadoDoSalvar(200, { rev: 5 }), { tipo: "ok", rev: 5 });
  assert.deepEqual(resultadoDoSalvar(409, { error: "Outra pessoa salvou antes.", code: "rev" }), { tipo: "rev", mensagem: "Outra pessoa salvou antes." });
  assert.deepEqual(resultadoDoSalvar(400, { error: "Endereço inválido.", campo: "dominios.1" }), {
    tipo: "campo",
    campo: "dominios.1",
    mensagem: "Endereço inválido.",
  });
  assert.deepEqual(resultadoDoSalvar(409, { error: "Publique o chat antes de pausar.", code: "nunca_publicado" }), {
    tipo: "erro",
    mensagem: "Publique o chat antes de pausar.",
  });
  assert.deepEqual(resultadoDoSalvar(500, null), { tipo: "erro", mensagem: FALHA_AO_SALVAR });
  assert.deepEqual(resultadoDoSalvar(200, { rev: "5" }), { tipo: "erro", mensagem: FALHA_AO_SALVAR });
});

test("abaDoCampo: cada caminho na aba que o mostra", () => {
  assert.equal(abaDoCampo("rascunho.nodes.2.text"), "roteiro");
  assert.equal(abaDoCampo("nome"), "roteiro");
  assert.equal(abaDoCampo("aparencia.cores.topo"), "aparencia");
  assert.equal(abaDoCampo("ajustes.destino.trackedLinkId"), "instalar");
  assert.equal(abaDoCampo("dominios.0"), "instalar");
  assert.equal(abaDoCampo("campaignId"), "instalar");
  assert.equal(abaDoCampo("corpo"), null);
});
```

- [ ] **Step 2: Rodar e ver falhar**

Rodar `src/lib/chat/editor.test.ts`. Expected: FAIL, `Cannot find module './editor'`.

- [ ] **Step 3: Implementar**

```ts
// apps/web/src/lib/chat/editor.ts
import type { ChatDoPainel, CorpoDoPatchDoChat, ErroDoChat } from "@/lib/chat/painel";

/**
 * Regras puras do editor do chat (PR 7; os PRs 8, 9 e 10 usam). O editor guarda a última versão salva
 * (`ChatDoPainel`, com `rev`) e a edição local (`EdicaoDoChat`); salvar manda só os pedaços que mudaram.
 */

/** O que as abas editam. `situacao` não: pausar e publicar são ações, não edição. */
export type EdicaoDoChat = Pick<ChatDoPainel, "nome" | "rascunho" | "aparencia" | "ajustes" | "dominios" | "campaignId">;
export type PedacoDoChat = keyof EdicaoDoChat;

const PEDACOS: PedacoDoChat[] = ["nome", "rascunho", "aparencia", "ajustes", "dominios", "campaignId"];

function copia<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/** Edição nova a partir do salvo: cópia funda, mexer nela não mexe no salvo. */
export function edicaoDe(c: ChatDoPainel): EdicaoDoChat {
  return copia({
    nome: c.nome,
    rascunho: c.rascunho,
    aparencia: c.aparencia,
    ajustes: c.ajustes,
    dominios: c.dominios,
    campaignId: c.campaignId,
  });
}

/** Os pedaços que mudaram, no formato do corpo do `PATCH` (sem `rev`). Vazio = nada a salvar. */
export function mudancaDe(salvo: ChatDoPainel, e: EdicaoDoChat): Omit<CorpoDoPatchDoChat, "rev"> {
  const m: Record<string, unknown> = {};
  for (const p of PEDACOS) {
    if (JSON.stringify(salvo[p]) !== JSON.stringify(e[p])) m[p] = e[p];
  }
  return m as Omit<CorpoDoPatchDoChat, "rev">;
}

export function estaSujo(salvo: ChatDoPainel, e: EdicaoDoChat): boolean {
  return Object.keys(mudancaDe(salvo, e)).length > 0;
}

/** O salvo depois de um `PATCH` que deu certo: a edição mandada vira a versão salva, com o `rev` novo. */
export function aplicarSalvo(salvo: ChatDoPainel, enviado: Omit<CorpoDoPatchDoChat, "rev">, rev: number, agora: string): ChatDoPainel {
  const novo: ChatDoPainel = { ...salvo, ...copia(enviado), rev, atualizadoEm: agora };
  delete (novo as Partial<CorpoDoPatchDoChat>).pausado;
  if (enviado.pausado !== undefined) novo.situacao = enviado.pausado ? "paused" : "published";
  return novo;
}

export type ResultadoDoSalvar =
  | { tipo: "ok"; rev: number }
  | { tipo: "rev"; mensagem: string }
  | { tipo: "campo"; campo: string; mensagem: string }
  | { tipo: "erro"; mensagem: string };

export const FALHA_AO_SALVAR = "Não deu pra salvar. Tente de novo.";

/** A resposta do `PATCH` em algo que a tela sabe mostrar. 409 `rev` pede Recarregar; 400 com `campo` vai para a aba dona. */
export function resultadoDoSalvar(status: number, corpo: unknown): ResultadoDoSalvar {
  const c = (typeof corpo === "object" && corpo !== null ? corpo : {}) as Partial<ErroDoChat> & { rev?: unknown };
  if (status === 200 && Number.isInteger(c.rev)) return { tipo: "ok", rev: c.rev as number };
  const mensagem = typeof c.error === "string" && c.error ? c.error : FALHA_AO_SALVAR;
  if (status === 409 && c.code === "rev") return { tipo: "rev", mensagem };
  if (status === 400 && typeof c.campo === "string" && c.campo) return { tipo: "campo", campo: c.campo, mensagem };
  return { tipo: "erro", mensagem };
}

/** A aba que mostra o campo do erro: "rascunho.nodes.2" → roteiro; "dominios.0" e "campaignId" → instalar. */
export function abaDoCampo(campo: string): "roteiro" | "aparencia" | "instalar" | null {
  const raiz = campo.split(".", 1)[0];
  if (raiz === "rascunho" || raiz === "nome") return "roteiro";
  if (raiz === "aparencia") return "aparencia";
  if (raiz === "ajustes" || raiz === "dominios" || raiz === "campaignId") return "instalar";
  return null;
}
```

- [ ] **Step 4: Rodar e ver passar**

Rodar `src/lib/chat/editor.test.ts`. Expected: 5 testes, PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/lib/chat/editor.ts apps/web/src/lib/chat/editor.test.ts
git commit -m "feat(chat): pure editor rules (diff, save result, field to tab)"
```

### Task 12: Estado do editor e as abas vazias

**Files:**
- Create: `apps/web/src/components/painel/chat/use-editor-do-chat.ts`
- Create: `apps/web/src/components/painel/chat/abas.tsx`
- Create: `apps/web/src/components/painel/chat/aba-roteiro.tsx`, `aba-aparencia.tsx`, `aba-instalar.tsx`, `aba-conversas.tsx`

**Interfaces:**
- Consome: `GET`, `PATCH` e `DELETE /api/chat-do-site/[id]` (Parte 1); `edicaoDe`, `mudancaDe`, `estaSujo`, `aplicarSalvo`, `resultadoDoSalvar`, `FALHA_AO_SALVAR`, `EdicaoDoChat` (Task 11); `ABAS_DO_CHAT`, `AbaDoChat`, `ChatDoPainel`, `RespostaDoChat`, `ErroDoChat` (Task 3); `authenticatedFetch` (`lib/supabase/client`); `useToast`.
- Produz (contrato para os PRs 8, 9 e 10):
  - `CargaDoChat = "carregando" | "ok" | "erro" | "desligado" | "nao-encontrado"`
  - `ErroDoEditor = { campo: string | null; mensagem: string; recarregar: boolean }`
  - `EditorDoChat = { carga; salvo: ChatDoPainel | null; edicao: EdicaoDoChat | null; pendencias: Pendencia[]; sujo; salvando; erro: ErroDoEditor | null; mudar(f); descartar(); salvar(): Promise<boolean>; alternarPausa(): Promise<boolean>; excluir(): Promise<boolean>; recarregar(); atualizarSalvo(f); limparErro() }`
  - `useEditorDoChat(id: string): EditorDoChat`
  - `PropsDaAba = { editor: EditorDoChat }`, `ROTULO_DA_ABA`, `BarraDeAbas`, `AbaEmBreve`
  - `AbaRoteiro`, `AbaAparencia`, `AbaInstalar`, `AbaConversas` (cada uma `(p: PropsDaAba) => JSX.Element`)

Como os PRs seguintes usam isto:
- **Ler:** `editor.edicao` (o que a tela mostra) e `editor.salvo` (o que está gravado: `rev`, `situacao`, `versaoPublicada`, `publicId`).
- **Editar:** `editor.mudar((e) => ({ ...e, aparencia: { ...e.aparencia, linha: "Vendas" } }))`. Nunca mexer em `edicao` no lugar: `mudar` recebe uma função que devolve a edição nova.
- **Salvar:** o botão Salvar é da casca (Task 13) e manda só os pedaços que mudaram. Uma aba que precisa salvar antes de agir (o PR 8 publica o rascunho salvo) chama `await editor.salvar()` e segue só com `true`.
- **Depois de uma ação própria** (o PR 8 publica e recebe `{ versao, rev }`): `editor.atualizarSalvo((c) => ({ ...c, rev, versaoPublicada: versao, situacao: "published" }))`. `recarregar()` refaz o `GET` e descarta a edição local.
- **Erro de campo:** `editor.erro.campo` é o caminho que a API devolveu (`rascunho.nodes.2.text`); a casca leva para a aba dona (`abaDoCampo`), e a aba mostra a mensagem perto do campo e chama `limparErro()` quando a pessoa corrige.
- **Pendências:** `editor.pendencias` é a lista do último `GET` (rascunho salvo). Pendência ao vivo do que está sendo editado é do PR 8 (`pendenciasDoRoteiro(editor.edicao.rascunho)`).
- Cada PR troca **só o arquivo da sua aba** (`aba-roteiro.tsx` no PR 8, `aba-aparencia.tsx` e `aba-instalar.tsx` no PR 9, `aba-conversas.tsx` no PR 10), mantendo o nome exportado e `PropsDaAba`.

Sem teste próprio nesta task: o hook só costura `fetch` e estado em volta das regras da Task 11 (testadas), e a barra de abas e as abas vazias são testadas pela casca na Task 13.

- [ ] **Step 1: O estado do editor**

```ts
// apps/web/src/components/painel/chat/use-editor-do-chat.ts
"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { useToast } from "@/components/toast";
import {
  aplicarSalvo,
  edicaoDe,
  estaSujo,
  FALHA_AO_SALVAR,
  mudancaDe,
  resultadoDoSalvar,
  type EdicaoDoChat,
} from "@/lib/chat/editor";
import type { ChatDoPainel, CorpoDoPatchDoChat, ErroDoChat, RespostaDoChat } from "@/lib/chat/painel";
import type { Pendencia } from "@/lib/chat/tipos";
import { authenticatedFetch } from "@/lib/supabase/client";

export type CargaDoChat = "carregando" | "ok" | "erro" | "desligado" | "nao-encontrado";

/** Erro do último salvar. `campo` leva para a aba dona; `recarregar` é o 409 de `rev` (outra pessoa salvou). */
export type ErroDoEditor = { campo: string | null; mensagem: string; recarregar: boolean };

/** Tudo o que a casca e as abas leem e fazem. As abas recebem isto inteiro (`PropsDaAba`). */
export type EditorDoChat = {
  carga: CargaDoChat;
  /** Última versão gravada, com `rev`. */
  salvo: ChatDoPainel | null;
  /** O que a tela mostra e as abas editam. */
  edicao: EdicaoDoChat | null;
  /** Pendências do rascunho salvo, do último `GET`. */
  pendencias: Pendencia[];
  sujo: boolean;
  salvando: boolean;
  erro: ErroDoEditor | null;
  mudar: (f: (e: EdicaoDoChat) => EdicaoDoChat) => void;
  descartar: () => void;
  /** Manda só os pedaços que mudaram. `true` = gravado (ou nada a gravar). */
  salvar: () => Promise<boolean>;
  /** `published` ↔ `paused`. Só com o chat já publicado. */
  alternarPausa: () => Promise<boolean>;
  /** Só rascunho nunca publicado. `true` = apagado; quem chama sai da tela. */
  excluir: () => Promise<boolean>;
  /** Refaz o `GET` e descarta a edição local. */
  recarregar: () => void;
  /** Depois de uma ação que já gravou do lado do servidor (publicar, PR 8). */
  atualizarSalvo: (f: (c: ChatDoPainel) => ChatDoPainel) => void;
  limparErro: () => void;
};

function urlDoChat(id: string): string {
  return `/api/chat-do-site/${encodeURIComponent(id)}`;
}

function ehRespostaDoChat(v: unknown): v is RespostaDoChat {
  const c = (v as { chat?: { id?: unknown; rev?: unknown } } | null)?.chat;
  return typeof c?.id === "string" && Number.isInteger(c.rev) && Array.isArray((v as { pendencias?: unknown }).pendencias);
}

/**
 * Estado do editor de um chat (PR 7; as abas dos PRs 8, 9 e 10 usam). Salvar é explícito, com trava
 * otimista por `rev` (409 → Recarregar). Fala com a API por `authenticatedFetch`: quem entrou pelo
 * Google só tem Bearer.
 */
export function useEditorDoChat(id: string): EditorDoChat {
  const toast = useToast();
  const [carga, setCarga] = useState<CargaDoChat>("carregando");
  const [salvo, setSalvo] = useState<ChatDoPainel | null>(null);
  const [edicao, setEdicao] = useState<EdicaoDoChat | null>(null);
  const [pendencias, setPendencias] = useState<Pendencia[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<ErroDoEditor | null>(null);
  const [rodada, setRodada] = useState(0);
  // O salvo de agora para as ações assíncronas (o estado da closure pode estar velho).
  const atual = useRef<ChatDoPainel | null>(null);
  useEffect(() => {
    atual.current = salvo;
  }, [salvo]);

  useEffect(() => {
    let cancelado = false;
    setCarga("carregando");
    void (async () => {
      try {
        const r = await authenticatedFetch(urlDoChat(id), { cache: "no-store" });
        const corpo: unknown = await r.json().catch(() => null);
        if (cancelado) return;
        if (r.status === 404) return setCarga("nao-encontrado");
        if (r.status === 403 && (corpo as ErroDoChat | null)?.code === "chat_disabled") return setCarga("desligado");
        if (!r.ok || !ehRespostaDoChat(corpo)) return setCarga("erro");
        setSalvo(corpo.chat);
        setEdicao(edicaoDe(corpo.chat));
        setPendencias(corpo.pendencias);
        setErro(null);
        setCarga("ok");
      } catch {
        if (!cancelado) setCarga("erro");
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [id, rodada]);

  const mudar = useCallback((f: (e: EdicaoDoChat) => EdicaoDoChat) => {
    setEdicao((e) => (e ? f(e) : e));
  }, []);

  const descartar = useCallback(() => {
    if (!atual.current) return;
    setEdicao(edicaoDe(atual.current));
    setErro(null);
    toast("Alterações descartadas.");
  }, [toast]);

  /** Um `PATCH` com `rev`; aplica no salvo o que foi mandado. */
  const enviar = useCallback(
    async (pedacos: Omit<CorpoDoPatchDoChat, "rev">): Promise<boolean> => {
      const base = atual.current;
      if (!base) return false;
      setSalvando(true);
      try {
        const r = await authenticatedFetch(urlDoChat(id), {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ rev: base.rev, ...pedacos } satisfies CorpoDoPatchDoChat),
        });
        const resultado = resultadoDoSalvar(r.status, await r.json().catch(() => null));
        if (resultado.tipo === "ok") {
          const novo = aplicarSalvo(base, pedacos, resultado.rev, new Date().toISOString());
          atual.current = novo;
          setSalvo(novo);
          setErro(null);
          return true;
        }
        if (resultado.tipo === "rev") setErro({ campo: null, mensagem: resultado.mensagem, recarregar: true });
        else if (resultado.tipo === "campo") setErro({ campo: resultado.campo, mensagem: resultado.mensagem, recarregar: false });
        else toast(resultado.mensagem, "error");
        return false;
      } catch {
        toast(FALHA_AO_SALVAR, "error");
        return false;
      } finally {
        setSalvando(false);
      }
    },
    [id, toast],
  );

  const salvar = useCallback(async (): Promise<boolean> => {
    if (!atual.current || !edicao) return false;
    const pedacos = mudancaDe(atual.current, edicao);
    if (Object.keys(pedacos).length === 0) return true;
    const ok = await enviar(pedacos);
    if (ok) toast("Chat salvo.");
    return ok;
  }, [edicao, enviar, toast]);

  const alternarPausa = useCallback(async (): Promise<boolean> => {
    const base = atual.current;
    if (!base || base.versaoPublicada === null) return false;
    const pausar = base.situacao === "published";
    const ok = await enviar({ pausado: pausar });
    if (ok) toast(pausar ? "Chat pausado. Pode levar alguns minutos para sumir dos sites." : "Chat no ar de novo.");
    return ok;
  }, [enviar, toast]);

  const excluir = useCallback(async (): Promise<boolean> => {
    try {
      const r = await authenticatedFetch(urlDoChat(id), { method: "DELETE" });
      if (r.ok) {
        toast("Rascunho apagado.");
        return true;
      }
      const corpo = (await r.json().catch(() => null)) as ErroDoChat | null;
      toast(corpo?.error ?? "Não deu pra apagar. Tente de novo.", "error");
      return false;
    } catch {
      toast("Não deu pra apagar. Tente de novo.", "error");
      return false;
    }
  }, [id, toast]);

  const recarregar = useCallback(() => setRodada((n) => n + 1), []);
  const atualizarSalvo = useCallback((f: (c: ChatDoPainel) => ChatDoPainel) => {
    setSalvo((c) => {
      const novo = c ? f(c) : c;
      atual.current = novo;
      return novo;
    });
  }, []);
  const limparErro = useCallback(() => setErro(null), []);

  return {
    carga,
    salvo,
    edicao,
    pendencias,
    sujo: salvo !== null && edicao !== null && estaSujo(salvo, edicao),
    salvando,
    erro,
    mudar,
    descartar,
    salvar,
    alternarPausa,
    excluir,
    recarregar,
    atualizarSalvo,
    limparErro,
  };
}
```

- [ ] **Step 2: A barra de abas e o estado vazio**

```tsx
// apps/web/src/components/painel/chat/abas.tsx
"use client";

import React from "react";
import { ABAS_DO_CHAT, type AbaDoChat } from "@/lib/chat/painel";
import { cn } from "@/lib/utils";

import type { EditorDoChat } from "./use-editor-do-chat";

/** O que toda aba recebe. Os PRs 8, 9 e 10 trocam o arquivo da aba e mantêm esta forma. */
export type PropsDaAba = { editor: EditorDoChat };

export const ROTULO_DA_ABA: Record<AbaDoChat, string> = {
  roteiro: "Roteiro",
  aparencia: "Aparência",
  instalar: "Instalar",
  conversas: "Conversas",
};

const FOCO = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500";

/** Abas por `?aba=` (a rota troca a busca; a barra só avisa). A aba "Resultados" do mockup é da fase 3. */
export function BarraDeAbas({ ativa, aoEscolher }: { ativa: AbaDoChat; aoEscolher: (aba: AbaDoChat) => void }) {
  return (
    <div role="tablist" aria-label="Partes do chat" className="mt-5 flex gap-1 overflow-x-auto border-b border-line-200">
      {ABAS_DO_CHAT.map((aba) => (
        <button
          key={aba}
          type="button"
          role="tab"
          id={`aba-${aba}`}
          aria-selected={aba === ativa}
          aria-controls="painel-da-aba"
          tabIndex={aba === ativa ? 0 : -1}
          onClick={() => aoEscolher(aba)}
          className={cn(
            "-mb-px min-h-11 whitespace-nowrap border-b-2 px-3 text-15 font-semibold transition-colors",
            aba === ativa ? "border-cobalt-500 text-volt-950" : "border-transparent text-slate-600 hover:text-volt-950",
            FOCO,
          )}
        >
          {ROTULO_DA_ABA[aba]}
        </button>
      ))}
    </div>
  );
}

/** Aba que ainda não tem conteúdo neste PR. */
export function AbaEmBreve({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <section className="pn-card mt-4 rounded-xl p-6">
      <h2 className="font-brand text-20 font-bold text-volt-950">{titulo}</h2>
      <p className="mt-2 max-w-[60ch] text-15 text-slate-600">{texto}</p>
    </section>
  );
}
```

- [ ] **Step 3: As quatro abas vazias**

```tsx
// apps/web/src/components/painel/chat/aba-roteiro.tsx
"use client";

import React from "react";
import { AbaEmBreve, type PropsDaAba } from "./abas";

/** Roteiro: o PR 8 troca este arquivo pelo editor em lista. */
export function AbaRoteiro({ editor }: PropsDaAba) {
  const nome = editor.salvo?.nome ?? "este chat";
  return <AbaEmBreve titulo="Roteiro" texto={`Em breve você edita aqui as mensagens, as perguntas e os finais de ${nome}.`} />;
}
```

```tsx
// apps/web/src/components/painel/chat/aba-aparencia.tsx
"use client";

import React from "react";
import { AbaEmBreve, type PropsDaAba } from "./abas";

/** Aparência: o PR 9 troca este arquivo. */
export function AbaAparencia({ editor }: PropsDaAba) {
  const nome = editor.salvo?.nome ?? "este chat";
  return <AbaEmBreve titulo="Aparência" texto={`Em breve você escolhe aqui o nome, a foto, as cores e o balão de ${nome}.`} />;
}
```

```tsx
// apps/web/src/components/painel/chat/aba-instalar.tsx
"use client";

import React from "react";
import { AbaEmBreve, type PropsDaAba } from "./abas";

/** Instalar: o PR 9 troca este arquivo. */
export function AbaInstalar({ editor }: PropsDaAba) {
  const nome = editor.salvo?.nome ?? "este chat";
  return <AbaEmBreve titulo="Instalar" texto={`Em breve você pega aqui a linha para colar no site e escolhe onde ${nome} pode abrir.`} />;
}
```

```tsx
// apps/web/src/components/painel/chat/aba-conversas.tsx
"use client";

import React from "react";
import { AbaEmBreve, type PropsDaAba } from "./abas";

/** Conversas: o PR 10 troca este arquivo. */
export function AbaConversas({ editor }: PropsDaAba) {
  const nome = editor.salvo?.nome ?? "este chat";
  return <AbaEmBreve titulo="Conversas" texto={`Em breve você vê aqui quem conversou com ${nome}, quem passou e quem parou.`} />;
}
```

- [ ] **Step 4: Tipos e lint**

De `apps/web`: `npx tsc --noEmit --project tsconfig.json` e `npx eslint src/components/painel/chat`. Expected: nenhum erro nem aviso.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/components/painel/chat
git commit -m "feat(chat): editor state hook and empty editor tabs"
```

### Task 13: Casca do editor e a rota `/painel/chat-do-site/[id]`

**Files:**
- Create: `apps/web/src/components/painel/chat/editor.tsx`
- Create: `apps/web/src/app/painel/chat-do-site/[id]/page.tsx`
- Test: `apps/web/src/components/painel/chat/editor.test.ts`

**Interfaces:**
- Consome: `useEditorDoChat`, `EditorDoChat` (Task 12); `BarraDeAbas`, `PropsDaAba` e as quatro abas (Task 12); `abaDoCampo` (Task 11); `abaDoChat`, `AbaDoChat`, `ROTULO_DA_SITUACAO`, `situacaoNoCabecalho` (Task 3); `ErroDeCarga`, `useConfirmacao`.
- Produz: `ABA_DO_EDITOR: Record<AbaDoChat, (p: PropsDaAba) => React.JSX.Element>`; `TelaDoEditorDoChat({ editor, aba, aoEscolherAba, aoExcluir })` (pura, testável); `EditorDoChatDoSite({ id, aba, aoEscolherAba })`; a rota.

Cabeçalho (mockup `Editor-lista`, só a parte da fase 1): caminho `Chat do site › <nome>`, título com o nome, o chip da situação e a linha `situacaoNoCabecalho`. À direita: com alteração, `Alterações não salvas · Descartar · Salvar`; chat já publicado, `Pausar` ou `Retomar`; rascunho nunca publicado, `Apagar rascunho`. "Testar conversa" e "Publicar alterações" do mockup são do PR 8, que os acrescenta em `AcoesDoChat`. O nome do chat se edita na aba Roteiro (PR 8); aqui ele só aparece.

- [ ] **Step 1: Escrever o teste**

```ts
// apps/web/src/components/painel/chat/editor.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { edicaoDe } from "@/lib/chat/editor";
import { MODELOS } from "@/lib/chat/modelos";
import type { AbaDoChat, ChatDoPainel } from "@/lib/chat/painel";
import { AJUSTES_PADRAO, APARENCIA_PADRAO } from "@/lib/chat/schema";

import { TelaDoEditorDoChat } from "./editor";
import type { EditorDoChat } from "./use-editor-do-chat";

const noop = () => {};
const sim = async () => true;

// Dados fictícios: nada da loja-piloto (repo público).
const CHAT: ChatDoPainel = {
  id: "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a",
  publicId: "gw_abcdefgh12345678",
  nome: "Chat da Loja Exemplo",
  situacao: "published",
  versaoPublicada: 1,
  rev: 3,
  rascunho: JSON.parse(JSON.stringify(MODELOS[1].roteiro)),
  aparencia: APARENCIA_PADRAO,
  ajustes: AJUSTES_PADRAO,
  dominios: ["loja-exemplo.com.br"],
  campaignId: null,
  criadoEm: "2026-12-01T12:00:00.000Z",
  atualizadoEm: "2026-12-01T12:00:00.000Z",
};

function editor(over: Partial<EditorDoChat> = {}): EditorDoChat {
  return {
    carga: "ok",
    salvo: CHAT,
    edicao: edicaoDe(CHAT),
    pendencias: [],
    sujo: false,
    salvando: false,
    erro: null,
    mudar: noop,
    descartar: noop,
    salvar: sim,
    alternarPausa: sim,
    excluir: sim,
    recarregar: noop,
    atualizarSalvo: noop,
    limparErro: noop,
    ...over,
  };
}

const tela = (e: EditorDoChat, aba: AbaDoChat = "roteiro") =>
  renderToStaticMarkup(createElement(TelaDoEditorDoChat, { editor: e, aba, aoEscolherAba: noop, aoExcluir: noop }));

test("cabeçalho: caminho, nome, situação e a linha de onde está no ar", () => {
  const h = tela(editor());
  assert.match(h, /href="\/painel\/chat-do-site"[^>]*>Chat do site<\/a>/);
  assert.match(h, /<h1[^>]*>Chat da Loja Exemplo<\/h1>/);
  assert.match(h, /<span class="pn-chip[^"]*">No ar<\/span>/);
  assert.match(h, /No ar em loja-exemplo\.com\.br/);
});

test("as quatro abas, a ativa marcada, e o painel da aba ativa", () => {
  const h = tela(editor(), "instalar");
  for (const rotulo of ["Roteiro", "Aparência", "Instalar", "Conversas"]) assert.match(h, new RegExp(`role="tab"[^>]*>${rotulo}</button>`));
  assert.match(h, /id="aba-instalar" aria-selected="true"/);
  assert.match(h, /id="aba-roteiro" aria-selected="false"/);
  assert.match(h, /role="tabpanel" id="painel-da-aba" aria-labelledby="aba-instalar"/);
  assert.match(h, /pega aqui a linha para colar no site/);
  assert.doesNotMatch(h, /Resultados/);
});

test("ações: Salvar só com alteração; Pausar no ar; Retomar pausado; Apagar só em rascunho nunca publicado", () => {
  const limpo = tela(editor());
  assert.doesNotMatch(limpo, /Alterações não salvas/);
  assert.match(limpo, />Pausar<\/button>/);
  assert.doesNotMatch(limpo, /Apagar rascunho/);

  const sujo = tela(editor({ sujo: true }));
  assert.match(sujo, /Alterações não salvas/);
  assert.match(sujo, />Descartar<\/button>/);
  assert.match(sujo, />Salvar<\/button>/);

  assert.match(tela(editor({ salvo: { ...CHAT, situacao: "paused" } })), />Retomar<\/button>/);

  const rascunho = tela(editor({ salvo: { ...CHAT, situacao: "draft", versaoPublicada: null } }));
  assert.match(rascunho, /Rascunho · ainda não publicado/);
  assert.match(rascunho, />Apagar rascunho<\/button>/);
  assert.doesNotMatch(rascunho, />Pausar<\/button>/);
});

test("erro de rev pede Recarregar; erro de campo mostra a mensagem", () => {
  const rev = tela(editor({ erro: { campo: null, mensagem: "Outra pessoa salvou antes. Recarregue pra ver a versão nova.", recarregar: true } }));
  assert.match(rev, /role="alert"[^>]*>[\s\S]*Outra pessoa salvou antes/);
  assert.match(rev, />Recarregar<\/button>/);
  const campo = tela(editor({ erro: { campo: "dominios.0", mensagem: "Endereço de site inválido.", recarregar: false } }));
  assert.match(campo, /Endereço de site inválido\./);
  assert.doesNotMatch(campo, />Recarregar<\/button>/);
});

test("estados de carga: esqueleto, erro, desligado e não encontrado", () => {
  assert.match(tela(editor({ carga: "carregando", salvo: null, edicao: null })), /Carregando o chat/);
  assert.match(tela(editor({ carga: "erro", salvo: null, edicao: null })), /Não deu pra abrir o chat\./);
  assert.match(tela(editor({ carga: "desligado", salvo: null, edicao: null })), /O Chat do site ainda não foi liberado para a sua loja\./);
  const sumiu = tela(editor({ carga: "nao-encontrado", salvo: null, edicao: null }));
  assert.match(sumiu, /Chat não encontrado\./);
  assert.match(sumiu, /href="\/painel\/chat-do-site"/);
});
```

- [ ] **Step 2: Rodar e ver falhar**

Rodar `src/components/painel/chat/editor.test.ts`. Expected: FAIL, `Cannot find module './editor'`.

- [ ] **Step 3: A casca do editor**

```tsx
// apps/web/src/components/painel/chat/editor.tsx
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useEffect } from "react";

import { useConfirmacao } from "@/components/painel/confirmacao";
import { ErroDeCarga } from "@/components/painel/erro-de-carga";
import { abaDoCampo } from "@/lib/chat/editor";
import { ROTULO_DA_SITUACAO, situacaoNoCabecalho, type AbaDoChat } from "@/lib/chat/painel";
import { cn } from "@/lib/utils";

import { AbaAparencia } from "./aba-aparencia";
import { AbaConversas } from "./aba-conversas";
import { AbaInstalar } from "./aba-instalar";
import { AbaRoteiro } from "./aba-roteiro";
import { BarraDeAbas, type PropsDaAba } from "./abas";
import { useEditorDoChat, type EditorDoChat } from "./use-editor-do-chat";

const FOCO = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500";
const PRIMARIO = `inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-cobalt-500 px-4 text-15 font-semibold text-paper-0 transition-colors hover:bg-cobalt-700 disabled:cursor-not-allowed disabled:opacity-45 ${FOCO}`;
const SECUNDARIO = `inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-line-200 bg-paper-0 px-4 text-15 font-semibold text-volt-950 transition-colors hover:border-slate-600 disabled:cursor-not-allowed disabled:opacity-45 ${FOCO}`;
const FANTASMA = `inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-lg px-3 text-15 font-semibold text-slate-600 transition-colors hover:text-volt-950 ${FOCO}`;
const COLUNA = "mx-auto flex w-full max-w-5xl flex-col px-4 py-5 lg:py-8";

/** A aba de cada `?aba=`. Os PRs 8, 9 e 10 trocam o arquivo da aba, não este mapa. */
export const ABA_DO_EDITOR: Record<AbaDoChat, (p: PropsDaAba) => React.JSX.Element> = {
  roteiro: AbaRoteiro,
  aparencia: AbaAparencia,
  instalar: AbaInstalar,
  conversas: AbaConversas,
};

/** O editor de um chat: liga o estado (`useEditorDoChat`) à tela e leva o erro de campo para a aba dona. */
export function EditorDoChatDoSite({ id, aba, aoEscolherAba }: { id: string; aba: AbaDoChat; aoEscolherAba: (aba: AbaDoChat) => void }) {
  const editor = useEditorDoChat(id);
  const router = useRouter();
  const { pedirConfirmacao, folhaDeConfirmacao } = useConfirmacao();

  const dona = editor.erro?.campo ? abaDoCampo(editor.erro.campo) : null;
  useEffect(() => {
    if (dona && dona !== aba) aoEscolherAba(dona);
  }, [dona, aba, aoEscolherAba]);

  async function excluir() {
    const ok = await pedirConfirmacao({
      titulo: "Apagar este rascunho?",
      texto: "O chat ainda não foi publicado, então nenhum site usa. Não dá para desfazer.",
      rotulo: "Apagar rascunho",
      destrutivo: true,
    });
    if (ok && (await editor.excluir())) router.push("/painel/chat-do-site");
  }

  return (
    <>
      <TelaDoEditorDoChat editor={editor} aba={aba} aoEscolherAba={aoEscolherAba} aoExcluir={() => void excluir()} />
      {folhaDeConfirmacao}
    </>
  );
}

function ChipDaSituacao({ situacao }: { situacao: keyof typeof ROTULO_DA_SITUACAO }) {
  return (
    <span className={cn("pn-chip", situacao === "published" && "bg-success-700/10 text-success-700")}>{ROTULO_DA_SITUACAO[situacao]}</span>
  );
}

/** Salvar, pausar, apagar. O PR 8 acrescenta aqui "Testar conversa" e "Publicar alterações". */
function AcoesDoChat({ editor, aoExcluir }: { editor: EditorDoChat; aoExcluir: () => void }) {
  const salvo = editor.salvo;
  if (!salvo) return null;
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      {editor.sujo && (
        <>
          <span className="inline-flex items-center gap-2 text-13 text-slate-600">
            <span aria-hidden="true" className="h-2 w-2 flex-none rounded-full bg-quase" />
            Alterações não salvas
          </span>
          <button type="button" onClick={editor.descartar} className={FANTASMA}>
            Descartar
          </button>
          <button type="button" onClick={() => void editor.salvar()} disabled={editor.salvando} className={PRIMARIO}>
            {editor.salvando ? "Salvando…" : "Salvar"}
          </button>
        </>
      )}
      {salvo.versaoPublicada !== null ? (
        <button type="button" onClick={() => void editor.alternarPausa()} disabled={editor.salvando} className={SECUNDARIO}>
          {salvo.situacao === "paused" ? "Retomar" : "Pausar"}
        </button>
      ) : (
        <button type="button" onClick={aoExcluir} disabled={editor.salvando} className={FANTASMA}>
          Apagar rascunho
        </button>
      )}
    </div>
  );
}

function Caminho({ nome }: { nome?: string }) {
  return (
    <nav aria-label="Caminho" className="text-13 text-slate-600">
      <Link href="/painel/chat-do-site" className={cn("font-semibold hover:text-volt-950", FOCO)}>
        Chat do site
      </Link>
      {nome && <span aria-hidden="true"> › </span>}
      {nome && <span>{nome}</span>}
    </nav>
  );
}

/** A tela, sem estado próprio: o teste monta com um `EditorDoChat` de mentira. */
export function TelaDoEditorDoChat({
  editor,
  aba,
  aoEscolherAba,
  aoExcluir,
}: {
  editor: EditorDoChat;
  aba: AbaDoChat;
  aoEscolherAba: (aba: AbaDoChat) => void;
  aoExcluir: () => void;
}) {
  const { salvo } = editor;

  if (editor.carga === "carregando") {
    return (
      <div className={COLUNA}>
        <Caminho />
        <div role="status" className="mt-6 space-y-3">
          <span className="sr-only">Carregando o chat…</span>
          <div aria-hidden="true" className="pn-skeleton h-12 rounded-xl" />
          <div aria-hidden="true" className="pn-skeleton h-72 rounded-xl" />
        </div>
      </div>
    );
  }
  if (editor.carga === "desligado") {
    return (
      <div className={COLUNA}>
        <Caminho />
        <p className="mt-6 text-sm text-neutral-700">O Chat do site ainda não foi liberado para a sua loja.</p>
      </div>
    );
  }
  if (editor.carga === "nao-encontrado") {
    return (
      <div className={COLUNA}>
        <Caminho />
        <p className="mt-6 text-15 text-volt-950">Chat não encontrado.</p>
        <Link href="/painel/chat-do-site" className={cn(SECUNDARIO, "mt-4 self-start")}>
          Ver os chats da loja
        </Link>
      </div>
    );
  }
  if (editor.carga === "erro" || !salvo) {
    return (
      <div className={COLUNA}>
        <Caminho />
        <div className="mt-6">
          <ErroDeCarga titulo="Não deu pra abrir o chat." aoTentarDeNovo={editor.recarregar} />
        </div>
      </div>
    );
  }

  const Aba = ABA_DO_EDITOR[aba];
  return (
    <div className={COLUNA}>
      <Caminho nome={salvo.nome} />
      <header className="mt-2 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-brand text-28 font-bold tracking-[-0.4px] text-volt-950">{salvo.nome}</h1>
            <ChipDaSituacao situacao={salvo.situacao} />
          </div>
          <p className="mt-1 text-15 text-slate-600">{situacaoNoCabecalho(salvo)}</p>
        </div>
        <AcoesDoChat editor={editor} aoExcluir={aoExcluir} />
      </header>

      {editor.erro && (
        <div role="alert" className="pn-aviso mt-4 flex flex-wrap items-center gap-3 rounded-[var(--radius-control)]">
          <p className="min-w-0 flex-1 text-15">{editor.erro.mensagem}</p>
          {editor.erro.recarregar && (
            <button type="button" onClick={editor.recarregar} className={SECUNDARIO}>
              Recarregar
            </button>
          )}
        </div>
      )}

      <BarraDeAbas ativa={aba} aoEscolher={aoEscolherAba} />
      <div role="tabpanel" id="painel-da-aba" aria-labelledby={`aba-${aba}`}>
        <Aba editor={editor} />
      </div>
    </div>
  );
}
```

- [ ] **Step 4: A rota**

```tsx
// apps/web/src/app/painel/chat-do-site/[id]/page.tsx
"use client";

import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback } from "react";

import { EditorDoChatDoSite } from "@/components/painel/chat/editor";
import { abaDoChat, type AbaDoChat } from "@/lib/chat/painel";

/** `useSearchParams` pede uma fronteira de Suspense (molde: `app/painel/configuracoes/page.tsx`). */
function Editor() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const aba = abaDoChat(useSearchParams().get("aba"));
  const escolher = useCallback(
    (nova: AbaDoChat) => {
      const base = `/painel/chat-do-site/${encodeURIComponent(id)}`;
      router.replace(nova === "roteiro" ? base : `${base}?aba=${nova}`, { scroll: false });
    },
    [id, router],
  );
  return <EditorDoChatDoSite id={id} aba={aba} aoEscolherAba={escolher} />;
}

/** Editor de um chat do site (PR 7: a casca com as abas; os PRs 8, 9 e 10 enchem cada aba). */
export default function PainelChatDoSiteEditor() {
  return (
    <Suspense fallback={null}>
      <Editor />
    </Suspense>
  );
}
```

- [ ] **Step 5: Rodar e ver passar**

Rodar `src/components/painel/chat/editor.test.ts`. Expected: 5 testes, PASS. Se o markup do React mudar a ordem dos atributos (`id="aba-instalar" aria-selected="true"`), ajustar a expressão do teste à ordem que o JSX declara, não o componente.

- [ ] **Step 6: Commit**

```powershell
git add apps/web/src/components/painel/chat/editor.tsx apps/web/src/components/painel/chat/editor.test.ts "apps/web/src/app/painel/chat-do-site/[id]/page.tsx"
git commit -m "feat(chat): editor shell with header, save, pause and tabs"
```

### Task 14: Lista, modelos e o item de menu

**Files:**
- Create: `apps/web/src/components/painel/chat/chats.tsx`
- Create: `apps/web/src/app/painel/chat-do-site/page.tsx`
- Modify: `apps/web/src/lib/painel-nav.ts`, `apps/web/src/lib/painel-nav.test.ts`
- Test: `apps/web/src/components/painel/chat/chats.test.ts`

**Interfaces:**
- Consome: `GET` e `POST /api/chat-do-site` (Parte 1); `MODELOS`, `ChaveDoModelo` (PR 2); `ResumoDoChat`, `RespostaDaListaDeChats`, `RespostaDoNovoChat`, `ErroDoChat`, `ROTULO_DA_SITUACAO`, `linhaDoChat`, `instaladoEm`, `numerosDaLinha` (Task 3).
- Produz: `TelaDosChats` (pura, testável), `ChatsDoSite`, a rota `/painel/chat-do-site`, o item `CHAT_DO_SITE` do menu.

Textos (mockup `Painel-lista`, sem o nome da loja e sem os números de exemplo):
- Título `Chat do site`; abaixo: `Um pré-atendimento que você instala em qualquer site com uma linha. Ele faz as suas perguntas, separa quem serve de quem não serve e entrega o lead pronto no WhatsApp.`; botão `Novo chat` (leva a "Começar por um modelo").
- `Qualificado` — `vira lead: entra em Anúncios, conta no pixel e cruza com o Bling.`; `Desqualificado` — `não vira lead: fica só na contagem, sem nome nem número.`
- `Seus chats` · `Últimos 7 dias`; colunas `Chat`, `Instalado em`, `Situação`, `Conversas`, `Qualificados`, `Passam`, `Última conversa`, `Ações` (link `Abrir`). Sem chat: `Nenhum chat ainda. Comece por um modelo aqui embaixo.`
- `Começar por um modelo` — `O modelo já vem com perguntas, finais e textos. Você troca o que quiser antes de publicar.`; um cartão por `MODELOS` (nome, descrição, passos), botão `Usar este modelo` (o `em-branco`: `Começar em branco`).

Menu: o índice diz "logo depois de Páginas", mas esse lugar é do Link da bio, com teste (`lotar.indexOf("/painel/link-da-bio") === lotar.indexOf("/painel/pages") + 1`). O Chat do site entra logo depois do Link da bio (registrado em "Desvios do índice").

- [ ] **Step 1: Escrever os testes**

```ts
// apps/web/src/components/painel/chat/chats.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { ResumoDoChat } from "@/lib/chat/painel";

import { TelaDosChats, type PropsDaTelaDosChats } from "./chats";

const noop = () => {};
const AGORA = new Date("2026-12-07T15:00:00.000Z");

// Dados fictícios: nada da loja-piloto (repo público).
const NO_AR: ResumoDoChat = {
  id: "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a",
  publicId: "gw_abcdefgh12345678",
  nome: "Pré-atendimento da Loja Exemplo",
  situacao: "published",
  versaoPublicada: 2,
  dominios: ["loja-exemplo.com.br"],
  perguntas: 5,
  finaisDesqualificados: 3,
  criadoEm: "2026-12-01T12:00:00.000Z",
  atualizadoEm: "2026-12-02T12:00:00.000Z",
  numeros: null,
};
const RASCUNHO: ResumoDoChat = {
  ...NO_AR,
  id: "6e5d4c3b-2a1f-4e0d-9c8b-7a6f5e4d3c2b",
  nome: "Teste de perguntas novas",
  situacao: "draft",
  versaoPublicada: null,
  dominios: [],
  perguntas: 7,
};

const tela = (over: Partial<PropsDaTelaDosChats> = {}) =>
  renderToStaticMarkup(
    createElement(TelaDosChats, { carga: "ok", chats: [NO_AR, RASCUNHO], agora: AGORA, criando: null, aoCriar: noop, aoTentarDeNovo: noop, ...over }),
  );

test("cabeçalho e as duas explicações", () => {
  const h = tela();
  assert.match(h, /<h1[^>]*>Chat do site<\/h1>/);
  assert.match(h, /Um pré-atendimento que você instala em qualquer site com uma linha\./);
  assert.match(h, /href="#modelos"[^>]*>Novo chat<\/a>/);
  assert.match(h, /Qualificado<\/strong> vira lead: entra em Anúncios, conta no pixel e cruza com o Bling\./);
  assert.match(h, /Desqualificado<\/strong> não vira lead: fica só na contagem, sem nome nem número\./);
});

test("tabela: as colunas, a linha de cada chat e o link para abrir", () => {
  const h = tela();
  for (const coluna of ["Chat", "Instalado em", "Situação", "Conversas", "Qualificados", "Passam", "Última conversa", "Ações"]) {
    assert.match(h, new RegExp(`<th[^>]*>${coluna}</th>`));
  }
  assert.match(h, /Pré-atendimento da Loja Exemplo/);
  assert.match(h, /5 perguntas · 3 finais desqualificados/);
  assert.match(h, /loja-exemplo\.com\.br/);
  assert.match(h, />No ar<\/span>/);
  assert.match(h, /Rascunho · 7 perguntas/);
  assert.match(h, /ainda não instalado/);
  assert.match(h, />Rascunho<\/span>/);
  assert.match(h, new RegExp(`href="/painel/chat-do-site/${NO_AR.id}"[^>]*>Abrir`));
  // Sem números até o PR 10: quatro travessões por linha.
  assert.equal((h.match(/<td[^>]*>—<\/td>/g) ?? []).length, 8);
});

test("sem chat: o texto do vazio, sem tabela", () => {
  const h = tela({ chats: [] });
  assert.match(h, /Nenhum chat ainda\. Comece por um modelo aqui embaixo\./);
  assert.doesNotMatch(h, /<table/);
});

test("os três modelos, com os passos e o botão de cada um", () => {
  const h = tela();
  assert.match(h, /id="modelos"/);
  assert.match(h, /O modelo já vem com perguntas, finais e textos\./);
  assert.equal((h.match(/>Usar este modelo<\/button>/g) ?? []).length, 2);
  assert.equal((h.match(/>Começar em branco<\/button>/g) ?? []).length, 1);
  assert.match(h, /Pede o WhatsApp/);
});

test("criando: todos os botões de modelo travados e o do modelo escolhido diz Criando", () => {
  const h = tela({ criando: "simples" });
  assert.equal((h.match(/<button[^>]*disabled=""[^>]*>(Usar este modelo|Começar em branco|Criando…)<\/button>/g) ?? []).length, 3);
  assert.equal((h.match(/>Criando…<\/button>/g) ?? []).length, 1);
});

test("carregando, erro e desligado", () => {
  assert.match(tela({ carga: "carregando", chats: [] }), /Carregando os chats/);
  assert.match(tela({ carga: "erro", chats: [] }), /Não deu pra carregar os chats\./);
  const desligado = tela({ carga: "desligado", chats: [] });
  assert.match(desligado, /O Chat do site ainda não foi liberado para a sua loja\./);
  assert.doesNotMatch(desligado, /Começar por um modelo/);
});
```

No fim de `apps/web/src/lib/painel-nav.test.ts` (e `MessagesSquare` no import de `lucide-react`: `import { Link2, MessagesSquare } from "lucide-react";`):

```ts
test("Chat do site fica em Lotar logo depois do Link da bio, só com a liberação, fora das barras, e a vendedora não vê", () => {
  const lotar = NAV_ALL.filter((i) => i.grupo === "lotar").map((i) => i.href);
  assert.equal(lotar.indexOf("/painel/chat-do-site"), lotar.indexOf("/painel/link-da-bio") + 1);
  const chat = item("/painel/chat-do-site");
  assert.equal(chat.label, "Chat do site");
  assert.equal(chat.icon, MessagesSquare);
  assert.equal(chat.requer, "chat");
  assert.equal(chat.modulo, undefined);
  const ligado = { instagram: false, recuperar: false, rastreio: false, chat: true };
  const desligado = { ...ligado, chat: false };
  for (const acesso of [DONO, OPERADOR]) {
    assert.equal(visivelNoMenu(chat, acesso, ligado), true);
    assert.equal(visivelNoMenu(chat, acesso, desligado), false);
    assert.equal(visivelNoMenu(chat, acesso, null), false);
  }
  assert.equal(visivelNoMenu(chat, VENDEDORA_POSTA, ligado), false);
  for (const barra of [NAV_BARRA_DESKTOP, NAV_BARRA_ESQUERDA, NAV_BARRA_DIREITA, NAV_MOBILE_PRIMARY]) {
    assert.ok(!barra.some((i) => i.href === "/painel/chat-do-site"));
  }
  assert.ok(!itensDaBarra(DONO, ligado).some((i) => i.href === "/painel/chat-do-site"));
});
```

- [ ] **Step 2: Rodar e ver falhar**

Rodar `src/components/painel/chat/chats.test.ts` e `src/lib/painel-nav.test.ts`. Expected: FAIL, `Cannot find module './chats'` e `Cannot read properties of undefined (reading 'label')` no teste novo do menu.

- [ ] **Step 3: A tela**

```tsx
// apps/web/src/components/painel/chat/chats.tsx
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useCallback, useEffect, useState } from "react";

import { ErroDeCarga } from "@/components/painel/erro-de-carga";
import { useToast } from "@/components/toast";
import { MODELOS, type ChaveDoModelo } from "@/lib/chat/modelos";
import {
  instaladoEm,
  linhaDoChat,
  numerosDaLinha,
  ROTULO_DA_SITUACAO,
  type ErroDoChat,
  type RespostaDaListaDeChats,
  type RespostaDoNovoChat,
  type ResumoDoChat,
} from "@/lib/chat/painel";
import { authenticatedFetch } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

const FOCO = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500";
const PRIMARIO = `inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-cobalt-500 px-4 text-15 font-semibold text-paper-0 transition-colors hover:bg-cobalt-700 disabled:cursor-not-allowed disabled:opacity-45 ${FOCO}`;
const SECUNDARIO = `inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-line-200 bg-paper-0 px-4 text-15 font-semibold text-volt-950 transition-colors hover:border-slate-600 disabled:cursor-not-allowed disabled:opacity-45 ${FOCO}`;
const COLUNA = "mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-5 lg:py-8";
const TH = "px-3 py-2 text-left text-13 font-semibold text-slate-600";
const TD = "px-3 py-3 align-top text-15 text-volt-950";

export type CargaDaLista = "carregando" | "ok" | "erro" | "desligado";

export type PropsDaTelaDosChats = {
  carga: CargaDaLista;
  chats: ResumoDoChat[];
  agora: Date;
  /** O modelo que está sendo criado agora; `null` = nenhum. */
  criando: ChaveDoModelo | null;
  aoCriar: (modelo: ChaveDoModelo) => void;
  aoTentarDeNovo: () => void;
};

/** Lista "Seus chats" e "Começar por um modelo" (PR 7). Liga a API à `TelaDosChats`. */
export function ChatsDoSite() {
  const router = useRouter();
  const toast = useToast();
  const [carga, setCarga] = useState<CargaDaLista>("carregando");
  const [chats, setChats] = useState<ResumoDoChat[]>([]);
  const [criando, setCriando] = useState<ChaveDoModelo | null>(null);
  const [rodada, setRodada] = useState(0);

  useEffect(() => {
    let cancelado = false;
    void (async () => {
      try {
        const r = await authenticatedFetch("/api/chat-do-site", { cache: "no-store" });
        const corpo: unknown = await r.json().catch(() => null);
        if (cancelado) return;
        if (r.status === 403 && (corpo as ErroDoChat | null)?.code === "chat_disabled") return setCarga("desligado");
        const lista = (corpo as RespostaDaListaDeChats | null)?.chats;
        if (!r.ok || !Array.isArray(lista)) return setCarga("erro");
        setChats(lista);
        setCarga("ok");
      } catch {
        if (!cancelado) setCarga("erro");
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [rodada]);

  const criar = useCallback(
    async (modelo: ChaveDoModelo) => {
      setCriando(modelo);
      try {
        const r = await authenticatedFetch("/api/chat-do-site", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ modelo }),
        });
        const corpo = (await r.json().catch(() => null)) as (RespostaDoNovoChat & ErroDoChat) | null;
        if (r.status === 201 && corpo?.id) {
          router.push(`/painel/chat-do-site/${corpo.id}`);
          return;
        }
        toast(corpo?.error ?? "Não deu pra criar o chat. Tente de novo.", "error");
      } catch {
        toast("Não deu pra criar o chat. Tente de novo.", "error");
      }
      setCriando(null);
    },
    [router, toast],
  );

  return (
    <TelaDosChats
      carga={carga}
      chats={chats}
      agora={new Date()}
      criando={criando}
      aoCriar={(m) => void criar(m)}
      aoTentarDeNovo={() => {
        setCarga("carregando");
        setRodada((n) => n + 1);
      }}
    />
  );
}

function ChipDaSituacao({ situacao }: { situacao: ResumoDoChat["situacao"] }) {
  return (
    <span className={cn("pn-chip", situacao === "published" && "bg-success-700/10 text-success-700")}>{ROTULO_DA_SITUACAO[situacao]}</span>
  );
}

function TabelaDeChats({ chats, agora }: { chats: ResumoDoChat[]; agora: Date }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] border-collapse">
        <thead>
          <tr className="border-b border-line-200">
            <th scope="col" className={TH}>Chat</th>
            <th scope="col" className={TH}>Instalado em</th>
            <th scope="col" className={TH}>Situação</th>
            <th scope="col" className={TH}>Conversas</th>
            <th scope="col" className={TH}>Qualificados</th>
            <th scope="col" className={TH}>Passam</th>
            <th scope="col" className={TH}>Última conversa</th>
            <th scope="col" className={TH}>Ações</th>
          </tr>
        </thead>
        <tbody>
          {chats.map((c) => {
            const n = numerosDaLinha(c.numeros, agora);
            return (
              <tr key={c.id} className="border-b border-line-200 last:border-b-0">
                <td className={TD}>
                  <p className="font-semibold">{c.nome}</p>
                  <p className="text-13 text-slate-600">{linhaDoChat(c)}</p>
                </td>
                <td className={cn(TD, "font-data text-13", c.dominios.length === 0 && "text-slate-600")}>{instaladoEm(c.dominios)}</td>
                <td className={TD}>
                  <ChipDaSituacao situacao={c.situacao} />
                </td>
                <td className={cn(TD, "font-data")}>{n.conversas}</td>
                <td className={cn(TD, "font-data")}>{n.qualificados}</td>
                <td className={cn(TD, "font-data")}>{n.passam}</td>
                <td className={cn(TD, "text-13")}>{n.ultimaConversa}</td>
                <td className={TD}>
                  <Link href={`/painel/chat-do-site/${c.id}`} className={cn(SECUNDARIO, "min-h-10 px-3")}>
                    Abrir<span className="sr-only"> {c.nome}</span>
                  </Link>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function CartoesDeModelo({ criando, aoCriar }: { criando: ChaveDoModelo | null; aoCriar: (m: ChaveDoModelo) => void }) {
  return (
    <section id="modelos" aria-labelledby="modelos-titulo" className="scroll-mt-20">
      <h2 id="modelos-titulo" className="font-brand text-20 font-bold text-volt-950">
        Começar por um modelo
      </h2>
      <p className="mt-1 max-w-[60ch] text-15 text-slate-600">
        O modelo já vem com perguntas, finais e textos. Você troca o que quiser antes de publicar.
      </p>
      <ul className="mt-4 grid gap-4 lg:grid-cols-3">
        {MODELOS.map((m) => (
          <li key={m.chave} className="pn-card flex flex-col rounded-xl p-5">
            <h3 className="text-15 font-semibold text-volt-950">{m.nome}</h3>
            <p className="mt-1 text-15 text-slate-600">{m.descricao}</p>
            <ol className="mt-3 flex-1 list-decimal space-y-1 pl-5 text-13 text-volt-950">
              {m.passos.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ol>
            <button
              type="button"
              onClick={() => aoCriar(m.chave)}
              disabled={criando !== null}
              className={cn(m.chave === "em-branco" ? SECUNDARIO : PRIMARIO, "mt-4")}
            >
              {criando === m.chave ? "Criando…" : m.chave === "em-branco" ? "Começar em branco" : "Usar este modelo"}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A tela, sem estado próprio: o teste monta com dados de mentira. */
export function TelaDosChats({ carga, chats, agora, criando, aoCriar, aoTentarDeNovo }: PropsDaTelaDosChats) {
  return (
    <div className={COLUNA}>
      <header className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h1 className="font-brand text-28 font-bold tracking-[-0.4px] text-volt-950">Chat do site</h1>
          <p className="mt-1 max-w-[70ch] text-15 text-slate-600">
            Um pré-atendimento que você instala em qualquer site com uma linha. Ele faz as suas perguntas, separa quem
            serve de quem não serve e entrega o lead pronto no WhatsApp.
          </p>
        </div>
        {carga !== "desligado" && (
          <a href="#modelos" className={cn(PRIMARIO, "self-start")}>
            Novo chat
          </a>
        )}
      </header>

      {carga === "desligado" ? (
        <p className="text-sm text-neutral-700">O Chat do site ainda não foi liberado para a sua loja.</p>
      ) : (
        <>
          <div className="grid gap-3 lg:grid-cols-2">
            <p className="pn-card rounded-xl p-4 text-15 text-slate-600">
              <strong className="text-volt-950">Qualificado</strong> vira lead: entra em Anúncios, conta no pixel e cruza com o Bling.
            </p>
            <p className="pn-card rounded-xl p-4 text-15 text-slate-600">
              <strong className="text-volt-950">Desqualificado</strong> não vira lead: fica só na contagem, sem nome nem número.
            </p>
          </div>

          <section aria-labelledby="chats-titulo" className="pn-card rounded-xl p-4 lg:p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="chats-titulo" className="font-brand text-20 font-bold text-volt-950">
                Seus chats
              </h2>
              <span className="text-13 text-slate-600">Últimos 7 dias</span>
            </div>
            <div className="mt-3">
              {carga === "carregando" ? (
                <div role="status" className="space-y-2">
                  <span className="sr-only">Carregando os chats…</span>
                  <div aria-hidden="true" className="pn-skeleton h-12 rounded-xl" />
                  <div aria-hidden="true" className="pn-skeleton h-12 rounded-xl" />
                </div>
              ) : carga === "erro" ? (
                <ErroDeCarga titulo="Não deu pra carregar os chats." aoTentarDeNovo={aoTentarDeNovo} />
              ) : chats.length === 0 ? (
                <p className="text-15 text-slate-600">Nenhum chat ainda. Comece por um modelo aqui embaixo.</p>
              ) : (
                <TabelaDeChats chats={chats} agora={agora} />
              )}
            </div>
          </section>

          <CartoesDeModelo criando={criando} aoCriar={aoCriar} />
        </>
      )}
    </div>
  );
}
```

- [ ] **Step 4: A rota e o item de menu**

```tsx
// apps/web/src/app/painel/chat-do-site/page.tsx
"use client";

import { ChatsDoSite } from "@/components/painel/chat/chats";

/** Chat do site (PR 7): a lista e os modelos. Item no menu ("Mais", grupo lotar), logo depois do Link da bio. */
export default function PainelChatDoSite() {
  return <ChatsDoSite />;
}
```

Em `apps/web/src/lib/painel-nav.ts`: `MessagesSquare` no import de `lucide-react` (depois de `Link2`), o item logo abaixo de `LINK_DA_BIO`:

```ts
/** Chat do site (PR 7): em Lotar, logo depois do Link da bio; só com a liberação; nunca nas barras. */
const CHAT_DO_SITE: NavItem = { href: "/painel/chat-do-site", label: "Chat do site", icon: MessagesSquare, grupo: "lotar", requer: "chat" };
```

e o grupo "Crescimento":

```ts
  { title: "Crescimento", items: [PAGINAS, LINK_DA_BIO, CHAT_DO_SITE, RESULTADOS] },
```

- [ ] **Step 5: Rodar e ver passar**

Rodar `src/components/painel/chat/chats.test.ts` e `src/lib/painel-nav.test.ts`. Expected: PASS (6 testes na tela; o do menu, inclusive `every navigation destination is a route that exists`).

- [ ] **Step 6: Commit**

```powershell
git add apps/web/src/components/painel/chat/chats.tsx apps/web/src/components/painel/chat/chats.test.ts apps/web/src/app/painel/chat-do-site/page.tsx apps/web/src/lib/painel-nav.ts apps/web/src/lib/painel-nav.test.ts
git commit -m "feat(chat): chat list, create from template and menu item"
```

### Task 15: Registro do e2e, gate e PR da Parte 2

**Files:**
- Modify: `apps/web/e2e/conteudo-esperado.ts`
- Modify: `apps/web/e2e/fixtures-dinamicas.ts`

**Interfaces:**
- Consome: `GET /api/chat-do-site/status`, `GET`/`POST /api/chat-do-site`, `DELETE /api/chat-do-site/[id]`.
- Produz: a declaração das duas rotas novas do painel (a varredura do e2e quebra a suíte com rota sem registro).

A loja de QA não tem `chat_enabled`: as duas entradas declaram `indisponivel`, e o spec pula a rota com o motivo, como faz com o Instagram e o Rastreio. Quando alguém ligar a flag da loja de QA pelo admin, as duas passam a rodar.

- [ ] **Step 1: A lista**

Em `apps/web/e2e/conteudo-esperado.ts`, logo depois de `rastreioIndisponivel`:

```ts
async function chatIndisponivel(request: APIRequestContext): Promise<string | null> {
  const res = await request.get("/api/chat-do-site/status");
  const liberado = res.ok() && ((await res.json()) as { enabled?: boolean }).enabled === true;
  return liberado ? null : "A loja de QA não tem chat_enabled; libere em Admin › Loja › Chat do site.";
}
```

e a entrada, logo depois da de `"/painel/link-da-bio"`:

```ts
  "/painel/chat-do-site": {
    // Só existe depois do GET: o vazio ou o cabeçalho da tabela. "Seus chats" e os modelos montam antes
    // da resposta, então não servem de âncora.
    ancora: /Nenhum chat ainda|Última conversa/,
    indisponivel: chatIndisponivel,
    lista: {
      api: "/api/chat-do-site",
      marca: (j) => primeiroTexto((j as { chats?: unknown } | null)?.chats, "nome"),
      vazio: /Nenhum chat ainda/,
    },
  },
```

- [ ] **Step 2: O editor**

Em `apps/web/e2e/fixtures-dinamicas.ts`, antes do bloco `// --- mapa`:

```ts
/**
 * Chat do site (PR 7). Cria um rascunho pelo modelo "simples" com um nome único; o nome é o título
 * da casca do editor. Apaga no fim (rascunho nunca publicado pode ser apagado). Sem `chat_enabled`
 * na loja de QA, o POST daria 403: `indisponivel` pergunta antes.
 */
const fixtureChatDoSite: FixtureDinamica = {
  inexistente: UUID_INEXISTENTE,
  async indisponivel(request) {
    const res = await request.get("/api/chat-do-site/status");
    const liberado = res.ok() && ((await res.json()) as { enabled?: boolean }).enabled === true;
    return liberado ? null : "A loja de QA nao tem chat_enabled; libere em Admin > Loja > Chat do site.";
  },
  async criar(request) {
    const nome = `E2E chat do site ${Date.now().toString(36)}`;
    const res = await request.post("/api/chat-do-site", { data: { modelo: "simples", nome } });
    if (!res.ok()) throw new Error(`POST /api/chat-do-site respondeu ${res.status()}: ${await res.text()}`);
    const criado = (await res.json()) as { id: string };
    return {
      valor: criado.id,
      marca: { tipo: "texto", valor: nome },
      apagar: async () => {
        await request.delete(`/api/chat-do-site/${criado.id}`);
      },
    };
  },
};
```

e no mapa `FIXTURES_DINAMICAS`:

```ts
  "/painel/chat-do-site/[id]": fixtureChatDoSite,
```

- [ ] **Step 3: Gate**

Na raiz do worktree, os mesmos comandos do Step 3 da Task 9. Expected: tudo verde (o `tsconfig.e2e.json` pega os dois arquivos do e2e).

- [ ] **Step 4: Ver a tela**

`npm --workspace apps/web run dev` com uma loja de teste com `chat_enabled` (ligar pelo admin, Task 2). Conferir, no computador e no celular (DevTools, 390 px): o item "Chat do site" no "Mais", grupo Lotar; a lista vazia com os três modelos; "Usar este modelo" no modelo simples leva à casca do editor com o nome "Chat simples", o chip "Rascunho" e as quatro abas trocando por `?aba=`; "Apagar rascunho" pede confirmação e volta para a lista. Com a flag desligada, o item some do menu e `/painel/chat-do-site` mostra "O Chat do site ainda não foi liberado para a sua loja.". Sem `.env.local` de dev na máquina (índice, "Ambiente do worktree"), esta conferência fica para o preview da Vercel do PR.

- [ ] **Step 5: Commit e PR**

```powershell
git add apps/web/e2e/conteudo-esperado.ts apps/web/e2e/fixtures-dinamicas.ts
git commit -m "test(chat): declare the site chat panel routes for the e2e sweep"
git push -u origin feat/chat-pr7-painel-p2
gh pr create --base main --title "feat(chat): site chat panel, part 2 (menu, list and editor shell)" --body-file -
```

Corpo do PR:

```markdown
Chat do site, PR 7, Parte 2 (plano `docs/superpowers/plans/2026-12-06-chat-do-site-pr7-painel.md`).

- A casca do painel pergunta `GET /api/chat-do-site/status`; `Liberacao` ganha `"chat"`.
- Item "Chat do site" no menu (Lotar, logo depois do Link da bio), só com a liberação; a vendedora não vê.
- `/painel/chat-do-site`: as duas explicações, "Seus chats" (números com "—" até o PR 10) e "Começar por um modelo", que cria o rascunho e abre o editor.
- `/painel/chat-do-site/[id]`: a casca do editor (caminho, nome, situação, Salvar/Descartar, Pausar/Retomar, Apagar rascunho) e as abas `roteiro`, `aparencia`, `instalar`, `conversas` por `?aba=`, ainda vazias. `useEditorDoChat` é o estado que os PRs 8, 9 e 10 usam.
- As duas rotas declaradas no e2e (puladas enquanto a loja de QA não tiver `chat_enabled`).

🤖 Generated with [Claude Code](https://claude.com/claude-code)
```

- [ ] **Step 6: Fechar**

CI verde → mergear → apagar a branch. Card `chat-do-site` em prod (continua `em_construcao`; `no_ar_nao_verificado` só com os PRs 6 e 9 em `main`):

```sql
update public.board_features set blocker = 'PR 7 em main: menu, lista e casca do editor. As abas estão vazias até os PRs 8 (roteiro e publicar), 9 (aparência e instalar) e 10 (conversas).' where key = 'chat-do-site';
```

---

## Interface com os outros PRs

**Consome do PR 1 (banco):** `chat_flows` (colunas do índice; `rev` default 1; sem trigger de `updated_at`, a store grava), o unique `chat_flows_public_id_key`, os CHECKs `chat_flows_publicado_tem_versao` e `chat_flows_dominios_limite`, `tenant_settings.chat_enabled` com a guarda `tenant_settings_guard_chat_flag`.

**Consome do PR 2 (núcleo):** `roteiroSchema`, `aparenciaSchema`, `ajustesSchema`, `APARENCIA_PADRAO`, `AJUSTES_PADRAO`, `ID_PUBLICO_RE` (`schema.ts`); `normalizarDominio` (`dominios.ts`); `pendenciasDoRoteiro` (`validar.ts`); `MODELOS`, `ChaveDoModelo` (`modelos.ts`); os tipos de `tipos.ts`.

**Consome do PR 3 (API):** `lib/stores/chat-flows.ts` com `CHATS`, os imports e `esquecerChat`; `chatPublicado` só no teste da Task 8.

**Entrega:**

| Nome | Arquivo | Quem consome |
|---|---|---|
| `getChatEnabled`, `setChatEnabled` | `lib/stores/tenant-settings.ts` | PR 9 (nada novo); admin |
| `ResumoDoChat`, `ChatDoPainel`, `NumerosDoChat`, `SituacaoDoChat`, `RespostaDaListaDeChats`, `RespostaDoChat`, `CorpoDoNovoChat`, `RespostaDoNovoChat`, `CorpoDoPatchDoChat`, `RespostaDoPatchDoChat`, `ErroDoChat`, `CodigoDoErroDoChat` | `lib/chat/painel.ts` | PRs 8, 9, 10 |
| `MAX_CHATS_POR_LOJA`, `MAX_DOMINIOS`, `NOME_MAX`, `ABAS_DO_CHAT`, `AbaDoChat`, `abaDoChat`, `ROTULO_DA_SITUACAO`, `TEXTO_DO_ERRO_DO_CHAT`, `NOME_PADRAO`, `contagemDoRoteiro`, `linhaDoChat`, `instaladoEm`, `numerosDaLinha`, `situacaoNoCabecalho` | `lib/chat/painel.ts` | PR 9 (`MAX_DOMINIOS`), PR 10 (`numerosDaLinha`) |
| `gerarIdPublico` | `lib/chat/id-publico.ts` | só a store |
| `lerPatchDoChat`, `linkDoDestino`, `CORPO_MAX`, `TEXTO_DO_PATCH`, `LeituraDoPatch` | `lib/chat/painel-patch.ts` | PR 9 (mensagens de site e link) |
| `listarChats`, `contarChats`, `criarChat`, `chatDaLoja`, `salvarChat`, `excluirChat`, `MudancaDoChat` | `lib/stores/chat-flows.ts` | PR 8 (`publicarChat` ao lado, `chatDaLoja` para conferir `rev`), PR 9, PR 10 (`listarChats` ganha `numeros`) |
| `lojaDoChatNoPainel`, `CHAT_DISABLED`, `idDoChat`, `recusa`, `resposta`, `falhou`, `limiteDaLoja` | `lib/chat/painel-api.ts` | as rotas dos PRs 8, 9, 10 |
| `EdicaoDoChat`, `PedacoDoChat`, `edicaoDe`, `mudancaDe`, `estaSujo`, `aplicarSalvo`, `resultadoDoSalvar`, `ResultadoDoSalvar`, `FALHA_AO_SALVAR`, `abaDoCampo` | `lib/chat/editor.ts` | PRs 8, 9 |
| `useEditorDoChat`, `EditorDoChat`, `CargaDoChat`, `ErroDoEditor` | `components/painel/chat/use-editor-do-chat.ts` | PRs 8, 9, 10 |
| `PropsDaAba`, `ROTULO_DA_ABA`, `BarraDeAbas`, `AbaEmBreve` | `components/painel/chat/abas.tsx` | PRs 8, 9, 10 |
| `AbaRoteiro` · `AbaAparencia`, `AbaInstalar` · `AbaConversas` | `components/painel/chat/aba-*.tsx` | trocadas pelos PRs 8 · 9 · 10 |
| `ABA_DO_EDITOR`, `TelaDoEditorDoChat`, `EditorDoChatDoSite` (`AcoesDoChat` interno) | `components/painel/chat/editor.tsx` | PR 8 acrescenta "Testar conversa" e "Publicar alterações" em `AcoesDoChat` |
| `TelaDosChats`, `ChatsDoSite`, `PropsDaTelaDosChats`, `CargaDaLista` | `components/painel/chat/chats.tsx` | PR 10 (números) |
| Rotas `GET /api/chat-do-site/status`, `GET`/`POST /api/chat-do-site`, `GET`/`PATCH`/`DELETE /api/chat-do-site/[id]`, `POST /api/admin/tenants/[id]/chat` | `app/api/…` | contrato em `API_CONTRACTS.md` |

**O que quem consome precisa saber:**

- **PR 8.** `publicarChat(tenantId, id, rev, por)` entra em `chat-flows.ts`: ler com `chatDaLoja`, comparar `rev` (409 `rev` com `TEXTO_DO_ERRO_DO_CHAT.rev`), chamar a RPC, `esquecerChat`. A rota `publicar` usa `lojaDoChatNoPainel(req, "editar")`, `idDoChat` e `recusa`. Na tela: `await editor.salvar()` antes de publicar (a RPC publica o rascunho gravado) e, com a resposta, `editor.atualizarSalvo((c) => ({ ...c, rev, versaoPublicada: versao, situacao: "published" }))`. O nome do chat (`edicao.nome`) se edita na aba Roteiro. Os botões "Testar conversa" e "Publicar alterações" vão em `AcoesDoChat` (`editor.tsx`).
- **PR 9.** `dominios`, `ajustes` e `aparencia` vão pelo `PATCH` da casca (`editor.mudar` + Salvar). O `PATCH` devolve só `{ rev }`: a lista de sites normalizada que o servidor gravou pode diferir da digitada (`WWW.Loja…` → `www.loja…`, repetidos somem); a aba normaliza na hora com `normalizarDominio` para mostrar o mesmo. Erro de site chega como `campo: "dominios.<i>"` e a casca já troca para a aba `instalar`. Pausar já existe na casca. Texto de "pode levar alguns minutos" (cache do PR 4) já está no toast de pausar.
- **PR 10.** `ResumoDoChat.numeros` é `null` aqui; o PR 10 preenche em `listarChats` (ou na rota) com os 7 dias, e `numerosDaLinha` já formata (`numero`, taxa, "há N min"). A aba Conversas troca `aba-conversas.tsx`.
- **Todos.** Rota nova do painel do chat usa `lojaDoChatNoPainel` (a vendedora fica fora pelo mapa, sem tocar em `lib/auth/modulos.ts`), responde 404 para id de outra loja e chama `esquecerChat` depois de gravar o que a visita vê.

### Desvios do índice

1. **Menu: "Chat do site" logo depois do Link da bio**, não logo depois de Páginas. O lugar depois de Páginas já é do Link da bio, travado em teste (`painel-nav.test.ts`). Mudar o teste do Link da bio para encaixar o chat entre os dois mexeria numa decisão de outro módulo.
2. **Duas Partes, duas branches** (`feat/chat-pr7-painel-p1` e `-p2`), em vez de `feat/chat-pr7-painel`: são uns 35 arquivos com os testes, e a Parte 1 é a lane Banco/API (contrato primeiro, `apps/web/CLAUDE.md`).
3. **Rota a mais: `GET /api/chat-do-site/status`.** A casca precisa saber a liberação para montar o menu, e o `GET` da lista responde 403 com o módulo desligado (molde `/api/rastreio/status`).
4. **`contarChats` a mais na store**, para o teto de 20 chats do `POST`. O índice não fixa teto; `MAX_CHATS_POR_LOJA = 20` é deste plano.
5. **Respostas não fixadas pelo índice:** `DELETE` → `200 { ok: true }`; `GET /api/chat-do-site` → `{ chats }`; os códigos `nunca_publicado`, `publicado`, `limite` e `chat_disabled`; 413 acima de 256 KB; tetos de 10/60/10 por minuto por loja.
6. **`PATCH` estrito:** chave desconhecida (inclusive `status`) é 400; um site inválido recusa o pedido inteiro; `trackedLinkId` vazio passa (rascunho), preenchido tem de ser uuid e da loja.
7. **`NOME_PADRAO`**: o `POST` sem `nome` usa "Pré-atendimento atacado", "Chat simples" ou "Chat novo" (o índice só diz `nome?`).
8. **Guia do Next:** `apps/web/node_modules/next/dist/docs/` não existe no Next 15.5.24 deste repo; as rotas e páginas seguem vizinhas de `main` (ver "Antes de começar").
9. **Teste das rotas reusa `servirRastreio`** (`src/test/rastreio-painel-falso.ts`), que é genérico, em vez de um PostgREST falso novo.
10. **`trackedLinkId` já vem como uuid no `ajustesSchema` de `main`** (`z.union([z.literal(""), z.uuid()])`). O zod
    recusava antes da conferência do plano, com a mensagem dele. `lerPatchDoChat` troca a mensagem por
    `TEXTO_DO_PATCH.link` quando o caminho do erro é `ajustes.destino.trackedLinkId`; a conferência do plano ficou
    como defesa redundante. Contrato igual. (Execução da Parte 1, 07/12/2026.)
11. **Teste de um arquivo com `[id]` no caminho:** `tsx --test "src/…/[id]/route.test.ts"` roda 0 testes sem falhar
    (o Node lê `[id]` como glob). Rodar sem `--test`: `npx tsx --import ./src/test/server-only-shim.mjs
    "src/app/api/chat-do-site/[id]/route.test.ts"`. O `npm test` (glob `src/**/*.test.ts`) pega o arquivo normalmente.
12. **Corpo do `PATCH` lido com teto** (revisões de código e de segurança da Parte 1): `content-length` acima de
    `CORPO_MAX` é 413 sem ler; sem ele, a leitura usa `textoAte` (`lib/chat/api-publica.ts`, agora exportado) e para
    ao passar de `CORPO_MAX`. Mesmo 413 e mesma mensagem do contrato.
