/**
 * Loop de ENVIO (F4). Espelha o event-loop: claim em lote → processa cada
 * comando → fecha. A diferença é que o anti-ban vive no claim: claim_send_commands
 * só devolve send_message de número pronto (não pausado, gap de espaçamento
 * passou, sob caps min/hora/dia + warmup), no máx. 1 por número por lote. Logo o
 * loop pode ser burro e stateless — daí ser seguro sob N réplicas.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import type { EvolutionSender } from "./evolution-sender.js";
import { log } from "./log.js";
import {
  CLOCK_SLACK_MS,
  MEDIA_TYPE,
  SEND_TYPES,
  sendFromCommand,
  type EngineCommandRow,
  type SendDeps,
} from "./send-command.js";
import { storageSignedUrls } from "./signed-url-cache.js";

/**
 * Quanto o post preso espera antes de conferir se chegou e sair de novo. O arquivo que ainda baixava ou subia sai
 * pela conexão nova, e o Node só desiste de um upload parado depois de 5 min por endereço: 10 min cobrem dois.
 */
export const STUCK_WAIT_MS = 10 * 60_000;

/** Depois que um post passa, quanto falta para o que esperava no mesmo caminho sair e ser registrado (sobra muito). */
const FLOW_SLACK_MS = 60_000;

/** Esperas entre as tentativas de gravar o desfecho. Pouco, para caber no que sobra do lease depois do envio. */
const COMPLETE_RETRY_MS = [1_000, 3_000];

/** Deps reais (Supabase + Evolution). Testes usam deps fake. */
export function makeSendDeps(supabase: SupabaseClient, sender: EvolutionSender): SendDeps {
  // provider_instance_id é estável por instância → cacheia os não-nulos por
  // processo. Não cacheia null: instância ainda não provisionada pode passar a ser.
  const nameCache = new Map<string, string>();
  const mediaUrls = storageSignedUrls(supabase, (error) => log.warn("falha ao assinar mídia", { error }));

  return {
    async instanceName(instanceId) {
      const cached = nameCache.get(instanceId);
      if (cached !== undefined) return cached;
      const { data, error } = await supabase
        .from("instances")
        .select("provider_instance_id")
        .eq("id", instanceId)
        .maybeSingle();
      if (error) throw new Error(`instanceName: ${error.message}`);
      const name = typeof data?.provider_instance_id === "string" ? data.provider_instance_id : null;
      if (name) nameCache.set(instanceId, name);
      return name;
    },

    async sendText(instanceName, number, text, opts) {
      await sender.sendText(instanceName, number, text, opts);
    },

    async sendMedia(instanceName, number, input) {
      await sender.sendMedia(instanceName, number, input);
    },

    async sendAudio(instanceName, number, input) {
      await sender.sendAudio(instanceName, number, input);
    },

    async sendPoll(instanceName, number, input) {
      await sender.sendPoll(instanceName, number, input);
    },

    // Assinada no envio, não no enfileiramento: a fila anti-ban pode ter segurado
    // este comando por horas. Entre os grupos, o link é reaproveitado
    // (signed-url-cache.ts). Mídia apagada → null → send-command fecha com erro claro.
    signedMediaUrl: mediaUrls,

    async recordSend(instanceId, tenantId) {
      const { error } = await supabase.rpc("record_send", {
        target_instance_id: instanceId,
        target_tenant_id: tenantId,
      });
      if (error) throw new Error(`record_send: ${error.message}`);
    },

    async recordSendFailure(instanceId, tenantId, rateLimited) {
      const { error } = await supabase.rpc("record_send_failure", {
        target_instance_id: instanceId,
        target_tenant_id: tenantId,
        rate_limited: rateLimited,
      });
      if (error) throw new Error(`record_send_failure: ${error.message}`);
    },

    // Sem desfecho gravado o post fecha como "sem confirmação", então vale insistir. Repetir é seguro:
    // o banco só aceita falha de comando que ainda está em `processing`.
    async completeCommand(commandId, success, errorMessage) {
      for (const waitMs of [...COMPLETE_RETRY_MS, null]) {
        const { error } = await supabase.rpc("complete_engine_command", {
          target_command_id: commandId,
          success,
          error_message: errorMessage ?? null,
        });
        if (!error) return;
        if (waitMs === null) throw new Error(`complete_engine_command: ${error.message}`);
        await new Promise((r) => setTimeout(r, waitMs));
      }
    },

    // Direto na tabela: a primeira espera de complete_engine_command é de 30 s. Se não gravar, o lease vence e
    // o post fecha como "sem confirmação".
    async requeueStuck(row, stuckAt) {
      const { error } = await supabase
        .from("engine_commands")
        .update({
          status: "queued",
          attempts: row.attempts + 1,
          available_at: new Date(Date.now() + STUCK_WAIT_MS).toISOString(),
          lease_expires_at: null,
          payload: { ...(row.payload as object), presoEm: stuckAt.toISOString() },
          error: "O número travou no meio do envio: confere se o post chegou antes de mandar de novo.",
        })
        .eq("tenant_id", row.tenant_id)
        .eq("command_id", row.command_id)
        .eq("status", "processing");
      if (error) throw new Error(`requeueStuck: ${error.message}`);
    },

    async postedSince(row, since) {
      const { data, error } = await supabase
        .from("engine_commands")
        .select("command_id")
        .eq("tenant_id", row.tenant_id)
        .eq("instance_id", row.instance_id)
        // Texto não baixa nem sobe arquivo: não diz nada sobre um post de mídia.
        .in("type", row.type === MEDIA_TYPE ? [MEDIA_TYPE] : [...SEND_TYPES])
        .eq("status", "done")
        .like("payload->>jid", "%@g.us")
        .gt("claimed_at", new Date(since.getTime() + CLOCK_SLACK_MS).toISOString())
        .lt("completed_at", new Date(Date.now() - FLOW_SLACK_MS).toISOString())
        .limit(1);
      if (error) throw new Error(`postedSince: ${error.message}`);
      return data.length > 0;
    },

    lastFromUs: (instanceName, groupJid) => sender.lastFromUs(instanceName, groupJid),
  };
}

export type SendTickSummary = {
  claimed: number;
  sent: number;
  failed: number;
};

/**
 * Um ciclo de envio. Lança só se o claim (nível banco) falhar — erro por comando
 * é isolado: falha de negócio fecha o comando; banco fora na hora de gravar o
 * desfecho deixa o lease expirar e requeue_expired_commands o fecha sem reenviar.
 */
export async function runSendTick(
  supabase: SupabaseClient,
  deps: SendDeps,
  batchSize: number,
): Promise<SendTickSummary> {
  const { data, error } = await supabase.rpc("claim_send_commands", { max_commands: batchSize });
  if (error) throw new Error(`claim_send_commands: ${error.message}`);

  const rows = (data ?? []) as EngineCommandRow[];
  let sent = 0;
  let failed = 0;

  // Paralelo entre linhas: o claim já garante no máx. 1 comando por instância
  // por lote, então cada row é de um número distinto — não há corrida no
  // breaker/gate por número.
  const outcomes = await Promise.allSettled(rows.map((row) => sendFromCommand(row, deps)));
  const results = rows.map((row, i) => ({ row, outcome: outcomes[i]! }));
  results.forEach(({ row, outcome: r }) => {
    if (r.status === "fulfilled" && r.value.status === "sent") {
      sent += 1;
    } else {
      failed += 1;
      if (r.status === "fulfilled") {
        log.warn("comando de envio falhou", { command_id: row.command_id, reason: r.value.reason });
      } else {
        // Banco fora: na contagem, o desfecho já ficou gravado; no desfecho, o lease expira e o
        // comando fecha como "sem confirmação" (a mensagem pode ter saído).
        log.error("envio falhou (infra)", {
          command_id: row.command_id,
          error: r.reason instanceof Error ? r.reason.message : "erro desconhecido",
        });
      }
    }
  });

  return { claimed: rows.length, sent, failed };
}
