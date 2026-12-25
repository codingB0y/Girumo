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
    ),
    p("Antes de você deixar o seu contato ou comprar, não sabemos de quem é a visita. Depois, as visitas daquele aparelho ficam ligadas a você."),
    p("Se você toca num link que a loja mandou pelo Instagram, podemos saber que foi você, mesmo sem o seu contato."),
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
      "Os sistemas que a loja e a Girumo usam para pedidos, mensagens e anúncios, como o Bling e a Zernio.",
      "Meta (Facebook, Instagram e WhatsApp) e Google, para medir e direcionar os anúncios.",
    ),
    p("Para a Meta e o Google, o telefone e o e-mail vão trocados por um código. Quando a loja usa o Bling, vão assim também o nome, a cidade, o estado, o CEP, o nascimento e o sexo. Alguns desses códigos dá para descobrir."),
    p("Vão sem código, conforme o caso: o valor e o número do pedido, o endereço da página, os códigos do clique no anúncio, o endereço IP, o tipo de aparelho e os cookies deles."),
    p("Alguns desses serviços guardam dados fora do Brasil, com as garantias que a lei exige. Não vendemos os seus dados."),
    h("No grupo do WhatsApp"),
    p("Os outros participantes podem ver o seu número, pelas regras do próprio WhatsApp. Você sai quando quiser."),
    h("Por quanto tempo"),
    p("O seu contato e as suas compras ficam guardados sem prazo, junto com a origem do cadastro e da conversa."),
    p("O passo a passo de cada visita (as páginas abertas e os botões tocados) fica por até 90 dias, e o resumo dela, por até 400 dias."),
    p("Você pode pedir para apagar. A loja atende o pedido e diz o que precisa guardar e por quê."),
    h("Os seus direitos"),
    p("Pela Lei Geral de Proteção de Dados (Lei 13.709/2018), você pode pedir para ver, corrigir, levar ou apagar os seus dados, saber com quem foram divididos, retirar o consentimento e se opor ao uso. Mande o pedido para {contato}. Você também pode reclamar na Autoridade Nacional de Proteção de Dados, em gov.br/anpd."),
    h("Cookies e dados do site"),
    p("Ficam guardados no seu aparelho:"),
    l(
      "O cookie _gj, que reconhece o aparelho, por 400 dias, e o _gjv, que marca a visita, por 30 minutos.",
      "O cookie _gjc, com a sua resposta ao aviso de cookies, por 400 dias.",
      "O cookie gr_, que lembra o grupo para onde mandamos você, por 90 dias.",
      "Uma cópia do código do aparelho, de onde você veio, a sacola, a conversa do chat e as respostas do quiz.",
      "Os cookies da Meta (_fbp e _fbc) e do Google (_ga e _gcl), quando a loja usa as ferramentas deles.",
    ),
    p("Você pode apagar ou bloquear os cookies e os dados do site nas configurações do navegador, e ajustar os anúncios que vê na sua conta do Facebook, do Instagram e do Google."),
    h("Mudanças"),
    p("Quando esta política mudar, a data lá em cima muda junto."),
  ],
};
