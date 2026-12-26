import { createHash } from "node:crypto";
import type Stripe from "stripe";

/**
 * O portal do Stripe abre sem a troca de plano. Preço que saiu do catálogo pode seguir na lista de troca do portal, e quem
 * subisse por ali pagaria um plano e ficaria com outro.
 *
 * Se a configuração padrão da conta oferece a troca, o app usa uma cópia dela com a troca desligada, reconhecida pela
 * marca em `metadata`. O resto vem da padrão a cada abertura: o que o dono muda no Stripe continua valendo.
 *
 * O portal sempre abre. Qualquer falha aqui devolve `undefined` (a padrão), com registro: é por ele que se cancela.
 */

type Config = Stripe.BillingPortal.Configuration;
type CreateParams = Stripe.BillingPortal.ConfigurationCreateParams;
type UpdateParams = Stripe.BillingPortal.ConfigurationUpdateParams;

export const MARCA_DO_APP = { app: "girumo", uso: "portal_sem_troca_de_plano" };

/** Só códigos: a mensagem do Stripe pode trazer id de cliente. */
export type MotivoDaFalha = { tipo: string; codigo: string | null; status: number | null; campo: string | null };

export type AvisoDoPortal =
  | { evento: "troca_ligada"; resultado: "em_uso" | "criada" | "atualizada" | "nao_protegida" }
  | { evento: "falhou"; etapa: "listar" | "criar" | "atualizar" | "abrir"; motivo: MotivoDaFalha }
  | { evento: "sem_padrao" };

export function motivoDaFalha(error: unknown): MotivoDaFalha {
  const e = (error ?? {}) as { type?: unknown; name?: unknown; code?: unknown; statusCode?: unknown; param?: unknown };
  const texto = (v: unknown) => (typeof v === "string" ? v : null);
  return {
    tipo: texto(e.type) ?? texto(e.name) ?? "desconhecido",
    codigo: texto(e.code),
    status: typeof e.statusCode === "number" ? e.statusCode : null,
    campo: texto(e.param),
  };
}

/** O dono está esperando o portal abrir. */
const PRAZO: Stripe.RequestOptions = { timeout: 3_000, maxNetworkRetries: 1 };

const emOrdem = <T extends string>(lista: readonly T[] | null | undefined): T[] => [...(lista ?? [])].sort();

/** O que a cópia leva da padrão. Recurso desligado vai só com o interruptor: lista vazia é recusada em alguns campos. */
function recursos({ features: f }: Config): NonNullable<CreateParams["features"]> {
  const dados = emOrdem(f.customer_update.allowed_updates);
  const cancelar = f.subscription_cancel;
  const motivos = emOrdem(cancelar.cancellation_reason?.options);
  return {
    customer_update: f.customer_update.enabled && dados.length > 0 ? { enabled: true, allowed_updates: dados } : { enabled: false },
    invoice_history: { enabled: f.invoice_history.enabled },
    payment_method_update: {
      enabled: f.payment_method_update.enabled,
      ...(f.payment_method_update.enabled && f.payment_method_update.payment_method_configuration
        ? { payment_method_configuration: f.payment_method_update.payment_method_configuration }
        : {}),
    },
    subscription_cancel: cancelar.enabled
      ? {
          enabled: true,
          mode: cancelar.mode,
          // Rateio só existe no cancelamento imediato.
          proration_behavior: cancelar.mode === "immediately" ? cancelar.proration_behavior : "none",
          ...(cancelar.cancellation_reason?.enabled && motivos.length > 0
            ? { cancellation_reason: { enabled: true, options: motivos } }
            : {}),
        }
      : { enabled: false },
    subscription_update: { enabled: false },
  };
}

/** Criar não aceita campo vazio nos links: o que a padrão não tem fica de fora. */
function paraCriar(padrao: Config): CreateParams {
  const { headline, privacy_policy_url, terms_of_service_url } = padrao.business_profile;
  return {
    metadata: MARCA_DO_APP,
    business_profile: {
      ...(headline ? { headline } : {}),
      ...(privacy_policy_url ? { privacy_policy_url } : {}),
      ...(terms_of_service_url ? { terms_of_service_url } : {}),
    },
    ...(padrao.default_return_url ? { default_return_url: padrao.default_return_url } : {}),
    features: recursos(padrao),
  };
}

/** Atualizar mantém o que não é mandado: o que saiu da padrão vai vazio, para limpar. */
function paraAtualizar(padrao: Config): UpdateParams {
  const { headline, privacy_policy_url, terms_of_service_url } = padrao.business_profile;
  const features: NonNullable<UpdateParams["features"]> = recursos(padrao);
  if (features.subscription_cancel?.enabled) features.subscription_cancel.cancellation_reason ??= { enabled: false };
  if (features.payment_method_update?.enabled) {
    features.payment_method_update.payment_method_configuration ??= "";
  }
  return {
    business_profile: {
      headline: headline ?? "",
      privacy_policy_url: privacy_policy_url ?? "",
      terms_of_service_url: terms_of_service_url ?? "",
    },
    default_return_url: padrao.default_return_url ?? "",
    features,
  };
}

const ehDoApp = (c: Config) => c.metadata?.app === MARCA_DO_APP.app && c.metadata?.uso === MARCA_DO_APP.uso;

const igual = (padrao: Config, doApp: Config) =>
  !doApp.features.subscription_update.enabled &&
  JSON.stringify(paraAtualizar(padrao)) === JSON.stringify(paraAtualizar(doApp));

/** Id da configuração sem troca de plano, ou `undefined` para abrir com a padrão da conta. Nunca lança. */
export async function configuracaoDoPortal(
  stripe: Stripe,
  avisar: (aviso: AvisoDoPortal) => Promise<void>,
): Promise<string | undefined> {
  let etapa: "listar" | "criar" | "atualizar" = "listar";
  try {
    const todas: Config[] = [];
    for await (const c of stripe.billingPortal.configurations.list({ active: true, limit: 100 }, PRAZO)) todas.push(c);

    const padrao = todas.find((c) => c.is_default);
    if (!padrao) {
      await avisar({ evento: "sem_padrao" });
      return undefined;
    }
    if (!padrao.features.subscription_update.enabled) return undefined;

    // A mais antiga: duas aberturas que criaram ao mesmo tempo passam a usar a mesma.
    const doApp = todas.filter(ehDoApp).sort((a, b) => a.created - b.created || a.id.localeCompare(b.id))[0];
    if (doApp && igual(padrao, doApp)) {
      await avisar({ evento: "troca_ligada", resultado: "em_uso" });
      return doApp.id;
    }
    if (doApp) {
      etapa = "atualizar";
      await stripe.billingPortal.configurations.update(doApp.id, paraAtualizar(padrao), PRAZO);
      await avisar({ evento: "troca_ligada", resultado: "atualizada" });
      return doApp.id;
    }

    etapa = "criar";
    const params = paraCriar(padrao);
    // Duas aberturas juntas mandam a mesma chave, e o Stripe cria uma só. A hora entra porque ele repete a resposta por um
    // dia: sem ela, um erro passageiro ou uma configuração arquivada voltariam o dia todo.
    const hora = new Date().toISOString().slice(0, 13);
    const idempotencyKey = `portal-sem-troca:${hora}:${createHash("sha256").update(JSON.stringify(params)).digest("hex")}`;
    // Mais tentativas: a segunda recebe 409 enquanto a primeira ainda cria.
    const criada = await stripe.billingPortal.configurations.create(params, { ...PRAZO, maxNetworkRetries: 3, idempotencyKey });
    await avisar({ evento: "troca_ligada", resultado: "criada" });
    return criada.id;
  } catch (error) {
    await avisar({ evento: "falhou", etapa, motivo: motivoDaFalha(error) });
    // Só depois da lista se sabe que a troca está ligada, e aqui ela ficou à mostra.
    if (etapa !== "listar") await avisar({ evento: "troca_ligada", resultado: "nao_protegida" });
    return undefined;
  }
}
