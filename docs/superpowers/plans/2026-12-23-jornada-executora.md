# Jornada — como uma sessão executora trabalha

> Vale para toda sessão que executa um PR da série. O pedido da sessão diz qual é o PR, a branch, o que ler, os moldes e as
> armadilhas dele; aqui está o que é igual para todas. Pedido e este arquivo se contradizem? Vale o pedido.

O Igor aprovou o plano em 24/12/2026 e mandou seguir até o fim. Execute: não replaneje nem mude a spec. Ninguém
acompanha a sessão em tempo real, então vá até o merge sem pedir confirmação (a autorização de merge automático está no
`CLAUDE.md`) e pare só nos casos de "Quando parar". Respostas em pt-BR, curtas. Código e commits em inglês.

## Ler pouco

Do índice (`2026-12-23-jornada-00-indice.md`), só as seções que o pedido nomeia, por faixa (`grep -n '^## \|^### '`), e
sempre "Global Constraints", "Review Focus" e "Fechamento de cada PR". Do arquivo de fichas, só a sua ficha e o contrato
do começo dele, se houver. Do código, só os moldes. Não abra o projeto inteiro. Antes de escrever rota, middleware ou
`next.config`, leia o guia em `apps/web/node_modules/next/dist/docs/`.

## Começar antes da dependência

O pedido diz em que branch está o que você precisa e ainda não entrou. Leia com `git fetch origin <branch>` e
`git show origin/<branch>:<arquivo>`; nunca faça branch nem merge a partir dela. Para testar, use uma cópia local sem commitar
ou um duplo com a assinatura do contrato. O PR só abre com **todas** as dependências na `main`, depois de
`git merge origin/main` e do gate refeito com as funções de verdade.

## Ambiente

- Só o repo Girumo. O `inicio.sh` do `CLAUDE.md` global mora num repo privado que a sessão não anexa: não tente. Rode `npm ci`
  na raiz e siga.
- Branch do pedido, a partir de `origin/main`.
- Só `gh api` (REST) funciona para o GitHub.
- Postgres 16 em `/usr/lib/postgresql/16/bin`, para provar SQL. Não roda como root: `setpriv --reuid=postgres
  --regid=postgres --init-groups --inh-caps=+dac_read_search --ambient-caps=+dac_read_search -- <comando>`. Pare o servidor no
  fim.
- Gate antes de cada push, da raiz: `npm test` · `npm run engine:test` · `npm --workspace apps/web exec tsc -- --noEmit
  --project tsconfig.json` e com `tsconfig.e2e.json` · `npm --workspace apps/web run lint` · `npm --workspace apps/web run
  build` · `npm --workspace apps/web run chat:check` se tocar na etiqueta · `npm --workspace apps/web run painel:check` se
  tocar em tela do painel.
- **E2e antes do PR:** `bash infra/e2e/na-nuvem.sh e2e/<o seu>.spec.ts`, com o mesmo banco, semente e build do CI. Rode os specs
  que você criou ou tocou, e os da tela que mudou. A primeira vez leva uns 4 minutos (o build já é o do gate); as outras, 30
  segundos com `SEM_BUILD=1`, quando só o spec mudou. `NOVO=1` monta o banco de novo. Sem argumento roda a integração
  (`*.integration.test.ts`) e a suíte inteira. Só o WebKit fica para o CI. Tela nova do painel precisa de linha em
  `e2e/conteudo-esperado.ts` e, com parte dinâmica na rota, também em `e2e/fixtures-dinamicas.ts`: sem ela o `e2e` reprova.

## Como executar

1. Lista de 3 a 8 tarefas a partir da ficha, uma por vez, em série. Teste antes do código: rode e **veja falhar**. Subagente
   para código, um de cada vez, no modelo que o pedido diz.
2. Commit por tarefa e `git push` depois de cada uma: o contêiner pode morrer no limite de uso. Suba cedo o que outra sessão
   espera (tipos, assinaturas, stores).
3. O contrato do índice (tabela, coluna, função, rota, tipo, texto) não muda: outros PRs já contam com ele. O código é
   diferente do que a ficha supõe? Faça a menor correção que preserve o contrato e anote no corpo do PR.
4. Com o código pronto, um subagente **novo**, no modelo de revisão que o pedido diz, revisa só `git diff origin/main...HEAD`
   com a ficha, o contrato, "Global Constraints" e "Review Focus". PR marcado `Seg` no índice tem mais um subagente novo, só
   de segurança, no mesmo diff. Corrija o que for real.
5. **Só então o PR.** Uma rodada de CI por PR.
   - Terminou antes de as dependências entrarem na `main`? Suba, relate e encerre o turno: a coordenadora chama. Deixe título e
     corpo do PR prontos num arquivo do scratchpad.
   - Na chamada: `git merge origin/main`, `tsc` e os testes do que você tocou, e abra. **Não refaça o gate inteiro**, o CI faz.
     Conflito que mudou o seu código: aí sim, o gate inteiro antes.
   - Vários PRs podem ficar abertos juntos: cada um monta o próprio banco no `e2e`.
   - Abra fora do draft (`gh api -X POST repos/codingB0y/Girumo/pulls/<N>/ccr/ready_for_review`), com o merge automático ligado
     (`gh api -X PUT repos/codingB0y/Girumo/pulls/<N>/ccr/auto_merge -f merge_method=squash`), inscreva-se no PR
     (`subscribe_pr_activity`) e encerre o turno. Não fique consultando o CI.
   - Check vermelho: causa raiz primeiro. No máximo um re-run por job. Nunca pular, desligar ou afrouxar teste.
6. Depois do merge: `migrate-prod` verde (se tem migração), a conferência em produção do pedido, só leitura, e o card.

## Migração

- Só pelo CI. Nunca DDL à mão, nem pelo MCP do Supabase.
- O `migrate-dev` registra o arquivo **pelo nome** na primeira rodada. Depois que o PR abre, mudar o mesmo arquivo não chega a
  dev: correção de SQL vai num arquivo novo, com data maior e linha própria no `apply-order.txt`.
- A linha do `apply-order.txt` vai **embaixo da marca do seu PR** (`# [T1]`, `# [M7]`…), nunca no fim do arquivo: assim dois PRs
  com migração abertos juntos não conflitam. Na baseline, só as chaves dos seus objetos, e `gerado_em` fica como está.
- `privilegio-definer.test.ts` só lê migração que já está no `apply-order.txt`, e quer `revoke … from public, anon,
  authenticated` escrito função por função: `revoke` em laço reprova. Rode com a sua linha no lugar antes de dizer que está
  pronto.
- Função nova em `public` nasce com `EXECUTE` para `authenticated`, e tabela nova nasce com privilégio para ele. Nem o `drift`
  nem o gatilho de `anon` pegam: revogue na mesma migração e prove num `infra/tests/jornada-*-check.sql`.
- **Baseline sem credencial de dev:** a sessão não consegue rodar `npm run schema:baseline`. Aplique a cadeia do
  `apply-order.txt` num Postgres local com os stubs do Supabase, leia
  `select kind || '|' || nome, sig from public.schema_signature()` **só dos objetos novos ou mudados** e acrescente essas chaves
  em `deploy/supabase/schema-baseline.json`. O job `drift` confirma; se reprovar, ele escreve qual objeto difere.
- `migrate-dev` com erro `28P01` quer dizer que o projeto de dev hibernou, e não que o seu diff está errado: relate e espere.

## Regras que não se quebram

- Repo público: nada de nome, endereço, foto, produto, telefone ou número da loja-piloto em código, teste, commit, print ou
  PR. Dado de teste inventado ("Loja Exemplo", `loja-exemplo.com.br`, `+5511900000001`; telefone com oito dígitos iguais a
  venda ignora de propósito). Vale desde o primeiro commit: refazer a branch não apaga nada, o commit antigo continua abrindo
  por quem tem o SHA. Leia `git diff --cached` antes de cada commit.
- **Página original de uma loja no ar só se lê, e só com o `semEnvio()` do `infra/scripts/comparar-modelo.mjs`.** Cada visita
  entra nas métricas e nos testes dela, e enviar um formulário cria cadastro falso. `route` sozinho não basta: ele não segura o
  `sendBeacon` de quem fecha a página. Nada que não seja GET ou HEAD, nenhum `/api/*` do próprio site, nada de terceiro (pixel,
  gtag, GTM, chat). Tela que vem depois de um envio: responda você mesma a chamada, com dado inventado (`fulfill`). Baixe uma vez
  para fora do repo e trabalhe na cópia.
- Loja com `journey_enabled = false` (ou `site_enabled = false`, nos modelos) não muda em nada.
- Nada da Jornada segura a resposta de `/r/`, bio, chat ou cadastro.
- Toda store com `.eq("tenant_id", …)`. A loja sai da sessão, nunca do corpo nem da URL. Nenhum dado pessoal, credencial ou
  custo em log, mensagem de erro, URL ou evento.
- Nenhuma mensagem de WhatsApp sai por aqui.
- Não ligue nada numa loja de verdade: quem liga é a coordenadora, com o OK do Igor quando precisa.
- Não edite `docs/superpowers`: o contrato é da coordenadora. Mudou o contrato? Pare e avise.

## Armadilhas que valem para todos

- Caminho novo de cron fora da lista exata de `classifyRequest` devolve 401 calado, com CI verde.
- `.select()` corta em 1.000 linhas sem erro: paginar com ordem estável. `numeric` pode chegar como texto pelo PostgREST.
- Cursor por data com empate pula linha: desempate por id, e avance só depois de gravar.
- `jsonb_agg` sem `order by` muda de ordem entre bancos.
- Função plpgsql pesada: `set jit = off` e `set plan_cache_mode = force_custom_plan` nela (medido: o JIT era 2/3 do tempo, e da
  sexta chamada em diante o plano genérico triplicava). O PostgREST corta em 8 s em produção.
- **Rota nova e passagem de bastão vão em `apps/web/system/jornada/<PR>.md`** (`V1.md`, `T2.md`…), com as seções "Contrato" e
  "Passagem", o que se aplicar. Nada no fim de `API_CONTRACTS.md` nem de `NEXT.md`: todos escreviam na mesma linha, e cada PR
  que entrava obrigava os outros a outra rodada de CI. Já escreveu lá? Mova antes de abrir.
- **Dois PRs verdes podem quebrar a `main` juntos:** cada um é testado com a `main` da hora em que subiu. Teste que confere "os
  modelos que existem" monta o próprio registro, senão cai quando outro modelo entra. E entrou na `main` um PR que mexe nos seus
  arquivos depois do seu último push? Junte a `main` de novo.
- Teste com hora: relógio parado (`t.mock.timers`), nunca janela de milissegundos nem espera de verdade.
- Tela: foto em 390, 768 e 1280 px, comparada com o quadro do mockup. O CSS do mockup vira classe do painel; os números dele
  são exemplo.

## Quando parar (relate e encerre)

- Código pronto e revisado, esperando dependência ou a vez.
- Falta uma decisão de desenho, ou a correção mudaria o contrato com outro PR.
- CI vermelho por causa de fora do seu diff, depois de um re-run.
- Merge ou SQL do card barrado pelo modo automático.
- Limite de uso da conta: a coordenadora retoma a sessão. Ao voltar: `git status`, `git merge origin/main`, push, seguir.

## Relatório

Por `mcp__claude-code-remote__send_message` para a sessão coordenadora (o id está no pedido), até 12 linhas: PR e commit de
merge, ou onde parou; checks e `migrate-prod`; desvios; card; pendências; o que os próximos PRs precisam saber; o que aprendeu
de durável; e o custo (`get_session` sem argumento, campo `usage.cost_usd`). Nada de dado da loja no relatório além de "bateu"
ou da diferença em porcentagem.
