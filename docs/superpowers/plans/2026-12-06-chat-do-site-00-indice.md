# Chat do site — índice da série (plano de implementação)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O lojista cola uma linha no site dele e ganha um pré-atendimento com cara de WhatsApp: o chat faz as
perguntas do roteiro, para quem não serve (desqualificado, sem pedir contato) e entrega quem serve (qualificado) no
WhatsApp da vendedora com o resumo escrito. Só o qualificado vira cadastro com o anúncio de origem, dispara Lead no
Meta e cruza com os pedidos do Bling.

**Architecture:** Duas peças estáticas e um documento. O **carregador** (`/chat/w.js`) roda na página do cliente:
guarda a origem do anúncio, cria um iframe e conversa com ele por `postMessage`. O **documento** (`GET /chat/<id>`,
route handler que devolve HTML sem script nem estilo inline) traz o roteiro publicado e a **conversa** (`/chat/c.js`),
que desenha o balão e o chat dentro do iframe. Quem pode embutir é decidido por `frame-ancestors` com os sites
autorizados daquele chat. O roteiro é um grafo (`{v, start, nodes, edges}`); um motor puro `andar()` roda igual no
navegador e no servidor, e o servidor **refaz o caminho** antes de gravar. Três rotas públicas da mesma origem do
iframe (`/api/chat/sessao`, `/passo`, `/concluir`), sem CORS. O qualificado entra em `site_captures` por uma RPC, e o
funil de anúncios, a origem da venda do Bling e o Purchase passam a valer sem mexer em relatório nenhum.

**Tech Stack:** Next 15.5 (route handlers, middleware Edge), Supabase/Postgres (migração pelo CI, RPC `security
definer`), zod 4, `tsx --test` (node:test), esbuild (empacota o TypeScript do widget em dois arquivos commitados),
Playwright no e2e, Meta CAPI (`lib/campaigns/meta-capi.ts`).

**Spec:** `docs/superpowers/specs/2026-12-06-chat-do-site-e-modelos-design.md` (pedido, o que já existe, fases, riscos).
**Mockup (aprovado em 06/12, privado):** https://claude.ai/artifact/VjqM1gVtX4jE6Cu8BADB8d — slug
`e8baea1c-dee6-447e-a8a0-91034b68fb92`, 12 quadros em `project/*.dc.html`: `Main` (pergunta), `Chat-parou`,
`Chat-passou`, `Chat-desktop`, `Painel-lista`, `Editor-lista`, `Editor-arvore` (fase 2), `Aparencia`, `Instalar`,
`Conversas`, `Resultados` (fase 3), `Estrutura`. Vale a estrutura e os textos; o CSS vira classes do painel. O mockup
tem o nome da loja-piloto e números de exemplo: nada disso entra no repo como dado de teste.
**Card do quadro (prod):** `chat-do-site` (criar no PR 1, ver "Fechamento").
**Prompt para o chat de implementação:** `docs/superpowers/plans/2026-12-06-chat-do-site-prompts-sessao.md`.
**Fase 0 (sem código na Girumo):** `docs/superpowers/plans/2026-12-06-chat-do-site-fase-0-piloto.md`.

Este índice cobre a **fase 1** (PRs 1 a 11) com plano completo por PR. As fases 2 e 3 estão em esboço no fim e
ganham plano quando a fase 1 estiver em `main`. A fase 4 (modelos de página) pede spec e mockup próprios.

## Decisões de desenho (fechadas; o spec foi ajustado)

1. **Só no `www`.** Documento, carregador e conversa moram em `www.girumo.com.br`, nunca em `app.`: superfície com
   conteúdo de lojista não divide origem com a sessão do painel (mesma regra da bio e do rastreio,
   `lib/domain-redirects.ts`). `app.` e o apex respondem 308 para o `www`. A linha de instalação é
   `<script async src="https://www.girumo.com.br/chat/w.js" data-girumo-chat="gw_…"></script>`.
2. **Documento sem inline, com CSP própria.** `GET /chat/<id>` não tem `<script>` nem `<style>` inline: só
   `<link rel="stylesheet">`, `<script src defer>` e um bloco `application/json` (dado, não executa). Por isso não
   precisa de nonce e pode ficar em cache na CDN. A CSP sai do próprio handler (`cspDoChat` em
   `lib/security/csp.ts`), com `frame-ancestors` = sites autorizados do chat. O middleware não põe CSP em `/chat`, e o
   `next.config.ts` tira `/chat` da regra global (sem `X-Frame-Options`, sem CSP estática).
3. **Carregador sem configuração.** O `w.js` é um arquivo estático igual para todas as lojas. Ele não busca nada: cria
   o iframe e só mostra quando o iframe avisa `pronto`. Site não autorizado → o navegador bloqueia o iframe pelo
   `frame-ancestors` → nada aparece. Sem CORS e sem JSONP.
4. **O balão é desenhado dentro do iframe.** O carregador só muda tamanho e posição do iframe conforme o iframe pede.
   Assim o CSS do site do cliente não quebra o chat e o chat não mexe no site.
5. **Motor nos dois lados, servidor decide.** O navegador anda no roteiro com `andar()` para não esperar rede a cada
   toque. O servidor recebe as respostas, anda de novo no roteiro **da versão publicada que a visita viu** e decide o
   resultado. Nada do que o navegador afirma ("sou qualificado") é aceito.
6. **A sessão nasce na primeira resposta.** Abrir o balão não grava nada. Nome, número, e-mail e texto livre só saem
   do navegador no `concluir`, e só se o caminho termina num fim qualificado.
7. **Só o qualificado entra em `site_captures`.** Desqualificado e conversa largada ficam em `chat_sessions`, sem
   nome e sem número (CHECK no banco).
8. **Deep link do WhatsApp, igual ao dos grupos** (pedido do Igor em 06/12: "às vezes não abre o app"). No celular o
   chat tenta `whatsapp://send?phone=…&text=…` e, se a página continua visível depois de 1200 ms, cai no
   `https://wa.me/…`. O botão "Abrir o WhatsApp da vendedora" fica sempre na tela, com "Não abriu? Toque no botão.".
   Quem navega é a página de cima (o carregador), porque iframe de outra origem não consegue abrir esquema externo com
   segurança. É a mesma mecânica de `lib/campaigns/entry-page.ts` (tela de entrada do `/r/`). Detalhe em "Deep link".
9. **Conversa de teste não grava nada.** Com token de teste as rotas respondem sem criar linha e sem CAPI. Não existe
   coluna "é teste" para filtrar em relatório.
10. **E-mail é a segunda chave, e só em hash.** O telefone que a pessoa dá no chat pode não ser o do pedido (pedido
    do Igor em 06/12). Os roteiros-modelo pedem também o e-mail, logo depois do WhatsApp, num campo que dá para pular
    (`opcional`): quem não quer dar o e-mail continua sendo lead. O servidor guarda `sha256` do e-mail normalizado
    (`trim` + minúsculas, o mesmo de `emailsNormalizados` em `lib/meta/dados-do-cliente.ts`) em
    `site_captures.email_hash`: é o formato do `em` do Meta e de `bling_contacts.meta_hashes.em`. O texto do e-mail
    vai para a vendedora dentro do resumo do WhatsApp e não fica no banco. (Decisão em aberto nº 2.) Detalhe em
    "E-mail e segunda chave".
11. **Destino é do chat; etiqueta e código são do fim.** Para onde vai quem passa (WhatsApp com resumo, grupo de
    campanha ou só agradecer) mora em `chat_flows.settings`. Cada `fim` qualificado tem a própria etiqueta (`quente`)
    e o próprio código (`AT-Q`).
12. **Roteiro tem versão; aparência e ajustes não.** "Publicar alterações" grava uma versão imutável do roteiro
    (`chat_flow_versions`); a sessão guarda a versão. Aparência, destino, sites autorizados e pixel valem ao salvar
    (em até 5 minutos, pelo cache).
13. **Liberação por loja.** Coluna `tenant_settings.chat_enabled`, ligada pelo admin, como o Rastreio. Sem ela o item
    não aparece no menu e o documento responde 404.
14. **Widget em TypeScript, empacotado e commitado.** Fonte em `apps/web/src/lib/chat/widget/`; `npm run chat:build`
    gera `public/chat/w.js`, `public/chat/c.js`, `public/chat/c.css` e `versao.gerada.ts`. Os gerados entram no git
    (o build da Vercel não ganha dependência nova) e um teste refaz o pacote e compara byte a byte, no molde do
    `brand:check`.
15. **"Instalado" vem das conversas.** Fase 1 não grava nada no carregamento da página. A tela Instalar mostra, por
    site autorizado, a última conversa recebida dali (`chat_sessions.embed_origin`).
16. **Abrir direto.** `https://www.girumo.com.br/chat/<id>` aberto fora de iframe mostra a conversa em página
    inteira. É o que a "conversa de teste" usa. Como link de anúncio fica para depois (sem pixel do site, só CAPI).
17. **O pedido casa com o cadastro por telefone ou por e-mail (PR 11).** Hoje a regra do funil é "o último cadastro
    da pessoa antes do evento", e pessoa é só `phone_key`. Passa a ser a mesma `phone_key` **ou** o `email_hash` do
    cadastro entre os e-mails em hash do contato do Bling daquele pedido. Vale nos três lugares que aplicam a regra:
    `attribution_report`, `attribution_people` e a origem da venda do Bling (que também dá o `fbc`/`fbp` do
    Purchase). Entrada em grupo continua só por telefone (`leads` não tem e-mail). O relatório diz por qual chave
    cada venda casou.

## Ordem e dependências

| PR | Plano | Branch | Depende de | Entrega |
|---|---|---|---|---|
| 1 | `…-pr1-banco.md` | `feat/chat-pr1-banco` | — | Migração: 3 tabelas, colunas em `site_captures`, `chat_enabled`, 2 RPCs, RLS, `apply-order`, baseline |
| 2 | `…-pr2-nucleo.md` | `feat/chat-pr2-nucleo` | — | Tipos, schema, motor, validação de publicação, resumo, modelos, domínios, link do WhatsApp |
| 3 | `…-pr3-api.md` | `feat/chat-pr3-api` | 1, 2 | Stores, token, `/api/chat/{sessao,passo,concluir}`, política de acesso, tetos, CAPI Lead |
| 4 | `…-pr4-superficie.md` | `feat/chat-pr4-superficie` | 2, 3 | `GET /chat/<id>`, CSP com `frame-ancestors`, middleware, headers, robots, 308, pacote do widget (esqueleto) |
| 5 | `…-pr5-conversa.md` | `feat/chat-pr5-conversa` | 4 | `c.js` + `c.css`: estado, tela do chat, chamadas às 3 rotas, fim qualificado e desqualificado |
| 6 | `…-pr6-carregador.md` | `feat/chat-pr6-carregador` | 5 | `w.js`: origem, balão/inline/botão, mensagens, pixel, deep link do WhatsApp |
| 7 | `…-pr7-painel.md` (duas partes, cada uma um PR) | `feat/chat-pr7-painel-p1` e `-p2` | 1, 2, 3 | Parte 1: liberação, store e API do painel. Parte 2: menu, lista, criar por modelo e a casca do editor com as quatro abas |
| 8 | `…-pr8-editor.md` (duas partes, cada uma um PR) | `feat/chat-pr8-editor-p1` e `-p2` | 7 | Editor em lista, pendências, publicar, conversa de teste |
| 9 | `…-pr9-aparencia-instalar.md` (duas partes, cada uma um PR) | `feat/chat-pr9-aparencia-instalar-p1` e `-p2` | 7, 8 parte 1 (rota `teste`), 5 e 6 (pacote do widget) | Parte 1: aba Aparência com prévia ao vivo (mensagem `aparencia`). Parte 2: aba Instalar |
| 10 | `…-pr10-conversas-e-prova.md` | `feat/chat-pr10-conversas` | 3, 7 (prova: todos) | Aba Conversas, números da lista, planilha, card, prova em produção |
| 11 | `…-pr11-segunda-chave.md` | `feat/chat-pr11-segunda-chave` | 1 | E-mail como segunda chave: `attribution_report`, `attribution_people`, origem da venda do Bling e `fbc`/`fbp` do Purchase |

Ondas: **1 ∥ 2** → **3** → (**4 → 5 → 6**) **∥** (**7 → 8 → 9**) → **10**. Os PRs 7, 8 e 9 têm duas partes cada (um PR
por parte). A parte 1 do 9 precisa da rota `teste` (parte 1 do 8) e mexe em `widget/conversa.ts` e
`widget/mensagens.ts` (mensagem nova `aparencia`, só em modo teste e só vinda do painel): entra depois do 5 e do 6,
e quem mergear por último roda `chat:build` de novo. A parte 2 do 8 e a parte 1 do 9 têm arquivos disjuntos.
`next.config.ts` é tocado pelo 4 (`headers()`/`redirects()`) e pelo 9 (`frame-src` do painel): quem mergear depois
reconcilia. O **11** sai logo depois do **1** e corre em paralelo com todo o resto: só mexe nas funções do funil, em
`lib/stores/site-captures.ts`, em `lib/bling` e na aba Anúncios (é o segundo PR com migração; a baseline não muda,
porque o drift não olha corpo de função nem índice).

Base sempre `main`. Um PR por plano, menos o 7, o 8 e o 9, que os planos dividiram em duas partes (a segunda depende
da primeira; os PRs 8, 9 e 10 dependem da segunda parte do 7). Nenhum PR liga `chat_enabled` em loja nenhuma: isso é o último passo da prova
(PR 10), na piloto.

## Contrato entre os PRs

Nenhum plano inventa nome que está aqui. Se o código de `main` obrigar a mudar um nome, mude no plano, no código e
neste índice no mesmo PR, e anote em "Interface com os outros PRs".

### Tipos — `apps/web/src/lib/chat/tipos.ts` (PR 2)

Arquivo puro (sem `server-only`, sem import de fora de `lib/chat`): entra no pacote do navegador.

```ts
export type Opcao = { id: string; text: string };

export type NoMensagem = { id: string; type: "mensagem"; text: string };
export type NoPergunta = { id: string; type: "pergunta"; text: string; label: string; options: Opcao[] };
export type TipoDeCampo = "nome" | "whatsapp" | "email" | "texto";
/** `opcional`: a pessoa pode pular (botão "Pular"). Nunca em campo `whatsapp`. */
export type NoCampo = { id: string; type: "campo"; field: TipoDeCampo; text: string; label: string; opcional?: boolean };
/** A resposta da pergunta `node` é uma das opções `in`. */
export type Teste = { node: string; in: string[] };
/** E de OUs: todo grupo de `all` precisa de pelo menos um `any` verdadeiro. */
export type Condicao = { all: { any: Teste[] }[] };
export type NoSe = { id: string; type: "se"; when: Condicao };
export type SaidaDoFim = { label: string; url: string };
export type NoFim = {
  id: string;
  type: "fim";
  result: "qualificado" | "desqualificado";
  /** Nome interno. No desqualificado é o MOTIVO que aparece nos relatórios ("Só pra família"). */
  name: string;
  /** O que o chat diz no final. `{nome}` vira o primeiro nome, se já souber. */
  text: string;
  /** Qualificado: etiqueta do lead ("quente"). */
  tag?: string;
  /** Qualificado: código que vai no texto do WhatsApp ("AT-Q"). */
  code?: string;
  /** Desqualificado: botão de saída ("Entrar no grupo VIP"). */
  exit?: SaidaDoFim;
};
export type ChatNode = NoMensagem | NoPergunta | NoCampo | NoSe | NoFim;

/** Saídas: mensagem e campo → "next"; pergunta → id da opção; se → "sim" | "nao"; fim → nenhuma. */
export type Aresta = { from: string; out: string; to: string };
export type ChatFlow = { v: 1; start: string; nodes: ChatNode[]; edges: Aresta[] };

/**
 * `escolhas`: id da pergunta → id da opção. `campos`: id do campo → valor (navegador) ou `true` (servidor no passo).
 * Valor `""` = a pessoa pulou; só vale em campo `opcional`.
 */
export type Respostas = { escolhas: Record<string, string>; campos: Record<string, string | true> };

export type Andamento =
  | { tipo: "aguardando"; no: NoPergunta | NoCampo; trilha: string[] }
  | { tipo: "fim"; no: NoFim; trilha: string[] }
  | { tipo: "quebrado"; em: string; trilha: string[] };

export type Aparencia = {
  /** Topo do chat. Vazio → nome da loja. */
  nome: string;
  /** Linha de baixo do topo ("Atendimento"). */
  linha: string;
  /** URL https da foto no Storage; `null` → iniciais. */
  foto: string | null;
  cores: { topo: string; botoes: string; respostas: string };
  letra: "sistema" | "lexend" | "manrope" | "jost";
  balao: {
    ligado: boolean;
    /** Vazio → só o círculo. */
    texto: string;
    lado: "direita" | "esquerda";
    /** `null` → não abre sozinho. */
    abrirSozinhoSeg: number | null;
    telaCheiaNoCelular: boolean;
  };
};

export type Destino =
  | { tipo: "whatsapp"; numero: string }
  | { tipo: "grupo"; trackedLinkId: string }
  | { tipo: "mensagem" };

export type Ajustes = {
  destino: Destino;
  /** No celular, tentar `whatsapp://` antes do `https://wa.me`. */
  deepLink: boolean;
  /** Contar 3 s e abrir o WhatsApp sem toque (só celular). */
  abrirWhatsappSozinho: boolean;
  /** Quem já passou neste aparelho vê direto o botão do WhatsApp. */
  reconhecerRetorno: boolean;
  /** Frase do horário de atendimento, mostrada no fim qualificado. */
  horario: string;
  pixel: { navegador: boolean; servidor: boolean };
  /** Política de privacidade da loja (aviso antes do número). */
  privacidadeUrl: string | null;
};

export type Pendencia = { nivel: "erro" | "aviso"; codigo: string; no: string | null; texto: string };
export type LinhaDoResumo = { rotulo: string; valor: string };
export type Resumo = { linhas: LinhaDoResumo[]; texto: string };

/** De onde a visita veio. O carregador monta, a conversa repassa, o servidor grava na sessão. */
export type OrigemDaVisita = {
  pagina: string | null; entrada: string | null; referrer: string | null;
  utm: { source: string | null; medium: string | null; campaign: string | null; content: string | null; term: string | null };
  fbclid: string | null; gclid: string | null; fbc: string | null; fbp: string | null;
};

/** Bloco `<script type="application/json" id="gw-dados">` do documento (PR 4 escreve, PR 5 lê). */
export type DadosDoChat = {
  chat: string;                 // id público
  versao: number;               // 0 no teste
  token: string;
  teste: boolean;
  roteiro: ChatFlow;
  aparencia: Aparencia;         // já com os padrões
  loja: string;                 // nome do topo quando `aparencia.nome` é vazio
  destino: "whatsapp" | "grupo" | "mensagem";   // só o tipo; número nunca
  abrirWhatsappSozinho: boolean;
  reconhecerRetorno: boolean;
  horario: string;
  pixel: boolean;               // ajustes.pixel.navegador
  privacidadeUrl: string | null;
};
```

O JSON guardado em `chat_flows.draft`, `chat_flow_versions.flow`, `appearance` e `settings` é exatamente estes tipos
(as chaves são estas, sem conversão para snake_case).

### Núcleo puro — `apps/web/src/lib/chat/` (PR 2)

Tudo puro e sem dependência além de `zod` (e `zod` só em `schema.ts`, que **não** entra no pacote do navegador).

| Arquivo | Exporta |
|---|---|
| `schema.ts` | `LIMITES`, `ID_PUBLICO_RE = /^gw_[a-z0-9]{16}$/`, `roteiroSchema`, `aparenciaSchema`, `ajustesSchema` (os dois últimos com padrão em todo campo: `aparenciaSchema.parse({})` devolve `APARENCIA_PADRAO`), `APARENCIA_PADRAO`, `AJUSTES_PADRAO`, `LETRAS_DO_CHAT` |
| `motor.ts` | `andar(flow: ChatFlow, r: Respostas): Andamento`; `comNome(texto: string, nome: string \| null): string`; `primeiroNome(nome: string): string` |
| `campos.ts` | `validarCampo(field: TipoDeCampo, bruto: string): { ok: true; valor: string } \| { ok: false; motivo: "vazio" \| "curto" \| "longo" \| "formato" }`; `TEXTO_DO_ERRO: Record<TipoDeCampo, string>` |
| `validar.ts` | `pendenciasDoRoteiro(flow: ChatFlow): Pendencia[]`; `podePublicar(p: Pendencia[]): boolean` |
| `resumo.ts` | `montarResumo(flow: ChatFlow, trilha: string[], r: Respostas, fim: NoFim, contexto: string \| null): Resumo` |
| `modelos.ts` | `MODELOS: readonly ModeloDeRoteiro[]` com `chave: "pre-atendimento-atacado" \| "simples" \| "em-branco"`, `nome`, `descricao`, `passos: string[]`, `roteiro: ChatFlow` |
| `dominios.ts` | `normalizarDominio(bruto: string): string \| null`; `ancestraisDoChat(dominios: readonly string[]): string[]`; `origemAutorizada(origin: string, dominios: readonly string[]): boolean` |
| `../links/deep-link.ts` (modifica) | `whatsappSendLinks(numero: string, texto: string): { https: string; deep: string } \| null` |

Regras do motor:

- Começa em `start` e segue as arestas. `mensagem` passa direto. `pergunta` sem escolha válida (opção que existe no
  nó) → `aguardando`. `campo` sem valor → `aguardando`; valor `""` é "pulou" e passa só em campo `opcional` (em
  campo obrigatório `""` é sem valor). `se` avalia `when` sobre `escolhas` e segue `sim` ou `nao`
  (pergunta sem resposta no teste = falso). `fim` → `fim`.
- Teto de passos = `nodes.length + 1`. Estourou, ou falta aresta ou nó → `quebrado` (roteiro publicado nunca chega
  aqui; a validação barra antes).
- `trilha` = ids visitados na ordem, com mensagens. A conversa é desenhada a partir dela.
- O motor **não** valida valor de campo: quem valida é `validarCampo` (navegador ao digitar, servidor no `concluir`).
  Campo pulado não passa por `validarCampo`, não vira linha do resumo e não entra em `filled`.
- `roteiroSchema` recusa `opcional: true` em campo `whatsapp` (`opcional: false` passa: é o mesmo que não ter a chave). Os modelos `pre-atendimento-atacado` e `simples` pedem o
  e-mail (`field: "email"`, `opcional: true`) logo depois do WhatsApp.

`validarCampo`: `nome` 2 a 80 caracteres; `whatsapp` por `normalizeWhatsappBR` (`lib/pages/phone.ts`, puro), valor =
E.164 com `+`; `email` minúsculo, até 254, formato simples `x@y.z`; `texto` 1 a 500. Sempre com `trim`.

Regras de publicação (`pendenciasDoRoteiro`, nível `erro` barra o "Publicar"):

| Código | Nível | Regra |
|---|---|---|
| `inicio` | erro | `start` não é um nó |
| `aresta` | erro | aresta aponta para nó ou saída que não existe; saída com duas arestas |
| `saida-solta` | erro | saída sem aresta (opção de pergunta, `next`, `sim`/`nao`) |
| `ciclo` | erro | o grafo tem ciclo |
| `sem-qualificado` | erro | nenhum `fim` qualificado alcançável |
| `sem-whatsapp` | erro | existe caminho até um `fim` qualificado que não passa por `campo` `whatsapp` |
| `se-orfao` | erro | `se` testa pergunta ou opção que não existe, ou pergunta que não vem antes dele em todo caminho |
| `texto-vazio` | erro | nó sem texto, pergunta com menos de 2 opções, opção sem texto, `fim` sem nome |
| `limite` | erro | passou de `LIMITES` |
| `inalcancavel` | aviso | nó que nenhum caminho alcança |
| `contato-antes-de-parar` | aviso | `campo` `whatsapp`/`email` num caminho que ainda pode terminar desqualificado |

`LIMITES`: 60 nós, 8 opções por pergunta, 10 `fim`, texto de nó 600, texto de opção 80, `label` 40, `name` 60,
`tag` 24, `code` 12, rótulo de saída 40, URL 500, ids `^[a-z0-9_]{1,24}$` (únicos; id de opção diferente de `next`,
`sim`, `nao`), JSON do roteiro até 64 KB.

`montarResumo`: `linhas` = nome (rótulo "Nome"), depois cada pergunta respondida da trilha (`label` → texto da
opção), cada campo `texto`/`email` (`label` → valor), contexto (rótulo "Interesse") e código (rótulo "Código").
`texto` (o que vai no WhatsApp): `Oi! Meu nome é {nome}. Vim pela página da loja.` + uma linha `{rótulo}: {valor}`
por item + `Código {code}` no fim, quando houver. Sem nome: `Oi! Vim pela página da loja.`. Até 1.000 caracteres
(corta os valores de texto livre primeiro).

`whatsappSendLinks(numero, texto)`: `numero` só dígitos, 10 a 15 (aceita com `+`, tira); devolve
`https://wa.me/<dígitos>?text=<encodeURIComponent(texto)>` e `whatsapp://send?phone=<dígitos>&text=<…>`; fora do
formato → `null`.

`dominios.ts`: `normalizarDominio` aceita `https://www.loja.com.br/pagina` e devolve `www.loja.com.br` (minúsculo,
sem porta, sem caminho; recusa IP, `localhost`, host sem ponto e qualquer host do Girumo). `ancestraisDoChat` devolve,
por domínio, `https://<d>` e o par com/sem `www.`. `origemAutorizada` compara a origem com essa lista.

### Banco (PR 1)

Migração `apps/web/supabase/migrations/20261207120000_chat_do_site.sql` (ajustar o carimbo se `main` já tiver um
maior) + última linha de `deploy/supabase/apply-order.txt` + baseline.

```
chat_flows
  id uuid pk · tenant_id uuid not null → organizations (cascade)
  public_id text not null unique, check ~ '^gw_[a-z0-9]{16}$'
  name text not null (1 a 80)
  status text not null default 'draft', check in ('draft','published','paused')
  draft jsonb not null                      -- ChatFlow em edição
  published_version integer                 -- null = nunca publicado; status <> 'draft' exige não nulo
  appearance jsonb not null default '{}'    -- Aparencia
  settings jsonb not null default '{}'      -- Ajustes
  allowed_domains text[] not null default '{}'   -- até 10, já normalizados
  campaign_id uuid → campaign_groups (set null)   -- campanha que empresta pixel e token ao CAPI (a store confere a loja)
  rev integer not null default 1            -- trava otimista do painel
  created_by uuid · created_at · updated_at
  índice (tenant_id, created_at desc)

chat_flow_versions
  flow_id uuid → chat_flows (cascade) · version integer · pk (flow_id, version)
  tenant_id uuid not null → organizations (cascade)
  flow jsonb not null · published_by uuid · published_at timestamptz default now()

chat_sessions
  id uuid pk · tenant_id uuid not null → organizations (cascade)
  flow_id uuid not null → chat_flows (cascade) · flow_version integer not null
  status text not null default 'aberta', check in ('aberta','qualificado','desqualificado')
  answers jsonb not null default '{}'       -- { id da pergunta: id da opção }
  filled text[] not null default '{}'       -- ids dos campos preenchidos, sem valor
  last_node text · end_node text
  label text · code text                    -- etiqueta e código do fim qualificado
  reason text                               -- `name` do fim desqualificado
  context text                              -- contexto do botão que abriu ("Kit Verão"), até 120
  page_url text · entry_url text · referrer text
  utm_source · utm_medium · utm_campaign · utm_content · utm_term text
  fbclid · gclid · fbc · fbp text
  embed_origin text                         -- origem do site que embutiu
  event_id text not null · unique (tenant_id, event_id)
  capture_id uuid → site_captures (set null)
  fields jsonb                              -- { "nome": "...", "textos": { id: "..." }, "email": true }
  whatsapp_clicked_at · pixel_fired_at · lead_capi_at timestamptz
  created_at · updated_at · ended_at timestamptz
  check (fields is null or status = 'qualificado')
  check (capture_id is null or status = 'qualificado')
  índices (tenant_id, flow_id, created_at desc) e (tenant_id, flow_id, status, created_at desc)

site_captures (alter)
  + source text not null default 'site', check in ('site','chat')
  + chat_session_id uuid → chat_sessions (set null)
  + email_hash text, check ~ '^[0-9a-f]{64}$'

tenant_settings (alter)
  + chat_enabled boolean not null default false   -- guarda própria `tenant_settings_guard_chat_flag` (authenticated não muda)
```

RPCs (`security definer`, `set search_path = ''`, `revoke … from public, anon, authenticated`, `grant … to
service_role`):

- `public.chat_publicar(p_tenant uuid, p_flow uuid, p_roteiro jsonb, p_por uuid) returns integer` — trava a linha do
  chat (`for update`, com `tenant_id`), grava a versão `coalesce(published_version, 0) + 1` em `chat_flow_versions`,
  põe `draft = p_roteiro`, `published_version`, `status = 'published'`, `rev = rev + 1` e devolve a versão. Chat de
  outra loja ou inexistente → `raise exception 'chat_nao_encontrado'`.
- `public.chat_concluir(p_tenant uuid, p_sessao uuid, p_whatsapp text, p_email_hash text, p_campos jsonb,
  p_respostas jsonb, p_preenchidos text[], p_fim text, p_etiqueta text, p_codigo text, p_tracked_link uuid)
  returns table (capture_id uuid, novo boolean)` — trava a sessão (`for update`, com `tenant_id`). `qualificado` já
  gravado → devolve o `capture_id` que existe e `novo = false`. `desqualificado` → `raise exception
  'sessao_desqualificada'`. Sem linha → `'sessao_nao_encontrada'`. Número que não dá `phone_key` → `'whatsapp_invalido'` (a rota valida antes). `aberta` → insere em `site_captures` (`whatsapp`,
  `event_id` da sessão, `tracked_link_id`, `page_url`, UTMs, `fbclid`, `fbc`, `fbp` copiados da sessão, `source =
  'chat'`, `chat_session_id`, `email_hash`) com `on conflict (tenant_id, event_id) do nothing`, atualiza a sessão
  (`status`, `capture_id`, `fields`, `answers`, `filled`, `end_node`, `label`, `code`, `ended_at`) e devolve
  `novo = true`.

RLS ligado nas três tabelas novas; policy só de leitura `app.has_membership(tenant_id)`; `revoke insert, update,
delete, truncate … from authenticated`; `revoke all … from anon`. Quem grava é o servidor (service-role), com o
`tenant_id` explícito.

### Stores (PR 3; o PR 7 e o PR 10 acrescentam)

`apps/web/src/lib/stores/chat-flows.ts`:

```ts
export type ChatPublicado = {
  id: string; tenantId: string; publicId: string; versao: number;
  roteiro: ChatFlow; aparencia: Aparencia; ajustes: Ajustes;
  dominios: string[]; campaignId: string | null; nomeDaLoja: string;
};
/** Publicado, não pausado, loja com `chat_enabled`. Cache de 60 s em memória (molde de `lib/bio/cache.ts`). */
export async function chatPublicado(publicId: string): Promise<ChatPublicado | null>;
/** Rascunho, para a conversa de teste. `versao` vem 0. Sem cache. */
export async function chatParaTeste(publicId: string): Promise<ChatPublicado | null>;
export async function roteiroDaVersao(tenantId: string, flowId: string, versao: number): Promise<ChatFlow | null>;
export function esquecerChat(publicId: string): void;
```

`chatPublicado` e `chatParaTeste` são as únicas leituras sem `tenant_id` (entram pelo id público e devolvem a loja).
Toda outra query filtra `.eq("tenant_id", …)`.

`apps/web/src/lib/stores/chat-sessions.ts`:

```ts
import type { OrigemDaVisita } from "@/lib/chat/tipos";

export type SessaoDoChat = {
  id: string; tenantId: string; flowId: string; versao: number;
  estado: "aberta" | "qualificado" | "desqualificado"; eventId: string; origem: OrigemDaVisita; contexto: string | null;
};
export async function abrirSessao(n: { tenantId: string; flowId: string; versao: number; estado: "aberta" | "desqualificado";
  escolhas: Record<string, string>; preenchidos: string[]; ultimoNo: string | null; fim: string | null; motivo: string | null;
  contexto: string | null; origem: OrigemDaVisita; site: string | null }): Promise<{ id: string; eventId: string }>;
/** Entra pelo id da sessão (uuid que só a visita conhece) e devolve a loja. */
export async function lerSessao(id: string): Promise<SessaoDoChat | null>;
/** Só grava se `status = 'aberta'`. Devolve `false` se a sessão já fechou. */
export async function registrarPasso(tenantId: string, id: string, p: { estado: "aberta" | "desqualificado";
  escolhas: Record<string, string>; preenchidos: string[]; ultimoNo: string | null; fim: string | null; motivo: string | null }): Promise<boolean>;
export async function marcarEvento(tenantId: string, id: string, evento: "whatsapp" | "pixel" | "capi"): Promise<void>;
export async function concluirSessao(tenantId: string, id: string, d: { whatsapp: string; emailHash: string | null;
  campos: { nome?: string; textos?: Record<string, string>; email?: true }; escolhas: Record<string, string>; preenchidos: string[];
  fim: string; etiqueta: string | null; codigo: string | null; trackedLinkId: string | null }): Promise<{ captureId: string; novo: boolean }>;
```

O PR 7 acrescenta em `chat-flows.ts`: `listarChats`, `criarChat`, `chatDaLoja`, `salvarChat` (com `rev`),
`publicarChat` (RPC), `excluirChat`. O PR 10 cria `apps/web/src/lib/stores/chat-conversas.ts` (`contarConversas`,
`listarConversas`, `conversaDaLoja`). Os nomes exatos destes ficam nos planos 7 e 10.

### API pública (PR 3)

Todas `POST`, JSON, `runtime = "nodejs"`, `dynamic = "force-dynamic"`, corpo até 8 KB, `cache-control: no-store`,
zod **estrito** (chave a mais → 400). O header `Origin` tem de ser a origem do próprio pedido (o iframe é da mesma
origem; outro site não consegue forjar `Origin`). Registradas como `public-rate-limited` com path **exato** em
`lib/security/request-access-policy.ts` e com entrada em `RATE_LIMITS` (`middleware.ts`). O contrato também vai para
`apps/web/system/API_CONTRACTS.md`.

`POST /api/chat/sessao` — a primeira resposta da visita.

```jsonc
// pedido
{ "chat": "gw_…", "token": "…", "escolhas": { "p1": "loja" }, "campos": ["n1"],
  "origem": { "pagina": "https://…", "entrada": "https://…", "referrer": "https://…",
              "utm": { "source": null, "medium": null, "campaign": null, "content": null, "term": null },
              "fbclid": null, "gclid": null, "fbc": null, "fbp": null },
  "contexto": "Kit Verão", "site": "https://loja-exemplo.com.br", "hp": "" }
// 200
{ "sessao": "<uuid>", "evento": "<uuid>", "estado": "aberta" }      // ou "desqualificado"
```

`campos` aqui é a **lista de ids** preenchidos, sem valor. `hp` é o campo-isca: preenchido → 200 com sessão falsa,
nada gravado. `site` (origem de quem embutiu, informada pelo iframe) tem de passar em `origemAutorizada`; quando o
chat é aberto direto (sem iframe) vem `null`. Erros: 400 `corpo`, 401 `token` (inválido, vencido ou de outro
chat), 404 `chat`, 429, 503 (sem Supabase). A sessão guarda a versão **do token**: se a loja publicou outra versão
com a página aberta, a visita termina no roteiro que ela viu (`roteiroDaVersao`).

`POST /api/chat/passo` — as respostas seguintes e os eventos. Feito para `sendBeacon`/`fetch keepalive`.

```jsonc
{ "sessao": "<uuid>", "escolhas": { … }, "campos": ["n1", "n7"], "evento": "whatsapp" }   // evento opcional: "whatsapp" | "pixel"
// 200
{ "estado": "aberta" }      // "desqualificado" | "qualificado"
```

O servidor anda no roteiro da versão da sessão com `campos` como `true`. Chegou num `fim` desqualificado → grava
`desqualificado`, `end_node`, `reason`. `evento` só carimba `whatsapp_clicked_at`/`pixel_fired_at` (uma vez). Sessão
que não existe → 404 `sessao`.

`POST /api/chat/concluir` — o único pedido com dado pessoal.

```jsonc
{ "sessao": "<uuid>", "escolhas": { … }, "campos": { "n1": "Ana", "n7": "(11) 90000-0000" } }
// 200
{ "estado": "qualificado", "evento": "<uuid>", "etiqueta": "quente", "codigo": "AT-Q",
  "resumo": [ { "rotulo": "Pra quê", "valor": "Tenho loja física" } ],
  "destino": { "tipo": "whatsapp", "https": "https://wa.me/55…?text=…", "deep": "whatsapp://send?phone=55…&text=…" } }
```

`destino` também pode ser `{ "tipo": "grupo", "https": "<link /r/ da campanha>?cid=<capture_id>", "deep": null }` ou
`{ "tipo": "mensagem" }`. `deep` vem `null` quando `ajustes.deepLink` está desligado. O número da vendedora só
aparece nesta resposta: não está no documento nem no roteiro. Erros: 409 `incompleto` (o caminho não chega num fim),
422 `{ "error": "campo", "no": "n7", "motivo": "formato" }`, 200 `{ "estado": "desqualificado" }` quando o caminho
refeito termina desqualificado (nada de cadastro), 404 `sessao`, 429.

Depois da RPC com `novo = true`, e só então: CAPI `Lead` em `after()` (`next/server`), com o `event_id` da sessão,
telefone e e-mail em hash, `fbc`/`fbp`, IP e user-agent do pedido (usados na hora, nunca gravados), quando
`ajustes.pixel.servidor` e a campanha do chat tem pixel e token. Sucesso → `marcarEvento(…, "capi")`.

**Teste:** `token` de teste (`teste: true`) em `sessao` → `{ "sessao": "teste", "evento": "teste", "estado": … }` sem
linha. `passo` com `"sessao": "teste"` → 200 sem gravar. `concluir` com `"sessao": "teste"` leva também `"token"`;
anda no **rascunho**, devolve `destino` e `resumo`, não grava e não chama o Meta.

**Token** (`apps/web/src/lib/chat/token.ts`, PR 3, `server-only`): HMAC-SHA256 no molde de
`lib/pages/render-context-core.ts`, segredo `AUTH_SECRET`, domínio próprio `"girumo-chat-token.v1"`.
`assinarToken({ chat: string, versao: number, teste: boolean, validade: Date }): string` e
`lerToken(token: string, agora?: Date): { chat: string; versao: number; teste: boolean } | null`. Validade: 24 h no
documento publicado, 30 min no de teste.

Tetos. Por IP, no middleware (`RATE_LIMITS`): `sessao` 30/min, `passo` 120/min, `concluir` 10/min. No handler, com
`checkRateLimit`: `chat-sessao:<flowId>` 1.200/h; `chat-passo:<sessao>` 80 por 30 min;
`chat-concluir:<hash do IP>:<flowId>` 5 por 10 min. IP sempre em hash na chave.

### Superfície (PR 4)

- `apps/web/src/app/chat/[id]/route.ts` → `responderDocumento` em `apps/web/src/lib/chat/rota-publica.ts`
  (dependências por parâmetro, molde de `lib/bio/rota-publica.ts`).
- `apps/web/src/lib/chat/documento.ts` (puro): `documentoDoChat(d: DadosDoChat, versaoDoWidget: string): string`.
- `cspDoChat({ ancestrais }: { ancestrais: readonly string[] }): string` em `lib/security/csp.ts`:
  `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: https://*.supabase.co; font-src
  'self'; connect-src 'self'; frame-ancestors <lista ou 'none'>; base-uri 'none'; form-action 'none'`.
- Cabeçalhos do documento publicado: `content-type: text/html; charset=utf-8`, `x-robots-tag: noindex`,
  `cache-control: public, max-age=0, s-maxage=60, stale-while-revalidate=300`, `referrer-policy:
  strict-origin-when-cross-origin`, `x-content-type-options: nosniff`, a CSP. Sem `X-Frame-Options`.
- 404 (id fora do formato, chat inexistente, rascunho, pausado, loja sem `chat_enabled`): corpo vazio,
  `frame-ancestors 'none'`, mesmo `s-maxage`.
- Teste (`?teste=<token>` válido para aquele id): desenha o **rascunho**, `cache-control: private, no-store`,
  `frame-ancestors` = `'self'` + a origem do painel (`https://app.girumo.com.br`, de `APP_HOST`), para a prévia do
  PR 9.
- Registros: `lib/public-pages.ts` (o `/chat` não pede sessão), `middleware.ts` (nenhuma CSP em `/chat`; domínio de
  lojista continua 404), `next.config.ts` (só `chat/` fora da regra global: `/chat` puro no domínio do lojista é link de campanha e mantém o `X-Frame-Options: DENY`; `/chat/:path*` com os headers de
  segurança **sem** `X-Frame-Options` e **sem** CSP; cache dos estáticos; `chatDomainRedirects()`), `robots.ts`
  (`/chat/`), `lib/domain-redirects.ts` (`soNoWww("/chat", ":path+")`: só `/chat/<algo>` vai para o `www`).
- Cache dos estáticos: `/chat/w.js` → `public, max-age=600, stale-while-revalidate=86400` (o endereço não tem
  versão: é o que o lojista colou); `/chat/c.js` e `/chat/c.css` → `public, max-age=31536000, immutable` (o
  documento aponta com `?v=<VERSAO_DO_WIDGET>`).

`DadosDoChat` (o bloco `gw-dados`) está em `lib/chat/tipos.ts`. `documentoDoChat` escapa `<` do JSON como `\u003c`.

Pacote do widget (o PR 4 cria o esqueleto, os PRs 5 e 6 enchem): `apps/web/scripts/build-chat-widget.mjs`,
scripts `chat:build` e `chat:check` no `apps/web/package.json`, `esbuild` em `devDependencies`, entradas
`src/lib/chat/widget/conversa.ts` → `public/chat/c.js`, `src/lib/chat/widget/carregador.ts` → `public/chat/w.js`,
`src/lib/chat/widget/conversa.css` → `public/chat/c.css`; alvo `es2017`, IIFE, minificado, sem sourcemap;
`src/lib/chat/widget/versao.gerada.ts` exporta `VERSAO_DO_WIDGET` (10 primeiros caracteres do sha256 de `c.js` +
`c.css`). Orçamento, conferido em teste: `w.js` até 6 KB e `c.js` até 30 KB, os dois em gzip.

### Mensagens entre carregador e conversa — `apps/web/src/lib/chat/widget/mensagens.ts` (PR 4)

Toda mensagem é `{ girumoChat: 1, tipo: … }`. O carregador só aceita mensagem cuja `source` é o `contentWindow` do
iframe dele **e** cuja `origin` é a origem do `src` do script. A conversa só aceita mensagem de `window.parent`; na
primeira (`ola`) ela guarda `event.origin` como o site que embutiu e usa essa origem como destino das próximas.

```ts
export type DoCarregador =
  | { girumoChat: 1; tipo: "ola"; origem: OrigemDaVisita; celular: boolean; inline: boolean; largura: number }
  | { girumoChat: 1; tipo: "abrir"; contexto: string | null }
  | { girumoChat: 1; tipo: "fechar" }
  | { girumoChat: 1; tipo: "pixel"; lead: boolean };          // o fbq existia e foi chamado

export type DaConversa =
  | { girumoChat: 1; tipo: "pronto" }
  | { girumoChat: 1; tipo: "tamanho"; modo: "oculto" | "balao" | "painel" | "tela" | "inline";
      largura: number; altura: number; lado: "direita" | "esquerda" }
  | { girumoChat: 1; tipo: "qualificado"; evento: string; etiqueta: string | null; codigo: string | null; pixel: boolean }
  | { girumoChat: 1; tipo: "whatsapp"; https: string; deep: string | null; sozinho: boolean };
```

`OrigemDaVisita` vem de `lib/chat/tipos.ts`.

Do lado da página do cliente (PR 6):

- Linha: `<script async src=".../chat/w.js" data-girumo-chat="gw_…">`. Atributos opcionais no próprio script:
  `data-girumo-chat-balao="nao"` (não mostra o balão nesta página).
- Encaixado: `<div data-girumo-chat-inline></div>` (altura pelo atributo `data-altura`, padrão 640 px).
- Botão: qualquer elemento com `data-girumo-chat-abrir`; `data-girumo-chat-contexto="Kit Verão"` manda o contexto.
- API: `window.GirumoChat = { abrir(contexto?: string): void; fechar(): void }`.
- Origem: `localStorage["girumo_chat_origem"]` no site do cliente, 90 dias. Regrava quando a URL traz `utm_*`,
  `fbclid` ou `gclid` (último anúncio vale); a primeira visita sem nada disso guarda só página de entrada e referrer.
  `fbc`/`fbp` são lidos dos cookies `_fbc`/`_fbp` na hora do `ola`; sem `_fbc` e com `fbclid`, monta
  `fb.1.<timestamp>.<fbclid>`.
- Qualificado: `fbq('track', 'Lead', { content_name: etiqueta }, { eventID: evento })` se `pixel` e `window.fbq`
  existe; `document.dispatchEvent(new CustomEvent('girumo:lead', { detail: { evento, etiqueta, codigo } }))`;
  `dataLayer.push({ event: 'girumo_lead', … })` se `dataLayer` existe. Depois devolve `pixel` à conversa.
- WhatsApp: ver "Deep link". No clique também `fbq('track', 'Contact')`.

### Deep link do WhatsApp (PRs 2, 3, 5 e 6)

Mesma receita da tela de entrada dos grupos (`lib/campaigns/entry-page.ts`), trocando o convite pelo número:

| Onde | O quê |
|---|---|
| PR 2 | `whatsappSendLinks` devolve o par `https`/`deep` |
| PR 3 | `concluir` devolve `destino.deep` (ou `null` se `ajustes.deepLink` está desligado) |
| PR 5 | Botão `<a href="{https}" target="_blank" rel="noopener">Abrir o WhatsApp da vendedora</a>` sempre visível; "Abrindo o WhatsApp em 3 s…" e depois "Não abriu? Toque no botão."; embutido → manda `whatsapp` ao carregador e cancela o clique; aberto direto → chama `abrirWhatsapp` ele mesmo |
| PR 6 | `abrirWhatsapp` na página de cima |

`apps/web/src/lib/chat/widget/abrir-whatsapp.ts` (PR 5, usado pelos dois pacotes):

```ts
export type Abertura = { primeiro: string; depois: string | null; esperaMs: number; novaAba: boolean };
/** Decide sem tocar no navegador (testável). */
export function planoDeAbertura(a: { ua: string; https: string; deep: string | null }): Abertura;
export function abrirWhatsapp(a: { https: string; deep: string | null }, w?: Window): void;
```

- Celular (`isMobileUa`) com `deep`: `location.href = deep`; depois de **1200 ms**, se
  `document.visibilityState === "visible"`, `location.href = https`. Celular sem `deep`: `location.href = https`.
- Computador: sem tentativa de esquema e sem abertura sozinha; o clique abre `https` em aba nova.
- Abertura sozinha (contagem de 3 s) só no celular e só se `abrirWhatsappSozinho`.
- A visita que volta para o site encontra a conversa no ponto em que saiu, com o botão.
- Destino `grupo`: o link é o `/r/<slug>?cid=<capture_id>` da campanha, que já tem a própria tela de entrada com
  deep link (`entrada.deep_link`); o chat só navega para ele.

### E-mail e segunda chave (PRs 2, 3, 5, 8 e 11)

O que a pessoa digita no chat pode não ser o telefone que ela usa no pedido. Por isso o chat pede dois contatos e o
funil casa por qualquer um dos dois.

**No chat (PRs 2, 3, 5 e 8):**

- Campo `email` com `opcional: true` logo depois do campo `whatsapp` nos modelos (PR 2). A loja pode tirar o bloco
  ou desmarcar "Pode pular" no editor (PR 8: caixa `Pode pular` em todo bloco de campo que não é `whatsapp`).
- Na conversa (PR 5), campo opcional mostra o botão `Pular` ao lado do enviar. Pular grava `campos[id] = ""`.
- `passo` (PR 3): `campos` é a lista de ids por onde a pessoa já passou, preenchendo ou pulando; nenhum valor.
- `concluir` (PR 3): `campos[id] = ""` em campo `opcional` é "pulou" (nada é guardado; o id fica fora de
  `p_preenchidos`); em campo obrigatório é `409 incompleto`. E-mail preenchido passa por `validarCampo` e vira
  `emailHash = sha256Hex(valor)` (`lib/meta/dados-do-cliente.ts`): o `valor` já vem com `trim` e em minúsculas, que é
  a mesma normalização do e-mail do contato do Bling. O Lead do CAPI leva `user_data.em = [emailHash]` quando houver.
- O texto do e-mail só existe no resumo que vai para o WhatsApp da vendedora (decisão 10).

**No funil (PR 11):** depende só do PR 1 (`site_captures.email_hash`).

- Regra: o pedido é creditado ao **último cadastro da pessoa** até a hora do pedido, na janela de 90 dias, e "da
  pessoa" passa a ser `phone_key` igual **ou** `email_hash` do cadastro contido em `bling_contacts.meta_hashes->'em'`
  do contato do pedido (`bling_orders.order_id` → `bling_contact_id` → `bling_contacts`, sempre com o `tenant_id`).
  Empate de data: vale o que casou por telefone.
- SQL: `attribution_report` e `attribution_people` recriadas com a regra nova (mesma assinatura); índice parcial
  `site_captures (tenant_id, email_hash) where email_hash is not null`. As duas devolvem por qual chave a venda casou
  (`telefone` | `email`), e o relatório soma quantas vendas só casaram pelo e-mail.
- TypeScript: `ultimoCadastroDaPessoa(tenantId, { phoneKey, emailHashes }, ate)` em `lib/stores/site-captures.ts`
  substitui `ultimoCadastroDaChave` nos dois usos de `lib/bling` (origem da venda e `fbc`/`fbp` do Purchase), com
  `.eq("tenant_id", …)`.
- Fica igual: entrada em grupo (`leads` só tem telefone), `ja_membro`, a janela de 7 dias da entrada, o descadastro.
- Pedido sem contato do Bling, contato sem e-mail e cadastro sem `email_hash` continuam casando só por telefone.
- Fechado no plano do PR 11: a lista "sem compra" da gaveta também olha o e-mail (quem comprou com outro telefone
  sai do remarketing); a tela "Comprou" da integração do site (`situacao-do-cadastro.ts`) continua só por telefone.

### Painel (PRs 7 a 10)

- Telas: `/painel/chat-do-site` (lista e modelos) e `/painel/chat-do-site/[id]` com abas por `?aba=`: `roteiro`
  (padrão), `aparencia`, `instalar`, `conversas`. A aba "Resultados" do mockup é da fase 3 e não aparece na fase 1.
- Menu: item "Chat do site", grupo `lotar`, logo depois do Link da bio (o lugar depois de Páginas é dele, e um teste
  trava isso), `requer: "chat"`; `Liberacao` ganha `"chat"`. A casca lê `GET /api/chat-do-site/status`.
- API do painel (sessão do painel; permissão igual à do Link da bio, conferir em `lib/bio/painel-api.ts`):

| Rota | PR | O quê |
|---|---|---|
| `GET /api/chat-do-site` | 7 | lista (com os números de 7 dias a partir do PR 10) |
| `POST /api/chat-do-site` | 7 | cria por modelo: `{ modelo, nome? }` → 201 `{ id }` |
| `GET /api/chat-do-site/[id]` | 7 | o chat inteiro para o editor, com `rev` e `pendencias` |
| `PATCH /api/chat-do-site/[id]` | 7 | `{ rev, nome?, rascunho?, aparencia?, ajustes?, dominios?, campaignId?, pausado? }` → `{ rev }`; 409 `rev` |
| `DELETE /api/chat-do-site/[id]` | 7 | apaga (só rascunho nunca publicado; publicado → pausar) |
| `POST /api/chat-do-site/[id]/publicar` | 8 | `{ rev }` → `{ versao, rev }`; 422 `{ pendencias }` |
| `POST /api/chat-do-site/[id]/teste` | 8 | `{ url }` da conversa de teste (token de 30 min) |
| `GET /api/chat-do-site/[id]/instalacao` | 9 | sites com a última conversa, campanhas com pixel, links de campanha |
| `POST /api/chat-do-site/[id]/foto` | 9 | sobe a foto do topo (se o upload existente da bio servir; senão fica fora) |
| `POST /api/chat-do-site/[id]/conversas` | 10 | lista filtrada + contadores (POST: filtro não vai para o log) |
| `GET /api/chat-do-site/[id]/conversas/[sessao]` | 10 | detalhe: respostas, origem, linha do tempo, pedido do Bling |
| `POST /api/chat-do-site/[id]/conversas/planilha` | 10 | CSV |
| `POST /api/admin/tenants/[id]/chat` | 7 | liga/desliga `chat_enabled` (molde de `…/rastreio`) |

- Toda gravação que muda o que a visita vê chama `esquecerChat(publicId)`.
- Editor em lista (PR 8): `apps/web/src/lib/chat/lista.ts`, puro, converte o grafo em lista e aplica as edições
  (`paraLista`, inserir/mover/remover bloco, "segue" × "para aqui" por opção, finais). O bloco `se` aparece como
  regra só de leitura ("Etiqueta quente quando…") com a ação "Tirar a regra"; editar a regra é da fase 2.

## Global Constraints

- **Host:** nada do chat é servido ou linkado em `app.girumo.com.br`. A origem pública sai de `getPublicSiteUrl()`
  (`lib/brand.ts`), nunca do header `Host`.
- **Uma CSP só em `/chat`:** a do handler. Sem `<script>`/`<style>` inline e sem atributo `style=` no documento
  (cor e letra entram por CSSOM no `c.js`). `X-Frame-Options: DENY` continua em todo o resto do app
  (`src/app/brand-routes.test.ts` cobre).
- **Dado pessoal:** `sessao` e `passo` não aceitam valor de campo (zod estrito). Nome, número, e-mail e texto livre
  só no `concluir` e só gravados se o caminho refeito termina qualificado. Nenhum IP ou user-agent em tabela ou log.
  Log de erro leva `tenantId` e código, nunca telefone.
- **O servidor refaz o caminho** em toda rota. O número da vendedora e o link do grupo só saem no `concluir`.
- **Loja e chat:** toda query de store com `.eq("tenant_id", …)`, menos as duas entradas por id público e
  `lerSessao`. `allowed_domains` vazio = `frame-ancestors 'none'` (o chat só abre direto e no teste).
- **Eventos do Meta:** Lead só no qualificado, com o mesmo `event_id` no navegador e no servidor. Desqualificado e
  conversa largada não disparam nada. `concluir` repetido não manda segundo CAPI.
- **Textos da conversa (exatos, do mockup):** entrada vazia `Toque em uma das opções`; aviso antes do número `Seu
  número vai só pra vendedora te chamar.`; aviso antes do e-mail `Seu e-mail é só pra achar o seu cadastro na hora do
  pedido.`; botão de campo opcional `Pular`; cartão `Vai assim pro WhatsApp da vendedora`; botão `Abrir o WhatsApp da
  vendedora`; contagem `Abrindo o WhatsApp em 3 s…`; depois `Não abriu? Toque no botão.`; desqualificado `Sem pedir o
  seu WhatsApp. Mudou de ideia? É só voltar aqui.`; topo `{linha} · pergunta {n} de {total}`, `{linha} · tudo certo`,
  `{linha} · conversa encerrada`; teste `Conversa de teste: nada é gravado.`.
- **Widget:** zero dependência em tempo de execução, alvo ES2017, sem `eval`. Entrada de texto com fonte de 16 px
  (o iOS dá zoom abaixo disso). `aria-live="polite"` na lista de mensagens, botões de verdade, foco visível,
  `prefers-reduced-motion`. `localStorage`/`sessionStorage` sempre em `try/catch` (Safari em iframe pode negar).
- **Banco:** migração pelo CI (`migrate-dev` no PR, `migrate-prod` no merge), nunca DDL à mão; `create … if not
  exists`; `security definer` com `set search_path`; RLS ligado; depois do merge rodar o advisor de segurança.
  Baseline: `npm run schema:baseline` com as credenciais de **dev**.
- **Repo público:** dado de teste inventado ("Loja Exemplo", `loja-exemplo.com.br`, telefone `+5511900000000`,
  pixel `000000000000000`). Nome, número, pixel e domínio da piloto não entram em código nem em teste.
- **Next:** antes de escrever route handler, middleware ou `next.config`, ler o guia em
  `apps/web/node_modules/next/dist/docs/` (`apps/web/AGENTS.md`).
- **Lanes (`apps/web/CLAUDE.md`):** o contrato de rota nova vai para `apps/web/system/API_CONTRACTS.md` no PR que
  cria a rota; handoff em `apps/web/system/NEXT.md`.
- **TypeScript:** `tsconfig` mira ES2017 (regex sem flag `s`: use `[\s\S]`); imports com `@/`; arquivos em
  `kebab-case`.
- **Verificação (raiz do repo):** `npm --workspace apps/web test`; `npm --workspace apps/web exec tsc -- --noEmit
  --project tsconfig.json`; `npm --workspace apps/web exec tsc -- --noEmit --project tsconfig.e2e.json`;
  `npm --workspace apps/web run lint`; `npm --workspace apps/web run chat:check` (do PR 4 em diante). Gate antes de
  cada push: `powershell -ExecutionPolicy Bypass -File infra/scripts/verify-local.ps1`.
- **Commits** em inglês com prefixo semântico; um PR por plano; base `main`.

## Review Focus

1. **Site não autorizado e clickjacking.** Chat colado em site fora da lista não aparece (o iframe é bloqueado e o
   carregador nunca recebe `pronto`); `/chat` é a única rota sem `X-Frame-Options`; chat sem site autorizado sai com
   `frame-ancestors 'none'`. Testes: `cspDoChat`, `brand-routes.test.ts`, e2e do PR 6 com dois sites falsos.
2. **Resultado forjado.** `concluir` com respostas que levam a um fim desqualificado, ou sem o campo `whatsapp`, ou
   com opção que não existe: nenhum cadastro, nenhum CAPI, nenhum número de vendedora na resposta. Testes do PR 3.
3. **Dado pessoal de quem não passou.** `passo` com valor de campo → 400; `chat_sessions.fields` só com
   `status = 'qualificado'` (CHECK); desqualificado e largado sem nome nem número em tela nenhuma. PRs 1, 3 e 10.
4. **Lead em dobro e reenvio.** Mesmo `event_id` no pixel e no CAPI; `concluir` duas vezes (toque duplo, rede lenta)
   → um cadastro, um CAPI, a mesma resposta. PRs 1 (RPC) e 3.
5. **Outra loja.** Sessão, chat e conversa de uma loja nunca aparecem para outra: id de chat de outra loja no painel
   → 404; RPCs conferem `tenant_id`; `cid` do destino `grupo` é da mesma loja. PRs 1, 3, 7 e 10.
6. **Mensagens entre janelas.** O carregador ignora mensagem de outra origem ou de outro iframe; a conversa ignora
   mensagem que não vem do `parent`; nenhum `postMessage` com `"*"` depois do `ola`. PRs 5 e 6.
7. **WhatsApp que não abre.** Sem o aplicativo, a visita cai no `https` em 1,2 s e o botão continua na tela; no
   computador nada abre sozinho; dentro do navegador do Instagram o teclado não cobre o campo. PRs 5 e 6, e a prova
   em aparelho de verdade no PR 10.
8. **Abuso.** Campo-isca, corpo de até 8 KB, tetos por IP, por chat e por sessão, `Origin` da própria origem. PR 3.

## Ambiente do worktree

Vale o que está em "Ambiente do worktree" do índice do Rastreio
(`docs/superpowers/plans/2026-10-29-rastreio-pedidos-00-indice.md`): worktree por PR a partir de `origin/main`,
`node_modules` por duas junctions, sem `.env.local` de dev na máquina (e2e e `*.integration.test.ts` rodam no job
`e2e` do CI), consulta de conferência no banco de dev só leitura.

## Fechamento de cada PR

Revisar → CI verde → mergear → apagar a branch, na mesma sessão (CLAUDE.md, "Regra de PR"). Revisão de segurança
(agente Security Engineer sobre `git diff origin/main...HEAD`) antes de mergear os PRs 1, 3, 4, 6 e 11.

Card `chat-do-site` (prod). No começo do PR 1, conferir `select key, status from public.board_features where key =
'chat-do-site'`; se não existir, criar no formato do spec do quadro
(`docs/superpowers/specs/2026-08-12-quadro-scrumban-design.md`) e mover para `em_construcao`:

```sql
select public.move_card('chat-do-site', 'em_construcao', 'PR 1 da fase 1 aberto', 'PR #<n>');
```

Reescrever o `blocker` a cada PR. `no_ar_nao_verificado` quando o PR 6 e o PR 9 estiverem em `main` (dá para
instalar). `no_ar_verificado` só com a prova do plano do PR 10, colhida na hora.

## Fases 2 e 3 (esboço; plano completo depois da fase 1 em `main`)

| PR | Conteúdo | Notas |
|---|---|---|
| 12 | Núcleo de grafo comum | Extrair de `lib/ig/flow` os ajudantes puros (`graph`, `layout`, `linearize`) para `lib/flow-graph/`, com o Instagram reexportando. Só quando não houver PR aberto no Instagram |
| 13 | Blocos `se` e `fim` na tela | Formulário da regra (E de OUs) e vários finais; `lista.ts` deixa de tratar o `se` como só leitura |
| 14 | Editor em árvore | Mapa (quadro `Editor-arvore`), "adicionar bloco em qualquer saída livre", edição ao clicar, pendências no mapa |
| 15 | Simulador | A conversa de teste ao lado do editor, sobre o rascunho ainda não salvo (mensagem `roteiro` para o iframe de teste) |
| 16 | `chat_report(loja, de, até)` | Por campanha › conjunto › anúncio: conversas, desqualificados por motivo, qualificados por etiqueta, abriram o WhatsApp, pedidos, faturado; queda por etapa. Contar "abriram o chat" pede um contador novo |
| 17 | Aba Resultados | Quadro `Resultados` do mockup |
| 18 | Fonte na aba Anúncios | Filtro grupo × chat (o casamento por e-mail saiu daqui e virou o PR 11 da fase 1) |

## Decisões em aberto para o Igor

1. **O Worker da piloto já manda o `/api/atendimento` para a Girumo?** (Fase 0.) Se já manda, a fase 0 está feita.
2. **Guardar o e-mail em texto?** O plano guarda só o hash, que basta para casar com o pedido (o texto vai no resumo
   do WhatsApp). Guardar em texto deixa ver o e-mail na tela Conversas, e é mais um dado pessoal no banco.
3. **Preço.** A fase 1 sai como liberação por loja, só na piloto. Preço e oferta no menu depois da prova.
4. **Fonte do site da piloto num repositório privado**, antes da fase 4.
5. **E-mail no modelo: dá para pular.** O plano põe o e-mail depois do WhatsApp com botão `Pular`, para não perder
   quem não quer informar. A loja pode tornar obrigatório no editor. Se preferir obrigatório já no modelo, é trocar
   um `opcional` no PR 2.
6. **E-mail também no formulário do site (grupo VIP)?** `POST /api/integracoes/cadastro` hoje só aceita o WhatsApp.
   Aceitar `email` opcional daria a segunda chave também a esses cadastros. Não está em nenhum PR.
7. **Quem da loja lê as conversas direto pela API do Supabase.** O PR 1 cria policy de leitura para membro da loja
   em `chat_sessions` e `chat_flows` (como `site_captures` já tem). A alternativa é não ter policy, como no Rastreio:
   só o servidor lê.
8. **Chat conta como "cadastro" na aba Anúncios** junto com o formulário do site até o filtro de fonte (PR 18).
9. **Mostrar no funil "N vendas casaram pelo e-mail"?** O total já vem na resposta (PR 11); hoje só a gaveta de
   pessoas mostra a etiqueta `casou pelo e-mail`. E levar o e-mail também à tela "Comprou" da integração do site?
10. **`rev` dentro da RPC de publicar?** `chat_publicar` não recebe `rev` (PR 1); a store do PR 8 confere antes de
    chamar. Se outra aba salvar nesse intervalo de milissegundos, o rascunho dela é sobrescrito. Fechar de vez pede
    `p_rev` na RPC, que muda o plano do PR 1. Recomendação: deixar como está na fase 1 (uma pessoa edita por vez).
11. Cada plano fecha com as suas próprias "Decisões para conferir": textos dos modelos (PR 2), robots e cache do
    documento (PR 4), teto de tentativas do `concluir` (PR 3), entre outras.
