import type { Conteudo } from "../tipos";
import { EXEMPLO_DA_GAVETA } from "./gaveta";

export const EXEMPLO: Conteudo = {
  avisos: [{ texto: "Entregamos para todo o país" }, { texto: "Atendimento pelo WhatsApp" }, { texto: "Novidades toda semana" }],
  menu: [
    { texto: "Ver tudo", destino: "topo" },
    { texto: "Onde estamos", destino: "loja" },
    { texto: "Dúvidas", destino: "duvidas" },
  ],
  botao_topo: "Conversar",
  botao_menu: "Tirar dúvida pelo WhatsApp",
  mensagem_geral: "Olá! Estou no site e preciso de ajuda.",

  titulo: "Sua próxima coleção começa aqui.",
  oferta_foto: { exemplo: "oferta.svg", alt: "Peças dobradas sobre uma mesa" },
  oferta_rotulo: "Preço desde",
  oferta_valor: "{menor}*",
  oferta_botao: "Escolher agora",
  loja_banner_foto: { exemplo: "fachada.svg", alt: "A fachada da loja" },
  loja_banner_selo: "Loja com porta aberta",
  loja_banner_titulo: "Quer ver antes de fechar?",
  loja_banner_texto: "A equipe mostra os produtos pelo celular, sem compromisso.",
  loja_banner_botao: "Agendar uma conversa",
  loja_banner_mensagem: "Olá! Gostaria de ver a loja antes de comprar.",
  envio_foto: { exemplo: "envio.svg", alt: "Uma caixa pronta para envio" },
  envio_selo: "Entrega em todo o país",
  envio_titulo: "Seu pedido chega com cuidado.",
  envio_texto: "Retirada na loja ou envio até o seu endereço.",
  envio_botao: "Ver como funciona",
  envio_pergunta: "2",

  visto_olho: "Você estava vendo",
  visto_botao: "Continuar",
  destaque_olho: "Escolhidos da casa",
  destaque_titulo: "Os queridinhos",
  destaque_menu: "Os queridinhos",
  texto: "Uma seleção do que mais combina com quem está começando.",
  destaque_produtos: [],
  bolhas_titulo: "Mais para explorar",
  item_um: "produto",
  item_muitos: "produtos",

  botao_comprar: "Comprar",
  botao_ver: "Conhecer o produto",
  botao_zap: "Pedir pelo WhatsApp",
  mensagem_compra: "Olá! Quero o {produto} (código {codigo}).",
  esgotado: "Acabou",
  unidade: "cada peça",
  total_rotulo: "No pacote",
  extras: [],

  prova_olho: "Recados",
  prova_titulo: "O que dizem depois que a caixa chega.",
  prova_prints: [
    { foto: { exemplo: "recado.svg", alt: "Recado de uma cliente" }, nome: "Cliente" },
    { foto: { exemplo: "recado.svg", alt: "Outro recado de cliente" }, nome: "Cliente" },
  ],

  loja_olho: "Visite",
  loja_titulo: "Venha conhecer a {loja}.",
  loja_texto: "Passe na loja e escolha com calma.",
  loja_capa: { exemplo: "fachada.svg", alt: "A entrada da loja" },
  loja_video_titulo: "O caminho",
  endereco_titulo: "Nosso endereço",
  endereco: "Escreva aqui a rua, o número e o bairro.",
  mapa_texto: "Ver no mapa",
  loja_itens: [
    { icone: "video", texto: "Prefere olhar de longe? [Fale com a gente] e mostramos tudo por vídeo." },
    { icone: "entrega", texto: "Retirada na loja ou envio até o seu endereço." },
  ],

  duvidas_olho: "Ficou em dúvida?",
  duvidas_titulo: "Respostas rápidas.",
  perguntas: [
    { pergunta: "Como faço o pedido?", resposta: "Escolha o produto e toque no botão dele. Se preferir, [mande uma mensagem]." },
    { pergunta: "De que jeito recebo?", resposta: "Você retira na loja ou recebe no endereço que informar." },
    { pergunta: "Onde vocês ficam?", resposta: "O endereço está logo acima, com o caminho no mapa." },
  ],
  duvidas_zap: "Ainda com dúvida? Escreva para a loja",

  nota_preco: "*Menor valor por peça: {menor}, em {menor_nome}. Os preços podem mudar.",

  sacola_titulo: "Sua sacola",
  sacola_nota: "Você paga em uma página segura.",
  sacola_continuar: "Voltar aos produtos",
  ...EXEMPLO_DA_GAVETA,
};
