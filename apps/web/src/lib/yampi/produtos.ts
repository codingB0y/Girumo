/**
 * A atualização dos produtos de uma loja (M7): páginas do catálogo com trava no banco, cursor entre rodadas e, só
 * depois de uma leitura completa, o que sumiu na Yampi vira `active = false`. E a baixa de estoque pelos avisos de
 * pedido. Puro: banco, Yampi e relógio chegam em `DepsDeProdutos` (ver `produtos-servidor.ts`).
 */
import { slugify } from "@/lib/pages/slug";

import { lerPaginaDoCatalogo, lerSkuDoItem, type SkuLido } from "./catalogo";
import { YampiErro } from "./cliente";
import type { ConexaoYampi } from "./tipos";

/** 50 por página: 100 produtos com SKUs e fotos podem passar do teto de resposta do cliente. */
export const ITENS_POR_PAGINA = 50;
/** Teto de uma rodada de uma loja; o resto continua do cursor. O limite da Yampi (~60/min) é de todas as lojas. */
export const PAGINAS_POR_RODADA = 15;
const PAGINAS_POR_EXECUCAO = 30;
const ORCAMENTO_DA_LOJA_MS = 120_000;
const ORCAMENTO_DO_CRON_MS = 120_000;
/** Cursor mais velho que isto não continua: a paginação já andou. */
const VALIDADE_DO_CURSOR_MS = 3_600_000;
/** A trava vale mais que o orçamento da loja com folga para a última página lenta. */
export const TRAVA_MS = 5 * 60_000;
/** O cron roda a cada 5 min e atualiza de hora em hora. */
const ATUALIZAR_A_CADA_MS = 55 * 60_000;
const AVISOS_POR_VOLTA = 100;
/** Um aviso cabe milhares de itens; o que passar disto fica com a leitura do catálogo. */
const ITENS_POR_AVISO = 200;
const BAIXAS_POR_VOLTA = 500;
/** Mais velho que isto, a leitura do catálogo de hora em hora já cobriu. */
const AVISOS_DE_ANTES_MS = 3_600_000;

export type LinhaDeProduto = {
  tenant_id: string;
  sku_id: number;
  product_id: number;
  name: string;
  slug: string;
  category: string | null;
  price: number;
  promo_price: number | null;
  cost: number | null;
  stock: number | null;
  weight: number | null;
  height: number | null;
  width: number | null;
  length: number | null;
  images: { url: string; alt: string }[];
  checkout_host: string | null;
  checkout_token: string | null;
  active: boolean;
  synced_at: string;
};

export type EstadoDaAtualizacao = {
  roundStartedAt: string | null;
  nextPage: number;
  lidos: number;
  gravados: number;
  pulados: number;
  estranhos: string[];
  startedAt: string | null;
  lastError: string | null;
  completedAt?: string | null;
  eventsAfter: string | null;
  /** Começo da última leitura completa: só some o que ficou de fora dela E da seguinte. */
  previousRoundAt: string | null;
  /** Conta da Yampi de onde vieram os produtos. */
  alias: string | null;
};

export type LojaParaAtualizar = Pick<EstadoDaAtualizacao, "startedAt" | "roundStartedAt" | "lastError" | "eventsAfter"> & {
  tenantId: string;
};

/** Só os itens do aviso: o resto dele é dado de cliente e nem sai do banco. */
export type AvisoDePedido = { receivedAt: string; itens: unknown };

export type DepsDeProdutos = {
  agora: () => number;
  /** null = sem conexão viva: a loja não custa nem uma chamada. */
  conexao: (tenantId: string) => Promise<ConexaoYampi | null>;
  buscarPagina: (conexao: ConexaoYampi, pagina: number) => Promise<unknown>;
  /** null = outra atualização está com a trava, ou a última começou há menos de `intervaloMinimoMs`. */
  pegarTrava: (tenantId: string, intervaloMinimoMs: number) => Promise<{ token: string; estado: EstadoDaAtualizacao } | null>;
  /** false = a trava não é mais desta rodada. */
  gravarAndamento: (tenantId: string, token: string, patch: Partial<EstadoDaAtualizacao>) => Promise<boolean>;
  soltarTrava: (tenantId: string, token: string) => Promise<void>;
  /** product_id → slug já gravado. */
  slugs: (tenantId: string) => Promise<Map<number, string>>;
  gravar: (tenantId: string, linhas: LinhaDeProduto[]) => Promise<void>;
  desativarNaoVistos: (tenantId: string, antesDe: string) => Promise<void>;
  avisosDePedido: (tenantId: string, depoisDe: string, limite: number) => Promise<AvisoDePedido[]>;
  /** Só a linha que a leitura do catálogo gravou antes do aviso. */
  baixarEstoque: (tenantId: string, skuId: number, estoque: number | null, antesDe: string) => Promise<void>;
  andarCursorDosAvisos: (tenantId: string, ate: string) => Promise<void>;
};

export type ResultadoDaAtualizacao = {
  /** `parcial` = falta página; continua do cursor. */
  resultado: "ok" | "parcial" | "ocupado" | "sem_conexao" | "erro";
  lidos: number;
  gravados: number;
  pulados: number;
  paginas: number;
};

export const ERRO_DA_ATUALIZACAO = "Não foi possível atualizar os produtos.";
export const ERRO_NADA_LIDO = "A Yampi respondeu, mas nenhum produto pôde ser lido.";

/** Cabe no teto de 80 do banco com o desempate pelo id. */
const TETO_DO_SLUG = 60;

/** O nome inteiro ou, se não couber, até a última palavra inteira: o endereço não muda depois de gravado. */
function slugDoNome(nome: string): string {
  const inteiro = slugify(nome, 300);
  if (inteiro.length <= TETO_DO_SLUG) return inteiro;
  return inteiro.slice(0, TETO_DO_SLUG + 1).replace(/-[^-]*$/, "").slice(0, TETO_DO_SLUG);
}

/** Estável: o slug de um produto, uma vez gravado, não muda. Nome repetido desempata pelo id. */
function escolherSlug(sku: SkuLido, porProduto: Map<number, string>, usados: Set<string>): string {
  const gravado = porProduto.get(sku.productId);
  if (gravado) return gravado;
  const legivel = /[a-z0-9]/i.test(sku.nomeDoProduto.normalize("NFD"));
  const base = legivel ? slugDoNome(sku.nomeDoProduto) : "produto";
  let slug = base;
  for (let n = 0; usados.has(slug); n++) slug = `${base}-${sku.productId}${n ? `-${n}` : ""}`;
  porProduto.set(sku.productId, slug);
  usados.add(slug);
  return slug;
}

function paraLinha(tenantId: string, s: SkuLido, slug: string, synced_at: string): LinhaDeProduto {
  return {
    tenant_id: tenantId,
    sku_id: s.skuId,
    product_id: s.productId,
    name: s.nome,
    slug,
    category: s.categoria,
    price: s.preco,
    promo_price: s.precoPromocional,
    cost: s.custo,
    stock: s.estoque,
    weight: s.peso,
    height: s.altura,
    width: s.largura,
    length: s.comprimento,
    images: s.fotos,
    checkout_host: s.checkoutHost,
    checkout_token: s.checkoutToken,
    active: s.ativo,
    synced_at,
  };
}

/** Mensagem para a coluna `last_error`: só o texto fixo do cliente da Yampi; o resto não entra. */
const erroGravavel = (e: unknown) => (e instanceof YampiErro ? e.message : ERRO_DA_ATUALIZACAO);

export async function atualizarProdutosDaLoja(
  tenantId: string,
  deps: DepsDeProdutos,
  o: { maxPaginas?: number; intervaloMinimoMs?: number } = {},
): Promise<ResultadoDaAtualizacao> {
  const resultado: ResultadoDaAtualizacao = { resultado: "ok", lidos: 0, gravados: 0, pulados: 0, paginas: 0 };
  const conexao = await deps.conexao(tenantId);
  if (!conexao) return { ...resultado, resultado: "sem_conexao" };
  const trava = await deps.pegarTrava(tenantId, o.intervaloMinimoMs ?? 0);
  if (!trava) return { ...resultado, resultado: "ocupado" };

  const { token, estado } = trava;
  const inicio = deps.agora();
  // Outra conta da Yampi: os produtos da antiga (e o link de compra deles) saem já.
  const trocouDeConta = estado.alias !== null && estado.alias !== conexao.alias;
  const continuando = !trocouDeConta && estado.roundStartedAt !== null && inicio - Date.parse(estado.roundStartedAt) < VALIDADE_DO_CURSOR_MS;
  const rodada = continuando ? estado.roundStartedAt! : new Date(inicio).toISOString();
  let pagina = continuando ? estado.nextPage : 1;
  const total = continuando
    ? { lidos: estado.lidos, gravados: estado.gravados, pulados: estado.pulados }
    : { lidos: 0, gravados: 0, pulados: 0 };
  const estranhos = new Set(continuando ? estado.estranhos : []);

  try {
    if (trocouDeConta) await deps.desativarNaoVistos(tenantId, new Date(inicio).toISOString());
    if (trocouDeConta || estado.alias === null) {
      await deps.gravarAndamento(tenantId, token, { alias: conexao.alias, previousRoundAt: null, roundStartedAt: null, nextPage: 1 });
    }
    const porProduto = await deps.slugs(tenantId);
    const usados = new Set(porProduto.values());
    for (;;) {
      // Carimbo de antes da chamada: um aviso de pedido que chegue durante a leitura ainda vale.
      const synced_at = new Date(deps.agora()).toISOString();
      const lida = lerPaginaDoCatalogo(await deps.buscarPagina(conexao, pagina), pagina);
      const porSku = new Map(lida.skus.map((s) => [s.skuId, paraLinha(tenantId, s, escolherSlug(s, porProduto, usados), synced_at)]));
      if (porSku.size) await deps.gravar(tenantId, [...porSku.values()]);

      resultado.paginas += 1;
      resultado.lidos += lida.lidos;
      resultado.gravados += porSku.size;
      resultado.pulados += lida.pulados;
      total.lidos += lida.lidos;
      total.gravados += porSku.size;
      total.pulados += lida.pulados;
      for (const campo of lida.estranhos) estranhos.add(campo);
      pagina += 1;

      // Catálogo vazio ou formato que mudou: nunca apaga a vitrine por causa disso.
      const nadaLido = lida.ultima && total.gravados === 0;
      const minha = await deps.gravarAndamento(tenantId, token, {
        ...total,
        estranhos: [...estranhos].sort(),
        nextPage: lida.ultima ? 1 : pagina,
        roundStartedAt: lida.ultima ? null : rodada,
        lastError: nadaLido ? ERRO_NADA_LIDO : null,
        ...(lida.ultima && !nadaLido ? { completedAt: synced_at, previousRoundAt: rodada } : {}),
      });
      if (!minha) return { ...resultado, resultado: "ocupado" };
      if (lida.ultima) {
        if (nadaLido) return { ...resultado, resultado: "erro" };
        // Paginação por posição desliza quando o catálogo muda no meio: uma falta só não basta.
        if (estado.previousRoundAt && !trocouDeConta) await deps.desativarNaoVistos(tenantId, estado.previousRoundAt);
        return resultado;
      }
      if (resultado.paginas >= (o.maxPaginas ?? PAGINAS_POR_RODADA) || deps.agora() - inicio > ORCAMENTO_DA_LOJA_MS) {
        return { ...resultado, resultado: "parcial" };
      }
    }
  } catch (e) {
    console.error(`[produtos] loja ${tenantId}: ${e instanceof YampiErro ? e.message : e instanceof Error ? e.name : "erro"}`);
    const status = e instanceof YampiErro ? e.status : null;
    // 4xx numa página adiante (catálogo encolheu) repetiria para sempre: recomeça. 401 e 429 guardam o cursor.
    const recomecar = pagina > 1 && status !== null && status >= 400 && status < 500 && status !== 401 && status !== 429;
    await deps.gravarAndamento(tenantId, token, {
      roundStartedAt: recomecar ? null : rodada,
      nextPage: recomecar ? 1 : pagina,
      // Limite de chamadas não é defeito: sem erro gravado, o cron continua na volta seguinte.
      lastError: status === 429 ? null : erroGravavel(e),
    });
    return { ...resultado, resultado: status === 429 ? "parcial" : "erro" };
  } finally {
    await deps.soltarTrava(tenantId, token);
  }
}

/**
 * O aviso de pedido traz o estoque de agora de cada item, então a baixa grava o valor (repetir não muda nada) e nunca
 * subtrai. `yampi_events` é lido por cursor, fora dos consumidores: um erro daqui não refaz o Rastreio.
 * ponytail: aviso gravado com hora anterior ao cursor fica de fora; a atualização de hora em hora corrige.
 */
export async function baixarEstoqueDaLoja(tenantId: string, deps: DepsDeProdutos, depoisDe: string | null): Promise<number> {
  const piso = deps.agora() - AVISOS_DE_ANTES_MS;
  const de = depoisDe && Date.parse(depoisDe) > piso ? depoisDe : new Date(piso).toISOString();
  const avisos = await deps.avisosDePedido(tenantId, de, AVISOS_POR_VOLTA);
  const ultimo = avisos.at(-1);
  if (!ultimo) return 0;
  // Do mais velho para o mais novo: fica um valor por SKU, o último.
  const porSku = new Map<number, { estoque: number | null; receivedAt: string }>();
  for (const aviso of avisos) {
    for (const item of Array.isArray(aviso.itens) ? aviso.itens.slice(0, ITENS_POR_AVISO) : []) {
      const lido = lerSkuDoItem(item);
      if (lido) porSku.set(lido.skuId, { estoque: lido.estoque, receivedAt: aviso.receivedAt });
    }
  }
  // O cursor anda antes: se a função morrer no meio, a volta seguinte não fica presa nos mesmos avisos.
  await deps.andarCursorDosAvisos(tenantId, ultimo.receivedAt);
  const baixas = [...porSku].slice(0, BAIXAS_POR_VOLTA);
  for (const [skuId, b] of baixas) await deps.baixarEstoque(tenantId, skuId, b.estoque, b.receivedAt);
  return baixas.length;
}

/** Nunca lida, há mais de 55 min, ou com rodada pela metade que não parou em erro. */
function naHora(loja: LojaParaAtualizar, agora: number): boolean {
  if (!loja.startedAt) return true;
  if (loja.roundStartedAt && !loja.lastError) return true;
  return agora - Date.parse(loja.startedAt) >= ATUALIZAR_A_CADA_MS;
}

export type ResumoDoCronProdutos = { atualizadas: number; baixas: number; erros: number };

/** `lojas`: só as com o site ligado, a mais atrasada primeiro. */
export async function executarCronProdutos(
  deps: DepsDeProdutos,
  lojas: () => Promise<LojaParaAtualizar[]>,
): Promise<ResumoDoCronProdutos> {
  const resumo: ResumoDoCronProdutos = { atualizadas: 0, baixas: 0, erros: 0 };
  const inicio = deps.agora();
  let paginas = 0;
  const falhou = (tenantId: string, e: unknown) => {
    resumo.erros += 1;
    console.error(`[produtos/cron] loja ${tenantId}: ${e instanceof Error ? e.name : "erro"}`);
  };
  for (const loja of await lojas()) {
    if (deps.agora() - inicio > ORCAMENTO_DO_CRON_MS) break;
    // A baixa e a atualização falham cada uma por si.
    try {
      resumo.baixas += await baixarEstoqueDaLoja(loja.tenantId, deps, loja.eventsAfter);
    } catch (e) {
      falhou(loja.tenantId, e);
    }
    try {
      const agora = deps.agora();
      if (!naHora(loja, agora) || paginas >= PAGINAS_POR_EXECUCAO) continue;
      const r = await atualizarProdutosDaLoja(loja.tenantId, deps, {
        maxPaginas: Math.min(PAGINAS_POR_RODADA, PAGINAS_POR_EXECUCAO - paginas),
      });
      paginas += r.paginas;
      if (r.resultado === "ok" || r.resultado === "parcial") resumo.atualizadas += 1;
      if (r.resultado === "erro") resumo.erros += 1;
    } catch (e) {
      falhou(loja.tenantId, e);
    }
  }
  return resumo;
}
