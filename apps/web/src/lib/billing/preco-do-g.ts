import "server-only";

import type Stripe from "stripe";

import { getSupabaseAdmin } from "@/lib/supabase/server";

import { planLabel } from "./plan-catalog";
import { G_PLAN } from "./setup-order-rule";

/**
 * O preço do G no Stripe, achado pela `lookup_key` e criado só no primeiro ok. O id vai para `plans.stripe_price_id`: é por ele
 * que o webhook reconhece o plano. O preço antigo do G não volta: quem paga por ele segue como está.
 */
export const LOOKUP_DO_G = "girumo_g_mensal";
export const PRODUTO_DO_G = `Girumo ${planLabel(G_PLAN)}`;

/** O motivo exato vai para o admin; a dona lê outra frase. */
export class PrecoDoGErro extends Error {}

type PortaDePrecos = {
  prices: Pick<Stripe["prices"], "list" | "create">;
  products: Pick<Stripe["products"], "create">;
};

function conferir(preco: Stripe.Price): Stripe.Price {
  const { unit_amount, currency, recurring } = preco;
  const certo = unit_amount === G_PLAN.priceCents && currency === "brl" && recurring?.interval === "month" && recurring.interval_count === 1 && recurring.usage_type !== "metered";
  if (certo) return preco;
  throw new PrecoDoGErro(`O preço ${preco.id} (${LOOKUP_DO_G}) não bate com o catálogo: ${unit_amount} ${currency} por ${recurring?.interval_count ?? 0} ${recurring?.interval ?? "vez"}, e devia ser ${G_PLAN.priceCents} brl por 1 month.`);
}

async function acharOuCriar(stripe: PortaDePrecos): Promise<Stripe.Price> {
  try {
    const { data } = await stripe.prices.list({ lookup_keys: [LOOKUP_DO_G], active: true, limit: 1 });
    if (data[0]) return conferir(data[0]);
    // Chaves fixas: dois primeiros oks ao mesmo tempo criam um produto e um preço só.
    const metadata = { plan_code: G_PLAN.code };
    const produto = await stripe.products.create({ name: PRODUTO_DO_G, metadata }, { idempotencyKey: `${LOOKUP_DO_G}:produto` });
    const preco = await stripe.prices.create(
      { product: produto.id, currency: "brl", unit_amount: G_PLAN.priceCents, recurring: { interval: "month" }, lookup_key: LOOKUP_DO_G, metadata },
      { idempotencyKey: `${LOOKUP_DO_G}:preco:${G_PLAN.priceCents}` },
    );
    return conferir(preco);
  } catch (e) {
    if (e instanceof PrecoDoGErro) throw e;
    throw new PrecoDoGErro(`O Stripe não deixou achar ou criar o preço do G: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** O plano e o preço do G, prontos para cobrar. Só grava `plans` se a coluna estiver vazia. */
export async function precoDoG(stripe: PortaDePrecos): Promise<{ planId: string; priceId: string }> {
  const ler = async () => {
    const { data, error } = await getSupabaseAdmin().from("plans").select("id, stripe_price_id").eq("code", G_PLAN.code).maybeSingle();
    if (error) throw new Error(`plans: ${error.message}`);
    if (!data) throw new PrecoDoGErro("O G não está em plans.");
    return data as { id: string; stripe_price_id: string | null };
  };
  let plano = await ler();
  const preco = await acharOuCriar(stripe);
  if (!plano.stripe_price_id) {
    const { error } = await getSupabaseAdmin().from("plans").update({ stripe_price_id: preco.id }).eq("id", plano.id).is("stripe_price_id", null);
    if (error) throw new Error(`plans: ${error.message}`);
    plano = await ler();
  }
  // Outro preço ali seria o antigo: cobrar pelo novo faria o webhook não reconhecer o plano.
  if (plano.stripe_price_id !== preco.id) throw new PrecoDoGErro(`plans guarda o preço ${plano.stripe_price_id} para o G, e o do Stripe é ${preco.id}.`);
  return { planId: plano.id, priceId: preco.id };
}
