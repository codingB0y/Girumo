/**
 * A tela Palavras (Jornada G4): a leitura do JSON de `journey_words`, as linhas, o dinheiro que fecha no centavo, a
 * repartição da busca de graça e as três recomendações. Puro: a tela e a planilha importam daqui.
 */
import { z } from "zod";

import { celulaDoCsv } from "@/lib/chat/planilha";
import { dividirPorPalavra, NAO_INFORMADA, OUTRAS_PALAVRAS } from "@/lib/jornada/busca/dividir";
import { custo as reaisComCentavos, contagem as quantos, dinheiro } from "@/lib/resultados/anuncios-tela";
import { periodoDoAtalho, somarDias, type AtalhoDoPeriodo, type Periodo } from "@/lib/resultados/periodo-anuncios";

import { conferir, contagem, numero, type ModeloDeCredito } from "./relatorio";

/** Motivos de visita do Google sem palavra (`motivosSemPalavra`). */
export type SemPalavraPorMotivo = Record<"iphone" | "sem_palavra" | "link_repetido" | "esperando" | "nao_encontrado", number> & {
  /** Passou do teto de leitura: os números são o mínimo. */
  parcial?: true;
};

export type TipoDaPalavra = "anuncio" | "graca";

export type LinhaDePalavra = {
  id: string;
  nome: string;
  tipo: TipoDaPalavra;
  /** `demais`: as compradas que não couberam; `sem_palavra`: o gasto do Google que não é de nenhuma palavra. */
  resto: "demais" | "sem_palavra" | null;
  pagina: string | null;
  posicao: number | null;
  cliques: number | null;
  contatos: number | null;
  pedidos: number | null;
  vendido: number | null;
  /** Nulo para quem não tem `ads:manage`, na busca de graça e onde o Google não mandou custo. */
  gasto: number | null;
  retorno: number | null;
  estimado: boolean;
};

export type Recomendacao = { tipo: "verba" | "aparece" | "pagina"; titulo: string; texto: string };

export type ConexaoNaTela = { ligada: boolean; lidoAte: string | null };

/** Corpo de `GET /api/jornada/palavras`. */
export type RespostaDasPalavras = {
  periodo: Periodo;
  veGasto: boolean;
  google: ConexaoNaTela;
  busca: ConexaoNaTela;
  resumo: {
    paga: { vendido: number; pedidos: number; pagos: number; semPalavra: number };
    graca: { vendido: number; pedidos: number; pagos: number };
    posicao: { agora: number | null; antes: number | null };
  };
  linhas: LinhaDePalavra[];
  /** Quantas palavras existem, para o "mostrando N de M". */
  totais: { anuncio: number; graca: number };
  recomendacoes: Recomendacao[];
  semPalavra: SemPalavraPorMotivo;
};

const numeroOuNulo = numero.nullable();
const dia = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const paga = z.object({
  chave: z.string(), nome: z.string().nullable(), custo: numeroOuNulo, cliques: contagem.nullable(), contatos: contagem,
  pedidos: contagem, pagos: contagem, vendido: numero, pagina: z.string().nullable(), perdido: numeroOuNulo,
  posicaoDeGraca: numeroOuNulo,
});
const bancoSchema = z.object({
  gastoGoogle: numero,
  googleLidoAte: dia.nullable(),
  custoPalavras: numero,
  totalPagas: contagem,
  pagas: z.array(paga),
  demais: z.object({
    palavras: contagem, custo: numeroOuNulo, cliques: contagem.nullable(), contatos: contagem, pedidos: contagem, vendido: numero,
  }).nullable(),
  resumoPago: z.object({ pedidos: contagem, pagos: contagem, vendido: numero, semPalavra: contagem }),
  resumoGraca: z.object({ pedidos: contagem, pagos: contagem, vendido: numero }),
  totalGraca: contagem,
  graca: z.array(z.object({ chave: z.string(), nome: z.string(), cliques: contagem, posicao: numeroOuNulo, pagina: z.string() })),
  grupos: z.array(z.object({
    pagina: z.string(), dia, vendido: numero, pedidos: contagem, pagos: contagem, contatos: contagem,
    consultas: z.array(z.object({ consulta: z.string(), nome: z.string(), cliques: contagem })),
  })),
  posicao: z.object({ agora: numeroOuNulo, antes: numeroOuNulo }),
  buscaNoPeriodo: z.boolean(),
  buscaLidaAte: dia.nullable(),
});
export type PalavrasDoBanco = z.infer<typeof bancoSchema>;

export const lerPalavras = (bruto: unknown): PalavrasDoBanco => conferir(bancoSchema, bruto, "palavras");

/** O teto de linhas de cada tipo, o mesmo dos cortes. */
export const MAX_DE_LINHAS = 500;

const centavos = (v: number) => Math.round(v * 100);
const umaCasa = (v: number) => Math.round(v * 10) / 10;
const retornoDe = (vendido: number, gasto: number | null) => (gasto !== null && gasto > 0 ? Math.round((vendido / gasto) * 100) / 100 : null);
/** `""` = venda sem página de entrada guardada. */
const caminho = (pagina: string | null) => (!pagina ? null : pagina.slice(Math.max(pagina.indexOf("/"), 0)));

/**
 * Reparte os centavos do total entre as partes: cada uma leva o inteiro dela, e a sobra vai para os maiores restos. A
 * soma das partes é sempre o total arredondado, mesmo que cada uma arredonde para outro lado.
 */
export function emCentavos(valores: readonly number[]): number[] {
  const exatos = valores.map((v) => v * 100);
  const inteiros = exatos.map((v) => Math.floor(v + 1e-6));
  let sobra = Math.round(exatos.reduce((s, v) => s + v, 0)) - inteiros.reduce((s, v) => s + v, 0);
  const porResto = exatos.map((v, i) => [v - inteiros[i], i] as const).sort(([a, i], [b, j]) => b - a || i - j);
  for (const [, i] of porResto) {
    if (sobra <= 0) break;
    inteiros[i] += 1;
    sobra -= 1;
  }
  return inteiros;
}

type DeGraca = { nome: string; cliques: number; posicao: number | null; pagina: string | null; vendido: number; pedidos: number; contatos: number; entradas: Map<string, number> };

function linhasDeGraca(b: PalavrasDoBanco): LinhaDePalavra[] {
  const palavras = new Map<string, DeGraca>();
  const da = (chave: string, nome: string): DeGraca => {
    let p = palavras.get(chave);
    if (!p) palavras.set(chave, (p = { nome, cliques: 0, posicao: null, pagina: null, vendido: 0, pedidos: 0, contatos: 0, entradas: new Map() }));
    return p;
  };
  for (const g of b.graca) {
    const p = da(g.chave || OUTRAS_PALAVRAS, g.chave ? g.nome : OUTRAS_PALAVRAS);
    p.cliques += g.cliques;
    p.posicao = g.posicao;
    p.pagina = g.pagina;
  }
  for (const grupo of b.grupos) {
    const nomes = new Map(grupo.consultas.map((c) => [c.consulta, c.nome]));
    const partes = dividirPorPalavra(
      [{ pagina: grupo.pagina, dia: grupo.dia, valor: grupo.vendido }],
      // O banco já cortou a janela de 28 dias antes da venda: a véspera cai sempre dentro dela.
      grupo.consultas.map((c) => ({ pagina: grupo.pagina, dia: somarDias(grupo.dia, -1), consulta: c.consulta, cliques: c.cliques })),
    );
    for (const parte of partes) {
      const p = da(parte.palavra, nomes.get(parte.palavra) ?? parte.palavra);
      p.vendido += centavos(parte.valor);
      p.pedidos += parte.vendas * grupo.pedidos;
      p.contatos += parte.vendas * grupo.contatos;
      p.entradas.set(grupo.pagina, (p.entradas.get(grupo.pagina) ?? 0) + parte.vendas);
    }
  }
  return [...palavras.entries()].map(([chave, p]) => ({
    id: `graca:${chave}`,
    nome: p.nome,
    tipo: "graca" as const,
    resto: null,
    pagina: caminho([...p.entradas].sort((x, y) => y[1] - x[1])[0]?.[0] ?? p.pagina),
    posicao: chave === OUTRAS_PALAVRAS || chave === NAO_INFORMADA || p.posicao === null ? null : umaCasa(p.posicao),
    cliques: chave === NAO_INFORMADA ? null : p.cliques,
    contatos: Math.round(p.contatos),
    pedidos: Math.round(p.pedidos),
    vendido: p.vendido / 100,
    gasto: null,
    retorno: null,
    estimado: true,
  }));
}

const ordem = (a: LinhaDePalavra, b: LinhaDePalavra) =>
  (b.vendido ?? 0) - (a.vendido ?? 0) || (b.gasto ?? 0) - (a.gasto ?? 0) || (b.cliques ?? 0) - (a.cliques ?? 0) || a.id.localeCompare(b.id);

/** Nada com menos de 3 vendas (pagas) vira recomendação. */
const MIN_VENDAS = 3;
/** "Mais de 20% das buscas perdidas por falta de verba." */
const PERDA_MINIMA = 20;

export type Candidata = {
  nome: string; gasto: number | null; vendido: number; pagos: number; perdido: number | null; posicaoDeGraca: number | null;
};

/**
 * As três recomendações, por regra fixa, cada uma com o número que a sustenta. `media` é o retorno da loja na busca paga
 * (vendido ÷ gasto). `buscaLida`: a busca de graça está ligada e tem dia lido no período; sem isso, "não apareceu" não
 * quer dizer nada.
 */
export function recomendar(candidatas: readonly Candidata[], media: number | null, buscaLida: boolean): Recomendacao[] {
  const comVenda = candidatas.filter((c) => c.pagos >= MIN_VENDAS);
  const maior = (lista: Candidata[], por: (c: Candidata) => number) =>
    [...lista].sort((a, b) => por(b) - por(a) || a.nome.localeCompare(b.nome))[0];
  const saida: Recomendacao[] = [];

  const verba = maior(
    comVenda.filter((c) => media !== null && c.gasto !== null && c.gasto > 0 && c.vendido / c.gasto > media * 1.001
      && c.perdido !== null && umaCasa(c.perdido) > PERDA_MINIMA),
    (c) => c.vendido,
  );
  if (verba) {
    const retorno = (verba.vendido / verba.gasto!).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    saida.push({
      tipo: "verba",
      titulo: "Vende bem e a verba acaba cedo",
      texto: `“${verba.nome}” voltou ${retorno} vezes, e a campanha dela perdeu ${umaCasa(verba.perdido!).toLocaleString("pt-BR")}% das buscas por falta de verba. Cabe mais verba aqui.`,
    });
  }

  if (!buscaLida) return saida;

  const aparece = maior(
    comVenda.filter((c) => c.gasto !== null && c.gasto > 0 && c.posicaoDeGraca !== null && umaCasa(c.posicaoDeGraca) <= 3),
    (c) => c.gasto!,
  );
  if (aparece) {
    saida.push({
      tipo: "aparece",
      titulo: "Você paga e já aparece de graça",
      texto: `Em “${aparece.nome}” você é o ${Math.round(aparece.posicaoDeGraca!)}º de graça e gastou ${reaisComCentavos(aparece.gasto!)} no anúncio. Teste baixar esse valor por 14 dias.`,
    });
  }

  const falta = maior(comVenda.filter((c) => c.posicaoDeGraca === null || Math.round(c.posicaoDeGraca) > 10), (c) => c.vendido);
  if (falta) {
    const onde = falta.posicaoDeGraca === null
      ? "De graça ela não apareceu no período."
      : `De graça você está em ${Math.round(falta.posicaoDeGraca)}º.`;
    saida.push({
      tipo: "pagina",
      titulo: "Vende no anúncio e não tem página",
      texto: `“${falta.nome}” trouxe ${quantos(falta.pagos, "pedido", "pedidos")} pagando. ${onde} Vale um texto no blog.`,
    });
  }
  return saida;
}

export type OpcoesDaTela = {
  periodo: Periodo;
  veGasto: boolean;
  googleLigado: boolean;
  buscaLigada: boolean;
  semPalavra: SemPalavraPorMotivo;
};

export function montarPalavras(b: PalavrasDoBanco, o: OpcoesDaTela): RespostaDasPalavras {
  // O custo das palavras mostradas e o das demais fecham, no centavo, no total delas; o resto do Google fecha a conta.
  const comCusto = b.pagas.filter((p) => p.custo !== null);
  const custoDasDemais = b.demais?.custo ?? null;
  const partes = emCentavos([...comCusto.map((p) => p.custo!), ...(custoDasDemais === null ? [] : [custoDasDemais])]);
  const gastoDe = new Map(comCusto.map((p, i) => [p.chave, partes[i] / 100]));
  const gastoDasDemais = custoDasDemais === null ? null : partes[comCusto.length] / 100;
  const semPalavraEmCentavos = centavos(b.gastoGoogle) - partes.reduce((s, v) => s + v, 0);

  const anuncio: LinhaDePalavra[] = b.pagas.map((p) => {
    const gasto = gastoDe.get(p.chave) ?? null;
    return {
      id: `anuncio:${p.chave}`, nome: p.nome ?? p.chave, tipo: "anuncio", resto: null, pagina: caminho(p.pagina), posicao: null,
      cliques: p.cliques, contatos: p.contatos, pedidos: p.pedidos, vendido: p.vendido, gasto, retorno: retornoDe(p.vendido, gasto),
      estimado: false,
    };
  });
  const restos: LinhaDePalavra[] = [];
  if (b.demais) {
    restos.push({
      id: "resto:demais", nome: `outras ${b.demais.palavras.toLocaleString("pt-BR")} palavras do anúncio`, tipo: "anuncio",
      resto: "demais", pagina: null, posicao: null, cliques: b.demais.cliques, contatos: b.demais.contatos,
      pedidos: b.demais.pedidos, vendido: b.demais.vendido, gasto: gastoDasDemais,
      retorno: retornoDe(b.demais.vendido, gastoDasDemais), estimado: false,
    });
  }
  if (semPalavraEmCentavos !== 0) {
    restos.push({
      id: "resto:sem_palavra", nome: "sem palavra (outras campanhas)", tipo: "anuncio", resto: "sem_palavra", pagina: null,
      posicao: null, cliques: null, contatos: null, pedidos: null, vendido: null, gasto: semPalavraEmCentavos / 100,
      retorno: null, estimado: false,
    });
  }
  const graca = linhasDeGraca(b)
    .filter((l) => (l.cliques ?? 0) > 0 || (l.pedidos ?? 0) > 0 || (l.contatos ?? 0) > 0 || (l.vendido ?? 0) > 0)
    .sort(ordem);
  let linhas = [...[...anuncio, ...graca.slice(0, MAX_DE_LINHAS)].sort(ordem), ...restos];

  const busca = { ligada: o.buscaLigada, lidoAte: b.buscaLidaAte };
  // Sem arredondar: a palavra que é a própria média não está acima dela.
  const media = b.gastoGoogle > 0 ? b.resumoPago.vendido / b.gastoGoogle : null;
  let recomendacoes = recomendar(
    b.pagas.map((p) => ({
      nome: p.nome ?? p.chave, gasto: gastoDe.get(p.chave) ?? null, vendido: p.vendido, pagos: p.pagos, perdido: p.perdido,
      posicaoDeGraca: p.posicaoDeGraca,
    })),
    media,
    o.buscaLigada && b.buscaNoPeriodo,
  );

  // Gasto é dado de caixa: sem `ads:manage` nada que o cite sai do servidor.
  if (!o.veGasto) {
    linhas = linhas
      .filter((l) => l.resto !== "sem_palavra" && !(l.tipo === "anuncio" && l.resto === null && !l.cliques && !l.pedidos && !l.contatos))
      // Reordena sem o gasto: senão a ordem das empatadas em venda diria quem gastou mais.
      .map((l) => ({ ...l, gasto: null, retorno: null, nome: l.resto === "demais" ? "outras palavras do anúncio" : l.nome }));
    linhas = [...linhas.filter((l) => l.resto === null).sort(ordem), ...linhas.filter((l) => l.resto !== null)];
    recomendacoes = recomendacoes.filter((r) => r.tipo === "pagina");
  }

  return {
    periodo: o.periodo,
    veGasto: o.veGasto,
    google: { ligada: o.googleLigado, lidoAte: b.googleLidoAte },
    busca,
    resumo: {
      paga: b.resumoPago,
      graca: b.resumoGraca,
      posicao: {
        agora: b.posicao.agora === null ? null : umaCasa(b.posicao.agora),
        antes: b.posicao.antes === null ? null : umaCasa(b.posicao.antes),
      },
    },
    linhas,
    // Sem o gasto, a contagem não pode dizer quantas palavras só têm custo.
    totais: {
      anuncio: o.veGasto ? b.totalPagas : linhas.filter((l) => l.tipo === "anuncio" && l.resto === null).length,
      graca: Math.max(b.totalGraca, graca.length),
    },
    recomendacoes,
    semPalavra: o.semPalavra,
  };
}

export const FILTROS_DE_TIPO = ["todas", "anuncio", "graca"] as const;
export type FiltroDeTipo = (typeof FILTROS_DE_TIPO)[number];

export const linhasDoTipo = (linhas: readonly LinhaDePalavra[], tipo: FiltroDeTipo): LinhaDePalavra[] =>
  linhas.filter((l) => tipo === "todas" || l.tipo === tipo);

export const NOME_DO_TIPO_DE_PALAVRA: Record<TipoDaPalavra, string> = { anuncio: "No anúncio", graca: "De graça" };

/** As células de uma linha, com o arredondamento da tela: a planilha usa as mesmas. */
export function celulas(l: LinhaDePalavra): { posicao: string; cliques: string; contatos: string; vendido: string; gasto: string; retorno: string } {
  const aprox = l.estimado ? "≈ " : "";
  const n = (v: number | null) => (v === null ? "–" : v.toLocaleString("pt-BR"));
  return {
    posicao: l.posicao === null ? "–" : l.posicao.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
    cliques: n(l.cliques),
    contatos: l.contatos === null ? "–" : `${aprox}${n(l.contatos)}`,
    vendido: l.vendido === null ? "–" : `${aprox}${dinheiro(l.vendido)}`,
    gasto: l.gasto === null ? "–" : reaisComCentavos(l.gasto),
    retorno: l.retorno === null ? "–" : `${l.retorno.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}×`,
  };
}

/** CSV no molde da planilha dos cortes (BOM, `;`, CRLF, célula que não vira fórmula). */
export function csvDasPalavras(linhas: readonly LinhaDePalavra[], comGasto: boolean): string {
  const titulos = ["Palavra", "Entrou por", "Tipo", "Posição", "Cliques", "Contatos", "Vendido", ...(comGasto ? ["Gasto", "Retorno"] : [])];
  const corpo = linhas.map((l) => {
    const c = celulas(l);
    return [
      l.nome, l.pagina ?? "", NOME_DO_TIPO_DE_PALAVRA[l.tipo], c.posicao, c.cliques, c.contatos, c.vendido,
      ...(comGasto ? [c.gasto, c.retorno] : []),
    ];
  });
  return `\uFEFF${[titulos, ...corpo].map((l) => l.map(celulaDoCsv).join(";")).join("\r\n")}\r\n`;
}

/** O endereço dos dados e o da planilha: os mesmos filtros. */
export const consultaDasPalavras = (atalho: AtalhoDoPeriodo, credito: ModeloDeCredito, agora: Date): string => {
  const { de, ate } = periodoDoAtalho(atalho, agora);
  return new URLSearchParams({ de, ate, credito }).toString();
};

export function ehRespostaDasPalavras(v: unknown): v is RespostaDasPalavras {
  const r = v as Partial<RespostaDasPalavras> | null;
  return !!r && Array.isArray(r.linhas) && Array.isArray(r.recomendacoes) && !!r.resumo && !!r.google && !!r.busca
    && !!r.periodo && !!r.totais && !!r.semPalavra;
}

const MOTIVOS: [Exclude<keyof SemPalavraPorMotivo, "parcial">, string][] = [
  ["iphone", "de iPhone, que o Google não identifica"],
  ["link_repetido", "de link repetido"],
  ["esperando", "de hoje ou ontem, que o Google só entrega no dia seguinte"],
  ["sem_palavra", "de campanha que não compra palavra"],
  ["nao_encontrado", "que o Google não reconheceu"],
];

/** A linha discreta do que ficou sem palavra, com a contagem de cada motivo. `null` = nada faltando. */
export function notaDoQueFalta(s: SemPalavraPorMotivo): string | null {
  const partes = MOTIVOS.filter(([m]) => s[m] > 0).map(([m, texto]) => `${s[m].toLocaleString("pt-BR")} ${texto}`);
  const total = MOTIVOS.reduce((soma, [m]) => soma + s[m], 0);
  if (total === 0) return null;
  const frase = `${quantos(total, "visita do Google ficou sem palavra", "visitas do Google ficaram sem palavra")}: ${partes.join("; ")}.`;
  return s.parcial ? `Pelo menos ${frase}` : frase;
}
