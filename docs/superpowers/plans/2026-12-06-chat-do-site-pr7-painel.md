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
6. **Vendedora e módulo desligado:** a vendedora leva o 403 do mapa em toda rota; loja desligada leva 403 `chat_disabled` (menos `status`), sem ler `chat_flows`; sem item de menu. Tasks 6, 7, 8 e 10.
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
import { useState } from "react";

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
