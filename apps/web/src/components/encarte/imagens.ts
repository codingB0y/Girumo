/**
 * As imagens do encarte, com o tamanho de cada arquivo (`textos.test.ts` abre um por um e confere). As telas são do painel da
 * Girumo com loja e números de exemplo; `outras` troca o recorte conforme a largura da janela.
 */

interface Arquivo {
  src: string;
  width: number;
  height: number;
}

export interface Imagem extends Arquivo {
  alt: string;
  outras?: readonly (Arquivo & { media: string })[];
}

const CELULAR = "(max-width:700px)";
const TABLET = "(max-width:1000px)";

const arquivo = (nome: string, width: number, height: number): Arquivo => ({ src: `/encarte/${nome}.webp`, width, height });
const modelo = (nome: string, height: number, alt: string): Imagem => ({ src: `/principal/modelo-${nome}.webp`, width: 480, height, alt });

export const IMAGENS = {
  capa: {
    ...arquivo("capa", 960, 2532),
    alt: "Painel da Girumo no celular, tela de exemplo: Loja Exemplo, postando agora, 9 de 12 grupos, com a foto da arara e o texto do post.",
    outras: [{ ...arquivo("capa-estreita", 900, 2532), media: `${CELULAR},(min-width:1001px) and (max-width:1240px)` }],
  },
  faixa: { ...arquivo("faixa", 610, 235), alt: "Loja de roupa infantil cheia, com clientes entre as araras." },
  venda: {
    ...arquivo("vendas-largo", 1511, 937),
    alt: "Tela de exemplo. No mês: VIP Atacado 12 vendeu R$ 12.456; VIP Atacado 3, R$ 9.180; VIP Atacado 7, R$ 8.340; VIP Atacado 5, R$ 7.630; Lojistas Goiás 1, R$ 6.920; VIP Atacado 9, R$ 5.612.",
    outras: [
      { ...arquivo("vendas-estreito", 1050, 994), media: CELULAR },
      { ...arquivo("vendas-oito", 1511, 1267), media: "(min-width:1001px) and (max-width:1279px)" },
    ],
  },
  lotou: {
    ...arquivo("mapa-largo", 1536, 477),
    alt: "Tela de exemplo. Campanha VIP Atacado: os grupos 1 a 11 lotados e o grupo 12, aberto às 09:12, recebendo gente. O link já leva para o 12.",
    outras: [{ ...arquivo("mapa-estreito", 1170, 494), media: "(max-width:1279px)" }],
  },
  menino: { src: "/venda/foto-arara-menino.webp", width: 790, height: 586, alt: "Arara de camisetas infantis com a placa Menino, 3 anos." },
  agenda: {
    ...arquivo("agenda", 1042, 904),
    alt: "Tela de exemplo. Um post saindo em 9 de 12 grupos e dois agendados: sexta às 17:21 e sábado às 11:31.",
  },
  campanhas: {
    ...arquivo("campanhas", 2881, 703),
    alt: "Tela de exemplo por campanha. Conjuntos de verão gastou R$ 1.400 e vendeu R$ 11.076, voltou 7,9 vezes. Reposição da semana gastou R$ 1.250 e vendeu R$ 7.243, 5,8 vezes. Jeans da semana gastou R$ 1.250 e vendeu R$ 2.982, 2,4 vezes. Total: gastou R$ 3.900, vendeu R$ 21.301, 5,5 vezes.",
    outras: [
      { ...arquivo("funil-baixo", 1050, 562), media: CELULAR },
      { ...arquivo("funil", 1050, 956), media: TABLET },
    ],
  },
  atendimento: modelo("atendimento", 1108, "Modelo de atendimento"),
  oferta: modelo("oferta", 714, "Modelo de oferta"),
  quiz: modelo("quiz", 724, "Modelo de quiz"),
  inicio: modelo("inicio", 847, "Modelo de loja"),
  produto: modelo("produto", 948, "Modelo de produto, com o pacote de 20 peças a R$ 18 cada"),
  caminho: {
    ...arquivo("caminho-largo", 1416, 936),
    alt: "Tela de exemplo, o caminho da Rosana. 2 de dezembro, 20:14, abriu uma página pelo anúncio Vídeo da arara, no Instagram. 20:15, deixou o contato. 20:16, entrou no grupo VIP Atacado 12. 4 de dezembro, pedido pago de R$ 1.284.",
    outras: [
      { ...arquivo("caminho-baixo", 1010, 624), media: CELULAR },
      { ...arquivo("caminho-estreito", 1010, 1168), media: TABLET },
    ],
  },
  direct: {
    ...arquivo("direct", 644, 672),
    alt: "Tela de exemplo. A cliente comenta quero, a loja responde Te chamei no direct, e no direct ela recebe o botão Entrar no grupo VIP.",
    outras: [{ ...arquivo("direct-baixo", 644, 520), media: CELULAR }],
  },
  bling: {
    ...arquivo("bling-estreito", 1010, 434),
    alt: "Tela de exemplo. 18 de dezembro, 10:41, pedido pago de R$ 1.910, pedido do Bling: 20 conjuntos menino e 20 vestidos menina. Origem: Instagram, anúncio Vídeo da arara.",
    outras: [
      { ...arquivo("bling-baixo", 1010, 338), media: CELULAR },
      { ...arquivo("bling-largo", 1416, 330), media: TABLET },
    ],
  },
  fila: {
    ...arquivo("loja-fila", 1080, 940),
    alt: "Fila de clientes num atacado de roupa infantil, uma delas com os braços cheios de peças.",
  },
  clientes: { src: "/venda/foto-arara-clientes.webp", width: 930, height: 1360, alt: "Clientes escolhendo peças na arara." },
} as const satisfies Readonly<Record<string, Imagem>>;

export type NomeDaImagem = keyof typeof IMAGENS;

/** O que aparece quando mandam o link no WhatsApp, com o endereço repetido em `app/lp2/page.tsx`. O preço do P vai desenhado nela. */
export const COMPARTILHAR = { src: "/encarte/compartilhar.png", width: 1200, height: 630 } as const;
