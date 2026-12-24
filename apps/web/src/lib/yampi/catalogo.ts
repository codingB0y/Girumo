/**
 * Leitor do catálogo da Yampi (`GET /catalog/products?include=skus,images,categories`) e do SKU que vem no aviso de
 * pedido. Puro e tolerante: campo que falta ou vem torto vira nulo e não derruba o produto; só some o produto sem
 * SKU, sem nome ou sem preço. Em `estranhos` vai o NOME do campo, nunca o valor — é o que se lê por SQL para
 * conferir o formato real.
 */

export type FotoDoProduto = { url: string; alt: string };

export type SkuLido = {
  skuId: number;
  productId: number;
  /** O título do SKU (com a variação); sem ele, o nome do produto. */
  nome: string;
  nomeDoProduto: string;
  categoria: string | null;
  preco: number;
  precoPromocional: number | null;
  custo: number | null;
  /** null = a venda não depende do estoque (a Yampi não controla, não disse, ou a loja vende mesmo sem ele). */
  estoque: number | null;
  peso: number | null;
  altura: number | null;
  largura: number | null;
  comprimento: number | null;
  fotos: FotoDoProduto[];
  checkoutHost: string | null;
  checkoutToken: string | null;
  ativo: boolean;
};

export type PaginaLida = { skus: SkuLido[]; lidos: number; pulados: number; estranhos: string[]; ultima: boolean };

const TETO_DE_FOTOS = 10;
const TETO_DO_NOME = 200;
const TETO_DA_CATEGORIA = 120;
const TETO_DA_URL = 2000;
const HOST = /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/;
const TOKEN = /^[A-Za-z0-9]{4,32}$/;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
/** `{ data: … }` (Fractal) ou o próprio valor. */
const dados = (v: unknown): unknown => obj(v)?.data ?? v;
const lista = (v: unknown): unknown[] | null => {
  const d = dados(v);
  return Array.isArray(d) ? d : null;
};
const vazio = (v: unknown) => v === undefined || v === null || v === "";
/** Sem caractere de controle (o Postgres recusa o NUL) e sem partir um par substituto no corte. */
function texto(v: unknown, teto: number): string | null {
  if (typeof v !== "string") return null;
  const limpo = v.toWellFormed().replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
  return Array.from(limpo).slice(0, teto).join("").trim() || null;
}
const bruto = (v: unknown): number =>
  typeof v === "number" ? v : typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : NaN;
/** Preço, estoque, medida: o teto cabe em `numeric(12,…)`. */
const numero = (v: unknown): number | null => {
  const n = bruto(v);
  return Number.isFinite(n) && Math.abs(n) < 1e9 ? n : null;
};
const id = (v: unknown): number | null => {
  const n = bruto(v);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};
const centavos = (n: number) => Math.round(n * 100) / 100;

function urlHttps(v: unknown): URL | null {
  if (typeof v !== "string" || v.length > TETO_DA_URL) return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && !u.username && !u.password && !u.port && HOST.test(u.hostname) ? u : null;
  } catch {
    return null;
  }
}

/** Número opcional: ausente é nulo calado; torto é nulo e anotado. Zero ou negativo é "não preenchido". */
function positivo(o: Obj, campo: string, estranhos: Set<string>): number | null {
  if (vazio(o[campo])) return null;
  const n = numero(o[campo]);
  if (n === null) estranhos.add(`skus.${campo}`);
  return n !== null && n > 0 ? n : null;
}

/**
 * `availability_soldout` diz o que a loja faz quando o estoque acaba: -1 para de vender; 0 ou mais continua vendendo,
 * com esse tanto de dias a mais na entrega. Quem continua vendendo não tem limite, e 0 em estoque não é "acabou".
 */
function estoqueDe(sku: Obj, estranhos: Set<string>): number | null {
  if (sku.blocked_sale === true || sku.blocked_sale === 1) return 0;
  if (sku.quantity_managed === false || sku.quantity_managed === 0) return null;
  if ((numero(sku.availability_soldout) ?? -1) >= 0) return null;
  const n = numero(sku.total_in_stock);
  if (n === null) {
    estranhos.add("skus.total_in_stock");
    return null;
  }
  return Math.max(0, Math.min(Math.trunc(n), 2_147_483_647));
}

function fotosDe(valor: unknown, alt: string, estranhos: Set<string>, campo: string): FotoDoProduto[] {
  if (vazio(valor)) return [];
  const bruto = lista(valor) ?? (obj(dados(valor)) ? [dados(valor)] : null);
  if (!bruto) {
    estranhos.add(campo);
    return [];
  }
  const fotos: FotoDoProduto[] = [];
  for (const item of bruto) {
    const o = obj(item);
    const candidatos = [obj(o?.large)?.url, o?.large, o?.url, obj(o?.medium)?.url, o?.medium, obj(o?.thumb)?.url, o?.thumb];
    const url = candidatos.map(urlHttps).find((u) => u !== null);
    if (!url) {
      estranhos.add(`${campo}.url`);
      continue;
    }
    if (!fotos.some((f) => f.url === url.href)) fotos.push({ url: url.href, alt });
    if (fotos.length === TETO_DE_FOTOS) break;
  }
  return fotos;
}

/**
 * Link de compra `https://<pagamento da loja>/r/<token>`: daqui saem o host e, se faltar no SKU, o token. Outro caminho,
 * ou token diferente do do SKU, não vira host: é para lá que a compra vai. O servidor nunca busca esse endereço.
 */
function checkoutDe(sku: Obj, estranhos: Set<string>): { checkoutHost: string | null; checkoutToken: string | null } {
  const doSku = typeof sku.token === "string" && TOKEN.test(sku.token) ? sku.token : null;
  if (!doSku) estranhos.add("skus.token");
  const url = urlHttps(sku.purchase_url);
  const daUrl = url?.pathname.match(/^\/r\/([A-Za-z0-9]{4,32})$/)?.[1] ?? null;
  const bate = daUrl !== null && (doSku === null || doSku === daUrl);
  if (!bate) estranhos.add("skus.purchase_url");
  return { checkoutHost: bate ? url!.hostname : null, checkoutToken: doSku ?? daUrl };
}

function skusDoProduto(produto: Obj, estranhos: Set<string>): SkuLido[] {
  const productId = id(produto.id);
  const nomeDoProduto = texto(produto.name, TETO_DO_NOME);
  const skus = lista(produto.skus);
  if (!productId) estranhos.add("id");
  if (!nomeDoProduto) estranhos.add("name");
  if (!skus) estranhos.add("skus");
  if (!productId || !nomeDoProduto || !skus) return [];

  const categorias = vazio(produto.categories) ? [] : lista(produto.categories);
  if (!categorias) estranhos.add("categories");
  const categoria = texto(obj(categorias?.[0])?.name, TETO_DA_CATEGORIA);
  const fotosGerais = fotosDe(produto.images, nomeDoProduto, estranhos, "images");

  const lidos: SkuLido[] = [];
  for (const bruto of skus) {
    const sku = obj(bruto);
    const skuId = id(sku?.id);
    const preco = numero(sku?.price_sale);
    if (!sku || !skuId) estranhos.add("skus.id");
    if (sku && (preco === null || preco <= 0)) estranhos.add("skus.price_sale");
    if (!sku || !skuId || preco === null || centavos(preco) <= 0) continue;

    const nome = texto(sku.title, TETO_DO_NOME) ?? nomeDoProduto;
    const promocao = positivo(sku, "price_discount", estranhos);
    const custo = positivo(sku, "price_cost", estranhos);
    const fotos = fotosDe(sku.images, nome, estranhos, "skus.images");
    lidos.push({
      skuId,
      productId,
      nome,
      nomeDoProduto,
      categoria,
      preco: centavos(preco),
      precoPromocional: promocao !== null && centavos(promocao) > 0 && centavos(promocao) < centavos(preco) ? centavos(promocao) : null,
      custo: custo !== null && centavos(custo) > 0 ? centavos(custo) : null,
      estoque: estoqueDe(sku, estranhos),
      peso: positivo(sku, "weight", estranhos),
      altura: positivo(sku, "height", estranhos),
      largura: positivo(sku, "width", estranhos),
      comprimento: positivo(sku, "length", estranhos),
      fotos: fotos.length ? fotos : fotosGerais.map((f) => ({ url: f.url, alt: nome })),
      ...checkoutDe(sku, estranhos),
      ativo: produto.active !== false && produto.active !== 0 && sku.active !== false && sku.active !== 0,
    });
  }
  return lidos;
}

export function lerPaginaDoCatalogo(resposta: unknown, pagina: number): PaginaLida {
  const data = obj(resposta)?.data;
  // Nunca tratar formato desconhecido como catálogo vazio: isso apagaria a vitrine.
  if (!Array.isArray(data)) throw new Error("Yampi: catálogo em formato inesperado");
  const estranhos = new Set<string>();
  const skus: SkuLido[] = [];
  let pulados = 0;
  for (const item of data) {
    const produto = obj(item);
    const doProduto = produto ? skusDoProduto(produto, estranhos) : [];
    if (doProduto.length === 0) pulados += 1;
    skus.push(...doProduto);
  }
  const paginas = numero(obj(obj(obj(resposta)?.meta)?.pagination)?.total_pages);
  if (paginas === null) estranhos.add("meta.pagination.total_pages");
  // Vazia antes do fim anunciado não é fim: tratar como fim esconderia o resto do catálogo.
  if (data.length === 0 && paginas !== null && pagina < paginas) throw new Error("Yampi: página vazia no meio do catálogo");
  // Sem o total, só a página vazia encerra: página curta pode ser o teto de `limit` da Yampi.
  const ultima = data.length === 0 || (paginas !== null && pagina >= paginas);
  return { skus, lidos: data.length, pulados, estranhos: [...estranhos].sort(), ultima };
}

/** O estoque de agora de um item do aviso de pedido (`items.data[]`). null = o aviso não diz; não mexer. */
export function lerSkuDoItem(item: unknown): { skuId: number; estoque: number | null } | null {
  const o = obj(item);
  const sku = obj(dados(o?.sku));
  const skuId = id(o?.sku_id);
  if (!sku || !skuId) return null;
  const estranhos = new Set<string>();
  const estoque = estoqueDe(sku, estranhos);
  return estranhos.size ? null : { skuId, estoque };
}
