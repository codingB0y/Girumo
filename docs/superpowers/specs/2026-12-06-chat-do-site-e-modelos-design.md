# Chat do site (pré-atendimento embutível) e modelos de página — análise e plano

**Data:** 06/12/2026 · **Status:** proposta, com mockup. Falta a aprovação do Igor; os planos por PR só
são escritos depois disso.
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
<script async src="https://app.girumo.com.br/chat/w.js" data-girumo-chat="gw_…"></script>
```

**Como funciona.** Duas peças:

- **Carregador** (`w.js`, pequeno, roda na página do cliente):
  - guarda a origem da visita (UTMs, `fbclid`, `gclid`, página de entrada, referrer) no
    `localStorage` do próprio site, porque a pessoa costuma entrar por uma página e abrir o chat em
    outra;
  - abre o chat de três jeitos: balão flutuante, encaixado numa `<div data-girumo-chat-inline>`, ou
    por qualquer botão com `data-girumo-chat-abrir` (com contexto opcional, ex.: nome do kit);
  - quando o chat avisa "qualificado", dispara `fbq('track','Lead')` **no pixel do site**, com o
    `event_id` da conversa, e emite o evento `girumo:lead` na página (para Google Ads, GTM etc.);
  - abre o WhatsApp da vendedora (a navegação precisa partir da página, não do iframe).
- **Conversa** (iframe servido pela Girumo em `/chat/<id>`): o visual do chat da Moda Kids, lendo
  o roteiro publicado. Por ser servido pela Girumo, as chamadas de API são da mesma origem e
  **não precisam de CORS**; quem pode embutir é controlado por `frame-ancestors` com a lista de
  domínios autorizados daquele chat.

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

- `chat_flows`: loja, id público `gw_…`, nome, `draft`/`published`/versão, estado, domínios
  autorizados, aparência, campanha que empresta o pixel.
- `chat_sessions`: uma linha por conversa iniciada: roteiro e versão, respostas de toque, origem
  (UTMs, `fbclid`, `fbc`, `fbp`, página de entrada, página do chat), contexto (kit), resultado
  (`aberta`/`qualificado`/`desqualificado`), bloco onde parou, etiqueta, motivo, clique no WhatsApp.
- `site_captures` ganha `source` (`site`/`chat`), `chat_session_id` e `email_hash`.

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
| Abriu o WhatsApp | `Contact` | — |

**Segurança da superfície pública.** Id público não é segredo; a proteção é: `frame-ancestors` por
chat, token assinado do roteiro (como o `render_context` das páginas), campo-isca, teto por IP e por
chat, corpo estrito e pequeno, reprocessamento no servidor. Nenhum IP ou user-agent guardado (vão ao
Meta na hora do CAPI e só). Rota nova precisa dos registros de sempre: `csp.ts`, `matcher` do
middleware, `next.config.ts`, `robots.ts`, política de acesso e `RATE_LIMITS`.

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
- Casamento por **e-mail em hash** com o Bling como segunda chave, se a medição mostrar pedidos sem
  origem cujo telefone não casou.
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
| 1 | 1 | Migração: `chat_flows`, `chat_sessions`, colunas em `site_captures`, RPC de conclusão, RLS, `apply-order`, baseline |
| 1 | 2 | Núcleo puro: tipos, schema, validação, motor, roteiros-modelo, com as regras e os testes do chat da piloto portados |
| 1 | 3 | API pública (`sessão`, `concluir`), stores, política de acesso, tetos, CAPI Lead |
| 1 | 4 | Superfície `/chat/<id>`: CSP com `frame-ancestors` por chat, middleware, headers, robots, componente da conversa |
| 1 | 5 | Carregador `w.js`: origem, três modos de abrir, mensagens com o iframe, pixel, WhatsApp |
| 1 | 6 | Painel: lista, criar por modelo, editor em lista, Aparência, Instalar |
| 1 | 7 | Painel: Conversas + números básicos; card no quadro; prova em produção |
| 2 | 8–11 | Núcleo de grafo comum · blocos `se` e `fim` na tela · árvore com saída livre · simulador |
| 3 | 12–14 | `chat_report` · tela de resultados · fonte na aba Anúncios e e-mail em hash |
| 4 | 15–18 | Seções novas e destino = chat · modelo Atendimento · modelo Loja · página na raiz do domínio |

Antes do PR 1: aprovação do mockup (link no topo) e das decisões abaixo; depois, os planos por PR.

## Decisões para o Igor (com a recomendação)

| Pergunta | Recomendação |
|---|---|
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
- **Site com CSP própria** precisa liberar `app.girumo.com.br`.
- **LGPD:** aviso dentro da conversa antes do número, com a política de privacidade da loja.
