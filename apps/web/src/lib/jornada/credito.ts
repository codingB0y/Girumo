/**
 * De onde veio cada venda (docs/superpowers/plans/2026-12-23-jornada-00-indice.md, "Banco da venda"). É a única regra
 * de crédito do produto. Puro: nenhuma leitura de relógio, tudo é contado a partir da data do pedido.
 */

import { certezaDaVia, type Certeza, type TipoDaEntrada, type ViaDaLigacao } from "./tipos";

export type VisitaParaCredito = {
  id: string; em: Date; tipo: TipoDaEntrada; canal: string; via: ViaDaLigacao | null;
  campanha: string | null; conjunto: string | null; anuncio: string | null; anuncioId: string | null;
  palavra: string | null; pagina: string | null;
  /** Conversa que nasceu de um anúncio (visita de superfície `whatsapp`). */
  conversa?: boolean;
};
export type Credito = {
  via: "visita" | "recompra" | "grupo" | "declarada" | "nenhuma" | "anuncio"; certeza: Certeza; visitaId: string | null;
  tipo: TipoDaEntrada | null; canal: string | null; campanha: string | null; conjunto: string | null;
  anuncio: string | null; anuncioId: string | null; palavra: string | null; pagina: string | null;
};
export type Creditos = { ultimo: Credito; primeiro: Credito };
export type AnuncioDoPedido = {
  canal: string; campanha: string; conjunto: string | null; anuncio: string | null; anuncioId: string | null;
};
export type VendaParaCredito = {
  em: Date;
  /** Quando foi paga, se a fonte disse: só a Yampi diz. */
  pagaEm: Date | null;
  primeiraCompra: boolean; visitas: VisitaParaCredito[];
  entradaNoGrupo: { em: Date; grupo: string } | null;
  /** Estava num grupo da loja quando comprou, pela lista de membros, que não diz quando a pessoa entrou. */
  estavaNoGrupo: boolean;
  declarada: string | null;
  /** O anúncio do código fixo colado no pedido (anúncio que abre o WhatsApp direto, sem visita). */
  anuncioDoPedido: AnuncioDoPedido | null;
  /** O crédito já gravado da primeira compra da pessoa. */
  daPrimeira: Creditos | null;
};

const DIA_MS = 24 * 3_600_000;
// São Paulo não tem horário de verão desde 2019: UTC−3 fixo, como em lib/vendas/month.ts.
const FUSO_MS = 3 * 3_600_000;
/** 12:00 em ponto de São Paulo: da venda só se sabe o dia (`horaDoPedido`, em lib/bling/classificar.ts). */
const SO_O_DIA_MS = 12 * 3_600_000;
/** A hora da visita vem do relógio do navegador, que o coletor aceita até 5 min adiantado. */
const FOLGA_DO_RELOGIO_MS = 5 * 60_000;

const SEM_ORIGEM: Credito = {
  via: "nenhuma", certeza: "nenhuma", visitaId: null, tipo: null, canal: null, campanha: null, conjunto: null,
  anuncio: null, anuncioId: null, palavra: null, pagina: null,
};
const DO_GRUPO: Credito = { ...SEM_ORIGEM, via: "grupo", certeza: "telefone", tipo: "grupo", canal: "WhatsApp" };
/** Comprava antes da primeira venda que a Girumo viu: dessa venda em diante, nenhuma é a primeira compra. */
const JA_ERA_CLIENTE = "ja_era_cliente";
export const CANAL_JA_ERA_CLIENTE = "Já era cliente";
/** O que a cliente respondeu em "Como conheceu a loja?". */
const CANAL_DECLARADO: ReadonlyMap<string, string> = new Map([
  ["instagram", "Instagram"],
  ["google", "Google"],
  ["grupo", "WhatsApp"],
  ["indicacao", "Indicação"],
  ["loja_fisica", "Loja física"],
  [JA_ERA_CLIENTE, CANAL_JA_ERA_CLIENTE],
  ["outro", "Outro"],
]);

/** 0h de São Paulo do dia do instante, em epoch ms. */
function comecoDoDia(em: Date): number {
  return Math.floor((em.getTime() - FUSO_MS) / DIA_MS) * DIA_MS + FUSO_MS;
}

/**
 * A hora em que o pedido com certeza já existia: a dele ou a do pagamento, a que vier antes (o Bling pode ver o pedido
 * minutos depois de pago). A venda que só tem o dia vale até o fim dele. O banco faz a mesma conta em
 * `journey_rel_sale_visits`, para o funil: as duas mudam juntas.
 */
export function pedidoFeitoAte(em: Date, pagaEm: Date | null): Date {
  const dia = comecoDoDia(em);
  const hora = em.getTime() - dia === SO_O_DIA_MS ? dia + DIA_MS - 1 : em.getTime();
  return new Date(pagaEm ? Math.min(hora, pagaEm.getTime()) : hora);
}

function daVisita(v: VisitaParaCredito): Credito {
  return {
    via: "visita", certeza: certezaDaVia(v.via), visitaId: v.id, tipo: v.tipo, canal: v.canal, campanha: v.campanha,
    conjunto: v.conjunto, anuncio: v.anuncio, anuncioId: v.anuncioId, palavra: v.palavra, pagina: v.pagina,
  };
}

function doAnuncio(a: AnuncioDoPedido): Credito {
  return { ...SEM_ORIGEM, via: "anuncio", certeza: "confirmada", tipo: "pago", ...a };
}

/** A conversa e o código no pedido contam o mesmo anúncio: pelo número dele, ou pelos nomes quando falta um dos números. */
function doMesmoAnuncio(v: VisitaParaCredito, a: AnuncioDoPedido): boolean {
  if (!v.conversa) return false;
  if (v.anuncioId && a.anuncioId) return v.anuncioId === a.anuncioId;
  return v.canal === a.canal && v.campanha === a.campanha && v.anuncio === a.anuncio;
}

/** A que não é direta vence; só havendo direta, ela. `visitas` já na ordem em que se procura. */
function escolhida(visitas: VisitaParaCredito[]): VisitaParaCredito | undefined {
  return visitas.find((v) => v.tipo !== "direto") ?? visitas[0];
}

/** A mesma escada nos dois modelos: recompra → entrou no grupo → declarada → já estava no grupo → nenhuma. */
function semVisita(v: VendaParaCredito, daPrimeira: Credito | undefined): Credito {
  if (!v.primeiraCompra && daPrimeira && daPrimeira.via !== "nenhuma") {
    // A visita foi da outra compra: aqui fica só o que ela dizia.
    return { ...daPrimeira, via: "recompra", visitaId: null };
  }
  if (v.entradaNoGrupo && v.entradaNoGrupo.em.getTime() <= v.em.getTime()) return DO_GRUPO;
  const canal = v.declarada === null ? undefined : CANAL_DECLARADO.get(v.declarada);
  if (canal) {
    // Quem conta não sabe dizer se era anúncio.
    return { ...SEM_ORIGEM, via: "declarada", certeza: "declarada", tipo: v.declarada === "grupo" ? "grupo" : "indefinido", canal };
  }
  // Pode ser cliente antiga que alguém pôs no grupo: o que ela contou vale mais.
  return v.estavaNoGrupo ? DO_GRUPO : SEM_ORIGEM;
}

/**
 * `ultimo`: a visita mais nova dentro da janela. `primeiro`: a mais antiga, sem janela. Nos dois, só a que começou até a
 * hora do pedido: quem volta ao site depois de comprar não muda de onde a compra veio.
 * Com código de anúncio, `ultimo` é o anúncio; `primeiro`, a visita não direta de antes do dia do pedido (a hora da
 * conversa não se sabe) e, sem ela, o anúncio. A conversa desse mesmo anúncio não é outra visita: o crédito é um só, o dele.
 */
export function creditos(v: VendaParaCredito, janelaDias: number): Creditos {
  const dia = comecoDoDia(v.em);
  const limite = pedidoFeitoAte(v.em, v.pagaEm).getTime() + FOLGA_DO_RELOGIO_MS;
  const ate = v.visitas
    .filter((x) => x.em.getTime() <= limite)
    .sort((a, b) => a.em.getTime() - b.em.getTime() || (a.id < b.id ? -1 : 1));
  if (v.anuncioDoPedido) {
    const anuncio = doAnuncio(v.anuncioDoPedido);
    const antes = ate.find((x) => x.em.getTime() < dia && x.tipo !== "direto");
    return { ultimo: anuncio, primeiro: antes && !doMesmoAnuncio(antes, v.anuncioDoPedido) ? daVisita(antes) : anuncio };
  }
  const naJanela = ate.filter((x) => x.em.getTime() >= dia - janelaDias * DIA_MS).reverse();
  const ultima = escolhida(naJanela);
  const primeira = escolhida(ate);
  return {
    ultimo: ultima ? daVisita(ultima) : semVisita(v, v.daPrimeira?.ultimo),
    primeiro: primeira ? daVisita(primeira) : semVisita(v, v.daPrimeira?.primeiro),
  };
}

/** Uma venda entre as da mesma pessoa. `conta` = paga e com algum pedido por trás: só ela é compra anterior de outra. */
export type VendaDaPessoa = Pick<VendaParaCredito, "em" | "pagaEm" | "visitas" | "entradaNoGrupo" | "estavaNoGrupo" | "declarada" | "anuncioDoPedido"> & {
  id: string;
  conta: boolean;
  gravado: Creditos | null;
};
export type VendaCreditada = Creditos & { id: string; primeiraCompra: boolean };

/**
 * A visita dura 400 dias e a venda dura sempre: crédito gravado de uma visita que já venceu (`visitaId` nulo) não se
 * refaz do que sobrou. Só uma visita melhor, das que ainda existem, o troca.
 */
function comMemoria(novo: Credito, gravado: Credito | undefined, modelo: keyof Creditos): Credito {
  if (!gravado || gravado.via !== "visita" || gravado.visitaId !== null) return novo;
  if (novo.via === "anuncio") {
    // O código está no pedido: a vencida não segura o último, e a direta não segura o primeiro.
    return modelo === "ultimo" || gravado.tipo === "direto" ? novo : gravado;
  }
  if (novo.via !== "visita") return gravado;
  // A que venceu é mais antiga que qualquer uma que existe: ganha no primeiro e perde no último, a não ser pela regra
  // da direta.
  const novaVence = gravado.tipo === "direto" ? novo.tipo !== "direto" || modelo === "ultimo" : novo.tipo !== "direto" && modelo === "ultimo";
  return novaVence ? novo : gravado;
}

/** Os créditos de todas as vendas de uma pessoa, da mais antiga para a mais nova: a recompra herda da primeira. */
export function creditosDaPessoa(vendas: VendaDaPessoa[], janelaDias: number): VendaCreditada[] {
  let daPrimeira: Creditos | null = null;
  let jaComprava = false;
  const emOrdem = [...vendas].sort((a, b) => a.em.getTime() - b.em.getTime() || (a.id < b.id ? -1 : 1));
  return emOrdem.map((v) => {
    jaComprava ||= v.declarada === JA_ERA_CLIENTE;
    const primeiraCompra = daPrimeira === null && !jaComprava;
    const novo = creditos({ ...v, primeiraCompra, daPrimeira }, janelaDias);
    const feito: Creditos = {
      ultimo: comMemoria(novo.ultimo, v.gravado?.ultimo, "ultimo"),
      primeiro: comMemoria(novo.primeiro, v.gravado?.primeiro, "primeiro"),
    };
    if (daPrimeira === null && v.conta) daPrimeira = feito;
    return { id: v.id, primeiraCompra, ...feito };
  });
}
