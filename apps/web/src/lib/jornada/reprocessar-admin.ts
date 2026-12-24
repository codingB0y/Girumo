/**
 * O botão "Reprocessar 90 dias" do admin. A rota faz uma parte por vez (`terminou: false` = falta): chama até acabar,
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
