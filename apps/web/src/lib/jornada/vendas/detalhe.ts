import "server-only";

import { obterDetalheDoPedido } from "@/lib/bling/api";
import { ErroBling, type ClienteBling } from "@/lib/bling/cliente";
import { ParadaDaRodada } from "@/lib/bling/sincronizar-execucao";
import type { DetalheDoPedido } from "@/lib/bling/tipos";
import { codigoDoAnuncio } from "@/lib/stores/jornada-anuncios-codigos";
import { vendasSemDetalhe, type VendaSemDetalhe } from "@/lib/stores/jornada-detalhe";
import { abrirFonte, fecharFonte } from "@/lib/stores/jornada-fontes";
import { jornadaLigada } from "@/lib/stores/jornada-sites";
import { gravarVenda, type VendaParaGravar } from "@/lib/stores/jornada-vendas";
import { visitantePeloCodigo } from "@/lib/stores/jornada-visitas";

import { anotarFalha, contar, emEspera, guardarEstado, lerEstado, MAX_FALHAS, numeroDaLojaServe, type EstadoDoDetalhe } from "./detalhe-regras";
import { motivoSemDado } from "./rodada";

/**
 * O detalhe do pedido no Bling: itens, número da loja e o código que quem vende cola na observação. Roda no fim da
 * sincronização da loja, com a trava e o cliente dela: um segundo cliente renovaria o token por fora e derrubaria a
 * conexão. Nada daqui aparece no cartão do Bling nem conta como falha dele; a saúde fica em `journey_sources`, fonte
 * `detalhe`. A observação não chega aqui: `obterDetalheDoPedido` só devolve os candidatos a código.
 */

const FONTE = "detalhe";
const TETO = 20;
/** Com menos que isto pela frente, o prazo cortaria uma chamada boa. */
const MINIMO_PARA_LER_MS = 5_000;
/** O Bling fora do ar: não insiste na lista inteira. */
const FALHAS_SEGUIDAS = 3;
const DIA_MS = 24 * 3_600_000;
/** São Paulo, sem horário de verão desde 2019. */
const FUSO_MS = 3 * 3_600_000;

export type DepsDoDetalhe = {
  ligada: typeof jornadaLigada;
  pendentes: typeof vendasSemDetalhe;
  abrir: (tenantId: string, fonte: string) => ReturnType<typeof abrirFonte>;
  fechar: (...a: Parameters<typeof fecharFonte>) => Promise<void>;
  visitante: typeof visitantePeloCodigo;
  anuncio: typeof codigoDoAnuncio;
  gravarVenda: typeof gravarVenda;
};
export const DEPS_DO_DETALHE: DepsDoDetalhe = {
  ligada: jornadaLigada,
  pendentes: vendasSemDetalhe,
  abrir: (tenantId, fonte) => abrirFonte(tenantId, fonte),
  fechar: fecharFonte,
  visitante: visitantePeloCodigo,
  anuncio: codigoDoAnuncio,
  gravarVenda,
};

/** `agora` é o relógio da sincronização; nenhuma chamada passa de `prazo`. */
export type QuandoLer = { agora: () => number; prazo: number };

/** Nunca lança. */
export async function lerDetalhes(tenantId: string, cliente: ClienteBling, quando: QuandoLer, deps: DepsDoDetalhe = DEPS_DO_DETALHE): Promise<void> {
  try {
    if (!(await deps.ligada(tenantId))) return;
    // Os que esperam nova tentativa vêm junto e saem depois: não podem esconder os outros.
    const pendentes = await deps.pendentes(tenantId, TETO + MAX_FALHAS);
    if (pendentes.length === 0) return;
    const aberta = await deps.abrir(tenantId, FONTE);
    if (!aberta) return;
    const estado = lerEstado(aberta.estado);
    // A lista veio inteira: falha de pedido que não está nela é de um que já saiu da espera (esquecida, apagada).
    if (pendentes.length < TETO + MAX_FALHAS) {
      const esperando = new Set(pendentes.map((v) => v.pedido));
      for (const id of [...estado.falhas.keys()]) if (!esperando.has(id)) estado.falhas.delete(id);
    }
    const volta = await lerPendentes(tenantId, cliente, quando, deps, pendentes, estado);
    await deps.fechar({ ...aberta, estado: guardarEstado(volta.estado) }, { ok: volta.parou === null, aviso: avisoDa(volta), feitas: volta.feitas });
  } catch (e) {
    console.warn(`[jornada/detalhe] loja ${tenantId}: ${motivo(e)}`);
  }
}

type Volta = { estado: EstadoDoDetalhe; feitas: number; parou: string | null };

function avisoDa({ estado, parou }: Volta): string | null {
  if (parou) return parou;
  const n = estado.falhas.size;
  return n === 0 ? null : n === 1 ? "1 pedido do Bling não pôde ser aberto." : `${n} pedidos do Bling não puderam ser abertos.`;
}

/** A mensagem de fora pode trazer dado de pessoa: do Bling, só o tipo e o HTTP. */
function motivo(e: unknown): string {
  return e instanceof ErroBling ? `bling ${e.tipo} ${e.status ?? "sem resposta"}` : motivoSemDado(e);
}

/** Não é culpa do pedido: é o app, a cota ou a conexão. */
function paradaDaLoja(e: unknown): string | null {
  if (e instanceof ParadaDaRodada) return "A conexão com o Bling parou no meio da leitura dos pedidos.";
  if (!(e instanceof ErroBling)) return null;
  if (e.tipo === "escopo") return "O app do Bling está sem permissão para abrir pedidos.";
  return e.tipo === "limite" ? "O Bling limitou as leituras; a Girumo tenta de novo em alguns minutos." : null;
}

async function lerPendentes(tenantId: string, cliente: ClienteBling, quando: QuandoLer, deps: DepsDoDetalhe, pendentes: VendaSemDetalhe[], inicial: EstadoDoDetalhe): Promise<Volta> {
  const volta: Volta = { estado: inicial, feitas: 0, parou: null };
  const daVez = pendentes.filter((v) => !emEspera(inicial, v.pedido, quando.agora())).slice(0, TETO);
  let seguidas = 0;
  for (const v of daVez) {
    if (quando.prazo - quando.agora() < MINIMO_PARA_LER_MS) break;
    try {
      const detalhe = await obterDetalheDoPedido(cliente, v.pedido, quando.prazo);
      volta.estado = detalhe ? await gravarDetalhe(tenantId, quando, deps, v, detalhe, volta.estado) : await tirarDaEspera(tenantId, deps, v, volta.estado);
      volta.estado.falhas.delete(v.pedido);
      volta.feitas += 1;
      seguidas = 0;
    } catch (e) {
      console.warn(`[jornada/detalhe] loja ${tenantId} pedido ${v.pedido}: ${motivo(e)}`);
      volta.parou = paradaDaLoja(e);
      if (volta.parou) break;
      if (anotarFalha(volta.estado, v.pedido, quando.agora()) === "desistir") await desistir(tenantId, deps, v);
      seguidas += 1;
      if (seguidas >= FALHAS_SEGUIDAS || (e instanceof ErroBling && e.prazoEsgotado)) break;
    }
  }
  return volta;
}

/** Apagado no Bling: não há o que ler. */
async function tirarDaEspera(tenantId: string, deps: DepsDoDetalhe, v: VendaSemDetalhe, estado: EstadoDoDetalhe): Promise<EstadoDoDetalhe> {
  await deps.gravarVenda(tenantId, { fonte: { blingOrderId: v.pedido }, detalhePendente: false });
  return { ...estado, apagados: estado.apagados + 1 };
}

/** Sem conseguir gravar, ele volta à lista e recomeça a contagem de tentativas. */
async function desistir(tenantId: string, deps: DepsDoDetalhe, v: VendaSemDetalhe): Promise<void> {
  try {
    await deps.gravarVenda(tenantId, { fonte: { blingOrderId: v.pedido }, detalhePendente: false });
  } catch (e) {
    console.warn(`[jornada/detalhe] loja ${tenantId} pedido ${v.pedido}: ${motivo(e)}`);
  }
}

function fimDoDia(em: Date): number {
  return (Math.floor((em.getTime() - FUSO_MS) / DIA_MS) + 1) * DIA_MS + FUSO_MS - 1;
}

/**
 * O primeiro candidato que é de um anúncio e o primeiro que é de um visitante, os dois desta loja. Código da loja
 * ("AT123") também sai como candidato, e não acha ninguém.
 */
async function acharCodigos(tenantId: string, quando: QuandoLer, deps: DepsDoDetalhe, v: VendaSemDetalhe, codigos: string[]): Promise<Pick<VendaParaGravar, "visitante" | "codigoDeAnuncio">> {
  const ate = new Date(Math.min(quando.agora(), fimDoDia(v.em)));
  let visitante: VendaParaGravar["visitante"] = null;
  let codigoDeAnuncio: string | null = null;
  for (const codigo of codigos) {
    // Código de anúncio não é de visitante, mesmo que um navegador tenha chave que comece igual (ela vem de fora).
    if (await deps.anuncio(tenantId, codigo)) codigoDeAnuncio ??= codigo;
    else if (!visitante) {
      const achado = await deps.visitante(tenantId, codigo, ate);
      if (achado) visitante = { id: achado.visitanteId, via: "codigo" };
    }
    if (visitante && codigoDeAnuncio) break;
  }
  return { visitante, codigoDeAnuncio };
}

async function gravarDetalhe(tenantId: string, quando: QuandoLer, deps: DepsDoDetalhe, v: VendaSemDetalhe, d: DetalheDoPedido, antes: EstadoDoDetalhe): Promise<EstadoDoDetalhe> {
  const achados = await acharCodigos(tenantId, quando, deps, v, d.codigos);
  const { visitante } = achados;
  // Venda que já tem código, talvez ligado à mão depois de entrar na fila: a observação não troca o anúncio dela.
  const codigoDeAnuncio = v.jaTinhaCodigo ? null : achados.codigoDeAnuncio;
  // Contado antes de decidir: o número diferente zera a conta do canal, e ele mesmo já não vai.
  const estado = contar(antes, v.pedido, {
    temItens: d.itens.length > 0, temObservacao: d.temObservacao, achouVisita: visitante !== null || codigoDeAnuncio !== null, jaTinhaCodigo: v.jaTinhaCodigo,
    canal: d.canal, numeroDaLoja: d.numeroDaLoja, numeroDaYampi: v.numeroNoBling === null ? v.numeroNaYampi : null,
  });
  const manda = d.numeroDaLoja !== null && numeroDaLojaServe(estado, d.canal);
  await deps.gravarVenda(tenantId, {
    fonte: { blingOrderId: v.pedido, ...(manda ? { numeroDaLoja: d.numeroDaLoja } : {}) },
    itens: d.itens.length > 0 ? d.itens : null,
    visitante,
    ...(codigoDeAnuncio ? { codigoDeAnuncio } : {}),
    detalhePendente: false,
  });
  return estado;
}
