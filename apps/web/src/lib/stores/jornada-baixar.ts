import "server-only";

import type { FichaDaPessoa } from "@/lib/jornada/pessoas";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { fichaDaPessoa } from "./jornada-relatorio";

/**
 * "Baixar os dados" (Jornada T3): tudo o que a Girumo ligou à pessoa, sem o teto de 200 da ficha. Os mesmos filtros de
 * `journey_person`, com `tenant_id` em toda consulta. Ficam de fora a loja e as chaves aleatórias do navegador.
 */

/** O PostgREST corta em 1.000 linhas por resposta. */
const PAGINA = 1000;
/** `in` vai no endereço: em pedaços, para não estourar o tamanho dele. */
const PEDACO = 100;
/** Por lista. Passou disso o pedido falha com aviso: arquivo cortado em silêncio pareceria completo. */
const TETO = 50_000;

export class DadosDemais extends Error {
  constructor() {
    super("Os dados desta pessoa passam de 50.000 linhas e não cabem num arquivo só. Fale com o suporte da Girumo.");
  }
}

function dentroDoTeto(linhas: Linha[]): Linha[] {
  if (linhas.length > TETO) throw new DadosDemais();
  return linhas;
}

type Linha = Record<string, unknown>;
type Consulta = {
  range(de: number, ate: number): PromiseLike<{ data: unknown; error: { code?: string } | null }>;
};

/** Anda até vir página vazia. `consulta` precisa terminar numa ordem sem empate. Só o código do erro sai daqui. */
async function tudo(tabela: string, consulta: () => Consulta): Promise<Linha[]> {
  const linhas: Linha[] = [];
  for (;;) {
    const { data, error } = await consulta().range(linhas.length, linhas.length + PAGINA - 1);
    if (error) throw new Error(`jornada-baixar ${tabela}: ${error.code || "sem código"}`);
    const pagina = (data ?? []) as Linha[];
    if (pagina.length === 0) return linhas;
    linhas.push(...pagina);
    dentroDoTeto(linhas);
  }
}

async function emPedacos(ids: readonly string[], ler: (pedaco: string[]) => Promise<Linha[]>): Promise<Linha[]> {
  const linhas: Linha[] = [];
  for (let i = 0; i < ids.length; i += PEDACO) {
    linhas.push(...(await ler(ids.slice(i, i + PEDACO))));
    dentroDoTeto(linhas);
  }
  return linhas;
}

const numero = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const ids = (linhas: readonly Linha[], coluna = "id") =>
  linhas.flatMap((l) => (typeof l[coluna] === "string" ? [l[coluna] as string] : []));

function navegadores(loja: string, ficha: FichaDaPessoa) {
  return tudo("journey_visitors", () =>
    getSupabaseAdmin()
      .from("journey_visitors")
      .select("id, code, device, person_via, person_at, consent, consent_at, consent_version, first_seen_at, last_seen_at")
      .eq("tenant_id", loja)
      .eq(ficha.anonima ? "id" : "person_id", ficha.id)
      .order("first_seen_at")
      .order("id"),
  );
}

function visitas(loja: string, ficha: FichaDaPessoa) {
  return tudo("journey_visits", () => {
    const q = getSupabaseAdmin()
      .from("journey_visits")
      .select(
        "id, started_at, last_at, surface, origin, person_via, person_at, landing_host, landing_path, referrer_host, " +
          "utm_source, utm_medium, utm_campaign, utm_term, utm_content, channel, kind, campaign, adset, ad, ad_id, keyword, " +
          "fbclid, gclid, gbraid, wbraid, ttclid, fbc, fbp, city, region, did, pages, products, contact_at, whatsapp_at, " +
          "cart_at, checkout_at, consent",
      )
      .eq("tenant_id", loja);
    return (ficha.anonima ? q.eq("visitor_id", ficha.id).is("person_id", null) : q.eq("person_id", ficha.id))
      .order("started_at")
      .order("id");
  });
}

const eventos = (loja: string, visitaIds: string[]) =>
  emPedacos(visitaIds, (pedaco) =>
    tudo("journey_events", () =>
      getSupabaseAdmin()
        .from("journey_events")
        .select("id, visit_id, kind, at, host, path, label, product, value, received_at")
        .eq("tenant_id", loja)
        .in("visit_id", pedaco)
        .order("at")
        .order("id"),
    ),
  );

async function chaves(loja: string, ficha: FichaDaPessoa): Promise<Linha[]> {
  if (ficha.anonima) return [];
  return tudo("journey_keys", () =>
    getSupabaseAdmin()
      .from("journey_keys")
      .select("kind, value, shared, source, first_seen_at, last_seen_at")
      .eq("tenant_id", loja)
      .eq("person_id", ficha.id)
      .order("kind")
      .order("value"),
  );
}

/** As conversas dela no WhatsApp do atendimento: só as horas. O texto não existe na Girumo. */
async function conversas(loja: string, ficha: FichaDaPessoa): Promise<Linha[]> {
  if (ficha.anonima) return [];
  return tudo("journey_talks", () =>
    getSupabaseAdmin()
      .from("journey_talks")
      .select("id, phone_key, started_at, first_in_at, last_in_at, last_out_at, first_reply_seconds, visit_id, ad_id, ctwa_clid")
      .eq("tenant_id", loja)
      .eq("person_id", ficha.id)
      .order("started_at")
      .order("id"),
  );
}

const COLUNAS_DA_VENDA =
  "id, order_id, bling_order_id, yampi_order_id, yampi_number, store_number, status, sold_at, paid_at, value, " +
  "first_purchase, items, declared, declared_at";

/**
 * As vendas dela e, à parte, as sem pessoa feitas num navegador dela: o aparelho pode ser de mais gente. A esquecida e a
 * que perdeu o pedido ficam de fora.
 */
async function vendas(loja: string, ficha: FichaDaPessoa, navegadorIds: string[]) {
  const base = () =>
    getSupabaseAdmin().from("journey_sales").select(COLUNAS_DA_VENDA).eq("tenant_id", loja).is("forgotten_at", null);
  const dela = ficha.anonima
    ? []
    : await tudo("journey_sales", () => base().eq("person_id", ficha.id).order("sold_at").order("id"));
  const doNavegador = await emPedacos(navegadorIds, (pedaco) =>
    tudo("journey_sales", () => base().is("person_id", null).in("visitor_id", pedaco).order("sold_at").order("id")),
  );
  const comPedido = (v: Linha) => Boolean(v.order_id || v.bling_order_id || v.yampi_order_id);
  // Visitante sem pessoa é o próprio navegador: não há o que separar.
  return ficha.anonima
    ? { dela: dentroDoTeto(doNavegador.filter(comPedido)), soPeloNavegador: [] }
    : { dela: dela.filter(comPedido), soPeloNavegador: doNavegador.filter(comPedido) };
}

async function pedidos(loja: string, linhas: Linha[]) {
  if (linhas.length === 0) return [];
  const vendaIds = ids(linhas);
  const pedidoIds = ids(linhas, "order_id");
  const creditos = await emPedacos(vendaIds, (pedaco) =>
    tudo("journey_sale_credits", () =>
      getSupabaseAdmin()
        .from("journey_sale_credits")
        .select("sale_id, model, via, certainty, visit_id, kind, channel, campaign, adset, ad, ad_id, keyword, landing")
        .eq("tenant_id", loja)
        .in("sale_id", pedaco)
        .order("sale_id")
        .order("model"),
    ),
  );
  const orders = await emPedacos(pedidoIds, (pedaco) =>
    tudo("orders", () =>
      getSupabaseAdmin().from("orders").select("id, value, created_at, source").eq("tenant_id", loja).in("id", pedaco).order("id"),
    ),
  );
  const itens = await emPedacos(pedidoIds, (pedaco) =>
    tudo("order_items", () =>
      getSupabaseAdmin()
        .from("order_items")
        .select("order_id, name, quantity, unit_price, position, id")
        .eq("tenant_id", loja)
        .in("order_id", pedaco)
        .order("order_id")
        .order("position")
        .order("id"),
    ),
  );
  const { data: bling, error } = await getSupabaseAdmin()
    .from("bling_connections")
    .select("status")
    .eq("tenant_id", loja)
    .eq("status", "ativa")
    .limit(1);
  if (error) throw new Error(`jornada-baixar bling_connections: ${error.code || "sem código"}`);
  const temBling = (bling?.length ?? 0) > 0;

  return linhas.map((v) => {
    // Como em `journey_person`: o pedido da Girumo manda no valor, na data e na situação.
    const o = orders.find((x) => x.id === v.order_id);
    const doPedido = itens.filter((i) => i.order_id === v.order_id && o);
    return {
      id: v.id,
      pedidoId: o?.id ?? null,
      em: o?.created_at ?? v.sold_at,
      pagoEm: v.paid_at ?? null,
      valor: numero(o?.value ?? v.value),
      situacao: o ? "paga" : v.status === "paga" && (temBling || v.bling_order_id) ? "aberta" : v.status,
      origem: v.bling_order_id || o?.source === "bling" ? "bling" : v.yampi_order_id ? "yampi" : "manual",
      numeroNaYampi: v.yampi_number ?? null,
      numeroNaLoja: v.store_number ?? null,
      primeiraCompra: v.first_purchase ?? null,
      comoConheceu: v.declared ?? null,
      contadaEm: v.declared_at ?? null,
      itens:
        Array.isArray(v.items) && v.items.length > 0
          ? v.items
          : doPedido.map((i) => ({ nome: i.name, sku: null, quantidade: numero(i.quantity), preco: numero(i.unit_price) })),
      creditos: creditos
        .filter((c) => c.sale_id === v.id)
        .map((c) => ({
          modelo: c.model, via: c.via, certeza: c.certainty, visita: c.visit_id, tipo: c.kind, canal: c.channel,
          campanha: c.campaign, conjunto: c.adset, anuncio: c.ad, idDoAnuncio: c.ad_id, palavra: c.keyword, pagina: c.landing,
        })),
    };
  });
}

const AVISO_DO_NAVEGADOR =
  "Estes pedidos não têm o nome desta pessoa: só foram feitos num navegador que ela usou. Podem ser de outra pessoa que " +
  "usa o mesmo aparelho. Confira antes de entregar.";

/** `null` quando não é desta loja (ou já foi esquecida). Pessoa unida abre a que ficou. */
export async function dadosParaBaixar(tenantId: string, id: string) {
  const ficha = await fichaDaPessoa(tenantId, id);
  if (!ficha) return null;
  const aparelhos = await navegadores(tenantId, ficha);
  const vistas = await visitas(tenantId, ficha);
  const doQueFez = await eventos(tenantId, ids(vistas));
  const identificadores = await chaves(tenantId, ficha);
  const chamadas = await conversas(tenantId, ficha);
  const { dela, soPeloNavegador } = await vendas(tenantId, ficha, ids(aparelhos));
  const compras = await pedidos(tenantId, dela);
  const talvezDeOutra = await pedidos(tenantId, soPeloNavegador);

  return {
    pessoa: {
      nome: ficha.nome, telefone: ficha.telefone, identificada: !ficha.anonima, temEmail: ficha.temEmail, desde: ficha.desde,
    },
    chaves: identificadores.map((k) => ({
      tipo: k.kind, valor: k.shared ? null : k.value, compartilhada: k.shared, origem: k.source, primeiraVez: k.first_seen_at, ultimaVez: k.last_seen_at,
    })),
    navegadores: aparelhos.map((n) => ({
      codigo: n.code, aparelho: n.device, ligadoPor: n.person_via, ligadoEm: n.person_at, consentimento: n.consent,
      consentimentoEm: n.consent_at, versaoDoAviso: n.consent_version, primeiraVez: n.first_seen_at, ultimaVez: n.last_seen_at,
    })),
    visitas: vistas.map((v) => ({
      id: v.id, em: v.started_at, ate: v.last_at, superficie: v.surface, medida: v.origin !== "retroativo",
      ligadaPor: v.person_via, ligadaEm: v.person_at, site: v.landing_host, pagina: v.landing_path, veioDoSite: v.referrer_host,
      utmSource: v.utm_source, utmMedium: v.utm_medium, utmCampaign: v.utm_campaign, utmTerm: v.utm_term, utmContent: v.utm_content,
      canal: v.channel, tipo: v.kind, campanha: v.campaign, conjunto: v.adset, anuncio: v.ad, idDoAnuncio: v.ad_id, palavra: v.keyword,
      fbclid: v.fbclid, gclid: v.gclid, gbraid: v.gbraid, wbraid: v.wbraid, ttclid: v.ttclid, fbc: v.fbc, fbp: v.fbp,
      cidade: v.city, estado: v.region, fez: v.did, paginas: v.pages, produtos: v.products, contatoEm: v.contact_at,
      whatsappEm: v.whatsapp_at, sacolaEm: v.cart_at, pagamentoEm: v.checkout_at, consentimento: v.consent,
    })),
    eventos: doQueFez.map((e) => ({
      visita: e.visit_id, tipo: e.kind, em: e.at, site: e.host, pagina: e.path, texto: e.label, produto: e.product,
      valor: numero(e.value), recebidoEm: e.received_at,
    })),
    ...(chamadas.length > 0 && {
      conversasNoWhatsapp: chamadas.map((c) => ({
        numeroDaLoja: c.phone_key, comecou: c.started_at, primeiraMensagem: c.first_in_at, ultimaMensagem: c.last_in_at, ultimaResposta: c.last_out_at,
        segundosAteAResposta: c.first_reply_seconds, visita: c.visit_id, idDoAnuncio: c.ad_id, cliqueDoAnuncio: c.ctwa_clid,
      })),
    }),
    grupos: ficha.grupos, // sem teto em `journey_person`
    pedidos: compras,
    ...(talvezDeOutra.length > 0 && { pedidosSoPeloNavegador: { aviso: AVISO_DO_NAVEGADOR, pedidos: talvezDeOutra } }),
  };
}
