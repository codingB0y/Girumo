# Chat do site — PR 8: Editor do roteiro em lista, publicar e conversa de teste (plano de implementação)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Na aba Roteiro do editor (`/painel/chat-do-site/[id]`), a loja vê o roteiro como uma lista numerada de blocos (mensagem, campo, pergunta), abre um bloco para editar, escolhe em cada opção se a conversa segue ou para num final, acrescenta, move e apaga blocos, cuida dos finais e vê as pendências na hora. "Testar conversa" abre o rascunho salvo numa aba nova, sem gravar nada. "Publicar alterações" grava uma versão nova do roteiro, que passa a valer para quem abrir o chat.

**Architecture:** Duas Partes, um PR cada. A Parte 1 é a lane Banco/API e o núcleo puro: `lib/chat/lista.ts` converte o grafo (`ChatFlow`) na forma de lista e aplica as edições sempre por ida e volta (grafo → lista → muda → grafo), o que garante que nenhuma edição deixa aresta solta, sobrando ou em ciclo; `lib/chat/publicar.ts` junta as pendências do roteiro com as dos ajustes (destino sem número, grupo sem link, nenhum site) e compara o rascunho com a versão no ar; `publicarChat` em `lib/stores/chat-flows.ts` confere `rev` e pendências, pula a RPC quando nada mudou e chama `chat_publicar`; as rotas `POST /api/chat-do-site/[id]/publicar` e `/teste`. A Parte 2 é a lane Frontend+UI: troca `aba-roteiro.tsx` pelo editor em lista e põe "Testar conversa" e "Publicar alterações" em `AcoesDoChat`. Toda edição passa por `editor.mudar` do PR 7; salvar continua sendo o botão Salvar da casca.

**Tech Stack:** Next 15.5 (route handlers com `params` em `Promise`), Supabase (service-role, PostgREST, RPC), zod 4 (só via `roteiroSchema` do PR 2), `tsx --test` (node:test) com PostgREST falso (`servirRastreio`, `src/test/rastreio-painel-falso.ts`), `renderToStaticMarkup` nos testes de componente.

**Spec:** `docs/superpowers/specs/2026-12-06-chat-do-site-e-modelos-design.md` (seção "Painel").
**Índice:** `docs/superpowers/plans/2026-12-06-chat-do-site-00-indice.md`. Contrato, Global Constraints e Review Focus do índice valem aqui.
**Mockup:** quadro `Editor-lista` (link no índice). Estrutura e textos estão transcritos na Task 7. O CSS do mockup não entra: a tela usa as classes do painel (`pn-card`, `pn-chip`, Tailwind) e as mesmas constantes de botão da casca do PR 7. O nome da loja, o domínio e o nome da pessoa da prévia do mockup não entram em código nem em teste.

## Partes (um PR cada, em ordem)

| Parte | Branch | Entrega | Depende de |
|---|---|---|---|
| 1 · Lista, publicar e as rotas | `feat/chat-pr8-editor-p1` | `lista.ts`, `publicar.ts`, `publicarChat`, `POST …/publicar`, `POST …/teste`, contrato | PRs 1, 2, 3 e PR 7 Parte 2 em `main` |
| 2 · A aba Roteiro | `feat/chat-pr8-editor-p2` | editor em lista, finais, prévia, resumo, pendências, "Testar conversa" e "Publicar alterações" | Parte 1 em `main` |

## Constantes deste PR (exatas)

| Nome | Valor | Onde |
|---|---|---|
| `PREFIXO_DO_ID` | `{ mensagem: "m", campo: "c", pergunta: "p", fim: "f", opcao: "o" }`; id novo = primeiro `<prefixo><n>` livre, `n ≥ 1` | `lib/chat/lista.ts` |
| `TEXTO_DO_BLOCO_NOVO` | mensagem `Escreva aqui a mensagem.`; pergunta `Escreva aqui a pergunta.` com rótulo `Pergunta` e as opções `Opção 1`, `Opção 2`; campo `texto` com `Escreva aqui o que o chat pede.` e rótulo `Resposta`; final desqualificado `Novo final` com `Obrigado por conversar com a gente! Quando quiser, é só voltar aqui.` | `lib/chat/lista.ts` |
| `ROTULO_DO_CAMPO` | `nome` → `nome`, `whatsapp` → `WhatsApp`, `email` → `e-mail`, `texto` → `texto livre` | `lib/chat/lista.ts` |
| Pendências de publicação | `destino-whatsapp` (erro) `Falta o número do WhatsApp da vendedora (aba Instalar).`; `destino-grupo` (erro) `Falta escolher o link do grupo (aba Instalar).`; `sem-site` (aviso) `Nenhum site autorizado: o chat só abre pelo link direto e na conversa de teste.` | `lib/chat/publicar.ts` |
| Tetos por loja (60 s) | `chat-publicar` 10, `chat-teste` 30 | rotas |
| Validade do link de teste | `VALIDADE_DO_TOKEN_DE_TESTE_MS` do PR 3 (30 min) | rota `teste` |
| Permissão | `publicar`: `editar` (`campaign:edit`); `teste`: `ler` | rotas |

Respostas (exatas):

| Rota | Situação | Status | Corpo |
|---|---|---|---|
| `publicar` | publicou | 200 | `{ versao, rev, nova: true }` |
| `publicar` | rascunho igual à versão no ar | 200 | `{ versao, rev, nova: false }` (nada gravado) |
| `publicar` | pendência de nível erro | 422 | `{ error: "Ainda tem pendências no roteiro. Resolva antes de publicar.", code: "pendencias", pendencias }` |
| `publicar` | `rev` velho | 409 | `{ error: "Outra pessoa salvou antes. Recarregue pra ver a versão nova.", code: "rev" }` (`TEXTO_DO_ERRO_DO_CHAT.rev`) |
| as duas | id que não é uuid, inexistente ou de outra loja | 404 | `{ error: "Chat não encontrado." }` |
| `publicar` | corpo que não é `{ rev: inteiro ≥ 1 }` | 400 | `{ error: "Pedido inválido.", campo: "rev" }` |
| `teste` | ok | 200 | `{ url: "<getPublicSiteUrl()>/chat/<publicId>?teste=<token>" }` |
| as duas | teto por loja | 429 | `{ error: "Muitas tentativas. Espere um minuto." }` |

Textos da tela (exatos, do mockup e deste plano) estão na Task 7.

## Review Focus deste PR

Do Review Focus do índice cai aqui o item 5 (**outra loja**). Com ele, o que este PR precisa provar:

1. **Outra loja:** `publicarChat` lê com `.eq("tenant_id", …)` (por `chatDaLoja` e `roteiroDaVersao`) e manda `p_tenant` à RPC; id de chat de outra loja → 404 nas duas rotas, sem RPC e sem token. Tasks 3, 4 e 5.
2. **Publicar só o que está certo:** `rev` velho → 409; pendência de erro (do roteiro ou dos ajustes) → 422 sem RPC; rascunho igual à versão no ar → nenhuma versão nova. Tasks 2, 3 e 4.
3. **Cache da visita:** publicar com versão nova chama `esquecerChat(publicId)`; sem versão nova, não. Task 4.
4. **Grafo sempre inteiro:** nenhuma edição da lista cria `aresta`, `saida-solta`, `ciclo` ou `inicio`, para os três modelos (teste de propriedade). Task 1.
5. **Teste não grava:** o link de teste leva token `teste: true` de 30 min; a rota não escreve nada no banco. Task 5.
6. **Campo do WhatsApp nunca pula:** a caixa `Pode pular` não aparece em campo `whatsapp`, e trocar um campo para `whatsapp` tira o `opcional`. Tasks 1 e 7.

## Antes de começar (cada Parte)

PowerShell, na raiz do checkout principal:

```powershell
git fetch origin main
git log HEAD..origin/main --oneline | Measure-Object -Line
git ls-tree --name-only origin/main apps/web/src/lib/chat/tipos.ts apps/web/src/lib/chat/schema.ts apps/web/src/lib/chat/validar.ts apps/web/src/lib/chat/modelos.ts apps/web/src/lib/chat/token.ts apps/web/src/lib/chat/painel.ts apps/web/src/lib/chat/painel-api.ts apps/web/src/lib/chat/editor.ts apps/web/src/components/painel/chat/editor.tsx apps/web/src/components/painel/chat/aba-roteiro.tsx apps/web/src/components/painel/chat/use-editor-do-chat.ts "apps/web/src/app/api/chat-do-site/[id]/route.ts"
git grep -n -E "export (async )?function (chatDaLoja|salvarChat|roteiroDaVersao|esquecerChat)\(" origin/main -- apps/web/src/lib/stores/chat-flows.ts
git grep -n "chat_publicar" origin/main -- apps/web/supabase/migrations
git grep -n "export function whatsappSendLinks" origin/main -- apps/web/src/lib/links/deep-link.ts
```

Expected: os doze caminhos do `ls-tree` (PRs 2, 3 e as duas Partes do PR 7), as quatro funções da store, a RPC na migração do PR 1 e `whatsappSendLinks`. Faltou um, parar: este PR não começa antes.

Antes da Parte 2, conferir também a Parte 1:

```powershell
git ls-tree --name-only origin/main apps/web/src/lib/chat/lista.ts apps/web/src/lib/chat/publicar.ts "apps/web/src/app/api/chat-do-site/[id]/publicar/route.ts" "apps/web/src/app/api/chat-do-site/[id]/teste/route.ts"
```

Expected: os quatro caminhos. Faltou um, parar.

Worktree (um por Parte):

```powershell
git worktree add .claude/worktrees/chat-pr8-p1 -b feat/chat-pr8-editor-p1 origin/main
git worktree add .claude/worktrees/chat-pr8-p2 -b feat/chat-pr8-editor-p2 origin/main
```

Ambiente do worktree (`node_modules` por junction, sem `.env.local`): seção "Ambiente do worktree" do índice.

**Teste de um arquivo** (de `apps/web`): `npx tsx --import ./src/test/server-only-shim.mjs --test "src/<caminho>.test.ts"`. Nas tasks, "rodar `<arquivo>`" é este comando.

**Next:** nesta instalação (Next 15.5.24) a pasta `node_modules/next/dist/docs/` não existe (o PR 7 já registrou). As duas rotas seguem a vizinha `app/api/chat-do-site/[id]/route.ts` do PR 7 (`ctx: { params: Promise<{ id: string }> }`). Se a pasta de guias existir no worktree, ler `route.md` e `dynamic-routes.md` antes da Task 4.

**Conferir no código de `main` antes de colar** (os planos 2, 3 e 7 fixaram estes nomes; se algum mudou no merge, ajustar o import, não a regra): `chatDaLoja`, `roteiroDaVersao`, `esquecerChat` e o `getSupabaseAdmin` importado em `lib/stores/chat-flows.ts`; `lojaDoChatNoPainel`, `idDoChat`, `recusa`, `resposta`, `falhou`, `limiteDaLoja` em `lib/chat/painel-api.ts`; `TEXTO_DO_ERRO_DO_CHAT` e `ChatDoPainel` em `lib/chat/painel.ts`; `assinarToken`, `VALIDADE_DO_TOKEN_DE_TESTE_MS`, `lerToken` em `lib/chat/token.ts`; `EditorDoChat` em `components/painel/chat/use-editor-do-chat.ts`.

## Arquivos

Caminhos sob `apps/web/src/`, menos onde está escrito.

| Arquivo | P | Responsabilidade |
|---|---|---|
| `lib/chat/lista.ts` + `lista.test.ts` | 1 | grafo ↔ lista, as edições, ids novos, textos do cartão, resumo e a regra em português; puro |
| `lib/chat/publicar.ts` + `publicar.test.ts` | 1 | pendências dos ajustes, `pendenciasParaPublicar`, `mesmoRoteiro`, `revDepoisDeSalvar`, tipos das respostas; puro |
| `lib/stores/chat-flows.ts` (modifica) + `lib/stores/chat-flows-publicar.test.ts` | 1 | `publicarChat`, `ResultadoDoPublicar` |
| `app/api/chat-do-site/[id]/publicar/route.ts` + `route.test.ts` | 1 | `POST { rev }` |
| `app/api/chat-do-site/[id]/teste/route.ts` + `route.test.ts` | 1 | `POST` → `{ url }` |
| `apps/web/system/API_CONTRACTS.md`, `apps/web/system/NEXT.md` (modificam) | 1 | contrato das duas rotas e handoff |
| `components/painel/chat/roteiro-blocos.tsx` | 2 | cartão do bloco (fechado e aberto), formulário, opções, "Adicionar bloco" |
| `components/painel/chat/roteiro-finais.tsx` | 2 | seção "Finais": regra só de leitura com "Tirar a regra", cartões, "Novo final", edição |
| `components/painel/chat/roteiro-lateral.tsx` | 2 | "Prévia do bloco", "Resumo do roteiro", lista de pendências |
| `components/painel/chat/aba-roteiro.tsx` (troca) + `aba-roteiro.test.ts` | 2 | a aba: nome do chat, alternador Lista/Árvore, lista, finais e a coluna lateral |
| `components/painel/chat/publicar.tsx` | 2 | `BotoesDePublicar`: "Testar conversa" e "Publicar alterações" |
| `components/painel/chat/editor.tsx` + `editor.test.ts` (modificam) | 2 | `AcoesDoChat` ganha os dois botões |

---

## Parte 1 — Lista, publicar e as rotas

Lane Banco/API (e núcleo puro). Antes de começar, o bloco "Antes de começar".

### Task 1: O roteiro em lista (`lista.ts`)

**Files:**
- Create: `apps/web/src/lib/chat/lista.ts`
- Test: `apps/web/src/lib/chat/lista.test.ts`

**Interfaces:**
- Consome: `LIMITES` (`lib/chat/schema.ts`, PR 2); os tipos de `lib/chat/tipos.ts`; no teste, `MODELOS`, `roteiroSchema`, `pendenciasDoRoteiro` (PR 2).
- Produz (a Parte 2 e a fase 2 consomem):
  - tipos `BlocoDaLista = { no: NoMensagem | NoCampo | NoPergunta; para: Record<string, string> }`, `RegraDaLista = { no: NoSe; sim: string }`, `ListaDoRoteiro = { blocos; regras; senao: string; finais: NoFim[] }`, `TipoDeBloco`, `MudancaDoBloco`, `MudancaDoFim`, `ResumoDaLista`
  - `paraLista(flow: ChatFlow): ListaDoRoteiro | null`, `paraRoteiro(l: ListaDoRoteiro): ChatFlow`, `arestasDaLista(l): Aresta[]`
  - edições `(flow, …) => ChatFlow`: `removerBloco(flow, id)`, `moverBloco(flow, id, -1 | 1)`, `editarBloco(flow, id, m)`, `adicionarOpcao(flow, perguntaId)`, `removerOpcao(flow, perguntaId, opcaoId)`, `editarOpcao(flow, perguntaId, opcaoId, texto)`, `mudarDestino(flow, perguntaId, opcaoId, fim: string | null)`, `editarFim(flow, id, m)`, `removerFim(flow, id)`, `tirarRegra(flow)`; e as que criam, `inserirBloco(flow, depoisDe: string | null, tipo)` e `novoFim(flow)`, que devolvem `{ roteiro: ChatFlow; id: string } | null`
  - predicados e leitura: `destinoDaOpcao(b, opcaoId): string | null`, `quantasSeguem(b): number`, `podeRemoverOpcao(b, opcaoId): boolean`, `fimEmUso(l, id): boolean`, `idNovo(usados, prefixo): string`
  - textos: `rotuloDoBloco(no)`, `resumoDoBloco(l, id)`, `resumoDaLista(l): ResumoDaLista`, `textoDasRegras(l): string | null`; constantes `PREFIXO_DO_ID`, `TEXTO_DO_BLOCO_NOVO`, `ROTULO_DO_CAMPO`

A forma de lista é a do mockup: blocos em fila; cada opção de pergunta segue para o próximo bloco ou para num final desqualificado; a fila termina numa cauda de regras `se` (só de leitura nesta fase) e no final de quem passa. O que não cabe nessa forma (caminhos diferentes por resposta que voltam a se juntar, nó solto, aresta a mais) dá `null`, e a tela diz que o roteiro só abre na árvore (fase 2). Toda edição é ida e volta pela lista: é isso que prova que o grafo continua inteiro. Edição que não faz sentido devolve o **mesmo objeto** (a tela compara por identidade). Os ids novos nunca reusam um id que uma regra ainda cita: uma pergunta apagada que a regra testa (`se-orfao`) não empresta o id para uma pergunta nova, que passaria a valer na regra sem ninguém ver.

- [ ] **Step 1: Escrever o teste**

```ts
// apps/web/src/lib/chat/lista.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";

import { MODELOS } from "@/lib/chat/modelos";
import { roteiroSchema } from "@/lib/chat/schema";
import type { ChatFlow } from "@/lib/chat/tipos";
import { pendenciasDoRoteiro } from "@/lib/chat/validar";
import {
  adicionarOpcao,
  editarBloco,
  editarFim,
  editarOpcao,
  fimEmUso,
  idNovo,
  inserirBloco,
  moverBloco,
  mudarDestino,
  novoFim,
  paraLista,
  paraRoteiro,
  podeRemoverOpcao,
  removerBloco,
  removerFim,
  removerOpcao,
  resumoDaLista,
  resumoDoBloco,
  rotuloDoBloco,
  textoDasRegras,
  tirarRegra,
} from "./lista";

/** Roteiros dos modelos do PR 2 (dados inventados, nada da loja-piloto). Sempre cópia: o modelo é compartilhado. */
const modelo = (i: number): ChatFlow => JSON.parse(JSON.stringify(MODELOS[i].roteiro));
const atacado = () => modelo(0);

const ESTRUTURAIS = new Set(["aresta", "saida-solta", "ciclo", "inicio"]);
const estruturais = (f: ChatFlow) => pendenciasDoRoteiro(f).filter((p) => ESTRUTURAIS.has(p.codigo)).map((p) => `${p.codigo}:${p.no}`);

test("os três modelos cabem na lista e voltam iguais ao grafo", () => {
  for (const m of MODELOS) {
    const l = paraLista(m.roteiro);
    assert.ok(l, m.chave);
    assert.deepEqual(paraRoteiro(l), m.roteiro, m.chave);
  }
});

test("atacado: fila, opções que param, regra e finais", () => {
  const l = paraLista(atacado())!;
  assert.deepEqual(l.blocos.map((b) => b.no.id), ["oi", "nome", "uso", "idade", "verba", "decide", "quando", "zap", "email"]);
  assert.deepEqual(l.blocos[2].para, { familia: "fim_familia" });
  assert.deepEqual(l.regras.map((r) => [r.no.id, r.sim]), [["regra", "fim_quente"]]);
  assert.equal(l.senao, "fim_morna");
  assert.deepEqual(l.finais.map((f) => f.id), ["fim_quente", "fim_morna", "fim_familia", "fim_verba", "fim_pesquisa"]);
});

test("fora da lista: caminhos que se separam e voltam, nó solto, aresta a mais, ciclo", () => {
  const separa = atacado();
  // "loja" pula a idade e cai direto na verba: dois caminhos que voltam a se juntar.
  separa.edges = separa.edges.map((a) => (a.from === "uso" && a.out === "loja" ? { ...a, to: "verba" } : a));
  assert.equal(paraLista(separa), null);

  const solto = atacado();
  solto.nodes.push({ id: "m9", type: "mensagem", text: "Ninguém chega aqui." });
  solto.edges.push({ from: "m9", out: "next", to: "fim_morna" });
  assert.equal(paraLista(solto), null);

  const sobra = atacado();
  sobra.edges.push({ from: "fim_quente", out: "next", to: "oi" });
  assert.equal(paraLista(sobra), null);

  const ciclo = atacado();
  ciclo.edges = ciclo.edges.map((a) => (a.from === "decide" ? { ...a, to: "uso" } : a));
  assert.equal(paraLista(ciclo), null);

  const falta = atacado();
  falta.edges = falta.edges.filter((a) => !(a.from === "zap"));
  assert.equal(paraLista(falta), null);
});

test("ids novos: o primeiro livre, sem reusar o que a regra ainda cita", () => {
  assert.equal(idNovo(new Set(["p1", "p2"]), "p"), "p3");
  assert.equal(idNovo(new Set(), "f"), "f1");
  const r = inserirBloco(atacado(), "nome", "pergunta")!;
  assert.equal(r.id, "p1");
  const p = r.roteiro.nodes.find((n) => n.id === "p1");
  assert.ok(p && p.type === "pergunta");
  assert.deepEqual(p.options.map((o) => o.id), ["o1", "o2"]);
  // Pergunta "p1" que a regra cita e que não existe: o bloco novo não pode ganhar "p1".
  const orfa = atacado();
  const se = orfa.nodes.find((n) => n.id === "regra");
  assert.ok(se && se.type === "se");
  se.when.all[0].any[0] = { node: "p1", in: ["o1"] };
  assert.equal(inserirBloco(orfa, null, "pergunta")!.id, "p2");
  // Opção que a regra cita na pergunta "verba" ("o1") não é dada de novo.
  const citada = atacado();
  const se2 = citada.nodes.find((n) => n.id === "regra");
  assert.ok(se2 && se2.type === "se");
  se2.when.all[1].any[0] = { node: "verba", in: ["o1"] };
  const comOpcao = adicionarOpcao(citada, "verba");
  const verba = comOpcao.nodes.find((n) => n.id === "verba");
  assert.ok(verba && verba.type === "pergunta");
  assert.equal(verba.options[verba.options.length - 1].id, "o2");
  for (const id of ["p1", "c1", "f1", "m1", "o1"]) assert.match(id, /^[a-z0-9_]{1,24}$/);
});

test("inserir: no começo vira o start; depois de um bloco fica entre ele e o próximo", () => {
  const comeco = inserirBloco(atacado(), null, "mensagem")!;
  assert.equal(comeco.roteiro.start, "m1");
  assert.deepEqual(comeco.roteiro.edges.find((a) => a.from === "m1"), { from: "m1", out: "next", to: "oi" });
  const meio = inserirBloco(atacado(), "zap", "campo")!;
  assert.deepEqual(paraLista(meio.roteiro)!.blocos.map((b) => b.no.id).slice(-3), ["zap", "c1", "email"]);
  assert.equal(inserirBloco(atacado(), "nao_existe", "campo"), null);
});

test("remover e mover religam as arestas", () => {
  const sem = removerBloco(atacado(), "idade");
  assert.ok(sem.edges.filter((a) => a.from === "uso" && a.out !== "familia").every((a) => a.to === "verba"));
  const ultimo = removerBloco(atacado(), "email");
  assert.deepEqual(ultimo.edges.find((a) => a.from === "zap"), { from: "zap", out: "next", to: "regra" });
  const movido = moverBloco(atacado(), "decide", -1);
  assert.deepEqual(paraLista(movido)!.blocos.map((b) => b.no.id).slice(3, 6), ["idade", "decide", "verba"]);
  const original = atacado();
  assert.equal(moverBloco(original, "oi", -1), original);
  assert.equal(moverBloco(original, "email", 1), original);
});

test("remover pergunta que a regra usa: deixa, e a pendência se-orfao aparece; Tirar a regra resolve", () => {
  const sem = removerBloco(atacado(), "quando");
  assert.ok(pendenciasDoRoteiro(sem).some((p) => p.codigo === "se-orfao" && p.no === "regra"));
  assert.match(textoDasRegras(paraLista(sem)!)!, /uma pergunta que não existe mais/);
  const semRegra = tirarRegra(sem);
  const l = paraLista(semRegra)!;
  assert.equal(l.regras.length, 0);
  assert.equal(l.senao, "fim_quente");
  assert.ok(!pendenciasDoRoteiro(semRegra).some((p) => p.codigo === "se-orfao"));
  // O final que sobrou fica sem uso e dá para apagar.
  assert.equal(fimEmUso(l, "fim_morna"), false);
  assert.ok(!paraLista(removerFim(semRegra, "fim_morna"))!.finais.some((f) => f.id === "fim_morna"));
});

test("campo: tipo, rótulo e Pode pular; virar WhatsApp tira o opcional", () => {
  const f = atacado();
  const pulavel = editarBloco(f, "nome", { opcional: true });
  assert.equal(pulavel.nodes.find((n) => n.id === "nome")!.type === "campo" && (pulavel.nodes.find((n) => n.id === "nome") as { opcional?: boolean }).opcional, true);
  const desmarcado = editarBloco(editarBloco(f, "email", { opcional: false }), "email", { label: "Seu e-mail" });
  const email = desmarcado.nodes.find((n) => n.id === "email")!;
  assert.ok(email.type === "campo" && !("opcional" in email) && email.label === "Seu e-mail");
  const virou = editarBloco(f, "email", { field: "whatsapp" });
  const z = virou.nodes.find((n) => n.id === "email")!;
  assert.ok(z.type === "campo" && z.field === "whatsapp" && !("opcional" in z));
  const ignorado = editarBloco(f, "zap", { opcional: true });
  assert.ok(!("opcional" in ignorado.nodes.find((n) => n.id === "zap")!));
  assert.ok(roteiroSchema.safeParse(virou).success);
  const texto = editarBloco(f, "oi", { text: "Olá!", label: "não vale em mensagem" });
  assert.deepEqual(texto.nodes.find((n) => n.id === "oi"), { id: "oi", type: "mensagem", text: "Olá!" });
});

test("opções: adicionar, editar, remover, segue × para aqui, e a última que segue fica", () => {
  let f = adicionarOpcao(atacado(), "decide");
  let decide = f.nodes.find((n) => n.id === "decide");
  assert.ok(decide && decide.type === "pergunta");
  assert.deepEqual(decide.options[3], { id: "o1", text: "Opção 4" });
  f = editarOpcao(f, "decide", "o1", "Minha sócia");
  f = mudarDestino(f, "decide", "o1", "fim_pesquisa");
  assert.deepEqual(f.edges.find((a) => a.from === "decide" && a.out === "o1"), { from: "decide", out: "o1", to: "fim_pesquisa" });
  f = mudarDestino(f, "decide", "o1", null);
  assert.deepEqual(f.edges.find((a) => a.from === "decide" && a.out === "o1"), { from: "decide", out: "o1", to: "quando" });
  f = removerOpcao(f, "decide", "o1");
  decide = f.nodes.find((n) => n.id === "decide");
  assert.ok(decide && decide.type === "pergunta" && decide.options.length === 3);
  // Para aqui só em final desqualificado.
  assert.equal(mudarDestino(f, "decide", "eu", "fim_quente"), f);
  // A última opção que segue não para nem sai.
  let q = atacado();
  q = mudarDestino(q, "quando", "semana", "fim_pesquisa");
  const b = paraLista(q)!.blocos.find((x) => x.no.id === "quando")!;
  assert.equal(podeRemoverOpcao(b, "mes"), false);
  assert.equal(podeRemoverOpcao(b, "semana"), true);
  assert.equal(mudarDestino(q, "quando", "mes", "fim_pesquisa"), q);
  assert.equal(removerOpcao(q, "quando", "mes"), q);
  // Limite de opções.
  let cheia = atacado();
  for (let i = 0; i < 10; i++) cheia = adicionarOpcao(cheia, "uso");
  const uso = cheia.nodes.find((n) => n.id === "uso");
  assert.ok(uso && uso.type === "pergunta" && uso.options.length === 8);
});

test("finais: novo (desqualificado), editar, remover só sem uso", () => {
  const novo = novoFim(atacado())!;
  assert.equal(novo.id, "f1");
  const fim = novo.roteiro.nodes.find((n) => n.id === "f1");
  assert.deepEqual(fim, { id: "f1", type: "fim", result: "desqualificado", name: "Novo final", text: "Obrigado por conversar com a gente! Quando quiser, é só voltar aqui." });
  let f = editarFim(novo.roteiro, "f1", { name: "Fora da região", exit: { label: "Entrar no grupo VIP", url: "https://loja-exemplo.com.br/grupo" }, tag: "não vale" });
  assert.deepEqual(f.nodes.find((n) => n.id === "f1"), {
    id: "f1",
    type: "fim",
    result: "desqualificado",
    name: "Fora da região",
    text: "Obrigado por conversar com a gente! Quando quiser, é só voltar aqui.",
    exit: { label: "Entrar no grupo VIP", url: "https://loja-exemplo.com.br/grupo" },
  });
  f = editarFim(f, "f1", { exit: null });
  assert.ok(!("exit" in f.nodes.find((n) => n.id === "f1")!));
  f = editarFim(f, "fim_quente", { tag: "", code: "AT-1" });
  const quente = f.nodes.find((n) => n.id === "fim_quente")!;
  assert.ok(quente.type === "fim" && !("tag" in quente) && quente.code === "AT-1");
  assert.equal(removerFim(f, "fim_familia"), f, "em uso: uma opção para nele");
  assert.equal(removerFim(f, "fim_quente"), f, "em uso: a regra leva a ele");
  assert.ok(!removerFim(f, "f1").nodes.some((n) => n.id === "f1"));
});

test("textos: rótulo e resumo do cartão, resumo do roteiro, a regra em português", () => {
  const l = paraLista(atacado())!;
  assert.equal(rotuloDoBloco(l.blocos[1].no), "Campo · nome");
  assert.equal(rotuloDoBloco(l.blocos[7].no), "Campo · WhatsApp");
  assert.equal(resumoDoBloco(l, "oi"), "só texto");
  assert.equal(resumoDoBloco(l, "nome"), "guarda em Nome");
  assert.equal(resumoDoBloco(l, "uso"), "5 opções · 4 seguem · 1 para aqui");
  assert.equal(resumoDoBloco(l, "idade"), "4 opções · todas seguem");
  assert.equal(resumoDoBloco(l, "zap"), "só para quem passou");
  assert.equal(resumoDoBloco(l, "email"), "guarda em E-mail · dá para pular");
  assert.deepEqual(resumoDaLista(l), { perguntas: 5, campos: ["nome", "whatsapp", "email"], param: 3, qualificados: 2, desqualificados: 3 });
  assert.equal(
    textoDasRegras(l),
    "Etiqueta quente quando “Quando” = Essa semana e (“Primeiro pedido” = De R$ 1.000 a R$ 2.000 ou Mais de R$ 2.000 ou “Pra quê” = Tenho loja física). Nos outros casos, morna.",
  );
  assert.equal(textoDasRegras(paraLista(modelo(1))!), null);
});

test("propriedade: nenhuma edição cria aresta, saída solta ou ciclo, e a forma continua válida", () => {
  for (const m of MODELOS) {
    const base = modelo(MODELOS.indexOf(m));
    const ids = base.nodes.map((n) => n.id);
    const edicoes: ChatFlow[] = [];
    for (const tipo of ["mensagem", "campo", "pergunta"] as const) {
      edicoes.push(inserirBloco(base, null, tipo)!.roteiro);
      for (const id of ids) {
        const r = inserirBloco(base, id, tipo);
        if (r) edicoes.push(r.roteiro);
      }
    }
    for (const id of ids) {
      edicoes.push(removerBloco(base, id), moverBloco(base, id, -1), moverBloco(base, id, 1), removerFim(base, id));
      edicoes.push(adicionarOpcao(base, id), editarBloco(base, id, { field: "email", opcional: true }));
      const no = base.nodes.find((n) => n.id === id)!;
      if (no.type === "pergunta") {
        for (const o of no.options) {
          edicoes.push(removerOpcao(base, id, o.id));
          for (const fim of base.nodes.filter((n) => n.type === "fim")) edicoes.push(mudarDestino(base, id, o.id, fim.id));
          edicoes.push(mudarDestino(base, id, o.id, null));
        }
      }
    }
    edicoes.push(novoFim(base)!.roteiro, tirarRegra(base));
    // Encadeado: tudo de uma vez a partir do anterior.
    let cadeia = base;
    for (const id of ids) cadeia = removerBloco(inserirBloco(cadeia, id, "pergunta")?.roteiro ?? cadeia, id);
    edicoes.push(cadeia, tirarRegra(cadeia));
    for (const e of edicoes) {
      assert.ok(paraLista(e), `${m.chave}: saiu da lista`);
      assert.deepEqual(estruturais(e), [], m.chave);
      assert.ok(roteiroSchema.safeParse(e).success, m.chave);
    }
  }
});
```

- [ ] **Step 2: Rodar e ver falhar**

Rodar `src/lib/chat/lista.test.ts`. Expected: FAIL, `Cannot find module './lista'`.

- [ ] **Step 3: Implementar**

```ts
// apps/web/src/lib/chat/lista.ts
import { LIMITES } from "@/lib/chat/schema";
import type {
  Aresta,
  ChatFlow,
  ChatNode,
  NoCampo,
  NoFim,
  NoMensagem,
  NoPergunta,
  NoSe,
  SaidaDoFim,
  Teste,
  TipoDeCampo,
} from "@/lib/chat/tipos";

/**
 * O editor em lista do roteiro (PR 8). O roteiro é um grafo; a tela da fase 1 mostra e edita uma forma só
 * dele: blocos em fila (mensagem, campo, pergunta), em que cada opção de pergunta segue para o próximo bloco
 * ou para num final desqualificado, e uma cauda no fim da fila (regras `se` em cascata, só de leitura, e o
 * final para onde vai quem passa). Grafo que não cabe nessa forma (caminhos que se separam e voltam a se
 * juntar, por exemplo) dá `null` em `paraLista` e só abre no editor em árvore (fase 2).
 *
 * Toda edição é `(roteiro, …) => roteiro`: converte para a lista, muda a lista e gera o grafo de novo. Por
 * isso uma edição nunca deixa aresta faltando, sobrando ou em ciclo. Edição que não faz sentido (roteiro fora
 * da forma, limite, tirar a última opção que segue) devolve o mesmo objeto recebido: a tela compara por
 * identidade e desliga o controle antes, com os predicados daqui.
 *
 * Puro e sem React: a tela importa daqui. Importa `schema.ts` (zod) só pelos `LIMITES`: não entra no pacote
 * do navegador.
 */

/** Um bloco da fila. `para`: id da opção → id do final desqualificado em que ela para. Opção fora de `para` segue. */
export type BlocoDaLista = { no: NoMensagem | NoCampo | NoPergunta; para: Record<string, string> };
/** Uma regra da cauda: quem passa no `se` vai para o final `sim`; quem não passa vai para a próxima regra ou para `senao`. */
export type RegraDaLista = { no: NoSe; sim: string };
export type ListaDoRoteiro = {
  blocos: BlocoDaLista[];
  regras: RegraDaLista[];
  /** O final em que a fila termina depois das regras (ou direto, sem regra). */
  senao: string;
  /** Todos os finais, na ordem do roteiro. */
  finais: NoFim[];
};
export type TipoDeBloco = "mensagem" | "campo" | "pergunta";
export type MudancaDoBloco = { text?: string; label?: string; field?: TipoDeCampo; opcional?: boolean };
export type MudancaDoFim = { name?: string; text?: string; tag?: string; code?: string; exit?: SaidaDoFim | null };

/** Prefixo do id novo de cada coisa (`p4`, `c2`, `f3`, opção `o3`). */
export const PREFIXO_DO_ID = { mensagem: "m", campo: "c", pergunta: "p", fim: "f", opcao: "o" } as const;

/** O que um bloco novo traz. Passa nas pendências: a loja só troca o texto. */
export const TEXTO_DO_BLOCO_NOVO = {
  mensagem: "Escreva aqui a mensagem.",
  pergunta: "Escreva aqui a pergunta.",
  rotuloDaPergunta: "Pergunta",
  campo: "Escreva aqui o que o chat pede.",
  rotuloDoCampo: "Resposta",
  opcao: (n: number) => `Opção ${n}`,
  fim: "Novo final",
  textoDoFim: "Obrigado por conversar com a gente! Quando quiser, é só voltar aqui.",
} as const;

export const ROTULO_DO_CAMPO: Record<TipoDeCampo, string> = {
  nome: "nome",
  whatsapp: "WhatsApp",
  email: "e-mail",
  texto: "texto livre",
};

// Id não tem espaço, então o espaço separa sem colisão (o mesmo de `validar.ts`).
const chave = (de: string, saida: string): string => `${de} ${saida}`;

function copia<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function temChave(o: Record<string, string>, k: string): boolean {
  return Object.prototype.hasOwnProperty.call(o, k);
}

/** Para onde a opção leva: id do final desqualificado, ou `null` = segue para o próximo bloco. */
export function destinoDaOpcao(b: BlocoDaLista, opcaoId: string): string | null {
  return temChave(b.para, opcaoId) ? b.para[opcaoId] : null;
}

/** Quantas opções da pergunta seguem. Mensagem e campo: 0. */
export function quantasSeguem(b: BlocoDaLista): number {
  if (b.no.type !== "pergunta") return 0;
  return b.no.options.filter((o) => !temChave(b.para, o.id)).length;
}

/** Id do que vem depois do bloco `i` na fila: o próximo bloco, a primeira regra ou o final. */
function depoisDe(l: ListaDoRoteiro, i: number): string {
  if (i + 1 < l.blocos.length) return l.blocos[i + 1].no.id;
  return l.regras.length > 0 ? l.regras[0].no.id : l.senao;
}

/** As arestas que a lista gera, na ordem dos blocos e das opções. */
export function arestasDaLista(l: ListaDoRoteiro): Aresta[] {
  const arestas: Aresta[] = [];
  l.blocos.forEach((b, i) => {
    const proximo = depoisDe(l, i);
    if (b.no.type === "pergunta") {
      for (const o of b.no.options) arestas.push({ from: b.no.id, out: o.id, to: destinoDaOpcao(b, o.id) ?? proximo });
    } else {
      arestas.push({ from: b.no.id, out: "next", to: proximo });
    }
  });
  l.regras.forEach((r, j) => {
    arestas.push({ from: r.no.id, out: "sim", to: r.sim });
    arestas.push({ from: r.no.id, out: "nao", to: j + 1 < l.regras.length ? l.regras[j + 1].no.id : l.senao });
  });
  return arestas;
}

/** O grafo da lista: blocos, regras e finais nessa ordem. */
export function paraRoteiro(l: ListaDoRoteiro): ChatFlow {
  const start = l.blocos.length > 0 ? l.blocos[0].no.id : l.regras.length > 0 ? l.regras[0].no.id : l.senao;
  return {
    v: 1,
    start,
    nodes: [...l.blocos.map((b) => b.no), ...l.regras.map((r) => r.no), ...l.finais],
    edges: arestasDaLista(l),
  };
}

/**
 * O roteiro em lista, ou `null` quando ele não cabe nela. Cabe quando, a partir do `start`: os blocos seguem
 * em fila; cada opção de pergunta vai para o próximo bloco (o mesmo para todas que seguem) ou para um final
 * desqualificado; a fila termina em regras `se` cujo `sim` é um final, ou direto num final; todo nó que não é
 * final está na fila; e as arestas são exatamente as que a lista gera.
 */
export function paraLista(flow: ChatFlow): ListaDoRoteiro | null {
  const nos = new Map<string, ChatNode>();
  for (const n of flow.nodes) {
    if (nos.has(n.id)) return null;
    nos.set(n.id, n);
  }
  const saidas = new Map<string, string>();
  for (const a of flow.edges) {
    const k = chave(a.from, a.out);
    if (saidas.has(k)) return null;
    saidas.set(k, a.to);
  }
  const ehParada = (id: string): boolean => {
    const n = nos.get(id);
    return n !== undefined && n.type === "fim" && n.result === "desqualificado";
  };

  const vistos = new Set<string>();
  const blocos: BlocoDaLista[] = [];
  let atual = flow.start;
  for (;;) {
    const n = nos.get(atual);
    if (!n || vistos.has(atual)) return null;
    if (n.type === "se" || n.type === "fim") break;
    vistos.add(atual);
    if (n.type === "pergunta") {
      const para: Record<string, string> = {};
      let proximo: string | null = null;
      for (const o of n.options) {
        const destino = saidas.get(chave(n.id, o.id));
        if (destino === undefined) return null;
        if (ehParada(destino)) para[o.id] = destino;
        else if (proximo === null) proximo = destino;
        else if (proximo !== destino) return null;
      }
      if (proximo === null) return null;
      blocos.push({ no: n, para });
      atual = proximo;
    } else {
      const proximo = saidas.get(chave(n.id, "next"));
      if (proximo === undefined) return null;
      blocos.push({ no: n, para: {} });
      atual = proximo;
    }
  }

  const regras: RegraDaLista[] = [];
  for (;;) {
    const n = nos.get(atual);
    if (!n || vistos.has(atual)) return null;
    if (n.type === "fim") break;
    if (n.type !== "se") return null;
    vistos.add(atual);
    const sim = saidas.get(chave(n.id, "sim"));
    const nao = saidas.get(chave(n.id, "nao"));
    if (sim === undefined || nao === undefined || nos.get(sim)?.type !== "fim") return null;
    regras.push({ no: n, sim });
    atual = nao;
  }

  const finais = flow.nodes.filter((n): n is NoFim => n.type === "fim");
  if (vistos.size + finais.length !== flow.nodes.length) return null;
  const lista: ListaDoRoteiro = { blocos, regras, senao: atual, finais };
  const geradas = arestasDaLista(lista);
  if (geradas.length !== flow.edges.length) return null;
  for (const a of geradas) if (saidas.get(chave(a.from, a.out)) !== a.to) return null;
  return lista;
}

// ---------------------------------------------------------------- ids

/**
 * Ids que um nó novo não pode usar: os dos nós e os que alguma regra cita. Assim uma pergunta apagada que a
 * regra ainda testa (`se-orfao`) nunca empresta o id para uma pergunta nova, que passaria a valer na regra.
 */
function idsDeNoEmUso(flow: ChatFlow): Set<string> {
  const usados = new Set(flow.nodes.map((n) => n.id));
  for (const t of testesDasRegras(flow)) usados.add(t.node);
  return usados;
}

/** O mesmo para opção: as da pergunta e as que alguma regra cita naquela pergunta. */
function idsDeOpcaoEmUso(flow: ChatFlow, pergunta: NoPergunta): Set<string> {
  const usados = new Set(pergunta.options.map((o) => o.id));
  for (const t of testesDasRegras(flow)) if (t.node === pergunta.id) for (const o of t.in) usados.add(o);
  return usados;
}

function testesDasRegras(flow: ChatFlow): Teste[] {
  const testes: Teste[] = [];
  for (const n of flow.nodes) if (n.type === "se") for (const g of n.when.all) testes.push(...g.any);
  return testes;
}

/** O primeiro `<prefixo><n>` (n ≥ 1) fora de `usados`. Determinístico e dentro de `^[a-z0-9_]{1,24}$`. */
export function idNovo(usados: ReadonlySet<string>, prefixo: string): string {
  for (let n = 1; ; n++) {
    const id = `${prefixo}${n}`;
    if (!usados.has(id)) return id;
  }
}

// ---------------------------------------------------------------- edições

/** Converte, muda uma cópia e gera de novo. `f` devolve `false` para recusar: volta o mesmo roteiro. */
function editar(flow: ChatFlow, f: (l: ListaDoRoteiro) => boolean | void): ChatFlow {
  const lista = paraLista(flow);
  if (!lista) return flow;
  const nova = copia(lista);
  return f(nova) === false ? flow : paraRoteiro(nova);
}

function indiceDoBloco(l: ListaDoRoteiro, id: string): number {
  return l.blocos.findIndex((b) => b.no.id === id);
}

function blocoNovo(flow: ChatFlow, tipo: TipoDeBloco, id: string): BlocoDaLista {
  const t = TEXTO_DO_BLOCO_NOVO;
  if (tipo === "mensagem") return { no: { id, type: "mensagem", text: t.mensagem }, para: {} };
  if (tipo === "campo") return { no: { id, type: "campo", field: "texto", text: t.campo, label: t.rotuloDoCampo }, para: {} };
  const pergunta: NoPergunta = { id, type: "pergunta", text: t.pergunta, label: t.rotuloDaPergunta, options: [] };
  for (let n = 1; n <= 2; n++) {
    pergunta.options.push({ id: idNovo(idsDeOpcaoEmUso(flow, pergunta), PREFIXO_DO_ID.opcao), text: t.opcao(n) });
  }
  return { no: pergunta, para: {} };
}

/**
 * Bloco novo depois do bloco `depoisDe` (`null` = no começo). Devolve o roteiro e o id do bloco novo, para a
 * tela abrir o cartão; `null` quando o roteiro não está em lista ou já tem `LIMITES.nos` blocos.
 */
export function inserirBloco(flow: ChatFlow, depoisDe: string | null, tipo: TipoDeBloco): { roteiro: ChatFlow; id: string } | null {
  const lista = paraLista(flow);
  if (!lista || flow.nodes.length >= LIMITES.nos) return null;
  const posicao = depoisDe === null ? 0 : indiceDoBloco(lista, depoisDe) + 1;
  if (depoisDe !== null && posicao === 0) return null;
  const id = idNovo(idsDeNoEmUso(flow), PREFIXO_DO_ID[tipo]);
  const nova = copia(lista);
  nova.blocos.splice(posicao, 0, blocoNovo(flow, tipo, id));
  return { roteiro: paraRoteiro(nova), id };
}

/**
 * Tira o bloco e liga quem vinha antes em quem vinha depois. Pergunta que uma regra testa também sai: a
 * regra fica órfã (`se-orfao`) e a tela oferece "Tirar a regra".
 */
export function removerBloco(flow: ChatFlow, id: string): ChatFlow {
  return editar(flow, (l) => {
    const i = indiceDoBloco(l, id);
    if (i < 0) return false;
    l.blocos.splice(i, 1);
  });
}

/** Troca o bloco de lugar com o vizinho de cima (`-1`) ou de baixo (`1`). Na ponta, nada muda. */
export function moverBloco(flow: ChatFlow, id: string, direcao: -1 | 1): ChatFlow {
  return editar(flow, (l) => {
    const i = indiceDoBloco(l, id);
    const j = i + direcao;
    if (i < 0 || j < 0 || j >= l.blocos.length) return false;
    [l.blocos[i], l.blocos[j]] = [l.blocos[j], l.blocos[i]];
  });
}

/**
 * Texto, rótulo, tipo de campo e "Pode pular". `label` só em pergunta e campo; `field` e `opcional` só em
 * campo. Campo `whatsapp` nunca dá para pular: virar `whatsapp` tira o `opcional`, e `opcional: true` num
 * campo `whatsapp` é ignorado. Desmarcar "Pode pular" tira a chave.
 */
export function editarBloco(flow: ChatFlow, id: string, m: MudancaDoBloco): ChatFlow {
  return editar(flow, (l) => {
    const b = l.blocos[indiceDoBloco(l, id)];
    if (!b) return false;
    const no = b.no;
    if (m.text !== undefined) no.text = m.text;
    if (m.label !== undefined && no.type !== "mensagem") no.label = m.label;
    if (no.type !== "campo") return;
    if (m.field !== undefined) no.field = m.field;
    if (no.field === "whatsapp") delete no.opcional;
    else if (m.opcional === true) no.opcional = true;
    else if (m.opcional === false) delete no.opcional;
  });
}

function perguntaDaLista(l: ListaDoRoteiro, id: string): (BlocoDaLista & { no: NoPergunta }) | null {
  const b = l.blocos[indiceDoBloco(l, id)];
  return b && b.no.type === "pergunta" ? (b as BlocoDaLista & { no: NoPergunta }) : null;
}

/** Opção nova no fim da pergunta, seguindo. Até `LIMITES.opcoes`. */
export function adicionarOpcao(flow: ChatFlow, perguntaId: string): ChatFlow {
  return editar(flow, (l) => {
    const b = perguntaDaLista(l, perguntaId);
    if (!b || b.no.options.length >= LIMITES.opcoes) return false;
    const id = idNovo(idsDeOpcaoEmUso(flow, b.no), PREFIXO_DO_ID.opcao);
    b.no.options.push({ id, text: TEXTO_DO_BLOCO_NOVO.opcao(b.no.options.length + 1) });
  });
}

/** Pode tirar a opção? Não se ela é a última que segue: a pergunta ficaria sem caminho para a frente. */
export function podeRemoverOpcao(b: BlocoDaLista, opcaoId: string): boolean {
  if (b.no.type !== "pergunta" || !b.no.options.some((o) => o.id === opcaoId)) return false;
  return destinoDaOpcao(b, opcaoId) !== null || quantasSeguem(b) > 1;
}

export function removerOpcao(flow: ChatFlow, perguntaId: string, opcaoId: string): ChatFlow {
  return editar(flow, (l) => {
    const b = perguntaDaLista(l, perguntaId);
    if (!b || !podeRemoverOpcao(b, opcaoId)) return false;
    b.no.options = b.no.options.filter((o) => o.id !== opcaoId);
    delete b.para[opcaoId];
  });
}

export function editarOpcao(flow: ChatFlow, perguntaId: string, opcaoId: string, texto: string): ChatFlow {
  return editar(flow, (l) => {
    const o = perguntaDaLista(l, perguntaId)?.no.options.find((x) => x.id === opcaoId);
    if (!o) return false;
    o.text = texto;
  });
}

/**
 * "Segue para a próxima" (`fim = null`) ou "Para aqui → <final>" (`fim` = id de um final desqualificado).
 * Recusa parar a última opção que segue.
 */
export function mudarDestino(flow: ChatFlow, perguntaId: string, opcaoId: string, fim: string | null): ChatFlow {
  return editar(flow, (l) => {
    const b = perguntaDaLista(l, perguntaId);
    if (!b || !b.no.options.some((o) => o.id === opcaoId)) return false;
    if (fim === null) {
      delete b.para[opcaoId];
      return;
    }
    if (!l.finais.some((f) => f.id === fim && f.result === "desqualificado")) return false;
    if (destinoDaOpcao(b, opcaoId) === null && quantasSeguem(b) <= 1) return false;
    b.para[opcaoId] = fim;
  });
}

/** Final novo, desqualificado (os qualificados são os da cauda). Até `LIMITES.fins`. */
export function novoFim(flow: ChatFlow): { roteiro: ChatFlow; id: string } | null {
  const lista = paraLista(flow);
  if (!lista || lista.finais.length >= LIMITES.fins || flow.nodes.length >= LIMITES.nos) return null;
  const id = idNovo(idsDeNoEmUso(flow), PREFIXO_DO_ID.fim);
  const nova = copia(lista);
  nova.finais.push({ id, type: "fim", result: "desqualificado", name: TEXTO_DO_BLOCO_NOVO.fim, text: TEXTO_DO_BLOCO_NOVO.textoDoFim });
  return { roteiro: paraRoteiro(nova), id };
}

/**
 * Nome, texto, etiqueta, código e botão de saída. Etiqueta e código só no qualificado; botão só no
 * desqualificado. Etiqueta ou código vazio tira a chave; `exit: null` tira o botão. O resultado não muda
 * aqui: na lista, qualificado é quem termina a fila e desqualificado é onde uma opção para.
 */
export function editarFim(flow: ChatFlow, id: string, m: MudancaDoFim): ChatFlow {
  return editar(flow, (l) => {
    const f = l.finais.find((x) => x.id === id);
    if (!f) return false;
    if (m.name !== undefined) f.name = m.name;
    if (m.text !== undefined) f.text = m.text;
    if (f.result === "qualificado") {
      if (m.tag !== undefined) {
        if (m.tag) f.tag = m.tag;
        else delete f.tag;
      }
      if (m.code !== undefined) {
        if (m.code) f.code = m.code;
        else delete f.code;
      }
    } else if (m.exit !== undefined) {
      if (m.exit) f.exit = { label: m.exit.label, url: m.exit.url };
      else delete f.exit;
    }
  });
}

/** O final está em uso: uma opção para nele, uma regra leva a ele, ou a fila termina nele. */
export function fimEmUso(l: ListaDoRoteiro, id: string): boolean {
  if (l.senao === id || l.regras.some((r) => r.sim === id)) return true;
  return l.blocos.some((b) => Object.keys(b.para).some((o) => b.para[o] === id));
}

/** Tira um final que nada usa. Em uso, nada muda (a tela não mostra o botão). */
export function removerFim(flow: ChatFlow, id: string): ChatFlow {
  return editar(flow, (l) => {
    if (fimEmUso(l, id) || !l.finais.some((f) => f.id === id)) return false;
    l.finais = l.finais.filter((f) => f.id !== id);
  });
}

/**
 * "Tirar a regra": a fila passa a terminar direto no primeiro final qualificado da cauda (o `sim` da
 * primeira regra, no modelo de atacado). Os outros finais ficam, sem uso, e a loja pode apagar.
 */
export function tirarRegra(flow: ChatFlow): ChatFlow {
  return editar(flow, (l) => {
    if (l.regras.length === 0) return false;
    const candidatos = [...l.regras.map((r) => r.sim), l.senao];
    const qualificado = candidatos.find((id) => l.finais.some((f) => f.id === id && f.result === "qualificado"));
    l.senao = qualificado ?? l.senao;
    l.regras = [];
  });
}

// ---------------------------------------------------------------- textos da tela

/** Título do cartão: "Mensagem", "Campo · WhatsApp", "Pergunta". */
export function rotuloDoBloco(no: BlocoDaLista["no"]): string {
  if (no.type === "mensagem") return "Mensagem";
  if (no.type === "campo") return `Campo · ${ROTULO_DO_CAMPO[no.field]}`;
  return "Pergunta";
}

const plural = (n: number, um: string, varios: string): string => (n === 1 ? `1 ${um}` : `${n} ${varios}`);

/**
 * Linha de baixo do cartão fechado. Pergunta: "5 opções · 4 seguem · 1 para aqui" ou "4 opções · todas
 * seguem". Campo: "guarda em Nome" (+ " · dá para pular"); WhatsApp depois de toda resposta que para: "só
 * para quem passou". Mensagem: "só texto".
 */
export function resumoDoBloco(l: ListaDoRoteiro, id: string): string {
  const i = indiceDoBloco(l, id);
  const b = l.blocos[i];
  if (!b) return "";
  const no = b.no;
  if (no.type === "mensagem") return "só texto";
  if (no.type === "pergunta") {
    const total = no.options.length;
    const seguem = quantasSeguem(b);
    const opcoes = plural(total, "opção", "opções");
    if (total > 0 && seguem === total) return total === 1 ? `${opcoes} · segue` : `${opcoes} · todas seguem`;
    return `${opcoes} · ${plural(seguem, "segue", "seguem")} · ${total - seguem} para aqui`;
  }
  if (no.field === "whatsapp") {
    const ultimaQuePara = l.blocos.reduce((u, x, k) => (Object.keys(x.para).length > 0 ? k : u), -1);
    if (i > ultimaQuePara) return "só para quem passou";
  }
  const guarda = `guarda em ${no.label || ROTULO_DO_CAMPO[no.field]}`;
  return no.opcional ? `${guarda} · dá para pular` : guarda;
}

export type ResumoDaLista = {
  perguntas: number;
  /** Os campos na ordem da fila. */
  campos: TipoDeCampo[];
  /** Opções que param a conversa. */
  param: number;
  qualificados: number;
  desqualificados: number;
};

/** O quadro "Resumo do roteiro". */
export function resumoDaLista(l: ListaDoRoteiro): ResumoDaLista {
  let perguntas = 0;
  let param = 0;
  const campos: TipoDeCampo[] = [];
  for (const b of l.blocos) {
    if (b.no.type === "pergunta") perguntas++;
    if (b.no.type === "campo") campos.push(b.no.field);
    param += Object.keys(b.para).length;
  }
  const qualificados = l.finais.filter((f) => f.result === "qualificado").length;
  return { perguntas, campos, param, qualificados, desqualificados: l.finais.length - qualificados };
}

function textoDoTeste(t: Teste, perguntas: Map<string, NoPergunta>): string {
  const p = perguntas.get(t.node);
  if (!p) return "uma pergunta que não existe mais";
  const opcoes = t.in.map((id) => p.options.find((o) => o.id === id)?.text ?? "uma opção que não existe mais");
  return `“${p.label || p.text}” = ${opcoes.join(" ou ")}`;
}

function alvoDoFim(f: NoFim | undefined): string {
  if (!f) return "termina num final que não existe mais";
  return f.tag ? `etiqueta ${f.tag}` : `termina em “${f.name}”`;
}

/**
 * A cauda em português, só de leitura: "Etiqueta quente quando “Quando” = Essa semana e (“Primeiro pedido”
 * = De R$ 1.000 a R$ 2.000 ou Mais de R$ 2.000 ou “Pra quê” = Tenho loja física). Nos outros casos, morna."
 * `null` sem regra. Editar a regra é da fase 2.
 */
export function textoDasRegras(l: ListaDoRoteiro): string | null {
  if (l.regras.length === 0) return null;
  const perguntas = new Map<string, NoPergunta>();
  for (const b of l.blocos) if (b.no.type === "pergunta") perguntas.set(b.no.id, b.no);
  const fim = (id: string) => l.finais.find((f) => f.id === id);
  const frases = l.regras.map((r, i) => {
    const grupos = r.no.when.all.map((g) => {
      const testes = g.any.map((t) => textoDoTeste(t, perguntas));
      return testes.length > 1 && r.no.when.all.length > 1 ? `(${testes.join(" ou ")})` : testes.join(" ou ");
    });
    const alvo = alvoDoFim(fim(r.sim));
    const quando = grupos.length > 0 ? ` quando ${grupos.join(" e ")}` : " sempre";
    return `${i === 0 ? alvo.charAt(0).toUpperCase() + alvo.slice(1) : `Senão, ${alvo}`}${quando}.`;
  });
  const outro = fim(l.senao);
  frases.push(`Nos outros casos, ${outro?.tag ?? alvoDoFim(outro)}.`);
  return frases.join(" ");
}
```

- [ ] **Step 4: Rodar e ver passar**

Rodar `src/lib/chat/lista.test.ts`. Expected: 12 testes, PASS. O último (propriedade) roda umas 600 edições sobre os três modelos e leva menos de um segundo.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/lib/chat/lista.ts apps/web/src/lib/chat/lista.test.ts
git commit -m "feat(chat): list form of the flow graph with safe round-trip edits"
```

### Task 2: O que barra a publicação (`publicar.ts`)

**Files:**
- Create: `apps/web/src/lib/chat/publicar.ts`
- Test: `apps/web/src/lib/chat/publicar.test.ts`

**Interfaces:**
- Consome: `pendenciasDoRoteiro` (PR 2), `whatsappSendLinks` (`lib/links/deep-link.ts`, PR 2), os tipos `Ajustes`, `ChatFlow`, `Pendencia`; no teste, `MODELOS` e `AJUSTES_PADRAO`.
- Produz: `RespostaDoPublicar = { versao: number; rev: number; nova: boolean }`, `ErroDoPublicar = { error; code: "pendencias"; pendencias }`, `RespostaDoTeste = { url: string }`, `TEXTO_DO_PUBLICAR`, `pendenciasDaPublicacao(c: { ajustes; dominios }): Pendencia[]`, `pendenciasParaPublicar(c: { rascunho; ajustes; dominios }): Pendencia[]`, `mesmoRoteiro(a, b): boolean`, `revDepoisDeSalvar(rev, sujo): number`.

O destino `whatsapp` sem número que dê link é barrado aqui e não em `validar.ts` (plano do PR 2: "não é pendência do roteiro"). A regra é a mesma do `concluir` do PR 3: `whatsappSendLinks(numero, "") === null`. A mesma função serve à tela (com a edição, ao vivo) e à store (com o salvo). `mesmoRoteiro` compara com as chaves em ordem: o `jsonb` não guarda a ordem em que as chaves foram escritas. `revDepoisDeSalvar` existe porque a tela publica logo depois do `salvar()` do PR 7, que devolve só `boolean`, antes de o estado do React trocar (ver "Desvios do índice").

- [ ] **Step 1: Escrever o teste**

```ts
// apps/web/src/lib/chat/publicar.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";

import { MODELOS } from "@/lib/chat/modelos";
import { AJUSTES_PADRAO } from "@/lib/chat/schema";
import type { Ajustes, ChatFlow } from "@/lib/chat/tipos";
import { mesmoRoteiro, pendenciasDaPublicacao, pendenciasParaPublicar, revDepoisDeSalvar } from "./publicar";

/** Dados inventados (repo público). */
const roteiro = (): ChatFlow => JSON.parse(JSON.stringify(MODELOS[1].roteiro));
const comDestino = (destino: Ajustes["destino"]): Ajustes => ({ ...AJUSTES_PADRAO, destino });
const codigos = (c: { ajustes: Ajustes; dominios: string[] }) => pendenciasDaPublicacao(c).map((p) => `${p.nivel}:${p.codigo}`);

test("destino: WhatsApp sem número que dê link e grupo sem link são erro; sem site é aviso", () => {
  const site = ["loja-exemplo.com.br"];
  assert.deepEqual(codigos({ ajustes: comDestino({ tipo: "whatsapp", numero: "+5511900000000" }), dominios: site }), []);
  assert.deepEqual(codigos({ ajustes: comDestino({ tipo: "whatsapp", numero: "" }), dominios: site }), ["erro:destino-whatsapp"]);
  assert.deepEqual(codigos({ ajustes: comDestino({ tipo: "whatsapp", numero: "(11) 90000-0000" }), dominios: site }), ["erro:destino-whatsapp"]);
  assert.deepEqual(codigos({ ajustes: comDestino({ tipo: "grupo", trackedLinkId: "" }), dominios: site }), ["erro:destino-grupo"]);
  assert.deepEqual(codigos({ ajustes: comDestino({ tipo: "mensagem" }), dominios: [] }), ["aviso:sem-site"]);
});

test("pendenciasParaPublicar: as do roteiro e as dos ajustes, erros antes dos avisos", () => {
  const r = roteiro();
  r.nodes = r.nodes.map((n) => (n.id === "oi" && n.type === "mensagem" ? { ...n, text: " " } : n));
  const p = pendenciasParaPublicar({ rascunho: r, ajustes: comDestino({ tipo: "whatsapp", numero: "" }), dominios: [] });
  assert.deepEqual(p.map((x) => x.codigo), ["texto-vazio", "destino-whatsapp", "sem-site"]);
  assert.deepEqual(pendenciasParaPublicar({ rascunho: roteiro(), ajustes: AJUSTES_PADRAO, dominios: ["loja-exemplo.com.br"] }), []);
});

test("mesmoRoteiro ignora a ordem das chaves (jsonb) e vê qualquer mudança de conteúdo", () => {
  const a = roteiro();
  const b = JSON.parse(JSON.stringify(a, (_k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).reverse()) : v)));
  assert.notEqual(JSON.stringify(a), JSON.stringify(b));
  assert.equal(mesmoRoteiro(a, b), true);
  const c = roteiro();
  c.nodes[0] = { id: "oi", type: "mensagem", text: "Oi de novo!" };
  assert.equal(mesmoRoteiro(a, c), false);
});

test("revDepoisDeSalvar: + 1 quando havia o que salvar", () => {
  assert.equal(revDepoisDeSalvar(7, true), 8);
  assert.equal(revDepoisDeSalvar(7, false), 7);
});
```

- [ ] **Step 2: Rodar e ver falhar**

Rodar `src/lib/chat/publicar.test.ts`. Expected: FAIL, `Cannot find module './publicar'`.

- [ ] **Step 3: Implementar**

```ts
// apps/web/src/lib/chat/publicar.ts
import type { Ajustes, ChatFlow, Pendencia } from "@/lib/chat/tipos";
import { pendenciasDoRoteiro } from "@/lib/chat/validar";
import { whatsappSendLinks } from "@/lib/links/deep-link";

/**
 * Publicar e testar (PR 8): o que barra a publicação além do roteiro, e as respostas das duas rotas.
 * Puro: a rota, a store e a tela importam daqui. Importa `validar.ts` (zod): não entra no pacote do navegador.
 */

/** `POST /api/chat-do-site/[id]/publicar` → 200. `nova: false` = o rascunho é igual à versão no ar, nada gravado. */
export type RespostaDoPublicar = { versao: number; rev: number; nova: boolean };
/** 422 do publicar. */
export type ErroDoPublicar = { error: string; code: "pendencias"; pendencias: Pendencia[] };
/** `POST /api/chat-do-site/[id]/teste` → 200. */
export type RespostaDoTeste = { url: string };

export const TEXTO_DO_PUBLICAR = {
  pendencias: "Ainda tem pendências no roteiro. Resolva antes de publicar.",
  semNumero: "Falta o número do WhatsApp da vendedora (aba Instalar).",
  semGrupo: "Falta escolher o link do grupo (aba Instalar).",
  semSite: "Nenhum site autorizado: o chat só abre pelo link direto e na conversa de teste.",
} as const;

/**
 * Pendências que vêm dos ajustes, não do roteiro: destino `whatsapp` sem número que dê link (o mesmo
 * `whatsappSendLinks` do `concluir`), destino `grupo` sem link e nenhum site autorizado (só aviso).
 */
export function pendenciasDaPublicacao(c: { ajustes: Ajustes; dominios: readonly string[] }): Pendencia[] {
  const p: Pendencia[] = [];
  const d = c.ajustes.destino;
  if (d.tipo === "whatsapp" && whatsappSendLinks(d.numero, "") === null) {
    p.push({ nivel: "erro", codigo: "destino-whatsapp", no: null, texto: TEXTO_DO_PUBLICAR.semNumero });
  }
  if (d.tipo === "grupo" && !d.trackedLinkId) {
    p.push({ nivel: "erro", codigo: "destino-grupo", no: null, texto: TEXTO_DO_PUBLICAR.semGrupo });
  }
  if (c.dominios.length === 0) p.push({ nivel: "aviso", codigo: "sem-site", no: null, texto: TEXTO_DO_PUBLICAR.semSite });
  return p;
}

/** Tudo o que o "Publicar" olha, erros antes dos avisos. A tela usa com a edição; a store, com o salvo. */
export function pendenciasParaPublicar(c: { rascunho: ChatFlow; ajustes: Ajustes; dominios: readonly string[] }): Pendencia[] {
  const todas = [...pendenciasDoRoteiro(c.rascunho), ...pendenciasDaPublicacao(c)];
  return [...todas.filter((p) => p.nivel === "erro"), ...todas.filter((p) => p.nivel === "aviso")];
}

/** JSON com as chaves em ordem: o `jsonb` do banco não guarda a ordem em que as chaves foram escritas. */
function canonico(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonico);
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(o)
        .filter((k) => o[k] !== undefined)
        .sort()
        .map((k) => [k, canonico(o[k])]),
    );
  }
  return v;
}

/** O rascunho é igual à versão publicada? Igual → publicar não grava versão nova. */
export function mesmoRoteiro(a: ChatFlow, b: ChatFlow): boolean {
  return JSON.stringify(canonico(a)) === JSON.stringify(canonico(b));
}

/**
 * O `rev` que vale depois do `salvar()` do editor: o `PATCH` grava `rev + 1` (`salvarChat`), e nada a salvar
 * não muda o `rev`. A tela publica logo depois de salvar e o estado do React ainda não trocou. Se a conta
 * errar, o publicar responde 409 `rev` e nada é gravado.
 */
export function revDepoisDeSalvar(rev: number, sujo: boolean): number {
  return sujo ? rev + 1 : rev;
}
```

- [ ] **Step 4: Rodar e ver passar**

Rodar `src/lib/chat/publicar.test.ts`. Expected: 4 testes, PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/lib/chat/publicar.ts apps/web/src/lib/chat/publicar.test.ts
git commit -m "feat(chat): publish checks for destination and sites, draft vs live comparison"
```

### Task 3: `publicarChat` na store

**Files:**
- Modify: `apps/web/src/lib/stores/chat-flows.ts`
- Test: `apps/web/src/lib/stores/chat-flows-publicar.test.ts`

**Interfaces:**
- Consome: `chatDaLoja` (PR 7), `roteiroDaVersao` e `getSupabaseAdmin` (já no arquivo, PR 3); `podePublicar` (PR 2); `pendenciasParaPublicar`, `mesmoRoteiro` (Task 2); RPC `chat_publicar(p_tenant, p_flow, p_roteiro, p_por) returns integer` (PR 1).
- Produz: `type ResultadoDoPublicar = { tipo: "ok"; versao; rev; nova; publicId } | { tipo: "nao_encontrado" } | { tipo: "rev" } | { tipo: "pendencias"; pendencias }`; `publicarChat(tenantId: string, id: string, rev: number, por: string | null): Promise<ResultadoDoPublicar>`.

Do PR 1: `chat_publicar` não recebe `rev`; depois da chamada o `rev` é o anterior mais 1; chat de outra loja ou que sumiu chega como PostgREST `P0001` com `chat_nao_encontrado` em `message`. O rascunho validado é o que vai em `p_roteiro` (a RPC grava `draft = p_roteiro`). Entre a leitura e a RPC existe uma janela em que um `PATCH` de outra aba pode gravar, e a RPC grava por cima o rascunho lido; ver "Decisões para conferir".

- [ ] **Step 1: Escrever o teste**

```ts
// apps/web/src/lib/stores/chat-flows-publicar.test.ts
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { MODELOS } from "@/lib/chat/modelos";
import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { publicarChat } from "./chat-flows";

/** `publicarChat` contra um PostgREST de mentira. O chat é da "loja-b". Dados inventados (repo público). */

const chamadas: Chamada[] = [];
let tabelas: Record<string, Resposta> = {};
const mundo = servirRastreio({ chamadas, papel: () => "owner", tabelas: () => tabelas });

const LOJA = "loja-b";
const CHAT = "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a";
const roteiro = () => JSON.parse(JSON.stringify(MODELOS[1].roteiro));
const LINHA = {
  id: CHAT,
  public_id: "gw_abcdefgh12345678",
  name: "Chat da Loja Exemplo",
  status: "published",
  draft: roteiro(),
  published_version: 2,
  appearance: {},
  settings: { destino: { tipo: "whatsapp", numero: "+5511900000000" } },
  allowed_domains: ["loja-exemplo.com.br"],
  campaign_id: null,
  rev: 7,
  created_at: "2026-12-01T12:00:00.000Z",
  updated_at: "2026-12-02T12:00:00.000Z",
};

const daLoja = (c: Chamada) => c.url.searchParams.get("tenant_id") === `eq.${LOJA}`;

function mundoCom(linha: Record<string, unknown>, o: { noAr?: unknown; rpc?: (c: Chamada) => { status: number; corpo?: unknown } } = {}) {
  return {
    "GET /rest/v1/chat_flows": (c: Chamada) => ({ status: 200, corpo: daLoja(c) && c.url.searchParams.get("id") === `eq.${CHAT}` ? [linha] : [] }),
    "GET /rest/v1/chat_flow_versions": (c: Chamada) => ({
      status: 200,
      corpo: daLoja(c) && c.url.searchParams.get("version") === `eq.${linha.published_version}` && o.noAr ? [{ flow: o.noAr }] : [],
    }),
    "POST /rest/v1/rpc/chat_publicar": o.rpc ?? (() => ({ status: 200, corpo: 3 })),
  } satisfies Record<string, Resposta>;
}

beforeEach(() => {
  chamadas.length = 0;
});

test("publica: lê com a loja, confere a versão no ar, chama a RPC com o rascunho e devolve versão e rev + 1", async () => {
  const mudado = roteiro();
  mudado.nodes[0] = { id: "oi", type: "mensagem", text: "Oi! Tudo bem?" };
  tabelas = mundoCom({ ...LINHA, draft: mudado }, { noAr: roteiro() });
  const r = await publicarChat(LOJA, CHAT, 7, "usuario-1");
  assert.deepEqual(r, { tipo: "ok", versao: 3, rev: 8, nova: true, publicId: "gw_abcdefgh12345678" });
  const rpc = mundo.doBanco().find((c) => c.url.pathname === "/rest/v1/rpc/chat_publicar");
  assert.deepEqual(rpc?.corpo, { p_tenant: LOJA, p_flow: CHAT, p_roteiro: mudado, p_por: "usuario-1" });
  for (const c of mundo.doBanco().filter((x) => x.metodo === "GET")) assert.ok(daLoja(c), c.url.pathname);
});

test("igual à versão no ar: não chama a RPC e devolve a versão de agora", async () => {
  tabelas = mundoCom(LINHA, { noAr: roteiro() });
  assert.deepEqual(await publicarChat(LOJA, CHAT, 7, null), { tipo: "ok", versao: 2, rev: 7, nova: false, publicId: "gw_abcdefgh12345678" });
  assert.deepEqual(mundo.escritas(), []);
});

test("nunca publicado: não lê versão e publica a 1", async () => {
  tabelas = mundoCom({ ...LINHA, status: "draft", published_version: null }, { rpc: () => ({ status: 200, corpo: 1 }) });
  assert.deepEqual(await publicarChat(LOJA, CHAT, 7, null), { tipo: "ok", versao: 1, rev: 8, nova: true, publicId: "gw_abcdefgh12345678" });
  assert.ok(!mundo.doBanco().some((c) => c.url.pathname === "/rest/v1/chat_flow_versions"));
});

test("rev velho, outra loja, pendência e chat que sumiu na RPC: nada publicado", async () => {
  tabelas = mundoCom(LINHA);
  assert.deepEqual(await publicarChat(LOJA, CHAT, 6, null), { tipo: "rev" });
  assert.deepEqual(await publicarChat("loja-c", CHAT, 7, null), { tipo: "nao_encontrado" });
  tabelas = mundoCom({ ...LINHA, settings: { destino: { tipo: "whatsapp", numero: "" } } });
  const p = await publicarChat(LOJA, CHAT, 7, null);
  assert.equal(p.tipo, "pendencias");
  assert.deepEqual(p.tipo === "pendencias" && p.pendencias.map((x) => x.codigo), ["destino-whatsapp"]);
  assert.deepEqual(mundo.escritas(), []);
  tabelas = mundoCom({ ...LINHA, published_version: null }, { rpc: () => ({ status: 400, corpo: { code: "P0001", message: "chat_nao_encontrado" } }) });
  assert.deepEqual(await publicarChat(LOJA, CHAT, 7, null), { tipo: "nao_encontrado" });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Rodar `src/lib/stores/chat-flows-publicar.test.ts`. Expected: FAIL, `publicarChat` não é exportado (`TypeError: (0 , import_chat_flows.publicarChat) is not a function`).

- [ ] **Step 3: Implementar**

Imports no topo de `apps/web/src/lib/stores/chat-flows.ts` (juntar aos que já existem; a linha de tipos do PR 3 ganha `Pendencia`):

```ts
import { mesmoRoteiro, pendenciasParaPublicar } from "@/lib/chat/publicar";
import type { Ajustes, Aparencia, ChatFlow, Pendencia } from "@/lib/chat/tipos";
import { podePublicar } from "@/lib/chat/validar";
```

No fim do arquivo, depois do bloco do painel (PR 7):

```ts
// ---------------------------------------------------------------- publicar (PR 8)

/** O que a rota `publicar` traduz em 200, 404, 409 e 422. */
export type ResultadoDoPublicar =
  | { tipo: "ok"; versao: number; rev: number; nova: boolean; publicId: string }
  | { tipo: "nao_encontrado" }
  | { tipo: "rev" }
  | { tipo: "pendencias"; pendencias: Pendencia[] };

/**
 * Publicar (PR 8). A RPC `chat_publicar` (PR 1) não recebe `rev`: a trava é conferida aqui, antes da chamada,
 * com o `rev` lido por `chatDaLoja`; a RPC grava `rev + 1`. Pendência de erro (roteiro ou ajustes) não chama
 * a RPC. Rascunho igual à versão no ar também não: devolve a versão de agora com `nova: false`, sem gravar.
 * Quem chama faz `esquecerChat(publicId)` só quando `nova` (a rota, como no `PATCH`).
 */
export async function publicarChat(tenantId: string, id: string, rev: number, por: string | null): Promise<ResultadoDoPublicar> {
  const atual = await chatDaLoja(tenantId, id);
  if (!atual) return { tipo: "nao_encontrado" };
  if (atual.rev !== rev) return { tipo: "rev" };
  const pendencias = pendenciasParaPublicar(atual);
  if (!podePublicar(pendencias)) return { tipo: "pendencias", pendencias };
  if (atual.versaoPublicada !== null) {
    const noAr = await roteiroDaVersao(tenantId, id, atual.versaoPublicada);
    if (noAr && mesmoRoteiro(noAr, atual.rascunho)) {
      return { tipo: "ok", versao: atual.versaoPublicada, rev: atual.rev, nova: false, publicId: atual.publicId };
    }
  }
  const { data, error } = await getSupabaseAdmin().rpc("chat_publicar", {
    p_tenant: tenantId,
    p_flow: id,
    p_roteiro: atual.rascunho,
    p_por: por,
  });
  if (error) {
    if (error.message === "chat_nao_encontrado") return { tipo: "nao_encontrado" };
    throw new Error(error.message);
  }
  const versao = Number(data);
  if (!Number.isInteger(versao) || versao < 1) throw new Error(`chat_publicar devolveu ${String(data)}: chat ${id}`);
  return { tipo: "ok", versao, rev: rev + 1, nova: true, publicId: atual.publicId };
}
```

- [ ] **Step 4: Rodar e ver passar**

Rodar `src/lib/stores/chat-flows-publicar.test.ts`. Expected: 4 testes, PASS. Rodar também `src/lib/stores/chat-flows-painel.test.ts` e `src/lib/stores/chat-flows.test.ts` (PRs 7 e 3). Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/lib/stores/chat-flows.ts apps/web/src/lib/stores/chat-flows-publicar.test.ts
git commit -m "feat(chat): publish store with rev check, publish checks and no-op on unchanged draft"
```

### Task 4: `POST /api/chat-do-site/[id]/publicar`

**Files:**
- Create: `apps/web/src/app/api/chat-do-site/[id]/publicar/route.ts`
- Test: `apps/web/src/app/api/chat-do-site/[id]/publicar/route.test.ts`

**Interfaces:**
- Consome: `lojaDoChatNoPainel`, `idDoChat`, `recusa`, `resposta`, `falhou`, `limiteDaLoja` (`lib/chat/painel-api.ts`, PR 7); `TEXTO_DO_ERRO_DO_CHAT` (`lib/chat/painel.ts`, PR 7); `TEXTO_DO_PUBLICAR`, `ErroDoPublicar`, `RespostaDoPublicar` (Task 2); `publicarChat` (Task 3), `esquecerChat` (PR 3); no teste, `servirRastreio`, `MENSAGEM_BLOQUEIO`, `CHAT_DISABLED`, `chatPublicado`, `MODELOS`.
- Produz: `POST /api/chat-do-site/[id]/publicar` com corpo `{ rev }` → as respostas de "Constantes deste PR".

O corpo é só `{ rev }`, estrito (chave a mais é 400, como o `PATCH` do PR 7), até 1 KB. `recusa` do PR 7 tipa `code` como `CodigoDoErroDoChat`, que não tem `pendencias`: o 422 sai por `resposta` com `ErroDoPublicar`. O `esquecerChat` só roda com versão nova; o teste prova pelo cache de `chatPublicado` (molde do teste do `PATCH` do PR 7: a entrada pública lê o rascunho como "não publicado" e guarda no cache; depois de publicar, a próxima leitura volta ao banco).

- [ ] **Step 1: Escrever o teste**

```ts
// apps/web/src/app/api/chat-do-site/[id]/publicar/route.test.ts
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { MENSAGEM_BLOQUEIO } from "@/lib/auth/modulos";
import { MODELOS } from "@/lib/chat/modelos";
import { CHAT_DISABLED } from "@/lib/chat/painel-api";
import { chatPublicado } from "@/lib/stores/chat-flows";
import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { POST } from "./route";

/** Publicar contra um PostgREST de mentira. O chat é da "loja-b"; a "loja-c" é a outra loja. Dados inventados. */

const chamadas: Chamada[] = [];
let papel = "owner";
let tabelas: Record<string, Resposta> = {};
const mundo = servirRastreio({ chamadas, papel: () => papel, tabelas: () => tabelas });

const CHAT = "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a";
const PUBLICO = "gw_abcdefgh12345678";
const roteiro = () => JSON.parse(JSON.stringify(MODELOS[1].roteiro));

const LINHA = {
  id: CHAT,
  public_id: PUBLICO,
  name: "Chat da Loja Exemplo",
  status: "published",
  draft: roteiro(),
  published_version: 2,
  appearance: {},
  settings: { destino: { tipo: "whatsapp", numero: "+5511900000000" } },
  allowed_domains: ["loja-exemplo.com.br"],
  campaign_id: null,
  rev: 7,
  created_at: "2026-12-01T12:00:00.000Z",
  updated_at: "2026-12-01T12:00:00.000Z",
};

const daLoja = (c: Chamada) => c.url.searchParams.get("tenant_id") === "eq.loja-b";
const rpcs = () => mundo.doBanco().filter((c) => c.url.pathname === "/rest/v1/rpc/chat_publicar");
const pelaEntradaPublica = () => mundo.doBanco().filter((c) => c.url.searchParams.get("public_id") === `eq.${PUBLICO}`);

function mundoCom(linha: Record<string, unknown>, o: { noAr?: unknown; ligado?: boolean } = {}): Record<string, Resposta> {
  return {
    "GET /rest/v1/tenant_settings": [{ chat_enabled: o.ligado ?? true }],
    "GET /rest/v1/chat_flows": (c: Chamada) => {
      // Entrada pública (PR 3): por `public_id`, sem loja. Responde "rascunho" para o resultado ir ao cache.
      if (c.url.searchParams.get("public_id") === `eq.${PUBLICO}`) return { status: 200, corpo: [{ ...linha, status: "draft" }] };
      return { status: 200, corpo: daLoja(c) && c.url.searchParams.get("id") === `eq.${CHAT}` ? [linha] : [] };
    },
    "GET /rest/v1/chat_flow_versions": (c: Chamada) => ({ status: 200, corpo: daLoja(c) && o.noAr ? [{ flow: o.noAr }] : [] }),
    "POST /rest/v1/rpc/chat_publicar": () => ({ status: 200, corpo: 3 }),
  };
}

function mudado() {
  const r = roteiro();
  r.nodes[0] = { id: "oi", type: "mensagem", text: "Oi! Tudo bem?" };
  return r;
}

beforeEach(() => {
  chamadas.length = 0;
  papel = "owner";
  tabelas = mundoCom({ ...LINHA, draft: mudado() }, { noAr: roteiro() });
});

const url = (id: string) => `http://girumo.test/api/chat-do-site/${id}/publicar`;
const publicar = (corpo: unknown, o: { id?: string; loja?: string; cru?: string } = {}) =>
  POST(
    new Request(url(o.id ?? CHAT), {
      method: "POST",
      headers: { authorization: "Bearer token-falso", "x-tenant-id": o.loja ?? "loja-b", "content-type": "application/json" },
      body: o.cru ?? JSON.stringify(corpo),
    }),
    { params: Promise.resolve({ id: o.id ?? CHAT }) },
  );

test("publica: versão nova, rev + 1, RPC com a loja e o rascunho, e o cache da visita esquecido", async () => {
  await chatPublicado(PUBLICO);
  await chatPublicado(PUBLICO);
  assert.equal(pelaEntradaPublica().length, 1, "a segunda leitura veio do cache");
  const r = await publicar({ rev: 7 });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual(await r.json(), { versao: 3, rev: 8, nova: true });
  const [rpc] = rpcs();
  assert.deepEqual(rpc.corpo, { p_tenant: "loja-b", p_flow: CHAT, p_roteiro: mudado(), p_por: "usuario-1" });
  await chatPublicado(PUBLICO);
  assert.equal(pelaEntradaPublica().length, 2, "esquecerChat: a leitura voltou ao banco");
});

test("nada mudou desde a versão no ar: 200 com a versão de agora, sem RPC e sem esquecer o cache", async () => {
  tabelas = mundoCom(LINHA, { noAr: roteiro() });
  const r = await publicar({ rev: 7 });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { versao: 2, rev: 7, nova: false });
  assert.deepEqual(rpcs(), []);
  assert.deepEqual(mundo.escritas(), []);
});

test("rev velho → 409 rev, sem RPC", async () => {
  const r = await publicar({ rev: 6 });
  assert.equal(r.status, 409);
  assert.deepEqual(await r.json(), { error: "Outra pessoa salvou antes. Recarregue pra ver a versão nova.", code: "rev" });
  assert.deepEqual(rpcs(), []);
});

test("pendência de erro → 422 com a lista, sem RPC", async () => {
  tabelas = mundoCom({ ...LINHA, draft: mudado(), settings: { destino: { tipo: "whatsapp", numero: "" } }, allowed_domains: [] });
  const r = await publicar({ rev: 7 });
  assert.equal(r.status, 422);
  const corpo = (await r.json()) as { error: string; code: string; pendencias: { codigo: string; nivel: string }[] };
  assert.equal(corpo.code, "pendencias");
  assert.equal(corpo.error, "Ainda tem pendências no roteiro. Resolva antes de publicar.");
  assert.deepEqual(corpo.pendencias.map((p) => `${p.nivel}:${p.codigo}`), ["erro:destino-whatsapp", "aviso:sem-site"]);
  assert.deepEqual(rpcs(), []);
});

test("outra loja e id fora do formato → 404, sem RPC", async () => {
  const outra = await publicar({ rev: 7 }, { loja: "loja-c" });
  assert.equal(outra.status, 404);
  assert.deepEqual(await outra.json(), { error: "Chat não encontrado." });
  const torto = await publicar({ rev: 7 }, { id: "nao-e-uuid" });
  assert.equal(torto.status, 404);
  assert.ok(!mundo.doBanco().some((c) => c.url.pathname === "/rest/v1/chat_flows" && c.url.searchParams.get("id") === "eq.nao-e-uuid"));
  assert.deepEqual(rpcs(), []);
});

test("corpo fora do formato → 400 campo rev", async () => {
  for (const o of [{ corpo: {} }, { corpo: { rev: "7" } }, { corpo: { rev: 0 } }, { corpo: { rev: 7, nome: "x" } }, { cru: "{" }]) {
    const r = await publicar(o.corpo, { cru: o.cru });
    assert.equal(r.status, 400, JSON.stringify(o));
    assert.deepEqual(await r.json(), { error: "Pedido inválido.", campo: "rev" });
  }
  assert.deepEqual(rpcs(), []);
});

test("vendedora leva o 403 do mapa; módulo desligado leva chat_disabled", async () => {
  papel = "seller";
  const vendedora = await publicar({ rev: 7 });
  assert.equal(vendedora.status, 403);
  assert.equal(await vendedora.text(), MENSAGEM_BLOQUEIO);
  papel = "owner";
  tabelas = mundoCom(LINHA, { ligado: false });
  const desligado = await publicar({ rev: 7 });
  assert.equal(desligado.status, 403);
  assert.deepEqual(await desligado.json(), CHAT_DISABLED);
  assert.deepEqual(rpcs(), []);
});
```

- [ ] **Step 2: Rodar e ver falhar**

Rodar `src/app/api/chat-do-site/[id]/publicar/route.test.ts`. Expected: FAIL, `Cannot find module './route'`.

- [ ] **Step 3: Implementar**

```ts
// apps/web/src/app/api/chat-do-site/[id]/publicar/route.ts
import { TEXTO_DO_ERRO_DO_CHAT } from "@/lib/chat/painel";
import { falhou, idDoChat, limiteDaLoja, lojaDoChatNoPainel, recusa, resposta } from "@/lib/chat/painel-api";
import { TEXTO_DO_PUBLICAR, type ErroDoPublicar, type RespostaDoPublicar } from "@/lib/chat/publicar";
import { esquecerChat, publicarChat } from "@/lib/stores/chat-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Contexto = { params: Promise<{ id: string }> };

/** Publicações por minuto por loja: é um clique de propósito, não um salvar. */
const PUBLICAR_POR_MINUTO = 10;
/** O corpo é só `{ rev }`. */
const CORPO_MAX = 1024;

const naoAchou = () => recusa(TEXTO_DO_ERRO_DO_CHAT.naoEncontrado, 404);

/** `{ rev }` e nada mais, `rev` inteiro ≥ 1. Qualquer outra coisa → `null` (400). */
function lerRev(bruto: string): number | null {
  if (Buffer.byteLength(bruto, "utf8") > CORPO_MAX) return null;
  let corpo: unknown;
  try {
    corpo = JSON.parse(bruto);
  } catch {
    return null;
  }
  if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) return null;
  const chaves = Object.keys(corpo);
  const rev = (corpo as { rev?: unknown }).rev;
  if (chaves.length !== 1 || chaves[0] !== "rev" || !Number.isInteger(rev) || (rev as number) < 1) return null;
  return rev as number;
}

/**
 * POST /api/chat-do-site/[id]/publicar — grava o rascunho salvo como versão nova (`chat_publicar`, PR 1).
 * O rascunho é o que está no banco: a tela salva antes de publicar. `rev` velho → 409; pendência de erro do
 * roteiro ou dos ajustes → 422 com a lista; rascunho igual à versão no ar → 200 com `nova: false`, sem
 * gravar. Versão nova → `esquecerChat`: a visita vê a versão nova em até 60 s nas outras instâncias (PR 3).
 */
export async function POST(req: Request, { params }: Contexto): Promise<Response> {
  const loja = await lojaDoChatNoPainel(req, "editar");
  if (loja instanceof Response) return loja;
  const { tenantId } = loja;
  const { id } = await params;
  if (!idDoChat(id)) return naoAchou();
  const limitado = await limiteDaLoja("chat-publicar", tenantId, PUBLICAR_POR_MINUTO);
  if (limitado) return limitado;

  const rev = lerRev(await req.text());
  if (rev === null) return recusa("Pedido inválido.", 400, { campo: "rev" });

  try {
    const r = await publicarChat(tenantId, id, rev, loja.userId);
    if (r.tipo === "nao_encontrado") return naoAchou();
    if (r.tipo === "rev") return recusa(TEXTO_DO_ERRO_DO_CHAT.rev, 409, { code: "rev" });
    if (r.tipo === "pendencias") {
      return resposta({ error: TEXTO_DO_PUBLICAR.pendencias, code: "pendencias", pendencias: r.pendencias } satisfies ErroDoPublicar, 422);
    }
    if (r.nova) esquecerChat(r.publicId);
    return resposta({ versao: r.versao, rev: r.rev, nova: r.nova } satisfies RespostaDoPublicar, 200);
  } catch (e) {
    return falhou("api/chat-do-site/[id]/publicar", tenantId, e, "Não deu pra publicar o chat.");
  }
}
```

- [ ] **Step 4: Rodar e ver passar**

Rodar `src/app/api/chat-do-site/[id]/publicar/route.test.ts`. Expected: 7 testes, PASS. Se o primeiro teste falhar em `pelaEntradaPublica().length === 1`, ler como `chatPublicado` do PR 3 consulta (`select` e filtros) e ajustar o mundo falso à consulta de verdade, não a rota: o teste do `PATCH` do PR 7 usa o mesmo mecanismo.

- [ ] **Step 5: Commit**

```powershell
git add "apps/web/src/app/api/chat-do-site/[id]/publicar"
git commit -m "feat(chat): publish route with rev lock, 422 pendencies and cache invalidation"
```

### Task 5: `POST /api/chat-do-site/[id]/teste`

**Files:**
- Create: `apps/web/src/app/api/chat-do-site/[id]/teste/route.ts`
- Test: `apps/web/src/app/api/chat-do-site/[id]/teste/route.test.ts`

**Interfaces:**
- Consome: `lojaDoChatNoPainel`, `idDoChat`, `recusa`, `resposta`, `falhou`, `limiteDaLoja` (PR 7); `chatDaLoja` (PR 7); `assinarToken`, `VALIDADE_DO_TOKEN_DE_TESTE_MS` (`lib/chat/token.ts`, PR 3); `getPublicSiteUrl` (`lib/brand.ts`); `RespostaDoTeste` (Task 2); no teste, `lerToken`.
- Produz: `POST /api/chat-do-site/[id]/teste` → `200 { url }`.

O documento de teste (PR 4) desenha o **rascunho salvo** (`chatParaTeste`), com `cache-control: private, no-store`; a conversa (PR 5) não lê nem grava `sessionStorage`/`localStorage` e mostra `Conversa de teste: nada é gravado.`; as rotas públicas (PR 3) não gravam com token de teste. Esta rota só lê o chat (para o 404 de outra loja e o id público) e assina o token: nada vai para o banco. A origem é sempre `getPublicSiteUrl()` (o `www`), nunca o `Host` do pedido (Global Constraints). `POST` e não `GET`: o token não fica em log de acesso nem em cache.

- [ ] **Step 1: Escrever o teste**

```ts
// apps/web/src/app/api/chat-do-site/[id]/teste/route.test.ts
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { MENSAGEM_BLOQUEIO } from "@/lib/auth/modulos";
import { getPublicSiteUrl } from "@/lib/brand";
import { MODELOS } from "@/lib/chat/modelos";
import { lerToken } from "@/lib/chat/token";
import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { POST } from "./route";

/** O link da conversa de teste contra um PostgREST de mentira. Dados inventados. */

const chamadas: Chamada[] = [];
let papel = "owner";
let tabelas: Record<string, Resposta> = {};
const mundo = servirRastreio({ chamadas, papel: () => papel, tabelas: () => tabelas });

const CHAT = "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a";
const PUBLICO = "gw_abcdefgh12345678";
const LINHA = {
  id: CHAT,
  public_id: PUBLICO,
  name: "Chat da Loja Exemplo",
  status: "draft",
  draft: MODELOS[2].roteiro,
  published_version: null,
  appearance: {},
  settings: {},
  allowed_domains: [],
  campaign_id: null,
  rev: 1,
  created_at: "2026-12-01T12:00:00.000Z",
  updated_at: "2026-12-01T12:00:00.000Z",
};

beforeEach(() => {
  chamadas.length = 0;
  papel = "owner";
  tabelas = {
    "GET /rest/v1/tenant_settings": [{ chat_enabled: true }],
    "GET /rest/v1/chat_flows": (c: Chamada) => ({
      status: 200,
      corpo: c.url.searchParams.get("tenant_id") === "eq.loja-b" && c.url.searchParams.get("id") === `eq.${CHAT}` ? [LINHA] : [],
    }),
  };
});

const pedir = (o: { id?: string; loja?: string } = {}) =>
  POST(
    new Request(`http://app.girumo.test/api/chat-do-site/${o.id ?? CHAT}/teste`, {
      method: "POST",
      headers: { authorization: "Bearer token-falso", "x-tenant-id": o.loja ?? "loja-b" },
    }),
    { params: Promise.resolve({ id: o.id ?? CHAT }) },
  );

test("devolve o link do www com token de teste de 30 min, sem gravar nada", async () => {
  const antes = Date.now();
  const r = await pedir();
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  const { url } = (await r.json()) as { url: string };
  const u = new URL(url);
  assert.equal(`${u.origin}${u.pathname}`, `${getPublicSiteUrl()}/chat/${PUBLICO}`);
  assert.doesNotMatch(url, /app\.girumo/);
  const token = u.searchParams.get("teste") ?? "";
  assert.deepEqual(lerToken(token), { chat: PUBLICO, versao: 0, teste: true });
  assert.ok(lerToken(token, new Date(antes + 29 * 60_000)), "vale por 29 min");
  assert.equal(lerToken(token, new Date(Date.now() + 31 * 60_000)), null, "venceu em 31 min");
  assert.deepEqual(mundo.escritas(), []);
});

test("chat de outra loja e id fora do formato → 404 sem link", async () => {
  const outra = await pedir({ loja: "loja-c" });
  assert.equal(outra.status, 404);
  assert.deepEqual(await outra.json(), { error: "Chat não encontrado." });
  assert.equal((await pedir({ id: "nao-e-uuid" })).status, 404);
});

test("operador pede o link; vendedora leva o 403 do mapa", async () => {
  papel = "operator";
  assert.equal((await pedir()).status, 200);
  papel = "seller";
  const r = await pedir();
  assert.equal(r.status, 403);
  assert.equal(await r.text(), MENSAGEM_BLOQUEIO);
});
```

- [ ] **Step 2: Rodar e ver falhar**

Rodar `src/app/api/chat-do-site/[id]/teste/route.test.ts`. Expected: FAIL, `Cannot find module './route'`.

- [ ] **Step 3: Implementar**

```ts
// apps/web/src/app/api/chat-do-site/[id]/teste/route.ts
import { getPublicSiteUrl } from "@/lib/brand";
import { TEXTO_DO_ERRO_DO_CHAT } from "@/lib/chat/painel";
import { falhou, idDoChat, limiteDaLoja, lojaDoChatNoPainel, recusa, resposta } from "@/lib/chat/painel-api";
import type { RespostaDoTeste } from "@/lib/chat/publicar";
import { assinarToken, VALIDADE_DO_TOKEN_DE_TESTE_MS } from "@/lib/chat/token";
import { chatDaLoja } from "@/lib/stores/chat-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Contexto = { params: Promise<{ id: string }> };

const TESTES_POR_MINUTO = 30;

/**
 * POST /api/chat-do-site/[id]/teste — o link da conversa de teste: o documento do chat no `www` com um token
 * `teste: true` de 30 min (PR 3). O documento desenha o rascunho salvo e as rotas públicas não gravam nada
 * com esse token. Esta rota só lê: nenhuma linha muda.
 */
export async function POST(req: Request, { params }: Contexto): Promise<Response> {
  const loja = await lojaDoChatNoPainel(req, "ler");
  if (loja instanceof Response) return loja;
  const { tenantId } = loja;
  const { id } = await params;
  if (!idDoChat(id)) return recusa(TEXTO_DO_ERRO_DO_CHAT.naoEncontrado, 404);
  const limitado = await limiteDaLoja("chat-teste", tenantId, TESTES_POR_MINUTO);
  if (limitado) return limitado;

  try {
    const chat = await chatDaLoja(tenantId, id);
    if (!chat) return recusa(TEXTO_DO_ERRO_DO_CHAT.naoEncontrado, 404);
    const token = assinarToken({
      chat: chat.publicId,
      versao: 0,
      teste: true,
      validade: new Date(Date.now() + VALIDADE_DO_TOKEN_DE_TESTE_MS),
    });
    const url = `${getPublicSiteUrl()}/chat/${chat.publicId}?teste=${encodeURIComponent(token)}`;
    return resposta({ url } satisfies RespostaDoTeste, 200);
  } catch (e) {
    return falhou("api/chat-do-site/[id]/teste", tenantId, e, "Não deu pra abrir a conversa de teste.");
  }
}
```

- [ ] **Step 4: Rodar e ver passar**

Rodar `src/app/api/chat-do-site/[id]/teste/route.test.ts`. Expected: 3 testes, PASS.

- [ ] **Step 5: Commit**

```powershell
git add "apps/web/src/app/api/chat-do-site/[id]/teste"
git commit -m "feat(chat): test conversation link with a 30 min test token"
```

### Task 6: Contrato, gate e PR da Parte 1

**Files:**
- Modify: `apps/web/system/API_CONTRACTS.md`
- Modify: `apps/web/system/NEXT.md`

**Interfaces:**
- Produz: o contrato das duas rotas (a Parte 2 trata como somente leitura).

- [ ] **Step 1: Contrato**

No fim de `apps/web/system/API_CONTRACTS.md`, depois da seção do PR 7:

````markdown
## Chat do site — publicar e conversa de teste (PR 8) — 07/12/2026

Mesma guarda e mesmos erros das rotas do PR 7 (`lojaDoChatNoPainel`: 403 da vendedora, 403 `chat_disabled`, 404
`{ error: "Chat não encontrado." }` para id fora do formato, inexistente ou de outra loja). Respostas `no-store`.
Tipos em `lib/chat/publicar.ts`.

- `POST /api/chat-do-site/[id]/publicar` `{ rev }` (estrito, até 1 KB; escrever: `campaign:edit`) → `200 { versao,
  rev, nova }`. Publica o rascunho **salvo** (a tela salva antes). `nova: false` = o rascunho é igual à versão no
  ar: nada gravado, `versao` e `rev` são os de agora.
  - `422 { error, code: "pendencias", pendencias: Pendencia[] }`: pendência de nível `erro` do roteiro
    (`pendenciasDoRoteiro`) ou dos ajustes (`destino-whatsapp`, `destino-grupo`); `sem-site` é aviso e não barra.
  - `409 { code: "rev" }`: outra pessoa salvou. `400 { campo: "rev" }`: corpo fora do formato. `429` acima de 10/min
    por loja.
  - Versão nova chama `esquecerChat(publicId)`.
- `POST /api/chat-do-site/[id]/teste` (sem corpo; ler) → `200 { url }`, com `url =
  https://www.girumo.com.br/chat/<publicId>?teste=<token>` (origem de `getPublicSiteUrl()`), token `teste: true`
  de 30 min (PR 3). Abre o rascunho salvo; nada é gravado. `429` acima de 30/min por loja.
````

- [ ] **Step 2: Handoff**

No fim de `apps/web/system/NEXT.md`:

````markdown
## HANDOFF → Frontend+UI: Chat do site, aba Roteiro (PR 8, Parte 2) — 07/12/2026

Contrato em `API_CONTRACTS.md`, seção "Chat do site — publicar e conversa de teste (PR 8)". O núcleo da tela é
`lib/chat/lista.ts` (grafo ↔ lista e as edições) e `lib/chat/publicar.ts` (pendências ao vivo). A Parte 2 do plano
`docs/superpowers/plans/2026-12-06-chat-do-site-pr8-editor.md` troca `components/painel/chat/aba-roteiro.tsx` e
acrescenta "Testar conversa" e "Publicar alterações" em `AcoesDoChat`.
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

Expected: tudo verde.

- [ ] **Step 4: Commit e PR**

```powershell
git add apps/web/system/API_CONTRACTS.md apps/web/system/NEXT.md
git commit -m "docs(chat): publish and test conversation contract, frontend handoff"
git push -u origin feat/chat-pr8-editor-p1
gh pr create --base main --title "feat(chat): site chat editor, part 1 (list model, publish and test routes)" --body-file -
```

Corpo do PR (pelo stdin do `gh`):

```markdown
Chat do site, PR 8, Parte 1 (plano `docs/superpowers/plans/2026-12-06-chat-do-site-pr8-editor.md`).

- `lib/chat/lista.ts`: o roteiro em lista (blocos, opção que segue ou para num final, regra no fim) e todas as edições por ida e volta grafo → lista → grafo. Teste de propriedade: nenhuma edição cria aresta solta, sobrando ou ciclo nos três modelos.
- `lib/chat/publicar.ts`: pendências dos ajustes (destino sem número ou sem link de grupo, nenhum site) e comparação do rascunho com a versão no ar.
- `publicarChat` em `lib/stores/chat-flows.ts`: `rev` conferido antes da RPC `chat_publicar`, 422 com pendência, nenhuma versão nova quando nada mudou. Tudo com `tenant_id`.
- `POST /api/chat-do-site/[id]/publicar` e `POST /api/chat-do-site/[id]/teste` (token de teste de 30 min, link sempre no `www`). 404 para chat de outra loja.
- Contrato em `apps/web/system/API_CONTRACTS.md`.

Sem tela nesta parte: a Parte 2 troca a aba Roteiro.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
```

- [ ] **Step 5: Fechar**

CI verde → mergear → apagar a branch (CLAUDE.md, "Regra de PR"). Card `chat-do-site` em prod: reescrever o `blocker` (o card continua `em_construcao`):

```sql
update public.board_features set blocker = 'PR 8 Parte 1 em main (publicar e teste). Falta a Parte 2 (aba Roteiro), o PR 9 e o PR 10.' where key = 'chat-do-site';
```

---

## Parte 2 — A aba Roteiro

Lane Frontend+UI: ler `apps/web/docs/context/frontend-ui.md`. Antes de começar, o bloco "Antes da Parte 2" de "Antes de começar".

### Task 7: A aba Roteiro (lista, finais, prévia, resumo e pendências)

**Files:**
- Create: `apps/web/src/components/painel/chat/roteiro-blocos.tsx`
- Create: `apps/web/src/components/painel/chat/roteiro-finais.tsx`
- Create: `apps/web/src/components/painel/chat/roteiro-lateral.tsx`
- Modify (troca o conteúdo): `apps/web/src/components/painel/chat/aba-roteiro.tsx`
- Test: `apps/web/src/components/painel/chat/aba-roteiro.test.ts`

**Interfaces:**
- Consome: tudo de `lib/chat/lista.ts` (Task 1); `pendenciasParaPublicar` (Task 2); `LIMITES` (PR 2); `PropsDaAba` (`abas.tsx`, PR 7); `EditorDoChat` com `edicao`, `salvo`, `mudar`, `erro`, `limparErro` (PR 7). No teste, `edicaoDe` (PR 7), `MODELOS`, `AJUSTES_PADRAO`, `APARENCIA_PADRAO` (PR 2).
- Produz: `AbaRoteiro({ editor }: PropsDaAba)` (mesmo nome e forma do PR 7); `TelaDoRoteiro({ editor, aberto, aoAbrir })` (pura, testável); `ListaDeBlocos`, `FormularioDoBloco`, `ESTILO` (`roteiro-blocos.tsx`); `FinaisDoRoteiro`, `TEXTO_DO_DESTINO` (`roteiro-finais.tsx`); `PreviaDoBloco`, `ResumoDoRoteiro`, `PendenciasDoRoteiro` (`roteiro-lateral.tsx`); `noDoErro(rascunho, campo)` (`aba-roteiro.tsx`).

Estrutura e textos (mockup `Editor-lista`, só o que é da fase 1; o nome da loja e o domínio do mockup ficam de fora):

- Topo da aba: campo `Nome do chat` (o PR 7 deixou a edição do nome para esta aba); alternador `Lista` | `Árvore` com o selo `fase 2` (Árvore desligada); a frase `As perguntas saem na ordem. Em cada opção você escolhe: segue, ou para aqui num final.`. Chat já publicado: `No ar: versão {n}. O que você mudar aqui só vale para quem abrir o chat depois de Publicar alterações.`.
- Lista numerada de blocos. Cartão fechado: número, `Mensagem` / `Campo · nome` / `Campo · WhatsApp` / `Pergunta`, o texto do bloco e o resumo (`resumoDoBloco`: `só texto`, `guarda em Nome`, `5 opções · 4 seguem · 1 para aqui`, `4 opções · todas seguem`, `só para quem passou`, `guarda em E-mail · dá para pular`).
- Cartão aberto, pergunta: `O que o chat pergunta`; `Opções e para onde cada uma leva`, cada opção com o texto (`Texto da opção {k}`), o destino (`Para onde vai a opção {k}`: `Segue para a próxima` ou `Para aqui → {nome do final}`), o selo `Desqualifica` quando para, e `Remover opção {k}`; `Adicionar opção`; `Nome no resumo da vendedora`.
- Cartão aberto, campo: `Tipo do campo` (nome, WhatsApp, e-mail, texto livre), `O que o chat pede`, `Nome no resumo da vendedora`, caixa `Pode pular` com `A pessoa pode tocar em Pular e seguir sem responder.` (nunca em `whatsapp`; no `whatsapp`: `O WhatsApp não dá para pular: sem ele não existe lead.`).
- Cartão aberto, mensagem: `Texto da mensagem`.
- Rodapé do cartão aberto: `Subir`, `Descer`, `Apagar bloco`, `Adicionar bloco depois deste`. No fim da lista: `Adicionar bloco`, que abre `Mensagem`, `Pergunta` e `Campo`.
- `Finais` com `Novo final`. A regra, só de leitura: `Regra` + `textoDasRegras` + `Editar a regra chega na fase 2.` + `Tirar a regra`. Cada final: selo `Qualificado`/`Desqualificado`, nome, descrição (qualificado: o texto do destino + `Etiqueta {tag}.`; desqualificado: o texto do final + `Botão: {rótulo}.`) e `Editar`. Edição: `Nome do final` (desqualificado: `Motivo (aparece nos relatórios)`), `O que o chat diz no final`, qualificado `Etiqueta` e `Código`, desqualificado `Texto do botão` e `Endereço do botão`, e `Apagar final` só quando nada usa o final.
- Coluna lateral: `Prévia do bloco {n}` (topo com as iniciais, o nome e `{linha} · pergunta {k} de {total}`; o texto do bloco; as opções; no campo, a caixa de texto, o aviso do número ou do e-mail e o `Pular` quando dá para pular); sem bloco aberto: `Abra um bloco para ver como ele aparece.`. `Resumo do roteiro`: `Perguntas`, `Campos ({lista})`, `Respostas que param a conversa`, `Finais` (`{qualificados} + {desqualificados}`) e, quando o WhatsApp vem depois de toda resposta que para, `O WhatsApp é pedido só depois da última pergunta. Quem para antes não deixa contato e não conta como lead.`. `Pendências`: `Nada pendente. Dá para publicar.` ou a lista (`Falta` / `Atenção`), com `Ver bloco` e, no `se-orfao`, `Tirar a regra`.
- Roteiro que não cabe em lista: `Este roteiro tem caminhos que se separam e voltam a se juntar. Ele só abre no editor em árvore, que chega na fase 2.`.

As pendências da tela são as do que está sendo editado (`pendenciasParaPublicar(editor.edicao)`), ao vivo; `editor.pendencias` (do último `GET`) não é usado aqui. Erro de campo do `PATCH` (`rascunho.nodes.{i}.…`) abre o bloco `i` e o marca; qualquer mudança no roteiro chama `limparErro()`.

- [ ] **Step 1: Escrever o teste**

```ts
// apps/web/src/components/painel/chat/aba-roteiro.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { edicaoDe } from "@/lib/chat/editor";
import { MODELOS } from "@/lib/chat/modelos";
import type { ChatDoPainel } from "@/lib/chat/painel";
import { AJUSTES_PADRAO, APARENCIA_PADRAO } from "@/lib/chat/schema";
import type { ChatFlow } from "@/lib/chat/tipos";

import { noDoErro, TelaDoRoteiro } from "./aba-roteiro";
import type { EditorDoChat } from "./use-editor-do-chat";

const noop = () => {};
const sim = async () => true;

// Dados fictícios: nada da loja-piloto (repo público).
const atacado = (): ChatFlow => JSON.parse(JSON.stringify(MODELOS[0].roteiro));
const chat = (rascunho: ChatFlow, over: Partial<ChatDoPainel> = {}): ChatDoPainel => ({
  id: "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a",
  publicId: "gw_abcdefgh12345678",
  nome: "Chat da Loja Exemplo",
  situacao: "published",
  versaoPublicada: 2,
  rev: 3,
  rascunho,
  aparencia: APARENCIA_PADRAO,
  ajustes: AJUSTES_PADRAO,
  dominios: ["loja-exemplo.com.br"],
  campaignId: null,
  criadoEm: "2026-12-01T12:00:00.000Z",
  atualizadoEm: "2026-12-01T12:00:00.000Z",
  ...over,
});

function editor(c: ChatDoPainel, over: Partial<EditorDoChat> = {}): EditorDoChat {
  return {
    carga: "ok",
    salvo: c,
    edicao: edicaoDe(c),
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

const tela = (e: EditorDoChat, aberto: string | null = null) =>
  renderToStaticMarkup(createElement(TelaDoRoteiro, { editor: e, aberto, aoAbrir: noop }));

test("lista numerada com rótulo e resumo de cada bloco; alternador com a Árvore desligada", () => {
  const h = tela(editor(chat(atacado())));
  assert.match(h, /As perguntas saem na ordem\. Em cada opção você escolhe: segue, ou para aqui num final\./);
  assert.match(h, /No ar: versão 2\./);
  assert.match(h, /value="Chat da Loja Exemplo"/);
  assert.match(h, /aria-pressed="true"[^>]*>Lista<\/button>/);
  assert.match(h, /disabled=""[^>]*>Árvore <span[^>]*>fase 2<\/span><\/button>/);
  for (const texto of ["Mensagem", "Campo · nome", "Campo · WhatsApp", "Campo · e-mail", "só texto", "guarda em Nome", "5 opções · 4 seguem · 1 para aqui", "4 opções · todas seguem", "só para quem passou", "guarda em E-mail · dá para pular"]) {
    assert.ok(h.includes(texto), texto);
  }
  assert.equal((h.match(/<li /g) ?? []).length >= 9, true);
  assert.match(h, />Adicionar bloco<\/button>/);
});

test("pergunta aberta: texto, opções com destino, Desqualifica e o rótulo do resumo", () => {
  const h = tela(editor(chat(atacado())), "uso");
  assert.match(h, /O que o chat pergunta/);
  assert.match(h, /value="Você compra pra quê\?"/);
  assert.match(h, /aria-label="Texto da opção 5"[^>]*value="É pra minha família"/);
  assert.match(h, /<option value="fim_familia" selected="">Para aqui → Só pra família<\/option>/);
  assert.equal((h.match(/>Desqualifica</g) ?? []).length, 1);
  assert.match(h, />Adicionar opção<\/button>/);
  assert.match(h, /Nome no resumo da vendedora/);
  assert.match(h, /value="Pra quê"/);
  assert.match(h, /Prévia do bloco 3/);
  assert.match(h, /Atendimento · pergunta 1 de 5/);
  assert.match(h, />Apagar bloco<\/button>/);
});

test("campo aberto: Pode pular só fora do WhatsApp", () => {
  const email = tela(editor(chat(atacado())), "email");
  assert.match(email, /type="checkbox"[^>]*checked=""/);
  assert.match(email, /Pode pular/);
  assert.match(email, /Seu e-mail é só pra achar o seu cadastro na hora do pedido\./);
  const zap = tela(editor(chat(atacado())), "zap");
  assert.doesNotMatch(zap, /Pode pular/);
  assert.match(zap, /O WhatsApp não dá para pular: sem ele não existe lead\./);
  assert.match(zap, /Seu número vai só pra vendedora te chamar\./);
});

test("finais, a regra só de leitura e o resumo do roteiro", () => {
  const h = tela(editor(chat(atacado())));
  assert.match(h, /Finais/);
  assert.match(h, />Novo final<\/button>/);
  assert.match(h, /Etiqueta quente quando “Quando” = Essa semana e \(/);
  assert.match(h, /Editar a regra chega na fase 2\./);
  assert.match(h, />Tirar a regra<\/button>/);
  for (const nome of ["Lead quente", "Lead morno", "Só pra família", "Verba abaixo do mínimo", "Só pesquisando"]) assert.ok(h.includes(nome), nome);
  assert.match(h, /Mostra o texto do final e o horário de atendimento\. Etiqueta quente\./);
  assert.match(h, /Resumo do roteiro/);
  assert.match(h, /Campos \(nome, WhatsApp, e-mail\)/);
  assert.match(h, /2 \+ 3/);
  assert.match(h, /O WhatsApp é pedido só depois da última pergunta\./);
  assert.match(h, /Nada pendente\. Dá para publicar\./);
  assert.match(h, /Abra um bloco para ver como ele aparece\./);
});

test("pendências ao vivo: destino sem número e regra órfã com Tirar a regra", () => {
  const semQuando = atacado();
  semQuando.nodes = semQuando.nodes.filter((n) => n.id !== "quando");
  semQuando.edges = semQuando.edges
    .filter((a) => a.from !== "quando")
    .map((a) => (a.to === "quando" ? { ...a, to: "zap" } : a));
  const c = chat(semQuando, { ajustes: { ...AJUSTES_PADRAO, destino: { tipo: "whatsapp", numero: "" } } });
  const h = tela(editor(c));
  assert.match(h, /Falta o número do WhatsApp da vendedora \(aba Instalar\)\./);
  assert.match(h, /A regra olha a resposta de uma pergunta que não existe mais\./);
  assert.equal((h.match(/>Tirar a regra<\/button>/g) ?? []).length, 2);
});

test("roteiro fora da lista: só a árvore abre", () => {
  const separa = atacado();
  separa.edges = separa.edges.map((a) => (a.from === "uso" && a.out === "loja" ? { ...a, to: "verba" } : a));
  const h = tela(editor(chat(separa)));
  assert.match(h, /Ele só abre no editor em árvore, que chega na fase 2\./);
  assert.doesNotMatch(h, />Adicionar bloco<\/button>/);
});

test("noDoErro: o caminho do PATCH vira o id do bloco", () => {
  const r = atacado();
  assert.equal(noDoErro(r, "rascunho.nodes.2.text"), "uso");
  assert.equal(noDoErro(r, "rascunho.nodes.99.text"), null);
  assert.equal(noDoErro(r, "nome"), null);
  assert.equal(noDoErro(r, null), null);
});
```

- [ ] **Step 2: Rodar e ver falhar**

Rodar `src/components/painel/chat/aba-roteiro.test.ts`. Expected: FAIL, `noDoErro`/`TelaDoRoteiro` não exportados por `./aba-roteiro` (a aba vazia do PR 7 só exporta `AbaRoteiro`).

- [ ] **Step 3: Os blocos**

```tsx
// apps/web/src/components/painel/chat/roteiro-blocos.tsx
"use client";

import React, { useState } from "react";

import {
  adicionarOpcao,
  destinoDaOpcao,
  editarBloco,
  editarOpcao,
  inserirBloco,
  moverBloco,
  mudarDestino,
  podeRemoverOpcao,
  quantasSeguem,
  removerBloco,
  removerOpcao,
  resumoDoBloco,
  ROTULO_DO_CAMPO,
  rotuloDoBloco,
  type BlocoDaLista,
  type ListaDoRoteiro,
  type TipoDeBloco,
} from "@/lib/chat/lista";
import { LIMITES } from "@/lib/chat/schema";
import type { ChatFlow, TipoDeCampo } from "@/lib/chat/tipos";
import { cn } from "@/lib/utils";

const FOCO = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500";

/** As classes da aba Roteiro (as mesmas da casca do PR 7 e das abas do Link da bio). */
export const ESTILO = {
  foco: FOCO,
  campo:
    "min-h-11 w-full rounded-lg border border-line-200 bg-paper-0 px-3 py-2.5 text-[16px] leading-snug text-volt-950 aria-invalid:border-danger-700 focus-visible:outline-2 focus-visible:outline-cobalt-500",
  rotulo: "text-15 font-semibold text-volt-950",
  ajuda: "text-13 text-slate-600",
  cartao: "pn-card rounded-xl",
  titulo: "font-brand text-15 font-bold text-volt-950",
  secundario: `inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-line-200 bg-paper-0 px-4 text-15 font-semibold text-volt-950 transition-colors hover:border-slate-600 disabled:cursor-not-allowed disabled:opacity-45 ${FOCO}`,
  fantasma: `inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-lg px-3 text-15 font-semibold text-slate-600 transition-colors hover:text-volt-950 disabled:cursor-not-allowed disabled:opacity-45 ${FOCO}`,
} as const;

/** Muda o roteiro da edição. Recebe a edição de agora e devolve a nova (as funções de `lista.ts`). */
export type MudarRoteiro = (f: (r: ChatFlow) => ChatFlow) => void;

const TIPOS_DE_CAMPO: TipoDeCampo[] = ["nome", "whatsapp", "email", "texto"];
const ROTULO_DO_TIPO_NOVO: Record<TipoDeBloco, string> = { mensagem: "Mensagem", pergunta: "Pergunta", campo: "Campo" };

/** "Adicionar bloco": abre as três escolhas e insere depois de `depoisDe` (`null` = no começo). */
export function AdicionarBloco({
  rotulo,
  depoisDe,
  mudarRoteiro,
  aoAbrir,
  roteiro,
}: {
  rotulo: string;
  depoisDe: string | null;
  mudarRoteiro: MudarRoteiro;
  aoAbrir: (id: string) => void;
  roteiro: ChatFlow;
}) {
  const [escolhendo, setEscolhendo] = useState(false);
  const podeInserir = roteiro.nodes.length < LIMITES.nos;
  function inserir(tipo: TipoDeBloco) {
    // O id é determinístico: o mesmo cálculo aqui e dentro de `mudar` dá o mesmo bloco.
    const novo = inserirBloco(roteiro, depoisDe, tipo);
    if (!novo) return;
    mudarRoteiro((r) => inserirBloco(r, depoisDe, tipo)?.roteiro ?? r);
    setEscolhendo(false);
    aoAbrir(novo.id);
  }
  if (!escolhendo) {
    return (
      <button type="button" onClick={() => setEscolhendo(true)} disabled={!podeInserir} className={ESTILO.secundario}>
        {rotulo}
      </button>
    );
  }
  return (
    <div role="group" aria-label="Tipo do bloco novo" className="flex flex-wrap items-center gap-2">
      {(["mensagem", "pergunta", "campo"] as const).map((tipo) => (
        <button key={tipo} type="button" onClick={() => inserir(tipo)} className={ESTILO.secundario}>
          {ROTULO_DO_TIPO_NOVO[tipo]}
        </button>
      ))}
      <button type="button" onClick={() => setEscolhendo(false)} className={ESTILO.fantasma}>
        Cancelar
      </button>
    </div>
  );
}

function OpcoesDaPergunta({ bloco, lista, mudarRoteiro }: { bloco: BlocoDaLista; lista: ListaDoRoteiro; mudarRoteiro: MudarRoteiro }) {
  const no = bloco.no;
  if (no.type !== "pergunta") return null;
  const paradas = lista.finais.filter((f) => f.result === "desqualificado");
  const seguem = quantasSeguem(bloco);
  return (
    <fieldset className="grid gap-2.5">
      <legend className={ESTILO.rotulo}>Opções e para onde cada uma leva</legend>
      <ol className="grid gap-2">
        {no.options.map((o, i) => {
          const destino = destinoDaOpcao(bloco, o.id);
          const k = i + 1;
          return (
            <li key={o.id} className="grid gap-2 rounded-lg border border-line-200 p-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center">
              <input
                aria-label={`Texto da opção ${k}`}
                value={o.text}
                maxLength={LIMITES.textoDaOpcao}
                onChange={(e) => {
                  const texto = e.target.value;
                  mudarRoteiro((r) => editarOpcao(r, no.id, o.id, texto));
                }}
                className={ESTILO.campo}
              />
              <div className="flex items-center gap-2">
                <select
                  aria-label={`Para onde vai a opção ${k}`}
                  value={destino ?? ""}
                  onChange={(e) => {
                    const fim = e.target.value || null;
                    mudarRoteiro((r) => mudarDestino(r, no.id, o.id, fim));
                  }}
                  className={ESTILO.campo}
                >
                  <option value="">Segue para a próxima</option>
                  {paradas.map((f) => (
                    <option key={f.id} value={f.id} disabled={destino === null && seguem <= 1}>
                      {`Para aqui → ${f.name}`}
                    </option>
                  ))}
                </select>
                {destino !== null && <span className="pn-chip flex-none bg-danger-700/10 text-danger-700">Desqualifica</span>}
              </div>
              <button
                type="button"
                aria-label={`Remover opção ${k}`}
                disabled={!podeRemoverOpcao(bloco, o.id)}
                onClick={() => mudarRoteiro((r) => removerOpcao(r, no.id, o.id))}
                className={ESTILO.fantasma}
              >
                <span aria-hidden="true">✕</span>
              </button>
            </li>
          );
        })}
      </ol>
      <button
        type="button"
        onClick={() => mudarRoteiro((r) => adicionarOpcao(r, no.id))}
        disabled={no.options.length >= LIMITES.opcoes}
        className={cn(ESTILO.secundario, "justify-self-start")}
      >
        Adicionar opção
      </button>
    </fieldset>
  );
}

/** O formulário do bloco aberto: muda pelo `mudarRoteiro`, nunca na edição direto. */
export function FormularioDoBloco({ bloco, lista, mudarRoteiro }: { bloco: BlocoDaLista; lista: ListaDoRoteiro; mudarRoteiro: MudarRoteiro }) {
  const no = bloco.no;
  const id = no.id;
  const rotuloDoTexto = no.type === "mensagem" ? "Texto da mensagem" : no.type === "pergunta" ? "O que o chat pergunta" : "O que o chat pede";
  return (
    <div className="grid gap-4">
      {no.type === "campo" && (
        <label className="grid gap-1.5">
          <span className={ESTILO.rotulo}>Tipo do campo</span>
          <select
            value={no.field}
            onChange={(e) => {
              const field = e.target.value as TipoDeCampo;
              mudarRoteiro((r) => editarBloco(r, id, { field }));
            }}
            className={ESTILO.campo}
          >
            {TIPOS_DE_CAMPO.map((t) => (
              <option key={t} value={t}>
                {ROTULO_DO_CAMPO[t]}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="grid gap-1.5">
        <span className={ESTILO.rotulo}>{rotuloDoTexto}</span>
        {no.type === "pergunta" ? (
          <input
            value={no.text}
            maxLength={LIMITES.textoDoNo}
            onChange={(e) => {
              const text = e.target.value;
              mudarRoteiro((r) => editarBloco(r, id, { text }));
            }}
            className={ESTILO.campo}
          />
        ) : (
          <textarea
            value={no.text}
            rows={3}
            maxLength={LIMITES.textoDoNo}
            onChange={(e) => {
              const text = e.target.value;
              mudarRoteiro((r) => editarBloco(r, id, { text }));
            }}
            className={ESTILO.campo}
          />
        )}
      </label>
      {no.type === "pergunta" && <OpcoesDaPergunta bloco={bloco} lista={lista} mudarRoteiro={mudarRoteiro} />}
      {no.type !== "mensagem" && (
        <label className="grid gap-1.5">
          <span className={ESTILO.rotulo}>Nome no resumo da vendedora</span>
          <input
            value={no.label}
            maxLength={LIMITES.label}
            onChange={(e) => {
              const label = e.target.value;
              mudarRoteiro((r) => editarBloco(r, id, { label }));
            }}
            className={ESTILO.campo}
          />
        </label>
      )}
      {no.type === "campo" &&
        (no.field === "whatsapp" ? (
          <p className={ESTILO.ajuda}>O WhatsApp não dá para pular: sem ele não existe lead.</p>
        ) : (
          <label className="flex items-start gap-2.5">
            <input
              type="checkbox"
              checked={no.opcional === true}
              onChange={(e) => {
                const opcional = e.target.checked;
                mudarRoteiro((r) => editarBloco(r, id, { opcional }));
              }}
              className="mt-1 h-5 w-5 flex-none accent-cobalt-500"
            />
            <span className="grid gap-0.5">
              <span className={ESTILO.rotulo}>Pode pular</span>
              <span className={ESTILO.ajuda}>A pessoa pode tocar em Pular e seguir sem responder.</span>
            </span>
          </label>
        ))}
    </div>
  );
}

/** A fila de blocos: cartões numerados, um aberto por vez, e "Adicionar bloco" no fim. */
export function ListaDeBlocos({
  lista,
  roteiro,
  aberto,
  aoAbrir,
  mudarRoteiro,
  comErro,
  textoDoErro,
}: {
  lista: ListaDoRoteiro;
  roteiro: ChatFlow;
  aberto: string | null;
  aoAbrir: (id: string | null) => void;
  mudarRoteiro: MudarRoteiro;
  /** Bloco que o último salvar recusou (`rascunho.nodes.{i}`). */
  comErro: string | null;
  textoDoErro: string | null;
}) {
  const ultimo = lista.blocos.length > 0 ? lista.blocos[lista.blocos.length - 1].no.id : null;
  return (
    <div className="grid gap-3">
      <ol className="grid gap-2.5">
        {lista.blocos.map((b, i) => {
          const id = b.no.id;
          const estaAberto = aberto === id;
          return (
            <li key={id} className={cn(ESTILO.cartao, "overflow-hidden", comErro === id && "ring-2 ring-danger-700")}>
              <button
                type="button"
                aria-expanded={estaAberto}
                aria-controls={`bloco-${id}`}
                onClick={() => aoAbrir(estaAberto ? null : id)}
                className={cn("flex w-full items-start gap-3 p-3.5 text-left lg:p-4", FOCO)}
              >
                <span aria-hidden="true" className="grid h-7 w-7 flex-none place-items-center rounded-full bg-canvas-100 text-13 font-bold text-volt-950">
                  {i + 1}
                </span>
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className="text-13 font-semibold uppercase tracking-wide text-slate-600">{rotuloDoBloco(b.no)}</span>
                  <span className="truncate text-15 text-volt-950">{b.no.text}</span>
                </span>
                <span className="flex-none text-13 text-slate-600">{resumoDoBloco(lista, id)}</span>
              </button>
              {estaAberto && (
                <div id={`bloco-${id}`} className="grid gap-4 border-t border-line-200 p-3.5 lg:p-4">
                  {comErro === id && textoDoErro && (
                    <p role="alert" className="text-13 font-medium text-danger-700">
                      {textoDoErro}
                    </p>
                  )}
                  <FormularioDoBloco bloco={b} lista={lista} mudarRoteiro={mudarRoteiro} />
                  <div className="flex flex-wrap items-center gap-2 border-t border-line-200 pt-3">
                    <button type="button" disabled={i === 0} onClick={() => mudarRoteiro((r) => moverBloco(r, id, -1))} className={ESTILO.fantasma}>
                      Subir
                    </button>
                    <button
                      type="button"
                      disabled={i === lista.blocos.length - 1}
                      onClick={() => mudarRoteiro((r) => moverBloco(r, id, 1))}
                      className={ESTILO.fantasma}
                    >
                      Descer
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        mudarRoteiro((r) => removerBloco(r, id));
                        aoAbrir(null);
                      }}
                      className={cn(ESTILO.fantasma, "text-danger-700 hover:text-danger-700")}
                    >
                      Apagar bloco
                    </button>
                    <span className="flex-1" />
                    <AdicionarBloco rotulo="Adicionar bloco depois deste" depoisDe={id} roteiro={roteiro} mudarRoteiro={mudarRoteiro} aoAbrir={aoAbrir} />
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <div>
        <AdicionarBloco rotulo="Adicionar bloco" depoisDe={ultimo} roteiro={roteiro} mudarRoteiro={mudarRoteiro} aoAbrir={aoAbrir} />
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Os finais**

```tsx
// apps/web/src/components/painel/chat/roteiro-finais.tsx
"use client";

import React, { useState } from "react";

import { editarFim, fimEmUso, novoFim, removerFim, textoDasRegras, tirarRegra, type ListaDoRoteiro } from "@/lib/chat/lista";
import { LIMITES } from "@/lib/chat/schema";
import type { ChatFlow, Destino, NoFim } from "@/lib/chat/tipos";
import { cn } from "@/lib/utils";

import { ESTILO, type MudarRoteiro } from "./roteiro-blocos";

/** O que acontece com quem passa, pelo destino do chat (aba Instalar, PR 9). */
export const TEXTO_DO_DESTINO: Record<Destino["tipo"], string> = {
  whatsapp: "Abre o WhatsApp da vendedora com o resumo já escrito.",
  grupo: "Leva para o grupo da campanha.",
  mensagem: "Mostra o texto do final e o horário de atendimento.",
};

function descricaoDoFim(f: NoFim, destino: Destino["tipo"]): string {
  if (f.result === "qualificado") return f.tag ? `${TEXTO_DO_DESTINO[destino]} Etiqueta ${f.tag}.` : TEXTO_DO_DESTINO[destino];
  return f.exit?.label ? `${f.text} Botão: ${f.exit.label}.` : f.text;
}

function FormularioDoFim({ fim, emUso, mudarRoteiro, aoFechar }: { fim: NoFim; emUso: boolean; mudarRoteiro: MudarRoteiro; aoFechar: () => void }) {
  const id = fim.id;
  const qualificado = fim.result === "qualificado";
  const botao = fim.exit ?? { label: "", url: "" };
  function mudarBotao(m: { label?: string; url?: string }) {
    const novo = { ...botao, ...m };
    mudarRoteiro((r) => editarFim(r, id, { exit: novo.label || novo.url ? novo : null }));
  }
  return (
    <div className="grid gap-4 border-t border-line-200 p-3.5 lg:p-4">
      <label className="grid gap-1.5">
        <span className={ESTILO.rotulo}>{qualificado ? "Nome do final" : "Motivo (aparece nos relatórios)"}</span>
        <input
          value={fim.name}
          maxLength={LIMITES.name}
          onChange={(e) => {
            const name = e.target.value;
            mudarRoteiro((r) => editarFim(r, id, { name }));
          }}
          className={ESTILO.campo}
        />
      </label>
      <label className="grid gap-1.5">
        <span className={ESTILO.rotulo}>O que o chat diz no final</span>
        <textarea
          value={fim.text}
          rows={3}
          maxLength={LIMITES.textoDoNo}
          onChange={(e) => {
            const text = e.target.value;
            mudarRoteiro((r) => editarFim(r, id, { text }));
          }}
          className={ESTILO.campo}
        />
        <span className={ESTILO.ajuda}>{"{nome} vira o primeiro nome da pessoa, se ela já disse."}</span>
      </label>
      {qualificado ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="grid gap-1.5">
            <span className={ESTILO.rotulo}>Etiqueta</span>
            <input
              value={fim.tag ?? ""}
              maxLength={LIMITES.tag}
              onChange={(e) => {
                const tag = e.target.value;
                mudarRoteiro((r) => editarFim(r, id, { tag }));
              }}
              className={ESTILO.campo}
            />
          </label>
          <label className="grid gap-1.5">
            <span className={ESTILO.rotulo}>Código</span>
            <input
              value={fim.code ?? ""}
              maxLength={LIMITES.code}
              onChange={(e) => {
                const code = e.target.value;
                mudarRoteiro((r) => editarFim(r, id, { code }));
              }}
              className={ESTILO.campo}
            />
          </label>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="grid gap-1.5">
            <span className={ESTILO.rotulo}>Texto do botão</span>
            <input value={botao.label} maxLength={LIMITES.rotuloDaSaida} onChange={(e) => mudarBotao({ label: e.target.value })} className={ESTILO.campo} />
          </label>
          <label className="grid gap-1.5">
            <span className={ESTILO.rotulo}>Endereço do botão</span>
            <input
              type="url"
              inputMode="url"
              placeholder="https://"
              value={botao.url}
              maxLength={LIMITES.url}
              onChange={(e) => mudarBotao({ url: e.target.value })}
              className={ESTILO.campo}
            />
          </label>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {!emUso && (
          <button
            type="button"
            onClick={() => {
              mudarRoteiro((r) => removerFim(r, id));
              aoFechar();
            }}
            className={cn(ESTILO.fantasma, "text-danger-700 hover:text-danger-700")}
          >
            Apagar final
          </button>
        )}
        <span className="flex-1" />
        <button type="button" onClick={aoFechar} className={ESTILO.secundario}>
          Pronto
        </button>
      </div>
    </div>
  );
}

/** "Finais": a regra (só leitura, com "Tirar a regra"), os cartões dos finais e "Novo final". */
export function FinaisDoRoteiro({
  lista,
  roteiro,
  destino,
  mudarRoteiro,
}: {
  lista: ListaDoRoteiro;
  roteiro: ChatFlow;
  destino: Destino["tipo"];
  mudarRoteiro: MudarRoteiro;
}) {
  const [aberto, setAberto] = useState<string | null>(null);
  const regra = textoDasRegras(lista);
  const podeCriar = lista.finais.length < LIMITES.fins;
  return (
    <section aria-labelledby="titulo-finais" className="grid gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 id="titulo-finais" className="font-brand text-20 font-bold text-volt-950">
          Finais
        </h2>
        <button
          type="button"
          disabled={!podeCriar}
          onClick={() => {
            // O id é determinístico: o mesmo cálculo aqui e dentro de `mudar` dá o mesmo final; abre o cartão dele.
            const novo = novoFim(roteiro);
            if (!novo) return;
            mudarRoteiro((r) => novoFim(r)?.roteiro ?? r);
            setAberto(novo.id);
          }}
          className={ESTILO.secundario}
        >
          Novo final
        </button>
      </div>
      {regra && (
        <div className={cn(ESTILO.cartao, "grid gap-2 p-3.5 lg:p-4")}>
          <span className="text-13 font-semibold uppercase tracking-wide text-slate-600">Regra</span>
          <p className="text-15 text-volt-950">{regra}</p>
          <div className="flex flex-wrap items-center gap-3">
            <span className={ESTILO.ajuda}>Editar a regra chega na fase 2.</span>
            <button type="button" onClick={() => mudarRoteiro(tirarRegra)} className={ESTILO.fantasma}>
              Tirar a regra
            </button>
          </div>
        </div>
      )}
      <ul className="grid gap-2.5">
        {lista.finais.map((f) => {
          const estaAberto = aberto === f.id;
          return (
            <li key={f.id} className={cn(ESTILO.cartao, "overflow-hidden")}>
              <div className="flex items-start gap-3 p-3.5 lg:p-4">
                <div className="grid min-w-0 flex-1 gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={cn("pn-chip", f.result === "qualificado" ? "bg-success-700/10 text-success-700" : "bg-danger-700/10 text-danger-700")}>
                      {f.result === "qualificado" ? "Qualificado" : "Desqualificado"}
                    </span>
                    <span className={ESTILO.titulo}>{f.name}</span>
                  </div>
                  <p className="text-13 text-slate-600">{descricaoDoFim(f, destino)}</p>
                </div>
                <button
                  type="button"
                  aria-expanded={estaAberto}
                  onClick={() => setAberto(estaAberto ? null : f.id)}
                  className={ESTILO.fantasma}
                >
                  Editar
                </button>
              </div>
              {estaAberto && <FormularioDoFim fim={f} emUso={fimEmUso(lista, f.id)} mudarRoteiro={mudarRoteiro} aoFechar={() => setAberto(null)} />}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
```

- [ ] **Step 5: A coluna lateral**

```tsx
// apps/web/src/components/painel/chat/roteiro-lateral.tsx
"use client";

import React from "react";
import { resumoDaLista, ROTULO_DO_CAMPO, type ListaDoRoteiro } from "@/lib/chat/lista";
import type { Aparencia, Pendencia, TipoDeCampo } from "@/lib/chat/tipos";
import { cn } from "@/lib/utils";

import { ESTILO } from "./roteiro-blocos";

/** Os avisos da conversa antes do número e do e-mail (Global Constraints do índice). */
const AVISO_DO_CAMPO: Partial<Record<TipoDeCampo, string>> = {
  whatsapp: "Seu número vai só pra vendedora te chamar.",
  email: "Seu e-mail é só pra achar o seu cadastro na hora do pedido.",
};

const EXEMPLO_DO_CAMPO: Record<TipoDeCampo, string> = {
  nome: "Seu nome",
  whatsapp: "(11) 90000-0000",
  email: "voce@exemplo.com.br",
  texto: "Escreva aqui",
};

function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  return ((partes[0]?.[0] ?? "") + (partes[1]?.[0] ?? "")).toUpperCase() || "?";
}

/**
 * Desenho simples do bloco aberto, com cara da conversa. Não é o iframe (a prévia de verdade é do PR 9 e o
 * simulador, do PR 15): não usa as cores da aparência, só o nome e a linha do topo.
 */
export function PreviaDoBloco({ lista, id, aparencia, nomeDoChat }: { lista: ListaDoRoteiro; id: string | null; aparencia: Aparencia; nomeDoChat: string }) {
  const i = id === null ? -1 : lista.blocos.findIndex((b) => b.no.id === id);
  const bloco = i >= 0 ? lista.blocos[i] : null;
  const nome = aparencia.nome || nomeDoChat;
  const perguntas = lista.blocos.filter((b) => b.no.type === "pergunta");
  const posicao = bloco ? perguntas.findIndex((b) => b.no.id === bloco.no.id) : -1;
  const linha = posicao >= 0 ? `${aparencia.linha} · pergunta ${posicao + 1} de ${perguntas.length}` : aparencia.linha;
  return (
    <section aria-labelledby="titulo-previa" className={cn(ESTILO.cartao, "grid gap-3 p-4")}>
      <h2 id="titulo-previa" className={ESTILO.titulo}>
        {bloco ? `Prévia do bloco ${i + 1}` : "Prévia do bloco"}
      </h2>
      {!bloco ? (
        <p className={ESTILO.ajuda}>Abra um bloco para ver como ele aparece.</p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-line-200 bg-canvas-100">
          <div className="flex items-center gap-2.5 bg-volt-950 px-3 py-2.5 text-paper-0">
            <span aria-hidden="true" className="grid h-8 w-8 place-items-center rounded-full bg-paper-0/20 text-13 font-bold">
              {iniciais(nome)}
            </span>
            <span className="grid min-w-0">
              <span className="truncate text-15 font-semibold">{nome}</span>
              <span className="truncate text-13 opacity-80">{linha}</span>
            </span>
          </div>
          <div className="grid gap-2 p-3">
            <p className="max-w-[85%] justify-self-start rounded-xl rounded-tl-sm bg-paper-0 px-3 py-2 text-15 text-volt-950 shadow-sm">{bloco.no.text}</p>
            {bloco.no.type === "pergunta" &&
              bloco.no.options.map((o) => (
                <span key={o.id} className="justify-self-end rounded-full border border-cobalt-500 bg-paper-0 px-3 py-1.5 text-13 font-semibold text-cobalt-700">
                  {o.text}
                </span>
              ))}
            {bloco.no.type === "campo" && (
              <>
                {AVISO_DO_CAMPO[bloco.no.field] && <p className="text-13 text-slate-600">{AVISO_DO_CAMPO[bloco.no.field]}</p>}
                <div className="flex items-center gap-2">
                  <span className="min-h-10 flex-1 rounded-full border border-line-200 bg-paper-0 px-3 py-2 text-13 text-slate-600">
                    {EXEMPLO_DO_CAMPO[bloco.no.field]}
                  </span>
                  {bloco.no.opcional && <span className="text-13 font-semibold text-cobalt-700">Pular</span>}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

/** "Resumo do roteiro": perguntas, campos, respostas que param e finais. */
export function ResumoDoRoteiro({ lista, pendencias }: { lista: ListaDoRoteiro; pendencias: Pendencia[] }) {
  const r = resumoDaLista(lista);
  const zapDepois =
    r.campos.includes("whatsapp") &&
    r.param > 0 &&
    !pendencias.some((p) => p.codigo === "contato-antes-de-parar" && lista.blocos.some((b) => b.no.id === p.no && b.no.type === "campo" && b.no.field === "whatsapp"));
  const linhas: [string, string][] = [
    ["Perguntas", String(r.perguntas)],
    [r.campos.length > 0 ? `Campos (${r.campos.map((c) => ROTULO_DO_CAMPO[c]).join(", ")})` : "Campos", String(r.campos.length)],
    ["Respostas que param a conversa", String(r.param)],
    ["Finais", `${r.qualificados} + ${r.desqualificados}`],
  ];
  return (
    <section aria-labelledby="titulo-resumo" className={cn(ESTILO.cartao, "grid gap-3 p-4")}>
      <h2 id="titulo-resumo" className={ESTILO.titulo}>
        Resumo do roteiro
      </h2>
      <dl className="grid gap-2">
        {linhas.map(([rotulo, valor]) => (
          <div key={rotulo} className="flex items-baseline justify-between gap-3">
            <dt className="text-13 text-slate-600">{rotulo}</dt>
            <dd className="text-15 font-semibold tabular-nums text-volt-950">{valor}</dd>
          </div>
        ))}
      </dl>
      {zapDepois && <p className={ESTILO.ajuda}>O WhatsApp é pedido só depois da última pergunta. Quem para antes não deixa contato e não conta como lead.</p>}
    </section>
  );
}

/** As pendências do que está sendo editado: erro barra o Publicar, aviso não. */
export function PendenciasDoRoteiro({
  pendencias,
  lista,
  aoAbrir,
  aoTirarRegra,
}: {
  pendencias: Pendencia[];
  lista: ListaDoRoteiro | null;
  aoAbrir: (id: string) => void;
  aoTirarRegra: () => void;
}) {
  return (
    <section aria-labelledby="titulo-pendencias" className={cn(ESTILO.cartao, "grid gap-3 p-4")}>
      <h2 id="titulo-pendencias" className={ESTILO.titulo}>
        Pendências
      </h2>
      {pendencias.length === 0 ? (
        <p className={ESTILO.ajuda}>Nada pendente. Dá para publicar.</p>
      ) : (
        <ul className="grid gap-2.5">
          {pendencias.map((p, i) => {
            const ehBloco = p.no !== null && lista !== null && lista.blocos.some((b) => b.no.id === p.no);
            return (
              <li key={`${p.codigo}-${p.no ?? ""}-${i}`} className="grid gap-1.5">
                <div className="flex items-start gap-2">
                  <span className={cn("pn-chip flex-none", p.nivel === "erro" ? "bg-danger-700/10 text-danger-700" : "bg-quase/15 text-volt-950")}>
                    {p.nivel === "erro" ? "Falta" : "Atenção"}
                  </span>
                  <span className="text-13 text-volt-950">{p.texto}</span>
                </div>
                {(ehBloco || p.codigo === "se-orfao") && (
                  <div className="flex flex-wrap gap-2">
                    {ehBloco && p.no !== null && (
                      <button type="button" onClick={() => aoAbrir(p.no as string)} className={ESTILO.fantasma}>
                        Ver bloco
                      </button>
                    )}
                    {p.codigo === "se-orfao" && (
                      <button type="button" onClick={aoTirarRegra} className={ESTILO.fantasma}>
                        Tirar a regra
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
```

- [ ] **Step 6: A aba**

Trocar o conteúdo inteiro de `apps/web/src/components/painel/chat/aba-roteiro.tsx` (a aba vazia do PR 7) por:

```tsx
// apps/web/src/components/painel/chat/aba-roteiro.tsx
"use client";

import React, { useState } from "react";

import { NOME_MAX } from "@/lib/chat/painel";
import { paraLista, tirarRegra } from "@/lib/chat/lista";
import { pendenciasParaPublicar } from "@/lib/chat/publicar";
import type { ChatFlow } from "@/lib/chat/tipos";
import { cn } from "@/lib/utils";

import type { PropsDaAba } from "./abas";
import { ESTILO, ListaDeBlocos, type MudarRoteiro } from "./roteiro-blocos";
import { FinaisDoRoteiro } from "./roteiro-finais";
import { PendenciasDoRoteiro, PreviaDoBloco, ResumoDoRoteiro } from "./roteiro-lateral";
import type { EditorDoChat } from "./use-editor-do-chat";

/** O bloco do erro de campo do `PATCH` (`rascunho.nodes.{i}.…`), ou `null`. */
export function noDoErro(rascunho: ChatFlow, campo: string | null): string | null {
  if (!campo) return null;
  const [raiz, nodes, indice] = campo.split(".");
  if (raiz !== "rascunho" || nodes !== "nodes" || !/^\d+$/.test(indice ?? "")) return null;
  return rascunho.nodes[Number(indice)]?.id ?? null;
}

/** Roteiro (PR 8): o editor em lista. Guarda só qual bloco está aberto; o resto é o `EditorDoChat` do PR 7. */
export function AbaRoteiro({ editor }: PropsDaAba) {
  const [aberto, setAberto] = useState<string | null>(null);
  const comErro = editor.edicao ? noDoErro(editor.edicao.rascunho, editor.erro?.campo ?? null) : null;
  return <TelaDoRoteiro editor={editor} aberto={aberto ?? comErro} aoAbrir={setAberto} />;
}

/** A aba sem estado próprio: o teste monta com um `EditorDoChat` de mentira e o bloco aberto. */
export function TelaDoRoteiro({ editor, aberto, aoAbrir }: { editor: EditorDoChat; aberto: string | null; aoAbrir: (id: string | null) => void }) {
  const { edicao, salvo } = editor;
  if (!edicao || !salvo) return null;
  const roteiro = edicao.rascunho;
  const lista = paraLista(roteiro);
  const pendencias = pendenciasParaPublicar(edicao);
  const comErro = noDoErro(roteiro, editor.erro?.campo ?? null);

  const limparErroDoRoteiro = () => {
    const campo = editor.erro?.campo;
    if (campo && (campo.startsWith("rascunho") || campo === "nome")) editor.limparErro();
  };
  const mudarRoteiro: MudarRoteiro = (f) => {
    limparErroDoRoteiro();
    editor.mudar((e) => ({ ...e, rascunho: f(e.rascunho) }));
  };

  return (
    <div className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
      <div className="grid min-w-0 gap-4">
        <label className="grid gap-1.5">
          <span className={ESTILO.rotulo}>Nome do chat</span>
          <input
            value={edicao.nome}
            maxLength={NOME_MAX}
            aria-invalid={editor.erro?.campo === "nome" || undefined}
            onChange={(e) => {
              const nome = e.target.value;
              limparErroDoRoteiro();
              editor.mudar((x) => ({ ...x, nome }));
            }}
            className={ESTILO.campo}
          />
        </label>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="group" aria-label="Modo do editor" className="inline-flex rounded-lg border border-line-200 bg-paper-0 p-1">
            <button type="button" aria-pressed="true" className={cn("min-h-9 rounded-md bg-volt-950 px-3 text-13 font-semibold text-paper-0", ESTILO.foco)}>
              Lista
            </button>
            <button type="button" disabled aria-pressed="false" className="min-h-9 cursor-not-allowed rounded-md px-3 text-13 font-semibold text-slate-600">
              {"Árvore "}
              <span className="pn-chip ml-1">fase 2</span>
            </button>
          </div>
          {salvo.versaoPublicada !== null && (
            <p className={ESTILO.ajuda}>
              {`No ar: versão ${salvo.versaoPublicada}. O que você mudar aqui só vale para quem abrir o chat depois de Publicar alterações.`}
            </p>
          )}
        </div>

        {lista ? (
          <>
            <p className="text-15 text-slate-600">As perguntas saem na ordem. Em cada opção você escolhe: segue, ou para aqui num final.</p>
            <ListaDeBlocos
              lista={lista}
              roteiro={roteiro}
              aberto={aberto}
              aoAbrir={aoAbrir}
              mudarRoteiro={mudarRoteiro}
              comErro={comErro}
              textoDoErro={comErro ? (editor.erro?.mensagem ?? null) : null}
            />
            <FinaisDoRoteiro lista={lista} roteiro={roteiro} destino={edicao.ajustes.destino.tipo} mudarRoteiro={mudarRoteiro} />
          </>
        ) : (
          <div className={cn(ESTILO.cartao, "p-5")}>
            <p className="text-15 text-volt-950">
              Este roteiro tem caminhos que se separam e voltam a se juntar. Ele só abre no editor em árvore, que chega na fase 2.
            </p>
          </div>
        )}
      </div>

      <aside className="grid gap-4 lg:sticky lg:top-4">
        {lista && <PreviaDoBloco lista={lista} id={aberto} aparencia={edicao.aparencia} nomeDoChat={edicao.nome} />}
        {lista && <ResumoDoRoteiro lista={lista} pendencias={pendencias} />}
        <PendenciasDoRoteiro pendencias={pendencias} lista={lista} aoAbrir={aoAbrir} aoTirarRegra={() => mudarRoteiro(tirarRegra)} />
      </aside>
    </div>
  );
}
```

- [ ] **Step 7: Rodar e ver passar**

Rodar `src/components/painel/chat/aba-roteiro.test.ts`. Expected: 7 testes, PASS. Rodar também `src/components/painel/chat/editor.test.ts` (PR 7): a aba Roteiro de verdade aparece no lugar da vazia e nada do que ele confere muda. Expected: PASS. Se uma expressão do teste falhar só pela ordem dos atributos no HTML do React (`aria-label` antes de `value`, `value` antes de `selected`), ajustar a expressão à ordem que o JSX declara, não o componente.

- [ ] **Step 8: Tipos e lint**

```powershell
npm --workspace apps/web exec tsc -- --noEmit --project tsconfig.json
npm --workspace apps/web run lint
```

Expected: sem erro.

- [ ] **Step 9: Commit**

```powershell
git add apps/web/src/components/painel/chat/roteiro-blocos.tsx apps/web/src/components/painel/chat/roteiro-finais.tsx apps/web/src/components/painel/chat/roteiro-lateral.tsx apps/web/src/components/painel/chat/aba-roteiro.tsx apps/web/src/components/painel/chat/aba-roteiro.test.ts
git commit -m "feat(chat): list editor for the flow with endings, preview, summary and live pendencies"
```

### Task 8: "Testar conversa" e "Publicar alterações"

**Files:**
- Create: `apps/web/src/components/painel/chat/publicar.tsx`
- Modify: `apps/web/src/components/painel/chat/editor.tsx` (só `AcoesDoChat` e um import)
- Test: `apps/web/src/components/painel/chat/editor.test.ts` (acrescenta um teste)

**Interfaces:**
- Consome: `POST …/publicar` e `POST …/teste` (Tasks 4 e 5); `pendenciasParaPublicar`, `revDepoisDeSalvar`, `RespostaDoPublicar`, `RespostaDoTeste`, `ErroDoPublicar` (Task 2); `podePublicar` (PR 2); `TEXTO_DO_ERRO_DO_CHAT` (PR 7); `EditorDoChat` (`salvo`, `edicao`, `sujo`, `salvando`, `salvar`, `atualizarSalvo`, PR 7); `authenticatedFetch` (`lib/supabase/client`); `useToast`.
- Produz: `BotoesDePublicar({ editor }: { editor: EditorDoChat })`.

Os dois botões salvam antes (`await editor.salvar()`, e só seguem com `true`): o teste abre o rascunho salvo e a RPC publica o rascunho salvo. O `rev` do publicar é `revDepoisDeSalvar(salvo.rev, editor.sujo)`: o `salvar()` do PR 7 devolve só `boolean` e o estado do React ainda não trocou quando ele resolve (ver "Desvios do índice"). Depois de publicar com versão nova, `editor.atualizarSalvo((c) => ({ ...c, rev, versaoPublicada: versao, situacao: "published" }))`, como o PR 7 combinou. A aba de teste abre no próprio clique (`window.open("about:blank")`) e recebe o endereço depois do `fetch`: aberta depois de um `await`, o navegador trataria como pop-up.

Textos (exatos):

| Onde | Texto |
|---|---|
| botões | `Testar conversa` (`Abrindo…` enquanto pede), `Publicar alterações` (`Publicando…`) |
| ao lado, com pendência de erro | `Falta resolver 1 pendência` / `Falta resolver {n} pendências` |
| toast, versão nova | `Publicado. A versão {n} vale para quem abrir o chat a partir de agora.` |
| toast, nada mudou | `Nada mudou desde a versão {n}, que já está no ar.` |
| toast, 422 | `Ainda tem pendências no roteiro. Resolva antes de publicar. {texto da primeira}` |
| toast, falha | `Não deu pra publicar. Tente de novo.` / `Não deu pra abrir a conversa de teste. Tente de novo.` |
| toast, pop-up barrado | `O navegador bloqueou a aba nova. Libere pop-ups para o painel e tente de novo.` |

- [ ] **Step 1: Escrever o teste**

Em `apps/web/src/components/painel/chat/editor.test.ts` (PR 7), acrescentar no fim:

```ts
test("Testar conversa e Publicar alterações; pendência de erro desliga o Publicar", () => {
  const ok = tela(editor());
  assert.match(ok, />Testar conversa<\/button>/);
  assert.match(ok, /<button[^>]*>Publicar alterações<\/button>/);
  assert.doesNotMatch(ok, /<button[^>]*disabled=""[^>]*>Publicar alterações<\/button>/);
  assert.doesNotMatch(ok, /Falta resolver/);

  const semNumero = { ...CHAT, ajustes: { ...AJUSTES_PADRAO, destino: { tipo: "whatsapp" as const, numero: "" } } };
  const barrado = tela(editor({ salvo: semNumero, edicao: edicaoDe(semNumero) }));
  assert.match(barrado, /<button[^>]*disabled=""[^>]*>Publicar alterações<\/button>/);
  assert.match(barrado, /Falta resolver 1 pendência/);
  assert.match(barrado, />Testar conversa<\/button>/);
});
```

- [ ] **Step 2: Rodar e ver falhar**

Rodar `src/components/painel/chat/editor.test.ts`. Expected: FAIL no teste novo (`Testar conversa` não existe); os outros 5 passam.

- [ ] **Step 3: Os botões**

```tsx
// apps/web/src/components/painel/chat/publicar.tsx
"use client";

import React, { useState } from "react";

import { useToast } from "@/components/toast";
import { TEXTO_DO_ERRO_DO_CHAT } from "@/lib/chat/painel";
import {
  pendenciasParaPublicar,
  revDepoisDeSalvar,
  TEXTO_DO_PUBLICAR,
  type ErroDoPublicar,
  type RespostaDoPublicar,
  type RespostaDoTeste,
} from "@/lib/chat/publicar";
import { podePublicar } from "@/lib/chat/validar";
import { authenticatedFetch } from "@/lib/supabase/client";

import { ESTILO } from "./roteiro-blocos";
import type { EditorDoChat } from "./use-editor-do-chat";

const PRIMARIO = `inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-cobalt-500 px-4 text-15 font-semibold text-paper-0 transition-colors hover:bg-cobalt-700 disabled:cursor-not-allowed disabled:opacity-45 ${ESTILO.foco}`;

const FALHA_AO_PUBLICAR = "Não deu pra publicar. Tente de novo.";
const FALHA_AO_TESTAR = "Não deu pra abrir a conversa de teste. Tente de novo.";

function ehRespostaDoPublicar(v: unknown): v is RespostaDoPublicar {
  const c = v as Partial<RespostaDoPublicar> | null;
  return Number.isInteger(c?.versao) && Number.isInteger(c?.rev) && typeof c?.nova === "boolean";
}

/** "Testar conversa" e "Publicar alterações", na barra de ações da casca (`AcoesDoChat`). */
export function BotoesDePublicar({ editor }: { editor: EditorDoChat }) {
  const toast = useToast();
  const [ocupado, setOcupado] = useState<"testar" | "publicar" | null>(null);
  const { salvo, edicao } = editor;
  if (!salvo || !edicao) return null;
  const chat = salvo;
  const pendencias = pendenciasParaPublicar(edicao);
  const bloqueado = !podePublicar(pendencias);
  const erros = pendencias.filter((p) => p.nivel === "erro").length;
  const url = (acao: "publicar" | "teste") => `/api/chat-do-site/${encodeURIComponent(chat.id)}/${acao}`;

  async function testar() {
    // Abre no clique: depois de um `await` o navegador trataria a aba nova como pop-up.
    const aba = window.open("about:blank", "_blank");
    if (!aba) {
      toast("O navegador bloqueou a aba nova. Libere pop-ups para o painel e tente de novo.", "error");
      return;
    }
    setOcupado("testar");
    try {
      if (!(await editor.salvar())) {
        aba.close();
        return;
      }
      const r = await authenticatedFetch(url("teste"), { method: "POST" });
      const corpo = (await r.json().catch(() => null)) as Partial<RespostaDoTeste> | null;
      if (!r.ok || typeof corpo?.url !== "string") {
        aba.close();
        toast(FALHA_AO_TESTAR, "error");
        return;
      }
      aba.opener = null;
      aba.location.href = corpo.url;
    } catch {
      aba.close();
      toast(FALHA_AO_TESTAR, "error");
    } finally {
      setOcupado(null);
    }
  }

  async function publicar() {
    setOcupado("publicar");
    try {
      const rev = revDepoisDeSalvar(chat.rev, editor.sujo);
      if (!(await editor.salvar())) return;
      const r = await authenticatedFetch(url("publicar"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rev }),
      });
      const corpo: unknown = await r.json().catch(() => null);
      if (r.ok && ehRespostaDoPublicar(corpo)) {
        if (corpo.nova) {
          editor.atualizarSalvo((c) => ({ ...c, rev: corpo.rev, versaoPublicada: corpo.versao, situacao: "published" }));
          toast(`Publicado. A versão ${corpo.versao} vale para quem abrir o chat a partir de agora.`);
        } else {
          toast(`Nada mudou desde a versão ${corpo.versao}, que já está no ar.`);
        }
        return;
      }
      if (r.status === 409) {
        toast(TEXTO_DO_ERRO_DO_CHAT.rev, "error");
        return;
      }
      if (r.status === 422) {
        const primeira = (corpo as Partial<ErroDoPublicar> | null)?.pendencias?.[0]?.texto;
        toast(primeira ? `${TEXTO_DO_PUBLICAR.pendencias} ${primeira}` : TEXTO_DO_PUBLICAR.pendencias, "error");
        return;
      }
      const erro = (corpo as { error?: unknown } | null)?.error;
      toast(typeof erro === "string" && erro ? erro : FALHA_AO_PUBLICAR, "error");
    } catch {
      toast(FALHA_AO_PUBLICAR, "error");
    } finally {
      setOcupado(null);
    }
  }

  const parado = ocupado !== null || editor.salvando;
  return (
    <>
      <button type="button" onClick={() => void testar()} disabled={parado} className={ESTILO.secundario}>
        {ocupado === "testar" ? "Abrindo…" : "Testar conversa"}
      </button>
      {bloqueado && (
        <span className="text-13 font-medium text-danger-700">{erros === 1 ? "Falta resolver 1 pendência" : `Falta resolver ${erros} pendências`}</span>
      )}
      <button type="button" onClick={() => void publicar()} disabled={parado || bloqueado} className={PRIMARIO}>
        {ocupado === "publicar" ? "Publicando…" : "Publicar alterações"}
      </button>
    </>
  );
}
```

- [ ] **Step 4: Ligar em `AcoesDoChat`**

Em `apps/web/src/components/painel/chat/editor.tsx`, acrescentar o import junto dos imports locais:

```tsx
import { BotoesDePublicar } from "./publicar";
```

e, em `AcoesDoChat`, logo antes do bloco `{salvo.versaoPublicada !== null ? (` (o botão Pausar/Retomar ou Apagar rascunho), a linha:

```tsx
      <BotoesDePublicar editor={editor} />
```

O comentário de `AcoesDoChat` passa a ser `/** Salvar, testar, publicar, pausar, apagar. */`.

- [ ] **Step 5: Rodar e ver passar**

Rodar `src/components/painel/chat/editor.test.ts` e `src/components/painel/chat/aba-roteiro.test.ts`. Expected: 6 + 7 testes, PASS.

- [ ] **Step 6: Tipos e lint**

```powershell
npm --workspace apps/web exec tsc -- --noEmit --project tsconfig.json
npm --workspace apps/web run lint
```

Expected: sem erro. O `react-hooks/rules-of-hooks` não reclama: o `useState` e o `useToast` vêm antes do `return null`.

- [ ] **Step 7: Commit**

```powershell
git add apps/web/src/components/painel/chat/publicar.tsx apps/web/src/components/painel/chat/editor.tsx apps/web/src/components/painel/chat/editor.test.ts
git commit -m "feat(chat): test conversation and publish buttons in the editor header"
```

### Task 9: Conferência na tela, gate e PR da Parte 2

**Files:**
- Modify: `apps/web/system/NEXT.md` (uma linha no handoff da Task 6)

- [ ] **Step 1: Conferir na tela**

Com o app de pé no worktree (skill `run-hubflow-web`, ou `npm --workspace apps/web run dev`), numa loja de dev com `chat_enabled` ligado pelo admin e um chat criado pelo modelo "Pré-atendimento atacado":

1. A aba Roteiro mostra 9 blocos numerados, a regra em português e 5 finais; "Árvore" desligada com `fase 2`.
2. Abrir o bloco 3, trocar a opção 4 para `Para aqui → Só pra família`: o cartão passa a `5 opções · 3 seguem · 2 para aqui`. A opção que sobra seguindo não deixa escolher "Para aqui" nem tem o ✕ ativo.
3. Abrir o bloco do e-mail, desmarcar `Pode pular`, trocar o tipo para WhatsApp: a caixa some. Voltar com "Descartar".
4. Apagar o bloco 7 ("Quando você quer fazer o pedido?"): aparece `Falta` com `A regra olha a resposta de uma pergunta que não existe mais.` e `Tirar a regra`; tocar: a regra some e a pendência também. "Descartar".
5. "Testar conversa": abre uma aba com `https://www.girumo.com.br/chat/gw_…?teste=…` (em dev, a origem de `NEXT_PUBLIC_SITE_URL`) e a faixa `Conversa de teste: nada é gravado.`.
6. Destino ainda em `mensagem` e sem site: "Publicar alterações" publica (o `sem-site` é só aviso), o chip vira `No ar`, o toast diz a versão. Publicar de novo sem mudar nada: `Nada mudou desde a versão 1, que já está no ar.`.

Anotar o que não bateu e corrigir antes do gate. Sem banco de dev nesta máquina (seção "Ambiente do worktree" do índice), pular este passo e dizer isso no corpo do PR.

- [ ] **Step 2: Handoff**

No fim do bloco "HANDOFF → Frontend+UI: Chat do site, aba Roteiro (PR 8, Parte 2)" de `apps/web/system/NEXT.md`, acrescentar a linha:

```markdown
Feito em 07/12/2026 (PR 8 Parte 2). O alternador "Árvore" e a edição da regra ficam para os PRs 13 e 14 (fase 2).
```

- [ ] **Step 3: Gate**

```powershell
npm --workspace apps/web test
npm --workspace apps/web exec tsc -- --noEmit --project tsconfig.json
npm --workspace apps/web exec tsc -- --noEmit --project tsconfig.e2e.json
npm --workspace apps/web run lint
npm --workspace apps/web run chat:check
powershell -ExecutionPolicy Bypass -File infra/scripts/verify-local.ps1
```

Expected: tudo verde.

- [ ] **Step 4: Commit e PR**

```powershell
git add apps/web/system/NEXT.md
git commit -m "docs(chat): close the roteiro tab handoff"
git push -u origin feat/chat-pr8-editor-p2
gh pr create --base main --title "feat(chat): site chat editor, part 2 (list editor, test and publish)" --body-file -
```

Corpo do PR (pelo stdin do `gh`):

```markdown
Chat do site, PR 8, Parte 2 (plano `docs/superpowers/plans/2026-12-06-chat-do-site-pr8-editor.md`).

- Aba Roteiro do editor: lista numerada de blocos (mensagem, campo, pergunta), cartão aberto com o formulário, opção que segue ou para num final, `Pode pular` em campo que não é WhatsApp, subir, descer, apagar e adicionar bloco.
- Finais: a regra em português, só de leitura, com "Tirar a regra"; novo final, editar, apagar quando nada usa.
- Coluna lateral: prévia do bloco, resumo do roteiro e pendências ao vivo (do roteiro e dos ajustes).
- "Testar conversa" (salva e abre o rascunho numa aba nova, nada gravado) e "Publicar alterações" (salva e publica; nada mudou → nenhuma versão nova).
- "Árvore" aparece desligada com o selo "fase 2".

Conferido na tela: <o que foi visto no Step 1, ou "sem banco de dev nesta máquina; conferir no preview">.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
```

- [ ] **Step 5: Fechar**

CI verde → mergear → apagar a branch (CLAUDE.md, "Regra de PR"). Card `chat-do-site` em prod: reescrever o `blocker` (continua `em_construcao`; `no_ar_nao_verificado` é quando os PRs 6 e 9 estiverem em `main`, "Fechamento" do índice):

```sql
update public.board_features set blocker = 'PR 8 em main (editor do roteiro, publicar, teste). Falta o PR 9 (Aparência e Instalar) para dar para instalar, e o PR 10 (Conversas e prova).' where key = 'chat-do-site';
```

Ao encerrar a sessão: "PRs que deixei abertos: …" (CLAUDE.md).

---

## Interface com os outros PRs

**Consome do PR 1 (banco):** RPC `chat_publicar(p_tenant, p_flow, p_roteiro, p_por) returns integer` (sem `rev`; grava `draft = p_roteiro`, `status = 'published'`, `rev + 1`; `chat_nao_encontrado` como `P0001`); `chat_flow_versions`.

**Consome do PR 2 (núcleo):** os tipos de `tipos.ts` (com `NoCampo.opcional`); `LIMITES`, `roteiroSchema`, `AJUSTES_PADRAO`, `APARENCIA_PADRAO` (`schema.ts`); `pendenciasDoRoteiro`, `podePublicar` (`validar.ts`); `MODELOS` (testes); `whatsappSendLinks` (`links/deep-link.ts`). Assume: `roteiroSchema` recusa só `opcional: true` em `whatsapp` (desvio 13 do PR 2); os modelos publicam sem pendência; os textos das pendências são os do plano do PR 2.

**Consome do PR 3 (API):** `assinarToken`, `lerToken`, `VALIDADE_DO_TOKEN_DE_TESTE_MS` (`lib/chat/token.ts`); `roteiroDaVersao`, `esquecerChat`, `chatPublicado` (teste) em `lib/stores/chat-flows.ts`. As rotas públicas com token de teste não gravam (o que a conversa de teste usa).

**Consome do PR 4 e do PR 5 (sem import):** o documento `GET /chat/<id>?teste=<token>` desenha o rascunho salvo; a conversa de teste não usa `sessionStorage`/`localStorage` e mostra a faixa de teste.

**Consome do PR 7 (painel):** `chatDaLoja`, `ChatDoPainel`, `NOME_MAX`, `TEXTO_DO_ERRO_DO_CHAT`; `lojaDoChatNoPainel`, `idDoChat`, `recusa`, `resposta`, `falhou`, `limiteDaLoja`, `CHAT_DISABLED`; `edicaoDe` (teste); `EditorDoChat` (`edicao`, `salvo`, `sujo`, `salvando`, `erro`, `mudar`, `salvar`, `atualizarSalvo`, `limparErro`); `PropsDaAba`; `AcoesDoChat` e `TelaDoEditorDoChat` em `editor.tsx`; `servirRastreio` (testes).

**Entrega:**

| Nome | Arquivo | Quem consome |
|---|---|---|
| `paraLista`, `paraRoteiro`, `arestasDaLista`, as edições (`inserirBloco`, `removerBloco`, `moverBloco`, `editarBloco`, `adicionarOpcao`, `removerOpcao`, `editarOpcao`, `mudarDestino`, `novoFim`, `editarFim`, `removerFim`, `tirarRegra`), `destinoDaOpcao`, `quantasSeguem`, `podeRemoverOpcao`, `fimEmUso`, `idNovo`, `rotuloDoBloco`, `resumoDoBloco`, `resumoDaLista`, `textoDasRegras`, `PREFIXO_DO_ID`, `TEXTO_DO_BLOCO_NOVO`, `ROTULO_DO_CAMPO`, tipos `BlocoDaLista`, `RegraDaLista`, `ListaDoRoteiro`, `TipoDeBloco`, `MudancaDoBloco`, `MudancaDoFim`, `ResumoDaLista` | `lib/chat/lista.ts` | esta aba; PR 13 (regra editável: troca `textoDasRegras` por formulário e deixa de tratar `regras` como só leitura); PR 14 (árvore: `paraLista === null` é o caso que abre só lá; `idNovo` e `PREFIXO_DO_ID` para os ids de bloco novo) |
| `pendenciasDaPublicacao`, `pendenciasParaPublicar`, `mesmoRoteiro`, `revDepoisDeSalvar`, `TEXTO_DO_PUBLICAR`, tipos `RespostaDoPublicar`, `ErroDoPublicar`, `RespostaDoTeste` | `lib/chat/publicar.ts` | PR 9 (a aba Instalar pode mostrar `destino-whatsapp`/`destino-grupo`/`sem-site` perto do campo); PR 14 (pendências no mapa) |
| `publicarChat`, `ResultadoDoPublicar` | `lib/stores/chat-flows.ts` | só a rota |
| `POST /api/chat-do-site/[id]/publicar`, `POST /api/chat-do-site/[id]/teste` | `app/api/chat-do-site/[id]/…` | esta tela; PR 9 (a prévia pode reusar o link de teste: é o documento com `frame-ancestors` do painel, PR 4); PR 10 (prova) |
| `AbaRoteiro`, `TelaDoRoteiro`, `noDoErro` | `components/painel/chat/aba-roteiro.tsx` | a casca do PR 7 (`ABA_DO_EDITOR`) |
| `ESTILO`, `MudarRoteiro`, `ListaDeBlocos`, `FormularioDoBloco`, `AdicionarBloco` | `components/painel/chat/roteiro-blocos.tsx` | PR 14 (a árvore reusa o formulário do bloco ao clicar num nó) |
| `FinaisDoRoteiro`, `TEXTO_DO_DESTINO` | `components/painel/chat/roteiro-finais.tsx` | PR 13 |
| `PreviaDoBloco`, `ResumoDoRoteiro`, `PendenciasDoRoteiro` | `components/painel/chat/roteiro-lateral.tsx` | PR 14, PR 15 (o simulador substitui a prévia) |
| `BotoesDePublicar` | `components/painel/chat/publicar.tsx` | a casca do PR 7 (`AcoesDoChat`) |

**O que quem consome precisa saber:**

- **PR 9.** O destino e os sites são editados na aba Instalar, mas barram o "Publicar" da aba Roteiro: a lista lateral mostra `Falta o número do WhatsApp da vendedora (aba Instalar).` e `Falta escolher o link do grupo (aba Instalar).`. O PR 9 não precisa repetir a regra: `pendenciasDaPublicacao(edicao)` já dá o que mostrar perto do campo. Se a aba Instalar mudar o tipo do destino, a pendência aparece na hora (é calculada sobre a edição). O link de teste é o mesmo documento que a prévia do PR 9 embute.
- **PR 10.** Para a prova: publicar devolve `nova: false` quando nada mudou (nenhuma versão nova em `chat_flow_versions`); a conversa de teste não cria `chat_sessions`.
- **PR 13 (regra na tela).** `ListaDoRoteiro.regras` já traz cada `se` com o `sim`; `senao` é o final de quem não passa em nenhuma. `paraRoteiro` gera as arestas da cascata. Editar a condição é mudar `regras[i].no.when` e chamar `paraRoteiro`. `tirarRegra` e `textoDasRegras` continuam valendo.
- **PR 14 (árvore).** `paraLista` devolve `null` para todo grafo que não é fila; a aba Roteiro mostra o aviso e nenhum controle. O alternador `Lista | Árvore` está em `aba-roteiro.tsx` com a Árvore desligada: o PR 14 liga.
- **Todos.** As edições devolvem o mesmo objeto quando recusam: comparar por identidade (`novo === antigo`) para saber se algo mudou.

### Desvios do índice

1. **Duas Partes, duas branches** (`feat/chat-pr8-editor-p1` e `-p2`), em vez de `feat/chat-pr8-editor`: são 19 arquivos, e a Parte 1 é a lane Banco/API (contrato primeiro, `apps/web/CLAUDE.md`), como o PR 7 fez.
2. **`POST …/publicar` devolve `{ versao, rev, nova }`**, não só `{ versao, rev }`: `nova: false` é "nada mudou desde a versão no ar, nada gravado" (pedido do briefing: publicar duas vezes sem mudança não cria versão nova). Sem o campo, a tela não sabe se troca a situação nem o que dizer no toast.
3. **422 do publicar é `{ error, code: "pendencias", pendencias }`**, com `error` e `code` além de `pendencias`, no formato de erro das outras rotas do painel.
4. **`publicarChat(tenantId, id, rev, por)` faz a leitura, as pendências e a comparação com a versão no ar dentro da store** e devolve um resultado com `tipo`, em vez de só chamar a RPC. O índice deixa o nome exato para os planos 7 e 8; o plano do PR 7 pediu "ler com `chatDaLoja`, comparar `rev`, chamar a RPC". A rota só traduz o resultado e chama `esquecerChat`.
5. **Pendências de publicação a mais, fora do `validar.ts`:** `destino-whatsapp` (erro), `destino-grupo` (erro) e `sem-site` (aviso), em `lib/chat/publicar.ts`. O índice não dá códigos para elas; o PR 2 disse que o PR 8 barra o destino sem número.
6. **`revDepoisDeSalvar`.** A tela publica logo depois do `salvar()` do PR 7, que devolve `boolean`, não o `rev` novo. O `rev` sai da conta (`+ 1` se havia o que salvar), que é a regra de `salvarChat`. Se errar, a rota responde 409 e nada é gravado. A saída limpa é o `salvar()` do PR 7 devolver o `rev`; ficou para não mexer no contrato do hook que os PRs 9 e 10 também usam.
7. **Permissão da rota `teste`: `ler`** (o índice não diz). Ela não grava nada; quem não pode salvar não chega a pedir o link, porque a tela salva antes.
8. **Final novo nasce desqualificado e o resultado de um final não muda na lista.** Na forma de lista, qualificado é quem termina a fila e desqualificado é onde uma opção para; mais de um qualificado só com regra (fase 2). O índice fala em "criar/editar/remover fim" sem dizer o tipo.
9. **Guia do Next:** `apps/web/node_modules/next/dist/docs/` não existe no Next 15.5.24 deste repo (o PR 7 registrou o mesmo); as rotas seguem a vizinha do PR 7.

### Decisões para conferir (Igor)

1. **Janela entre ler e publicar.** A RPC `chat_publicar` não recebe `rev`. Se outra aba salvar o rascunho entre a leitura da store e a RPC (milissegundos), a RPC grava por cima o rascunho lido e o que a outra aba salvou some do rascunho. Fechar de vez pede a RPC conferir `rev` (`… where rev = p_rev`), que é mudança no PR 1.
2. **"Publicar" num chat pausado** sem mudança no roteiro não faz nada (nem tira da pausa): para voltar ao ar é "Retomar". Com mudança, a RPC publica e o chat volta ao ar (`status = 'published'`, regra do PR 1).
3. **Aviso de "alteração não publicada".** A tela não sabe se o rascunho salvo é igual à versão no ar (o `GET` do PR 7 não traz a versão publicada). Em vez de um aviso que pode mentir, a aba diz sempre `No ar: versão {n}. O que você mudar aqui só vale para quem abrir o chat depois de Publicar alterações.` e "Publicar" responde "Nada mudou" quando é o caso. Se quiser o aviso exato, o `GET` do PR 7 ganha um `rascunhoNoAr: boolean` (custa uma leitura de `chat_flow_versions`).
4. **Pop-up do "Testar conversa".** A aba abre no clique e recebe o endereço depois. Com o bloqueio de pop-up ligado, o toast pede para liberar.
5. **Textos escritos aqui** (o mockup não tem): os do bloco e do final novos, o aviso de roteiro fora da lista, `Editar a regra chega na fase 2.`, os toasts do publicar e as pendências dos ajustes.
