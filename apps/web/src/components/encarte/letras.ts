/**
 * A letra de cartaz da página: cada linha enche a largura da célula, e quem estica é o eixo de largura da Anybody (50% a 150%).
 * As medidas moram aqui, e não no navegador, para o título já sair do servidor no tamanho certo.
 */

/** Altura da maiúscula em relação ao corpo. */
export const CAIXA = 0.675;

type Pontas = readonly [estreita: number, larga: number];

/**
 * Em `em`, a 50% e a 150% de largura: avanço, folga à esquerda e folga à direita. Lidos do arquivo da fonte; o
 * `src/fonts/README.md` diz como. Letra que não está aqui não está no arquivo.
 */
const LETRAS: Readonly<Record<string, readonly [number, number, number, number, number, number]>> = {
  " ": [0.1, 0.425, 0, 0, 0.1, 0.425],
  ",": [0.206, 0.494, 0.006, 0.033, 0.0205, 0.143],
  "0": [0.3725, 0.971, 0.006, 0.046, 0.0045, 0.07],
  "1": [0.3275, 0.941, 0.006, 0.044, 0.0065, 0.045],
  "2": [0.3715, 1.005, 0.006, 0.062, 0.0065, 0.068],
  "3": [0.366, 1.001, 0.006, 0.053, 0.006, 0.057],
  "4": [0.4015, 0.955, 0.006, 0.036, 0.0065, 0.044],
  "5": [0.366, 0.989, 0.006, 0.045, 0.006, 0.07],
  "6": [0.3655, 1.003, 0.006, 0.043, 0.0065, 0.07],
  "7": [0.322, 0.903, 0.007, 0.013, 0.005, 0.015],
  "8": [0.3665, 0.984, 0.006, 0.059, 0.0065, 0.063],
  "9": [0.3655, 1.009, 0.006, 0.063, 0.0065, 0.054],
  "?": [0.3905, 1.009, 0.006, 0.057, 0.0065, 0.062],
  A: [0.38, 1.195, 0.005, 0.0495, 0.005, 0.0475],
  B: [0.372, 1.097, 0.006, 0.07, 0.006, 0.081],
  C: [0.3705, 1.084, 0.007, 0.026, 0.0055, 0.055],
  D: [0.3705, 1.085, 0.006, 0.07, 0.0055, 0.044],
  E: [0.251, 0.962, 0.006, 0.06, 0.005, 0.073],
  G: [0.3725, 1.134, 0.006, 0.04, 0.006, 0.098],
  H: [0.3715, 1.128, 0.006, 0.07, 0.0065, 0.098],
  I: [0.187, 0.513, 0.006, 0.112, 0.006, 0.121],
  K: [0.383, 1.025, 0.006, 0.07, 0.004, 0.012],
  L: [0.254, 0.853, 0.006, 0.07, 0.007, 0.056],
  M: [0.6045, 1.408, 0.006, 0.07, 0.0055, 0.097],
  N: [0.4805, 1.258, 0.006, 0.07, 0.0065, 0.098],
  O: [0.3685, 1.13, 0.006, 0.04, 0.0055, 0.043],
  P: [0.3725, 1.033, 0.006, 0.07, 0.0055, 0.044],
  Q: [0.3685, 1.13, 0.006, 0.04, 0.0055, 0.043],
  R: [0.376, 1.0735, 0.006, 0.07, 0, 0.05],
  S: [0.375, 1.1, 0.006, 0.048, 0.006, 0.07],
  T: [0.3105, 1.069, 0.006, 0.063, 0.0065, 0.064],
  U: [0.3725, 1.137, 0.007, 0.066, 0.0055, 0.079],
  V: [0.386, 1.116, 0.006, 0.041, 0.005, 0.046],
  Z: [0.2545, 0.998, 0.007, 0.05, 0.0065, 0.077],
  "×": [0.2705, 0.429, 0.006, 0.027, 0.0065, 0.003],
  "“": [0.273, 0.558, 0.006, 0.029, 0, 0.014],
  "”": [0.273, 0.558, 0.002, 0.045, 0.006, 0],
};

/** Quanto a fonte aproxima (ou afasta) duas letras vizinhas, nas mesmas duas pontas. */
const PARES: Readonly<Record<string, Pontas>> = {
  "74": [-0.03, -0.05],
  AB: [-0.002, -0.0095],
  AC: [-0.009, -0.07],
  AD: [-0.002, -0.0095],
  AN: [-0.002, -0.0095],
  AR: [-0.002, -0.0095],
  AS: [-0.007, -0.06],
  AT: [-0.039, -0.19],
  CA: [-0.004, -0.11],
  DA: [-0.004, -0.11],
  IA: [-0.004, -0.0295],
  IT: [0.001, 0.001],
  LO: [-0.002, 0.0005],
  LT: [-0.06, -0.22],
  MA: [-0.004, -0.0295],
  NA: [-0.004, -0.0295],
  NT: [0.001, 0.001],
  OT: [-0.002, -0.0595],
  "P,": [0, -0.1],
  RA: [0, -0.045],
  RC: [0, -0.03],
  RE: [0, -0.02],
  RG: [0, -0.03],
  RI: [0, -0.02],
  RO: [0, -0.03],
  ST: [-0.002, -0.04],
  "T ": [0, -0.06],
  TA: [-0.036, -0.18],
  TO: [0, -0.03],
  UA: [-0.006, -0.089],
  VO: [-0.006, -0.06],
};

/** Largura da linha de tinta a tinta e as folgas que sobram fora dela, nas duas pontas do eixo, em `em`. */
export interface Tinta {
  largura: Pontas;
  esquerda: Pontas;
  direita: Pontas;
}

export function tinta(texto: string): Tinta {
  const letras = [...texto.toUpperCase()];
  const medidas = letras.map((letra) => {
    const medida = LETRAS[letra];
    if (!medida) throw new Error(`A letra de cartaz não tem "${letra}" (em "${texto}").`);
    return medida;
  });
  const primeira = medidas[0];
  const ultima = medidas[medidas.length - 1];
  const largura = (ponta: 0 | 1) =>
    medidas.reduce((soma, medida) => soma + medida[ponta], 0) +
    letras.slice(1).reduce((soma, letra, i) => soma + (PARES[letras[i] + letra]?.[ponta] ?? 0), 0) -
    primeira[2 + ponta] -
    ultima[4 + ponta];
  return { largura: [largura(0), largura(1)], esquerda: [primeira[2], primeira[3]], direita: [ultima[4], ultima[5]] };
}

export interface Veste {
  /** Corpo da letra, na mesma unidade da largura pedida. */
  corpo: number;
  /** Largura da letra, em %. */
  eixo: number;
  /** Folga à esquerda e à direita da tinta, em `em`. */
  esquerda: number;
  direita: number;
}

/**
 * Estica a linha até a largura pedida, perto do corpo pedido. O navegador guarda o eixo em passos de 0,25%, e quem acerta o
 * resto é o corpo; ele também cede quando o eixo chega a uma das pontas.
 */
export function veste({ largura: [estreita, larga], esquerda, direita }: Tinta, largura: number, corpo: number): Veste {
  const pedido = 50 + (100 * (largura / corpo - estreita)) / (larga - estreita);
  const eixo = Math.min(150, Math.max(50, Math.round(pedido * 4) / 4));
  const t = (eixo - 50) / 100;
  const entre = ([a, b]: Pontas) => a + (b - a) * t;
  return { corpo: largura / entre([estreita, larga]), eixo, esquerda: entre(esquerda), direita: entre(direita) };
}

/** O número da contracapa. Um algarismo só não enche a célula nem na letra mais larga: fica na altura pedida, no meio. */
export function vesteNumero(n: number, altura: number): Veste {
  const medida = tinta(String(n));
  const corpo = altura / CAIXA;
  const cabe = Math.min(100, medida.largura[1] * corpo);
  const vestido = veste(medida, cabe, corpo);
  return { ...vestido, esquerda: vestido.esquerda - (100 - cabe) / 2 / vestido.corpo };
}

const casas = (n: number, quantas: number) => Number(n.toFixed(quantas));

/** As variáveis que o CSS da letra lê, com o corpo em % da largura da célula. `sufixo` separa a medida de cada janela. */
export function emCss({ corpo, eixo, esquerda, direita }: Veste, sufixo = ""): Record<string, string | number> {
  return {
    [`--k${sufixo}`]: casas(corpo, 3),
    [`--s${sufixo}`]: `${eixo}%`,
    [`--e${sufixo}`]: casas(esquerda, 4),
    [`--d${sufixo}`]: casas(direita, 4),
  };
}

/** As sete palavras da manchete, na ordem em que aparecem. */
export const MANCHETE = { n1: "1", w1: "post", n2: "50", w2: "grupos", n3: "0", w3: "copia", w4: "e cola" } as const;
export type PalavraDaManchete = keyof typeof MANCHETE;

const TINTAS = Object.fromEntries(Object.entries(MANCHETE).map(([k, texto]) => [k, tinta(texto)])) as Record<PalavraDaManchete, Tinta>;

/** Vão entre as colunas e entre as linhas da manchete, em % da largura. */
export const VAO = { coluna: 2.87, linha: 2.58 } as const;

/**
 * Veste a manchete: a coluna dos números e a das palavras têm a mesma largura nas três filas. `altura` é a altura livre, em %
 * da largura; sem ela (letras em pé, no celular) as filas saem quase do mesmo tamanho. Tudo em % da largura.
 */
export function vesteManchete(altura?: number): Record<PalavraDaManchete, Veste> {
  const util = 100 - VAO.coluna;
  const [num, pal] = [TINTAS.n2.largura, TINTAS.w2.largura];
  /** Fila do meio com as letras o mais estreitas possível: é a que tem mais letra para a mesma largura. */
  const teto = (util / (num[0] + pal[0])) * CAIXA;
  let meio = teto * 0.92;
  let pontas = teto * 1.07;
  if (altura !== undefined) {
    const livre = altura - 2 * VAO.linha;
    meio = Math.min(teto, livre * 0.36);
    pontas = (livre - meio) / 2;
  }
  const corpoDoMeio = meio / CAIXA;
  const t = Math.max(0, (util / corpoDoMeio - num[0] - pal[0]) / (num[1] + pal[1] - num[0] - pal[0]));
  const larguraDosNumeros = (num[0] + (num[1] - num[0]) * t) * corpoDoMeio;
  const larguraDasPalavras = util - larguraDosNumeros;
  const grande = pontas / CAIXA;
  const metade = (pontas - VAO.linha) / 2 / CAIXA;
  return {
    n1: veste(TINTAS.n1, larguraDosNumeros, grande),
    w1: veste(TINTAS.w1, larguraDasPalavras, grande),
    n2: veste(TINTAS.n2, larguraDosNumeros, corpoDoMeio),
    w2: veste(TINTAS.w2, larguraDasPalavras, corpoDoMeio),
    n3: veste(TINTAS.n3, larguraDosNumeros, grande),
    w3: veste(TINTAS.w3, larguraDasPalavras, metade),
    w4: veste(TINTAS.w4, larguraDasPalavras, metade),
  };
}
