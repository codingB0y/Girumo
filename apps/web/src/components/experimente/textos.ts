import "server-only";

import { DUVIDAS, TAMANHOS, reais, zap } from "@/components/home/conteudo";
import { IMPLANTACAO_CENTS, MENSAL_CENTS } from "@/lib/billing/instagram-preco";
import { PLAN_CATALOG } from "@/lib/billing/plan-catalog";
import { TRIAL_DAYS } from "@/lib/billing/trial";
import { POSTS_POR_GRUPO_DIA } from "@/lib/funnels/templates";
import { GROW_AHEAD_RATIO } from "@/lib/groups/grow-headroom";
import { DEFAULT_GROUP_CAPACITY, GROUP_FULL_RATIO } from "@/lib/links/resolve-click-target";
import type { Numeros } from "./contas";
import type { Plano } from "./planos";

/**
 * O que a página de `/lp3` diz. Preço, equipe, teste e tetos saem do código que os cumpre; onde a frase é a mesma da
 * `/lp2`, sai de `conteudo.ts`. `textos.test.ts` confere os números. Só o servidor lê este arquivo: o que muda com o toque
 * da visitante está em `contas.ts`.
 */

const [P, M, G] = TAMANHOS;
const [espacoP, espacoM, espacoG] = PLAN_CATALOG.map(({ limits }) => limits.uploads_mb / 1024);

export const NUMEROS: Numeros = {
  preco: { p: P.preco, m: M.preco, g: G.preco },
  espaco: { p: espacoP, m: espacoM, g: espacoG },
  instagramMes: MENSAL_CENTS / 100,
  instagramMontar: IMPLANTACAO_CENTS / 100,
  diasDeTeste: TRIAL_DAYS,
  diaDaCobranca: TRIAL_DAYS + 1,
  cabe: DEFAULT_GROUP_CAPACITY,
  abre: Math.ceil(DEFAULT_GROUP_CAPACITY * GROW_AHEAD_RATIO),
  teto: Math.ceil(DEFAULT_GROUP_CAPACITY * GROUP_FULL_RATIO),
  limites: { grupos: [3, 60], posts: [1, POSTS_POR_GRUPO_DIA], minutos: [1, 5] },
  zap: zap(""),
};

export const TITULO = "Girumo: escreva um post e veja ele sair em todos os seus grupos";
export const DESCRICAO = `Teste com o nome da sua loja: a Girumo posta pelo seu número, nos seus grupos de WhatsApp, e mostra quanto cada um vendeu. A partir de ${reais(P.preco)} por mês.`;
export const ALT_DA_IMAGEM =
  "Escreva um post. Veja ele sair em todos os seus grupos. Um celular com o post de exemplo marcado grupo por grupo.";

export const FAIXA = {
  preco: `A partir de ${reais(P.preco)} por mês, com ${TRIAL_DAYS} dias de teste`,
  origem: "Nasceu num atacado da região da 44, em Goiânia",
  numero: "No seu número de sempre",
  cancela: "Cancela no painel, sem multa",
} as const;

export const MENU = [
  ["#mao", "Calculadora"],
  ["#lotou", "Grupos"],
  ["#vendeu", "Vendas"],
  ["#veio", "Anúncio"],
  ["#planos", "Preços"],
  ["#duvidas", "Dúvidas"],
] as const;

export const PLANOS: readonly Plano[] = [
  { letra: "p", nome: P.nome, itens: P.itens },
  {
    letra: "m",
    nome: M.nome,
    itens: [
      "Tudo do P",
      M.itens[0],
      "Quanto cada campanha gastou, vendeu e voltou",
      M.itens[2],
      M.itens[3],
      M.itens[4],
      `${M.equipe} pessoas na equipe`,
    ],
  },
  {
    letra: "g",
    nome: G.nome,
    itens: [
      "Tudo do M",
      G.itens[0],
      "Pedido do Bling entra sozinho e avisa o Instagram e o Facebook da venda",
      "Lista de compradoras no seu Google Ads",
      G.itens[3],
      `${G.equipe} pessoas na equipe`,
    ],
  },
];

const respostaDe = (chave: (typeof DUVIDAS)[number]["chave"]) => DUVIDAS.find((d) => d.chave === chave)!;

/** Duas colunas no computador. A primeira nasce aberta. */
export const DUVIDAS_DA_PAGINA = [
  [
    {
      chave: "trocar-de-ferramenta",
      pergunta: respostaDe("trocar-de-ferramenta").pergunta,
      resposta:
        "Dá. Os grupos estão no seu WhatsApp, não na ferramenta. Você conecta o mesmo número, marca os grupos que a Girumo vai organizar e troca o link do anúncio e da bio. No teste, a outra pode continuar ligada. Só deixe uma de cada vez postando.",
    },
    respostaDe("numero-cair"),
    respostaDe("perder-grupos"),
    {
      chave: "um-celular",
      pergunta: "Só tenho um celular. Dá para usar?",
      resposta: "Dá. Pelo próprio celular, a Girumo te dá um código para digitar no WhatsApp.",
    },
  ],
  [
    respostaDe("privado"),
    respostaDe("bling"),
    respostaDe("outro-ramo"),
    respostaDe("cancelar"),
  ],
] as const;
