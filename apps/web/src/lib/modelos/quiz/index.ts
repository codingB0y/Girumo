/**
 * Quiz: perguntas de um toque, telas do meio com a fala de um cliente, o WhatsApp antes do resultado e o produto
 * indicado pela tabela de pontos. Todas as telas saem no HTML, uma seção por tela; o script mostra uma por vez.
 * Na prévia do editor saem todas abertas. Preço, foto e nome do produto vêm sempre de `c.produtos`.
 */
import { urlDaImagem } from "@/lib/bio/render/partes";
import { lerVideo } from "@/lib/bio/video";
import { escapeHtml } from "@/lib/campaigns/entry-page";

import { trocarLojaEMes } from "../contexto";
import { enderecoDaFoto, nomeDoSku } from "../catalogo/produtos";
import { dddDaLoja, enderecoEmUmaLinha, logoSobre } from "../marca";
import { destinoDoLink, imagemDaFoto, imagemDoProduto, itens, parte, texto, textoCru, videoDoCampo } from "../partes";
import { precoDeVenda, type SacolaConferida } from "../sacola/conferir";
import { QUANTIDADE_MAX, type ItemGuardado } from "../sacola/guardada";
import { comprar } from "../sacola/marcacao";
import type { Campo, Conteudo, ContextoDaPagina, ItemDeLista, Marca, Modelo, ProdutoNaPagina } from "../tipos";
import { CSS } from "./css";
import { EXEMPLO } from "./exemplo";
import { SCRIPT } from "./script";

export const MAX_PRODUTOS = 6;
const ROTULO_MAX = 40;
const ETIQUETAS_MAX = 12;

const t = (id: string, nome: string, max: number, o: { linhas?: number; promessa?: true; opcional?: true; ajuda?: string } = {}): Campo =>
  ({ id, nome, tipo: "texto", max, ...o });
const foto = (id: string, nome: string, proporcao: readonly [number, number], minimo: readonly [number, number], opcional?: true, ajuda?: string): Campo =>
  ({ id, nome, tipo: "foto", proporcao, minimo, ...(opcional ? { opcional } : {}), ...(ajuda ? { ajuda } : {}) });
/** Print de conversa: a altura é livre, então não se corta (só a largura tem mínimo). */
const print = (id: string, nome: string, opcional?: true): Campo => ({ ...foto(id, nome, [3, 1], [480, 160], opcional), semCorte: true }) as Campo;
const escolha = (id: string, nome: string, opcoes: readonly (readonly [string, string])[], ajuda?: string): Campo =>
  ({ id, nome, tipo: "escolha", opcional: true, opcoes: opcoes.map(([valor, n]) => ({ valor, nome: n })), ...(ajuda ? { ajuda } : {}) });

const NUMERAIS = Array.from({ length: 12 }, (_, i) => [String(i + 1), `Pergunta ${i + 1}`] as const);
const RESPOSTAS = Array.from({ length: 8 }, (_, i) => [String(i + 1), `A ${i + 1}ª resposta`] as const);
const PONTOS = [["0", "Nenhum"], ["1", "1 ponto"], ["2", "2 pontos"], ["3", "3 pontos"]] as const;

const POSICOES = Array.from({ length: MAX_PRODUTOS }, (_, i) => [String(i + 1), `${i + 1}º produto`] as const);

const OPCAO: Campo[] = [
  t("rotulo", "Resposta", ROTULO_MAX),
  // O nome estável da resposta: é por ele que outra pergunta aponta para ela. O editor cria quando precisa.
  { id: "chave", nome: "Identificador", tipo: "texto", max: 16, opcional: true, oculto: true },
  { id: "so_para", nome: "Só aparece para quem respondeu", tipo: "texto", max: 16, opcional: true, resposta: true, ajuda: "Vazio: aparece para todos." },
  t("descricao", "Explicação embaixo", 80, { opcional: true }),
  t("minimo", "O produto dá conta a partir de quantas peças", 6, { opcional: true, ajuda: "Só o número. Serve para os motivos “dá conta” e “não dá conta” do resultado. Vazio: não conta." }),
  t("eco", "Como aparece num resumo", 60, { opcional: true, ajuda: "Entra onde o texto tiver {r1}, {r2}… (o número é o da pergunta)." }),
  t("frase", "Como aparece numa frase", 140, { opcional: true, ajuda: "Entra onde o texto tiver {f1}, {f2}…" }),
  t("outra", "Como aparece noutra frase", 140, { opcional: true, ajuda: "Entra onde o texto tiver {o1}, {o2}… Vazio: a de cima." }),
  t("meio_titulo", "Tela do meio: título só desta resposta", 90, { opcional: true }),
  t("meio_texto", "Tela do meio: texto", 320, { linhas: 4, opcional: true, promessa: true }),
  t("meio_pulo", "Tela do meio: texto se a próxima pergunta for pulada", 320, {
    linhas: 4, opcional: true, promessa: true,
    ajuda: "Entra no lugar do texto de cima e dos produtos em escada. {produto}, {pecas}, {unidade} e {total} são do produto que as respostas indicam.",
  }),
  print("meio_foto", "Tela do meio: print ou foto", true),
  t("meio_legenda", "Tela do meio: legenda", 80, { opcional: true }),
  {
    id: "meio_escada", nome: "Tela do meio: mostrar os produtos em escada", tipo: "liga", opcional: true,
    ajuda: "Os três primeiros. Não aparece para quem tem um produto entrando no lugar de um deles.",
  },
  t("res_titulo", "Título do resultado para esta resposta", 80, { opcional: true, ajuda: "Só vale nas respostas da 1ª pergunta. Vazio: o título do resultado." }),
  t("res_resumo", "Resumo do resultado para esta resposta", 300, { linhas: 3, opcional: true, ajuda: "Só vale nas respostas da 1ª pergunta. Vazio: o resumo do resultado." }),
  ...Array.from({ length: MAX_PRODUTOS }, (_, i) => escolha(`pontos_${i + 1}`, `Pontos no ${i + 1}º produto`, PONTOS)),
  escolha("teto", "Orçamento: com esta resposta, indicar no máximo o", POSICOES, "Na ordem dos produtos indicados. Vazio: o mesmo do “até”, ou sem limite."),
  escolha("ate", "Orçamento: sugerir “se der pra chegar” até o preço do", POSICOES, "O preço vem da tabela, arredondado para a centena acima; sozinho, também limita a indicação. Vazio: sem limite."),
];

/** A resposta que liga um texto ou um produto a quem a deu. */
const soPara = (nome: string, o: { opcional?: true; ajuda?: string; vazio?: string; perdida: string; junto?: string; semPar?: string }): Campo =>
  ({ id: "so_para", nome, tipo: "texto", max: 16, resposta: true, ...o });

const QUANDO = [
  ["da_conta", "O produto dá conta do ritmo marcado"],
  ["nao_da", "O produto não dá conta"],
  ["nao_da_teto", "O produto não dá conta, e o orçamento marcado não deixa subir"],
  ["economiza", "A peça sai mais barata que no 1º"],
  ["nao_economiza", "A peça não sai mais barata que no 1º"],
] as const;

const PERGUNTA: Campo[] = [
  t("pergunta", "Pergunta", 90),
  t("dica", "Dica embaixo da pergunta", 140, { opcional: true }),
  t("pergunta_outra", "A mesma pergunta, escrita para um perfil", 90, { opcional: true }),
  escolha("outra_para", "Usar esse texto para quem deu na 1ª pergunta", RESPOSTAS),
  escolha("pula_de", "Não mostrar esta pergunta se na", NUMERAIS, "Só vale pergunta que vem antes desta."),
  escolha("pula_r1", "a resposta foi", RESPOSTAS),
  escolha("pula_r2", "ou foi", RESPOSTAS),
  escolha("colunas", "Respostas em", [["1", "Uma coluna"], ["2", "Duas colunas, curtas"]]),
  { id: "opcoes", nome: "Respostas", tipo: "lista", min: 2, max: 8, item: OPCAO },
  { id: "meio", nome: "Mostrar uma tela do meio depois desta pergunta", tipo: "liga" },
  t("meio_titulo_comum", "Título da tela do meio", 90, { opcional: true }),
  escolha("meio_de", "O texto da tela do meio segue a resposta da", NUMERAIS, "Vazio: a desta pergunta."),
];

const partes: Modelo["partes"] = [
  {
    id: "abertura",
    nome: "Abertura",
    campos: [
      t("capa_titulo", "Título", 90),
      t("capa_texto", "Texto", 240, { linhas: 3, promessa: true }),
      foto("quem_foto", "Foto de quem atende", [1, 1], [320, 320], true),
      t("quem_nome", "Nome de quem atende", 60, { opcional: true }),
      t("quem_frase", "Frase de quem atende", 120, { opcional: true, promessa: true }),
      t("sob", "Texto embaixo da primeira pergunta", 90, { opcional: true }),
    ],
  },
  { id: "perguntas", nome: "Perguntas", campos: [{ id: "perguntas", nome: "Perguntas", tipo: "lista", min: 3, max: 12, item: PERGUNTA }] },
  {
    id: "produtos",
    nome: "Produtos indicados",
    campos: [
      {
        id: "indicados", nome: "Produtos indicados", tipo: "lista", min: 1, max: MAX_PRODUTOS,
        ajuda: "A ordem vale: é ela que os pontos das respostas usam, e é o desempate.",
        item: [
          { id: "produto", nome: "Produto", tipo: "produtos", min: 1, max: 1, papel: "indica" },
          t("quantidade", "Quantas unidades deste produto", 2, { opcional: true, ajuda: "Vazio: uma." }),
          {
            id: "mais", nome: "Outros produtos no mesmo pedido", tipo: "lista", min: 0, max: 5, opcional: true,
            ajuda: "Para vender um conjunto num botão só. O preço é a soma da tabela.",
            item: [
              { id: "produto", nome: "Produto", tipo: "produtos", min: 1, max: 1, papel: "indica" },
              t("quantidade", "Quantidade", 2, { opcional: true, ajuda: "Vazio: uma." }),
            ],
          },
          t("pecas", "Quantas peças vêm", 6, { opcional: true, ajuda: "Só o número. Com ele aparece o preço por peça." }),
          t("unidade", "Nome das peças", 30, { opcional: true }),
          foto("foto", "Foto do cartão nesta página", [9, 16], [480, 853], true, "Vazio: a primeira foto do produto."),
          {
            ...escolha("no_lugar", "Entra no lugar do", POSICOES, "Só para quem deu a resposta abaixo: ele passa a ser aquele produto, com os mesmos pontos e o mesmo orçamento."),
            junto: "so_para", semPar: "“Para quem respondeu”. Sem os dois, este produto não entra no lugar de outro.",
          },
          soPara("Para quem respondeu", {
            opcional: true, vazio: "Nenhuma resposta", perdida: "A resposta escolhida foi apagada. Por isso este produto não entra no lugar de outro.",
            junto: "no_lugar", semPar: "“Entra no lugar do”. Sem os dois, este produto não entra no lugar de outro.",
          }),
          t("grade_rotulo", "Quadro deste produto: rótulo", 30, { opcional: true, ajuda: "Vazio: o do resultado." }),
          t("grade_valor", "Quadro deste produto: texto", 80, { opcional: true, ajuda: "Vazio: o do resultado." }),
          t("porque", "Por que este produto: o motivo só dele", 200, { linhas: 2, opcional: true, promessa: true, ajuda: "Toma o lugar do primeiro motivo do resultado." }),
        ],
      },
    ],
  },
  {
    id: "captura",
    nome: "Pedido do WhatsApp",
    campos: [
      t("cap_titulo", "Título", 90),
      t("cap_texto", "Texto", 300, { linhas: 4, promessa: true }),
      t("cap_placeholder", "Texto dentro do campo", 40),
      t("cap_botao", "Texto do botão", 30),
      t("cap_fala", "Fala de um cliente", 120, { opcional: true, promessa: true }),
      t("cap_autor", "Quem falou", 60, { opcional: true }),
      t("cap_aviso", "Aviso sobre o número", 260, { linhas: 3 }),
      { id: "campanha", nome: "Campanha (para medir o anúncio)", tipo: "campanha", opcional: true },
    ],
  },
  {
    id: "escolhendo",
    nome: "Escolhendo",
    campos: [
      t("ana_titulo", "Título", 60),
      { id: "ana_itens", nome: "Itens marcados", tipo: "lista", min: 0, max: 4, opcional: true, item: [t("texto", "Item", 100)] },
    ],
  },
  {
    id: "resultado",
    nome: "Resultado",
    campos: [
      t("res_selo_rotulo", "Selo", 30, { opcional: true }),
      t("res_selo_valor", "Selo: destaque", 60, { opcional: true }),
      t("res_titulo", "Título", 80, { ajuda: "{produto} vira o nome do produto indicado." }),
      t("res_resumo", "Resumo das respostas", 300, { linhas: 3, opcional: true }),
      t("res_por_peca", "Legenda do preço por peça", 30, { opcional: true }),
      t("res_total_legenda", "Legenda do preço total", 30, { opcional: true }),
      t("res_grade_rotulo", "Quadro do produto: rótulo", 30, { opcional: true }),
      t("res_grade_valor", "Quadro do produto: texto", 80, { opcional: true }),
      t("res_economia", "Economia contra o primeiro produto", 100, { linhas: 2, opcional: true, ajuda: "{economia} vira o valor e {base_pecas}, as peças do primeiro produto à venda. Só aparece quando o preço por peça é menor." }),
      t("res_ver_kit", "Botão do vídeo do produto", 20, { opcional: true, ajuda: "Aparece na foto quando o produto tem vídeo. Vazio: “Ver em vídeo”." }),
      t("res_botao", "Botão do WhatsApp", 40),
      t("res_mensagem", "Mensagem pronta no WhatsApp", 200, { linhas: 3 }),
      t("res_botao_sob", "Texto embaixo do botão", 160, { linhas: 2, opcional: true, promessa: true }),
      t("res_botao_comprar", "Botão de comprar", 40, { opcional: true, ajuda: "Aparece quando o produto tem link de pagamento. {total} vira o preço. Vazio: “Comprar por {total}”." }),
      t("res_botao_sob_comprar", "Texto embaixo do botão de comprar", 160, { linhas: 2, opcional: true, promessa: true, ajuda: "{pagamento} vira o endereço do pagamento; **trecho** fica em negrito." }),
      t("barra_botao", "Botão da barra fixa do celular", 16),
      t("barra_comprar", "Botão de comprar da barra fixa", 16, { opcional: true, ajuda: "Vazio: “Comprar”." }),
      t("res_diag_titulo", "Quadro do que a pessoa marcou: título", 100, { opcional: true }),
      t("res_diag_texto", "Quadro do que a pessoa marcou: texto", 200, { linhas: 2, opcional: true, promessa: true }),
      {
        id: "res_porque", nome: "Por que este produto", tipo: "lista", min: 0, max: 16, opcional: true,
        item: [
          t("texto", "Motivo", 200, { linhas: 2, promessa: true, ajuda: "{base} é o nome do 1º produto e {base_diferenca}, quanto a peça sai mais barata que nele." }),
          soPara("Só para quem respondeu", { opcional: true, ajuda: "Vazio: para todos.", perdida: "A resposta escolhida foi apagada. Por isso este motivo não aparece." }),
          escolha("quando", "Só quando", QUANDO, "Vazio: sempre."),
          {
            id: "senao", nome: "Só se o motivo de cima não aparecer", tipo: "liga", opcional: true,
            ajuda: "Ligado em vários seguidos, aparece só o primeiro que valer.",
          },
        ],
      },
      t("res_outro_texto", "Sugestão de outro produto", 240, { linhas: 3, opcional: true, ajuda: "{outro}, {outro_pecas}, {outro_preco}, {outro_total}, {outro_diferenca}." }),
      t("res_outro_cabe", "Sugestão quando o maior cabe no orçamento", 240, { linhas: 3, opcional: true, ajuda: "Vale quando as respostas têm orçamento. {outro}, {outro_pecas}, {outro_preco}, {outro_diferenca}." }),
      t("res_outro_menor", "Sugestão de um pedido menor", 240, { linhas: 3, opcional: true, ajuda: "Vale quando as respostas têm orçamento. {outro}, {outro_pecas}, {outro_total}." }),
      t("res_outro_vendo", "Texto quando a pessoa está vendo outro produto", 200, { linhas: 2, opcional: true, ajuda: "Vale quando as respostas têm orçamento. {outro} é o indicado." }),
      t("res_outro_botao", "Sugestão: botão", 50, { opcional: true }),
      t("res_voltar", "Botão para voltar ao indicado", 50, { opcional: true }),
      t("res_entrega", "Entrega", 240, { linhas: 3, opcional: true, promessa: true }),
      t("sem_titulo", "Sem produto disponível: título", 80),
      t("sem_texto", "Sem produto disponível: texto", 200, { linhas: 3 }),
      t("sem_botao", "Sem produto disponível: botão", 40),
    ],
  },
  {
    id: "depoimentos",
    nome: "Falas de clientes",
    podeEsconder: true,
    campos: [
      {
        id: "depoimentos", nome: "Falas", tipo: "lista", min: 0, max: 12, opcional: true,
        item: [
          t("frase", "Fala", 240, { linhas: 3, promessa: true }),
          t("autor", "Quem falou", 60),
          print("print", "Print da mensagem", true),
          escolha("para", "Mostrar para quem respondeu na 1ª pergunta", RESPOSTAS, "Vazio: para todos."),
        ],
      },
    ],
  },
  {
    id: "prova",
    nome: "Prova",
    podeEsconder: true,
    campos: [
      t("prova_titulo", "Título", 90, { opcional: true, promessa: true }),
      t("prova_texto", "Texto", 240, { linhas: 3, opcional: true, promessa: true }),
      { id: "prova_fotos", nome: "Fotos", tipo: "lista", min: 0, max: 8, opcional: true, item: [foto("foto", "Foto", [4, 5], [640, 800]), t("legenda", "Legenda", 60, { opcional: true })] },
      { id: "prova_video", nome: "Vídeo de um cliente", tipo: "video", opcional: true },
      t("prova_video_botao", "Botão do vídeo", 50, { opcional: true }),
      t("prova_fala", "Fala embaixo do vídeo", 160, { opcional: true, promessa: true }),
      t("prova_autor", "Quem falou", 80, { opcional: true }),
      t("prova_mais", "Botão para ver mais mensagens", 50, { opcional: true }),
      { id: "prova_prints", nome: "Mensagens", tipo: "lista", min: 0, max: 12, opcional: true, item: [print("foto", "Print"), t("legenda", "Quem mandou", 60)] },
      t("prova_nota", "Nota sobre os prints", 160, { opcional: true, promessa: true }),
    ],
  },
  {
    id: "loja",
    nome: "A loja",
    podeEsconder: true,
    campos: [
      t("loja_titulo", "Título", 60, { opcional: true }),
      t("loja_endereco", "Endereço", 200, { linhas: 2, opcional: true, ajuda: "Vazio: o endereço dos dados da loja." }),
      t("loja_extra", "Texto a mais", 160, { opcional: true, promessa: true }),
      { id: "loja_video", nome: "Vídeo da loja", tipo: "video", opcional: true },
      t("loja_video_botao", "Botão do vídeo", 50, { opcional: true }),
      { ...soPara("Mostrar antes da prova para quem respondeu", {
        opcional: true, vazio: "Ninguém: fica depois da prova", perdida: "A resposta escolhida foi apagada. Por isso a loja fica depois da prova para todos.",
      }), id: "loja_antes" },
    ],
  },
  {
    id: "como-funciona",
    nome: "Como funciona",
    podeEsconder: true,
    campos: [
      t("como_titulo", "Título", 90, { opcional: true }),
      { id: "como_passos", nome: "Passos", tipo: "lista", min: 0, max: 5, opcional: true, item: [t("titulo", "Passo", 70), t("texto", "Explicação", 160, { promessa: true })] },
      {
        id: "como_passos_compra", nome: "Passos para quem pode comprar na página", tipo: "lista", min: 0, max: 5, opcional: true,
        ajuda: "Vazio: os passos de cima.", item: [t("titulo", "Passo", 70), t("texto", "Explicação", 160, { promessa: true })],
      },
    ],
  },
  {
    id: "fecho",
    nome: "Fecho",
    campos: [
      t("fecho_titulo", "Título", 80),
      t("fecho_resumo", "Resumo do produto", 80, { opcional: true }),
      t("fecho_sucesso", "Frase de fecho", 140, { opcional: true, promessa: true }),
      {
        id: "fecho_frases", nome: "Frase de fecho por resposta", tipo: "lista", min: 0, max: 8, opcional: true,
        ajuda: "Vale a primeira cuja resposta foi dada; nenhuma, a frase de cima.",
        item: [
          t("texto", "Frase", 140, { promessa: true }),
          soPara("Para quem respondeu", { vazio: "Escolha a resposta", perdida: "A resposta escolhida foi apagada. Por isso esta frase não aparece." }),
        ],
      },
      t("fecho_zap", "Segundo botão do WhatsApp", 40, { opcional: true }),
      t("fecho_zap_mensagem", "Segundo botão: mensagem pronta", 200, { opcional: true }),
      t("fecho_nota", "Texto embaixo dos botões", 120, { opcional: true, promessa: true }),
      t("indica_texto", "Convite para indicar", 120, { opcional: true }),
      t("indica_botao", "Botão de indicar", 40, { opcional: true }),
      t("indica_mensagem", "Mensagem de indicação", 200, { linhas: 3, opcional: true, ajuda: "O endereço do quiz entra no fim." }),
      t("refazer", "Botão de refazer", 30, { opcional: true }),
    ],
  },
  { id: "rodape", nome: "Rodapé", campos: [t("razao_social", "Razão social", 120, { opcional: true })] },
];

// --- leitura do conteúdo ---------------------------------------------------------------------------------------

const sub = (item: ItemDeLista, campo: string): ItemDeLista[] => (Array.isArray(item[campo]) ? (item[campo] as ItemDeLista[]) : []);
const curto = (o: ItemDeLista | undefined): string => (o ? textoCru(o, "eco") || textoCru(o, "rotulo").toLocaleLowerCase("pt-BR") : "");
const longo = (o: ItemDeLista | undefined): string => (o ? textoCru(o, "frase") || curto(o) : "");
const outroJeito = (o: ItemDeLista | undefined): string => (o ? textoCru(o, "outra") || longo(o) : "");

/**
 * De que resposta esta depende: a de `so_para`, procurada pelo nome estável nas perguntas antes da `q`. null = aparece
 * sempre, também quando a resposta apontada foi apagada ou está nesta pergunta ou depois dela.
 */
function condicao(perguntas: readonly ItemDeLista[], q: number, o: ItemDeLista): { q: number; j: number } | null {
  const chave = textoCru(o, "so_para");
  if (!chave) return null;
  for (let i = 0; i < q - 1; i++) {
    const j = sub(perguntas[i] ?? {}, "opcoes").slice(0, 8).findIndex((x) => textoCru(x, "chave") === chave);
    if (j >= 0) return { q: i + 1, j };
  }
  return null;
}

/** Só o rótulo de uma resposta da pergunta naquela posição, como está publicada. Uma linha por pergunta. */
export function etiquetas(conteudo: Conteudo, respostas: string, marca: Marca): string[] {
  const perguntas = Array.isArray(conteudo.perguntas) ? (conteudo.perguntas as ItemDeLista[]) : [];
  const linhas = respostas.split("\n");
  return linhas
    .slice(0, Math.min(perguntas.length, ETIQUETAS_MAX))
    .flatMap((linha, i) => {
      const existe = sub(perguntas[i], "opcoes").some((o) => {
        if (trocarLojaEMes(textoCru(o, "rotulo"), marca) !== linha) return false;
        // Resposta de um perfil só: sem a resposta de que ela depende, a pessoa nem a viu.
        const de = condicao(perguntas, i + 1, o);
        return !de || linhas[de.q - 1] === trocarLojaEMes(textoCru(sub(perguntas[de.q - 1], "opcoes")[de.j], "rotulo"), marca);
      });
      return existe && linha ? [Array.from(linha).slice(0, ROTULO_MAX).join("")] : [];
    });
}

// --- valores que mudam com as respostas e com o produto ---------------------------------------------------------

const NBSP = "\u00a0";
/** "R$ 24,50", "R$ 480": sem centavos quando o valor é redondo. */
export function reais(centavos: number): string {
  const inteiro = String(Math.floor(centavos / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const resto = centavos % 100;
  return `R$${NBSP}${inteiro}${resto ? `,${resto < 10 ? "0" : ""}${resto}` : ""}`;
}
const reaisCheios = (centavos: number) => (centavos % 100 ? reais(centavos) : `${reais(centavos)},00`);

export type Indicado = {
  /** A posição: é o que os pontos e o orçamento usam. */
  i: number;
  /** O item da lista: dá a foto, os textos e os botões. Só difere de `i` em quem entra no lugar de outro. */
  n: number;
  /** A resposta que o põe no lugar do produto da posição `i`; null = é o produto normal dela. */
  troca: { q: number; j: number } | null;
  /** O primeiro produto: dá a foto e o vídeo. */
  produto: ProdutoNaPagina;
  /** O nome oferecido: o do produto ou, num pedido com mais de uma unidade, tudo o que vai nele. */
  nome: string;
  /** O que entra no pagamento: o produto e os "outros" do item, cada um uma vez, com a quantidade somada. */
  itens: ItemGuardado[];
  unidade: string;
  pecas: number;
  /** Centavos por peça (ou do pedido, sem peças). */
  cada: number;
  total: number;
  /** A soma sem as promoções. */
  cheio: number;
};

/** Vazio é uma; o que não é um número de 1 a 99 é null: vender uma no lugar do que a loja quis dizer seria pior. */
const quantidade = (item: ItemDeLista): number | null => {
  const cru = textoCru(item, "quantidade").trim();
  if (!cru) return 1;
  return /^[1-9]\d?$/.test(cru) ? Number(cru) : null;
};

type Linha = { sku: string; n: number; produto: ProdutoNaPagina | undefined };

/** As linhas do pedido de um item, com o produto do catálogo. null = não há pedido (sem o primeiro, ou quantidade errada). */
function pedidoDe(c: ContextoDaPagina, item: ItemDeLista): Linha[] | null {
  const pedido = new Map<string, number>();
  for (const linha of [item, ...sub(item, "mais")]) {
    const [sku] = Array.isArray(linha.produto) ? (linha.produto as string[]) : [];
    // Linha a mais sem produto escolhido ainda não é nada; sem o primeiro, o item não existe.
    if (sku) {
      const n = quantidade(linha);
      if (n === null) return null;
      pedido.set(sku, Math.min((pedido.get(sku) ?? 0) + n, QUANTIDADE_MAX));
    } else if (linha === item) return null;
  }
  return [...pedido].map(([sku, n]) => ({ sku, n, produto: c.produtos.find((p) => p.sku === sku) }));
}

const somaDe = (linhas: readonly Linha[], preco: (p: ProdutoNaPagina) => number): number =>
  linhas.reduce((t, x) => t + Math.round(preco(x.produto!) * 100) * x.n, 0);

/** A posição (1 a 6) que o item toma de quem deu uma resposta; 0 = não toma (os dois campos vão juntos). */
function lugarDaTroca(item: ItemDeLista): number {
  const lugar = Number(textoCru(item, "no_lugar"));
  return textoCru(item, "so_para") && Number.isInteger(lugar) && lugar >= 1 && lugar <= MAX_PRODUTOS ? lugar : 0;
}

/**
 * O total de cada posição da lista, também o do pedido sem estoque ou escondido: o "até" do orçamento não muda porque um
 * produto acabou. "" quando o catálogo não tem o produto.
 */
function precosDasPosicoes(c: ContextoDaPagina): string {
  return itens(c, "indicados")
    .slice(0, MAX_PRODUTOS)
    .map((item) => {
      // Quem entra no lugar de outro não tem posição própria: o "até" lê o preço do produto normal.
      const linhas = lugarDaTroca(item) ? null : pedidoDe(c, item);
      return linhas && linhas.every((x) => x.produto) ? String(somaDe(linhas, precoDeVenda)) : "";
    })
    .join(",");
}

/**
 * Os pedidos da lista que dão para montar hoje, com tudo à venda e em estoque, na ordem do modelo. Quem entra no lugar de
 * outro só entra se a resposta que ele aponta ainda existe.
 */
export function indicados(c: ContextoDaPagina): Indicado[] {
  const perguntas = itens(c, "perguntas").slice(0, 12);
  return itens(c, "indicados")
    .slice(0, MAX_PRODUTOS)
    .flatMap((item, n) => {
      const lugar = lugarDaTroca(item);
      const troca = lugar ? condicao(perguntas, perguntas.length + 1, item) : null;
      if (lugar && !troca) return [];
      const lidos = pedidoDe(c, item);
      if (!lidos || lidos.some(({ produto }) => !produto || !produto.temEstoque || !produto.vitrine.visivel)) return [];
      const total = somaDe(lidos, precoDeVenda);
      const nome = lidos.length === 1 && lidos[0].n === 1
        ? nomeDoSku(lidos[0].produto!)
        : lidos.map((x) => (x.n > 1 ? `${x.n}× ${nomeDoSku(x.produto!)}` : nomeDoSku(x.produto!))).join(" + ");
      const quantas = Number(textoCru(item, "pecas"));
      const pecas = Number.isInteger(quantas) && quantas > 1 && quantas <= 100_000 ? quantas : 0;
      return [{
        i: lugar ? lugar - 1 : n, n, troca, produto: lidos[0].produto!, nome, itens: lidos.map((x) => ({ sku: x.sku, quantidade: x.n })), unidade: textoCru(item, "unidade"), pecas,
        cada: pecas ? Math.round(total / pecas) : total, total, cheio: somaDe(lidos, (p) => p.preco),
      }];
    });
}

// --- comprar na página -----------------------------------------------------------------------------------------

/** Como o pedido é pago aqui. null = esta página não vende este pedido: fica o WhatsApp. */
type Compra = { pagamentos: SacolaConferida["pagamentos"] };

function compraDe(c: ContextoDaPagina, x: Indicado): Compra | null {
  if (c.modo === "previa") return { pagamentos: [] };
  if (!c.venda) return null;
  const [um] = x.itens;
  if (x.itens.length === 1 && um.quantidade === 1) {
    return Object.hasOwn(c.venda.links, um.sku) ? { pagamentos: [{ url: c.venda.links[um.sku], skus: [um.sku], total: x.total / 100 }] } : null;
  }
  const r = c.venda.conjunto?.(x.itens);
  // Com menos estoque do que o pedido, o link venderia outra coisa.
  return r && r.pagamentos.length && r.itens.every((i) => i.situacao === "ok") ? { pagamentos: r.pagamentos } : null;
}

const CADEADO = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M8 11V7a4 4 0 0 1 8 0v4" fill="none" stroke="currentColor" stroke-width="2.2"/></svg>';

/** Os atributos que dizem ao script de quais cartões é um pedaço; o do primeiro nasce aberto. */
const dosCartoes = (lista: readonly number[], aberto: number) => ` data-compra="${lista.join(" ")}"${lista.includes(aberto) ? "" : " hidden"}`;
const marcar = (html: string, atributos: string) => html.replace(/^<(\w+)( class="[^"]*")?/, (tudo) => tudo + atributos);

/** O botão de comprar de um pedido (ou um por pagamento, quando são dois). `miolo` é o que vai dentro. */
function botaoDeCompra(c: ContextoDaPagina, x: Indicado, o: Compra, miolo: string, atributos: string): string {
  const [um] = x.itens;
  if (x.itens.length === 1 && um.quantidade === 1) return marcar(comprar(c, um.sku, { classe: "btn comprar", direto: true }, CADEADO + miolo), atributos);
  if (c.modo === "previa") return `<a class="btn comprar"${atributos}>${CADEADO}${miolo}</a>`;
  const link = (p: Compra["pagamentos"][number], dentro: string, extra = "") =>
    `<a class="btn comprar"${extra} href="${escapeHtml(p.url)}" data-girumo-produto="${escapeHtml(p.skus[0])}">${CADEADO}${dentro}</a>`;
  if (o.pagamentos.length === 1) return link(o.pagamentos[0], miolo, atributos);
  const n = o.pagamentos.length;
  return (
    `<div class="varios"${atributos}><p class="pagamentos">Esta compra tem ${n} pagamentos separados.</p>` +
    o.pagamentos.map((p, i) => link(p, `<span>Pagar ${i + 1} de ${n}: ${reais(Math.round(p.total * 100))}</span>`)).join("") +
    "</div>"
  );
}

/** A linha embaixo do botão de comprar: o endereço do pagamento vem do link, nunca do conteúdo. */
function sobCompra(c: ContextoDaPagina, v: Valores, o: Compra): string {
  const hosts = [...new Set(o.pagamentos.map((p) => new URL(p.url).host))].join(" e ");
  const cru = textoCru(c.conteudo, "res_botao_sob_comprar") || (hosts ? "Você paga em **{pagamento}**." : "O pagamento abre em outra tela.");
  return vivo(v, cru).replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replaceAll("{pagamento}", () => escapeHtml(hosts || "o endereço de pagamento"));
}

function dadosDoIndicado(c: ContextoDaPagina, x: Indicado): Record<string, string> {
  return {
    produto: x.nome,
    preco: x.pecas ? reaisCheios(x.cada) : reais(x.total),
    total: reais(x.total),
    pecas: x.pecas ? String(x.pecas) : "",
    unidade: x.unidade,
  };
}

const MARCADOR_RE = /\{(r|f|o)(\d{1,2})\}|\{(produto|preco|total|pecas|unidade|outro|outro_pecas|outro_preco|outro_total|outro_diferenca)\}/g;

/** Nos motivos, na frase de fecho e no motivo do produto entram também os do 1º produto. */
const MARCADOR_DO_MOTIVO_RE = new RegExp(MARCADOR_RE.source.replace("produto|", "base|base_diferenca|produto|"), "g");

type Valores = { perguntas: ItemDeLista[]; atual: Record<string, string> };

function valor(v: Valores, letra: string | undefined, n: string | undefined, chave: string | undefined): string {
  if (chave) return v.atual[chave] ?? "";
  const primeira = sub(v.perguntas[Number(n) - 1] ?? {}, "opcoes")[0];
  return letra === "r" ? curto(primeira) : letra === "f" ? longo(primeira) : outroJeito(primeira);
}

/** O texto escapado, com cada marcador num `<span data-k>` que o script atualiza. */
function vivo(v: Valores, cru: string, marcas = MARCADOR_RE): string {
  return escapeHtml(cru).replace(marcas, (_, letra?: string, n?: string, chave?: string) =>
    `<span data-k="${chave ?? `${letra}${n}`}">${escapeHtml(valor(v, letra, n, chave))}</span>`);
}
/** Para atributo e para quem não pode ter `<span>`: o texto já preenchido. */
const cheio = (v: Valores, cru: string): string =>
  cru.replace(MARCADOR_RE, (_, letra?: string, n?: string, chave?: string) => valor(v, letra, n, chave));

// --- telas ------------------------------------------------------------------------------------------------------

const ICONE_VOLTAR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';
const ICONE_ENTREGA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 7h11v9h-11z"/><path d="M13.5 10h4l3 3v3h-7"/><circle cx="6.5" cy="18" r="1.8"/><circle cx="17" cy="18" r="1.8"/></svg>';
const ICONE_ZAP = '<span class="wpp" aria-hidden="true"><svg viewBox="0 0 24 24"><path fill="#fff" d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg></span>';

/** `https://wa.me/<número>` da loja, ou null. */
const whatsapp = (c: ContextoDaPagina, mensagem?: string): string | null => destinoDoLink(c, { tipo: "whatsapp", mensagem });

/** Atributo da seção de uma tela: na página só a que o script abrir aparece; na prévia, todas. */
function tela(c: ContextoDaPagina, id: string, classe: string, rotuladaPor: string, html: string, extra = ""): string {
  return `<section class="passo${classe ? ` ${classe}` : ""}" data-passo="${id}" aria-labelledby="${rotuladaPor}"${extra}${c.modo === "publica" ? " hidden" : ""}>${html}</section>`;
}

/** O texto padrão e, se houver, o de cada resposta da 1ª pergunta (posição); o script mostra o de quem está lendo. */
function porPerfil(padrao: string, outros: readonly (readonly [number, string])[]): string {
  if (!outros.length) return padrao;
  return `<span data-perfil="-">${padrao}</span>${outros.map(([j, html]) => `<span data-perfil="${j}" hidden>${html}</span>`).join("")}`;
}

/** "3:0,3" = não mostrar se na pergunta 3 a resposta foi a 1ª ou a 4ª. "" quando não há regra que valha. */
function regraDePulo(p: ItemDeLista, q: number): string {
  const de = Number(textoCru(p, "pula_de"));
  if (!de || de >= q) return "";
  const respostas = ["pula_r1", "pula_r2"].map((id) => Number(textoCru(p, id))).filter((n) => n >= 1).map((n) => n - 1);
  return respostas.length ? `${de}:${respostas.join(",")}` : "";
}

/**
 * Marca a linha que cita uma pergunta que pode ficar sem resposta (pulada, ou com todas as respostas presas a um perfil) ou que
 * declara orçamento: o script a esconde quando não vale.
 */
function citadas(cru: string, perguntas: readonly ItemDeLista[]): string {
  const marca = (p: ItemDeLista, q: number) =>
    Boolean(regraDePulo(p, q)) || sub(p, "opcoes").every((o) => condicao(perguntas, q, o)) || sub(p, "opcoes").some((o) => textoCru(o, "teto") || textoCru(o, "ate"));
  const n = [...cru.matchAll(/\{[rfo](\d{1,2})\}/g)].map((m) => Number(m[1])).filter((q) => perguntas[q - 1] && marca(perguntas[q - 1], q));
  return n.length ? ` data-cita="${n.join(" ")}"` : "";
}

/** `data-so="3:0"`: o script só mostra para quem deu aquela resposta. */
const soDe = (de: { q: number; j: number }): string => ` data-so="${de.q}:${de.j}"`;

/**
 * Os produtos indicados lado a lado, do primeiro ao terceiro, subindo como degraus. `data-trocas`: as respostas que põem
 * outro produto no lugar de um deles; quem deu uma não vê a escada, que mostraria um produto que não é o dela.
 */
function escada(c: ContextoDaPagina, lista: readonly Indicado[]): string {
  const tres = lista.filter((x) => !x.troca).slice(0, 3);
  // Sem as peças o preço seria o do pedido inteiro, ao lado de preços por peça.
  if (tres.length < 2 || tres.some((x) => !x.pecas)) return "";
  const trocas = lista.flatMap((t) => (t.troca && tres.some((x) => x.i === t.i) ? [`${t.troca.q}:${t.troca.j}`] : []));
  const degraus = tres.map((x) => {
    const d = dadosDoIndicado(c, x);
    return `<li><small>${escapeHtml(d.produto)}</small><b>${d.pecas}</b><span>${d.preco}</span></li>`;
  });
  return `<ul class="escada"${trocas.length ? ` data-trocas="${[...new Set(trocas)].join(" ")}"` : ""}>${degraus.join("")}</ul>`;
}

const titulo = (id: string, html: string) => `<h2 class="pergunta" id="${id}" tabindex="-1">${html}</h2>`;

function fotoPequena(c: ContextoDaPagina, campo: string): string {
  return imagemDaFoto(c.foto(campo), { sizes: "(min-width:560px) 528px, 92vw", carregamento: "lazy" });
}

function abertura(c: ContextoDaPagina): string {
  const nome = texto(c.conteudo, "quem_nome");
  const frase = texto(c.conteudo, "quem_frase");
  const rosto = imagemDaFoto(c.foto("quem_foto") && { ...c.foto("quem_foto")!, alt: "" }, { sizes: "38px", carregamento: "prioridade" });
  const quem = nome || frase ? `<div class="quem">${rosto}<span><b>${nome}</b>${frase}</span></div>` : "";
  return parte(c, "abertura", { tag: "div", classe: "capa" }, `<h1>${texto(c.conteudo, "capa_titulo")}</h1><p class="lead">${texto(c.conteudo, "capa_texto")}</p>${quem}`);
}

function pergunta(c: ContextoDaPagina, v: Valores, p: ItemDeLista, q: number): string {
  const opcoes = sub(p, "opcoes")
    .slice(0, 8)
    .map((o, j) => {
      const pontos = Array.from({ length: MAX_PRODUTOS }, (_, i) => Number(textoCru(o, `pontos_${i + 1}`)) || 0).join(",");
      const descricao = texto(o, "descricao");
      const de = condicao(v.perguntas, q, o);
      const so = de ? ` data-so="${de.q}:${de.j}"${c.modo === "publica" ? " hidden" : ""}` : "";
      const minimo = textoCru(o, "minimo").trim();
      const outra = textoCru(o, "outra");
      const faixa =
        ["teto", "ate"].map((id) => (Number(textoCru(o, id)) ? ` data-${id}="${Number(textoCru(o, id))}"` : "")).join("") +
        (/^\d{1,6}$/.test(minimo) ? ` data-minimo="${minimo}"` : "");
      return (
        `<button class="op" type="button" data-girumo-evento="clique" data-q="${q}" data-i="${j}"${so}${faixa} data-p="${pontos}" data-l="${texto(o, "rotulo")}" data-r="${escapeHtml(curto(o))}" data-f="${escapeHtml(longo(o))}"${outra ? ` data-o="${escapeHtml(outra)}"` : ""} aria-pressed="false">` +
        `<span><b>${texto(o, "rotulo")}</b>${descricao ? `<small>${descricao}</small>` : ""}</span></button>`
      );
    })
    .join("");
  const dica = texto(p, "dica");
  const primeira = q === 1;
  const sob = primeira ? texto(c.conteudo, "sob") : "";
  const outra = textoCru(p, "pergunta_outra");
  const para = Number(textoCru(p, "outra_para"));
  const regra = regraDePulo(p, q);
  const miolo =
    titulo(`t-p${q}`, porPerfil(vivo(v, textoCru(p, "pergunta")), outra && para ? [[para - 1, vivo(v, outra)]] : [])) +
    (dica ? `<p class="dica">${dica}</p>` : "") +
    `<div class="ops${textoCru(p, "colunas") === "2" ? " faixas" : ""}">${opcoes}</div>` +
    (sob ? `<p class="sob">${sob}</p>` : "");
  return tela(c, `p${q}`, "", `t-p${q}`, (primeira ? abertura(c) : "") + miolo, regra ? ` data-pula="${regra}"` : "");
}

/** A tela do meio depois da pergunta `q`: um bloco por resposta da pergunta de origem. "" se nenhuma tem texto. */
function meio(c: ContextoDaPagina, v: Valores, p: ItemDeLista, q: number, lista_: readonly Indicado[]): string {
  if (p.meio !== true) return "";
  const origem = Number(textoCru(p, "meio_de")) || q;
  const comum = textoCru(p, "meio_titulo_comum");
  const lista = v.perguntas[origem - 1];
  if (!lista) return "";
  let achou = 0;
  const blocos = sub(lista, "opcoes")
    .slice(0, 8)
    .map((o, j) => {
      const paragrafo = textoCru(o, "meio_texto");
      // O texto de quem não vai ver a próxima pergunta. Depois da última não há o que pular.
      const pulo = q < v.perguntas.length ? textoCru(o, "meio_pulo") : "";
      const h = textoCru(o, "meio_titulo") || comum;
      const print = fotoPequena(c, `perguntas.${origem - 1}.opcoes.${j}.meio_foto`);
      const degraus = o.meio_escada === true ? escada(c, lista_) : "";
      if (!paragrafo && !print && !degraus) return "";
      const legenda = texto(o, "meio_legenda");
      const oculto = c.modo === "publica" || achou++ ? " hidden" : "";
      const cabeca = h
        ? titulo(`t-m${q}-${j}`, vivo(v, h))
        : degraus ? `<h2 class="pergunta sr" id="t-m${q}-${j}" tabindex="-1">Os produtos em escada</h2>` : "";
      return (
        // O título vem antes no documento; o CSS põe a escada em cima dele.
        `<div data-op="${j}"${degraus ? ' class="com-escada"' : ""}${oculto}>` +
        cabeca +
        degraus +
        (paragrafo ? `<p class="lead"${pulo ? ' data-sem-pulo=""' : ""}>${vivo(v, paragrafo)}</p>` : "") +
        (pulo ? `<p class="lead" data-pulo="${q + 1}"${c.modo === "publica" ? " hidden" : ""}>${vivo(v, pulo)}</p>` : "") +
        (print ? `<figure class="print">${print}${legenda ? `<figcaption>${legenda}</figcaption>` : ""}</figure>` : "") +
        "</div>"
      );
    })
    .join("");
  if (!blocos) return "";
  return `<section class="passo meio" data-passo="m${q}" data-de="${origem}"${c.modo === "publica" ? " hidden" : ""}>${blocos}<button class="btn seguir" type="button">Continuar</button></section>`;
}

/** A política de privacidade da loja (a primeira, se nenhuma tiver esse nome). */
function privacidade(c: ContextoDaPagina, classe: string): string {
  const p = c.marca.politicas.find((x) => /privacidade/i.test(x.nome)) ?? c.marca.politicas[0];
  if (!p) return "";
  const href = p.url.startsWith("/") ? destinoDoLink(c, { tipo: "pagina", caminho: p.url }) : p.url;
  const cls = classe ? ` class="${classe}"` : "";
  return c.modo === "previa" || !href ? `<a${cls}>${escapeHtml(p.nome)}</a>` : `<a${cls} href="${escapeHtml(href)}">${escapeHtml(p.nome)}</a>`;
}

function captura(c: ContextoDaPagina, v: Valores): string {
  const fala = texto(c.conteudo, "cap_fala");
  const autor = texto(c.conteudo, "cap_autor");
  const politica = privacidade(c, "link");
  const form =
    titulo("t-zap", vivo(v, textoCru(c.conteudo, "cap_titulo"))) +
    `<p class="lead">${vivo(v, textoCru(c.conteudo, "cap_texto"))}</p>` +
    '<label class="sr" for="wpp">Seu WhatsApp com DDD</label>' +
    `<input id="wpp" name="whatsapp" type="tel" inputmode="tel" autocomplete="tel-national" maxlength="24" placeholder="${texto(c.conteudo, "cap_placeholder")}" aria-describedby="wpp-msg" data-ddd="${dddDaLoja(c.marca)}" required>` +
    '<p class="erro" id="wpp-msg" role="alert"></p>' +
    '<div class="hp" aria-hidden="true"><label>Site <input type="text" id="site" name="site" tabindex="-1" autocomplete="off"></label></div>' +
    `<button class="btn" type="submit" id="btn-zap"><span class="label">${texto(c.conteudo, "cap_botao")}</span></button>` +
    (fala ? `<p class="zap-fala"><b>“${fala}”</b> ${autor}</p>` : "") +
    `<p class="sob">${texto(c.conteudo, "cap_aviso")}${politica ? ` ${politica}` : ""}</p>`;
  return tela(c, "zap", "", "t-zap",
    parte(c, "captura", { tag: "form", classe: "captura", id: "form-quiz" }, form).replace("<form", '<form action="/api/p/site/cadastro" method="post" novalidate'));
}

function escolhendo(c: ContextoDaPagina, v: Valores): string {
  const lista = itens(c, "ana_itens")
    .map((i) => `<li data-check=""${citadas(textoCru(i, "texto"), v.perguntas)}>${vivo(v, textoCru(i, "texto"))}</li>`)
    .join("");
  return tela(c, "analise", "analise", "t-analise",
    parte(c, "escolhendo", { tag: "div" }, `<div class="roda" aria-hidden="true"></div>${titulo("t-analise", texto(c.conteudo, "ana_titulo"))}<ul class="checks">${lista}</ul>`));
}

/** Quanto o pedido sai mais barato que o mesmo número de peças ao preço do primeiro produto à venda. */
function economia(c: ContextoDaPagina, x: Indicado, base: Indicado): string {
  if (!x.pecas || !base.pecas || base.cada <= x.cada) return "";
  return textoCru(c.conteudo, "res_economia")
    .replaceAll("{economia}", () => reais(x.pecas * (base.cada - x.cada)))
    .replaceAll("{base_pecas}", () => String(base.pecas));
}

const videoDoProduto = (x: Indicado): boolean => lerVideo(x.produto.vitrine.video) !== null;

/** Sem vídeo, só a foto. Com vídeo, a foto é o botão que abre o player. */
function capaDoCartao(c: ContextoDaPagina, x: Indicado): string {
  // Pela posição do item, e não pelo produto: dois pedidos do mesmo produto têm cada um a sua.
  const sua = c.foto(`indicados.${x.n}.foto`);
  const primeira = x.produto.fotos[0];
  const capa = sua
    ? imagemDaFoto({ ...sua, alt: "" }, { sizes: "(min-width:560px) 250px, 45vw", carregamento: "normal" })
    : primeira ? imagemDoProduto({ url: primeira.url, alt: "" }, { carregamento: "normal" }) : "";
  if (!videoDoProduto(x)) return `<span class="thumb">${capa}</span>`;
  const rotulo = textoCru(c.conteudo, "res_ver_kit") || "Ver em vídeo";
  return (
    `<button class="thumb" type="button" data-abre="kit-${x.n}" aria-label="${escapeHtml(`${rotulo}: ${x.nome}`)}">` +
    `${capa}<span class="play"><i>▶</i>${escapeHtml(rotulo)}</span></button>`
  );
}

/** O player de um cartão: o vídeo do catálogo (a primeira foto de capa) e o botão do mesmo pedido. */
function janelaDoCartao(c: ContextoDaPagina, x: Indicado, botao: string): string {
  if (!videoDoProduto(x)) return "";
  const d = dadosDoIndicado(c, x);
  const preco = x.pecas ? `${d.preco} ${textoCru(c.conteudo, "res_por_peca")} · ${d.total} ${textoCru(c.conteudo, "res_total_legenda")}` : d.total;
  const foto = x.produto.fotos[0]?.url;
  const player = videoDoCampo(c, "video", { titulo: x.nome }, { video: x.produto.vitrine.video });
  const poster = foto && (enderecoDaFoto(foto) ?? "");
  return janela(`kit-${x.n}`, x.nome, preco, (poster ? player.replace("<video", () => `<video poster="${escapeHtml(poster)}"`) : player) + botao);
}

/** `bases`: quem pode ser o produto da 1ª posição; o primeiro é o de quem não deu resposta nenhuma que troque. */
function cartao(c: ContextoDaPagina, v: Valores, x: Indicado, bases: readonly Indicado[], visivel: boolean): string {
  const d = dadosDoIndicado(c, x);
  const de: Valores = { perguntas: v.perguntas, atual: d };
  const quantos = x.pecas ? `${x.pecas} ${x.unidade}`.trim() : (x.nome === nomeDoSku(x.produto) ? x.produto.vitrine.resumo ?? x.nome : x.nome);
  const porPeca = x.pecas ? texto(c.conteudo, "res_por_peca") : x.cheio > x.total ? `de ${reais(x.cheio)}` : "";
  const total = x.pecas ? `<p class="total"><b>${d.total}</b> ${texto(c.conteudo, "res_total_legenda")}</p>` : "";
  const item = itens(c, "indicados")[x.n];
  const rotulo = textoCru(item, "grade_rotulo") || textoCru(c.conteudo, "res_grade_rotulo");
  const grade = textoCru(item, "grade_valor") || textoCru(c.conteudo, "res_grade_valor");
  // Uma linha por base possível: o script mostra a da que vale.
  const economias = bases
    .map((base, k) => {
      const poupa = economia(c, x, base);
      const qual = bases.length > 1 ? ` data-base="${base.n}"${k ? " hidden" : ""}` : "";
      return poupa ? `<p class="eco"${qual}>${vivo(de, poupa)}</p>` : "";
    })
    .join("");
  const daTroca = x.troca ? ` data-item="${x.n}"${soDe(x.troca)}` : "";
  const attrs = (["produto", "preco", "total", "pecas", "unidade"] as const).map((k) => ` data-v-${k}="${escapeHtml(d[k])}"`).join("");
  return (
    `<article class="kit-card" data-cartao="${x.i}"${daTroca} data-cada="${x.cada}" data-centavos="${x.total}"${attrs}${visivel ? "" : " hidden"}>` +
    `${capaDoCartao(c, x)}<div>` +
    `<p class="qtd"><b>${escapeHtml(quantos)}</b></p>` +
    `<p class="preco"><span>${d.preco}</span><small>${porPeca}</small></p>${total}` +
    (grade ? `<p class="grade"><span>${escapeHtml(rotulo)}</span> <b>${vivo(de, grade)}</b></p>` : "") +
    economias +
    "</div></article>"
  );
}

/** O botão que leva ao WhatsApp com a mensagem pronta; a mensagem crua vai junto para o script refazer. */
function botaoZap(c: ContextoDaPagina, v: Valores, o: { classe: string; mensagem: string; html: string; extra?: string }): string {
  const base = whatsapp(c);
  if (!base) return "";
  if (c.modo === "previa") return `<a class="${o.classe}">${o.html}</a>`;
  const pronta = whatsapp(c, cheio(v, o.mensagem)) ?? base;
  return `<a class="${o.classe}" href="${escapeHtml(pronta)}" data-zap="${escapeHtml(base)}" data-msg="${escapeHtml(o.mensagem)}" rel="noopener"${o.extra ?? ""}>${o.html}</a>`;
}

function falas(c: ContextoDaPagina): string {
  const lista = itens(c, "depoimentos")
    .map((d, i) => {
      const print = c.foto(`depoimentos.${i}.print`);
      const mini = print
        ? `<button class="mini" type="button" data-print="${escapeHtml(print.src)}" aria-label="Ver o print de ${texto(d, "autor")}">${imagemDaFoto({ ...print, alt: "" }, { sizes: "56px", carregamento: "lazy" })}</button>`
        : "";
      return `<figure class="depo" data-para="${Number(textoCru(d, "para")) || 0}"><blockquote>“${texto(d, "frase")}”</blockquote><figcaption><span>${texto(d, "autor")}</span>${mini}</figcaption></figure>`;
    })
    .join("");
  return lista ? parte(c, "depoimentos", { tag: "div", classe: "depos" }, lista) : "";
}

/** A janela de um vídeo; o `id` é o do botão que a abre. */
const janela = (id: string, nome: string, sub: string, miolo: string): string =>
  `<dialog class="player" data-janela="${id}" aria-label="${escapeHtml(nome)}"><div class="box"><div class="cab"><div><b>${escapeHtml(nome)}</b>${sub ? `<span>${escapeHtml(sub)}</span>` : ""}</div><button class="fechar" type="button" aria-label="Fechar o vídeo">✕</button></div>${miolo}</div></dialog>`;

function video(c: ContextoDaPagina, campo: string, nome: string, botao: string, classe: string): { botao: string; janela: string } {
  const player = videoDoCampo(c, campo, { titulo: nome });
  if (!player || !botao) return { botao: "", janela: "" };
  return {
    botao: `<button class="${classe}" type="button" data-abre="${campo}">${botao}</button>`,
    janela: janela(campo, nome, "", player),
  };
}

function prova(c: ContextoDaPagina): { html: string; janela: string } {
  const h = texto(c.conteudo, "prova_titulo");
  const p = texto(c.conteudo, "prova_texto");
  const fotos = itens(c, "prova_fotos")
    .map((f, i) => {
      const img = imagemDaFoto(c.foto(`prova_fotos.${i}.foto`), { sizes: "(min-width:760px) 224px, 60vw", carregamento: "lazy" });
      const legenda = texto(f, "legenda");
      return img ? `<figure>${img}${legenda ? `<figcaption>${legenda}</figcaption>` : ""}</figure>` : "";
    })
    .join("");
  const rotuloDoVideo = textoCru(c.conteudo, "prova_video_botao");
  const v = video(c, "prova_video", rotuloDoVideo || "Vídeo",
    rotuloDoVideo ? `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>${escapeHtml(rotuloDoVideo)}` : "", "btn linha ver-cliente");
  const fala = texto(c.conteudo, "prova_fala");
  const prints = itens(c, "prova_prints")
    .map((f, i) => {
      const img = fotoPequena(c, `prova_prints.${i}.foto`);
      return img ? `<figure>${img}<figcaption>${texto(f, "legenda")}</figcaption></figure>` : "";
    })
    .join("");
  const nota = texto(c.conteudo, "prova_nota");
  const miolo =
    (h ? `<h3>${h}</h3>` : "") +
    (p ? `<p>${p}</p>` : "") +
    (fotos ? `<div class="fardos">${fotos}</div>` : "") +
    v.botao +
    (fala ? `<p class="fala">“${fala}”<small>${texto(c.conteudo, "prova_autor")}</small></p>` : "") +
    (prints ? `<details class="mais"><summary>${texto(c.conteudo, "prova_mais") || "Ver mais mensagens"}</summary><div class="provas">${prints}</div></details>` : "") +
    (nota ? `<p class="nota">${nota}</p>` : "");
  return { html: miolo ? parte(c, "prova", { tag: "div", classe: "bloco" }, miolo) : "", janela: v.janela };
}

const cnpjFormatado = (cnpj: string) => cnpj.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, "$1.$2.$3/$4-$5");

function aLoja(c: ContextoDaPagina, perguntas: readonly ItemDeLista[]): { html: string; janela: string } {
  const h = texto(c.conteudo, "loja_titulo");
  const nome = texto(c.conteudo, "quem_nome") || escapeHtml(c.marca.nome);
  const endereco = texto(c.conteudo, "loja_endereco") || escapeHtml([enderecoEmUmaLinha(c.marca), c.marca.cnpj ? `CNPJ ${cnpjFormatado(c.marca.cnpj)}` : ""].filter(Boolean).join(". "));
  const extra = texto(c.conteudo, "loja_extra");
  const rosto = imagemDaFoto(c.foto("quem_foto"), { sizes: "76px", carregamento: "lazy" });
  const rotulo = texto(c.conteudo, "loja_video_botao");
  const v = video(c, "loja_video", textoCru(c.conteudo, "loja_video_botao") || "Vídeo", rotulo, "link");
  if (!h && !endereco && !extra && !rotulo) return { html: "", janela: "" };
  const miolo =
    (h ? `<h3>${h}</h3>` : "") +
    `<div class="loja">${rosto}<div>${nome ? `<p><b>${nome}</b></p>` : ""}${endereco ? `<p>${endereco}</p>` : ""}${extra ? `<p>${extra}</p>` : ""}${v.botao}</div></div>`;
  const antes = condicao(perguntas, perguntas.length + 1, { so_para: textoCru(c.conteudo, "loja_antes") });
  const html = parte(c, "loja", { tag: "div", classe: "bloco" }, miolo);
  return { html: antes ? marcar(html, ` data-antes="${antes.q}:${antes.j}"`) : html, janela: v.janela };
}

/** `modos`: os cartões que compram na página e os que fecham no WhatsApp; cada grupo lê os passos dele. */
function como(c: ContextoDaPagina, modos?: { compra: number[]; zap: number[]; aberto: number }): string {
  const lista = (campo: string) => itens(c, campo).map((p) => `<li><span><b>${texto(p, "titulo")}</b>${texto(p, "texto")}</span></li>`).join("");
  const doZap = lista("como_passos");
  const daCompra = modos?.compra.length ? lista("como_passos_compra") : "";
  const ol = (passos: string, cartoes?: number[]) => (passos ? `<ol class="passos"${cartoes ? dosCartoes(cartoes, modos!.aberto) : ""}>${passos}</ol>` : "");
  const passos = daCompra ? ol(daCompra, modos!.compra) + (modos!.zap.length ? ol(doZap, modos!.zap) : "") : ol(doZap);
  if (!passos) return "";
  const h = texto(c.conteudo, "como_titulo");
  return parte(c, "como-funciona", { tag: "div", classe: "bloco" }, `${h ? `<h3>${h}</h3>` : ""}${passos}`);
}

/** Quanto a peça sai mais barata que na 1ª posição; "" quando não sai. */
const diferenca = (x: Indicado, base: Indicado): string => (x.pecas && base.pecas && base.cada > x.cada ? reaisCheios(base.cada - x.cada) : "");

/** Os atributos que o script lê num texto ligado à situação: a pergunta citada e a marca que pode ficar vazia. */
const dosMotivos = (cru: string, v: Valores): string => citadas(cru, v.perguntas) + (cru.includes("{base_diferenca}") ? ' data-pede="base_diferenca"' : "");

/**
 * "Por que este produto". O motivo próprio de um produto vai antes dos outros e, com ele à mostra, toma o lugar do
 * primeiro. Quem tem condição nasce escondido: quem decide é o script.
 */
function motivos(c: ContextoDaPagina, v: Valores, lista: readonly Indicado[], aberto: Indicado): string {
  const de = (x: Indicado): Valores => ({ perguntas: v.perguntas, atual: { ...dadosDoIndicado(c, x), base: aberto.nome, base_diferenca: diferenca(x, aberto) } });
  const escrever = (valores: Valores, cru: string) => vivo(valores, cru, MARCADOR_DO_MOTIVO_RE);
  const proprios = lista.flatMap((x) => {
    const cru = textoCru(itens(c, "indicados")[x.n], "porque");
    return cru ? [{ x, html: `<li data-do="${x.n}"${dosMotivos(cru, v)}${x === aberto ? "" : " hidden"}><span>${escrever(de(x), cru)}</span></li>` }] : [];
  });
  let trocado = proprios.some((p) => p.x === aberto);
  // Sem motivo em cima (é o primeiro, ou o de cima saiu), o "senão" é o começo da fila, e não a continuação de outra.
  let semCima = true;
  const comuns = itens(c, "res_porque").slice(0, 16).map((i) => {
    const cru = textoCru(i, "texto");
    const so = textoCru(i, "so_para") ? condicao(v.perguntas, v.perguntas.length + 1, i) : null;
    const senao = i.senao === true && !semCima;
    // A resposta apontada foi apagada: ninguém a deu.
    if (textoCru(i, "so_para") && !so) {
      semCima = !senao;
      return "";
    }
    semCima = false;
    const quando = textoCru(i, "quando");
    const atributos = dosMotivos(cru, v) + (so ? soDe(so) : "") + (quando ? ` data-quando="${escapeHtml(quando)}"` : "") + (senao ? ' data-senao=""' : "");
    let oculto = c.modo === "publica" && /data-(so|quando|pede|senao)=/.test(atributos);
    if (trocado && !oculto) {
      oculto = true;
      trocado = false;
    }
    // O motivo vai num <span> só: o item é `flex`, e cada marcador solto viraria uma coluna.
    return `<li${atributos}${oculto ? " hidden" : ""}><span>${escrever(de(aberto), cru)}</span></li>`;
  });
  return proprios.map((p) => p.html).join("") + comuns.join("");
}

/** A frase de fecho de sempre e, escondidas, as de cada resposta: o script mostra a primeira cuja resposta foi dada. */
function fraseDeFecho(c: ContextoDaPagina, v: Valores, aberto: Indicado): string {
  const sucesso = textoCru(c.conteudo, "fecho_sucesso");
  const valores: Valores = { perguntas: v.perguntas, atual: { ...v.atual, base: aberto.nome, base_diferenca: "" } };
  const frases = itens(c, "fecho_frases")
    .slice(0, 8)
    .map((f) => {
      const cru = textoCru(f, "texto");
      const de = cru ? condicao(v.perguntas, v.perguntas.length + 1, f) : null;
      return de ? `<p class="sucesso" data-frase=""${dosMotivos(cru, v)}${soDe(de)} hidden>${vivo(valores, cru, MARCADOR_DO_MOTIVO_RE)}</p>` : "";
    })
    .join("");
  return (sucesso ? `<p class="sucesso"${frases ? ' data-fecho=""' : ""}>${vivo(v, sucesso)}</p>` : "") + frases;
}

function resultado(c: ContextoDaPagina, v: Valores, lista: Indicado[]): { html: string; depois: string } {
  const blocoProva = prova(c);
  const blocoLoja = aLoja(c, v.perguntas);
  const janelas = blocoProva.janela + blocoLoja.janela;
  const refazer = texto(c.conteudo, "refazer");
  const botaoRefazer = refazer ? `<button class="link refazer" type="button" data-refazer="">${refazer}</button>` : "";

  // O que abre é o produto normal de menor posição; sem nenhum à venda, não há o que indicar antes das respostas.
  const normais = lista.filter((x) => !x.troca);
  if (!normais.length) {
    const miolo =
      titulo("t-res", vivo(v, textoCru(c.conteudo, "sem_titulo"))) +
      `<p class="espelho">${vivo(v, textoCru(c.conteudo, "sem_texto"))}</p>` +
      botaoZap(c, v, { classe: "btn comprar", mensagem: textoCru(c.conteudo, "fecho_zap_mensagem"), html: texto(c.conteudo, "sem_botao") });
    const comuns = falas(c) + blocoProva.html + blocoLoja.html + como(c);
    return { html: tela(c, "fim", "resultado", "t-res", parte(c, "resultado", { tag: "div" }, miolo) + comuns + botaoRefazer), depois: janelas };
  }

  const selo = texto(c.conteudo, "res_selo_rotulo");
  const seloValor = textoCru(c.conteudo, "res_selo_valor");
  const resumo = textoCru(c.conteudo, "res_resumo");
  const diag = textoCru(c.conteudo, "res_diag_titulo");
  const aberto = normais[0];
  const bases = [aberto, ...lista.filter((x) => x.troca && x.i <= aberto.i)];
  const porque = motivos(c, v, lista, aberto);
  const sobBotao = texto(c.conteudo, "res_botao_sob");
  // Os botões: um pedaço por cartão que se compra aqui e um só para os que fecham no WhatsApp.
  const vendas = lista.map((x) => ({ x, compra: compraDe(c, x) }));
  const aVenda = vendas.filter((p): p is { x: Indicado; compra: Compra } => p.compra !== null);
  const modos = { compra: aVenda.map((p) => p.x.n), zap: vendas.filter((p) => !p.compra).map((p) => p.x.n), aberto: aberto.n };
  const vende = aVenda.length > 0;
  const zapDoPedido = botaoZap(c, v, { classe: "btn comprar", mensagem: textoCru(c.conteudo, "res_mensagem"), html: vivo(v, textoCru(c.conteudo, "res_botao")) });
  const zapMarcado = !vende ? zapDoPedido : modos.zap.length ? marcar(zapDoPedido, dosCartoes(modos.zap, modos.aberto)) : "";
  const rotuloComprar = textoCru(c.conteudo, "res_botao_comprar") || "Comprar por {total}";
  const valoresDe = (x: Indicado): Valores => ({ perguntas: v.perguntas, atual: dadosDoIndicado(c, x) });
  const comprarDe = ({ x, compra }: { x: Indicado; compra: Compra }) =>
    botaoDeCompra(c, x, compra, `<span>${vivo(valoresDe(x), rotuloComprar)}</span>`, dosCartoes([x.n], modos.aberto));
  const botao = aVenda.map(comprarDe).join("") + zapMarcado;
  const sobDoZap = !sobBotao || (vende && !modos.zap.length) ? "" : `<p class="sob"${vende ? dosCartoes(modos.zap, modos.aberto) : ""}>${sobBotao}</p>`;
  const sobTopo =
    aVenda.map(({ x, compra }) => `<p class="sob"${dosCartoes([x.n], modos.aberto)}>${sobCompra(c, valoresDe(x), compra)}</p>`).join("") + sobDoZap;
  const outro = textoCru(c.conteudo, "res_outro_texto");
  // Com orçamento declarado nas respostas, a sugestão tem um texto para cada caso.
  const porOrcamento = v.perguntas.some((p) => sub(p, "opcoes").some((o) => textoCru(o, "teto") || textoCru(o, "ate")));
  const casos = porOrcamento ? (["cabe", "menor", "vendo"] as const).map((k) => [k, textoCru(c.conteudo, `res_outro_${k}`)] as const) : [];
  const temSugestao = Boolean(outro) || casos.some(([, t]) => t);
  const entrega = textoCru(c.conteudo, "res_entrega");
  /** O texto próprio de cada resposta da 1ª pergunta para um pedaço do resultado. */
  const doPerfil = (campo: string): [number, string][] =>
    sub(v.perguntas[0] ?? {}, "opcoes").slice(0, 8).flatMap((o, j): [number, string][] => (textoCru(o, campo) ? [[j, vivo(v, textoCru(o, campo))]] : []));
  const topo =
    (selo || seloValor ? `<span class="selo-perfil">${selo} <b>${vivo(v, seloValor)}</b></span>` : "") +
    titulo("t-res", porPerfil(vivo(v, textoCru(c.conteudo, "res_titulo")), doPerfil("res_titulo"))) +
    (resumo || doPerfil("res_resumo").length ? `<p class="espelho">${porPerfil(vivo(v, resumo), doPerfil("res_resumo"))}</p>` : "") +
    lista.map((x) => cartao(c, v, x, bases, x === aberto)).join("") +
    botao +
    sobTopo +
    (diag ? `<p class="caixa diag"${citadas(`${diag} ${textoCru(c.conteudo, "res_diag_texto")}`, v.perguntas)}><b>${vivo(v, diag)}</b><span>${vivo(v, textoCru(c.conteudo, "res_diag_texto"))}</span></p>` : "");
  const meioDoResultado =
    (porque ? `<ul class="porque">${porque}</ul>` : "") +
    (temSugestao && lista.length > 1
      ? `<div class="caixa outro" hidden${casos.map(([k, t]) => ` data-${k}="${escapeHtml(t)}"`).join("")}${porOrcamento ? ` data-precos="${precosDasPosicoes(c)}"` : ""} data-modelo="${escapeHtml(outro)}" data-botao="${texto(c.conteudo, "res_outro_botao")}" data-voltar="${texto(c.conteudo, "res_voltar")}"><p></p><button class="link" type="button"></button></div>`
      : "") +
    (entrega ? `<div class="caixa entrega"${citadas(entrega, v.perguntas)}>${ICONE_ENTREGA}<p>${vivo(v, entrega)}</p></div>` : "");

  const resumoDoFecho = textoCru(c.conteudo, "fecho_resumo");
  const zap = texto(c.conteudo, "fecho_zap");
  const nota = texto(c.conteudo, "fecho_nota");
  // Comprando na página, o WhatsApp fica ao lado mesmo que a loja não tenha escrito o segundo botão.
  const segundo = (html: string) => botaoZap(c, v, { classe: "btn linha", mensagem: textoCru(c.conteudo, "fecho_zap_mensagem"), html: `${ICONE_ZAP}${html}` });
  // O botão do player é o do próprio cartão: compra na página, ou o mesmo pedido no WhatsApp.
  const janelasDosCartoes = vendas
    .map(({ x, compra }) => {
      const miolo = `<span>${vivo(valoresDe(x), rotuloComprar)}</span>`;
      const doCartao = compra ? botaoDeCompra(c, x, compra, miolo, "") : zapDoPedido;
      return janelaDoCartao(c, x, doCartao);
    })
    .join("");
  const zapDoFecho = zap ? segundo(zap) : vende ? marcar(segundo("Falar no WhatsApp"), dosCartoes(modos.compra, modos.aberto)) : "";
  const fecho =
    `<div class="fecho"><h3>${vivo(v, textoCru(c.conteudo, "fecho_titulo"))}</h3>` +
    (resumoDoFecho ? `<p>${vivo(v, resumoDoFecho)}</p>` : "") +
    fraseDeFecho(c, v, aberto) +
    botao +
    zapDoFecho +
    (nota ? `<p class="video-1a">${nota}</p>` : "") +
    "</div>";
  const convite = texto(c.conteudo, "indica_botao");
  const indica = convite
    ? `<div class="indica"><p>${texto(c.conteudo, "indica_texto")}</p><a class="btn linha" data-indica="${escapeHtml(textoCru(c.conteudo, "indica_mensagem"))}" href="https://wa.me/" rel="noopener">${ICONE_ZAP}${convite}</a></div>`
    : "";

  const zapDaBarra = botaoZap(c, v, { classe: "btn", mensagem: textoCru(c.conteudo, "res_mensagem"), html: texto(c.conteudo, "barra_botao"), extra: ' tabindex="-1"' });
  const rotuloDaBarra = texto(c.conteudo, "barra_comprar") || "Comprar";
  // Um link só: o pagamento. Com dois, a barra leva aos botões de cima, para ninguém pagar metade sem ver.
  const compraDaBarra = ({ x, compra }: { x: Indicado; compra: Compra }) => {
    const atributos = dosCartoes([x.n], modos.aberto);
    if (compra.pagamentos.length !== 1) return `<button class="btn" type="button"${atributos} data-sobe="" tabindex="-1">${rotuloDaBarra}</button>`;
    const [pagamento] = compra.pagamentos;
    return `<a class="btn"${atributos} href="${escapeHtml(pagamento.url)}" data-girumo-produto="${escapeHtml(pagamento.skus[0])}" tabindex="-1">${rotuloDaBarra}</a>`;
  };
  const barra =
    `<div class="barra" aria-hidden="true"><div class="col"><div class="pr"><b>${vivo(v, "{produto}")}</b><span>${vivo(v, "{total}")}</span></div>` +
    aVenda.map(compraDaBarra).join("") + (!vende ? zapDaBarra : modos.zap.length ? marcar(zapDaBarra, dosCartoes(modos.zap, modos.aberto)) : "") +
    "</div></div>";

  return {
    html: tela(c, "fim", "resultado", "t-res", parte(c, "resultado", { tag: "div" }, topo) + falas(c) + meioDoResultado + blocoProva.html + blocoLoja.html + como(c, modos) + parte(c, "fecho", { tag: "div" }, fecho + indica + botaoRefazer)),
    depois: (c.modo === "publica" ? barra : "") + janelasDosCartoes + janelas,
  };
}

function rodape(c: ContextoDaPagina): string {
  const razao = textoCru(c.conteudo, "razao_social") || c.marca.nome;
  const linhas = [
    [razao ? `<b>${escapeHtml(razao)}</b>` : "", c.marca.cnpj ? `CNPJ ${cnpjFormatado(c.marca.cnpj)}` : ""].filter(Boolean).join(" · "),
    escapeHtml(enderecoEmUmaLinha(c.marca)),
    privacidade(c, ""),
  ];
  return `<div class="col">${linhas.filter(Boolean).map((l) => `<p>${l}</p>`).join("")}</div>`;
}

function corpo(c: ContextoDaPagina): string {
  const perguntas = itens(c, "perguntas").slice(0, 12);
  const lista = indicados(c);
  const aberto = lista.find((x) => !x.troca);
  const v: Valores = { perguntas, atual: aberto ? dadosDoIndicado(c, aberto) : {} };
  const idDoLogo = logoSobre(c.marca, "claro");
  const logo = idDoLogo ? urlDaImagem(idDoLogo, 384) : null;
  const marca = logo
    ? `<img class="marca" src="${escapeHtml(logo)}" alt="${escapeHtml(c.marca.nome)}">`
    : `<b class="marca">${escapeHtml(c.marca.nome)}</b>`;
  const telas = perguntas.map((p, i) => pergunta(c, v, p, i + 1) + meio(c, v, p, i + 1, lista)).join("");
  const fim = resultado(c, v, lista);
  const zap = whatsapp(c);
  const semScript = zap
    ? `<noscript><div class="col semjs"><p>Este quiz precisa de JavaScript. Fale com a gente pelo WhatsApp.</p><a class="btn" href="${escapeHtml(zap)}">Falar no WhatsApp</a></div></noscript>`
    : "<noscript><div class=\"col semjs\"><p>Este quiz precisa de JavaScript.</p></div></noscript>";
  return (
    `<header class="topo"><div class="col"><button class="voltar" type="button" aria-label="Voltar para a pergunta anterior" disabled>${ICONE_VOLTAR}</button>${marca}<span class="passo-n" aria-hidden="true"></span></div>` +
    '<div class="prog" role="progressbar" aria-label="Quanto falta do quiz" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i></i></div></header>' +
    '<p class="sr" aria-live="polite" id="aviso"></p>' +
    (c.modo === "publica" ? semScript : "") +
    '<main id="quiz"><div class="col">' +
    parte(c, "perguntas", { tag: "div" }, telas) +
    captura(c, v) +
    escolhendo(c, v) +
    fim.html +
    "</div></main>" +
    parte(c, "rodape", { tag: "footer" }, rodape(c)) +
    fim.depois
  );
}

export const modeloQuiz: Modelo = {
  id: "quiz",
  versao: 1,
  nome: "Quiz",
  descricao: "Perguntas de um toque que indicam um produto e pegam o WhatsApp",
  funil: "quiz",
  corDoNavegador: "fundo",
  partes,
  exemplo: EXEMPLO,
  css: CSS,
  script: SCRIPT,
  cadastro: { etiquetas },
  corpo,
};
