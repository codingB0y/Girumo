import { after } from "next/server";
import { mensagensDaConversa } from "@/lib/ig/conversas/mensagens-da-conversa";
import { tratarEvento, type Ambiente, type Desfecho } from "@/lib/ig/engine/handle-event";
import { linkDoConvite, novoRef } from "@/lib/ig/engine/link";
import { midiaDoFluxo } from "@/lib/ig/midia-do-fluxo";
import { zernioApiKey, zernioWebhookSecret } from "@/lib/ig/segredos";
import { assinaturaConfere } from "@/lib/ig/transport/signature";
import { createZernioTransport } from "@/lib/ig/transport/zernio";
import { comAckAdiantado } from "@/lib/ig/webhook/ack";
import { ehDeOutraPlataforma, lerEvento } from "@/lib/ig/webhook/events";
import { createZernioInbox } from "@/lib/ig/zernio-inbox";
import { getAccountByProviderId, setAccountStatus } from "@/lib/stores/ig-accounts";
import { getConversationByIgUserId, recordConversationEvent, touchConversation, updateConversation } from "@/lib/stores/ig-conversations";
import { applyContact, getContactByIgUserId } from "@/lib/stores/ig-contacts";
import { listLiveFlows } from "@/lib/stores/ig-flows";
import { claimWaitingRun, countRunsStartedSince, createRun, getRunBySourceId, getRunResumedBy, getWaitingRun, hasRecentRun, listRunSteps, purgeOldRuns, recordStep, retakeStalledRun, updateRun } from "@/lib/stores/ig-runs";
import { getTenantSettings } from "@/lib/stores/tenant-settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// O ack sai em segundos; o resto é para o run que segue mandando foto ou vídeo (até 60 s cada) depois dele.
export const maxDuration = 300;

const RETENCAO_DIAS = 90;

function ambiente(soltarAck: () => void, segurarAteTerminar: Ambiente["segurarAteTerminar"]): Ambiente {
  return {
    transport: createZernioTransport({ apiKey: zernioApiKey() }),
    now: () => new Date(),
    novoRef,
    contaPorIdDaZernio: getAccountByProviderId,
    mudarEstadoDaConta: setAccountStatus,
    lojaLiberada: async (tenantId) => (await getTenantSettings(tenantId)).instagramEnabled,
    fluxosNoAr: listLiveFlows,
    runs: { criar: createRun, porOrigem: getRunBySourceId, atualizar: updateRun, passo: recordStep, iniciadosDesde: countRunsStartedSince, entradaRecente: hasRecentRun, esperando: getWaitingRun, reivindicar: claimWaitingRun, passos: listRunSteps, retomadoPor: getRunResumedBy, retomarParado: retakeStalledRun },
    link: linkDoConvite,
    midia: midiaDoFluxo,
    soltarAck,
    contatos: { ler: getContactByIgUserId, aplicar: applyContact },
    conversas: { ler: getConversationByIgUserId, tocar: touchConversation, evento: recordConversationEvent },
    mensagens: (accountId, conversationId) => mensagensDaConversa(createZernioInbox({ apiKey: zernioApiKey() }), accountId, conversationId),
    atualizarConversa: updateConversation,
    segurarAteTerminar,
  };
}

// ponytail: retenção de 90 dias sem cron — uma limpeza por atendimento novo, depois da resposta.
const limpar = (tenantId: string) => purgeOldRuns(tenantId, new Date(Date.now() - RETENCAO_DIAS * 86_400_000).toISOString()).catch(() => {});

/** O run que seguiu depois do ack: ninguém reenvia o evento, então o que sobrou só fica no log (a conversa vai para Aguardando você). */
async function terminarDepoisDoAck(tarefa: Promise<Desfecho>, seguras: readonly Promise<unknown>[]): Promise<void> {
  try {
    const d = await tarefa;
    if (d.kind === "retry") console.error("[ig/webhook] parou depois do ack:", d.reason);
    if (d.kind === "handled") await limpar(d.tenantId);
  } catch (e) {
    console.error("[ig/webhook] falhou depois do ack:", e instanceof Error ? e.name : typeof e);
  }
  await Promise.allSettled(seguras);
}

// POST /api/ig/webhook — sem sessão (PROVIDER_WEBHOOKS). Assinatura do corpo cru em
// tempo constante; evento em zod; 202 para tudo que não é nosso (o endpoint não
// vira oráculo); 500 só quando vale a Zernio reenviar.
export async function POST(req: Request) {
  const cru = await req.text();
  if (!assinaturaConfere(cru, req.headers.get("x-zernio-signature"), zernioWebhookSecret())) return new Response("Assinatura inválida.", { status: 401 });
  let json: unknown;
  try {
    json = JSON.parse(cru);
  } catch {
    return new Response("Corpo inválido.", { status: 400 });
  }
  if (ehDeOutraPlataforma(json)) return new Response(null, { status: 202 });
  const ev = lerEvento(json);
  if (!ev) return new Response(null, { status: 202 });

  // Depois do ack o `after` da resposta já está rodando: o que precisa terminar entra na lista que ele espera.
  let adiantou = false;
  const seguras: Promise<unknown>[] = [];
  const r = await comAckAdiantado((soltar) =>
    tratarEvento(ev, ambiente(() => { adiantou = true; soltar(); }, (tarefa) => { if (adiantou) seguras.push(tarefa); else after(() => tarefa); })),
  );
  if (r.adiantado) {
    after(() => terminarDepoisDoAck(r.tarefa, seguras));
    return Response.json({ status: "em andamento" });
  }
  const desfecho = r.resultado;
  if (desfecho.kind === "retry") {
    // Sem esta linha o 500 saía mudo e não dava pra separar corrida de erro passageiro da Zernio.
    console.warn("[ig/webhook] pediu reenvio:", desfecho.reason);
    return new Response("Tente de novo.", { status: 500 });
  }
  if (desfecho.kind === "handled") {
    const { tenantId } = desfecho;
    after(() => limpar(tenantId));
    return Response.json({ runId: desfecho.runId, status: desfecho.status });
  }
  return new Response(null, { status: 202 });
}
