/** O exemplo: uma política de privacidade como ponto de partida. Cada frase sobre dados tem de bater com o código. */
import type { BlocoRico, Conteudo } from "../tipos";

const p = (texto: string): BlocoRico => ({ tipo: "paragrafo", texto });
const h = (texto: string): BlocoRico => ({ tipo: "subtitulo", texto });
const l = (...itens: string[]): BlocoRico => ({ tipo: "lista", itens });

export const EXEMPLO: Conteudo = {
  titulo: "Política de privacidade",
  atualizada: "Atualizada em {data}.",
  corpo: [
    p("Esta política explica como {loja} cuida dos dados de quem usa as nossas páginas. Quem decide o que é feito com eles é a loja, a controladora dos dados."),
    h("Quem somos"),
    p("{razao}, CNPJ {cnpj}. {endereco}."),
    p("Para falar dos seus dados: {contato}."),
    h("Que dados guardamos"),
    l(
      "O que você escreve nas nossas páginas: o seu nome, quando perguntamos, o número de WhatsApp, para entrar num grupo, ver um resultado ou falar com a loja, e as respostas que você marca.",
      "O que você compra: os produtos, o valor, a data e os dados do pedido e da entrega.",
      "A sua visita: as páginas que você abre, os botões que toca, de onde você veio (um anúncio, a bio, um grupo), a cidade aproximada e o tipo de aparelho. O seu endereço IP serve para estimar a cidade e evitar abuso, e não é guardado como veio.",
      "Cookies: um código no seu aparelho, para saber que é a mesma visita (_gj, por 400 dias, e _gjv, por 30 minutos), e os da Meta (_fbp e _fbc) e do Google (_ga e _gcl) quando a loja usa as ferramentas deles.",
    ),
    p("Enquanto você não deixa o seu contato nem compra, não sabemos de quem é a visita. Depois, as visitas daquele aparelho passam a ficar ligadas a você."),
    h("Para que usamos"),
    l(
      "Colocar você no grupo que escolheu e avisar por lá das novidades. Vale o seu consentimento, dado quando você manda o número.",
      "Vender, entregar e atender. É o que a compra pede.",
      "Saber o que trouxe cada visita e cada venda, para melhorar as páginas, o atendimento e os anúncios, e para escolher quem vê os anúncios. Vale o legítimo interesse da loja.",
      "Cumprir a lei, como emitir a nota fiscal, e evitar fraude.",
    ),
    h("Com quem dividimos"),
    l(
      "Girumo, o sistema que guarda as páginas, os cadastros e a origem das vendas em nome da loja.",
      "A plataforma de pagamento e as transportadoras, para a compra chegar.",
      "Meta (Facebook, Instagram e WhatsApp) e Google, para medir e direcionar os anúncios. O seu número, o seu e-mail e os dados do seu cadastro de compra, como nome e cidade, quando vão, vão transformados num código que não mostra o dado. O endereço IP, o tipo de aparelho e os códigos dos cookies deles vão como são.",
    ),
    p("Alguns desses serviços guardam dados fora do Brasil, com as garantias que a lei exige. Não vendemos os seus dados."),
    h("No grupo do WhatsApp"),
    p("Os outros participantes podem ver o seu número, pelas regras do próprio WhatsApp. Você sai quando quiser."),
    h("Por quanto tempo"),
    p("O seu contato e as suas compras ficam guardados até você pedir para apagar. O passo a passo de cada visita (as páginas abertas e os botões tocados) fica por até 90 dias, e o resumo dela, com a origem, por até 400 dias. Quando você pede, apagamos, menos o que a lei manda guardar, como os dados da nota fiscal."),
    h("Os seus direitos"),
    p("Pela Lei Geral de Proteção de Dados (Lei 13.709/2018), você pode pedir para ver, corrigir, levar ou apagar os seus dados, saber com quem foram divididos, retirar o consentimento e se opor ao uso. Mande o pedido para {contato}. Você também pode reclamar na Autoridade Nacional de Proteção de Dados, em gov.br/anpd."),
    h("Cookies"),
    p("Você pode apagar ou bloquear cookies nas configurações do navegador, e ajustar os anúncios que vê na sua conta do Facebook, do Instagram e do Google."),
    h("Mudanças"),
    p("Quando esta política mudar, a data lá em cima muda junto."),
  ],
};
