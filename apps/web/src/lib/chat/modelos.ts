import type { Aresta, ChatFlow, ChatNode } from "./tipos";

/**
 * Roteiros-modelo: de onde um chat novo começa ("Começar por um modelo", no painel).
 *
 * Todo modelo publica como está: passa em `pendenciasDoRoteiro` sem pendência nenhuma
 * (`modelos.test.ts`). Por isso nenhum `fim` de modelo traz botão de saída (`exit`): o
 * endereço seria vazio. A loja acrescenta o botão no editor.
 *
 * Quem cria um chat a partir daqui COPIA o roteiro (o JSON vai para o banco): estes
 * objetos são compartilhados e não podem ser alterados.
 */

export type ChaveDoModelo = "pre-atendimento-atacado" | "simples" | "em-branco";

export type ModeloDeRoteiro = {
  chave: ChaveDoModelo;
  nome: string;
  descricao: string;
  /** O que o modelo faz, em linhas curtas, para o cartão da lista de modelos. */
  passos: string[];
  roteiro: ChatFlow;
};

const liga = (from: string, out: string, to: string): Aresta => ({ from, out, to });
/** Todas as opções listadas levam ao mesmo nó. */
const seguem = (from: string, opcoes: string[], to: string): Aresta[] => opcoes.map((o) => liga(from, o, to));

/** A segunda chave do lead, logo depois do WhatsApp. Dá para pular: quem não informa continua sendo lead. */
const PEDE_EMAIL = "E o seu e-mail? Ajuda a gente a achar o seu cadastro quando você fechar o pedido.";

const PASSOU =
  "Pronto, {nome}! Você está no perfil que a vendedora atende. Vou abrir o WhatsApp dela com o seu resumo já escrito: lá é só tocar em enviar.";

/**
 * Pré-atendimento de atacado: cinco perguntas antes da vendedora. Três respostas param a
 * conversa (família, verba abaixo do mínimo, só pesquisando) ANTES do campo do WhatsApp.
 * Quem passa dá o WhatsApp e, logo depois, o e-mail, num campo que dá para pular.
 * Quem passa é quente quando pede essa semana e tem verba (a partir de R$ 1.000) ou loja
 * física; nos outros casos, morna.
 */
const ATACADO_NOS: ChatNode[] = [
  { id: "oi", type: "mensagem", text: "Oi! Que bom que você veio." },
  {
    id: "nome",
    type: "campo",
    field: "nome",
    text: "Antes de te passar pra vendedora, vou te fazer umas perguntas rapidinhas. Como posso te chamar?",
    label: "Nome",
  },
  {
    id: "uso",
    type: "pergunta",
    text: "Você compra pra quê?",
    label: "Pra quê",
    options: [
      { id: "casa", text: "Revender em casa ou de porta em porta" },
      { id: "loja", text: "Tenho loja física" },
      { id: "internet", text: "Vendo pela internet" },
      { id: "comecar", text: "Quero começar a revender" },
      { id: "familia", text: "É pra minha família" },
    ],
  },
  {
    id: "idade",
    type: "pergunta",
    text: "Que idade sai mais aí?",
    label: "Idade que mais sai",
    options: [
      { id: "bebe", text: "Bebê, até 2 anos" },
      { id: "de1a8", text: "1 a 8 anos" },
      { id: "de10a16", text: "10 a 16 anos" },
      { id: "tudo", text: "De tudo um pouco" },
    ],
  },
  {
    id: "verba",
    type: "pergunta",
    text: "Quanto você separou pro primeiro pedido?",
    label: "Primeiro pedido",
    options: [
      { id: "ate500", text: "Menos de R$ 500" },
      { id: "de500", text: "De R$ 500 a R$ 1.000" },
      { id: "de1000", text: "De R$ 1.000 a R$ 2.000" },
      { id: "mais2000", text: "Mais de R$ 2.000" },
    ],
  },
  {
    id: "decide",
    type: "pergunta",
    text: "Quem decide essa compra?",
    label: "Quem decide",
    options: [
      { id: "eu", text: "Eu mesma" },
      { id: "junto", text: "Eu e mais alguém" },
      { id: "outra", text: "Tô vendo pra outra pessoa" },
    ],
  },
  {
    id: "quando",
    type: "pergunta",
    text: "Quando você quer fazer o pedido?",
    label: "Quando",
    options: [
      { id: "semana", text: "Essa semana" },
      { id: "mes", text: "Ainda este mês" },
      { id: "pesquisa", text: "Só tô pesquisando" },
    ],
  },
  {
    id: "zap",
    type: "campo",
    field: "whatsapp",
    text: "Agora me passa o seu WhatsApp com DDD, que a vendedora te chama por lá.",
    label: "WhatsApp",
  },
  { id: "email", type: "campo", field: "email", text: PEDE_EMAIL, label: "E-mail", opcional: true },
  {
    id: "regra",
    type: "se",
    when: {
      all: [
        { any: [{ node: "quando", in: ["semana"] }] },
        {
          any: [
            { node: "verba", in: ["de1000", "mais2000"] },
            { node: "uso", in: ["loja"] },
          ],
        },
      ],
    },
  },
  { id: "fim_quente", type: "fim", result: "qualificado", name: "Lead quente", text: PASSOU, tag: "quente", code: "AT-Q" },
  { id: "fim_morna", type: "fim", result: "qualificado", name: "Lead morno", text: PASSOU, tag: "morna", code: "AT-M" },
  {
    id: "fim_familia",
    type: "fim",
    result: "desqualificado",
    name: "Só pra família",
    text: "Por aqui o atendimento é só pra quem compra pra revender. Valeu por passar aqui!",
  },
  {
    id: "fim_verba",
    type: "fim",
    result: "desqualificado",
    name: "Verba abaixo do mínimo",
    text: "O atendimento com a vendedora é pra pedidos acima do mínimo. Quando for fazer um pedido maior, é só voltar aqui.",
  },
  {
    id: "fim_pesquisa",
    type: "fim",
    result: "desqualificado",
    name: "Só pesquisando",
    text: "Tranquilo, sem pressa. Quando decidir fazer o pedido, é só voltar aqui.",
  },
];

const ATACADO_ARESTAS: Aresta[] = [
  liga("oi", "next", "nome"),
  liga("nome", "next", "uso"),
  ...seguem("uso", ["casa", "loja", "internet", "comecar"], "idade"),
  liga("uso", "familia", "fim_familia"),
  ...seguem("idade", ["bebe", "de1a8", "de10a16", "tudo"], "verba"),
  liga("verba", "ate500", "fim_verba"),
  ...seguem("verba", ["de500", "de1000", "mais2000"], "decide"),
  ...seguem("decide", ["eu", "junto", "outra"], "quando"),
  ...seguem("quando", ["semana", "mes"], "zap"),
  liga("quando", "pesquisa", "fim_pesquisa"),
  liga("zap", "next", "email"),
  liga("email", "next", "regra"),
  liga("regra", "sim", "fim_quente"),
  liga("regra", "nao", "fim_morna"),
];

export const MODELOS: readonly ModeloDeRoteiro[] = [
  {
    chave: "pre-atendimento-atacado",
    nome: "Pré-atendimento atacado",
    descricao: "Cinco perguntas antes da vendedora. Só quem revende e tem verba chega nela.",
    passos: [
      "Pede o nome",
      "Pra quê compra · quem compra pra família para aqui",
      "Idade que mais sai",
      "Verba do primeiro pedido · abaixo do mínimo para aqui",
      "Quem decide",
      "Quando quer pedir · só pesquisando para aqui",
      "Pede o WhatsApp e o e-mail · o e-mail dá para pular",
      "Abre a conversa com a vendedora",
    ],
    roteiro: { v: 1, start: "oi", nodes: ATACADO_NOS, edges: ATACADO_ARESTAS },
  },
  {
    chave: "simples",
    nome: "Simples: nome e WhatsApp",
    descricao: "Sem perguntas. Todo mundo que deixa o número é lead qualificado. Bom para começar a medir os anúncios hoje.",
    passos: ["Pede o nome", "Pede o WhatsApp e o e-mail · o e-mail dá para pular", "Abre o WhatsApp da loja ou o grupo"],
    roteiro: {
      v: 1,
      start: "oi",
      nodes: [
        { id: "oi", type: "mensagem", text: "Oi! Que bom que você veio." },
        { id: "nome", type: "campo", field: "nome", text: "Como posso te chamar?", label: "Nome" },
        { id: "zap", type: "campo", field: "whatsapp", text: "Me passa o seu WhatsApp com DDD?", label: "WhatsApp" },
        { id: "email", type: "campo", field: "email", text: PEDE_EMAIL, label: "E-mail", opcional: true },
        { id: "fim_contato", type: "fim", result: "qualificado", name: "Deixou o contato", text: "Pronto, {nome}! Já anotei o seu contato." },
      ],
      edges: [liga("oi", "next", "nome"), liga("nome", "next", "zap"), liga("zap", "next", "email"), liga("email", "next", "fim_contato")],
    },
  },
  {
    chave: "em-branco",
    nome: "Em branco",
    descricao: "Monte do zero: mensagens, perguntas com opções e campos, com quantos finais você quiser.",
    passos: ["Mensagens, perguntas com opções e campos", "Quantos finais você quiser", "Cada final é qualificado ou desqualificado"],
    roteiro: {
      v: 1,
      start: "oi",
      nodes: [
        { id: "oi", type: "mensagem", text: "Oi! Que bom que você veio." },
        { id: "zap", type: "campo", field: "whatsapp", text: "Me passa o seu WhatsApp com DDD?", label: "WhatsApp" },
        { id: "fim_contato", type: "fim", result: "qualificado", name: "Deixou o contato", text: "Pronto! Já anotei o seu contato." },
      ],
      edges: [liga("oi", "next", "zap"), liga("zap", "next", "fim_contato")],
    },
  },
];
