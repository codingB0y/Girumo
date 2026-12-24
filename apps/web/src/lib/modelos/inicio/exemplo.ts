import { EXEMPLO_DA_GAVETA } from "../loja/gaveta";
import type { Conteudo } from "../tipos";

/** Texto de partida, neutro: a loja troca pelo dela. `{loja}` vira o nome; `{menor}` e afins saem da tabela de preço. */
export const EXEMPLO: Conteudo = {
  avisos: [{ texto: "Pedidos pelo site ou por mensagem" }, { texto: "Coleções novas com frequência" }, { texto: "Equipe disponível para ajudar" }],

  menu: [
    { texto: "Produtos", destino: "produtos" },
    { texto: "Endereço", destino: "loja" },
    { texto: "Dúvidas", destino: "duvidas" },
  ],
  botao_topo: "Conversar",
  botao_menu: "Conversar pelo WhatsApp",
  mensagem_geral: "Olá! Estou no site e quero tirar uma dúvida.",

  foto_capa: { exemplo: "capa.svg", alt: "Uma peça de roupa em destaque" },
  selo: "Nossa loja",
  titulo: "Escolha com calma,",
  titulo_destaque: "receba do seu jeito.",
  texto: "Conheça os produtos da {loja}, veja os preços e fale com a gente quando quiser.",
  botao: "Ver os produtos",
  botao2: "Falar pelo WhatsApp",
  fatos: [
    { rotulo: "Atendimento", valor: "Direto com a loja" },
    { rotulo: "Pagamento", valor: "Pelo site" },
  ],
  nota_preco: "Menor valor por unidade: {menor}, em {menor_nome}.",

  categorias_olho: "Para explorar",
  categorias_titulo: "Encontre o que procura.",
  categorias_texto: "Cada grupo leva à página com os produtos dele.",
  item_um: "produto",
  item_muitos: "produtos",

  vendidos_titulo: "Seleção da casa",
  vendidos_produtos: [],
  botao_comprar: "Comprar",
  botao_zap: "Pedir pelo WhatsApp",
  mensagem_compra: "Olá! Quero o {produto} (código {codigo}).",
  esgotado: "Acabou",
  unidade: "cada unidade",
  total_rotulo: "Pacote completo",
  extras: [],
  ver_todos: "Conhecer o catálogo inteiro",

  videos_olho: "Ao vivo na tela",
  videos_titulo: "Os produtos em movimento.",
  videos_texto: "Aperte o botão para assistir.",
  video_dica: "Toque para assistir",
  videos: [],

  prova_olho: "Depois da entrega",
  prova_titulo: "Palavras de quem já recebeu.",
  prova_texto: "Publique aqui apenas mensagens autorizadas por quem escreveu.",
  mensagens: [],

  confere_olho: "Pagamento seguro",
  confere_titulo: "Confira quem vai receber.",
  confere_texto: "Antes de concluir, veja se o nome exibido pelo banco é este.",
  recibo_titulo: "Dados da empresa",
  rotulo_recebedor: "Quem recebe",
  rotulo_cnpj: "CNPJ",
  rotulo_endereco: "Local",
  rotulo_instagram: "Rede social",

  atende_titulo: "Precisa de ajuda para escolher?",
  atende_texto: "Conte o que procura e uma pessoa da equipe responde.",
  botao_atende: "Chamar a loja",
  mensagem: "Olá! Quero ajuda para escolher.",
  selos: [],

  onde_olho: "Visite",
  onde_titulo: "Passe para conhecer.",
  onde_texto: "O endereço abaixo abre direto no aplicativo de mapas.",
  onde_video_titulo: "O caminho até a loja",
  onde_video_dica: "Toque para assistir",
  mapa_foto: { exemplo: "mapa.svg", alt: "Desenho de um marcador de mapa" },
  mapa_botao: "Ver a rota",
  rotulo_onde_endereco: "Endereço",
  onde_itens: [],
  instagram_rotulo: "Rede social",
  instagram_texto: "Acompanhe as novidades.",
  botao_onde: "Perguntar o horário",

  perguntas_olho: "Antes de comprar",
  perguntas_titulo: "Respostas para começar.",
  perguntas: [
    { pergunta: "Como faço um pedido?", resposta: "Escolha o produto e toque no botão. Se preferir, escreva para a equipe." },
    { pergunta: "Como recebo?", resposta: "A equipe combina a entrega ou a retirada com você." },
    { pergunta: "Posso tirar dúvidas antes?", resposta: "Claro. Os botões de conversa desta página levam até a loja." },
  ],

  blog_olho: "Leituras",
  blog_titulo: "Para ler com tempo.",
  blog_texto: "Textos publicados pela própria loja.",
  blog_ler: "Abrir o texto",
  blog_todos: "Ir para o blog",

  fecho_selo: "Vamos conversar",
  fecho_titulo: "Ainda pensando? A gente ajuda.",
  fecho_texto: "Mande a sua pergunta e receba a resposta de quem cuida da loja.",
  fecho_botao: "Escrever para a loja",
  fecho_botao2: "Ver os produtos",
  fecho_links: [],
  fecho_fotos: [{ foto: { exemplo: "fachada.svg", alt: "A entrada de uma loja" } }, { foto: { exemplo: "foto.svg", alt: "Uma peça dobrada" } }],

  rodape_blog: "Blog",

  barra_texto: "Atendimento direto",
  barra_botao: "Conversar",

  ...EXEMPLO_DA_GAVETA,
};
