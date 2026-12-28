import {
  connectInstance,
  connectionState,
  logoutInstance,
  providerInstanceId,
} from "@/lib/evolution/client";
import { normalizarTelefonePareamento } from "@/lib/instances/pairing-phone";
import { PRIVADO_SEM_ADDON, privadoLiberado } from "@/lib/privado/numero";
import { getInstance, updateInstanceStatus } from "@/lib/stores/instances";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { getTenantContext } from "@/lib/supabase/tenant-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const ACTIONS = ["connect", "disconnect", "refresh_qr", "pairing_code"] as const;
type Action = (typeof ACTIONS)[number];

function isAction(value: unknown): value is Action {
  return typeof value === "string" && (ACTIONS as readonly string[]).includes(value);
}

function canManageInstances(role: string) {
  return role === "owner" || role === "admin";
}

const ESPERA_FECHAR_TENTATIVAS = 6;
const ESPERA_FECHAR_MS = 500;

/**
 * Espera a Evolution assentar em `close` depois do logout prévio.
 *
 * Na v2.3.7, `connect` em `connecting` devolve o QR do ciclo atual e IGNORA o
 * `number` — só em `close` ele reabre a sessão em modo código. O logout fecha a
 * sessão por evento, não na resposta, então chamar `connect` logo em seguida
 * pode pegar o estado antigo e voltar sem código.
 */
async function aguardarSessaoFechada(remoteName: string): Promise<void> {
  for (let i = 0; i < ESPERA_FECHAR_TENTATIVAS; i++) {
    const { state } = await connectionState(remoteName).catch(() => ({ state: null }));
    if (state === "close") return;
    await new Promise((resolve) => setTimeout(resolve, ESPERA_FECHAR_MS));
  }
}

/**
 * Ações síncronas de ciclo de vida da instância.
 *
 * São leves e imediatas, por isso falam direto com a Evolution. Envio de
 * mensagem nunca entra aqui — vai para `engine_commands`, onde o worker aplica
 * pacing e caps anti-ban.
 */
export async function POST(req: Request, { params }: Params) {
  try {
    const ctx = await getTenantContext(req);
    if (!canManageInstances(ctx.role)) {
      return Response.json({ error: "Sem permissao para gerenciar instancia." }, { status: 403 });
    }

    const { id } = await params;
    const body = (await req.json().catch(() => ({}))) as { action?: unknown; phone?: unknown };
    if (!isAction(body.action)) {
      return Response.json({ error: "Acao invalida." }, { status: 400 });
    }
    const action = body.action;

    // Validado antes de tocar na Evolution: o logout prévio abaixo derruba a
    // tentativa em andamento, e número inválido não pode custar isso.
    const numero = action === "pairing_code" ? normalizarTelefonePareamento(body.phone) : null;
    if (action === "pairing_code" && !numero) {
      return Response.json(
        { error: "Informe o numero do WhatsApp com DDD. Ex.: (11) 99999-8888." },
        { status: 400 },
      );
    }

    // Escopado por tenant: um id de outro tenant é 404, não 403 — não confirma
    // que a instância existe.
    const instance = await getInstance(ctx.tenantId, id);
    if (!instance) return Response.json({ error: "Instancia nao encontrada." }, { status: 404 });

    // O número do atendimento vem com o add-on: sem ele não pareia (antes de qualquer chamada à
    // Evolution). Desconectar sempre vale, e o número dos grupos nem consulta o add-on. Erro de leitura
    // sobe para o catch: na dúvida, o pareamento não acontece.
    if (instance.purpose === "privado" && action !== "disconnect" && !(await privadoLiberado(ctx.tenantId))) {
      return Response.json({ error: PRIVADO_SEM_ADDON, code: "privado_sem_addon" }, { status: 403 });
    }

    if (!instance.provider_instance_id) {
      return Response.json(
        { error: "Instancia ainda nao provisionada no provedor." },
        { status: 409 },
      );
    }

    const remoteName = instance.provider_instance_id || providerInstanceId(instance.id);

    // Pedir QR com a sessao viva nao e "atualizar o codigo": e parear por cima,
    // que faz o WhatsApp SUBSTITUIR a conexao atual (`440 connectionReplaced`)
    // e derrubar um numero que estava funcionando. Quem quer reparear passa
    // por `disconnect` primeiro, deliberadamente.
    if (action !== "disconnect" && instance.status === "connected") {
      return Response.json(
        { error: "Este numero ja esta conectado. Desconecte antes de gerar um novo codigo." },
        { status: 409 },
      );
    }

    if (action === "disconnect") {
      await logoutInstance(remoteName);
      await updateInstanceStatus({
        tenantId: ctx.tenantId,
        instanceId: instance.id,
        status: "disconnected",
      });
    } else {
      // Parear por cima de uma sessão que ainda existe faz o WhatsApp
      // SUBSTITUIR a conexão anterior (`440 connectionReplaced`): a nova entra,
      // a antiga cai, a Evolution reconecta, e o ciclo não fecha sozinho. Em
      // 31/08/2026 isso rendeu ~250 eventos a cada 2 minutos num número real,
      // com o painel presa em "desconectado" enquanto a sessão abria e caía.
      // Zerar antes custa uma chamada e faz todo pareamento começar limpo.
      if (instance.status !== "connected") {
        try {
          await logoutInstance(remoteName);
        } catch (e) {
          // Instância sem sessão recusa o logout, e esse é o caso NORMAL (todo
          // primeiro pareamento). Abortar aqui impediria conectar; o erro fica
          // registrado para quando a causa for outra.
          console.warn(`[instances/actions] logout previo falhou em ${instance.id}:`, e);
        }
      }

      // connect e refresh_qr são a mesma chamada: a Evolution reemite o QR.
      // O código também chega por webhook; devolvê-lo aqui evita esperar o
      // próximo ciclo de emissão na primeira renderização.
      // pairing_code é a mesma chamada com o número: a Evolution devolve,
      // além do QR, o código de 8 caracteres que o lojista digita no celular.
      if (numero) await aguardarSessaoFechada(remoteName);
      const { code, pairingCode } = await connectInstance(remoteName, numero ?? undefined);
      if (code || pairingCode) {
        await updateInstanceStatus({
          tenantId: ctx.tenantId,
          instanceId: instance.id,
          status: "qr",
          qrCode: code ?? null,
          // Null no fluxo só de QR apaga o código de uma tentativa anterior.
          metadata: { pairing_code: pairingCode ?? null },
        });
      }
      // Depois de gravar: o QR que veio junto continua valendo como saída.
      if (action === "pairing_code" && !pairingCode) {
        return Response.json(
          { error: "Nao foi possivel gerar o codigo agora. Tente de novo ou use o QR Code." },
          { status: 502 },
        );
      }
    }

    await getSupabaseAdmin().from("logs").insert({
      tenant_id: ctx.tenantId,
      actor_user_id: ctx.actorUserId,
      level: "info",
      event: `instance.${action}`,
      message: `Acao ${action} na instancia ${instance.name}.`,
      metadata: { instance_id: instance.id },
    });

    // Devolve o estado fresco para o painel não precisar de um GET extra.
    return Response.json(await getInstance(ctx.tenantId, id));
  } catch (error) {
    if (error instanceof Response) return error;
    return Response.json({ error: "Erro ao executar acao na instancia." }, { status: 502 });
  }
}
