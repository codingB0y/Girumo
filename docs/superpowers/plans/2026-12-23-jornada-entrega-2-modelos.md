# Jornada — entrega 2: modelos de página, produtos e loja (17 PRs)

> Índice: `2026-12-23-jornada-00-indice.md` (regras gerais, revisão, fechamento). Aqui estão o **contrato dos modelos** e
> uma ficha por PR. Corre em paralelo com a entrega 1. Card do quadro: `modelos-da-loja`.

**Aceite da entrega** (na loja-piloto):
1. Cada modelo, com o conteúdo da página original, tem menos de **0,5% de pontos diferentes** em 360, 390, 768 e
   1280 px, e cada mancha diferente está explicada.
2. O Igor troca texto, foto e cor de uma página pelo celular e publica em menos de 5 minutos, sem ajuda.
3. Uma compra de verdade sai de uma página-modelo e aparece no cone com a origem certa.

## Contrato dos modelos

### Um modelo — `src/lib/modelos/tipos.ts` (M2)

```ts
export const MODELOS = [
  "grupo-vip", "atendimento", "loja", "produto", "oferta", "catalogo", "quiz", "inicio", "blog", "artigo",
] as const;
export type IdDoModelo = (typeof MODELOS)[number];

type Base = { id: string; nome: string; ajuda?: string; opcional?: true };
export type Campo =
  | (Base & { tipo: "texto"; max: number; linhas?: number; promessa?: true })   // promessa: pede confirmação
  | (Base & { tipo: "foto"; proporcao: readonly [number, number]; minimo: readonly [number, number] })
  | (Base & { tipo: "video" })                       // arquivo da biblioteca ou link do YouTube/Vimeo
  | (Base & { tipo: "link" })                        // página da loja, grupo, WhatsApp, produto ou https
  | (Base & { tipo: "liga" })
  | (Base & { tipo: "escolha"; opcoes: readonly { valor: string; nome: string }[] })
  | (Base & { tipo: "produtos"; min: number; max: number })
  | (Base & { tipo: "chat" })                        // um chat do site da própria loja
  | (Base & { tipo: "lista"; min: number; max: number; item: readonly Campo[] });

export type Parte = { id: string; nome: string; podeEsconder?: true; campos: readonly Campo[] };

export type Modelo = {
  id: IdDoModelo; versao: number; nome: string; descricao: string; funil: FunilPronto;
  partes: readonly Parte[];
  exemplo: Conteudo;                                 // o texto de exemplo; foto é `{ exemplo: "<arquivo>" }`
  css: string;                                       // igual ao original; nenhum style= no HTML
  corpo(c: ContextoDaPagina): string;                // HTML por concatenação, tudo por `escapeHtml`
  script: string | null;                             // um arquivo pequeno por modelo, com nonce
  dadosDaBusca?(c: ContextoDaPagina): object[];      // JSON-LD
};
/** Plano, por id de campo: `{ titulo: "…", beneficios: [{ texto: "…" }], foto_capa: { midia, foco, alt } }`. */
export type Conteudo = Record<string, ValorDeCampo>;

export function esquemaDoModelo(m: Modelo): z.ZodType<Conteudo>;     // sai de `partes`: formulário e validação nunca divergem
export function pendencias(m: Modelo, c: Conteudo, confirmadas: readonly string[]): Pendencia[];  // o que trava publicar
export function renderPagina(d: DadosDaPagina, o: { modo: "publica" | "previa"; nonce: string | null }): string;
```

- **A mesma função** desenha a página pública e a prévia do editor, como em `lib/bio/render`.
- `corpo` recebe a **marca** (nome, logo, cores, CNPJ, endereço, WhatsApp, Instagram, políticas) de `site_settings`, uma
  vez só para todas as páginas. No texto, `{loja}` vira o nome.
- Mudar um modelo publicado: campo novo é opcional; tirar ou renomear campo pede `versao` nova e uma função de
  passagem, com teste do conteúdo antigo.
- Modelo não tem cor escrita no HTML: as cores do original viram variáveis no topo do CSS, com o valor original como
  padrão. A loja troca a cor da marca; o contraste mínimo é garantido por `garante` (`lib/bio/cores.ts`).

### Banco

| Tabela | Colunas além de `tenant_id` |
|---|---|
| `site_settings` (pk `tenant_id`) | `slug` único; `brand jsonb`; `menu jsonb` ≤ 8 itens; `created_at`, `updated_at` |
| `site_pages` (pk `id`) | `path` único por loja (`^/[a-z0-9]+(-[a-z0-9]+)*(/…)*$` ou `/`, até 120); `name`; `model`, `model_version`; `draft jsonb`; `published jsonb`, `published_version int`, `published_at`; `status` (`rascunho`, `no_ar`, `pausada`); `confirmed text[]` (promessas confirmadas); `seo jsonb` (`titulo`, `descricao`, `imagem`, `indexar`); `rev int`; datas |
| `site_page_versions` (pk `page_id, version`) | `content jsonb`; `model_version`; `published_by`, `published_at`. Ficam as 20 últimas |
| `store_products` (M7, pk `tenant_id, sku_id`) | `product_id`; `name`, `slug`; `price`, `promo_price`, `cost`; `stock`; `images jsonb`; `checkout_token`; `active`; `showcase jsonb` (texto de vitrine, selo, ordem, visível); `synced_at` |

`tenant_settings.site_enabled` com gatilho de guarda. `site_publish(p_tenant, p_page, p_rev, p_por) returns int` publica
numa transação e recusa `rev` velho (`versao`), como `chat_publicar`.

### Endereço

| Onde | Endereço | Observação |
|---|---|---|
| Girumo | `www.girumo.com.br/s/<loja>/<caminho>` | sempre `noindex` |
| Domínio de links da loja | `links.loja.com.br/s/<caminho>` | `/<slug>` continua sendo link de campanha, sem mudar nada |
| Domínio principal (M14) | `loja.com.br/<caminho>` | página primeiro; não achou, link de campanha |

Rota interna única: `src/app/s/[...caminho]/route.ts`, com `/s/_dominio/…` para os dois últimos. O que a página chama
fica em `/api/p/site/*` (já liberado no domínio da loja).

### Foto e texto de exemplo

- O **texto** de exemplo é o da página original, com nome, endereço, CNPJ, telefone, número e promessa trocados por
  `{loja}` ou por frase neutra. Fica no editor e pode ser publicado; campo `promessa` pede "é verdade na minha loja".
- A **foto** de exemplo é neutra (peça de roupa, sem rosto, com licença de uso), nas mesmas medidas do original, com a
  etiqueta "exemplo". Página com foto de exemplo não publica.
- **Foto, nome ou número da loja-piloto não entra no repositório**, nem em teste, nem em print de PR: o repo é público.
  O conteúdo original usado na comparação é lido na hora, da página no ar, para uma pasta fora do repositório.

### Comparador — `infra/scripts/comparar-modelo.mjs` (M3)

`node infra/scripts/comparar-modelo.mjs --modelo grupo-vip --original <url> --conteudo <arquivo fora do repo>`: abre os
dois no Chromium, congela animação, carrega fonte e imagem, fotografa a página inteira nas quatro larguras, compara
ponto a ponto e grava as três imagens (original, modelo, diferença) fora do repo. Saída: a tabela com a porcentagem por
largura, que vai no corpo do PR. O original fica no ar durante a série; a sessão coordenadora passa o endereço no
prompt.

---

## M1 — Banco do site

As três primeiras tabelas, `site_publish`, a liberação `site_enabled`, as stores `site-ajustes.ts` e `site-paginas.ts` e
o interruptor do admin. Molde: a migração do chat do site.
**Provar:** RLS, ACL e EXECUTE; caminho repetido na mesma loja recusado e livre em outra; publicar com `rev` velho não
grava; a 21ª versão apaga a primeira; endereço reservado (`/api`, `/s`, `/r`, `/c`, `/p`, `/rastreio`, `/painel`)
recusado; loja B não lê página da A.

## M2 — Motor e rota pública

`lib/modelos/{tipos,campos,render,marca,partes}.ts`, a rota `/s/[...caminho]`, a superfície `site` em `lib/security/csp.ts`,
o cache em dois passos no molde de `lib/bio/cache.ts` (tags por loja e por página) e o medidor na página.

**CSP `site`:** `default-src 'none'`; script só com nonce e `strict-dynamic`; estilo só com nonce; imagem e vídeo `https:`
(a foto do produto mora na Yampi); `frame-src` com o host público da Girumo (chat), YouTube sem cookie e Vimeo;
`connect-src` com a própria origem, o host público da Girumo e os hosts fixos de Meta e Google; `frame-ancestors 'none'`.

**Armadilha conhecida, cinco registros:** rota pública nova que não entra em todos nasce presa no login ou com a CSP
errada: `surfaceForPath` (csp.ts), `matcher` (middleware), a exceção de `headers()` no `next.config.ts`, `customHostRoute`
(host.ts, com `host.test.ts`) e `robots.ts`. Um teste para cada.

**Provar:** conteúdo com HTML, aspas e `javascript:` sai como texto; nenhum `style=` e nenhum `on…=` no HTML; página
pausada, loja desligada e loja de outro domínio dão 404 seco; publicar troca a página na hora; a página abre sem
JavaScript; o domínio de links continua com a bio na raiz e o link de campanha em `/<slug>`.

## M3 — Modelo Grupo VIP e o comparador

O menor modelo primeiro, para provar o caminho inteiro. **Partes:** faixa do topo; chamada (título, destaque, texto);
benefícios (1 a 4); fotos; formulário (WhatsApp e botão); como funciona; rodapé.
O formulário grava em `site_captures` (`source = 'pagina'`), dispara o Lead do pixel e do servidor com o mesmo id e leva
para o link do grupo da campanha escolhida, com o `cid`, como o cadastro do site já faz.
**Provar:** comparação abaixo de 0,5%; erro de telefone do original (mensagem e foco); duplo toque não cadastra duas
vezes; sem JavaScript o formulário ainda envia; grupo cheio segue a regra do rodízio que já existe.

## M4 — Galeria e editor

Em Páginas: a galeria (quadro `Modelos`) e o editor (quadro `Editor`) em `/painel/pages/site/[id]`. O formulário nasce de
`partes`; a prévia é a mesma função da página pública, em iframe sem script, com 300 ms de espera (molde:
`components/painel/link-da-bio/previa.tsx`). Salvar sozinho com `rev`; conflito mostra "outra pessoa salvou antes".
Clicar numa parte da prévia abre o campo dela. As páginas antigas (v3) continuam na mesma lista, editáveis.
**Provar:** todo tipo de campo; limite de tamanho com contador; desfazer a última mudança; celular em 390 px (campo e
prévia em abas); teclado e leitor de tela; sair com mudança não salva avisa; conteúdo inválido vindo da API não quebra a
tela.

## M5 — Fotos, marca e publicar

Envio e corte de foto pela biblioteca que já existe (`campo-de-foto.tsx`, `lp-media`), texto alternativo obrigatório,
vídeo, a tela "Dados da loja" (a marca, uma vez só), endereço e busca (título, descrição, imagem), publicar, pausar,
versões e voltar para uma versão.
**Provar:** a lista do que falta para publicar aponta o campo; foto de exemplo trava; promessa sem confirmação trava;
mudar a marca muda todas as páginas na hora; voltar versão cria versão nova; foto menor que o mínimo avisa.

## M6 — Modelo Atendimento (WhatsApp 1 a 1)

**Partes:** chamada com vídeo ou foto; produtos em três faixas (nome, resumo, foto); como funciona (3 a 5 passos); vídeos
da loja com visor; prova (prints ou fotos com legenda); a loja (vídeo, endereço, mapa em link); perguntas (3 a 10);
atendimento com o chat **encaixado**; rodapé.
**Provar:** o chat escolhido abre encaixado nas quatro larguras, e o domínio da página entra sozinho nos sites
autorizados do chat; sem chat, o bloco vira botão de WhatsApp com o código; vídeo só carrega no toque; carrossel com
dedo, teclado e leitor de tela.

## M7 — Produtos da Yampi

`store_products`, a leitura do catálogo com a conexão que já existe (`yampiGet`) e a atualização: cron de hora em hora,
botão "Atualizar agora" e aviso de pedido (baixa de estoque). **Primeira tarefa: prova P7.**
**Provar:** paginação inteira; produto apagado na Yampi some da vitrine e não quebra página publicada; preço
promocional; variação sem estoque; credencial vencida mostra o aviso que já existe e não apaga produto; duas
atualizações ao mesmo tempo não se atropelam; `showcase` da loja sobrevive à atualização.

## M8 — Tela Produtos

Quadro `Produtos`: lista com foto, preço, estoque e selo "vem da Yampi" no que não se edita; texto de vitrine, selo,
ordem e visível no que se edita; onde o produto aparece; visto e vendido no período (dados da Jornada, quando ligada).
**Provar:** nada de preço editável, nem pela API; ordenar com teclado; loja sem Yampi vê como conectar.

## M9 — Sacola, frete e pagamento

`lib/modelos/sacola/*` (navegador) e `/api/p/site/{sacola,frete}`. A sacola mora no navegador (SKU e quantidade); o
servidor devolve preço e estoque **da tabela**, nunca do navegador; o botão monta o link de pagamento da Yampi com os
itens, `metadata[pagina]` e `metadata[gj]`. Frete: cotação pelo Melhor Envio da loja, se conectado, com peso e medidas
do catálogo; sem ele, "o frete aparece no pagamento".
**Provar:** preço adulterado no navegador não muda nada; item sem estoque avisa e sai; CEP inválido; teto por IP; a
sacola aparece no cone (`sacola`, `frete`, `checkout`); fechar e abrir a página mantém os itens.
**Segurança:** a credencial da loja nunca chega ao navegador; mensagem de erro sem detalhe do provedor.

## M10 — Modelo Loja com sacola

**Partes:** cabeçalho com menu; três destaques giratórios; prateleira principal; categorias em bolhas; até quatro
prateleiras; prova; a loja; perguntas; rodapé; a gaveta da sacola (M9).
**Provar:** comparação; menu, giro, prateleira com arrasto, gaveta e foco preso dentro dela; 40 produtos sem perder
desempenho (LCP até 2,5 s em 4G no celular médio); produto escondido ou sem estoque.

## M11 — Modelo Página do produto

Uma página por produto escolhido, no caminho `<loja>/<slug do produto>`, criada sozinha a partir do catálogo.
**Partes:** galeria com vídeo; nome, preço e estoque (Yampi); o que vem no kit; idades e tamanhos; frete; prova;
perguntas; produtos parecidos; barra de compra fixa no celular.
**Provar:** comparação; dado estruturado `Product` com preço e disponibilidade da tabela; produto que saiu do catálogo
mostra "acabou" e sugere parecidos, sem 404 seco; endereço antigo redireciona quando o slug muda.

## M12 — Modelo Oferta com checkout

**Partes:** chamada com prova; dois a quatro produtos em fichas comparáveis; onde fica a loja; prova da semana; três
cartões de dúvida antes do Pix; passo a passo do botão até a entrega; nome que aparece no Pix; perguntas; fecho.
**Provar:** comparação; quantidade por ficha; compra direta (sem sacola) e com sacola; preço do conjunto calculado do
preço da Yampi, nunca digitado.

## M13 — Modelo Catálogo

**Partes:** chamada; grade por categoria com filtro; ficha com "chamar no WhatsApp" (mensagem com o produto e o código);
como funciona; a loja; rodapé. Uma página geral e uma por categoria.
**Provar:** comparação; filtro na URL; imagem só quando chega perto da tela; categoria vazia some; o toque registra
`produto` e `whatsapp` com o SKU.

## M14 — Site no domínio principal

`custom_domains` ganha `uso` (`links` ou `site`) e passa a ter um de cada por loja; roteamento do domínio `site`; `robots`
e `sitemap` da loja; título, descrição e canônica por página; redirecionamento 301 dos endereços antigos.
**Migração:** troca `unique (tenant_id)` por `unique (tenant_id, uso)`, com `uso = 'links'` para todos os que existem.
Não apaga dado.
**Armadilhas:** caminho com ponto (`/robots.txt`, `/sitemap.xml`) **não passa pelo middleware** e hoje cairia no robots e
no mapa da Girumo: a rota decide pelo host. O link da bio continua na raiz do domínio de links. `getCustomDomain` é
usado em meia dúzia de lugares: todos passam a pedir `links`.
**Provar:** domínio de links de hoje sem nenhuma diferença; domínio principal com página, link de campanha de reserva,
404 com a cara da loja; `www` e sem `www`; loja B não serve no domínio da A; passo a passo de DNS que não derruba o
e-mail da loja.
**Só entra no ar para a piloto quando** os modelos dela tiverem passado na comparação e o Igor disser "pode".

## M15 — Modelo Início da loja

**Partes:** cabeçalho; chamada; categorias; mais vendidos; vídeos; prova; confiança no Pix; atendimento com chat; onde
fica; perguntas; blog; fecho; rodapé. Usa peças prontas dos modelos anteriores. **Provar:** comparação; cada parte pode
ser escondida sem quebrar o ritmo da página; dado estruturado `Store` e `FAQPage`.

## M16 — Modelo Quiz

**Partes:** 3 a 12 perguntas de um toque; telas de meio ("anotado…") com texto por resposta; captura do WhatsApp;
"escolhendo…"; resultado com o produto indicado, prova e como funciona.
A regra de indicação é uma tabela simples (resposta soma ponto em produto), com empate decidido pela ordem.
**Provar:** comparação em cada tipo de tela; voltar uma pergunta; barra de progresso; toda combinação de respostas chega
num produto ativo (teste que percorre tudo); o WhatsApp entra em `site_captures` com as respostas em etiqueta, sem texto
livre; cada pergunta aparece no cone do funil Quiz.

## M17 — Blog

Modelos `blog` (lista) e `artigo` (título, capa, texto com subtítulos, citação, lista, foto, tabela e **produto
ligado**), com índice, "continue lendo", dado estruturado `BlogPosting`, mapa do site e tempo de leitura.
**Provar:** comparação; texto rico só com as marcas permitidas (nada de HTML colado); artigo vendendo aparece no corte
por página; importar os textos que a loja já tem, com o mesmo endereço.
