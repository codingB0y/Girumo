# Chat do site — PR 9: Abas Aparência e Instalar (plano de implementação)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A loja deixa o chat com a cara dela (nome, foto, cores, letra, balão, o que acontece depois que o lead passa) vendo uma prévia de verdade ao lado, e instala o chat sozinha: copia a linha, cadastra os sites, escolhe para onde vai quem passa e o pixel, vê por site se já chegou conversa e abre uma conversa de teste.

**Architecture:** Duas Partes, um PR cada, as duas trocando só o arquivo da própria aba na casca do PR 7 (`PropsDaAba = { editor }`). Tudo o que as abas gravam vai pelo `PATCH /api/chat-do-site/[id]` da casca (`editor.mudar` + `editor.salvar`, com `rev` e 409). A **Parte 1 (Aparência)** põe a prévia: o documento de teste do PR 4 (`https://www.girumo.com.br/chat/<id>?teste=<token>`, pedido em `POST /api/chat-do-site/[id]/teste` do PR 8) num iframe do painel; o painel faz o papel do carregador (`ola`, `abrir`) e manda uma mensagem nova, `aparencia`, a cada edição. A conversa só aceita essa mensagem em modo teste e só da origem do painel, e redesenha a tela com a aparência nova. Para o painel poder embutir o `www`, o `frame-src` da CSP estática ganha `https://${PUBLIC_SITE_HOST}`. A foto reusa o upload da bio (`uploadMediaFile` com `kind: "lp-logo"`) e é servida por `/api/p/media/<id>` no `www`, que é `'self'` para o documento do chat. A **Parte 2 (Instalar)** tem regras puras (`lib/chat/instalar.ts`: a linha, o texto para quem cuida do site, o site novo, o número da vendedora, a situação por site e o aviso de Lead em dobro), uma store de leitura nova (`lib/stores/chat-instalacao.ts`: última conversa por site, campanhas com pixel, links mestres das campanhas) e a rota `GET /api/chat-do-site/[id]/instalacao`. Nada é escrito no carregamento da página: "instalado" vem de `chat_sessions.embed_origin` (decisão 15).

**Tech Stack:** Next 15.5 (route handler com `params` em `Promise`), Supabase (service-role, PostgREST), React 19 no painel, `tsx --test` (node:test) com o PostgREST falso `servirRastreio` (`src/test/rastreio-painel-falso.ts`), esbuild pelo `npm run chat:build` do PR 4.

**Spec:** `docs/superpowers/specs/2026-12-06-chat-do-site-e-modelos-design.md` (seção "Painel").
**Índice:** `docs/superpowers/plans/2026-12-06-chat-do-site-00-indice.md`. Contrato, Global Constraints e Review Focus do índice valem aqui.
**Mockup:** quadros `Aparencia` e `Instalar` (link no índice). Valem a estrutura e os textos, transcritos nas tasks; o CSS do mockup não entra, a tela usa as classes do painel (`pn-card`, `Interruptor`, Tailwind). Três trocas em relação ao mockup: o host da linha é `www.girumo.com.br` (o mockup tem `app.`), "Script encontrado" vira a situação por conversa ("Conversa recebida · há 4 min" / "Sem conversa ainda", decisão 15) e a aba "Resultados" não existe na fase 1. O nome da loja, o domínio e os números do mockup não entram em código, teste nem texto.

## Partes (um PR cada, em ordem)

| Parte | Branch | Entrega | Depende de |
|---|---|---|---|
| 1 · Aparência | `feat/chat-pr9-aparencia-instalar-p1` | mensagem `aparencia` na conversa (e pacote regenerado), `frame-src` do painel, regras puras da aba, prévia, aba Aparência | PR 7 (as duas Partes), PR 5 e a rota `teste` do PR 8 em `main` |
| 2 · Instalar | `feat/chat-pr9-aparencia-instalar-p2` | regras puras, store de leitura, rota `instalacao`, aba Instalar, contrato | Parte 1 em `main` |

A linha de instalação só funciona de ponta a ponta com o PR 6 em `main`; a Parte 2 não depende dele para mergear.

## Constantes deste PR (exatas)

| Nome | Valor | Onde |
|---|---|---|
| `ORIGEM_DO_PAINEL` | `"https://app.girumo.com.br"` (igual a `` `https://${APP_HOST}` ``; o teste trava os dois iguais, porque o pacote do widget não importa `lib/domain-redirects.ts`) | `lib/chat/widget/mensagens.ts` |
| `TAMANHO_DA_PREVIA` | `{ largura: 404, altura: 664 }` (o `PAINEL` do PR 5 com a borda `ESPACO` de 16 px: 372 + 32 e 560 + 12 + 60 + 32) | `lib/chat/aparencia-painel.ts` |
| `ABRIR_SOZINHO_PADRAO` | `20` segundos (o texto do mockup) | `lib/chat/aparencia-painel.ts` |
| `CONTRASTE_MINIMO` | `4.5` | `lib/chat/aparencia-painel.ts` |
| `TEXTOS_SOBRE_A_COR` | `["#FFFFFF", "#142A44"]` (as duas cores de texto que o `textoSobre` do PR 5 escolhe) | `lib/chat/aparencia-painel.ts` |
| `frame-src` do painel | `` `frame-src 'self' https://${PUBLIC_SITE_HOST} https://js.stripe.com https://hooks.stripe.com https://player.vimeo.com` `` | `next.config.ts` (`securityHeaders`) |
| Foto | `uploadMediaFile(arquivo, "lp-logo", { naLojaAberta: true })` → `` `${getPublicSiteUrl()}/api/p/media/${id}` ``; até 5 MB, PNG, JPEG ou WebP (`problemaDaImagem`) | `lib/chat/aparencia-painel.ts`, `aba-aparencia.tsx` |
| Leitura de "instalado" | por site autorizado, a última `chat_sessions.created_at` com `embed_origin` em `ancestraisDoChat([site])`, `tenant_id` e `flow_id` do chat; um pedido por site (no máximo 10) | `lib/stores/chat-instalacao.ts` |
| Lead no link | campanha com `pixel_id`, `enviar_no_link` e `evento === "Lead"` (`readIntegracoes`) | `lib/stores/chat-instalacao.ts` |

Textos (exatos; os do mockup como estão, os novos marcados com *):

| Onde | Texto |
|---|---|
| Aparência, cartão 1 | `Quem fala no chat` · `Nome que aparece no topo` · `Linha de baixo` · `Enviar foto ou logo` · `Sem foto, o chat mostra as iniciais.` · *`Trocar a foto` · *`Tirar a foto` · *`Enviando…` |
| Aparência, cartão 2 | `Cores e letra` · `Topo` · `Botões` · `Respostas do visitante` · `Letra` · letras: `Padrão do aparelho` (sistema), `Lexend`, `Manrope`, `Jost` · *aviso de contraste `O texto em cima desta cor fica difícil de ler. Escolha um tom mais escuro ou mais claro.` |
| Aparência, cartão 3 | `Balão flutuante` · `Texto ao lado do balão` · `Deixe vazio para mostrar só o círculo.` · `Lado da tela` · `Direita` · `Esquerda` · `Abrir o chat sozinho depois de 20 segundos na página` (o número acompanha o campo) · `No celular, abrir em tela cheia` · *`Segundos na página antes de abrir` |
| Aparência, cartão 4 | `Depois que o lead passa` · `Horário de atendimento (aparece no final)` · placeholder `Ex.: “A vendedora responde de segunda a sexta, das 8h às 18h.”` · `Abrir o WhatsApp sozinho depois de 3 segundos` · `Reconhecer quem já respondeu neste aparelho e ir direto ao WhatsApp` · `No celular, abrir direto o aplicativo do WhatsApp` · ajuda `Se o aplicativo não abrir, o chat tenta o link normal e o botão continua na tela. É o mesmo jeito dos links de grupo.` |
| Aparência, prévia | `Como fica no site` · `O chat roda dentro de uma moldura própria: as cores e a letra daqui não mexem no site do cliente, e o estilo do site não quebra o chat.` · *`A prévia usa o roteiro salvo. Para ir até o WhatsApp, use “Abrir conversa de teste” na aba Instalar.` · *`Não deu pra abrir a prévia.` · *`Tentar de novo` |
| Botão das abas | `Salvar aparência` · `Salvar instalação` (os dois chamam `editor.salvar()`, que manda tudo o que mudou) |
| Instalar, 1 | `Cole esta linha no site` · `Antes de </body>, em todas as páginas onde o chat pode aparecer. Serve em qualquer site que aceite um script: loja pronta, WordPress ou site próprio.` · `Copiar a linha` · `Mandar para quem cuida do site` · *`Linha copiada.` · *`Pelo WhatsApp` · *`Por e-mail` |
| Instalar, 2 | `Sites autorizados` · `O chat só abre nos endereços desta lista. Colado em outro site, ele não aparece.` · `Remover` · `Adicionar site` · *`Conversa recebida · {há X}` · *`Sem conversa ainda` · *`Tirar um site da lista pode levar alguns minutos para valer.` · *`{n} de 10 sites` |
| Instalar, 3 | `Como o chat abre` · `Os três levam à mesma conversa.` · `Balão flutuante` · `Aparece no canto de todas as páginas. Não precisa de mais nada.` · `Dentro da página` · `O chat ocupa um bloco seu. Coloque <div data-girumo-chat-inline></div> onde ele deve ficar.` · `Num botão seu` · `Qualquer botão ou link com data-girumo-chat-abrir abre a conversa.` |
| Instalar, 4 | `Para onde vai quem passa` · `WhatsApp da vendedora, com o resumo já escrito` · `O visitante vê o texto, toca em enviar e a vendedora recebe as respostas e o código da etiqueta.` · `Número que recebe` · `Grupo de uma campanha` · `Usa o link rastreado da campanha. A entrada no grupo entra no mesmo relatório.` · `Só agradecer` · `A loja chama depois, pela tela Conversas.` |
| Instalar, 5 | `Anúncios e pixel` · `Guardar de qual anúncio a pessoa veio` · `Campanha, conjunto e anúncio (UTMs) e o clique do Meta ficam no navegador por 90 dias, no endereço do próprio site. Sempre ligado.` · `Avisar o pixel que já está no site` · `Dispara o evento Lead só quando a conversa termina qualificada.` · `Enviar o Lead também pelo servidor` · `Mesmo código do evento do site: o Meta conta uma vez só.` · `Pixel usado no envio pelo servidor` · `Conversa desqualificada ou largada no meio não dispara evento nenhum. O Meta aprende só com quem serve.` |
| Instalar, 6 | `Testar` · `Instalado` · `Última conversa {há X}, em {site}.` · *`Ainda sem conversa` · `Abrir conversa de teste` · `O teste não conta nos números nem dispara pixel.` |

Os textos novos das regras puras (erros do site e do número, aviso de Lead em dobro, mensagem para quem cuida do site) estão nas Tasks 8 e 4, no código.

## Review Focus deste PR

Do Review Focus do índice caem aqui o item 5 (**outra loja**) e o item 6 (**mensagens entre janelas**). Com eles, o que este PR precisa provar:

1. **Outra loja:** a rota `instalacao` responde 404 para chat de outra loja sem ler sessão, campanha ou link; toda consulta da store nova leva `tenant_id`, e a de sessões leva também `flow_id`. `campaignId` e `trackedLinkId` de outra loja continuam barrados pelo `PATCH` do PR 7 (não muda aqui). Tasks 9 e 10.
2. **Mensagem `aparencia`:** a conversa só aceita em documento de teste (`dados.teste`), só depois do `ola`, só da origem guardada, e só se essa origem é a do painel (`ORIGEM_DO_PAINEL`) ou a própria (dev e preview). Chat publicado nunca aceita. O conteúdo é validado campo a campo (`aparenciaLimpa`): cor só `#RRGGBB`, foto só `https://`, textos no teto. Tasks 1 e 2.
3. **CSP do painel:** `frame-src` ganha só o `www`; o resto da CSP estática e o `X-Frame-Options: DENY` não mudam. Task 3.
4. **Nada é gravado ao abrir a aba:** a rota `instalacao` só lê. Task 10.
5. **Número da vendedora:** fica em `chat_flows.settings` como dígitos e só sai no `concluir` (PR 3); a aba não põe o número em lugar público. Task 8.

## Antes de começar (cada Parte)

PowerShell, na raiz do checkout principal:

```powershell
git fetch origin main
git log HEAD..origin/main --oneline | Measure-Object -Line
git ls-tree --name-only origin/main apps/web/src/lib/chat/painel.ts apps/web/src/lib/chat/painel-api.ts apps/web/src/lib/chat/editor.ts apps/web/src/components/painel/chat/use-editor-do-chat.ts apps/web/src/components/painel/chat/abas.tsx apps/web/src/components/painel/chat/aba-aparencia.tsx apps/web/src/components/painel/chat/aba-instalar.tsx "apps/web/src/app/api/chat-do-site/[id]/route.ts" "apps/web/src/app/api/chat-do-site/[id]/teste/route.ts" apps/web/src/lib/chat/widget/mensagens.ts apps/web/src/lib/chat/widget/conversa.ts apps/web/src/lib/chat/widget/tela.ts apps/web/src/lib/chat/dominios.ts apps/web/scripts/build-chat-widget.mjs
git grep -n -E "export (async )?function chatDaLoja\(" origin/main -- apps/web/src/lib/stores/chat-flows.ts
git grep -n -E "export type (Fixos|Acoes) =" origin/main -- apps/web/src/lib/chat/widget/tela.ts
```

Expected: os 14 caminhos do `ls-tree` (PR 7 nas duas Partes, a rota `teste` do PR 8, os arquivos do widget dos PRs 4 e 5, `dominios.ts` do PR 2 e o script de build do PR 4), a função `chatDaLoja` e os dois tipos de `tela.ts`. Faltou um, parar: a Parte 1 não começa antes disso. A Parte 2 pede também a Parte 1:

```powershell
git ls-tree --name-only origin/main apps/web/src/lib/chat/aparencia-painel.ts apps/web/src/components/painel/chat/conversa-de-teste.ts
```

Expected: os dois caminhos. Faltou um, parar.

Worktree (um por Parte):

```powershell
git worktree add .claude/worktrees/chat-pr9-p1 -b feat/chat-pr9-aparencia-instalar-p1 origin/main
git worktree add .claude/worktrees/chat-pr9-p2 -b feat/chat-pr9-aparencia-instalar-p2 origin/main
```

Ambiente do worktree (`node_modules` por junction, sem `.env.local`): seção "Ambiente do worktree" do índice.

**Teste de um arquivo** (de `apps/web`): `npx tsx --import ./src/test/server-only-shim.mjs --test "src/<caminho>.test.ts"`. Nas tasks, "rodar `<arquivo>`" é este comando.

**Next:** nesta instalação (Next 15.5.24) a pasta `node_modules/next/dist/docs/` não existe (o PR 7 registrou o mesmo). A rota nova segue a vizinha do PR 7 (`app/api/chat-do-site/[id]/route.ts`: `ctx: { params: Promise<{ id: string }> }`), e a mudança no `next.config.ts` é uma origem a mais num header que já existe. Se a pasta existir no worktree, ler `route.md` antes da Task 10 e o guia de `headers` antes da Task 3.

## Arquivos

Caminhos sob `apps/web/`, menos onde está escrito.

| Arquivo | P | Responsabilidade |
|---|---|---|
| `src/lib/chat/widget/mensagens.ts` (modifica) | 1 | mensagem `aparencia` em `DoCarregador`, `aparenciaLimpa`, `TETOS_DA_APARENCIA`, `ORIGEM_DO_PAINEL`, `origemDoPainel` |
| `src/lib/chat/widget/mensagens-aparencia.test.ts` | 1 | a mensagem nova, os tetos e a origem travados contra o schema e o `domain-redirects` |
| `src/lib/chat/widget/conversa.ts` (modifica) | 1 | no teste, aceita `aparencia` do painel e redesenha a tela |
| `public/chat/c.js`, `public/chat/w.js`, `src/lib/chat/widget/versao.gerada.ts` (regenerados; `c.css` não muda) | 1 | `npm run chat:build` |
| `next.config.ts` (modifica) + `src/lib/security/csp.test.ts` (modifica) | 1 | `frame-src` do painel com `https://${PUBLIC_SITE_HOST}` |
| `src/lib/chat/aparencia-painel.ts` + `aparencia-painel.test.ts` | 1 | regras puras da aba: contraste, iniciais, foto, mensagens da prévia |
| `src/components/painel/chat/conversa-de-teste.ts` | 1 | `pedirConversaDeTeste(id)`: `POST /api/chat-do-site/[id]/teste` → URL |
| `src/components/painel/chat/previa-do-chat.tsx` | 1 | o iframe da prévia e a conversa com ele por `postMessage` |
| `src/components/painel/chat/aba-aparencia.tsx` (troca) | 1 | a aba Aparência |
| `src/lib/chat/instalar.ts` + `instalar.test.ts` | 2 | regras puras da aba e o tipo `RespostaDaInstalacao` |
| `src/lib/stores/chat-instalacao.ts` + `chat-instalacao.test.ts` | 2 | leitura: última conversa por site, campanhas com pixel, links mestres |
| `src/app/api/chat-do-site/[id]/instalacao/route.ts` + `route.test.ts` | 2 | `GET` da aba Instalar |
| `src/components/painel/chat/aba-instalar.tsx` (troca) | 2 | a aba Instalar |
| `system/API_CONTRACTS.md`, `system/NEXT.md` (modificam) | 2 | contrato da rota nova e handoff |

Parte 1: 12 arquivos de código e teste, mais os três gerados. Parte 2: 9.

---

## Parte 1 — Aparência

### Task 1: Mensagem `aparencia` do painel para a conversa

**Files:**
- Modify: `apps/web/src/lib/chat/widget/mensagens.ts`
- Test: `apps/web/src/lib/chat/widget/mensagens-aparencia.test.ts`

**Interfaces:**
- Consome: `Aparencia` (`lib/chat/tipos.ts`, PR 2); no teste, `LETRAS_DO_CHAT`, `LIMITES_DA_APARENCIA` (`lib/chat/schema.ts`, PR 2) e `APP_HOST` (`lib/domain-redirects.ts`).
- Produz: `DoCarregador` ganha `{ girumoChat: 1; tipo: "aparencia"; aparencia: Aparencia }`; `TETOS_DA_APARENCIA`; `ORIGEM_DO_PAINEL = "https://app.girumo.com.br"`; `origemDoPainel(origem: string, propria: string): boolean`; `aparenciaLimpa(bruto: unknown): Aparencia | null`; `lerDoCarregador` passa a devolver a mensagem nova.

O contrato de mensagens só cresce (PR 4): carregador antigo nunca manda `aparencia`, e conversa antiga devolve `null` para `tipo` desconhecido. O arquivo continua sem import de valor (só tipos), então entra nos dois pacotes como antes. A mensagem é validada por inteiro: campo torto derruba a mensagem, sem cair em padrão (quem manda é o painel com a edição que já passou pelos mesmos limites; uma mensagem torta é bug ou ataque, e a prévia fica como estava).

- [ ] **Step 1: Escrever o teste**

```ts
// apps/web/src/lib/chat/widget/mensagens-aparencia.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";

import { LETRAS_DO_CHAT, LIMITES_DA_APARENCIA } from "@/lib/chat/schema";
import type { Aparencia } from "@/lib/chat/tipos";
import { APP_HOST } from "@/lib/domain-redirects";

import { aparenciaLimpa, lerDoCarregador, ORIGEM_DO_PAINEL, origemDoPainel, TETOS_DA_APARENCIA } from "./mensagens";

const APARENCIA: Aparencia = {
  nome: "Loja Exemplo",
  linha: "Atendimento",
  foto: "https://www.girumo.com.br/api/p/media/abc123",
  cores: { topo: "#173F68", botoes: "#E98B2B", respostas: "#D6E6F6" },
  letra: "lexend",
  balao: { ligado: true, texto: "Fale com a gente", lado: "esquerda", abrirSozinhoSeg: 20, telaCheiaNoCelular: false },
};

test("os tetos e a origem do painel repetidos aqui são os do schema e do domain-redirects", () => {
  for (const chave of Object.keys(TETOS_DA_APARENCIA) as (keyof typeof TETOS_DA_APARENCIA)[]) {
    assert.equal(TETOS_DA_APARENCIA[chave], LIMITES_DA_APARENCIA[chave], chave);
  }
  assert.equal(ORIGEM_DO_PAINEL, `https://${APP_HOST}`);
  for (const letra of LETRAS_DO_CHAT) assert.ok(aparenciaLimpa({ ...APARENCIA, letra }), letra);
});

test("origemDoPainel: o painel de produção ou a própria origem; nunca outra nem \"null\"", () => {
  const propria = "https://www.girumo.com.br";
  assert.equal(origemDoPainel("https://app.girumo.com.br", propria), true);
  assert.equal(origemDoPainel(propria, propria), true);
  assert.equal(origemDoPainel("http://localhost:3000", "http://localhost:3000"), true);
  assert.equal(origemDoPainel("https://loja-exemplo.com.br", propria), false);
  assert.equal(origemDoPainel("https://app.girumo.com.br.loja-exemplo.com.br", propria), false);
  assert.equal(origemDoPainel("null", "null"), false);
});

test("aparencia: a mensagem do painel sai com um objeto novo, só com as chaves do tipo", () => {
  const sujo = { ...APARENCIA, extra: 1, cores: { ...APARENCIA.cores, outra: "#000000" }, balao: { ...APARENCIA.balao, x: true } };
  const m = lerDoCarregador({ girumoChat: 1, tipo: "aparencia", aparencia: sujo });
  assert.deepEqual(m, { girumoChat: 1, tipo: "aparencia", aparencia: APARENCIA });
  assert.deepEqual(aparenciaLimpa({ ...APARENCIA, foto: null, nome: "", balao: { ...APARENCIA.balao, texto: "", abrirSozinhoSeg: null } }), {
    ...APARENCIA,
    foto: null,
    nome: "",
    balao: { ...APARENCIA.balao, texto: "", abrirSozinhoSeg: null },
  });
});

test("aparencia: qualquer campo torto derruba a mensagem inteira", () => {
  const tortos: unknown[] = [
    null,
    "x",
    { ...APARENCIA, cores: undefined },
    { ...APARENCIA, balao: undefined },
    { ...APARENCIA, nome: "x".repeat(61) },
    { ...APARENCIA, linha: 3 },
    { ...APARENCIA, foto: "http://www.girumo.com.br/a.png" },
    { ...APARENCIA, foto: "javascript:alert(1)" },
    { ...APARENCIA, foto: `https://${"a".repeat(500)}` },
    { ...APARENCIA, letra: "comic" },
    { ...APARENCIA, cores: { ...APARENCIA.cores, topo: "red" } },
    { ...APARENCIA, cores: { ...APARENCIA.cores, botoes: "#FFF" } },
    { ...APARENCIA, cores: { ...APARENCIA.cores, respostas: "#12345G" } },
    { ...APARENCIA, balao: { ...APARENCIA.balao, lado: "meio" } },
    { ...APARENCIA, balao: { ...APARENCIA.balao, ligado: "sim" } },
    { ...APARENCIA, balao: { ...APARENCIA.balao, texto: "x".repeat(41) } },
    { ...APARENCIA, balao: { ...APARENCIA.balao, abrirSozinhoSeg: 2 } },
    { ...APARENCIA, balao: { ...APARENCIA.balao, abrirSozinhoSeg: 121 } },
    { ...APARENCIA, balao: { ...APARENCIA.balao, abrirSozinhoSeg: 20.5 } },
    { ...APARENCIA, balao: { ...APARENCIA.balao, telaCheiaNoCelular: undefined } },
  ];
  for (const t of tortos) {
    assert.equal(aparenciaLimpa(t), null, JSON.stringify(t));
    assert.equal(lerDoCarregador({ girumoChat: 1, tipo: "aparencia", aparencia: t }), null);
  }
});
```

- [ ] **Step 2: Rodar e ver falhar**

Rodar `src/lib/chat/widget/mensagens-aparencia.test.ts`. Expected: FAIL, `SyntaxError: The requested module './mensagens' does not provide an export named 'aparenciaLimpa'`.

- [ ] **Step 3: Implementar**

Em `apps/web/src/lib/chat/widget/mensagens.ts`, quatro mudanças (o resto do arquivo do PR 4 fica como está).

(a) O import de tipo:

```ts
import type { Aparencia, OrigemDaVisita } from "../tipos";
```

(b) A última linha de `DoCarregador` (a do `pixel`) perde o `;` e ganha a mensagem nova:

```ts
  | { girumoChat: 1; tipo: "pixel"; lead: boolean } // o fbq existia e foi chamado
  // Só do painel, só no documento de teste (prévia da aba Aparência, PR 9).
  | { girumoChat: 1; tipo: "aparencia"; aparencia: Aparencia };
```

(c) Trocar a linha `const L = LIMITES_DA_MENSAGEM;` por:

```ts
/**
 * Tetos da aparência que a prévia manda. São os `LIMITES_DA_APARENCIA` de `lib/chat/schema.ts`,
 * repetidos porque o schema traz o zod (o teste trava os dois iguais).
 */
export const TETOS_DA_APARENCIA = {
  nome: 60,
  linha: 60,
  textoDoBalao: 40,
  url: 500,
  abrirSozinhoMin: 3,
  abrirSozinhoMax: 120,
} as const;

/**
 * De onde a prévia do painel fala com o documento de teste: `https://${APP_HOST}` de
 * `lib/domain-redirects.ts`, repetido aqui porque o pacote não importa de fora de `lib/chat`
 * (o teste trava os dois iguais).
 */
export const ORIGEM_DO_PAINEL = "https://app.girumo.com.br";

/** A origem da mensagem é o painel? Em dev e nos previews o painel e o chat moram na mesma origem. */
export function origemDoPainel(origem: string, propria: string): boolean {
  return origem === ORIGEM_DO_PAINEL || (origem !== "null" && origem === propria);
}

const L = LIMITES_DA_MENSAGEM;
const T = TETOS_DA_APARENCIA;
const LETRAS = ["sistema", "lexend", "manrope", "jost"] as const;
const COR_RE = /^#[0-9a-fA-F]{6}$/;
```

(d) Logo antes do comentário `/** O que a conversa aceita do carregador. */`:

```ts
/** Texto inteiro (vazio vale) dentro do teto, ou `undefined`. */
function textoAte(v: unknown, max: number): string | undefined {
  return typeof v === "string" && v.length <= max ? v : undefined;
}

/**
 * A aparência que a prévia do painel manda, conferida campo a campo como o `aparenciaSchema` do
 * PR 2, sem padrão: qualquer campo torto derruba a mensagem inteira (`null`). Objeto novo.
 */
export function aparenciaLimpa(bruto: unknown): Aparencia | null {
  const a = objeto(bruto);
  const c = a && objeto(a.cores);
  const b = a && objeto(a.balao);
  if (!a || !c || !b) return null;
  const nome = textoAte(a.nome, T.nome);
  const linha = textoAte(a.linha, T.linha);
  const foto = a.foto === null ? null : textoAte(a.foto, T.url);
  const texto = textoAte(b.texto, T.textoDoBalao);
  const letra = umDe(a.letra, LETRAS);
  const lado = umDe(b.lado, LADOS);
  const seg = b.abrirSozinhoSeg;
  const segundos =
    seg === null || (typeof seg === "number" && seg % 1 === 0 && seg >= T.abrirSozinhoMin && seg <= T.abrirSozinhoMax);
  const cores = [c.topo, c.botoes, c.respostas];
  if (nome === undefined || linha === undefined || foto === undefined || texto === undefined || !letra || !lado) return null;
  if (!segundos || typeof b.ligado !== "boolean" || typeof b.telaCheiaNoCelular !== "boolean") return null;
  if (!cores.every((cor) => typeof cor === "string" && COR_RE.test(cor))) return null;
  // A foto vira `src` de imagem na conversa: só https.
  if (foto !== null && foto.indexOf("https://") !== 0) return null;
  return {
    nome,
    linha,
    foto,
    cores: { topo: c.topo as string, botoes: c.botoes as string, respostas: c.respostas as string },
    letra,
    balao: { ligado: b.ligado, texto, lado, abrirSozinhoSeg: seg as number | null, telaCheiaNoCelular: b.telaCheiaNoCelular },
  };
}
```

E dentro de `lerDoCarregador`, entre a linha do `pixel` e o `return null;` final:

```ts
  if (m.tipo === "aparencia") {
    const aparencia = aparenciaLimpa(m.aparencia);
    return aparencia ? { girumoChat: 1, tipo: "aparencia", aparencia } : null;
  }
```

`objeto`, `umDe` e `LADOS` são os do PR 4, já no arquivo.

- [ ] **Step 4: Rodar e ver passar**

Rodar `src/lib/chat/widget/mensagens-aparencia.test.ts` e `src/lib/chat/widget/mensagens.test.ts`. Expected: 4 testes novos PASS, e os do PR 4 continuam PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/lib/chat/widget/mensagens.ts apps/web/src/lib/chat/widget/mensagens-aparencia.test.ts
git commit -m "feat(chat): appearance message from the panel preview to the test conversation"
```

### Task 2: A conversa de teste troca a aparência ao vivo

**Files:**
- Modify: `apps/web/src/lib/chat/widget/conversa.ts`
- Regenerate: `apps/web/public/chat/c.js`, `apps/web/public/chat/w.js` (se mudar), `apps/web/src/lib/chat/widget/versao.gerada.ts`

**Interfaces:**
- Consome: `origemDoPainel`, mensagem `aparencia` (Task 1); `criarTela`, `Fixos`, `Acoes` (`widget/tela.ts`, PR 5); `aplicarAparencia`, `aplicarModo`, `desenhar` (internos de `conversa.ts`, PR 5).
- Produz: no documento de teste, depois do `ola`, a mensagem `aparencia` vinda da origem guardada, quando ela é a do painel, troca cores, letra, nome, linha, foto e balão sem recarregar.

Por que redesenhar a tela inteira: `criarTela` (PR 5) recebe `nome`, `foto` e o texto do balão uma vez (`Fixos`) e só acrescenta nós na raiz, sem ouvinte em `window` ou `document`. Esvaziar a raiz e chamar `criarTela` de novo com os mesmos `Acoes` é o menor jeito de trocar esses três sem mexer em `tela.ts`. A conversa (estado, sessão, respostas) mora em `conversa.ts` e não se perde: `desenhar(false)` refaz a lista a partir do estado.

Não há teste automático nesta task: `conversa.ts` é a entrada do pacote e não exporta lógica (é o mesmo critério do PR 5). A regra de quem pode mandar está em `origemDoPainel` (Task 1, testada); a prova na tela é o Step 5 da Task 6.

- [ ] **Step 1: Imports**

Em `apps/web/src/lib/chat/widget/conversa.ts`, trocar os imports de `./mensagens` e `./tela` por:

```ts
import { lerDoCarregador, origemDoPainel, origemLimpa, type DaConversa } from "./mensagens";
import { criarTela, TEXTOS, type Acoes, type Fixos, type Modo, type Vista } from "./tela";
```

- [ ] **Step 2: Aparência que muda**

Dentro de `iniciar()`, trocar:

```ts
  const ap = dados.aparencia;
  aplicarAparencia(ap);
```

por:

```ts
  // `let`: a prévia do painel troca a aparência no documento de teste (PR 9).
  let ap = dados.aparencia;
  aplicarAparencia(ap);
  const teste = dados.teste;
```

- [ ] **Step 3: A tela que pode ser refeita**

Trocar o bloco `const tela = criarTela(raiz, { nome: …, privacidadeUrl: dados.privacidadeUrl }, { abrir: …, foco: … });` inteiro (o que vem depois do comentário `// --- Tela ---`) por:

```ts
  function fixos(): Fixos {
    return {
      nome: ap.nome || dados!.loja,
      foto: ap.foto,
      teste: dados!.teste,
      balaoTexto: ap.balao.texto,
      horario: dados!.horario,
      privacidadeUrl: dados!.privacidadeUrl,
    };
  }

  const acoes: Acoes = {
    abrir: () => abrir(null),
    fechar,
    escolher: (opcao) => mudar(escolher(flow, estado, opcao), true),
    enviar: (texto) => mudar(preencher(flow, estado, texto), true),
    pular: () => mudar(pular(flow, estado), true),
    recomecar,
    tentar: () => mudar(tentarDeNovo(estado), true),
    destino: cliqueNoDestino,
    foco: () => setTimeout(() => tela.rolar(), 300),
  };

  let tela = criarTela(raiz, fixos(), acoes);

  /**
   * Prévia do painel (PR 9): a aparência da edição, ainda não salva. Esvazia a raiz e refaz a tela
   * com os mesmos `acoes`; o estado da conversa continua aqui e a lista é redesenhada a partir dele.
   */
  function trocarAparencia(nova: Aparencia): void {
    ap = nova;
    aplicarAparencia(ap);
    const caixa = raiz!;
    while (caixa.firstChild) caixa.removeChild(caixa.firstChild);
    tela = criarTela(caixa, fixos(), acoes);
    aplicarModo();
    desenhar(false);
  }
```

As ações são as mesmas do PR 5, só saíram do argumento para a constante. `fixos` e `trocarAparencia` são declarações de função (como `salvar` no PR 5), por isso o `dados!` e o `raiz!`.

- [ ] **Step 4: Aceitar a mensagem**

No ouvinte de `message`, logo depois de `if (e.origin !== site) return;`, acrescentar:

```ts
      if (m.tipo === "aparencia") {
        // Só a prévia do painel e só no documento de teste: chat publicado ignora (Review Focus 6).
        if (teste && origemDoPainel(e.origin, location.origin)) trocarAparencia(m.aparencia);
        return;
      }
```

Por que depois do `ola`: antes dele `site` é `null` e o ouvinte só aceita `ola`; a prévia manda `ola` primeiro (Task 5). Depois dele a mensagem tem de vir da origem guardada, e essa origem tem de ser a do painel. O documento de teste só é embutível por `'self'` e pelo painel (`frame-ancestors` do PR 4), e só sai com token de teste, que só o painel assina.

- [ ] **Step 5: Lint e tipos dos arquivos do widget**

Em `apps/web`: `npx eslint src/lib/chat/widget` e `npm --workspace apps/web exec tsc -- --noEmit --project tsconfig.json` (na raiz). Expected: sem saída do ESLint; o `tsc` sem erro. Se o ESLint acusar `no-non-null-assertion` no `dados!`/`raiz!`, o PR 5 já usa o mesmo padrão em `salvar()`: seguir o que ele fez.

- [ ] **Step 6: Regenerar o pacote**

Em `apps/web`: `npm run chat:build`, depois `npm run chat:check` e rodar `src/lib/chat/widget/pacote.test.ts`. Expected: o `check` sai com 0; o `pacote.test.ts` PASS (orçamento: `c.js` até 30 KB em gzip, o PR 5 mediu uns 11 KB; a mudança é de algumas centenas de bytes). `git status --short apps/web/public/chat apps/web/src/lib/chat/widget/versao.gerada.ts` mostra `c.js` e `versao.gerada.ts` (e `w.js`, se o esbuild não tirar `aparenciaLimpa` do carregador, que não usa `lerDoCarregador`). `c.css` não muda.

- [ ] **Step 7: Commit**

```powershell
git add apps/web/src/lib/chat/widget/conversa.ts apps/web/public/chat apps/web/src/lib/chat/widget/versao.gerada.ts
git commit -m "feat(chat): test conversation redraws with the appearance sent by the panel"
```

### Task 3: O painel pode embutir o `www`

**Files:**
- Modify: `apps/web/next.config.ts`
- Test: `apps/web/src/lib/security/csp.test.ts`

**Interfaces:**
- Consome: `PUBLIC_SITE_HOST` (`lib/domain-redirects.ts`, já em `main`).
- Produz: a CSP estática do painel (`securityHeaders`) com `frame-src 'self' https://www.girumo.com.br …`.

O painel (`app.`) é pré-renderizado e recebe a CSP estática de `securityHeaders`; o documento de teste mora no `www`. Sem esta origem o navegador barra o iframe da prévia. Em dev e nos previews o chat e o painel têm a mesma origem, e o `'self'` que já existe cobre. O índice avisa que o PR 4 também mexe em `next.config.ts` (`headers()`/`redirects()` e o import de `chatDomainRedirects`): se o arquivo já tiver as mudanças do PR 4, acrescentar `PUBLIC_SITE_HOST` ao import que existir.

- [ ] **Step 1: Escrever o teste**

No fim de `apps/web/src/lib/security/csp.test.ts` (o arquivo já lê `NEXT_CONFIG` e usa `import test from "node:test"`), acrescentar o import no topo, junto dos outros:

```ts
import { PUBLIC_SITE_HOST } from "@/lib/domain-redirects";
```

e o teste:

```ts
test("a CSP estática do painel deixa embutir o www (prévia do Chat do site) e não muda o resto", () => {
  // A primeira CSP do arquivo é a de `securityHeaders` (painel e resto do app).
  const csp = /key:\s*"Content-Security-Policy",\s*value:\s*\[([\s\S]*?)\]\.join/.exec(NEXT_CONFIG)?.[1] ?? "";
  assert.match(csp, /`frame-src 'self' https:\/\/\$\{PUBLIC_SITE_HOST\} https:\/\/js\.stripe\.com https:\/\/hooks\.stripe\.com https:\/\/player\.vimeo\.com`/);
  assert.match(NEXT_CONFIG, /import \{[^}]*\bPUBLIC_SITE_HOST\b[^}]*\} from "\.\/src\/lib\/domain-redirects"/);
  assert.equal(PUBLIC_SITE_HOST, "www.girumo.com.br");
  assert.match(NEXT_CONFIG, /\{ key: "X-Frame-Options", value: "DENY" \}/);
});
```

- [ ] **Step 2: Rodar e ver falhar**

Rodar `src/lib/security/csp.test.ts`. Expected: FAIL só no teste novo (o `frame-src` ainda é texto fixo).

- [ ] **Step 3: Implementar**

Em `apps/web/next.config.ts`, acrescentar `PUBLIC_SITE_HOST` ao import de `./src/lib/domain-redirects` (em ordem alfabética, como os outros) e, em `securityHeaders`, trocar:

```ts
      // 'self': a prévia do editor de LP embute /painel/pages/preview (mesma origem)
      "frame-src 'self' https://js.stripe.com https://hooks.stripe.com https://player.vimeo.com",
```

por:

```ts
      // 'self': a prévia do editor de LP embute /painel/pages/preview (mesma origem)
      // PUBLIC_SITE_HOST: a prévia do Chat do site embute o documento de teste do www (frame-ancestors do PR 4)
      `frame-src 'self' https://${PUBLIC_SITE_HOST} https://js.stripe.com https://hooks.stripe.com https://player.vimeo.com`,
```

A CSP da prévia do editor (`previewFrameHeaders`) não muda.

- [ ] **Step 4: Rodar e ver passar**

Rodar `src/lib/security/csp.test.ts`. Expected: PASS em todos.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/next.config.ts apps/web/src/lib/security/csp.test.ts
git commit -m "feat(chat): let the panel frame the public site for the chat preview"
```

### Task 4: Regras puras da aba Aparência

**Files:**
- Create: `apps/web/src/lib/chat/aparencia-painel.ts`
- Test: `apps/web/src/lib/chat/aparencia-painel.test.ts`

**Interfaces:**
- Consome: `Aparencia`, `OrigemDaVisita` (`lib/chat/tipos.ts`); `lerDaConversa`, `lerDoCarregador`, `DoCarregador` (`widget/mensagens.ts`, com a Task 1); `getPublicSiteUrl` (`lib/brand.ts`); `contrastRatio`, `parseHex` (`lib/pages/palette.ts`).
- Produz: `TAMANHO_DA_PREVIA`, `ABRIR_SOZINHO_PADRAO`, `CONTRASTE_MINIMO`, `TEXTOS_SOBRE_A_COR`, `AVISO_DE_CONTRASTE`, `ROTULO_DA_LETRA`, `ORIGEM_VAZIA`; `avisoDeContraste(cor: string): string | null`; `iniciais(nome: string): string`; `urlDaFoto(idDaMidia: string, site?: string): string`; `fotoNoPainel(foto: string | null, site?: string): string | null`; `textoDoAbrirSozinho(segundos: number | null): string`; `origemDaPrevia(url: string, base: string): string | null`; `ehPronto(dado: unknown): boolean`; `mensagemDeAparencia(a: Aparencia): DoCarregador`; `mensagensDoInicio(a: Aparencia): DoCarregador[]`.

Puro, sem zod: a tela importa daqui. A conversa escolhe a cor do texto sobre cada cor entre branco e `#142A44` (`textoSobre`, PR 5); o aviso aparece quando nem a melhor das duas chega a 4,5:1. É aviso, não bloqueio: a loja pode querer a cor da marca assim mesmo.

A foto: a bio já sobe imagem direto para o Storage (`uploadMediaFile`, `/api/media/prepare` + `/api/media/register`) e serve as de `kind` `lp-media`/`lp-logo` em `GET /api/p/media/<id>`, pública e imutável. No `www`, esse endereço é `'self'` para o documento do chat (`img-src 'self' data: https://*.supabase.co`, PR 4), então nenhum bucket, policy ou rota nova é preciso. No painel (`app.`), a miniatura usa o caminho relativo: o `/api` responde nos dois hosts (`lib/domain-redirects.ts` deixa `/api` de fora de propósito).

- [ ] **Step 1: Escrever o teste**

```ts
// apps/web/src/lib/chat/aparencia-painel.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";

import type { Aparencia } from "@/lib/chat/tipos";
import { lerDoCarregador } from "@/lib/chat/widget/mensagens";

import {
  ABRIR_SOZINHO_PADRAO,
  AVISO_DE_CONTRASTE,
  avisoDeContraste,
  ehPronto,
  fotoNoPainel,
  iniciais,
  mensagemDeAparencia,
  mensagensDoInicio,
  origemDaPrevia,
  TAMANHO_DA_PREVIA,
  textoDoAbrirSozinho,
  urlDaFoto,
} from "./aparencia-painel";

const SITE = "https://www.girumo.com.br";
const APARENCIA: Aparencia = {
  nome: "Loja Exemplo",
  linha: "Atendimento",
  foto: null,
  cores: { topo: "#173F68", botoes: "#E98B2B", respostas: "#D6E6F6" },
  letra: "sistema",
  balao: { ligado: true, texto: "Fale com a gente", lado: "direita", abrirSozinhoSeg: null, telaCheiaNoCelular: true },
};

test("avisoDeContraste: as cores do padrão passam; o cinza do meio não", () => {
  for (const cor of ["#173F68", "#E98B2B", "#D6E6F6", "#000000", "#FFFFFF"]) assert.equal(avisoDeContraste(cor), null, cor);
  assert.equal(avisoDeContraste("#808080"), AVISO_DE_CONTRASTE);
  assert.equal(avisoDeContraste("azul"), null);
});

test("iniciais: duas primeiras palavras, maiúsculas", () => {
  assert.equal(iniciais("Loja Exemplo do Sul"), "LE");
  assert.equal(iniciais("  exemplo  "), "E");
  assert.equal(iniciais(""), "");
});

test("foto: endereço público no www e caminho relativo no painel", () => {
  assert.equal(urlDaFoto("abc_123", SITE), "https://www.girumo.com.br/api/p/media/abc_123");
  assert.equal(fotoNoPainel("https://www.girumo.com.br/api/p/media/abc_123", SITE), "/api/p/media/abc_123");
  assert.equal(fotoNoPainel("https://projeto.supabase.co/x.png", SITE), "https://projeto.supabase.co/x.png");
  assert.equal(fotoNoPainel(null, SITE), null);
});

test("textoDoAbrirSozinho acompanha o número; sem número, o padrão", () => {
  assert.equal(textoDoAbrirSozinho(45), "Abrir o chat sozinho depois de 45 segundos na página");
  assert.equal(textoDoAbrirSozinho(null), `Abrir o chat sozinho depois de ${ABRIR_SOZINHO_PADRAO} segundos na página`);
});

test("origemDaPrevia: absoluta, relativa e lixo", () => {
  assert.equal(origemDaPrevia("https://www.girumo.com.br/chat/gw_abcdefgh12345678?teste=t", "https://app.girumo.com.br/painel"), SITE);
  assert.equal(origemDaPrevia("/chat/gw_abcdefgh12345678?teste=t", "http://localhost:3000/painel"), "http://localhost:3000");
  assert.equal(origemDaPrevia("javascript:alert(1)", "https://app.girumo.com.br/"), null);
});

test("as mensagens do painel passam no leitor da conversa, na ordem ola, abrir, aparencia", () => {
  const msgs = mensagensDoInicio(APARENCIA);
  assert.deepEqual(msgs.map((m) => m.tipo), ["ola", "abrir", "aparencia"]);
  for (const m of msgs) assert.deepEqual(lerDoCarregador(JSON.parse(JSON.stringify(m))), m);
  assert.equal((msgs[0] as { largura: number }).largura, TAMANHO_DA_PREVIA.largura);
  assert.deepEqual(lerDoCarregador(mensagemDeAparencia(APARENCIA)), mensagemDeAparencia(APARENCIA));
});

test("ehPronto só para o pronto da conversa", () => {
  assert.equal(ehPronto({ girumoChat: 1, tipo: "pronto" }), true);
  assert.equal(ehPronto({ girumoChat: 1, tipo: "tamanho" }), false);
  assert.equal(ehPronto({ tipo: "pronto" }), false);
  assert.equal(ehPronto("pronto"), false);
});
```

- [ ] **Step 2: Rodar e ver falhar**

Rodar `src/lib/chat/aparencia-painel.test.ts`. Expected: FAIL, `Cannot find module './aparencia-painel'`.

- [ ] **Step 3: Implementar**

```ts
// apps/web/src/lib/chat/aparencia-painel.ts
import { getPublicSiteUrl } from "@/lib/brand";
import type { Aparencia, OrigemDaVisita } from "@/lib/chat/tipos";
import { lerDaConversa, type DoCarregador } from "@/lib/chat/widget/mensagens";
import { contrastRatio, parseHex } from "@/lib/pages/palette";

/**
 * Regras puras da aba Aparência do chat (PR 9). Roda no navegador e nos testes: sem zod e sem
 * `server-only`.
 */

/** O iframe da prévia: o `PAINEL` do PR 5 (372 × 560, vão de 12 e botão de 60) com a borda de 16 px. */
export const TAMANHO_DA_PREVIA = { largura: 404, altura: 664 } as const;

/** "Abrir o chat sozinho depois de 20 segundos na página" (mockup): o valor ao ligar a caixa. */
export const ABRIR_SOZINHO_PADRAO = 20;

/** O texto em cima da cor tem de chegar a isto com pelo menos uma das duas cores de texto da conversa. */
export const CONTRASTE_MINIMO = 4.5;

/** As duas cores de texto que a conversa escolhe por contraste (`textoSobre`, PR 5). */
export const TEXTOS_SOBRE_A_COR = ["#FFFFFF", "#142A44"] as const;

export const AVISO_DE_CONTRASTE = "O texto em cima desta cor fica difícil de ler. Escolha um tom mais escuro ou mais claro.";

export const ROTULO_DA_LETRA: Readonly<Record<Aparencia["letra"], string>> = {
  sistema: "Padrão do aparelho",
  lexend: "Lexend",
  manrope: "Manrope",
  jost: "Jost",
};

/** Aviso quando nem o branco nem o escuro da conversa ficam legíveis em cima da cor; `null` se está bom. */
export function avisoDeContraste(cor: string): string | null {
  const fundo = parseHex(cor);
  if (!fundo) return null;
  const melhor = Math.max(...TEXTOS_SOBRE_A_COR.map((t) => contrastRatio(parseHex(t)!, fundo)));
  return melhor < CONTRASTE_MINIMO ? AVISO_DE_CONTRASTE : null;
}

/** As iniciais que o chat mostra sem foto: a primeira letra das duas primeiras palavras (a mesma regra da conversa). */
export function iniciais(nome: string): string {
  return nome
    .trim()
    .split(/\s+/)
    .filter((p) => p !== "")
    .slice(0, 2)
    .map((p) => p.charAt(0).toUpperCase())
    .join("");
}

/**
 * O endereço guardado em `aparencia.foto`: a mídia pública da bio (`kind` `lp-logo`) servida no `www`.
 * Para o documento do chat (no `www`) é `img-src 'self'`.
 */
export function urlDaFoto(idDaMidia: string, site: string = getPublicSiteUrl()): string {
  return `${site}/api/p/media/${encodeURIComponent(idDaMidia)}`;
}

/**
 * O `src` da miniatura no painel. A foto do `www` vira o caminho relativo (o `/api/p/media` responde
 * também em `app.`, e a CSP do painel só deixa imagem da própria origem e do Supabase).
 */
export function fotoNoPainel(foto: string | null, site: string = getPublicSiteUrl()): string | null {
  if (!foto) return null;
  const prefixo = `${site}/api/p/media/`;
  return foto.indexOf(prefixo) === 0 ? `/api/p/media/${foto.slice(prefixo.length)}` : foto;
}

/** O rótulo da caixa acompanha o número: "Abrir o chat sozinho depois de 20 segundos na página". */
export function textoDoAbrirSozinho(segundos: number | null): string {
  return `Abrir o chat sozinho depois de ${segundos ?? ABRIR_SOZINHO_PADRAO} segundos na página`;
}

/** A prévia não vem de anúncio nenhum. */
export const ORIGEM_VAZIA: OrigemDaVisita = {
  pagina: null,
  entrada: null,
  referrer: null,
  utm: { source: null, medium: null, campaign: null, content: null, term: null },
  fbclid: null,
  gclid: null,
  fbc: null,
  fbp: null,
};

/** A origem do documento da prévia, para conferir quem fala e para onde mandar. `null` se a URL não serve. */
export function origemDaPrevia(url: string, base: string): string | null {
  try {
    const u = new URL(url, base);
    return u.protocol === "https:" || u.protocol === "http:" ? u.origin : null;
  } catch {
    return null;
  }
}

/** A conversa avisou que carregou (a única mensagem que ela manda com `"*"`). */
export function ehPronto(dado: unknown): boolean {
  return lerDaConversa(dado)?.tipo === "pronto";
}

export function mensagemDeAparencia(aparencia: Aparencia): DoCarregador {
  return { girumoChat: 1, tipo: "aparencia", aparencia };
}

/**
 * Depois do `pronto`, o painel faz o papel do carregador: `ola` (computador, sem anúncio, na largura da
 * prévia), `abrir` (a prévia mostra o chat aberto, com o balão embaixo) e a aparência da edição.
 */
export function mensagensDoInicio(aparencia: Aparencia): DoCarregador[] {
  return [
    { girumoChat: 1, tipo: "ola", origem: ORIGEM_VAZIA, celular: false, inline: false, largura: TAMANHO_DA_PREVIA.largura },
    { girumoChat: 1, tipo: "abrir", contexto: null },
    mensagemDeAparencia(aparencia),
  ];
}
```

- [ ] **Step 4: Rodar e ver passar**

Rodar `src/lib/chat/aparencia-painel.test.ts`. Expected: 7 testes, PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/lib/chat/aparencia-painel.ts apps/web/src/lib/chat/aparencia-painel.test.ts
git commit -m "feat(chat): pure rules for the appearance tab and its live preview"
```

### Task 5: Prévia e conversa de teste no painel

**Files:**
- Create: `apps/web/src/components/painel/chat/conversa-de-teste.ts`
- Create: `apps/web/src/components/painel/chat/previa-do-chat.tsx`

**Interfaces:**
- Consome: `POST /api/chat-do-site/[id]/teste` → `{ url }` (PR 8); `authenticatedFetch` (`lib/supabase/client`); as regras da Task 4.
- Produz: `pedirConversaDeTeste(id: string): Promise<string | null>`; `abrirConversaDeTeste(id: string, antes: () => Promise<boolean>): Promise<boolean>`; `PreviaDoChat({ chatId, aparencia }: { chatId: string; aparencia: Aparencia })`.

A prévia faz o que o PR 5 deixou combinado: sem carregador, a conversa espera 2 s e desenha encaixada; com o `ola` do painel (origem do painel, `inline: false`) ela desenha o balão e aceita `abrir`. O painel não responde ao `tamanho`: o iframe tem o tamanho fixo do painel aberto (`TAMANHO_DA_PREVIA`). A resposta ao `pronto` vai para a origem do documento, nunca `"*"`, e só a janela do iframe da prévia é ouvida. O `sandbox` não tem `allow-top-navigation`: nada do documento tira o painel da tela. Clicar no botão do WhatsApp na prévia manda `whatsapp` para o painel, que ignora; testar até o fim é com "Abrir conversa de teste" (Task 11), que abre o documento direto numa aba.

`abrirConversaDeTeste` abre a aba ainda no clique e só depois espera (`antes` salva o que mudou, porque o teste desenha o que está salvo). Sem isso o navegador trata a aba como pop-up.

Sem teste automático: os dois arquivos só costuram `fetch`, `postMessage` e estado em volta das regras da Task 4 (testadas). A prova é o Step 5 da Task 6.

- [ ] **Step 1: A conversa de teste**

```ts
// apps/web/src/components/painel/chat/conversa-de-teste.ts
"use client";

import { authenticatedFetch } from "@/lib/supabase/client";

/**
 * A conversa de teste de um chat (PR 9; a rota é do PR 8): `POST /api/chat-do-site/[id]/teste` →
 * `{ url }`, o documento do `www` com token de teste de 30 min. Desenha o que está SALVO. `null` quando
 * não deu (sessão, rede, módulo desligado).
 */
export async function pedirConversaDeTeste(id: string): Promise<string | null> {
  try {
    const r = await authenticatedFetch(`/api/chat-do-site/${encodeURIComponent(id)}/teste`, { method: "POST" });
    if (!r.ok) return null;
    const corpo = (await r.json().catch(() => null)) as { url?: unknown } | null;
    return typeof corpo?.url === "string" && corpo.url !== "" ? corpo.url : null;
  } catch {
    return null;
  }
}

/**
 * Abre a conversa de teste numa aba nova. A aba abre ANTES do pedido, ainda no clique: aberta depois de
 * um `await`, o navegador trata como pop-up e barra. `antes` roda no meio (salvar o que mudou); se der
 * `false`, a aba fecha. Devolve se abriu.
 */
export async function abrirConversaDeTeste(id: string, antes: () => Promise<boolean>): Promise<boolean> {
  const aba = window.open("", "_blank");
  const url = (await antes()) ? await pedirConversaDeTeste(id) : null;
  if (!url) {
    aba?.close();
    return false;
  }
  if (aba) {
    aba.opener = null;
    aba.location.href = url;
  } else {
    window.open(url, "_blank", "noopener");
  }
  return true;
}
```

- [ ] **Step 2: A prévia**

```tsx
// apps/web/src/components/painel/chat/previa-do-chat.tsx
"use client";

import React, { useEffect, useRef, useState } from "react";

import {
  ehPronto,
  mensagemDeAparencia,
  mensagensDoInicio,
  origemDaPrevia,
  TAMANHO_DA_PREVIA,
} from "@/lib/chat/aparencia-painel";
import type { Aparencia } from "@/lib/chat/tipos";

import { pedirConversaDeTeste } from "./conversa-de-teste";

const FOCO = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500";
const SECUNDARIO = `inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-line-200 bg-paper-0 px-4 text-15 font-semibold text-volt-950 transition-colors hover:border-slate-600 ${FOCO}`;

/**
 * A prévia de verdade: o documento de teste do chat (`www`) num iframe. O painel faz o papel do
 * carregador: espera o `pronto`, manda `ola` e `abrir`, e a cada edição manda a aparência nova
 * (`aparencia`, que a conversa só aceita no teste e só da origem do painel). O roteiro é o salvo.
 */
export function PreviaDoChat({ chatId, aparencia }: { chatId: string; aparencia: Aparencia }) {
  const quadro = useRef<HTMLIFrameElement>(null);
  const ultima = useRef(aparencia);
  const [url, setUrl] = useState<string | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [pronto, setPronto] = useState(false);
  const [rodada, setRodada] = useState(0);

  // Um token de teste por montagem (30 min). Outra aba e volta: token novo.
  useEffect(() => {
    let cancelado = false;
    setUrl(null);
    setFalhou(false);
    setPronto(false);
    void pedirConversaDeTeste(chatId).then((u) => {
      if (cancelado) return;
      if (u) setUrl(u);
      else setFalhou(true);
    });
    return () => {
      cancelado = true;
    };
  }, [chatId, rodada]);

  // Só o iframe da prévia, da origem dele, fala aqui; a resposta vai para a mesma origem, nunca "*".
  useEffect(() => {
    const origem = url ? origemDaPrevia(url, window.location.href) : null;
    if (!origem) return;
    function ouvir(e: MessageEvent) {
      const janela = quadro.current?.contentWindow;
      if (!janela || e.source !== janela || e.origin !== origem || !ehPronto(e.data)) return;
      for (const m of mensagensDoInicio(ultima.current)) janela.postMessage(m, origem as string);
      setPronto(true);
    }
    window.addEventListener("message", ouvir);
    return () => window.removeEventListener("message", ouvir);
  }, [url]);

  // Cada edição vai para a prévia na hora; nada é salvo.
  useEffect(() => {
    ultima.current = aparencia;
    const origem = url ? origemDaPrevia(url, window.location.href) : null;
    if (pronto && origem) quadro.current?.contentWindow?.postMessage(mensagemDeAparencia(aparencia), origem);
  }, [aparencia, pronto, url]);

  if (falhou) {
    return (
      <div className="grid justify-items-start gap-3 rounded-xl border border-line-200 bg-canvas-100 p-4">
        <p className="text-15 text-slate-600">Não deu pra abrir a prévia.</p>
        <button type="button" onClick={() => setRodada((n) => n + 1)} className={SECUNDARIO}>
          Tentar de novo
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-full overflow-x-auto rounded-xl bg-canvas-100">
      {url ? (
        <iframe
          ref={quadro}
          src={url}
          title="Prévia do chat"
          width={TAMANHO_DA_PREVIA.largura}
          height={TAMANHO_DA_PREVIA.altura}
          // Sem `allow-top-navigation`: a prévia nunca tira o painel da tela.
          sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
          className="block border-0"
        />
      ) : (
        <div
          aria-hidden="true"
          className="pn-skeleton rounded-xl"
          style={{ width: TAMANHO_DA_PREVIA.largura, height: TAMANHO_DA_PREVIA.altura }}
        />
      )}
    </div>
  );
}
```

- [ ] **Step 3: Tipos e lint**

Na raiz: `npm --workspace apps/web exec tsc -- --noEmit --project tsconfig.json`; em `apps/web`: `npx eslint src/components/painel/chat`. Expected: sem erro e sem saída.

- [ ] **Step 4: Commit**

```powershell
git add apps/web/src/components/painel/chat/conversa-de-teste.ts apps/web/src/components/painel/chat/previa-do-chat.tsx
git commit -m "feat(chat): live chat preview and test conversation helpers in the panel"
```

### Task 6: Aba Aparência

**Files:**
- Modify (troca inteiro o estado vazio do PR 7): `apps/web/src/components/painel/chat/aba-aparencia.tsx`

**Interfaces:**
- Consome: `PropsDaAba` (`./abas`, PR 7) e o `EditorDoChat` dele (`edicao`, `salvo`, `mudar`, `salvar`, `sujo`, `salvando`, `erro`, `limparErro`); `LETRAS_DO_CHAT`, `LIMITES_DA_APARENCIA` (`lib/chat/schema.ts`, PR 2); `corDoSeletor` (`lib/bio/editor-aparencia.ts`); `FOTO_ACEITA`, `problemaDaImagem` (`lib/bio/editor-perfil.ts`); `uploadMediaFile` (`lib/media-upload-client.ts`); `useToast`; as Tasks 4 e 5.
- Produz: `AbaAparencia({ editor }: PropsDaAba)`, mesmo nome e forma do PR 7.

O que a aba edita: `aparencia` inteira e, de `ajustes`, `horario`, `abrirWhatsappSozinho`, `reconhecerRetorno` e `deepLink` (o cartão "Depois que o lead passa" do mockup). Cada mudança vai por `editor.mudar` (nunca mexe em `edicao` no lugar). "Salvar aparência" chama `editor.salvar()`, o mesmo do botão Salvar da casca: manda tudo o que mudou, de qualquer aba, com `rev` (409 vira o aviso de Recarregar da casca). Erro de campo do `PATCH` com caminho `aparencia.*` aparece no topo da aba; a casca já trouxe a pessoa para cá (`abaDoCampo`). Os campos têm `maxLength` dos limites do PR 2, então `ajustes.horario` (que a casca levaria para Instalar) não volta com erro. A caixa "Abrir o chat sozinho" grava `abrirSozinhoSeg` (20 ao ligar, `null` ao desligar); o número ao lado vai de 3 a 120. O `zod` entra no pacote do painel pelo `schema.ts`, como já entra pela bio (`lib/bio/documento.ts`).

- [ ] **Step 1: A aba**

```tsx
// apps/web/src/components/painel/chat/aba-aparencia.tsx
"use client";

import React, { useRef, useState } from "react";
import { ImagePlus, Trash2 } from "lucide-react";

import { useToast } from "@/components/toast";
import { corDoSeletor } from "@/lib/bio/editor-aparencia";
import { FOTO_ACEITA, problemaDaImagem } from "@/lib/bio/editor-perfil";
import {
  ABRIR_SOZINHO_PADRAO,
  avisoDeContraste,
  fotoNoPainel,
  iniciais,
  ROTULO_DA_LETRA,
  textoDoAbrirSozinho,
  urlDaFoto,
} from "@/lib/chat/aparencia-painel";
import { LETRAS_DO_CHAT, LIMITES_DA_APARENCIA } from "@/lib/chat/schema";
import type { Ajustes, Aparencia } from "@/lib/chat/tipos";
import { uploadMediaFile } from "@/lib/media-upload-client";
import { cn } from "@/lib/utils";

import type { PropsDaAba } from "./abas";
import { PreviaDoChat } from "./previa-do-chat";

const FOCO = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500";
const CAMPO =
  "min-h-11 w-full rounded-lg border border-line-200 bg-paper-0 px-3 py-2.5 text-[16px] leading-snug text-volt-950 aria-invalid:border-danger-700 focus-visible:outline-2 focus-visible:outline-cobalt-500";
const ROTULO = "text-15 font-semibold text-volt-950";
const AJUDA = "text-13 text-slate-600";
const AVISO = "text-13 font-medium text-danger-700";
const SECUNDARIO = `inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-line-200 bg-paper-0 px-4 text-15 font-semibold text-volt-950 transition-colors hover:border-slate-600 disabled:cursor-not-allowed disabled:opacity-45 ${FOCO}`;
const PRIMARIO = `inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-lg bg-cobalt-500 px-5 text-15 font-semibold text-paper-0 transition-colors hover:bg-cobalt-700 disabled:cursor-not-allowed disabled:opacity-45 ${FOCO}`;
const CARTAO = "pn-card grid gap-4 rounded-xl p-4 lg:p-5";
const TITULO = "font-brand text-15 font-bold text-volt-950";
const CAIXA = "flex min-h-11 items-start gap-3 text-15 text-volt-950";
const MARCA = "mt-0.5 h-5 w-5 flex-none accent-cobalt-500";

/** Seletor de cor + o código (#RRGGBB), como na bio; avisa quando o texto em cima fica ilegível. */
function CampoDeCor({ id, rotulo, valor, aoMudar }: { id: string; rotulo: string; valor: string; aoMudar: (cor: string) => void }) {
  const [texto, setTexto] = useState(valor);
  const [valorVisto, setValorVisto] = useState(valor);
  if (valor !== valorVisto) {
    setValorVisto(valor);
    setTexto(valor);
  }
  const aviso = avisoDeContraste(valor);
  function mudar(entrada: string) {
    const cor = corDoSeletor(entrada);
    if (cor) aoMudar(cor);
  }
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className={ROTULO}>
        {rotulo}
      </label>
      <div className="flex items-center gap-2">
        <input
          type="color"
          id={id}
          value={valor.toLowerCase()}
          aria-describedby={aviso ? `${id}-aviso` : undefined}
          onChange={(e) => mudar(e.target.value)}
          className={cn("h-11 w-14 flex-none cursor-pointer rounded-lg border border-line-200 bg-paper-0 p-1", FOCO)}
        />
        <input
          type="text"
          aria-label={`${rotulo}, código da cor`}
          value={texto}
          maxLength={7}
          spellCheck={false}
          aria-invalid={corDoSeletor(texto) === null ? true : undefined}
          onChange={(e) => {
            setTexto(e.target.value);
            mudar(e.target.value);
          }}
          onBlur={() => setTexto(valor)}
          className={cn(CAMPO, "w-32 font-data")}
        />
      </div>
      {aviso && (
        <p id={`${id}-aviso`} className={AVISO}>
          {aviso}
        </p>
      )}
    </div>
  );
}

/** Caixa de marcar com o texto ao lado (os interruptores do mockup são caixas). */
function Caixa({ marcada, aoMudar, children, ajuda }: { marcada: boolean; aoMudar: (v: boolean) => void; children: string; ajuda?: string }) {
  return (
    <label className={CAIXA}>
      <input type="checkbox" checked={marcada} onChange={(e) => aoMudar(e.target.checked)} className={MARCA} />
      <span className="grid gap-0.5">
        <span>{children}</span>
        {ajuda && <span className={AJUDA}>{ajuda}</span>}
      </span>
    </label>
  );
}

/** Aba Aparência (PR 9): quem fala, cores e letra, balão, o depois do lead e a prévia de verdade. */
export function AbaAparencia({ editor }: PropsDaAba) {
  const toast = useToast();
  const arquivo = useRef<HTMLInputElement>(null);
  const [enviando, setEnviando] = useState(false);
  const { edicao, salvo } = editor;
  if (!edicao || !salvo) return null;
  const a = edicao.aparencia;
  const ajustes = edicao.ajustes;
  const erro = editor.erro?.campo?.startsWith("aparencia") ? editor.erro.mensagem : null;

  function mudarAparencia(f: (atual: Aparencia) => Aparencia) {
    if (editor.erro?.campo) editor.limparErro();
    editor.mudar((e) => ({ ...e, aparencia: f(e.aparencia) }));
  }
  function mudarBalao(mudanca: Partial<Aparencia["balao"]>) {
    mudarAparencia((x) => ({ ...x, balao: { ...x.balao, ...mudanca } }));
  }
  function mudarCor(chave: keyof Aparencia["cores"], cor: string) {
    mudarAparencia((x) => ({ ...x, cores: { ...x.cores, [chave]: cor } }));
  }
  function mudarAjustes(mudanca: Partial<Ajustes>) {
    if (editor.erro?.campo) editor.limparErro();
    editor.mudar((e) => ({ ...e, ajustes: { ...e.ajustes, ...mudanca } }));
  }

  async function enviarFoto(f: File) {
    const problema = problemaDaImagem(f, "lp-logo");
    if (problema) return toast(problema, "error");
    setEnviando(true);
    try {
      // O upload da bio: direto para o Storage, na loja aberta; o arquivo sai em /api/p/media/<id> no www.
      const { id } = await uploadMediaFile(f, "lp-logo", { naLojaAberta: true });
      mudarAparencia((x) => ({ ...x, foto: urlDaFoto(id) }));
    } catch (e) {
      toast((e as Error).message || "Não deu pra enviar a foto.", "error");
    } finally {
      setEnviando(false);
    }
  }

  const miniatura = fotoNoPainel(a.foto);
  const segundos = a.balao.abrirSozinhoSeg;

  return (
    <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_auto]">
      <div className="grid gap-4">
        {erro && (
          <p role="alert" className="rounded-lg border border-danger-700 bg-paper-0 p-3 text-15 text-danger-700">
            {erro}
          </p>
        )}

        <section aria-labelledby="chat-quem-titulo" className={CARTAO}>
          <h2 id="chat-quem-titulo" className={TITULO}>
            Quem fala no chat
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-1.5">
              <span className={ROTULO}>Nome que aparece no topo</span>
              <input
                type="text"
                value={a.nome}
                maxLength={LIMITES_DA_APARENCIA.nome}
                placeholder="Nome da loja"
                onChange={(e) => mudarAparencia((x) => ({ ...x, nome: e.target.value }))}
                className={CAMPO}
              />
            </label>
            <label className="grid gap-1.5">
              <span className={ROTULO}>Linha de baixo</span>
              <input
                type="text"
                value={a.linha}
                maxLength={LIMITES_DA_APARENCIA.linha}
                onChange={(e) => mudarAparencia((x) => ({ ...x, linha: e.target.value }))}
                className={CAMPO}
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span
              aria-hidden="true"
              className="flex h-14 w-14 flex-none items-center justify-center overflow-hidden rounded-full font-brand text-20 font-bold text-paper-0"
              style={{ backgroundColor: a.cores.topo }}
            >
              {miniatura ? (
                // eslint-disable-next-line @next/next/no-img-element -- miniatura de 56 px; a conversa usa o mesmo endereço sem otimizador
                <img src={miniatura} alt="" className="h-full w-full object-cover" />
              ) : (
                iniciais(a.nome || salvo.nome)
              )}
            </span>
            <input
              ref={arquivo}
              type="file"
              accept={FOTO_ACEITA.join(",")}
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void enviarFoto(f);
              }}
            />
            <button type="button" disabled={enviando} onClick={() => arquivo.current?.click()} className={SECUNDARIO}>
              <ImagePlus className="h-4 w-4" aria-hidden="true" />
              {enviando ? "Enviando…" : a.foto ? "Trocar a foto" : "Enviar foto ou logo"}
            </button>
            {a.foto && (
              <button type="button" onClick={() => mudarAparencia((x) => ({ ...x, foto: null }))} className={SECUNDARIO}>
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                Tirar a foto
              </button>
            )}
            <p className={cn(AJUDA, "basis-full")}>Sem foto, o chat mostra as iniciais.</p>
          </div>
        </section>

        <section aria-labelledby="chat-cores-titulo" className={CARTAO}>
          <h2 id="chat-cores-titulo" className={TITULO}>
            Cores e letra
          </h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <CampoDeCor id="chat-cor-topo" rotulo="Topo" valor={a.cores.topo} aoMudar={(c) => mudarCor("topo", c)} />
            <CampoDeCor id="chat-cor-botoes" rotulo="Botões" valor={a.cores.botoes} aoMudar={(c) => mudarCor("botoes", c)} />
            <CampoDeCor
              id="chat-cor-respostas"
              rotulo="Respostas do visitante"
              valor={a.cores.respostas}
              aoMudar={(c) => mudarCor("respostas", c)}
            />
          </div>
          <label className="grid max-w-xs gap-1.5">
            <span className={ROTULO}>Letra</span>
            <select
              value={a.letra}
              onChange={(e) => mudarAparencia((x) => ({ ...x, letra: e.target.value as Aparencia["letra"] }))}
              className={CAMPO}
            >
              {LETRAS_DO_CHAT.map((l) => (
                <option key={l} value={l}>
                  {ROTULO_DA_LETRA[l]}
                </option>
              ))}
            </select>
          </label>
        </section>

        <section aria-labelledby="chat-balao-titulo" className={CARTAO}>
          <h2 id="chat-balao-titulo" className={TITULO}>
            Balão flutuante
          </h2>
          <label className="grid gap-1.5">
            <span className={ROTULO}>Texto ao lado do balão</span>
            <input
              type="text"
              value={a.balao.texto}
              maxLength={LIMITES_DA_APARENCIA.textoDoBalao}
              onChange={(e) => mudarBalao({ texto: e.target.value })}
              className={CAMPO}
            />
            <span className={AJUDA}>Deixe vazio para mostrar só o círculo.</span>
          </label>
          <fieldset className="grid gap-1.5">
            <legend className={ROTULO}>Lado da tela</legend>
            <div className="mt-1.5 flex gap-2">
              {(["direita", "esquerda"] as const).map((lado) => (
                <button
                  key={lado}
                  type="button"
                  aria-pressed={a.balao.lado === lado}
                  onClick={() => mudarBalao({ lado })}
                  className={cn(SECUNDARIO, a.balao.lado === lado && "border-2 border-volt-950")}
                >
                  {lado === "direita" ? "Direita" : "Esquerda"}
                </button>
              ))}
            </div>
          </fieldset>
          <Caixa
            marcada={segundos !== null}
            aoMudar={(v) => mudarBalao({ abrirSozinhoSeg: v ? ABRIR_SOZINHO_PADRAO : null })}
          >
            {textoDoAbrirSozinho(segundos)}
          </Caixa>
          {segundos !== null && (
            <label className="ml-8 grid max-w-[12rem] gap-1.5">
              <span className={ROTULO}>Segundos na página antes de abrir</span>
              <input
                type="number"
                inputMode="numeric"
                min={LIMITES_DA_APARENCIA.abrirSozinhoMin}
                max={LIMITES_DA_APARENCIA.abrirSozinhoMax}
                value={segundos}
                onChange={(e) => {
                  const n = Math.round(Number(e.target.value));
                  const limitado = Math.min(LIMITES_DA_APARENCIA.abrirSozinhoMax, Math.max(LIMITES_DA_APARENCIA.abrirSozinhoMin, n || 0));
                  mudarBalao({ abrirSozinhoSeg: limitado });
                }}
                className={cn(CAMPO, "font-data")}
              />
            </label>
          )}
          <Caixa marcada={a.balao.telaCheiaNoCelular} aoMudar={(v) => mudarBalao({ telaCheiaNoCelular: v })}>
            No celular, abrir em tela cheia
          </Caixa>
        </section>

        <section aria-labelledby="chat-depois-titulo" className={CARTAO}>
          <h2 id="chat-depois-titulo" className={TITULO}>
            Depois que o lead passa
          </h2>
          <label className="grid gap-1.5">
            <span className={ROTULO}>Horário de atendimento (aparece no final)</span>
            <input
              type="text"
              value={ajustes.horario}
              maxLength={LIMITES_DA_APARENCIA.horario}
              placeholder="Ex.: “A vendedora responde de segunda a sexta, das 8h às 18h.”"
              onChange={(e) => mudarAjustes({ horario: e.target.value })}
              className={CAMPO}
            />
          </label>
          <Caixa marcada={ajustes.abrirWhatsappSozinho} aoMudar={(v) => mudarAjustes({ abrirWhatsappSozinho: v })}>
            Abrir o WhatsApp sozinho depois de 3 segundos
          </Caixa>
          <Caixa marcada={ajustes.reconhecerRetorno} aoMudar={(v) => mudarAjustes({ reconhecerRetorno: v })}>
            Reconhecer quem já respondeu neste aparelho e ir direto ao WhatsApp
          </Caixa>
          <Caixa
            marcada={ajustes.deepLink}
            aoMudar={(v) => mudarAjustes({ deepLink: v })}
            ajuda="Se o aplicativo não abrir, o chat tenta o link normal e o botão continua na tela. É o mesmo jeito dos links de grupo."
          >
            No celular, abrir direto o aplicativo do WhatsApp
          </Caixa>
        </section>

        <div className="flex justify-end">
          <button type="button" disabled={!editor.sujo || editor.salvando} onClick={() => void editor.salvar()} className={PRIMARIO}>
            {editor.salvando ? "Salvando…" : "Salvar aparência"}
          </button>
        </div>
      </div>

      <section aria-labelledby="chat-previa-titulo" className={cn(CARTAO, "lg:sticky lg:top-4 lg:w-[440px]")}>
        <h2 id="chat-previa-titulo" className={TITULO}>
          Como fica no site
        </h2>
        <PreviaDoChat chatId={salvo.id} aparencia={a} />
        <p className={AJUDA}>
          O chat roda dentro de uma moldura própria: as cores e a letra daqui não mexem no site do cliente, e o estilo do site não
          quebra o chat.
        </p>
        <p className={AJUDA}>A prévia usa o roteiro salvo. Para ir até o WhatsApp, use “Abrir conversa de teste” na aba Instalar.</p>
      </section>
    </div>
  );
}
```

- [ ] **Step 2: Tipos e lint**

Como no Step 3 da Task 5. Expected: sem erro e sem saída.

- [ ] **Step 3: Testes do painel do chat**

Rodar `src/components/painel/chat/editor.test.ts` (PR 7). Expected: PASS. O teste da casca monta a aba ativa com `renderToStaticMarkup`; se ele montar a aba Aparência com um `editor` de mentira sem `salvo`, a aba devolve `null` e o teste continua passando. Se algum teste do PR 7 conferir o texto do estado vazio ("Em breve você escolhe aqui…"), trocar a asserção pelo título `Quem fala no chat` (a aba agora tem conteúdo).

- [ ] **Step 4: Commit**

```powershell
git add apps/web/src/components/painel/chat/aba-aparencia.tsx
git commit -m "feat(chat): appearance tab with live preview"
```

- [ ] **Step 5: Prova na tela (dev)**

Em `apps/web`, com `.env.local` de dev (no CI não há; fazer onde houver, como no PR 7): `npm run dev`, entrar como dono numa loja de teste com `chat_enabled`, abrir um chat em `/painel/chat-do-site/<id>?aba=aparencia`. Conferir, nesta ordem:

1. A prévia carrega o chat aberto, com o balão embaixo, nas cores salvas.
2. Trocar a cor do Topo: a prévia muda na hora, sem recarregar; "Salvar aparência" fica ativo.
3. Trocar o nome, a linha e o texto do balão: a prévia troca os três. Escolher "Esquerda": o painel e o balão passam para a esquerda.
4. Enviar uma foto PNG pequena: a miniatura aparece na aba e na prévia. "Tirar a foto": voltam as iniciais.
5. Escolher `#808080` no Topo: aparece o aviso de contraste.
6. Salvar, recarregar a página: tudo volta como foi salvo. No console do painel, mandar uma mensagem torta à prévia: `document.querySelector('iframe[title="Prévia do chat"]').contentWindow.postMessage({ girumoChat: 1, tipo: "aparencia", aparencia: {} }, "*")`. Nada muda (a conversa descarta a mensagem).
7. Em dev a prévia é `http://localhost:3000/chat/<id>?teste=…` (mesma origem); em produção é o `www`, e o `frame-src` da Task 3 é o que deixa carregar. Se a prévia ficar em branco em produção, o console do painel mostra a recusa da CSP.

### Task 7: Gate e PR da Parte 1

**Files:** nenhum novo.

- [ ] **Step 1: Gate**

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

- [ ] **Step 2: Abrir o PR**

```powershell
git push -u origin feat/chat-pr9-aparencia-instalar-p1
gh pr create --base main --title "feat(chat): appearance tab with live preview (PR 9, part 1)" --body-file .claude/pr9-p1.md
```

Corpo (`.claude/pr9-p1.md`, fora do commit):

```markdown
## What

Chat do site, PR 9 part 1: the Appearance tab.

- The test conversation accepts a new `aparencia` message, only in test mode, only after `ola`, only from the panel origin (`https://app.girumo.com.br` or its own origin in dev/preview), validated field by field. It redraws the screen without losing the conversation.
- Panel static CSP: `frame-src` gains `https://${PUBLIC_SITE_HOST}` so the panel can frame the test document on `www`. Nothing else changes; `X-Frame-Options: DENY` stays.
- Appearance tab: who talks, colors and font (with a contrast warning), floating bubble, after-qualified settings (including the WhatsApp app deep link), and a live preview. The photo reuses the bio media upload (`lp-logo`) served at `/api/p/media/<id>` on `www`.
- Widget bundle regenerated (`npm run chat:build`).

## How to test

See Task 6, Step 5 of `docs/superpowers/plans/2026-12-06-chat-do-site-pr9-aparencia-instalar.md`.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
```

(Mais as linhas de atribuição da sessão, se houver.)

- [ ] **Step 3: Fechar o loop**

CI verde → mergear → apagar a branch, na mesma sessão. O card `chat-do-site` não muda aqui: o `blocker` é reescrito no fim da Parte 2 (Task 12).

---

## Parte 2 — Instalar

Worktree `chat-pr9-p2`, branch `feat/chat-pr9-aparencia-instalar-p2`, criado de `origin/main` **depois** do merge da Parte 1 (conferir com o segundo `ls-tree` de "Antes de começar").

### Task 8: Regras puras da aba Instalar

**Files:**
- Create: `apps/web/src/lib/chat/instalar.ts`
- Test: `apps/web/src/lib/chat/instalar.test.ts`

**Interfaces:**
- Consome: `getPublicSiteUrl` (`lib/brand.ts`); `normalizarDominio` (`lib/chat/dominios.ts`, PR 2); `MAX_DOMINIOS` (`lib/chat/painel.ts`, PR 7); `Ajustes` (`lib/chat/tipos.ts`); `normalizeWhatsappBR` (`lib/pages/phone.ts`); `conferidoHa` (`lib/painel/grupos.ts`).
- Produz: tipos `SiteDaInstalacao`, `CampanhaComPixel`, `LinkDeCampanha`, `RespostaDaInstalacao`; `TEXTO_DA_INSTALACAO`; `CODIGO_DO_ENCAIXE`, `CODIGO_DO_BOTAO`; `linhaDeInstalacao(publicId, site?)`, `textoParaQuemCuidaDoSite(linha, dominios)`, `linksParaMandar(texto)`, `lerSiteNovo(bruto, atuais)`, `numeroDaVendedora(bruto)`, `numeroNaTela(digitos)`, `situacaoDoSite(ultima, agora)`, `sitesComConversa(dominios, lidos)`, `situacaoDoTeste(sites, agora)`, `avisoDoDestino(ajustes, links)`, `avisoDeLeadEmDobro(ajustes, links)`, `avisoDoPixelDoServidor(ajustes, campaignId, campanhas)`.

Puro, sem zod nem `server-only`: a aba importa daqui, e a rota e a store usam os tipos. A linha de instalação é sempre o `www` (`getPublicSiteUrl()`), igual à constante do índice. O site novo passa pelo mesmo `normalizarDominio` que o `PATCH` usa, então o que a tela aceita o servidor aceita. O número da vendedora fica só em dígitos com o 55 (o formato de `Destino.numero` do PR 2); vazio é aceito na edição, e o aviso "sem ele o chat não publica" fica na tela até alguém preencher.

- [ ] **Step 1: Escrever o teste**

```ts
// apps/web/src/lib/chat/instalar.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";

import type { Ajustes } from "@/lib/chat/tipos";

import {
  avisoDeLeadEmDobro,
  avisoDoDestino,
  avisoDoPixelDoServidor,
  lerSiteNovo,
  linhaDeInstalacao,
  linksParaMandar,
  numeroDaVendedora,
  numeroNaTela,
  sitesComConversa,
  situacaoDoSite,
  situacaoDoTeste,
  TEXTO_DA_INSTALACAO,
  textoParaQuemCuidaDoSite,
  type LinkDeCampanha,
} from "./instalar";

const AGORA = new Date("2026-12-07T15:00:00.000Z");
const ID = "gw_abcdefgh12345678";
const LINK = "7a6b5c4d-3e2f-4a1b-9c8d-7e6f5a4b3c2d";
const CAMPANHA = "3f0c9a2e-1b4d-4c6e-8a7f-0d1e2f3a4b5c";
const AJUSTES: Ajustes = {
  destino: { tipo: "mensagem" },
  deepLink: true,
  abrirWhatsappSozinho: true,
  reconhecerRetorno: true,
  horario: "",
  pixel: { navegador: true, servidor: true },
  privacidadeUrl: null,
};
const grupo = (trackedLinkId: string, pixel = AJUSTES.pixel): Ajustes => ({ ...AJUSTES, destino: { tipo: "grupo", trackedLinkId }, pixel });

test("linhaDeInstalacao: o www, o w.js e o id público", () => {
  assert.equal(
    linhaDeInstalacao(ID, "https://www.girumo.com.br"),
    '<script async src="https://www.girumo.com.br/chat/w.js" data-girumo-chat="gw_abcdefgh12345678"></script>',
  );
});

test("texto para quem cuida do site: a linha inteira e os sites; sem site, pede o endereço", () => {
  const linha = linhaDeInstalacao(ID, "https://www.girumo.com.br");
  const com = textoParaQuemCuidaDoSite(linha, ["loja-exemplo.com.br", "www.loja-exemplo.com.br"]);
  assert.ok(com.includes(`\n${linha}\n`));
  assert.ok(com.includes("O chat só abre nestes endereços: loja-exemplo.com.br, www.loja-exemplo.com.br."));
  assert.ok(com.startsWith("Oi! Preciso colocar o chat da loja no site."));
  assert.ok(textoParaQuemCuidaDoSite(linha, []).includes("Me avise o endereço do site"));
  const { whatsapp, email } = linksParaMandar(com);
  assert.equal(whatsapp, `https://wa.me/?text=${encodeURIComponent(com)}`);
  assert.equal(decodeURIComponent(email.split("&body=")[1]), com);
  assert.ok(email.startsWith("mailto:?subject=Chat%20da%20loja%20no%20site&body="));
});

test("lerSiteNovo: normaliza, recusa repetido, Girumo, lixo e o 11º", () => {
  assert.deepEqual(lerSiteNovo("https://WWW.Loja-Exemplo.com.br/kits?x=1", []), { ok: true, dominio: "www.loja-exemplo.com.br" });
  assert.deepEqual(lerSiteNovo("loja-exemplo.com.br", ["loja-exemplo.com.br"]), { ok: false, erro: TEXTO_DA_INSTALACAO.siteRepetido });
  for (const lixo of ["", "não é site", "localhost", "192.168.0.1", "www.girumo.com.br", "loja-exemplo.vercel.app"]) {
    assert.deepEqual(lerSiteNovo(lixo, []), { ok: false, erro: TEXTO_DA_INSTALACAO.siteInvalido }, lixo);
  }
  const dez = Array.from({ length: 10 }, (_, i) => `s${i}.loja-exemplo.com.br`);
  assert.deepEqual(lerSiteNovo("loja-exemplo.com.br", dez), { ok: false, erro: TEXTO_DA_INSTALACAO.sitesDemais });
});

test("número da vendedora: vazio vale, guarda dígitos com 55, recusa o que não é do Brasil", () => {
  assert.deepEqual(numeroDaVendedora("  "), { ok: true, numero: "" });
  assert.deepEqual(numeroDaVendedora("(11) 90000-0000"), { ok: true, numero: "5511900000000" });
  assert.deepEqual(numeroDaVendedora("+55 11 90000-0000"), { ok: true, numero: "5511900000000" });
  assert.deepEqual(numeroDaVendedora("1190000000"), { ok: true, numero: "551190000000" });
  for (const ruim of ["123", "(05) 90000-0000", "abc"]) {
    assert.deepEqual(numeroDaVendedora(ruim), { ok: false, erro: TEXTO_DA_INSTALACAO.numeroInvalido }, ruim);
  }
  assert.equal(numeroNaTela("5511900000000"), "(11) 90000-0000");
  assert.equal(numeroNaTela("551190000000"), "(11) 9000-0000");
  assert.equal(numeroNaTela(""), "");
  assert.equal(numeroNaTela("447700900000"), "447700900000");
});

test("situação por site e do teste", () => {
  assert.equal(situacaoDoSite("2026-12-07T14:56:00.000Z", AGORA), "Conversa recebida · há 4 min");
  assert.equal(situacaoDoSite(null, AGORA), "Sem conversa ainda");
  const sites = sitesComConversa(
    ["loja-exemplo.com.br", "www.loja-exemplo.com.br", "novo.loja-exemplo.com.br"],
    [
      { dominio: "loja-exemplo.com.br", ultimaConversa: "2026-12-07T12:00:00.000Z" },
      { dominio: "www.loja-exemplo.com.br", ultimaConversa: "2026-12-07T14:56:00.000Z" },
      { dominio: "removido.loja-exemplo.com.br", ultimaConversa: "2026-12-07T14:59:00.000Z" },
    ],
  );
  assert.deepEqual(sites[2], { dominio: "novo.loja-exemplo.com.br", ultimaConversa: null });
  assert.deepEqual(situacaoDoTeste(sites, AGORA), {
    instalado: true,
    titulo: "Instalado",
    texto: "Última conversa há 4 min, em www.loja-exemplo.com.br.",
  });
  assert.deepEqual(situacaoDoTeste([{ dominio: "loja-exemplo.com.br", ultimaConversa: null }], AGORA), {
    instalado: false,
    titulo: "Ainda sem conversa",
    texto: TEXTO_DA_INSTALACAO.semConversaNoTeste,
  });
  assert.equal(situacaoDoTeste([], AGORA).instalado, false);
});

test("avisos do destino e do pixel", () => {
  const links: LinkDeCampanha[] = [{ id: LINK, campanhaId: CAMPANHA, nome: "Campanha Exemplo", mandaLeadNoLink: true }];
  assert.equal(avisoDoDestino({ ...AJUSTES, destino: { tipo: "whatsapp", numero: "" } }, links), TEXTO_DA_INSTALACAO.semNumero);
  assert.equal(avisoDoDestino({ ...AJUSTES, destino: { tipo: "whatsapp", numero: "5511900000000" } }, links), null);
  assert.equal(avisoDoDestino(grupo(""), links), TEXTO_DA_INSTALACAO.semLink);
  assert.equal(avisoDoDestino(grupo(""), []), TEXTO_DA_INSTALACAO.semLinksNaLoja);
  assert.equal(avisoDoDestino(AJUSTES, []), null);

  assert.equal(avisoDeLeadEmDobro(grupo(LINK), links), TEXTO_DA_INSTALACAO.leadEmDobro);
  assert.equal(avisoDeLeadEmDobro(grupo(LINK, { navegador: false, servidor: true }), links), TEXTO_DA_INSTALACAO.leadEmDobro);
  assert.equal(avisoDeLeadEmDobro(grupo(LINK, { navegador: false, servidor: false }), links), null);
  assert.equal(avisoDeLeadEmDobro(grupo(LINK), [{ ...links[0], mandaLeadNoLink: false }]), null);
  assert.equal(avisoDeLeadEmDobro(AJUSTES, links), null);

  const campanhas = [{ id: CAMPANHA, nome: "Campanha Exemplo" }];
  assert.equal(avisoDoPixelDoServidor(AJUSTES, CAMPANHA, campanhas), null);
  assert.equal(avisoDoPixelDoServidor(AJUSTES, null, campanhas), TEXTO_DA_INSTALACAO.escolhaACampanha);
  assert.equal(avisoDoPixelDoServidor(AJUSTES, "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b", campanhas), TEXTO_DA_INSTALACAO.campanhaSemPixel);
  assert.equal(avisoDoPixelDoServidor(AJUSTES, null, []), TEXTO_DA_INSTALACAO.semCampanhaComPixel);
  assert.equal(avisoDoPixelDoServidor({ ...AJUSTES, pixel: { navegador: true, servidor: false } }, null, []), null);
});
```

- [ ] **Step 2: Rodar e ver falhar**

Rodar `src/lib/chat/instalar.test.ts`. Expected: FAIL, `Cannot find module './instalar'`.

- [ ] **Step 3: Implementar**

```ts
// apps/web/src/lib/chat/instalar.ts
import { getPublicSiteUrl } from "@/lib/brand";
import { normalizarDominio } from "@/lib/chat/dominios";
import { MAX_DOMINIOS } from "@/lib/chat/painel";
import type { Ajustes } from "@/lib/chat/tipos";
import { normalizeWhatsappBR } from "@/lib/pages/phone";
import { conferidoHa } from "@/lib/painel/grupos";

/**
 * Regras puras da aba Instalar do chat (PR 9) e o formato da `GET /api/chat-do-site/[id]/instalacao`.
 * Roda no navegador e nos testes: sem zod e sem `server-only`.
 */

/** Um site autorizado e a última conversa recebida dali (`chat_sessions.embed_origin`); `null` = nenhuma. */
export type SiteDaInstalacao = { dominio: string; ultimaConversa: string | null };
/** Campanha da loja com pixel e token da API de Conversões: pode emprestar os dois ao Lead do servidor. */
export type CampanhaComPixel = { id: string; nome: string };
/** Link mestre de uma campanha (o `/r/<slug>`): o destino `grupo` guarda o `id`. */
export type LinkDeCampanha = { id: string; campanhaId: string; nome: string; mandaLeadNoLink: boolean };
export type RespostaDaInstalacao = { sites: SiteDaInstalacao[]; campanhasComPixel: CampanhaComPixel[]; links: LinkDeCampanha[] };

export const TEXTO_DA_INSTALACAO = {
  siteInvalido: "Endereço de site inválido. Use só o domínio, como loja-exemplo.com.br.",
  siteRepetido: "Esse site já está na lista.",
  sitesDemais: `No máximo ${MAX_DOMINIOS} sites.`,
  numeroInvalido: "Número inválido. Use DDD e número, como (11) 90000-0000.",
  semNumero: "Coloque o número que recebe: sem ele o chat não publica.",
  semLink: "Escolha o grupo: sem ele o chat não publica.",
  semLinksNaLoja: "Nenhuma campanha da loja tem link rastreado ainda. Crie a campanha antes.",
  leadEmDobro:
    "A campanha deste grupo já manda o Lead quando a pessoa toca no link. Com o pixel do chat ligado, o Meta conta a mesma pessoa duas vezes. Desligue “Disparar o evento no clique do link” nas integrações da campanha, ou desligue o pixel aqui.",
  semCampanhaComPixel:
    "Nenhuma campanha da loja tem pixel e token da API de Conversões. Configure nas integrações de uma campanha para mandar o Lead pelo servidor.",
  escolhaACampanha: "Escolha a campanha do pixel: sem ela o Lead não vai pelo servidor.",
  campanhaSemPixel: "A campanha escolhida não tem mais pixel e token. Escolha outra.",
  semConversaNoTeste: "Cole a linha no site e responda o chat por lá: a conversa aparece aqui.",
} as const;

/** O que o lojista cola antes do `</body>` (decisão 1 do índice: sempre o `www`). */
export function linhaDeInstalacao(publicId: string, site: string = getPublicSiteUrl()): string {
  return `<script async src="${site}/chat/w.js" data-girumo-chat="${publicId}"></script>`;
}

/** O bloco do chat encaixado na página (PR 6; altura por `data-altura`, de 320 a 2000, padrão 640). */
export const CODIGO_DO_ENCAIXE = "<div data-girumo-chat-inline></div>";
/** Um botão da loja que abre a conversa; `data-girumo-chat-contexto` vai junto como "Interesse". */
export const CODIGO_DO_BOTAO = '<button type="button" data-girumo-chat-abrir data-girumo-chat-contexto="Kit Verão">Fale com a gente</button>';

/** O texto pronto de "Mandar para quem cuida do site". */
export function textoParaQuemCuidaDoSite(linha: string, dominios: readonly string[]): string {
  const sites =
    dominios.length > 0
      ? `O chat só abre nestes endereços: ${dominios.join(", ")}.`
      : "Me avise o endereço do site: o chat só abre nos endereços que eu cadastrar.";
  return [
    "Oi! Preciso colocar o chat da loja no site.",
    "É só colar esta linha antes de </body>, em todas as páginas onde o chat pode aparecer:",
    "",
    linha,
    "",
    sites,
    "Para o chat ficar dentro de uma página, coloque <div data-girumo-chat-inline></div> onde ele deve aparecer.",
  ].join("\n");
}

/** WhatsApp sem número (a pessoa escolhe o contato) e e-mail sem destinatário, os dois com o texto. */
export function linksParaMandar(texto: string): { whatsapp: string; email: string } {
  return {
    whatsapp: `https://wa.me/?text=${encodeURIComponent(texto)}`,
    email: `mailto:?subject=${encodeURIComponent("Chat da loja no site")}&body=${encodeURIComponent(texto)}`,
  };
}

/** O site digitado em "Adicionar site", normalizado como o `PATCH` vai gravar (`normalizarDominio`). */
export function lerSiteNovo(bruto: string, atuais: readonly string[]): { ok: true; dominio: string } | { ok: false; erro: string } {
  const dominio = normalizarDominio(bruto);
  if (!dominio) return { ok: false, erro: TEXTO_DA_INSTALACAO.siteInvalido };
  if (atuais.includes(dominio)) return { ok: false, erro: TEXTO_DA_INSTALACAO.siteRepetido };
  if (atuais.length >= MAX_DOMINIOS) return { ok: false, erro: TEXTO_DA_INSTALACAO.sitesDemais };
  return { ok: true, dominio };
}

/**
 * "Número que recebe": vazio vale (o rascunho aceita, o publicar do PR 8 cobra); preenchido passa por
 * `normalizeWhatsappBR` e vai como dígitos com o 55 (`ajustesSchema`: 10 a 15 dígitos).
 */
export function numeroDaVendedora(bruto: string): { ok: true; numero: string } | { ok: false; erro: string } {
  if (bruto.trim() === "") return { ok: true, numero: "" };
  const e164 = normalizeWhatsappBR(bruto);
  return e164 ? { ok: true, numero: e164.slice(1) } : { ok: false, erro: TEXTO_DA_INSTALACAO.numeroInvalido };
}

/** Os dígitos guardados na tela: "5511900000000" → "(11) 90000-0000". O que não é número do Brasil fica como está. */
export function numeroNaTela(digitos: string): string {
  const d = digitos.indexOf("55") === 0 && (digitos.length === 12 || digitos.length === 13) ? digitos.slice(2) : "";
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return digitos;
}

/** A linha de situação de cada site autorizado. */
export function situacaoDoSite(ultimaConversa: string | null, agora: Date): string {
  const ha = conferidoHa(ultimaConversa, agora);
  return ha ? `Conversa recebida · ${ha}` : "Sem conversa ainda";
}

/**
 * Os sites da edição (inclusive os que ainda não foram salvos) com a última conversa que a rota achou.
 * Site novo, ou que a rota não conhece, sai sem conversa.
 */
export function sitesComConversa(dominios: readonly string[], lidos: readonly SiteDaInstalacao[]): SiteDaInstalacao[] {
  return dominios.map((dominio) => ({ dominio, ultimaConversa: lidos.find((s) => s.dominio === dominio)?.ultimaConversa ?? null }));
}

/** O cartão "Testar": a conversa mais recente entre todos os sites. */
export function situacaoDoTeste(
  sites: readonly SiteDaInstalacao[],
  agora: Date,
): { instalado: true; titulo: "Instalado"; texto: string } | { instalado: false; titulo: "Ainda sem conversa"; texto: string } {
  let ultimo: SiteDaInstalacao | null = null;
  for (const s of sites) {
    if (s.ultimaConversa && (!ultimo || s.ultimaConversa > (ultimo.ultimaConversa as string))) ultimo = s;
  }
  const ha = ultimo ? conferidoHa(ultimo.ultimaConversa, agora) : "";
  if (!ultimo || !ha) return { instalado: false, titulo: "Ainda sem conversa", texto: TEXTO_DA_INSTALACAO.semConversaNoTeste };
  return { instalado: true, titulo: "Instalado", texto: `Última conversa ${ha}, em ${ultimo.dominio}.` };
}

/** O que falta no destino escolhido (o PR 8 barra a publicação; aqui só avisa). */
export function avisoDoDestino(ajustes: Ajustes, links: readonly LinkDeCampanha[]): string | null {
  const d = ajustes.destino;
  if (d.tipo === "whatsapp" && d.numero === "") return TEXTO_DA_INSTALACAO.semNumero;
  if (d.tipo === "grupo" && links.length === 0) return TEXTO_DA_INSTALACAO.semLinksNaLoja;
  if (d.tipo === "grupo" && d.trackedLinkId === "") return TEXTO_DA_INSTALACAO.semLink;
  return null;
}

/**
 * Lead em dobro: destino `grupo` cuja campanha já dispara o Lead no clique do `/r/`, com o pixel do chat
 * ligado (no navegador ou no servidor). A mesma pessoa contaria duas vezes, com `event_id` diferente.
 */
export function avisoDeLeadEmDobro(ajustes: Ajustes, links: readonly LinkDeCampanha[]): string | null {
  const d = ajustes.destino;
  if (d.tipo !== "grupo" || (!ajustes.pixel.navegador && !ajustes.pixel.servidor)) return null;
  return links.some((l) => l.id === d.trackedLinkId && l.mandaLeadNoLink) ? TEXTO_DA_INSTALACAO.leadEmDobro : null;
}

/** "Enviar o Lead também pelo servidor" sem campanha que empreste pixel e token. */
export function avisoDoPixelDoServidor(
  ajustes: Ajustes,
  campaignId: string | null,
  campanhas: readonly CampanhaComPixel[],
): string | null {
  if (!ajustes.pixel.servidor) return null;
  if (campanhas.length === 0) return TEXTO_DA_INSTALACAO.semCampanhaComPixel;
  if (campaignId === null) return TEXTO_DA_INSTALACAO.escolhaACampanha;
  return campanhas.some((c) => c.id === campaignId) ? null : TEXTO_DA_INSTALACAO.campanhaSemPixel;
}
```

- [ ] **Step 4: Rodar e ver passar**

Rodar `src/lib/chat/instalar.test.ts`. Expected: 6 testes, PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/lib/chat/instalar.ts apps/web/src/lib/chat/instalar.test.ts
git commit -m "feat(chat): pure install rules for the chat panel"
```

### Task 9: Store de leitura da instalação

**Files:**
- Create: `apps/web/src/lib/stores/chat-instalacao.ts`
- Test: `apps/web/src/lib/stores/chat-instalacao.test.ts`

**Interfaces:**
- Consome: `opcoesDePixel` (`lib/bling/eventos-meta.ts`); `readIntegracoes` (`lib/campaigns/settings.ts`); `ancestraisDoChat` (`lib/chat/dominios.ts`, PR 2); `listCampaignGroups`, `CampaignGroup` (`lib/stores/campaign-groups.ts`); `getSupabaseAdmin`; os tipos da Task 8.
- Produz: `LinkMestre`; `ultimasConversasPorSite(tenantId, flowId, dominios): Promise<SiteDaInstalacao[]>`; `linksMestres(tenantId, campanhas): Promise<LinkMestre[]>`; `montarInstalacao(campanhas, mestres, sites): RespostaDaInstalacao`; `dadosDaInstalacao(tenantId, chat: { id; dominios }): Promise<RespostaDaInstalacao>`.

Só leitura, e **toda** consulta com `.eq("tenant_id", tenantId)` (service-role; o filtro é a proteção). Nenhuma tabela nova, nenhuma migração: `chat_sessions.embed_origin` e o índice `(tenant_id, flow_id, created_at desc)` são do PR 1. Uma consulta por site (no máximo 10), cada uma com `limit 1`. Campanha com pixel é a regra de `opcoesDePixel` (pixel e token), a mesma das vendas do Bling, porque o Lead pelo servidor precisa dos dois. O link mestre é o `tracked_links` cujo `slug` é o da campanha e cujo `campaign_group_id` é ela (a regra do `linksMestresDasCampanhas` da bio).

- [ ] **Step 1: Escrever o teste**

```ts
// apps/web/src/lib/stores/chat-instalacao.test.ts
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { dadosDaInstalacao, montarInstalacao } from "./chat-instalacao";

/** A loja "loja-b" contra um PostgREST de mentira. Dados inventados. */
const chamadas: Chamada[] = [];
let tabelas: Record<string, Resposta> = {};
const mundo = servirRastreio({ chamadas, papel: () => "owner", tabelas: () => tabelas });

const CHAT = "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a";
const COM_PIXEL = "3f0c9a2e-1b4d-4c6e-8a7f-0d1e2f3a4b5c";
const SEM_PIXEL = "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b";
const LINK = "7a6b5c4d-3e2f-4a1b-9c8d-7e6f5a4b3c2d";
const TOKEN = "a".repeat(60);
const meta = (m: Record<string, unknown>) => ({ settings: { integracoes: { meta: m } } });

const CAMPANHAS = [
  {
    id: COM_PIXEL,
    tenant_id: "loja-b",
    name: "Campanha Exemplo",
    slug: "campanha-exemplo",
    metadata: meta({ pixel_id: "000000000000000", capi_token: TOKEN, evento: "Lead", enviar_no_link: true }),
  },
  { id: SEM_PIXEL, tenant_id: "loja-b", name: "Outra Campanha", slug: "outra-campanha", metadata: meta({ pixel_id: "000000000000000" }) },
];

const daLoja = (c: Chamada) => c.url.searchParams.get("tenant_id") === "eq.loja-b";

beforeEach(() => {
  chamadas.length = 0;
  tabelas = {
    "GET /rest/v1/campaign_groups": (c: Chamada) => ({ status: 200, corpo: daLoja(c) ? CAMPANHAS : [] }),
    "GET /rest/v1/tracked_links": (c: Chamada) => ({
      status: 200,
      corpo: daLoja(c)
        ? [
            { id: LINK, slug: "campanha-exemplo", campaign_group_id: COM_PIXEL },
            // Mesmo slug de campanha, mas de outra campanha: não é o mestre.
            { id: "1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e", slug: "outra-campanha", campaign_group_id: COM_PIXEL },
          ]
        : [],
    }),
    "GET /rest/v1/chat_sessions": (c: Chamada) => {
      // `in.(a,b)`: o supabase-js só põe aspas em valor com vírgula ou parêntese.
      const origens = (c.url.searchParams.get("embed_origin") ?? "").replace(/^in\.\(|\)$/g, "").split(",");
      const doChat = daLoja(c) && c.url.searchParams.get("flow_id") === `eq.${CHAT}`;
      return { status: 200, corpo: doChat && origens.includes("https://loja-exemplo.com.br") ? [{ created_at: "2026-12-07T14:56:00.000Z" }] : [] };
    },
  };
});

test("dadosDaInstalacao: última conversa por site, campanhas com pixel e links mestres, tudo da loja", async () => {
  const r = await dadosDaInstalacao("loja-b", { id: CHAT, dominios: ["loja-exemplo.com.br", "outra.loja-exemplo.com.br"] });
  assert.deepEqual(r, {
    sites: [
      { dominio: "loja-exemplo.com.br", ultimaConversa: "2026-12-07T14:56:00.000Z" },
      { dominio: "outra.loja-exemplo.com.br", ultimaConversa: null },
    ],
    campanhasComPixel: [{ id: COM_PIXEL, nome: "Campanha Exemplo" }],
    links: [{ id: LINK, campanhaId: COM_PIXEL, nome: "Campanha Exemplo", mandaLeadNoLink: true }],
  });
  const banco = mundo.doBanco();
  assert.ok(banco.length > 0);
  for (const c of banco) assert.equal(c.url.searchParams.get("tenant_id"), "eq.loja-b", c.url.pathname);
  const sessoes = banco.filter((c) => c.url.pathname === "/rest/v1/chat_sessions");
  assert.equal(sessoes.length, 2);
  for (const c of sessoes) {
    assert.equal(c.url.searchParams.get("flow_id"), `eq.${CHAT}`);
    assert.equal(c.url.searchParams.get("limit"), "1");
    assert.equal(c.url.searchParams.get("order"), "created_at.desc");
  }
  assert.equal(
    sessoes[0].url.searchParams.get("embed_origin"),
    "in.(https://loja-exemplo.com.br,https://www.loja-exemplo.com.br)",
  );
  assert.deepEqual(mundo.escritas(), []);
});

test("sem site e sem campanha: nenhuma consulta de sessão nem de link", async () => {
  tabelas["GET /rest/v1/campaign_groups"] = [];
  const r = await dadosDaInstalacao("loja-b", { id: CHAT, dominios: [] });
  assert.deepEqual(r, { sites: [], campanhasComPixel: [], links: [] });
  assert.deepEqual(mundo.doBanco().map((c) => c.url.pathname), ["/rest/v1/campaign_groups"]);
});

test("montarInstalacao: Lead no link só com pixel, envio no link e evento Lead", () => {
  const com = (m: Record<string, unknown>) =>
    montarInstalacao([{ id: COM_PIXEL, name: "Campanha Exemplo", metadata: meta(m) }], [{ id: LINK, slug: "s", campaign_group_id: COM_PIXEL }], [])
      .links[0].mandaLeadNoLink;
  assert.equal(com({ pixel_id: "000000000000000", evento: "Lead", enviar_no_link: true }), true);
  assert.equal(com({ pixel_id: "000000000000000", evento: "Lead", enviar_no_link: false }), false);
  assert.equal(com({ pixel_id: "000000000000000", evento: "Contact", enviar_no_link: true }), false);
  assert.equal(com({ evento: "Lead", enviar_no_link: true }), false);
  // Link mestre de campanha que não está na lista (apagada): fica de fora.
  assert.deepEqual(montarInstalacao([], [{ id: LINK, slug: "s", campaign_group_id: COM_PIXEL }], []).links, []);
});
```

- [ ] **Step 2: Rodar e ver falhar**

Rodar `src/lib/stores/chat-instalacao.test.ts`. Expected: FAIL, `Cannot find module './chat-instalacao'`.

- [ ] **Step 3: Implementar**

```ts
// apps/web/src/lib/stores/chat-instalacao.ts
import "server-only";

import { opcoesDePixel } from "@/lib/bling/eventos-meta";
import { readIntegracoes } from "@/lib/campaigns/settings";
import { ancestraisDoChat } from "@/lib/chat/dominios";
import type { LinkDeCampanha, RespostaDaInstalacao, SiteDaInstalacao } from "@/lib/chat/instalar";
import { listCampaignGroups, type CampaignGroup } from "@/lib/stores/campaign-groups";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * O que a aba Instalar do chat lê (PR 9). Só leitura, tudo com `tenant_id`. "Instalado" vem das
 * conversas (decisão 15 do índice): nada é gravado quando o carregador abre na página do cliente.
 */

/** Link mestre de campanha: o `tracked_links` cujo slug é o da própria campanha (o `/r/<slug>`). */
export type LinkMestre = { id: string; slug: string; campaign_group_id: string | null };

/**
 * Por site autorizado, a data da última conversa que veio dali. A sessão guarda a origem de quem
 * embutiu (`embed_origin`, `https://<host>`), e o site vale com e sem `www.` (`ancestraisDoChat`).
 * Um pedido por site, no máximo 10 (`MAX_DOMINIOS`), em paralelo, no índice
 * `(tenant_id, flow_id, created_at desc)`.
 */
export async function ultimasConversasPorSite(
  tenantId: string,
  flowId: string,
  dominios: readonly string[],
): Promise<SiteDaInstalacao[]> {
  return Promise.all(
    dominios.map(async (dominio) => {
      const origens = ancestraisDoChat([dominio]);
      if (origens.length === 0) return { dominio, ultimaConversa: null };
      const { data, error } = await getSupabaseAdmin()
        .from("chat_sessions")
        .select("created_at")
        .eq("tenant_id", tenantId)
        .eq("flow_id", flowId)
        .in("embed_origin", origens)
        .order("created_at", { ascending: false })
        .limit(1);
      if (error) throw new Error(error.message);
      const ultima = (data?.[0] as { created_at?: unknown } | undefined)?.created_at;
      return { dominio, ultimaConversa: typeof ultima === "string" ? ultima : null };
    }),
  );
}

/** Os links mestres das campanhas da loja (a mesma regra do `linksMestresDasCampanhas` da bio, com o `id`). */
export async function linksMestres(tenantId: string, campanhas: readonly Pick<CampaignGroup, "id" | "slug">[]): Promise<LinkMestre[]> {
  if (campanhas.length === 0) return [];
  const { data, error } = await getSupabaseAdmin()
    .from("tracked_links")
    .select("id, slug, campaign_group_id")
    .eq("tenant_id", tenantId)
    .in(
      "slug",
      campanhas.map((c) => c.slug),
    );
  if (error) throw new Error(error.message);
  const mestres = new Set(campanhas.map((c) => `${c.id}/${c.slug}`));
  return ((data ?? []) as LinkMestre[]).filter((l) => mestres.has(`${l.campaign_group_id}/${l.slug}`));
}

/**
 * Monta a resposta. Campanha com pixel = pixel e token (`opcoesDePixel`, a mesma regra das vendas do
 * Bling). `mandaLeadNoLink` = o clique do `/r/` já dispara o Lead (pixel, `enviar_no_link` e evento
 * "Lead"): é o que acende o aviso de Lead em dobro.
 */
export function montarInstalacao(
  campanhas: readonly Pick<CampaignGroup, "id" | "name" | "metadata">[],
  mestres: readonly LinkMestre[],
  sites: SiteDaInstalacao[],
): RespostaDaInstalacao {
  const nomes = new Map(campanhas.map((c) => [c.id, c.name]));
  const campanhasComPixel = opcoesDePixel(campanhas.map((c) => ({ id: c.id, name: c.name, metadata: c.metadata }))).map((o) => ({
    id: o.campaignId,
    nome: nomes.get(o.campaignId) ?? "",
  }));
  const links = mestres.flatMap((l): LinkDeCampanha[] => {
    const campanha = campanhas.find((c) => c.id === l.campaign_group_id);
    if (!campanha) return [];
    const meta = readIntegracoes(campanha.metadata).meta;
    return [{ id: l.id, campanhaId: campanha.id, nome: campanha.name, mandaLeadNoLink: meta.pixel_id !== "" && meta.enviar_no_link && meta.evento === "Lead" }];
  });
  return { sites, campanhasComPixel, links };
}

/** Tudo o que a aba Instalar lê de um chat da loja (o chat já foi conferido na loja pela rota). */
export async function dadosDaInstalacao(tenantId: string, chat: { id: string; dominios: readonly string[] }): Promise<RespostaDaInstalacao> {
  const [campanhas, sites] = await Promise.all([listCampaignGroups(tenantId), ultimasConversasPorSite(tenantId, chat.id, chat.dominios)]);
  return montarInstalacao(campanhas, await linksMestres(tenantId, campanhas), sites);
}
```

- [ ] **Step 4: Rodar e ver passar**

Rodar `src/lib/stores/chat-instalacao.test.ts`. Expected: 3 testes, PASS. Se `listCampaignGroups` tiver mudado de forma em `main` (o teste depende de ela filtrar por `tenant_id` e devolver `id`, `name`, `slug`, `metadata`), ajustar a store, não o teste.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/lib/stores/chat-instalacao.ts apps/web/src/lib/stores/chat-instalacao.test.ts
git commit -m "feat(chat): read-only store for the chat install tab"
```

### Task 10: Rota `GET /api/chat-do-site/[id]/instalacao`

**Files:**
- Create: `apps/web/src/app/api/chat-do-site/[id]/instalacao/route.ts`
- Test: `apps/web/src/app/api/chat-do-site/[id]/instalacao/route.test.ts`

**Interfaces:**
- Consome: `lojaDoChatNoPainel`, `idDoChat`, `recusa`, `resposta`, `falhou`, `CHAT_DISABLED` (`lib/chat/painel-api.ts`, PR 7); `TEXTO_DO_ERRO_DO_CHAT` (`lib/chat/painel.ts`, PR 7); `chatDaLoja` (`lib/stores/chat-flows.ts`, PR 7); `dadosDaInstalacao` (Task 9); `servirRastreio` e `MODELOS` no teste.
- Produz: `GET /api/chat-do-site/[id]/instalacao` → `200 RespostaDaInstalacao` (`cache-control: no-store`); 404 `{ error: "Chat não encontrado." }` para id de outra loja, inexistente ou malformado; 403 `chat_disabled`; 403 do mapa para a vendedora.

Mesma permissão do `GET` do chat (`"ler"`: dono, administração, operação). O chat é conferido na loja **antes** de qualquer leitura de sessão, campanha ou link: um id de outra loja não revela nada. Este arquivo não foi prototipado (depende do `painel-api` do PR 7, que ainda não está em `main`); ele copia a forma da rota vizinha `app/api/chat-do-site/[id]/route.ts`.

- [ ] **Step 1: Escrever o teste**

```ts
// apps/web/src/app/api/chat-do-site/[id]/instalacao/route.test.ts
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { MENSAGEM_BLOQUEIO } from "@/lib/auth/modulos";
import { MODELOS } from "@/lib/chat/modelos";
import { CHAT_DISABLED } from "@/lib/chat/painel-api";
import { servirRastreio, type Chamada, type Resposta } from "@/test/rastreio-painel-falso";

import { GET } from "./route";

/** A aba Instalar contra um PostgREST de mentira. O chat é da "loja-b"; a "loja-c" é a outra loja. Dados inventados. */

const chamadas: Chamada[] = [];
let papel = "owner";
let tabelas: Record<string, Resposta> = {};
const mundo = servirRastreio({ chamadas, papel: () => papel, tabelas: () => tabelas });

const CHAT = "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a";
const PUBLICO = "gw_abcdefgh12345678";
const CAMPANHA = "3f0c9a2e-1b4d-4c6e-8a7f-0d1e2f3a4b5c";
const LINK = "7a6b5c4d-3e2f-4a1b-9c8d-7e6f5a4b3c2d";

const CHAT_DA_LOJA = {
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

const daLoja = (c: Chamada, loja = "loja-b") => c.url.searchParams.get("tenant_id") === `eq.${loja}`;

function mundoDaLoja(o: { ligado?: boolean } = {}): Record<string, Resposta> {
  return {
    "GET /rest/v1/tenant_settings": [{ chat_enabled: o.ligado ?? true }],
    "GET /rest/v1/chat_flows": (c: Chamada) => ({
      status: 200,
      corpo: daLoja(c) && c.url.searchParams.get("id") === `eq.${CHAT}` ? [CHAT_DA_LOJA] : [],
    }),
    "GET /rest/v1/campaign_groups": (c: Chamada) => ({
      status: 200,
      corpo: daLoja(c)
        ? [
            {
              id: CAMPANHA,
              tenant_id: "loja-b",
              name: "Campanha Exemplo",
              slug: "campanha-exemplo",
              metadata: {
                settings: {
                  integracoes: { meta: { pixel_id: "000000000000000", capi_token: "a".repeat(60), evento: "Lead", enviar_no_link: false } },
                },
              },
            },
          ]
        : [],
    }),
    "GET /rest/v1/tracked_links": (c: Chamada) => ({
      status: 200,
      corpo: daLoja(c) ? [{ id: LINK, slug: "campanha-exemplo", campaign_group_id: CAMPANHA }] : [],
    }),
    "GET /rest/v1/chat_sessions": (c: Chamada) => ({
      status: 200,
      corpo: daLoja(c) && c.url.searchParams.get("flow_id") === `eq.${CHAT}` ? [{ created_at: "2026-12-07T14:56:00.000Z" }] : [],
    }),
  };
}

beforeEach(() => {
  chamadas.length = 0;
  papel = "owner";
  tabelas = mundoDaLoja();
});

const cabecalhos = (loja = "loja-b") => ({ authorization: "Bearer token-falso", "x-tenant-id": loja });
const ler = (id = CHAT, loja?: string) =>
  GET(new Request(`http://girumo.test/api/chat-do-site/${id}/instalacao`, { headers: cabecalhos(loja) }), {
    params: Promise.resolve({ id }),
  });
const leituras = (tabela: string) => mundo.doBanco().filter((c) => c.url.pathname === `/rest/v1/${tabela}`);

test("dono: sites com a última conversa, campanhas com pixel e links, sem escrita", async () => {
  const r = await ler();
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual(await r.json(), {
    sites: [{ dominio: "loja-exemplo.com.br", ultimaConversa: "2026-12-07T14:56:00.000Z" }],
    campanhasComPixel: [{ id: CAMPANHA, nome: "Campanha Exemplo" }],
    links: [{ id: LINK, campanhaId: CAMPANHA, nome: "Campanha Exemplo", mandaLeadNoLink: false }],
  });
  for (const tabela of ["chat_flows", "chat_sessions", "campaign_groups", "tracked_links"]) {
    assert.ok(leituras(tabela).length > 0, tabela);
    for (const c of leituras(tabela)) assert.equal(c.url.searchParams.get("tenant_id"), "eq.loja-b", tabela);
  }
  assert.deepEqual(mundo.escritas(), []);
});

test("chat de outra loja ou id malformado: 404 sem ler sessões, campanhas nem links", async () => {
  for (const r of [await ler(CHAT, "loja-c"), await ler("1")]) {
    assert.equal(r.status, 404);
    assert.deepEqual(await r.json(), { error: "Chat não encontrado." });
  }
  for (const tabela of ["chat_sessions", "campaign_groups", "tracked_links"]) assert.deepEqual(leituras(tabela), [], tabela);
  assert.deepEqual(mundo.escritas(), []);
});

test("módulo desligado: 403 chat_disabled sem ler o chat", async () => {
  tabelas = mundoDaLoja({ ligado: false });
  const r = await ler();
  assert.equal(r.status, 403);
  assert.deepEqual(await r.json(), CHAT_DISABLED);
  assert.deepEqual(leituras("chat_flows"), []);
});

test("vendedora: 403 do mapa, sem consulta", async () => {
  papel = "seller";
  const r = await ler();
  assert.equal(r.status, 403);
  assert.equal(await r.text(), MENSAGEM_BLOQUEIO);
  assert.deepEqual(mundo.doBanco(), []);
});

test("operação lê também", async () => {
  papel = "operator";
  assert.equal((await ler()).status, 200);
});
```

- [ ] **Step 2: Rodar e ver falhar**

Rodar `src/app/api/chat-do-site/[id]/instalacao/route.test.ts`. Expected: FAIL, `Cannot find module './route'`.

- [ ] **Step 3: Implementar**

```ts
// apps/web/src/app/api/chat-do-site/[id]/instalacao/route.ts
import type { RespostaDaInstalacao } from "@/lib/chat/instalar";
import { TEXTO_DO_ERRO_DO_CHAT } from "@/lib/chat/painel";
import { falhou, idDoChat, lojaDoChatNoPainel, recusa, resposta } from "@/lib/chat/painel-api";
import { dadosDaInstalacao } from "@/lib/stores/chat-instalacao";
import { chatDaLoja } from "@/lib/stores/chat-flows";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Contexto = { params: Promise<{ id: string }> };

const naoAchou = () => recusa(TEXTO_DO_ERRO_DO_CHAT.naoEncontrado, 404);

/**
 * GET /api/chat-do-site/[id]/instalacao — o que a aba Instalar lê além do chat: por site autorizado, a
 * última conversa que veio dali; as campanhas com pixel e token; os links mestres das campanhas. Só
 * leitura; o chat é conferido na loja antes de qualquer outra consulta. Mesma permissão do `GET` do chat.
 */
export async function GET(req: Request, { params }: Contexto): Promise<Response> {
  const loja = await lojaDoChatNoPainel(req, "ler");
  if (loja instanceof Response) return loja;
  const { id } = await params;
  if (!idDoChat(id)) return naoAchou();
  try {
    const chat = await chatDaLoja(loja.tenantId, id);
    if (!chat) return naoAchou();
    return resposta((await dadosDaInstalacao(loja.tenantId, chat)) satisfies RespostaDaInstalacao, 200);
  } catch (e) {
    return falhou("api/chat-do-site/[id]/instalacao", loja.tenantId, e, "Não deu pra ler a instalação do chat.");
  }
}
```

- [ ] **Step 4: Rodar e ver passar**

Rodar `src/app/api/chat-do-site/[id]/instalacao/route.test.ts`. Expected: 5 testes, PASS. Se o `chat_flows` falso do PR 7 tiver mudado de colunas em `main`, copiar a linha `PUBLICADO` do teste de `app/api/chat-do-site/[id]/route.test.ts` para `CHAT_DA_LOJA`.

- [ ] **Step 5: Commit**

```powershell
git add "apps/web/src/app/api/chat-do-site/[id]/instalacao/route.ts" "apps/web/src/app/api/chat-do-site/[id]/instalacao/route.test.ts"
git commit -m "feat(chat): GET install data route for the chat panel"
```

### Task 11: Aba Instalar

**Files:**
- Modify (troca inteiro o estado vazio do PR 7): `apps/web/src/components/painel/chat/aba-instalar.tsx`

**Interfaces:**
- Consome: `PropsDaAba` (`./abas`, PR 7) e o `EditorDoChat`; `abrirConversaDeTeste` (`./conversa-de-teste`, Task 5); `Interruptor` (`components/painel/instagram/interruptor.tsx`); `useToast`; `authenticatedFetch`; `MAX_DOMINIOS` (`lib/chat/painel.ts`); `LIMITES_DA_APARENCIA` (`lib/chat/schema.ts`); `Ajustes`, `Destino` (`lib/chat/tipos.ts`); a Task 8; a rota da Task 10.
- Produz: `AbaInstalar({ editor }: PropsDaAba)`, mesmo nome e forma do PR 7.

O que a aba edita: `dominios`, `campaignId`, `aparencia.balao.ligado` e, de `ajustes`, `destino`, `pixel` e `privacidadeUrl` (os erros de `ajustes.*`, `dominios.*` e `campaignId` a casca já manda para esta aba, `abaDoCampo` do PR 7). Tudo por `editor.mudar`; "Salvar instalação" chama `editor.salvar()`, o mesmo da casca. Erro de campo do `PATCH` aparece junto do campo quando ele está na tela (`dominios.<i>`, `ajustes.destino.trackedLinkId`, `campaignId` com o seletor visível) e no topo da aba quando não está. A leitura da rota da Task 10 é feita uma vez ao abrir a aba; falhou, a aba continua editável e mostra o aviso. A situação de cada site é a da última leitura: um site acabado de adicionar aparece "Sem conversa ainda" até recarregar.

Seis cartões, na ordem do mockup: 1. a linha (Copiar, Mandar pelo WhatsApp/e-mail); 2. sites autorizados com a situação por conversa; 3. como o chat abre (só o balão é interruptor; o encaixe e o botão são instrução com o código pronto); 4. destino (WhatsApp da vendedora, grupo de uma campanha, só agradecer) e a política de privacidade; 5. anúncios e pixel; 6. testar. Fora do mockup: o campo de política de privacidade (o `privacidadeUrl` do PR 2 precisava de lugar, e o erro dele cai nesta aba) e a nota do `girumo_lead` para quem usa o Gerenciador de tags.

- [ ] **Step 1: A aba**

```tsx
// apps/web/src/components/painel/chat/aba-instalar.tsx
"use client";

import React, { useEffect, useState } from "react";
import { Copy, ExternalLink, Mail, MessageCircle, Trash2 } from "lucide-react";

import { Interruptor } from "@/components/painel/instagram/interruptor";
import { useToast } from "@/components/toast";
import {
  avisoDeLeadEmDobro,
  avisoDoDestino,
  avisoDoPixelDoServidor,
  CODIGO_DO_BOTAO,
  CODIGO_DO_ENCAIXE,
  lerSiteNovo,
  linhaDeInstalacao,
  linksParaMandar,
  numeroDaVendedora,
  numeroNaTela,
  sitesComConversa,
  situacaoDoSite,
  situacaoDoTeste,
  textoParaQuemCuidaDoSite,
  type RespostaDaInstalacao,
} from "@/lib/chat/instalar";
import { MAX_DOMINIOS } from "@/lib/chat/painel";
import { LIMITES_DA_APARENCIA } from "@/lib/chat/schema";
import type { Ajustes, Destino } from "@/lib/chat/tipos";
import { authenticatedFetch } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

import type { PropsDaAba } from "./abas";
import { abrirConversaDeTeste } from "./conversa-de-teste";

const FOCO = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500";
const CAMPO =
  "min-h-11 w-full rounded-lg border border-line-200 bg-paper-0 px-3 py-2.5 text-[16px] leading-snug text-volt-950 aria-invalid:border-danger-700 focus-visible:outline-2 focus-visible:outline-cobalt-500";
const ROTULO = "text-15 font-semibold text-volt-950";
const AJUDA = "text-13 text-slate-600";
const AVISO = "text-13 font-medium text-danger-700";
const SECUNDARIO = `inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-line-200 bg-paper-0 px-4 text-15 font-semibold text-volt-950 transition-colors hover:border-slate-600 disabled:cursor-not-allowed disabled:opacity-45 ${FOCO}`;
const PRIMARIO = `inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-lg bg-cobalt-500 px-5 text-15 font-semibold text-paper-0 transition-colors hover:bg-cobalt-700 disabled:cursor-not-allowed disabled:opacity-45 ${FOCO}`;
const CARTAO = "pn-card grid gap-4 rounded-xl p-4 lg:p-5";
const TITULO = "font-brand text-15 font-bold text-volt-950";
const CODIGO = "overflow-x-auto whitespace-pre rounded-lg bg-canvas-100 p-3 font-data text-13 text-volt-950";
const OPCAO = "flex min-h-11 items-start gap-3 rounded-xl border border-line-200 p-3 has-[:checked]:border-2 has-[:checked]:border-volt-950";
const MARCA = "mt-0.5 h-5 w-5 flex-none accent-cobalt-500";

type Carga = "carregando" | "ok" | "erro";

/** Sites com a última conversa, campanhas com pixel e links de campanha (`GET …/instalacao`). */
function useInstalacao(id: string): { dados: RespostaDaInstalacao | null; carga: Carga; lidoEm: Date } {
  const [dados, setDados] = useState<RespostaDaInstalacao | null>(null);
  const [carga, setCarga] = useState<Carga>("carregando");
  const [lidoEm, setLidoEm] = useState(() => new Date());
  useEffect(() => {
    let cancelado = false;
    void (async () => {
      try {
        const r = await authenticatedFetch(`/api/chat-do-site/${encodeURIComponent(id)}/instalacao`, { cache: "no-store" });
        const corpo = (await r.json().catch(() => null)) as RespostaDaInstalacao | null;
        if (cancelado) return;
        if (!r.ok || !corpo || !Array.isArray(corpo.sites)) return setCarga("erro");
        setDados(corpo);
        setLidoEm(new Date());
        setCarga("ok");
      } catch {
        if (!cancelado) setCarga("erro");
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [id]);
  return { dados, carga, lidoEm };
}

function Passo({ n, titulo, children }: { n: number; titulo: string; children: React.ReactNode }) {
  const id = `chat-instalar-${n}`;
  return (
    <section aria-labelledby={id} className={CARTAO}>
      <h2 id={id} className={cn(TITULO, "flex items-center gap-2")}>
        <span aria-hidden="true" className="flex h-7 w-7 items-center justify-center rounded-full bg-volt-950 text-13 text-paper-0">
          {n}
        </span>
        {titulo}
      </h2>
      {children}
    </section>
  );
}

/** Aba Instalar (PR 9): a linha, os sites, como abre, o destino, o pixel e o teste. */
export function AbaInstalar({ editor }: PropsDaAba) {
  const toast = useToast();
  const id = editor.salvo?.id ?? "";
  const { dados, carga, lidoEm } = useInstalacao(id);
  const [siteNovo, setSiteNovo] = useState("");
  const [erroDoSite, setErroDoSite] = useState<string | null>(null);
  const destinoSalvo = editor.edicao?.ajustes.destino;
  const [numero, setNumero] = useState(() => (destinoSalvo?.tipo === "whatsapp" ? numeroNaTela(destinoSalvo.numero) : ""));
  const [erroDoNumero, setErroDoNumero] = useState<string | null>(null);
  const [privacidade, setPrivacidade] = useState(() => editor.edicao?.ajustes.privacidadeUrl ?? "");
  const [erroDaPrivacidade, setErroDaPrivacidade] = useState<string | null>(null);
  const [abrindo, setAbrindo] = useState(false);

  const { edicao, salvo } = editor;
  if (!edicao || !salvo) return null;
  const ajustes = edicao.ajustes;
  const destino = ajustes.destino;
  const links = dados?.links ?? [];
  const campanhas = dados?.campanhasComPixel ?? [];
  const sites = sitesComConversa(edicao.dominios, dados?.sites ?? []);
  const linha = linhaDeInstalacao(salvo.publicId);
  const mandar = linksParaMandar(textoParaQuemCuidaDoSite(linha, edicao.dominios));
  const teste = situacaoDoTeste(sites, lidoEm);
  const campo = editor.erro?.campo ?? null;
  const erroDe = (caminho: string) => (campo === caminho ? editor.erro?.mensagem : undefined);
  const seletorDoPixel = ajustes.pixel.servidor && campanhas.length > 0;
  // Erro que não tem campo visível na aba: aparece no topo (a casca já trouxe a pessoa para cá).
  const erroSolto =
    campo &&
    ((campo.startsWith("ajustes") && campo !== "ajustes.destino.trackedLinkId") ||
      campo === "dominios" ||
      (campo === "campaignId" && !seletorDoPixel))
      ? editor.erro?.mensagem
      : null;

  function mudarAjustes(f: (a: Ajustes) => Ajustes) {
    if (editor.erro?.campo) editor.limparErro();
    editor.mudar((e) => ({ ...e, ajustes: f(e.ajustes) }));
  }
  function mudarDestino(d: Destino) {
    mudarAjustes((a) => ({ ...a, destino: d }));
  }
  function mudarDominios(f: (atuais: string[]) => string[]) {
    if (editor.erro?.campo) editor.limparErro();
    editor.mudar((e) => ({ ...e, dominios: f(e.dominios) }));
  }

  function adicionarSite() {
    const lido = lerSiteNovo(siteNovo, edicao!.dominios);
    if (!lido.ok) return setErroDoSite(lido.erro);
    mudarDominios((atuais) => [...atuais, lido.dominio]);
    setSiteNovo("");
    setErroDoSite(null);
  }

  function escolherWhatsapp() {
    const lido = numeroDaVendedora(numero);
    mudarDestino({ tipo: "whatsapp", numero: lido.ok ? lido.numero : "" });
  }

  function mudarNumero(texto: string) {
    setNumero(texto);
    const lido = numeroDaVendedora(texto);
    setErroDoNumero(lido.ok ? null : lido.erro);
    if (lido.ok) mudarDestino({ tipo: "whatsapp", numero: lido.numero });
  }

  function mudarPrivacidade(texto: string) {
    setPrivacidade(texto);
    const limpo = texto.trim();
    if (limpo !== "" && !/^https:\/\/\S+$/.test(limpo)) return setErroDaPrivacidade("Use o endereço completo, começando com https://.");
    setErroDaPrivacidade(null);
    mudarAjustes((a) => ({ ...a, privacidadeUrl: limpo === "" ? null : limpo }));
  }

  async function copiar() {
    try {
      await navigator.clipboard.writeText(linha);
      toast("Linha copiada.");
    } catch {
      toast("Não deu pra copiar. Selecione a linha e copie à mão.", "error");
    }
  }

  async function testar() {
    setAbrindo(true);
    const abriu = await abrirConversaDeTeste(salvo!.id, () => editor.salvar());
    setAbrindo(false);
    if (!abriu) toast("Não deu pra abrir a conversa de teste.", "error");
  }

  const avisoDestino = dados ? avisoDoDestino(ajustes, links) : null;
  const avisoDobro = avisoDeLeadEmDobro(ajustes, links);
  const avisoPixel = dados ? avisoDoPixelDoServidor(ajustes, edicao.campaignId, campanhas) : null;

  return (
    <div className="mt-4 grid max-w-3xl gap-4">
      {erroSolto && (
        <p role="alert" className="rounded-lg border border-danger-700 bg-paper-0 p-3 text-15 text-danger-700">
          {erroSolto}
        </p>
      )}
      {carga === "erro" && (
        <p role="status" className={AVISO}>
          Não deu pra ler a situação dos sites e as campanhas. Recarregue a página.
        </p>
      )}

      <Passo n={1} titulo="Cole esta linha no site">
        <p className={AJUDA}>
          Antes de <code className="font-data">{"</body>"}</code>, em todas as páginas onde o chat pode aparecer. Serve em qualquer site
          que aceite um script: loja pronta, WordPress ou site próprio.
        </p>
        <pre className={CODIGO}>
          <code>{linha}</code>
        </pre>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void copiar()} className={PRIMARIO}>
            <Copy className="mr-2 h-4 w-4" aria-hidden="true" />
            Copiar a linha
          </button>
          <details className="relative">
            <summary className={cn(SECUNDARIO, "cursor-pointer list-none")}>Mandar para quem cuida do site</summary>
            <div className="mt-2 flex flex-wrap gap-2">
              <a href={mandar.whatsapp} target="_blank" rel="noopener noreferrer" className={SECUNDARIO}>
                <MessageCircle className="h-4 w-4" aria-hidden="true" />
                Pelo WhatsApp
              </a>
              <a href={mandar.email} className={SECUNDARIO}>
                <Mail className="h-4 w-4" aria-hidden="true" />
                Por e-mail
              </a>
            </div>
          </details>
        </div>
      </Passo>

      <Passo n={2} titulo="Sites autorizados">
        <p className={AJUDA}>O chat só abre nos endereços desta lista. Colado em outro site, ele não aparece.</p>
        <ul className="grid gap-2">
          {sites.map((s, i) => (
            <li key={s.dominio} className="grid gap-1 rounded-xl border border-line-200 p-3">
              <div className="flex flex-wrap items-center gap-3">
                <span className="min-w-0 flex-1 truncate font-data text-15 text-volt-950">{s.dominio}</span>
                <span className={cn("pn-chip text-13", s.ultimaConversa ? "text-volt-950" : "text-slate-600")}>
                  {carga === "carregando" ? "…" : situacaoDoSite(s.ultimaConversa, lidoEm)}
                </span>
                <button
                  type="button"
                  onClick={() => mudarDominios((atuais) => atuais.filter((d) => d !== s.dominio))}
                  className={SECUNDARIO}
                  aria-label={`Remover ${s.dominio}`}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  Remover
                </button>
              </div>
              {erroDe(`dominios.${i}`) && <p className={AVISO}>{erroDe(`dominios.${i}`)}</p>}
            </li>
          ))}
        </ul>
        <form
          className="grid gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            adicionarSite();
          }}
        >
          <label htmlFor="chat-site-novo" className={ROTULO}>
            Adicionar site
          </label>
          <div className="flex flex-wrap gap-2">
            <input
              id="chat-site-novo"
              type="text"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              placeholder="loja-exemplo.com.br"
              value={siteNovo}
              aria-invalid={erroDoSite ? true : undefined}
              aria-describedby={erroDoSite ? "chat-site-novo-erro" : undefined}
              onChange={(e) => {
                setSiteNovo(e.target.value);
                setErroDoSite(null);
              }}
              className={cn(CAMPO, "min-w-0 flex-1 font-data")}
            />
            <button type="submit" disabled={edicao.dominios.length >= MAX_DOMINIOS} className={SECUNDARIO}>
              Adicionar site
            </button>
          </div>
          {erroDoSite && (
            <p id="chat-site-novo-erro" className={AVISO}>
              {erroDoSite}
            </p>
          )}
          <p className={AJUDA}>
            {edicao.dominios.length} de {MAX_DOMINIOS} sites. Tirar um site da lista pode levar alguns minutos para valer.
          </p>
        </form>
      </Passo>

      <Passo n={3} titulo="Como o chat abre">
        <p className={AJUDA}>Os três levam à mesma conversa.</p>
        <div className="flex items-start gap-3 rounded-xl border border-line-200 p-3">
          <div className="grid min-w-0 flex-1 gap-0.5">
            <span className={ROTULO}>Balão flutuante</span>
            <span className={AJUDA}>Aparece no canto de todas as páginas. Não precisa de mais nada.</span>
            <span className={AJUDA}>
              Para esconder o balão numa página só, acrescente <code className="font-data">data-girumo-chat-balao=&quot;nao&quot;</code> na linha
              dessa página.
            </span>
          </div>
          <Interruptor
            ligado={edicao.aparencia.balao.ligado}
            rotulo="Balão flutuante"
            aoMudar={(ligado) => {
              if (editor.erro?.campo) editor.limparErro();
              editor.mudar((e) => ({ ...e, aparencia: { ...e.aparencia, balao: { ...e.aparencia.balao, ligado } } }));
            }}
          />
        </div>
        <div className="grid gap-2 rounded-xl border border-line-200 p-3">
          <span className={ROTULO}>Dentro da página</span>
          <span className={AJUDA}>O chat ocupa um bloco seu. Coloque o bloco abaixo onde ele deve ficar (a altura muda com data-altura, de 320 a 2000).</span>
          <pre className={CODIGO}>
            <code>{CODIGO_DO_ENCAIXE}</code>
          </pre>
        </div>
        <div className="grid gap-2 rounded-xl border border-line-200 p-3">
          <span className={ROTULO}>Num botão seu</span>
          <span className={AJUDA}>
            Qualquer botão ou link com data-girumo-chat-abrir abre a conversa. Com data-girumo-chat-contexto, o texto vai junto no resumo
            como “Interesse”. Por código: window.GirumoChat.abrir().
          </span>
          <pre className={CODIGO}>
            <code>{CODIGO_DO_BOTAO}</code>
          </pre>
        </div>
      </Passo>

      <Passo n={4} titulo="Para onde vai quem passa">
        <fieldset className="grid gap-2">
          <legend className="sr-only">Para onde vai quem passa</legend>
          <label className={OPCAO}>
            <input type="radio" name="chat-destino" checked={destino.tipo === "whatsapp"} onChange={escolherWhatsapp} className={MARCA} />
            <span className="grid min-w-0 flex-1 gap-1">
              <span className={ROTULO}>WhatsApp da vendedora, com o resumo já escrito</span>
              <span className={AJUDA}>
                O visitante vê o texto, toca em enviar e a vendedora recebe as respostas e o código da etiqueta.
              </span>
              {destino.tipo === "whatsapp" && (
                <span className="mt-1 grid max-w-xs gap-1.5">
                  <span className={ROTULO}>Número que recebe</span>
                  <input
                    type="tel"
                    inputMode="tel"
                    autoComplete="off"
                    placeholder="(11) 90000-0000"
                    value={numero}
                    aria-label="Número que recebe"
                    aria-invalid={erroDoNumero ? true : undefined}
                    onChange={(e) => mudarNumero(e.target.value)}
                    className={cn(CAMPO, "font-data")}
                  />
                  {erroDoNumero && <span className={AVISO}>{erroDoNumero}</span>}
                </span>
              )}
            </span>
          </label>
          <label className={OPCAO}>
            <input
              type="radio"
              name="chat-destino"
              checked={destino.tipo === "grupo"}
              onChange={() => mudarDestino({ tipo: "grupo", trackedLinkId: "" })}
              className={MARCA}
            />
            <span className="grid min-w-0 flex-1 gap-1">
              <span className={ROTULO}>Grupo de uma campanha</span>
              <span className={AJUDA}>Usa o link rastreado da campanha. A entrada no grupo entra no mesmo relatório.</span>
              {destino.tipo === "grupo" && links.length > 0 && (
                <select
                  aria-label="Campanha do grupo"
                  value={destino.trackedLinkId}
                  onChange={(e) => mudarDestino({ tipo: "grupo", trackedLinkId: e.target.value })}
                  className={cn(CAMPO, "mt-1 max-w-sm")}
                >
                  <option value="">Escolha a campanha</option>
                  {links.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.nome}
                    </option>
                  ))}
                </select>
              )}
              {erroDe("ajustes.destino.trackedLinkId") && <span className={AVISO}>{erroDe("ajustes.destino.trackedLinkId")}</span>}
            </span>
          </label>
          <label className={OPCAO}>
            <input
              type="radio"
              name="chat-destino"
              checked={destino.tipo === "mensagem"}
              onChange={() => mudarDestino({ tipo: "mensagem" })}
              className={MARCA}
            />
            <span className="grid min-w-0 flex-1 gap-1">
              <span className={ROTULO}>Só agradecer</span>
              <span className={AJUDA}>A loja chama depois, pela tela Conversas.</span>
            </span>
          </label>
        </fieldset>
        {avisoDestino && <p className={AVISO}>{avisoDestino}</p>}
        <label className="grid gap-1.5">
          <span className={ROTULO}>Política de privacidade da loja (opcional)</span>
          <input
            type="url"
            inputMode="url"
            placeholder="https://loja-exemplo.com.br/privacidade"
            value={privacidade}
            maxLength={LIMITES_DA_APARENCIA.url}
            aria-invalid={erroDaPrivacidade ? true : undefined}
            onChange={(e) => mudarPrivacidade(e.target.value)}
            className={cn(CAMPO, "font-data")}
          />
          <span className={erroDaPrivacidade ? AVISO : AJUDA}>
            {erroDaPrivacidade ?? "O link aparece no aviso antes de o chat pedir o número."}
          </span>
        </label>
      </Passo>

      <Passo n={5} titulo="Anúncios e pixel">
        <div className="flex items-start gap-3">
          <div className="grid min-w-0 flex-1 gap-0.5">
            <span className={ROTULO}>Guardar de qual anúncio a pessoa veio</span>
            <span className={AJUDA}>
              Campanha, conjunto e anúncio (UTMs) e o clique do Meta ficam no navegador por 90 dias, no endereço do próprio site. Sempre
              ligado.
            </span>
          </div>
          <Interruptor ligado rotulo="Guardar de qual anúncio a pessoa veio" desabilitado aoMudar={() => undefined} />
        </div>
        <div className="flex items-start gap-3">
          <div className="grid min-w-0 flex-1 gap-0.5">
            <span className={ROTULO}>Avisar o pixel que já está no site</span>
            <span className={AJUDA}>Dispara o evento Lead só quando a conversa termina qualificada.</span>
          </div>
          <Interruptor
            ligado={ajustes.pixel.navegador}
            rotulo="Avisar o pixel que já está no site"
            aoMudar={(navegador) => mudarAjustes((a) => ({ ...a, pixel: { ...a.pixel, navegador } }))}
          />
        </div>
        <div className="flex items-start gap-3">
          <div className="grid min-w-0 flex-1 gap-0.5">
            <span className={ROTULO}>Enviar o Lead também pelo servidor</span>
            <span className={AJUDA}>Mesmo código do evento do site: o Meta conta uma vez só.</span>
          </div>
          <Interruptor
            ligado={ajustes.pixel.servidor}
            rotulo="Enviar o Lead também pelo servidor"
            aoMudar={(servidor) => mudarAjustes((a) => ({ ...a, pixel: { ...a.pixel, servidor } }))}
          />
        </div>
        {seletorDoPixel && (
          <label className="grid max-w-sm gap-1.5">
            <span className={ROTULO}>Pixel usado no envio pelo servidor</span>
            <select
              value={edicao.campaignId ?? ""}
              onChange={(e) => {
                if (editor.erro?.campo) editor.limparErro();
                const campaignId = e.target.value === "" ? null : e.target.value;
                editor.mudar((x) => ({ ...x, campaignId }));
              }}
              className={CAMPO}
            >
              <option value="">Escolha a campanha</option>
              {campanhas.map((c) => (
                <option key={c.id} value={c.id}>
                  O da campanha “{c.nome}”
                </option>
              ))}
            </select>
            {erroDe("campaignId") && <span className={AVISO}>{erroDe("campaignId")}</span>}
          </label>
        )}
        {avisoPixel && <p className={AVISO}>{avisoPixel}</p>}
        {avisoDobro && (
          <p role="status" className={AVISO}>
            {avisoDobro}
          </p>
        )}
        <p className={AJUDA}>Conversa desqualificada ou largada no meio não dispara evento nenhum. O Meta aprende só com quem serve.</p>
        <p className={AJUDA}>
          Quem usa o Gerenciador de tags do Google recebe o evento girumo_lead no dataLayer quando a conversa termina qualificada.
        </p>
      </Passo>

      <Passo n={6} titulo="Testar">
        <div className="grid gap-0.5">
          <span className={cn("pn-chip w-fit text-13", teste.instalado ? "text-volt-950" : "text-slate-600")}>{teste.titulo}</span>
          <span className={AJUDA}>{teste.texto}</span>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={abrindo} onClick={() => void testar()} className={SECUNDARIO}>
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            Abrir conversa de teste
          </button>
          <span className={AJUDA}>O teste não conta nos números nem dispara pixel.</span>
        </div>
      </Passo>

      <div className="flex justify-end">
        <button type="button" disabled={!editor.sujo || editor.salvando} onClick={() => void editor.salvar()} className={PRIMARIO}>
          {editor.salvando ? "Salvando…" : "Salvar instalação"}
        </button>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Tipos e lint**

Como no Step 3 da Task 5. Expected: sem erro e sem saída.

- [ ] **Step 3: Testes do painel do chat**

Rodar `src/components/painel/chat/editor.test.ts` (PR 7). Expected: PASS. Como na Task 6: a aba devolve `null` sem `salvo`; se algum teste conferir o texto do estado vazio da aba Instalar, trocar a asserção pelo título `Cole esta linha no site`.

- [ ] **Step 4: Commit**

```powershell
git add apps/web/src/components/painel/chat/aba-instalar.tsx
git commit -m "feat(chat): install tab with per-site conversation status"
```

- [ ] **Step 5: Prova na tela (dev)**

Como na Task 6 (dev com `.env.local`, dono numa loja de teste com `chat_enabled`), em `/painel/chat-do-site/<id>?aba=instalar`:

1. A linha mostra `https://www.girumo.com.br/chat/w.js` (ou o `NEXT_PUBLIC_SITE_URL` de dev) e o `gw_…` do chat. "Copiar a linha": aparece "Linha copiada.".
2. "Mandar para quem cuida do site" → "Pelo WhatsApp" abre `wa.me/?text=` com a linha e os sites; "Por e-mail" abre o cliente de e-mail.
3. Adicionar `https://www.loja-exemplo.com.br/pagina`: entra `loja-exemplo.com.br`. Adicionar de novo: "Esse site já está na lista.". O contador mostra "1 de 10 sites".
4. Escolher "WhatsApp da vendedora" e digitar `(11) 90000-0000`; salvar, recarregar: o número volta formatado.
5. Escolher "Grupo de uma campanha" sem escolher o grupo e salvar: o erro aparece no campo do grupo.
6. Ligar "Enviar o Lead também pelo servidor": aparece o seletor de campanha (ou o aviso de nenhuma campanha com pixel).
7. "Abrir conversa de teste": abre o `www` em outra aba com a faixa de teste.
8. Num chat publicado com uma conversa vinda do site (feita com o PR 6 em `main`), o site mostra "Conversa recebida · há …" e o cartão 6 mostra "Instalado".

### Task 12: Contrato, gate, PR e card

**Files:**
- Modify: `apps/web/system/API_CONTRACTS.md`, `apps/web/system/NEXT.md`

- [ ] **Step 1: Contrato e handoff**

Em `system/API_CONTRACTS.md`, na seção do Chat do site que o PR 7 criou, acrescentar:

```markdown
### GET /api/chat-do-site/[id]/instalacao

Panel only (`lojaDoChatNoPainel(req, "ler")`: owner, admin, operator; seller gets the module map 403). Read-only.

- 200 `RespostaDaInstalacao` (`lib/chat/instalar.ts`), `cache-control: no-store`:
  - `sites: { dominio: string; ultimaConversa: string | null }[]` — one per `allowed_domains` entry, in order; `ultimaConversa` is the `created_at` of the newest `chat_sessions` row of this chat whose `embed_origin` is the site with or without `www.`.
  - `campanhasComPixel: { id: string; nome: string }[]` — store campaigns with Meta pixel and CAPI token.
  - `links: { id: string; campanhaId: string; nome: string; mandaLeadNoLink: boolean }[]` — campaign master links (`/r/<campaign slug>`); `mandaLeadNoLink` = the link click already fires Lead.
- 404 `{ error: "Chat não encontrado." }` — id of another store, unknown or malformed (checked before any other read).
- 403 `{ error, code: "chat_disabled" }` — module off.
```

Em `system/NEXT.md`, um bloco curto: "Chat do site PR 9 no ar (abas Aparência e Instalar). Próximo: PR 10 (abas restantes / Resultados, conforme o índice). `GET …/instalacao` é só leitura; `instalado` vem das conversas."

```powershell
git add apps/web/system/API_CONTRACTS.md apps/web/system/NEXT.md
git commit -m "docs(chat): install route contract and handoff"
```

- [ ] **Step 2: Gate**

Os mesmos comandos do Step 1 da Task 7 (sem o `chat:check` mudar nada: a Parte 2 não toca o widget, mas o comando continua no gate). Expected: tudo verde.

- [ ] **Step 3: Abrir o PR**

```powershell
git push -u origin feat/chat-pr9-aparencia-instalar-p2
gh pr create --base main --title "feat(chat): install tab with per-site status (PR 9, part 2)" --body-file .claude/pr9-p2.md
```

Corpo (`.claude/pr9-p2.md`, fora do commit):

```markdown
## What

Chat do site, PR 9 part 2: the Install tab.

- `lib/chat/instalar.ts`: pure rules (install line on `www`, text for whoever runs the site, new site validation with the same `normalizarDominio` as the PATCH, seller number, per-site status, Lead double-count warning).
- `lib/stores/chat-instalacao.ts`: read-only, every query filtered by `tenant_id`. "Installed" comes from `chat_sessions.embed_origin`; nothing is written when the loader runs on a customer page.
- `GET /api/chat-do-site/[id]/instalacao`: same permission as the chat GET; the chat is checked in the store before any other read.
- Install tab: the line, allowed sites with conversation status, how the chat opens, destination and privacy policy, ads and pixel, test conversation.
- No migration.

## How to test

See Task 11, Step 5 of `docs/superpowers/plans/2026-12-06-chat-do-site-pr9-aparencia-instalar.md`.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
```

(Mais as linhas de atribuição da sessão, se houver.)

- [ ] **Step 4: Fechar o loop e mover o card**

CI verde → mergear → apagar a branch, na mesma sessão. Depois, em **prod**:

- Com o PR 6 **e** as duas Partes deste PR em `main`:

```sql
select public.move_card('chat-do-site', 'no_ar_nao_verificado', 'PR 9 merged: appearance and install tabs; loader (PR 6) already in main', 'PR #<N>');
```

- Sem o PR 6 em `main`: o card não muda de coluna; reescrever o `blocker` para "falta o carregador (PR 6) para a linha de instalação funcionar no site".

`no_ar_verificado` só depois de uma conversa de verdade vinda de um site com a linha colada (prova colhida na hora), não neste PR.

---

## Interface com os outros PRs

**O que este PR consome (tem que estar em `main`):**

- PR 2: `Aparencia`, `Ajustes`, `Destino`, `OrigemDaVisita` (`lib/chat/tipos.ts`); `LIMITES_DA_APARENCIA`, `LETRAS_DO_CHAT`, `aparenciaSchema` (`lib/chat/schema.ts`); `normalizarDominio`, `ancestraisDoChat` (`lib/chat/dominios.ts`).
- PR 4 e PR 5: `widget/mensagens.ts` (`DoCarregador`, `lerDoCarregador`, `lerDaConversa`), `widget/conversa.ts`, `widget/tela.ts` (`criarTela`, `Fixos`, `Acoes`), `npm run chat:build` / `chat:check`, o documento de teste com `frame-ancestors` incluindo o painel.
- PR 7 (as duas Partes): `useEditorDoChat`/`EditorDoChat`, `PropsDaAba`, `abaDoCampo`, `MAX_DOMINIOS`, `ChatDoPainel`, `TEXTO_DO_ERRO_DO_CHAT`, `chatDaLoja`, `lojaDoChatNoPainel`, `idDoChat`, `recusa`, `resposta`, `falhou`, `CHAT_DISABLED`, o `PATCH` com `rev`.
- PR 8: `POST /api/chat-do-site/[id]/teste` **sem corpo**, respondendo `200 { url }` com a URL completa do documento de teste no `www` (`https://www.girumo.com.br/chat/<id>?teste=<token>`), para dono, administração e operação. Se o PR 8 exigir corpo (por exemplo `{ rev }`), `pedirConversaDeTeste` (Task 5) muda junto, no PR que chegar depois.
- PR 6 (só para a linha funcionar no site, não para mergear): `w.js` lendo `data-girumo-chat`, `data-girumo-chat-inline`, `data-altura`, `data-girumo-chat-abrir`, `data-girumo-chat-contexto`, `data-girumo-chat-balao="nao"`, `window.GirumoChat.abrir()`, `girumo_lead` no `dataLayer`. Os textos da aba Instalar citam exatamente esses nomes.

**O que este PR produz (nomes que o PR 10 e outros podem usar):**

- `lib/chat/widget/mensagens.ts`: mensagem `{ tipo: "aparencia", aparencia }` em `DoCarregador`; `aparenciaLimpa`, `TETOS_DA_APARENCIA`, `ORIGEM_DO_PAINEL`, `origemDoPainel(origem, propria)`.
- `lib/chat/aparencia-painel.ts`: `TAMANHO_DA_PREVIA`, `ABRIR_SOZINHO_PADRAO`, `CONTRASTE_MINIMO`, `avisoDeContraste`, `iniciais`, `urlDaFoto`, `fotoNoPainel`, `mensagemDeAparencia`, `mensagensDoInicio`, `origemDaPrevia`, `ehPronto`.
- `components/painel/chat/conversa-de-teste.ts`: `pedirConversaDeTeste(id)`, `abrirConversaDeTeste(id, salvarAntes)`. O PR 8 pode trocar o botão dele por estes.
- `components/painel/chat/previa-do-chat.tsx`: `PreviaDoChat({ chatId, aparencia })`.
- `lib/chat/instalar.ts`: `RespostaDaInstalacao`, `SiteDaInstalacao`, `LinkDeCampanha`, `CampanhaComPixel`, `situacaoDoSite`, `situacaoDoTeste`, `linhaDeInstalacao` e o resto da Task 8.
- `lib/stores/chat-instalacao.ts`: `ultimasConversasPorSite`, `linksMestres`, `montarInstalacao`, `dadosDaInstalacao`. O PR 10 (Conversas) pode reusar `ultimasConversasPorSite` para "última conversa" da lista em vez de escrever outra consulta.
- Rota `GET /api/chat-do-site/[id]/instalacao` (contrato na Task 12).
- CSP do painel: `frame-src` com `https://${PUBLIC_SITE_HOST}`.

### Desvios do índice

1. **Duas Partes, dois PRs** (`feat/chat-pr9-aparencia-instalar-p1` e `-p2`), em vez de uma branch `feat/chat-pr9-aparencia-instalar`: são 12 arquivos de código na Parte 1 (mais 3 gerados) e 9 na Parte 2. A Parte 2 depende da Parte 1.
2. **Sem `POST /api/chat-do-site/[id]/foto`.** O índice deixa a rota condicional ("se o upload existente da bio servir; senão fica fora"): serve. A foto usa `uploadMediaFile(file, "lp-logo", { naLojaAberta: true })` e é gravada como `https://www.girumo.com.br/api/p/media/<id>` em `aparencia.foto`.
3. **A prévia depende da rota `teste` do PR 8**, o que põe o PR 8 antes da Parte 1 deste PR (o índice tem 8 ∥ 9). A Parte 2 não depende do PR 8 além do que a Parte 1 já trouxe.
4. **Mensagem nova `aparencia`** na conversa (PR 5) e no `DoCarregador` (PR 4), só em modo teste e só da origem do painel. Não está na lista de mensagens do índice; o pacote do widget é regenerado na Parte 1.
5. **`privacidadeUrl` é editado na aba Instalar** (cartão 4), que não está no mockup: os erros de `ajustes.*` já caem nesta aba pelo `abaDoCampo` do PR 7.
6. **"Como o chat abre"**: só o balão é interruptor (`aparencia.balao.ligado`); encaixe e botão são instrução com o código pronto, porque dependem do que a loja põe na página. Sai o "pode marcar mais de um" do mockup.
7. **"Instalado"** é por conversa recebida (`chat_sessions.embed_origin`), nunca por "script encontrado", como manda a decisão 15; o texto do mockup muda.

### Perguntas para o Igor

- A foto pelo upload da bio (sem rota nova) está bem, ou prefere uma rota `foto` própria do chat?
- Tudo bem a Parte 1 esperar o PR 8 (rota `teste`) para ter prévia?
- `privacidadeUrl` na aba Instalar, ou prefere na Aparência?
- A prévia mostra a faixa "Conversa de teste: nada é gravado." do documento de teste. Fica assim, ou a prévia deve esconder a faixa?
