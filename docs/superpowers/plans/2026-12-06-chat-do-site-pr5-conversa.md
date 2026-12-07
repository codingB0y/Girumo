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
