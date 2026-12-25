/**
 * O que a loja nova recebe: texto escrito para o exemplo e nenhum produto. O produto de exemplo só aparece na prévia de
 * quem ainda não tem catálogo.
 */
import type { Conteudo, ProdutoNaPagina } from "../tipos";

const foto = (arquivo: string, alt: string) => ({ exemplo: arquivo, alt });

export const EXEMPLO: Conteudo = {
  avisos: [{ texto: "Entregamos para todo o país" }, { texto: "Atendimento pelo WhatsApp" }, { texto: "Novidades toda semana" }],
  menu: [
    { texto: "Ver o começo", destino: "topo" },
    { texto: "Onde estamos", destino: "loja" },
    { texto: "Dúvidas", destino: "duvidas" },
  ],
  botao_topo: "Conversar",
  botao_menu: "Tirar dúvida pelo WhatsApp",
  mensagem_geral: "Olá! Estou vendo {produto} no site e queria ajuda.",

  status: "Disponível para envio",
  status_agora: "{n} pessoas abriram este produto na última meia hora",
  status_hoje: "{n} pessoas viram este produto hoje",
  video_titulo: "Ver por dentro",
  video_nota: "com som",
  etiqueta_total: "Preço do pacote",
  botao_comprar: "Comprar por {preco}",
  botao_sacola: "Pôr na sacola",
  botao_zap: "Pedir pelo WhatsApp",
  mensagem_compra: "Olá! Quero o {produto} (código {codigo}).",
  esgotado: "Acabou",
  botao_esgotado: "Perguntar quando volta",
  botao_esgotado_curto: "Quando volta?",
  mensagem_esgotado: "Olá! Quando o {produto} (código {codigo}) volta?",
  status_esgotado: "Esgotado no momento",
  nota_esgotado: "Fale com a loja para saber da próxima reposição.",
  carimbo_um: "Última unidade",
  carimbo_ultimos: "Últimas {n}",
  carimbo_restam: "Restam {n}",
  carimbo_prontos: "{n} em estoque",
  nota_compra: "O pagamento abre numa página segura.",
  unidade: "cada peça",
  variacao_rotulo: "Escolha a opção",
  frete_pergunta: "Calcular o frete",
  fatos: [
    { icone: "loja", texto: "Loja com endereço físico" },
    { icone: "nota", texto: "Com documento fiscal" },
    { icone: "video", texto: "Mostramos por vídeo antes" },
  ],

  galeria_olho: "O que vem",
  galeria_titulo: "{kit}, {idades}.",
  galeria_nota: "Fotos de envios anteriores. O sortimento pode mudar.",
  tamanhos_sufixo: "variados",
  tabela_total: "Total",

  conta_olho: "Para quem revende",
  conta_titulo: "Vendendo a {revenda} {unidade}",
  conta_texto: "Valor sugerido pela loja. Quem decide o preço de venda é você.",
  conta_sobra: "Margem por {um}",
  conta_paga: "O investimento volta {no}",
  conta_peca: "peça",
  conta_lucro: "Margem bruta no pacote",
  conta_nota: "Depois {do} {ordinal}, {os_outros} {sobram} {varias} são margem. Frete e taxas não entram nesta conta.",

  loja_olho: "Visite",
  loja_titulo: "Venha conhecer a {loja}.",
  loja_texto: "Passe na loja e escolha com calma.",
  loja_capa: foto("fachada.svg", "A entrada da loja"),
  loja_video_titulo: "O caminho",
  endereco_titulo: "Nosso endereço",
  endereco: "Escreva aqui a rua, o número e o bairro.",
  mapa_texto: "Ver no mapa",
  loja_itens: [
    { icone: "video", texto: "Prefere olhar de longe? [Fale com a gente] e mostramos tudo por vídeo." },
    { icone: "entrega", texto: "Retirada na loja ou envio até o seu endereço." },
  ],

  prova_olho: "Envios recentes",
  prova_titulo: "Do balcão até a casa de quem pediu.",
  prova_texto: "Cada pacote sai com etiqueta e o nome do destinatário.",
  prova_fotos: [
    { foto: foto("envio.svg", "Pacote identificado"), legenda: "Identificado" },
    { foto: foto("envio.svg", "Pacote lacrado"), legenda: "Lacrado" },
    { foto: foto("envio.svg", "Pacote com documento"), legenda: "Com documento" },
  ],
  prova_nota: "Publicado com a autorização de quem aparece.",

  duvidas_olho: "Ficou em dúvida?",
  duvidas_titulo: "Respostas rápidas.",
  perguntas: [
    { pergunta: "Posso escolher as peças?", resposta: "As peças vão variadas, conforme o que há na loja no dia da separação." },
    { pergunta: "De que jeito recebo?", resposta: "Você retira na loja ou recebe no endereço que informar." },
    { pergunta: "Onde vocês ficam?", resposta: "O endereço está logo acima, com o caminho no mapa." },
  ],
  duvidas_zap: "Ainda com dúvida? Escreva para a loja",

  parecidos_titulo: "Veja também",
  fim_linha: "{kit} · {idades} · {preco_peca} {cada}",
  ver_todos_texto: "Ver o restante da loja",
  barra_titulo: "{total} o pacote",
  barra_texto: "{preco_peca} {cada} · {kit}",
  barra_botao: "Comprar",
  video_legenda: "{total} o pacote · {preco_peca} {unidade}",

  sacola_titulo: "Sua sacola",
  sacola_nota: "Você paga em uma página segura.",
  sacola_continuar: "Voltar à página",
};

const PECAS = [1, 2, 3, 4, 5, 6];

/** O produto que a prévia mostra enquanto a loja não tem nenhum. */
export const PRODUTO_DE_EXEMPLO: ProdutoNaPagina = {
  sku: "exemplo", produto: "exemplo", nome: "Pacote de exemplo", slug: "exemplo", preco: 360, precoPromocional: null, temEstoque: true, estoque: 12,
  fotos: PECAS.map((n) => ({ url: `/modelos/produto/peca-${n}.svg`, alt: `Peça de exemplo ${n}` })),
  categoria: "Exemplo",
  vitrine: {
    resumo: "Peças variadas em cores e estampas, separadas no dia do pedido.", selo: "Primeiro pedido", ordem: null, visivel: true,
    noKit: ["20 peças"], idades: "2 a 8 anos", video: null, nome: null, fotos: [],
  },
};

/** Os "outros produtos" da prévia sem catálogo, para a parte aparecer enquanto a loja a escreve. */
export const PARECIDOS_DE_EXEMPLO: readonly ProdutoNaPagina[] = [4, 5].map((n) => ({
  ...PRODUTO_DE_EXEMPLO, sku: `exemplo-${n}`, produto: `exemplo-${n}`, nome: `Outro pacote de exemplo ${n - 3}`, slug: `exemplo-${n}`,
  preco: 60 * n, fotos: [{ url: `/modelos/produto/peca-${n}.svg`, alt: "" }],
}));

/** O que a loja teria digitado sobre ele. */
export const DETALHE_DE_EXEMPLO = {
  pecas: "20", unidade: "cada peça", unidade_curta: "cada", chamada: "Para começar a vender com pouco.", revenda: "R$ 35,00",
};
