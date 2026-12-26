import { WHATSAPP_URL } from "@/components/lp3/landing-data";
import { IMPLANTACAO_CENTS, MENSAL_CENTS } from "@/lib/billing/instagram-preco";
import { PLAN_CATALOG, type PlanFeature, type PlanSize } from "@/lib/billing/plan-catalog";

/**
 * O que a página de `/lp2` diz. Preço, equipe e espaço vêm do catálogo (`plan-catalog.ts`); o resto fica fora dos
 * componentes para `conteudo.test.ts` conferir cada número com o código que o cumpre: ritmo de post, dias de teste, modelos.
 * A home, as páginas de anúncio e o painel leem daqui os três tamanhos.
 */

/** Onde esta página mora. A de "/" é a Vitrine (`components/home-vitrine`). */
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
const gigas = ({ limits }: typeof P) => `${limits.uploads_mb / 1024} GB`;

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

export const RECADOS = [
  { titulo: "Quantos grupos eu posso ter?", texto: "Quantos você tiver, com todo mundo que está neles. O preço não sobe." },
  {
    titulo: "Instagram no P ou no M",
    texto: `Mais ${reais(INSTAGRAM_MES)} por mês e ${reais(INSTAGRAM_MONTAR)} para montar, uma vez só. O P com Instagram fica ${reais(PRECO.p + INSTAGRAM_MES)} por mês. Cobra na hora, fora do teste.`,
  },
  { titulo: "Quer trocar de tamanho depois?", texto: "Entre o P e o M, você troca em Configurações, Plano, para mais ou para menos. Para o G, fale com a gente no WhatsApp." },
] as const;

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

/** Mensagem que a visitante manda para a sócia ou a vendedora. */
export const COMPARTILHAR = `https://wa.me/?text=${encodeURIComponent(
  `Olha isso: a Girumo posta nos nossos grupos e mostra quanto cada um vendeu. A partir de R$ ${PRECO.p} por mês, e dá para cancelar pelo painel. https://www.girumo.com.br${ENDERECO}`,
)}`;

interface ItemDoRomaneio {
  texto: string;
  /** Tamanhos em que vem. Sem isto, vem nos três; `instagram` = no G ou à parte. */
  em?: readonly Letra[] | "instagram";
  novo?: true;
  /** O recurso do plano que esta linha explica: a troca de plano no painel usa a mesma frase. */
  recurso?: PlanFeature;
}

const MG = ["m", "g"] as const;
const SO_G = ["g"] as const;

export const ROMANEIO_DE = "Janeiro de 2027";

export const ROMANEIO: readonly { nome: string; itens: readonly ItemDoRomaneio[] }[] = [
  {
    nome: "Grupos",
    itens: [
      { texto: "Quantos grupos você tiver" },
      { texto: "Um link só por campanha, que leva para o grupo com vaga" },
      { texto: "Abre o próximo grupo quando um está perto de lotar, já com foto e descrição" },
      { texto: "O link lembra a cliente: clicou de novo, volta para o grupo dela" },
      { texto: "Traz os grupos que você já tem, com a lotação de cada um" },
      { texto: "Comunidades do WhatsApp" },
      { texto: "Foto, descrição, abrir e fechar em todos os grupos da campanha, de uma vez" },
      { texto: "Acha quem está em dois grupos da mesma campanha, e você tira com um clique" },
      { texto: "Mostra quais grupos têm um administrador só" },
      { texto: "Lista de espera para quando todos lotarem" },
      { texto: "Link com o seu domínio" },
    ],
  },
  {
    nome: "Posts",
    itens: [
      { texto: "Foto, vídeo, áudio, PDF e enquete" },
      { texto: "Agenda, com repetição todo dia ou toda semana" },
      { texto: "Você escolhe quem recebe: todos, só os cheios ou todos menos o que está enchendo" },
      { texto: "Roteiros prontos: evento de 2 dias e live" },
      { texto: "Biblioteca de textos e fotos" },
      { texto: "Tela ao vivo: quantas entraram, quantas saíram, o que está saindo" },
      { texto: "Quantas pessoas saíram depois de cada post" },
      { texto: "Aviso por e-mail se o número desconectar ou o link parar" },
      { texto: "Aviso antes de o WhatsApp desligar por falta de uso no celular" },
      { texto: "Resumo da semana no e-mail, toda segunda" },
    ],
  },
  {
    nome: "Portas de entrada",
    itens: [
      { texto: "Página do grupo com a sua marca" },
      { texto: "Link da bio" },
      { texto: "QR code para o balcão e a sacola" },
      { texto: "Pixel da Meta e Google Analytics no link do grupo" },
    ],
  },
  {
    nome: "Instagram",
    itens: [
      { texto: "Comentou, recebeu o link no direct", em: "instagram" },
      { texto: "Responde palavra no direct e no story", em: "instagram" },
      { texto: "Pergunta em qual grupo ela quer entrar e manda o convite certo", em: "instagram" },
      { texto: "Conversas e pessoas numa tela só", em: "instagram" },
    ],
  },
  {
    nome: "Vendas",
    itens: [
      { texto: "A vendedora anota a venda no celular" },
      { texto: "Quanto cada grupo vendeu" },
      { texto: "De onde veio cada pedido, com o que ficou sem origem", em: MG, recurso: "journey", novo: true },
      { texto: "Pedido da Yampi entra sozinho", em: MG, recurso: "yampi" },
      { texto: "Pedido do Bling entra sozinho", em: SO_G },
      { texto: "Ficha da cliente, do anúncio ao pedido", em: MG, recurso: "journey", novo: true },
      { texto: "Funil: visitou, deixou o contato, pediu, pagou", em: MG, recurso: "journey", novo: true },
      { texto: "Venda e origem no e-mail de segunda", em: MG, recurso: "journey", novo: true },
    ],
  },
  {
    nome: "Site",
    itens: [
      { texto: "11 modelos: loja, produto, catálogo, quiz, oferta, blog", em: MG, recurso: "full_site", novo: true },
      { texto: "Chat que pergunta antes da vendedora", em: MG, recurso: "chat" },
      { texto: "Com a Yampi: sacola, aviso de esgotado e, depois de um pedido de teste, o frete", em: MG, recurso: "full_site", novo: true },
      { texto: "Teste de dois títulos ou botões", em: MG, recurso: "full_site", novo: true },
      { texto: "Seu domínio, seu ícone e seu título no Google", em: MG, recurso: "full_site", novo: true },
      { texto: "Aviso de cookies já ligado nas suas páginas", em: MG, recurso: "full_site", novo: true },
    ],
  },
  {
    nome: "Anúncio",
    itens: [
      { texto: "Quanto cada campanha de anúncio gastou, vendeu e voltou", em: MG, recurso: "ads" },
      { texto: "Google Ads ligado na sua conta, com o gasto entrando sozinho", em: MG, recurso: "ads", novo: true },
      { texto: "A palavra do Google que trouxe contato e pedido", em: MG, recurso: "journey", novo: true },
      { texto: "Aviso quando o anúncio do Google gasta e não vende", em: MG, recurso: "ads", novo: true },
      { texto: "Avisa a Meta das vendas do Bling, menos a de quem não aceitou o aviso de cookies", em: SO_G },
      { texto: "Lista de compradoras no seu Google Ads. Para a Meta, sai em arquivo", em: SO_G },
    ],
  },
  {
    nome: "Equipe",
    itens: [
      { texto: "Vendedora com acesso dela: anota e vê só as vendas dela. Se você liberar, posta também" },
      { texto: `${P.limits.team_members} pessoas no P, ${M.limits.team_members} no M, ${G.limits.team_members} no G, contando você` },
      { texto: `Espaço para fotos e vídeos: ${gigas(P)} no P, ${gigas(M)} no M, ${gigas(G)} no G` },
      { texto: "1 celular postando nos grupos" },
      { texto: "A gente monta tudo em uma semana", em: SO_G },
    ],
  },
];

/** As linhas do romaneio que falam destes recursos, com o grupo na frente: "Vendas" e "Pedido da Yampi entra sozinho". */
export function linhasDosRecursos(recursos: readonly PlanFeature[]): { grupo: string; texto: string }[] {
  return ROMANEIO.flatMap(({ nome, itens }) =>
    itens.filter(({ recurso }) => recurso && recursos.includes(recurso)).map(({ texto }) => ({ grupo: nome, texto })),
  );
}

export const TOTAL_DO_ROMANEIO = ROMANEIO.reduce((soma, { itens }) => soma + itens.length, 0);

/** A linha embaixo de cada grupo do romaneio: "2 itens no P, 7 no M, 8 no G". */
export function quantosVem({ nome, itens }: (typeof ROMANEIO)[number]): string {
  if (nome === "Equipe") return `${P.limits.team_members}, ${M.limits.team_members} ou ${G.limits.team_members} pessoas`;
  const g = itens.length;
  if (nome === "Instagram") return `${g} itens, no G ou à parte`;
  const p = itens.filter(({ em }) => !em).length;
  const m = itens.filter(({ em }) => !em || em.includes("m")).length;
  if (p === g) return `${g} itens, iguais nos três`;
  if (p) return `${p} itens no P, ${m} no M, ${g} no G`;
  return m === g ? `${g} itens, no M e no G` : `${m} itens no M, ${g} no G`;
}

/** `chave` entra na medição (`data-duvida`) e no endereço (`#duvida-…`): não muda depois de publicada. */
export const DUVIDAS = [
  {
    chave: "cancelar",
    pergunta: "Como eu cancelo?",
    resposta:
      "Em Configurações, Plano, Cancelar. A última confirmação é na página do pagamento. Ninguém te liga e não tem multa. Cancelou antes do 8º dia do teste, não paga nada.",
  },
  {
    chave: "trocar-de-ferramenta",
    pergunta: "Já uso outra ferramenta. Dá para trocar sem perder gente?",
    resposta:
      "Dá. Os grupos estão no seu WhatsApp, não na ferramenta. Você conecta o mesmo número, marca os grupos que a Girumo vai organizar e troca o link do anúncio e da bio. No teste, a outra pode continuar ligada: o WhatsApp aceita 4 aparelhos no mesmo número, e a Girumo usa 1. Só deixe uma de cada vez postando e abrindo grupo.",
  },
  {
    chave: "muitas-pecas",
    pergunta: "Posto umas 15 peças por dia. Como fica?",
    resposta:
      "Junte as 15 num PDF, com cor, tamanho e preço de cada uma: conta como um post só. Ou poste a melhor foto com o link do seu catálogo. Quer mandar uma por uma? O seu celular continua livre para isso. A Girumo não faz por você porque, na loja em que a gente mediu, com 3 posts ou mais no dia saiu mais gente do grupo.",
  },
  {
    chave: "quem-ja-esta",
    pergunta: "Quem já está nos meus grupos conta na venda?",
    resposta:
      "Conta. Quando você conecta, a Girumo lê quem está em cada grupo. Comprou, a venda vai para o grupo dela. Se ela está em dois, vai para o primeiro em que a Girumo viu ela.",
  },
  {
    chave: "numero-cair",
    pergunta: "O que vocês fazem para o número não cair?",
    resposta:
      "A ligação é por código, como no WhatsApp Web, e não é a oficial do WhatsApp. A Girumo segura o ritmo: até 2 posts por grupo por dia, 2 horas entre um e outro, e número novo começa devagar. Se cair, ela para 48 horas e volta aos poucos, e o que estava marcado para essas 48 horas não sai depois. Garantia de que não cai, ninguém tem.",
  },
  {
    chave: "perder-grupos",
    pergunta: "E se cair, eu perco os grupos?",
    resposta:
      "Não, se houver outro administrador. O grupo continua de pé, com todo mundo dentro. A Girumo mostra quais grupos só têm você, para dar tempo de colocar mais alguém.",
  },
  {
    chave: "retorno-do-anuncio",
    pergunta: "Em que tela eu vejo quanto o anúncio voltou?",
    resposta: `Em Resultados, Anúncios. Você digita quanto gastou em cada campanha, e a Girumo mostra quanto vendeu, quanto voltou para cada ${reais(1)} e quanto custou cada compradora. O gasto do Google entra sozinho. Vem no M e no G.`,
  },
  {
    chave: "agencia",
    pergunta: "Minha agência precisa fazer alguma coisa?",
    resposta:
      "Trocar o link do anúncio e colar um texto no campo Parâmetros de URL, uma vez só. É esse texto que diz de qual anúncio a cliente veio. A Girumo não cria nem mexe no seu anúncio.",
  },
  {
    chave: "google-ads",
    pergunta: "O que a Girumo faz na minha conta do Google Ads?",
    resposta:
      "Só o que você ligar. Ela lê o gasto e as palavras que trouxeram gente. No site da sua loja, o chat faz as primeiras perguntas e guarda o contato de quem tem interesse: a Girumo avisa a sua conta quando esse contato, ou a venda, veio de um anúncio do Google. Se você ligar a lista de compradoras, ela mantém a lista em dia. Não cria nem muda anúncio. Vem no M e no G, e a lista só no G.",
  },
  {
    chave: "um-celular",
    pergunta: "Só tenho um celular. Como leio o código nele mesmo?",
    resposta: "Não precisa de outro. Pelo próprio celular, a Girumo te dá um código para digitar no WhatsApp.",
  },
  {
    chave: "resposta-no-instagram",
    pergunta: "Se comentarem “preço?”, o Instagram responde o preço?",
    resposta:
      "Responde o que você escreveu para aquela palavra: o preço, a foto, o link do grupo. O que não bater com nenhuma palavra fica para você responder.",
  },
  {
    chave: "tempo-do-post",
    pergunta: "Quanto tempo leva para postar em tudo?",
    resposta: "Perto de 23 minutos em 35 grupos. Ela vai de grupo em grupo de propósito, para cuidar do seu número.",
  },
  {
    chave: "privado",
    pergunta: "Vocês mandam mensagem no privado da minha cliente?",
    resposta: "Do número dos grupos, nunca. No Instagram, só respondemos quem comentou ou escreveu primeiro.",
  },
  {
    chave: "sem-origem",
    pergunta: "Vocês sabem de onde veio toda venda?",
    resposta:
      "Não. Se a cliente nunca deixou o número com você nem está em grupo seu, o pedido aparece como “Sem origem”. No M e no G, você pode marcar à mão, se souber.",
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
    chave: "pix",
    pergunta: "Posso pagar no Pix?",
    resposta: "Ainda não. O teste é no cartão. Se você não usa cartão, fale com a gente no WhatsApp.",
  },
] as const;

/** Ainda não está pronto e não está no preço. Ficou pronto? Sai daqui e entra no romaneio, no mesmo PR. */
export const COSTURA = [
  {
    titulo: "Recuperar Pix e carrinho parado",
    texto:
      "Gerou o Pix e sumiu, ou largou a sacola na Yampi: a sua loja vai chamar, com o nome da vendedora. Falta a tela e o envio. Hoje nada sai.",
  },
  {
    titulo: "Rastreio no WhatsApp",
    texto: "A página do pedido, com a sua marca e o convite para o grupo, já existe. Falta o aviso no WhatsApp da cliente.",
  },
  {
    titulo: "Gasto e lista de compradoras, direto na Meta",
    texto:
      "Hoje você digita quanto gastou e sobe a lista em arquivo. No Google, os dois já andam sozinhos. Falta ligar a sua conta de anúncio.",
  },
  {
    titulo: "Qual anúncio trouxe a conversa da vendedora",
    texto:
      "Ela continua no aplicativo dela. A Girumo passa a ver de qual anúncio veio cada conversa. Falta ligar a conta e testar com uma loja.",
  },
  {
    titulo: "Segundo celular, de reserva",
    texto: "Hoje a Girumo posta por um celular só. Falta a tela para ligar o segundo e ele assumir quando o primeiro cair.",
  },
] as const;
