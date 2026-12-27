/**
 * O que é um modelo de página (contrato: docs/superpowers/plans/2026-12-23-jornada-entrega-2-modelos.md).
 *
 * Só tipos e a lista dos ids. Puro: o painel, a rota pública e o comparador de foto importam daqui.
 */
import type { FunilPronto } from "@/lib/jornada/tipos";

import type { SacolaConferida } from "./sacola/conferir";
import type { ItemGuardado } from "./sacola/guardada";
import type { ConferenciaDoCookie } from "./teste-ab/na-pagina";

export const MODELOS = [
  "grupo-vip", "atendimento", "loja", "produto", "oferta", "catalogo", "quiz", "inicio", "blog", "artigo", "texto",
] as const;
export type IdDoModelo = (typeof MODELOS)[number];

/**
 * O que a página faz com os produtos de um campo, para os avisos do editor. Sem papel, ela só mostra o produto.
 *
 * - `compra`: cada um com o seu botão de pagar.
 * - `compra_junta`: um botão paga todos, e sem um deles o item inteiro sai da página.
 * - `indica`: sem estoque, o produto sai da página.
 * - `dados`: só acrescenta dado a um produto que a página mostra por conta própria.
 */
export type PapelDosProdutos = "compra" | "compra_junta" | "indica" | "dados";

/**
 * `oculto`: guardado no conteúdo e nunca mostrado no editor. `junto`: o outro campo do mesmo item sem o qual este não vale;
 * o editor avisa em quem está preenchido, com `semPar` dizendo o que deixa de acontecer.
 */
type Base = { id: string; nome: string; ajuda?: string; opcional?: true; oculto?: true; junto?: string; semPar?: string };
export type Campo =
  /** `promessa`: pede "é verdade na minha loja" antes de publicar. Sem `linhas`, o texto é de uma linha só. */
  /** `marcas`: aceita as de `rico/marcas.ts`; salvar recusa link perigoso e o editor dá os botões. */
  /** `resposta`: guarda o nome estável de uma resposta de um item anterior da lista; o editor mostra a escolha. */
  /** Com `resposta`: `vazio` é o nome da escolha vazia e `perdida`, o que acontece quando a resposta apontada some. */
  | (Base & { tipo: "texto"; max: number; linhas?: number; promessa?: true; resposta?: true; vazio?: string; perdida?: string; marcas?: true })
  /** `proporcao` e `minimo` (px) são conferidos no envio da foto. */
  /** `semCorte` (print de conversa, altura livre): nunca é cortada e só a largura mínima vale. */
  | (Base & { tipo: "foto"; proporcao: readonly [number, number]; minimo: readonly [number, number]; semCorte?: true })
  /** Link do YouTube, do Vimeo ou de um .mp4/.webm já hospedado. `so: "arquivo"`: só o último. */
  | (Base & { tipo: "video"; so?: "arquivo" })
  /** `so: "artigo"`: o editor só oferece os artigos no ar, e o valor é um link `pagina`. */
  | (Base & { tipo: "link"; so?: "artigo" })
  | (Base & { tipo: "liga" })
  /** `padrao`: sem valor vale a primeira opção, e o editor não oferece a vazia. */
  | (Base & { tipo: "escolha"; opcoes: readonly { valor: string; nome: string }[]; padrao?: true })
  /** `porProduto`: a página junta os tamanhos num cartão só, e um cartão tem um botão. */
  | (Base & { tipo: "produtos"; min: number; max: number; papel?: PapelDosProdutos; porProduto?: true })
  /** Um chat do site da própria loja. */
  | (Base & { tipo: "chat" })
  /** A campanha cujo link leva ao grupo. */
  | (Base & { tipo: "campanha" })
  /**
   * Lista de blocos, nunca HTML. `max` = quantos blocos. `blocos`: os tipos aceitos; sem ele, todos. `promessa`: pede a
   * confirmação do texto inteiro antes de publicar, com a frase dela.
   */
  | (Base & { tipo: "rico"; max: number; blocos?: readonly BlocoRico["tipo"][]; promessa?: string })
  /** `precisaDeUm`: item com todos esses campos vazios não aparece na página, e o editor avisa. */
  | (Base & { tipo: "lista"; min: number; max: number; item: readonly Campo[]; precisaDeUm?: { campos: readonly string[]; aviso: string } });

export type Parte = {
  id: string;
  nome: string;
  podeEsconder?: true;
  campos: readonly Campo[];
  /**
   * A parte é da página de um produto que o modelo de lista também atende, e só vale com `campo` em `valor`. Fora disso o
   * editor não a mostra e ela não trava publicar; escolhida, a prévia abre um produto.
   */
  doProduto?: { campo: string; valor: string };
};

export type Foco = { x: number; y: number }; // 0..1, como no link da bio
export type ValorDeFoto =
  | { midia: string; foco?: Foco | null; alt: string }
  /** Foto de exemplo: um arquivo de `public/modelos/<modelo>/`. Só aparece na prévia. */
  | { exemplo: string; foco?: Foco | null; alt?: string };
export type ValorDeLink =
  /** `parte`: a altura da página onde o link abre (`secoes.ts`). */
  | { tipo: "pagina"; caminho: string; parte?: string }
  /** `slug` nunca é gravado: quem põe é `montarContexto`, com o link que a campanha tem agora. */
  | { tipo: "grupo"; campanha: string; slug?: string }
  /** Abre o WhatsApp de `Marca`. */
  | { tipo: "whatsapp"; mensagem?: string }
  | { tipo: "produto"; slug: string }
  | { tipo: "url"; url: string };
/** Os textos aceitam as marcas de `rico/marcas.ts`; o esquema e os tetos estão em `rico/blocos.ts`. */
export type BlocoRico =
  | { tipo: "paragrafo"; texto: string }
  /** `ancora`: o nome do trecho no endereço (`/blog/artigo#como-comprar`). Sem ela, sai do título. */
  | { tipo: "subtitulo"; texto: string; nivel?: 2 | 3; ancora?: string }
  | { tipo: "citacao"; texto: string; autor?: string }
  | { tipo: "lista"; itens: string[]; ordenada?: true }
  /** `meia`: meia largura; duas seguidas ficam lado a lado. `ampliar`: tocar abre a foto grande. */
  | { tipo: "foto"; foto: ValorDeFoto | null; legenda?: string; meia?: true; ampliar?: true }
  /** `video: ""` = ainda sem link. Sem vídeo ou sem `capa`, o bloco não aparece. `titulo` e `texto` são texto puro. */
  | { tipo: "video"; video: string; capa: ValorDeFoto | null; titulo: string; texto?: string }
  | { tipo: "tabela"; cabecalho: string[]; linhas: string[][] }
  /** `sku: ""` = ainda não escolhido. */
  /** Sem `foto`, vale a primeira do produto. `texto`: a frase da loja embaixo do preço. */
  /** `compacto`: só o botão, com o nome; os seguidos ficam na mesma linha. */
  /** `quantidade`: toma o lugar do resumo do produto no cartão ("10 peças"). */
  | { tipo: "produto"; sku: string; pecas?: string; foto?: ValorDeFoto | null; texto?: string; compacto?: true; quantidade?: string }
  /** `azul`: a nota com o fundo da cor principal. */
  | { tipo: "caixa"; estilo: "nota" | "etiqueta" | "azul"; titulo: string; itens: string[] }
  | { tipo: "chamada" }
  | { tipo: "pergunta"; pergunta: string; resposta: string };
export type ItemDeLista = Record<string, ValorDeCampo>;
export type ValorDeCampo =
  | string | boolean | null | ValorDeFoto | ValorDeLink | string[] | BlocoRico[] | ItemDeLista[];
/** Plano, por id de campo: `{ titulo: "…", beneficios: [{ texto: "…" }], foto_capa: { midia, foco, alt } }`. */
export type Conteudo = Record<string, ValorDeCampo>;

export type Modelo = {
  id: IdDoModelo;
  versao: number;
  nome: string;
  descricao: string;
  funil: FunilPronto;
  /** Uma linha de `site_pages` atende `<caminho>/<slug>` de cada um. */
  filhos?: "produto" | "categoria";
  /** Mostra produto e não vende pela página: a rota da sacola não responde por ela. */
  semSacola?: true;
  /** A lista do blog, cada artigo e a página que mostra alguns (`bloco`): a rota lê os artigos no ar para elas. */
  blog?: "lista" | "artigo" | "bloco";
  /** Conta as categorias e mostra produtos que a loja não escolheu um a um: a rota lê o catálogo inteiro. */
  catalogoInteiro?: true;
  /** Usa a Loja no ar (as prateleiras dela, ou o link para ela): a rota lê o conteúdo publicado dela. */
  prateleirasDaLoja?: true;
  /** Os textos da página aceitam marcas: o título e a descrição da busca saem sem elas. */
  textoComMarcas?: true;
  /** A página escreve a data da própria publicação: a rota pública a passa em `datas`. */
  comData?: true;
  /** Serve de política da loja: publicada sem link em "Dados da loja", a publicação avisa. */
  viraPolitica?: true;
  /** Pede o CEP e mostra o frete: publicada numa loja que ainda não o calcula, a publicação avisa. */
  mostraFrete?: true;
  /** O que o texto da página cita e a loja ainda não preencheu; trava publicar. */
  faltasDoTexto?(conteudo: Conteudo, marca: Marca): FaltaDoTexto[];
  /** O modelo do blog, que desenha a moldura do artigo. */
  moldura?: Modelo;
  partes: readonly Parte[];
  exemplo: Conteudo;
  /** Igual ao original; nenhum style= no HTML. As cores da marca: ver `variaveisDaMarca`. */
  css: string;
  /** A cor da marca na barra do navegador do celular (`theme-color`). Sem ela, o navegador escolhe pelo fundo da página. */
  corDoNavegador?: NomeDaCor;
  /** O CSS que só esta visita usa, depois de `css`: o da página de um produto dentro do catálogo. */
  cssDaPagina?(c: ContextoDaPagina): string;
  /** HTML por concatenação, tudo por `escapeHtml` (ou pelas funções de `partes.ts`). */
  corpo(c: ContextoDaPagina): string;
  /** Recebe `brinde` no contexto, na página e na prévia. */
  mostraBrinde?: boolean;
  /** Um arquivo pequeno por modelo, com nonce. */
  script: string | null;
  /** JSON-LD. `descricao` = a da página no buscador, já como sai no `<meta name="description">`. */
  dadosDaBusca?(c: ContextoDaPagina, descricao?: string): object[];
  /**
   * `filhos: "categoria"`: o título e a descrição da página de `c.filho`. `"vazio"` = a categoria existe e não tem o que
   * mostrar (leva à geral); `"nao_existe"` = 404. `conhecidas` = os slugs de toda categoria que a loja já teve.
   */
  resolverFilho?(c: ContextoDaPagina, conhecidas: readonly string[]): FilhoNaBusca | "vazio" | "nao_existe";
  /** `filhos: "categoria"`: os produtos que também têm página embaixo desta (`<caminho>/<slug>`), na ordem da lista. */
  comPagina?(c: OndeTemPagina): readonly { slug: string; nome: string }[];
  /**
   * Página que grava o cadastro e segue nela mesma (quiz): vale sem campanha e a resposta não leva link de grupo.
   * `etiquetas` confere o que o navegador mandou contra o conteúdo publicado e devolve o que vai em `site_captures.tags`.
   */
  cadastro?: { etiquetas(conteudo: Conteudo, respostas: string, marca: Marca): string[] };
};

/** `inteiro`: o título já está pronto, sem o da página de cima depois dele. Sem `imagem`, vale a dela. */
export type FilhoNaBusca = { titulo: string; descricao: string; inteiro?: true; imagem?: string | null };
/** O que basta para saber quais produtos têm página: o mapa do site e a prévia perguntam sem montar a página. */
export type OndeTemPagina = Pick<ContextoDaPagina, "conteudo" | "produtos" | "caminho">;

export type NomeDaCor = "principal" | "destaque" | "fundo" | "texto";
export type Marca = {
  nome: string;
  /** Id de mídia da loja. */
  logo: string | null;
  /** Id de mídia da versão para fundo escuro; sem ela, vale `logo` em todo lugar (`logoSobre`). */
  logoClaro?: string | null;
  /** Id de mídia do ícone da aba e da busca, só o símbolo; sem ele, vale `logo`. */
  icone?: string | null;
  /** `#RRGGBB`, ou "" enquanto a loja não escolheu (vale a cor do modelo). */
  cores: Record<NomeDaCor, string>;
  cnpj: string | null;
  endereco: string | null;
  /** Só dígitos, com o 55. */
  whatsapp: string | null;
  /** Sem a arroba. */
  instagram: string | null;
  politicas: { nome: string; url: string }[];
  /** "Retirar na loja" no cálculo do frete; `null` = a loja não oferece. `prazo` pode ser "". */
  retirada?: { nome: string; prazo: string } | null;
};

/** O que a loja escreve por produto (`store_products.showcase`). O preço nunca está aqui. */
export type Vitrine = {
  resumo: string | null; selo: string | null; ordem: number | null; visivel: boolean;
  noKit: string[]; idades: string | null; video: string | null;
  /** Nome curto da loja no lugar do título da Yampi. Não muda o endereço, o dado estruturado nem a etiqueta. */
  nome: string | null;
  /** Ids da biblioteca: entram no lugar das fotos da Yampi. */
  fotos: string[];
  /** Id da foto → o que aparece nela (o `alt`). Sem texto aqui, cada página põe o nome do produto. */
  descricaoDasFotos?: Readonly<Record<string, string>>;
  /** O título da página dele no Google; sem ele, o que a página de produto monta. Aceita as marcas dela (`{preco}`). */
  tituloNaBusca?: string | null;
};
/** O que o navegador pode ver de um produto. **Não existe custo aqui**, e é de propósito. */
export type ProdutoNaPagina = {
  sku: string; produto: string; nome: string; slug: string; preco: number; precoPromocional: number | null;
  temEstoque: boolean;
  /** Quantas unidades; null = a venda não depende do estoque. Só vai ao HTML dentro de um carimbo escrito pela loja. */
  estoque?: number | null;
  fotos: { url: string; alt: string }[]; categoria: string | null; vitrine: Vitrine;
  /** O tamanho ou a cor; só vem com nome próprio e mais de uma variação (ver `nomeDoSku`). */
  variacao?: string;
};

/** O que a página no ar precisa para vender (`sacola/marcacao.ts`). */
export type VendaDaPagina = {
  /** O nome da sacola no navegador; no host da Girumo leva a marca da loja. */
  sacola: string;
  /** SKU → link de pagamento com um item. SKU sem link, sem estoque ou escondido fica de fora. */
  links: Readonly<Record<string, string>>;
  /** Vários SKUs num botão só: preço, estoque e um pagamento por host, conferidos no servidor (`conferirSacola`). */
  conjunto?(itens: readonly ItemGuardado[]): SacolaConferida;
};

/** O brinde ligado na Yampi (`lib/yampi/brinde.ts`). `minimo` em reais; null = qualquer pedido. */
export type BrindeNaPagina = { sku: string; nome: string; minimo: number | null; foto: string | null };

export type ModoDaPagina = "publica" | "previa";

/** Um artigo na lista do blog e no "continue lendo". */
export type ArtigoNaLista = {
  caminho: string;
  titulo: string;
  /** O resumo curto. */
  texto: string;
  categoria: string;
  autor: string;
  /** A foto própria de quem escreveu; sem ela, o cartão usa a da página do blog. */
  autorFoto?: ValorDeFoto;
  capa: ValorDeFoto | null;
  /** O id da mídia que o link do artigo mostra numa conversa: a escolhida em "Como aparece na busca", ou a capa. */
  imagemDoLink?: string;
  /** ISO 8601. */
  publicadoEm: string;
  /** O mesmo `atualizadoEm` da página do artigo; ausente no que o cache guardou antes de ele existir. */
  atualizadoEm?: string;
  minutos: number;
};
export type DatasDoArtigo = { publicadoEm: string; atualizadoEm: string };
/** Montado por `montarContexto` (contexto.ts), nunca à mão. */
export type ContextoDaPagina = {
  modo: ModoDaPagina;
  conteudo: Conteudo;
  marca: Marca;
  escondidas: readonly string[];
  produtos: readonly ProdutoNaPagina[];
  /** null na prévia e no comparador. */
  venda: VendaDaPagina | null;
  /** Só em modelo com `mostraBrinde`; null = sem brinde agora. */
  brinde: BrindeNaPagina | null;
  /** O slug do produto ou da categoria. */
  filho: string | null;
  /** O caminho da página (o de cima, na de um filho): é dele que sai o endereço de cada filho. */
  caminho: string;
  /** O prefixo certo em cada endereço: Girumo, domínio de links e domínio principal. */
  endereco(caminho: string): string;
  /** O caminho que abre hoje: ele mesmo ou, se a página mudou de endereço, o novo. null = essa página não está no ar. */
  noAr(caminho: string): string | null;
  /** O caminho que abre produto: `/produto`, ou para onde ela mudou. null = não há. Sem o mapa (prévia), `/produto`. */
  caminhoDoProduto: string | null;
  /** O mapa confirmou a página de produto no ar: só então um cartão que hoje não é link passa a ser. */
  comProduto: boolean;
  /**
   * `campo` é o id, ou `lista.0.campo` dentro de uma lista. `foco` é uma CLASSE CSS ("" sem foco): a regra dela sai
   * de `renderPagina`, porque a CSP não deixa passar `style=`.
   */
  foto(campo: string): { src: string; alt: string; foco: string } | null;
  /** O `<script>` do carregador para este chat; null se ele não está no ar (pausado, apagado, de outra loja). */
  srcDoChat(id: string): string | null;
  /** O valor de uma foto que não está no conteúdo desta página (a capa de um artigo da lista). */
  fotoDoValor(f: ValorDeFoto | null): { src: string; alt: string; foco: string } | null;
  /**
   * A página de onde sai a moldura (barra do topo, fecho, rodapé, autor). No artigo, é a do blog publicado; nas outras,
   * ela mesma.
   */
  moldura: ContextoDaPagina;
  /** Os artigos no ar, do mais novo para o mais velho. */
  artigos: readonly ArtigoNaLista[];
  /** A Loja publicada, só em modelo com `prateleirasDaLoja`; null = não está no ar ou não foi lida. */
  loja: LojaNoAr | null;
  /** Os produtos das prateleiras dela, quando a página não lê o catálogo inteiro. Ausente = estão em `produtos`. */
  produtosDaLoja?: readonly ProdutoNaPagina[];
  /** O endereço inteiro desta página; null na prévia e na galeria. */
  url: string | null;
  datas: DatasDoArtigo | null;
  /** A etiqueta da Jornada está nesta página. */
  contaVisitas?: boolean;
};

/** O que se lê da Loja publicada: o caminho dela e só os campos das prateleiras. */
export type LojaNoAr = { caminho: string; conteudo: Record<string, unknown>; escondidas: readonly string[] };

export type Busca = { titulo: string; descricao: string; imagem: string | null; indexar: boolean; canonica: string | null };
export type DadosDaPagina = {
  modelo: Modelo;
  contexto: ContextoDaPagina;
  busca: Busca;
  /** A linha do `t.js`; null com a Jornada desligada. */
  medidor: { chave: string } | null;
  /** O caminho do feed, nas páginas do blog no domínio do site. */
  feed?: string | null;
  rastreio: { pixel: string | null; ga4: string | null };
  /** Só com o aviso de cookies ligado: sem `pode`, o Pixel e o GA4 nascem com a permissão negada. */
  aviso?: { pode: boolean };
  /** Teste A/B: o cookie que esta resposta põe. Se o navegador o negar, a página abre sem o teste. */
  confereCookie?: ConferenciaDoCookie;
  /** Teste A/B: tira da URL o `?gv=` que o servidor recusou. */
  tirarGv?: boolean;
  /** Teste A/B: esta visita fica fora da conta, e nenhuma etiqueta começa (nem a que vem dentro do chat). */
  semMedir?: boolean;
};

export type FaltaDoTexto = { parte: string; campo: string; nome: string; aviso: string };

export type MotivoDaPendencia = "falta" | "poucos" | "invalido" | "exemplo" | "sem_descricao" | "promessa";
export type Pendencia = {
  parte: string;
  /** Onde a tela põe o foco: `titulo` ou `fotos.0.foto`. */
  campo: string;
  /** O nome do campo na tela. */
  nome: string;
  motivo: MotivoDaPendencia;
  /** Só em `promessa`: o que entra em `confirmadas` (`site_pages.confirmed`). */
  confirmar?: string;
  /** Só em `promessa`: a frase que a pessoa marca, quando não é a de sempre. */
  confirmacao?: string;
  /** Quando a instrução geral do motivo não diz o que fazer. */
  aviso?: string;
};
