import "server-only";

import { createHash } from "node:crypto";

import { closeSetup, settleSetup } from "@/lib/billing/setup-order";
import { SETUP_WARN_DAYS, setupDeadline } from "@/lib/billing/setup-order-rule";
import { sendEmail } from "@/lib/email/send";
import { setupEndedEmail, setupEndingEmail } from "@/lib/email/templates";
import { getAppUrl } from "@/lib/environment";
import { gravarAvisosAoAdmin, type AvisoAoAdmin } from "@/lib/stores/encerramentos";
import { setupOrdersForCron, setupOrdersOfClosedStores, stampSetupOrder, type SetupOrder } from "@/lib/stores/setup-orders";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * A passada diária nas montagens do G: avisa 5 dias antes, encerra a que passou dos 30 dias sem ok e termina de desfazer a
 * que parou no meio. Cada loja é tentada sozinha; nada aqui fala em cobrar.
 */

const DIA_MS = 86_400_000;
/** Depois disto o e-mail do fim já não é notícia. */
const DIAS_DO_EMAIL_DO_FIM = 7;

export type ResumoDasMontagens = { avisadas: number; encerradas: number; erros: number };

async function emailDaDona(tenantId: string): Promise<{ email: string; nome: string } | null> {
  const db = getSupabaseAdmin();
  const { data, error } = await db.from("memberships").select("user_id").eq("tenant_id", tenantId).eq("role", "owner")
    .not("accepted_at", "is", null).order("created_at").limit(1).maybeSingle();
  if (error) throw new Error(`memberships: ${error.message}`);
  if (!data) return null;
  const { data: login, error: erroDoLogin } = await db.auth.admin.getUserById(data.user_id as string);
  if (erroDoLogin) throw new Error(`auth: ${erroDoLogin.message}`);
  const email = login.user?.email;
  return email ? { email, nome: String(login.user?.user_metadata?.name || "lojista") } : null;
}

/** Falso: não saiu, e amanhã tenta de novo. Loja sem dona com e-mail conta como feito: não há a quem mandar. */
async function mandarEmail(ordem: SetupOrder, qual: "aviso" | "fim"): Promise<boolean> {
  const dona = await emailDaDona(ordem.tenant_id);
  if (!dona) return true;
  const modelo = qual === "aviso" ? setupEndingEmail(dona.nome, getAppUrl(), setupDeadline(ordem.expires_at)) : setupEndedEmail(dona.nome, getAppUrl());
  return sendEmail({
    to: dona.email,
    ...modelo,
    tenantId: ordem.tenant_id,
    kind: qual === "aviso" ? "setup_ending" : "setup_ended",
    idempotencyKey: `montagem-${qual}/${ordem.id}`,
  });
}

export const DEPS = {
  ler: setupOrdersForCron,
  foraDoAr: setupOrdersOfClosedStores,
  encerrar: closeSetup,
  desfazer: settleSetup,
  carimbar: stampSetupOrder,
  avisarAdmin: gravarAvisosAoAdmin,
  email: mandarEmail,
};
export type DepsDosPrazos = typeof DEPS;

/** Sempre o mesmo código para o mesmo aviso: rodar de novo não repete. */
function avisoAoAdmin(ordem: SetupOrder, qual: "aviso" | "fim"): AvisoAoAdmin {
  const h = createHash("sha256").update(`montagem|${ordem.id}|${qual}`).digest("hex");
  const comum = { id: [h.slice(0, 8), h.slice(8, 12), `8${h.slice(13, 16)}`, `8${h.slice(17, 20)}`, h.slice(20, 32)].join("-"), type: "info" as const, severity: "warning" as const, tenant_id: ordem.tenant_id };
  return qual === "aviso"
    ? { ...comum, title: `Montagem do G vence em ${setupDeadline(ordem.expires_at)}`, message: "A dona ainda não deu o ok. Sem ok até lá, a montagem acaba e nada é cobrado." }
    : { ...comum, title: "Montagem do G acabou sem ok", message: "Passou do prazo, nada foi cobrado, e a loja voltou ao que era." };
}

export async function passarPelasMontagens(agora: Date = new Date(), deps: DepsDosPrazos = DEPS): Promise<ResumoDasMontagens> {
  const resumo: ResumoDasMontagens = { avisadas: 0, encerradas: 0, erros: 0 };
  const foraDoAr = await deps.foraDoAr();
  const { open, closed } = await deps.ler(new Date(agora.getTime() + SETUP_WARN_DAYS * DIA_MS), new Date(agora.getTime() - DIAS_DO_EMAIL_DO_FIM * DIA_MS));

  const cada = async (ordem: Pick<SetupOrder, "tenant_id">, passo: () => Promise<void>): Promise<void> => {
    try {
      await passo();
    } catch (e) {
      resumo.erros += 1;
      console.error(`[montagem] ${ordem.tenant_id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  const avisarDoFim = async (ordem: SetupOrder): Promise<void> => {
    await deps.avisarAdmin([avisoAoAdmin(ordem, "fim")]);
    if (!(await deps.email(ordem, "fim"))) throw new Error("o e-mail do fim não saiu");
    await deps.carimbar(ordem.tenant_id, ordem.id, "ended_notified_at", agora);
  };

  for (const ordem of foraDoAr) {
    await cada(ordem, async () => {
      if (await deps.encerrar(ordem.tenant_id, "cancelada", { now: agora })) resumo.encerradas += 1;
    });
  }
  for (const ordem of closed) {
    await cada(ordem, async () => {
      if (!ordem.settled_at) await deps.desfazer(ordem, null, agora);
      if (ordem.closed_reason === "sem_ok" && !ordem.ended_notified_at) await avisarDoFim(ordem);
    });
  }
  for (const ordem of open.filter((o) => !foraDoAr.some((f) => f.id === o.id))) {
    await cada(ordem, async () => {
      if (Date.parse(ordem.expires_at) < agora.getTime()) {
        const fechada = await deps.encerrar(ordem.tenant_id, "sem_ok", { onlyExpired: true, now: agora });
        // O ok chegou primeiro, ou outra passada fechou.
        if (!fechada || fechada.id !== ordem.id) return;
        resumo.encerradas += 1;
        await avisarDoFim(fechada);
      } else if (!ordem.warned_at) {
        await deps.avisarAdmin([avisoAoAdmin(ordem, "aviso")]);
        if (!(await deps.email(ordem, "aviso"))) throw new Error("o e-mail do aviso não saiu");
        await deps.carimbar(ordem.tenant_id, ordem.id, "warned_at", agora);
        resumo.avisadas += 1;
      }
    });
  }
  return resumo;
}
