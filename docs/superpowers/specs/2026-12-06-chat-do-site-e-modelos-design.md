# Chat do site (pré-atendimento embutível) e modelos de página — análise e plano

**Data:** 06/12/2026 · **Status:** aprovado pelo Igor em 06/12 (mockup e decisões), com um acréscimo: deep link
do WhatsApp no chat, igual ao dos grupos.
**Planos por PR (fase 1):** `docs/superpowers/plans/2026-12-06-chat-do-site-00-indice.md`. Onde este documento e o
índice divergirem em detalhe de implementação, vale o índice.
**Mockup (privado):** https://claude.ai/artifact/VjqM1gVtX4jE6Cu8BADB8d, 12 quadros: chat no site
(pergunta, desqualificado, qualificado, computador), lista e modelos, editor em lista, editor em árvore,
Aparência, Instalar, Conversas, Resultados, estrutura e regras.
**Loja-piloto:** Moda Kids do Sul (`076cafce-4aa6-4203-8b60-3b68228e886f`), site próprio em
`modakidsdosul.com.br` (Worker da Cloudflare, projeto fora deste repo).

## Pedido

1. O módulo de Páginas ter **modelos** iguais aos do site da Moda Kids do Sul: página principal,
   página de atendimento e o chat de pré-atendimento.
2. **Mais urgente:** o chat poder ser colocado **em qualquer site de cliente** e os leads dele serem
   rastreados: de qual anúncio vêm os leads e, cruzando com o Bling por telefone/e-mail, de qual
   anúncio vêm as vendas.
3. Poder montar o roteiro com mais perguntas, **em árvore**, e decidir por resposta se a pessoa é
   **qualificada ou desqualificada**. Desqualificado não conta como lead.

## O que já existe (medido no código em 06/12)

| Tema | O que há hoje | Onde |
|---|---|---|
| Origem do anúncio | Cadastro com UTMs, `fbclid`, `fbc`, `fbp` em `site_captures`; hierarquia campanha › conjunto › anúncio por `utm_campaign` › `utm_term` › `utm_content` | `20261010130000_funil_anuncios_tabelas.sql` |
| Funil por anúncio | `attribution_report` casa cadastro ↔ entrada no grupo ↔ pedido pela **chave de telefone** (`phone_key`, resolve o nono dígito); janela de venda de 90 dias | `20261010130100_funil_anuncios_relatorio.sql`, aba Resultados › Anúncios |
| Venda do Bling | Pedido do Bling vira `orders` e ganha origem "anúncio" pelo último cadastro da mesma chave (`ultimoCadastroDaChave`); o Purchase vai ao Meta com o `fbc`/`fbp` desse cadastro | `lib/bling/processar-pedido.ts`, `lib/stores/site-captures.ts` |
| E-mail | Não é guardado em texto. `bling_contacts.meta_hashes` tem o e-mail em hash (`em[]`) | `20261013120000_integracao_bling.sql` |
| Entrada de cadastro de site próprio | `POST /api/integracoes/cadastro`: **servidor a servidor**, chave secreta `gk_live_…`, sem CORS | `app/api/integracoes/cadastro/route.ts` |
| Pixel e CAPI | Configurados **por campanha** (`integracoes.meta`), não por loja. CAPI pronto em `lib/campaigns/meta-capi.ts`; o Bling escolhe o pixel com `escolherPixel` | `lib/bling/eventos-meta.ts` |
| Páginas | 5 modelos v3 em código (`evento-ao-vivo`, `promo-relampago`, `acesso-vip`, `lista-de-espera`, `vitrine`), 12 tipos de seção, formulário fixo nome + WhatsApp, destino obrigatório = grupo | `lib/pages/templates-v3.ts`, `lib/pages/sections.ts` |
| Domínio do lojista | Um subdomínio por loja; `/` é o link da bio, `/<slug>` é link de campanha, páginas só em `/p/<slug>` | `lib/custom-domains/host.ts` |
| Roteiro em blocos | Fluxos do Instagram: grafo `{nodes, edges}` com pergunta de escolhas, condição por campo, etiqueta; editor "passo a passo" + mapa só de leitura | `lib/ig/flow/*`, `components/painel/instagram/*` |

O que **não** existe:

- Nada que um navegador em site de terceiro consiga usar: toda superfície pública sai com
  `frame-ancestors 'none'` e `X-Frame-Options: DENY`, e nenhuma API pública tem CORS.
- Nenhum estado "qualificado/desqualificado" em lead ou cadastro.
- Nenhuma atribuição guardada do lado do visitante: os UTMs só chegam se o servidor do site mandar o
  `page_url` da hora do cadastro.
- Pergunta customizável em página; página cujo destino seja uma conversa; página na raiz do domínio.

## O chat da Moda Kids hoje (lido do site no ar)

`/atendimento` tem um chat com cara de WhatsApp (`/atendimento.js`, 26 KB, sem dependência):

1. Pede o **nome**.
2. Faz **5 perguntas** de toque (pra quê compra, idade que mais sai, verba do primeiro pedido, quem
   decide, quando). Três respostas **param** a conversa: "é pra minha família" (vai pro Instagram),
   "menos que o mínimo" e "só tô pesquisando" (vão pro grupo VIP).
3. Quem passa digita o **WhatsApp**. O número vai para `POST /api/atendimento` do próprio site com
   `event_id`, `page_url`, temperatura (`quente`/`morna`), uso e kit.
4. **Só então** dispara `fbq('track','Lead')` com o mesmo `event_id`, mostra o resumo que a vendedora
   vai receber e abre o WhatsApp dela em 3 s com o texto pronto e o código `AT-Q`/`AT-M`.

Ou seja: a regra "desqualificado não vira lead" já está provada nesse chat. Quem para nunca chega a
dar o número e nunca dispara Lead. O trabalho é transformar isso em produto: roteiro editável,
instalável em qualquer site, com os dados caindo no funil que a Girumo já tem.

Também vale notar: botões "Quero esse kit" abrem o chat com o kit anotado; quem já passou e volta
no mesmo celular vai direto pro WhatsApp; o site tem teste A/B de capa e contagem própria de eventos.

**Fonte do site.** O projeto é local na máquina do Igor, sem git. Para esta análise foi lida a versão
publicada (HTML, CSS e JS sem minificar, que é o próprio fonte da parte visual). Não foram lidos o
código do Worker (`/api/atendimento`, teste A/B), os testes e o documento de desenho da página.

## Proposta

### Fase 0 — rastrear o chat da piloto agora (sem código na Girumo)

No Worker do site, o `/api/atendimento` passa a chamar `POST /api/integracoes/cadastro` do mesmo
jeito que o `/api/lead` do grupo VIP já faz desde 15/10 (mesma chave `GIRUMO_KEY`, tiro único de 2 s,
falha não segura a visitante). Com isso, hoje mesmo:

- cada lead **qualificado** do chat entra em `site_captures` com o anúncio de origem;
- aparece em Resultados › Anúncios como cadastro;
- a venda dele no Bling é creditada ao anúncio (chave de telefone, 90 dias) e o Purchase vai ao
  Meta com `fbc`/`fbp`.

Conferir antes se o Worker já faz isso. Limite conhecido: o `page_url` é o da página do chat, então a
origem só vem se o anúncio aponta direto para `/atendimento` com os UTMs.

### Fase 1 — chat embutível (o urgente)

**Instalação.** Uma linha no site do cliente, de preferência em todas as páginas:

```html
<script async src="https://www.girumo.com.br/chat/w.js" data-girumo-chat="gw_…"></script>
```

O chat mora no `www`, nunca no `app.`: superfície com conteúdo de lojista não divide origem com a sessão do painel
(mesma regra do link da bio e do rastreio).

**Como funciona.** Duas peças:

- **Carregador** (`w.js`, pequeno, roda na página do cliente):
  - guarda a origem da visita (UTMs, `fbclid`, `gclid`, página de entrada, referrer) no
    `localStorage` do próprio site, porque a pessoa costuma entrar por uma página e abrir o chat em
    outra;
  - abre o chat de três jeitos: balão flutuante, encaixado numa `<div data-girumo-chat-inline>`, ou
    por qualquer botão com `data-girumo-chat-abrir` (com contexto opcional, ex.: nome do kit);
  - quando o chat avisa "qualificado", dispara `fbq('track','Lead')` **no pixel do site**, com o
    `event_id` da conversa, e emite o evento `girumo:lead` na página (para Google Ads, GTM etc.);
  - abre o WhatsApp da vendedora (a navegação precisa partir da página, não do iframe). No celular tenta primeiro
    o **deep link** `whatsapp://send?phone=…&text=…`, que abre o aplicativo direto; se a página continua visível
    depois de 1,2 s, cai no `https://wa.me/…`. O botão fica sempre na tela. É a mesma mecânica da tela de entrada
    dos grupos (`lib/campaigns/entry-page.ts`), pedida porque o link comum às vezes não abre o aplicativo.
- **Conversa** (iframe servido pela Girumo em `/chat/<id>`): o visual do chat da Moda Kids, lendo
  o roteiro publicado. Por ser servido pela Girumo, as chamadas de API são da mesma origem e
  **não precisam de CORS**; quem pode embutir é controlado por `frame-ancestors` com a lista de
  domínios autorizados daquele chat. O balão também é desenhado dentro do iframe: o carregador não
  busca configuração nenhuma, e em site não autorizado nada aparece. O documento não tem script nem
  estilo inline, então fica em cache na CDN.

**Roteiro.** Guardado como grafo no mesmo formato dos fluxos do Instagram (`{v, nodes, edges}`), já
pensando na árvore da fase 2. Blocos:

| Bloco | O que faz |
|---|---|
| `mensagem` | Fala da loja |
| `pergunta` | Texto + opções; cada opção é uma saída. Guarda a resposta num campo e tem um rótulo para o resumo |
| `campo` | A pessoa digita: `nome`, `whatsapp`, `email` ou `texto`, com validação |
| `se` | Desvia por valor de campo (ex.: quente = "essa semana" **e** verba alta ou tem loja) |
| `fim` | **Qualificado** (etiqueta, destino: WhatsApp com resumo, link de grupo ou URL) ou **desqualificado** (motivo, mensagem e saída alternativa: grupo VIP, Instagram, URL) |

Regras de publicação: todo caminho termina num `fim`; todo caminho até "qualificado" passa por um
campo `whatsapp`; sem ciclo; aviso quando um dado de contato é pedido num caminho que pode terminar
em "desqualificado".

Na fase 1 o painel edita o roteiro em **lista** (perguntas em ordem, e por opção: "segue" ou "para
aqui" com mensagem e saída). É exatamente o formato do chat da Moda Kids e já permite pôr mais
perguntas e desqualificar por resposta. A árvore vem na fase 2 sem mudança de banco.

**Motor.** Uma função pura `andar(roteiro, respostas)` sem dependência, usada no navegador e no
servidor. O servidor **refaz o caminho** com as respostas recebidas e decide o resultado; não confia
no que o navegador diz.

**Dados** (uma migração, nos dois bancos pelo CI):

- `chat_flows`: loja, id público `gw_…`, nome, rascunho, versão publicada, estado, domínios
  autorizados, aparência, ajustes (destino, deep link, pixel), campanha que empresta o pixel.
- `chat_flow_versions`: cada "Publicar" grava uma versão imutável do roteiro; a conversa guarda a
  versão que a visita viu.
- `chat_sessions`: uma linha por conversa iniciada: roteiro e versão, respostas de toque, origem
  (UTMs, `fbclid`, `fbc`, `fbp`, página de entrada, página do chat), contexto (kit), resultado
  (`aberta`/`qualificado`/`desqualificado`), bloco onde parou, etiqueta, motivo, clique no WhatsApp.
- `site_captures` ganha `source` (`site`/`chat`), `chat_session_id` e `email_hash`.
- **Duas chaves para casar com o pedido** (pedido do Igor em 06/12): o telefone dado no chat pode não ser o
  do pedido. O roteiro-modelo pede também o e-mail, depois do WhatsApp, num campo que dá para pular; e o
  funil passa a creditar o pedido do Bling ao cadastro com o mesmo telefone **ou** o mesmo e-mail (em hash,
  contra `bling_contacts.meta_hashes`). Muda `attribution_report`, `attribution_people` e a origem da venda
  do Bling (PR 11).
- `tenant_settings.chat_enabled`: liberação por loja, ligada pelo admin.

A conversa só vira linha em `chat_sessions` na **primeira resposta** (abrir o balão não grava nada), e
nome, número e e-mail só saem do navegador no fim qualificado. A conversa de teste não grava nada.

Regra central: **só o qualificado entra em `site_captures`**. Como o funil de anúncios, a origem da
venda do Bling e o `fbc`/`fbp` do Purchase já leem essa tabela, tudo isso passa a valer para o chat
sem mexer em nenhum relatório. O desqualificado fica só em `chat_sessions`, anônimo: respostas e
origem, sem nome e sem número. Assim ele não conta como lead, mas dá para ver **qual anúncio traz
gente desqualificada**.

**Eventos no Meta.**

| Situação | Navegador (pixel do site) | Servidor (CAPI pela Girumo) |
|---|---|---|
| Qualificado | `Lead` com o `event_id` da conversa | `Lead` com o mesmo `event_id` (dedup), telefone em hash, `fbc`/`fbp`, quando o chat tem campanha com pixel e token |
| Desqualificado | nada | nada |
| Abriu o WhatsApp | `Contact` | — (a conversa só carimba a hora do clique) |

**Segurança da superfície pública.** Id público não é segredo; a proteção é: `frame-ancestors` por
chat, token assinado do roteiro (como o `render_context` das páginas), campo-isca, teto por IP e por
chat, corpo estrito e pequeno, reprocessamento no servidor. Nenhum IP ou user-agent guardado (vão ao
Meta na hora do CAPI e só). Rota nova precisa dos registros de sempre: `csp.ts`, páginas públicas do
middleware, `next.config.ts` (o `/chat` é a única rota sem `X-Frame-Options`), `robots.ts`, 308 de `app.` para o
`www`, política de acesso e `RATE_LIMITS`.

**Painel** (nome proposto: **Chat do site**): lista de chats; criar a partir de um roteiro-modelo
("Pré-atendimento atacado", o da Moda Kids, e "Simples: nome e WhatsApp"); editar em lista;
Aparência; **Instalar** (linha de código, domínios autorizados, conversa de teste); **Conversas**
(quem qualificou, com respostas, etiqueta e anúncio).

**Prova da fase.** O site da piloto já tem teste A/B: rodar o chat da Girumo como variante contra o
chat próprio e comparar a taxa de quem passa. Um lead real tem de aparecer em Conversas e na aba
Anúncios, e uma venda do Bling tem de ser creditada ao anúncio.

### Fase 2 — construtor em árvore

- Mapa do roteiro como árvore, com "adicionar bloco em qualquer saída livre" (o que o Instagram
  ganhou no #636), edição do bloco ao clicar, lista de pendências antes de publicar.
- Bloco `se` na tela (regras de temperatura) e vários `fim` por roteiro.
- Simulador: a conversa de verdade rodando sobre o rascunho, ao lado do editor.
- Extrair o núcleo genérico de grafo do Instagram (`graph`, `layout`, `linearize`, mapa) para um
  módulo comum, com o Instagram reexportando. Só os ajudantes puros (cerca de 600 linhas, já
  testadas); o motor e os formulários do Instagram são presos às regras do Meta e não se aproveitam.
  Fazer quando não houver PR aberto no Instagram.

### Fase 3 — resultados do chat

- Função `chat_report(loja, de, até)`: por campanha › conjunto › anúncio, conversas iniciadas,
  desqualificados por motivo, qualificados por etiqueta, abriram o WhatsApp, compraram, vendido; e a
  queda por pergunta.
- Tela de Resultados do chat; filtro de fonte (grupo × chat) na aba Anúncios.
- Evento opcional de desqualificado para montar público de exclusão.

### Fase 4 — modelos de página

O visual é **portado do site da Moda Kids**, não redesenhado: cor, logo, textos e mídia viram
conteúdo editável.

- **Modelo "Atendimento"** (da `/atendimento`): capa com botão que abre o chat, vídeos, como
  funciona, kits com "Quero esse kit", provas, a loja, perguntas, chat. Pede seções novas (`videos`,
  `produtos`, `passos`, `chat`), capa sem formulário e página cujo **destino é um chat** (hoje o
  banco exige grupo).
- **Modelo "Loja"** (da página principal): capa, kits em destaque, vídeos, depoimentos, "confere
  antes de pagar", onde fica, perguntas. Sem carrinho, checkout e blog, que não são do módulo.
- **Domínio:** servir a página na raiz e em caminho próprio (`/atendimento`) no domínio do lojista,
  e aceitar o domínio principal (`www`), não só um subdomínio. Hoje a raiz é o link da bio e o
  caminho de um nível é link de campanha. É a parte mais pesada da fase e merece spec própria.

## Ordem dos PRs

| Fase | PR | Conteúdo |
|---|---|---|
| 0 | — | Worker da piloto chama o cadastro da Girumo; projeto do site num repositório privado |
| 1 | 1 | Migração: `chat_flows`, `chat_flow_versions`, `chat_sessions`, colunas em `site_captures`, `chat_enabled`, RPCs, RLS, `apply-order`, baseline |
| 1 | 2 | Núcleo puro: tipos, schema, motor, validação de publicação, resumo, roteiros-modelo, domínios, link do WhatsApp |
| 1 | 3 | API pública (`sessão`, `passo`, `concluir`), stores, token, política de acesso, tetos, CAPI Lead |
| 1 | 4 | Superfície `/chat/<id>`: documento, CSP com `frame-ancestors` por chat, middleware, headers, robots, pacote do widget |
| 1 | 5 | Conversa (`c.js`): tela do chat, fim qualificado e desqualificado, botão do WhatsApp |
| 1 | 6 | Carregador (`w.js`): origem, três modos de abrir, mensagens com o iframe, pixel, deep link |
| 1 | 7 | Painel: liberação, menu, API, lista, criar por modelo |
| 1 | 8 | Painel: editor em lista, publicar, conversa de teste |
| 1 | 9 | Painel: Aparência e Instalar |
| 1 | 10 | Painel: Conversas + números; card no quadro; prova em produção |
| 1 | 11 | E-mail como segunda chave: o pedido do Bling casa com o cadastro por telefone ou por e-mail |
| 2 | 12–15 | Núcleo de grafo comum · blocos `se` e `fim` na tela · árvore com saída livre · simulador |
| 3 | 16–18 | `chat_report` · tela de resultados · fonte na aba Anúncios |
| 4 | 19–22 | Seções novas e destino = chat · modelo Atendimento · modelo Loja · página na raiz do domínio |

Mockup e decisões aprovados em 06/12. A fase 1 tem um plano por PR (índice no topo); as fases 2 e 3 estão em
esboço no índice e ganham plano quando a fase 1 estiver em `main`; a fase 4 pede spec e mockup próprios.

## Decisões (aprovadas em 06/12)

| Pergunta | Decisão |
|---|---|
| Onde mora | `www.girumo.com.br`, nunca `app.` |
| Abrir o WhatsApp | Deep link no celular com queda para o `wa.me` em 1,2 s e botão sempre na tela, como nos grupos |
| E-mail | Segunda chave de casamento com o pedido, ao lado do telefone. Pedido depois do WhatsApp, dá para pular. Só em hash no banco; o texto vai no resumo do WhatsApp (em aberto: guardar em texto?) |
| Como embutir | Iframe + carregador. Isola o CSS do site do cliente e dispensa CORS |
| O que guardar do desqualificado | Só respostas e origem, sem nome e sem número |
| Onde entra o qualificado | Em `site_captures`, para reaproveitar funil, Bling e CAPI sem mexer neles |
| Pixel | Lead no pixel do próprio site + CAPI pela Girumo quando houver campanha com token |
| Editor da fase 1 | Lista com "para aqui" por opção; árvore na fase 2 |
| Modelos de página | Portar o visual da Moda Kids; exige o fonte num repositório |
| Nome | "Chat do site" ("Atendimento" já nomeia outra coisa no Instagram e no número do atendimento) |
| Cobrança | Começar como liberação por loja, só na piloto; preço depois da prova |

## Riscos e limites

- **Teclado no celular dentro de iframe**, principalmente no navegador interno do Instagram, de onde
  vem a maior parte do tráfego de anúncio. Provar em aparelho de verdade no PR 4, antes do resto.
- **Origem depende do carregador na página de entrada.** Instalado só na página do chat, a origem
  se perde quando a pessoa entra por outra página.
- **Casamento só por telefone** na fase 1: quem compra no Bling com outro número fica sem origem.
- **Nome de anúncio é texto.** Renomear campanha no Meta divide o histórico (limite já aceito no
  funil de anúncios). Guardar os ids do Meta fica para depois.
- **Lead em dobro:** se o destino do qualificado for um link `/r/` de campanha com "enviar no link"
  ligado, o Meta recebe dois Leads. A tela Instalar avisa.
- **Site com CSP própria** precisa liberar `www.girumo.com.br` em `script-src` e `frame-src`.
- **Deep link sem o aplicativo:** no iPhone o Safari mostra um aviso de endereço inválido antes de cair no link
  comum. É o mesmo comportamento da tela de entrada dos grupos, e dá para desligar por chat.
- **LGPD:** aviso dentro da conversa antes do número, com a política de privacidade da loja.

## Adendo (14/12/2026): evento `girumo:parou`

A página da loja também fica sabendo quando a visita chega num final de quem para (nó `fim` com
`result: "desqualificado"`), para a loja poder tirar essas pessoas dos anúncios.

- No `document`: `CustomEvent("girumo:parou", { detail: { fim: "<id do nó de fim>" } })`.
- No `dataLayer`, se existir: `{ event: "girumo_parou", girumo_fim: "<id do nó de fim>" }`.
- Só o id do fim (`/^[a-z0-9_]{1,24}$/`). Nenhum nome, telefone, e-mail, resposta, etiqueta, código, texto,
  sessão ou id de evento. Nenhuma chamada ao `fbq`: quem decide o que fazer é o site.
- Uma vez por conversa, na transição para o final de quem para. Conversa restaurada já nesse final não
  dispara de novo; recomeçar e parar de novo dispara (é outra conversa).
- Não dispara no modo de teste, na página do chat aberta direto (sem site por trás) nem para visita de
  retorno (mesmas condições de `avisarQualificado`).
- Mensagem iframe para página: `{ girumoChat: 1, tipo: "parou", fim }`, validada em `lerDaConversa` e sujeita
  às mesmas conferências de janela e origem das outras.

## Adendo (14/12/2026): contador "pergunta n de total"

O topo passa a contar o que a visita chama de pergunta, para bater com o texto do lojista ("São 5 perguntas").

- Só nó `pergunta` (resposta por toque) conta. Nó `campo` (nome, WhatsApp, e-mail) não conta.
- `total` = perguntas já respondidas + as que faltam no caminho mais **curto** até um fim `qualificado`, a
  partir do nó atual (contando o atual se for pergunta). Todas as saídas valem (opções e `se`). Se dali não se
  alcança fim qualificado, vale o caminho mais longo (só perguntas). Ciclo conta zero.
- O total pode subir quando a visita entra num desvio com pergunta a mais (de "3 de 5" para "4 de 6").
- Em nó `campo` o topo não mostra "pergunta n de total" (fica só a linha de apresentação); a barra segue, com
  respondidas/total.
- Finais ("tudo certo", "conversa encerrada"), visita de retorno (sem contador nem barra) e roteiro sem
  pergunta de toque (sem contador e sem barra): como antes.
