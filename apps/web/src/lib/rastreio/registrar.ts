import "server-only";

import { tenantGrantsPlan } from "@/lib/billing/entitlements";
import { canaisDoAviso, ehEtapaComAviso, mudancaParaAvisar, recenteNaYampi } from "@/lib/rastreio/avisar";
import { emailDoProblemaParaLoja } from "@/lib/rastreio/avisar-loja-por-email";
import { pepperDoRastreio } from "@/lib/rastreio/documento";
import { enviarAvisoPorEmail } from "@/lib/rastreio/enviar-email";
import { pedidoDaYampi } from "@/lib/rastreio/pedido-yampi";
import type { Canal, OrigemDoPedido, PedidoGravado, PedidoParaGravar, RastreioConfig } from "@/lib/rastreio/tipos";
import { criarAvisos } from "@/lib/stores/rastreio-avisos";
import { lerConfig } from "@/lib/stores/rastreio-config";
import { gravarPedido } from "@/lib/stores/rastreio-pedidos";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/** Eventos da Yampi que registram pedido (carrinho não). */
export const EVENTOS_DO_RASTREIO = ["order.created", "order.paid", "order.status.updated"] as const;

/** Código do Postgres para violação de índice único. */
const UNIQUE_VIOLATION = "23505";

export type DepsRegistrar = {
  pepper: () => string;
  gravarPedido: (tenantId: string, pedido: PedidoParaGravar, origem: OrigemDoPedido) => Promise<PedidoGravado>;
  lerConfig: (tenantId: string) => Promise<RastreioConfig | null>;
  planoAtivo: (tenantId: string) => Promise<boolean>;
  criarAvisos: typeof criarAvisos;
  avisarLoja: (tenantId: string, pedido: { id: string; numero: string }) => Promise<boolean>;
  /** Nunca lança: a falha vira retentativa no cron. */
  enviarEmail: (tenantId: string, avisoId: string) => Promise<boolean>;
  agora: () => Date;
};

/**
 * Sininho da loja: uma notificação por pedido com problema, apontando para Entregas. O e-mail aos donos sai
 * logo depois de o sininho nascer (então também uma vez por pedido); ele nunca lança, e o sininho gravado
 * não vira erro. O webhook da Yampi e a passada do Melhor Envio chegam aqui juntos: a busca evita o insert
 * no caso comum, e o índice único `notifications_rastreio_problema_unico` resolve a corrida (quem perde recebe
 * 23505 e não avisa de novo).
 */
export async function avisarLojaDoProblema(
  tenantId: string,
  pedido: { id: string; numero: string },
  deps: { emailDoProblema: typeof emailDoProblemaParaLoja } = { emailDoProblema: emailDoProblemaParaLoja },
): Promise<boolean> {
  const db = getSupabaseAdmin();
  const href = `/painel/vendas/entregas?pedido=${pedido.id}`;
  const achou = await db.from("notifications").select("id").eq("tenant_id", tenantId).eq("type", "rastreio_problema").eq("href", href).limit(1);
  if (achou.error) throw new Error(achou.error.message);
  if ((achou.data ?? []).length > 0) return false;
  const { error } = await db.from("notifications").insert({
    tenant_id: tenantId,
    type: "rastreio_problema",
    title: `Problema na entrega do pedido nº ${pedido.numero}`,
    body: "A transportadora não conseguiu entregar. Fale com a compradora.",
    href,
  });
  if (error?.code === UNIQUE_VIOLATION) return false;
  if (error) throw new Error(error.message);
  await deps.emailDoProblema(tenantId, pedido);
  return true;
}

const DEPS: DepsRegistrar = {
  pepper: pepperDoRastreio, gravarPedido, lerConfig, planoAtivo: tenantGrantsPlan, criarAvisos,
  avisarLoja: avisarLojaDoProblema, enviarEmail: enviarAvisoPorEmail,
  agora: () => new Date(),
};

/**
 * Grava o pedido da Yampi e cria os avisos da etapa nova. Nenhum dado do pedido entra em erro ou log.
 * O sininho do problema vem antes dos avisos e não depende de `mudou`: é idempotente, então a retentativa
 * o recria se ele falhou — o aviso da compradora diz "a loja já foi avisada".
 * // ponytail: falha entre gravar e criar os avisos perde o aviso daquela etapa (a retentativa vê `mudou = false`);
 * a página fica certa. Subir para "avisos criados na RPC" se aparecer na prova.
 */
export async function registrarPedidoDaYampi(
  tenantId: string,
  payload: unknown,
  origem: OrigemDoPedido,
  deps: DepsRegistrar = DEPS,
): Promise<{ gravado: PedidoGravado; avisos: { id: string; canal: Canal }[] } | null> {
  const pedido = pedidoDaYampi(payload, deps.pepper());
  if (!pedido) {
    console.warn(`[rastreio] ${tenantId}: pedido da Yampi fora do formato (${origem})`);
    return null;
  }
  const gravado = await deps.gravarPedido(tenantId, pedido, origem);
  const avisos = await avisarEtapaNova(tenantId, gravado, { origem, atualizadoEm: pedido.atualizadoNaYampi, numero: pedido.numero }, deps);
  return { gravado, avisos };
}

/**
 * O que vem depois de gravar a etapa, para o pedido da Yampi e para o marco do Melhor Envio: sininho do
 * problema e avisos da matriz. `atualizadoEm` é quando a etapa aconteceu na origem (o `updated_at` da Yampi
 * ou a data do marco); acima de 3 dias não avisa.
 */
export async function avisarEtapaNova(
  tenantId: string,
  gravado: PedidoGravado,
  e: { origem: OrigemDoPedido; atualizadoEm: string; numero: string },
  deps: DepsRegistrar = DEPS,
): Promise<{ id: string; canal: Canal }[]> {
  const { origem, atualizadoEm: atualizadoNaYampi } = e;
  const agora = deps.agora();
  const avisar = mudancaParaAvisar({ gravado, origem, atualizadoNaYampi, agora });
  const sininho = gravado.etapa === "problema" && origem !== "importacao" && recenteNaYampi(atualizadoNaYampi, agora);
  if (!avisar && !sininho) return [];

  const [plano, config] = await Promise.all([deps.planoAtivo(tenantId), deps.lerConfig(tenantId)]);
  if (!plano || !config) return [];
  if (sininho) await deps.avisarLoja(tenantId, { id: gravado.id, numero: e.numero });
  if (!avisar) return [];

  const canais = canaisDoAviso({
    gravado, origem, atualizadoNaYampi, agora, matriz: config.matrix,
    paradoEm: gravado.paradoEm, temTelefone: gravado.temTelefone, temEmail: gravado.temEmail,
  });
  const avisos = canais.length > 0 && ehEtapaComAviso(gravado.etapa)
    ? await deps.criarAvisos(tenantId, gravado.id, gravado.etapa, canais)
    : [];
  // Na hora só pelo webhook, com `await` (o registrar já roda no `after()` do aviso da Yampi). Na varredura,
  // o passo "e-mails" do cron, logo depois e com teto por rodada, manda.
  if (origem === "aviso") for (const aviso of avisos) if (aviso.canal === "email") await deps.enviarEmail(tenantId, aviso.id);
  return avisos;
}
