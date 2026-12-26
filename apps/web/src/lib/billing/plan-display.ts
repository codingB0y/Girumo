/**
 * Como o catálogo de planos vira oferta na tela.
 *
 * Separado do componente porque decidir O QUE oferecer é regra, não layout — e
 * a regra tem duas armadilhas que só aparecem em produção: oferecer o FREE a
 * quem já está nele (um convite a não fazer nada) e oferecer plano sem
 * `stripe_price_id`, que leva a um checkout respondendo 400. Botão que só pode
 * falhar é pior que botão ausente.
 */
import { PLAN_CATALOG, planByCode, planLabel, planShortLabel } from "./plan-catalog";

export type PlanoFechado = { name: string; priceCents: number };

/**
 * O plano fechado com a gente: aparece com o botão do WhatsApp, nunca com o de assinar. Nome e preço são os do banco, para o
 * painel e o site dizerem o mesmo a toda hora; os do catálogo do código só quando a linha não veio.
 */
export function planoComAGente(catalogo: readonly PlanoCatalogo[]): PlanoFechado {
  const linha = Array.isArray(catalogo) ? catalogo.find((p) => fechadoComAGente(p?.code)) : undefined;
  const doCodigo = PLAN_CATALOG.find((plano) => plano.sale === "assisted")!;
  return { name: linha?.name || planLabel(doCodigo), priceCents: linha?.price_cents || doCodigo.priceCents };
}

/** `true` para o plano que ela não assina sozinha, tenha preço no Stripe ou não. */
export function fechadoComAGente(code: string | null | undefined): boolean {
  return planByCode(code)?.sale === "assisted";
}

/**
 * "plano M", para dentro de frase. Pelo código: o nome no banco muda em outro minuto que o do código. Fora do catálogo
 * vale o nome do banco, e sem nome volta vazio.
 */
export function planoNaFrase(code: string | null | undefined, nome: string | null | undefined): string {
  const doCatalogo = planByCode(code);
  if (doCatalogo) return planShortLabel(doCatalogo);
  const limpo = nome?.trim();
  return limpo ? `plano ${limpo}` : "";
}

export type PlanoCatalogo = {
  code: string;
  name: string;
  price_cents: number | null;
  stripe_price_id: string | null;
  sort_order?: number | null;
};

/**
 * Preço em reais, sem centavos quando eles são zero.
 *
 * "R$ 197,00" num card de assinatura só adiciona ruído: os preços do catálogo
 * são redondos. Quando não forem, os centavos aparecem.
 */
export function formatarPreco(cents: number): string {
  const reais = cents / 100;
  const temCentavos = cents % 100 !== 0;
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: temCentavos ? 2 : 0,
    maximumFractionDigits: temCentavos ? 2 : 0,
  })
    .format(reais)
    .replace(/ /g, " ");
}

/**
 * Os planos que ela assina sozinha, com o nome do catálogo do código. O fechado com a gente fica de fora.
 *
 * Nunca lança: esta lista alimenta um paywall que abre EM CIMA de um erro. Se
 * ela estourasse, o cliente perderia também a mensagem que explicava o
 * bloqueio.
 */
export function planosParaOferecer<T extends PlanoCatalogo>(catalogo: readonly T[]): T[] {
  if (!Array.isArray(catalogo)) return [];

  return catalogo
    .filter(
      (p) =>
        p &&
        typeof p.code === "string" &&
        !fechadoComAGente(p.code) &&
        typeof p.price_cents === "number" &&
        p.price_cents > 0 &&
        typeof p.stripe_price_id === "string" &&
        p.stripe_price_id.length > 0,
    )
    .sort((a, b) => (a.sort_order ?? 999) - (b.sort_order ?? 999))
    .map((p) => {
      const doCatalogo = planByCode(p.code);
      return doCatalogo ? { ...p, name: planLabel(doCatalogo) } : p;
    });
}
