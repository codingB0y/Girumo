/** As imagens da página, com o tamanho de cada arquivo (`textos.test.ts` abre um por um e confere). Tudo é exemplo. */
const imagem = (src: string, width: number, height: number) => ({ src, width, height });
const daPagina = (arquivo: string, width: number, height: number) => imagem(`/experimente/${arquivo}.webp`, width, height);
/** Estas duas a `/lp2` também usa. */
const daVenda = (arquivo: string, width: number, height: number) => imagem(`/venda/${arquivo}.webp`, width, height);

export const IMAGENS = {
  arara: daVenda("foto-arara-menino", 790, 586),
  clientes: daVenda("foto-arara-clientes", 930, 1360),
  avatar: daPagina("exp-avatar", 144, 144),
  tomate: daPagina("exp-tomate", 440, 240),
  sacola: daPagina("exp-sacola", 380, 290),
  fila: daPagina("azul-foto-fila", 1350, 1175),
  painelPc: daPagina("pc-inicio", 2560, 1720),
  painelInicio: daPagina("cel-inicio", 1170, 2532),
  painelDisparos: daPagina("cel-disparos", 1170, 2532),
  painelCampanha: daPagina("cel-campanha", 1170, 2532),
  paginaDoGrupo: daPagina("porta-pagina", 780, 1645),
  caminhoPc: daPagina("cartao-caminho", 1324, 1054),
  caminhoCel: daPagina("exp-caminho-cel", 1050, 1890),
  campanhasPc: daPagina("cartao-campanhas", 2074, 640),
  campanhaCel: daPagina("exp-campanha-cel", 1074, 909),
  atacadoPc: daPagina("exp-foto-cheia", 1248, 871),
  atacadoCel: daPagina("exp-foto-cheia-cel", 760, 680),
} as const;

/** As fotos prontas para trocar no post. A de partida tem um recorte próprio para a bolinha do grupo. */
export const FOTOS = [
  { chave: "arara", src: IMAGENS.arara.src, mini: IMAGENS.avatar.src, alt: "Arara com camisetas infantis coloridas" },
  { chave: "tomate", src: IMAGENS.tomate.src, mini: IMAGENS.tomate.src, alt: "Bandejas de tomate na banca" },
  { chave: "sacola", src: IMAGENS.sacola.src, mini: IMAGENS.sacola.src, alt: "Sacola de papel no balcão da loja" },
] as const;

export const IMAGEM_DO_LINK = "/experimente/compartilhar.png";
