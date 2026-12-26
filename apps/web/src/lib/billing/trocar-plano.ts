import type Stripe from "stripe";

import { hasLiveSubscription } from "./courtesy";
import { dadoAMao, metadataBase } from "./manual-grant";
import { planByCode, type CatalogPlan, type PlanFeature } from "./plan-catalog";
import { normalizePlanCode } from "./plan-codes";
import { planFeaturesChange, SWITCHES, type Switch } from "./plan-features";
import { isAddon } from "./stripe-webhook";

/**
 * Trocar entre P e M pelo painel: pode ou não pode, o que vai para o Stripe e o que a tela diz antes. Puro: quem lê e chama é
 * `trocar-plano-loja.ts`. O plano, o preço guardado e as funções quem grava é o webhook.
 */

/** Quanto a prévia vale: passou disso, a tela pede outra. */
const VALIDADE_S = 15 * 60;
/** Folga entre o relógio de quem calculou e o de quem confere. */
const FOLGA_S = 5;

export type MotivoDaRecusa =
  | "com_o_g"
  | "montagem"
  | "plano_dado"
  | "cobranca_pendente"
  | "cobranca_saindo"
  | "cancelamento_marcado"
  | "sem_assinatura"
  | "caso_especial";
export type Saida = "whatsapp" | "portal" | "assinar" | "previa";
export type Recusa = { tipo: "recusa"; code: MotivoDaRecusa; saida: Saida; error: string };

export type FatosDaTroca = {
  tenantId: string;
  /** Código do plano pedido. */
  alvo: string;
  /** Todas as do cliente da loja, lidas agora no Stripe. */
  assinaturas: readonly Stripe.Subscription[];
  /** O plano que a assinatura cobra (`plano-da-assinatura.ts`), e não o da linha do banco. */
  planoAtual: string | null;
  /** Da linha do banco só sai o plano dado à mão: ele não existe no Stripe. */
  linha: { status: string | null; planoDaLinha: string | null; metadata: unknown } | null;
  /** Há montagem do G aberta (`setup_orders`)? */
  montagemAberta: boolean;
  /** O preço do plano pedido, lido no Stripe. */
  precoNovo: Stripe.Price | null;
};

export type DecisaoDaTroca =
  | Recusa
  | { tipo: "nada_muda" }
  | { tipo: "troca"; sub: Stripe.Subscription; de: CatalogPlan; para: CatalogPlan; precoNovo: Stripe.Price };

const FRASE: Record<MotivoDaRecusa, { saida: Saida; error: string }> = {
  com_o_g: { saida: "whatsapp", error: "O G a gente fecha com você no WhatsApp." },
  montagem: { saida: "whatsapp", error: "A montagem do G está em andamento. Para mudar de plano, fale com a gente no WhatsApp." },
  plano_dado: { saida: "whatsapp", error: "Seu plano foi liberado pela gente. Para mudar, fale com a gente no WhatsApp." },
  cobranca_pendente: { saida: "portal", error: "Tem uma cobrança em aberto. Acerte em Gerenciar cobrança e troque depois." },
  cobranca_saindo: { saida: "previa", error: "A cobrança deste mês está saindo agora. Confira de novo daqui a duas horas." },
  cancelamento_marcado: { saida: "portal", error: "Você marcou o cancelamento. Desfaça em Gerenciar cobrança e troque depois." },
  sem_assinatura: { saida: "assinar", error: "Você ainda não tem uma assinatura. Assine o plano que quer." },
  caso_especial: { saida: "whatsapp", error: "Sua assinatura tem um combinado à parte. Para mudar de plano, fale com a gente no WhatsApp." },
};
const recusa = (code: MotivoDaRecusa): Recusa => ({ tipo: "recusa", code, ...FRASE[code] });

/** O plano que ela assina e troca sozinha: P ou M. */
export function planoQueTroca(code: string | null | undefined): CatalogPlan | null {
  const plano = planByCode(code);
  return plano?.sale === "trial" ? plano : null;
}

/** As assinaturas de PLANO que ainda podem cobrar. O add-on é outra assinatura e não conta. */
export function planosVivos(assinaturas: readonly Stripe.Subscription[]): Stripe.Subscription[] {
  return assinaturas.filter((s) => !isAddon(s.metadata) && hasLiveSubscription([s.status]));
}

/**
 * A fatura deste ciclo ainda não foi paga, com a assinatura já `active`: `open` é o boleto emitido; `draft`, a renovação que o
 * Stripe fecha e cobra em cerca de uma hora. Trocar agora prometeria "hoje não cobra nada" em cima dela.
 */
function faturaDoCiclo(sub: Stripe.Subscription, status: "open" | "draft"): boolean {
  const fatura = sub.latest_invoice;
  return !!fatura && typeof fatura === "object" && fatura.status === status && fatura.amount_remaining > 0;
}

/** Trocar de ciclo ou sair de preço zero cobra na hora, e a tela promete que hoje não cobra nada. */
function precosCombinam(atual: Stripe.Price, novo: Stripe.Price): boolean {
  return (
    novo.active &&
    !!atual.unit_amount &&
    !!novo.unit_amount &&
    atual.currency === novo.currency &&
    !!novo.recurring &&
    atual.recurring?.interval === novo.recurring.interval &&
    atual.recurring.interval_count === novo.recurring.interval_count
  );
}

/** O plano dado à mão vale agora? O rastro fica na linha de quem ganhou e depois assinou: aí o plano dela é o da assinatura. */
function valeODadoAMao(linha: FatosDaTroca["linha"], temAssinatura: boolean): boolean {
  if (!linha || !dadoAMao(linha.metadata)) return false;
  if (!temAssinatura) return linha.status === "active";
  return normalizePlanCode(linha.planoDaLinha) !== normalizePlanCode(metadataBase(linha.metadata).plan_code);
}

export function decidirTroca(f: FatosDaTroca): DecisaoDaTroca {
  const para = planoQueTroca(f.alvo);
  if (!para) return recusa("com_o_g");
  if (f.montagemAberta) return recusa("montagem");

  const vivas = planosVivos(f.assinaturas);
  if (valeODadoAMao(f.linha, vivas.length > 0)) return recusa("plano_dado");
  const [sub] = vivas;
  if (!sub) return recusa("sem_assinatura");
  if (vivas.length > 1 || sub.metadata.tenant_id !== f.tenantId) return recusa("caso_especial");

  if (f.planoAtual && planByCode(f.planoAtual)?.sale === "assisted") return recusa("com_o_g");
  const de = planoQueTroca(f.planoAtual);
  if (!de) return recusa("caso_especial");
  if (de.code === para.code) return { tipo: "nada_muda" };

  if ((sub.status !== "active" && sub.status !== "trialing") || faturaDoCiclo(sub, "open")) return recusa("cobranca_pendente");
  if (sub.cancel_at_period_end || sub.cancel_at != null) return recusa("cancelamento_marcado");
  if (faturaDoCiclo(sub, "draft")) return recusa("cobranca_saindo");

  const item = sub.items.data[0];
  if (sub.items.data.length !== 1 || sub.schedule || sub.pause_collection || !f.precoNovo || !precosCombinam(item.price, f.precoNovo)) {
    return recusa("caso_especial");
  }
  return { tipo: "troca", sub, de, para, precoNovo: f.precoNovo };
}

function voltaDaCobranca(sub: Stripe.Subscription): number | null {
  const data = Date.parse(sub.metadata.courtesy_until ?? "");
  return Number.isNaN(data) ? null : data;
}

/**
 * Meses grátis (`courtesy.ts`): o cupom de 100% vivo, ou a cobrança que ainda vai voltar. O cupom vence uns dias antes do
 * último mês zerado acabar, e nesses dias só a data responde.
 */
export function emCortesia(sub: Stripe.Subscription, agora: Date): boolean {
  if ((voltaDaCobranca(sub) ?? 0) > agora.getTime()) return true;
  return sub.discounts.some((d) => {
    if (typeof d === "string") return false;
    const cupom = d.source.coupon;
    return !!cupom && typeof cupom === "object" && cupom.percent_off === 100 && (d.end === null || d.end * 1000 > agora.getTime());
  });
}

export type Troca = {
  sub: Stripe.Subscription;
  precoNovo: Stripe.Price;
  /** Id da linha de `plans`. */
  planId: string;
  planCode: string;
  /** Em segundos: a mesma na prévia e na troca. */
  prorationDate: number;
  agora: Date;
};

/** Igual nas duas chamadas: é isto que faz o valor visto ser o valor cobrado. */
function mudanca({ sub, precoNovo, prorationDate, agora }: Troca) {
  const items = [{ id: sub.items.data[0].id, price: precoNovo.id }];
  // Sem rateio não existe data de rateio: o Stripe recusa as duas juntas.
  return emCortesia(sub, agora)
    ? { items, proration_behavior: "none" as const }
    : { items, proration_behavior: "create_prorations" as const, proration_date: prorationDate };
}

export function paramsDaPrevia(t: Troca): Stripe.InvoiceCreatePreviewParams {
  return { subscription: t.sub.id, subscription_details: mudanca(t) };
}

/** O item e o metadata juntos: separados, um evento sairia com o preço novo e o plano velho. */
export function paramsDaTroca(t: Troca): Stripe.SubscriptionUpdateParams {
  return { ...mudanca(t), metadata: { plan_id: t.planId, plan_code: t.planCode } };
}

export function chaveDaTroca({ sub, precoNovo, prorationDate }: Troca): string {
  return `trocar-plano:${sub.id}:${sub.items.data[0].price.id}:${precoNovo.id}:${prorationDate}`;
}

/** A data volta da tela: tem de ser recente e do ciclo de agora. */
export function dataDaPreviaVale(data: unknown, sub: Stripe.Subscription, agora: Date): data is number {
  if (typeof data !== "number" || !Number.isInteger(data)) return false;
  const idade = agora.getTime() / 1000 - data;
  return idade >= -FOLGA_S && idade <= VALIDADE_S && data >= sub.items.data[0].current_period_start;
}

export type Previa = {
  fase: "ativa" | "teste" | "cortesia";
  /** A próxima cobrança. */
  quando: string;
  mensalCents: number;
  /** O acerto dos dias DESTA troca: positivo soma, negativo desconta. O de uma troca anterior só entra no total. */
  diferencaCents: number;
  /** Quanto essa fatura cobra, com desconto e crédito que a loja já tinha. */
  totalCents: number;
  cortesiaAte: string | null;
};

const ehAcertoDe = (data: number) => (l: Stripe.InvoiceLineItem): boolean =>
  l.period.start === data && (l.parent?.subscription_item_details ?? l.parent?.invoice_item_details)?.proration === true;

export function previaDaFatura(fatura: Stripe.Invoice, { sub, precoNovo, prorationDate, agora }: Troca): Previa {
  const cortesia = emCortesia(sub, agora);
  const volta = voltaDaCobranca(sub);
  const fim = sub.status === "trialing" && sub.trial_end ? sub.trial_end : sub.items.data[0].current_period_end;
  return {
    fase: cortesia ? "cortesia" : sub.status === "trialing" ? "teste" : "ativa",
    quando: new Date(fim * 1000).toISOString(),
    mensalCents: precoNovo.unit_amount ?? 0,
    diferencaCents: fatura.lines.data.filter(ehAcertoDe(prorationDate)).reduce((soma, l) => soma + l.amount, 0),
    totalCents: fatura.amount_due,
    cortesiaAte: cortesia && volta && volta > agora.getTime() ? new Date(volta).toISOString() : null,
  };
}

export type OQueMuda = { ganha: PlanFeature[]; perde: PlanFeature[]; fica: PlanFeature[] };

/**
 * O que a loja passa a ter, o que para e o que fica, entre os recursos que os dois planos não têm em comum. Sai da mesma regra
 * que o webhook aplica: o que o admin ligou à mão fica.
 */
export function oQueMuda(i: {
  de: CatalogPlan;
  para: CatalogPlan;
  switches: Readonly<Record<Switch, boolean>>;
  /** `tenant_settings.plan_features`: nula é loja de antes, sem trava. */
  lista: readonly string[] | null;
  /** Conectada, ou com Recuperar ou Rastreio: a trava da Yampi não vale para ela. */
  yampiEmUso: boolean;
}): OQueMuda {
  // O Instagram não muda entre o P e o M: o add-on não entra na conta.
  const { turnOff } = planFeaturesChange({ plan: i.para, switches: i.switches, current: i.lista, instagramAddonLive: true });
  const temChave = (f: PlanFeature): f is Switch => (SWITCHES as readonly PlanFeature[]).includes(f);
  const antes = (f: PlanFeature) => (temChave(f) ? i.switches[f] : i.lista === null || i.lista.includes(f));
  const seguem = (f: PlanFeature): boolean => {
    if (temChave(f)) return i.switches[f] && !turnOff.includes(f);
    // O pedido da Yampi só conta como venda com a Jornada ligada.
    return f === "yampi" && i.yampiEmUso && seguem("journey");
  };
  // O que o admin desligou à mão já não estava com ela: não para agora.
  const perdidos = i.de.features.filter((f) => !i.para.features.includes(f) && antes(f));
  return {
    ganha: i.para.features.filter((f) => !i.de.features.includes(f) && !antes(f)),
    perde: perdidos.filter((f) => !seguem(f)),
    fica: perdidos.filter(seguem),
  };
}
