import { getAdminContext } from "@/lib/admin-guard";
import { gravarChave } from "@/lib/stores/encerramentos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST { ligada } — a chave "apagar sem o toque". Fica gravado quem mudou e quando. */
export async function POST(req: Request): Promise<Response> {
  const admin = await getAdminContext();
  if (!admin) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const corpo = (await req.json().catch(() => null)) as { ligada?: unknown } | null;
  if (typeof corpo?.ligada !== "boolean") return Response.json({ error: "Corpo inválido." }, { status: 400 });
  try {
    await gravarChave(corpo.ligada, admin.authUserId);
    return Response.json({ success: true, message: corpo.ligada ? "Chave ligada." : "Chave desligada. Se uma loja já estava saindo, ela ainda pode terminar; depois dela, nenhuma sai sozinha." });
  } catch (e) {
    console.error(`[encerramentos] chave: ${e instanceof Error ? e.message : String(e)}`);
    return Response.json({ error: "Não deu para salvar. Tente de novo." }, { status: 500 });
  }
}
