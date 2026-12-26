import "server-only";
/**
 * Os avisos da rotina diária ao admin. O do prazo de cada loja encerrada: no sino, um por loja e por semana, e por e-mail quando
 * há aviso novo. E o do que ficou por terminar, só no sino. Só avisa.
 */
import { createHash } from "node:crypto";

import { listPlatformAdmins } from "@/lib/admin-guard";
import { tenantGrantsPlan } from "@/lib/billing/entitlements";
import { FROM_EMAIL, getResend } from "@/lib/email/client";
import { encerramentosEmail } from "@/lib/email/templates";
import { getAppUrl } from "@/lib/environment";
import {
  chaveLigada, contarAcessosVencidos, exclusoesParadas, gravarAvisosAoAdmin, lojasEncerradasAte, type AvisoAoAdmin, type LojaEncerrada,
} from "@/lib/stores/encerramentos";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { apagarAte, DIAS_DE_AVISO, DIAS_PARA_APAGAR, faseDaLoja, numeroDaSemana, semanaDaFase, somarDias } from "./prazo";

/** `comPlano`: encerradas com um plano valendo. Não entram nas outras duas contas. */
export type ResumoDosPrazos = { vencidas: number; aVencer: number; comPlano: number; avisosNovos: number; email: boolean };

/** Sem nome de loja: ele está na tela, e o e-mail sai da Girumo. O endereço é o do login: o de `platform_admins` é só rótulo. */
async function avisarPorEmail(vencidas: number, aVencer: number, semToque: boolean | null): Promise<void> {
  const admins = await listPlatformAdmins();
  const logins = await Promise.all(admins.map((a) => getSupabaseAdmin().auth.admin.getUserById(a.authUserId)));
  const para = logins.flatMap(({ data }) => data.user?.email ?? []);
  if (!para.length) throw new Error("nenhum administrador com e-mail");
  const { subject, html } = encerramentosEmail(vencidas, aVencer, semToque, getAppUrl());
  const { error } = await getResend().emails.send({ from: FROM_EMAIL, to: para, subject, html });
  if (error) throw new Error(error.message);
}

export const DEPS = {
  lojas: lojasEncerradasAte,
  temPlano: tenantGrantsPlan,
  // Só escolhe o texto do e-mail. Sem ler a chave, ele não diz se algo sai sozinho: a rotina lê de novo, e pode conseguir.
  chaveLigada: (): Promise<boolean | null> => chaveLigada().catch(() => null),
  gravar: gravarAvisosAoAdmin,
  email: avisarPorEmail,
};

/** O mesmo aviso tem sempre o mesmo código: rodar duas vezes no dia não repete. */
function codigo(...partes: (string | number)[]): string {
  const h = createHash("sha256").update(["encerramento", ...partes].join("|")).digest("hex");
  return [h.slice(0, 8), h.slice(8, 12), `8${h.slice(13, 16)}`, `8${h.slice(17, 20)}`, h.slice(20, 32)].join("-");
}

function avisoDaLoja(loja: LojaEncerrada, comPlano: boolean, agora: Date): AvisoAoAdmin {
  const venceu = faseDaLoja(loja.encerradaEm, agora) === "vencida";
  const fase = `${venceu ? "vencida" : "a_vencer"}${comPlano ? "_com_plano" : ""}`;
  // Reativada e encerrada de novo, a data muda, e o aviso é outro.
  const id = codigo(loja.id, loja.encerradaEm.toISOString(), fase, semanaDaFase(loja.encerradaEm, agora));
  const comum = { id, type: "info" as const, tenant_id: loja.id };
  const qual = `Loja ${loja.suspensa ? "suspensa" : "encerrada"}`;
  // Encerrada não perde o acesso: quem ainda tem login pode assinar de novo, e aí o que falta é reativar, não apagar.
  if (comPlano) {
    return {
      ...comum,
      severity: "warning",
      title: `${qual} está com um plano valendo`,
      message: "Se ela voltou, reative a loja. Se é para apagar os dados, revogue o plano na página dela, ou cancele a assinatura no Stripe.",
    };
  }
  const dia = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" }).format(apagarAte(loja.encerradaEm));
  return {
    ...comum,
    severity: venceu ? "critical" : "warning",
    title: `${qual}: ${venceu ? "passou do prazo de" : "está chegando a hora de"} apagar os dados`,
    message: `A política de privacidade promete apagar até ${dia}. Confira e apague em Encerramentos, no menu${loja.suspensa ? ", ou reative a loja" : ""}.`,
  };
}

/** `unico`: o que faz deste aviso sempre o mesmo. `loja`: enquanto ela existe, a página de alertas mostra o nome dela. */
export function avisoGeral(unico: (string | number)[], title: string, message: string, loja: string | null = null): AvisoAoAdmin {
  return { id: codigo(...unico), type: "info", severity: "warning", tenant_id: loja, title, message };
}

export async function avisarPrazos(agora: Date = new Date(), deps: typeof DEPS = DEPS): Promise<ResumoDosPrazos> {
  const lojas = await deps.lojas(somarDias(agora, DIAS_DE_AVISO - DIAS_PARA_APAGAR));
  const comPlano = await Promise.all(lojas.map((l) => deps.temPlano(l.id)));
  const paraApagar = lojas.filter((_, i) => !comPlano[i]);
  const vencidas = paraApagar.filter((l) => faseDaLoja(l.encerradaEm, agora) === "vencida").length;
  const aVencer = paraApagar.length - vencidas;
  const avisosNovos = await deps.gravar(lojas.map((l, i) => avisoDaLoja(l, comPlano[i], agora)));
  let email = false;
  if (avisosNovos > 0 && paraApagar.length > 0) {
    try {
      await deps.email(vencidas, aVencer, await deps.chaveLigada());
      email = true;
    } catch (e) {
      // O sino já tem o aviso; o e-mail é a mais.
      console.error(`[encerramentos] e-mail ao admin não saiu: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { vencidas, aVencer, comPlano: lojas.length - paraApagar.length, avisosNovos, email };
}

export const DAS_PENDENCIAS = { paradas: exclusoesParadas, acessosVencidos: contarAcessosVencidos, gravar: gravarAvisosAoAdmin };

/**
 * O que ainda espera alguém: um aviso por semana para cada exclusão por terminar, e um para os registros de acesso que a rotina
 * não conseguiu apagar. Vem depois dela e não pergunta se a chave está ligada: com ela, o que sobrou aqui é o que a rotina não
 * conseguiu, e ninguém estaria olhando.
 */
export async function avisarPendencias(agora: Date = new Date(), deps: typeof DAS_PENDENCIAS = DAS_PENDENCIAS): Promise<{ paradas: number; acessosVencidos: number }> {
  const semana = numeroDaSemana(agora);
  const paradas = await deps.paradas();
  const acessosVencidos = await deps.acessosVencidos(agora);
  const avisos = paradas.map((p) =>
    avisoGeral(["parada", p.id, semana], "Há exclusão de loja para terminar", `A exclusão da loja ${p.loja.slice(0, 8)} ainda não terminou. Termine em Encerramentos, no menu.`),
  );
  if (acessosVencidos) {
    const passaram = acessosVencidos === 1 ? "1 registro passou" : `${acessosVencidos} registros passaram`;
    avisos.push(avisoGeral(["acessos", semana], "Há registros de acesso com mais de 6 meses", `A política de privacidade promete guardar por 6 meses, e ${passaram} disso: a rotina da manhã não conseguiu apagar. Apague em Encerramentos, no menu.`));
  }
  await deps.gravar(avisos);
  return { paradas: paradas.length, acessosVencidos };
}
