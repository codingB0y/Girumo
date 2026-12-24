/**
 * O aviso da Yampi (`yampi_events.payload`) → só o que a Jornada usa. Puro.
 * O pedido inteiro traz documento, endereço, IP e nome: nada disso sai daqui, e o e-mail só sai em hash.
 */
import { validarCampo } from "@/lib/chat/campos";
import { caminhoLimpo } from "@/lib/jornada/caminho";
import type { EntradaDaVisita } from "@/lib/jornada/pacote";
import { situacaoDaYampi } from "@/lib/jornada/situacao";
import type { ChaveDePessoa } from "@/lib/jornada/tipos";
import { sha256Hex } from "@/lib/meta/dados-do-cliente";
import { PARAMETROS_DA_FONTE } from "@/lib/origem/fonte";
import { chaveDoTelefone } from "@/lib/pages/phone";
import { dataDaYampi, telefoneDe } from "@/lib/rastreio/pedido-yampi";
import type { ItemDaVenda } from "@/lib/stores/jornada-vendas";

export type Contato = { telefone: string | null; chaves: ChaveDePessoa[] };
/** `pagina` como o site a mandou no link: um nome curto ("kit-azul"), um caminho ou uma URL. */
export type OrigemDoAviso = Pick<EntradaDaVisita, "u" | "a" | "x"> & { pagina: string | null };
type Comum = {
  /** Quando nasceu. A hora do aviso muda a cada reenvio, e a ordem de chegada passaria a contar. */
  em: Date;
  contato: Contato;
  /** A chave do visitante que foi no link de pagamento. */
  gj: string | null;
};
/** `compra` = o que o carrinho e o pedido dele têm em comum: os dois caem na mesma visita. */
export type CarrinhoDaYampi = Comum & {
  tipo: "carrinho"; id: string; compra: string; origem: OrigemDoAviso | null; itens: ItemDaVenda[];
  checkout: { host: string; caminho: string } | null;
};
export type PedidoDaYampi = Comum & {
  tipo: "pedido"; id: string; compra: string; origem: OrigemDoAviso | null; itens: ItemDaVenda[];
  numero: string | null; mudouEm: Date; alias: string | null; valor: number | null; pagoEm: Date | null;
};
/** Pagamento recusado: o aviso não diz de que carrinho nem de que pedido é. */
export type RecusaDaYampi = Comum & { tipo: "recusa" };
export type LidoDaYampi = CarrinhoDaYampi | PedidoDaYampi | RecusaDaYampi;

const CHAVE_RE = /^[0-9a-hjkmnp-tv-z]{26}$/;
const EMAIL_RE = /[^\s@|:;,<>()]+(?:@|%40)[^\s@|:;,<>()]+\.[a-z]{2,}/gi;
const CPF_RE = /(?<!\d)\d{3}\.\d{3}\.\d{3}-\d{2}(?!\d)/g;
const CONTROLE_RE = /[\u0000-\u001f\u007f-\u009f]/g;
/** Os tetos do pacote da etiqueta (`pacote.ts`). */
const UTM_MAX = 200;
const CLIQUE_MAX = 300;
const NOME_MAX = 200;
const SKU_MAX = 80;
const CLIQUES = ["fbclid", "gclid", "gbraid", "wbraid", "ttclid"] as const;

type Registro = Record<string, unknown>;
const registro = (v: unknown): Registro => (v && typeof v === "object" && !Array.isArray(v) ? (v as Registro) : {});
/** Os includes da Yampi vêm em `{ data }`. */
const dentro = (v: unknown): unknown => (v && typeof v === "object" && "data" in v ? (v as { data: unknown }).data : v);
const lista = (v: unknown): Registro[] => {
  const d = dentro(v);
  return Array.isArray(d) ? d.map(registro) : [];
};

/** Corta por letra, e não por unidade UTF-16: metade de um emoji o Postgres recusa, e o aviso travaria a fila. */
function texto(v: unknown, max: number): string | null {
  if (typeof v !== "string" && typeof v !== "number") return null;
  const t = String(v).replace(CONTROLE_RE, "").trim();
  return t ? Array.from(t).slice(0, max).join("") : null;
}
const id = (v: unknown): string | null => texto(v, 100);
function numero(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}
function data(v: unknown): Date | null {
  const iso = dataDaYampi(v);
  return iso ? new Date(iso) : null;
}

/** Sem telefone nem e-mail não há pessoa: só o id da cliente na Yampi não liga a nada. */
function lerContato(r: Registro): Contato {
  const c = registro(dentro(r.customer));
  // A cliente pediu à Yampi para sumir: o que sobrou no cadastro não é dela.
  if (c.anonymized === true) return { telefone: null, chaves: [] };
  const telefone = telefoneDe(c.phone);
  const chaves: ChaveDePessoa[] = [];
  const chave = chaveDoTelefone(telefone);
  if (chave) chaves.push({ tipo: "telefone", valor: chave });
  const email = typeof c.email === "string" ? validarCampo("email", c.email) : null;
  if (email?.ok) chaves.push({ tipo: "email", valor: sha256Hex(email.valor) });
  const cliente = id(c.id) ?? id(r.customer_id);
  if (chaves.length > 0 && cliente) chaves.push({ tipo: "yampi", valor: cliente });
  return { telefone: chave ? telefone : null, chaves };
}

/** A mensagem de carrinho abandonado da própria Yampi põe a UTM dela no pedido: diz quem lembrou, não quem trouxe. */
function daRecuperacao(r: Registro): boolean {
  const fonte = texto(r.utm_source, 100)?.toLowerCase();
  return fonte === "whatsapp_yampi" || (fonte === "email" && /^frequency/i.test(texto(r.utm_medium, 100) ?? ""));
}

/** Só com fonte, outra UTM, `gclid` ou `pagina`: sem um deles não há visita a contar. A UTM do cadastro da cliente é de outra compra. */
function lerOrigem(r: Registro, meta: ReadonlyMap<string, unknown>): OrigemDoAviso | null {
  const doPedido = daRecuperacao(r) ? {} : r;
  // O e-mail sai antes do corte: pela metade, ele passaria.
  const limpa = (v: unknown) => texto(texto(v, 1000)?.replace(EMAIL_RE, ":id").replace(CPF_RE, ":id"), UTM_MAX);
  const utm = (nome: string) => limpa(meta.get(nome)) ?? limpa(doPedido[nome]) ?? undefined;
  // `src`, `source` e `origem` só vêm do link: no pedido da Yampi, seriam outra coisa.
  const fonte = PARAMETROS_DA_FONTE.map((nome) => (nome === "utm_source" ? utm(nome) : limpa(meta.get(nome)))).find(Boolean) ?? undefined;
  const u = { s: fonte, m: utm("utm_medium"), c: utm("utm_campaign"), t: utm("utm_term"), n: utm("utm_content"), i: utm("utm_id") };
  const x: NonNullable<EntradaDaVisita["x"]> = {};
  for (const nome of CLIQUES) {
    // Clique cortado não vale: maior que o teto, fica de fora. Com arroba, é e-mail digitado no lugar dele.
    const clique = texto(meta.get(nome), CLIQUE_MAX + 1);
    if (clique && clique.length <= CLIQUE_MAX && !/@|%40/.test(clique)) x[nome] = clique;
  }
  const pagina = texto(meta.get("pagina"), 500);
  if (!pagina && !x.gclid && Object.values(u).every((v) => v === undefined)) return null;
  const anuncio = texto(meta.get("ad_id"), 26);
  return { u, x, a: anuncio && /^\d{1,25}$/.test(anuncio) ? anuncio : undefined, pagina };
}

function lerItens(r: Registro): ItemDaVenda[] {
  return lista(r.items).map((i) => {
    const sku = registro(dentro(i.sku));
    return { nome: texto(sku.title, NOME_MAX), sku: texto(i.item_sku, SKU_MAX) ?? texto(sku.sku, SKU_MAX), quantidade: numero(i.quantity), preco: numero(i.price) };
  });
}

/** O primeiro status pago do histórico; sem histórico, a captura. A hora do aviso não serve: no de entrega, é a da entrega. */
function lerPagoEm(r: Registro): Date | null {
  const primeira = (datas: (Date | null)[]) => datas.reduce((a, b) => (b && (!a || b < a) ? b : a), null);
  return (
    primeira(lista(r.statuses).filter((s) => situacaoDaYampi(texto(s.alias, 100)).situacao === "paga").map((s) => data(s.created_at))) ??
    primeira(lista(r.transactions).map((t) => data(t.captured_at)))
  );
}

/** `null` = aviso que não se lê. */
export function lerAvisoDaYampi(evento: string, payload: unknown): LidoDaYampi | null {
  const r = registro(registro(payload).resource);
  const em = data(r.created_at);
  if (!em) return null;
  const meta = new Map(lista(r.metadata).map((m) => [m.key, m.value] as const).filter((m): m is [string, unknown] => typeof m[0] === "string"));
  const gj = texto(meta.get("gj"), 27);
  const comum: Comum = { em, contato: lerContato(r), gj: gj && CHAVE_RE.test(gj) ? gj : null };
  if (evento === "transaction.payment.refused") return { tipo: "recusa", ...comum };

  const proprio = id(r.id);
  if (!proprio) return null;
  if (evento === "cart.reminder") {
    const token = id(r.token);
    const link = texto(r.unauth_simulate_url, 2000);
    return {
      tipo: "carrinho", ...comum, id: proprio, compra: token ? `t:${token}` : `c:${proprio}`, origem: lerOrigem(r, meta), itens: lerItens(r),
      checkout: link ? caminhoLimpo(link) : null,
    };
  }
  if (!evento.startsWith("order.")) return null;
  const mudouEm = data(r.updated_at);
  if (!mudouEm) return null;
  const [token, carrinho] = [id(r.cart_token), id(meta.get("cart_id"))];
  return {
    tipo: "pedido", ...comum, id: proprio, compra: token ? `t:${token}` : carrinho ? `c:${carrinho}` : `p:${proprio}`,
    origem: lerOrigem(r, meta), itens: lerItens(r), numero: id(r.number), mudouEm, alias: texto(registro(dentro(r.status)).alias, 100),
    valor: numero(r.value_total), pagoEm: lerPagoEm(r),
  };
}
