# Jornada — índice da série (plano de implementação)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Ligar tudo o que a pessoa faz, do primeiro clique até a venda paga, numa tela só em forma de cone; dizer de
onde veio cada venda; devolver a venda para a Meta e para o Google; e dar à loja as páginas da piloto como modelos
prontos, já medidos.

**Architecture:** Uma etiqueta no navegador (dentro do `w.js` do chat, ou `t.js` sozinho) dá uma chave aleatória à
pessoa e manda eventos sem dado pessoal para `POST /api/p/j`. O contato passa por outra porta e liga a chave a uma
pessoa por prova forte. Um cron **lê** `orders`, `bling_orders` e `yampi_events` (o caminho vivo do Bling e da Yampi não
espera a Jornada) e grava a venda com o crédito. Os relatórios são RPCs só de `service_role`. As páginas-modelo são
HTML montado no servidor, como o link da bio.

**Tech Stack:** Next 15.5 (route handlers, middleware Edge, `after()`), Supabase/Postgres 17 (migração pelo CI),
zod 4, `tsx --test`, esbuild (etiqueta commitada), Playwright, Meta CAPI, Google Ads API v26 e Data Manager, Zernio.

**Spec:** `docs/superpowers/specs/2026-12-23-jornada-design.md` (pedido, decisões D1 a D21, telas, limites).
**Mockup (privado):** https://claude.ai/artifact/QT9PMF13Voj1FXcYEApWC9 — vale a estrutura e os textos; os números são
exemplo e nada dele entra no repo como dado de teste.
**Card do quadro (prod):** `jornada` (rastro, venda e telas) e `modelos-da-loja` (páginas).
**Estado (25/12/2026):** série inteira na `main` e no ar. PR de cada peça, provas, como ligar e o que ainda não foi visto
funcionando de verdade: `2026-12-23-jornada-resultado.md`.

## Como esta série é escrita

Um índice com os contratos (este) e uma **ficha por PR**, em quatro arquivos. Não há plano com código completo: quem
executa escreve a própria lista de tarefas curta a partir da ficha, com teste antes do código, e segue o contrato à
risca. Mudou o contrato? Pare e avise a sessão coordenadora.

| Arquivo | Conteúdo |
|---|---|
| `2026-12-23-jornada-executora.md` | Como uma sessão executora trabalha: o que é igual em todo PR |
| `2026-12-23-jornada-fase-0-provas.md` | O que provar antes, o critério e o que muda se falhar |
| `2026-12-23-jornada-entrega-1-funil.md` | J1 a J6, V1 a V3, T1 a T5 |
| `2026-12-23-jornada-entrega-2-modelos.md` | M1 a M17 (com o contrato dos modelos) |
| `2026-12-23-jornada-entregas-3-e-4.md` | G1a a G4, C1 a C5, W1, W2, X1 a X4 (com os contratos deles) |

Os contratos e as fichas passaram por duas revisões independentes contra o código e a produção em 24/12/2026. Os
achados já estão aqui dentro.

## Entregas e pontos de parada

Cada entrega termina com a prova na loja-piloto. São 53 PRs. **Construir não espera** entre uma entrega e outra (OK do Igor
em 24/12/2026, para seguir até o fim): tudo nasce desligado por loja. O que espera o OK dele é **ligar na loja** o que manda
dado para conta de anúncio ou usa o número do atendimento, além de conta nova, gasto e migração que apaga dado.

1. **De onde vem cada venda** (16 PRs). Etiqueta, pessoa, venda, cone, clientes e rastreamento. Prova: vendido da
   Jornada = vendido de hoje, no centavo, em 90 dias; origem conhecida medida antes e depois.
2. **Modelos e loja** (20 PRs). Motor, editor, produtos da Yampi, sacola e os modelos, um por PR. Prova: comparação
   ponto a ponto com a página original. Corre em paralelo com a entrega 1.
3. **Verba no lugar certo** (11 PRs). Gasto, palavra, aviso de cookies, conversões e públicos.
4. **Atendimento ligado e extras** (6 PRs). WhatsApp oficial ligado à visita e as quatro ideias (X1 a X4). W1 e W2
   sobem para logo depois da entrega 1 se a prova P1 passar: é o elo que mais aumenta a origem conhecida.

## Ordem e dependências

`Mig` = tem migração. `Seg` = revisão de segurança obrigatória antes de sair do draft. Peso: **alto** (banco, dado
pessoal, dinheiro, dono de rota viva) ou **padrão** (tela com mockup, cópia fiel, cliente de API que já existe).

**Entrega 1**

| PR | Branch | Depende | Mig | Seg | Peso | Entrega |
|---|---|---|---|---|---|---|
| J1 | `feat/jornada-banco` | — | sim | sim | alto | Tabelas de visita, evento, pessoa e chave; RPCs de gravar, identificar, juntar, esquecer e limpar; liberação por loja |
| J2 | `feat/jornada-nucleo` | — | | | alto | Funções puras: código, pacote, entrada, funis, caminho |
| J3 | `feat/jornada-coletor` | J1, J2 | | sim | alto | `POST /api/p/j`, configuração pública, stores, liga e desliga no admin |
| J1b | `feat/jornada-coletor` | J3 | sim | sim | alto | Pacote fora de ordem, hora da resposta do aviso e fonte `ads-…` |
| J4 | `feat/jornada-etiqueta` | J3 | | sim | alto | Medidor no `w.js` e no `t.js`: visita, cliques, WhatsApp, Yampi, troca de domínio |
| J4b | `feat/jornada-etiqueta` | J4, J1b | | sim | alto | O contato digitado num formulário do site da loja |
| J5 | `feat/jornada-superficies` | J4 | | sim | alto | Bio, `/r/`, `/c/` e `/p/` carregam a visita |
| J6 | `feat/jornada-contatos` | J4 | | sim | padrão | Chat, cadastro do site e formulário viram pessoa |
| V1 | `feat/jornada-vendas-banco` | J1, J2 | sim | sim | alto | Venda, crédito, fontes; função pura do crédito |
| V2a | `feat/jornada-vendas-bling` | V1, J3 | | sim | alto | Cron: Bling, vendas lançadas à mão, crédito e faxina |
| V2b | `feat/jornada-vendas-yampi` | V2a | | sim | alto | Carrinho, pedido e pagamento da Yampi, com itens e visita |
| V2c | `feat/jornada-vendas-detalhe` | V2b | | sim | alto | Itens e código na observação do pedido do Bling; 90 dias para trás |
| V3 | `feat/jornada-ligar-venda` | V2a | | sim | padrão | Busca do código e "como conheceu" na tela Vendas |
| T1 | `feat/jornada-relatorio` | V1 | sim | sim | alto | RPCs e rotas do cone, dos cortes e das pessoas |
| T2 | `feat/jornada-tela-funil` | T1 | | | padrão | As abas, o cone, os números, as vendas por dia e os cortes |
| T3 | `feat/jornada-tela-clientes` | T2, V3 | | | padrão | Lista, linha do tempo, ligar, unir, baixar e esquecer |
| T4 | `feat/jornada-tela-rastreamento` | T2, V2c | | sim | padrão | Fontes, páginas achadas, ajustes e instalação |
| T5 | `feat/jornada-celular-avisos` | T4 | | | padrão | Cone em 390 px; etiqueta parou, fonte sem sinal |

**Entrega 2**

| PR | Branch | Depende | Mig | Seg | Peso | Entrega |
|---|---|---|---|---|---|---|
| M1 | `feat/modelos-banco` | J1 | sim | sim | alto | Páginas, versões, endereços antigos, dados da loja |
| M2 | `feat/modelos-motor` | M1, J2 | | sim | alto | Renderizador, rota pública, cache, CSP |
| M3 | `feat/modelo-grupo-vip` | M2, J4 | | sim | padrão | Primeiro modelo, o cadastro da página e o comparador de foto |
| M4 | `feat/modelos-editor` | M3 | | | padrão | Galeria e editor com prévia |
| M5a | `feat/modelos-fotos-marca` | M4 | | | padrão | Fotos, vídeo por link e dados da loja |
| M5b | `feat/modelos-publicar` | M5a | | | padrão | Publicar, pausar, versões, título e busca |
| M6 | `feat/modelo-atendimento` | M5b | | sim | padrão | WhatsApp 1 a 1, com o chat encaixado |
| M7 | `feat/modelos-produtos` | M1 | sim | sim | padrão | Catálogo da Yampi |
| M8 | `feat/modelos-tela-produtos` | M7, M4, T1 | | | padrão | Tela Produtos |
| M9a | `feat/modelos-sacola` | M7, M5b | | sim | alto | Sacola e link de pagamento |
| M9b | `feat/modelos-frete` | M9a | | sim | padrão | Frete antes de pagar |
| M10 | `feat/modelo-loja` | M9b | | | padrão | Loja com sacola |
| M11 | `feat/modelo-produto` | M10 | | | padrão | Página do produto |
| M12 | `feat/modelo-oferta` | M9a | | | padrão | Oferta com checkout |
| M13 | `feat/modelo-catalogo` | M7, M5b | | | padrão | Catálogo |
| M14a | `feat/site-dominio-banco` | M2 | sim | sim | alto | Domínio principal: banco, raiz e DNS |
| M14b | `feat/site-dominio-rotas` | M14a | | sim | alto | Domínio principal: rotas, robots, mapa e 301 |
| M15 | `feat/modelo-inicio` | M6, M10 | | | padrão | Início da loja |
| M16 | `feat/modelo-quiz` | M3, M7, T2 | | | padrão | Quiz |
| M17 | `feat/modelo-blog` | M5b, M7, M14b | | sim | padrão | Blog |

**Entregas 3 e 4**

| PR | Branch | Depende | Mig | Seg | Peso | Entrega |
|---|---|---|---|---|---|---|
| G1a | `feat/jornada-gasto-google` | T1, V2a | sim | sim | alto | Banco do gasto e da palavra; gasto diário do Google |
| G1b | `feat/jornada-palavra-clique` | G1a | | sim | padrão | A palavra comprada de cada clique e o custo dela |
| G2 | `feat/jornada-gasto-meta` | G1a | sim | sim | padrão | Gasto da Meta por anúncio |
| G3 | `feat/jornada-palavra-gratis` | G1a | sim | sim | padrão | Search Console |
| G4 | `feat/jornada-tela-palavras` | G1b, G3 | | | padrão | Tela Palavras e retorno em todo lugar |
| C1 | `feat/jornada-aviso-cookies` | T4 | | sim | padrão | Aviso com duas escolhas |
| C2a | `feat/jornada-conversoes-fila` | V2c, C1 | sim | sim | alto | Fila, regra de quem pode sair e envio |
| C2b | `feat/jornada-conversoes-troca` | C2a | | sim | alto | Os emissores de hoje passam para a fila, por loja |
| C3 | `feat/jornada-publicos` | C2a | sim | sim | alto | Públicos, contagem e envio ao Google |
| C4 | `feat/jornada-publicos-meta` | C3, G2 | | sim | padrão | Públicos da Meta |
| C5 | `feat/jornada-tela-publicos` | C2b, C3 | | | padrão | Tela Públicos |
| W1 | `feat/jornada-whatsapp` | T4, prova P1 | sim | sim | alto | WhatsApp do atendimento pela API oficial |
| W2 | `feat/jornada-conversa` | W1, V2c | | sim | alto | Conversa vira venda com origem (a volta para a Meta espera o C2b) |
| X1 | `feat/jornada-resumo` | T2 | | | padrão | Resumo de segunda |
| X2 | `feat/jornada-avisos` | T5, G1a, M7 | | | padrão | Avisos que evitam prejuízo |
| X3 | `feat/jornada-quem-e` | V3, T3 | | sim | padrão | "Quem é essa pessoa?" e nota do contato |
| X4 | `feat/modelos-teste-ab` | M5b, T1 | sim | sim | padrão | Teste A/B |

**Como a fila anda** (desde 24/12/2026; antes era uma tabela de vezes com dois executores):

- **Começar é uma coisa, entrar é outra.** O PR pode começar quando a dependência já tem código na branch dela (ler com
  `git show origin/<branch>:<arquivo>`; nunca fazer branch nem merge a partir dela). Só **abre** com todas as dependências
  na `main`, depois de `git merge origin/main` e do gate refeito com as funções de verdade.
- **Prioridade** pelo caminho mais longo de dependências: J3, M1, J4, V1, M2, V2a, T1, M3, V2b, M4, V2c, T2, J1b, T4, M5a, M7,
  M5b, J4b, C1, M9a, C2a, M14a, G1a, W1, M9b, V3, M14b, C3, C2b, M6, M10, G2, T3, G3, G1b, T5, J5, W2, M17, M16, X4, J6, M11, M15,
  C4, M12, M13, G4, C5, X2, X3, M8, X1.
- **PR só depois das duas revisões:** uma rodada de CI por PR. Desde o #706 cada PR monta o próprio banco no `e2e`, então
  quantos estiverem prontos abrem juntos. Antes, dividindo o banco de dev, uma rodada sozinha falhava 7% e duas juntas, 30%.
- **Migrações podem ficar abertas juntas** quando uma não depende da outra nem mexe no mesmo objeto. Cada PR escreve a linha
  dele embaixo da própria marca (`# [T1]`, `# [M7]`…) em `apply-order.txt`, e na baseline só as chaves dos objetos dele. PR com
  migração: J1, V1, J1b, T1, M1, M7, M14a, G1a, C2a, C3, W1 e X4.
- **Contrato e passagem em arquivo próprio.** Cada PR escreve em `apps/web/system/jornada/<PR>.md`, e não mais no fim de
  `API_CONTRACTS.md` e `NEXT.md`: com todos escrevendo na mesma linha, cada PR que entra põe os outros em conflito, e cada
  conflito custa outra rodada de CI.
- **Mesmo arquivo:** J5 e M3 mexem em `short-link-click.ts`, J4 e M2 em `next.config.ts`, J3 e M1 em `tenant-settings.ts`.
  Quem entra depois puxa a `main` e adapta.
- **Conferência 1**, depois das telas do funil: o Igor olha o cone com os dados da piloto. Não segura a fila.

**Por que as marcas.** O `drift` já tolera o objeto que veio da migração de outro PR aberto
(`infra/scripts/migracoes-outros-prs.ts`), e o `migrate-dev` aplica pelo nome do arquivo, sem olhar a posição. O que ainda
obrigava a uma por vez eram as duas linhas no fim do mesmo `apply-order.txt`, que conflitavam. A ordem das marcas é a ordem
em que um banco novo aplica: T1 antes do G1a.

## Contrato entre os PRs

Nome é contrato: tipo, coluna, função, rota e valor de texto como está aqui. Coluna em inglês, valor em português, como
no chat do site.

### Tipos — `apps/web/src/lib/jornada/tipos.ts` (J2)

```ts
export const SUPERFICIES = ["site", "pagina", "bio", "link", "chat", "instagram", "whatsapp"] as const;
export type Superficie = (typeof SUPERFICIES)[number];

/** `TipoDeOrigem` de `lib/origem/classificar.ts` mais "grupo" (link postado em grupo ou mandado na conversa). */
export type TipoDaEntrada = "pago" | "organico" | "grupo" | "direto" | "indefinido";

/** O que o navegador pode mandar. form_inicio = começou a preencher; form = enviou; grupo = saiu para o grupo. */
export const TIPOS_DE_EVENTO = [
  "pagina", "clique", "whatsapp", "produto", "sacola", "frete", "checkout", "video", "form_inicio", "form", "grupo",
] as const;
/** Só o servidor grava, e `lerPacote` recusa: chat = respondeu a primeira pergunta; conversa = falou de verdade (W2). */
export const TIPOS_DO_SERVIDOR = ["chat", "conversa"] as const;
export type TipoDeEvento = (typeof TIPOS_DE_EVENTO)[number] | (typeof TIPOS_DO_SERVIDOR)[number];

export type Consentimento = "sem_resposta" | "pode" | "so_medir";
export type Aparelho = "celular" | "computador" | "tablet";

export type TipoDeChave = "telefone" | "email" | "whatsapp" | "instagram" | "yampi" | "bling";
/** telefone = `chaveDoTelefone` (DDD + 8 finais); email = sha256 do e-mail em minúsculas; o resto = id do provedor. */
export type ChaveDePessoa = { tipo: TipoDeChave; valor: string };

export type ViaDaLigacao =
  | "cadastro" | "chat" | "formulario" | "codigo" | "conversa" | "yampi" | "instagram" | "bling" | "retroativo";
export type Certeza = "confirmada" | "telefone" | "declarada" | "nenhuma";
/** confirmada: codigo, conversa, yampi, instagram. telefone: cadastro, chat, formulario, bling, retroativo. null: nenhuma. */
export function certezaDaVia(via: ViaDaLigacao | null): Certeza;

export type FunilPronto = "todos" | "vip" | "x1" | "loja" | "catalogo" | "quiz" | "bio";
export type ChaveDoFunil = FunilPronto | `f_${string}`;
```

### Código, pacote e entrada — `lib/jornada/` (J2)

```ts
// codigo.ts — base32 de Crockford (sem i, l, o, u), 128 bits, 26 caracteres minúsculos
/** Sorteia de novo até os 5 primeiros terem letra **e** número: é o que separa um código de uma palavra comum. */
export function novaChave(aleatorio: (bytes: number) => Uint8Array): string;
export function codigoCurto(visitante: string): string;              // 5 primeiros, maiúsculos: "7K3F2"
/**
 * Candidatos num texto livre (mensagem, observação), já normalizados (O→0, I/L→1), sem repetir, no máximo 10. Entre
 * parênteses ou depois de "·": qualquer um. Solto na frase: só o que foi escrito com letra e número ("CARTA" não é código).
 */
export function codigosNoTexto(texto: string): string[];
/**
 * "Oi! (CAT)" → "Oi! (CAT·7K3F2)"; última linha "Código X" (a mensagem pronta do chat) → "Código X·7K3F2"; sem nenhum
 * dos dois → "Oi! (7K3F2)"; já tem código → troca. Passou do teto (1.000, o do chat): encurta o texto, nunca o código.
 */
export function comCodigo(mensagem: string, codigo: string, teto?: number): string;
/**
 * `?gv=` leva o visitante **e a visita** de um domínio da loja a outro: `<visitante>.<visita>.<minuto em base 36>.<loja>`.
 * Quem chega com ele continua a mesma visita, com a origem da primeira página.
 */
export function montarGv(visitante: string, visita: string, loja: string, agora: Date): string;
/** null: torto, de outra loja, > 2 min ou > 1 min no futuro (o relógio do celular não bate com o do servidor) */
export function lerGv(gv: string, loja: string, agora: Date): { visitante: string; visita: string } | null;

// visita.ts — link de dentro não muda a origem. A mesma regra na etiqueta (J4) e no servidor (J5)
/**
 * O que a **URL** diz da campanha (UTM, `ad_id`, `fbclid`, `gclid`, `gbraid`, `wbraid`, `ttclid`) num resumo de 8
 * caracteres; "" quando não há nada. `fbp` e `fbc` ficam de fora: são cookies de meses e abririam visita à toa.
 */
export function marcaDaCampanha(e: Pick<EntradaDaVisita, "u" | "a" | "x">): string;
export type VisitaGuardada = { chave: string; marca: string; ultima: number };   // marca que a abriu; último evento, em ms
export type Chegada = {
  referrer: string | null; marca: string;
  cliqueDeAnuncio: boolean;  // a URL traz `fbclid`, `gclid`, `gbraid`, `wbraid` ou `ttclid`
  gv: boolean;               // veio `?gv=` válido
  toqueDeDentro: boolean;    // a etiqueta viu um toque em link da própria loja há menos de 2 minutos
};
/** `gv` válido; ou referrer de host da loja; ou sem referrer, sem clique de anúncio e com `toqueDeDentro`. */
export function chegouDeDentro(c: Chegada, hostsDaLoja: readonly string[]): boolean;   // `dominios` + `checkout`
/**
 * Sem visita guardada; ou 30 minutos parada; ou chegada **de fora** com marca diferente de "" e da guardada. Com `gv`
 * válido nunca abre: a visita é a dele.
 */
export function abreVisita(guardada: VisitaGuardada | null, c: Chegada, hostsDaLoja: readonly string[], agora: number): boolean;

// pacote.ts — corpo de POST /api/p/j: text/plain com JSON, até 8 KB
export type Pacote = {
  v: 1;
  k: string;            // gs_… (loja) ou gw_… (chat da loja)
  g: string;            // chave do visitante
  s: string;            // chave da visita (mesmo formato)
  c: 0 | 1 | 2;         // 0 sem resposta, 1 pode, 2 só medir
  cv?: number;          // versão do aviso respondido
  d: "c" | "p" | "t";   // celular, computador, tablet
  o?: EntradaDaVisita;  // no primeiro pacote da visita; vai de novo se `fbp` ou `fbc` aparecerem depois
  e: EventoDoPacote[];  // 1 a 20
};
export type EntradaDaVisita = {
  w: Superficie; h: string; p: string; r?: string;   // host, caminho sem query, host do referrer (nunca o da própria loja)
  u?: { s?: string; m?: string; c?: string; t?: string; n?: string };  // utm source, medium, campaign, term, content
  a?: string;                                        // `ad_id` da URL: só dígitos, até 25
  x?: Partial<Record<"fbclid" | "gclid" | "gbraid" | "wbraid" | "ttclid" | "fbc" | "fbp", string>>;
};
export type EventoDoPacote = {
  i: string;            // 16 caracteres; repetir não conta de novo
  t: (typeof TIPOS_DE_EVENTO)[number]; a: number;    // quando, em ms; o servidor limita a [agora − 24 h, agora + 5 min]
  h: string; p: string;
  l?: string; r?: string; n?: number;         // rótulo (até 120), produto (até 80), valor
};
export function lerPacote(texto: string): { ok: true; pacote: Pacote } | { ok: false };
/** A hora do evento em [agora − 24 h, agora + 5 min]. `lerPacote` não sabe que horas são: quem grava (J3) chama. */
export function tempoDoEvento(a: number, agora: number): number;

// entrada.ts — usa classificarOrigem. Fonte que ele não conhece inteira vale pelo começo, até o primeiro "-" ou "_":
// `google-perfil` é Google, `ig_stories` é Instagram (de duas letras, só `ig`, `fb` e `wa`). `bio` e `bio-…` são orgânico,
// na rede do referrer ou, sem ele, no Instagram. `ads-…` e `anuncio-…` são pago (J1b), no canal do clique ou do referrer
// ou, sem eles, com o próprio nome. `grupo` e `grupo-…` são WhatsApp. `chat-girumo` é link do próprio chat:
// `direto`. (Link de loja de verdade vem assim, quase sempre sem `utm_medium`.)
// Vira "grupo" quando o canal é WhatsApp ou o meio é grupo/privado, **e o clique não é pago** ("WhatsApp (pago)" continua
// `pago`).
// utm_term é a PALAVRA em canal de busca (Google, Bing) e o CONJUNTO nos outros (é como a Meta preenche).
// "nome|120210000000000000" no utm_content: nome à esquerda, id do anúncio à direita.
export type EntradaClassificada = {
  canal: string; tipo: TipoDaEntrada;
  campanha: string | null; conjunto: string | null; anuncio: string | null; anuncioId: string | null;
  palavra: string | null;
};
export function classificarEntrada(e: EntradaDaVisita): EntradaClassificada;

// caminho.ts — sem query nem fragmento, sem barra no fim, minúsculo no host, até 200 caracteres; id longo vira ":id"
export function caminhoLimpo(url: string): { host: string; caminho: string } | null;

// funis.ts
export type QuandoDaFaixa =
  | "visita" | "interesse" | "clique" | "produto" | "sacola" | "checkout" | "form" | "chat" | "whatsapp" | "conversa"
  | "grupo" | "contato" | "grupo_entrada" | "pedido" | "pago";
export type Funil = { chave: ChaveDoFunil; nome: string; faixas: { nome: string; quando: QuandoDaFaixa }[] };
export const FUNIS_PRONTOS: readonly Funil[];                 // nomes e faixas da spec, "Funis prontos"
export function funilDoCaminho(caminho: string): FunilPronto | null;   // palpite; a loja corrige na tela
```

**As faixas de cada funil** (os nomes na tela são os da spec; `FUNIS_PRONTOS` é o único lugar que as lista):

| Funil | `quando` de cada faixa, na ordem |
|---|---|
| `todos` e os da loja (`f_…`) | `visita`, `interesse`, `contato`, `pedido`, `pago` |
| `vip` | `visita`, `contato`, `grupo`, `grupo_entrada`, `pago` |
| `x1` | `visita`, `chat`, `whatsapp`, `pedido`, `pago` |
| `loja` | `visita`, `produto`, `sacola`, `checkout`, `pago` |
| `catalogo` | `visita`, `produto`, `whatsapp`, `contato`, `pago` |
| `quiz` | `visita`, `form`, `contato`, `pedido`, `pago` |
| `bio` | `visita`, `clique`, `contato`, `pedido`, `pago` |

Na loja com o número do atendimento ligado (W2), o servidor manda `conversa` no lugar de `whatsapp`.

**De onde sai cada `quando`** (a pessoa passa se qualquer visita dela no funil cumpre):

| `quando` | Regra |
|---|---|
| `clique`, `produto`, `sacola`, `checkout`, `form`, `chat`, `whatsapp`, `conversa`, `grupo` | o tipo está em `journey_visits.did` |
| `interesse` | `did` tem `produto`, `video`, `chat`, `sacola`, `frete`, `checkout`, `whatsapp` ou `conversa` |
| `contato` | a pessoa tem chave de telefone ou e-mail |
| `grupo_entrada` | `leads.entered_at` do mesmo telefone, da visita até 7 dias depois (o relatório de hoje conta do cadastro; aqui é da visita, porque nem todo mundo se cadastra) |
| `pedido`, `pago` | venda da pessoa com data dentro do período, não cancelada (ou `paga`), com visita dela no funil até a hora da venda (V8) e dentro da janela |

Sai de `did`, e não de `journey_events`, porque o evento é apagado em 90 dias e o relatório vai a 400.

### Banco do rastro (J1)

Toda tabela: `tenant_id uuid not null references public.organizations(id) on delete cascade`, RLS ligado, uma policy
`select` com `app.has_membership(tenant_id)`, escrita revogada de `authenticated`, `anon` sem nada, `service_role` com
tudo. Entre as tabelas `journey_*`, FK composta `(tenant_id, …)`; quando apaga só a ligação, `on delete set null
(<a coluna>)`, nunca o `tenant_id`. `orders` e `leads` só têm `id` único: para elas a FK é simples e a função confere a
loja. Funções `security definer` com `set search_path = ''`, executadas só por `service_role`.

| Tabela | Colunas além de `tenant_id` |
|---|---|
| `journey_sites` (pk `tenant_id`) | `site_key` único `^gs_[a-z0-9]{16}$`; `allowed_domains text[]` ≤ 20; `checkout_hosts text[]` ≤ 5 (domínio do pagamento); `consent jsonb` (abaixo); `own_keys text[]` (chaves de telefone da própria loja); `window_days int` 90, de 7 a 180; `custom_funnels jsonb` ≤ 5; `muted_alerts jsonb` (aviso → até quando fica calado, X2); `created_at`, `updated_at` |
| `journey_visitors` (pk `id`) | `visitor_key` `^[0-9a-hjkmnp-tv-z]{26}$`; `code` gerada: `upper(left(visitor_key, 5))`; `person_id`, `person_via`, `person_at`; `device`; `consent`, `consent_at`, `consent_version`; `first_seen_at`, `last_seen_at`. Único `(tenant_id, visitor_key)`; índice `(tenant_id, code)` |
| `journey_visits` (pk `id`) | `visitor_id`; `visit_key` único por loja; `person_id`, `person_via`, `person_at`; `started_at`, `last_at`; `surface`; `landing_host`, `landing_path`, `referrer_host`; `utm_source`, `utm_medium`, `utm_campaign`, `utm_term`, `utm_content`; o que `classificarEntrada` leu: `channel`, `kind`, `campaign`, `adset`, `ad`, `ad_id`, `keyword`; `fbclid`, `gclid`, `gbraid`, `wbraid`, `ttclid`, `fbc`, `fbp`; `city`, `region`; `did text[]` (tipos de evento vistos na visita, sem repetir e em ordem alfabética); `pages text[]` ≤ 40, cada uma como `host` + `caminho`; `products text[]` ≤ 40; `contact_at`, `whatsapp_at`, `cart_at`, `checkout_at`; `consent`; `origin` (`etiqueta`, `servidor`, `retroativo`). Índices `(tenant_id, started_at desc)`, `(tenant_id, person_id, started_at)`, `(tenant_id, visitor_id, started_at)`, `(tenant_id, gclid)` e `(tenant_id, fbp)` parciais |
| `journey_events` (pk `id bigint`) | `visit_id` (apaga junto); `event_key` único por loja; `kind`; `at`; `host`, `path`, `label`, `product`, `value numeric(12,2)`; `received_at`. Índices `(tenant_id, at desc)`, `(tenant_id, visit_id)`, `(tenant_id, product, at)` parcial |
| `journey_people` (pk `id`) | `merged_into`; `lead_id`; `first_seen_at`, `created_at` |
| `journey_keys` (pk `tenant_id, kind, value`) | `person_id`; `shared boolean`; `source`; `first_seen_at`, `last_seen_at` |
| `journey_pages` (pk `tenant_id, host, path`) | `funnel`; `source` (`auto`, `manual`, `modelo`); `ignored`; `form` (`nenhum`, `achado`, `ligado`, `desligado`); `first_seen_at`, `last_seen_at`. Teto de 500 por loja |

`consent`: `{ modo: "sem_aviso" | "aviso", versao: number, texto: string | null, link: string | null, sem_visita: boolean,
declarado_em: string | null, declarado_por: string | null }`. `sem_visita` (padrão `true`) é o interruptor da venda de quem
nunca abriu o site; `declarado_*` é a loja dizendo que pode usar a própria lista em anúncio.

`tenant_settings.journey_enabled boolean not null default false`, com o gatilho de guarda igual ao do chat.
`site_captures.source` passa a aceitar também `form` e `pagina`.

**O funil mora só em `journey_pages.funnel`.** Nem a visita nem o crédito guardam cópia: "visita do funil X" é
`pages && (páginas do funil X)`, e funil próprio da loja usa a lista de páginas dele em `custom_funnels`. Assim, a loja
corrige o funil de uma página e o passado inteiro muda junto, sem reprocessar.

```
journey_ingest(p_tenant uuid, p_corpo jsonb)
  returns table (visit_id uuid, visitor_id uuid, person_id uuid)
  -- uma transação: visitante, visita, eventos (repetido não conta), listas da visita, *_at (o menor vale), páginas.
  -- `visit_key` que já é de outro visitante: não grava nada e devolve nulos (visita não muda de visitante).
  -- página nova entra com o funil do corpo; página que já existe nunca tem o funil trocado aqui.
  -- `form` ou `form_inicio` numa página com `form = 'nenhum'` vira `achado`
journey_identify(p_tenant uuid, p_visitante text, p_visita text, p_chaves jsonb, p_via text, p_lead uuid, p_quando timestamptz)
  returns uuid            -- a pessoa que ficou
journey_merge(p_tenant uuid, p_fica uuid, p_sai uuid) returns uuid   -- usada pelo identify e pelo botão "Unir com outra pessoa"
journey_forget(p_tenant uuid, p_pessoa uuid) returns boolean
journey_clean(p_dias_evento int, p_dias_visita int, p_limite int) returns jsonb
```

No J1 estas funções só conhecem as tabelas do J1. **O V1 reescreve `journey_merge`, `journey_forget` e `journey_clean`**
para alcançar as vendas, e o C3 reescreve as duas primeiras para os públicos: quem cria tabela com `person_id` cuida
delas no mesmo PR.

**O V1 também limpa página velha.** O teto de 500 páginas por loja nunca se libera sozinho, então `journey_clean` apaga a
linha de `journey_pages` com `source = 'auto'`, `ignored = false`, `form` em `nenhum` ou `achado` e `last_seen_at` mais velho
que `p_dias_visita`, que é quanto a visita vive: antes disso, a visita antiga sairia do funil dela nos relatórios de período
longo. Loja com mais de 400 páginas usa `p_dias_evento` no lugar, para liberar o teto de quem inventa caminho. Nunca apaga
página `manual`, `modelo`, ignorada ou com formulário `ligado` ou `desligado` pela loja. Por isso, a tela que corrige o funil
de uma página grava `source = 'manual'` (T4).

**O que o J1 ensinou a quem vem depois:** as funções não olham `journey_enabled` (quem confere é a rota ou o cron);
`journey_identify` não cria visitante (chamar `journey_ingest` antes) e devolve nulo quando nenhuma chave serve; e-mail que só
veio por `cadastro`, `formulario` ou `chat` não é prova; `journey_clean` roda uma por vez e devolve zeros se outra estiver no
ar.

**Regras do `journey_identify`** (é o que a revisão confere primeiro):
1. **Travas.** Trava consultiva por loja e chave, sempre na mesma ordem; depois, as pessoas envolvidas com `for no key
   update` (`for update` dá impasse com o `journey_ingest`), em ordem de id, seguindo `merged_into` até o fim. Sem impasse e
   sem ciclo.
2. Chave que está em `own_keys` da loja é ignorada.
3. **Chave forte** é o telefone e o id de um provedor (`whatsapp`, `instagram`, `yampi`, `bling`). Ninguém com ela: cria a
   pessoa. Uma: é ela. Mais de uma, na mesma chamada: **junta**. A mais antiga fica, as outras apontam `merged_into`, e
   chaves, visitas e visitantes mudam de dono.
4. **E-mail nunca junta pessoas com telefones diferentes.** Livre: fica com a pessoa da chamada. De uma pessoa sem
   telefone: as duas viram uma. De uma pessoa com outro telefone: vira `shared` e não identifica mais ninguém (é o e-mail
   da família, ou o da loja).
5. **Porta em que a pessoa digita não junta nem toma.** Com `p_via` `cadastro`, `formulario` ou `chat`, qualquer um digita
   o telefone de um e o e-mail de outro. Vale a pessoa do telefone (ou a do e-mail, se só ele veio); chave que já tem dono
   não muda de dono nem vira `shared`. E-mail que só chegou assim não conta no teto da regra 6 e não junta com quem tem
   telefone ou provedor (vira `shared`); porta forte que traz o mesmo e-mail da mesma pessoa o confirma.
6. Junção que deixaria a pessoa com mais de cinco telefones ou cinco e-mails não acontece: a chave de provedor que ligou
   as duas vira `shared`.
7. `p_visitante` pode ser nulo (contato do Bling). Com visitante, vale **a última prova** (`p_quando` ≥ `person_at`): o
   visitante e a visita informada passam a ser dessa pessoa; as outras visitas dele **sem pessoa** viram dela, com a mesma
   `person_via`; visita que já é de outra pessoa não muda. É o que separa duas clientes no mesmo celular e conserta o
   telefone digitado errado na primeira vez. Prova melhor da **mesma** pessoa (o código, depois do cadastro) sobe a
   `person_via` das visitas dela naquele navegador; prova pior nunca desce.
8. Repetir a mesma chamada não muda nada.

**O corpo de `journey_ingest`** (o J1 lê, o J3 e o J5 montam). As chaves têm o nome das colunas:

```ts
export type CorpoDaIngestao = {
  visitor_key: string; visit_key: string; at: string;               // ISO
  device: Aparelho; consent: Consentimento; consent_version: number | null;
  origin: "etiqueta" | "servidor" | "retroativo"; surface: Superficie;
  entry: null | {                                                   // repetida só completa campo vazio; nula não apaga
    landing_host: string; landing_path: string; referrer_host: string | null;
    utm_source: string | null; utm_medium: string | null; utm_campaign: string | null; utm_term: string | null; utm_content: string | null;
    channel: string; kind: TipoDaEntrada; campaign: string | null; adset: string | null; ad: string | null;
    ad_id: string | null; keyword: string | null;
    fbclid: string | null; gclid: string | null; gbraid: string | null; wbraid: string | null; ttclid: string | null;
    fbc: string | null; fbp: string | null;
  };
  city: string | null; region: string | null;
  events: { event_key: string; kind: TipoDeEvento; at: string; host: string; path: string;
            label: string | null; product: string | null; value: number | null }[];
  pages: { host: string; path: string; funnel: FunilPronto | null; source: "auto" | "modelo" }[];
};
```

`journey_forget` apaga as chaves e a pessoa, troca a `visitor_key` por outra aleatória, limpa cliques de anúncio e
cidade das visitas, e tira pessoa, telefone e visitante das vendas (o valor e o crédito ficam, sem dono, com
`forgotten_at`). A visita dela num navegador que hoje é de outra pessoa vai para um visitante novo, sem dona.
`journey_ingest` guarda no máximo 200 eventos por visita. `journey_clean` nunca apaga o visitante de uma
pessoa que respondeu "só medir": a resposta dela tem de durar mais que a visita.

### Coletor (J3)

- `POST /api/p/j` — `text/plain`, até 8 KB. Robô (`isBotUserAgent`), tamanho e formato (`lerPacote`) são vistos antes da
  resposta, que é sempre **204**; o resto corre em `after()`, nesta ordem: loja pela chave (cache 5 min) e ligada →
  `Origin` autorizado → teto (60 por minuto por IP e loja, 3.000 por minuto por loja) → joga fora evento com `host` que
  não é da loja e referrer que é dela (`dominios` ou `checkout`), classifica a entrada, lê cidade e estado dos cabeçalhos
  da Vercel e chama `journey_ingest`. Recusa não dá dica, nem pelo tempo. Nunca grava IP nem user-agent; e-mail em
  rótulo, produto e UTM, e telefone e CPF em rótulo, viram `:id`.
- `POST /api/p/j/contato` — `{ v:1, k, g, s, c, cv?, o?, i, h, p, t?, m?, n? }`: `i` é o id do envio (16 caracteres), `h` e
  `p` a página, `t`, `m` e `n` telefone, e-mail e nome. `cv` vai sempre que a pessoa respondeu ao aviso (com o aviso
  ligado, sem `c: 1` e `cv` o cadastro sai sem `fbclid`, `fbc` e `fbp`), e `o` enquanto o primeiro pacote não saiu, senão
  a origem se perde. Mesma ordem; tetos de 6 por minuto por IP e loja, 300 por minuto por loja e 5 por hora por telefone.
  **Com telefone:** grava `site_captures` (`source = 'form'`, `event_id = i`) com a origem de `origemParaCadastro` e chama
  `journey_identify`. **Só com e-mail:** identifica e não grava linha (`site_captures.whatsapp` é obrigatória). Só para
  formulário que a loja ligou na tela Rastreamento.
- **Hora da resposta (J1b).** Pacote e contato ganham `ct?: number`: segundos desde 1970, sempre ao lado de `cv`. Vale a
  resposta mais nova, limitada a agora (a hora é do relógio do aparelho), e empate vale "só medir"; sem `ct`, vale a hora
  do pacote. GPC manda `c: 2` sem `cv` nem `ct`.
  `lerPacote` recusa o pacote inteiro com campo que não conhece: a etiqueta só manda `ct` depois do J1b no ar (J4b).
- `GET /api/p/j/c/<chave>` — público, `Access-Control-Allow-Origin: *`, CDN 5 min: `{ ligado: boolean, loja: string,
  dominios: string[], aviso: null | { versao, texto, link }, forms: string[], checkout: string[] }`. Loja desligada:
  `{ "ligado": false }`. `loja` são os 8 primeiros caracteres do sha256 do `tenant_id`; `dominios`, os hosts que trocam
  `?gv=` entre si (autorizados, domínio próprio ativo e o host público da Girumo); `forms`, as páginas (`host` +
  `caminho`) com `journey_pages.form = 'ligado'`.
- Fica em `/api/p/` de propósito: já é liberado no domínio do lojista (`customHostRoute`) e fora do middleware no host da
  Girumo. O teto mora no handler, como em `/api/p/track`.

**Stores** (`lib/stores/jornada-*.ts`, todas com `.eq("tenant_id", …)`):

```ts
// jornada-sites.ts
export async function lojaPelaChave(                                               // gs_ ou gw_; null se desligada
  chave: string, podeBuscar?: () => Promise<boolean>): Promise<SiteDaJornada | null>;  // só chamado fora do cache
export async function lerSite(tenantId: string): Promise<SiteDaJornada>;            // cria na primeira vez
export async function salvarSite(tenantId: string, muda: MudancaDoSite): Promise<SiteDaJornada>;
export async function jornadaLigada(tenantId: string): Promise<boolean>;            // cache de 5 min; é a do caminho vivo
export async function origemAutorizadaNaLoja(site: SiteDaJornada, origin: string | null): Promise<boolean>;
export async function enderecosDaLoja(site: SiteDaJornada): Promise<EnderecosDaLoja>;  // com o par www; cache de 5 min
export async function formulariosLigados(tenantId: string): Promise<string[]>;      // host + caminho
export function esquecerJornada(tenantId: string): void;                            // derruba o cache desta instância
export function marcaDaLoja(tenantId: string): string;                              // o `loja` da configuração pública
// jornada-visitas.ts
export async function gravarPacote(tenantId: string, corpo: CorpoDaIngestao): Promise<VisitaGravada>;
export async function identificar(tenantId: string, i: Identificacao): Promise<string | null>;  // null: nenhuma chave serve
export async function respostaDoVisitante(tenantId: string, visitante: string): Promise<Consentimento>;
export async function visitantePeloCodigo(tenantId: string, codigo: string, ate: Date): Promise<VisitanteAchado | null>;
export async function visitantePeloFbp(tenantId: string, fbp: string, em: Date): Promise<VisitanteAchado | null>;  // 24 h
/** UTM, cliques e página da última visita não direta do visitante, para a linha nova de `site_captures`. */
export async function origemParaCadastro(tenantId: string, visitante: string,
  pessoa?: { whatsapp: string; emailHash?: string | null }): Promise<OrigemParaCadastro | null>;
export async function esquecer(tenantId: string, pessoaId: string): Promise<boolean>;
```

- `visitantePeloCodigo`: nos 30 dias antes de `ate`, primeiro quem tocou no WhatsApp. Dois visitantes empatados no mesmo
  degrau devolvem nulo: o código é curto, pode repetir ou ser imitado, e empate não é prova.
- `origemParaCadastro` existe porque os relatórios de hoje usam o cadastro **mais novo** da pessoa
  (`attribution_report` e `origemDaVenda`, em `lib/bling/processar-pedido.ts`): uma linha nova sem UTM apagaria o anúncio
  que trouxe a cliente. Toda linha que a Jornada grava em `site_captures` (`form` no J3, `pagina` no M3) usa ela, **e
  passa a pessoa**: visita sem campanha cede a vez ao último cadastro dela, se ele tiver campanha e até 90 dias.
- **Aceito de propósito.** A linha que herda a origem conta 90 dias de novo, e um formulário forjado com o telefone de uma
  cliente pode mudar o crédito da próxima venda. As duas coisas só alcançam os relatórios de hoje e já valem para o
  formulário público que existe; o funil novo usa a data e a origem da visita. O teto por telefone segura o abuso.
- Página inventada não ocupa o teto de 500 para sempre: o V1 limpa (ver `journey_clean`). `own_keys` começa vazio, e quem
  preenche é a tela Rastreamento (T4).

### Etiqueta (J4)

Fonte em `lib/jornada/medidor/`, empacotada por `scripts/build-chat-widget.mjs`: dentro de `public/chat/w.js` (teto
sobe de 6 para 11 KB com gzip) e sozinha em `public/j/t.js` (até 7,5 KB). A partir do J4b, 11,5 e 8 KB. A linha do `t.js`:
`<script async src="https://www.girumo.com.br/j/t.js" data-girumo="gs_…"></script>`.

- **Começa** lendo `GET /api/p/j/c/<chave>`. `ligado: false` → não faz mais nada. Até a resposta, os eventos esperam na
  memória; nada sai do navegador nem é gravado antes disso.
- **Chave** em `localStorage["girumo_g"]` e no cookie `_gj` (400 dias, `SameSite=Lax`, `Secure`, no domínio-pai quando o
  site autorizado permite). **No host da Girumo, que é o mesmo para todas as lojas, todo nome leva o sufixo da loja**:
  `girumo_g_<loja>`, `_gj_<loja>` e a sacola (M9a).
- **Visita** em `localStorage["girumo_v"]` (`VisitaGuardada`) e no cookie `_gjv` (`<visita>.<marca>`, 30 minutos
  renovados a cada evento), com o mesmo domínio e o mesmo sufixo da chave. Quando nasce outra: `abreVisita`.
- **Resposta do aviso** no cookie `_gjc`: `<1|2>.<versão>.<segundos em base 36>`, com o mesmo domínio e sufixo. Na leitura a
  hora é opcional; entre duas respostas vale a mais nova, e empate vale "só medir".
- **Link de dentro não muda a origem.** Quem chega de dentro (`chegouDeDentro`) continua a visita, e a UTM e o referrer
  da URL não contam; se a visita já parou há 30 minutos, a nova nasce `direto`. É o caso do link do chat com `utm_source`
  próprio e do botão da bio: sem isso, eles tomariam o crédito do anúncio que trouxe a pessoa. O toque em link da própria
  loja fica marcado por 2 minutos, para a página que chega sem referrer.
- **Página**: entrada e troca de endereço sem recarregar. **Clique**: link, botão e `[data-girumo-evento]`, com o texto
  até 60 caracteres (nunca valor de campo).
- **WhatsApp**: link `wa.me`, `api.whatsapp.com` ou `whatsapp://` ganha o código no texto na hora do toque
  (`comCodigo`), sem impedir o clique. O toque no WhatsApp de dentro do chat do site é o mesmo evento `whatsapp`. **Grupo**: link `chat.whatsapp.com` vira `grupo`; o `/r/` e o `/c/` da Girumo já
  registram no servidor.
- **Yampi**: link de pagamento (`/r/<TOKEN>` nos hosts de `checkout`, ou token de 10 maiúsculas e números em qualquer
  host; também `TOKEN:2,TOKEN:1`, que é a sacola) ganha `metadata[gj]=<chave do visitante>`; o que já existe na URL fica.
  Link `/r/<slug>` da Girumo é minúsculo e segue a regra da troca de domínio.
- **Botão sem link** (o site põe na sacola por script, ou abre o WhatsApp pelo próprio servidor): vale
  `data-girumo-evento`; sem ele, o texto do botão, sem acento e em minúsculas: "whatsapp" → `whatsapp`; "adicionar ao
  carrinho" ou "à sacola" → `sacola`; "calcular frete" → `frete`. Aí não há link para receber o código: o servidor da
  loja lê o cookie `_gj` e põe os 5 primeiros caracteres, em maiúsculas, no fim da mensagem.
- **Produto e sacola**: `data-girumo-produto`, depois `data-sku`, depois `Product` do dado estruturado da página.
- **Vídeo**: 3 s, 50% e fim. **Formulário**: começou e enviou (sem conteúdo).
- **Contato do formulário (J4b):** só na página que a loja ligou (`forms`), um segundo arquivo, `public/j/f.js`, lê telefone,
  e-mail e nome no envio e manda a `POST /api/p/j/contato`. Nenhum outro campo.
- **Troca de domínio**: link para outro host de `dominios` ganha `?gv=` (`montarGv`); quem recebe confere a loja e o
  tempo (`lerGv`), guarda o visitante e a visita no lugar dos que tinha e tira da URL.
- **Envio**: `sendBeacon`, com `fetch` `keepalive` de reserva; a cada 5 s com fila, ao esconder a página e antes de sair.
- `window.Girumo = { visita(): string; consentimento(v: "pode" | "so_medir"): void; evento(nome: string, dados?): void }`.
  `visita()` é `<visitante>.<visita>`, com `.2` no fim quando a resposta é "só medir" (ou há GPC); no chat,
  `jornada: { g, s, c?: 2 }`. Só a restrição viaja: se o pacote da etiqueta se perder, o contato de quem disse "só medir"
  não vira conversão. "Pode" não viaja, e a falta dele vale como sem resposta.
- Nada lança para fora; `navigator.globalPrivacyControl` ligado vale como "só medir".

### Superfícies da Girumo (J5)

```ts
// lib/jornada/servidor.ts
export type VisitaDoServidor = {
  visitante: string; visita: string; cookies: string[]; registrar(eventos: EventoDoServidor[]): void;   // em after()
};
/** null = loja desligada, robô ou `HEAD`. Nunca lança. */
export async function visitaDoServidor(
  req: Request, o: { tenantId: string; superficie: Superficie; funil: FunilPronto | null; caminho: string },
): Promise<VisitaDoServidor | null>;
```

Lê `?gv=` ou os cookies (`_gj` e `_gjv`); sem nenhum, cria. Quem decide entre continuar e abrir outra visita é
`abreVisita`, a mesma da etiqueta. O nome do cookie sai do `tenant_id` (`marcaDaLoja`), sem mais uma leitura: uma loja
nunca enxerga a outra no host da Girumo, e no domínio da loja vale o `_gj` simples. `jornadaLigada` corre **em paralelo**
com as leituras que a rota já faz e tem 150 ms: passou disso, vale "desligada" naquele acesso. Falhou qualquer coisa: a
página ou o redirecionamento seguem como hoje.

### Banco da venda (V1)

| Tabela | Colunas além de `tenant_id` |
|---|---|
| `journey_sales` (pk `id`) | `order_id`, `bling_order_id bigint`, `yampi_order_id text` (cada um único por loja quando existe); `yampi_number`, `store_number` (o número da loja no pedido do Bling, se a P6 confirmar); `person_id`, `phone_key`; `status` (`aberta`, `paga`, `cancelada`); `sold_at`, `paid_at`; `value numeric(12,2)`; `yampi_at` (o `updated_at` do último aviso aplicado); `first_purchase boolean`; `items jsonb`; `visitor_id` (achado por código ou metadata), `visitor_via`; `declared` (`instagram`, `google`, `grupo`, `indicacao`, `loja_fisica`, `ja_era_cliente`, `outro`), `declared_by`, `declared_at`; `detail_pending boolean`; `credited_at`; `forgotten_at`; `updated_at` |
| `journey_sale_credits` (pk `sale_id, model`) | `model` (`ultimo`, `primeiro`); `via` (`visita`, `recompra`, `grupo`, `declarada`, `nenhuma`); `certainty`; `visit_id`; `kind`, `channel`, `campaign`, `adset`, `ad`, `ad_id`, `keyword`; `landing` (`host` + `caminho` da entrada) |
| `journey_sources` (pk `tenant_id, source`) | `cursor text`; `last_ok_at`, `last_signal_at`, `last_error`; `state jsonb` |

**`order_id` cai para nulo quando a venda é apagada** (`on delete set null (order_id)`), e não há CHECK de "pelo menos um
id": com ele, apagar uma venda em Vendas passaria a dar erro. Linha sem nenhum dos três ids não conta em lugar nenhum, e
a faxina a leva. O Bling apaga a linha de `orders` quando o pedido deixa de ser venda e cria outra se ele voltar
(`lib/bling/pedido-girumo.ts`): a linha da Jornada fica, com o código e a origem contada pela cliente.

```
journey_sale_upsert(p_tenant uuid, p_venda jsonb) returns uuid
journey_credit_save(p_tenant uuid, p_creditos jsonb) returns integer                -- os dois créditos de uma vez, por venda
journey_orders_missing(p_tenant uuid, p_desde timestamptz, p_limite int)
  returns table (order_id uuid, bling_order_id bigint, phone text, lead_id uuid, value numeric, created_at timestamptz, source text)
  -- as linhas de `orders` ainda sem venda na Jornada; `bling_order_id` sai de `bling_orders.order_id`, para a venda que o
  -- Bling recriou reencontrar a linha dela
```

**Uma linha por pedido.** `journey_sale_upsert`, com trava consultiva por loja, procura nesta ordem:
1. o próprio id (`bling_order_id`, `yampi_order_id` ou `order_id`);
2. `store_number` do Bling = `yampi_number`, quando existir;
3. a mesma `phone_key`, o mesmo valor e até 3 dias de diferença, só entre linhas que **ainda não têm par**. Mais de uma: a
   de data mais perto; empate, a mais antiga. Como quem já tem par sai da procura, dois pedidos iguais da mesma pessoa
   formam dois pares. Dois números conhecidos e diferentes nunca casam por aqui, e pedido recusado e refeito na Yampi casa
   com o que valeu, antes da data mais perto.

O passo 3 casa Yampi com Bling. Em loja sem Bling, casa Yampi com a venda lançada à mão. Se o número chegar depois e
mostrar que duas linhas são o mesmo pedido, a que tem `order_id` **absorve** a outra: visitante, itens, origem contada e
crédito passam para ela, e a outra sai.

**Situação de cada fonte:**

| Fonte | `paga` | `aberta` | `cancelada` | Não cria venda |
|---|---|---|---|---|
| Bling (`bling_orders.kind`) | `venda` | `pedido` em outra situação | `pedido` com situação de base Cancelado; `excluido` | `ignorado` |
| Yampi (`status.data.alias`) | `paid`, `handling_products`, `invoiced`, `ready_for_shipping`, `on_carriage`, `ready_for_pickup`, `shipment_exception`, `delivered` | `created`, `waiting_payment`, `authorized` | `cancelled`, `refused` | alias desconhecido: guarda como `aberta` e anota em `last_error` |
| Lançada à mão (`orders`) | sempre | – | – | – |

Os avisos da Yampi não chegam em ordem: vale o de `updated_at` mais novo (`yampi_at`), e o mais velho é ignorado. Linha
com os dois lados: vale a situação do Bling, e a da Yampi fica em `yampi_status`. Apagada a venda lançada à mão, um gatilho
faz `status` voltar a seguir a Yampi.

**Campo ausente ou nulo é "não mexe".** Para dizer que o pedido não tem dona (o contato virou "Consumidor final"), quem
chama manda `sem_pessoa: true` (`semPessoa` em `gravarVenda`): a linha sem par na Yampi perde a pessoa e o telefone, e o
crédito é refeito. Com par na Yampi não muda, porque lá a pessoa veio de outra prova.

**Quem manda no vendido.** `orders` é a lista de vendas que a Girumo já mostra, e o relatório **parte dela**: valor e data
saem de `orders`, com ou sem linha na Jornada (sem linha, conta como "sem origem"). A linha guarda a situação da fonte, e
quem decide é o relatório: em loja com Bling, paga na Yampi e ainda sem venda em `orders` aparece nos abertos e não soma;
em loja sem Bling, soma ao lado das lançadas à mão. "Com Bling" é a regra de `blingAtivo` (`lib/stores/vendas.ts`). Assim, em loja com Bling, o Vendido da Jornada é
igual ao de hoje por construção, e não por sorte.

```ts
// lib/jornada/credito.ts (V1) — puro; a única regra de crédito do produto
export type VisitaParaCredito = {
  id: string; em: Date; tipo: TipoDaEntrada; canal: string; via: ViaDaLigacao | null;
  campanha: string | null; conjunto: string | null; anuncio: string | null; anuncioId: string | null;
  palavra: string | null; pagina: string | null;
};
export type Credito = {
  via: "visita" | "recompra" | "grupo" | "declarada" | "nenhuma"; certeza: Certeza; visitaId: string | null;
  tipo: TipoDaEntrada | null; canal: string | null; campanha: string | null; conjunto: string | null;
  anuncio: string | null; anuncioId: string | null; palavra: string | null; pagina: string | null;
};
export type VendaParaCredito = {
  em: Date; pagaEm: Date | null;                                 // a hora do pagamento, que só a Yampi diz (V8)
  primeiraCompra: boolean; visitas: VisitaParaCredito[];
  entradaNoGrupo: { em: Date; grupo: string } | null;
  estavaNoGrupo: boolean;                                        // pela lista de membros, sem a data da entrada (V5)
  declarada: string | null;
  daPrimeira: { ultimo: Credito; primeiro: Credito } | null;     // o crédito já gravado da primeira compra da pessoa
};
export function creditos(v: VendaParaCredito, janelaDias: number): { ultimo: Credito; primeiro: Credito };
```

- **último**: a visita mais nova com `tipo` diferente de `direto`, do começo da janela até a hora do pedido; só havendo
  direta, a direta mais nova.
- **primeiro**: a visita mais antiga da pessoa que não seja direta, sem janela; só havendo direta, a direta mais antiga.
- **Até a hora do pedido**, nos dois (V8): a dele ou a do pagamento, a que vier antes, com 5 minutos de folga; o pedido que
  só tem o dia vale até o fim dele. O funil faz a mesma conta no banco, em `journey_rel_sale_visits`.
- **Sem visita, a mesma escada nos dois:** recompra (herda origem e certeza da primeira compra, se ela tem origem) →
  grupo (entrou antes do pedido) → declarada → grupo (já estava nele no dia da compra, V5) → nenhuma. Recompra com visita
  dentro da janela credita a visita.
- **grupo**: `tipo` = `grupo`, canal "WhatsApp", certeza `telefone`. **declarada**: o canal é o que a cliente contou;
  `tipo` = `grupo` se ela disse grupo e `indefinido` no resto (quem conta não sabe dizer se era anúncio). **nenhuma**:
  `tipo` nulo, "sem origem".
- `first_purchase` = não há venda anterior **paga** da mesma pessoa, nem ela contou, nesta venda ou antes, que já era
  cliente (V6): pedido aberto e nunca pago não faz da compra seguinte uma recompra. É refeito junto com o crédito, nas outras vendas da pessoa também: cancelar a primeira faz da segunda a
  primeira, e pagar uma aberta mais antiga faz dela a primeira.

### Vendas (V2a, V2b, V2c)

`GET /api/cron/jornada` a cada 5 min (mais 07:00 UTC para a faxina), no molde de `cron/yampi`: tarefas independentes, cada
uma com trava, cursor em `journey_sources` e prazo próprio; falha de uma não segura as outras.

1. `bling` (V2a): linhas de `bling_orders` com `updated_at` depois do cursor → pessoa pelo contato (telefone, e-mail) →
   venda. Contato sem telefone nem e-mail ("Consumidor final") **não vira pessoa**: a venda entra sem dono.
2. `vendas` (V2a): `journey_orders_missing` dos últimos 90 dias, em toda rodada. É o que pega venda lançada com data
   passada, que um cursor por data perderia.
3. `yampi` (V2b): `yampi_events` por `received_at`. Carrinho → contato e sacola; pedido → venda, com itens (nome, SKU,
   quantidade, preço) e o visitante de `metadata[gj]` (no aviso, `metadata.data[]` com `{ key, value }`). Sem `gj`: com
   `utm_*`, `src`, clique ou `pagina` no aviso, vira uma visita `retroativo` (uma por compra, `sem_resposta`, e às vezes
   sem `landing_host`); sem nada disso, só o contato. A fonte é a primeira de `PARAMETROS_DA_FONTE` com valor. Mensagem de
   recuperação da própria Yampi (`WhatsApp_Yampi`; `Email` com meio `frequency…`) não é origem: vale o `src` que o carrinho
   já tinha. **A Girumo guarda
   esses avisos só 30 dias:** o cursor nunca pode ficar parado tanto tempo.
4. `credito` (V2a): vendas novas ou mudadas, e as dos últimos 7 dias uma vez por dia (contato que chegou depois).
5. `faxina` (V2a): `journey_clean(90, 400, …)`.

**O detalhe do pedido não mora no cron da Jornada** (V2c). O único cliente autorizado do Bling é o da sincronização, que
roda com a trava da loja: um segundo renovaria o token por fora e derrubaria a conexão. `detalhe` é o **último passo de
`sincronizarLoja`** (`lib/bling/sincronizar.ts`), depois da fila de pedidos e dentro da mesma trava, com teto por rodada:
venda com `detail_pending` → `GET /pedidos/vendas/{id}` → itens, número da loja e observação;
`codigosNoTexto(observação)` → `visitantePeloCodigo`. A observação **não é guardada**. O número da loja só passa a ser
gravado depois de 20 pedidos em que ele é igual ao da Yampi e nenhum em que é diferente, contados loja por loja (prova P6).

`reprocessar(tenantId, dias)` (V2c): cria visita `retroativo` para cada `site_captures`, `lp_captures` e sessão de chat com
origem, e refaz as vendas. Pula o cadastro que já tem visita medida e o que nasceu do chat (`chat_session_id`), para não
contar duas vezes. Roda pelo admin, uma vez por loja, e pode repetir. Visita `retroativo` **vale para o crédito e não
conta como visita no cone**: ninguém mediu aquela página.

### Relatório (T1)

Só `service_role`; período em dia de São Paulo, validado por `lib/resultados/periodo-anuncios.ts`.

```
journey_report(p_tenant uuid, p_de date, p_ate date, p_funil text, p_faixas text[], p_credito text, p_compras text) returns jsonb
journey_breakdown(p_tenant uuid, p_de date, p_ate date, p_por text, p_funil text, p_credito text, p_compras text) returns jsonb
journey_people_page(p_tenant uuid, p_de date, p_ate date, p_funil text, p_faixas text[], p_filtro text, p_busca text, p_depois text, p_limite int) returns jsonb
journey_person(p_tenant uuid, p_pessoa uuid) returns jsonb
journey_spend(p_tenant uuid, p_de date, p_ate date)
  returns table (platform text, campaign_id text, campaign text, adset_id text, adset text, ad_id text, ad text, cost numeric)
  -- a única fonte de gasto dos relatórios: na entrega 1 lê `ad_spend` por dia, com os ids nulos
journey_ad_match(p_tenant uuid, p_ad_id text, p_campaign text) returns text
  -- a campanha do gasto a que uma visita ou um crédito pertence: na entrega 1, o nome sem diferença de maiúscula e espaço
```

O G1a troca só o corpo das duas últimas.

| Parâmetro | Valores |
|---|---|
| `p_funil` | uma `ChaveDoFunil` |
| `p_faixas` | os `quando` do funil, na ordem, mandados pelo servidor a partir de `FUNIS_PRONTOS`; `quando` desconhecido é erro |
| `p_credito` | `ultimo`, `primeiro` |
| `p_compras` | `todas`, `primeira`, `recompra` |
| `p_por` | `origem`, `campanha`, `pagina`, `funil`, `palavra`, `produto` |
| `p_filtro` | `todos`, `sem_origem`, `comprou`, `voltou`, e `parou_1` a `parou_5` (chegou nessa faixa de `p_faixas` e não na seguinte) |

```ts
export type RelatorioDaJornada = {
  // da loja toda: não mudam com o funil escolhido
  vendido: number; pagos: number; abertos: number; gasto: number | null;       // gasto null sem `ads:manage`
  anterior: { vendido: number; pagos: number };
  certeza: { confirmada: number; telefone: number; declarada: number; nenhuma: number };   // em R$; somam o vendido
  tipos: { tipo: TipoDaEntrada | "sem"; valor: number; pedidos: number }[];                // somam o vendido
  dias: { dia: string; tipo: TipoDaEntrada | "sem"; valor: number }[];
  funis: { chave: ChaveDoFunil; nome: string; vendido: number }[];                         // a escolha do funil
  anuncios: Record<"google" | "meta" | "outra", NumerosDaRede> | null;                     // T6; null sem `ads:manage`
  // do funil escolhido
  doFunil: { vendido: number; pedidos: number; gasto: number | null };
  faixas: { nome: string; pessoas: number }[];             // cumulativas: cada uma ≥ a seguinte
  fora: { pedidos: number; valor: number } | null;         // só em `todos`: pedido sem visita medida antes
};
export type NumerosDaRede = {
  conta: boolean | null;                                   // null: nenhuma conectada; false: falta gasto dela no período
  gasto: number; vendido: number; pedidos: number; visitas: number;
};
export type LinhaDoCorte = {
  chave: string; nome: string; detalhe: string | null; tipo: TipoDaEntrada | "sem" | null; estimado: boolean;
  visitas: number; contatos: number; pedidos: number; vendido: number;
  viram: number | null; naSacola: number | null;           // só no corte `produto`
  gasto: number | null; retorno: number | null;            // null para quem não tem `ads:manage`
};
```

- **Quem está no cone:** pessoa com visita medida (`origin` `etiqueta` ou `servidor`) no funil dentro do período, mais
  quem pediu ou pagou no período e tem visita medida nele antes, dentro da janela. Quem chegou numa faixa conta em todas
  as de cima.
- **A conta fecha por pedido.** Todo pedido do período ou tem visita medida antes, e está no cone, ou está em `fora`.
  `fora.pedidos` conta abertos e pagos; `fora.valor` soma só os pagos, e `vendido` = pago com visita medida antes +
  `fora.valor`. Quem tem dois pedidos, um antes e um depois da primeira visita, tem um em cada lado.
- **Vendido de um funil** (`funis`, `doFunil`, corte `funil`) = as vendas que contam na faixa `pago` dele. A mesma venda
  pode estar em dois funis; a tela diz isso. **Gasto de um funil** = o gasto de cada campanha repartido na proporção das
  visitas dela que entraram por página do funil; em `todos`, o gasto inteiro.
- O banco devolve as faixas como números, na ordem de `p_faixas`; o nome entra no servidor.
- **O retorno é da rede que tem o gasto lido** (T6): venda de rede sem conta em dia não se divide pelo gasto da outra. O
  gasto lançado à mão não diz de que rede é e só aparece no `gasto` da loja.
- **O nome do link acha a campanha do Google pelos cliques** (T7, `journey_click_names`): 90% dos cliques do texto numa campanha
  só, e o texto só chega do Google. O que a loja aponta à mão ganha. Período que começa antes de a loja medir não reparte gasto
  entre as visitas.
- **Loja que começou a ser medida no meio do período não tem custo por pessoa** (T9): `GET /api/jornada/relatorio` traz
  `medidaDesde`, e o cone diz desde que dia conta as visitas. Ver `apps/web/system/jornada/T9-medida-desde.md`.
- **Na aba Anúncios, o custo e o retorno do total são das campanhas com gasto** (T8): lá entram cadastros sem campanha no link e de
  campanha de que não se sabe o gasto. `gasto: 0` na linha é campanha da conta sem gasto no período; `null`, campanha que não se conhece.
  Quem liga o link à campanha é o número do anúncio ou do conjunto, e depois o texto, como no funil (T10,
  `apps/web/system/jornada/T10-campanha-pelo-numero.md`). Link que só traz o número aparece com o nome da conta (T11,
  `apps/web/system/jornada/T11-nomes-na-aba.md`).
- `tipos` e o corte `origem` são exclusivos e somam o vendido. `pagina` e `produto` não são: a mesma venda aparece em
  cada um por onde passou. `produto` usa o valor do item; venda sem itens lidos aparece como "itens não lidos".
  `naSacola` sai de `journey_events`, que dura 90 dias: em período maior, conta só o que ainda existe, e a tela avisa.
- Rotas do T1: `GET /api/jornada/relatorio`, `/cortes`, `/pessoas`, `/pessoas/[id]`, `/planilha` (os parâmetros de
  `/cortes`); `POST /api/jornada/pessoas/[id]/esquecer` e `/unir`. Do T2: `GET /api/jornada/status` → `{ enabled,
  temVisita }`, a única que responde também com a Jornada desligada. Do T4: `GET /api/jornada/fontes`, `GET`/`PATCH
  /api/jornada/paginas` e `/ajustes`. Do V3: `GET /api/jornada/codigo/[codigo]` e `POST /api/vendas/[id]/origem`, que
  entram também no acesso da vendedora (`ROTAS.vendas` em `lib/auth/modulos.ts`), sem telefone e sem gasto na resposta. A
  loja sai sempre da sessão.

## Global Constraints

- TypeScript estrito, `@/`, kebab-case em arquivo, português nos nomes de domínio como no chat e na bio.
- **Nunca** dado pessoal em log, URL, evento ou mensagem de erro. Telefone e e-mail só em `site_captures`, `leads` e
  contatos do Bling, onde já estão; na Jornada só a chave.
- Toda store com `.eq("tenant_id", …)`. Id vindo do navegador nunca é confiado sem conferir a loja.
- **A chave do visitante diz qual navegador é, não prova quem é a pessoa.** O `gv` não é assinado, e um link pode pôr a chave
  de um navegador em outro. Nenhuma resposta pública traz nome, contato, sacola ou pedido por causa dela.
- O caminho vivo não espera a Jornada: tudo dela em `after()` ou no cron, com `try/catch` e log sem dado pessoal.
- **Loja com `journey_enabled = false` não muda em nada**: mesma tela, mesma resposta, mesmo peso de página.
- Dado de teste inventado: "Loja Exemplo", `loja-exemplo.com.br`, `+5511900000000`. Nada da loja-piloto.
- Texto de tela em português simples, sem termo de marketing ("retorno", não "ROAS"; "visitas", não "sessões").
- Host público só `www`, por `getPublicSiteUrl()`. Ler `apps/web/node_modules/next/dist/docs/` antes de mexer em route
  handler, middleware ou `next.config`.
- Rota nova e passagem de bastão: `apps/web/system/jornada/<PR>.md`, um arquivo por PR.
- Migração idempotente, linha embaixo da marca do PR em `deploy/supabase/apply-order.txt`, baseline no mesmo PR, e um
  `infra/tests/jornada-*-check.sql` com o que o `drift` não vê (RLS, policy, ACL, CHECK, índice, corpo de função).
- Função nova em `public` nasce executável por `authenticated`, e nem o `drift` nem o gatilho de `anon` pegam:
  `revoke all … from public, anon, authenticated` e `grant execute … to service_role` na mesma migração.
- `.select()` sem `.range()` corta em 1.000 linhas sem erro: paginar com ordem estável.
- Nenhuma mensagem de WhatsApp sai pela Jornada.
- **Gate local** antes de cada push: `npm test` · `npm run engine:test` · `npm --workspace apps/web exec tsc -- --noEmit`
  com `tsconfig.json` e com `tsconfig.e2e.json` · `lint` · `build` · `chat:check` quando tocar na etiqueta.

## Review Focus

1. **Outra loja:** um visitante, uma pessoa ou uma venda atravessa `tenant_id` em algum join? Teste com duas lojas e o
   mesmo telefone, o mesmo código e o mesmo `fbp`. No host da Girumo, a chave e a sacola de uma loja aparecem na outra?
2. **Junção errada:** dois clientes no celular da loja; telefone da loja no cadastro; e-mail da família; telefone de um e
   e-mail de outro digitados num formulário público. Ninguém se junta.
3. **Venda em dobro:** Yampi antes do Bling, Bling antes da Yampi, os dois ao mesmo tempo, e dois pedidos de verdade com
   valor igual no mesmo dia para a mesma pessoa.
4. **Caminho vivo:** com a RPC lenta ou fora do ar, `/r/`, bio, chat e cadastro respondem igual e no mesmo tempo.
5. **Etiqueta em site alheio:** site com `Object.prototype` mexido, sem `localStorage`, com CSP, com outro script
   segurando o clique. Nenhum erro no console do cliente.
6. **Número que não bate:** soma das faixas, dos tipos e do corte por origem contra o vendido; vendido de uma venda sem
   linha na Jornada, apagada ou reaberta no Bling. Teste de propriedade.
7. **Fuso:** venda às 23h de São Paulo entra no dia certo.
8. **Forja:** pacote com chave de outra loja, `Origin` trocado, evento velho, evento só do servidor, lista gigante, texto
   com HTML.
9. **Consentimento:** "só medir" nunca vira público nem conversão com dado da pessoa, nem quando a venda chega pelo Bling.
10. **O que já vende:** a aba Anúncios, a origem da venda do Bling e o Purchase de hoje dão o mesmo resultado antes e
    depois do PR.

## Fechamento de cada PR

1. Tarefas com teste que falha antes do código; push depois de cada uma.
2. Revisão do diff por um revisor novo com a ficha, o contrato e o "Review Focus"; nos marcados `Seg`, revisão de
   segurança (RLS, privilégio, `security definer`, isolamento, dado pessoal, injeção).
3. PR só depois das revisões, fora do draft e com o merge automático ligado: cinco checks verdes, squash. Migração que
   apaga dado: perguntar antes.
4. Card no quadro no mesmo passo:
   `select public.move_card('jornada', '<status>', '<motivo>', 'PR #N');` (na entrega 2, `modelos-da-loja`).
   `no_ar_verificado` só com prova da hora.
5. PR com tela: foto em 390, 768 e 1280 px no corpo do PR, comparada com o quadro do mockup.
6. Relatório para a sessão coordenadora: o que entrou, desvios, pendências, o que aprendeu de durável e o consumo.

## Decisões em aberto para o Igor

1. ~~**Ordem**~~: decidida em 24/12/2026, seguir até o fim ("Como a fila anda").
2. **WhatsApp oficial no número do atendimento:** depende da prova P1 e do "sim" da loja.
3. ~~**Ideias da entrega 4**~~: entraram as quatro (X1 a X4).
4. **Venda de quem nunca abriu o site** (só existe no Bling): hoje a Girumo já avisa a Meta. A recomendação é manter até
   o jurídico da loja dizer outra coisa, com um interruptor dela. Quem respondeu "só medir" não sai em caso nenhum.
5. **Preço:** decidir depois de 30 dias na piloto (spec, "O que depende do Igor").
