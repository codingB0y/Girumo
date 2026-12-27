import "server-only";

import { z } from "zod";

import { lerVideo, MAX_URL_DO_VIDEO } from "@/lib/bio/video";
import { urlHttps } from "@/lib/modelos/campos";
import { nomeDoProduto } from "@/lib/modelos/catalogo/produtos";
import { produtosPorSlug, type ProdutosDoLink, type ProdutosDosAvisos } from "@/lib/modelos/avisos";
import { fotosDaPagina, nomeDoSku } from "@/lib/modelos/catalogo/produtos";
import { SEM_CATEGORIA, slugDaCategoria } from "@/lib/modelos/caminho";
import { ALT_MAX } from "@/lib/modelos/rico/blocos";
import type { ProdutoNaPagina, Vitrine } from "@/lib/modelos/tipos";
import { ORDENS_POR_PEDIDO } from "@/lib/produtos/gravacao";
import { rotulosDasVariacoes } from "@/lib/produtos/tela";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import type { LinhaDeProduto } from "@/lib/yampi/produtos";

/**
 * `store_products` (M7): o catálogo copiado da Yampi. Service-role: o `.eq("tenant_id")` é a proteção.
 *
 * `cost` é segredo da loja. Toda leitura escolhe as colunas pelo nome; o custo só entra em `listarProdutosDoPainel`
 * com `verCusto`. A loja só escreve `showcase`.
 */

const TABELA = "store_products";
const COLUNAS = "sku_id, product_id, name, slug, category, price, promo_price, stock, images, active, showcase";
const COLUNAS_DO_CARRINHO = "sku_id, product_id, name, images, price, promo_price, stock, checkout_host, checkout_token, weight, height, width, length, active, showcase";
const COLUNAS_DO_PAINEL = `${COLUNAS}, synced_at, checkout_host, checkout_token`;
const POR_PAGINA = 1000;
const LOTE = 200;
const SKU_RE = /^[1-9][0-9]{0,15}$/;
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

type Linha = {
  sku_id: number;
  product_id: number;
  name: string;
  slug: string;
  category: string | null;
  price: number | string;
  promo_price: number | string | null;
  cost?: number | string | null;
  stock: number | null;
  images: unknown;
  checkout_host: string | null;
  checkout_token: string | null;
  weight: number | string | null;
  height: number | string | null;
  width: number | string | null;
  length: number | string | null;
  active: boolean;
  showcase: unknown;
  synced_at: string;
};

const numero = (v: number | string | null | undefined): number | null => (v === null || v === undefined ? null : Number(v));

const textoDaVitrine = (max: number) => z.string().trim().max(max).transform((t) => t || null).nullable().default(null);

export const FOTOS_DO_PRODUTO_MAX = 8;
const ID_DA_FOTO = z.string().max(600).regex(/^[A-Za-z0-9_-]+$/);

/** O que a loja pode escrever. Estrito: preço, estoque ou qualquer chave de fora é recusada, não ignorada. */
export const esquemaDaVitrine = z.strictObject({
  resumo: textoDaVitrine(300),
  selo: textoDaVitrine(40),
  ordem: z.number().int().min(0).max(9999).nullable().default(null),
  visivel: z.boolean().default(true),
  noKit: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  idades: textoDaVitrine(60),
  nome: textoDaVitrine(60),
  tituloNaBusca: textoDaVitrine(120),
  fotos: z
    .array(ID_DA_FOTO)
    .max(FOTOS_DO_PRODUTO_MAX)
    .refine((f) => new Set(f).size === f.length, { message: "Foto repetida." })
    .default([]),
  descricaoDasFotos: z
    .record(ID_DA_FOTO, z.string().trim().max(ALT_MAX))
    .refine((d) => Object.keys(d).length <= FOTOS_DO_PRODUTO_MAX)
    .transform((d) => Object.fromEntries(Object.entries(d).filter(([, texto]) => texto)))
    .default({}),
  video: z
    .string()
    .trim()
    .max(MAX_URL_DO_VIDEO)
    .transform((v, ctx) => {
      if (!v) return null;
      const lido = lerVideo(v);
      if (lido) return lido.href;
      ctx.addIssue({ code: "custom", message: "Vídeo inválido: use um link do YouTube, do Vimeo ou um .mp4/.webm." });
      return z.NEVER;
    })
    .nullable()
    .default(null),
});

/** O pedido de ordem: só SKU e número, sem SKU repetido. */
export const esquemaDaOrdem = z.strictObject({
  ordens: z
    .array(z.strictObject({ sku: z.string().regex(SKU_RE), ordem: z.number().int().min(0).max(9999) }))
    .min(1)
    .max(ORDENS_POR_PEDIDO)
    .refine((o) => new Set(o.map((x) => x.sku)).size === o.length),
});

/**
 * A vitrine como está no banco, campo a campo: o torto cai no padrão e os outros valem. Um campo que esta versão do código não
 * conhece, ou um texto maior que o limite dela (deploy desfeito), não pode pôr à venda o produto que a loja escondeu.
 */
export function lerVitrine(bruto: unknown): Vitrine {
  const lida = esquemaDaVitrine.safeParse(bruto ?? {});
  if (lida.success) return lida.data;
  const campos = Object(bruto) as Record<string, unknown>;
  const bons = Object.entries(esquemaDaVitrine.shape).filter(([campo, esquema]) => esquema.safeParse(campos[campo]).success);
  return esquemaDaVitrine.parse(Object.fromEntries(bons.map(([campo]) => [campo, campos[campo]])));
}

const fotosDaLinha = (l: Linha) => (Array.isArray(l.images) ? (l.images as { url: string; alt: string }[]) : []).map((f) => ({ url: f?.url, alt: f?.alt }));

/** Monta campo a campo: coluna a mais vinda do banco nunca passa adiante. */
function paraPagina(l: Linha, vitrine = lerVitrine(l.showcase)): ProdutoNaPagina {
  return {
    sku: String(l.sku_id),
    produto: String(l.product_id),
    nome: l.name,
    slug: l.slug,
    preco: Number(l.price),
    precoPromocional: numero(l.promo_price),
    temEstoque: l.active && (l.stock === null || l.stock > 0),
    estoque: numero(l.stock),
    fotos: fotosDaLinha(l),
    categoria: l.category,
    vitrine,
  };
}

/** Como o visitante vê: as fotos da loja no lugar das da Yampi. A tela Produtos usa `paraPagina`, que guarda as duas. */
function paraVisitante(l: Linha): ProdutoNaPagina {
  const p = paraPagina(l);
  return { ...p, fotos: fotosDaPagina(p.vitrine, p.fotos) };
}

/** A variação de cada SKU de produto com nome próprio: é ela que sobra ao lado do nome. */
async function rotulosDosProprios(tenantId: string, linhas: readonly Linha[], soAtivos = true): Promise<Map<string, string>> {
  const produtos = [...new Set(linhas.filter((l) => lerVitrine(l.showcase).nome).map((l) => l.product_id))];
  if (!produtos.length) return new Map();
  const irmaos = await lerTodas(tenantId, "sku_id, product_id, name", soAtivos, produtos);
  return rotulosDasVariacoes(irmaos.map((l) => ({ sku: String(l.sku_id), produto: String(l.product_id), nome: l.name })));
}

const ordenar = (a: ProdutoNaPagina, b: ProdutoNaPagina) =>
  (a.vitrine.ordem ?? Infinity) - (b.vitrine.ordem ?? Infinity) || a.nome.localeCompare(b.nome, "pt-BR") || Number(a.sku) - Number(b.sku);

async function lerTodas(tenantId: string, colunas: string, soAtivos: boolean, produtos?: readonly number[]): Promise<Linha[]> {
  const todas: Linha[] = [];
  for (let de = 0; ; de += POR_PAGINA) {
    let q = getSupabaseAdmin().from(TABELA).select(colunas).eq("tenant_id", tenantId);
    if (soAtivos) q = q.eq("active", true);
    if (produtos) q = q.in("product_id", produtos);
    const { data, error } = await q.order("sku_id", { ascending: true }).range(de, de + POR_PAGINA - 1);
    if (error) throw new Error(error.message);
    const linhas = (data ?? []) as unknown as Linha[];
    todas.push(...linhas);
    if (linhas.length < POR_PAGINA) return todas;
  }
}

async function lerPorSkus(tenantId: string, skus: readonly string[], colunas: string): Promise<Map<string, Linha>> {
  const validos = [...new Set(skus.filter((s) => SKU_RE.test(s)))];
  const porSku = new Map<string, Linha>();
  for (let i = 0; i < validos.length; i += LOTE) {
    const { data, error } = await getSupabaseAdmin()
      .from(TABELA)
      .select(colunas)
      .eq("tenant_id", tenantId)
      .in("sku_id", validos.slice(i, i + LOTE));
    if (error) throw new Error(error.message);
    for (const l of (data ?? []) as unknown as Linha[]) porSku.set(String(l.sku_id), l);
  }
  return porSku;
}

/** Os produtos de uma lista de SKUs, na ordem pedida. Fora do catálogo ou escondido não vem. */
export async function listarProdutosDaPagina(tenantId: string, skus: readonly string[]): Promise<ProdutoNaPagina[]> {
  const porSku = await lerPorSkus(tenantId, skus, COLUNAS);
  const rotulos = await rotulosDosProprios(tenantId, [...porSku.values()]);
  return skus.flatMap((sku) => {
    const l = porSku.get(sku);
    if (!l?.active) return [];
    const p = paraVisitante(l);
    const variacao = rotulos.get(sku);
    return p.vitrine.visivel ? [variacao ? { ...p, variacao } : p] : [];
  });
}

/** O que a publicação confere de cada SKU escolhido, também do escondido e do que saiu do catálogo. */
export async function situacaoDosProdutos(tenantId: string, skus: readonly string[]): Promise<ProdutosDosAvisos> {
  const porSku = await lerPorSkus(tenantId, skus, "sku_id, product_id, name, stock, active, showcase, checkout_host, checkout_token");
  return new Map([...porSku].map(([sku, l]) => [sku, {
    nome: lerVitrine(l.showcase).nome ?? l.name,
    grupo: String(l.product_id),
    aparece: l.active && lerVitrine(l.showcase).visivel,
    temEstoque: l.stock === null || l.stock > 0,
    temLink: Boolean(l.checkout_host && l.checkout_token),
  }]));
}

export { slugDaCategoria };

/**
 * O catálogo da página de categorias: os visíveis à venda e o slug de TODA categoria que a loja já teve (também a de
 * produto escondido ou fora do catálogo). É o que separa categoria vazia (leva à geral) de categoria inventada (404).
 */
export async function listarCatalogo(tenantId: string): Promise<{ produtos: ProdutoNaPagina[]; categorias: string[] }> {
  const linhas = await lerTodas(tenantId, COLUNAS, false);
  return {
    produtos: linhas.filter((l) => l.active).map(paraVisitante).filter((p) => p.vitrine.visivel).sort(ordenar),
    categorias: [...new Set(linhas.map((l) => slugDaCategoria(l.category ?? SEM_CATEGORIA)))],
  };
}

/** Daqui para cima, vender uma unidade não muda a página: o carimbo da loja conta até 15 (`FAIXAS_DO_CARIMBO`). */
const ESTOQUE_QUE_NAO_APARECE = 16;

/**
 * Tudo o que as páginas mostram de cada produto e usam para vender, como está no banco. Serve para saber se algo mudou
 * (`modelos/lista-da-frente.ts`), não para desenhar: leva o link de pagamento e o que a loja escondeu.
 */
export async function lerProdutosParaAVersao(tenantId: string): Promise<object[]> {
  const linhas = await lerTodas(tenantId, `${COLUNAS}, checkout_host, checkout_token`, false);
  return linhas.map((l) => ({ ...l, stock: l.stock && Math.min(l.stock, ESTOQUE_QUE_NAO_APARECE) }));
}

/** Sobra para os 6 produtos que a página mostra, mesmo com muitas variações em cada um. */
const PARECIDOS_LIDOS = 300;

/**
 * Os candidatos a "outros produtos" da página de um produto: a categoria exata dele, à venda, sem o próprio. Uma leitura
 * com teto, porque roda a cada visita. Grafias que dão o mesmo slug não se juntam aqui.
 */
export async function listarParecidos(tenantId: string, categoria: string, slug: string): Promise<ProdutoNaPagina[]> {
  const { data, error } = await getSupabaseAdmin()
    .from(TABELA)
    .select(COLUNAS)
    .eq("tenant_id", tenantId)
    .eq("active", true)
    .eq("category", categoria)
    .neq("slug", slug)
    .or("stock.is.null,stock.gt.0")
    .order("sku_id", { ascending: true })
    .limit(PARECIDOS_LIDOS);
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as Linha[]).map(paraVisitante).filter((p) => p.vitrine.visivel).sort(ordenar);
}

/**
 * As variações de um produto pelo endereço. `saiuDoCatalogo`: nada dele está mais à venda (vem sem estoque, para a
 * página dizer "acabou"). null = nunca existiu ou a loja escondeu.
 */
export async function lerProdutoPorSlug(
  tenantId: string,
  slug: string,
): Promise<{ skus: ProdutoNaPagina[]; saiuDoCatalogo: boolean } | null> {
  if (!SLUG_RE.test(slug)) return null;
  const { data, error } = await getSupabaseAdmin()
    .from(TABELA)
    .select(COLUNAS)
    .eq("tenant_id", tenantId)
    .eq("slug", slug)
    .order("sku_id", { ascending: true });
  if (error) throw new Error(error.message);
  const linhas = (data ?? []) as unknown as Linha[];
  const ativas = linhas.filter((l) => l.active);
  const lidos = (ativas.length ? ativas : linhas).map(paraVisitante).filter((p) => p.vitrine.visivel);
  // Foto própria em uma variação vale para o produto, como no cartão: salvar pode ter falhado nas outras.
  const proprias = lidos.find((p) => p.vitrine.fotos.length)?.fotos;
  const skus = proprias ? lidos.map((p) => (p.vitrine.fotos.length ? p : { ...p, fotos: proprias })) : lidos;
  return skus.length ? { skus, saiuDoCatalogo: ativas.length === 0 } : null;
}

const PRODUTOS_NA_BUSCA = 5000;

/**
 * Os endereços de produto do `sitemap.xml`: um por produto visível, no catálogo e com estoque. A data é a da última
 * leitura na Yampi (`synced_at`), a única que a tabela tem: até ela, preço e estoque da página estão em dia.
 */
export async function listarProdutosParaABusca(tenantId: string): Promise<{ slug: string; atualizadoEm: string }[]> {
  const linhas = await lerTodas(tenantId, "sku_id, product_id, slug, stock, active, showcase, synced_at", true);
  const porProduto = new Map<number, { slug: string; atualizadoEm: string }>();
  for (const l of linhas) {
    if ((l.stock !== null && l.stock <= 0) || !lerVitrine(l.showcase).visivel) continue;
    const antes = porProduto.get(l.product_id);
    if (!antes) porProduto.set(l.product_id, { slug: l.slug, atualizadoEm: l.synced_at });
    else if (Date.parse(l.synced_at) > Date.parse(antes.atualizadoEm)) antes.atualizadoEm = l.synced_at;
  }
  return [...porProduto.values()].slice(0, PRODUTOS_NA_BUSCA);
}

/** Para o aviso de botão que leva a um produto: o que há no endereço dele. Slug sem produto não vem. */
export async function situacaoDosSlugs(tenantId: string, slugs: readonly string[]): Promise<ProdutosDoLink> {
  const validos = [...new Set(slugs.filter((s) => SLUG_RE.test(s)))];
  const linhas: Linha[] = [];
  for (let i = 0; i < validos.length; i += LOTE) {
    const { data, error } = await getSupabaseAdmin()
      .from(TABELA)
      .select("sku_id, name, slug, active, showcase")
      .eq("tenant_id", tenantId)
      .in("slug", validos.slice(i, i + LOTE))
      .order("sku_id", { ascending: true });
    if (error) throw new Error(error.message);
    linhas.push(...((data ?? []) as unknown as Linha[]));
  }
  return produtosPorSlug(linhas.map((l) => {
    const v = lerVitrine(l.showcase);
    return { slug: l.slug, nome: v.nome ?? l.name, ativo: l.active, visivel: v.visivel };
  }));
}

export type ItemDoCarrinho = {
  sku: string;
  nome: string;
  foto: string | null;
  preco: number;
  precoPromocional: number | null;
  estoque: number | null;
  checkoutHost: string | null;
  checkoutToken: string | null;
  peso: number | null;
  altura: number | null;
  largura: number | null;
  comprimento: number | null;
};

/** Para a sacola e o frete (M9a, M9b): preço, estoque, link de pagamento e medidas, sempre da tabela. */
export async function listarItensDoCarrinho(tenantId: string, skus: readonly string[]): Promise<ItemDoCarrinho[]> {
  const porSku = await lerPorSkus(tenantId, skus, COLUNAS_DO_CARRINHO);
  const rotulos = await rotulosDosProprios(tenantId, [...porSku.values()]);
  return skus.flatMap((sku) => {
    const l = porSku.get(sku);
    if (!l?.active) return [];
    const vitrine = lerVitrine(l.showcase);
    if (!vitrine.visivel) return [];
    return [{
      sku,
      nome: nomeDoSku({ nome: l.name, vitrine, variacao: rotulos.get(sku) }),
      foto: fotosDaPagina(vitrine, fotosDaLinha(l))[0]?.url ?? null,
      preco: Number(l.price),
      precoPromocional: numero(l.promo_price),
      estoque: l.stock,
      checkoutHost: l.checkout_host,
      checkoutToken: l.checkout_token,
      peso: numero(l.weight),
      altura: numero(l.height),
      largura: numero(l.width),
      comprimento: numero(l.length),
    }];
  });
}

export type ProdutoDoPainel = ProdutoNaPagina & {
  ativo: boolean;
  /** null = a venda não depende do estoque (a Yampi não controla, ou a loja vende mesmo sem ele). */
  estoque: number | null;
  atualizadoEm: string;
  /** Há link de pagamento. O host e o token não saem do servidor. */
  temLink: boolean;
  /** Só com `verCusto`. */
  custo?: number | null;
};

/** Tela Produtos (M8): tudo, inclusive escondido e fora do catálogo. */
export async function listarProdutosDoPainel(tenantId: string, o: { verCusto: boolean }): Promise<ProdutoDoPainel[]> {
  const linhas = await lerTodas(tenantId, o.verCusto ? `${COLUNAS_DO_PAINEL}, cost` : COLUNAS_DO_PAINEL, false);
  return linhas
    .map((l) => ({
      ...paraPagina(l),
      ativo: l.active,
      estoque: l.stock,
      atualizadoEm: l.synced_at,
      temLink: Boolean(l.checkout_host && l.checkout_token),
      ...(o.verCusto ? { custo: numero(l.cost) } : {}),
    }))
    .sort(ordenar);
}

/** null = a loja não tem esse SKU. */
export async function lerVitrineDoSku(tenantId: string, sku: string): Promise<Vitrine | null> {
  const l = (await lerPorSkus(tenantId, [sku], "sku_id, showcase")).get(sku);
  return l ? lerVitrine(l.showcase) : null;
}

/** false = a loja não tem esse SKU. */
export async function salvarVitrine(tenantId: string, sku: string, vitrine: Vitrine): Promise<boolean> {
  if (!SKU_RE.test(sku)) return false;
  const { data, error } = await getSupabaseAdmin()
    .from(TABELA)
    .update({ showcase: vitrine })
    .eq("tenant_id", tenantId)
    .eq("sku_id", sku)
    .select("sku_id");
  if (error) throw new Error(error.message);
  return (data ?? []).length > 0;
}

/**
 * Grava os textos e o visível, deixando a `ordem` do banco (outra aba pode ter acabado de mudar).
 * Devolve a vitrine que ficou; null = a loja não tem esse SKU.
 */
export async function salvarVitrineSemOrdem(tenantId: string, sku: string, vitrine: Vitrine): Promise<Vitrine | null> {
  if (!SKU_RE.test(sku)) return null;
  const { data, error } = await getSupabaseAdmin().rpc("journey_product_showcase", { p_tenant: tenantId, p_sku: sku, p_vitrine: vitrine });
  if (error) throw new Error(error.message);
  return data ? lerVitrine(data) : null;
}

/** Muda só a `ordem`, em vários SKUs de uma vez. Devolve os que a loja tem (os gravados). */
export async function salvarOrdemDosProdutos(tenantId: string, ordens: readonly { sku: string; ordem: number }[]): Promise<string[]> {
  const { data, error } = await getSupabaseAdmin().rpc("journey_product_order", { p_tenant: tenantId, p_ordens: ordens });
  if (error) throw new Error(error.message);
  return (data ?? []) as string[];
}

/* Escrita da atualização (só `lib/yampi/produtos-servidor.ts` usa). */

export async function lerSlugsDosProdutos(tenantId: string): Promise<Map<number, string>> {
  return new Map((await lerTodas(tenantId, "sku_id, product_id, slug", false)).map((l) => [Number(l.product_id), l.slug]));
}

/**
 * O que um tamanho novo herda do produto: os textos do irmão que os tem, a ordem, e escondido só se todos os irmãos à
 * venda estão (foi a loja que escondeu o produto). null = nada a herdar.
 */
function vitrineDosIrmaos(irmaos: readonly Linha[]): Vitrine | null {
  if (!irmaos.length) return null;
  const ativos = irmaos.filter((l) => l.active);
  const vitrines = (ativos.length ? ativos : irmaos).map((l) => lerVitrine(l.showcase));
  const comTexto = vitrines.find((v) => v.resumo || v.selo || v.idades || v.video || v.noKit.length || v.nome || v.fotos.length);
  const ordens = vitrines.flatMap((v) => (v.ordem === null ? [] : [v.ordem]));
  const visivel = vitrines.some((v) => v.visivel);
  if (!comTexto && !ordens.length && visivel) return null;
  return { ...(comTexto ?? vitrines[0]), ordem: ordens.length ? Math.min(...ordens) : null, visivel };
}

/** Upsert sem `showcase` no que já existe: a coluna que não vai no corpo não é tocada. Tamanho novo nasce com a dos irmãos. */
export async function gravarProdutos(tenantId: string, linhas: LinhaDeProduto[]): Promise<void> {
  for (let i = 0; i < linhas.length; i += LOTE) {
    const lote = linhas.slice(i, i + LOTE).map((l) => ({ ...l, tenant_id: tenantId }));
    const gravadas = await lerTodas(tenantId, "sku_id, product_id, active, showcase", false, [...new Set(lote.map((l) => l.product_id))]);
    const existentes = new Set(gravadas.map((l) => Number(l.sku_id)));
    const semVitrine: LinhaDeProduto[] = [];
    const comVitrine: (LinhaDeProduto & { showcase: Vitrine })[] = [];
    for (const l of lote) {
      const showcase = existentes.has(l.sku_id) ? null : vitrineDosIrmaos(gravadas.filter((g) => Number(g.product_id) === l.product_id));
      if (showcase) comVitrine.push({ ...l, showcase });
      else semVitrine.push(l);
    }
    // Separadas: num corpo só, a coluna que falta em algumas linhas iria vazia para elas.
    for (const parte of [semVitrine, comVitrine]) {
      if (!parte.length) continue;
      const { error } = await getSupabaseAdmin().from(TABELA).upsert(parte, { onConflict: "tenant_id,sku_id" });
      if (error) throw new Error(error.message);
    }
  }
}

export async function desativarProdutosNaoVistos(tenantId: string, antesDe: string): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from(TABELA)
    .update({ active: false })
    .eq("tenant_id", tenantId)
    .eq("active", true)
    .lt("synced_at", antesDe);
  if (error) throw new Error(error.message);
}

export async function baixarEstoqueDoProduto(tenantId: string, skuId: number, estoque: number | null, antesDe: string): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from(TABELA)
    .update({ stock: estoque })
    .eq("tenant_id", tenantId)
    .eq("sku_id", skuId)
    .lt("synced_at", antesDe);
  if (error) throw new Error(error.message);
}

export async function temEstoqueNoCatalogo(tenantId: string, sku: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin().from(TABELA).select("stock").eq("tenant_id", tenantId).eq("sku_id", sku).limit(1);
  if (error) throw new Error(error.message);
  const linha = (data as Array<{ stock: number | null }> | null)?.[0];
  return Boolean(linha) && linha!.stock !== 0;
}

/**
 * O produto que a Yampi dá de brinde, do catálogo copiado, com o nome e a foto que a loja tiver escrito para ele.
 * Pode estar desativado na vitrine dela (é comum com brinde) ou escondido na loja, mas não pode ter saído do catálogo (mais velho que a penúltima leitura completa) nem estar esgotado.
 */
export async function lerProdutoDoBrinde(
  tenantId: string, tipo: "product" | "sku", id: number,
): Promise<{ sku: string; nome: string; foto: string | null } | null> {
  const banco = getSupabaseAdmin();
  const [produtos, estado] = await Promise.all([
    banco.from(TABELA).select("sku_id, product_id, name, stock, images, showcase, synced_at").eq("tenant_id", tenantId)
      .eq(tipo === "sku" ? "sku_id" : "product_id", id).order("sku_id", { ascending: true }).limit(100),
    banco.from("store_product_sync").select("previous_round_at").eq("tenant_id", tenantId).limit(1),
  ]);
  if (produtos.error) throw new Error(produtos.error.message);
  if (estado.error) throw new Error(estado.error.message);
  const corte = (estado.data as Array<{ previous_round_at: string | null }> | null)?.[0]?.previous_round_at ?? null;
  const linhas = (produtos.data ?? []) as Linha[];
  const doCatalogo = linhas.filter((l) => !corte || Date.parse(l.synced_at) >= Date.parse(corte));
  const escolhido = doCatalogo.find((l) => l.stock === null || l.stock > 0);
  if (!escolhido) return null;
  const doSku = [escolhido, ...doCatalogo];
  // Como no cartão do produto: o que a loja escreveu em um irmão vale para todos.
  const vitrines = doSku.map((l) => lerVitrine(l.showcase));
  const comNome = vitrines.find((v) => v.nome);
  const comFotos = vitrines.find((v) => v.fotos.length);
  // Um SKU escolhido leva a variação no nome próprio, como o título da Yampi leva.
  const variacao = comNome && tipo === "sku" ? (await rotulosDosProprios(tenantId, [escolhido], false)).get(String(escolhido.sku_id)) : undefined;
  return {
    sku: String(escolhido.sku_id),
    nome: comNome
      ? nomeDoSku({ nome: escolhido.name, vitrine: comNome, variacao })
      : nomeDoProduto(doCatalogo.map((l) => l.name)),
    foto: comFotos
      ? fotosDaPagina(comFotos, [])[0]!.url
      : (doSku.flatMap(fotosDaLinha).map((f) => urlHttps(f.url)).find(Boolean) ?? null),
  };
}
