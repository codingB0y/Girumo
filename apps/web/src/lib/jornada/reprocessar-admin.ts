import type { LinhaDoReprocesso } from "@/lib/stores/jornada-reprocessar";

/** O que o cartão do admin diz dos 90 dias de antes. `null` = a loja ainda não tem a linha. */
export function situacaoDoReprocesso(l: LinhaDoReprocesso | null): string {
  if (l?.parou) return `Parou: ${l.erro ?? "sem motivo registrado"}`;
  // Caiu antes de andar: há erro e ainda não há etapa.
  if (!l?.etapa) return l?.erro ? "Tentando de novo" : "Começa em até 5 minutos";
  if (l.etapa !== "fim") return "Fazendo";
  if (!l.ultimoOk) return "Feito";
  return `Feito em ${new Date(l.ultimoOk).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" })}`;
}

/**
 * O botão "Refazer os 90 dias" do admin. A rota faz uma parte por vez (`terminou: false` = falta): chama até acabar,
 * com teto de voltas. Os números de cada resposta são só daquela chamada.
 */
export async function reprocessarTudo(
  tenantId: string,
  buscar: (url: string, init?: RequestInit) => Promise<Response> = fetch,
  voltas = 20,
): Promise<{ ok: boolean; texto: string }> {
  let visitas = 0;
  let vendas = 0;
  try {
    for (let i = 0; i < voltas; i++) {
      const r = await buscar(`/api/admin/tenants/${tenantId}/jornada/reprocessar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dias: 90 }),
      });
      const corpo = (await r.json().catch(() => null)) as
        | { error?: string; terminou?: boolean; visitas?: number; vendas?: number }
        | null;
      if (!r.ok || !corpo) return { ok: false, texto: corpo?.error ?? "Não deu para reprocessar. Tente de novo." };
      visitas += corpo.visitas ?? 0;
      vendas += corpo.vendas ?? 0;
      if (corpo.terminou) return { ok: true, texto: `Reprocessado: ${visitas} visitas e ${vendas} vendas.` };
    }
  } catch {
    return { ok: false, texto: "Sem conexão. Tente de novo." };
  }
  return { ok: false, texto: "Ainda falta uma parte. Clique de novo para continuar." };
}
