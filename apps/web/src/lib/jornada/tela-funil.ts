/**
 * Regras puras da aba Funil de Resultados (Jornada T2): o que vai na URL, os textos, as porcentagens e o que cada
 * tabela mostra. Sem React e sem o relógio do navegador (quem chama passa o "agora").
 */
import { contagem, custo, dinheiro, inteiro, porcentagem } from "@/lib/resultados/anuncios-tela";
import { ATALHOS, diasEntre, periodoDoAtalho, somarDias, type AtalhoDoPeriodo, type Periodo } from "@/lib/resultados/periodo-anuncios";

import { FUNIS_PRONTOS, type QuandoDaFaixa } from "./funis";
import type {
  ConversasNoPeriodo, Corte, LinhaDoCorte, ModeloDeCredito, RelatorioDaJornada, RespostaDoRelatorio,
  RespostaDosCortes, TipoNoRelatorio,
} from "./relatorio";
import { notaDoGasto, retornoDosAnuncios } from "./retorno";
import type { ChaveDoFunil } from "./tipos";

// ── URL ────────────────────────────────────────────────────────────────────

/** `funil` fica fora: a escolha de cima já é o corte por funil. */
export const CORTES_DA_TELA = ["origem", "pagina", "campanha", "palavra", "produto"] as const satisfies readonly Corte[];
export type CorteDaTela = (typeof CORTES_DA_TELA)[number];

export const ROTULO_DO_CORTE: Record<CorteDaTela, string> = {
  origem: "Origem", pagina: "Página", campanha: "Campanha", palavra: "Palavra", produto: "Produto",
};
export const ROTULO_DO_CREDITO: Record<ModeloDeCredito, string> = {
  ultimo: "Último clique", primeiro: "Primeiro clique",
};
export const NOTA_DO_CREDITO: Record<ModeloDeCredito, string> = {
  ultimo: "A venda vai para o último lugar por onde a pessoa chegou antes de comprar.",
  primeiro: "A venda vai para o primeiro lugar por onde a pessoa conheceu a loja.",
};

export type FiltrosDoFunil = {
  atalho: AtalhoDoPeriodo; credito: ModeloDeCredito; funil: ChaveDoFunil; por: CorteDaTela;
};
export const FILTROS_PADRAO: FiltrosDoFunil = { atalho: "30d", credito: "ultimo", funil: "todos", por: "origem" };

const um = <T extends string>(valores: readonly T[], v: string | null, padrao: T): T =>
  valores.find((x) => x === v) ?? padrao;

const ehFunil = (v: string): v is ChaveDoFunil =>
  FUNIS_PRONTOS.some((f) => f.chave === v) || /^f_[a-z0-9_-]{1,40}$/.test(v);

export function lerFiltros(busca: { get(nome: string): string | null }): FiltrosDoFunil {
  const funil = busca.get("funil") ?? "";
  return {
    atalho: um(ATALHOS, busca.get("periodo"), FILTROS_PADRAO.atalho),
    credito: um(["ultimo", "primeiro"] as const, busca.get("credito"), FILTROS_PADRAO.credito),
    funil: ehFunil(funil) ? funil : FILTROS_PADRAO.funil,
    por: um(CORTES_DA_TELA, busca.get("por"), FILTROS_PADRAO.por),
  };
}

export function enderecoDosFiltros(f: FiltrosDoFunil): string {
  const busca = new URLSearchParams();
  if (f.atalho !== FILTROS_PADRAO.atalho) busca.set("periodo", f.atalho);
  if (f.credito !== FILTROS_PADRAO.credito) busca.set("credito", f.credito);
  if (f.funil !== FILTROS_PADRAO.funil) busca.set("funil", f.funil);
  if (f.por !== FILTROS_PADRAO.por) busca.set("por", f.por);
  const q = busca.toString();
  return q ? `/painel/resultados?${q}` : "/painel/resultados";
}

/** Parte da URL de agora, não da que a tela desenhou: dois toques seguidos não se apagam. */
export const enderecoComMudanca = (busca: string, muda: Partial<FiltrosDoFunil>): string =>
  enderecoDosFiltros({ ...lerFiltros(new URLSearchParams(busca)), ...muda });

export function consultaDoRelatorio(f: FiltrosDoFunil, agora: Date): string {
  const { de, ate } = periodoDoAtalho(f.atalho, agora);
  return new URLSearchParams({ de, ate, funil: f.funil, credito: f.credito }).toString();
}

export const consultaDosCortes = (f: FiltrosDoFunil, agora: Date): string =>
  `${consultaDoRelatorio(f, agora)}&por=${f.por}`;

export const enderecoDaPlanilha = (f: FiltrosDoFunil, agora: Date): string =>
  `/api/jornada/planilha?${consultaDosCortes(f, agora)}`;

// ── Respostas ──────────────────────────────────────────────────────────────

const objeto = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function ehRespostaDoRelatorio(v: unknown): v is RespostaDoRelatorio {
  if (!objeto(v) || !objeto(v.periodo) || !objeto(v.relatorio)) return false;
  const r = v.relatorio;
  return (
    typeof v.periodo.de === "string" && typeof v.periodo.ate === "string" && typeof r.vendido === "number" &&
    objeto(r.anterior) && objeto(r.certeza) && objeto(r.doFunil) &&
    [r.tipos, r.dias, r.funis, r.faixas].every(Array.isArray)
  );
}

export function ehRespostaDosCortes(v: unknown): v is RespostaDosCortes {
  return objeto(v) && Array.isArray(v.linhas) && typeof v.total === "number" && typeof v.por === "string";
}

// ── Contas ─────────────────────────────────────────────────────────────────

/** Abaixo disto uma porcentagem engana: vai o número. */
/**
 * A mensagem da rota que diz à lojista o que fazer: funil apagado (400), pedidos demais (429) e consulta demorada (503).
 * O resto fica com o texto genérico da tela.
 */
export function mensagemDoErro(status: number, corpo: unknown): string | null {
  const erro = (corpo as { error?: unknown } | null)?.error;
  return [400, 429, 503].includes(status) && typeof erro === "string" ? erro : null;
}

export const MINIMO_PARA_PORCENTAGEM = 20;

/** "34%", "2,5%" ou "5 de 19". Sem base: `null`. */
export function fatia(parte: number, todo: number): string | null {
  if (!(todo > 0)) return null;
  return todo < MINIMO_PARA_PORCENTAGEM ? `${inteiro(parte)} de ${inteiro(todo)}` : porcentagem(parte, todo);
}

export function passagem(pessoas: number, antes: number | null): string | null {
  const f = antes === null ? null : fatia(pessoas, antes);
  return f === null ? null : `${f} seguiram`;
}

const PISO_DA_FAIXA = 12;

export function larguraDaFaixa(pessoas: number, primeira: number): number {
  if (!(primeira > 0)) return PISO_DA_FAIXA;
  return Math.min(100, Math.max(PISO_DA_FAIXA, (pessoas / primeira) * 100));
}

export function custoPorPessoa(gasto: number | null, pessoas: number): string | null {
  return gasto !== null && gasto > 0 && pessoas > 0 ? custo(gasto / pessoas) : null;
}

/** O divisor é sempre gente: cada faixa conta pessoas. */
export const ROTULO_DO_CUSTO: Record<QuandoDaFaixa, string> = {
  visita: "por visitante", interesse: "por pessoa interessada", clique: "por pessoa que tocou",
  produto: "por pessoa que viu produto", sacola: "por pessoa com sacola", checkout: "por pessoa no pagamento",
  form: "por pessoa que respondeu", chat: "por pessoa que conversou", whatsapp: "por pessoa que chamou",
  conversa: "por pessoa que conversou", grupo: "por pessoa que foi ao grupo", contato: "por contato",
  grupo_entrada: "por pessoa no grupo", pedido: "por pessoa que pediu", pago: "por pessoa que pagou",
};

const DICA: Record<QuandoDaFaixa, string> = {
  visita: "Abriram a página e saíram sem dar o passo seguinte.",
  interesse: "Viram e se interessaram, mas saíram sem deixar contato. Vale testar o texto do botão nessa página.",
  clique: "Tocaram num botão da bio e saíram sem deixar contato.",
  produto: "Olharam o produto e pararam ali.",
  sacola: "Montaram a sacola e não foram pagar. Costuma ser o frete.",
  checkout: "Chegaram ao pagamento e não terminaram.",
  form: "Terminaram o quiz e não deixaram o WhatsApp. Vale testar a frase da última tela.",
  chat: "Conversaram com o chat e não foram para o WhatsApp.",
  whatsapp: "Chamaram no WhatsApp e ainda não têm pedido.",
  conversa: "Conversaram e ainda não têm pedido.",
  grupo: "Saíram para o grupo e não apareceram lá. Costuma ser grupo cheio ou convite vencido.",
  contato: "Deixaram contato e pararam aí. Dá para falar com elas.",
  grupo_entrada: "Estão no grupo e ainda não compraram. É quem vê a próxima postagem.",
  pedido: "Pedido aberto e ainda sem pagamento.",
  pago: "",
};

export function dicaDeQuemParou(quando: QuandoDaFaixa, seguinte: QuandoDaFaixa): string {
  if (quando === "whatsapp" && seguinte === "contato") {
    return "Tocaram no botão e não viraram contato: a mensagem pode não ter sido mandada.";
  }
  return DICA[quando];
}

export type Comparacao = { texto: string; tom: "alta" | "queda" | "neutro" };

export function comparacaoDoVendido(vendido: number, anterior: { vendido: number; pagos: number }): Comparacao {
  if (!(anterior.vendido > 0)) return { texto: "Sem venda no período anterior", tom: "neutro" };
  if (anterior.pagos < MINIMO_PARA_PORCENTAGEM) {
    const pedidos = contagem(anterior.pagos, "pedido", "pedidos");
    return { texto: `No período anterior: ${dinheiro(anterior.vendido)} (${pedidos})`, tom: "neutro" };
  }
  const mudou = Math.round(((vendido - anterior.vendido) / anterior.vendido) * 100);
  if (mudou === 0) return { texto: "Igual ao período anterior", tom: "neutro" };
  return {
    texto: `${inteiro(Math.abs(mudou))}% a ${mudou > 0 ? "mais" : "menos"} que no período anterior`,
    tom: mudou > 0 ? "alta" : "queda",
  };
}

export type CartaoDeNumero = { nome: string; valor: string; nota: string; tom: Comparacao["tom"] };

const UMA_CASA = { minimumFractionDigits: 1, maximumFractionDigits: 1 } as const;

/** Os quatro números da loja toda. Sem `ads:manage` o gasto vem `null` e o cartão não existe. */
export function numerosDaLoja(r: RelatorioDaJornada): CartaoDeNumero[] {
  const comparado = comparacaoDoVendido(r.vendido, r.anterior);
  // Da origem, não da certeza: visita de navegador sem pessoa tem origem e nenhuma certeza.
  const semOrigem = r.tipos.find((t) => t.tipo === "sem")?.valor ?? 0;
  const conhecida = r.vendido - semOrigem;
  const abertos = r.abertos > 0 ? ` ${contagem(r.abertos, "em aberto", "em aberto")}.` : "";
  const cartoes: CartaoDeNumero[] = [
    { nome: "Vendido", valor: dinheiro(r.vendido), nota: comparado.texto, tom: comparado.tom },
    {
      nome: "Pedidos pagos",
      valor: inteiro(r.pagos),
      nota: (r.pagos > 0 ? `${dinheiro(r.vendido / r.pagos)} por pedido, em média.` : "Nenhum pedido pago.") + abertos,
      tom: "neutro",
    },
    {
      nome: "Vendas com origem conhecida",
      valor: !(r.vendido > 0) ? "—" : r.pagos < MINIMO_PARA_PORCENTAGEM ? dinheiro(conhecida) : porcentagem(conhecida, r.vendido)!,
      nota: !(r.vendido > 0)
        ? "Sem venda no período"
        : semOrigem > 0 ? `${dinheiro(semOrigem)} ainda sem origem` : "Toda venda tem origem",
      tom: "neutro",
    },
  ];
  const retorno = retornoDosAnuncios(r);
  if (retorno && r.gasto !== null) {
    cartoes.push({ nome: "Gasto em anúncio", valor: dinheiro(r.gasto), nota: notaDoGasto(retorno), tom: "neutro" });
  }
  return cartoes;
}

export const semVenda = (r: Pick<RelatorioDaJornada, "vendido" | "pagos">): boolean => r.pagos === 0 && !(r.vendido > 0);

/**
 * Loja sem visita medida (só anúncio que abre o WhatsApp): há o que mostrar quando o período tem venda com origem ou
 * gasto em anúncio.
 */
export const temOrigemOuGasto = (r: Pick<RelatorioDaJornada, "tipos" | "gasto">): boolean =>
  (r.gasto ?? 0) > 0 || r.tipos.some((t) => t.tipo !== "sem" && t.pedidos > 0);

// ── Origem e dias ──────────────────────────────────────────────────────────

export const TIPOS_NA_TELA: readonly TipoNoRelatorio[] = ["pago", "organico", "grupo", "direto", "indefinido", "sem"];
export const NOME_DO_TIPO: Record<TipoNoRelatorio, string> = {
  pago: "Pago", organico: "Orgânico", grupo: "Grupo e WhatsApp", direto: "Direto", indefinido: "Outras origens",
  sem: "Sem origem",
};
export const O_QUE_E_DIRETO = "Direto é quem digitou o endereço ou abriu um link que não diz de onde veio.";
/** Cores de série do quadro do mockup. */
export const COR_DO_TIPO: Record<TipoNoRelatorio, string> = {
  pago: "#2E66FF", organico: "#12A594", grupo: "#8B5CF6", direto: "#C96A00", indefinido: "#5B7A99", sem: "#8696A0",
};
export const COR_NEUTRA = "#C5D0D6";

const MESES = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];

/** "2026-12-24" → "24 de dezembro". */
function nomeDoDia(dia: string): string {
  const [, mes, d] = dia.split("-").map(Number);
  return `${d} de ${MESES[mes - 1]}`;
}

export type DiaDeVenda = {
  dia: string; nome: string; curto: string; total: number;
  partes: { tipo: TipoNoRelatorio; valor: number }[];
};

/** Todos os dias do período, com os sem venda em zero. */
export function diasDoPeriodo(periodo: Periodo, linhas: RelatorioDaJornada["dias"]): DiaDeVenda[] {
  const quantos = diasEntre(periodo.de, periodo.ate) + 1;
  return Array.from({ length: Math.max(0, quantos) }, (_, i) => {
    const dia = somarDias(periodo.de, i);
    const partes = TIPOS_NA_TELA.map((tipo) => ({
      tipo,
      valor: linhas.reduce((s, l) => (l.dia === dia && l.tipo === tipo ? s + l.valor : s), 0),
    })).filter((p) => p.valor > 0);
    const [, mes, d] = dia.split("-").map(Number);
    return {
      dia,
      nome: nomeDoDia(dia),
      curto: `${d} ${MESES[mes - 1].slice(0, 3)}`,
      total: partes.reduce((s, p) => s + p.valor, 0),
      partes,
    };
  });
}

/** "3 de dezembro, R$ 10. Pago R$ 10": o nome de cada barra e o aviso de quem anda pelos botões. */
export function resumoDoDia(dia: DiaDeVenda): string {
  const partes = dia.partes.map((p) => `${NOME_DO_TIPO[p.tipo]} ${dinheiro(p.valor)}`).join(", ");
  return `${dia.nome}, ${dinheiro(dia.total)}${partes ? `. ${partes}` : ""}`;
}

/**
 * Loja que começou a ser medida no meio do período: o gasto é do período todo e as pessoas, só de uma parte dele. Dividir um
 * pelo outro inventa o custo. É a mesma regra do gasto por visita no banco (`journey_rel_visit_cost`). `null` = medida desde
 * o começo, e o custo pode sair.
 */
export function medidaNoMeio(periodo: Periodo, desde: string | null, comGasto: boolean): string | null {
  if (!desde || desde <= periodo.de) return null;
  const custo = comGasto ? ", e o custo por pessoa só sai em período que comece nesse dia ou depois" : "";
  return `As visitas são contadas desde ${nomeDoDia(desde)}. Quem veio antes e não voltou fica fora do funil${custo}.`;
}

// ── Cortes ─────────────────────────────────────────────────────────────────

export type LinhaDaTabela = { chave: string; nome: string; detalhe: string | null; cor: string; celulas: string[] };
export type TabelaDoCorte = { titulo: string; colunas: string[]; linhas: LinhaDaTabela[] };

const TITULO_DA_COLUNA: Record<CorteDaTela, string> = {
  origem: "Origem", pagina: "Página", campanha: "Campanha", palavra: "Palavra que a pessoa buscou", produto: "Produto",
};

type Coluna = { nome: string; valor: (l: LinhaDoCorte) => string };

const estimavel = (l: LinhaDoCorte, texto: string) => (l.estimado ? `≈ ${texto}` : texto);
const vezes = (n: number | null) => (n === null ? "–" : `${n.toLocaleString("pt-BR", UMA_CASA)}×`);
/** Parte maior que o todo não é taxa (mais pedidos que visitas): travessão, nunca 500%. */
const taxa = (parte: number | null, todo: number | null) =>
  parte === null || todo === null || parte > todo ? "–" : fatia(parte, todo) ?? "–";

const PEDIDOS: Coluna = { nome: "Pedidos", valor: (l) => estimavel(l, inteiro(l.pedidos)) };
const VENDIDO: Coluna = { nome: "Vendido", valor: (l) => estimavel(l, dinheiro(l.vendido)) };

function colunasDoCorte(por: CorteDaTela, linhas: readonly LinhaDoCorte[]): Coluna[] {
  if (por === "produto") {
    return [
      { nome: "Viram", valor: (l) => (l.viram === null ? "–" : inteiro(l.viram)) },
      { nome: "Na sacola", valor: (l) => (l.naSacola === null ? "–" : inteiro(l.naSacola)) },
      PEDIDOS,
      VENDIDO,
      { nome: "Sacola", valor: (l) => taxa(l.naSacola, l.viram) },
      { nome: "Compra", valor: (l) => taxa(l.pedidos, l.viram) },
    ];
  }
  const base: Coluna[] = [
    { nome: "Visitas", valor: (l) => inteiro(l.visitas) },
    { nome: "Contatos", valor: (l) => estimavel(l, inteiro(l.contatos)) },
    PEDIDOS,
    VENDIDO,
  ];
  if (por === "pagina") {
    return [
      ...base,
      { nome: "Contato", valor: (l) => taxa(l.contatos, l.visitas) },
      { nome: "Compra", valor: (l) => taxa(l.pedidos, l.visitas) },
    ];
  }
  // Sem `ads:manage`, ou sem gasto em nenhuma linha, as duas colunas não existem.
  if (linhas.every((l) => l.gasto === null)) return base;
  return [
    ...base,
    { nome: "Gasto", valor: (l) => (l.gasto === null || l.gasto === 0 ? "–" : dinheiro(l.gasto)) },
    { nome: "Retorno", valor: (l) => vezes(l.retorno) },
  ];
}

export function tabelaDoCorte(por: CorteDaTela, linhas: readonly LinhaDoCorte[]): TabelaDoCorte {
  const colunas = colunasDoCorte(por, linhas);
  return {
    titulo: TITULO_DA_COLUNA[por],
    colunas: colunas.map((c) => c.nome),
    linhas: linhas.map((l) => ({
      chave: l.chave,
      nome: l.nome,
      detalhe: l.detalhe,
      cor: l.tipo === null ? COR_NEUTRA : COR_DO_TIPO[l.tipo],
      celulas: colunas.map((c) => c.valor(l)),
    })),
  };
}

/** `journey_events` dura 90 dias: em período maior, "na sacola" conta menos do que houve. */
const DIAS_DOS_EVENTOS = 90;

export function notasDoCorte(
  por: CorteDaTela,
  periodo: Periodo,
  linhas: readonly LinhaDoCorte[],
  total: number,
): string[] {
  const notas: string[] = [];
  if (por === "pagina" || por === "produto") {
    notas.push("Uma venda pode passar por mais de um item desta lista, então a soma pode ser maior que o total da loja.");
  } else if (linhas.some((l) => l.gasto !== null)) {
    notas.push("Retorno é o vendido dividido pelo gasto.");
  }
  notas.push("Pedidos conta abertos e pagos. Vendido soma só os pagos.");
  if (linhas.some((l) => l.estimado)) {
    notas.push("≈ é estimativa: na busca de graça o Google não conta qual pessoa usou qual palavra.");
  }
  if (por === "origem" && linhas.some((l) => l.tipo === "direto")) {
    notas.push(`${O_QUE_E_DIRETO} O “Link para postar”, em Rastreamento, faz um que diz.`);
  }
  if (por === "produto" && diasEntre(periodo.de, periodo.ate) + 1 > DIAS_DOS_EVENTOS) {
    notas.push("Na sacola conta só os últimos 90 dias.");
  }
  if (total > linhas.length) notas.push(`Mostrando ${inteiro(linhas.length)} de ${inteiro(total)}.`);
  return notas;
}

// ── WhatsApp do atendimento ────────────────────────────────────────────────

/** "40 s", "12 min", "1 h 5 min". */
export function duracao(segundos: number): string {
  if (segundos < 60) return `${Math.round(segundos)} s`;
  const minutos = Math.round(segundos / 60);
  if (minutos < 60) return `${minutos} min`;
  const resto = minutos % 60;
  return `${Math.floor(minutos / 60)} h${resto ? ` ${resto} min` : ""}`;
}

/** Qual das duas contas vale em "chamaram no WhatsApp". `null`: loja sem o WhatsApp do atendimento, onde é sempre o toque. */
export function contaDeQuemChamou(c: ConversasNoPeriodo | null): string | null {
  if (!c) return null;
  const falta = c.numeros > 0 && c.ligados < c.numeros
    ? ` Agora ${c.ligados === 1 ? "está ligado 1" : `estão ligados ${inteiro(c.ligados)}`} de ${contagem(c.numeros, "número", "números")} da loja.`
    : "";
  if (c.pelaConversa === 0) {
    return `“Chamaram no WhatsApp” conta quem tocou no botão. Passa a contar quem mandou mensagem nos dias em que todos os números da loja estiverem ligados.${falta}`;
  }
  if (c.pelaConversa >= c.dias) return `“Chamaram no WhatsApp” conta quem mandou mensagem de verdade.${falta}`;
  return `“Chamaram no WhatsApp” conta quem mandou mensagem em ${inteiro(c.pelaConversa)} dos ${contagem(c.dias, "dia", "dias")}. Nos outros, com algum número da loja desligado, conta também quem só tocou no botão.${falta}`;
}
