import "server-only";
/**
 * O aviso diário do prazo de cada loja encerrada: no sino do admin, um por loja e por semana, e por e-mail quando há aviso
 * novo. Só avisa.
 */
import { createHash } from "node:crypto";

import { listPlatformAdmins } from "@/lib/admin-guard";
import { FROM_EMAIL, getResend } from "@/lib/email/client";
import { encerramentosEmail } from "@/lib/email/templates";
import { getAppUrl } from "@/lib/environment";
import { gravarAvisosAoAdmin, lojasEncerradasAte, type AvisoAoAdmin, type LojaEncerrada } from "@/lib/stores/encerramentos";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { apagarAte, DIAS_DE_AVISO, DIAS_PARA_APAGAR, faseDaLoja, semanaDaFase, somarDias } from "./prazo";

export type ResumoDosPrazos = { vencidas: number; aVencer: number; avisosNovos: number; email: boolean };

/** Sem nome de loja: ele está na tela, e o e-mail sai da Girumo. O endereço é o do login: o de `platform_admins` é só rótulo. */
async function avisarPorEmail(vencidas: number, aVencer: number): Promise<boolean> {
  const admins = await listPlatformAdmins();
  const logins = await Promise.all(admins.map((a) => getSupabaseAdmin().auth.admin.getUserById(a.authUserId)));
  const para = logins.flatMap(({ data }) => data.user?.email ?? []);
  if (!para.length) return false;
  const { subject, html } = encerramentosEmail(vencidas, aVencer, getAppUrl());
  const { error } = await getResend().emails.send({ from: FROM_EMAIL, to: para, subject, html });
  if (error) throw new Error(error.message);
  return true;
}

export const DEPS = { lojas: lojasEncerradasAte, gravar: gravarAvisosAoAdmin, email: avisarPorEmail };

/** O mesmo aviso tem sempre o mesmo código: rodar duas vezes no dia não repete. Reativada e encerrada de novo, a data muda. */
function codigoDoAviso(loja: LojaEncerrada, fase: string, semana: number): string {
  const h = createHash("sha256").update(["encerramento", loja.id, loja.encerradaEm.toISOString(), fase, semana].join("|")).digest("hex");
  return [h.slice(0, 8), h.slice(8, 12), `8${h.slice(13, 16)}`, `8${h.slice(17, 20)}`, h.slice(20, 32)].join("-");
}

function avisoDaLoja(loja: LojaEncerrada, agora: Date): AvisoAoAdmin {
  const venceu = faseDaLoja(loja.encerradaEm, agora) === "vencida";
  const dia = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" }).format(apagarAte(loja.encerradaEm));
  return {
    id: codigoDoAviso(loja, venceu ? "vencida" : "a_vencer", semanaDaFase(loja.encerradaEm, agora)),
    type: "info",
    severity: venceu ? "critical" : "warning",
    title: `Loja ${loja.suspensa ? "suspensa" : "encerrada"}: ${venceu ? "passou do prazo de" : "está chegando a hora de"} apagar os dados`,
    message: `A política de privacidade promete apagar até ${dia}. Confira e apague em Encerramentos, no menu${loja.suspensa ? ", ou reative a loja" : ""}.`,
    tenant_id: loja.id,
  };
}

export async function avisarPrazos(agora: Date = new Date(), deps: typeof DEPS = DEPS): Promise<ResumoDosPrazos> {
  const lojas = await deps.lojas(somarDias(agora, DIAS_DE_AVISO - DIAS_PARA_APAGAR));
  const vencidas = lojas.filter((l) => faseDaLoja(l.encerradaEm, agora) === "vencida").length;
  const aVencer = lojas.length - vencidas;
  const avisosNovos = await deps.gravar(lojas.map((l) => avisoDaLoja(l, agora)));
  let email = false;
  if (avisosNovos > 0) {
    try {
      email = await deps.email(vencidas, aVencer);
    } catch (e) {
      // O sino já tem o aviso; o e-mail é a mais.
      console.error(`[encerramentos] e-mail ao admin não saiu: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { vencidas, aVencer, avisosNovos, email };
}
