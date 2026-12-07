# Chat do site — PR 5: A conversa (`c.js` e `c.css`) (plano de implementação)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O documento `https://www.girumo.com.br/chat/<id>` passa a ter a conversa de verdade: o balão, o painel no computador, a tela cheia no celular, o encaixado e a página inteira (aberto direto); as perguntas do roteiro com `andar()` no navegador; as três rotas do PR 3 chamadas na hora certa, sem valor de campo antes do `concluir`; o fim desqualificado com a saída e o "Começar de novo"; o fim qualificado com o resumo, o botão do WhatsApp, a contagem de 3 s e o deep link; e a conversa por `postMessage` com o carregador (PR 6).

**Architecture:** TypeScript sem framework e sem dependência em `apps/web/src/lib/chat/widget/`, empacotado pelo script do PR 4 em `public/chat/c.js` e `public/chat/c.css`. A lógica fica em módulos puros e testados: `estado.ts` (a máquina da conversa: respostas, fase, o que desenhar, progresso), `api.ts` (corpos e leitura das respostas das três rotas, mais um canal com fila e nova tentativa), `guardar.ts` (conversa em andamento no `sessionStorage`, "já passou" no `localStorage`, tudo em `try/catch`) e `abrir-whatsapp.ts` (`planoDeAbertura` puro e `abrirWhatsapp`, que o PR 6 também usa). `tela.ts` é só DOM (`textContent` sempre, nenhum `innerHTML`). `conversa.ts` é a entrada: lê `gw-dados`, aplica cor e letra por CSSOM, liga estado, canal, tela e mensagens.

**Tech Stack:** TypeScript (alvo ES2017), DOM sem biblioteca, `fetch` com `keepalive` e `navigator.sendBeacon`, `postMessage`, esbuild 0.28.1 (o script do PR 4), `node:test` via tsx.

**Spec:** `docs/superpowers/specs/2026-12-06-chat-do-site-e-modelos-design.md` (fase 1, "Como funciona" e riscos; o risco nº 1 é o teclado do celular dentro do iframe).
**Índice:** `docs/superpowers/plans/2026-12-06-chat-do-site-00-indice.md`. Contrato, Global Constraints e Review Focus do índice valem aqui. As seções "Mensagens entre carregador e conversa", "Deep link do WhatsApp" e "E-mail e segunda chave" de lá são a especificação; este plano não as repete.
**Mockup (aprovado em 06/12, privado):** quadros `Main` (pergunta), `Chat-parou` (desqualificado), `Chat-passou` (qualificado) e `Chat-desktop` (painel). O CSS deste plano é a tradução deles em classes; quem implementa não precisa abrir o mockup. O mockup tem o nome da loja-piloto e dados de exemplo: nada disso entra no código nem nos testes.

## Constantes deste PR (exatas)

- **Textos da conversa:** os do índice (Global Constraints, "Textos da conversa"), letra por letra. Ficam em `estado.ts` e `tela.ts` como constantes exportadas.
- **Textos que o índice não tinha e este PR fixa:** `Pular` também é o balão da visita quando ela pula; `Começar de novo` (fim desqualificado); `Entrar no grupo` (destino `grupo`); `Política de privacidade` (link do aviso do número, quando `privacidadeUrl` existe); `Escreva aqui` (placeholder do campo); `Não deu pra continuar agora. Tente de novo em instantes.` e o botão `Tentar de novo` (falha do `concluir` ou roteiro quebrado); rótulos de acessibilidade `Abrir o chat`, `Fechar o chat`, `Fechar a conversa`, `Enviar`, `Mensagem`, `digitando`.
- **Tempos:** "digitando…" de `DIGITANDO_MS = 650` ms antes de cada mensagem nova da loja (zero com `prefers-reduced-motion`); contagem do WhatsApp `CONTAGEM_MS = 3000`; depois do deep link, `ESPERA_DO_DEEP_MS = 1200` (índice); sem `ola` em `ESPERA_DO_OLA_MS = 2000` a conversa embutida age como encaixada; novas tentativas da fila em `ESPERAS_MS = [1000, 3000, 10000, 30000]`.
- **Guardado:** `sessionStorage["gw_conversa_<chat>"]` (`{ v: 1, versao, respostas, sessao, final, avisou, pixel, fechou, aberto }`); `localStorage["gw_passou_<chat>"]` (`{ v: 1, em, final }`, vale `PASSOU_MS = 30` dias); `sessionStorage["gw_recarga_<chat>"]` (a recarga por token vencido acontece uma vez). Conversa de teste não guarda nada.
- **Tamanhos que a conversa pede ao carregador** (`tamanho`): borda `ESPACO = 16` px em volta do que ela desenha (sombra); balão de `60` px; painel de `372 × 560` px acima do botão, com `12` px entre os dois. `balao` e `painel` levam largura e altura medidas; `tela`, `inline` e `oculto` levam `0 × 0` (quem decide o tamanho é o carregador: janela inteira, o bloco da página e nada).
- **Celular:** o `celular` do `ola` quando embutido; aberto direto, `CELULAR_RE = /Android|iPhone|iPad|iPod/i` no `navigator.userAgent` (a mesma regra de `isMobileUa`, `lib/links/deep-link.ts`, e o teste trava as duas iguais).
- **Cores:** `--gw-topo`, `--gw-botoes`, `--gw-respostas` (as de `aparencia.cores`) e o texto sobre cada uma (`--gw-topo-texto`, `--gw-botoes-texto`, `--gw-respostas-texto`) escolhido por contraste entre `#ffffff` e `#142a44`; `--gw-letra` com a pilha da letra. Tudo por `style.setProperty` no `<html>`.
- **Letras:** `@font-face` de `Lexend`, `Manrope` e `Jost` apontando para `/fonts/bio/<letra>/<letra>-latin.woff2` (os arquivos que a bio já serve; `font-src 'self'`).

## Review Focus deste PR

Itens 6 e 7 do índice, mais os do pacote.

1. **Mensagens entre janelas (Review Focus 6).** Só aceita mensagem com `event.source === window.parent`, validada por `lerDoCarregador`; o primeiro `ola` fixa `event.origin` (nunca `"null"`) e toda mensagem seguinte tem de vir dessa origem; `pronto` é a única enviada com `"*"`; sem `ola`, nada é enviado além do `pronto`. Task 6.
2. **WhatsApp que não abre (Review Focus 7).** `planoDeAbertura`: no celular com `deep`, deep e depois `https` em 1200 ms se a página continua visível; no computador, aba nova e nada sozinho; contagem só no celular e só com `abrirWhatsappSozinho`. O botão `<a href>` fica sempre na tela e funciona sozinho se o carregador não responder. Tasks 1 e 6.
3. **Nenhum valor de campo antes do `concluir`.** `sessao` e `passo` levam só ids (`campos` é a lista de chaves). Teste em `api.test.ts`. Task 3.
4. **Nenhum `innerHTML`.** Texto do roteiro, do servidor e da visita entra por `textContent`; atributos por `setAttribute`; cor e letra por `style.setProperty`. Nenhum `style=` no HTML e nenhum `<style>` criado por código (a CSP `style-src 'self'` barraria). Tasks 5 e 6.
5. **Teclado do celular dentro do iframe.** Campo com 16 px, tela que acompanha o `visualViewport` quando aberta direto, última mensagem rolada para a vista quando o campo ganha foco. A prova em aparelho é do PR 10; o que conferir está na Task 7.
6. **Pacote.** `c.js` dentro de 30 KB em gzip, só arquivos de `lib/chat` (o `pacote.test.ts` do PR 4 trava). Task 7.

**Antes de começar** (raiz do checkout principal, PowerShell):

```powershell
git fetch origin main
git ls-tree --name-only origin/main apps/web/src/lib/chat/tipos.ts apps/web/src/lib/chat/motor.ts apps/web/src/lib/chat/campos.ts apps/web/src/lib/chat/widget/mensagens.ts apps/web/src/lib/chat/widget/conversa.ts apps/web/scripts/build-chat-widget.mjs apps/web/src/app/api/chat/concluir/route.ts
git worktree add .claude/worktrees/chat-pr5-conversa -b feat/chat-pr5-conversa origin/main
```

Expected: o `ls-tree` lista os 7 caminhos (PRs 2, 3 e 4 em `main`); faltou um, parar. `node_modules` por junction (índice, "Ambiente do worktree"). Os comandos de teste abaixo rodam em `apps/web`.

Confira também, antes da Task 2, que o `andar` de `main` já trata `campos[id] === ""` como "pulou" em campo `opcional` (índice, "Núcleo puro"): `Select-String -Path apps/web/src/lib/chat/motor.ts -Pattern "opcional"`. Expected: uma linha. Sem ela, o teste "pular o e-mail segue a conversa" da Task 2 falha: parar e avisar, a regra é do PR 2.

| Arquivo | Responsabilidade |
|---|---|
| `apps/web/src/lib/chat/widget/abrir-whatsapp.ts` (+ `.test.ts`) | `planoDeAbertura`, `abrirWhatsapp`, `CELULAR_RE`, `ehCelular` (Task 1) |
| `apps/web/src/lib/chat/widget/estado.ts` (+ `.test.ts`) | a máquina da conversa, os itens a desenhar, progresso, textos, cor do texto (Task 2) |
| `apps/web/src/lib/chat/widget/api.ts` (+ `.test.ts`) | corpos das três rotas, leitura das respostas, canal com fila e nova tentativa, `enviarPorFetch` (Task 3) |
| `apps/web/src/lib/chat/widget/guardar.ts` (+ `.test.ts`) | conversa em andamento, "já passou", recarga única (Task 4) |
| `apps/web/src/lib/chat/widget/tela.ts` | o DOM: balão, topo, mensagens, opções, campo, fins (Task 5) |
| `apps/web/src/lib/chat/widget/conversa.css` | substitui o esqueleto do PR 4 (Task 5) |
| `apps/web/src/lib/chat/widget/conversa.ts` | substitui o esqueleto do PR 4: a entrada que liga tudo (Task 6) |
| `apps/web/public/chat/c.js`, `apps/web/public/chat/c.css`, `apps/web/src/lib/chat/widget/versao.gerada.ts` | gerados por `npm run chat:build` e commitados (Task 7) |
| `apps/web/system/NEXT.md` | handoff para o PR 6 (Task 8) |

`lib/chat/navegador.test.ts` (PR 2) não muda: o `c.js` usa `tipos.ts`, `motor.ts` e `campos.ts`, que já estão na `DO_NAVEGADOR`, e os arquivos de `widget/` são travados pelo `pacote.test.ts` do PR 4.

---

### Task 1: `abrir-whatsapp.ts` (deep link, usado pelos dois pacotes)

**Files:**
- Create: `apps/web/src/lib/chat/widget/abrir-whatsapp.ts`
- Test: `apps/web/src/lib/chat/widget/abrir-whatsapp.test.ts`

**Interfaces:**
- Consumes: nada no pacote. O teste importa `isMobileUa` de `@/lib/links/deep-link` só para travar a regra igual (o teste não entra no pacote).
- Produces (índice, "Deep link do WhatsApp", mais três nomes): `type Abertura`, `planoDeAbertura(a: { ua: string; https: string; deep: string | null }): Abertura`, `abrirWhatsapp(a: { https: string; deep: string | null }, w?: Window): void`, `CELULAR_RE`, `ehCelular(ua: string): boolean`, `ESPERA_DO_DEEP_MS = 1200`. O PR 6 importa `abrirWhatsapp` e `ehCelular` no carregador.

`isMobileUa` mora em `lib/links/`, fora do que o `pacote.test.ts` do PR 4 deixa entrar no pacote. Por isso a regra é repetida aqui (`CELULAR_RE`) e o teste compara as duas.

- [ ] **Step 1: Teste que falha.** Criar `apps/web/src/lib/chat/widget/abrir-whatsapp.test.ts`:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";

import { isMobileUa } from "@/lib/links/deep-link";

import { CELULAR_RE, ESPERA_DO_DEEP_MS, abrirWhatsapp, ehCelular, planoDeAbertura } from "./abrir-whatsapp";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 330.0";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36";
const PC = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
const HTTPS = "https://wa.me/5511900000000?text=Oi";
const DEEP = "whatsapp://send?phone=5511900000000&text=Oi";

test("a regra de celular é a mesma de isMobileUa (lib/links/deep-link.ts)", () => {
  assert.equal(String(CELULAR_RE), "/Android|iPhone|iPad|iPod/i");
  for (const ua of [IPHONE, ANDROID, PC, "", "Mozilla/5.0 (iPad; CPU OS 17_5)", "Mozilla/5.0 (Macintosh)"]) {
    assert.equal(ehCelular(ua), isMobileUa(ua), ua);
  }
});

test("celular com deep: tenta o esquema e cai no https em 1200 ms", () => {
  assert.deepEqual(planoDeAbertura({ ua: IPHONE, https: HTTPS, deep: DEEP }), {
    primeiro: DEEP,
    depois: HTTPS,
    esperaMs: 1200,
    novaAba: false,
  });
  assert.equal(ESPERA_DO_DEEP_MS, 1200);
});

test("celular sem deep (deep link desligado, ou grupo): vai direto o https, na mesma aba", () => {
  assert.deepEqual(planoDeAbertura({ ua: ANDROID, https: HTTPS, deep: null }), {
    primeiro: HTTPS,
    depois: null,
    esperaMs: 0,
    novaAba: false,
  });
});

test("computador: nunca o esquema, sempre o https em aba nova", () => {
  assert.deepEqual(planoDeAbertura({ ua: PC, https: HTTPS, deep: DEEP }), {
    primeiro: HTTPS,
    depois: null,
    esperaMs: 0,
    novaAba: true,
  });
});

type Janela = {
  navigator: { userAgent: string };
  location: { href: string };
  document: { visibilityState: string };
  abertas: string[];
  timers: Array<{ ms: number; f: () => void }>;
  open(url: string, alvo: string, recursos: string): null;
  setTimeout(f: () => void, ms: number): number;
};

function janela(ua: string): Janela {
  const j: Janela = {
    navigator: { userAgent: ua },
    location: { href: "https://www.girumo.com.br/chat/gw_0000000000000000" },
    document: { visibilityState: "visible" },
    abertas: [],
    timers: [],
    open(url, alvo, recursos) {
      j.abertas.push(`${url} ${alvo} ${recursos}`);
      return null;
    },
    setTimeout(f, ms) {
      j.timers.push({ ms, f });
      return j.timers.length;
    },
  };
  return j;
}

test("abrirWhatsapp no celular: esquema agora; https depois só se a página continua visível", () => {
  const ficou = janela(IPHONE);
  abrirWhatsapp({ https: HTTPS, deep: DEEP }, ficou as unknown as Window);
  assert.equal(ficou.location.href, DEEP);
  assert.equal(ficou.timers.length, 1);
  assert.equal(ficou.timers[0].ms, 1200);
  ficou.timers[0].f();
  assert.equal(ficou.location.href, HTTPS);

  const abriu = janela(IPHONE);
  abrirWhatsapp({ https: HTTPS, deep: DEEP }, abriu as unknown as Window);
  abriu.document.visibilityState = "hidden";
  abriu.timers[0].f();
  assert.equal(abriu.location.href, DEEP);
});

test("abrirWhatsapp no computador: aba nova com noopener, a página fica onde está", () => {
  const j = janela(PC);
  const antes = j.location.href;
  abrirWhatsapp({ https: HTTPS, deep: DEEP }, j as unknown as Window);
  assert.deepEqual(j.abertas, [`${HTTPS} _blank noopener`]);
  assert.equal(j.location.href, antes);
  assert.equal(j.timers.length, 0);
});
```

- [ ] **Step 2: Rodar e ver falhar.** Em `apps/web`: `npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/chat/widget/abrir-whatsapp.test.ts"`. Expected: FAIL, `Cannot find module './abrir-whatsapp'`.

- [ ] **Step 3: Implementar.** Criar `apps/web/src/lib/chat/widget/abrir-whatsapp.ts`:

```ts
/**
 * Abrir o WhatsApp (ou o link do grupo) a partir do fim qualificado. Usado pelos DOIS pacotes: pela
 * conversa quando aberta direto (`/chat/<id>` fora de iframe) e pelo carregador (PR 6), que navega a
 * página do cliente quando a conversa embutida pede (`whatsapp`).
 *
 * Mesma receita da tela de entrada dos grupos (`lib/campaigns/entry-page.ts`): no celular tenta o
 * esquema `whatsapp://` e, se a página continua visível depois de 1200 ms (o app não abriu), cai no
 * `https`. No computador o esquema abre nada ou pede confirmação: vai direto o `https`, em aba nova.
 * Iframe de outra origem não abre esquema externo com segurança: por isso, embutido, quem chama isto é
 * a página de cima.
 */

/** A regra de `isMobileUa` (`lib/links/deep-link.ts`), repetida para o pacote não sair de `lib/chat` (o teste trava as duas iguais). */
export const CELULAR_RE = /Android|iPhone|iPad|iPod/i;

/** Depois do esquema, quanto esperar antes de cair no `https`. */
export const ESPERA_DO_DEEP_MS = 1200;

export type Abertura = { primeiro: string; depois: string | null; esperaMs: number; novaAba: boolean };

export function ehCelular(ua: string): boolean {
  return CELULAR_RE.test(ua);
}

/** Decide sem tocar no navegador (testável). */
export function planoDeAbertura(a: { ua: string; https: string; deep: string | null }): Abertura {
  if (!ehCelular(a.ua)) return { primeiro: a.https, depois: null, esperaMs: 0, novaAba: true };
  if (a.deep) return { primeiro: a.deep, depois: a.https, esperaMs: ESPERA_DO_DEEP_MS, novaAba: false };
  return { primeiro: a.https, depois: null, esperaMs: 0, novaAba: false };
}

export function abrirWhatsapp(a: { https: string; deep: string | null }, w: Window = window): void {
  const p = planoDeAbertura({ ua: w.navigator.userAgent, https: a.https, deep: a.deep });
  if (p.novaAba) {
    w.open(p.primeiro, "_blank", "noopener");
    return;
  }
  w.location.href = p.primeiro;
  const depois = p.depois;
  if (depois) {
    w.setTimeout(() => {
      // Página ainda na frente: o app não abriu (não instalado, ou o navegador do Instagram segurou).
      if (w.document.visibilityState === "visible") w.location.href = depois;
    }, p.esperaMs);
  }
}
```

- [ ] **Step 4: Rodar e ver passar.** O comando do Step 2. Expected: PASS, 6 testes.

- [ ] **Step 5: Commit.** `git add apps/web/src/lib/chat/widget/abrir-whatsapp.ts apps/web/src/lib/chat/widget/abrir-whatsapp.test.ts; git commit -m "feat(chat): WhatsApp opening plan shared by the conversation and the loader"`

---

### Task 2: `estado.ts` (a máquina da conversa)

**Files:**
- Create: `apps/web/src/lib/chat/widget/estado.ts`
- Test: `apps/web/src/lib/chat/widget/estado.test.ts`

**Interfaces:**
- Consumes: `andar`, `comNome` (`lib/chat/motor.ts`, PR 2); `validarCampo`, `TEXTO_DO_ERRO` (`lib/chat/campos.ts`, PR 2); os tipos de `lib/chat/tipos.ts`. Regra do índice que o teste exige do `andar`: `campos[id] === ""` passa em campo `opcional` e só nele.
- Produces: tipos `Fase`, `DestinoFinal`, `Final`, `Conclusao`, `Estado`, `Item`, `Esperando`; ações `comecar`, `lembrado`, `escolher`, `preencher`, `pular`, `concluido`, `tentarDeNovo`; leituras `itensDaConversa`, `esperando`, `progresso`, `textoDoTopo`, `nomeDaVisita`, `textoSobre`; textos `AVISO_DO_NUMERO`, `AVISO_DO_EMAIL`, `PULAR`; cores `TEXTO_CLARO`, `TEXTO_ESCURO`. Tudo puro (sem DOM): o PR 8 pode reusar na conversa de teste ao lado do editor se quiser.

Decisões que o código fixa (o índice não descia a este nível):
- A fase de abrir e fechar o painel não mora aqui: fechar o chat não muda a conversa. `aberto` fica em `conversa.ts`.
- As respostas guardam o que a visita digitou, com `trim` (é o que aparece no balão dela e o que vai no `concluir`). O campo só entra depois de passar por `validarCampo`: o teto do `concluir` conta tentativa recusada (PR 3).
- O fim qualificado só aparece depois do `concluir` (fase `enviando` mostra o "digitando…"). `desqualificado` vindo do `concluir` só acontece com resposta forjada e vira `erro`.
- `progresso`: `total` = respondidas + o caminho mais longo que falta (pergunta e campo contam; mensagem e `se` não). Pode diminuir quando a visita entra num ramo mais curto.

- [ ] **Step 1: Teste que falha.** Criar `apps/web/src/lib/chat/widget/estado.test.ts`:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";

import type { ChatFlow } from "../tipos";
import {
  AVISO_DO_EMAIL,
  AVISO_DO_NUMERO,
  PULAR,
  TEXTO_CLARO,
  TEXTO_ESCURO,
  comecar,
  concluido,
  escolher,
  esperando,
  itensDaConversa,
  lembrado,
  preencher,
  progresso,
  pular,
  tentarDeNovo,
  textoDoTopo,
  textoSobre,
  type Conclusao,
  type Estado,
} from "./estado";

/** Roteiro de teste: nome, "pra quê" (família para), idade, WhatsApp, e-mail que dá para pular. */
const ROTEIRO: ChatFlow = {
  v: 1,
  start: "m1",
  nodes: [
    { id: "m1", type: "mensagem", text: "Oi! Que bom que você veio." },
    { id: "n1", type: "campo", field: "nome", text: "Como posso te chamar?", label: "Nome" },
    {
      id: "p1",
      type: "pergunta",
      text: "Você compra pra quê, {nome}?",
      label: "Pra quê",
      options: [
        { id: "loja", text: "Tenho loja" },
        { id: "familia", text: "Pra família" },
      ],
    },
    {
      id: "p2",
      type: "pergunta",
      text: "Que idade sai mais?",
      label: "Idade",
      options: [
        { id: "a1", text: "1 a 8 anos" },
        { id: "a2", text: "10 a 16 anos" },
      ],
    },
    { id: "w1", type: "campo", field: "whatsapp", text: "Qual o seu WhatsApp?", label: "WhatsApp" },
    { id: "e1", type: "campo", field: "email", text: "E o seu e-mail?", label: "E-mail", opcional: true },
    { id: "f1", type: "fim", result: "qualificado", name: "Quente", text: "Pronto, {nome}! Tudo certo.", tag: "quente", code: "AT-Q" },
    { id: "f2", type: "fim", result: "desqualificado", name: "Só pra família", text: "No varejo a loja atende pelo site." },
  ],
  edges: [
    { from: "m1", out: "next", to: "n1" },
    { from: "n1", out: "next", to: "p1" },
    { from: "p1", out: "loja", to: "p2" },
    { from: "p1", out: "familia", to: "f2" },
    { from: "p2", out: "a1", to: "w1" },
    { from: "p2", out: "a2", to: "w1" },
    { from: "w1", out: "next", to: "e1" },
    { from: "e1", out: "next", to: "f1" },
  ],
};

const QUALIFICADO: Conclusao = {
  tipo: "qualificado",
  evento: "11111111-1111-4111-8111-111111111111",
  etiqueta: "quente",
  codigo: "AT-Q",
  resumo: [{ rotulo: "Pra quê", valor: "Tenho loja" }],
  destino: { tipo: "whatsapp", https: "https://wa.me/5511900000000?text=Oi", deep: "whatsapp://send?phone=5511900000000&text=Oi" },
};

function ateOWhatsapp(): Estado {
  let e = comecar(ROTEIRO);
  e = preencher(ROTEIRO, e, "  ana souza ");
  e = escolher(ROTEIRO, e, "loja");
  return escolher(ROTEIRO, e, "a1");
}

test("começo: a mensagem e a primeira pergunta; espera o campo nome", () => {
  const e = comecar(ROTEIRO);
  assert.equal(e.fase, "conversando");
  assert.deepEqual(itensDaConversa(ROTEIRO, e), [
    { tipo: "loja", texto: "Oi! Que bom que você veio." },
    { tipo: "loja", texto: "Como posso te chamar?" },
  ]);
  assert.deepEqual(esperando(e), { tipo: "campo", no: "n1", field: "nome", label: "Nome", opcional: false });
  assert.deepEqual(progresso(ROTEIRO, e), { n: 1, total: 5, cheios: 0 });
  assert.equal(textoDoTopo("Atendimento", ROTEIRO, e), "Atendimento · pergunta 1 de 5");
});

test("campo inválido não entra nas respostas e mostra o TEXTO_DO_ERRO do campo", () => {
  const e = preencher(ROTEIRO, comecar(ROTEIRO), " a ");
  assert.equal(e.erro, "Não peguei o seu nome. Escreve de novo?");
  assert.deepEqual(e.respostas.campos, {});
  const depois = preencher(ROTEIRO, e, "Ana");
  assert.equal(depois.erro, null);
});

test("o nome entra com trim, vira {nome} nos textos, e a opção escolhida vira balão da visita", () => {
  let e = preencher(ROTEIRO, comecar(ROTEIRO), "  ana souza ");
  assert.equal(e.respostas.campos.n1, "ana souza");
  assert.deepEqual(esperando(e), { tipo: "opcoes", no: "p1", opcoes: [{ id: "loja", text: "Tenho loja" }, { id: "familia", text: "Pra família" }] });
  e = escolher(ROTEIRO, e, "loja");
  const itens = itensDaConversa(ROTEIRO, e);
  assert.deepEqual(itens.slice(2), [
    { tipo: "visita", texto: "ana souza" },
    { tipo: "loja", texto: "Você compra pra quê, Ana?" },
    { tipo: "visita", texto: "Tenho loja" },
    { tipo: "loja", texto: "Que idade sai mais?" },
  ]);
  assert.equal(textoDoTopo("Atendimento", ROTEIRO, e), "Atendimento · pergunta 3 de 5");
});

test("opção que não existe e ação fora de hora não mudam nada", () => {
  const e = comecar(ROTEIRO);
  assert.equal(escolher(ROTEIRO, e, "loja"), e);
  const naPergunta = preencher(ROTEIRO, e, "Ana");
  assert.equal(escolher(ROTEIRO, naPergunta, "nao_existe"), naPergunta);
  assert.equal(preencher(ROTEIRO, naPergunta, "Ana"), naPergunta);
  assert.equal(pular(ROTEIRO, naPergunta), naPergunta);
});

test("fim desqualificado: aparece na hora, topo 'conversa encerrada', nada esperando", () => {
  let e = preencher(ROTEIRO, comecar(ROTEIRO), "Ana");
  e = escolher(ROTEIRO, e, "familia");
  assert.equal(e.fase, "desqualificado");
  assert.deepEqual(itensDaConversa(ROTEIRO, e).pop(), { tipo: "loja", texto: "No varejo a loja atende pelo site." });
  assert.deepEqual(esperando(e), { tipo: "nada" });
  assert.equal(textoDoTopo("Atendimento", ROTEIRO, e), "Atendimento · conversa encerrada");
  assert.deepEqual(progresso(ROTEIRO, e), { n: 2, total: 2, cheios: 2 });
});

test("aviso antes do número e antes do e-mail; o WhatsApp não dá para pular", () => {
  const e = ateOWhatsapp();
  assert.deepEqual(itensDaConversa(ROTEIRO, e).slice(-2), [
    { tipo: "loja", texto: "Qual o seu WhatsApp?" },
    { tipo: "aviso", texto: AVISO_DO_NUMERO, campo: "whatsapp" },
  ]);
  assert.equal(AVISO_DO_NUMERO, "Seu número vai só pra vendedora te chamar.");
  assert.deepEqual(esperando(e), { tipo: "campo", no: "w1", field: "whatsapp", label: "WhatsApp", opcional: false });
  assert.equal(pular(ROTEIRO, e), e);
  const noEmail = preencher(ROTEIRO, e, "(11) 90000-0000");
  assert.deepEqual(itensDaConversa(ROTEIRO, noEmail).slice(-3), [
    { tipo: "visita", texto: "(11) 90000-0000" },
    { tipo: "loja", texto: "E o seu e-mail?" },
    { tipo: "aviso", texto: AVISO_DO_EMAIL, campo: "email" },
  ]);
  assert.equal(AVISO_DO_EMAIL, "Seu e-mail é só pra achar o seu cadastro na hora do pedido.");
  assert.deepEqual(esperando(noEmail), { tipo: "campo", no: "e1", field: "email", label: "E-mail", opcional: true });
});

test("pular o e-mail grava \"\" e a conversa segue até o fim qualificado (enviando)", () => {
  const noEmail = preencher(ROTEIRO, ateOWhatsapp(), "(11) 90000-0000");
  const e = pular(ROTEIRO, noEmail);
  assert.equal(e.respostas.campos.e1, "");
  assert.equal(e.fase, "enviando");
  assert.equal(PULAR, "Pular");
  const itens = itensDaConversa(ROTEIRO, e);
  assert.deepEqual(itens[itens.length - 1], { tipo: "visita", texto: "Pular" });
  // O texto do fim qualificado espera o servidor.
  assert.equal(itens.some((i) => i.texto.indexOf("Pronto") === 0), false);
  assert.equal(textoDoTopo("Atendimento", ROTEIRO, e), "Atendimento");
});

test("concluir qualificado: o fim com o primeiro nome, o final guardado, topo 'tudo certo'", () => {
  const enviando = pular(ROTEIRO, preencher(ROTEIRO, ateOWhatsapp(), "(11) 90000-0000"));
  const e = concluido(ROTEIRO, enviando, QUALIFICADO);
  assert.equal(e.fase, "qualificado");
  assert.ok(e.final);
  assert.equal(e.final.texto, "Pronto, Ana! Tudo certo.");
  assert.equal(e.final.evento, "11111111-1111-4111-8111-111111111111");
  assert.deepEqual(itensDaConversa(ROTEIRO, e).pop(), { tipo: "loja", texto: "Pronto, Ana! Tudo certo." });
  assert.equal(textoDoTopo("Atendimento", ROTEIRO, e), "Atendimento · tudo certo");
  assert.deepEqual(progresso(ROTEIRO, e), { n: 5, total: 5, cheios: 5 });
});

test("concluir recusa um campo (422): volta a pedir só aquele, com o erro", () => {
  const enviando = pular(ROTEIRO, preencher(ROTEIRO, ateOWhatsapp(), "(11) 90000-0000"));
  const e = concluido(ROTEIRO, enviando, { tipo: "campo", no: "w1", motivo: "formato" });
  assert.equal(e.fase, "conversando");
  assert.equal(e.erro, "Confere o número e manda com o DDD, assim: (11) 90000-0000.");
  assert.deepEqual(esperando(e), { tipo: "campo", no: "w1", field: "whatsapp", label: "WhatsApp", opcional: false });
  assert.equal(e.respostas.campos.w1, undefined);
  assert.equal(e.respostas.campos.e1, "");
});

test("concluir sem rede vira erro; 'Tentar de novo' volta a enviar; desqualificado forjado também para", () => {
  const enviando = pular(ROTEIRO, preencher(ROTEIRO, ateOWhatsapp(), "(11) 90000-0000"));
  const falhou = concluido(ROTEIRO, enviando, { tipo: "tentar" });
  assert.equal(falhou.fase, "erro");
  assert.equal(tentarDeNovo(falhou).fase, "enviando");
  assert.equal(concluido(ROTEIRO, enviando, { tipo: "desqualificado" }).fase, "erro");
  // Fora de `enviando`, a resposta é ignorada.
  const conversando = comecar(ROTEIRO);
  assert.equal(concluido(ROTEIRO, conversando, QUALIFICADO), conversando);
  assert.equal(tentarDeNovo(conversando), conversando);
});

test("volta de outra página: as respostas guardadas refazem a conversa no mesmo ponto", () => {
  const antes = ateOWhatsapp();
  const depois = comecar(ROTEIRO, JSON.parse(JSON.stringify(antes.respostas)));
  assert.deepEqual(itensDaConversa(ROTEIRO, depois), itensDaConversa(ROTEIRO, antes));
  assert.deepEqual(esperando(depois), esperando(antes));
});

test("quem já passou: só o texto do fim, fase qualificado, sem barra", () => {
  const final = concluido(ROTEIRO, pular(ROTEIRO, preencher(ROTEIRO, ateOWhatsapp(), "(11) 90000-0000")), QUALIFICADO).final;
  assert.ok(final);
  const e = lembrado(ROTEIRO, final);
  assert.equal(e.fase, "qualificado");
  assert.deepEqual(itensDaConversa(ROTEIRO, e), [{ tipo: "loja", texto: "Pronto, Ana! Tudo certo." }]);
  assert.equal(progresso(ROTEIRO, e), null);
  assert.deepEqual(esperando(e), { tipo: "nada" });
});

test("roteiro quebrado (aresta que falta) vira erro", () => {
  const quebrado: ChatFlow = { ...ROTEIRO, edges: ROTEIRO.edges.filter((a) => a.from !== "m1") };
  assert.equal(comecar(quebrado).fase, "erro");
});

test("linha vazia: o topo fica só com o andamento", () => {
  assert.equal(textoDoTopo("  ", ROTEIRO, comecar(ROTEIRO)), "pergunta 1 de 5");
});

test("textoSobre: o texto de mais contraste sobre cada cor", () => {
  assert.equal(textoSobre("#173F68"), TEXTO_CLARO);
  assert.equal(textoSobre("#E98B2B"), TEXTO_ESCURO);
  assert.equal(textoSobre("#D6E6F6"), TEXTO_ESCURO);
  assert.equal(textoSobre("#000000"), TEXTO_CLARO);
  assert.equal(textoSobre("#ffffff"), TEXTO_ESCURO);
  assert.equal(textoSobre("azul"), TEXTO_CLARO);
});
```

- [ ] **Step 2: Rodar e ver falhar.** Em `apps/web`: `npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/chat/widget/estado.test.ts"`. Expected: FAIL, `Cannot find module './estado'`.

- [ ] **Step 3: Implementar.** Criar `apps/web/src/lib/chat/widget/estado.ts`:

```ts
/**
 * Estado da conversa (`/chat/c.js`). PURO: nada de DOM, rede, relógio ou armazenamento.
 *
 * As respostas guardam o que a visita digitou (com `trim`), não o valor normalizado: é o que aparece
 * no balão dela e o que vai no `concluir`, onde o servidor passa de novo por `validarCampo`. O campo
 * só entra nas respostas depois de passar por `validarCampo` aqui, para o `concluir` não gastar o teto
 * de tentativas com número torto (PR 3).
 *
 * Quem decide o resultado é o servidor: chegar num `fim` qualificado põe a conversa em `enviando`, e só
 * a resposta do `concluir` leva a `qualificado`.
 */
import { TEXTO_DO_ERRO, validarCampo } from "../campos";
import { andar, comNome } from "../motor";
import type { Andamento, ChatFlow, ChatNode, LinhaDoResumo, Opcao, Respostas, TipoDeCampo } from "../tipos";

export type Fase = "conversando" | "enviando" | "qualificado" | "desqualificado" | "erro";

export type DestinoFinal = { tipo: "whatsapp" | "grupo"; https: string; deep: string | null } | { tipo: "mensagem" };

/** O fim qualificado confirmado pelo servidor. É também o que fica lembrado neste aparelho. */
export type Final = {
  evento: string;
  etiqueta: string | null;
  codigo: string | null;
  resumo: LinhaDoResumo[];
  destino: DestinoFinal;
  /** Texto do fim, já com o primeiro nome. */
  texto: string;
};

/** O que o `concluir` respondeu, já lido (`lerConclusao`, em `api.ts`). */
export type Conclusao =
  | { tipo: "qualificado"; evento: string; etiqueta: string | null; codigo: string | null; resumo: LinhaDoResumo[]; destino: DestinoFinal }
  | { tipo: "desqualificado" }
  | { tipo: "campo"; no: string; motivo: string }
  /** Rede, 429 ou 5xx: vale tentar de novo. */
  | { tipo: "tentar" }
  /** O resto (404, 409, token): não adianta repetir agora. */
  | { tipo: "falhou" };

export type Estado = {
  respostas: Respostas;
  andamento: Andamento;
  fase: Fase;
  /** Frase do erro de validação do campo que está esperando. */
  erro: string | null;
  final: Final | null;
  /** Quem já passou neste aparelho: a conversa mostra só o fim e o botão. */
  retorno: boolean;
};

export type Item =
  | { tipo: "loja"; texto: string }
  | { tipo: "visita"; texto: string }
  | { tipo: "aviso"; texto: string; campo: "whatsapp" | "email" };

export type Esperando =
  | { tipo: "opcoes"; no: string; opcoes: Opcao[] }
  | { tipo: "campo"; no: string; field: TipoDeCampo; label: string; opcional: boolean }
  | { tipo: "nada" };

export const AVISO_DO_NUMERO = "Seu número vai só pra vendedora te chamar.";
export const AVISO_DO_EMAIL = "Seu e-mail é só pra achar o seu cadastro na hora do pedido.";
export const PULAR = "Pular";

function vazio(): Respostas {
  return { escolhas: {}, campos: {} };
}

function faseDe(a: Andamento): Fase {
  if (a.tipo === "aguardando") return "conversando";
  if (a.tipo === "quebrado") return "erro";
  return a.no.result === "qualificado" ? "enviando" : "desqualificado";
}

function porId(flow: ChatFlow): Map<string, ChatNode> {
  const nos = new Map<string, ChatNode>();
  for (const no of flow.nodes) if (!nos.has(no.id)) nos.set(no.id, no);
  return nos;
}

/** Começo, ou volta de outra página com as respostas guardadas. */
export function comecar(flow: ChatFlow, respostas: Respostas = vazio()): Estado {
  const andamento = andar(flow, respostas);
  return { respostas, andamento, fase: faseDe(andamento), erro: null, final: null, retorno: false };
}

/** Quem já passou neste aparelho (`reconhecerRetorno`): direto no fim, com o botão. */
export function lembrado(flow: ChatFlow, final: Final): Estado {
  return { ...comecar(flow), fase: "qualificado", final, retorno: true };
}

export function escolher(flow: ChatFlow, e: Estado, opcao: string): Estado {
  const a = e.andamento;
  if (e.fase !== "conversando" || a.tipo !== "aguardando" || a.no.type !== "pergunta") return e;
  if (!a.no.options.some((o) => o.id === opcao)) return e;
  return comecar(flow, { escolhas: { ...e.respostas.escolhas, [a.no.id]: opcao }, campos: e.respostas.campos });
}

export function preencher(flow: ChatFlow, e: Estado, bruto: string): Estado {
  const a = e.andamento;
  if (e.fase !== "conversando" || a.tipo !== "aguardando" || a.no.type !== "campo") return e;
  if (!validarCampo(a.no.field, bruto).ok) return { ...e, erro: TEXTO_DO_ERRO[a.no.field] };
  return comecar(flow, { escolhas: e.respostas.escolhas, campos: { ...e.respostas.campos, [a.no.id]: bruto.trim() } });
}

/** Só em campo `opcional` (nunca no WhatsApp): grava `""`, que o motor e o `concluir` leem como "pulou". */
export function pular(flow: ChatFlow, e: Estado): Estado {
  const a = e.andamento;
  if (e.fase !== "conversando" || a.tipo !== "aguardando" || a.no.type !== "campo") return e;
  if (a.no.opcional !== true || a.no.field === "whatsapp") return e;
  return comecar(flow, { escolhas: e.respostas.escolhas, campos: { ...e.respostas.campos, [a.no.id]: "" } });
}

/** O primeiro campo `nome` preenchido, para o `{nome}` dos textos. */
export function nomeDaVisita(flow: ChatFlow, r: Respostas): string | null {
  for (const no of flow.nodes) {
    const v = r.campos[no.id];
    if (no.type === "campo" && no.field === "nome" && typeof v === "string" && v !== "") return v;
  }
  return null;
}

export function concluido(flow: ChatFlow, e: Estado, c: Conclusao): Estado {
  if (e.fase !== "enviando" || e.andamento.tipo !== "fim") return e;
  if (c.tipo === "qualificado") {
    const final: Final = {
      evento: c.evento,
      etiqueta: c.etiqueta,
      codigo: c.codigo,
      resumo: c.resumo,
      destino: c.destino,
      texto: comNome(e.andamento.no.text, nomeDaVisita(flow, e.respostas)),
    };
    return { ...e, fase: "qualificado", final };
  }
  if (c.tipo === "campo") {
    const no = porId(flow).get(c.no);
    if (no && no.type === "campo" && typeof e.respostas.campos[c.no] === "string") {
      // O servidor recusou um campo que o navegador aceitou: volta a pedir só esse.
      const campos: Record<string, string | true> = {};
      for (const id of Object.keys(e.respostas.campos)) if (id !== c.no) campos[id] = e.respostas.campos[id];
      return { ...comecar(flow, { escolhas: e.respostas.escolhas, campos }), erro: TEXTO_DO_ERRO[no.field] };
    }
  }
  // `desqualificado` aqui só acontece com resposta forjada: nada de cadastro, e a conversa para.
  return { ...e, fase: "erro" };
}

/** "Tentar de novo" depois de um `concluir` que falhou. */
export function tentarDeNovo(e: Estado): Estado {
  const a = e.andamento;
  if (e.fase !== "erro" || a.tipo !== "fim" || a.no.result !== "qualificado") return e;
  return { ...e, fase: "enviando" };
}

/** O que desenhar, na ordem da conversa. O fim qualificado só aparece depois do `concluir`. */
export function itensDaConversa(flow: ChatFlow, e: Estado): Item[] {
  if (e.retorno) return e.final ? [{ tipo: "loja", texto: e.final.texto }] : [];
  const nos = porId(flow);
  const nome = nomeDaVisita(flow, e.respostas);
  const itens: Item[] = [];
  const loja = (texto: string): void => void itens.push({ tipo: "loja", texto: comNome(texto, nome) });
  for (const id of e.andamento.trilha) {
    const no = nos.get(id);
    if (!no) continue;
    if (no.type === "mensagem") loja(no.text);
    else if (no.type === "pergunta") {
      loja(no.text);
      const escolha = e.respostas.escolhas[no.id];
      const opcao = no.options.find((o) => o.id === escolha);
      if (opcao) itens.push({ tipo: "visita", texto: opcao.text });
    } else if (no.type === "campo") {
      loja(no.text);
      if (no.field === "whatsapp") itens.push({ tipo: "aviso", texto: AVISO_DO_NUMERO, campo: "whatsapp" });
      if (no.field === "email") itens.push({ tipo: "aviso", texto: AVISO_DO_EMAIL, campo: "email" });
      const v = e.respostas.campos[no.id];
      if (typeof v === "string" && v !== "") itens.push({ tipo: "visita", texto: v });
      else if (v === "" && no.opcional === true && no.field !== "whatsapp") itens.push({ tipo: "visita", texto: PULAR });
    } else if (no.type === "fim") {
      if (no.result === "desqualificado") loja(no.text);
      else if (e.fase === "qualificado" && e.final) itens.push({ tipo: "loja", texto: e.final.texto });
    }
  }
  return itens;
}

export function esperando(e: Estado): Esperando {
  const a = e.andamento;
  if (e.fase !== "conversando" || a.tipo !== "aguardando") return { tipo: "nada" };
  if (a.no.type === "pergunta") return { tipo: "opcoes", no: a.no.id, opcoes: a.no.options };
  return { tipo: "campo", no: a.no.id, field: a.no.field, label: a.no.label, opcional: a.no.opcional === true && a.no.field !== "whatsapp" };
}

const ehPergunta = (no: ChatNode | undefined): boolean => !!no && (no.type === "pergunta" || no.type === "campo");

/** Perguntas e campos no caminho mais longo a partir de `id`, contando ele. Ciclo conta zero (roteiro publicado não tem). */
function maisLongo(id: string, nos: Map<string, ChatNode>, saidas: Map<string, string[]>, memo: Map<string, number>, visitando: Set<string>): number {
  const pronto = memo.get(id);
  if (pronto !== undefined) return pronto;
  if (visitando.has(id)) return 0;
  visitando.add(id);
  let melhor = 0;
  for (const prox of saidas.get(id) || []) melhor = Math.max(melhor, maisLongo(prox, nos, saidas, memo, visitando));
  visitando.delete(id);
  const total = melhor + (ehPergunta(nos.get(id)) ? 1 : 0);
  memo.set(id, total);
  return total;
}

/**
 * "pergunta n de total" e a barra do topo. `total` = respondidas + o caminho mais longo que falta,
 * então pode diminuir quando a visita entra num ramo mais curto. `null` fora da conversa.
 */
export function progresso(flow: ChatFlow, e: Estado): { n: number; total: number; cheios: number } | null {
  if (e.retorno) return null;
  const nos = porId(flow);
  const a = e.andamento;
  const passadas = a.trilha.filter((id) => ehPergunta(nos.get(id))).length;
  if (a.tipo !== "aguardando") return passadas > 0 ? { n: passadas, total: passadas, cheios: passadas } : null;
  const saidas = new Map<string, string[]>();
  for (const aresta of flow.edges) saidas.set(aresta.from, (saidas.get(aresta.from) || []).concat(aresta.to));
  const respondidas = passadas - 1;
  const total = respondidas + maisLongo(a.no.id, nos, saidas, new Map(), new Set());
  return { n: respondidas + 1, total, cheios: respondidas };
}

/** A segunda linha do topo: `{linha} · pergunta {n} de {total}`, `{linha} · tudo certo`, `{linha} · conversa encerrada`. */
export function textoDoTopo(linha: string, flow: ChatFlow, e: Estado): string {
  let fim = "";
  if (e.fase === "qualificado") fim = "tudo certo";
  else if (e.fase === "desqualificado") fim = "conversa encerrada";
  else if (e.fase === "conversando") {
    const p = progresso(flow, e);
    if (p) fim = `pergunta ${p.n} de ${p.total}`;
  }
  return [linha.trim(), fim].filter((t) => t !== "").join(" · ");
}

function canal(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function luminancia(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * canal((n >> 16) & 255) + 0.7152 * canal((n >> 8) & 255) + 0.0722 * canal(n & 255);
}

export const TEXTO_CLARO = "#ffffff";
export const TEXTO_ESCURO = "#142a44";

/** Cor do texto sobre um fundo `#RRGGBB`: a que tem mais contraste entre branco e o azul-escuro do mockup. */
export function textoSobre(fundo: string): string {
  if (!/^#[0-9a-fA-F]{6}$/.test(fundo)) return TEXTO_CLARO;
  const l = luminancia(fundo);
  const comBranco = 1.05 / (l + 0.05);
  const comEscuro = (l + 0.05) / (luminancia(TEXTO_ESCURO) + 0.05);
  return comEscuro > comBranco ? TEXTO_ESCURO : TEXTO_CLARO;
}
```

- [ ] **Step 4: Rodar e ver passar.** O comando do Step 2. Expected: PASS, 15 testes. Se só "pular o e-mail grava \"\" e a conversa segue" falhar (fase `conversando` no lugar de `enviando`), o `andar` de `main` ainda não tem a regra do campo `opcional`: parar e avisar (é do PR 2).

- [ ] **Step 5: Commit.** `git add apps/web/src/lib/chat/widget/estado.ts apps/web/src/lib/chat/widget/estado.test.ts; git commit -m "feat(chat): pure conversation state for the site chat widget"`

---

### Task 3: `api.ts` (as três rotas, fila e nova tentativa)

**Files:**
- Create: `apps/web/src/lib/chat/widget/api.ts`
- Test: `apps/web/src/lib/chat/widget/api.test.ts`

**Interfaces:**
- Consumes: as rotas do PR 3 (`POST /api/chat/sessao`, `/passo`, `/concluir`, corpos estritos; o `token` do `concluir` só no teste); `Conclusao`, `DestinoFinal` (`estado.ts`).
- Produces: `type Visita`, `type Enviar`, `type Resposta`, `type Canal`, `type DepsDoCanal`, `ESPERAS_MS`, `idsDosCampos`, `corpoDaSessao`, `corpoDoPasso`, `corpoDoConcluir`, `lerAbertura`, `lerConclusao`, `criarCanal(visita, deps, sessaoGuardada?)`, `enviarPorFetch(fetch)`, `beaconDe(navigator)`.

Como o canal decide (o PR 3 pede decidir pelo status, porque o 429 do middleware tem outro corpo):

| Resposta | `sessao` | `passo` | `concluir` |
|---|---|---|---|
| rede caiu, 429, 5xx | tenta de novo em 1, 3, 10, 30 s | tenta de novo | `tentar` (botão "Tentar de novo") |
| 401 | `tokenVencido()` (recarga única) | descarta | `tokenVencido()` e `falhou` |
| 422 `campo` | descarta | descarta | `campo` (volta àquele campo) |
| 200 | guarda a sessão | segue a fila | `qualificado` ou `desqualificado` |
| outro 4xx | descarta a fila | descarta o item | `falhou` |

O `destino` do `concluir` é conferido de novo aqui: `https` só `https://…`, `deep` só `whatsapp://send?…` (senão `null`); destino torto vira `{ tipo: "mensagem" }`.

- [ ] **Step 1: Teste que falha.** Criar `apps/web/src/lib/chat/widget/api.test.ts`:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";

import type { OrigemDaVisita, Respostas } from "../tipos";
import {
  ESPERAS_MS,
  corpoDaSessao,
  corpoDoConcluir,
  corpoDoPasso,
  criarCanal,
  lerAbertura,
  lerConclusao,
  type Resposta,
  type Rota,
  type Visita,
} from "./api";

const SESSAO = "22222222-2222-4222-8222-222222222222";
const EVENTO = "33333333-3333-4333-8333-333333333333";
const ORIGEM: OrigemDaVisita = {
  pagina: "https://loja-exemplo.com.br/kits",
  entrada: "https://loja-exemplo.com.br/?utm_source=meta",
  referrer: null,
  utm: { source: "meta", medium: null, campaign: null, content: null, term: null },
  fbclid: null,
  gclid: null,
  fbc: null,
  fbp: null,
};

function visita(teste = false): Visita {
  return { chat: "gw_0000000000000000", token: "tok", teste, origem: ORIGEM, contexto: null, site: "https://loja-exemplo.com.br", hp: () => "" };
}

const R1: Respostas = { escolhas: { p1: "loja" }, campos: { n1: "Ana" } };
const R2: Respostas = { escolhas: { p1: "loja", p2: "a1" }, campos: { n1: "Ana", w1: "(11) 90000-0000", e1: "" } };

test("sessao e passo levam só ids de campo, nunca o valor", () => {
  const s = JSON.stringify(corpoDaSessao(visita(), R2));
  const p = JSON.stringify(corpoDoPasso(SESSAO, R2, "whatsapp"));
  for (const corpo of [s, p]) {
    assert.equal(corpo.includes("Ana"), false);
    assert.equal(corpo.includes("90000"), false);
  }
  assert.deepEqual(corpoDaSessao(visita(), R2), {
    chat: "gw_0000000000000000",
    token: "tok",
    escolhas: { p1: "loja", p2: "a1" },
    campos: ["n1", "w1", "e1"],
    origem: ORIGEM,
    site: "https://loja-exemplo.com.br",
    hp: "",
  });
  assert.deepEqual(corpoDoPasso(SESSAO, R1), { sessao: SESSAO, escolhas: { p1: "loja" }, campos: ["n1"] });
});

test("sessao: contexto só quando existe; hp cortado em 200", () => {
  const v = { ...visita(), contexto: "Kit Verão", hp: () => "x".repeat(500) };
  const corpo = corpoDaSessao(v, R1) as { contexto?: string; hp: string };
  assert.equal(corpo.contexto, "Kit Verão");
  assert.equal(corpo.hp.length, 200);
  assert.equal("contexto" in corpoDaSessao(visita(), R1), false);
});

test("concluir: os valores, \"\" no campo pulado, token só no teste", () => {
  assert.deepEqual(corpoDoConcluir(SESSAO, R2, visita()), {
    sessao: SESSAO,
    escolhas: { p1: "loja", p2: "a1" },
    campos: { n1: "Ana", w1: "(11) 90000-0000", e1: "" },
  });
  assert.equal((corpoDoConcluir("teste", R2, visita(true)) as { token?: string }).token, "tok");
});

test("lerAbertura decide pelo status", () => {
  assert.deepEqual(lerAbertura({ status: 200, corpo: { sessao: SESSAO, evento: EVENTO, estado: "aberta" } }), { tipo: "ok", sessao: SESSAO });
  assert.deepEqual(lerAbertura(null), { tipo: "tentar" });
  assert.deepEqual(lerAbertura({ status: 429, corpo: { error: "outra coisa" } }), { tipo: "tentar" });
  assert.deepEqual(lerAbertura({ status: 503, corpo: null }), { tipo: "tentar" });
  assert.deepEqual(lerAbertura({ status: 401, corpo: { error: "token" } }), { tipo: "token" });
  assert.deepEqual(lerAbertura({ status: 404, corpo: { error: "chat" } }), { tipo: "falhou" });
  assert.deepEqual(lerAbertura({ status: 200, corpo: {} }), { tipo: "falhou" });
});

test("lerConclusao: qualificado com destino conferido; 422 campo; desqualificado; o resto", () => {
  const ok = lerConclusao({
    status: 200,
    corpo: {
      estado: "qualificado",
      evento: EVENTO,
      etiqueta: "quente",
      codigo: "AT-Q",
      resumo: [{ rotulo: "Pra quê", valor: "Tenho loja" }, { rotulo: 3 }],
      destino: { tipo: "whatsapp", https: "https://wa.me/5511900000000?text=Oi", deep: "whatsapp://send?phone=5511900000000&text=Oi" },
    },
  });
  assert.deepEqual(ok, {
    tipo: "qualificado",
    evento: EVENTO,
    etiqueta: "quente",
    codigo: "AT-Q",
    resumo: [{ rotulo: "Pra quê", valor: "Tenho loja" }],
    destino: { tipo: "whatsapp", https: "https://wa.me/5511900000000?text=Oi", deep: "whatsapp://send?phone=5511900000000&text=Oi" },
  });
  const torto = lerConclusao({
    status: 200,
    corpo: { estado: "qualificado", evento: EVENTO, etiqueta: null, codigo: null, resumo: [], destino: { tipo: "whatsapp", https: "javascript:alert(1)", deep: null } },
  });
  assert.equal(torto.tipo === "qualificado" && torto.destino.tipo, "mensagem");
  const semDeep = lerConclusao({
    status: 200,
    corpo: { estado: "qualificado", evento: EVENTO, etiqueta: null, codigo: null, resumo: [], destino: { tipo: "grupo", https: "https://www.girumo.com.br/r/vip?cid=1", deep: "intent://x" } },
  });
  assert.deepEqual(semDeep.tipo === "qualificado" && semDeep.destino, { tipo: "grupo", https: "https://www.girumo.com.br/r/vip?cid=1", deep: null });
  assert.deepEqual(lerConclusao({ status: 422, corpo: { error: "campo", no: "w1", motivo: "formato" } }), { tipo: "campo", no: "w1", motivo: "formato" });
  assert.deepEqual(lerConclusao({ status: 200, corpo: { estado: "desqualificado" } }), { tipo: "desqualificado" });
  assert.deepEqual(lerConclusao(null), { tipo: "tentar" });
  assert.deepEqual(lerConclusao({ status: 429, corpo: null }), { tipo: "tentar" });
  assert.deepEqual(lerConclusao({ status: 409, corpo: { error: "incompleto" } }), { tipo: "falhou" });
  assert.deepEqual(lerConclusao({ status: 404, corpo: { error: "sessao" } }), { tipo: "falhou" });
});

type Chamada = { rota: Rota; corpo: Record<string, unknown>; manter: boolean };

/** Servidor de mentira: responde na ordem da lista; cada resposta é liberada quando o teste quer. */
function cenario(respostas: Resposta[]) {
  const chamadas: Chamada[] = [];
  const timers: Array<{ ms: number; f: () => void }> = [];
  const guardadas: string[] = [];
  let vencido = 0;
  const canalDeps = {
    enviar: async (rota: Rota, corpo: object, manter: boolean): Promise<Resposta> => {
      chamadas.push({ rota, corpo: corpo as Record<string, unknown>, manter });
      return respostas.length ? (respostas.shift() as Resposta) : { status: 200, corpo: { estado: "aberta" } };
    },
    depois: (ms: number, f: () => void) => void timers.push({ ms, f }),
    tokenVencido: () => void vencido++,
    aoAbrirSessao: (s: string) => void guardadas.push(s),
  };
  return { chamadas, timers, guardadas, vencido: () => vencido, deps: canalDeps };
}

const espera = (): Promise<void> => new Promise((ok) => setTimeout(ok, 0));
const aberta: Resposta = { status: 200, corpo: { sessao: SESSAO, evento: EVENTO, estado: "aberta" } };

test("canal: a primeira resposta abre a sessão; as seguintes vão no passo, com keepalive", async () => {
  const c = cenario([aberta]);
  const canal = criarCanal(visita(), c.deps);
  canal.registrar(R1);
  await espera();
  canal.registrar(R2);
  await espera();
  assert.deepEqual(c.chamadas.map((x) => x.rota), ["sessao", "passo"]);
  assert.equal(c.chamadas[1].manter, true);
  assert.deepEqual(c.chamadas[1].corpo.campos, ["n1", "w1", "e1"]);
  assert.deepEqual(c.guardadas, [SESSAO]);
  assert.equal(canal.sessao(), SESSAO);
});

test("canal: duas respostas enquanto a sessão nasce viram uma sessão e um passo com o último estado", async () => {
  const c = cenario([aberta]);
  const canal = criarCanal(visita(), c.deps);
  canal.registrar(R1);
  canal.registrar(R2);
  await espera();
  await espera();
  assert.deepEqual(c.chamadas.map((x) => x.rota), ["sessao", "passo"]);
  assert.deepEqual(c.chamadas[1].corpo.escolhas, R2.escolhas);
});

test("canal: rede caiu, tenta de novo em 1 s com o estado mais novo; sessão guardada continua", async () => {
  const c = cenario([null]);
  const canal = criarCanal(visita(), c.deps, SESSAO);
  canal.registrar(R1);
  await espera();
  assert.deepEqual(c.timers.map((t) => t.ms), [ESPERAS_MS[0]]);
  canal.registrar(R2);
  await espera();
  c.timers[0].f();
  await espera();
  assert.deepEqual(c.chamadas.map((x) => x.rota), ["passo", "passo"]);
  assert.deepEqual(c.chamadas[1].corpo.escolhas, R2.escolhas);
});

test("canal: 401 na sessão chama tokenVencido e não insiste", async () => {
  const c = cenario([{ status: 401, corpo: { error: "token" } }]);
  const canal = criarCanal(visita(), c.deps);
  canal.registrar(R1);
  await espera();
  assert.equal(c.vencido(), 1);
  assert.equal(c.timers.length, 0);
  assert.equal(canal.sessao(), null);
});

test("canal: evento sai num passo próprio depois das respostas", async () => {
  const c = cenario([]);
  const canal = criarCanal(visita(), c.deps, SESSAO);
  canal.evento("whatsapp", R2);
  await espera();
  assert.deepEqual(c.chamadas.map((x) => [x.rota, x.corpo.evento]), [["passo", "whatsapp"]]);
});

test("canal: concluir sem sessão abre a sessão antes, e leva os valores", async () => {
  const c = cenario([aberta, { status: 200, corpo: { estado: "desqualificado" } }]);
  const canal = criarCanal(visita(), c.deps);
  const r = await canal.concluir(R2);
  assert.deepEqual(r, { tipo: "desqualificado" });
  assert.deepEqual(c.chamadas.map((x) => x.rota), ["sessao", "concluir"]);
  assert.deepEqual(c.chamadas[1].corpo.campos, { n1: "Ana", w1: "(11) 90000-0000", e1: "" });
  assert.equal(c.chamadas[1].corpo.sessao, SESSAO);
});

test("canal: concluir sem rede na sessão devolve 'tentar'", async () => {
  const c = cenario([null]);
  const canal = criarCanal(visita(), c.deps);
  assert.deepEqual(await canal.concluir(R2), { tipo: "tentar" });
});

test("canal: começar de novo abre outra sessão; despejar manda o que sobrou por beacon", async () => {
  const c = cenario([aberta, null]);
  const canal = criarCanal(visita(), c.deps);
  canal.registrar(R1);
  await espera();
  canal.reiniciar();
  assert.equal(canal.sessao(), null);
  canal.registrar(R1);
  await espera();
  assert.deepEqual(c.chamadas.map((x) => x.rota), ["sessao", "sessao"]);

  const d = cenario([null]);
  const outro = criarCanal(visita(), d.deps, SESSAO);
  outro.registrar(R2);
  await espera();
  const beacons: Array<[string, string]> = [];
  outro.despejar((url, corpo) => (beacons.push([url, corpo]), true));
  assert.equal(beacons.length, 1);
  assert.equal(beacons[0][0], "/api/chat/passo");
  assert.deepEqual(JSON.parse(beacons[0][1]), { sessao: SESSAO, escolhas: R2.escolhas, campos: ["n1", "w1", "e1"] });
});
```

- [ ] **Step 2: Rodar e ver falhar.** Em `apps/web`: `npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/chat/widget/api.test.ts"`. Expected: FAIL, `Cannot find module './api'`.

- [ ] **Step 3: Implementar.** Criar `apps/web/src/lib/chat/widget/api.ts`:

```ts
/**
 * As três rotas públicas do chat (PR 3), vistas da conversa. Mesma origem do documento: `fetch`
 * relativo, sem CORS.
 *
 * - `sessao` na primeira resposta; `passo` nas seguintes e nos eventos (`whatsapp`, `pixel`). Os dois
 *   levam só IDS dos campos, nunca o valor (Global Constraints, "Dado pessoal").
 * - `concluir` no fim qualificado: o único pedido com o que a visita digitou.
 *
 * O canal (`criarCanal`) põe `sessao` e `passo` numa fila: a sessão nasce uma vez só, o `passo` leva
 * sempre as respostas inteiras (o último vale) e, se a rede cair, tenta de novo em 1, 3, 10 e 30 s.
 * Decide pelo status HTTP: o 429 do middleware não tem o corpo das rotas.
 */
import type { LinhaDoResumo, OrigemDaVisita, Respostas } from "../tipos";
import type { Conclusao, DestinoFinal } from "./estado";

export type Rota = "sessao" | "passo" | "concluir";
/** `null`: a rede falhou (sem resposta). */
export type Resposta = { status: number; corpo: unknown } | null;
export type Enviar = (rota: Rota, corpo: object, manter: boolean) => Promise<Resposta>;

/** O que a conversa sabe da visita. Objeto vivo: `origem`, `contexto` e `site` mudam com o `ola` e o `abrir`. */
export type Visita = {
  chat: string;
  token: string;
  teste: boolean;
  origem: OrigemDaVisita;
  contexto: string | null;
  site: string | null;
  /** Valor do campo-isca (gente não vê, robô preenche). */
  hp: () => string;
};

export const ESPERAS_MS = [1000, 3000, 10000, 30000];
/** Tetos do corpo do `sessao` (PR 3: `hp` até 200; o contexto do banco até 120). */
const HP_MAX = 200;
const RESUMO_MAX = 30;

type Solto = Record<string, unknown>;
const objeto = (v: unknown): Solto | null => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Solto) : null);
const texto = (v: unknown, max: number): string | null => (typeof v === "string" && v !== "" && v.length <= max ? v : null);

/** Ids dos campos por onde a visita passou, preenchendo ou pulando. Valor nenhum. */
export function idsDosCampos(r: Respostas): string[] {
  return Object.keys(r.campos);
}

export function corpoDaSessao(v: Visita, r: Respostas): object {
  const corpo: Solto = {
    chat: v.chat,
    token: v.token,
    escolhas: r.escolhas,
    campos: idsDosCampos(r),
    origem: v.origem,
    site: v.site,
    hp: v.hp().slice(0, HP_MAX),
  };
  if (v.contexto) corpo.contexto = v.contexto;
  return corpo;
}

export function corpoDoPasso(sessao: string, r: Respostas, evento?: "whatsapp" | "pixel"): object {
  const corpo: Solto = { sessao, escolhas: r.escolhas, campos: idsDosCampos(r) };
  if (evento) corpo.evento = evento;
  return corpo;
}

/** `campos[id] = ""` é "pulou". O `token` só vai na conversa de teste (o servidor não tem sessão para achar o chat). */
export function corpoDoConcluir(sessao: string, r: Respostas, v: Visita): object {
  const campos: Record<string, string> = {};
  for (const id of Object.keys(r.campos)) {
    const valor = r.campos[id];
    campos[id] = typeof valor === "string" ? valor : "";
  }
  const corpo: Solto = { sessao, escolhas: r.escolhas, campos };
  if (v.teste) corpo.token = v.token;
  return corpo;
}

export type Abertura = { tipo: "ok"; sessao: string } | { tipo: "token" } | { tipo: "tentar" } | { tipo: "falhou" };

const vale = (r: Resposta): boolean => r === null || r.status === 429 || r.status >= 500;

export function lerAbertura(r: Resposta): Abertura {
  if (vale(r)) return { tipo: "tentar" };
  if (r && r.status === 401) return { tipo: "token" };
  const corpo = objeto(r && r.corpo);
  const sessao = corpo && texto(corpo.sessao, 64);
  return r && r.status === 200 && sessao ? { tipo: "ok", sessao } : { tipo: "falhou" };
}

function destinoDe(bruto: unknown): DestinoFinal {
  const d = objeto(bruto);
  if (!d || (d.tipo !== "whatsapp" && d.tipo !== "grupo")) return { tipo: "mensagem" };
  const https = texto(d.https, 4096);
  if (!https || https.indexOf("https://") !== 0) return { tipo: "mensagem" };
  const deep = texto(d.deep, 4096);
  return { tipo: d.tipo, https, deep: deep && deep.indexOf("whatsapp://send?") === 0 ? deep : null };
}

function resumoDe(bruto: unknown): LinhaDoResumo[] {
  const linhas: LinhaDoResumo[] = [];
  if (!Array.isArray(bruto)) return linhas;
  for (const item of bruto.slice(0, RESUMO_MAX)) {
    const l = objeto(item);
    const rotulo = l && texto(l.rotulo, 200);
    const valor = l && texto(l.valor, 1000);
    if (rotulo && valor) linhas.push({ rotulo, valor });
  }
  return linhas;
}

export function lerConclusao(r: Resposta): Conclusao {
  if (vale(r) || !r) return { tipo: "tentar" };
  const corpo = objeto(r.corpo) || {};
  if (r.status === 422 && corpo.error === "campo" && typeof corpo.no === "string") {
    return { tipo: "campo", no: corpo.no, motivo: typeof corpo.motivo === "string" ? corpo.motivo : "formato" };
  }
  if (r.status !== 200) return { tipo: "falhou" };
  if (corpo.estado === "desqualificado") return { tipo: "desqualificado" };
  const evento = texto(corpo.evento, 64);
  if (corpo.estado !== "qualificado" || !evento) return { tipo: "falhou" };
  return {
    tipo: "qualificado",
    evento,
    etiqueta: texto(corpo.etiqueta, 24),
    codigo: texto(corpo.codigo, 12),
    resumo: resumoDe(corpo.resumo),
    destino: destinoDe(corpo.destino),
  };
}

export type DepsDoCanal = {
  enviar: Enviar;
  /** Agendar a nova tentativa (`setTimeout` no navegador). */
  depois: (ms: number, f: () => void) => void;
  /** 401: o token do documento venceu. Quem chama recarrega o documento (uma vez). */
  tokenVencido: () => void;
  /** A sessão nasceu: guardar, para a próxima página continuar nela. */
  aoAbrirSessao: (sessao: string) => void;
};

export type Canal = {
  sessao(): string | null;
  /** Respostas novas (`sessao` ou `passo`). O último estado vale: dois seguidos viram um pedido. */
  registrar(r: Respostas): void;
  evento(evento: "whatsapp" | "pixel", r: Respostas): void;
  concluir(r: Respostas): Promise<Conclusao>;
  /** "Começar de novo": a próxima resposta abre outra sessão. */
  reiniciar(): void;
  /** `pagehide`: o que ainda está na fila sai por `sendBeacon`. */
  despejar(beacon: (url: string, corpo: string) => boolean): void;
};

type Pendente = { r: Respostas; evento?: "whatsapp" | "pixel" };

export function criarCanal(visita: Visita, deps: DepsDoCanal, sessaoGuardada: string | null = null): Canal {
  let sessao = sessaoGuardada;
  let ultimo: Respostas | null = null;
  const eventos: Pendente[] = [];
  let ocupado = false;
  let falhas = 0;
  let geracao = 0;
  let abrindo: Promise<Abertura["tipo"]> | null = null;

  function garantirSessao(r: Respostas): Promise<Abertura["tipo"]> {
    if (sessao) return Promise.resolve("ok");
    if (!abrindo) {
      const g = geracao;
      abrindo = deps.enviar("sessao", corpoDaSessao(visita, r), false).then((resp) => {
        abrindo = null;
        if (g !== geracao) return "falhou";
        const a = lerAbertura(resp);
        if (a.tipo === "ok") {
          sessao = a.sessao;
          deps.aoAbrirSessao(a.sessao);
        } else if (a.tipo === "token") deps.tokenVencido();
        return a.tipo;
      });
    }
    return abrindo;
  }

  function agendar(): void {
    if (falhas >= ESPERAS_MS.length) return; // desiste até a próxima resposta
    deps.depois(ESPERAS_MS[falhas++], () => void drenar());
  }

  async function drenar(): Promise<void> {
    if (ocupado) return;
    ocupado = true;
    try {
      while (ultimo || eventos.length) {
        const g = geracao;
        const item: Pendente = ultimo ? { r: ultimo } : eventos[0];
        if (!sessao) {
          const a = await garantirSessao(item.r);
          if (g !== geracao) continue;
          if (a === "tentar") return agendar();
          if (a !== "ok") {
            ultimo = null;
            eventos.length = 0;
            return;
          }
          // A sessão já levou estas respostas.
          if (!item.evento && ultimo === item.r) ultimo = null;
          falhas = 0;
          continue;
        }
        const resp = await deps.enviar("passo", corpoDoPasso(sessao, item.r, item.evento), true);
        if (g !== geracao) continue;
        if (vale(resp)) return agendar();
        falhas = 0;
        if (item.evento) eventos.shift();
        else if (ultimo === item.r) ultimo = null;
      }
    } finally {
      ocupado = false;
    }
  }

  return {
    sessao: () => sessao,
    registrar(r) {
      ultimo = r;
      falhas = 0;
      void drenar();
    },
    evento(evento, r) {
      eventos.push({ r, evento });
      falhas = 0;
      void drenar();
    },
    async concluir(r) {
      ultimo = null; // o concluir leva tudo
      const a = await garantirSessao(r);
      if (a !== "ok") return { tipo: a === "tentar" ? "tentar" : "falhou" };
      const resp = await deps.enviar("concluir", corpoDoConcluir(sessao as string, r, visita), true);
      if (resp && resp.status === 401) deps.tokenVencido();
      return lerConclusao(resp);
    },
    reiniciar() {
      geracao++;
      sessao = null;
      ultimo = null;
      eventos.length = 0;
      falhas = 0;
      abrindo = null;
    },
    despejar(beacon) {
      if (!sessao) return;
      const fila: Pendente[] = (ultimo ? [{ r: ultimo }] : []).concat(eventos);
      for (const item of fila) beacon("/api/chat/passo", JSON.stringify(corpoDoPasso(sessao, item.r, item.evento)));
      ultimo = null;
      eventos.length = 0;
    },
  };
}

/** O `Enviar` de verdade: `fetch` relativo, JSON, `keepalive` quando pedido. */
export function enviarPorFetch(f: typeof fetch): Enviar {
  return async (rota, corpo, manter) => {
    try {
      const r = await f(`/api/chat/${rota}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(corpo),
        keepalive: manter,
        credentials: "same-origin",
      });
      let dado: unknown = null;
      try {
        dado = await r.json();
      } catch {
        dado = null;
      }
      return { status: r.status, corpo: dado };
    } catch {
      return null;
    }
  };
}

/** `sendBeacon` com corpo JSON (Blob com o tipo, para o servidor ler como JSON). */
export function beaconDe(n: Navigator): (url: string, corpo: string) => boolean {
  return (url, corpo) => {
    try {
      return n.sendBeacon(url, new Blob([corpo], { type: "application/json" }));
    } catch {
      return false;
    }
  };
}
```

- [ ] **Step 4: Rodar e ver passar.** O comando do Step 2. Expected: PASS, 13 testes.

- [ ] **Step 5: Commit.** `git add apps/web/src/lib/chat/widget/api.ts apps/web/src/lib/chat/widget/api.test.ts; git commit -m "feat(chat): widget client for the public chat routes with retry queue"`

---

### Task 4: `guardar.ts` (quem volta)

**Files:**
- Create: `apps/web/src/lib/chat/widget/guardar.ts`
- Test: `apps/web/src/lib/chat/widget/guardar.test.ts`

**Interfaces:**
- Consumes: `Respostas` (`tipos.ts`), `Final` (`estado.ts`).
- Produces: `type Guardado`, `PASSOU_MS`, `armazem(qual, w?)`, `lerConversa`, `gravarConversa`, `esquecerConversa`, `lerPassou`, `gravarPassou`, `podeRecarregar`. As chaves estão em "Constantes deste PR".

O que fica no aparelho da visita: no `sessionStorage`, os ids das opções e o que ela digitou (já está na tela dela); no `localStorage`, por 30 dias e só com `reconhecerRetorno` ligado no chat, o fim qualificado com o resumo e o link do WhatsApp (que leva o nome e, se ela deu, o e-mail no texto). É o que permite mostrar o botão direto a quem volta. Está em "Dúvidas para o Igor" no fim.

- [ ] **Step 1: Teste que falha.** Criar `apps/web/src/lib/chat/widget/guardar.test.ts`:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";

import type { Final } from "./estado";
import {
  PASSOU_MS,
  armazem,
  esquecerConversa,
  gravarConversa,
  gravarPassou,
  lerConversa,
  lerPassou,
  podeRecarregar,
  type Guardado,
} from "./guardar";

const CHAT = "gw_0000000000000000";

function memoria(): Storage & { dados: Map<string, string> } {
  const dados = new Map<string, string>();
  return {
    dados,
    get length() {
      return dados.size;
    },
    clear: () => dados.clear(),
    key: (i: number) => Array.from(dados.keys())[i] ?? null,
    getItem: (k: string) => (dados.has(k) ? (dados.get(k) as string) : null),
    setItem: (k: string, v: string) => void dados.set(k, String(v)),
    removeItem: (k: string) => void dados.delete(k),
  };
}

/** Safari com armazenamento negado: toda chamada lança. */
const negado = {
  getItem: () => {
    throw new Error("SecurityError");
  },
  setItem: () => {
    throw new Error("SecurityError");
  },
  removeItem: () => {
    throw new Error("SecurityError");
  },
};

const FINAL: Final = {
  evento: "11111111-1111-4111-8111-111111111111",
  etiqueta: "quente",
  codigo: "AT-Q",
  resumo: [{ rotulo: "Pra quê", valor: "Tenho loja" }],
  destino: { tipo: "whatsapp", https: "https://wa.me/5511900000000?text=Oi", deep: null },
  texto: "Pronto, Ana! Tudo certo.",
};

const GUARDADO: Guardado = {
  v: 1,
  versao: 3,
  respostas: { escolhas: { p1: "loja" }, campos: { n1: "Ana", e1: "" } },
  sessao: "22222222-2222-4222-8222-222222222222",
  final: null,
  avisou: false,
  pixel: false,
  fechou: true,
  aberto: false,
};

test("a conversa volta igual na mesma versão do roteiro, e some em outra versão", () => {
  const s = memoria();
  gravarConversa(s, CHAT, GUARDADO);
  assert.deepEqual(lerConversa(s, CHAT, 3), GUARDADO);
  assert.equal(lerConversa(s, CHAT, 4), null);
  esquecerConversa(s, CHAT);
  assert.equal(lerConversa(s, CHAT, 3), null);
});

test("guardado torto ou de outro formato não volta", () => {
  const s = memoria();
  s.setItem(`gw_conversa_${CHAT}`, "{nao e json");
  assert.equal(lerConversa(s, CHAT, 3), null);
  s.setItem(`gw_conversa_${CHAT}`, JSON.stringify({ ...GUARDADO, respostas: { escolhas: { p1: 3 }, campos: {} } }));
  assert.equal(lerConversa(s, CHAT, 3), null);
  s.setItem(`gw_conversa_${CHAT}`, JSON.stringify({ ...GUARDADO, v: 2 }));
  assert.equal(lerConversa(s, CHAT, 3), null);
});

test("já passou: vale 30 dias, depois some", () => {
  const l = memoria();
  const agora = Date.UTC(2026, 11, 7);
  gravarPassou(l, CHAT, FINAL, agora);
  assert.deepEqual(lerPassou(l, CHAT, agora + PASSOU_MS), FINAL);
  assert.equal(lerPassou(l, CHAT, agora + PASSOU_MS + 1), null);
  assert.equal(l.dados.size, 0);
});

test("armazenamento negado: nada lança, nada volta", () => {
  assert.doesNotThrow(() => gravarConversa(negado, CHAT, GUARDADO));
  assert.equal(lerConversa(negado, CHAT, 3), null);
  assert.equal(lerPassou(negado, CHAT, Date.now()), null);
  assert.equal(podeRecarregar(negado, CHAT), false);
  assert.equal(podeRecarregar(null, CHAT), false);
  const janela = {
    get sessionStorage(): Storage {
      throw new Error("SecurityError");
    },
  };
  assert.equal(armazem("sessionStorage", janela as unknown as Window), null);
});

test("recarga por token vencido: uma vez por aba", () => {
  const s = memoria();
  assert.equal(podeRecarregar(s, CHAT), true);
  assert.equal(podeRecarregar(s, CHAT), false);
});
```

- [ ] **Step 2: Rodar e ver falhar.** Em `apps/web`: `npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/chat/widget/guardar.test.ts"`. Expected: FAIL, `Cannot find module './guardar'`.

- [ ] **Step 3: Implementar.** Criar `apps/web/src/lib/chat/widget/guardar.ts`:

```ts
/**
 * O que a conversa lembra entre páginas e entre visitas. Tudo em `try/catch`: Safari dentro de iframe
 * de outro site pode negar o armazenamento, e aí a conversa só não lembra (nunca quebra).
 *
 * - `sessionStorage["gw_conversa_<chat>"]`: a conversa em andamento. Sobrevive à troca de página no
 *   mesmo site (mesma aba) e acaba com a aba. Só ids de opção e o que a visita digitou, que já está
 *   na tela dela.
 * - `localStorage["gw_passou_<chat>"]`: "já passou neste aparelho", por 30 dias, com o fim qualificado
 *   (o texto, o resumo e o link do WhatsApp), para `reconhecerRetorno` mostrar o botão direto.
 * - `sessionStorage["gw_recarga_<chat>"]`: o documento já foi recarregado por token vencido.
 *
 * A conversa de teste não chama nada daqui.
 */
import type { Respostas } from "../tipos";
import type { Final } from "./estado";

export const PASSOU_MS = 30 * 24 * 60 * 60 * 1000;

export type Guardado = {
  v: 1;
  /** Versão do roteiro: outra versão publicada → começa de novo. */
  versao: number;
  respostas: Respostas;
  sessao: string | null;
  final: Final | null;
  /** `qualificado` já foi avisado ao carregador (o pixel não sai duas vezes). */
  avisou: boolean;
  /** `pixel` já foi carimbado no servidor. */
  pixel: boolean;
  /** A visita fechou o chat: não abre mais sozinho nesta aba. */
  fechou: boolean;
  /** O painel estava aberto (computador: continua aberto na página seguinte). */
  aberto: boolean;
};

type Armazem = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const chaveDaConversa = (chat: string): string => `gw_conversa_${chat}`;
const chaveDoPassou = (chat: string): string => `gw_passou_${chat}`;
const chaveDaRecarga = (chat: string): string => `gw_recarga_${chat}`;

/** `window.sessionStorage` e `window.localStorage` lançam só de ler a propriedade quando o navegador nega. */
export function armazem(qual: "sessionStorage" | "localStorage", w: Window = window): Armazem | null {
  try {
    return w[qual];
  } catch {
    return null;
  }
}

function ler(a: Armazem | null, chave: string): unknown {
  if (!a) return null;
  try {
    const bruto = a.getItem(chave);
    return bruto ? JSON.parse(bruto) : null;
  } catch {
    return null;
  }
}

function gravar(a: Armazem | null, chave: string, valor: unknown): void {
  if (!a) return;
  try {
    a.setItem(chave, JSON.stringify(valor));
  } catch {
    // cheio ou negado: a conversa só não lembra
  }
}

function tirar(a: Armazem | null, chave: string): void {
  if (!a) return;
  try {
    a.removeItem(chave);
  } catch {
    // negado
  }
}

const ehObjeto = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

function respostasValidas(v: unknown): v is Respostas {
  if (!ehObjeto(v) || !ehObjeto(v.escolhas) || !ehObjeto(v.campos)) return false;
  const textos = (o: Record<string, unknown>): boolean => Object.keys(o).every((k) => typeof o[k] === "string");
  return textos(v.escolhas) && textos(v.campos);
}

function finalValido(v: unknown): v is Final {
  return ehObjeto(v) && typeof v.evento === "string" && typeof v.texto === "string" && Array.isArray(v.resumo) && ehObjeto(v.destino);
}

/** A conversa guardada desta aba, se for da mesma versão do roteiro. */
export function lerConversa(a: Armazem | null, chat: string, versao: number): Guardado | null {
  const g = ler(a, chaveDaConversa(chat));
  if (!ehObjeto(g) || g.v !== 1 || g.versao !== versao || !respostasValidas(g.respostas)) return null;
  return {
    v: 1,
    versao,
    respostas: g.respostas,
    sessao: typeof g.sessao === "string" ? g.sessao : null,
    final: finalValido(g.final) ? g.final : null,
    avisou: g.avisou === true,
    pixel: g.pixel === true,
    fechou: g.fechou === true,
    aberto: g.aberto === true,
  };
}

export function gravarConversa(a: Armazem | null, chat: string, g: Guardado): void {
  gravar(a, chaveDaConversa(chat), g);
}

export function esquecerConversa(a: Armazem | null, chat: string): void {
  tirar(a, chaveDaConversa(chat));
}

/** O fim qualificado deste aparelho, se tiver menos de 30 dias. */
export function lerPassou(a: Armazem | null, chat: string, agora: number): Final | null {
  const p = ler(a, chaveDoPassou(chat));
  if (!ehObjeto(p) || p.v !== 1 || typeof p.em !== "number" || !finalValido(p.final)) return null;
  if (agora - p.em > PASSOU_MS || p.em > agora) {
    tirar(a, chaveDoPassou(chat));
    return null;
  }
  return p.final;
}

export function gravarPassou(a: Armazem | null, chat: string, final: Final, agora: number): void {
  gravar(a, chaveDoPassou(chat), { v: 1, em: agora, final });
}

/** `true` uma vez só por aba: a segunda chamada devolve `false` (recarregar de novo seria um laço). */
export function podeRecarregar(a: Armazem | null, chat: string): boolean {
  if (!a || ler(a, chaveDaRecarga(chat)) === 1) return false;
  gravar(a, chaveDaRecarga(chat), 1);
  return ler(a, chaveDaRecarga(chat)) === 1;
}
```

- [ ] **Step 4: Rodar e ver passar.** O comando do Step 2. Expected: PASS, 5 testes.

- [ ] **Step 5: Commit.** `git add apps/web/src/lib/chat/widget/guardar.ts apps/web/src/lib/chat/widget/guardar.test.ts; git commit -m "feat(chat): remember the conversation across pages and returning visitors"`

---

### Task 5: `tela.ts` e `conversa.css` (o desenho)

**Files:**
- Create: `apps/web/src/lib/chat/widget/tela.ts`
- Modify (troca inteiro o esqueleto do PR 4): `apps/web/src/lib/chat/widget/conversa.css`

**Interfaces:**
- Consumes: `Esperando`, `Fase`, `Final`, `Item` (`estado.ts`); `SaidaDoFim`, `TipoDeCampo` (`tipos.ts`).
- Produces: `TEXTOS` (todos os textos fixos da tela), `DIGITANDO_MS`, tipos `Modo`, `Vista`, `Fixos`, `Acoes`, `Tela`, e `criarTela(raiz, fixos, acoes): Tela`. As classes `gw-*` de `conversa.css`.

Sem teste unitário: o repo não tem DOM no `node:test` (nem jsdom). O que trava esta task é o `tsc`, o lint, o `pacote.test.ts` e a prova no navegador da Task 7. O que revisar aqui, linha a linha: nenhum `innerHTML`, nenhum `.style`/`setAttribute("style")`, todo texto por `textContent` ou `el(…, texto)`, todo link com `target="_blank"` e `rel="noopener"`.

Como a tela se monta (mockup → classes):

| Quadro | O que é | Classes |
|---|---|---|
| `Main` | topo com voltar, avatar, nome, "pergunta n de total", barra; mensagens; opções como botões; campo desligado com `Toque em uma das opções` | `gw-topo`, `gw-barra`, `gw-msg gw-loja`, `gw-msg gw-visita`, `gw-opcoes`, `gw-opcao`, `gw-entrada` |
| `Chat-passou` | aviso antes do número; fim; cartão com o resumo; botão do WhatsApp; linha da contagem | `gw-aviso`, `gw-cartao`, `gw-resumo`, `gw-acao`, `gw-dica` |
| `Chat-parou` | fim; botão de saída; `Sem pedir o seu WhatsApp…` | `gw-parou`, `gw-acao`, `gw-dica`, `gw-link` |
| `Chat-desktop` | painel de 372 × 560 acima do botão redondo, minimizar no topo | `gw-modo-painel`, `gw-balao-botao` |

- [ ] **Step 1: A tela.** Criar `apps/web/src/lib/chat/widget/tela.ts`:

```ts
/**
 * O DOM da conversa. Sem framework e sem `innerHTML`: todo texto (do roteiro, do servidor, da visita)
 * entra por `textContent`, todo atributo por `setAttribute`, e nenhum `style` é escrito aqui (a CSP do
 * documento é `style-src 'self'`; cor e letra entram por variável CSS, em `conversa.ts`).
 *
 * Desenho dos quadros `Main`, `Chat-parou`, `Chat-passou` e `Chat-desktop` do mockup; as classes estão
 * em `conversa.css`. A lista de mensagens só cresce: item novo da loja entra depois de um "digitando…"
 * curto; voltar ao começo (ou outro desenho) limpa e redesenha sem animação.
 */
import type { SaidaDoFim, TipoDeCampo } from "../tipos";
import type { Esperando, Fase, Final, Item } from "./estado";

export const TEXTOS = {
  entradaVazia: "Toque em uma das opções",
  escreva: "Escreva aqui",
  pular: "Pular",
  cartao: "Vai assim pro WhatsApp da vendedora",
  botaoWhatsapp: "Abrir o WhatsApp da vendedora",
  botaoGrupo: "Entrar no grupo",
  contagem: "Abrindo o WhatsApp em 3 s…",
  naoAbriu: "Não abriu? Toque no botão.",
  semPedir: "Sem pedir o seu WhatsApp. Mudou de ideia? É só voltar aqui.",
  comecarDeNovo: "Começar de novo",
  teste: "Conversa de teste: nada é gravado.",
  privacidade: "Política de privacidade",
  falhou: "Não deu pra continuar agora. Tente de novo em instantes.",
  tentar: "Tentar de novo",
  abrirChat: "Abrir o chat",
  fecharChat: "Fechar o chat",
  fecharConversa: "Fechar a conversa",
  enviar: "Enviar",
  mensagem: "Mensagem",
  digitando: "digitando",
} as const;

/** "pagina" = aberto direto, fora de iframe. */
export type Modo = "oculto" | "balao" | "painel" | "tela" | "inline" | "pagina";

export type Vista = {
  topo: string;
  barra: { total: number; cheios: number } | null;
  itens: Item[];
  esperando: Esperando;
  erro: string | null;
  fase: Fase;
  final: Final | null;
  retorno: boolean;
  /** Botão de saída do fim desqualificado. */
  saida: SaidaDoFim | null;
  podeTentar: boolean;
};

export type Fixos = {
  nome: string;
  foto: string | null;
  teste: boolean;
  balaoTexto: string;
  horario: string;
  privacidadeUrl: string | null;
};

export type Acoes = {
  abrir(): void;
  fechar(): void;
  escolher(opcao: string): void;
  enviar(texto: string): void;
  pular(): void;
  recomecar(): void;
  tentar(): void;
  /** Clique no botão do fim qualificado (WhatsApp ou grupo). Quem decide se cancela é `conversa.ts`. */
  destino(e: MouseEvent): void;
  /** O campo ganhou foco (o teclado do celular vai abrir). */
  foco(): void;
};

export type Tela = {
  modo(m: Modo, lado: "direita" | "esquerda"): void;
  desenhar(v: Vista, animar: boolean): void;
  /** A linha embaixo do botão do WhatsApp (`null` apaga). */
  dica(texto: string | null): void;
  /** Largura e altura do balão fechado, com o texto ao lado. */
  balao(): { largura: number; altura: number };
  rolar(): void;
  focarCampo(): void;
  hp(): string;
};

export const DIGITANDO_MS = 650;

const SVG = "http://www.w3.org/2000/svg";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, classe: string, texto?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
}

function icone(caminhos: string[], classe: string): SVGSVGElement {
  const s = document.createElementNS(SVG, "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("aria-hidden", "true");
  s.setAttribute("focusable", "false");
  s.setAttribute("class", `gw-icone ${classe}`);
  for (const d of caminhos) {
    const p = document.createElementNS(SVG, "path");
    p.setAttribute("d", d);
    s.appendChild(p);
  }
  return s;
}

const BALAO = ["M21 11.5a8.4 8.4 0 0 1-12.3 7.4L3 21l2.1-5.7A8.4 8.4 0 1 1 21 11.5z"];
const XIS = ["M6 6l12 12", "M18 6L6 18"];
const VOLTAR = ["M15 18l-6-6 6-6"];
const MENOS = ["M6 12h12"];
const ENVIAR = ["M22 2L11 13", "M22 2l-7 20-4-9-9-4 20-7z"];
const SETA = ["M5 12h14", "M13 6l6 6-6 6"];

function botao(classe: string, texto: string | null, rotulo: string | null): HTMLButtonElement {
  const b = el("button", classe);
  b.type = "button";
  if (texto !== null) b.textContent = texto;
  if (rotulo) b.setAttribute("aria-label", rotulo);
  return b;
}

function link(classe: string, texto: string, href: string): HTMLAnchorElement {
  const a = el("a", classe, texto);
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener";
  return a;
}

function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter((p) => p !== "");
  return partes
    .slice(0, 2)
    .map((p) => p.charAt(0).toUpperCase())
    .join("");
}

/** Teclado e preenchimento automático certos por tipo de campo. */
const TECLADO: Record<TipoDeCampo, { type: string; inputmode: string; autocomplete: string; max: number }> = {
  nome: { type: "text", inputmode: "text", autocomplete: "name", max: 80 },
  whatsapp: { type: "tel", inputmode: "tel", autocomplete: "tel", max: 20 },
  email: { type: "email", inputmode: "email", autocomplete: "email", max: 254 },
  texto: { type: "text", inputmode: "text", autocomplete: "off", max: 500 },
};

const mesmoItem = (a: Item, b: Item): boolean => a.tipo === b.tipo && a.texto === b.texto;

export function criarTela(raiz: HTMLElement, fixos: Fixos, acoes: Acoes): Tela {
  // --- Balão (fechado) -------------------------------------------------------------------------
  const balao = el("div", "gw-balao");
  if (fixos.balaoTexto) {
    const texto = botao("gw-balao-texto", fixos.balaoTexto, null);
    texto.addEventListener("click", () => acoes.abrir());
    balao.appendChild(texto);
  }
  const circulo = botao("gw-balao-botao", null, TEXTOS.abrirChat);
  circulo.appendChild(icone(BALAO, "gw-i-balao"));
  circulo.appendChild(icone(XIS, "gw-i-xis"));
  circulo.addEventListener("click", () => (raiz.classList.contains("gw-aberto") ? acoes.fechar() : acoes.abrir()));
  balao.appendChild(circulo);

  // --- Painel ----------------------------------------------------------------------------------
  const painel = el("section", "gw-painel");
  painel.setAttribute("aria-label", fixos.nome);
  const topo = el("header", "gw-topo");
  const linhaDoTopo = el("div", "gw-topo-linha");
  const fechar = botao("gw-fechar", null, TEXTOS.fecharConversa);
  fechar.appendChild(icone(VOLTAR, "gw-i-voltar"));
  fechar.appendChild(icone(MENOS, "gw-i-menos"));
  fechar.addEventListener("click", () => acoes.fechar());
  const avatar = el("div", "gw-avatar");
  if (fixos.foto) {
    const img = el("img", "");
    img.src = fixos.foto;
    img.alt = "";
    avatar.appendChild(img);
  } else avatar.textContent = iniciais(fixos.nome);
  const titulos = el("div", "gw-titulos");
  titulos.appendChild(el("h1", "gw-nome", fixos.nome));
  const sub = el("p", "gw-sub");
  titulos.appendChild(sub);
  linhaDoTopo.appendChild(fechar);
  linhaDoTopo.appendChild(avatar);
  linhaDoTopo.appendChild(titulos);
  topo.appendChild(linhaDoTopo);
  const barra = el("div", "gw-barra");
  barra.setAttribute("aria-hidden", "true");
  topo.appendChild(barra);
  painel.appendChild(topo);
  if (fixos.teste) painel.appendChild(el("p", "gw-teste", TEXTOS.teste));

  const lista = el("div", "gw-lista");
  lista.setAttribute("role", "log");
  lista.setAttribute("aria-live", "polite");
  const mensagens = el("div", "gw-mensagens");
  const depois = el("div", "gw-depois");
  lista.appendChild(mensagens);
  lista.appendChild(depois);
  painel.appendChild(lista);

  const erro = el("p", "gw-erro");
  erro.setAttribute("role", "alert");
  painel.appendChild(erro);

  const entrada = el("form", "gw-entrada");
  entrada.setAttribute("novalidate", "");
  const rotulo = el("label", "gw-escondido", TEXTOS.mensagem);
  rotulo.htmlFor = "gw-campo";
  const campo = el("input", "gw-campo");
  campo.id = "gw-campo";
  campo.setAttribute("enterkeyhint", "send");
  campo.addEventListener("focus", () => acoes.foco());
  const pular = botao("gw-pular", TEXTOS.pular, null);
  pular.addEventListener("click", () => acoes.pular());
  const enviar = el("button", "gw-enviar");
  enviar.type = "submit";
  enviar.setAttribute("aria-label", TEXTOS.enviar);
  enviar.appendChild(icone(ENVIAR, "gw-i-enviar"));
  // Campo-isca: fora da tela e fora do Tab. Gente não preenche; robô preenche.
  const isca = el("input", "gw-isca");
  isca.name = "site";
  isca.tabIndex = -1;
  isca.setAttribute("autocomplete", "off");
  isca.setAttribute("aria-hidden", "true");
  entrada.appendChild(rotulo);
  entrada.appendChild(campo);
  entrada.appendChild(pular);
  entrada.appendChild(enviar);
  entrada.appendChild(isca);
  entrada.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!campo.disabled) acoes.enviar(campo.value);
  });
  painel.appendChild(entrada);

  raiz.appendChild(painel);
  raiz.appendChild(balao);

  // --- Estado do desenho -----------------------------------------------------------------------
  let desenhados: Item[] = [];
  let fila: Promise<void> = Promise.resolve();
  let geracao = 0;
  let dicaAtual: HTMLElement | null = null;
  let campoAtual = "";

  const rolar = (): void => {
    lista.scrollTop = lista.scrollHeight;
  };

  function itemEl(i: Item): HTMLElement {
    if (i.tipo === "aviso") {
      const p = el("p", "gw-aviso", i.texto);
      if (i.campo === "whatsapp" && fixos.privacidadeUrl) {
        p.appendChild(document.createTextNode(" "));
        p.appendChild(link("gw-aviso-link", TEXTOS.privacidade, fixos.privacidadeUrl));
      }
      return p;
    }
    return el("p", i.tipo === "loja" ? "gw-msg gw-loja" : "gw-msg gw-visita", i.texto);
  }

  function digitando(): HTMLElement {
    const d = el("p", "gw-msg gw-loja gw-digitando");
    d.setAttribute("aria-label", TEXTOS.digitando);
    for (let k = 0; k < 3; k++) d.appendChild(el("span", "gw-ponto"));
    return d;
  }

  const esperar = (ms: number): Promise<void> => new Promise((ok) => setTimeout(ok, ms));

  function fimQualificado(v: Vista, f: Final): void {
    const d = f.destino;
    if (d.tipo === "mensagem") {
      if (fixos.horario) depois.appendChild(el("p", "gw-dica", fixos.horario));
      return;
    }
    const caixa = el("div", "gw-cartao");
    if (d.tipo === "whatsapp" && f.resumo.length > 0) {
      const titulo = el("p", "gw-cartao-titulo");
      titulo.appendChild(icone(BALAO, "gw-i-zap"));
      titulo.appendChild(document.createTextNode(TEXTOS.cartao));
      caixa.appendChild(titulo);
      const resumo = el("div", "gw-resumo");
      for (const l of f.resumo) resumo.appendChild(el("p", "gw-resumo-linha", `${l.rotulo}: ${l.valor}`));
      caixa.appendChild(resumo);
    }
    const acao = link("gw-acao", d.tipo === "whatsapp" ? TEXTOS.botaoWhatsapp : TEXTOS.botaoGrupo, d.https);
    const bola = el("span", "gw-acao-bola");
    bola.appendChild(icone(BALAO, "gw-i-zap"));
    acao.insertBefore(bola, acao.firstChild);
    acao.addEventListener("click", (e) => acoes.destino(e));
    caixa.appendChild(acao);
    dicaAtual = el("p", "gw-dica");
    caixa.appendChild(dicaAtual);
    if (fixos.horario) caixa.appendChild(el("p", "gw-dica", fixos.horario));
    depois.appendChild(caixa);
    if (v.retorno) depois.appendChild(botao("gw-link", TEXTOS.comecarDeNovo, null)).addEventListener("click", () => acoes.recomecar());
  }

  function fimDesqualificado(v: Vista): void {
    const caixa = el("div", "gw-parou");
    if (v.saida && v.saida.url.indexOf("https://") === 0 && v.saida.label) {
      const a = link("gw-acao", v.saida.label, v.saida.url);
      a.appendChild(icone(SETA, "gw-i-seta"));
      caixa.appendChild(a);
    }
    caixa.appendChild(el("p", "gw-dica", TEXTOS.semPedir));
    const de = botao("gw-link", TEXTOS.comecarDeNovo, null);
    de.addEventListener("click", () => acoes.recomecar());
    caixa.appendChild(de);
    depois.appendChild(caixa);
  }

  function desenharDepois(v: Vista): void {
    depois.textContent = "";
    dicaAtual = null;
    const e = v.esperando;
    if (e.tipo === "opcoes") {
      const grupo = el("div", "gw-opcoes");
      for (const o of e.opcoes) {
        const b = botao("gw-opcao", o.text, null);
        b.addEventListener("click", () => acoes.escolher(o.id));
        grupo.appendChild(b);
      }
      depois.appendChild(grupo);
    } else if (v.fase === "enviando") depois.appendChild(digitando());
    else if (v.fase === "qualificado" && v.final) fimQualificado(v, v.final);
    else if (v.fase === "desqualificado") fimDesqualificado(v);
    else if (v.fase === "erro") {
      depois.appendChild(el("p", "gw-msg gw-loja", TEXTOS.falhou));
      if (v.podeTentar) depois.appendChild(botao("gw-link", TEXTOS.tentar, null)).addEventListener("click", () => acoes.tentar());
    }

    // Campo de texto: só quando um campo espera.
    if (e.tipo === "campo") {
      const t = TECLADO[e.field];
      entrada.classList.remove("gw-sem-campo");
      campo.disabled = false;
      enviar.disabled = false;
      campo.type = t.type;
      campo.setAttribute("inputmode", t.inputmode);
      campo.setAttribute("autocomplete", t.autocomplete);
      campo.setAttribute("autocapitalize", e.field === "nome" ? "words" : e.field === "texto" ? "sentences" : "off");
      campo.maxLength = t.max;
      campo.placeholder = TEXTOS.escreva;
      campo.setAttribute("aria-label", e.label);
      if (campoAtual !== e.no) campo.value = "";
      campoAtual = e.no;
      pular.hidden = !e.opcional;
    } else {
      campoAtual = "";
      campo.value = "";
      campo.disabled = true;
      enviar.disabled = true;
      pular.hidden = true;
      campo.type = "text";
      campo.placeholder = TEXTOS.entradaVazia;
      campo.removeAttribute("aria-label");
      entrada.classList.toggle("gw-sem-campo", e.tipo !== "opcoes");
    }
    erro.textContent = v.erro || "";
    rolar();
  }

  return {
    modo(m, lado) {
      raiz.className = `gw-modo-${m}${lado === "esquerda" ? " gw-esquerda" : ""}${m === "painel" || m === "tela" ? " gw-aberto" : ""}`;
      circulo.setAttribute("aria-label", m === "painel" ? TEXTOS.fecharChat : TEXTOS.abrirChat);
      circulo.setAttribute("aria-expanded", m === "painel" ? "true" : "false");
      if (m === "painel" || m === "tela") setTimeout(rolar, 0);
    },

    desenhar(v, animar) {
      sub.textContent = v.topo;
      barra.textContent = "";
      if (v.barra && v.barra.total > 1) {
        for (let k = 0; k < Math.min(v.barra.total, 12); k++) barra.appendChild(el("span", k < v.barra.cheios ? "gw-passo gw-cheio" : "gw-passo"));
      }

      const g = ++geracao;
      const continua = v.itens.length >= desenhados.length && desenhados.every((d, k) => mesmoItem(d, v.itens[k]));
      if (!continua) {
        mensagens.textContent = "";
        desenhados = [];
        animar = false;
      }
      const novos = v.itens.slice(desenhados.length);
      desenhados = v.itens.slice();
      depois.textContent = "";
      fila = fila.then(async () => {
        for (const i of novos) {
          if (g !== geracao) return;
          if (animar && i.tipo === "loja") {
            const d = digitando();
            mensagens.appendChild(d);
            rolar();
            await esperar(DIGITANDO_MS);
            d.remove();
            if (g !== geracao) return;
          }
          mensagens.appendChild(itemEl(i));
        }
        if (g === geracao) desenharDepois(v);
      });
    },

    dica(texto) {
      if (dicaAtual) dicaAtual.textContent = texto || "";
    },

    balao() {
      const r = balao.getBoundingClientRect();
      if (r.width > 0) return { largura: Math.ceil(r.width), altura: Math.ceil(r.height) };
      // Iframe ainda sem layout: estimativa (60 px do círculo, texto a ~8,5 px por letra).
      const texto = fixos.balaoTexto ? Math.min(260, 28 + fixos.balaoTexto.length * 8.5) + 10 : 0;
      return { largura: Math.ceil(60 + texto), altura: 60 };
    },

    rolar,

    focarCampo() {
      if (!campo.disabled) campo.focus();
    },

    hp: () => isca.value,
  };
}
```

- [ ] **Step 2: O CSS.** Trocar `apps/web/src/lib/chat/widget/conversa.css` inteiro por:

```css
/*
 * Conversa do chat do site (`/chat/c.css`). Desenho dos quadros `Main`, `Chat-parou`, `Chat-passou` e
 * `Chat-desktop` do mockup. Cor e letra da loja chegam por variável CSS, postas pelo `c.js` com
 * `style.setProperty` (a CSP do documento barra `<style>` inline e atributo `style=`).
 *
 * Modos (classe em `#gw-raiz`): `gw-modo-balao` (só o balão), `gw-modo-painel` (painel em cima do
 * botão redondo, computador), `gw-modo-tela` (celular, tela cheia), `gw-modo-inline` (encaixado na
 * página), `gw-modo-pagina` (aberto direto) e `gw-modo-oculto`.
 */
@font-face {
  font-family: "Lexend";
  font-weight: 100 900;
  font-display: swap;
  src: url(/fonts/bio/lexend/lexend-latin.woff2) format("woff2");
}

@font-face {
  font-family: "Manrope";
  font-weight: 200 800;
  font-display: swap;
  src: url(/fonts/bio/manrope/manrope-latin.woff2) format("woff2");
}

@font-face {
  font-family: "Jost";
  font-weight: 100 900;
  font-display: swap;
  src: url(/fonts/bio/jost/jost-latin.woff2) format("woff2");
}

:root {
  --gw-topo: #173f68;
  --gw-topo-texto: #ffffff;
  --gw-botoes: #e98b2b;
  --gw-botoes-texto: #142a44;
  --gw-respostas: #d6e6f6;
  --gw-respostas-texto: #142a44;
  --gw-letra: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --gw-fundo: #e9eae4;
  --gw-texto: #16304f;
  --gw-suave: #4a6285;
  --gw-sombra: 0 1px 1px rgb(16 36 60 / 0.13);
  --gw-espaco: 16px;
}

*,
*::before,
*::after {
  box-sizing: border-box;
}

[hidden] {
  display: none !important;
}

html,
body {
  height: 100%;
  margin: 0;
  background: transparent;
}

body {
  color: var(--gw-texto);
  font-family: var(--gw-letra);
  font-size: 15.5px;
  line-height: 1.42;
  -webkit-text-size-adjust: 100%;
  overflow: hidden;
}

button,
input,
a {
  font-family: inherit;
}

button:focus-visible,
a:focus-visible,
input:focus-visible {
  outline: 3px solid var(--gw-botoes);
  outline-offset: 2px;
}

.gw-escondido,
.gw-isca {
  position: absolute;
  left: -9999px;
  width: 1px;
  height: 1px;
  overflow: hidden;
}

.gw-icone {
  width: 22px;
  height: 22px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
  flex: none;
}

/* --- Modos ------------------------------------------------------------------------------------ */

#gw-raiz {
  height: 100%;
}

.gw-modo-oculto .gw-painel,
.gw-modo-oculto .gw-balao,
.gw-modo-balao .gw-painel,
.gw-modo-tela .gw-balao,
.gw-modo-inline .gw-balao,
.gw-modo-pagina .gw-balao,
.gw-modo-inline .gw-fechar,
.gw-modo-pagina .gw-fechar {
  display: none;
}

/* Balão: círculo com o texto ao lado, no canto do lado escolhido. */
.gw-balao {
  position: fixed;
  right: var(--gw-espaco);
  bottom: var(--gw-espaco);
  display: flex;
  align-items: center;
  gap: 10px;
  white-space: nowrap;
}

.gw-esquerda .gw-balao {
  right: auto;
  left: var(--gw-espaco);
  flex-direction: row-reverse;
}

.gw-balao-botao {
  display: grid;
  place-items: center;
  width: 60px;
  height: 60px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: var(--gw-botoes);
  color: var(--gw-botoes-texto);
  cursor: pointer;
  box-shadow: 0 14px 28px -12px rgb(150 74 0 / 0.7);
}

.gw-balao-botao .gw-icone {
  width: 26px;
  height: 26px;
}

.gw-balao-botao .gw-i-xis,
.gw-aberto .gw-balao-botao .gw-i-balao {
  display: none;
}

.gw-aberto .gw-balao-botao .gw-i-xis {
  display: block;
}

.gw-aberto .gw-balao-texto {
  display: none;
}

.gw-balao-texto {
  max-width: 260px;
  overflow: hidden;
  text-overflow: ellipsis;
  padding: 10px 14px;
  border: 0;
  border-radius: 14px;
  background: #ffffff;
  color: var(--gw-texto);
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: 0 8px 24px -12px rgb(2 12 26 / 0.45);
}

/* Painel do computador: acima do botão redondo. */
.gw-painel {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--gw-fundo);
}

.gw-modo-painel .gw-painel {
  position: fixed;
  right: var(--gw-espaco);
  bottom: calc(var(--gw-espaco) + 72px);
  width: 372px;
  max-width: calc(100% - 2 * var(--gw-espaco));
  height: calc(100% - 2 * var(--gw-espaco) - 72px);
  max-height: 560px;
  border-radius: 22px;
  box-shadow: 0 24px 48px -24px rgb(2 12 26 / 0.6), 0 0 0 1px rgb(23 63 104 / 0.1);
}

.gw-modo-painel.gw-esquerda .gw-painel {
  right: auto;
  left: var(--gw-espaco);
}

.gw-modo-painel .gw-i-voltar,
.gw-modo-tela .gw-i-menos {
  display: none;
}

/* Tela cheia, encaixado e aberto direto: o painel ocupa tudo. Aberto direto acompanha o teclado (`--gw-altura`). */
.gw-modo-tela .gw-painel,
.gw-modo-inline .gw-painel {
  height: 100%;
}

.gw-modo-pagina .gw-painel {
  height: var(--gw-altura, 100dvh);
  max-width: 640px;
  margin: 0 auto;
}

.gw-modo-pagina {
  background: var(--gw-fundo);
}

/* --- Topo ------------------------------------------------------------------------------------- */

.gw-topo {
  flex: none;
  background: var(--gw-topo);
  color: var(--gw-topo-texto);
}

.gw-topo-linha {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px 0 8px;
}

.gw-modo-inline .gw-topo-linha,
.gw-modo-pagina .gw-topo-linha {
  padding-left: 14px;
}

.gw-fechar {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: none;
  color: inherit;
  cursor: pointer;
}

.gw-modo-painel .gw-fechar {
  order: 3;
  margin-left: auto;
}

.gw-avatar {
  display: grid;
  place-items: center;
  flex: none;
  width: 38px;
  height: 38px;
  overflow: hidden;
  border-radius: 50%;
  background: var(--gw-botoes);
  color: var(--gw-botoes-texto);
  font-size: 15px;
  font-weight: 700;
}

.gw-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.gw-titulos {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.gw-nome {
  margin: 0;
  overflow: hidden;
  font-size: 16px;
  font-weight: 600;
  line-height: 1.25;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.gw-sub {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.3;
  opacity: 0.82;
}

.gw-barra {
  display: flex;
  gap: 4px;
  padding: 11px 14px 12px;
}

.gw-passo {
  flex: 1;
  height: 3px;
  border-radius: 3px;
  background: rgb(255 255 255 / 0.28);
}

.gw-cheio {
  background: var(--gw-botoes);
}

.gw-teste {
  flex: none;
  margin: 0;
  padding: 8px 14px;
  background: #fff3c4;
  color: #5c4400;
  font-size: 13px;
  text-align: center;
}

/* --- Mensagens -------------------------------------------------------------------------------- */

.gw-lista {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 12px 12px 14px;
}

.gw-mensagens,
.gw-depois {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.gw-msg {
  max-width: 84%;
  margin: 8px 0 0;
  padding: 7px 10px 8px 11px;
  border-radius: 12px;
  box-shadow: var(--gw-sombra);
  overflow-wrap: anywhere;
  white-space: pre-line;
}

.gw-msg:first-child {
  margin-top: 0;
}

.gw-loja {
  align-self: flex-start;
  background: #ffffff;
  border-top-left-radius: 0;
}

.gw-loja + .gw-loja {
  margin-top: 3px;
  border-top-left-radius: 12px;
}

.gw-visita {
  align-self: flex-end;
  padding: 7px 11px 8px 10px;
  background: var(--gw-respostas);
  color: var(--gw-respostas-texto);
  border-top-right-radius: 0;
}

.gw-aviso {
  align-self: center;
  max-width: 92%;
  margin: 8px 0 0;
  padding: 6px 12px;
  border-radius: 9px;
  background: #fbf0dc;
  color: #5c4a1e;
  font-size: 12.5px;
  line-height: 1.45;
  text-align: center;
}

.gw-aviso-link {
  color: inherit;
}

.gw-digitando {
  display: flex;
  gap: 4px;
  padding: 12px 14px;
}

.gw-ponto {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--gw-suave);
  opacity: 0.4;
  animation: gw-pisca 1s infinite;
}

.gw-ponto:nth-child(2) {
  animation-delay: 0.15s;
}

.gw-ponto:nth-child(3) {
  animation-delay: 0.3s;
}

@keyframes gw-pisca {
  50% {
    opacity: 1;
  }
}

.gw-opcoes {
  align-self: flex-start;
  display: grid;
  gap: 6px;
  width: 84%;
  margin-top: 6px;
}

.gw-opcao {
  min-height: 46px;
  padding: 10px 14px;
  border: 0;
  border-radius: 12px;
  background: #ffffff;
  color: var(--gw-topo);
  font-size: 15.5px;
  font-weight: 600;
  line-height: 1.3;
  text-align: center;
  cursor: pointer;
  box-shadow: var(--gw-sombra);
}

/* --- Fins ------------------------------------------------------------------------------------- */

.gw-cartao,
.gw-parou {
  display: grid;
  gap: 10px;
  margin-top: 10px;
}

.gw-cartao {
  padding: 12px;
  border-radius: 14px;
  background: #ffffff;
  box-shadow: var(--gw-sombra);
}

.gw-cartao-titulo {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  color: var(--gw-suave);
  font-size: 12.5px;
  font-weight: 600;
}

.gw-i-zap {
  width: 15px;
  height: 15px;
  stroke: #17783f;
}

.gw-resumo {
  padding: 10px 12px;
  border-radius: 10px;
  background: #f6f6f2;
  font-size: 13.5px;
  line-height: 1.5;
}

.gw-resumo-linha {
  margin: 0;
  overflow-wrap: anywhere;
}

.gw-acao {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 58px;
  padding: 12px 18px;
  border-radius: 16px;
  background: var(--gw-botoes);
  color: var(--gw-botoes-texto);
  font-size: 16.5px;
  font-weight: 700;
  line-height: 1.2;
  text-align: center;
  text-decoration: none;
  box-shadow: 0 14px 28px -16px rgb(150 74 0 / 0.7);
}

.gw-acao-bola {
  display: grid;
  place-items: center;
  flex: none;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  background: #ffffff;
}

.gw-acao-bola .gw-i-zap {
  width: 18px;
  height: 18px;
}

.gw-dica {
  margin: 0;
  color: var(--gw-suave);
  font-size: 13px;
  line-height: 1.45;
  text-align: center;
}

.gw-dica:empty {
  display: none;
}

.gw-link {
  justify-self: center;
  align-self: center;
  min-height: 44px;
  padding: 8px 14px;
  border: 0;
  background: none;
  color: var(--gw-topo);
  font-size: 14px;
  font-weight: 600;
  text-decoration: underline;
  cursor: pointer;
}

/* --- Entrada ---------------------------------------------------------------------------------- */

.gw-erro {
  flex: none;
  margin: 0;
  padding: 0 14px;
  color: #a1260d;
  font-size: 13px;
}

.gw-erro:not(:empty) {
  padding: 8px 14px 0;
  background: #f4f4ef;
}

.gw-entrada {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px 14px;
  padding-bottom: max(14px, env(safe-area-inset-bottom));
  border-top: 1px solid rgb(23 63 104 / 0.08);
  background: #f4f4ef;
}

.gw-sem-campo {
  display: none;
}

/* 16 px: abaixo disso o iOS dá zoom no campo e o painel sai do lugar. */
.gw-campo {
  flex: 1;
  min-width: 0;
  height: 46px;
  padding: 0 16px;
  border: 1.5px solid transparent;
  border-radius: 23px;
  background: #ecede7;
  color: var(--gw-texto);
  font-size: 16px;
  font-weight: 500;
}

.gw-campo:focus {
  border-color: var(--gw-topo);
  background: #ffffff;
  outline: none;
}

.gw-pular {
  flex: none;
  min-height: 46px;
  padding: 0 12px;
  border: 0;
  border-radius: 23px;
  background: none;
  color: var(--gw-topo);
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
}

.gw-enviar {
  display: grid;
  place-items: center;
  flex: none;
  width: 46px;
  height: 46px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: var(--gw-botoes);
  color: var(--gw-botoes-texto);
  cursor: pointer;
}

.gw-enviar:disabled {
  opacity: 0.55;
  cursor: default;
}

.gw-i-enviar {
  width: 21px;
  height: 21px;
}

@media (prefers-reduced-motion: reduce) {
  .gw-ponto {
    animation: none;
    opacity: 0.8;
  }
}
```

- [ ] **Step 3: Tipos e lint.** Em `apps/web`: `npx eslint src/lib/chat/widget/tela.ts`. Expected: sem saída. O `tsc` do projeto inteiro roda no gate (Task 8); aqui basta o editor sem erro em `tela.ts`.

- [ ] **Step 4: Commit.** `git add apps/web/src/lib/chat/widget/tela.ts apps/web/src/lib/chat/widget/conversa.css; git commit -m "feat(chat): conversation DOM and styles from the approved mockup"`

O pacote ainda não muda (o `conversa.ts` do PR 4 não importa a tela); o `chat:build` é da Task 7. Até lá o `pacote.test.ts` acusa o `c.css` diferente: é esperado entre as Tasks 5 e 7, não rode a suíte inteira no meio.

---

### Task 6: `conversa.ts` (a entrada)

**Files:**
- Modify (troca inteiro o esqueleto do PR 4): `apps/web/src/lib/chat/widget/conversa.ts`

**Interfaces:**
- Consumes: tudo das Tasks 1 a 5; `lerDoCarregador`, `origemLimpa`, `DaConversa` (`widget/mensagens.ts`, PR 4); `DadosDoChat`, `Aparencia`, `NoFim`, `Respostas` (`tipos.ts`); o documento do PR 4 (`#gw-dados`, `#gw-raiz`, script com `defer`).
- Produces: o comportamento do `c.js`, e as constantes `ESPERA_DO_OLA_MS`, `CONTAGEM_MS`, `ESPACO`, `PAINEL` (exportadas para o PR 6 ler os mesmos números, se quiser; o pacote é IIFE e não expõe nada).

O que a entrada faz, na ordem em que o código está:

1. **Lê `gw-dados` com tolerância.** Documento antigo com `c.js` novo pode acontecer por alguns minutos depois de um deploy (PR 4): `aparencia` e `balao` ganham o padrão do mockup no que faltar. `foto` só `https://`.
2. **Cor e letra por CSSOM.** `--gw-topo`, `--gw-botoes`, `--gw-respostas`, o texto sobre cada uma (`textoSobre`) e `--gw-letra`, com `style.setProperty` no `<html>`.
3. **Quem volta.** Conversa guardada desta aba e da mesma versão → continua de onde parou (com o fim qualificado guardado, mostra o botão sem chamar o servidor). Sem ela, `reconhecerRetorno` ligado e "já passou" com menos de 30 dias → `lembrado`. Conversa de teste não lê nem grava nada.
4. **Canal.** `criarCanal` com `fetch` de verdade e `setTimeout`. Token vencido (401) → grava a conversa e recarrega o documento uma vez por aba.
5. **Andar.** Cada ação da visita passa por `estado.ts`; resposta nova → `registrar` (sessão ou passo); chegou em `enviando` → `concluir`. Qualificado → grava "já passou", avisa `qualificado` ao carregador (uma vez por conversa, guardado em `avisou`) e começa a contagem (só celular, só `abrirWhatsappSozinho`, só com o chat na tela, só logo depois do `concluir`).
6. **Clique no botão do fim.** Embutido com carregador → cancela o clique e manda `whatsapp` (`sozinho: false`); aberto direto no celular → cancela e chama `abrirWhatsapp`; aberto direto no computador, ou embutido sem `ola` → não cancela, o `<a target="_blank">` abre sozinho. Nos três, `passo` com `evento: "whatsapp"` (uma vez por página) e, 1,5 s depois, `Não abriu? Toque no botão.`.
7. **Modo e tamanho.** `pagina` (direto), `inline`, `tela` (celular com `telaCheiaNoCelular`), `painel`, `balao`, `oculto`. Cada troca manda `tamanho` ao carregador: `balao` medido (com fallback por estimativa quando o iframe ainda não tem layout) mais `ESPACO` em volta; `painel` = `min(372 + 32, largura do ola)` × `560 + 12 + 60 + 32`; os outros `0 × 0`. Abrir sozinho depois de `abrirSozinhoSeg`, a não ser que a visita já tenha fechado nesta aba. Painel aberto continua aberto na página seguinte só no computador.
8. **Mensagens** (Review Focus 6). Só de `window.parent`, validadas por `lerDoCarregador`. Antes do `ola`, só o `ola` vale, e só com `event.origin` de verdade (`"null"` não). Depois, só da origem guardada. `pronto` com `"*"` e nada mais. Sem `ola` em 2 s: desenha como encaixado e não manda mensagem nenhuma (iframe posto à mão, ou a prévia do painel no PR 9). `pixel` com `lead: true` → `passo` com `evento: "pixel"`, uma vez.
9. **Teclado.** Aberto direto: `--gw-altura` acompanha `visualViewport.height` e a lista rola para o fim. Em qualquer modo: o campo ganhou foco → rola a lista 300 ms depois (o teclado já subiu).
10. **Saída da página.** `pagehide` → o que sobrou na fila sai por `sendBeacon`, e a conversa é gravada.

- [ ] **Step 1: A entrada.** Trocar `apps/web/src/lib/chat/widget/conversa.ts` inteiro por:

```ts
/**
 * Conversa (`/chat/c.js`): roda dentro do documento `/chat/<id>`, carregada com `defer`.
 *
 * Liga as peças: lê o bloco `gw-dados`, aplica cor e letra por CSSOM, anda no roteiro (`estado.ts`),
 * fala com as rotas (`api.ts`), lembra a conversa (`guardar.ts`), desenha (`tela.ts`) e conversa com o
 * carregador por `postMessage` (`mensagens.ts`, PR 4).
 *
 * Mensagens: só aceita de `window.parent`; o primeiro `ola` fixa `event.origin` como o site que embutiu
 * e toda mensagem seguinte tem de vir dele; `pronto` é a única que sai com "*" (não leva dado), todas
 * as outras vão só para a origem guardada. Aberto direto (fora de iframe): página inteira, sem mensagens.
 */
import type { Aparencia, DadosDoChat, NoFim, Respostas } from "../tipos";
import { abrirWhatsapp, ehCelular, ESPERA_DO_DEEP_MS } from "./abrir-whatsapp";
import { beaconDe, criarCanal, enviarPorFetch, type Visita } from "./api";
import {
  comecar,
  concluido,
  escolher,
  esperando,
  itensDaConversa,
  lembrado,
  preencher,
  progresso,
  pular,
  tentarDeNovo,
  textoDoTopo,
  textoSobre,
  type Estado,
} from "./estado";
import { armazem, esquecerConversa, gravarConversa, gravarPassou, lerConversa, lerPassou, podeRecarregar } from "./guardar";
import { lerDoCarregador, origemLimpa, type DaConversa } from "./mensagens";
import { criarTela, TEXTOS, type Modo, type Vista } from "./tela";

export const ESPERA_DO_OLA_MS = 2000;
export const CONTAGEM_MS = 3000;
/** Borda em volta do que a conversa desenha (a sombra precisa de espaço dentro do iframe). */
export const ESPACO = 16;
export const PAINEL = { largura: 372, altura: 560, vao: 12, botao: 60 };

const LETRAS: Record<Aparencia["letra"], string> = {
  sistema: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  lexend: '"Lexend", system-ui, -apple-system, "Segoe UI", sans-serif',
  manrope: '"Manrope", system-ui, -apple-system, "Segoe UI", sans-serif',
  jost: '"Jost", system-ui, -apple-system, "Segoe UI", sans-serif',
};

/** Cores do mockup, para documento antigo sem algum campo (o HTML fica em cache uns minutos depois de um deploy). */
const CORES = { topo: "#173f68", botoes: "#e98b2b", respostas: "#d6e6f6" };

function lerDados(): DadosDoChat | null {
  const bloco = document.getElementById("gw-dados");
  if (!bloco) return null;
  let d: DadosDoChat;
  try {
    d = JSON.parse(bloco.textContent || "") as DadosDoChat;
  } catch {
    return null;
  }
  if (!d || !d.roteiro || !Array.isArray(d.roteiro.nodes) || !Array.isArray(d.roteiro.edges) || typeof d.token !== "string") return null;
  const a = (d.aparencia || {}) as Partial<Aparencia>;
  const b = (a.balao || {}) as Partial<Aparencia["balao"]>;
  d.aparencia = {
    nome: a.nome || "",
    linha: typeof a.linha === "string" ? a.linha : "Atendimento",
    foto: typeof a.foto === "string" && a.foto.indexOf("https://") === 0 ? a.foto : null,
    cores: { ...CORES, ...(a.cores || {}) },
    letra: a.letra && LETRAS[a.letra] ? a.letra : "sistema",
    balao: {
      ligado: b.ligado !== false,
      texto: b.texto || "",
      lado: b.lado === "esquerda" ? "esquerda" : "direita",
      abrirSozinhoSeg: typeof b.abrirSozinhoSeg === "number" && b.abrirSozinhoSeg > 0 ? b.abrirSozinhoSeg : null,
      telaCheiaNoCelular: b.telaCheiaNoCelular !== false,
    },
  };
  return d;
}

/** Cor e letra da loja por CSSOM: a CSP barra `<style>` criado por código e atributo `style=`, não `setProperty`. */
function aplicarAparencia(a: Aparencia): void {
  const s = document.documentElement.style;
  const cores: Array<[string, string]> = [
    ["topo", a.cores.topo],
    ["botoes", a.cores.botoes],
    ["respostas", a.cores.respostas],
  ];
  for (const [nome, cor] of cores) {
    s.setProperty(`--gw-${nome}`, cor);
    s.setProperty(`--gw-${nome}-texto`, textoSobre(cor));
  }
  s.setProperty("--gw-letra", LETRAS[a.letra]);
}

function fimDoCaminho(e: Estado): NoFim | null {
  return e.andamento.tipo === "fim" ? e.andamento.no : null;
}

function iniciar(): void {
  const dados = lerDados();
  const raiz = document.getElementById("gw-raiz");
  if (!dados || !raiz) return;
  const flow = dados.roteiro;
  const ap = dados.aparencia;
  aplicarAparencia(ap);

  const direto = window.parent === window;
  const sessao = dados.teste ? null : armazem("sessionStorage");
  const local = dados.teste ? null : armazem("localStorage");
  const reduzido = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

  // --- O que a visita já fez ------------------------------------------------------------------
  const guardado = lerConversa(sessao, dados.chat, dados.versao);
  let estado: Estado;
  if (guardado) {
    estado = comecar(flow, guardado.respostas);
    if (guardado.final && estado.fase === "enviando") estado = { ...estado, fase: "qualificado", final: guardado.final };
  } else {
    const passou = dados.reconhecerRetorno ? lerPassou(local, dados.chat, Date.now()) : null;
    estado = passou ? lembrado(flow, passou) : comecar(flow);
  }
  let avisou = guardado ? guardado.avisou : estado.retorno;
  let pixelMarcado = guardado ? guardado.pixel : false;
  let fechou = guardado ? guardado.fechou : false;
  let aberto = false;
  let whatsappMarcado = false;

  // --- Quem embutiu ----------------------------------------------------------------------------
  /** Origem do site que embutiu. Só existe depois do `ola`. */
  let site: string | null = null;
  let celular = direto && ehCelular(navigator.userAgent);
  let inline = false;
  let largura = 0;
  let iniciado = false;

  const visita: Visita = {
    chat: dados.chat,
    token: dados.token,
    teste: dados.teste,
    origem: origemLimpa({ pagina: direto ? location.href : null, entrada: direto ? location.href : null, referrer: document.referrer }),
    contexto: null,
    site: null,
    hp: () => tela.hp(),
  };

  const enviar = (m: DaConversa): void => {
    if (site) window.parent.postMessage(m, site);
  };

  function salvar(): void {
    if (!sessao) return;
    gravarConversa(sessao, dados!.chat, {
      v: 1,
      versao: dados!.versao,
      respostas: estado.respostas,
      sessao: canal.sessao(),
      final: estado.retorno ? null : estado.final,
      avisou,
      pixel: pixelMarcado,
      fechou,
      aberto,
    });
  }

  const canal = criarCanal(
    visita,
    {
      enviar: enviarPorFetch(window.fetch.bind(window)),
      depois: (ms, f) => void setTimeout(f, ms),
      tokenVencido: () => {
        // Documento aberto há mais de 24 h: recarrega uma vez, a conversa volta do sessionStorage.
        if (podeRecarregar(sessao, dados.chat)) {
          salvar();
          location.reload();
        }
      },
      aoAbrirSessao: () => salvar(),
    },
    guardado ? guardado.sessao : null,
  );

  // --- Tela ------------------------------------------------------------------------------------
  const tela = criarTela(
    raiz,
    {
      nome: ap.nome || dados.loja,
      foto: ap.foto,
      teste: dados.teste,
      balaoTexto: ap.balao.texto,
      horario: dados.horario,
      privacidadeUrl: dados.privacidadeUrl,
    },
    {
      abrir: () => abrir(null),
      fechar,
      escolher: (opcao) => mudar(escolher(flow, estado, opcao), true),
      enviar: (texto) => mudar(preencher(flow, estado, texto), true),
      pular: () => mudar(pular(flow, estado), true),
      recomecar,
      tentar: () => mudar(tentarDeNovo(estado), true),
      destino: cliqueNoDestino,
      foco: () => setTimeout(() => tela.rolar(), 300),
    },
  );

  function vista(): Vista {
    const p = progresso(flow, estado);
    const fim = fimDoCaminho(estado);
    return {
      topo: textoDoTopo(ap.linha, flow, estado),
      barra: p ? { total: p.total, cheios: estado.fase === "qualificado" ? p.total : p.cheios } : null,
      itens: itensDaConversa(flow, estado),
      esperando: esperando(estado),
      erro: estado.erro,
      fase: estado.fase,
      final: estado.final,
      retorno: estado.retorno,
      saida: fim && fim.result === "desqualificado" && fim.exit ? fim.exit : null,
      podeTentar: !!fim && fim.result === "qualificado",
    };
  }

  function desenhar(animar: boolean): void {
    tela.desenhar(vista(), animar && !reduzido);
  }

  // --- Andar na conversa -----------------------------------------------------------------------
  function mudar(novo: Estado, daVisita: boolean): void {
    if (novo === estado) return;
    const antes = estado;
    estado = novo;
    salvar();
    desenhar(daVisita);
    if (estado.fase === "enviando" && antes.fase !== "enviando") void concluir();
    else if (estado.respostas !== antes.respostas && (estado.fase === "conversando" || estado.fase === "desqualificado")) {
      canal.registrar(estado.respostas);
    }
    if (daVisita && esperando(estado).tipo === "campo") setTimeout(() => tela.focarCampo(), 0);
  }

  async function concluir(): Promise<void> {
    const pedido: Respostas = estado.respostas;
    const c = await canal.concluir(pedido);
    if (estado.respostas !== pedido) return; // a visita recomeçou no meio
    mudar(concluido(flow, estado, c), false);
    const final = estado.final;
    if (estado.fase !== "qualificado" || !final) return;
    gravarPassou(local, dados!.chat, final, Date.now());
    avisarQualificado();
    contar();
  }

  function avisarQualificado(): void {
    const f = estado.final;
    if (avisou || !site || !f || estado.retorno) return;
    enviar({ girumoChat: 1, tipo: "qualificado", evento: f.evento, etiqueta: f.etiqueta, codigo: f.codigo, pixel: dados!.pixel });
    avisou = true;
    salvar();
  }

  function recomecar(): void {
    pararContagem();
    canal.reiniciar();
    esquecerConversa(sessao, dados!.chat);
    avisou = false;
    pixelMarcado = false;
    whatsappMarcado = false;
    mudar(comecar(flow), false);
  }

  // --- WhatsApp --------------------------------------------------------------------------------
  let contagem: ReturnType<typeof setTimeout> | null = null;

  function pararContagem(): void {
    if (contagem) clearTimeout(contagem);
    contagem = null;
  }

  function marcarWhatsapp(): void {
    if (whatsappMarcado || !canal.sessao()) return;
    whatsappMarcado = true;
    canal.evento("whatsapp", estado.respostas);
  }

  function depoisDeAbrir(): void {
    setTimeout(() => tela.dica(TEXTOS.naoAbriu), ESPERA_DO_DEEP_MS + 300);
  }

  /** Só no celular, só com `abrirWhatsappSozinho`, só com o chat na tela e só logo depois do `concluir`. */
  function contar(): void {
    const f = estado.final;
    if (!f || f.destino.tipo === "mensagem" || !celular || !dados!.abrirWhatsappSozinho) return;
    if (!direto && !inline && !aberto) return;
    if (!direto && !site) return; // embutido sem carregador: só o botão
    const destino = f.destino;
    tela.dica(TEXTOS.contagem);
    contagem = setTimeout(() => {
      contagem = null;
      if (estado.final !== f) return;
      if (site) enviar({ girumoChat: 1, tipo: "whatsapp", https: destino.https, deep: destino.deep, sozinho: true });
      else abrirWhatsapp({ https: destino.https, deep: destino.deep });
      marcarWhatsapp();
      depoisDeAbrir();
    }, CONTAGEM_MS);
  }

  function cliqueNoDestino(e: MouseEvent): void {
    const f = estado.final;
    if (!f || f.destino.tipo === "mensagem") return;
    pararContagem();
    const { https, deep } = f.destino;
    if (site) {
      // Embutido: quem navega é a página de cima (iframe de outra origem não abre esquema externo).
      e.preventDefault();
      enviar({ girumoChat: 1, tipo: "whatsapp", https, deep, sozinho: false });
    } else if (direto && celular) {
      e.preventDefault();
      abrirWhatsapp({ https, deep });
    }
    // Aberto direto no computador, ou embutido sem carregador respondendo: o `<a target="_blank">` abre sozinho.
    marcarWhatsapp();
    depoisDeAbrir();
  }

  // --- Abrir, fechar e tamanho -----------------------------------------------------------------
  function modo(): Modo {
    if (direto) return "pagina";
    if (inline) return "inline";
    if (aberto) return celular && ap.balao.telaCheiaNoCelular ? "tela" : "painel";
    return ap.balao.ligado ? "balao" : "oculto";
  }

  function aplicarModo(): void {
    const m = modo();
    tela.modo(m, ap.balao.lado);
    if (!site || m === "pagina") return;
    let l = 0;
    let a = 0;
    if (m === "balao") {
      const b = tela.balao();
      l = b.largura + 2 * ESPACO;
      a = b.altura + 2 * ESPACO;
    } else if (m === "painel") {
      l = Math.min(PAINEL.largura + 2 * ESPACO, largura || PAINEL.largura + 2 * ESPACO);
      a = PAINEL.altura + PAINEL.vao + PAINEL.botao + 2 * ESPACO;
    }
    enviar({ girumoChat: 1, tipo: "tamanho", modo: m, largura: l, altura: a, lado: ap.balao.lado });
  }

  function abrir(contexto: string | null): void {
    // O contexto do botão que abriu só vale antes da primeira resposta (vai no `sessao`).
    if (contexto && !canal.sessao()) visita.contexto = contexto;
    if (aberto || direto || inline) return;
    aberto = true;
    aplicarModo();
    salvar();
  }

  function fechar(): void {
    if (!aberto) return;
    aberto = false;
    fechou = true;
    pararContagem();
    aplicarModo();
    salvar();
  }

  /** Primeira vez que dá para desenhar: aberto direto na hora; embutido depois do `ola` (ou da espera). */
  function comecarTela(): void {
    if (iniciado) return;
    iniciado = true;
    aberto = !!guardado && guardado.aberto && !celular && !inline;
    aplicarModo();
    desenhar(false);
    if (estado.fase === "enviando") void concluir();
    else if (estado.fase === "qualificado") avisarQualificado();
    const seg = ap.balao.abrirSozinhoSeg;
    if (!direto && !inline && seg !== null && !fechou && !aberto) {
      setTimeout(() => {
        if (!fechou) abrir(null);
      }, seg * 1000);
    }
    if (document.fonts && site) void document.fonts.ready.then(() => modo() === "balao" && aplicarModo());
  }

  // --- Mensagens -------------------------------------------------------------------------------
  if (direto) {
    comecarTela();
    // Aberto direto no celular: a tela acompanha o teclado (`visualViewport`), e a última mensagem fica à vista.
    const vv = window.visualViewport;
    if (vv) {
      const ajustar = (): void => {
        document.documentElement.style.setProperty("--gw-altura", `${Math.round(vv.height)}px`);
        tela.rolar();
      };
      vv.addEventListener("resize", ajustar);
      ajustar();
    }
  } else {
    window.addEventListener("message", (e: MessageEvent) => {
      if (e.source !== window.parent) return;
      const m = lerDoCarregador(e.data);
      if (!m) return;
      if (site === null) {
        // Página de cima sem origem (sandbox, `data:`): não há para onde responder com endereço certo.
        if (m.tipo !== "ola" || !e.origin || e.origin === "null" || iniciado) return;
        site = e.origin;
        visita.site = site;
        visita.origem = m.origem;
        celular = m.celular;
        inline = m.inline;
        largura = m.largura;
        comecarTela();
        return;
      }
      if (e.origin !== site) return;
      if (m.tipo === "abrir") abrir(m.contexto);
      else if (m.tipo === "fechar") fechar();
      else if (m.tipo === "pixel" && m.lead && !pixelMarcado && canal.sessao() && estado.fase === "qualificado") {
        pixelMarcado = true;
        canal.evento("pixel", estado.respostas);
        salvar();
      }
    });
    // Sem carregador respondendo (alguém pôs o iframe à mão): desenha como encaixado, sem mensagens.
    setTimeout(() => {
      if (site === null && !iniciado) {
        inline = true;
        comecarTela();
      }
    }, ESPERA_DO_OLA_MS);
    // Antes do `ola` a conversa não sabe quem embutiu. `pronto` não leva dado e é a única mensagem com "*".
    window.parent.postMessage({ girumoChat: 1, tipo: "pronto" } as DaConversa, "*");
  }

  window.addEventListener("pagehide", () => {
    canal.despejar(beaconDe(navigator));
    salvar();
  });
}

iniciar();
```

- [ ] **Step 2: Lint.** Em `apps/web`: `npx eslint src/lib/chat/widget`. Expected: sem saída.

- [ ] **Step 3: Commit.** `git add apps/web/src/lib/chat/widget/conversa.ts; git commit -m "feat(chat): conversation entry wiring state, routes, storage and loader messages"`

---

### Task 7: Pacote, tamanho e prova no navegador

**Files:**
- Modify (gerados): `apps/web/public/chat/c.js`, `apps/web/public/chat/c.css`, `apps/web/src/lib/chat/widget/versao.gerada.ts`
- Temporário (não entra no git): `apps/web/.prova-pr5/servidor.ts`

**Interfaces:**
- Consumes: `npm run chat:build` / `chat:check` e `pacote.test.ts` (PR 4); `documentoDoChat` (PR 4) na prova.
- Produces: o `c.js` e o `c.css` que o documento serve, e a nova `VERSAO_DO_WIDGET`.

- [ ] **Step 1: Gerar.** Em `apps/web`: `npm run chat:build`. Expected (medido no rascunho deste plano, esbuild 0.28.1, com os fontes como estão acima; o `w.js` é o do PR 4 e não muda):

```text
public/chat/c.js  ~28800 bytes, ~10900 em gzip (teto 30720)
public/chat/c.css  ~8200 bytes, ~2400 em gzip
```

Uma letra diferente num texto muda o número e a versão: o que vale é ficar abaixo do teto com folga (o rascunho deu 35% do orçamento). `git status --short apps/web/public/chat apps/web/src/lib/chat/widget/versao.gerada.ts`. Expected: ` M` nos três (o `w.js` não aparece).

- [ ] **Step 2: O pacote e os testes do widget.** Em `apps/web`: `npx tsx --import ./src/test/server-only-shim.mjs --test "src/lib/chat/widget/pacote.test.ts" "src/lib/chat/widget/mensagens.test.ts" "src/lib/chat/navegador.test.ts"`. Expected: PASS. O teste "só entra no pacote o que é do navegador" confere que o `c.js` empacotou só arquivos de `src/lib/chat/` (no rascunho: `widget/{abrir-whatsapp,api,estado,guardar,mensagens,tela,conversa}.ts`, `motor.ts`, `campos.ts`, `tipos.ts`) mais `src/lib/pages/phone.ts`. Depois: `npm run chat:check`. Expected: código de saída 0.

Conferência rápida do que o pacote não pode ter (Review Focus 4): `Select-String -Path public/chat/c.js -Pattern "innerHTML","eval\(","new Function" -SimpleMatch`. Expected: nada.

- [ ] **Step 3: Prova no navegador, sem Supabase.** Um servidor de mentira na porta 4000 faz o papel do `www` (o documento de verdade, montado por `documentoDoChat`, com a CSP do PR 4; os gerados de `public/`; as três rotas respondendo e escrevendo no console o que receberam) e outro na 4001 faz o site do lojista (com o `w.js` esqueleto do PR 4). Criar `apps/web/.prova-pr5/servidor.ts` (fora do git: apagar no Step 5):

```ts
// Prova da conversa (PR 5) sem Supabase. NÃO COMMITAR: apagar a pasta .prova-pr5 no fim.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";

import { documentoDoChat } from "../src/lib/chat/documento";
import type { DadosDoChat } from "../src/lib/chat/tipos";

const CHAT = "gw_0000000000000000";
const PUBLICO = path.join(process.cwd(), "public");
const SITE = "http://localhost:4001";

const DADOS: DadosDoChat = {
  chat: CHAT,
  versao: 1,
  token: "prova",
  teste: false,
  loja: "Loja Exemplo",
  destino: "whatsapp",
  abrirWhatsappSozinho: true,
  reconhecerRetorno: true,
  horario: "Atendimento de segunda a sexta, das 9h às 18h.",
  pixel: true,
  privacidadeUrl: "https://loja-exemplo.com.br/privacidade",
  aparencia: {
    nome: "Loja Exemplo",
    linha: "Atendimento",
    foto: null,
    cores: { topo: "#173f68", botoes: "#e98b2b", respostas: "#d6e6f6" },
    letra: "lexend",
    balao: { ligado: true, texto: "Fale com a vendedora", lado: "direita", abrirSozinhoSeg: null, telaCheiaNoCelular: true },
  },
  roteiro: {
    v: 1,
    start: "m1",
    nodes: [
      { id: "m1", type: "mensagem", text: "Oi! Que bom que você veio." },
      { id: "n1", type: "campo", field: "nome", text: "Como posso te chamar?", label: "Nome" },
      {
        id: "p1",
        type: "pergunta",
        text: "Você compra pra quê, {nome}?",
        label: "Pra quê",
        options: [
          { id: "loja", text: "Tenho loja" },
          { id: "familia", text: "Pra família" },
        ],
      },
      { id: "w1", type: "campo", field: "whatsapp", text: "Qual o seu WhatsApp?", label: "WhatsApp" },
      { id: "e1", type: "campo", field: "email", text: "E o seu e-mail?", label: "E-mail", opcional: true },
      { id: "f1", type: "fim", result: "qualificado", name: "Quente", text: "Pronto, {nome}! Vou abrir o WhatsApp da vendedora.", tag: "quente", code: "AT-Q" },
      {
        id: "f2",
        type: "fim",
        result: "desqualificado",
        name: "Só pra família",
        text: "No varejo a loja atende pelo site.",
        exit: { label: "Ver a loja", url: "https://loja-exemplo.com.br" },
      },
    ],
    edges: [
      { from: "m1", out: "next", to: "n1" },
      { from: "n1", out: "next", to: "p1" },
      { from: "p1", out: "loja", to: "w1" },
      { from: "p1", out: "familia", to: "f2" },
      { from: "w1", out: "next", to: "e1" },
      { from: "e1", out: "next", to: "f1" },
    ],
  },
};

// A CSP do PR 4 (`cspDoChat`), com o site falso em http no frame-ancestors (o cspDoChat de verdade só aceita https).
const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: https://*.supabase.co",
  "font-src 'self'",
  "connect-src 'self'",
  `frame-ancestors 'self' ${SITE}`,
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

const TIPOS: Record<string, string> = { ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2" };

function arquivo(res: ServerResponse, caminho: string): void {
  const alvo = path.join(PUBLICO, path.normalize(caminho).replace(/^([/\\])+/, ""));
  if (!alvo.startsWith(PUBLICO)) return void res.writeHead(404).end();
  try {
    res.writeHead(200, { "content-type": TIPOS[path.extname(alvo)] ?? "application/octet-stream" }).end(readFileSync(alvo));
  } catch {
    res.writeHead(404).end();
  }
}

async function corpo(req: IncomingMessage): Promise<Record<string, unknown>> {
  let texto = "";
  for await (const parte of req) texto += parte;
  return JSON.parse(texto || "{}") as Record<string, unknown>;
}

const json = (res: ServerResponse, status: number, dado: unknown): void =>
  void res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(dado));

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost:4000");
  if (req.method === "POST" && url.pathname.startsWith("/api/chat/")) {
    const rota = url.pathname.slice("/api/chat/".length);
    const c = await corpo(req);
    console.log(`[${rota}] origin=${req.headers.origin} ${JSON.stringify(c)}`);
    if (rota === "sessao") return json(res, 200, { sessao: randomUUID(), evento: randomUUID(), estado: "aberta" });
    if (rota === "passo") return json(res, 200, { estado: "aberta" });
    const campos = c.campos as Record<string, string>;
    if (campos.w1 && campos.w1.replace(/\D/g, "").length < 10) return json(res, 422, { error: "campo", no: "w1", motivo: "curto" });
    return json(res, 200, {
      estado: "qualificado",
      evento: randomUUID(),
      etiqueta: "quente",
      codigo: "AT-Q",
      resumo: [
        { rotulo: "Nome", valor: campos.n1 },
        { rotulo: "Pra quê", valor: "Tenho loja" },
        { rotulo: "Código", valor: "AT-Q" },
      ],
      destino: { tipo: "whatsapp", https: "https://wa.me/5511900000000?text=Oi", deep: "whatsapp://send?phone=5511900000000&text=Oi" },
    });
  }
  if (url.pathname === `/chat/${CHAT}`) {
    return void res
      .writeHead(200, { "content-type": "text/html; charset=utf-8", "content-security-policy": CSP, "cache-control": "no-store" })
      .end(documentoDoChat(DADOS, "prova"));
  }
  return arquivo(res, url.pathname);
}).listen(4000, () => console.log("www de mentira: http://localhost:4000/chat/" + CHAT));

createServer((req, res) => {
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(`<!doctype html><html lang="pt-br"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Loja Exemplo</title></head>
<body><h1>Loja Exemplo</h1><p>Site do lojista de mentira.</p>
<script>addEventListener("message", (e) => console.log("da conversa", e.origin, JSON.stringify(e.data)));</script>
<script async src="http://localhost:4000/chat/w.js" data-girumo-chat="${CHAT}"></script></body></html>`);
}).listen(4001, () => console.log("site do lojista de mentira: " + SITE));
```

Rodar em `apps/web`: `npx tsx .prova-pr5/servidor.ts`. Abrir no Chrome com o DevTools aberto (Console mostrando violações de CSP):

1. **Aberto direto, computador:** `http://localhost:4000/chat/gw_0000000000000000`. Expected: página inteira, topo `Atendimento · pergunta 1 de 4`, mensagens com "digitando…" curto, nenhuma linha vermelha de CSP no Console. Nome `a` → `Não peguei o seu nome. Escreve de novo?`, e no terminal nenhum pedido. Nome `Ana` → `[sessao]` no terminal com `"campos":["n1"]` e **sem** `Ana`. `Tenho loja` → `[passo]` sem valor. Número `123` → frase do WhatsApp, nenhum pedido. `(11) 90000-0000` → o balão com o número (o aviso do número, com o link `Política de privacidade`, já estava logo abaixo da pergunta), depois a pergunta do e-mail com o aviso do e-mail e o botão `Pular`. `Pular` → balão `Pular`, `[concluir]` com `"e1":""` e os valores, e o fim: `Pronto, Ana! …`, o cartão `Vai assim pro WhatsApp da vendedora` com três linhas, o botão (que abre `wa.me` em aba nova) e o horário. Clique → `[passo]` com `"evento":"whatsapp"` e, 1,5 s depois, `Não abriu? Toque no botão.`.
2. **Quem volta:** recarregar a página. Expected: a conversa inteira no mesmo ponto, com o botão, sem pedido novo. Fechar a aba, abrir de novo o endereço: só o texto do fim e o botão (`reconhecerRetorno`), mais `Começar de novo`.
3. **Desqualificado:** `Começar de novo`, nome, `Pra família`. Expected: o texto do fim, o botão `Ver a loja` (aba nova), `Sem pedir o seu WhatsApp. Mudou de ideia? É só voltar aqui.`, `Começar de novo`, topo `Atendimento · conversa encerrada`; no terminal, `[sessao]` nova (`Começar de novo` abre outra sessão).
4. **Celular, aberto direto:** DevTools em modo dispositivo (iPhone), recarregar sem cache e refazer até o fim qualificado. Expected: `Abrindo o WhatsApp em 3 s…` e, 3 s depois, a página tenta `whatsapp://send…` (o Chrome do computador não abre; 1,2 s depois vai para `wa.me`). O campo do WhatsApp abre o teclado numérico (`type="tel"`), o de e-mail o de e-mail.
5. **Embutido:** `http://localhost:4001/` em aba anônima (sem a conversa guardada). Expected: o balão com `Fale com a vendedora` no canto direito; o Console da página mostra `pronto` e `tamanho` (modo `balao`); clicar → `tamanho` modo `painel` com `404 × 664` (ou a largura da janela, se menor), o painel de 372 px acima do botão redondo com o X. No Console (filtro: `da conversa`), a primeira mensagem é o `pronto` e todas chegam com a origem `http://localhost:4000`. A conferência de que só o `pronto` sai com `"*"` é no código (Review Focus 1). O esqueleto do PR 4 não conhece `whatsapp`: no fim qualificado o clique é cancelado e só aparece a mensagem `whatsapp` no Console (o PR 6 é que navega).

Se algum item não bater, corrigir o fonte, `npm run chat:build` e repetir o item.

- [ ] **Step 4: O que só aparelho de verdade mostra (anotar no PR; a prova formal é do PR 10).** Com o preview da Vercel não dá (sem Supabase no preview); fica para o PR 10, na piloto, num iPhone e num Android:
  - Navegador do Instagram e do Facebook (iOS e Android), chat embutido em tela cheia: o teclado não cobre o campo, a página não dá zoom ao tocar no campo, a última mensagem fica à vista enquanto digita.
  - Sem o WhatsApp instalado: o `https` abre em 1,2 s e o botão continua na tela.
  - Safari no computador, embutido: o clique no botão abre o WhatsApp Web numa aba nova (a aba é aberta pela página de cima depois da mensagem; ver "Dúvidas para o Igor").
  - Safari no iPhone com "Impedir rastreamento entre sites": a conversa continua de uma página para a outra do site (se o Safari negar o armazenamento no iframe, ela só recomeça; não pode quebrar).

- [ ] **Step 5: Apagar a prova e commitar os gerados.** `Remove-Item -Recurse -Force apps/web/.prova-pr5`; `git status --short` não mostra a pasta. Depois:

```powershell
git add apps/web/public/chat/c.js apps/web/public/chat/c.css apps/web/src/lib/chat/widget/versao.gerada.ts
git commit -m "chore(chat): rebuild the conversation bundle"
```

---

### Task 8: Gate, handoff, PR e fechamento

**Files:**
- Modify: `apps/web/system/NEXT.md`

- [ ] **Step 1: Handoff para o PR 6.** Em `apps/web/system/NEXT.md`, logo acima do bloco `HANDOFF` do PR 4 da série:

```markdown
## HANDOFF → Frontend+UI: chat do site, a conversa (PR 5 da série)

`/chat/c.js` e `/chat/c.css` têm a conversa de verdade (`src/lib/chat/widget/`). O que o carregador (PR 6) precisa saber:
- `tamanho`: `balao` e `painel` trazem largura e altura medidas, com 16 px de borda já dentro (encostar o iframe no canto: `right/left: 0; bottom: 0`). `tela`, `inline` e `oculto` vêm `0 × 0`: em `tela` o iframe ocupa a janela inteira e acompanha `visualViewport.height` da página (o teclado); em `inline` fica no tamanho do bloco; em `oculto` some. Limitar a altura do `painel` à altura da janela.
- Depois do `pronto`, o iframe precisa ter layout: esconder por tamanho 0 ou `visibility: hidden`, nunca `display: none` (a conversa mede o balão).
- `qualificado` chega uma vez por conversa; `pixel` deve voltar uma vez. `whatsapp` chega no clique (`sozinho: false`) e depois da contagem de 3 s (`sozinho: true`): chamar `abrirWhatsapp` de `widget/abrir-whatsapp.ts`.
- Sem `ola` em 2 s a conversa desenha como encaixada e não manda mais nada.
```

- [ ] **Step 2: Gate.** Na raiz do worktree, os comandos de "Verificação" do índice:

```powershell
npm --workspace apps/web test
npm --workspace apps/web exec tsc -- --noEmit --project tsconfig.json
npm --workspace apps/web exec tsc -- --noEmit --project tsconfig.e2e.json
npm --workspace apps/web run lint
npm --workspace apps/web run chat:check
powershell -ExecutionPolicy Bypass -File infra/scripts/verify-local.ps1
```

Expected: tudo verde; no `test`, os 39 testes novos (6 + 15 + 13 + 5) mais os de antes.

- [ ] **Step 3: Defasagem e push.** `git fetch origin main; git log HEAD..origin/main --oneline | Measure-Object -Line`. Mais de ~20 → `git rebase origin/main`, `npm run chat:build` (outro PR pode ter mexido no pacote), gate de novo. Depois `git push -u origin feat/chat-pr5-conversa`.

- [ ] **Step 4: Abrir o PR.**

```powershell
gh pr create --base main --head feat/chat-pr5-conversa --title "feat(chat): site chat conversation (c.js and c.css)" --body-file .pr5-body.md
```

Com `.pr5-body.md` (apagar depois):

```markdown
## What
The real conversation inside the `/chat/<id>` iframe: bubble, desktop panel, full screen on phones, inline and direct page; the flow runs in the browser with `andar()`; `sessao`/`passo` carry field ids only and `concluir` carries the values; disqualified end with exit button and "start over"; qualified end with the summary card, the WhatsApp button, the 3 s countdown (phones only, when enabled) and the deep link; `postMessage` with the loader.

## Why it is safe to review in isolation
Only `src/lib/chat/widget/` and the generated `public/chat/c.js`, `c.css` and `versao.gerada.ts` change. The loader (`w.js`) is still the PR 4 skeleton; nothing is installed on any store yet (`chat_enabled` stays off).

## Plan and spec
- Plan: `docs/superpowers/plans/2026-12-06-chat-do-site-pr5-conversa.md`
- Index: `docs/superpowers/plans/2026-12-06-chat-do-site-00-indice.md`

## Test plan
- [x] `estado`, `api`, `guardar`, `abrir-whatsapp` unit tests (39)
- [x] `pacote.test.ts` and `chat:check` (c.js about 11 KB gzip of the 30 KB budget)
- [x] Local browser check with a fake `www` and a fake store site (no CSP violations, no field values before `concluir`, messages only to the stored origin)
- [ ] Real devices (Instagram in-app browser keyboard, WhatsApp not installed): PR 10

🤖 Generated with [Claude Code](https://claude.com/claude-code)
```

- [ ] **Step 5: Revisar, CI verde, mergear, apagar a branch** (CLAUDE.md, "Regra de PR"), na mesma sessão. O índice não pede revisão de segurança dedicada no PR 5, mas o Review Focus 6 está aqui: conferir no diff que todo `postMessage` além do `pronto` usa a origem guardada e que nenhum valor de campo vai em `sessao`/`passo`.

- [ ] **Step 6: Card do quadro (prod).** Continua `em_construcao`; reescrever o `blocker`:

```sql
update public.board_features set blocker = 'PR 5 (conversa) em main; falta o carregador (PR 6) para instalar num site' where key = 'chat-do-site';
```

Se o quadro tiver função própria para o `blocker` em `main` (conferir em `docs/superpowers/specs/2026-08-12-quadro-scrumban-design.md`), usar a função em vez do `update`.

---

## Interface com os outros PRs

**Consome do PR 2 (núcleo):** `andar`, `comNome` (`motor.ts`); `validarCampo`, `TEXTO_DO_ERRO` (`campos.ts`); os tipos de `tipos.ts`, inclusive `NoCampo.opcional`. Assume a regra do índice: `campos[id] === ""` passa no `andar` só em campo `opcional`. Não usa `montarResumo`: o cartão mostra o `resumo` que o `concluir` devolve (é o mesmo texto que vai no WhatsApp, e o pacote fica menor). `navegador.test.ts` não muda: `tipos.ts`, `motor.ts` e `campos.ts` já estão na `DO_NAVEGADOR`.

**Consome do PR 3 (API):** as três rotas como o plano do PR 3 fixou: corpos estritos; `contexto` e `site` opcionais e anuláveis no `sessao`; `hp` até 200; `campos` como lista de ids em `sessao`/`passo` (pulado entra na lista) e `campos[id] = ""` no `concluir`; `token` no `concluir` só no teste; decisão pelo status (429 do middleware sem corpo das rotas); `422 { error: "campo", no, motivo }`; `destino` `{ tipo: "mensagem" }` mesmo com chat configurado para WhatsApp; `passo` de teste devolve sempre `aberta`.

**Consome do PR 4 (superfície):** `#gw-dados`, `#gw-raiz`, o script com `defer`; `lerDoCarregador`, `origemLimpa`, `DaConversa` (`widget/mensagens.ts`); o script de build e o `pacote.test.ts`, sem mudança.

**Entrega:**

| Nome | Arquivo | Quem consome |
|---|---|---|
| `planoDeAbertura`, `abrirWhatsapp`, `Abertura` (índice) e `CELULAR_RE`, `ehCelular`, `ESPERA_DO_DEEP_MS` | `widget/abrir-whatsapp.ts` | PR 6 (carregador) |
| Estado da conversa: `comecar`, `escolher`, `preencher`, `pular`, `concluido`, `itensDaConversa`, `esperando`, `progresso`, `textoDoTopo`, `textoSobre` e os tipos | `widget/estado.ts` | só este pacote; o PR 8 pode reusar |
| `criarCanal`, `corpoDaSessao`, `corpoDoPasso`, `corpoDoConcluir`, `lerConclusao`, `enviarPorFetch`, `beaconDe` | `widget/api.ts` | só este pacote |
| `TEXTOS`, `criarTela`, `Modo` | `widget/tela.ts` | só este pacote; o PR 9 lê `TEXTOS` se a prévia precisar dos mesmos textos |
| `ESPERA_DO_OLA_MS`, `CONTAGEM_MS`, `ESPACO`, `PAINEL` | `widget/conversa.ts` | PR 6 (os mesmos números de tamanho) |
| `sessionStorage["gw_conversa_<chat>"]`, `localStorage["gw_passou_<chat>"]`, `sessionStorage["gw_recarga_<chat>"]` | `widget/guardar.ts` | ninguém de fora; o PR 6 não deve usar essas chaves no site do cliente (são de outra origem de qualquer jeito) |

**O que quem consome precisa saber:**

- **PR 6 (carregador).** O que está no handoff da Task 8: `tamanho` com a borda de 16 px já dentro (encostar o iframe no canto), `0 × 0` em `tela`/`inline`/`oculto` (em `tela`, a janela inteira acompanhando `visualViewport` da página, porque o `visualViewport` de dentro do iframe não vê o teclado), iframe com layout depois do `pronto` (nunca `display: none`), `qualificado` uma vez, `pixel` de volta uma vez, `whatsapp` com `sozinho` e `abrirWhatsapp` de `abrir-whatsapp.ts`. Limitar a altura do painel à janela.
- **PR 8 (conversa de teste).** Com `teste: true` a conversa não lê nem grava `sessionStorage`/`localStorage`, mostra a faixa `Conversa de teste: nada é gravado.` e manda o `token` no `concluir`. O documento de teste aberto direto (o link do painel) é página inteira.
- **PR 9 (prévia no painel).** A prévia é o documento de teste dentro de um iframe do painel, sem carregador: sem `ola` a conversa espera 2 s e desenha como encaixada (painel inteiro, sem balão). Para mostrar o balão na prévia, o painel manda um `ola` igual ao do carregador (origem do painel, `inline: false`) e responde ao `tamanho`; a conversa então aceita `abrir` e `fechar` dessa origem.
- **PR 10 (prova).** A lista do Step 4 da Task 7.

### Desvios do índice

1. **Nenhum nome, arquivo ou assinatura do índice mudou.** `abrir-whatsapp.ts` tem exatamente o `Abertura`, `planoDeAbertura` e `abrirWhatsapp` do índice.
2. **`tamanho` em `tela`, `inline` e `oculto` vem `0 × 0`.** O índice não diz o que esses modos levam. Quem sabe o tamanho nesses três é o carregador (janela, bloco da página, nada).
3. **A contagem de 3 s vale também para o destino `grupo`.** O índice fala do WhatsApp; o link do grupo também abre o WhatsApp (pela tela de entrada do `/r/`).
4. **`passo` com `evento: "whatsapp"` também quando a contagem abre sozinha,** não só no clique: a coluna diz que a visita foi mandada ao WhatsApp.
5. **O cartão `Vai assim pro WhatsApp da vendedora` só no destino `whatsapp`.** No `grupo` o resumo não vai para ninguém; no `mensagem` só o texto do fim e o horário.
6. **`montarResumo` não entra no pacote.** O plano do PR 2 lista o PR 5 como consumidor; o cartão usa o `resumo` que o `concluir` devolve.
7. **`desqualificado` vindo do `concluir` vira a tela de erro**, não o fim desqualificado: só acontece com resposta forjada, e o texto do fim qualificado já não serve.
8. **Sem `ola` em 2 s, a conversa embutida desenha como encaixada** e não manda nada além do `pronto`. O índice não diz o que fazer sem carregador.
9. **Textos a mais** (o índice não tinha): os de "Constantes deste PR".
10. **A regra de `isMobileUa` é repetida em `CELULAR_RE`**, com teste que trava as duas iguais: `lib/links/` fica fora do pacote (PR 4).

### Conferido ao escrever este plano, e o que ficou por conferir

Rodou de verdade, num rascunho fora do git com `motor.ts` e `campos.ts` copiados do plano do PR 2 (com a regra do `opcional` do índice no `andar`) e `mensagens.ts` copiado do plano do PR 4: os 39 testes de `abrir-whatsapp`, `estado`, `api` e `guardar` (uma rodada, todos verdes); `tsc --noEmit` com o `tsconfig` do app sobre os arquivos do widget (inclusive `tela.ts` e `conversa.ts`); o ESLint do projeto sobre os mesmos arquivos (sem saída); o empacotamento com esbuild 0.28.1 nas opções do script do PR 4: `c.js` com 28.783 bytes e 10.898 em gzip, só ASCII, IIFE, sem `eval`, `new Function`, `innerHTML` ou `import(`; `c.css` com 8.227 bytes e 2.409 em gzip.

Não foi conferido: a tela num navegador (não havia navegador nesta máquina; a Task 7 faz isso); o servidor de prova da Task 7 (escrito contra a assinatura de `documentoDoChat` do índice, não rodou); o `pacote.test.ts` de verdade (o rascunho não estava em `src/lib/chat/`); o comportamento em aparelho de verdade (PR 10).

### Dúvidas para o Igor

1. **"Já passou" guarda o link do WhatsApp no aparelho da visita por 30 dias.** O link tem o resumo no texto (nome, respostas e, se ela deu, o e-mail). Fica no `localStorage` da origem do chat, só no aparelho dela, e só com `reconhecerRetorno` ligado. A alternativa é guardar só "passou em tal dia" e, na volta, mostrar só o texto do fim, sem o botão.
2. **Computador, chat embutido: quem abre a aba do WhatsApp Web é a página de cima,** depois da mensagem `whatsapp` (é o que o índice manda: "embutido cancela o clique"). Chrome e Firefox deixam, porque o clique no iframe conta como gesto para a página de cima; o Safari pode barrar como pop-up. Se barrar na prova do PR 10, a saída é não cancelar o clique no computador (o `<a target="_blank">` do iframe abre sozinho) e mandar ao carregador só o aviso para o pixel `Contact`, sem navegar.
3. **Abrir sozinho depois de N segundos vale também no celular,** em tela cheia. É escolha da loja (`abrirSozinhoSeg`), mas no celular cobre o site inteiro. Se preferir, só no computador.
4. **Painel aberto continua aberto na página seguinte** (só no computador, na mesma aba). No celular sempre volta fechado.
