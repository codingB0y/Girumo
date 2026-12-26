import { PLAN_CATALOG, type CatalogPlan, type PlanFeature } from "./plan-catalog";

/**
 * O que a loja lê quando o plano dela não dá um recurso (contrato 4 dos planos P, M e G). Puro (sem "server-only"):
 * a tela e a rota leem daqui.
 */

export type RecursoComTrava = Extract<PlanFeature, "full_site" | "ads" | "yampi" | "bling" | "audiences">;

/** O P não falta a ninguém: trava é sempre pelo M ou pelo G. */
export type TamanhoQueFalta = "m" | "g";

export type ForaDoPlano = { code: "fora_do_plano"; size: TamanhoQueFalta; error: string };

export const O_QUE_FAZ: Readonly<Record<RecursoComTrava, { titulo: string; texto: string }>> = {
  full_site: { titulo: "Site completo", texto: "Loja, produto, catálogo, quiz, oferta e blog, já desenhados. No P você tem a página do grupo." },
  ads: { titulo: "Anúncios", texto: "Quanto cada campanha de anúncio gastou, vendeu e voltou." },
  yampi: { titulo: "Yampi", texto: "O pedido da Yampi entra sozinho, com a origem." },
  bling: { titulo: "Bling", texto: "O pedido do Bling entra sozinho e avisa a Meta da venda." },
  audiences: { titulo: "Lista de compradoras", texto: "A lista de quem comprou, em dia no seu Google Ads." },
};

/** O menor tamanho do catálogo que dá o recurso. */
export function planoQueTem(recurso: RecursoComTrava): CatalogPlan {
  // Todo recurso com trava está em algum tamanho; o maior é a rede.
  return PLAN_CATALOG.find((plano) => plano.features.includes(recurso)) ?? PLAN_CATALOG[2];
}

export function ehForaDoPlano(corpo: unknown): corpo is ForaDoPlano {
  const c = corpo as Partial<ForaDoPlano> | null;
  return c?.code === "fora_do_plano" && (c.size === "m" || c.size === "g") && typeof c.error === "string";
}
