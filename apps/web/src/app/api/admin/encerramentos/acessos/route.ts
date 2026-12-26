import { getAdminContext } from "@/lib/admin-guard";
import { apagarAcessosVencidos } from "@/lib/stores/encerramentos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST — apaga os registros de acesso com mais de 6 meses, para quando a rotina diária não conseguiu. Os mais novos ficam. */
export async function POST(): Promise<Response> {
  if (!(await getAdminContext())) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const n = await apagarAcessosVencidos();
    return Response.json({ success: true, message: n === 1 ? "1 registro de acesso apagado." : `${n} registros de acesso apagados.` });
  } catch (e) {
    console.error(`[encerramentos] acessos: ${e instanceof Error ? e.message : String(e)}`);
    return Response.json({ error: "Não deu para apagar. Tente de novo." }, { status: 500 });
  }
}
