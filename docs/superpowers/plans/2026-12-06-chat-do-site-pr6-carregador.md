# Chat do site — PR 6: O carregador (`w.js`) (plano de implementação)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A linha `<script async src="https://www.girumo.com.br/chat/w.js" data-girumo-chat="gw_…"></script>` colada no site da loja passa a funcionar: guarda a origem do anúncio por 90 dias, cria o iframe da conversa e só mostra depois do `pronto`, aplica o tamanho que a conversa pede (balão, painel, tela cheia no celular com a rolagem travada, encaixado), abre por botão (`data-girumo-chat-abrir`, com contexto) e por `window.GirumoChat`, dispara o pixel `Lead` com o mesmo `eventID` do CAPI e abre o WhatsApp na página de cima com o deep link. Em site fora da lista nada aparece.

**Architecture:** TypeScript sem dependência em `apps/web/src/lib/chat/widget/`, empacotado pelo script do PR 4 em `public/chat/w.js`. A lógica fica em três módulos puros e testados: `origem.ts` (URL, `localStorage` e cookies viram `OrigemDaVisita`), `quadro.ts` (base do script, filtro de mensagem, estilo do iframe por modo, decisão de abertura do WhatsApp) e `pixel.ts` (`fbq`, `girumo:lead`, `dataLayer`, tudo sem lançar). `carregador.ts` substitui o esqueleto do PR 4 e só liga DOM, mensagens e esses módulos. O e2e serve dois sites falsos por `page.route` (um autorizado, um não) e confere no banco de dev que a origem chegou na sessão.

**Tech Stack:** TypeScript (alvo ES2017), DOM sem biblioteca, `postMessage`, CSSOM, esbuild 0.28.1 (o script do PR 4), `node:test` via tsx, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-06-chat-do-site-e-modelos-design.md` (fase 1, "Como funciona" e riscos).
**Índice:** `docs/superpowers/plans/2026-12-06-chat-do-site-00-indice.md`. Contrato, Global Constraints e Review Focus do índice valem aqui. As seções "Mensagens entre carregador e conversa" (com "Do lado da página do cliente") e "Deep link do WhatsApp" de lá são a especificação; este plano não as repete.
**Mockup (aprovado em 06/12, privado):** quadros `Chat-desktop` (site da loja com o painel aberto) e `Instalar` (os três jeitos de abrir: balão, botão, encaixado). O host da linha no mockup está antigo (`app.`); o certo é `www.girumo.com.br`. O carregador não desenha nada: o balão e o painel são da conversa (PR 5).

## Constantes deste PR (exatas)

- **Linha de instalação** (índice): `<script async src="https://www.girumo.com.br/chat/w.js" data-girumo-chat="gw_…"></script>`. Opcional no próprio script: `data-girumo-chat-balao="nao"` (o balão não aparece nesta página; botão e `GirumoChat.abrir` continuam).
- **Botão:** qualquer elemento com `data-girumo-chat-abrir`; `data-girumo-chat-contexto="Kit Verão"` vira o `contexto` do `abrir` (cortado em 120). O clique é delegado no `document` e chama `preventDefault`.
- **Encaixado:** o primeiro `[data-girumo-chat-inline]` da página. Altura em `data-altura` (inteiro de 320 a 2000; fora disso ou ausente, `ALTURA_DO_ENCAIXE = 640`). Procurado quando o DOM fica pronto e de novo a cada `GirumoChat.abrir`.
- **API:** `window.GirumoChat = { abrir(contexto?: string): void; fechar(): void }`. É a única global. Se já existe quando o script roda, o script não faz nada (duas linhas, ou o script carregado duas vezes: um chat só).
- **Origem guardada:** `CHAVE_DA_ORIGEM = "girumo_chat_origem"`, `VALIDADE_DA_ORIGEM_MS = 90` dias. Formato `{ v: 1, em, entrada, referrer, utm, fbclid, gclid }`. URL com `utm_*`, `fbclid` ou `gclid` regrava (a mesma combinação de novo não regrava: o `em` continua sendo o do clique). Tetos: os de `LIMITES_DA_MENSAGEM` (URL 1.000, UTM 200, ids de clique 300).
- **`fbc`/`fbp`:** cookies `_fbc`/`_fbp` lidos na hora do `ola`. Sem `_fbc` e com `fbclid`: `fb.1.<em>.<fbclid>`. Só sai valor no formato `COOKIE_DO_META_RE = /^fb\.\d\.\d+\.[A-Za-z0-9_.-]{1,200}$/` (o `COOKIE_DO_META` de `lib/integracoes/cadastro-do-site.ts`); fora dele, `null`.
- **Iframe:** `src` = `<origem do script>/chat/<id>`, sem query. `title="Chat"`, atributo `data-girumo-chat-quadro`, sem `sandbox` e sem `allow` (a conversa não usa nenhuma permissão delegada; o `<a target="_blank">` do botão do WhatsApp continua funcionando como reserva). Estilo só por `style.setProperty(…, "important")`. Fixo: `border:0; margin:0; padding:0; display:block; max-width:none; max-height:none; min-width:0; min-height:0; background:transparent; color-scheme:normal; z-index:2147483000` (`CAMADA`).
- **Estilo por modo** (`estiloDoQuadro`, sempre as nove chaves `position top right bottom left width height visibility pointer-events`):
  - antes do `pronto`, `oculto`, `inline` sem bloco, ou `balao` com `data-girumo-chat-balao="nao"`: `fixed`, canto direito de baixo, `0 × 0`, `visibility:hidden`, `pointer-events:none`. Nunca `display:none` (a conversa mede o balão).
  - `balao` e `painel`: `fixed`, `bottom:0` e `right:0` (ou `left:0` com `lado: "esquerda"`), largura e altura pedidas limitadas à janela (a borda de 16 px já vem dentro).
  - `tela`: `fixed`, `top` = `visualViewport.offsetTop`, `left:0`, largura `100%`, altura = `visualViewport.height`; `overflow:hidden` no `body` enquanto durar (o valor antigo volta ao sair).
  - encaixado: `relative`, largura `100%`, altura do bloco; `0` e escondido antes do `pronto`.
- **Tempos:** `DESISTE_MS = 15_000` (sem `pronto`, o iframe sai da página e o carregador para de tentar nesta página).
- **Qualificado** (uma vez por `evento`): `fbq('track', 'Lead', { content_name: etiqueta }, { eventID: evento })` só se `pixel` e `window.fbq` é função (sem etiqueta, `{}` no lugar de `{ content_name }`); `document.dispatchEvent(new CustomEvent('girumo:lead', { detail: { evento, etiqueta, codigo } }))` sempre; `dataLayer.push({ event: 'girumo_lead', girumo_evento, girumo_etiqueta, girumo_codigo })` se `dataLayer.push` existe. Depois `{ tipo: "pixel", lead }` à conversa, uma vez, com `lead` = o `fbq` foi chamado sem lançar.
- **WhatsApp:** `fbq('track', 'Contact')` uma vez por página, só se o `qualificado` desta página veio com `pixel: true`. `sozinho: true` no computador é ignorado. Celular: `abrirWhatsapp` do PR 5. Computador: `abrirEmAba` (aba nova sem `noopener` na chamada e `opener = null` logo depois; `open` devolveu `null`, isto é, pop-up barrado: a mesma aba).
- **Host do link:** o carregador **não** limita o host. `lerDaConversa` já fecha o esquema (`https://` e `whatsapp://send?`), a mensagem só vale do nosso iframe e da nossa origem, e o destino `grupo` é o link `/r/` da campanha, que pode estar no domínio próprio da loja.

## Review Focus deste PR

Itens 1, 6 e 7 do índice, mais os de convivência com o site do cliente.

1. **Site não autorizado (Review Focus 1).** O iframe nasce `0 × 0` e invisível e só muda depois do `pronto`; sem `pronto` em 15 s ele sai da página. Testes de `estiloDoQuadro` (Task 2) e o e2e com `https://outro-site.com.br` (Task 5).
2. **Mensagens entre janelas (Review Focus 6).** `mensagemDoQuadro` exige `event.source === iframe.contentWindow` **e** `event.origin === base`, e a forma por `lerDaConversa`; todo `postMessage` do carregador vai com `base` como destino, nunca `"*"`. Tasks 2 e 4.
3. **WhatsApp que não abre (Review Focus 7).** Celular: deep link e `https` em 1,2 s (PR 5). Computador: nada sozinho; aba nova, e a mesma aba se o navegador barrar. A conferência em aparelho fica para a prova do PR 10, com a lista da Task 6. Tasks 2, 4 e 6.
4. **Não quebrar o site.** Nada lança para fora (todo ponto de entrada em `try/catch`); a única global é `GirumoChat`; `localStorage` cheio ou negado segue só com a URL; `fbq` ausente, em fila ou bloqueado não lança; o CSS do site não vence o estilo do iframe (`!important` em linha). Tasks 1, 3 e 4.
5. **Pixel sem dobra.** `Lead` só com `pixel: true`, com o `eventID` que o servidor usa no CAPI, uma vez por `evento`. Tasks 3 e 4.
6. **Pacote.** `w.js` dentro de 6 KB em gzip, só ASCII, só arquivos de `lib/chat` (o `pacote.test.ts` do PR 4 trava). Task 4.

**Antes de começar** (raiz do checkout principal, PowerShell):

```powershell
git fetch origin main
git ls-tree --name-only origin/main apps/web/src/lib/chat/tipos.ts apps/web/src/lib/chat/widget/mensagens.ts apps/web/src/lib/chat/widget/abrir-whatsapp.ts apps/web/src/lib/chat/widget/estado.ts apps/web/src/lib/chat/widget/carregador.ts apps/web/scripts/build-chat-widget.mjs apps/web/src/app/api/chat/sessao/route.ts apps/web/src/app/chat/[id]/route.ts
git worktree add .claude/worktrees/chat-pr6-carregador -b feat/chat-pr6-carregador origin/main
```

Expected: o `ls-tree` lista os 8 caminhos (PRs 2 a 5 em `main`; `abrir-whatsapp.ts` e `estado.ts` só existem depois do PR 5); faltou um, parar. `node_modules` por junction (índice, "Ambiente do worktree"). Os comandos de teste abaixo rodam em `apps/web`.

| Arquivo | Responsabilidade |
|---|---|
| `apps/web/src/lib/chat/widget/origem.ts` (+ `.test.ts`) | origem guardada, parâmetros de anúncio, cookies do Meta, `OrigemDaVisita` do `ola` (Task 1) |
| `apps/web/src/lib/chat/widget/quadro.ts` (+ `.test.ts`) | base do script, filtro de mensagem, estilo do iframe por modo, altura do encaixe, abertura do WhatsApp (Task 2) |
| `apps/web/src/lib/chat/widget/pixel.ts` (+ `.test.ts`) | `Lead`, `Contact`, `girumo:lead`, `dataLayer` (Task 3) |
| `apps/web/src/lib/chat/widget/carregador.ts` | substitui o esqueleto do PR 4: a entrada que liga DOM, mensagens e os três módulos (Task 4) |
| `apps/web/public/chat/w.js` | gerado por `npm run chat:build` e commitado (Task 4) |
| `apps/web/e2e/chat-carregador.spec.ts` | dois sites falsos, um autorizado e um não, e a origem na sessão (Task 5) |
| `apps/web/system/NEXT.md` | handoff para os PRs 9 e 10 (Task 7) |

`c.js`, `c.css` e `versao.gerada.ts` não mudam: `VERSAO_DO_WIDGET` é o hash de `c.js` mais `c.css`. Se o `chat:build` mexer neles, alguém mudou a conversa fora deste PR: parar. `lib/chat/navegador.test.ts` não muda (os arquivos de `widget/` são travados pelo `pacote.test.ts`). O carregador **não** importa `conversa.ts`: ele roda a conversa ao ser importado. Os números de tamanho (`PAINEL`, `ESPACO`) chegam prontos na mensagem `tamanho`.

---
### Task 1: `origem.ts` (de onde veio a visita)

**Files:**
- Create: `apps/web/src/lib/chat/widget/origem.ts`
- Test: `apps/web/src/lib/chat/widget/origem.test.ts`

**Interfaces:**
- Consumes: `OrigemDaVisita` (`lib/chat/tipos.ts`, PR 2); `LIMITES_DA_MENSAGEM`, `origemLimpa` (`widget/mensagens.ts`, PR 4).
- Produces: `CHAVE_DA_ORIGEM`, `VALIDADE_DA_ORIGEM_MS`, `COOKIE_DO_META_RE`, `type OrigemGuardada`, `anuncioDaUrl(href: string)`, `lerGuardada(bruto: string | null, agora: number): OrigemGuardada | null`, `proximaOrigem(guardada, { href, referrer, agora }): { origem: OrigemGuardada; gravar: boolean }`, `lerCookie(cookies: string, nome: string): string | null`, `origemDaVisita(g: OrigemGuardada, { pagina, cookies }): OrigemDaVisita`.

Por que o `fbc` é validado aqui: as rotas do PR 3 recebem a origem com zod estrito, e um `_fbc` torto no site da loja não pode derrubar a sessão. O carregador só manda `fbc`/`fbp` no formato que o servidor já aceita no cadastro do site (`COOKIE_DO_META`). O carimbo do `fbc` montado é o `em` da origem guardada (a hora do clique), como o pixel faz.

- [ ] **Step 1: Teste que falha.** Criar `apps/web/src/lib/chat/widget/origem.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  CHAVE_DA_ORIGEM,
  VALIDADE_DA_ORIGEM_MS,
  anuncioDaUrl,
  lerCookie,
  lerGuardada,
  origemDaVisita,
  proximaOrigem,
  type OrigemGuardada,
} from "./origem";

const AGORA = Date.UTC(2026, 11, 7, 12, 0, 0);
const DIA = 24 * 60 * 60 * 1000;
const ANUNCIO = "https://loja-exemplo.com.br/kit?utm_source=meta&utm_campaign=verao&fbclid=AbC_123-x.y";
const SEM_UTM = { source: null, medium: null, campaign: null, content: null, term: null };

function guardada(extra: Partial<OrigemGuardada> = {}): OrigemGuardada {
  return {
    v: 1,
    em: AGORA - 10 * DIA,
    entrada: "https://loja-exemplo.com.br/?utm_source=google",
    referrer: "https://www.google.com/",
    utm: { ...SEM_UTM, source: "google" },
    fbclid: null,
    gclid: "Cj0KCQ",
    ...extra,
  };
}

test("constantes do índice", () => {
  assert.equal(CHAVE_DA_ORIGEM, "girumo_chat_origem");
  assert.equal(VALIDADE_DA_ORIGEM_MS, 90 * DIA);
});

test("anuncioDaUrl lê utm_*, fbclid e gclid, e devolve null sem nenhum", () => {
  assert.deepEqual(anuncioDaUrl(ANUNCIO), {
    utm: { ...SEM_UTM, source: "meta", campaign: "verao" },
    fbclid: "AbC_123-x.y",
    gclid: null,
  });
  assert.equal(anuncioDaUrl("https://loja-exemplo.com.br/kit?cor=azul"), null);
  assert.equal(anuncioDaUrl("https://loja-exemplo.com.br/kit?utm_source="), null);
  assert.equal(anuncioDaUrl("não é url"), null);
  const longo = anuncioDaUrl(`https://loja-exemplo.com.br/?utm_term=${"a".repeat(500)}`);
  assert.equal(longo?.utm.term?.length, 200);
});

test("primeira visita sem anúncio guarda só entrada e referrer", () => {
  const r = proximaOrigem(null, { href: "https://loja-exemplo.com.br/", referrer: "https://www.instagram.com/", agora: AGORA });
  assert.equal(r.gravar, true);
  assert.deepEqual(r.origem, {
    v: 1,
    em: AGORA,
    entrada: "https://loja-exemplo.com.br/",
    referrer: "https://www.instagram.com/",
    utm: SEM_UTM,
    fbclid: null,
    gclid: null,
  });
  const semReferrer = proximaOrigem(null, { href: "https://loja-exemplo.com.br/", referrer: "", agora: AGORA });
  assert.equal(semReferrer.origem.referrer, null);
});

test("visita sem anúncio mantém o guardado; anúncio novo regrava; o mesmo anúncio não", () => {
  const g = guardada();
  assert.deepEqual(proximaOrigem(g, { href: "https://loja-exemplo.com.br/sobre", referrer: "", agora: AGORA }), {
    origem: g,
    gravar: false,
  });
  const novo = proximaOrigem(g, { href: ANUNCIO, referrer: "https://l.facebook.com/", agora: AGORA });
  assert.equal(novo.gravar, true);
  assert.equal(novo.origem.em, AGORA);
  assert.equal(novo.origem.fbclid, "AbC_123-x.y");
  assert.equal(novo.origem.gclid, null);
  assert.equal(novo.origem.entrada, ANUNCIO);
  // Recarga da mesma página de anúncio: o carimbo do clique fica.
  const recarga = proximaOrigem(novo.origem, { href: ANUNCIO, referrer: "", agora: AGORA + DIA });
  assert.equal(recarga.gravar, false);
  assert.equal(recarga.origem.em, AGORA);
});

test("lerGuardada recusa torto, versão errada, futuro e vencido", () => {
  const g = guardada();
  assert.deepEqual(lerGuardada(JSON.stringify(g), AGORA), g);
  assert.equal(lerGuardada(null, AGORA), null);
  assert.equal(lerGuardada("{", AGORA), null);
  assert.equal(lerGuardada("[]", AGORA), null);
  assert.equal(lerGuardada(JSON.stringify({ ...g, v: 2 }), AGORA), null);
  assert.equal(lerGuardada(JSON.stringify({ ...g, em: AGORA + 1 }), AGORA), null);
  assert.equal(lerGuardada(JSON.stringify({ ...g, em: AGORA - 90 * DIA }), AGORA), null);
  assert.notEqual(lerGuardada(JSON.stringify({ ...g, em: AGORA - 90 * DIA + 1 }), AGORA), null);
  // Campo de tipo errado vira null; texto grande é cortado.
  const torto = lerGuardada(JSON.stringify({ ...g, gclid: 42, entrada: "x".repeat(5000) }), AGORA);
  assert.equal(torto?.gclid, null);
  assert.equal(torto?.entrada?.length, 1000);
});

test("lerCookie acha o nome exato e decodifica", () => {
  const c = "a=1; _fbp=fb.1.1700000000000.123456789; x_fbc=errado; _fbc=fb.1.1700000000000.Ab%2DC";
  assert.equal(lerCookie(c, "_fbp"), "fb.1.1700000000000.123456789");
  assert.equal(lerCookie(c, "_fbc"), "fb.1.1700000000000.Ab-C");
  assert.equal(lerCookie(c, "_ga"), null);
  assert.equal(lerCookie("", "_fbc"), null);
  assert.equal(lerCookie("_fbc=%E0%A4%A", "_fbc"), "%E0%A4%A");
});

test("origemDaVisita: cookie _fbc primeiro, senão monta do fbclid com o carimbo do clique", () => {
  const g = guardada({ fbclid: "AbC123", gclid: null });
  const sem = origemDaVisita(g, { pagina: "https://loja-exemplo.com.br/kit", cookies: "_fbp=fb.1.1700000000000.42" });
  assert.equal(sem.pagina, "https://loja-exemplo.com.br/kit");
  assert.equal(sem.entrada, g.entrada);
  assert.equal(sem.fbc, `fb.1.${g.em}.AbC123`);
  assert.equal(sem.fbp, "fb.1.1700000000000.42");
  const com = origemDaVisita(g, { pagina: "https://loja-exemplo.com.br/", cookies: "_fbc=fb.1.1690000000000.Outro" });
  assert.equal(com.fbc, "fb.1.1690000000000.Outro");
  assert.equal(com.fbp, null);
});

test("origemDaVisita: fbc e fbp fora do formato do Meta saem null", () => {
  const g = guardada({ fbclid: "tem espaço" });
  const o = origemDaVisita(g, { pagina: "https://loja-exemplo.com.br/", cookies: "_fbc=lixo; _fbp=fb.1.x.1" });
  assert.equal(o.fbc, null);
  assert.equal(o.fbp, null);
  assert.equal(o.fbclid, "tem espaço");
});

test("origemDaVisita respeita os tetos das mensagens", () => {
  const o = origemDaVisita(guardada(), { pagina: `https://loja-exemplo.com.br/${"p".repeat(3000)}`, cookies: "" });
  assert.equal(o.pagina?.length, 1000);
});
```

- [ ] **Step 2: Rodar e ver falhar.** Em `apps/web`: `npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/chat/widget/origem.test.ts"`. Expected: FAIL, `Cannot find module './origem'`.

- [ ] **Step 3: Implementar.** Criar `apps/web/src/lib/chat/widget/origem.ts`:

```ts
/**
 * Origem da visita no site do cliente (carregador, PR 6). Puro: quem lê `location`, `document.cookie` e
 * `localStorage` é o `carregador.ts`, que passa os textos para cá.
 *
 * Regra do índice ("Do lado da página do cliente"): a origem fica 90 dias em
 * `localStorage["girumo_chat_origem"]`. URL com `utm_*`, `fbclid` ou `gclid` regrava tudo (o último anúncio
 * vale); a mesma URL de anúncio de novo (recarga) não regrava, para o carimbo do `fbc` continuar sendo o do
 * clique. Visita sem nada disso mantém o que está guardado; sem nada guardado (ou vencido), guarda só a
 * página de entrada e o referrer.
 */
import type { OrigemDaVisita } from "../tipos";
import { LIMITES_DA_MENSAGEM, origemLimpa } from "./mensagens";

export const CHAVE_DA_ORIGEM = "girumo_chat_origem";
export const VALIDADE_DA_ORIGEM_MS = 90 * 24 * 60 * 60 * 1000;

/** O `COOKIE_DO_META` de `lib/integracoes/cadastro-do-site.ts`: só sai `fbc`/`fbp` que o servidor aceitaria. */
export const COOKIE_DO_META_RE = /^fb\.\d\.\d+\.[A-Za-z0-9_.-]{1,200}$/;

type Utm = OrigemDaVisita["utm"];

/** O que fica no `localStorage` do site do cliente. `em` (ms) também é o carimbo do `fbc` montado. */
export type OrigemGuardada = {
  v: 1;
  em: number;
  entrada: string | null;
  referrer: string | null;
  utm: Utm;
  fbclid: string | null;
  gclid: string | null;
};

const L = LIMITES_DA_MENSAGEM;

function parametro(busca: URLSearchParams, nome: string, max: number): string | null {
  const v = busca.get(nome);
  return v ? v.slice(0, max) : null;
}

/** Os parâmetros de anúncio da URL, ou `null` quando ela não tem nenhum. */
export function anuncioDaUrl(href: string): { utm: Utm; fbclid: string | null; gclid: string | null } | null {
  let busca: URLSearchParams;
  try {
    busca = new URL(href).searchParams;
  } catch {
    return null;
  }
  const utm: Utm = {
    source: parametro(busca, "utm_source", L.utm),
    medium: parametro(busca, "utm_medium", L.utm),
    campaign: parametro(busca, "utm_campaign", L.utm),
    content: parametro(busca, "utm_content", L.utm),
    term: parametro(busca, "utm_term", L.utm),
  };
  const fbclid = parametro(busca, "fbclid", L.clique);
  const gclid = parametro(busca, "gclid", L.clique);
  const tem = fbclid || gclid || utm.source || utm.medium || utm.campaign || utm.content || utm.term;
  return tem ? { utm, fbclid, gclid } : null;
}

/** O texto do `localStorage`, conferido. Torto, de outra versão ou vencido → `null`. */
export function lerGuardada(bruto: string | null, agora: number): OrigemGuardada | null {
  if (!bruto) return null;
  let dado: unknown;
  try {
    dado = JSON.parse(bruto);
  } catch {
    return null;
  }
  if (!dado || typeof dado !== "object") return null;
  const g = dado as { v?: unknown; em?: unknown };
  if (g.v !== 1 || typeof g.em !== "number" || !isFinite(g.em)) return null;
  if (g.em > agora || agora - g.em >= VALIDADE_DA_ORIGEM_MS) return null;
  const o = origemLimpa(dado);
  return { v: 1, em: g.em, entrada: o.entrada, referrer: o.referrer, utm: o.utm, fbclid: o.fbclid, gclid: o.gclid };
}

function mesmoAnuncio(a: { utm: Utm; fbclid: string | null; gclid: string | null }, g: OrigemGuardada): boolean {
  return JSON.stringify([a.utm, a.fbclid, a.gclid]) === JSON.stringify([g.utm, g.fbclid, g.gclid]);
}

/** O que vale nesta visita e se é preciso gravar. */
export function proximaOrigem(
  guardada: OrigemGuardada | null,
  visita: { href: string; referrer: string; agora: number },
): { origem: OrigemGuardada; gravar: boolean } {
  const anuncio = anuncioDaUrl(visita.href);
  if (guardada && (!anuncio || mesmoAnuncio(anuncio, guardada))) return { origem: guardada, gravar: false };
  const nova: OrigemGuardada = {
    v: 1,
    em: visita.agora,
    entrada: visita.href ? visita.href.slice(0, L.url) : null,
    referrer: visita.referrer ? visita.referrer.slice(0, L.url) : null,
    utm: anuncio ? anuncio.utm : { source: null, medium: null, campaign: null, content: null, term: null },
    fbclid: anuncio ? anuncio.fbclid : null,
    gclid: anuncio ? anuncio.gclid : null,
  };
  return { origem: nova, gravar: true };
}

/** Um cookie de `document.cookie`, ou `null`. */
export function lerCookie(cookies: string, nome: string): string | null {
  const partes = cookies.split(";");
  for (let i = 0; i < partes.length; i++) {
    const parte = partes[i];
    const igual = parte.indexOf("=");
    if (igual < 0 || parte.slice(0, igual).trim() !== nome) continue;
    const valor = parte.slice(igual + 1).trim();
    try {
      return decodeURIComponent(valor);
    } catch {
      return valor;
    }
  }
  return null;
}

function doMeta(v: string | null): string | null {
  return v && COOKIE_DO_META_RE.test(v) ? v : null;
}

/**
 * A origem que vai no `ola`. `fbc`: o cookie `_fbc` do pixel da loja; sem ele e com `fbclid`, montado como o
 * pixel montaria (`fb.1.<ms do clique>.<fbclid>`). `fbc`/`fbp` fora do formato do Meta saem `null`.
 */
export function origemDaVisita(g: OrigemGuardada, agora: { pagina: string; cookies: string }): OrigemDaVisita {
  const montado = g.fbclid ? `fb.1.${g.em}.${g.fbclid}` : null;
  return origemLimpa({
    pagina: agora.pagina,
    entrada: g.entrada,
    referrer: g.referrer,
    utm: g.utm,
    fbclid: g.fbclid,
    gclid: g.gclid,
    fbc: doMeta(lerCookie(agora.cookies, "_fbc")) || doMeta(montado),
    fbp: doMeta(lerCookie(agora.cookies, "_fbp")),
  });
}
```

- [ ] **Step 4: Rodar e ver passar.** O comando do Step 2. Expected: PASS, 9 testes.

- [ ] **Step 5: Commit.** `git add apps/web/src/lib/chat/widget/origem.ts apps/web/src/lib/chat/widget/origem.test.ts; git commit -m "feat(chat): visit origin for the site loader (UTMs, click ids, Meta cookies)"`

---

### Task 2: `quadro.ts` (mensagens, tamanho e abertura)

**Files:**
- Create: `apps/web/src/lib/chat/widget/quadro.ts`
- Test: `apps/web/src/lib/chat/widget/quadro.test.ts`

**Interfaces:**
- Consumes: `lerDaConversa`, `DaConversa` (`widget/mensagens.ts`, PR 4); `planoDeAbertura`, `ehCelular`, `Abertura` (`widget/abrir-whatsapp.ts`, PR 5).
- Produces: `DESISTE_MS`, `ALTURA_DO_ENCAIXE`, `CAMADA`, `ATRIBUTO_DO_QUADRO`, `type Tamanho`, `type Vista`, `type Estilo`, `baseDoScript(src: string, pagina: string): string | null`, `mensagemDoQuadro(e: { source; origin; data }, quadro: { janela; base }): DaConversa | null`, `alturaDoEncaixe(atributo: string | null): number`, `estiloDoQuadro(t: Tamanho | null, vista: Vista, encaixe: number | null, semBalao: boolean): Estilo`, `aberturaPedida(m: { https; deep; sozinho }, ua: string): Abertura | null`, `abrirEmAba(w, url): "aba" | "mesma-aba"`.

Sobre o Safari do computador (risco levantado pelo PR 5, dúvida 2 dele): embutida, a conversa cancela o clique e manda `whatsapp`; quem abre a aba é a página de cima. Chrome e Firefox tratam o clique no iframe como gesto e deixam. Se o Safari barrar como pop-up, `window.open` devolve `null` e `abrirEmAba` navega a própria aba para o `https`: a visita sai do site da loja, mas chega no WhatsApp (o site fica no histórico). A prova do PR 10 confere qual dos dois acontece; se a mesma aba incomodar, a saída alternativa é a do PR 5 (a conversa não cancela o clique no computador e o `<a target="_blank">` abre sozinho), que muda `conversa.ts`, não o carregador. No celular nada disso vale: `location.href` não é pop-up.

- [ ] **Step 1: Teste que falha.** Criar `apps/web/src/lib/chat/widget/quadro.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ALTURA_DO_ENCAIXE,
  abrirEmAba,
  aberturaPedida,
  alturaDoEncaixe,
  baseDoScript,
  estiloDoQuadro,
  mensagemDoQuadro,
  type Tamanho,
} from "./quadro";

const BASE = "https://www.girumo.com.br";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Safari/605.1.15";
const VISTA = { largura: 1280, altura: 800, topo: 0 };

function tamanho(modo: Tamanho["modo"], largura = 0, altura = 0, lado: Tamanho["lado"] = "direita"): Tamanho {
  return { girumoChat: 1, tipo: "tamanho", modo, largura, altura, lado };
}

test("baseDoScript tira a origem do src, relativo inclusive", () => {
  assert.equal(baseDoScript("https://www.girumo.com.br/chat/w.js", "https://loja-exemplo.com.br/"), BASE);
  assert.equal(baseDoScript("http://localhost:3000/chat/w.js?x=1", "https://loja-exemplo.com.br/"), "http://localhost:3000");
  assert.equal(baseDoScript("/chat/w.js", "https://www.girumo.com.br/painel"), BASE);
  assert.equal(baseDoScript("javascript:alert(1)", "https://loja-exemplo.com.br/"), null);
  assert.equal(baseDoScript("", "não é url"), null);
});

test("mensagemDoQuadro: só do nosso iframe, da nossa origem e com a forma certa", () => {
  const janela = {};
  const quadro = { janela, base: BASE };
  const pronto = { girumoChat: 1, tipo: "pronto" };
  assert.deepEqual(mensagemDoQuadro({ source: janela, origin: BASE, data: pronto }, quadro), pronto);
  assert.equal(mensagemDoQuadro({ source: {}, origin: BASE, data: pronto }, quadro), null);
  assert.equal(mensagemDoQuadro({ source: janela, origin: "https://loja-exemplo.com.br", data: pronto }, quadro), null);
  assert.equal(mensagemDoQuadro({ source: janela, origin: BASE, data: { tipo: "pronto" } }, quadro), null);
  assert.equal(mensagemDoQuadro({ source: null, origin: BASE, data: pronto }, { janela: null, base: BASE }), null);
  // Esquema fora do contrato não chega a quem navega.
  const ruim = { girumoChat: 1, tipo: "whatsapp", https: "javascript:alert(1)", deep: null, sozinho: false };
  assert.equal(mensagemDoQuadro({ source: janela, origin: BASE, data: ruim }, quadro), null);
});

test("alturaDoEncaixe aceita 320 a 2000, senão 640", () => {
  assert.equal(ALTURA_DO_ENCAIXE, 640);
  assert.equal(alturaDoEncaixe(null), 640);
  assert.equal(alturaDoEncaixe("500"), 500);
  assert.equal(alturaDoEncaixe("500px"), 500);
  assert.equal(alturaDoEncaixe("100"), 640);
  assert.equal(alturaDoEncaixe("9999"), 640);
  assert.equal(alturaDoEncaixe("alto"), 640);
});

test("estiloDoQuadro: escondido antes do pronto e em oculto, sem display:none", () => {
  const escondido = estiloDoQuadro(null, VISTA, null, false);
  assert.equal(escondido.width, "0");
  assert.equal(escondido.height, "0");
  assert.equal(escondido.visibility, "hidden");
  assert.equal(escondido["pointer-events"], "none");
  assert.equal(escondido.display, undefined);
  assert.deepEqual(estiloDoQuadro(tamanho("oculto"), VISTA, null, false), escondido);
  assert.deepEqual(estiloDoQuadro(tamanho("balao", 92, 92), VISTA, null, true), escondido);
  for (const modo of ["oculto", "balao", "painel", "tela", "inline"] as const) {
    assert.equal(Object.keys(estiloDoQuadro(tamanho(modo, 10, 10), VISTA, null, false)).length, 9, modo);
  }
});

test("estiloDoQuadro: balão e painel encostados no canto, painel limitado à janela", () => {
  assert.deepEqual(estiloDoQuadro(tamanho("balao", 92, 92), VISTA, null, false), {
    position: "fixed",
    top: "auto",
    right: "0",
    bottom: "0",
    left: "auto",
    width: "92px",
    height: "92px",
    visibility: "visible",
    "pointer-events": "auto",
  });
  const esquerda = estiloDoQuadro(tamanho("painel", 404, 664, "esquerda"), { largura: 1280, altura: 600, topo: 0 }, null, false);
  assert.equal(esquerda.left, "0");
  assert.equal(esquerda.right, "auto");
  assert.equal(esquerda.width, "404px");
  assert.equal(esquerda.height, "600px");
});

test("estiloDoQuadro: tela acompanha o visualViewport", () => {
  const s = estiloDoQuadro(tamanho("tela"), { largura: 390, altura: 420, topo: 35 }, null, false);
  assert.equal(s.position, "fixed");
  assert.equal(s.top, "35px");
  assert.equal(s.left, "0");
  assert.equal(s.width, "100%");
  assert.equal(s.height, "420px");
  assert.equal(s.visibility, "visible");
});

test("estiloDoQuadro: encaixado ocupa o bloco depois do pronto", () => {
  const antes = estiloDoQuadro(null, VISTA, 640, false);
  assert.equal(antes.position, "relative");
  assert.equal(antes.height, "0");
  assert.equal(antes.visibility, "hidden");
  const depois = estiloDoQuadro(tamanho("inline"), VISTA, 500, false);
  assert.equal(depois.width, "100%");
  assert.equal(depois.height, "500px");
  assert.equal(depois.visibility, "visible");
  // `inline` sem bloco na página não aparece.
  assert.equal(estiloDoQuadro(tamanho("inline"), VISTA, null, false).visibility, "hidden");
});

test("aberturaPedida: contagem sozinha só no celular", () => {
  const m = { https: "https://wa.me/5511900000000?text=Oi", deep: "whatsapp://send?phone=5511900000000&text=Oi" };
  assert.equal(aberturaPedida({ ...m, sozinho: true }, MAC), null);
  assert.deepEqual(aberturaPedida({ ...m, sozinho: false }, MAC), { primeiro: m.https, depois: null, esperaMs: 0, novaAba: true });
  assert.deepEqual(aberturaPedida({ ...m, sozinho: true }, ANDROID), {
    primeiro: m.deep,
    depois: m.https,
    esperaMs: 1200,
    novaAba: false,
  });
});

test("abrirEmAba corta o opener e cai na mesma aba quando o navegador barra", () => {
  const aba = { opener: {} as unknown };
  const w1 = { open: () => aba, location: { href: "https://loja-exemplo.com.br/" } };
  assert.equal(abrirEmAba(w1, "https://wa.me/5511900000000"), "aba");
  assert.equal(aba.opener, null);
  assert.equal(w1.location.href, "https://loja-exemplo.com.br/");
  const w2 = { open: () => null, location: { href: "https://loja-exemplo.com.br/" } };
  assert.equal(abrirEmAba(w2, "https://wa.me/5511900000000"), "mesma-aba");
  assert.equal(w2.location.href, "https://wa.me/5511900000000");
});
```

- [ ] **Step 2: Rodar e ver falhar.** `npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/chat/widget/quadro.test.ts"`. Expected: FAIL, `Cannot find module './quadro'`.

- [ ] **Step 3: Implementar.** Criar `apps/web/src/lib/chat/widget/quadro.ts`:

```ts
/**
 * Decisões do carregador que não precisam do navegador (PR 6): de onde veio o script, quais mensagens valem,
 * que tamanho e lugar o iframe ocupa, e como abrir o WhatsApp na página de cima. O `carregador.ts` só
 * aplica o que sai daqui.
 */
import { planoDeAbertura, ehCelular, type Abertura } from "./abrir-whatsapp";
import { lerDaConversa, type DaConversa } from "./mensagens";

/** Sem `pronto` neste tempo (site fora da lista, rede caída), o iframe sai da página em silêncio. */
export const DESISTE_MS = 15_000;
/** Altura do encaixado quando `data-altura` falta ou está fora de 320 a 2000. */
export const ALTURA_DO_ENCAIXE = 640;
/** Acima de quase tudo que um site põe na tela. */
export const CAMADA = 2147483000;
/** Marca o iframe do chat na página do cliente (e2e e conferência no DevTools). */
export const ATRIBUTO_DO_QUADRO = "data-girumo-chat-quadro";

export type Tamanho = Extract<DaConversa, { tipo: "tamanho" }>;
/** A janela da página de cima: largura do layout, altura e topo do `visualViewport` (o teclado entra aqui). */
export type Vista = { largura: number; altura: number; topo: number };
/** Propriedades CSS do iframe. Sempre as mesmas nove chaves, para a troca de modo não deixar resto. */
export type Estilo = Record<string, string>;

/** Origem do `src` do `w.js`: a base do iframe e o único destino do `postMessage`. */
export function baseDoScript(src: string, pagina: string): string | null {
  try {
    const u = new URL(src, pagina);
    return u.protocol === "https:" || u.protocol === "http:" ? u.origin : null;
  } catch {
    return null;
  }
}

/** Só vale mensagem do NOSSO iframe (`source`) e da origem do script (`origin`), com a forma do contrato. */
export function mensagemDoQuadro(
  e: { source: unknown; origin: string; data: unknown },
  quadro: { janela: unknown; base: string },
): DaConversa | null {
  if (!quadro.janela || e.source !== quadro.janela || e.origin !== quadro.base) return null;
  return lerDaConversa(e.data);
}

export function alturaDoEncaixe(atributo: string | null): number {
  const n = atributo ? parseInt(atributo, 10) : NaN;
  return n >= 320 && n <= 2000 ? n : ALTURA_DO_ENCAIXE;
}

function caixa(
  position: string,
  lugar: { top: string; right: string; bottom: string; left: string },
  width: string,
  height: string,
  visivel: boolean,
): Estilo {
  return {
    position,
    top: lugar.top,
    right: lugar.right,
    bottom: lugar.bottom,
    left: lugar.left,
    width,
    height,
    visibility: visivel ? "visible" : "hidden",
    "pointer-events": visivel ? "auto" : "none",
  };
}

const SOLTO = { top: "auto", right: "auto", bottom: "auto", left: "auto" };

/**
 * Onde e de que tamanho fica o iframe. `t` é o último `tamanho` (ou `null` antes do `pronto`); `encaixe` é a
 * altura do bloco `[data-girumo-chat-inline]`, quando o iframe está nele. Escondido é tamanho 0 e
 * `visibility: hidden`, nunca `display: none` (a conversa mede o balão). `balao` e `painel` encostam no
 * canto: a borda de 16 px já vem dentro do tamanho pedido. A altura nunca passa da janela.
 */
export function estiloDoQuadro(t: Tamanho | null, vista: Vista, encaixe: number | null, semBalao: boolean): Estilo {
  if (encaixe !== null) {
    const visivel = t !== null && t.modo !== "oculto";
    return caixa("relative", SOLTO, "100%", visivel ? `${encaixe}px` : "0", visivel);
  }
  const canto = { top: "auto", right: "0", bottom: "0", left: "auto" };
  if (t === null || t.modo === "oculto" || t.modo === "inline" || (t.modo === "balao" && semBalao)) {
    return caixa("fixed", canto, "0", "0", false);
  }
  if (t.modo === "tela") {
    return caixa("fixed", { top: `${vista.topo}px`, right: "auto", bottom: "auto", left: "0" }, "100%", `${vista.altura}px`, true);
  }
  const lado = t.lado === "esquerda" ? { top: "auto", right: "auto", bottom: "0", left: "0" } : canto;
  const largura = Math.min(t.largura, vista.largura);
  const altura = Math.min(t.altura, vista.altura);
  return caixa("fixed", lado, `${largura}px`, `${altura}px`, true);
}

/**
 * Como a página de cima abre o destino. `sozinho` (a contagem de 3 s) só vale no celular: no computador nada
 * abre sem clique (Review Focus 7). O resto é o `planoDeAbertura` do PR 5.
 */
export function aberturaPedida(m: { https: string; deep: string | null; sozinho: boolean }, ua: string): Abertura | null {
  if (m.sozinho && !ehCelular(ua)) return null;
  return planoDeAbertura({ ua, https: m.https, deep: m.deep });
}

/**
 * Aba nova no computador. Sem `noopener` na chamada porque com ele o `open` sempre devolve `null` e não dá
 * para saber se o navegador barrou; o `opener` é cortado logo em seguida. Barrado (o Safari pode tratar o
 * clique que veio do iframe como pop-up): abre na mesma aba, para a visita não ficar sem saída.
 */
export function abrirEmAba(
  w: { open(url: string, alvo: string): { opener: unknown } | null; location: { href: string } },
  url: string,
): "aba" | "mesma-aba" {
  const aba = w.open(url, "_blank");
  if (aba) {
    try {
      aba.opener = null;
    } catch {
      // Já é de outra origem: nada a cortar.
    }
    return "aba";
  }
  w.location.href = url;
  return "mesma-aba";
}
```

- [ ] **Step 4: Rodar e ver passar.** O comando do Step 2. Expected: PASS, 9 testes.

- [ ] **Step 5: Commit.** `git add apps/web/src/lib/chat/widget/quadro.ts apps/web/src/lib/chat/widget/quadro.test.ts; git commit -m "feat(chat): loader message filter, frame layout per mode and WhatsApp opening"`

---

### Task 3: `pixel.ts` (Lead, Contact e avisos à página)

**Files:**
- Create: `apps/web/src/lib/chat/widget/pixel.ts`
- Test: `apps/web/src/lib/chat/widget/pixel.test.ts`

**Interfaces:**
- Consumes: nada (a janela vem por parâmetro).
- Produces: `type JanelaDoPixel`, `type Qualificado`, `avisarLead(w: JanelaDoPixel, m: Qualificado): boolean`, `avisarContato(w: JanelaDoPixel): void`. Para o site da loja: o evento `girumo:lead` no `document` e o `girumo_lead` no `dataLayer` (o PR 9 mostra os dois na tela Instalar, para quem usa GTM).

O teste usa o `CustomEvent` global do Node (22 no CI e na máquina).

- [ ] **Step 1: Teste que falha.** Criar `apps/web/src/lib/chat/widget/pixel.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";

import { avisarContato, avisarLead, type JanelaDoPixel } from "./pixel";

const LEAD = { evento: "7f1c2d3e-0000-4000-8000-000000000001", etiqueta: "quente", codigo: "AT-Q", pixel: true };

function janela(extra: Partial<JanelaDoPixel> = {}): { w: JanelaDoPixel; eventos: unknown[] } {
  const eventos: unknown[] = [];
  const w: JanelaDoPixel = {
    CustomEvent,
    document: {
      dispatchEvent(e: unknown) {
        eventos.push(e);
        return true;
      },
    },
    ...extra,
  };
  return { w, eventos };
}

test("Lead com eventID quando pixel está ligado e o fbq existe", () => {
  const chamadas: unknown[][] = [];
  const { w, eventos } = janela({ fbq: (...a: unknown[]) => void chamadas.push(a) });
  assert.equal(avisarLead(w, LEAD), true);
  assert.deepEqual(chamadas, [["track", "Lead", { content_name: "quente" }, { eventID: LEAD.evento }]]);
  assert.equal(eventos.length, 1);
  const e = eventos[0] as CustomEvent;
  assert.equal(e.type, "girumo:lead");
  assert.deepEqual(e.detail, { evento: LEAD.evento, etiqueta: "quente", codigo: "AT-Q" });
});

test("sem etiqueta, Lead vai sem content_name", () => {
  const chamadas: unknown[][] = [];
  const { w } = janela({ fbq: (...a: unknown[]) => void chamadas.push(a) });
  avisarLead(w, { ...LEAD, etiqueta: null });
  assert.deepEqual(chamadas[0][2], {});
});

test("pixel desligado: nada de fbq, mas evento e dataLayer saem", () => {
  const chamadas: unknown[][] = [];
  const dataLayer: unknown[] = [];
  const { w, eventos } = janela({ fbq: (...a: unknown[]) => void chamadas.push(a), dataLayer });
  assert.equal(avisarLead(w, { ...LEAD, pixel: false }), false);
  assert.equal(chamadas.length, 0);
  assert.equal(eventos.length, 1);
  assert.deepEqual(dataLayer, [
    { event: "girumo_lead", girumo_evento: LEAD.evento, girumo_etiqueta: "quente", girumo_codigo: "AT-Q" },
  ]);
});

test("fbq ausente, quebrado ou de outro tipo nunca lança", () => {
  assert.equal(avisarLead(janela().w, LEAD), false);
  assert.equal(avisarLead(janela({ fbq: { queue: [] } }).w, LEAD), false);
  const quebrado = janela({
    fbq: () => {
      throw new Error("bloqueado");
    },
    dataLayer: { push: () => { throw new Error("gtm"); } },
  });
  quebrado.w.document.dispatchEvent = () => {
    throw new Error("ouvinte");
  };
  assert.equal(avisarLead(quebrado.w, LEAD), false);
  assert.doesNotThrow(() => avisarContato(quebrado.w));
});

test("fbq em fila (snippet antes do fbevents.js) recebe a chamada", () => {
  const fila: unknown[][] = [];
  const fbq = Object.assign((...a: unknown[]) => void fila.push(a), { queue: fila });
  assert.equal(avisarLead(janela({ fbq }).w, LEAD), true);
  assert.equal(fila.length, 1);
});

test("Contact no WhatsApp", () => {
  const chamadas: unknown[][] = [];
  avisarContato(janela({ fbq: (...a: unknown[]) => void chamadas.push(a) }).w);
  assert.deepEqual(chamadas, [["track", "Contact"]]);
  assert.doesNotThrow(() => avisarContato(janela().w));
});
```

- [ ] **Step 2: Rodar e ver falhar.** `npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/chat/widget/pixel.test.ts"`. Expected: FAIL, `Cannot find module './pixel'`.

- [ ] **Step 3: Implementar.** Criar `apps/web/src/lib/chat/widget/pixel.ts`:

```ts
/**
 * Avisos à página do cliente quando a conversa qualifica (PR 6): pixel do Meta da loja, evento do DOM e
 * `dataLayer`. O `fbq` pode não existir, ser a fila do snippet (`fbq.queue`) ou estar bloqueado por adblock:
 * nada aqui lança. A janela vem por parâmetro (o teste passa uma falsa).
 */

export type JanelaDoPixel = {
  fbq?: unknown;
  dataLayer?: unknown;
  CustomEvent?: unknown;
  document: { dispatchEvent(e: unknown): boolean };
};

export type Qualificado = { evento: string; etiqueta: string | null; codigo: string | null; pixel: boolean };

type Fbq = (...args: unknown[]) => unknown;

function fbqDe(w: JanelaDoPixel): Fbq | null {
  return typeof w.fbq === "function" ? (w.fbq as Fbq) : null;
}

/**
 * `Lead` com o `eventID` da sessão (o mesmo do CAPI) só quando a loja ligou o pixel do navegador
 * (`pixel: true`) e o `fbq` existe. O evento `girumo:lead` e o `dataLayer` saem sempre.
 * Devolve se o `fbq` foi chamado (é o `lead` da mensagem `pixel`).
 */
export function avisarLead(w: JanelaDoPixel, m: Qualificado): boolean {
  let lead = false;
  const fbq = fbqDe(w);
  if (m.pixel && fbq) {
    try {
      fbq("track", "Lead", m.etiqueta ? { content_name: m.etiqueta } : {}, { eventID: m.evento });
      lead = true;
    } catch {
      // Pixel quebrado no site: o CAPI do servidor ainda conta.
    }
  }
  const detalhe = { evento: m.evento, etiqueta: m.etiqueta, codigo: m.codigo };
  try {
    const Evento = w.CustomEvent as (new (tipo: string, init: { detail: unknown }) => unknown) | undefined;
    if (typeof Evento === "function") w.document.dispatchEvent(new Evento("girumo:lead", { detail: detalhe }));
  } catch {
    // Ouvinte do site lançou: problema dele.
  }
  try {
    const camada = w.dataLayer as { push?: unknown } | undefined;
    if (camada && typeof camada.push === "function") {
      (camada.push as (x: unknown) => unknown).call(camada, {
        event: "girumo_lead",
        girumo_evento: m.evento,
        girumo_etiqueta: m.etiqueta,
        girumo_codigo: m.codigo,
      });
    }
  } catch {
    // GTM ausente ou quebrado.
  }
  return lead;
}

/** `Contact` no clique do WhatsApp, quando o pixel do navegador está ligado. */
export function avisarContato(w: JanelaDoPixel): void {
  const fbq = fbqDe(w);
  if (!fbq) return;
  try {
    fbq("track", "Contact");
  } catch {
    // Idem.
  }
}
```

- [ ] **Step 4: Rodar e ver passar.** O comando do Step 2. Expected: PASS, 6 testes.

- [ ] **Step 5: Commit.** `git add apps/web/src/lib/chat/widget/pixel.ts apps/web/src/lib/chat/widget/pixel.test.ts; git commit -m "feat(chat): Meta pixel Lead/Contact and page events for qualified chat visits"`

---

### Task 4: `carregador.ts` (a entrada) e o pacote

**Files:**
- Modify (troca inteiro): `apps/web/src/lib/chat/widget/carregador.ts`
- Modify (gerado): `apps/web/public/chat/w.js`

**Interfaces:**
- Consumes: Tasks 1 a 3; `abrirWhatsapp`, `ehCelular` (PR 5); `ID_DO_CHAT_RE`, `LIMITES_DA_MENSAGEM`, `DoCarregador`, `DaConversa` (PR 4); o script `chat:build`/`chat:check` e o `pacote.test.ts` (PR 4), sem mudança.
- Produces: o comportamento do `w.js` e `window.GirumoChat` (índice). Nada é exportado: o pacote é IIFE.

O que o arquivo faz, na ordem em que roda:

1. `GirumoChat` já existe → sai. Acha o próprio `<script>` (`document.currentScript`, que vale também para `async`; reserva `script[data-girumo-chat]`), tira a base do `src`, confere o id com `ID_DO_CHAT_RE`. Qualquer falha → sai sem nada.
2. Lê e regrava a origem (`localStorage` em `try/catch`) e define `window.GirumoChat` já aqui, antes de esperar o DOM, para uma segunda cópia que rode no meio do caminho também sair.
3. Com o DOM pronto (`readyState !== "loading"`; o `async` pode rodar antes do fim do HTML), `montar()`: iframe no bloco encaixado ou no `body`, escondido, e o relógio de `DESISTE_MS`.
4. `pronto` → `ola` (com `fbc`/`fbp` lidos agora) e o `abrir` que estava pendente. Outro `pronto` (o iframe recarregou: a conversa faz isso uma vez com token vencido) → outro `ola`.
5. `tamanho` → `estiloDoQuadro`; em `tela`, trava a rolagem do `body` e acompanha `visualViewport` (`resize` e `scroll`).
6. `qualificado` → `avisarLead` e `pixel` de volta; `whatsapp` → `Contact` e a abertura.
7. `abrir()` em SPA: se o iframe saiu da página (a rota trocou e levou o bloco encaixado) ou um bloco encaixado apareceu depois, monta de novo. Recriar o iframe recarrega a conversa, que continua do `sessionStorage` dela (PR 5). Depois de desistir (site fora da lista), `abrir()` não tenta de novo nesta página.

- [ ] **Step 1: Implementar.** Trocar `apps/web/src/lib/chat/widget/carregador.ts` inteiro por:

```ts
/**
 * Carregador (`/chat/w.js`), PR 6. Roda na página do cliente, pela linha
 * `<script async src="https://www.girumo.com.br/chat/w.js" data-girumo-chat="gw_…"></script>`.
 *
 * Convivência com um site que não é nosso:
 * - nada lança para fora (tudo em `try/catch`); a única global é `window.GirumoChat`;
 * - estilo só no iframe, por CSSOM (`style.setProperty` com `important`): a CSP do site não barra CSSOM e
 *   o `!important` do nosso estilo em linha vence o CSS do site;
 * - o iframe fica sem tamanho e invisível até o `pronto`. Site fora da lista: o navegador barra o documento
 *   (`frame-ancestors`), o `pronto` nunca chega e o iframe sai depois de `DESISTE_MS`;
 * - `postMessage` só para a origem do script, e só obedece mensagem do nosso iframe e dessa origem.
 */
import { abrirWhatsapp, ehCelular } from "./abrir-whatsapp";
import { ID_DO_CHAT_RE, LIMITES_DA_MENSAGEM, type DaConversa, type DoCarregador } from "./mensagens";
import { CHAVE_DA_ORIGEM, lerGuardada, origemDaVisita, proximaOrigem, type OrigemGuardada } from "./origem";
import { avisarContato, avisarLead, type JanelaDoPixel } from "./pixel";
import {
  ATRIBUTO_DO_QUADRO,
  CAMADA,
  DESISTE_MS,
  abrirEmAba,
  aberturaPedida,
  alturaDoEncaixe,
  baseDoScript,
  estiloDoQuadro,
  mensagemDoQuadro,
  type Estilo,
  type Tamanho,
} from "./quadro";

type GirumoChat = { abrir(contexto?: string): void; fechar(): void };
type Janela = Window & { GirumoChat?: GirumoChat };

/** O que não muda com o modo. */
const FIXO: Estilo = {
  border: "0",
  margin: "0",
  padding: "0",
  display: "block",
  "max-width": "none",
  "max-height": "none",
  "min-width": "0",
  "min-height": "0",
  background: "transparent",
  // Mesmo esquema do documento do chat: com esquemas diferentes o navegador pinta o fundo do iframe.
  "color-scheme": "normal",
  "z-index": String(CAMADA),
};

function pintar(el: HTMLElement, estilo: Estilo): void {
  for (const k in estilo) el.style.setProperty(k, estilo[k], "important");
}

/** Lê e regrava a origem guardada. `localStorage` cheio ou negado: fica só a URL de agora. */
function origemGuardada(agora: number): OrigemGuardada {
  let guardada: OrigemGuardada | null = null;
  try {
    guardada = lerGuardada(localStorage.getItem(CHAVE_DA_ORIGEM), agora);
  } catch {
    // Sem acesso: segue sem.
  }
  const r = proximaOrigem(guardada, { href: location.href, referrer: document.referrer, agora });
  if (r.gravar) {
    try {
      localStorage.setItem(CHAVE_DA_ORIGEM, JSON.stringify(r.origem));
    } catch {
      // Cheio ou negado.
    }
  }
  return r.origem;
}

function acharScript(): HTMLScriptElement | null {
  const atual = document.currentScript;
  if (atual && atual.hasAttribute("data-girumo-chat")) return atual as HTMLScriptElement;
  return document.querySelector<HTMLScriptElement>("script[data-girumo-chat]");
}

function acharEncaixe(): HTMLElement | null {
  return document.querySelector<HTMLElement>("[data-girumo-chat-inline]");
}

function iniciar(w: Janela): void {
  if (w.GirumoChat) return; // segunda linha de instalação ou script carregado duas vezes: um chat só
  const script = acharScript();
  if (!script) return;
  const id = script.getAttribute("data-girumo-chat") || "";
  const base = baseDoScript(script.src, location.href);
  if (!base || !ID_DO_CHAT_RE.test(id)) return;
  const semBalao = script.getAttribute("data-girumo-chat-balao") === "nao";
  const celular = ehCelular(navigator.userAgent);
  const origem = origemGuardada(Date.now());

  let quadro: HTMLIFrameElement | null = null;
  let encaixe: HTMLElement | null = null;
  let pronto = false;
  let desistiu = false;
  let espera = 0;
  let pedido: Tamanho | null = null;
  let pendente: { contexto: string | null } | null = null;
  let overflowAntes: string | null = null;
  let pixelLigado = false;
  let contatoAvisado = false;
  const leads: string[] = [];

  function enviar(m: DoCarregador): void {
    const janela = quadro && quadro.contentWindow;
    if (janela && pronto) janela.postMessage(m, base as string);
  }

  /** Trava a rolagem do `body` enquanto a conversa cobre a tela do celular. */
  function travar(sim: boolean): void {
    const corpo = document.body;
    if (!corpo) return;
    if (sim && overflowAntes === null) {
      overflowAntes = corpo.style.getPropertyValue("overflow");
      corpo.style.setProperty("overflow", "hidden");
    } else if (!sim && overflowAntes !== null) {
      if (overflowAntes) corpo.style.setProperty("overflow", overflowAntes);
      else corpo.style.removeProperty("overflow");
      overflowAntes = null;
    }
  }

  function aplicar(): void {
    if (!quadro) return;
    const vv = w.visualViewport;
    const vista = { largura: w.innerWidth, altura: vv ? vv.height : w.innerHeight, topo: vv ? vv.offsetTop : 0 };
    const altura = encaixe ? alturaDoEncaixe(encaixe.getAttribute("data-altura")) : null;
    pintar(quadro, estiloDoQuadro(pronto ? pedido : null, vista, altura, semBalao));
    travar(pronto && !encaixe && pedido !== null && pedido.modo === "tela");
  }

  /** Cria o iframe se não há um na página, e troca o flutuante pelo encaixado se o bloco apareceu depois (SPA). */
  function montar(): void {
    if (desistiu) return;
    const lugar = acharEncaixe();
    if (quadro && document.contains(quadro) && (encaixe || !lugar)) return;
    if (quadro && quadro.parentNode) quadro.parentNode.removeChild(quadro);
    w.clearTimeout(espera);
    travar(false);
    encaixe = lugar;
    pronto = false;
    pedido = null;
    const q = document.createElement("iframe");
    q.setAttribute(ATRIBUTO_DO_QUADRO, "");
    q.title = "Chat";
    // Sem query: é a chave do cache da CDN. Tudo o que é da visita vai no `ola`.
    q.src = `${base}/chat/${id}`;
    pintar(q, FIXO);
    quadro = q;
    aplicar();
    (lugar || document.body).appendChild(q);
    espera = w.setTimeout(() => {
      if (pronto || quadro !== q) return;
      desistiu = true;
      if (q.parentNode) q.parentNode.removeChild(q);
      quadro = null;
    }, DESISTE_MS);
  }

  function receber(m: DaConversa): void {
    if (m.tipo === "pronto") {
      // Também depois de uma recarga do iframe: a conversa nova pede outro `ola`.
      pronto = true;
      pedido = null;
      w.clearTimeout(espera);
      enviar({
        girumoChat: 1,
        tipo: "ola",
        origem: origemDaVisita(origem, { pagina: location.href, cookies: document.cookie }),
        celular,
        inline: encaixe !== null,
        largura: w.innerWidth,
      });
      if (pendente) {
        enviar({ girumoChat: 1, tipo: "abrir", contexto: pendente.contexto });
        pendente = null;
      }
      aplicar();
      return;
    }
    if (!pronto) return;
    if (m.tipo === "tamanho") {
      pedido = m;
      aplicar();
    } else if (m.tipo === "qualificado") {
      if (leads.indexOf(m.evento) >= 0) return;
      leads.push(m.evento);
      pixelLigado = m.pixel;
      enviar({ girumoChat: 1, tipo: "pixel", lead: avisarLead(w as unknown as JanelaDoPixel, m) });
    } else if (m.tipo === "whatsapp") {
      const plano = aberturaPedida(m, navigator.userAgent);
      if (!plano) return;
      if (pixelLigado && !contatoAvisado) {
        contatoAvisado = true;
        avisarContato(w as unknown as JanelaDoPixel);
      }
      if (plano.novaAba) abrirEmAba(w, plano.primeiro);
      else abrirWhatsapp({ https: m.https, deep: m.deep }, w);
    }
  }

  const api: GirumoChat = {
    abrir(contexto?: string): void {
      try {
        montar();
        if (!quadro) return;
        const c = typeof contexto === "string" && contexto ? contexto.slice(0, LIMITES_DA_MENSAGEM.contexto) : null;
        if (pronto) enviar({ girumoChat: 1, tipo: "abrir", contexto: c });
        else pendente = { contexto: c };
      } catch {
        // O site segue.
      }
    },
    fechar(): void {
      try {
        enviar({ girumoChat: 1, tipo: "fechar" });
      } catch {
        // Idem.
      }
    },
  };
  w.GirumoChat = api;

  w.addEventListener("message", (e: MessageEvent) => {
    try {
      const m = mensagemDoQuadro(e, { janela: quadro ? quadro.contentWindow : null, base });
      if (m) receber(m);
    } catch {
      // Nada escapa para o site.
    }
  });

  // Delegado no `document`: botão que a SPA desenha depois também abre.
  document.addEventListener("click", (e: MouseEvent) => {
    const alvo = e.target as Element | null;
    const botao = alvo && typeof alvo.closest === "function" ? alvo.closest("[data-girumo-chat-abrir]") : null;
    if (!botao) return;
    e.preventDefault();
    api.abrir(botao.getAttribute("data-girumo-chat-contexto") || undefined);
  });

  const reaplicar = (): void => {
    try {
      aplicar();
    } catch {
      // Idem.
    }
  };
  w.addEventListener("resize", reaplicar);
  if (w.visualViewport) {
    w.visualViewport.addEventListener("resize", reaplicar);
    w.visualViewport.addEventListener("scroll", reaplicar);
  }

  const comecar = (): void => {
    try {
      montar();
    } catch {
      // Idem.
    }
  };
  // `async` pode rodar antes do fim do HTML: espera o DOM para achar o bloco encaixado.
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", comecar);
  else comecar();
}

try {
  iniciar(window as Janela);
} catch {
  // Navegador antigo ou página estranha: o site do cliente segue sem o chat.
}
```

- [ ] **Step 2: Tipos e lint dos arquivos do widget.** Em `apps/web`: `npx tsc --noEmit -p tsconfig.json` leva alguns minutos; para a volta curta, `npx eslint src/lib/chat/widget`. Expected: sem saída. O `tsc` inteiro roda no gate (Task 7).

- [ ] **Step 3: Empacotar.** Em `apps/web`: `npm run chat:build`. Expected, perto disto (medido num rascunho com os mesmos fontes e as mesmas opções do script):

```text
public/chat/w.js  9546 bytes, 3820 em gzip (teto 6144)
public/chat/c.js  … (igual ao de main)
public/chat/c.css  … (igual ao de main)
VERSAO_DO_WIDGET  … (igual ao de main)
```

Depois: `git status --short apps/web/public apps/web/src/lib/chat/widget/versao.gerada.ts`. Expected: só ` M apps/web/public/chat/w.js`. Se `c.js`, `c.css` ou `versao.gerada.ts` aparecerem, parar (a conversa mudou fora deste PR).

Conferências do arquivo gerado (PowerShell, em `apps/web`):

```powershell
Select-String -Path public/chat/w.js -Pattern 'eval\(|new Function|innerHTML|document\.write' | Measure-Object | % Count
node -e "const s=require('fs').readFileSync('public/chat/w.js','latin1');console.log(/^[\x00-\x7f]*$/.test(s), s.startsWith('(()=>{'))"
```

Expected: `0`, depois `true true` (só ASCII e IIFE: nada vaza para o escopo global da página).

- [ ] **Step 4: Pacote conferido.** `npm run chat:check` e `npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/chat/widget/pacote.test.ts"`. Expected: saída 0 e PASS. O `pacote.test.ts` confere que o `w.js` só tem fontes de `src/lib/chat/` (aqui: `mensagens.ts`, `abrir-whatsapp.ts`, `origem.ts`, `quadro.ts`, `pixel.ts`, `carregador.ts`).

- [ ] **Step 5: Commit.** `git add apps/web/src/lib/chat/widget/carregador.ts apps/web/public/chat/w.js; git commit -m "feat(chat): site loader w.js (frame, sizes, buttons, inline, pixel, WhatsApp)"`

---

### Task 5: e2e com dois sites falsos

**Files:**
- Create: `apps/web/e2e/chat-carregador.spec.ts`

**Interfaces:**
- Consumes: `BASE_URL` (`e2e/caminhos.ts`); o banco de dev (tabelas do PR 1, RPC `chat_publicar`); o documento do PR 4, a conversa do PR 5 e as rotas do PR 3, de verdade.
- Produces: a prova do Review Focus 1 que o índice pede ("e2e do PR 6 com dois sites falsos").

Como roda (lido em `playwright.config.ts`, `e2e/README.md` e `e2e/rastreio-publica.spec.ts`): o alvo é o servidor do app (`npm run dev` local, `next start` no job `e2e` do CI), apontando para o Supabase de **dev**; spec público usa `test.use({ storageState: { cookies: [], origins: [] } })` e pula sem a service role de dev. Este segue o molde do rastreio: loja fixa (`e2e-chat-fixa`, "Loja Exemplo E2E"), chat fixo (`gw_e2ecarregador001`), publicado uma vez pela RPC; as sessões levam a UTM com o carimbo do run e o `afterAll` apaga as sessões do chat. O chat tem destino `mensagem`: nenhum número de vendedora no banco nem no teste.

Os sites falsos (`https://loja-exemplo.com.br` e `https://outro-site.com.br`) são servidos por `page.route` e não saem para a internet. Eles carregam `w.js` de `BASE_URL` (`http://localhost:3000`): o Chrome trata `localhost` como origem confiável, então script e iframe em `http://localhost` dentro de página `https` não são barrados como conteúdo misto. `frame-ancestors` só lista origens `https` (`ancestraisDoChat`), por isso os sites falsos são `https`.

- [ ] **Step 1: O teste.** Criar `apps/web/e2e/chat-carregador.spec.ts`:

```ts
// apps/web/e2e/chat-carregador.spec.ts
import { randomInt } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { BASE_URL } from "./caminhos";

/**
 * Chat do site, carregador (PR 6), sem sessão, contra o banco de dev.
 *
 * Dois sites falsos servidos pelo próprio Playwright (`page.route`, nada sai para a internet):
 * `https://loja-exemplo.com.br` está nos sites autorizados do chat; `https://outro-site.com.br` não está.
 * Os dois colam a mesma linha de instalação, apontando para o servidor do teste.
 *
 * Loja e chat FIXOS (criados no primeiro run, conferidos nos outros), como a loja do rastreio; nunca a loja
 * de QA. As SESSÕES são por run: a UTM leva o carimbo do run, e o afterAll apaga as sessões do chat.
 * Dado todo inventado. O que este arquivo NÃO prova: aparelho de verdade (deep link, teclado, navegador do
 * Instagram) — isso é a prova do PR 10.
 */

const URL_SUPABASE = process.env.E2E_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
const CHAVE_SERVICE_ROLE = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const TEM_BANCO = Boolean(URL_SUPABASE && CHAVE_SERVICE_ROLE);
/** Allowlist, não denylist: só o banco de dev. */
const NO_BANCO_DE_DEV = URL_SUPABASE.includes("wfjuwogxaupyadwhvoxy");

const LOJA_SLUG = "e2e-chat-fixa";
const NOME = "Loja Exemplo E2E";
const CHAT = "gw_e2ecarregador001";
const AUTORIZADO = "https://loja-exemplo.com.br";
const FORA = "https://outro-site.com.br";
const RUN = `${Date.now().toString(36)}${randomInt(0, 1_000_000).toString(36)}`;
const QUADRO = "iframe[data-girumo-chat-quadro]";
/** Balão ligado de propósito: o teste não depende do padrão da aparência. */
const APARENCIA = {
  balao: { ligado: true, texto: "Fale com a loja", lado: "direita", abrirSozinhoSeg: null, telaCheiaNoCelular: true },
};
const AJUSTES = { destino: { tipo: "mensagem" } };

const ROTEIRO = {
  v: 1,
  start: "p1",
  nodes: [
    {
      id: "p1",
      type: "pergunta",
      text: "Pra que você quer o kit?",
      label: "Pra quê",
      options: [
        { id: "revenda", text: "Pra revender" },
        { id: "uso", text: "Pra usar" },
      ],
    },
    { id: "w1", type: "campo", field: "whatsapp", text: "Qual o seu WhatsApp?", label: "WhatsApp" },
    { id: "f1", type: "fim", result: "qualificado", name: "Revenda", text: "Já te chamo!", tag: "quente", code: "E2E" },
    { id: "f2", type: "fim", result: "desqualificado", name: "Uso próprio", text: "Obrigado!" },
  ],
  edges: [
    { from: "p1", out: "revenda", to: "w1" },
    { from: "p1", out: "uso", to: "f2" },
    { from: "w1", out: "next", to: "f1" },
  ],
};

/** O HTML mínimo de um site de loja com a linha de instalação e um botão com contexto. */
function siteDaLoja(): string {
  return [
    "<!doctype html><html><head><meta charset=\"utf-8\"><title>Loja Exemplo</title></head><body>",
    "<h1>Kit Verão</h1>",
    "<button type=\"button\" data-girumo-chat-abrir data-girumo-chat-contexto=\"Kit Verão\">Quero o kit</button>",
    `<script async src="${BASE_URL}/chat/w.js" data-girumo-chat="${CHAT}"></script>`,
    "</body></html>",
  ].join("");
}

async function servirSite(page: Page, origem: string): Promise<void> {
  await page.route(`${origem}/**`, (rota) =>
    rota.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: siteDaLoja() }),
  );
}

test.use({ storageState: { cookies: [], origins: [] } });

test.describe("chat do site: carregador", () => {
  test.skip(!TEM_BANCO || !NO_BANCO_DE_DEV, "Precisa da service role do banco de DEV.");

  let banco: SupabaseClient;
  let lojaId = "";
  let chatId = "";

  async function ok(r: PromiseLike<{ error: { message: string } | null }>): Promise<void> {
    const { error } = await r;
    if (error) throw new Error(error.message);
  }
  async function idDaLoja(): Promise<string> {
    const { data, error } = await banco.from("organizations").select("id").eq("slug", LOJA_SLUG).maybeSingle();
    if (error) throw new Error(`organizations: ${error.message}`);
    return (data as { id: string } | null)?.id ?? "";
  }
  async function chatDaLoja(): Promise<{ id: string; published_version: number | null } | null> {
    const { data, error } = await banco
      .from("chat_flows")
      .select("id, published_version")
      .eq("tenant_id", lojaId)
      .eq("public_id", CHAT)
      .maybeSingle();
    if (error) throw new Error(`chat_flows: ${error.message}`);
    return data as { id: string; published_version: number | null } | null;
  }

  test.beforeAll(async () => {
    banco = createClient(URL_SUPABASE, CHAVE_SERVICE_ROLE, { auth: { autoRefreshToken: false, persistSession: false } });

    lojaId = await idDaLoja();
    if (!lojaId) {
      const { error } = await banco.from("organizations").insert({ name: NOME, slug: LOJA_SLUG });
      if (error && error.code !== "23505") throw new Error(`loja do e2e: ${error.message}`);
      lojaId = await idDaLoja();
      if (!lojaId) throw new Error("loja do e2e não existe depois do insert");
    }
    await ok(banco.from("tenant_settings").upsert({ tenant_id: lojaId, chat_enabled: true }, { onConflict: "tenant_id" }));

    let chat = await chatDaLoja();
    if (!chat) {
      await ok(
        banco.from("chat_flows").insert({
          tenant_id: lojaId,
          public_id: CHAT,
          name: "Chat do carregador (e2e)",
          draft: ROTEIRO,
          appearance: APARENCIA,
          settings: AJUSTES,
          allowed_domains: ["loja-exemplo.com.br"],
        }),
      );
      chat = await chatDaLoja();
      if (!chat) throw new Error("chat do e2e não existe depois do insert");
    }
    chatId = chat.id;
    // Sites e status regravados a cada run: alguém pode ter mexido no chat fixo pelo painel de dev.
    await ok(
      banco
        .from("chat_flows")
        .update({ allowed_domains: ["loja-exemplo.com.br"], appearance: APARENCIA, settings: AJUSTES })
        .eq("tenant_id", lojaId)
        .eq("id", chatId),
    );
    if (chat.published_version === null) {
      await ok(banco.rpc("chat_publicar", { p_tenant: lojaId, p_flow: chatId, p_roteiro: ROTEIRO, p_por: null }));
    } else {
      await ok(banco.from("chat_flows").update({ status: "published" }).eq("tenant_id", lojaId).eq("id", chatId));
    }
  });

  test.afterAll(async () => {
    if (!banco || !lojaId || !chatId) return;
    await ok(banco.from("chat_sessions").delete().eq("tenant_id", lojaId).eq("flow_id", chatId));
  });

  test("site autorizado: o balão aparece, o botão abre com o contexto e a origem chega na sessão", async ({ page }) => {
    await servirSite(page, AUTORIZADO);
    await page.goto(`${AUTORIZADO}/kit?utm_source=e2e-${RUN}&utm_campaign=carregador&fbclid=E2e${RUN}`);

    const quadro = page.locator(QUADRO);
    await expect(quadro).toHaveCount(1);
    // Depois do `pronto` e do `tamanho` do balão.
    await expect(quadro).toHaveCSS("visibility", "visible");
    const balao = await quadro.boundingBox();
    expect(balao && balao.width > 0 && balao.height > 0).toBe(true);
    expect(await page.evaluate(() => typeof (window as unknown as { GirumoChat?: unknown }).GirumoChat)).toBe("object");
    expect(await page.evaluate(() => localStorage.getItem("girumo_chat_origem"))).toContain(`e2e-${RUN}`);

    await page.getByRole("button", { name: "Quero o kit" }).click();
    await expect.poll(async () => (await quadro.boundingBox())?.height ?? 0).toBeGreaterThan(300);

    await page.frameLocator(QUADRO).getByRole("button", { name: "Pra revender" }).click();

    await expect
      .poll(
        async () => {
          const { data, error } = await banco
            .from("chat_sessions")
            .select("status, context, embed_origin, utm_source, utm_campaign, fbclid, fbc, entry_url")
            .eq("tenant_id", lojaId)
            .eq("flow_id", chatId)
            .eq("utm_source", `e2e-${RUN}`);
          if (error) throw new Error(error.message);
          return data ?? [];
        },
        { timeout: 15_000 },
      )
      .toEqual([
        {
          status: "aberta",
          context: "Kit Verão",
          embed_origin: AUTORIZADO,
          utm_source: `e2e-${RUN}`,
          utm_campaign: "carregador",
          fbclid: `E2e${RUN}`,
          fbc: expect.stringMatching(new RegExp(`^fb\\.1\\.\\d+\\.E2e${RUN}$`)),
          entry_url: `${AUTORIZADO}/kit?utm_source=e2e-${RUN}&utm_campaign=carregador&fbclid=E2e${RUN}`,
        },
      ]);
  });

  test("site fora da lista: o navegador barra o iframe e nada aparece", async ({ page }) => {
    const barrado: string[] = [];
    page.on("console", (m) => {
      if (m.text().includes("frame-ancestors")) barrado.push(m.text());
    });
    await servirSite(page, FORA);
    await page.goto(`${FORA}/kit?utm_source=e2e-${RUN}-fora`);

    const quadro = page.locator(QUADRO);
    await expect(quadro).toHaveCount(1);
    await expect(quadro).toHaveCSS("visibility", "hidden");
    const caixa = await quadro.boundingBox();
    expect(caixa === null || (caixa.width === 0 && caixa.height === 0)).toBe(true);
    await expect.poll(() => barrado.length).toBeGreaterThan(0);

    // O botão não mostra nada; depois de `DESISTE_MS` (15 s) o iframe sai da página.
    await page.getByRole("button", { name: "Quero o kit" }).click();
    await expect(quadro).toHaveCSS("visibility", "hidden");
    await expect(quadro).toHaveCount(0, { timeout: 20_000 });

    const { count, error } = await banco
      .from("chat_sessions")
      .select("*", { count: "exact", head: true })
      .eq("tenant_id", lojaId)
      .eq("utm_source", `e2e-${RUN}-fora`);
    if (error) throw new Error(error.message);
    expect(count).toBe(0);
  });

  test("duas linhas de instalação: um chat só", async ({ page }) => {
    await page.route(`${AUTORIZADO}/**`, (rota) =>
      rota.fulfill({
        status: 200,
        contentType: "text/html; charset=utf-8",
        body: siteDaLoja().replace("</body>", `<script async src="${BASE_URL}/chat/w.js" data-girumo-chat="${CHAT}"></script></body>`),
      }),
    );
    await page.goto(`${AUTORIZADO}/`);
    await expect(page.locator(QUADRO)).toHaveCSS("visibility", "visible");
    await expect(page.locator(QUADRO)).toHaveCount(1);
  });
});
```

- [ ] **Step 2: Tipos e lint.** Em `apps/web`: `npx tsc --noEmit -p tsconfig.e2e.json` e `npx eslint e2e/chat-carregador.spec.ts`. Expected: sem saída.

- [ ] **Step 3: Rodar.** Sem `.env.local` de dev na máquina (índice, "Ambiente do worktree"), o spec pula localmente: `npx playwright test e2e/chat-carregador.spec.ts`. Expected: `3 skipped`. Quem roda de verdade é o job `e2e` do CI no PR (Task 7). Com as credenciais de dev à mão: `$env:E2E_SUPABASE_URL = "…"; $env:E2E_SUPABASE_SERVICE_ROLE_KEY = "…"; npx playwright test e2e/chat-carregador.spec.ts`. Expected: `3 passed`; o segundo teste leva uns 15 s (espera o `DESISTE_MS`).

Se falhar no CI, ler nesta ordem: (a) `toHaveCount(1)` falhou → o `w.js` não carregou (404 em `/chat/w.js`: o build do CI não tem o arquivo commitado); (b) `visibility: visible` nunca chega no site autorizado → o documento respondeu 404 (chat não publicado, `chat_enabled` falso, cache de 60 s do `chatPublicado` com o chat de antes do `update`; rodar de novo) ou o `frame-ancestors` não tem `https://loja-exemplo.com.br`; (c) a sessão não aparece → a rota `sessao` recusou (`site` fora de `origemAutorizada`, ou `fbc` recusado pelo zod do PR 3: conferir o formato). Não afrouxar asserção para passar.

- [ ] **Step 4: Commit.** `git add apps/web/e2e/chat-carregador.spec.ts; git commit -m "test(chat): e2e loader on an allowed and a blocked fake site"`

---

### Task 6: Prova no navegador e lista para o aparelho de verdade

**Files:** nenhum (o que se vê aqui vai no corpo do PR).

**Interfaces:**
- Consumes: o `w.js` da Task 4, o servidor do app em `http://localhost:3000` e um chat publicado no banco de dev (o do e2e serve, se o e2e já rodou com credenciais; senão, esta task fica para o preview da Vercel com o chat do e2e, depois do job `e2e` verde).

- [ ] **Step 1: Página de cliente local.** Num arquivo fora do repo (ex.: `$env:TEMP\loja-exemplo.html`), o HTML de `siteDaLoja()` da Task 5 com a linha apontando para `http://localhost:3000/chat/w.js` e mais um `<div data-girumo-chat-inline data-altura="560"></div>` numa segunda cópia do arquivo. A página tem de estar numa origem `https` que esteja nos sites autorizados do chat: o caminho mais curto é o DevTools do Chrome com **Overrides** (aba Sources) servindo esse arquivo no lugar de `https://loja-exemplo.com.br/`. Expected, no computador:
  1. O balão no canto direito de baixo, encostado (sem vão além do da sombra da conversa). No Console da página: `typeof GirumoChat` = `"object"`; nenhuma outra global nova (`Object.keys(window).filter(k => /girumo/i.test(k))` = `["GirumoChat"]`).
  2. `Quero o kit` abre o painel; `GirumoChat.fechar()` fecha; `GirumoChat.abrir("Teste")` abre de novo.
  3. Janela com 500 px de altura: o painel não passa da janela.
  4. `localStorage.girumo_chat_origem` com as UTMs da URL; recarregar sem UTM mantém o registro.
  5. Na aba Network do iframe, o `POST /api/chat/sessao` da primeira resposta leva `origem.utm`, `contexto` e `site` = `https://loja-exemplo.com.br`.
  6. Com `localStorage` bloqueado (Configurações do site → Cookies bloqueados), o chat abre igual e a sessão leva só a página atual.
  7. Versão encaixada: o chat aparece no bloco, sem balão.
- [ ] **Step 2: Celular simulado.** DevTools → modo dispositivo (iPhone 12). Expected: o painel abre em tela cheia (`tela`), a página de baixo não rola; ao fechar, a rolagem volta. Isso não prova o teclado (o simulador não tem teclado): fica para o PR 10.

**Para a prova do PR 10 (aparelho de verdade, com o chat publicado na piloto).** Conferir e anotar com print:

| Onde | O quê | Se falhar |
|---|---|---|
| Chrome Android | balão, abrir, tela cheia; teclado do campo do WhatsApp não cobre o campo (o iframe acompanha o `visualViewport` da página); fim qualificado com contagem de 3 s abre o app (deep link) e, sem o app, cai no `wa.me` em 1,2 s | sem abrir sozinho: o botão `Abrir o WhatsApp da vendedora` continua; anotar e seguir |
| Safari iOS | o mesmo; a página de baixo não rola com o chat aberto | rolagem escapando: travar também o `<html>` (mudança de uma linha em `travar`) |
| Navegador do Instagram (Android e iOS) | o mesmo, mais: o `whatsapp://` sai do navegador embutido | se o deep link não sair, o `https` em 1,2 s abre o `wa.me`, que oferece o app; o `<a href>` do botão dentro do iframe é a última reserva |
| Safari do computador | clique em `Abrir o WhatsApp da vendedora` abre aba nova | se barrar como pop-up, a mesma aba vai para o `wa.me` (`abrirEmAba`). Se isso incomodar, a saída é a do PR 5 (não cancelar o clique no computador), em `conversa.ts` |
| Chrome do computador com pixel da loja | no Events Manager, `Lead` do navegador e do servidor com o mesmo `event_id` (deduplicado); `Contact` no clique | `Lead` em dobro: conferir o `eventID` do `fbq` contra o `event_id` da sessão |
| Site da loja com GTM | `girumo_lead` no Preview do GTM | — |

- [ ] **Step 3: Anotar no corpo do PR** o que foi visto nos Steps 1 e 2 (ou que ficaram para o preview, e por quê).

---

### Task 7: Handoff, gate, PR, revisão de segurança e fechamento

**Files:**
- Modify: `apps/web/system/NEXT.md`

- [ ] **Step 1: Handoff.** Em `apps/web/system/NEXT.md`, logo acima do bloco `HANDOFF` do PR 5 da série:

```markdown
## HANDOFF → Frontend+UI: chat do site, o carregador (PR 6 da série)

`/chat/w.js` é o carregador de verdade (`src/lib/chat/widget/carregador.ts`, mais `origem.ts`, `quadro.ts`, `pixel.ts`). O que os próximos precisam saber:
- **PR 9 (Instalar):** a linha é `<script async src="https://www.girumo.com.br/chat/w.js" data-girumo-chat="<publicId>"></script>` (`getPublicSiteUrl()`). Opções que a tela pode mostrar: `data-girumo-chat-balao="nao"` no script; botão com `data-girumo-chat-abrir` e `data-girumo-chat-contexto="…"`; bloco `<div data-girumo-chat-inline data-altura="640"></div>` (320 a 2000); `window.GirumoChat.abrir("contexto")` e `.fechar()`. Para GTM: evento `girumo:lead` no `document` (`detail: { evento, etiqueta, codigo }`) e `dataLayer` `{ event: "girumo_lead", girumo_evento, girumo_etiqueta, girumo_codigo }`.
- **PR 9 (prévia):** a prévia não usa o carregador; se quiser o balão, manda o `ola` como o carregador manda (ver `receber` em `carregador.ts`).
- **PR 10 (prova):** a tabela "Para a prova do PR 10" da Task 6 do plano do PR 6.
- Site fora da lista: o iframe fica `0 × 0` invisível e sai em 15 s. Nada aparece e nada é gravado.
```

`git add apps/web/system/NEXT.md; git commit -m "docs(chat): loader handoff for the panel and the production proof"`

- [ ] **Step 2: Gate.** Na raiz do worktree, os comandos de "Verificação" do índice:

```powershell
npm --workspace apps/web test
npm --workspace apps/web exec tsc -- --noEmit --project tsconfig.json
npm --workspace apps/web exec tsc -- --noEmit --project tsconfig.e2e.json
npm --workspace apps/web run lint
npm --workspace apps/web run chat:check
powershell -ExecutionPolicy Bypass -File infra/scripts/verify-local.ps1
```

Expected: tudo verde. `npm test` com os 24 testes novos (9 + 9 + 6) e o `pacote.test.ts` passando.

- [ ] **Step 3: Defasagem e push.** `git fetch origin main; git log HEAD..origin/main --oneline | Measure-Object | % Count`. Mais de ~20 → `git rebase origin/main` e o gate de novo (se `c.js` mudou em `main`, `npm run chat:build` e commit do que mudar). Depois `git push -u origin feat/chat-pr6-carregador`.

- [ ] **Step 4: Abrir o PR.**

```powershell
gh pr create --base main --head feat/chat-pr6-carregador --title "feat(chat): site loader w.js (origin, frame sizes, buttons, pixel, WhatsApp)" --body-file pr6-corpo.md
```

`pr6-corpo.md` (fora do repo, apagar depois):

```markdown
## What
- `w.js`, the script the store pastes on its site, replaces the PR 4 skeleton: stores the ad origin for 90 days (`localStorage["girumo_chat_origem"]`, last ad wins), creates the conversation iframe hidden until `pronto`, applies the sizes the conversation asks for (bubble, panel, full screen on mobile with scroll lock and `visualViewport`, inline block), opens on `[data-girumo-chat-abrir]` clicks and `window.GirumoChat.abrir()`, fires Meta `Lead` with the server `event_id`, `girumo:lead` and `dataLayer`, and opens WhatsApp from the top page (deep link on mobile, new tab on desktop, same tab if the popup is blocked).
- Pure, tested modules: `origem.ts`, `quadro.ts`, `pixel.ts`. Generated `public/chat/w.js` (about 3.8 KB gzip, budget 6 KB).
- e2e with two fake sites served by Playwright: an allowed one (bubble shows, button opens with context, UTMs land in `chat_sessions`) and a blocked one (frame-ancestors blocks, nothing shows, iframe removed after 15 s).

## Why it is safe to review in isolation
Only `src/lib/chat/widget/` (three new modules, the loader), the generated `w.js`, one e2e spec and the handoff note. No route, no migration, no change to the conversation bundle (`c.js`, `c.css` and `VERSAO_DO_WIDGET` unchanged).

## Plan and spec
`docs/superpowers/plans/2026-12-06-chat-do-site-pr6-carregador.md` · index `…-00-indice.md` (Review Focus 1, 6, 7).

## Test plan
- [ ] `npm --workspace apps/web test` (24 new tests) · `tsc` (app and e2e) · lint · `chat:check`
- [ ] e2e job: `chat-carregador.spec.ts` 3 passed
- [ ] Browser check (Task 6, Steps 1 and 2): <what was seen>
- [ ] Real devices (Android, iOS, Instagram in-app, Safari desktop): in the PR 10 proof

## Review focus
- Messages: loader only acts on `event.source === iframe.contentWindow` and `event.origin === script origin`; every `postMessage` targets the script origin, never `"*"`.
- Blocked site: the iframe is 0×0 and `visibility:hidden` until `pronto`; never `display:none` after it.
- Host page safety: nothing throws out of the loader; only global is `GirumoChat`; `fbq` missing/queued/blocked never throws; `localStorage` denied still works.
- Pixel: `Lead` only when the conversation says `pixel: true`, once per `evento`, with the same `eventID` as CAPI.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
```

- [ ] **Step 5: Revisão de segurança** (índice, "Fechamento": PR 6 está na lista). Agente Security Engineer sobre `git diff origin/main...HEAD`, com o foco: filtro de mensagem (`source` e `origin`), destinos de `postMessage`, navegação da página de cima com `https`/`deep` vindos da conversa (esquema fechado em `lerDaConversa`, host livre de propósito: ver "Constantes"), nada que lance para o site, dados da visita que saem do site da loja (URL, referrer, UTMs, ids de clique, `_fbc`/`_fbp`; nada de formulário ou cookie além desses dois). Achado → corrigir no mesmo PR.

- [ ] **Step 6: CI verde, mergear, apagar a branch.** `gh pr checks --watch`; verde → `gh pr merge --squash --delete-branch`; `git worktree remove .claude/worktrees/chat-pr6-carregador`.

- [ ] **Step 7: Depois do deploy.** `curl.exe -s https://www.girumo.com.br/chat/w.js | Select-String "girumo_chat_origem"` → uma linha (o carregador novo está no ar; o `max-age=600` pode servir o esqueleto por até 10 min). `curl.exe -sI https://www.girumo.com.br/chat/w.js` → `cache-control: public, max-age=600, stale-while-revalidate=86400`.

- [ ] **Step 8: Card do quadro (prod).** Se o PR 9 já está em `main` (dá para instalar pelo painel):

```sql
select public.move_card('chat-do-site', 'no_ar_nao_verificado', 'PR 6 (carregador) e PR 9 (instalar) em main', 'PR #<n>');
update public.board_features set blocker = 'falta a prova em aparelho e a liberação na piloto (PR 10)' where key = 'chat-do-site';
```

Senão, só o `blocker`:

```sql
update public.board_features set blocker = 'PR 6 (carregador) em main; falta a tela Instalar (PR 9) para o lojista pegar a linha' where key = 'chat-do-site';
```

- [ ] **Step 9: Ao encerrar.** Reportar "PRs que deixei abertos: nenhum" (ou o número e o motivo).

---

## Interface com os outros PRs

**Consome do PR 2 (núcleo):** o tipo `OrigemDaVisita` (`lib/chat/tipos.ts`). Nada mais: o carregador não anda no roteiro.

**Consome do PR 3 (API):** nada direto. Depende de a rota `sessao` aceitar a origem que o `ola` leva (tetos de `LIMITES_DA_MENSAGEM`; `fbc`/`fbp` no formato do Meta ou `null`) e de `site` passar em `origemAutorizada`. O e2e prova as duas coisas.

**Consome do PR 4 (superfície):** `ID_DO_CHAT_RE`, `LIMITES_DA_MENSAGEM`, `origemLimpa`, `lerDaConversa`, `DoCarregador`, `DaConversa` (`widget/mensagens.ts`); o script de build, o orçamento e o `pacote.test.ts`, sem mudança; o `src` do iframe sem query.

**Consome do PR 5 (conversa):** `abrirWhatsapp`, `planoDeAbertura`, `ehCelular`, `Abertura` (`widget/abrir-whatsapp.ts`), sem reescrever; o handoff da Task 8 dele (borda dentro do tamanho, `0 × 0` em `tela`/`inline`/`oculto`, nunca `display:none` depois do `pronto`, `qualificado` uma vez e `pixel` de volta uma vez, `sozinho`). Não importa `conversa.ts` (rodaria a conversa no `w.js`); `PAINEL` e `ESPACO` chegam já aplicados no `tamanho`.

**Entrega:**

| Nome | Onde | Quem consome |
|---|---|---|
| `window.GirumoChat.abrir(contexto?)`, `.fechar()` | página da loja | PR 9 (texto da tela Instalar) |
| atributos `data-girumo-chat`, `data-girumo-chat-balao="nao"`, `data-girumo-chat-abrir`, `data-girumo-chat-contexto`, `data-girumo-chat-inline`, `data-altura` | página da loja | PR 9 |
| evento `girumo:lead` (`detail: { evento, etiqueta, codigo }`) e `dataLayer` `{ event: "girumo_lead", girumo_evento, girumo_etiqueta, girumo_codigo }` | página da loja | PR 9 (texto para quem usa GTM), PR 10 (prova) |
| `localStorage["girumo_chat_origem"]` | página da loja | ninguém de fora |
| `data-girumo-chat-quadro` no iframe | página da loja | e2e; PR 10 (achar o iframe no DevTools) |
| `CHAVE_DA_ORIGEM`, `VALIDADE_DA_ORIGEM_MS`, `COOKIE_DO_META_RE`, `OrigemGuardada`, `anuncioDaUrl`, `lerGuardada`, `proximaOrigem`, `lerCookie`, `origemDaVisita` | `widget/origem.ts` | só este pacote |
| `DESISTE_MS`, `ALTURA_DO_ENCAIXE`, `CAMADA`, `ATRIBUTO_DO_QUADRO`, `Tamanho`, `Vista`, `Estilo`, `baseDoScript`, `mensagemDoQuadro`, `alturaDoEncaixe`, `estiloDoQuadro`, `aberturaPedida`, `abrirEmAba` | `widget/quadro.ts` | só este pacote; o PR 9 pode ler `estiloDoQuadro` se a prévia quiser o balão |
| `avisarLead`, `avisarContato`, `JanelaDoPixel`, `Qualificado` | `widget/pixel.ts` | só este pacote |
| loja `e2e-chat-fixa` e chat `gw_e2ecarregador001` no banco de dev | `e2e/chat-carregador.spec.ts` | o PR 10 pode reusar no e2e dele |

### Desvios do índice

1. **Nenhum nome, arquivo, mensagem ou assinatura do índice mudou.**
2. **Computador: aba nova barrada vira a mesma aba.** O índice diz "o clique abre `https` em aba nova". `abrirEmAba` faz isso e, se o navegador barrar o pop-up (`open` devolve `null`; o risco é o Safari), navega a própria aba. Por isso o computador não chama `abrirWhatsapp` (que abre com `noopener`, e com ele não dá para saber se foi barrado); o celular chama.
3. **`fbc` montado com o carimbo do clique, não da hora do `ola`,** e só em formato do Meta (`COOKIE_DO_META`); `_fbc`/`_fbp` tortos saem `null`. O índice diz só `fb.1.<timestamp>.<fbclid>`.
4. **A mesma URL de anúncio não regrava a origem** (recarga não renova os 90 dias nem o carimbo). O índice diz "regrava quando a URL traz `utm_*`, `fbclid` ou `gclid`".
5. **`Contact` só com o pixel ligado e uma vez por página.** O índice diz "no clique também `fbq('track','Contact')`". O carregador só sabe se a loja ligou o pixel do navegador pelo `pixel` do `qualificado`; sem ele (visita que voltou e viu o botão direto) não há `Contact`.
6. **`sozinho: true` no computador é ignorado.** A conversa já não manda (a contagem é só no celular); o carregador garante.
7. **Desistência:** sem `pronto` em 15 s o iframe sai e `abrir()` não tenta de novo nesta página. O índice diz "desiste em silêncio depois de um tempo" sem número.
8. **Nomes a mais:** os da tabela acima (`origem.ts`, `quadro.ts`, `pixel.ts`, `data-girumo-chat-quadro`, os campos do `dataLayer`) e `data-altura` com limites 320 a 2000.
9. **Host do link do WhatsApp não é limitado** (o PR 4 deixou para cá): ver "Constantes".

### Conferido ao escrever este plano, e o que ficou por conferir

Rodou de verdade, num rascunho fora do git com `mensagens.ts` copiado do plano do PR 4, `abrir-whatsapp.ts` do plano do PR 5 e um dublê de `OrigemDaVisita`: os 24 testes de `origem`, `quadro` e `pixel` (uma rodada, todos verdes); `tsc --noEmit` com o `tsconfig` do app sobre os módulos, o `carregador.ts` e o spec do e2e; o ESLint do projeto sobre os mesmos (sem saída); o empacotamento do `carregador.ts` com esbuild 0.28.1 nas opções do script do PR 4: 9.546 bytes, 3.820 em gzip, só ASCII, sem `eval`, `new Function` ou `innerHTML`, e só os seis fontes de `widget/` no pacote.

Não foi conferido: o carregador num navegador (não havia navegador nem o app dos PRs 3 a 5 nesta máquina; Task 6); o e2e de verdade (precisa do banco de dev e dos PRs 1 a 5 em `main`; Task 5 no CI), inclusive a suposição de que o Chrome não barra `http://localhost` dentro da página `https` falsa e de que `chat_publicar` aceita `p_por = null`; o `pacote.test.ts` real; aparelho de verdade (PR 10).

### Dúvidas para o Igor

1. **Safari do computador barrando a aba:** o plano cai na mesma aba (a visita sai do site da loja, que fica no histórico). A alternativa é a do PR 5: no computador a conversa não cancela o clique e o link do iframe abre a aba sozinho. Decidir depois da prova do PR 10.
2. **`Contact` só para quem qualificou nesta página.** Quem volta e toca direto no botão (o "já passou" do PR 5) não gera `Contact`. Para gerar, a conversa teria de mandar o `pixel` também no `whatsapp` (campo novo opcional no contrato).
3. **O que sai do site da loja:** URL atual, página de entrada, referrer, UTMs, `fbclid`, `gclid` e os cookies `_fbc`/`_fbp`. URL de loja às vezes leva dado da pessoa na query (e-mail em link de campanha de e-mail). Hoje o cadastro do site já grava `page_url` inteira; o chat faz igual. Se preferir, cortar a query que não é `utm_*`/`fbclid`/`gclid` antes de mandar.
