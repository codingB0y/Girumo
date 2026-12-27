import { corpoDaPagina, ETIQUETA_LE_FORMULARIO, type PaginasAchadas } from "@/lib/jornada/ajustes";
import { erroDaJornada, lojaDaJornada, recusa, resposta } from "@/lib/jornada/painel-api";
import { hasPermission } from "@/lib/permissions";
import { getRouteTenantContext } from "@/lib/route-tenant-context";
import { listarPaginas, mudarPagina, servidosPelaGirumo } from "@/lib/stores/jornada-paginas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/jornada/paginas?q=&ignoradas=1&de= — as páginas achadas no site, 50 por vez. */
export async function GET(req: Request): Promise<Response> {
  const loja = await lojaDaJornada(req);
  if (loja instanceof Response) return loja;
  const busca = new URL(req.url).searchParams;
  const de = Number(busca.get("de") ?? "0");
  try {
    const { role } = await getRouteTenantContext(req, { allowEngine: false });
    const corpo: PaginasAchadas = {
      ...(await listarPaginas(loja.tenantId, {
        q: busca.get("q") ?? "",
        ignoradas: busca.get("ignoradas") === "1",
        de: Number.isInteger(de) && de > 0 && de <= 10_000 ? de : 0,
      })),
      podeMudar: !!role && hasPermission(role, "settings:connection"),
      leFormulario: ETIQUETA_LE_FORMULARIO,
    };
    return resposta(corpo, 200);
  } catch (e) {
    return erroDaJornada("paginas", loja.tenantId, e, "Não deu para ler as páginas.");
  }
}

/** PATCH /api/jornada/paginas { host, caminho, funil? | ignorada? | formulario? } — só corrige página que já existe. */
export async function PATCH(req: Request): Promise<Response> {
  const loja = await lojaDaJornada(req, "mudar");
  if (loja instanceof Response) return loja;
  const lido = corpoDaPagina.safeParse(await req.json().catch(() => null));
  if (!lido.success) return recusa("Pedido inválido.");
  if (lido.data.formulario === "ligado" && !ETIQUETA_LE_FORMULARIO) {
    return recusa("A leitura de formulário ainda não está disponível.");
  }
  try {
    if (lido.data.formulario === "ligado" && (await servidosPelaGirumo(loja.tenantId))(lido.data.host, lido.data.caminho)) {
      return recusa("Esta página é da Girumo e já grava o cadastro sozinha.");
    }
    if (!(await mudarPagina(loja.tenantId, lido.data))) return recusa("Página não encontrada.", 404);
    return resposta({ ok: true }, 200);
  } catch (e) {
    return erroDaJornada("paginas", loja.tenantId, e, "Não deu para salvar a página.");
  }
}
