/**
 * As imagens da página principal, com o tamanho de cada arquivo (`conteudo.test.ts` abre um por um e confere).
 * São telas da própria Girumo com loja e números de exemplo. `-cel` é o recorte que entra até 900 px de largura.
 */
const imagem = (arquivo: string, width: number, height: number) => ({ src: `/principal/${arquivo}`, width, height });

export const IMAGENS = {
  vendasPc: imagem("vendas-do-mes-pc.webp", 1726, 1064),
  vendasCel: imagem("vendas-do-mes-cel.webp", 1000, 1498),
  postRecorte: imagem("post-saindo-recorte.webp", 780, 1224),
  maosPc: imagem("maos-pc.webp", 1080, 480),
  maosCel: imagem("maos-cel.webp", 720, 480),
  portaPagina: imagem("porta-pagina.webp", 780, 1645),
  portaInstagram: imagem("porta-instagram.webp", 684, 808),
  portaBio: imagem("porta-bio.webp", 780, 1200),
  mapaPc: imagem("mapa-pc.webp", 1304, 306),
  mapaCel: imagem("mapa-cel.webp", 1000, 456),
  post: imagem("post.webp", 780, 1450),
  fichaPc: imagem("ficha-pc.webp", 1354, 1702),
  fichaCel: imagem("ficha-cel.webp", 708, 901),
  origens: imagem("origens.webp", 674, 850),
  anunciosPc: imagem("anuncios-pc.webp", 2152, 986),
  anunciosCel: imagem("anuncios-cel.webp", 780, 1338),
  chat: imagem("chat.webp", 780, 986),
  modeloAtendimento: imagem("modelo-atendimento.webp", 480, 1108),
  modeloProduto: imagem("modelo-produto.webp", 480, 948),
  modeloInicio: imagem("modelo-inicio.webp", 480, 847),
  modeloOferta: imagem("modelo-oferta.webp", 480, 714),
  modeloQuiz: imagem("modelo-quiz.webp", 480, 724),
  rastreio: imagem("rastreio.webp", 780, 1130),
} as const;

export type NomeDaImagem = keyof typeof IMAGENS;

/** Os 13 estados do post saindo, um por linha: a barra de cima à esquerda e a de baixo à direita. */
export const POST_PASSOS = "/principal/post-passos.webp";
