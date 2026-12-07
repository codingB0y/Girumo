# Chat do site — PR 10: Conversas, números da lista, planilha e prova (plano de implementação)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A lojista abre a aba Conversas de um chat e vê quem passou (nome, número mascarado, etiqueta, anúncio de
origem e se já comprou no Bling), quantos pararam e quantos largaram no meio, com as respostas de cada um; baixa a
planilha dos qualificados; a lista "Seus chats" mostra os números dos últimos 7 dias. Depois disso, o chat é ligado na
loja-piloto e provado em aparelho de verdade, e o card `chat-do-site` chega a `no_ar_verificado`.

**Architecture:** Duas Partes, um PR cada. A Parte 1 é a lane Banco/API: regras puras em `lib/chat/conversas.ts`
(situação da sessão, linha da lista, rótulo do anúncio, pedido creditado, detalhe, filtro do corpo) e
`lib/chat/planilha.ts` (CSV); a store `lib/stores/chat-conversas.ts` lê `chat_sessions` com `tenant_id` e `flow_id`
(índices do PR 1), junta `site_captures` pelo `capture_id` com `tenant_id` dos dois lados e credita o pedido do Bling
pela mesma regra da tela de integração do site (`cadastroCreditado`, chave de telefone, 90 dias), numa consulta por
lote; três rotas novas atrás de `lojaDoChatNoPainel`, e o `GET /api/chat-do-site` passa a preencher `numeros`. A Parte
2 é a lane Frontend+UI: troca `aba-conversas.tsx` (contadores que filtram, filtros, tabela, painel de detalhe,
"Baixar planilha") e fecha com a prova em produção. Linha desqualificada ou largada nunca carrega nome nem número: a
função pura que monta a linha e o detalhe só lê contato quando `status = 'qualificado'`, e o banco já recusa `fields`
e `capture_id` fora desse estado (PR 1).

**Tech Stack:** Next 15.5 (route handlers com `params` em `Promise`), Supabase (service-role, PostgREST), `tsx --test`
(node:test) com o PostgREST falso `servirRastreio` (`src/test/rastreio-painel-falso.ts`), `renderToStaticMarkup` no
teste da aba, SQL só leitura e `curl` na prova.

**Spec:** `docs/superpowers/specs/2026-12-06-chat-do-site-e-modelos-design.md`.
**Índice:** `docs/superpowers/plans/2026-12-06-chat-do-site-00-indice.md` — Contrato, Global Constraints e Review
Focus valem aqui.
**Mockup:** quadros `Conversas` e `Painel-lista` (slug no índice). Os textos e a estrutura estão neste plano; o nome da
loja, das pessoas e os números do mockup não entram em código nem em teste.
**Card do quadro (prod):** `chat-do-site`.

## Partes (um PR cada, em ordem)

| Parte | Branch | Tasks | Depende de |
|---|---|---|---|
| 1 — regras, store e rotas | `feat/chat-pr10-conversas-p1` | 1 a 5 | PRs 1 e 3 e a Parte 1 do PR 7 em `main` |
| 2 — aba Conversas e prova | `feat/chat-pr10-conversas-p2` | 6 a 8 | Parte 1 deste PR e a Parte 2 do PR 7 em `main`; a prova (Task 8) pede todos os PRs da fase 1 em `main` |

## Constantes deste PR (exatas)

| Nome | Valor | Onde |
|---|---|---|
| `LARGOU_APOS_MS` | `30 * 60_000`: sessão `aberta` sem mudança (`updated_at`) há mais de 30 min "largou no meio"; com menos, está "em andamento" e não entra em contador nenhum | `lib/chat/conversas.ts` |
| `POR_PAGINA` | `50` | idem |
| `LOTES_POR_PAGINA` | `4`: com o filtro "Pedido no Bling", a store lê até 4 lotes de 50 qualificados para montar uma página | idem |
| `PERIODOS_DAS_CONVERSAS` | `["hoje", "7d", "30d", "90d"]`, padrão `"7d"`; dias contados em Brasília, contando hoje | idem |
| `ROTULO_DO_PERIODO` | `Hoje`, `Últimos 7 dias`, `Últimos 30 dias`, `Últimos 90 dias` | idem |
| `SEM_ANUNCIO_NO_CHAT` | `Sem anúncio (entrou direto no site)` | idem |
| `AVISO_SEM_CONTATO` | `Em “Desqualificados” e “Largaram no meio” não há nome nem número: só as respostas e o anúncio, para você ver qual anúncio traz gente fora do perfil.` | idem |
| `TEXTO_DA_LINHA_DO_TEMPO` | `Começou a conversa`, `Terminou qualificada`, `Terminou desqualificada`, `Parou de responder`, `Lead no pixel do site`, `Lead pelo servidor`, `Abriu o WhatsApp da vendedora` | idem |
| `CORPO_DAS_CONVERSAS_MAX` | `4096` bytes | idem |
| `PLANILHA_MAX` | `2000` linhas (passou: sai com as 2.000 mais novas e o cabeçalho `x-planilha-cortada: sim`) | `lib/chat/planilha.ts` |
| `COLUNAS_DA_PLANILHA` | `Quando`, `Nome`, `WhatsApp`, `E-mail`, `Etiqueta`, `Campanha`, `Conjunto`, `Anúncio`, `Pedido no Bling`, `Dias até o pedido`, `Respostas` | idem |
| Tetos por loja | conversas 60/min, detalhe 120/min, planilha 6/min (`limiteDaLoja`) | rotas |
| Números da lista | últimos 7 dias contando hoje (`desdeDoPeriodo("7d")`), só de chat já publicado | `app/api/chat-do-site/route.ts` |

Planilha: **um arquivo só, só qualificados** (os únicos com nome e número). Desqualificados e largados não entram: a
tela já mostra as respostas e o anúncio deles, e uma segunda planilha sem contato não ajuda a vendedora a chamar
ninguém. CSV em UTF-8 com BOM, separador `;`, fim de linha CRLF, toda célula entre aspas, e célula que começa com `=`,
`+`, `-` ou `@` (ou tab/CR) ganha `'` na frente. O WhatsApp sai como `(11) 90000-0000`, que nem o Excel lê como
número nem dispara a proteção.

## Review Focus deste PR

| Item do índice | O que cai aqui | Task |
|---|---|---|
| 3. Dado pessoal de quem não passou | `linhaDaConversa`, `detalheDaConversa` e a planilha só leem nome e número de sessão `qualificado`; teste de rota com uma qualificada e uma desqualificada na mesma resposta | 1, 2, 4 |
| 5. Outra loja | chat de outra loja → 404 nas três rotas; sessão de outro chat da mesma loja → 404; toda consulta da store com `.eq("tenant_id")`, a junção com `site_captures` e `orders` também | 3, 4 |
| 7. WhatsApp que não abre | prova em aparelho de verdade (tabela da Task 6 do PR 6) | 8 |
| 1, 4 | conferidos de novo na prova (site não autorizado, `Lead` deduplicado) | 8 |

## Antes de começar (cada Parte)

PowerShell, na raiz do checkout principal:

```powershell
git fetch origin main
git log HEAD..origin/main --oneline | Measure-Object -Line
git ls-tree --name-only origin/main apps/web/src/lib/chat/tipos.ts apps/web/src/lib/chat/painel.ts apps/web/src/lib/chat/painel-api.ts apps/web/src/lib/stores/chat-flows.ts apps/web/src/lib/stores/chat-sessions.ts apps/web/src/app/api/chat-do-site/route.ts
```

Expected: os seis caminhos impressos. Faltou um: parar (PR 1, 2, 3 ou a Parte 1 do PR 7 não está em `main`). Conferir
também que o contrato do PR 7 está como este plano usa:

```powershell
git grep -n "export async function lojaDoChatNoPainel\|export function idDoChat\|export async function chatDaLoja\|export async function listarChats\|numeros: NumerosDoChat | null\|export async function roteiroDaVersao" origin/main -- apps/web/src/lib
```

Expected: as seis linhas. Para a **Parte 2**, além disso:

```powershell
git ls-tree --name-only origin/main apps/web/src/components/painel/chat/aba-conversas.tsx apps/web/src/components/painel/chat/abas.tsx apps/web/src/components/painel/chat/use-editor-do-chat.ts apps/web/src/lib/chat/conversas.ts apps/web/src/lib/stores/chat-conversas.ts
```

Expected: os cinco caminhos (os dois últimos vêm da Parte 1 deste PR). Depois:

```powershell
git worktree add .claude/worktrees/chat-pr10-p1 -b feat/chat-pr10-conversas-p1 origin/main
# Parte 2:
git worktree add .claude/worktrees/chat-pr10-p2 -b feat/chat-pr10-conversas-p2 origin/main
```

Ambiente do worktree: o do índice (`node_modules` por junction, sem `.env.local`). Para rodar um arquivo de teste:
`cd apps/web; npx tsx --import ./src/test/server-only-shim.mjs --test "src/caminho/arquivo.test.ts"`.

Guia do Next: `apps/web/node_modules/next/dist/docs/` não existe no Next 15.5 deste repo (o mesmo que os planos dos
PRs 3 e 7 anotaram). As rotas seguem as vizinhas de `main`: `params` em `Promise`, `runtime = "nodejs"`,
`dynamic = "force-dynamic"`, molde `app/api/rastreio/entregas/route.ts` (filtro no corpo do `POST`) e
`app/api/integracoes/bling/lista/route.ts` (CSV).

## Arquivos

Caminhos a partir de `apps/web/src/`.

| Arquivo | Parte | Responsabilidade |
|---|---|---|
| `lib/chat/conversas.ts` + `conversas.test.ts` | 1 | regras puras: constantes, tipos da API, período, situação, rótulo do anúncio, nome curto, pedido creditado, linha da lista, detalhe, filtro do corpo |
| `lib/chat/planilha.ts` + `planilha.test.ts` | 1 | CSV dos qualificados: célula com aspas e proteção contra fórmula, telefone legível, nome do arquivo |
| `lib/stores/chat-conversas.ts` + `chat-conversas.test.ts` | 1 | `contarConversas`, `listarConversas`, `conversaDaLoja`, `opcoesDasConversas`, `conversasDaPlanilha`, `numerosDosChats` |
| `app/api/chat-do-site/[id]/conversas/route.ts` | 1 | `POST`: lista filtrada + contadores + opções |
| `app/api/chat-do-site/[id]/conversas/[sessao]/route.ts` | 1 | `GET`: detalhe |
| `app/api/chat-do-site/[id]/conversas/planilha/route.ts` | 1 | `POST`: CSV |
| `app/api/chat-do-site/[id]/conversas/rotas.test.ts` | 1 | as três rotas: dado pessoal só do qualificado, outra loja 404, corpo estrito |
| `app/api/chat-do-site/route.ts` + `route.test.ts` (modifica) | 1 | `GET` preenche `numeros` (7 dias) dos chats publicados |
| `../system/API_CONTRACTS.md`, `../system/NEXT.md` (modifica) | 1 | contrato das três rotas e handoff para a Parte 2 |
| `components/painel/chat/aba-conversas.tsx` (troca) | 2 | a aba: contadores, filtros, tabela, detalhe, planilha |
| `components/painel/chat/aba-conversas.test.ts` | 2 | `TelaDasConversas` e `PainelDaConversa` em `renderToStaticMarkup` |

A lista "Seus chats" (`components/painel/chat/chats.tsx`, PR 7) não muda: ela já desenha `numerosDaLinha(c.numeros)`
e `instaladoEm(c.dominios)`; este PR só passa a mandar `numeros`.

## Parte 1 — regras, store e rotas

### Task 1: Regras puras da aba Conversas

**Files:**
- Create: `apps/web/src/lib/chat/conversas.ts`
- Test: `apps/web/src/lib/chat/conversas.test.ts`

**Interfaces:**
- Consome: `ChatFlow` (PR 2, `lib/chat/tipos.ts`); de `main`: `dayBR`, `dayBRAgo`, `dayBROf`, `diaMesBR`, `horaBR` (`lib/date-br.ts`), `cadastroCreditado`, `JANELA_VENDA_MS`, `CadastroDaChave`, `LeadLido`, `PedidoLido` (`lib/integracoes/situacao-do-cadastro.ts`), `chaveDoTelefone`, `telefoneMascarado` (`lib/pages/phone.ts`), `meiaNoiteBR` (`lib/painel/atividade.ts`), `dinheiro` (`lib/resultados/anuncios-tela.ts`), `SEM_CAMPANHA`, `SEM_CONJUNTO`, `SEM_ANUNCIO` (`lib/resultados/pessoas-do-anuncio.ts`). Todos sem `server-only`.
- Produz: as constantes da tabela "Constantes"; os tipos `PeriodoDasConversas`, `SituacaoDaConversa`, `SituacaoDoFiltro`, `FiltroDePedido`, `AnuncioDaVisita`, `CursorDasConversas`, `FiltroDasConversas`, `SessaoLida`, `CadastroDaConversa`, `PedidoDoLead`, `HistoricoDosLeads`, `ConversaLida`, `TextoDoPedido`, `LinhaDaConversa`, `RespostaDaConversa`, `EventoDaConversa`, `DetalheDaConversa`, `ContadoresDasConversas`, `OpcoesDasConversas`, `RespostaDasConversas`, `RespostaDoDetalheDaConversa`; `FILTRO_PADRAO`, `SITUACOES_DO_FILTRO`; as funções
  - `desdeDoPeriodo(p: PeriodoDasConversas, agora: Date): string` e `limiteDeLargou(agora: Date): string`
  - `situacaoDaSessao(s, agora): SituacaoDaConversa`, `anuncioDaSessao(s): AnuncioDaVisita`, `rotuloDoAnuncio(a): { titulo: string; detalhe: string | null }`, `nomeCurto(nome: string): string`
  - `pedidoDoCadastro(c: CadastroDaChave, h: HistoricoDosLeads): PedidoDoLead | null`, `diasAtePedido(de: string, ate: string): number`, `textoDoPedido(p): TextoDoPedido | null`
  - `quandoDaConversa(iso, agora): string`, `horaDoEvento(iso, comecouEm): string`
  - `linhaDaConversa(c: ConversaLida, agora: Date): LinhaDaConversa`, `respostasDaSessao(s, roteiro)`, `emailDaSessao(s, roteiro)`, `caminhoDaPagina(url)`, `linkParaChamar(whatsapp)`, `linhaDoTempo(s, agora)`, `detalheDaConversa(c, roteiro: ChatFlow | null, agora): DetalheDaConversa`
  - `lerFiltroDasConversas(bruto: unknown): FiltroDasConversas | null` e `lerCorpoDasConversas(req: Request): Promise<FiltroDasConversas | null>`

Regras que o código fixa: "largou" = `status = 'aberta'` e `updated_at` mais de 30 min atrás (a store do PR 3 grava
`updated_at` a cada passo; o PR 1 não tem trigger); a conversa em andamento não entra em contador nenhum. O pedido do
Bling é o de `situacao-do-cadastro.ts` (chave de telefone, último cadastro da chave nos 90 dias antes do pedido,
telefone do pedido ou, sem ele, o do lead), sem o e-mail do PR 11 (ver Desvio 3). O filtro é estrito: chave a mais,
período ou situação fora da lista, etiqueta acima de 24 (o `LIMITES.tag` do índice), cursor fora do formato → 400.

- [ ] **Step 1: Escrever o teste**

```ts
// apps/web/src/lib/chat/conversas.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";

import type { ChatFlow } from "./tipos";

import {
  desdeDoPeriodo,
  detalheDaConversa,
  diasAtePedido,
  FILTRO_PADRAO,
  lerCorpoDasConversas,
  lerFiltroDasConversas,
  linhaDaConversa,
  linkParaChamar,
  nomeCurto,
  pedidoDoCadastro,
  quandoDaConversa,
  rotuloDoAnuncio,
  SEM_ANUNCIO_NO_CHAT,
  situacaoDaSessao,
  textoDoPedido,
  type ConversaLida,
  type SessaoLida,
} from "./conversas";

/** Dados inventados (repo público): Loja Exemplo, Ana Exemplo, +5511900000000. */
const AGORA = new Date("2026-12-07T18:00:00.000Z"); // 15:00 em Brasília, segunda
const UUID_A = "0f1e2d3c-4b5a-4968-8776-655443322110";

const ROTEIRO: ChatFlow = {
  v: 1,
  start: "p1",
  nodes: [
    { id: "p1", type: "pergunta", text: "Pra que você quer?", label: "Pra quê", options: [{ id: "loja", text: "Tenho loja física" }, { id: "familia", text: "Pra família" }] },
    { id: "n1", type: "campo", field: "nome", text: "Seu nome?", label: "Nome" },
    { id: "w1", type: "campo", field: "whatsapp", text: "Seu WhatsApp?", label: "WhatsApp" },
    { id: "e1", type: "campo", field: "email", text: "Seu e-mail?", label: "E-mail", opcional: true },
    { id: "t1", type: "campo", field: "texto", text: "Algo mais?", label: "Recado" },
    { id: "fq", type: "fim", result: "qualificado", name: "Lojista", text: "Pronto, {nome}!", tag: "quente", code: "AT-Q" },
    { id: "fd", type: "fim", result: "desqualificado", name: "Só pra família", text: "Obrigada!" },
  ],
  edges: [],
};

function sessao(o: Partial<SessaoLida> = {}): SessaoLida {
  return {
    id: UUID_A,
    flow_version: 1,
    status: "qualificado",
    answers: { p1: "loja" },
    filled: ["n1", "w1", "e1"],
    label: "quente",
    reason: null,
    fields: { nome: "Ana Exemplo", textos: { t1: "Quero o kit" }, email: true },
    utm_campaign: "Atacado verão",
    utm_term: "Lojistas SP",
    utm_content: "Vídeo kit",
    entry_url: "https://www.loja-exemplo.com.br/atendimento?email=ana%40exemplo.com",
    page_url: "https://www.loja-exemplo.com.br/kits",
    fbclid: "abc",
    fbc: null,
    capture_id: "c1",
    created_at: "2026-12-07T17:00:00.000Z",
    updated_at: "2026-12-07T17:02:00.000Z",
    ended_at: "2026-12-07T17:02:00.000Z",
    pixel_fired_at: "2026-12-07T17:02:01.000Z",
    lead_capi_at: "2026-12-07T17:02:03.000Z",
    whatsapp_clicked_at: "2026-12-07T17:02:30.000Z",
    ...o,
  };
}

const CADASTRO = { id: "c1", whatsapp: "+5511900000000", phone_key: "1100000000", created_at: "2026-12-07T17:02:00.000Z" };
const PEDIDO = { valor: 2310, pedidos: 1, primeiroEm: "2026-12-08T13:00:00.000Z", cadastroEm: CADASTRO.created_at };

const DESQUALIFICADA: SessaoLida = sessao({
  status: "desqualificado",
  answers: { p1: "familia" },
  filled: [],
  label: null,
  reason: "Só pra família",
  fields: null,
  capture_id: null,
  pixel_fired_at: null,
  lead_capi_at: null,
  whatsapp_clicked_at: null,
});

test("desdeDoPeriodo: meia-noite de Brasília, contando hoje", () => {
  assert.equal(desdeDoPeriodo("hoje", AGORA), "2026-12-07T03:00:00.000Z");
  assert.equal(desdeDoPeriodo("7d", AGORA), "2026-12-01T03:00:00.000Z");
  assert.equal(desdeDoPeriodo("90d", AGORA), "2026-09-09T03:00:00.000Z");
});

test("situacaoDaSessao: aberta há mais de 30 min largou; menos, em andamento", () => {
  assert.equal(situacaoDaSessao({ status: "aberta", updated_at: "2026-12-07T17:29:00.000Z" }, AGORA), "largou");
  assert.equal(situacaoDaSessao({ status: "aberta", updated_at: "2026-12-07T17:31:00.000Z" }, AGORA), "andamento");
  assert.equal(situacaoDaSessao({ status: "desqualificado", updated_at: "2026-01-01T00:00:00.000Z" }, AGORA), "desqualificado");
});

test("rotuloDoAnuncio: campanha › conjunto e o anúncio embaixo; nada de UTM é entrada direta", () => {
  assert.deepEqual(rotuloDoAnuncio({ campanha: " Atacado verão ", conjunto: "Lojistas SP", anuncio: "Vídeo kit" }), {
    titulo: "Atacado verão › Lojistas SP",
    detalhe: "Vídeo kit",
  });
  assert.deepEqual(rotuloDoAnuncio({ campanha: "Atacado verão", conjunto: null, anuncio: null }), {
    titulo: "Atacado verão › (sem conjunto)",
    detalhe: "(sem anúncio)",
  });
  assert.deepEqual(rotuloDoAnuncio({ campanha: null, conjunto: "  ", anuncio: null }), { titulo: SEM_ANUNCIO_NO_CHAT, detalhe: null });
});

test("nomeCurto", () => {
  assert.equal(nomeCurto("Ana Exemplo"), "Ana E.");
  assert.equal(nomeCurto("  ana maria  de souza "), "ana S.");
  assert.equal(nomeCurto("Ana"), "Ana");
  assert.equal(nomeCurto("   "), "");
});

test("pedidoDoCadastro: o pedido vai ao último cadastro da chave nos 90 dias, e soma", () => {
  const h = {
    daChave: [
      { id: "antigo", phone_key: "1100000000", created_at: "2026-11-01T12:00:00.000Z" },
      { id: "c1", phone_key: "1100000000", created_at: CADASTRO.created_at },
    ],
    leads: [{ id: "lead-1", phone: "5511900000000", entered_at: "2026-12-07T18:00:00.000Z" }],
    pedidos: [
      // Antes do cadastro do chat: é do cadastro antigo.
      { id: "o0", phone: "11900000000", lead_id: null, value: 500, created_at: "2026-11-20T12:00:00.000Z" },
      { id: "o1", phone: "5511900000000", lead_id: null, value: "2310.00", created_at: "2026-12-08T13:00:00.000Z" },
      // Sem telefone no pedido: vale o do lead.
      { id: "o2", phone: null, lead_id: "lead-1", value: 90, created_at: "2026-12-10T13:00:00.000Z" },
      // Outra pessoa.
      { id: "o3", phone: "11911112222", lead_id: null, value: 70, created_at: "2026-12-09T13:00:00.000Z" },
    ],
  };
  assert.deepEqual(pedidoDoCadastro(CADASTRO, h), { valor: 2400, pedidos: 2, primeiroEm: "2026-12-08T13:00:00.000Z", cadastroEm: CADASTRO.created_at });
  // Um cadastro mais novo da mesma chave leva o pedido seguinte.
  const novo = { id: "c2", phone_key: "1100000000", created_at: "2026-12-09T12:00:00.000Z" };
  assert.deepEqual(pedidoDoCadastro(CADASTRO, { ...h, daChave: [...h.daChave, novo] }), {
    valor: 2310, pedidos: 1, primeiroEm: "2026-12-08T13:00:00.000Z", cadastroEm: CADASTRO.created_at,
  });
  // 91 dias depois: fora da janela.
  assert.equal(
    pedidoDoCadastro(CADASTRO, { ...h, pedidos: [{ id: "o9", phone: "11900000000", lead_id: null, value: 1, created_at: "2027-03-09T12:00:00.000Z" }] }),
    null,
  );
  assert.equal(pedidoDoCadastro({ ...CADASTRO, phone_key: null }, h), null);
});

test("diasAtePedido e textoDoPedido: dias de calendário de Brasília", () => {
  // 23:30 de Brasília num dia e 00:30 do dia seguinte: um dia.
  assert.equal(diasAtePedido("2026-12-08T02:30:00.000Z", "2026-12-08T03:30:00.000Z"), 1);
  assert.equal(diasAtePedido("2026-12-07T17:00:00.000Z", "2026-12-07T20:00:00.000Z"), 0);
  assert.equal(textoDoPedido(null), null);
  assert.deepEqual(textoDoPedido(PEDIDO), { valor: "R$\u00a02.310", quando: "pedido no dia seguinte" });
  assert.deepEqual(textoDoPedido({ ...PEDIDO, primeiroEm: "2026-12-10T13:00:00.000Z" }), { valor: "R$\u00a02.310", quando: "pedido 3 dias depois" });
  assert.deepEqual(textoDoPedido({ ...PEDIDO, pedidos: 2, primeiroEm: "2026-12-07T20:00:00.000Z" }), {
    valor: "R$\u00a02.310",
    quando: "2 pedidos, o primeiro no mesmo dia",
  });
});

test("quandoDaConversa", () => {
  assert.equal(quandoDaConversa("2026-12-07T17:02:00.000Z", AGORA), "hoje 14:02");
  assert.equal(quandoDaConversa("2026-12-06T12:10:00.000Z", AGORA), "ontem 09:10");
  assert.equal(quandoDaConversa("2026-12-02T19:20:00.000Z", AGORA), "qua 16:20");
  assert.equal(quandoDaConversa("2026-11-30T19:20:00.000Z", AGORA), "30/11 16:20");
});

test("linhaDaConversa: qualificada com nome curto, telefone mascarado, etiqueta e pedido", () => {
  const c: ConversaLida = { sessao: sessao(), cadastro: CADASTRO, pedido: PEDIDO };
  assert.deepEqual(linhaDaConversa(c, AGORA), {
    id: UUID_A,
    quando: "2026-12-07T17:00:00.000Z",
    situacao: "qualificado",
    lead: { nome: "Ana E.", telefone: "(11) 9••••-0000" },
    etiqueta: "quente",
    motivo: null,
    anuncio: { titulo: "Atacado verão › Lojistas SP", detalhe: "Vídeo kit" },
    pedido: { valor: "R$\u00a02.310", quando: "pedido no dia seguinte" },
  });
  // Cadastro apagado: a linha fica, o número não.
  assert.deepEqual(linhaDaConversa({ sessao: sessao(), cadastro: null, pedido: null }, AGORA).lead, { nome: "Ana E.", telefone: "•••" });
});

test("linhaDaConversa: desqualificada e largada nunca trazem nome nem número, mesmo se vierem", () => {
  // Defesa em profundidade: o banco recusa isso (CHECK do PR 1); a regra pura ignora mesmo assim.
  const forjada: ConversaLida = { sessao: { ...DESQUALIFICADA, fields: { nome: "Ana Exemplo" } }, cadastro: CADASTRO, pedido: PEDIDO };
  const linha = linhaDaConversa(forjada, AGORA);
  assert.equal(linha.lead, null);
  assert.equal(linha.pedido, null);
  assert.equal(linha.etiqueta, null);
  assert.equal(linha.motivo, "Só pra família");
  assert.doesNotMatch(JSON.stringify(linha), /Ana|0000/);
  const largada = linhaDaConversa(
    { sessao: sessao({ status: "aberta", fields: null, capture_id: null, label: null, updated_at: "2026-12-07T16:00:00.000Z", ended_at: null }), cadastro: null, pedido: null },
    AGORA,
  );
  assert.equal(largada.situacao, "largou");
  assert.equal(largada.lead, null);
});

test("detalheDaConversa: respostas pelo label, origem sem query, linha do tempo e WhatsApp", () => {
  const d = detalheDaConversa({ sessao: sessao(), cadastro: CADASTRO, pedido: null }, ROTEIRO, AGORA);
  assert.deepEqual(d.lead, {
    nome: "Ana Exemplo",
    whatsapp: "+5511900000000",
    mascarado: "(11) 9••••-0000",
    chamar: "https://wa.me/5511900000000",
  });
  assert.equal(d.email, "deu");
  assert.deepEqual(d.respostas, [
    { rotulo: "Pra quê", valor: "Tenho loja física" },
    { rotulo: "Recado", valor: "Quero o kit" },
  ]);
  assert.deepEqual(d.origem, { campanha: "Atacado verão", conjunto: "Lojistas SP", anuncio: "Vídeo kit", pagina: "/atendimento", cliqueDoMeta: true });
  assert.deepEqual(
    d.linhaDoTempo.map((e) => e.texto),
    ["Começou a conversa", "Terminou qualificada", "Lead no pixel do site", "Lead pelo servidor", "Abriu o WhatsApp da vendedora"],
  );
  assert.equal(d.pedido, null);
  const pulou = detalheDaConversa({ sessao: sessao({ fields: { nome: "Ana Exemplo" } }), cadastro: CADASTRO, pedido: null }, ROTEIRO, AGORA);
  assert.equal(pulou.email, "pulou");
});

test("detalheDaConversa: desqualificada sem contato, sem texto livre, e roteiro sumido mostra os ids", () => {
  const d = detalheDaConversa({ sessao: { ...DESQUALIFICADA, fbclid: null }, cadastro: CADASTRO, pedido: PEDIDO }, ROTEIRO, AGORA);
  assert.equal(d.lead, null);
  assert.equal(d.email, null);
  assert.equal(d.pedido, null);
  assert.deepEqual(d.respostas, [{ rotulo: "Pra quê", valor: "Pra família" }]);
  assert.equal(d.origem.cliqueDoMeta, false);
  assert.deepEqual(d.linhaDoTempo.map((e) => e.texto), ["Começou a conversa", "Terminou desqualificada: Só pra família"]);
  assert.doesNotMatch(JSON.stringify(d), /Ana|0000|Quero o kit/);
  assert.deepEqual(detalheDaConversa({ sessao: DESQUALIFICADA, cadastro: null, pedido: null }, null, AGORA).respostas, [{ rotulo: "p1", valor: "familia" }]);
});

test("linkParaChamar", () => {
  assert.equal(linkParaChamar("+5511900000000"), "https://wa.me/5511900000000");
  assert.equal(linkParaChamar(null), null);
  assert.equal(linkParaChamar("123"), null);
});

test("lerFiltroDasConversas: padrão, completo e recusas", () => {
  assert.deepEqual(lerFiltroDasConversas({}), FILTRO_PADRAO);
  const completo = {
    periodo: "30d",
    situacao: "qualificado",
    etiqueta: "quente",
    anuncio: { campanha: "Atacado verão", conjunto: null, anuncio: null },
    pedido: "com",
    cursor: { em: "2026-12-07T17:00:00.123456+00:00", id: UUID_A },
  };
  assert.deepEqual(lerFiltroDasConversas(completo), completo);
  assert.equal(lerFiltroDasConversas(null), null);
  assert.equal(lerFiltroDasConversas([]), null);
  assert.equal(lerFiltroDasConversas({ busca: "11900000000" }), null);
  assert.equal(lerFiltroDasConversas({ periodo: "1a" }), null);
  assert.equal(lerFiltroDasConversas({ situacao: "andamento" }), null);
  assert.equal(lerFiltroDasConversas({ etiqueta: "x".repeat(25) }), null);
  assert.equal(lerFiltroDasConversas({ anuncio: { campanha: "a" } }), null);
  assert.equal(lerFiltroDasConversas({ cursor: { em: "ontem", id: UUID_A } }), null);
  assert.equal(lerFiltroDasConversas({ cursor: { em: "2026-12-07T17:00:00Z", id: "1 or 1=1" } }), null);
});

test("lerCorpoDasConversas: vazio é o padrão; JSON quebrado e corpo grande são 400", async () => {
  const pedido = (corpo: string) => new Request("http://girumo.test/x", { method: "POST", body: corpo });
  assert.deepEqual(await lerCorpoDasConversas(pedido("")), FILTRO_PADRAO);
  assert.deepEqual(await lerCorpoDasConversas(pedido('{"periodo":"hoje"}')), { ...FILTRO_PADRAO, periodo: "hoje" });
  assert.equal(await lerCorpoDasConversas(pedido("{")), null);
  assert.equal(await lerCorpoDasConversas(pedido(JSON.stringify({ etiqueta: "a" }) + " ".repeat(5000))), null);
});
```

- [ ] **Step 2: Rodar e ver falhar**

Rodar `src/lib/chat/conversas.test.ts`. Expected: FAIL, `Cannot find module './conversas'`.

- [ ] **Step 3: As regras**

```ts
// apps/web/src/lib/chat/conversas.ts
import type { ChatFlow } from "@/lib/chat/tipos";
import { dayBR, dayBRAgo, dayBROf, diaMesBR, horaBR } from "@/lib/date-br";
import {
  cadastroCreditado,
  JANELA_VENDA_MS,
  type CadastroDaChave,
  type LeadLido,
  type PedidoLido,
} from "@/lib/integracoes/situacao-do-cadastro";
import { chaveDoTelefone, telefoneMascarado } from "@/lib/pages/phone";
import { meiaNoiteBR } from "@/lib/painel/atividade";
import { dinheiro } from "@/lib/resultados/anuncios-tela";
import { SEM_ANUNCIO, SEM_CAMPANHA, SEM_CONJUNTO } from "@/lib/resultados/pessoas-do-anuncio";

/**
 * Regras puras da aba Conversas do Chat do site (PR 10). Sem `server-only`: a tela importa daqui os tipos e
 * os formatos. Nome e número só saem de sessão `qualificado`, e só por `linhaDaConversa` e `detalheDaConversa`
 * (Review Focus 3 do índice): o banco já recusa `fields` e `capture_id` fora desse estado (PR 1), e aqui a
 * regra é escrita de novo para a tela não depender disso.
 */

/** Sessão `aberta` sem mudança há mais disto: "largou no meio". Antes disso está em andamento. */
export const LARGOU_APOS_MS = 30 * 60_000;
export const POR_PAGINA = 50;
/** Com o filtro "Pedido no Bling", lotes de `POR_PAGINA` lidos para montar uma página. */
export const LOTES_POR_PAGINA = 4;
export const CORPO_DAS_CONVERSAS_MAX = 4096;

export const PERIODOS_DAS_CONVERSAS = ["hoje", "7d", "30d", "90d"] as const;
export type PeriodoDasConversas = (typeof PERIODOS_DAS_CONVERSAS)[number];
export const ROTULO_DO_PERIODO: Record<PeriodoDasConversas, string> = {
  hoje: "Hoje",
  "7d": "Últimos 7 dias",
  "30d": "Últimos 30 dias",
  "90d": "Últimos 90 dias",
};
const DIAS_DO_PERIODO: Record<PeriodoDasConversas, number> = { hoje: 1, "7d": 7, "30d": 30, "90d": 90 };

export const SEM_ANUNCIO_NO_CHAT = "Sem anúncio (entrou direto no site)";
export const AVISO_SEM_CONTATO =
  "Em “Desqualificados” e “Largaram no meio” não há nome nem número: só as respostas e o anúncio, para você ver qual anúncio traz gente fora do perfil.";
export const TEXTO_DA_LINHA_DO_TEMPO = {
  comecou: "Começou a conversa",
  qualificada: "Terminou qualificada",
  desqualificada: "Terminou desqualificada",
  largou: "Parou de responder",
  pixel: "Lead no pixel do site",
  capi: "Lead pelo servidor",
  whatsapp: "Abriu o WhatsApp da vendedora",
} as const;

export type SituacaoDaConversa = "qualificado" | "desqualificado" | "largou" | "andamento";
/** Os três contadores, que também são o filtro de situação da lista. */
export type SituacaoDoFiltro = Exclude<SituacaoDaConversa, "andamento">;
export const SITUACOES_DO_FILTRO: readonly SituacaoDoFiltro[] = ["qualificado", "desqualificado", "largou"];
export type FiltroDePedido = "todos" | "com" | "sem";
const PEDIDOS: readonly FiltroDePedido[] = ["todos", "com", "sem"];

/** UTMs como estão na sessão (`utm_campaign` › `utm_term` › `utm_content`, a ordem do funil). */
export type AnuncioDaVisita = { campanha: string | null; conjunto: string | null; anuncio: string | null };
/** Última linha lida: a próxima página começa depois dela (ordem `created_at desc, id desc`). */
export type CursorDasConversas = { em: string; id: string };

export type FiltroDasConversas = {
  periodo: PeriodoDasConversas;
  situacao: SituacaoDoFiltro;
  /** Só vale com `situacao = "qualificado"`. */
  etiqueta: string | null;
  /** `null` = todos; `{ null, null, null }` = sem anúncio. */
  anuncio: AnuncioDaVisita | null;
  /** Só vale com `situacao = "qualificado"`. */
  pedido: FiltroDePedido;
  cursor: CursorDasConversas | null;
};

export const FILTRO_PADRAO: FiltroDasConversas = {
  periodo: "7d",
  situacao: "qualificado",
  etiqueta: null,
  anuncio: null,
  pedido: "todos",
  cursor: null,
};

/** Linha de `chat_sessions` como a store lê (nomes do banco). */
export type SessaoLida = {
  id: string;
  flow_version: number;
  status: "aberta" | "qualificado" | "desqualificado";
  answers: Record<string, string> | null;
  filled: string[] | null;
  label: string | null;
  reason: string | null;
  fields: { nome?: string; textos?: Record<string, string>; email?: true } | null;
  utm_campaign: string | null;
  utm_term: string | null;
  utm_content: string | null;
  entry_url: string | null;
  page_url: string | null;
  fbclid: string | null;
  fbc: string | null;
  capture_id: string | null;
  created_at: string;
  updated_at: string;
  ended_at: string | null;
  pixel_fired_at: string | null;
  lead_capi_at: string | null;
  whatsapp_clicked_at: string | null;
};

/** O cadastro da conversa qualificada (`site_captures` pelo `capture_id`). */
export type CadastroDaConversa = { id: string; whatsapp: string; phone_key: string | null; created_at: string };

/** Pedidos do Bling creditados ao cadastro (a regra de `cadastroCreditado`, 90 dias, chave de telefone). */
export type PedidoDoLead = { valor: number; pedidos: number; primeiroEm: string; cadastroEm: string };
export type HistoricoDosLeads = { daChave: CadastroDaChave[]; leads: LeadLido[]; pedidos: PedidoLido[] };

/** O que a store devolve por conversa. `cadastro` e `pedido` só existem na qualificada. */
export type ConversaLida = { sessao: SessaoLida; cadastro: CadastroDaConversa | null; pedido: PedidoDoLead | null };

export type TextoDoPedido = { valor: string; quando: string };

/** Uma linha da tabela. `lead` só na qualificada: nome curto e telefone mascarado. */
export type LinhaDaConversa = {
  id: string;
  quando: string;
  situacao: SituacaoDaConversa;
  lead: { nome: string; telefone: string } | null;
  etiqueta: string | null;
  motivo: string | null;
  anuncio: { titulo: string; detalhe: string | null };
  /** `null` na qualificada = "ainda não"; nas outras não aparece. */
  pedido: TextoDoPedido | null;
};

export type RespostaDaConversa = { rotulo: string; valor: string };
export type EventoDaConversa = { em: string; texto: string };

/** O painel de detalhe. `lead` e `email` só na qualificada. */
export type DetalheDaConversa = {
  id: string;
  situacao: SituacaoDaConversa;
  comecouEm: string;
  lead: { nome: string | null; whatsapp: string | null; mascarado: string; chamar: string | null } | null;
  etiqueta: string | null;
  motivo: string | null;
  /** "deu" / "pulou" quando o roteiro pede e-mail; o texto do e-mail não existe no banco. */
  email: "deu" | "pulou" | null;
  respostas: RespostaDaConversa[];
  origem: {
    campanha: string | null;
    conjunto: string | null;
    anuncio: string | null;
    pagina: string | null;
    cliqueDoMeta: boolean;
  };
  linhaDoTempo: EventoDaConversa[];
  pedido: TextoDoPedido | null;
};

export type ContadoresDasConversas = { qualificados: number; desqualificados: number; largaram: number };
export type OpcoesDasConversas = { etiquetas: string[]; anuncios: AnuncioDaVisita[] };

/** Corpo de `POST /api/chat-do-site/[id]/conversas`. Contadores e opções só vêm na primeira página. */
export type RespostaDasConversas = {
  contadores: ContadoresDasConversas | null;
  opcoes: OpcoesDasConversas | null;
  linhas: LinhaDaConversa[];
  cursor: CursorDasConversas | null;
  atualizadoEm: string;
};
export type RespostaDoDetalheDaConversa = { conversa: DetalheDaConversa };

const DIA_MS = 86_400_000;
const DIAS_DA_SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INSTANTE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;
const CHAVES_DO_FILTRO = new Set(["periodo", "situacao", "etiqueta", "anuncio", "pedido", "cursor"]);
const ETIQUETA_MAX = 24;
const UTM_MAX = 500;

const limpo = (v: string | null | undefined): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** Início do período (meia-noite de Brasília), contando hoje: "7d" = hoje e os 6 dias antes. */
export function desdeDoPeriodo(p: PeriodoDasConversas, agora: Date): string {
  return meiaNoiteBR(dayBRAgo(DIAS_DO_PERIODO[p] - 1, agora)).toISOString();
}

/** `updated_at` antes disto, com a sessão `aberta`, é "largou". */
export function limiteDeLargou(agora: Date): string {
  return new Date(agora.getTime() - LARGOU_APOS_MS).toISOString();
}

export function situacaoDaSessao(s: Pick<SessaoLida, "status" | "updated_at">, agora: Date): SituacaoDaConversa {
  if (s.status !== "aberta") return s.status;
  return Date.parse(s.updated_at) < agora.getTime() - LARGOU_APOS_MS ? "largou" : "andamento";
}

export function anuncioDaSessao(s: Pick<SessaoLida, "utm_campaign" | "utm_term" | "utm_content">): AnuncioDaVisita {
  return { campanha: s.utm_campaign, conjunto: s.utm_term, anuncio: s.utm_content };
}

/** "Campanha › Conjunto" e o anúncio embaixo, com os nomes da aba Anúncios para o que falta. */
export function rotuloDoAnuncio(a: AnuncioDaVisita): { titulo: string; detalhe: string | null } {
  const campanha = limpo(a.campanha);
  const conjunto = limpo(a.conjunto);
  const anuncio = limpo(a.anuncio);
  if (!campanha && !conjunto && !anuncio) return { titulo: SEM_ANUNCIO_NO_CHAT, detalhe: null };
  return { titulo: `${campanha ?? SEM_CAMPANHA} › ${conjunto ?? SEM_CONJUNTO}`, detalhe: anuncio ?? SEM_ANUNCIO };
}

/** "Ana Exemplo" → "Ana E."; um nome só fica como está. */
export function nomeCurto(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return "";
  if (partes.length === 1) return partes[0];
  const inicial = Array.from(partes[partes.length - 1])[0].toLocaleUpperCase("pt-BR");
  return `${partes[0]} ${inicial}.`;
}

/**
 * Pedidos creditados a este cadastro: a mesma conta de `situacao-do-cadastro.ts` (o pedido vai para o último
 * cadastro da chave nos 90 dias antes dele; telefone do pedido ou, sem ele, o do lead). `null` = nenhum.
 */
export function pedidoDoCadastro(c: CadastroDaChave, h: HistoricoDosLeads): PedidoDoLead | null {
  const chave = c.phone_key;
  if (!chave) return null;
  const telefoneDoLead = new Map(h.leads.map((l) => [l.id, l.phone]));
  const disputa = h.daChave.some((d) => d.id === c.id) ? h.daChave : [...h.daChave, c];
  let valor = 0;
  let pedidos = 0;
  let primeiroEm: string | null = null;
  for (const p of h.pedidos) {
    const telefone = p.phone?.trim() || (p.lead_id ? telefoneDoLead.get(p.lead_id) : null);
    if (chaveDoTelefone(telefone) !== chave) continue;
    if (cadastroCreditado(chave, p.created_at, JANELA_VENDA_MS, disputa) !== c.id) continue;
    valor += Number(p.value) || 0;
    pedidos++;
    if (primeiroEm === null || Date.parse(p.created_at) < Date.parse(primeiroEm)) primeiroEm = p.created_at;
  }
  return primeiroEm === null ? null : { valor, pedidos, primeiroEm, cadastroEm: c.created_at };
}

/** Dias de calendário de Brasília entre o cadastro e o pedido. */
export function diasAtePedido(cadastroEm: string, pedidoEm: string): number {
  const de = dayBROf(cadastroEm);
  const ate = dayBROf(pedidoEm);
  if (!de || !ate) return 0;
  return Math.max(0, Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / DIA_MS));
}

/** "R$ 2.310" e "pedido no dia seguinte" / "pedido 3 dias depois" / "2 pedidos, o primeiro no mesmo dia". */
export function textoDoPedido(p: PedidoDoLead | null): TextoDoPedido | null {
  if (!p) return null;
  const dias = diasAtePedido(p.cadastroEm, p.primeiroEm);
  const quando = dias === 0 ? "no mesmo dia" : dias === 1 ? "no dia seguinte" : `${dias} dias depois`;
  return { valor: dinheiro(p.valor), quando: p.pedidos > 1 ? `${p.pedidos} pedidos, o primeiro ${quando}` : `pedido ${quando}` };
}

/** "hoje 14:02", "ontem 09:10", "qua 16:20" (até 6 dias), "03/12 16:20". */
export function quandoDaConversa(iso: string, agora: Date): string {
  const dia = dayBROf(iso);
  if (!dia) return "—";
  const hora = horaBR(iso);
  const hoje = dayBR(agora);
  if (dia === hoje) return `hoje ${hora}`;
  if (dia === dayBRAgo(1, agora)) return `ontem ${hora}`;
  const dias = Math.round((Date.parse(`${hoje}T12:00:00Z`) - Date.parse(`${dia}T12:00:00Z`)) / DIA_MS);
  if (dias > 1 && dias < 7) return `${DIAS_DA_SEMANA[new Date(`${dia}T12:00:00Z`).getUTCDay()]} ${hora}`;
  return `${diaMesBR(iso)} ${hora}`;
}

/** Hora do evento na linha do tempo: só a hora no dia em que a conversa começou, senão dia e hora. */
export function horaDoEvento(iso: string, comecouEm: string): string {
  return dayBROf(iso) === dayBROf(comecouEm) ? horaBR(iso) : `${diaMesBR(iso)} ${horaBR(iso)}`;
}

export function linhaDaConversa(c: ConversaLida, agora: Date): LinhaDaConversa {
  const s = c.sessao;
  const qualificado = s.status === "qualificado";
  const nome = qualificado ? limpo(s.fields?.nome) : null;
  return {
    id: s.id,
    quando: s.created_at,
    situacao: situacaoDaSessao(s, agora),
    lead: qualificado ? { nome: nome ? nomeCurto(nome) : "Sem nome", telefone: telefoneMascarado(c.cadastro?.whatsapp) } : null,
    etiqueta: qualificado ? limpo(s.label) : null,
    motivo: s.status === "desqualificado" ? limpo(s.reason) : null,
    anuncio: rotuloDoAnuncio(anuncioDaSessao(s)),
    pedido: qualificado ? textoDoPedido(c.pedido) : null,
  };
}

/**
 * Respostas pelo `label` de cada pergunta e o texto da opção, na ordem do roteiro DA VERSÃO da sessão. Texto
 * livre só na qualificada. Resposta a nó que o roteiro não tem mais sai com os ids, para não sumir.
 */
export function respostasDaSessao(s: SessaoLida, roteiro: ChatFlow | null): RespostaDaConversa[] {
  const escolhas = s.answers ?? {};
  const qualificado = s.status === "qualificado";
  const vistos = new Set<string>();
  const respostas: RespostaDaConversa[] = [];
  for (const no of roteiro?.nodes ?? []) {
    if (no.type === "pergunta" && typeof escolhas[no.id] === "string") {
      const opcao = no.options.find((o) => o.id === escolhas[no.id]);
      respostas.push({ rotulo: limpo(no.label) ?? no.text, valor: opcao ? opcao.text : escolhas[no.id] });
      vistos.add(no.id);
    } else if (no.type === "campo" && no.field === "texto" && qualificado) {
      const valor = limpo(s.fields?.textos?.[no.id]);
      if (valor) respostas.push({ rotulo: limpo(no.label) ?? no.text, valor });
    }
  }
  for (const [id, opcao] of Object.entries(escolhas)) {
    if (!vistos.has(id)) respostas.push({ rotulo: id, valor: String(opcao) });
  }
  return respostas;
}

/** Na qualificada com campo de e-mail no roteiro: deu ou pulou. Fora disso, `null` (a linha não aparece). */
export function emailDaSessao(s: SessaoLida, roteiro: ChatFlow | null): "deu" | "pulou" | null {
  if (s.status !== "qualificado") return null;
  if (!(roteiro?.nodes ?? []).some((n) => n.type === "campo" && n.field === "email")) return null;
  return s.fields?.email === true ? "deu" : "pulou";
}

/** Só o caminho da página de entrada: a query pode ter dado da pessoa. */
export function caminhoDaPagina(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).pathname || "/";
  } catch {
    return null;
  }
}

/** `https://wa.me/<dígitos>` para "Chamar no WhatsApp". */
export function linkParaChamar(whatsapp: string | null | undefined): string | null {
  const digitos = (whatsapp ?? "").replace(/\D/g, "");
  return digitos.length >= 10 && digitos.length <= 15 ? `https://wa.me/${digitos}` : null;
}

export function linhaDoTempo(s: SessaoLida, agora: Date): EventoDaConversa[] {
  const t = TEXTO_DA_LINHA_DO_TEMPO;
  const eventos: EventoDaConversa[] = [{ em: s.created_at, texto: t.comecou }];
  if (s.status === "qualificado") eventos.push({ em: s.ended_at ?? s.updated_at, texto: t.qualificada });
  if (s.status === "desqualificado") {
    const motivo = limpo(s.reason);
    eventos.push({ em: s.ended_at ?? s.updated_at, texto: motivo ? `${t.desqualificada}: ${motivo}` : t.desqualificada });
  }
  if (situacaoDaSessao(s, agora) === "largou") eventos.push({ em: s.updated_at, texto: t.largou });
  if (s.pixel_fired_at) eventos.push({ em: s.pixel_fired_at, texto: t.pixel });
  if (s.lead_capi_at) eventos.push({ em: s.lead_capi_at, texto: t.capi });
  if (s.whatsapp_clicked_at) eventos.push({ em: s.whatsapp_clicked_at, texto: t.whatsapp });
  // `sort` é estável: no mesmo instante vale a ordem acima (terminou antes do Lead).
  return eventos.sort((a, b) => Date.parse(a.em) - Date.parse(b.em));
}

export function detalheDaConversa(c: ConversaLida, roteiro: ChatFlow | null, agora: Date): DetalheDaConversa {
  const s = c.sessao;
  const qualificado = s.status === "qualificado";
  const whatsapp = qualificado ? (c.cadastro?.whatsapp ?? null) : null;
  return {
    id: s.id,
    situacao: situacaoDaSessao(s, agora),
    comecouEm: s.created_at,
    lead: qualificado
      ? { nome: limpo(s.fields?.nome), whatsapp, mascarado: telefoneMascarado(whatsapp), chamar: linkParaChamar(whatsapp) }
      : null,
    etiqueta: qualificado ? limpo(s.label) : null,
    motivo: s.status === "desqualificado" ? limpo(s.reason) : null,
    email: emailDaSessao(s, roteiro),
    respostas: respostasDaSessao(s, roteiro),
    origem: {
      campanha: limpo(s.utm_campaign),
      conjunto: limpo(s.utm_term),
      anuncio: limpo(s.utm_content),
      pagina: caminhoDaPagina(s.entry_url ?? s.page_url),
      cliqueDoMeta: Boolean(limpo(s.fbclid) || limpo(s.fbc)),
    },
    linhaDoTempo: linhaDoTempo(s, agora),
    pedido: qualificado ? textoDoPedido(c.pedido) : null,
  };
}

function textoOuNulo(v: unknown, max: number): string | null | undefined {
  if (v === undefined || v === null) return null;
  return typeof v === "string" && v.length >= 1 && v.length <= max ? v : undefined;
}

function lerAnuncio(v: unknown): AnuncioDaVisita | null | undefined {
  if (v === undefined || v === null) return null;
  if (typeof v !== "object" || Array.isArray(v)) return undefined;
  const o = v as Record<string, unknown>;
  const chaves = Object.keys(o);
  if (chaves.length !== 3 || !["campanha", "conjunto", "anuncio"].every((k) => k in o)) return undefined;
  const campanha = textoOuNulo(o.campanha, UTM_MAX);
  const conjunto = textoOuNulo(o.conjunto, UTM_MAX);
  const anuncio = textoOuNulo(o.anuncio, UTM_MAX);
  if (campanha === undefined || conjunto === undefined || anuncio === undefined) return undefined;
  return { campanha, conjunto, anuncio };
}

function lerCursor(v: unknown): CursorDasConversas | null | undefined {
  if (v === undefined || v === null) return null;
  if (typeof v !== "object" || Array.isArray(v)) return undefined;
  const o = v as Record<string, unknown>;
  if (Object.keys(o).length !== 2 || typeof o.em !== "string" || typeof o.id !== "string") return undefined;
  return INSTANTE.test(o.em) && UUID.test(o.id) ? { em: o.em, id: o.id } : undefined;
}

/** Corpo do `POST` das conversas e da planilha. Chave a mais ou valor fora do formato → `null` (400). */
export function lerFiltroDasConversas(bruto: unknown): FiltroDasConversas | null {
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) return null;
  const o = bruto as Record<string, unknown>;
  if (Object.keys(o).some((k) => !CHAVES_DO_FILTRO.has(k))) return null;
  const periodo = o.periodo ?? FILTRO_PADRAO.periodo;
  const situacao = o.situacao ?? FILTRO_PADRAO.situacao;
  const pedido = o.pedido ?? FILTRO_PADRAO.pedido;
  if (!(PERIODOS_DAS_CONVERSAS as readonly unknown[]).includes(periodo)) return null;
  if (!(SITUACOES_DO_FILTRO as readonly unknown[]).includes(situacao)) return null;
  if (!(PEDIDOS as readonly unknown[]).includes(pedido)) return null;
  const etiqueta = textoOuNulo(o.etiqueta, ETIQUETA_MAX);
  const anuncio = lerAnuncio(o.anuncio);
  const cursor = lerCursor(o.cursor);
  if (etiqueta === undefined || anuncio === undefined || cursor === undefined) return null;
  return {
    periodo: periodo as PeriodoDasConversas,
    situacao: situacao as SituacaoDoFiltro,
    etiqueta,
    anuncio,
    pedido: pedido as FiltroDePedido,
    cursor,
  };
}

/** Lê o corpo do `POST` (até `CORPO_DAS_CONVERSAS_MAX` caracteres). Vazio = filtro padrão; o resto, `null` (400). */
export async function lerCorpoDasConversas(req: Request): Promise<FiltroDasConversas | null> {
  const bruto = await req.text().catch(() => null);
  if (bruto === null || bruto.length > CORPO_DAS_CONVERSAS_MAX) return null;
  if (bruto.trim() === "") return FILTRO_PADRAO;
  try {
    return lerFiltroDasConversas(JSON.parse(bruto));
  } catch {
    return null;
  }
}
```

- [ ] **Step 4: Rodar e ver passar**

Rodar `src/lib/chat/conversas.test.ts`. Expected: 14 testes, PASS. Moeda: o `Intl` põe espaço não separável depois
do `R$`, por isso o teste escreve `R$\u00a02.310`.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/lib/chat/conversas.ts apps/web/src/lib/chat/conversas.test.ts
git commit -m "feat(chat): pure rules for the conversations tab"
```

### Task 2: Planilha CSV

**Files:**
- Create: `apps/web/src/lib/chat/planilha.ts`
- Test: `apps/web/src/lib/chat/planilha.test.ts`

**Interfaces:**
- Consome: `anuncioDaSessao`, `diasAtePedido`, `emailDaSessao`, `respostasDaSessao`, `ConversaLida`, `SessaoLida` (Task 1); `ChatFlow` (PR 2); `dayBR`, `dayBROf`, `horaBR`.
- Produz: `PLANILHA_MAX = 2000`, `COLUNAS_DA_PLANILHA`, `celulaDoCsv(valor: string): string`, `telefoneLegivel(whatsapp: string | null): string`, `quandoNaPlanilha(iso: string): string`, `linhaDaPlanilha(c: ConversaLida, roteiro: ChatFlow | null): string[] | null`, `csvDasConversas(conversas: readonly ConversaLida[], roteiros: ReadonlyMap<number, ChatFlow | null>): string`, `nomeDaPlanilha(agora: Date): string`.

`linhaDaPlanilha` devolve `null` para conversa que não é `qualificado`: a planilha não depende de a store ter filtrado.
O molde da célula é `lib/ig/pessoas-csv.ts` (mesma expressão de fórmula), com `;` no lugar da vírgula.

- [ ] **Step 1: Escrever o teste**

```ts
// apps/web/src/lib/chat/planilha.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";

import type { SessaoLida } from "./conversas";
import { celulaDoCsv, COLUNAS_DA_PLANILHA, csvDasConversas, nomeDaPlanilha, telefoneLegivel } from "./planilha";
import type { ChatFlow } from "./tipos";

/** Dados inventados (repo público). */
const ROTEIRO: ChatFlow = {
  v: 1,
  start: "p1",
  nodes: [
    { id: "p1", type: "pergunta", text: "Pra quê?", label: "Pra quê", options: [{ id: "loja", text: "Tenho loja; física" }] },
    { id: "e1", type: "campo", field: "email", text: "E-mail?", label: "E-mail", opcional: true },
  ],
  edges: [],
};

function sessao(o: Partial<SessaoLida>): SessaoLida {
  return {
    id: "s1", flow_version: 2, status: "qualificado", answers: { p1: "loja" }, filled: [], label: "quente", reason: null,
    fields: { nome: "Ana \"Exemplo\"", email: true }, utm_campaign: "=HYPERLINK(\"http://x\")", utm_term: "Lojistas\nSP",
    utm_content: null, entry_url: null, page_url: null, fbclid: null, fbc: null, capture_id: "c1",
    created_at: "2026-12-07T17:02:00.000Z", updated_at: "2026-12-07T17:02:00.000Z", ended_at: null,
    pixel_fired_at: null, lead_capi_at: null, whatsapp_clicked_at: null, ...o,
  };
}

test("celulaDoCsv: aspas, separador, quebra de linha e fórmula", () => {
  assert.equal(celulaDoCsv("Loja Exemplo"), '"Loja Exemplo"');
  assert.equal(celulaDoCsv('a;b "c"\nd'), '"a;b ""c""\nd"');
  for (const perigo of ["=1+1", "+55", "-2", "@SOMA(A1)", " =1", "\tx", "\rx"]) {
    assert.ok(celulaDoCsv(perigo).startsWith(`"'`), perigo);
  }
  assert.equal(celulaDoCsv("R$ 10"), '"R$ 10"');
});

test("telefoneLegivel", () => {
  assert.equal(telefoneLegivel("+5511900000000"), "(11) 90000-0000");
  assert.equal(telefoneLegivel("+551130000000"), "(11) 3000-0000");
  assert.equal(telefoneLegivel(null), "");
});

test("csvDasConversas: BOM, ponto e vírgula, só qualificadas, pedido e respostas", () => {
  const csv = csvDasConversas(
    [
      {
        sessao: sessao({}),
        cadastro: { id: "c1", whatsapp: "+5511900000000", phone_key: "1100000000", created_at: "2026-12-07T17:02:00.000Z" },
        pedido: { valor: 2310.5, pedidos: 1, primeiroEm: "2026-12-10T13:00:00.000Z", cadastroEm: "2026-12-07T17:02:00.000Z" },
      },
      // Desqualificada: fora da planilha, mesmo se chegasse aqui.
      { sessao: sessao({ id: "s2", status: "desqualificado", fields: null, capture_id: null, label: null }), cadastro: null, pedido: null },
    ],
    new Map([[2, ROTEIRO]]),
  );
  assert.ok(csv.startsWith("﻿"));
  assert.ok(csv.endsWith("\r\n"));
  const linhas = csv.slice(1).split("\r\n");
  assert.equal(linhas[0], COLUNAS_DA_PLANILHA.map((c) => `"${c}"`).join(";"));
  assert.equal(
    linhas[1],
    [
      '"07/12/2026 14:02"',
      '"Ana ""Exemplo"""',
      '"(11) 90000-0000"',
      '"deu o e-mail"',
      '"quente"',
      `"'=HYPERLINK(""http://x"")"`,
      '"Lojistas\nSP"',
      '""',
      '"2310,50"',
      '"3"',
      '"Pra quê: Tenho loja; física"',
    ].join(";"),
  );
  // Cabeçalho, uma linha (com a quebra dentro das aspas) e o fim.
  assert.equal(linhas.length, 3);
  assert.equal(linhas[2], "");
});

test("nomeDaPlanilha", () => {
  assert.equal(nomeDaPlanilha(new Date("2026-12-08T02:00:00.000Z")), "conversas-do-chat-2026-12-07.csv");
});
```

- [ ] **Step 2: Rodar e ver falhar**

Rodar `src/lib/chat/planilha.test.ts`. Expected: FAIL, `Cannot find module './planilha'`.

- [ ] **Step 3: O CSV**

```ts
// apps/web/src/lib/chat/planilha.ts
import {
  anuncioDaSessao,
  diasAtePedido,
  emailDaSessao,
  respostasDaSessao,
  type ConversaLida,
} from "@/lib/chat/conversas";
import type { ChatFlow } from "@/lib/chat/tipos";
import { dayBR, dayBROf, horaBR } from "@/lib/date-br";

/**
 * A planilha das conversas qualificadas (PR 10): só quem passou, os únicos com nome e número. CSV em UTF-8 com
 * BOM (o Excel abre o acento certo), separador `;` (o Excel em português separa as colunas sozinho), CRLF.
 */

export const PLANILHA_MAX = 2000;
export const COLUNAS_DA_PLANILHA = [
  "Quando",
  "Nome",
  "WhatsApp",
  "E-mail",
  "Etiqueta",
  "Campanha",
  "Conjunto",
  "Anúncio",
  "Pedido no Bling",
  "Dias até o pedido",
  "Respostas",
] as const;

/** Célula que o Excel/Sheets leria como fórmula (`=`, `+`, `-`, `@`, tab ou CR no começo) ganha `'` na frente. */
const FORMULA = /^\s*[=+\-@]|^[\t\r]/;

/** Toda célula entre aspas: `;`, aspas e quebra de linha no texto não quebram a linha. */
export function celulaDoCsv(valor: string): string {
  const seguro = FORMULA.test(valor) ? `'${valor}` : valor;
  return `"${seguro.replace(/"/g, '""')}"`;
}

/** `+5511900000000` → `(11) 90000-0000`: o Excel não lê como número e a célula não começa com `+`. */
export function telefoneLegivel(whatsapp: string | null): string {
  let d = (whatsapp ?? "").replace(/\D/g, "");
  if (d.startsWith("55") && d.length >= 12) d = d.slice(2);
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return d;
}

/** `07/12/2026 14:02`, em Brasília. */
export function quandoNaPlanilha(iso: string): string {
  const dia = dayBROf(iso);
  if (!dia) return "";
  const [a, m, d] = dia.split("-");
  return `${d}/${m}/${a} ${horaBR(iso)}`;
}

const texto = (v: string | null | undefined) => v?.trim() ?? "";

/** Uma linha por conversa qualificada; as outras ficam de fora (`null`). */
export function linhaDaPlanilha(c: ConversaLida, roteiro: ChatFlow | null): string[] | null {
  const s = c.sessao;
  if (s.status !== "qualificado") return null;
  const anuncio = anuncioDaSessao(s);
  const email = emailDaSessao(s, roteiro);
  return [
    quandoNaPlanilha(s.created_at),
    texto(s.fields?.nome),
    telefoneLegivel(c.cadastro?.whatsapp ?? null),
    email === "deu" ? "deu o e-mail" : email === "pulou" ? "pulou" : "",
    texto(s.label),
    texto(anuncio.campanha),
    texto(anuncio.conjunto),
    texto(anuncio.anuncio),
    c.pedido ? c.pedido.valor.toFixed(2).replace(".", ",") : "",
    c.pedido ? String(diasAtePedido(c.pedido.cadastroEm, c.pedido.primeiroEm)) : "",
    respostasDaSessao(s, roteiro)
      .map((r) => `${r.rotulo}: ${r.valor}`)
      .join(" | "),
  ];
}

/** O arquivo inteiro. `roteiros` = versão → roteiro daquela versão (ausente: respostas pelos ids). */
export function csvDasConversas(conversas: readonly ConversaLida[], roteiros: ReadonlyMap<number, ChatFlow | null>): string {
  const linhas = conversas.flatMap((c) => {
    const l = linhaDaPlanilha(c, roteiros.get(c.sessao.flow_version) ?? null);
    return l ? [l] : [];
  });
  return `﻿${[[...COLUNAS_DA_PLANILHA], ...linhas].map((l) => l.map(celulaDoCsv).join(";")).join("\r\n")}\r\n`;
}

export function nomeDaPlanilha(agora: Date): string {
  return `conversas-do-chat-${dayBR(agora)}.csv`;
}
```

- [ ] **Step 4: Rodar e ver passar**

Rodar `src/lib/chat/planilha.test.ts`. Expected: 4 testes, PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/lib/chat/planilha.ts apps/web/src/lib/chat/planilha.test.ts
git commit -m "feat(chat): conversations spreadsheet with formula guard"
```

### Task 3: Store das conversas

**Files:**
- Create: `apps/web/src/lib/stores/chat-conversas.ts`
- Test: `apps/web/src/lib/stores/chat-conversas.test.ts`

**Interfaces:**
- Consome: Task 1 (constantes, tipos, `desdeDoPeriodo`, `limiteDeLargou`, `pedidoDoCadastro`); `PLANILHA_MAX` (Task 2); `NumerosDoChat` (PR 7, `lib/chat/painel.ts`); `getSupabaseAdmin`, `variantesDoTelefone`, os tipos de `situacao-do-cadastro.ts`; no teste, `servirRastreio` (`src/test/rastreio-painel-falso.ts`).
- Produz:
  - `contarConversas(tenantId: string, flowId: string, f: { desde: string; anuncio: AnuncioDaVisita | null }, agora: Date): Promise<ContadoresDasConversas>`
  - `listarConversas(tenantId: string, flowId: string, f: FiltroDasConversas, agora: Date): Promise<{ conversas: ConversaLida[]; cursor: CursorDasConversas | null }>`
  - `conversaDaLoja(tenantId: string, flowId: string, sessaoId: string): Promise<ConversaLida | null>`
  - `opcoesDasConversas(tenantId: string, flowId: string, desde: string): Promise<OpcoesDasConversas>`
  - `conversasDaPlanilha(tenantId: string, flowId: string, f: FiltroDasConversas, agora: Date): Promise<{ conversas: ConversaLida[]; cortada: boolean }>`
  - `numerosDosChats(tenantId: string, flowIds: readonly string[], desde: string): Promise<Map<string, NumerosDoChat>>`

Cada leva de 50 sessões faz, além da própria leitura, no máximo três idas ao banco, todas em lote: cadastros pelo `capture_id`; cadastros da
mesma chave e leads pelo telefone; pedidos pelo telefone e pelo lead. Nunca uma consulta por linha. A leva fica em 50
também na planilha: com quatro variantes por telefone, 50 cadastros dão uns 200 valores no `in.(…)`, longe do teto de
URL; 2.000 linhas são 40 levas. Os números da lista são três consultas por chat publicado (dois `HEAD` com contagem e
a última conversa), com o teto de 20 chats do PR 7.

- [ ] **Step 1: Escrever o teste**

```ts
// apps/web/src/lib/stores/chat-conversas.test.ts
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { FILTRO_PADRAO, POR_PAGINA, type SessaoLida } from "@/lib/chat/conversas";
import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { contarConversas, conversaDaLoja, listarConversas, numerosDosChats, opcoesDasConversas } from "./chat-conversas";

/** PostgREST falso: as consultas são as de produção, só a rede é trocada. Dados inventados (repo público). */

const chamadas: Chamada[] = [];
let tabelas: Record<string, Resposta> = {};
const mundo = servirRastreio({ chamadas, papel: () => "owner", tabelas: () => tabelas });

const LOJA = "0b7e2d4c-1a3f-4e5d-9c8b-7a6f5e4d3c2b";
const CHAT = "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a";
const AGORA = new Date("2026-12-07T18:00:00.000Z");

function sessao(id: string, o: Partial<SessaoLida> = {}): SessaoLida {
  return {
    id, flow_version: 1, status: "qualificado", answers: { p1: "loja" }, filled: ["n1", "w1"], label: "quente", reason: null,
    fields: { nome: "Ana Exemplo" }, utm_campaign: "Atacado verão", utm_term: "Lojistas SP", utm_content: "Vídeo kit",
    entry_url: null, page_url: null, fbclid: null, fbc: null, capture_id: "c1",
    created_at: "2026-12-07T17:00:00.000Z", updated_at: "2026-12-07T17:02:00.000Z", ended_at: "2026-12-07T17:02:00.000Z",
    pixel_fired_at: null, lead_capi_at: null, whatsapp_clicked_at: null, ...o,
  };
}
const CADASTRO = { id: "c1", whatsapp: "+5511900000000", phone_key: "1100000000", created_at: "2026-12-07T17:02:00.000Z" };
const PEDIDO = { id: "o1", phone: "5511900000000", lead_id: null, value: 150, created_at: "2026-12-07T17:30:00.000Z" };

const da = (pathname: string) => mundo.doBanco().filter((c) => c.url.pathname === pathname);
const filtros = (c: Chamada) => [...c.url.searchParams.entries()].map(([k, v]) => `${k}=${v}`);

beforeEach(() => {
  chamadas.length = 0;
  tabelas = {
    "GET /rest/v1/chat_sessions": [sessao("s1"), sessao("s2", { status: "desqualificado", fields: null, capture_id: null, label: null, reason: "Só pra família" })],
    "GET /rest/v1/site_captures": (c: Chamada) => ({
      status: 200,
      corpo: c.url.searchParams.has("phone_key") ? [{ id: "c1", phone_key: "1100000000", created_at: CADASTRO.created_at }] : [CADASTRO],
    }),
    "GET /rest/v1/leads": [],
    "GET /rest/v1/orders": [PEDIDO],
  };
});

test("listarConversas: loja, chat, período e situação na consulta; cadastro e pedido só da qualificada", async () => {
  const { conversas, cursor } = await listarConversas(LOJA, CHAT, FILTRO_PADRAO, AGORA);
  assert.equal(cursor, null);
  const [lista] = da("/rest/v1/chat_sessions");
  assert.deepEqual(
    filtros(lista).filter((f) => !f.startsWith("select=")),
    [
      `tenant_id=eq.${LOJA}`,
      `flow_id=eq.${CHAT}`,
      "created_at=gte.2026-12-01T03:00:00.000Z",
      "status=eq.qualificado",
      "order=created_at.desc,id.desc",
      `limit=${POR_PAGINA}`,
    ],
  );
  // Toda consulta a dado da loja leva a loja.
  for (const c of mundo.doBanco()) assert.equal(c.url.searchParams.get("tenant_id"), `eq.${LOJA}`, c.url.pathname);
  // O cadastro é buscado só pelo capture_id da qualificada.
  const [cadastro] = da("/rest/v1/site_captures").filter((c) => c.url.searchParams.has("id"));
  assert.equal(cadastro.url.searchParams.get("id"), "in.(c1)");
  assert.equal(conversas[0].cadastro?.whatsapp, "+5511900000000");
  assert.deepEqual(conversas[0].pedido, { valor: 150, pedidos: 1, primeiroEm: PEDIDO.created_at, cadastroEm: CADASTRO.created_at });
  assert.equal(conversas[1].cadastro, null);
  assert.equal(conversas[1].pedido, null);
});

test("listarConversas: largou, etiqueta, anúncio sem conjunto e cursor viram filtros do PostgREST", async () => {
  tabelas["GET /rest/v1/chat_sessions"] = [];
  await listarConversas(
    LOJA,
    CHAT,
    {
      ...FILTRO_PADRAO,
      situacao: "largou",
      etiqueta: "quente",
      anuncio: { campanha: "Atacado verão", conjunto: null, anuncio: "Vídeo kit" },
      cursor: { em: "2026-12-07T17:00:00.123456+00:00", id: "0f1e2d3c-4b5a-4968-8776-655443322110" },
    },
    AGORA,
  );
  const f = filtros(da("/rest/v1/chat_sessions")[0]);
  assert.ok(f.includes("status=eq.aberta"));
  assert.ok(f.includes("updated_at=lt.2026-12-07T17:30:00.000Z"));
  // Etiqueta só com qualificado.
  assert.ok(!f.some((x) => x.startsWith("label=")));
  assert.ok(f.includes("utm_campaign=eq.Atacado verão"));
  assert.ok(f.includes("utm_term=is.null"));
  assert.ok(f.includes("utm_content=eq.Vídeo kit"));
  assert.ok(
    f.includes(
      'or=(created_at.lt."2026-12-07T17:00:00.123456+00:00",and(created_at.eq."2026-12-07T17:00:00.123456+00:00",id.lt.0f1e2d3c-4b5a-4968-8776-655443322110))',
    ),
  );
  // Leva vazia: nenhuma consulta de cadastro ou pedido.
  assert.equal(da("/rest/v1/site_captures").length + da("/rest/v1/orders").length, 0);
});

test("listarConversas: com o filtro de pedido, lê mais levas e o cursor é a última sessão lida", async () => {
  const leva = (n: number) =>
    Array.from({ length: POR_PAGINA }, (_, i) =>
      sessao(`s${n}-${String(i).padStart(2, "0")}`, { capture_id: null, created_at: `2026-12-0${7 - n}T12:00:00.000Z` }),
    );
  let pedido = 0;
  tabelas["GET /rest/v1/chat_sessions"] = () => ({ status: 200, corpo: leva(pedido++) });
  const { conversas, cursor } = await listarConversas(LOJA, CHAT, { ...FILTRO_PADRAO, pedido: "com" }, AGORA);
  // Sem cadastro, ninguém tem pedido: 4 levas lidas, nada na página, e o cursor anda para depois da quarta.
  assert.equal(conversas.length, 0);
  assert.equal(da("/rest/v1/chat_sessions").length, 4);
  assert.deepEqual(cursor, { em: "2026-12-04T12:00:00.000Z", id: `s3-${POR_PAGINA - 1}` });
});

test("conversaDaLoja: loja, chat e id; sem linha, null", async () => {
  const c = await conversaDaLoja(LOJA, CHAT, "s1");
  assert.equal(c?.sessao.id, "s1");
  const f = filtros(da("/rest/v1/chat_sessions")[0]);
  assert.ok(f.includes(`tenant_id=eq.${LOJA}`) && f.includes(`flow_id=eq.${CHAT}`) && f.includes("id=eq.s1"));
  tabelas["GET /rest/v1/chat_sessions"] = [];
  assert.equal(await conversaDaLoja(LOJA, CHAT, "s9"), null);
});

test("contarConversas: três HEAD com count exato, e contagem ausente é erro", async () => {
  const pelaSituacao: Record<string, number> = { "eq.qualificado": 3, "eq.desqualificado": 5, "eq.aberta": 2 };
  tabelas["HEAD /rest/v1/chat_sessions"] = (c: Chamada) => ({
    status: 200,
    contentRange: `*/${pelaSituacao[c.url.searchParams.get("status") ?? ""]}`,
  });
  assert.deepEqual(await contarConversas(LOJA, CHAT, { desde: "2026-12-01T03:00:00.000Z", anuncio: null }, AGORA), {
    qualificados: 3,
    desqualificados: 5,
    largaram: 2,
  });
  const heads = da("/rest/v1/chat_sessions");
  assert.equal(heads.length, 3);
  for (const h of heads) assert.equal(h.url.searchParams.get("tenant_id"), `eq.${LOJA}`);
  tabelas["HEAD /rest/v1/chat_sessions"] = () => ({ status: 200 });
  await assert.rejects(contarConversas(LOJA, CHAT, { desde: "2026-12-01T03:00:00.000Z", anuncio: null }, AGORA), /sem contagem/);
});

test("opcoesDasConversas: etiquetas e anúncios distintos", async () => {
  tabelas["GET /rest/v1/chat_sessions"] = [
    { label: "quente", utm_campaign: "B", utm_term: null, utm_content: null },
    { label: null, utm_campaign: null, utm_term: null, utm_content: null },
    { label: "morna", utm_campaign: "B", utm_term: null, utm_content: null },
  ];
  assert.deepEqual(await opcoesDasConversas(LOJA, CHAT, "2026-12-01T03:00:00.000Z"), {
    etiquetas: ["morna", "quente"],
    anuncios: [
      { campanha: null, conjunto: null, anuncio: null },
      { campanha: "B", conjunto: null, anuncio: null },
    ],
  });
});

test("numerosDosChats: por chat, com a loja em cada consulta", async () => {
  tabelas["HEAD /rest/v1/chat_sessions"] = (c: Chamada) => ({ status: 200, contentRange: c.url.searchParams.has("status") ? "*/2" : "*/9" });
  tabelas["GET /rest/v1/chat_sessions"] = [{ created_at: "2026-12-07T17:00:00.000Z" }];
  const n = await numerosDosChats(LOJA, [CHAT], "2026-12-01T03:00:00.000Z");
  assert.deepEqual(n.get(CHAT), { conversas: 9, qualificados: 2, ultimaConversa: "2026-12-07T17:00:00.000Z" });
  for (const c of mundo.doBanco()) {
    assert.equal(c.url.searchParams.get("tenant_id"), `eq.${LOJA}`);
    assert.equal(c.url.searchParams.get("flow_id"), `eq.${CHAT}`);
  }
});
```

- [ ] **Step 2: Rodar e ver falhar**

Rodar `src/lib/stores/chat-conversas.test.ts`. Expected: FAIL, `Cannot find module './chat-conversas'`.

- [ ] **Step 3: A store**

```ts
// apps/web/src/lib/stores/chat-conversas.ts
import "server-only";

import {
  desdeDoPeriodo,
  limiteDeLargou,
  LOTES_POR_PAGINA,
  pedidoDoCadastro,
  POR_PAGINA,
  SITUACOES_DO_FILTRO,
  type AnuncioDaVisita,
  type CadastroDaConversa,
  type ContadoresDasConversas,
  type ConversaLida,
  type CursorDasConversas,
  type FiltroDasConversas,
  type HistoricoDosLeads,
  type OpcoesDasConversas,
  type SessaoLida,
  type SituacaoDoFiltro,
} from "@/lib/chat/conversas";
import type { NumerosDoChat } from "@/lib/chat/painel";
import { PLANILHA_MAX } from "@/lib/chat/planilha";
import type { CadastroDaChave, LeadLido, PedidoLido } from "@/lib/integracoes/situacao-do-cadastro";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { variantesDoTelefone } from "@/lib/vendas/telefone";

/**
 * Leituras da aba Conversas e dos números da lista (PR 10). Toda consulta leva `.eq("tenant_id", …)`: o
 * service-role passa por cima do RLS. `chat_sessions` sempre com `tenant_id` e `flow_id` (índices
 * `chat_sessions_flow_created_idx` e `chat_sessions_flow_status_idx` do PR 1). O telefone vem de
 * `site_captures` pelo `capture_id`, também com `tenant_id`, e só de sessão `qualificado`.
 */

const SESSOES = "chat_sessions";
const CADASTROS = "site_captures";
const COLUNAS_DA_SESSAO =
  "id, flow_version, status, answers, filled, label, reason, fields, utm_campaign, utm_term, utm_content, entry_url, page_url, fbclid, fbc, capture_id, created_at, updated_at, ended_at, pixel_fired_at, lead_capi_at, whatsapp_clicked_at";
const COLUNAS_DO_CADASTRO = "id, whatsapp, phone_key, created_at";
const COLUNAS_DO_PEDIDO = "id, phone, lead_id, value, created_at";
/** Teto do PostgREST: as opções dos filtros saem das 1.000 conversas mais novas do período. */
const OPCOES_MAX = 1000;

type Db = ReturnType<typeof getSupabaseAdmin>;
type Resultado = { data: unknown; error: { message: string } | null };

async function linhas<T>(consulta: PromiseLike<Resultado> | null): Promise<T[]> {
  if (!consulta) return [];
  const { data, error } = await consulta;
  if (error) throw new Error(error.message);
  return (data ?? []) as T[];
}

/** HEAD não tem corpo: erro chega sem mensagem, e contagem ausente é erro, nunca zero. */
async function contagem(consulta: Consulta): Promise<number> {
  const r = await consulta;
  if (r.error) throw new Error(r.error.message || `HTTP ${r.status}`);
  if (r.count === null || !Number.isInteger(r.count)) throw new Error(`HTTP ${r.status} sem contagem`);
  return r.count;
}

function sessoesDoChat(db: Db, colunas: string, tenantId: string, flowId: string, desde: string, contar = false) {
  return db
    .from(SESSOES)
    .select(colunas, contar ? { count: "exact", head: true } : undefined)
    .eq("tenant_id", tenantId)
    .eq("flow_id", flowId)
    .gte("created_at", desde);
}
type Consulta = ReturnType<typeof sessoesDoChat>;

/** UTM nula casa com `is null`; o resto, igual ao que está na sessão. */
function comAnuncio(q: Consulta, a: AnuncioDaVisita | null): Consulta {
  if (!a) return q;
  const pares: [string, string | null][] = [
    ["utm_campaign", a.campanha],
    ["utm_term", a.conjunto],
    ["utm_content", a.anuncio],
  ];
  for (const [coluna, valor] of pares) q = valor === null ? q.is(coluna, null) : q.eq(coluna, valor);
  return q;
}

function comSituacao(q: Consulta, s: SituacaoDoFiltro, agora: Date): Consulta {
  if (s === "largou") return q.eq("status", "aberta").lt("updated_at", limiteDeLargou(agora));
  return q.eq("status", s);
}

/** Uma leva de sessões na ordem da lista (`created_at desc, id desc`), depois do cursor. */
async function lerLote(
  db: Db,
  tenantId: string,
  flowId: string,
  f: FiltroDasConversas,
  desde: string,
  agora: Date,
): Promise<SessaoLida[]> {
  let q = comSituacao(comAnuncio(sessoesDoChat(db, COLUNAS_DA_SESSAO, tenantId, flowId, desde), f.anuncio), f.situacao, agora);
  if (f.situacao === "qualificado" && f.etiqueta !== null) q = q.eq("label", f.etiqueta);
  if (f.cursor) {
    // Valores entre aspas: o instante tem `:` e `+`. `lerFiltroDasConversas` já conferiu o formato dos dois.
    q = q.or(`created_at.lt."${f.cursor.em}",and(created_at.eq."${f.cursor.em}",id.lt.${f.cursor.id})`);
  }
  return linhas<SessaoLida>(q.order("created_at", { ascending: false }).order("id", { ascending: false }).limit(POR_PAGINA));
}

/**
 * O histórico de compra dos cadastros, numa leva para todos (o molde de `lib/stores/painel-do-site.ts`):
 * cadastros da mesma chave (disputam o crédito), leads e pedidos por igualdade de telefone (com/sem 55, com/sem
 * o 9: `variantesDoTelefone`; o PostgREST não filtra por `phone_key(phone)`), e pedidos sem telefone pelo lead.
 */
async function historicoDosCadastros(db: Db, tenantId: string, cadastros: CadastroDaConversa[]): Promise<HistoricoDosLeads> {
  const chaves = [...new Set(cadastros.flatMap((c) => (c.phone_key ? [c.phone_key] : [])))];
  const telefones = [...new Set(cadastros.flatMap((c) => variantesDoTelefone(c.whatsapp) ?? []))];
  if (chaves.length === 0 || telefones.length === 0) return { daChave: [], leads: [], pedidos: [] };
  const [daChave, leads] = await Promise.all([
    linhas<CadastroDaChave>(db.from(CADASTROS).select("id, phone_key, created_at").eq("tenant_id", tenantId).in("phone_key", chaves)),
    linhas<LeadLido>(db.from("leads").select("id, phone, entered_at").eq("tenant_id", tenantId).in("phone", telefones)),
  ]);
  const leadIds = leads.map((l) => l.id);
  const [porTelefone, porLead] = await Promise.all([
    linhas<PedidoLido>(db.from("orders").select(COLUNAS_DO_PEDIDO).eq("tenant_id", tenantId).in("phone", telefones)),
    linhas<PedidoLido>(
      leadIds.length > 0 ? db.from("orders").select(COLUNAS_DO_PEDIDO).eq("tenant_id", tenantId).in("lead_id", leadIds) : null,
    ),
  ]);
  const pedidos = [...new Map([...porTelefone, ...porLead].map((p) => [p.id, p])).values()];
  return { daChave, leads, pedidos };
}

/** Junta cadastro e pedido às sessões qualificadas da leva. As outras saem com os dois nulos. */
async function comCadastroEPedido(db: Db, tenantId: string, sessoes: SessaoLida[]): Promise<ConversaLida[]> {
  const ids = [...new Set(sessoes.flatMap((s) => (s.status === "qualificado" && s.capture_id ? [s.capture_id] : [])))];
  const cadastros = await linhas<CadastroDaConversa>(
    ids.length > 0 ? db.from(CADASTROS).select(COLUNAS_DO_CADASTRO).eq("tenant_id", tenantId).in("id", ids) : null,
  );
  const h = await historicoDosCadastros(db, tenantId, cadastros);
  const porId = new Map(cadastros.map((c) => [c.id, c]));
  return sessoes.map((s) => {
    const cadastro = s.status === "qualificado" && s.capture_id ? (porId.get(s.capture_id) ?? null) : null;
    return { sessao: s, cadastro, pedido: cadastro ? pedidoDoCadastro(cadastro, h) : null };
  });
}

const cursorDe = (lote: SessaoLida[]): CursorDasConversas | null => {
  const ultima = lote[lote.length - 1];
  return lote.length === POR_PAGINA && ultima ? { em: ultima.created_at, id: ultima.id } : null;
};

/** Os três contadores do período (e do anúncio, se filtrado). Etiqueta e pedido não mudam os contadores. */
export async function contarConversas(
  tenantId: string,
  flowId: string,
  f: { desde: string; anuncio: AnuncioDaVisita | null },
  agora: Date,
): Promise<ContadoresDasConversas> {
  const db = getSupabaseAdmin();
  const [qualificados, desqualificados, largaram] = await Promise.all(
    SITUACOES_DO_FILTRO.map((s) =>
      contagem(comSituacao(comAnuncio(sessoesDoChat(db, "id", tenantId, flowId, f.desde, true), f.anuncio), s, agora)),
    ),
  );
  return { qualificados, desqualificados, largaram };
}

/**
 * Uma página da lista. Sem o filtro de pedido: uma leva de `POR_PAGINA`. Com ele (só qualificados): até
 * `LOTES_POR_PAGINA` levas, filtradas depois do crédito; a página pode vir menor ou maior que `POR_PAGINA`, e o
 * cursor é sempre a última sessão LIDA, então nada se repete nem se perde.
 */
export async function listarConversas(
  tenantId: string,
  flowId: string,
  f: FiltroDasConversas,
  agora: Date,
): Promise<{ conversas: ConversaLida[]; cursor: CursorDasConversas | null }> {
  const db = getSupabaseAdmin();
  const desde = desdeDoPeriodo(f.periodo, agora);
  const porPedido = f.situacao === "qualificado" && f.pedido !== "todos";
  const conversas: ConversaLida[] = [];
  let cursor = f.cursor;
  for (let leva = 0; leva < (porPedido ? LOTES_POR_PAGINA : 1); leva++) {
    const lote = await lerLote(db, tenantId, flowId, { ...f, cursor }, desde, agora);
    const lidas = await comCadastroEPedido(db, tenantId, lote);
    conversas.push(...(porPedido ? lidas.filter((c) => (c.pedido !== null) === (f.pedido === "com")) : lidas));
    cursor = cursorDe(lote);
    if (!cursor || conversas.length >= POR_PAGINA) break;
  }
  return { conversas, cursor };
}

/** Uma conversa deste chat desta loja; de outro chat ou de outra loja, `null`. */
export async function conversaDaLoja(tenantId: string, flowId: string, sessaoId: string): Promise<ConversaLida | null> {
  const db = getSupabaseAdmin();
  const sessoes = await linhas<SessaoLida>(
    db.from(SESSOES).select(COLUNAS_DA_SESSAO).eq("tenant_id", tenantId).eq("flow_id", flowId).eq("id", sessaoId).limit(1),
  );
  if (sessoes.length === 0) return null;
  return (await comCadastroEPedido(db, tenantId, sessoes))[0];
}

/** Etiquetas e anúncios que aparecem no período, para os filtros. */
export async function opcoesDasConversas(tenantId: string, flowId: string, desde: string): Promise<OpcoesDasConversas> {
  const db = getSupabaseAdmin();
  type Linha = { label: string | null; utm_campaign: string | null; utm_term: string | null; utm_content: string | null };
  const lidas = await linhas<Linha>(
    sessoesDoChat(db, "label, utm_campaign, utm_term, utm_content", tenantId, flowId, desde)
      .order("created_at", { ascending: false })
      .limit(OPCOES_MAX),
  );
  const etiquetas = [...new Set(lidas.flatMap((l) => (l.label ? [l.label] : [])))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const anuncios = new Map<string, AnuncioDaVisita>();
  for (const l of lidas) {
    const a = { campanha: l.utm_campaign, conjunto: l.utm_term, anuncio: l.utm_content };
    anuncios.set(JSON.stringify(a), a);
  }
  const nome = (a: AnuncioDaVisita) => [a.campanha, a.conjunto, a.anuncio].map((v) => v ?? "").join(" ");
  return { etiquetas, anuncios: [...anuncios.values()].sort((a, b) => nome(a).localeCompare(nome(b), "pt-BR")) };
}

/**
 * Os qualificados da planilha, do mais novo ao mais velho, com período, etiqueta, anúncio e pedido do filtro.
 * Passou de `PLANILHA_MAX`: devolve os mais novos e `cortada = true`.
 */
export async function conversasDaPlanilha(
  tenantId: string,
  flowId: string,
  f: FiltroDasConversas,
  agora: Date,
): Promise<{ conversas: ConversaLida[]; cortada: boolean }> {
  const db = getSupabaseAdmin();
  const desde = desdeDoPeriodo(f.periodo, agora);
  const filtro: FiltroDasConversas = { ...f, situacao: "qualificado", cursor: null };
  const conversas: ConversaLida[] = [];
  let cursor: CursorDasConversas | null = null;
  do {
    const lote = await lerLote(db, tenantId, flowId, { ...filtro, cursor }, desde, agora);
    const lidas = await comCadastroEPedido(db, tenantId, lote);
    conversas.push(...(f.pedido === "todos" ? lidas : lidas.filter((c) => (c.pedido !== null) === (f.pedido === "com"))));
    cursor = cursorDe(lote);
  } while (cursor && conversas.length < PLANILHA_MAX);
  return { conversas: conversas.slice(0, PLANILHA_MAX), cortada: conversas.length > PLANILHA_MAX || cursor !== null };
}

/** "Seus chats": conversas e qualificados desde `desde`, e a conversa mais recente (de sempre), por chat. */
export async function numerosDosChats(tenantId: string, flowIds: readonly string[], desde: string): Promise<Map<string, NumerosDoChat>> {
  const db = getSupabaseAdmin();
  const pares = await Promise.all(
    flowIds.map(async (flowId) => {
      const [conversas, qualificados, ultima] = await Promise.all([
        contagem(sessoesDoChat(db, "id", tenantId, flowId, desde, true)),
        contagem(sessoesDoChat(db, "id", tenantId, flowId, desde, true).eq("status", "qualificado")),
        linhas<{ created_at: string }>(
          db.from(SESSOES).select("created_at").eq("tenant_id", tenantId).eq("flow_id", flowId).order("created_at", { ascending: false }).limit(1),
        ),
      ]);
      return [flowId, { conversas, qualificados, ultimaConversa: ultima[0]?.created_at ?? null }] as const;
    }),
  );
  return new Map(pares);
}
```

- [ ] **Step 4: Rodar e ver passar**

Rodar `src/lib/stores/chat-conversas.test.ts`. Expected: 7 testes, PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/lib/stores/chat-conversas.ts apps/web/src/lib/stores/chat-conversas.test.ts
git commit -m "feat(chat): conversations store with batched order credit"
```

### Task 4: As três rotas das conversas

**Files:**
- Create: `apps/web/src/app/api/chat-do-site/[id]/conversas/route.ts`
- Create: `apps/web/src/app/api/chat-do-site/[id]/conversas/[sessao]/route.ts`
- Create: `apps/web/src/app/api/chat-do-site/[id]/conversas/planilha/route.ts`
- Test: `apps/web/src/app/api/chat-do-site/[id]/conversas/rotas.test.ts`

**Interfaces:**
- Consome: `lojaDoChatNoPainel`, `idDoChat`, `recusa`, `resposta`, `falhou`, `limiteDaLoja` (PR 7, `lib/chat/painel-api.ts`); `TEXTO_DO_ERRO_DO_CHAT` (PR 7, `lib/chat/painel.ts`); `chatDaLoja` (PR 7) e `roteiroDaVersao` (PR 3), os dois em `lib/stores/chat-flows.ts`; Tasks 1 a 3. No teste: `servirRastreio`, `MODELOS` (PR 2), `NoPergunta` (PR 2).
- Produz:
  - `POST /api/chat-do-site/[id]/conversas` → `200 RespostaDasConversas`
  - `GET /api/chat-do-site/[id]/conversas/[sessao]` → `200 RespostaDoDetalheDaConversa`
  - `POST /api/chat-do-site/[id]/conversas/planilha` → `200 text/csv`

As três: sessão do painel e liberação por `lojaDoChatNoPainel(req, "ler")` (a vendedora fica fora pelo mapa de módulos,
como em todas as rotas do chat); id fora do formato ou chat de outra loja → `404 { error: "Chat não encontrado." }`
antes de ler qualquer conversa; `no-store`. O filtro vai no corpo do `POST` e nunca no log: em erro, `falhou` escreve
só a loja e a mensagem do banco. "Carregar mais" (corpo com `cursor`) não refaz contadores nem opções.

- [ ] **Step 1: Escrever o teste**

```ts
// apps/web/src/app/api/chat-do-site/[id]/conversas/rotas.test.ts
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { MODELOS } from "@/lib/chat/modelos";
import type { NoPergunta } from "@/lib/chat/tipos";
import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { GET as detalhe } from "./[sessao]/route";
import { POST as planilha } from "./planilha/route";
import { POST as listar } from "./route";

/** As três rotas da aba Conversas, com o dono logado por Bearer contra um PostgREST de mentira. Dados inventados. */

const chamadas: Chamada[] = [];
let tabelas: Record<string, Resposta> = {};
const mundo = servirRastreio({ chamadas, papel: () => "owner", tabelas: () => tabelas });

const CHAT = "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a";
const S1 = "0f1e2d3c-4b5a-4968-8776-655443322110";
const S2 = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const ROTEIRO = MODELOS[0].roteiro;
const PERGUNTA = ROTEIRO.nodes.find((n): n is NoPergunta => n.type === "pergunta");
if (!PERGUNTA || PERGUNTA.options.length < 2) throw new Error("o modelo precisa de uma pergunta com duas opções");

const CHAT_DA_LOJA = {
  id: CHAT,
  public_id: "gw_abcdefgh12345678",
  name: "Chat da Loja Exemplo",
  status: "published",
  draft: ROTEIRO,
  published_version: 1,
  appearance: {},
  settings: {},
  allowed_domains: ["loja-exemplo.com.br"],
  campaign_id: null,
  rev: 3,
  created_at: "2026-12-01T12:00:00.000Z",
  updated_at: "2026-12-01T12:00:00.000Z",
};

const BASE = {
  flow_version: 1,
  filled: [],
  utm_campaign: "Atacado verão",
  utm_term: "Lojistas SP",
  utm_content: "Vídeo kit",
  entry_url: "https://www.loja-exemplo.com.br/atendimento",
  page_url: null,
  fbclid: "abc",
  fbc: null,
  updated_at: new Date(Date.now() - 60_000).toISOString(),
  ended_at: new Date(Date.now() - 60_000).toISOString(),
  pixel_fired_at: null,
  lead_capi_at: null,
  whatsapp_clicked_at: null,
};
const QUALIFICADA = {
  ...BASE,
  id: S1,
  status: "qualificado",
  answers: { [PERGUNTA.id]: PERGUNTA.options[0].id },
  label: "quente",
  reason: null,
  fields: { nome: "Ana Exemplo", email: true },
  capture_id: "c1",
  created_at: new Date(Date.now() - 120_000).toISOString(),
};
const DESQUALIFICADA = {
  ...BASE,
  id: S2,
  status: "desqualificado",
  answers: { [PERGUNTA.id]: PERGUNTA.options[1].id },
  label: null,
  reason: "Só pra família",
  fields: null,
  capture_id: null,
  created_at: new Date(Date.now() - 180_000).toISOString(),
};
const SESSOES = [QUALIFICADA, DESQUALIFICADA];
const CADASTRO = { id: "c1", whatsapp: "+5511900000000", phone_key: "1100000000", created_at: QUALIFICADA.created_at };

const daLoja = (c: Chamada) => c.url.searchParams.get("tenant_id") === "eq.loja-b";
const ok = (corpo: unknown) => ({ status: 200, corpo });

beforeEach(() => {
  chamadas.length = 0;
  tabelas = {
    "GET /rest/v1/tenant_settings": [{ chat_enabled: true }],
    "GET /rest/v1/chat_flows": (c: Chamada) => ok(daLoja(c) && c.url.searchParams.get("id") === `eq.${CHAT}` ? [CHAT_DA_LOJA] : []),
    "GET /rest/v1/chat_flow_versions": [{ flow: ROTEIRO }],
    "GET /rest/v1/chat_sessions": (c: Chamada) => {
      if (!daLoja(c)) return ok([]);
      const id = c.url.searchParams.get("id");
      if (id) return ok(SESSOES.filter((s) => `eq.${s.id}` === id));
      const status = c.url.searchParams.get("status");
      // Sem `status`: a consulta das opções dos filtros.
      if (!status) return ok(SESSOES.map((s) => ({ label: s.label, utm_campaign: s.utm_campaign, utm_term: s.utm_term, utm_content: s.utm_content })));
      return ok(SESSOES.filter((s) => `eq.${s.status}` === status));
    },
    "HEAD /rest/v1/chat_sessions": (c: Chamada) => ({
      status: 200,
      contentRange: `*/${({ "eq.qualificado": 3, "eq.desqualificado": 5, "eq.aberta": 2 } as Record<string, number>)[c.url.searchParams.get("status") ?? ""]}`,
    }),
    "GET /rest/v1/site_captures": (c: Chamada) =>
      ok(c.url.searchParams.has("phone_key") ? [{ id: "c1", phone_key: CADASTRO.phone_key, created_at: CADASTRO.created_at }] : [CADASTRO]),
    "GET /rest/v1/leads": [],
    "GET /rest/v1/orders": [{ id: "o1", phone: "5511900000000", lead_id: null, value: 150, created_at: new Date().toISOString() }],
  };
});

const cabecalhos = (loja = "loja-b") => ({ authorization: "Bearer token-falso", "x-tenant-id": loja, "content-type": "application/json" });
const params = <T>(p: T) => ({ params: Promise.resolve(p) });
const pedirLista = (corpo: unknown, o: { loja?: string; chat?: string } = {}) =>
  listar(
    new Request(`http://girumo.test/api/chat-do-site/${o.chat ?? CHAT}/conversas`, { method: "POST", headers: cabecalhos(o.loja), body: JSON.stringify(corpo) }),
    params({ id: o.chat ?? CHAT }),
  );
const pedirDetalhe = (sessao: string, o: { loja?: string } = {}) =>
  detalhe(new Request(`http://girumo.test/api/chat-do-site/${CHAT}/conversas/${sessao}`, { headers: cabecalhos(o.loja) }), params({ id: CHAT, sessao }));
const pedirPlanilha = (corpo: unknown, o: { loja?: string } = {}) =>
  planilha(
    new Request(`http://girumo.test/api/chat-do-site/${CHAT}/conversas/planilha`, { method: "POST", headers: cabecalhos(o.loja), body: JSON.stringify(corpo) }),
    params({ id: CHAT }),
  );

const sessoesLidas = () => mundo.doBanco().filter((c) => c.url.pathname === "/rest/v1/chat_sessions");

test("lista: qualificados com nome curto e número mascarado, contadores e opções, tudo da loja", async () => {
  const r = await pedirLista({});
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  const corpo = await r.json();
  assert.deepEqual(corpo.contadores, { qualificados: 3, desqualificados: 5, largaram: 2 });
  assert.deepEqual(corpo.opcoes.etiquetas, ["quente"]);
  assert.equal(corpo.linhas.length, 1);
  assert.deepEqual(corpo.linhas[0].lead, { nome: "Ana E.", telefone: "(11) 9••••-0000" });
  assert.equal(corpo.linhas[0].etiqueta, "quente");
  assert.match(corpo.linhas[0].pedido.quando, /^pedido /);
  assert.equal(corpo.cursor, null);
  // O número inteiro não sai na lista.
  assert.doesNotMatch(JSON.stringify(corpo), /900000000|Exemplo/);
  for (const c of mundo.doBanco()) assert.ok(daLoja(c), `${c.metodo} ${c.url.pathname} sem a loja`);
});

test("lista e detalhe da desqualificada: sem nome, sem número, sem cadastro lido", async () => {
  const lista = await (await pedirLista({ situacao: "desqualificado" })).json();
  assert.equal(lista.linhas.length, 1);
  assert.equal(lista.linhas[0].lead, null);
  assert.equal(lista.linhas[0].motivo, "Só pra família");
  const r = await pedirDetalhe(S2);
  assert.equal(r.status, 200);
  const { conversa } = await r.json();
  assert.equal(conversa.lead, null);
  assert.equal(conversa.email, null);
  assert.deepEqual(conversa.respostas, [{ rotulo: PERGUNTA.label, valor: PERGUNTA.options[1].text }]);
  const tudo = JSON.stringify([lista, conversa]);
  assert.doesNotMatch(tudo, /Ana|0000/);
  assert.equal(mundo.doBanco().filter((c) => c.url.pathname === "/rest/v1/site_captures").length, 0);
});

test("detalhe da qualificada: número inteiro, link de chamar, e-mail só como 'deu'", async () => {
  const { conversa } = await (await pedirDetalhe(S1)).json();
  assert.deepEqual(conversa.lead, {
    nome: "Ana Exemplo",
    whatsapp: "+5511900000000",
    mascarado: "(11) 9••••-0000",
    chamar: "https://wa.me/5511900000000",
  });
  assert.deepEqual(conversa.respostas[0], { rotulo: PERGUNTA.label, valor: PERGUNTA.options[0].text });
  // O modelo pede e-mail (opcional) depois do WhatsApp; o texto nunca existe, só a marca.
  assert.equal(conversa.email, "deu");
  assert.equal(conversa.origem.pagina, "/atendimento");
  assert.equal(conversa.origem.cliqueDoMeta, true);
  const versao = mundo.doBanco().find((c) => c.url.pathname === "/rest/v1/chat_flow_versions");
  assert.equal(versao?.url.searchParams.get("version"), "eq.1");
});

test("outra loja: 404 nas três rotas, sem ler conversa", async () => {
  const lista = await pedirLista({}, { loja: "loja-c" });
  assert.equal(lista.status, 404);
  assert.deepEqual(await lista.json(), { error: "Chat não encontrado." });
  assert.equal((await pedirDetalhe(S1, { loja: "loja-c" })).status, 404);
  assert.equal((await pedirPlanilha({}, { loja: "loja-c" })).status, 404);
  assert.deepEqual(sessoesLidas(), []);
});

test("id fora do formato e sessão de outro chat: 404", async () => {
  assert.equal((await pedirLista({}, { chat: "nao-e-uuid" })).status, 404);
  assert.equal((await pedirDetalhe("nao-e-uuid")).status, 404);
  const r = await pedirDetalhe("9f8e7d6c-5b4a-4392-8172-635445362718");
  assert.equal(r.status, 404);
  assert.deepEqual(await r.json(), { error: "Conversa não encontrada." });
});

test("corpo estrito: chave a mais e situação inventada são 400, sem consulta", async () => {
  assert.equal((await pedirLista({ busca: "11900000000" })).status, 400);
  assert.equal((await pedirLista({ situacao: "todas" })).status, 400);
  assert.equal((await pedirPlanilha({ telefone: "1" })).status, 400);
  assert.deepEqual(sessoesLidas(), []);
});

test("carregar mais: com cursor, sem contadores e sem opções", async () => {
  const corpo = await (await pedirLista({ cursor: { em: QUALIFICADA.created_at, id: S1 } })).json();
  assert.equal(corpo.contadores, null);
  assert.equal(corpo.opcoes, null);
  assert.equal(mundo.doBanco().filter((c) => c.metodo === "HEAD").length, 0);
});

test("planilha: CSV com BOM e ponto e vírgula, só a qualificada", async () => {
  const r = await pedirPlanilha({ periodo: "30d" });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "text/csv; charset=utf-8");
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.match(r.headers.get("content-disposition") ?? "", /^attachment; filename="conversas-do-chat-\d{4}-\d{2}-\d{2}\.csv"$/);
  assert.equal(r.headers.get("x-planilha-cortada"), null);
  const texto = await r.text();
  assert.ok(texto.startsWith("﻿\"Quando\";\"Nome\";\"WhatsApp\""));
  const linhas = texto.trim().split("\r\n");
  assert.equal(linhas.length, 2);
  assert.match(linhas[1], /"Ana Exemplo";"\(11\) 90000-0000";"deu o e-mail";"quente"/);
  // A planilha lê só qualificados.
  for (const c of sessoesLidas()) if (c.url.searchParams.has("status")) assert.equal(c.url.searchParams.get("status"), "eq.qualificado");
});
```

- [ ] **Step 2: Rodar e ver falhar**

Rodar `"src/app/api/chat-do-site/[id]/conversas/rotas.test.ts"`. Expected: FAIL, `Cannot find module './[sessao]/route'`.

- [ ] **Step 3: A lista**

```ts
// apps/web/src/app/api/chat-do-site/[id]/conversas/route.ts
import {
  desdeDoPeriodo,
  lerCorpoDasConversas,
  linhaDaConversa,
  type RespostaDasConversas,
} from "@/lib/chat/conversas";
import { TEXTO_DO_ERRO_DO_CHAT } from "@/lib/chat/painel";
import { falhou, idDoChat, limiteDaLoja, lojaDoChatNoPainel, recusa, resposta } from "@/lib/chat/painel-api";
import { chatDaLoja } from "@/lib/stores/chat-flows";
import { contarConversas, listarConversas, opcoesDasConversas } from "@/lib/stores/chat-conversas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const POR_MINUTO = 60;

/**
 * POST /api/chat-do-site/[id]/conversas — a aba Conversas (PR 10). O filtro vai no corpo (nunca na URL nem no
 * log). Nome e número só de conversa qualificada, e mascarado (`linhaDaConversa`). Com `cursor` é "carregar
 * mais": só a lista.
 */
export async function POST(req: Request, { params }: Params): Promise<Response> {
  const loja = await lojaDoChatNoPainel(req, "ler");
  if (loja instanceof Response) return loja;
  const { id } = await params;
  if (!idDoChat(id)) return recusa(TEXTO_DO_ERRO_DO_CHAT.naoEncontrado, 404);
  const limitado = await limiteDaLoja("chat-conversas", loja.tenantId, POR_MINUTO);
  if (limitado) return limitado;
  const filtro = await lerCorpoDasConversas(req);
  if (!filtro) return recusa("Filtro inválido.", 400);
  try {
    if (!(await chatDaLoja(loja.tenantId, id))) return recusa(TEXTO_DO_ERRO_DO_CHAT.naoEncontrado, 404);
    const agora = new Date();
    const desde = desdeDoPeriodo(filtro.periodo, agora);
    const primeira = filtro.cursor === null;
    const consultas = [
      listarConversas(loja.tenantId, id, filtro, agora),
      primeira ? contarConversas(loja.tenantId, id, { desde, anuncio: filtro.anuncio }, agora) : Promise.resolve(null),
      primeira ? opcoesDasConversas(loja.tenantId, id, desde) : Promise.resolve(null),
    ] as const;
    // allSettled antes: a resposta só sai quando as três terminaram, nenhuma consulta fica correndo depois dela.
    await Promise.allSettled(consultas);
    const [lista, contadores, opcoes] = await Promise.all(consultas);
    const corpo: RespostaDasConversas = {
      contadores,
      opcoes,
      linhas: lista.conversas.map((c) => linhaDaConversa(c, agora)),
      cursor: lista.cursor,
      atualizadoEm: agora.toISOString(),
    };
    return resposta(corpo, 200);
  } catch (e) {
    return falhou("api/chat-do-site/conversas", loja.tenantId, e, "Não deu pra carregar as conversas.");
  }
}
```

- [ ] **Step 4: O detalhe**

```ts
// apps/web/src/app/api/chat-do-site/[id]/conversas/[sessao]/route.ts
import { detalheDaConversa, type RespostaDoDetalheDaConversa } from "@/lib/chat/conversas";
import { TEXTO_DO_ERRO_DO_CHAT } from "@/lib/chat/painel";
import { falhou, idDoChat, limiteDaLoja, lojaDoChatNoPainel, recusa, resposta } from "@/lib/chat/painel-api";
import { chatDaLoja, roteiroDaVersao } from "@/lib/stores/chat-flows";
import { conversaDaLoja } from "@/lib/stores/chat-conversas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; sessao: string }> };

const POR_MINUTO = 120;
const CONVERSA_NAO_ENCONTRADA = "Conversa não encontrada.";

/**
 * GET /api/chat-do-site/[id]/conversas/[sessao] — o painel de detalhe (PR 10). Respostas lidas no roteiro DA
 * VERSÃO da sessão. Número inteiro só na qualificada (`detalheDaConversa`).
 */
export async function GET(req: Request, { params }: Params): Promise<Response> {
  const loja = await lojaDoChatNoPainel(req, "ler");
  if (loja instanceof Response) return loja;
  const { id, sessao } = await params;
  if (!idDoChat(id)) return recusa(TEXTO_DO_ERRO_DO_CHAT.naoEncontrado, 404);
  if (!idDoChat(sessao)) return recusa(CONVERSA_NAO_ENCONTRADA, 404);
  const limitado = await limiteDaLoja("chat-conversa", loja.tenantId, POR_MINUTO);
  if (limitado) return limitado;
  try {
    if (!(await chatDaLoja(loja.tenantId, id))) return recusa(TEXTO_DO_ERRO_DO_CHAT.naoEncontrado, 404);
    const conversa = await conversaDaLoja(loja.tenantId, id, sessao);
    if (!conversa) return recusa(CONVERSA_NAO_ENCONTRADA, 404);
    // Sem o roteiro da versão, as respostas saem pelos ids: o detalhe não cai por causa disso.
    const roteiro = await roteiroDaVersao(loja.tenantId, id, conversa.sessao.flow_version).catch((e: unknown) => {
      console.error(`[api/chat-do-site/conversas/sessao] ${loja.tenantId}: roteiro: ${(e as Error).message}`);
      return null;
    });
    return resposta({ conversa: detalheDaConversa(conversa, roteiro, new Date()) } satisfies RespostaDoDetalheDaConversa, 200);
  } catch (e) {
    return falhou("api/chat-do-site/conversas/sessao", loja.tenantId, e, "Não deu pra abrir a conversa.");
  }
}
```

- [ ] **Step 5: A planilha**

```ts
// apps/web/src/app/api/chat-do-site/[id]/conversas/planilha/route.ts
import { lerCorpoDasConversas } from "@/lib/chat/conversas";
import { TEXTO_DO_ERRO_DO_CHAT } from "@/lib/chat/painel";
import { falhou, idDoChat, limiteDaLoja, lojaDoChatNoPainel, recusa } from "@/lib/chat/painel-api";
import { csvDasConversas, nomeDaPlanilha } from "@/lib/chat/planilha";
import type { ChatFlow } from "@/lib/chat/tipos";
import { chatDaLoja, roteiroDaVersao } from "@/lib/stores/chat-flows";
import { conversasDaPlanilha } from "@/lib/stores/chat-conversas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const POR_MINUTO = 6;

/**
 * POST /api/chat-do-site/[id]/conversas/planilha — CSV dos qualificados do filtro (PR 10). Desqualificados e
 * largados não entram: não têm contato. Passou de `PLANILHA_MAX`: os mais novos e `x-planilha-cortada: sim`.
 */
export async function POST(req: Request, { params }: Params): Promise<Response> {
  const loja = await lojaDoChatNoPainel(req, "ler");
  if (loja instanceof Response) return loja;
  const { id } = await params;
  if (!idDoChat(id)) return recusa(TEXTO_DO_ERRO_DO_CHAT.naoEncontrado, 404);
  const limitado = await limiteDaLoja("chat-planilha", loja.tenantId, POR_MINUTO);
  if (limitado) return limitado;
  const filtro = await lerCorpoDasConversas(req);
  if (!filtro) return recusa("Filtro inválido.", 400);
  try {
    if (!(await chatDaLoja(loja.tenantId, id))) return recusa(TEXTO_DO_ERRO_DO_CHAT.naoEncontrado, 404);
    const agora = new Date();
    const { conversas, cortada } = await conversasDaPlanilha(loja.tenantId, id, filtro, agora);
    const versoes = [...new Set(conversas.map((c) => c.sessao.flow_version))];
    const roteiros = new Map<number, ChatFlow | null>(
      await Promise.all(
        versoes.map(async (v) => [v, await roteiroDaVersao(loja.tenantId, id, v).catch(() => null)] as const),
      ),
    );
    const headers: Record<string, string> = {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${nomeDaPlanilha(agora)}"`,
      "cache-control": "no-store",
    };
    if (cortada) headers["x-planilha-cortada"] = "sim";
    return new Response(csvDasConversas(conversas, roteiros), { status: 200, headers });
  } catch (e) {
    return falhou("api/chat-do-site/conversas/planilha", loja.tenantId, e, "Não deu pra gerar a planilha.");
  }
}
```

- [ ] **Step 6: Rodar e ver passar**

Rodar `"src/app/api/chat-do-site/[id]/conversas/rotas.test.ts"`. Expected: 8 testes, PASS. Se o teste "outra loja"
falhar com chamada a `chat_sessions`, a rota está lendo conversa antes de conferir o chat: a ordem é guarda → id →
teto → corpo → `chatDaLoja` → conversas.

- [ ] **Step 7: Commit**

```powershell
git add "apps/web/src/app/api/chat-do-site/[id]/conversas"
git commit -m "feat(chat): conversations list, detail and spreadsheet routes"
```

### Task 5: Números da lista, contrato, gate e PR da Parte 1

**Files:**
- Modify: `apps/web/src/app/api/chat-do-site/route.ts` (só o `GET`)
- Modify: `apps/web/src/app/api/chat-do-site/route.test.ts` (dois testes no fim)
- Modify: `apps/web/system/API_CONTRACTS.md`, `apps/web/system/NEXT.md`

**Interfaces:**
- Consome: `listarChats` (PR 7, devolve `numeros: null`), `numerosDosChats` (Task 3), `desdeDoPeriodo` (Task 1).
- Produz: `GET /api/chat-do-site` com `numeros: NumerosDoChat` nos chats que já foram publicados; rascunho nunca publicado e falha na leitura dos números continuam `null` (a tela mostra "—", como antes deste PR).

- [ ] **Step 1: Os testes novos da lista**

No fim de `apps/web/src/app/api/chat-do-site/route.test.ts` (o arquivo do PR 7 já tem `chamadas`, `tabelas`,
`mundo`, `mundoDaLoja`, `LINHA`, `CHAT`, `listar` e os imports de `Chamada`/`Resposta`), acrescentar:

```ts
test("GET: chat publicado ganha os números de 7 dias, com a loja e o chat em cada consulta", async () => {
  tabelas = {
    ...mundoDaLoja(),
    "GET /rest/v1/chat_flows": [{ ...LINHA, status: "published", published_version: 2 }],
    "HEAD /rest/v1/chat_sessions": (c: Chamada) => ({ status: 200, contentRange: c.url.searchParams.has("status") ? "*/61" : "*/1212" }),
    "GET /rest/v1/chat_sessions": [{ created_at: "2026-12-07T14:56:00.000Z" }],
  };
  const r = await listar();
  assert.equal(r.status, 200);
  const { chats } = (await r.json()) as { chats: { numeros: unknown }[] };
  assert.deepEqual(chats[0].numeros, { conversas: 1212, qualificados: 61, ultimaConversa: "2026-12-07T14:56:00.000Z" });
  const sessoes = mundo.doBanco().filter((c) => c.url.pathname === "/rest/v1/chat_sessions");
  assert.equal(sessoes.length, 3);
  for (const c of sessoes) {
    assert.equal(c.url.searchParams.get("tenant_id"), "eq.loja-b");
    assert.equal(c.url.searchParams.get("flow_id"), `eq.${CHAT}`);
  }
});

test("GET: sem os números a lista sai igual, com numeros null", async () => {
  // Sem as chaves de chat_sessions o PostgREST falso responde 500.
  tabelas = { ...mundoDaLoja(), "GET /rest/v1/chat_flows": [{ ...LINHA, status: "published", published_version: 2 }] };
  const r = await listar();
  assert.equal(r.status, 200);
  const { chats } = (await r.json()) as { chats: { numeros: unknown }[] };
  assert.equal(chats[0].numeros, null);
});
```

O teste do PR 7 "GET: os chats da loja…" continua igual: a `LINHA` dele é rascunho nunca publicado, então não há
consulta de números e `numeros` segue `null`.

- [ ] **Step 2: Rodar e ver falhar**

Rodar `src/app/api/chat-do-site/route.test.ts`. Expected: FAIL no primeiro teste novo, `numeros` `null` em vez dos
números (o segundo já passa).

- [ ] **Step 3: O `GET` com números**

Em `apps/web/src/app/api/chat-do-site/route.ts`, acrescentar os imports

```ts
import { desdeDoPeriodo } from "@/lib/chat/conversas";
import { numerosDosChats } from "@/lib/stores/chat-conversas";
```

(nos lugares em ordem alfabética do bloco de imports do arquivo) e trocar a função `GET` inteira por:

```ts
/** GET /api/chat-do-site — "Seus chats" (PR 7), com os números dos últimos 7 dias dos chats já publicados (PR 10). */
export async function GET(req: Request): Promise<Response> {
  const loja = await lojaDoChatNoPainel(req, "ler");
  if (loja instanceof Response) return loja;
  try {
    const chats = await listarChats(loja.tenantId);
    const publicados = chats.filter((c) => c.versaoPublicada !== null).map((c) => c.id);
    // Os números nunca derrubam a lista: sem eles a tela mostra "—", como antes do PR 10.
    const numeros =
      publicados.length === 0
        ? null
        : await numerosDosChats(loja.tenantId, publicados, desdeDoPeriodo("7d", new Date())).catch((e: unknown) => {
            console.error(`[api/chat-do-site GET] ${loja.tenantId}: números: ${(e as Error).message}`);
            return null;
          });
    const corpo: RespostaDaListaDeChats = { chats: chats.map((c) => ({ ...c, numeros: numeros?.get(c.id) ?? null })) };
    return resposta(corpo, 200);
  } catch (e) {
    return falhou("api/chat-do-site GET", loja.tenantId, e, "Não deu pra carregar os chats.");
  }
}
```

- [ ] **Step 4: Rodar e ver passar**

Rodar `src/app/api/chat-do-site/route.test.ts`. Expected: todos os testes do PR 7 e os dois novos, PASS.

- [ ] **Step 5: Contrato**

No fim de `apps/web/system/API_CONTRACTS.md`:

````markdown
## Chat do site — conversas (PR 10) — <dia do merge>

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
````

- [ ] **Step 6: Handoff**

No topo da lista de handoffs de `apps/web/system/NEXT.md`:

```markdown
## HANDOFF → Frontend+UI: Chat do site, aba Conversas (PR 10, Parte 2) — <dia do merge>

- No ar (Parte 1): `POST /api/chat-do-site/[id]/conversas`, `GET …/conversas/[sessao]`, `POST …/conversas/planilha`
  e os números de 7 dias no `GET /api/chat-do-site` (contrato em `API_CONTRACTS.md`, "Chat do site — conversas").
- Falta: trocar `components/painel/chat/aba-conversas.tsx` (Parte 2 do plano
  `docs/superpowers/plans/2026-12-06-chat-do-site-pr10-conversas-e-prova.md`) e a prova em produção.
```

- [ ] **Step 7: Gate**

Na raiz do worktree:

```powershell
npm --workspace apps/web test
npm --workspace apps/web exec tsc -- --noEmit --project tsconfig.json
npm --workspace apps/web exec tsc -- --noEmit --project tsconfig.e2e.json
npm --workspace apps/web run lint
npm --workspace apps/web run chat:check
powershell -ExecutionPolicy Bypass -File infra/scripts/verify-local.ps1
```

Expected: tudo verde. `chat:check` não muda (este PR não toca o widget), mas faz parte do gate da série.

- [ ] **Step 8: Commit, push e PR**

```powershell
git add apps/web/src/app/api/chat-do-site/route.ts apps/web/src/app/api/chat-do-site/route.test.ts apps/web/system/API_CONTRACTS.md apps/web/system/NEXT.md
git commit -m "feat(chat): seven-day numbers on the chat list"
git push -u origin feat/chat-pr10-conversas-p1
gh pr create --base main --head feat/chat-pr10-conversas-p1 --title "feat(chat): conversations API and list numbers (PR 10, part 1)" --body-file <arquivo com o corpo abaixo>
```

Corpo do PR:

```markdown
Chat do site, PR 10, Parte 1 (plano `docs/superpowers/plans/2026-12-06-chat-do-site-pr10-conversas-e-prova.md`).

- `lib/chat/conversas.ts` e `lib/chat/planilha.ts`: regras puras da aba Conversas e o CSV (proteção contra fórmula).
- `lib/stores/chat-conversas.ts`: lista por cursor, contadores, detalhe, planilha e números da lista; tudo com
  `tenant_id`; pedido do Bling creditado em lote pela regra da tela de integração (chave de telefone, 90 dias).
- `POST /api/chat-do-site/[id]/conversas`, `GET …/[sessao]`, `POST …/planilha`; `GET /api/chat-do-site` com os
  números de 7 dias.

Review Focus 3 e 5 do índice: desqualificada e largada sem nome nem número (teste de rota com as duas), chat de
outra loja 404 nas três rotas sem ler conversa.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
```

Fechamento (CLAUDE.md, "Regra de PR"): revisar, CI verde, mergear, apagar a branch na mesma sessão. Sem migração:
nada de baseline. Card: `blocker` do `chat-do-site` passa a "falta a aba Conversas (PR 10, Parte 2) e a prova".

```sql
update public.board_features set blocker = 'Falta a aba Conversas (PR 10, Parte 2) e a prova em produção'
 where key = 'chat-do-site';
```


## Parte 2 — aba Conversas e prova

### Task 6: A aba Conversas

**Files:**
- Modify (troca o conteúdo): `apps/web/src/components/painel/chat/aba-conversas.tsx`
- Test: `apps/web/src/components/painel/chat/aba-conversas.test.ts`

**Interfaces:**
- Consome: `PropsDaAba`, `AbaEmBreve` (PR 7, `./abas`); `EditorDoChat.salvo` (`id`, `versaoPublicada`); Task 1 (tipos, `FILTRO_PADRAO`, `AVISO_SEM_CONTATO`, `PERIODOS_DAS_CONVERSAS`, `ROTULO_DO_PERIODO`, `rotuloDoAnuncio`, `quandoDaConversa`, `horaDoEvento`); as rotas da Task 4; `ErroDeCarga`, `useToast`, `authenticatedFetch`, `cn`.
- Produz: `AbaConversas` (mesmo nome e mesma forma do PR 7), `TelaDasConversas`, `PropsDaTelaDasConversas`, `PainelDaConversa`, `CargaDasConversas`.

Estrutura e textos do quadro `Conversas` do mockup: "Baixar planilha" no topo; três contadores (Qualificados,
Desqualificados, Largaram no meio) que também são o filtro de situação (`aria-pressed`), com o período embaixo;
filtros Período, Etiqueta, Anúncio, Pedido no Bling ("Com e sem pedido"); tabela Quando, Lead, Etiqueta, Anúncio de
origem, Pedido no Bling ("ainda não" quando não houve); o aviso `AVISO_SEM_CONTATO` fora de "Qualificados"; o painel
de detalhe ao lado (Respostas, De onde veio, Linha do tempo, pedido, "Chamar no WhatsApp" e "Ver contato"). Na linha
desqualificada ou largada a coluna Lead diz "Sem nome nem número · ver respostas" e a coluna Etiqueta mostra o motivo
(ou "Largou no meio"). "Ver contato" mostra o número inteiro no próprio painel (ver Desvio 4). O mockup tem a aba
"Resultados": é da fase 3 (PR 17) e não entra. Chat nunca publicado mostra só o aviso (nada a ler). `React` é
importado como nos componentes vizinhos (`rastreio-config.tsx`): o `tsx` dos testes usa o JSX clássico.

- [ ] **Step 1: Escrever o teste**

```ts
// apps/web/src/components/painel/chat/aba-conversas.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { AVISO_SEM_CONTATO, FILTRO_PADRAO, type DetalheDaConversa, type LinhaDaConversa } from "@/lib/chat/conversas";

import { PainelDaConversa, TelaDasConversas, type PropsDaTelaDasConversas } from "./aba-conversas";

/** Dados inventados (repo público). O Intl põe espaço sem quebra no "R$": vira espaço comum para o teste ler. */
const html = (el: ReactElement) => renderToStaticMarkup(el).replace(/ /g, " ");
const noop = () => {};
const AGORA = new Date("2026-12-07T18:00:00.000Z");

const QUALIFICADA: LinhaDaConversa = {
  id: "s1",
  quando: "2026-12-07T17:02:00.000Z",
  situacao: "qualificado",
  lead: { nome: "Ana E.", telefone: "(11) 9••••-0000" },
  etiqueta: "quente",
  motivo: null,
  anuncio: { titulo: "Atacado verão › Lojistas SP", detalhe: "Vídeo kit" },
  pedido: { valor: "R$ 2.310", quando: "pedido no dia seguinte" },
};
const DESQUALIFICADA: LinhaDaConversa = {
  id: "s2",
  quando: "2026-12-07T16:00:00.000Z",
  situacao: "desqualificado",
  lead: null,
  etiqueta: null,
  motivo: "Só pra família",
  anuncio: { titulo: "Sem anúncio (entrou direto no site)", detalhe: null },
  pedido: null,
};

function props(o: Partial<PropsDaTelaDasConversas> = {}): PropsDaTelaDasConversas {
  return {
    carga: "ok",
    filtro: FILTRO_PADRAO,
    contadores: { qualificados: 61, desqualificados: 118, largaram: 33 },
    opcoes: { etiquetas: ["quente"], anuncios: [{ campanha: "Atacado verão", conjunto: "Lojistas SP", anuncio: "Vídeo kit" }] },
    linhas: [QUALIFICADA],
    temMais: false,
    carregandoMais: false,
    baixando: false,
    aberta: null,
    agora: AGORA,
    aoFiltrar: noop,
    aoAbrir: noop,
    aoCarregarMais: noop,
    aoBaixar: noop,
    aoTentarDeNovo: noop,
    detalhe: null,
    ...o,
  };
}

test("TelaDasConversas: contadores, filtros, tabela e planilha", () => {
  const h = html(createElement(TelaDasConversas, props()));
  for (const texto of [
    "Qualificados", "61", "Desqualificados", "118", "Largaram no meio", "33", "Últimos 7 dias",
    "Período", "Etiqueta", "Anúncio", "Pedido no Bling", "Com e sem pedido", "Baixar planilha",
    "Quando", "Lead", "Anúncio de origem", "hoje 14:02", "Ana E.", "(11) 9••••-0000", "quente",
    "Atacado verão › Lojistas SP", "Vídeo kit", "R$ 2.310", "pedido no dia seguinte",
    "Atacado verão › Lojistas SP · Vídeo kit",
  ]) {
    assert.ok(h.includes(texto), texto);
  }
  assert.match(h, /aria-pressed="true"[^>]*>.*?Qualificados/);
  assert.ok(!h.includes(AVISO_SEM_CONTATO));
});

test("TelaDasConversas: desqualificados com o aviso, sem contato e com o motivo", () => {
  const h = html(
    createElement(TelaDasConversas, props({ filtro: { ...FILTRO_PADRAO, situacao: "desqualificado" }, linhas: [DESQUALIFICADA] })),
  );
  assert.ok(h.includes(AVISO_SEM_CONTATO));
  assert.ok(h.includes("Sem nome nem número · ver respostas"));
  assert.ok(h.includes("Só pra família"));
  assert.ok(h.includes("Sem anúncio (entrou direto no site)"));
  // Etiqueta e pedido não se aplicam: os dois selects desligados.
  assert.equal((h.match(/<select[^>]*disabled=""/g) ?? []).length, 2);
});

test("TelaDasConversas: vazio, erro e carregar mais", () => {
  assert.ok(html(createElement(TelaDasConversas, props({ linhas: [] }))).includes("Nenhuma conversa neste período."));
  assert.ok(html(createElement(TelaDasConversas, props({ carga: "erro" }))).includes("Não deu pra carregar as conversas."));
  assert.ok(html(createElement(TelaDasConversas, props({ temMais: true }))).includes("Carregar mais"));
});

const DETALHE: DetalheDaConversa = {
  id: "s1",
  situacao: "qualificado",
  comecouEm: "2026-12-07T17:00:00.000Z",
  lead: { nome: "Ana Exemplo", whatsapp: "+5511900000000", mascarado: "(11) 9••••-0000", chamar: "https://wa.me/5511900000000" },
  etiqueta: "quente",
  motivo: null,
  email: "pulou",
  respostas: [{ rotulo: "Pra quê", valor: "Tenho loja física" }],
  origem: { campanha: "Atacado verão", conjunto: "Lojistas SP", anuncio: "Vídeo kit", pagina: "/atendimento", cliqueDoMeta: true },
  linhaDoTempo: [
    { em: "2026-12-07T17:00:00.000Z", texto: "Começou a conversa" },
    { em: "2026-12-07T17:02:00.000Z", texto: "Terminou qualificada" },
  ],
  pedido: null,
};

test("PainelDaConversa: qualificada com respostas, origem, linha do tempo e os dois botões", () => {
  const h = html(createElement(PainelDaConversa, { conversa: DETALHE, aoFechar: noop }));
  for (const texto of [
    "Ana Exemplo", "Qualificada · quente", "Respostas", "Pra quê", "Tenho loja física", "E-mail", "pulou",
    "De onde veio", "Campanha", "Conjunto", "Página de entrada", "/atendimento", "Clique do Meta guardado", "sim",
    "Linha do tempo", "14:00", "Começou a conversa", "14:02", "Terminou qualificada",
    "Pedido no Bling: ainda não. Quando a pessoa comprar com este número, o pedido aparece aqui e em Anúncios.",
    'href="https://wa.me/5511900000000"', "Chamar no WhatsApp", "Ver contato",
  ]) {
    assert.ok(h.includes(texto), texto);
  }
  // O número inteiro só aparece depois do "Ver contato".
  assert.ok(!h.includes("+5511900000000"));
});

test("PainelDaConversa: desqualificada sem contato e sem botões", () => {
  const h = html(
    createElement(PainelDaConversa, {
      conversa: { ...DETALHE, situacao: "desqualificado", lead: null, etiqueta: null, motivo: "Só pra família", email: null },
      aoFechar: noop,
    }),
  );
  assert.ok(h.includes("Desqualificada · Só pra família"));
  for (const proibido of ["Ana", "0000", "Chamar no WhatsApp", "Ver contato", "Pedido no Bling"]) assert.ok(!h.includes(proibido), proibido);
});
```

- [ ] **Step 2: Rodar e ver falhar**

Rodar `src/components/painel/chat/aba-conversas.test.ts`. Expected: FAIL, `TelaDasConversas` não existe no
`./aba-conversas` do PR 7 (`does not provide an export named 'PainelDaConversa'`).

- [ ] **Step 3: A aba**

Trocar o arquivo inteiro:

```tsx
// apps/web/src/components/painel/chat/aba-conversas.tsx
"use client";

import React, { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { ErroDeCarga } from "@/components/painel/erro-de-carga";
import { useToast } from "@/components/toast";
import {
  AVISO_SEM_CONTATO,
  FILTRO_PADRAO,
  horaDoEvento,
  PERIODOS_DAS_CONVERSAS,
  quandoDaConversa,
  ROTULO_DO_PERIODO,
  rotuloDoAnuncio,
  type AnuncioDaVisita,
  type ContadoresDasConversas,
  type CursorDasConversas,
  type DetalheDaConversa,
  type FiltroDasConversas,
  type FiltroDePedido,
  type LinhaDaConversa,
  type OpcoesDasConversas,
  type PeriodoDasConversas,
  type RespostaDasConversas,
  type RespostaDoDetalheDaConversa,
  type SituacaoDaConversa,
  type SituacaoDoFiltro,
} from "@/lib/chat/conversas";
import { authenticatedFetch } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

import { AbaEmBreve, type PropsDaAba } from "./abas";

const FOCO = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500";
const SECUNDARIO = `inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-line-200 bg-paper-0 px-4 text-15 font-semibold text-volt-950 transition-colors hover:border-slate-600 disabled:cursor-not-allowed disabled:opacity-45 ${FOCO}`;
const PRIMARIO = `inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-cobalt-500 px-4 text-15 font-semibold text-paper-0 transition-colors hover:bg-cobalt-700 disabled:cursor-not-allowed disabled:opacity-45 ${FOCO}`;
const SELECT = `min-h-11 rounded-lg border border-line-200 bg-paper-0 px-3 text-15 text-volt-950 disabled:opacity-45 ${FOCO}`;
const TH = "px-3 py-2 text-left text-13 font-semibold text-slate-600";
const TD = "px-3 py-3 align-top text-15 text-volt-950";

const ROTULO_DO_CONTADOR: Record<SituacaoDoFiltro, string> = {
  qualificado: "Qualificados",
  desqualificado: "Desqualificados",
  largou: "Largaram no meio",
};
const CHAVE_DO_CONTADOR: Record<SituacaoDoFiltro, keyof ContadoresDasConversas> = {
  qualificado: "qualificados",
  desqualificado: "desqualificados",
  largou: "largaram",
};
const ROTULO_DA_SITUACAO_DA_CONVERSA: Record<SituacaoDaConversa, string> = {
  qualificado: "Qualificada",
  desqualificado: "Desqualificada",
  largou: "Largou no meio",
  andamento: "Em andamento",
};
const ROTULO_DO_PEDIDO: Record<FiltroDePedido, string> = { todos: "Com e sem pedido", com: "Com pedido", sem: "Sem pedido" };
const SEM_PEDIDO_AINDA = "Pedido no Bling: ainda não. Quando a pessoa comprar com este número, o pedido aparece aqui e em Anúncios.";
const FALHA_DA_PLANILHA = "Não deu pra gerar a planilha. Tente de novo.";

export type CargaDasConversas = "carregando" | "ok" | "erro";

export type PropsDaTelaDasConversas = {
  carga: CargaDasConversas;
  filtro: FiltroDasConversas;
  contadores: ContadoresDasConversas | null;
  opcoes: OpcoesDasConversas | null;
  linhas: LinhaDaConversa[];
  temMais: boolean;
  carregandoMais: boolean;
  baixando: boolean;
  aberta: string | null;
  agora: Date;
  aoFiltrar: (mudanca: Partial<FiltroDasConversas>) => void;
  aoAbrir: (id: string) => void;
  aoCarregarMais: () => void;
  aoBaixar: () => void;
  aoTentarDeNovo: () => void;
  /** O painel de detalhe da linha aberta (ou nada). */
  detalhe: ReactNode;
};

const valorDoAnuncio = (a: AnuncioDaVisita | null) => (a ? JSON.stringify([a.campanha, a.conjunto, a.anuncio]) : "");

function anuncioDoValor(v: string): AnuncioDaVisita | null {
  if (!v) return null;
  const [campanha, conjunto, anuncio] = JSON.parse(v) as [string | null, string | null, string | null];
  return { campanha, conjunto, anuncio };
}

function textoDoAnuncio(a: AnuncioDaVisita): string {
  const r = rotuloDoAnuncio(a);
  return r.detalhe ? `${r.titulo} · ${r.detalhe}` : r.titulo;
}

/** A aba inteira, sem rede nem relógio (testável com `renderToStaticMarkup`). */
export function TelaDasConversas(p: PropsDaTelaDasConversas) {
  const qualificados = p.filtro.situacao === "qualificado";
  return (
    <section aria-labelledby="conversas-titulo" className="mt-4 flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="conversas-titulo" className="font-brand text-20 font-bold text-volt-950">
          Conversas
        </h2>
        <button type="button" className={SECUNDARIO} onClick={p.aoBaixar} disabled={p.baixando}>
          {p.baixando ? "Gerando a planilha…" : "Baixar planilha"}
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" role="group" aria-label="Situação das conversas">
        {(["qualificado", "desqualificado", "largou"] as const).map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={p.filtro.situacao === s}
            onClick={() => p.aoFiltrar({ situacao: s })}
            className={cn(
              "pn-card rounded-xl p-4 text-left transition-colors",
              p.filtro.situacao === s ? "border-2 border-cobalt-500" : "border border-line-200",
              FOCO,
            )}
          >
            <span className="block text-13 font-semibold text-slate-600">{ROTULO_DO_CONTADOR[s]}</span>
            <span className="font-brand block text-28 font-bold tabular-nums text-volt-950">
              {p.contadores ? p.contadores[CHAVE_DO_CONTADOR[s]].toLocaleString("pt-BR") : "—"}
            </span>
          </button>
        ))}
      </div>
      <p className="text-13 text-slate-600">{ROTULO_DO_PERIODO[p.filtro.periodo]}</p>

      <div className="flex flex-wrap gap-3">
        <label className="flex flex-col gap-1 text-13 font-semibold text-slate-600">
          Período
          <select
            className={SELECT}
            value={p.filtro.periodo}
            onChange={(e) => p.aoFiltrar({ periodo: e.target.value as PeriodoDasConversas })}
          >
            {PERIODOS_DAS_CONVERSAS.map((v) => (
              <option key={v} value={v}>
                {ROTULO_DO_PERIODO[v]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-13 font-semibold text-slate-600">
          Etiqueta
          <select
            className={SELECT}
            value={p.filtro.etiqueta ?? ""}
            disabled={!qualificados}
            onChange={(e) => p.aoFiltrar({ etiqueta: e.target.value || null })}
          >
            <option value="">Todas</option>
            {(p.opcoes?.etiquetas ?? []).map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-13 font-semibold text-slate-600">
          Anúncio
          <select
            className={cn(SELECT, "max-w-[22rem]")}
            value={valorDoAnuncio(p.filtro.anuncio)}
            onChange={(e) => p.aoFiltrar({ anuncio: anuncioDoValor(e.target.value) })}
          >
            <option value="">Todos</option>
            {(p.opcoes?.anuncios ?? []).map((a) => (
              <option key={valorDoAnuncio(a)} value={valorDoAnuncio(a)}>
                {textoDoAnuncio(a)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-13 font-semibold text-slate-600">
          Pedido no Bling
          <select
            className={SELECT}
            value={p.filtro.pedido}
            disabled={!qualificados}
            onChange={(e) => p.aoFiltrar({ pedido: e.target.value as FiltroDePedido })}
          >
            {(["todos", "com", "sem"] as const).map((v) => (
              <option key={v} value={v}>
                {ROTULO_DO_PEDIDO[v]}
              </option>
            ))}
          </select>
        </label>
      </div>

      {!qualificados && <p className="rounded-lg bg-canvas-100 px-4 py-3 text-13 text-slate-600">{AVISO_SEM_CONTATO}</p>}

      {p.carga === "erro" ? (
        <ErroDeCarga titulo="Não deu pra carregar as conversas." aoTentarDeNovo={p.aoTentarDeNovo} />
      ) : p.carga === "carregando" ? (
        <p className="text-15 text-slate-600" role="status">
          Carregando as conversas…
        </p>
      ) : p.linhas.length === 0 ? (
        <p className="pn-card rounded-xl p-6 text-15 text-slate-600">Nenhuma conversa neste período.</p>
      ) : (
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
          <div className="min-w-0 flex-1 overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse">
              <thead>
                <tr className="border-b border-line-200">
                  <th scope="col" className={TH}>Quando</th>
                  <th scope="col" className={TH}>Lead</th>
                  <th scope="col" className={TH}>Etiqueta</th>
                  <th scope="col" className={TH}>Anúncio de origem</th>
                  <th scope="col" className={TH}>Pedido no Bling</th>
                </tr>
              </thead>
              <tbody>
                {p.linhas.map((l) => (
                  <LinhaDaTabela key={l.id} linha={l} agora={p.agora} aberta={p.aberta === l.id} aoAbrir={p.aoAbrir} />
                ))}
              </tbody>
            </table>
            {p.temMais && (
              <button type="button" className={cn(SECUNDARIO, "mt-3")} onClick={p.aoCarregarMais} disabled={p.carregandoMais}>
                {p.carregandoMais ? "Carregando…" : "Carregar mais"}
              </button>
            )}
          </div>
          {p.detalhe}
        </div>
      )}
    </section>
  );
}

function LinhaDaTabela({
  linha,
  agora,
  aberta,
  aoAbrir,
}: {
  linha: LinhaDaConversa;
  agora: Date;
  aberta: boolean;
  aoAbrir: (id: string) => void;
}) {
  const qualificada = linha.situacao === "qualificado";
  return (
    <tr className={cn("border-b border-line-200 last:border-b-0", aberta && "bg-canvas-100")}>
      <td className={cn(TD, "whitespace-nowrap text-13")}>{quandoDaConversa(linha.quando, agora)}</td>
      <td className={TD}>
        <button
          type="button"
          onClick={() => aoAbrir(linha.id)}
          aria-expanded={aberta}
          className={cn("text-left underline-offset-2 hover:underline", FOCO)}
        >
          {linha.lead ? (
            <>
              <span className="block font-semibold">{linha.lead.nome}</span>
              <span className="font-data block text-13 text-slate-600">{linha.lead.telefone}</span>
            </>
          ) : (
            <span className="block text-slate-600">Sem nome nem número · ver respostas</span>
          )}
        </button>
      </td>
      <td className={cn(TD, "text-13")}>
        {qualificada ? (linha.etiqueta ?? "—") : linha.situacao === "desqualificado" ? (linha.motivo ?? "Desqualificada") : ROTULO_DA_SITUACAO_DA_CONVERSA[linha.situacao]}
      </td>
      <td className={TD}>
        <span className="block text-13">{linha.anuncio.titulo}</span>
        {linha.anuncio.detalhe && <span className="block text-13 text-slate-600">{linha.anuncio.detalhe}</span>}
      </td>
      <td className={cn(TD, "text-13")}>
        {!qualificada ? (
          "—"
        ) : linha.pedido ? (
          <>
            <span className="block font-semibold">{linha.pedido.valor}</span>
            <span className="block text-slate-600">{linha.pedido.quando}</span>
          </>
        ) : (
          <span className="text-slate-600">ainda não</span>
        )}
      </td>
    </tr>
  );
}

function Par({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="flex justify-between gap-3 py-1">
      <dt className="text-13 text-slate-600">{rotulo}</dt>
      <dd className="text-right text-13 font-semibold text-volt-950">{valor}</dd>
    </div>
  );
}

/** O detalhe de uma conversa. Contato e botões só na qualificada. */
export function PainelDaConversa({ conversa, aoFechar }: { conversa: DetalheDaConversa; aoFechar: () => void }) {
  const [verContato, setVerContato] = useState(false);
  const lead = conversa.lead;
  const titulo = lead ? (lead.nome ?? "Sem nome") : ROTULO_DA_SITUACAO_DA_CONVERSA[conversa.situacao];
  const o = conversa.origem;
  return (
    <aside aria-labelledby="conversa-titulo" className="pn-card w-full rounded-xl p-5 lg:w-[22rem]">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 id="conversa-titulo" className="font-brand text-17 font-bold text-volt-950">
            {titulo}
          </h3>
          <p className="text-13 text-slate-600">
            {[ROTULO_DA_SITUACAO_DA_CONVERSA[conversa.situacao], conversa.etiqueta, conversa.motivo].filter(Boolean).join(" · ")}
          </p>
        </div>
        <button type="button" onClick={aoFechar} className={cn("min-h-11 px-2 text-13 text-slate-600", FOCO)}>
          Fechar
        </button>
      </div>

      <h4 className="mt-4 text-13 font-semibold text-volt-950">Respostas</h4>
      <dl>
        {conversa.respostas.map((r, i) => (
          <Par key={`${r.rotulo}-${i}`} rotulo={r.rotulo} valor={r.valor} />
        ))}
        {conversa.email && <Par rotulo="E-mail" valor={conversa.email === "deu" ? "deu o e-mail" : "pulou"} />}
      </dl>

      <h4 className="mt-4 text-13 font-semibold text-volt-950">De onde veio</h4>
      <dl>
        <Par rotulo="Campanha" valor={o.campanha ?? "—"} />
        <Par rotulo="Conjunto" valor={o.conjunto ?? "—"} />
        <Par rotulo="Anúncio" valor={o.anuncio ?? "—"} />
        <Par rotulo="Página de entrada" valor={o.pagina ?? "—"} />
        <Par rotulo="Clique do Meta guardado" valor={o.cliqueDoMeta ? "sim" : "não"} />
      </dl>

      <h4 className="mt-4 text-13 font-semibold text-volt-950">Linha do tempo</h4>
      <ol className="mt-1 flex flex-col gap-1">
        {conversa.linhaDoTempo.map((e, i) => (
          <li key={`${e.em}-${i}`} className="flex gap-3 text-13">
            <span className="font-data w-20 shrink-0 text-slate-600">{horaDoEvento(e.em, conversa.comecouEm)}</span>
            <span className="text-volt-950">{e.texto}</span>
          </li>
        ))}
      </ol>

      {lead && (
        <>
          <p className="mt-4 text-13 text-volt-950">
            {conversa.pedido ? `Pedido no Bling: ${conversa.pedido.valor}, ${conversa.pedido.quando}.` : SEM_PEDIDO_AINDA}
          </p>
          {verContato && <p className="font-data mt-3 text-15 font-semibold text-volt-950">{lead.whatsapp ?? lead.mascarado}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            {lead.chamar && (
              <a href={lead.chamar} target="_blank" rel="noopener noreferrer" className={PRIMARIO}>
                Chamar no WhatsApp
              </a>
            )}
            <button type="button" className={SECUNDARIO} aria-pressed={verContato} onClick={() => setVerContato((v) => !v)}>
              {verContato ? "Esconder contato" : "Ver contato"}
            </button>
          </div>
        </>
      )}
    </aside>
  );
}

async function lerJson<T>(r: Response): Promise<T | null> {
  if (!r.ok) return null;
  return (await r.json().catch(() => null)) as T | null;
}

/** O estado e a rede da aba (um chat já publicado). */
function Conversas({ id }: { id: string }) {
  const toast = useToast();
  const base = `/api/chat-do-site/${encodeURIComponent(id)}/conversas`;
  const [filtro, setFiltro] = useState<FiltroDasConversas>(FILTRO_PADRAO);
  const [carga, setCarga] = useState<CargaDasConversas>("carregando");
  const [contadores, setContadores] = useState<ContadoresDasConversas | null>(null);
  const [opcoes, setOpcoes] = useState<OpcoesDasConversas | null>(null);
  const [linhas, setLinhas] = useState<LinhaDaConversa[]>([]);
  const [cursor, setCursor] = useState<CursorDasConversas | null>(null);
  const [carregandoMais, setCarregandoMais] = useState(false);
  const [baixando, setBaixando] = useState(false);
  const [aberta, setAberta] = useState<string | null>(null);
  const [detalhe, setDetalhe] = useState<DetalheDaConversa | null>(null);
  const [tentativa, setTentativa] = useState(0);
  const ultima = useRef(0);
  /** A conversa pedida por último: resposta de um clique anterior não abre por cima. */
  const pedidaPorUltimo = useRef<string | null>(null);
  const agora = new Date();

  const pedir = useCallback(
    async (f: FiltroDasConversas) =>
      lerJson<RespostaDasConversas>(
        await authenticatedFetch(base, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(f) }),
      ),
    [base],
  );

  useEffect(() => {
    const esta = ++ultima.current;
    setCarga("carregando");
    setAberta(null);
    setDetalhe(null);
    pedir(filtro)
      .then((r) => {
        if (esta !== ultima.current) return;
        if (!r) return setCarga("erro");
        setContadores(r.contadores);
        setOpcoes(r.opcoes);
        setLinhas(r.linhas);
        setCursor(r.cursor);
        setCarga("ok");
      })
      .catch(() => {
        if (esta === ultima.current) setCarga("erro");
      });
  }, [filtro, pedir, tentativa]);

  const filtrar = (m: Partial<FiltroDasConversas>) =>
    setFiltro((f) => {
      const novo = { ...f, ...m, cursor: null };
      // Etiqueta e pedido só existem para quem passou.
      return novo.situacao === "qualificado" ? novo : { ...novo, etiqueta: null, pedido: "todos" };
    });

  const carregarMais = async () => {
    if (!cursor) return;
    const esta = ultima.current;
    setCarregandoMais(true);
    try {
      const r = await pedir({ ...filtro, cursor });
      if (esta !== ultima.current) return;
      if (!r) return toast("Não deu pra carregar mais conversas.", "error");
      setLinhas((ls) => [...ls, ...r.linhas.filter((l) => !ls.some((x) => x.id === l.id))]);
      setCursor(r.cursor);
    } catch {
      toast("Não deu pra carregar mais conversas.", "error");
    } finally {
      setCarregandoMais(false);
    }
  };

  const abrir = async (sessao: string) => {
    if (aberta === sessao) {
      pedidaPorUltimo.current = null;
      setAberta(null);
      setDetalhe(null);
      return;
    }
    pedidaPorUltimo.current = sessao;
    setAberta(sessao);
    setDetalhe(null);
    try {
      const r = await lerJson<RespostaDoDetalheDaConversa>(await authenticatedFetch(`${base}/${encodeURIComponent(sessao)}`));
      if (pedidaPorUltimo.current !== sessao) return;
      if (!r) return toast("Não deu pra abrir a conversa.", "error");
      setDetalhe(r.conversa);
    } catch {
      toast("Não deu pra abrir a conversa.", "error");
    }
  };

  const baixar = async () => {
    setBaixando(true);
    try {
      const r = await authenticatedFetch(`${base}/planilha`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...filtro, cursor: null }),
      });
      if (!r.ok) return toast(FALHA_DA_PLANILHA, "error");
      const nome = /filename="([^"]+)"/.exec(r.headers.get("content-disposition") ?? "")?.[1] ?? "conversas-do-chat.csv";
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = nome;
      a.click();
      URL.revokeObjectURL(url);
      if (r.headers.get("x-planilha-cortada") === "sim") toast("A planilha saiu com as 2.000 conversas mais novas do filtro.");
    } catch {
      toast(FALHA_DA_PLANILHA, "error");
    } finally {
      setBaixando(false);
    }
  };

  return (
    <TelaDasConversas
      carga={carga}
      filtro={filtro}
      contadores={contadores}
      opcoes={opcoes}
      linhas={linhas}
      temMais={cursor !== null}
      carregandoMais={carregandoMais}
      baixando={baixando}
      aberta={aberta}
      agora={agora}
      aoFiltrar={filtrar}
      aoAbrir={abrir}
      aoCarregarMais={carregarMais}
      aoBaixar={baixar}
      aoTentarDeNovo={() => setTentativa((t) => t + 1)}
      detalhe={
        aberta && detalhe?.id === aberta ? (
          <PainelDaConversa
            key={detalhe.id}
            conversa={detalhe}
            aoFechar={() => {
              pedidaPorUltimo.current = null;
              setAberta(null);
              setDetalhe(null);
            }}
          />
        ) : null
      }
    />
  );
}

/** Aba Conversas (PR 10). Chat nunca publicado ainda não tem conversa. */
export function AbaConversas({ editor }: PropsDaAba) {
  const chat = editor.salvo;
  if (!chat) return <AbaEmBreve titulo="Conversas" texto="Carregando o chat…" />;
  if (chat.versaoPublicada === null) {
    return (
      <AbaEmBreve
        titulo="Conversas"
        texto="Publique o chat para começar a receber conversas. Elas aparecem aqui com as respostas e o anúncio de origem."
      />
    );
  }
  return <Conversas id={chat.id} />;
}
```

- [ ] **Step 4: Rodar e ver passar**

Rodar `src/components/painel/chat/aba-conversas.test.ts`. Expected: 5 testes, PASS. Rodar também o teste da casca do
PR 7, `src/components/painel/chat/editor.test.ts`: continua verde, porque o nome exportado e `PropsDaAba` não
mudaram. Se ele desenhar a aba Conversas com um editor de chat publicado, a aba agora mostra "Carregando as
conversas…" em vez do texto de "em breve": trocar a asserção por esse texto, no mesmo commit.

- [ ] **Step 5: Conferir no navegador (preview da Vercel do PR)**

Com a loja de dev do e2e (`e2e-chat-fixa`, chat `gw_e2ecarregador001`, criados pelo e2e do PR 6) ou qualquer chat
publicado de dev com conversas: abrir `/painel/chat-do-site/<id>?aba=conversas`. Expected: contadores com número; um
clique em "Desqualificados" troca a tabela e mostra o aviso; Etiqueta e Pedido no Bling ficam desligados; clicar no
lead abre o painel ao lado (no celular, embaixo da tabela); "Carregar mais" só aparece com mais de 50; "Baixar
planilha" baixa `conversas-do-chat-<data>.csv` que abre no Excel com acento certo e colunas separadas.

- [ ] **Step 6: Commit**

```powershell
git add apps/web/src/components/painel/chat/aba-conversas.tsx apps/web/src/components/painel/chat/aba-conversas.test.ts
git commit -m "feat(chat): conversations tab with filters, detail and spreadsheet"
```

### Task 7: Gate e PR da Parte 2

**Files:** `apps/web/system/NEXT.md` (modifica: o handoff da Parte 1 vira "feito", com o que falta = a prova).

- [ ] **Step 1: Gate.** Os seis comandos da Task 5, Step 7. Expected: tudo verde.
- [ ] **Step 2: Handoff.** No bloco `HANDOFF → Frontend+UI: Chat do site, aba Conversas` de `apps/web/system/NEXT.md`,
  trocar a linha "Falta:" por `- Feito: aba Conversas (PR 10, Parte 2). Falta: a prova em produção (Task 8 do plano).`
- [ ] **Step 3: Commit, push e PR**

```powershell
git add apps/web/system/NEXT.md
git commit -m "docs(chat): conversations tab handoff"
git push -u origin feat/chat-pr10-conversas-p2
gh pr create --base main --head feat/chat-pr10-conversas-p2 --title "feat(chat): conversations tab (PR 10, part 2)" --body-file <arquivo com o corpo abaixo>
```

Corpo do PR:

```markdown
Chat do site, PR 10, Parte 2 (plano `docs/superpowers/plans/2026-12-06-chat-do-site-pr10-conversas-e-prova.md`).

- `components/painel/chat/aba-conversas.tsx`: contadores que filtram, filtros (período, etiqueta, anúncio, pedido no
  Bling), tabela, painel de detalhe (respostas, origem, linha do tempo, pedido, Chamar no WhatsApp, Ver contato) e
  "Baixar planilha".
- Desqualificada e largada sem nome nem número na tela (teste de componente) e o aviso do mockup.

Depois do merge: prova em produção na loja-piloto (Task 8) e o card.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
```

Fechamento: revisar, CI verde, mergear, apagar a branch na mesma sessão.

### Task 8: Prova em produção e card

Sem código. Pede em `main` e no ar todos os PRs da fase 1 (1 a 9; o 11 entra no passo 12 se estiver no ar):

```powershell
git fetch origin main
git log origin/main --oneline --grep "chat" | Select-Object -First 40
```

Cada passo anota a evidência (print, hora, aparelho e versão) para o texto do `move_card`, **nunca** nome, telefone,
e-mail, domínio ou pixel da loja-piloto: use os marcadores `<piloto>` (tenant id), `<dominio-da-piloto>`, `<gw_id>` (id
público do chat), `<chat>` (id interno), `<campanha>`. As consultas SQL são só leitura, em prod, pelo MCP do Supabase.
O visitante de teste é o próprio Igor (o número e o e-mail dele), nunca uma pessoa da loja.

- [ ] **Step 1: O que dá para conferir sem a loja**

```powershell
curl.exe -sI https://www.girumo.com.br/chat/w.js
curl.exe -sI https://www.girumo.com.br/chat/gw_0000000000000000
curl.exe -sI https://app.girumo.com.br/chat/gw_0000000000000000
curl.exe -s https://www.girumo.com.br/robots.txt
```

Expected: `w.js` 200 com `cache-control: public, max-age=600, stale-while-revalidate=86400`; o id inexistente 404 com
`content-security-policy` contendo `frame-ancestors 'none'` e sem `x-frame-options`; o `app.` responde 308 para o
`www`; `robots.txt` com `Disallow: /chat/`.

- [ ] **Step 2: OK do Igor e liberação (último passo de preparação)**

Só com o OK do Igor dado na hora, nesta sessão. Admin → Lojas → a loja-piloto → ligar "Chat do site" (rota
`POST /api/admin/tenants/[id]/chat` do PR 7). Conferir:

```sql
select chat_enabled from public.tenant_settings where tenant_id = '<piloto>';
```

Expected: `true`. Leva até 60 s para valer em todas as instâncias (cache do PR 3).

- [ ] **Step 3: Chat da piloto**

No painel da piloto: Chat do site → modelo "Pré-atendimento atacado"; na aba Instalar, site autorizado
`<dominio-da-piloto>` e a campanha `<campanha>` (com pixel e token); destino WhatsApp da vendedora; pixel do
navegador e do servidor ligados; "Publicar alterações". Anotar `<gw_id>` e `<chat>`.

```powershell
curl.exe -sI https://www.girumo.com.br/chat/<gw_id>
```

Expected: 200, `content-type: text/html; charset=utf-8`, **uma** `content-security-policy` com
`frame-ancestors https://<dominio-da-piloto> https://www.<dominio-da-piloto>` (o par com e sem `www.`), sem
`x-frame-options`, `cache-control: public, max-age=0, s-maxage=60, stale-while-revalidate=300`,
`x-robots-tag: noindex`, `referrer-policy: strict-origin-when-cross-origin`.

- [ ] **Step 4: Instalar como variante do teste A/B do site**

A linha da aba Instalar entra só nas páginas da variante nova do teste A/B que o site da piloto já tem; a variante de
controle fica como está (o formulário de sempre). Anotar como a divisão é feita e em que porcentagem. Conferir numa
página da variante: o balão aparece; no Console, `typeof GirumoChat` é `"object"`; o iframe tem
`data-girumo-chat-quadro`.

- [ ] **Step 5: Aparelho de verdade**

Preencher a tabela "Para a prova do PR 10" da Task 6 do plano do PR 6
(`docs/superpowers/plans/2026-12-06-chat-do-site-pr6-carregador.md`), linha a linha, com print: Chrome Android,
Safari iOS, navegador do Instagram (Android e iOS), Safari do computador, Chrome do computador com o pixel da loja e,
se o site usa GTM, o evento `girumo_lead` no `dataLayer`. Em cada aparelho, além da tabela:

| O quê | Expected |
|---|---|
| Teclado | no campo do nome e no do WhatsApp o teclado não cobre o campo |
| Tela cheia | no celular o chat abre em tela cheia e a página de baixo não rola |
| Trocar de página | abrir o chat, responder uma pergunta, ir para outra página do site: a conversa continua de onde parou |
| Deep link com o app | no fim qualificado, "Abrindo o WhatsApp em 3 s…" e o aplicativo abre com o texto pronto |
| Deep link sem o app | (aparelho sem o WhatsApp, ou desinstalado para o teste) cai no `wa.me` em cerca de 1,2 s; o botão "Abrir o WhatsApp da vendedora" continua na tela com "Não abriu? Toque no botão." |
| Computador | nada abre sozinho; o clique abre o `wa.me` em aba nova |
| Safari do computador | se a aba nova for barrada como pop-up, o link abre na mesma aba (`abrirEmAba`, Desvio 2 do PR 6) |

Falhou um item: anotar, seguir com o resto e pôr no `blocker` do card (Step 13).

- [ ] **Step 6: Site não autorizado**

No Chrome do computador, DevTools → Sources → Overrides servindo uma página qualquer em
`https://loja-exemplo.com.br/` com a linha da piloto (`data-girumo-chat="<gw_id>"`). Expected: nada aparece; no
Console, o bloqueio do iframe por `frame-ancestors`; nenhuma linha nova em `chat_sessions`.

- [ ] **Step 7: Lead qualificado**

Igor abre uma página da variante pelo link de um anúncio de teste
(`?utm_source=facebook&utm_campaign=<…>&utm_term=<…>&utm_content=<…>&fbclid=<…>`), responde pelo caminho
qualificado, dá o nome, o número dele e o e-mail, e toca em "Abrir o WhatsApp da vendedora". Conferir:

```sql
select id, status, label, event_id, capture_id is not null as tem_cadastro, pixel_fired_at, lead_capi_at,
       whatsapp_clicked_at, fields ? 'email' as deu_email, utm_campaign, utm_term, utm_content
  from public.chat_sessions
 where tenant_id = '<piloto>' and flow_id = '<chat>'
 order by created_at desc limit 3;

select s.id, s.source, s.event_id, s.utm_campaign, s.utm_term, s.utm_content, s.email_hash is not null as tem_email
  from public.site_captures s
 where s.tenant_id = '<piloto>' and s.source = 'chat'
 order by s.created_at desc limit 3;
```

Expected: a sessão `qualificado`, com etiqueta, `tem_cadastro`, `deu_email`, `pixel_fired_at`, `lead_capi_at` e
`whatsapp_clicked_at` preenchidos; o cadastro com `source = 'chat'`, o **mesmo** `event_id` da sessão, as UTMs do
link e `tem_email`. Na tela: Conversas mostra a linha (nome curto, número mascarado, etiqueta, "campanha › conjunto" e
o anúncio), o detalhe mostra as respostas, "E-mail: deu o e-mail", a origem e a linha do tempo (Lead no pixel do
site, Lead pelo servidor, Abriu o WhatsApp da vendedora). Resultados › Anúncios conta o cadastro na campanha. No
Gerenciador de Eventos do Meta, o `Lead` aparece **uma vez**, recebido pelo navegador e pelo servidor com o mesmo
`event_id` (desduplicado). A vendedora recebeu a mensagem com o resumo.

- [ ] **Step 8: Conversa desqualificada**

Igor responde pelo caminho que para. Expected na tela do chat: `Sem pedir o seu WhatsApp. Mudou de ideia? É só voltar
aqui.`, sem campo de número. No painel: aparece em "Desqualificados" com o motivo, a coluna Lead diz "Sem nome nem
número · ver respostas", o detalhe não tem contato nem botões, e a planilha baixada não tem a linha.

```sql
select status, reason, fields is null as sem_campos, capture_id is null as sem_cadastro, pixel_fired_at, lead_capi_at
  from public.chat_sessions
 where tenant_id = '<piloto>' and flow_id = '<chat>' and status = 'desqualificado'
 order by created_at desc limit 1;
```

Expected: `sem_campos` e `sem_cadastro` verdadeiros, `pixel_fired_at` e `lead_capi_at` nulos. No Gerenciador de
Eventos, nenhum evento novo dessa visita.

- [ ] **Step 9: Conversa largada**

Responder uma pergunta e fechar a aba. Depois de 30 min, a conversa aparece em "Largaram no meio", sem nome nem
número.

- [ ] **Step 10: Planilha**

"Baixar planilha" em Conversas: o arquivo abre no Excel com acento certo, uma coluna por campo, só os qualificados, o
WhatsApp como `(dd) ddddd-dddd`.

- [ ] **Step 11: Venda pelo telefone**

Um pedido de teste do Igor no Bling, com o mesmo número do Step 7. Depois da sincronização do Bling:

```sql
select o.id, o.value, o.created_at
  from public.orders o
 where o.tenant_id = '<piloto>' and o.created_at > now() - interval '1 day'
 order by o.created_at desc limit 3;

select public.attribution_report('<piloto>', current_date - 1, current_date) -> 'total';
```

Expected: o pedido em `orders`; `pedidos` do total do relatório conta o pedido. Na tela: a linha da conversa em
Conversas mostra o valor e "pedido no mesmo dia" (ou "no dia seguinte"); o detalhe diz "Pedido no Bling: R$ …";
Resultados › Anúncios credita o pedido à `<campanha>`.

- [ ] **Step 12: Venda pelo e-mail (só com o PR 11 em `main`)**

Conferir `git log origin/main --oneline --grep "segunda-chave\|second key"`. Sem o PR 11 no ar, pular e anotar "e-mail
como segunda chave: fora da prova, PR 11 não está em main". Com ele: um segundo pedido de teste no Bling com **outro**
telefone e o **mesmo** e-mail do Step 7 (o contato do Bling com esse e-mail).

```sql
select public.attribution_people('<piloto>', current_date - 1, current_date, '<utm_campaign>', '<utm_term>', '<utm_content>')
       -> 'compradores';
```

Expected: o comprador desse pedido com `casou_por = 'email'`; na gaveta do anúncio em Resultados › Anúncios, a
etiqueta `casou pelo e-mail`. A aba Conversas **não** mostra esse pedido na linha da conversa (casa só por telefone,
Desvio 3): anotar, é o esperado.

- [ ] **Step 13: Card**

Com todos os passos acima verdes, em prod:

```sql
select public.move_card('chat-do-site', 'no_ar_verificado',
  'Prova em prod na loja-piloto: cabeçalhos e 404, site não autorizado, Chrome Android, Safari iOS, Instagram, Safari e Chrome do computador (deep link e wa.me), lead qualificado com Lead deduplicado, desqualificada sem contato e sem evento, largada, planilha, venda pelo telefone<, venda pelo e-mail>',
  'PRs #<n1>…#<n11>; chat <gw_id>; sessões <ids>; pedido de teste <nº>; <data>');
```

Faltou qualquer passo: o card fica em `no_ar_nao_verificado` com o que falta no `blocker`:

```sql
update public.board_features set blocker = '<o que falta: passo e motivo>' where key = 'chat-do-site';
```

A prova vence em 30 dias. Depois: registrar a decisão no grafo (prompt da sessão do índice) e reportar "PRs que
deixei abertos".

## Interface com os outros PRs

**Consome do PR 1 (banco):** `chat_sessions` (colunas do índice; `fields` e `capture_id` só em `qualificado`, por
CHECK; sem trigger de `updated_at`), os índices `chat_sessions_flow_created_idx` e `chat_sessions_flow_status_idx`
(toda consulta com `tenant_id` e `flow_id`), `site_captures.whatsapp`/`phone_key` pelo `capture_id` (que pode ser nulo
se o cadastro foi apagado: a linha fica, com `•••`), `chat_flow_versions`.

**Consome do PR 2 (núcleo):** os tipos de `lib/chat/tipos.ts` (`ChatFlow`, `NoPergunta`); `MODELOS` no teste das
rotas (assume uma pergunta com duas opções e o campo `email` opcional no primeiro modelo, como o índice manda).

**Consome do PR 3 (API):** `roteiroDaVersao(tenantId, flowId, versao)` (`maybeSingle` em `chat_flow_versions`); que
`registrarPasso` grava `updated_at` (é o que define "largou"); que `fields.email` é `true` quando o e-mail foi dado e
que o texto do e-mail não existe no banco; que `pixel_fired_at`, `lead_capi_at` e `whatsapp_clicked_at` são os
carimbos do `passo` e do CAPI.

**Consome do PR 7 (painel):** `lojaDoChatNoPainel(req, "ler")`, `idDoChat`, `recusa`, `resposta`, `falhou`,
`limiteDaLoja` (`lib/chat/painel-api.ts`); `TEXTO_DO_ERRO_DO_CHAT.naoEncontrado`, `NumerosDoChat`,
`RespostaDaListaDeChats` (`lib/chat/painel.ts`); `chatDaLoja` e `listarChats` (`lib/stores/chat-flows.ts`); a rota
`GET /api/chat-do-site` e o teste dela (`mundoDaLoja`, `LINHA`, `CHAT`, `listar`); `PropsDaAba`, `AbaEmBreve`
(`components/painel/chat/abas.tsx`); `EditorDoChat.salvo.id`/`versaoPublicada`. A lista `chats.tsx` já desenha
`numerosDaLinha(c.numeros)` e `instaladoEm(c.dominios)`: não muda.

**Consome do PR 6 (prova):** a tabela "Para a prova do PR 10" da Task 6 do plano do PR 6; a loja `e2e-chat-fixa` e o
chat `gw_e2ecarregador001` de dev (conferência no preview, Task 6 Step 5).

**Consome do PR 11 (prova, opcional):** `attribution_people(...) -> compradores[].casou_por` e a etiqueta
`casou pelo e-mail` na gaveta. Sem o PR 11 em `main`, a Task 8 pula o Step 12 e diz isso.

**Entrega:**

| Nome | Arquivo | Quem consome |
|---|---|---|
| `LARGOU_APOS_MS`, `POR_PAGINA`, `LOTES_POR_PAGINA`, `CORPO_DAS_CONVERSAS_MAX`, `PERIODOS_DAS_CONVERSAS`, `ROTULO_DO_PERIODO`, `SEM_ANUNCIO_NO_CHAT`, `AVISO_SEM_CONTATO`, `TEXTO_DA_LINHA_DO_TEMPO`, `SITUACOES_DO_FILTRO`, `FILTRO_PADRAO` | `lib/chat/conversas.ts` | a aba; PR 16 (`chat_report`) e PR 17 (Resultados) podem reusar o período e a regra de "largou" |
| tipos `PeriodoDasConversas`, `SituacaoDaConversa`, `SituacaoDoFiltro`, `FiltroDePedido`, `AnuncioDaVisita`, `CursorDasConversas`, `FiltroDasConversas`, `SessaoLida`, `CadastroDaConversa`, `PedidoDoLead`, `HistoricoDosLeads`, `ConversaLida`, `TextoDoPedido`, `LinhaDaConversa`, `RespostaDaConversa`, `EventoDaConversa`, `DetalheDaConversa`, `ContadoresDasConversas`, `OpcoesDasConversas`, `RespostaDasConversas`, `RespostaDoDetalheDaConversa` | `lib/chat/conversas.ts` | a aba |
| `desdeDoPeriodo`, `limiteDeLargou`, `situacaoDaSessao`, `anuncioDaSessao`, `rotuloDoAnuncio`, `nomeCurto`, `pedidoDoCadastro`, `diasAtePedido`, `textoDoPedido`, `quandoDaConversa`, `horaDoEvento`, `linhaDaConversa`, `respostasDaSessao`, `emailDaSessao`, `caminhoDaPagina`, `linkParaChamar`, `linhaDoTempo`, `detalheDaConversa`, `lerFiltroDasConversas`, `lerCorpoDasConversas` | `lib/chat/conversas.ts` | as rotas e a aba; PR 17 (`rotuloDoAnuncio`, `textoDoPedido`) |
| `PLANILHA_MAX`, `COLUNAS_DA_PLANILHA`, `celulaDoCsv`, `telefoneLegivel`, `quandoNaPlanilha`, `linhaDaPlanilha`, `csvDasConversas`, `nomeDaPlanilha` | `lib/chat/planilha.ts` | a rota da planilha |
| `contarConversas`, `listarConversas`, `conversaDaLoja`, `opcoesDasConversas`, `conversasDaPlanilha`, `numerosDosChats` | `lib/stores/chat-conversas.ts` | as rotas; PR 16 pode substituir `contarConversas` por `chat_report` |
| `POST /api/chat-do-site/[id]/conversas`, `GET …/conversas/[sessao]`, `POST …/conversas/planilha`; `numeros` no `GET /api/chat-do-site` | `app/api/chat-do-site/…` | a aba e a lista; contrato em `API_CONTRACTS.md` |
| `AbaConversas` (troca), `TelaDasConversas`, `PropsDaTelaDasConversas`, `PainelDaConversa`, `CargaDasConversas` | `components/painel/chat/aba-conversas.tsx` | a casca do PR 7 (`ABA_DO_EDITOR`) |

**Para quem vier depois:** o PR 16 (`chat_report`) conta conversa, qualificado e desqualificado com a mesma
definição de "largou" (`aberta` + `updated_at` mais de 30 min atrás); se mudar, mudar `LARGOU_APOS_MS` junto. O PR 18
(fonte na aba Anúncios) não mexe aqui. Quem levar o e-mail ao "Pedido no Bling" da aba Conversas troca
`pedidoDoCadastro` e `historicoDosCadastros` pela regra de `pedido_candidato` do PR 11.

### Desvios do índice

1. **Duas Partes, duas branches** (`feat/chat-pr10-conversas-p1` e `-p2`), em vez de `feat/chat-pr10-conversas`:
   são 18 arquivos com os testes e os dois documentos de `system/`, e a Parte 1 é a lane Banco/API (contrato primeiro, `apps/web/CLAUDE.md`), como o
   PR 7 fez. A prova fica na Parte 2.
2. **Assinaturas da store fixadas aqui** (o índice deixa os nomes para este plano): `contarConversas` recebe
   `{ desde, anuncio }` e `agora` (os contadores respeitam o filtro de anúncio); `numerosDosChats(tenantId, flowIds,
   desde)` recebe os ids dos chats publicados, em vez de varrer a loja; duas leituras a mais, `opcoesDasConversas`
   (as opções dos filtros) e `conversasDaPlanilha`.
3. **"Pedido no Bling" da aba Conversas casa só por telefone.** É a regra da tela de integração do site
   (`situacao-do-cadastro.ts`, `cadastroCreditado`), que o PR 11 também deixou só por telefone. A decisão 17 (telefone
   ou e-mail) vale no `attribution_report`, no `attribution_people` e na origem da venda: o pedido casado pelo e-mail
   aparece em Resultados › Anúncios, não na linha da conversa. Levar o e-mail para cá pede ler
   `bling_orders`/`bling_contacts` por lote (pergunta 1 abaixo).
4. **"Ver contato" mostra o número inteiro no próprio painel**, em vez de abrir Contatos. Contatos lista os `leads`
   dos grupos e não aceita busca pela URL (`/painel/contatos` lê só o filtro da aba Anúncios); a pessoa do chat pode
   nem estar lá, e pôr o telefone na URL o levaria para o log de acesso.
5. **Planilha: um arquivo, só qualificados, até 2.000 linhas** (o briefing deixava a escolha). Respostas numa coluna
   só (`rótulo: valor | …`), porque versões diferentes do roteiro têm perguntas diferentes.
6. **"Em andamento" fica fora dos três contadores** (aberta há menos de 30 min). Na lista "Seus chats", "Conversas"
   conta toda sessão criada nos 7 dias (inclusive as abertas) e "Última conversa" é a mais recente de sempre.
7. **Guia do Next:** `apps/web/node_modules/next/dist/docs/` não existe no Next 15.5 deste repo (mesma nota dos PRs 3
   e 7); as rotas seguem as vizinhas de `main`.
8. **Nomes a mais:** todos os da tabela "Entrega" que não estão no índice, e o cabeçalho `x-planilha-cortada`.

### Decisões para conferir (Igor)

1. **E-mail no "Pedido no Bling" da aba Conversas** (Desvio 3): hoje a venda casada só pelo e-mail aparece em Anúncios
   e não na conversa. Vale um PR pequeno depois da prova?
2. **"Ver contato"** (Desvio 4): mostrar o número no painel serve, ou a ideia era levar a Contatos? Levar pede o
   Contatos aceitar busca por telefone vinda de outra tela.
3. **"Largou no meio" = 30 min parado.** Curto demais para quem sai e volta à tarde; longo demais para ver na hora.
4. **Filtros de etiqueta e anúncio** listam o que aparece nas 1.000 conversas mais novas do período. Chat com mais
   que isso em 90 dias pode esconder um anúncio antigo da lista do filtro (os contadores e a lista não são afetados).
5. **A planilha leva o nome e o número inteiro** de quem passou, e qualquer dono, administrador ou operador da loja
   baixa (a mesma permissão de ler a aba). Se for para restringir a quem edita, trocar `"ler"` por `"editar"` na
   rota da planilha.
