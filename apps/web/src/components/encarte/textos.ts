import { TAMANHOS, reais, type Letra } from "@/components/home/conteudo";
import { IMPLANTACAO_CENTS, MENSAL_CENTS } from "@/lib/billing/instagram-preco";
import { PLAN_CATALOG } from "@/lib/billing/plan-catalog";
import { TRIAL_DAYS } from "@/lib/billing/trial";
import { CONTAGEM } from "./contagem";

/**
 * O que o encarte diz. Preço, equipe e dias de teste vêm do catálogo e do checkout; `textos.test.ts` confere o resto com o
 * código que cumpre cada frase. As dúvidas ficam em `home/conteudo.ts`, e imagem com texto alternativo em `imagens.ts`.
 */

const [P, M, G] = TAMANHOS;
const p = reais(P.preco);
const m = reais(M.preco);
const g = reais(G.preco);
const instagramPorMes = reais(MENSAL_CENTS / 100);
const instagramMontar = reais(IMPLANTACAO_CENTS / 100);
const [espacoP, espacoM, espacoG] = PLAN_CATALOG.map(({ limits }) => `${limits.uploads_mb / 1024}\u00a0GB`);

/** Preço de cada tamanho em reais redondos, para as etiquetas e as sacolas. */
export const PRECO: Readonly<Record<Letra, number>> = { p: P.preco, m: M.preco, g: G.preco };

/** Texto da linha e altura da maiúscula, em % da largura da célula: no computador e, quando muda, no celular. */
type Linha = readonly [texto: string, altura: number, noCelular?: number];

interface Cartaz {
  linhas: readonly Linha[];
  /** No celular, quando a frase quebra em outras linhas. */
  noCelular?: readonly Linha[];
}

export const CARTAZES = {
  venda: { linhas: [["Quanto", 11.4, 14.6], ["cada grupo", 13.8, 14.8], ["vendeu", 13.4, 16.6]] },
  lotou: { linhas: [["Lotou?", 17], ["Abriu outro", 12.8]] },
  link: { linhas: [["1 link", 22]] },
  hora: { linhas: [["Post com", 14.6], ["hora marcada", 11]] },
  anuncio: { linhas: [["Voltou quanto?", 10]], noCelular: [["Voltou", 16], ["quanto?", 14]] },
  site: { linhas: [["Site em", 16], ["11 modelos", 13.4]] },
  caminho: { linhas: [["De onde veio", 12], ["o pedido", 14.6]] },
  instagram: { linhas: [["Comentou", 13], ["“Quero”?", 15.4], ["Recebeu o link", 10.4]] },
  bling: { linhas: [["Pedido", 17], ["do Bling", 14.6], ["entra sozinho", 11]] },
  origem: { linhas: [["Nasceu", 17], ["dentro de", 13.4], ["um atacado", 12.4]] },
  tamanhos: { linhas: [["Leve P, M ou G", 10.6]], noCelular: [["Leve", 19], ["P, M ou G", 19]] },
  vale: { linhas: [[`${TRIAL_DAYS} dias`, 21], ["pra testar", 13.4]] },
  duvidas: { linhas: [["Pode", 20], ["perguntar", 13.6]] },
  fecho: { linhas: [["Tem quantos grupos?", 7.7]], noCelular: [["Tem", 22], ["quantos", 16.6], ["grupos?", 18]] },
} as const satisfies Readonly<Record<string, Cartaz>>;

export type NomeDoCartaz = keyof typeof CARTAZES;

export const CAPA = {
  leitura: "1 post, 50 grupos, 0 copia e cola",
  frase:
    "A Girumo posta pelo seu número nos seus grupos de WhatsApp, abre outro quando um lota e mostra quanto cada um vendeu.",
} as const;

export const FAIXA = {
  origem: "Nasceu dentro de um atacado de roupa infantil na região da 44, em Goiânia.",
  aviso: "Telas do painel de hoje, com números de exemplo.",
} as const;

/** A loja de exemplo da tela de anúncios: a conta grande da oferta sai destes dois números. */
export const ANUNCIO_DE_EXEMPLO = { gastou: 3900, vendeu: 21301 } as const;
const voltou = ANUNCIO_DE_EXEMPLO.vendeu / ANUNCIO_DE_EXEMPLO.gastou;
export const VOLTOU = `${voltou.toFixed(1).replace(".", ",")}×`;

/** O menor tamanho em que cada oferta vem: é o preço da etiqueta dela. */
export const ETIQUETAS = {
  venda: "p",
  lotou: "p",
  link: "p",
  hora: "p",
  anuncio: "m",
  site: "m",
  caminho: "m",
  instagram: "g",
  bling: "g",
} as const satisfies Readonly<Record<string, Letra>>;

export const OFERTAS = {
  venda: "A vendedora anota a venda pelo número da cliente. A Girumo vê de qual grupo ela é e soma.",
  lotou:
    "Perto de encher, a Girumo abre o próximo grupo, já com foto e descrição. O link passa a levar para ele.",
  link: "No anúncio, na bio, na sacola e no balcão. Leva sempre para o grupo com vaga.",
  hora: "Foto, vídeo, áudio, PDF ou enquete. Sai na hora que você marcar, todo dia ou toda semana.",
  horaRitmo: "Vai de grupo em grupo: 35 grupos levam perto de 23 minutos.",
  anuncio: `Loja de exemplo: gastou ${reais(ANUNCIO_DE_EXEMPLO.gastou)} em anúncio e vendeu ${reais(ANUNCIO_DE_EXEMPLO.vendeu)}. Você vê campanha por campanha e sabe onde pôr o próximo dinheiro.`,
  anuncioGasto: "O gasto do Instagram e do Facebook você digita. O do Google entra sozinho.",
  site: "Loja, produto, catálogo, quiz, oferta, blog. Com um chat que pergunta antes da vendedora.",
  caminho:
    "No exemplo, a Rosana viu o vídeo da arara no Instagram, entrou no grupo e comprou dois dias depois. O que ninguém sabe de onde veio aparece como “Sem origem”.",
  instagram: "A cliente comenta no post e o link do grupo chega no direct dela.",
  instagramAParte: `Nos outros dois planos é à parte: mais ${instagramPorMes} por mês e ${instagramMontar} para montar, uma vez.`,
  bling: `Com a cliente, as peças e de onde ela veio. A Girumo também avisa o Instagram e o Facebook da venda. O da Yampi entra sozinho já no de ${m}.`,
} as const;

export const ORIGEM = "Na 44, em Goiânia. A gente já postou novidade em 50 grupos na mão.";

export const TAMANHOS_AVISO = "O preço não sobe com o número de grupos nem de pessoas neles.";

/** O que vai em cada sacola. `soma` é o tamanho de baixo, que vem inteiro. */
export const SACOLAS: readonly { letra: Letra; nome: string; soma?: string; itens: readonly string[] }[] = [
  {
    letra: "p",
    nome: P.nome,
    itens: [
      "Quantos grupos você tiver",
      "Um link que leva sempre para o grupo com vaga",
      "Post nos grupos que você escolher, na hora ou na agenda",
      "Quanto cada grupo vendeu",
      "Página do grupo, link da bio e QR",
      `${P.equipe} pessoas na equipe, contando você`,
    ],
  },
  {
    letra: "m",
    nome: M.nome,
    soma: "Tudo do P, e também:",
    itens: [
      "De onde veio cada pedido",
      "Quanto cada campanha gastou, vendeu e voltou",
      "Ficha de cada cliente, do anúncio ao pedido",
      "Site em 11 modelos e chat",
      "Pedido da Yampi entra sozinho",
      `${M.equipe} pessoas na equipe`,
    ],
  },
  {
    letra: "g",
    nome: G.nome,
    soma: "Tudo do M, e também:",
    itens: [
      "Instagram: comentou, recebeu o link no direct",
      "Pedido do Bling entra sozinho e avisa o Instagram e o Facebook da venda",
      "Lista de compradoras no seu Google Ads",
      "A gente monta em uma semana, e a primeira cobrança só vem depois do seu ok",
      `${G.equipe} pessoas na equipe`,
    ],
  },
];

export const TESTE = `Testar ${TRIAL_DAYS} dias`;

export const VALE = {
  texto: `No de ${p} ou no de ${m}. Cadastra o cartão e paga só no ${TRIAL_DAYS + 1}º\u00a0dia. Cancelou antes, não paga nada.`,
  semTeste: `O de ${g} não tem teste: a primeira cobrança só vem depois do seu ok na montagem.`,
} as const;

/** Mensagem pronta de cada botão de WhatsApp. A da contracapa, que leva o número de grupos, está em `contagem.ts`. */
export const RECADO = {
  menu: "Oi! Vi o encarte da Girumo e quero saber mais.",
  topo: "Oi! Vi o encarte da Girumo. Tenho ___ grupos e vendo ___. Qual tamanho serve para mim?",
  g: "Oi! Quero saber do G, com tudo montado. Tenho ___ grupos e vendo ___.",
} as const;

export const MESMO_PRECO = `Com ${CONTAGEM.inicio} ou ${CONTAGEM.mais} grupos, o preço é o mesmo.`;

export const REGULAMENTO = [
  `Teste de ${TRIAL_DAYS} dias nos planos de ${p} e ${m}, com cartão cadastrado. A primeira cobrança sai no ${TRIAL_DAYS + 1}º dia. Cancelou antes, em Configurações, Plano, não paga nada.`,
  "Depois do teste, cancela quando quiser, no painel, sem falar com ninguém e sem multa.",
  `O de ${g} não tem teste. A gente monta em uma semana e a primeira cobrança só vem depois do seu ok.`,
  `Preços por mês, no cartão. Ainda não tem Pix. Entre o de ${p} e o de ${m} você troca no painel. Para o de ${g}, fale com a gente no WhatsApp.`,
  `Instagram nos planos de ${p} e ${m}: mais ${instagramPorMes} por mês e ${instagramMontar} para montar, uma vez só. Cobra na hora, fora do teste.`,
  `Espaço para fotos e vídeos: ${espacoP} no de ${p}, ${espacoM} no de ${m} e ${espacoG} no de ${g}.`,
  "A ligação com o WhatsApp é por código, como no WhatsApp Web, e não é a oficial. Hoje a Girumo posta por um celular só, até 2 posts por grupo por dia.",
] as const;
