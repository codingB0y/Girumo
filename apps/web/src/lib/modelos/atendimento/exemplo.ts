/** O texto e as fotos com que a página nasce. Nada de loja nenhuma: nome vem de `{loja}`, o resto a loja troca. */
import type { Conteudo } from "../tipos";

const peca = (nome: string, etiqueta: string, resumo: string) => ({
  foto: { exemplo: "peca.svg", alt: `Peças do ${nome}` }, etiqueta, nome, resumo,
});

export const EXEMPLO: Conteudo = {
  foto_capa: { exemplo: "capa.svg", alt: "Loja com as peças nas araras" },
  placa: "Loja física",
  titulo: "Moda no atacado,",
  titulo_destaque: "direto de quem distribui",
  lead: "Kit pronto pra revender. Temos loja física e, na primeira compra, mostramos a loja por vídeo antes do pagamento.",
  botao: "Receber os valores no WhatsApp",
  leva: "Poucas perguntas, leva um minuto",
  botao_video: "Ver a loja por dentro",
  fatos: [
    { texto: "Loja física, pode visitar" },
    { texto: "Envio pro Brasil inteiro" },
    { texto: "Nota fiscal nos pedidos" },
    { texto: "Pagamento no nome da loja" },
  ],
  kits_titulo: "Os kits",
  kits_texto: "Cada kit vem sortido, de modelo e tamanho. Toque no kit pra pedir o valor no WhatsApp.",
  botao_produto: "Pedir o valor",
  faixas: [
    {
      nome: "Pra começar",
      resumo: "Para quem quer girar o estoque rápido.",
      itens: [peca("Kit Começo", "50 peças", "1 a 10 anos"), peca("Kit Menina", "30 peças", "2 a 10 anos"), peca("Kit Menino", "30 peças", "2 a 10 anos")],
    },
    {
      nome: "Pra completar",
      resumo: "Para quem procura uma peça específica.",
      itens: [peca("Kit Juvenil", "30 peças", "10 a 16 anos"), peca("Kit Calça", "24 peças", "4 a 10 anos")],
    },
    {
      nome: "Kits especiais",
      resumo: "Para quem tem cliente que pede pelo nome.",
      itens: [peca("Kit Bebê", "30 peças", "P, M e G")],
    },
  ],
  como_titulo: "Como funciona",
  passos: [
    { titulo: "Responda as perguntas", texto: "No atendimento desta página." },
    { titulo: "Fale no WhatsApp", texto: "O resumo já vai escrito: é só enviar." },
    { titulo: "Conheça a loja", texto: "Na primeira compra, mostramos a loja por vídeo." },
    { titulo: "Pague e receba", texto: "Combinamos o pagamento e o envio." },
  ],
  como_botao: "Responder as perguntas",
  videos_titulo: "Antes de comprar, conheça a loja",
  videos_texto: "Vídeos gravados na loja. Toque pra assistir com som.",
  videos: [
    { video: "", capa: { exemplo: "video.svg", alt: "" }, titulo: "A loja por dentro", texto: "Os kits e como enviamos.", duracao: "0:45" },
    { video: "", capa: { exemplo: "video.svg", alt: "" }, titulo: "O caminho do seu pedido", texto: "Da separação ao transporte.", duracao: "0:50" },
    { video: "", capa: { exemplo: "video.svg", alt: "" }, titulo: "A chegada", texto: "O pedido sendo aberto.", duracao: "0:30" },
  ],
  prova_titulo: "Quem compra conta",
  prova_texto: "Mensagens de clientes, do jeito que chegaram.",
  mensagens: [
    { foto: { exemplo: "print.svg", alt: "Mensagem de cliente no WhatsApp" }, nome: "Cliente" },
    { foto: { exemplo: "print.svg", alt: "Mensagem de cliente no WhatsApp" }, nome: "Cliente" },
  ],
  envios_titulo: "Pedidos saindo da loja",
  envios: [
    { foto: { exemplo: "pacote.svg", alt: "Pedido embalado" }, legenda: "Pronto pra envio" },
    { foto: { exemplo: "pacote.svg", alt: "Pedido embalado" }, legenda: "Pronto pra envio" },
  ],
  loja_foto: { exemplo: "loja.svg", alt: "Entrada da loja" },
  loja_titulo: "Venha conhecer a loja",
  loja_rua: "Rua da sua loja, número",
  loja_bairro: "Bairro, cidade (UF)",
  botao_mapa: "Abrir no mapa",
  garantias: [
    { titulo: "Chamada de vídeo", texto: "Na primeira compra, mostramos a loja por vídeo antes do pagamento." },
    { titulo: "Pagamento no nome da loja", texto: "Confira o nome antes de pagar." },
  ],
  perguntas_titulo: "Perguntas de quem compra",
  perguntas: [
    { pergunta: "Precisa ter CNPJ?", resposta: "Não. Vendemos para lojas e para quem revende de casa." },
    { pergunta: "Qual é o pedido mínimo?", resposta: "Um kit fechado." },
    { pergunta: "Vocês entregam em outras cidades?", resposta: "Sim, combinamos o envio no atendimento." },
    { pergunta: "Como é o pagamento?", resposta: "Combinamos no atendimento." },
  ],
  atende_titulo: "Receba os valores no WhatsApp",
  atende_texto: "Responda algumas perguntas e fale com a gente sobre o kit certo para a sua cliente.",
  selos: [{ texto: "Leva um minuto" }, { texto: "Seu número só vai pra loja" }],
  mensagem: "Oi! Vim pela página da {loja}.",
  mensagem_produto: "Quero saber do {produto}.",
  video_fim: "Gostou? A gente mostra os kits e os valores no WhatsApp.",
  barra_texto: "Atacado",
  barra_botao: "Receber os valores",
};
