import { WHATSAPP_URL } from "@/components/lp3/landing-data";
import { IMPLANTACAO_CENTS, MENSAL_CENTS } from "@/lib/billing/instagram-preco";
import { PLAN_CATALOG, type PlanFeature, type PlanSize } from "@/lib/billing/plan-catalog";
import { TRIAL_DAYS } from "@/lib/billing/trial";

/**
 * O que as páginas de venda e o painel dizem com as mesmas palavras: os três tamanhos, o que muda entre eles e as dúvidas. Preço,
 * equipe e teste vêm do código que os cumpre (`plan-catalog.ts`, `trial.ts`); `conteudo.test.ts` confere o resto.
 */

/** Onde mora a segunda página de venda, o encarte (`components/encarte`). A de "/" é a Vitrine (`components/home-vitrine`). */
export const ENDERECO = "/lp2";

/** "R$ 1.284", com o espaço que não deixa o R$ sozinho no fim da linha. */
export function reais(valor: number): string {
  return `R$\u00a0${valor.toLocaleString("pt-BR")}`;
}

/** O WhatsApp de vendas do site, com a mensagem de cada botão já escrita. */
export function zap(texto: string): string {
  const { origin, pathname } = new URL(WHATSAPP_URL);
  return `${origin}${pathname}?text=${encodeURIComponent(texto)}`;
}

export type Letra = PlanSize;

interface Tamanho {
  letra: Letra;
  nome: string;
  preco: number;
  equipe: number;
  resumo: string;
  /** Tamanho de baixo, que vem inteiro neste. */
  soma?: string;
  itens: readonly string[];
}

const INSTAGRAM_MES = MENSAL_CENTS / 100;
const INSTAGRAM_MONTAR = IMPLANTACAO_CENTS / 100;
const [P, M, G] = PLAN_CATALOG;
const PRECO: Readonly<Record<Letra, number>> = { p: P.priceCents / 100, m: M.priceCents / 100, g: G.priceCents / 100 };
const pessoas = ({ limits }: typeof P) => `${limits.team_members} pessoas na equipe, contando você`;

export const TAMANHOS: readonly Tamanho[] = [
  {
    letra: P.size,
    nome: P.name,
    preco: PRECO.p,
    equipe: P.limits.team_members,
    resumo: "Um link, o post nos seus grupos e quanto cada um vendeu.",
    itens: [
      "Quantos grupos você tiver",
      "Um link que leva sempre para o grupo com vaga",
      "Post nos grupos que você escolher, na hora ou na agenda",
      "Quanto cada grupo vendeu",
      "Página do grupo, link da bio e QR",
      pessoas(P),
    ],
  },
  {
    letra: M.size,
    nome: M.name,
    preco: PRECO.m,
    equipe: M.limits.team_members,
    resumo: `Por ${reais(PRECO.m - PRECO.p)} a mais, mostra de onde vieram os pedidos e quanto o anúncio trouxe de volta.`,
    soma: "Tudo do P, e também:",
    itens: [
      "De onde veio cada pedido, com o que ficou sem origem",
      "Quanto cada campanha de anúncio gastou, vendeu e voltou",
      "Ficha de cada cliente, do anúncio ao pedido",
      "Site em 11 modelos e chat que pergunta antes da vendedora",
      "Pedido da Yampi entra sozinho",
      pessoas(M),
    ],
  },
  {
    letra: G.size,
    nome: G.name,
    preco: PRECO.g,
    equipe: G.limits.team_members,
    resumo: `O M com Instagram sai ${reais(PRECO.m + INSTAGRAM_MES)}, mais ${reais(INSTAGRAM_MONTAR)} para montar. Aqui vem o Instagram, o Bling e a montagem.`,
    soma: "Tudo do M, e também:",
    itens: [
      "Instagram: comentou, recebeu o link no direct",
      "Pedido do Bling entra sozinho e avisa a Meta da venda",
      "Lista de compradoras no seu Google Ads. Para a Meta, sai em arquivo",
      "A gente monta em uma semana",
      pessoas(G),
    ],
  },
];

/** O que muda de um tamanho para o outro. `true` = vem, `false` = não vem. */
export const COMPARACAO: readonly { item: string; p: boolean | string; m: boolean | string; g: boolean | string }[] = [
  { item: "Link, posts e venda por grupo", p: true, m: true, g: true },
  { item: "De onde vieram os pedidos", p: false, m: true, g: true },
  { item: "Quanto o anúncio voltou", p: false, m: true, g: true },
  { item: "Site em 11 modelos e chat", p: false, m: true, g: true },
  { item: "Pedido da Yampi entra sozinho", p: false, m: true, g: true },
  { item: "Instagram responde sozinho", p: "à parte", m: "à parte", g: true },
  { item: "Pedido do Bling entra sozinho", p: false, m: false, g: true },
  { item: "Aviso da venda para a Meta", p: false, m: false, g: true },
  { item: "Lista de compradoras no Google", p: false, m: false, g: true },
  { item: "A gente monta em uma semana", p: false, m: false, g: true },
  {
    item: "Pessoas na equipe, contando você",
    p: String(P.limits.team_members),
    m: String(M.limits.team_members),
    g: String(G.limits.team_members),
  },
];

/** A frase de cada recurso que muda entre P e M, com o assunto dela. A troca de plano no painel mostra o que entra e o que sai. */
const FRASES: readonly { grupo: string; texto: string; recurso: PlanFeature }[] = [
  { grupo: "Vendas", texto: "De onde veio cada pedido, com o que ficou sem origem", recurso: "journey" },
  { grupo: "Vendas", texto: "Pedido da Yampi entra sozinho", recurso: "yampi" },
  { grupo: "Vendas", texto: "Ficha da cliente, do anúncio ao pedido", recurso: "journey" },
  { grupo: "Vendas", texto: "Funil: visitou, deixou o contato, pediu, pagou", recurso: "journey" },
  { grupo: "Vendas", texto: "Venda e origem no e-mail de segunda", recurso: "journey" },
  { grupo: "Site", texto: "11 modelos: loja, produto, catálogo, quiz, oferta, blog", recurso: "full_site" },
  { grupo: "Site", texto: "Chat que pergunta antes da vendedora", recurso: "chat" },
  { grupo: "Site", texto: "Com a Yampi: sacola, aviso de esgotado e, depois de um pedido de teste, o frete", recurso: "full_site" },
  { grupo: "Site", texto: "Teste de dois títulos ou botões", recurso: "full_site" },
  { grupo: "Site", texto: "Seu domínio, seu ícone e seu título no Google", recurso: "full_site" },
  { grupo: "Site", texto: "Aviso de cookies já ligado nas suas páginas", recurso: "full_site" },
  { grupo: "Anúncio", texto: "Quanto cada campanha de anúncio gastou, vendeu e voltou", recurso: "ads" },
  { grupo: "Anúncio", texto: "Google Ads ligado na sua conta, com o gasto entrando sozinho", recurso: "ads" },
  { grupo: "Anúncio", texto: "A palavra do Google que trouxe contato e pedido", recurso: "journey" },
  { grupo: "Anúncio", texto: "Aviso quando o anúncio do Google gasta e não vende", recurso: "ads" },
];

export function linhasDosRecursos(recursos: readonly PlanFeature[]): { grupo: string; texto: string }[] {
  return FRASES.filter(({ recurso }) => recursos.includes(recurso)).map(({ grupo, texto }) => ({ grupo, texto }));
}

/** As dúvidas de quem está para comprar. `chave` entra na medição (`data-duvida`) e no endereço (`#duvida-…`): não muda depois de publicada. */
export const DUVIDAS = [
  {
    chave: "cancelar",
    pergunta: "Como eu cancelo?",
    resposta: `Em Configurações, Plano, Cancelar. Ninguém te liga e não tem multa. Cancelou antes do ${TRIAL_DAYS + 1}º dia do teste, não paga nada.`,
  },
  {
    chave: "trocar-de-ferramenta",
    pergunta: "Já uso outra ferramenta. Dá para trocar sem perder gente?",
    resposta:
      "Dá. Os grupos estão no seu WhatsApp, não na ferramenta. Você conecta o mesmo número, marca os grupos e troca o link do anúncio e da bio.",
  },
  {
    chave: "numero-cair",
    pergunta: "O que vocês fazem para o número não cair?",
    resposta:
      "A ligação é por código, como no WhatsApp Web, e não é a oficial do WhatsApp. A Girumo segura o ritmo: até 2 posts por grupo por dia, 2 horas entre um e outro, e número novo começa devagar. Garantia de que não cai, ninguém tem.",
  },
  {
    chave: "perder-grupos",
    pergunta: "E se cair, eu perco os grupos?",
    resposta:
      "Não, se houver outro administrador. O grupo continua de pé, com todo mundo dentro. A Girumo mostra quais grupos só têm você, para dar tempo de colocar mais alguém.",
  },
  {
    chave: "um-celular",
    pergunta: "Só tenho um celular. Como leio o código nele mesmo?",
    resposta: "Não precisa de outro. Pelo próprio celular, a Girumo te dá um código para digitar no WhatsApp.",
  },
  {
    chave: "privado",
    pergunta: "Vocês mandam mensagem no privado da minha cliente?",
    resposta: "Do número dos grupos, nunca. No Instagram, só respondemos quem comentou ou escreveu primeiro.",
  },
  {
    chave: "bling",
    pergunta: "Preciso ter Bling?",
    resposta: "Não. O pedido pode vir da Yampi, ou a vendedora anota a venda pelo celular com o número da cliente.",
  },
  {
    chave: "outro-ramo",
    pergunta: "Vendo calçado, ou sou multimarcas. Serve?",
    resposta:
      "Serve para quem vende em grupo de WhatsApp. Os exemplos são de roupa infantil porque era isso que a gente vendia.",
  },
  {
    // Pedido na verificação do Google Ads: a página diz o que o app faz na conta de quem conecta.
    chave: "google-ads",
    pergunta: "O que a Girumo faz na minha conta do Google Ads?",
    resposta:
      "Só o que você ligar. Ela lê o gasto e as palavras que trouxeram gente. No site da sua loja, o chat faz as primeiras perguntas e guarda o contato de quem tem interesse: a Girumo avisa a sua conta quando esse contato, ou a venda, veio de um anúncio do Google. Se você ligar a lista de compradoras, ela mantém a lista em dia. Não cria nem muda anúncio. Vem no M e no G, e a lista só no G.",
  },
] as const;
