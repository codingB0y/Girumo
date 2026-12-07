# Chat do site — prompt para começar a implementação num chat novo

Cole o bloco "Prompt de início" inteiro na primeira mensagem de uma sessão nova do Claude Code (desktop), na pasta
`C:\Users\Igor\Desktop\HubFlow-platform`. Antes de colar, ajuste na própria janela: **modelo Opus 5.5, esforço
medium, fast mode desligado, conectores só Supabase** (menu + → Conectores). O prompt manda o Claude conferir isso e
parar se estiver diferente.

## Tudo o que a série usa

| O quê | Onde |
|---|---|
| Spec (pedido, o que já existe, fases, riscos) | `docs/superpowers/specs/2026-12-06-chat-do-site-e-modelos-design.md` |
| Índice (decisões, ordem, contrato entre PRs, regras comuns) | `docs/superpowers/plans/2026-12-06-chat-do-site-00-indice.md` |
| Planos da fase 1 (um por PR, 1 a 11) | `docs/superpowers/plans/2026-12-06-chat-do-site-pr*.md` |
| Fase 0 (Worker da piloto; sem código na Girumo) | `docs/superpowers/plans/2026-12-06-chat-do-site-fase-0-piloto.md` |
| Mockup navegável (privado, aprovado em 06/12) | https://claude.ai/artifact/VjqM1gVtX4jE6Cu8BADB8d |
| Fonte do mockup (fora do repo: tem o nome da loja-piloto) | artefato de slug `e8baea1c-dee6-447e-a8a0-91034b68fb92`, arquivos `project/*.dc.html` |
| Card do quadro (prod) | `chat-do-site` |

Ordem (detalhe no índice): **1** banco ∥ **2** núcleo puro → **3** API pública → dois trilhos em paralelo:
(**4** superfície → **5** conversa → **6** carregador) e (**7** painel → **8** editor → **9** Aparência e Instalar; os três em duas partes, um PR por parte)
→ **10** Conversas e prova. O **11** (e-mail como segunda chave do pedido) só depende do 1 e corre em paralelo.
Nenhuma loja ganha `chat_enabled` antes da prova do PR 10, e só a piloto.

---

## Prompt de início

```text
# Chat do site · execução da série de PRs (fase 1)

Você vai EXECUTAR planos já escritos e cruzados entre si. Não replaneje, não reabra brainstorming, não reescreva
a spec. Se algo num plano não bater com o código de main, pare, diga o que não bate e proponha a menor correção
(e anote no PR e na seção "Interface com os outros PRs" do plano).

## Referências
- Índice da série (decisões, ordem, contrato, regras): docs/superpowers/plans/2026-12-06-chat-do-site-00-indice.md
- Spec: docs/superpowers/specs/2026-12-06-chat-do-site-e-modelos-design.md
- Plano do PR da vez: docs/superpowers/plans/2026-12-06-chat-do-site-pr<N>-*.md (cada um termina com
  "Interface com os outros PRs": é o contrato com os vizinhos; "Desvios do índice" diz onde o plano mudou um nome)
- Mockup: https://claude.ai/artifact/VjqM1gVtX4jE6Cu8BADB8d. Fonte: artefato de slug
  e8baea1c-dee6-447e-a8a0-91034b68fb92 (mcp__claude-artifacts__list_files e read_file, arquivos project/*.dc.html),
  se o conector de artefatos estiver disponível; os planos já trazem os textos e a estrutura de cada tela. O mockup
  tem o nome da loja-piloto e dados de exemplo: NUNCA copie isso para o repo (é público); testes usam dado
  inventado ("Loja Exemplo", loja-exemplo.com.br, +5511900000000). O mockup mostra a linha de instalação com
  app.girumo.com.br em duas telas antigas: o certo é www.girumo.com.br (índice, decisão 1).

## Turno 1: só conferências, depois encerre o turno
1. mcp__ccd_connectors__session_connectors_status: só o Supabase ligado entre os conectores. Sobrou outro:
   desligue com set_session_connector_enabled (um por um) e encerre o turno.
2. mcp__ccd_session_mgmt__get_session self: confirme Opus 5.5 e esforço medium. Diferente: diga qual é e pare.
3. mcp__ccd_session_mgmt__list_sessions: avise se outra sessão estiver aberta nesta pasta (o HEAD do git é
   compartilhado; todo trabalho vai em worktree).
4. Confira em main o que já entrou: git fetch origin main; git log origin/main --oneline --grep "chat".
   E o card: select key, status, blocker from public.board_features where key = 'chat-do-site' (prod). Se o card
   não existe, ele é criado no PR 1 (índice, "Fechamento").
5. Confira que não há PR aberto mexendo nos mesmos arquivos de registro de rota pública (middleware.ts,
   next.config.ts, csp.ts, request-access-policy.ts): gh pr list --repo codingB0y/Girumo --state open.
6. Leia o índice inteiro e o plano do próximo PR. Responda com: o que da série já está em main, o próximo PR
   (ou os que podem ir em paralelo) e o checklist das tarefas dele. Pare.

## Turno 2 em diante: execução
- Skill obrigatória: superpowers:subagent-driven-development sobre o plano, um subagente por tarefa, revisão de
  conformidade com o índice e de qualidade entre tarefas. Paralelo só entre PRs com arquivos disjuntos e sem
  dependência: 1 com 2; depois do 3, o trilho 4 → 5 → 6 com o trilho 7 → 8 → 9 (a parte 1 do 9 precisa da parte 1
  do 8 e do pacote do widget dos PRs 5 e 6; atenção ao next.config.ts, que os PRs 4 e 9 tocam: quem mergear
  depois reconcilia). O PR 11 vai depois do 1, em paralelo com qualquer outro
  (é o segundo com migração; a baseline não muda, o plano explica por quê).
- Worktree por PR a partir de origin/main (EnterWorktree, nome = branch do plano). Nunca checkout -b no checkout
  principal. node_modules por DUAS junctions (raiz e apps/web), como em "Ambiente do worktree" do índice do
  Rastreio; npm ci só se o node_modules do checkout principal estiver vazio. Não existe .env.local com credencial
  de dev nesta máquina: o e2e e os *.integration.test.ts rodam no CI. Não tente "consertar" isso copiando segredo.
- Modelos por tarefa (parâmetro model do Agent; nunca haiku):
  - opus: banco e RPC (PR 1), motor e validação (PR 2), API pública (PR 3), superfície e CSP (PR 4), carregador
    (PR 6), funções do funil (PR 11) e toda revisão.
  - sonnet: telas do painel (PRs 7 a 10) e a tela da conversa (PR 5) quando o plano trouxer assinaturas e
    testes prontos.
- Banco: migração é aplicada pelo CI (migrate-dev no PR, migrate-prod no merge). NUNCA rode DDL à mão nem pelo
  MCP. A baseline segue o plano do PR 1; o job drift do CI confirma.
- Regras que mais mordem (CLAUDE.md e memória valem por inteiro): .eq('tenant_id') em toda query de tabela com
  tenant_id; nada do chat em app.girumo.com.br (só www); uma CSP só em /chat (a do handler), sem script nem estilo
  inline e sem atributo style= no documento; X-Frame-Options: DENY continua em todo o resto; sessao e passo nunca
  recebem valor de campo; o servidor refaz o caminho antes de gravar; número da vendedora só na resposta do
  concluir; nenhum IP ou user-agent gravado; os arquivos gerados do widget (public/chat/*.js, c.css,
  versao.gerada.ts) são commitados e conferidos por chat:check; antes do push,
  infra/scripts/verify-local.ps1 (os dois tsc e o build) porque lint e tsx --test não checam tipo; PowerShell 5.1
  (sem &&); conferir git diff --cached em chamada separada antes de commitar.
- Antes de escrever route handler, middleware ou next.config: ler o guia em apps/web/node_modules/next/dist/docs/
  (apps/web/AGENTS.md).
- Revisão de segurança (agente Security Engineer sobre git diff origin/main...HEAD) antes de mergear os PRs 1, 3,
  4, 6 e 11.
- Fechamento de CADA PR nesta sessão: revisar → CI verde → mergear (gh pr merge <N> --squash --delete-branch
  --repo codingB0y/Girumo) → apagar a branch → reescrever o blocker do card em prod e, quando o status mudar,
  select public.move_card('chat-do-site', '<status>', '<motivo>', '<PR #N>'). Se o classificador barrar merge
  ou SQL em prod, siga com o próximo PR e me entregue no fim os comandos em ordem.
- Depois do merge do PR 4 e de cada PR que mexe em /chat: conferir em produção com curl -sI que o documento sai
  com UMA Content-Security-Policy, sem X-Frame-Options e com o cache do índice (header duplicado só aparece na
  Vercel).
- no_ar_verificado só com a prova do plano do PR 10, colhida na hora, em aparelho de verdade (inclui o navegador
  do Instagram e o WhatsApp abrindo pelo deep link).
- Não leia o projeto inteiro. Abra só o que a tarefa cita.

## Ao fim de CADA tarefa (obrigatório)
1. mcp__ccd_session_mgmt__get_usage self.
2. Uma linha: "Contexto: X% · PR <N> · tarefa <k>/<total> concluída · commit <hash>".
3. Recomendação explícita: "continuar nesta sessão" ou "abrir sessão nova". Sessão nova quando X > 60%: escreva o
   prompt de continuação completo (o que está em main, worktrees e branches abertas, o próximo PR) e repita os
   blocos "Turno 1", "Turno 2" e "Ao fim de CADA tarefa" deste prompt.

## Ao encerrar a sessão
- Registro no grafo, em PowerShell (na raiz do checkout principal):
  .\tools\lightrag\.venv\Scripts\rag.exe insert "decisão: chat do site — <o que entrou nesta sessão: PRs, números, desvios do plano>" --source decisao-<AAAA-MM-DD>-chat-do-site
- "PRs que deixei abertos: #N (motivo)" — ou "nenhum".
- Próximo PR da série e o prompt de continuação.
```

---

## Prompt de continuação (quando a sessão anterior não deixou um)

```text
# Chat do site · continuação da série

Continue a execução da série "Chat do site" a partir do primeiro PR do índice que ainda não está em main.
Use exatamente as regras do prompt de início em
docs/superpowers/plans/2026-12-06-chat-do-site-prompts-sessao.md (leia o bloco "Prompt de início" inteiro e
siga os turnos dele: Turno 1 só conferências, depois execução).
```

---

## Fase 0 (pode ir antes, noutra conversa)

A fase 0 não é código da Girumo: é uma chamada a mais no Worker do site da piloto. O checklist está em
`docs/superpowers/plans/2026-12-06-chat-do-site-fase-0-piloto.md` e serve para a sessão que cuida daquele projeto.
