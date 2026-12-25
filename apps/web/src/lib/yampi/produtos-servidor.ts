import "server-only";

import {
  andarCursorDosAvisos, gravarAndamentoDosProdutos, gravarBrinde, listarAvisosDePedido, pegarTravaDosProdutos, pegarVezDoBrinde,
  soltarTravaDosProdutos,
} from "@/lib/stores/store-product-sync";
import { baixarEstoqueDoProduto, desativarProdutosNaoVistos, gravarProdutos, lerProdutoDoBrinde, lerSlugsDosProdutos } from "@/lib/stores/store-products";

import { yampiGet } from "./api";
import { LIMITE_DE_BRINDES, type DepsDoBrinde } from "./brinde";
import { conexaoYampiAtiva } from "./conexao";
import { ITENS_POR_PAGINA, type DepsDeProdutos } from "./produtos";

/** As dependências de verdade da atualização. A loja ter o site ligado é conferido por quem chama. */
export const depsDeProdutos: DepsDeProdutos = {
  agora: () => Date.now(),
  conexao: conexaoYampiAtiva,
  buscarPagina: (conexao, page) =>
    yampiGet(conexao, "/catalog/products", { include: "skus,images,categories", limit: ITENS_POR_PAGINA, page }),
  pegarTrava: pegarTravaDosProdutos,
  gravarAndamento: gravarAndamentoDosProdutos,
  soltarTrava: soltarTravaDosProdutos,
  slugs: lerSlugsDosProdutos,
  gravar: gravarProdutos,
  desativarNaoVistos: desativarProdutosNaoVistos,
  avisosDePedido: listarAvisosDePedido,
  baixarEstoque: baixarEstoqueDoProduto,
  andarCursorDosAvisos,
};

export const depsDoBrinde: DepsDoBrinde = {
  agora: () => Date.now(),
  conexao: conexaoYampiAtiva,
  pegarVez: pegarVezDoBrinde,
  buscar: (conexao) => yampiGet(conexao, "/pricing/freebies", { limit: LIMITE_DE_BRINDES }),
  produto: lerProdutoDoBrinde,
  gravar: gravarBrinde,
};
