/** Os campos do artigo, longe do desenho: a lista do blog lê o conteúdo por eles. */
import type { Campo, Parte } from "../tipos";

const texto = (id: string, nome: string, max: number, o: Partial<Extract<Campo, { tipo: "texto" }>> = {}): Campo => ({
  id, nome, tipo: "texto", max, ...o,
});
const opcional = { opcional: true } as const;

export const PARTES_DO_ARTIGO: readonly Parte[] = [
  {
    id: "cabecalho", nome: "Título e capa", campos: [
      texto("categoria", "Assunto", 40, opcional),
      texto("titulo", "Título", 120),
      texto("sub", "Abertura embaixo do título", 600, { linhas: 4, marcas: true, ...opcional }),
      texto("texto", "Resumo curto (aparece na lista e na busca)", 200, { linhas: 3 }),
      { id: "capa", nome: "Foto de capa", tipo: "foto", proporcao: [4, 3], minimo: [1200, 900], ...opcional },
      texto("autor", "Quem escreveu", 60, opcional),
      texto("data", "Data de publicação", 10, { ajuda: "dd/mm/aaaa. Em branco, vale o dia em que o artigo foi ao ar.", ...opcional }),
      texto("atualizado", "Data da última mudança", 10, {
        ajuda: "dd/mm/aaaa. Só para artigo que veio de outro site; quem lê é o Google. Em branco, vale o dia em que você mudou o texto aqui.",
        ...opcional,
      }),
    ],
  },
  {
    id: "resumo", nome: "Resumo no começo", podeEsconder: true, campos: [
      texto("resumo_titulo", "Título do resumo", 60, opcional),
      { id: "topicos", nome: "Pontos do resumo", tipo: "lista", min: 0, max: 10, ...opcional, item: [texto("texto", "Ponto", 600, { linhas: 3 })] },
    ],
  },
  {
    id: "texto", nome: "Texto", campos: [
      texto("indice_titulo", "Título do índice", 40, opcional),
      { id: "corpo", nome: "Texto do artigo", tipo: "rico", max: 300 },
    ],
  },
  {
    id: "chamada", nome: "Convite durante a leitura", campos: [
      texto("chamada_titulo", "Título da chamada", 90, opcional),
      texto("chamada_texto", "Texto da chamada", 240, { linhas: 3, ...opcional }),
      texto("chamada_botao", "Botão do WhatsApp", 40, opcional),
      texto("chamada_botao2", "Segundo botão", 40, opcional),
      { id: "chamada_destino2", nome: "Para onde o segundo botão leva", tipo: "link", ...opcional },
    ],
  },
  {
    id: "produtos", nome: "Cartões de produto", campos: [
      texto("produto_unidade", "Depois do preço de cada peça", 30, opcional),
      texto("produto_inteiro", "Depois do preço inteiro", 30, opcional),
      texto("produto_botao", "Botão de comprar", 40, { ajuda: "{preco} vira o preço do produto.", ...opcional }),
    ],
  },
  {
    id: "fim", nome: "Fim do artigo", campos: [
      texto("nota", "Nota de rodapé do texto", 400, { linhas: 3, ajuda: "{mes} é o mês de hoje.", ...opcional }),
      texto("compartilhar_botao", "Botão de compartilhar", 40, opcional),
      texto("copiar_botao", "Botão de copiar o link", 40, opcional),
      texto("leia_selo", "Selo do “continue lendo”", 30, opcional),
      texto("leia_titulo", "Título do “continue lendo”", 80, opcional),
      {
        id: "autor_foto", nome: "Foto de quem escreveu este artigo", tipo: "foto", proporcao: [1, 1], minimo: [144, 144],
        ajuda: "Só preencha se este artigo tem um autor próprio. O nome é o de “Quem escreveu”.", ...opcional,
      },
      texto("autor_rotulo", "Rótulo acima do nome", 30, opcional),
      texto("autor_texto", "Sobre quem escreveu este artigo", 400, { linhas: 4, ...opcional }),
    ],
  },
];
