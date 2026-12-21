import { isCronAuthorized } from "@/lib/cron-auth";
import { mensagensDaConversa } from "@/lib/ig/conversas/mensagens-da-conversa";
import { horaDeLembrar, lembrarVencidos, type AmbienteDoLembrete } from "@/lib/ig/engine/lembrete";
import { linkDoConvite } from "@/lib/ig/engine/link";
import { zernioApiKey } from "@/lib/ig/segredos";
import { createZernioTransport } from "@/lib/ig/transport/zernio";
import { createZernioInbox } from "@/lib/ig/zernio-inbox";
import { getAccount } from "@/lib/stores/ig-accounts";
import { getConversationByIgUserId, listConversationEvents, recordConversationEvent, touchConversation } from "@/lib/stores/ig-conversations";
import { listLiveFlows } from "@/lib/stores/ig-flows";
import { claimReminder, hasClicked, listDueReminders } from "@/lib/stores/ig-runs";
import { getTenantSettings } from "@/lib/stores/tenant-settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const LOTE = 60;
/** Para de começar lote novo aos 200 s: o último ainda cabe (25 s de leitura e 4 s de envio). */
const LIMITE_MS = 200_000;

function ambiente(): AmbienteDoLembrete {
  const inbox = createZernioInbox({ apiKey: zernioApiKey() });
  return {
    transport: createZernioTransport({ apiKey: zernioApiKey() }),
    now: () => new Date(),
    lojaLiberada: async (tenantId) => (await getTenantSettings(tenantId)).instagramEnabled,
    fluxosNoAr: listLiveFlows,
    link: linkDoConvite,
    conversas: { ler: getConversationByIgUserId, tocar: touchConversation, evento: recordConversationEvent },
    conta: getAccount,
    mensagens: (accountId, conversationId) => mensagensDaConversa(inbox, accountId, conversationId),
    mensagensDoRobo: async (tenantId, conversationId) => new Set((await listConversationEvents(tenantId, conversationId)).flatMap((e) => (e.kind === "bot_message" && e.zernio_message_id ? [e.zernio_message_id] : []))),
    jaClicou: hasClicked,
    reivindicar: claimReminder,
  };
}

/**
 * GET /api/cron/ig-lembretes — a cada 5 min pelo Vercel Cron (vercel.json), com `Authorization: Bearer <CRON_SECRET>`.
 * Manda o lembrete de quem não respondeu à pergunta do fluxo e de quem não clicou no link do grupo. Das 21h às 8h não faz nada: os vencidos esperam a manhã.
 */
export async function GET(req: Request): Promise<Response> {
  if (!isCronAuthorized(req.headers.get("authorization"), process.env.CRON_SECRET ?? "")) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const agora = new Date();
  if (!horaDeLembrar(agora)) return Response.json({ ok: true, foraDoHorario: true });
  try {
    const vencidos = await listDueReminders(agora.toISOString(), LOTE);
    return Response.json({ ok: true, vencidos: vencidos.length, ...(await lembrarVencidos(vencidos, ambiente(), LIMITE_MS)) });
  } catch (e) {
    // Banco fora: daqui a 5 min tenta de novo. A mensagem fica no log, não na resposta.
    console.error(`[ig-lembretes] ${e instanceof Error ? e.message : String(e)}`);
    return Response.json({ error: "falhou" }, { status: 500 });
  }
}
