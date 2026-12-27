// apps/web/src/app/api/site/paginas/[id]/busca/route.ts
import { z } from "zod";

import { falhou, resposta } from "@/lib/bio/painel-api";
import { midiasPublicasDaLoja } from "@/lib/media-store";
import { conflito, naoAchou, pedidoDeEscrita, recusa, REV_MAX, type RespostaDaBusca } from "@/lib/modelos/painel-api";
import { avisarDaMudanca, invalidar } from "@/lib/modelos/publicacao";
import { paginaDaLoja, salvarPagina } from "@/lib/stores/site-paginas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const corpoDoPut = z.strictObject({
  rev: z.number().int().positive().max(REV_MAX),
  titulo: z.string().max(120),
  descricao: z.string().max(300),
  imagem: z.string().max(200).nullable(),
  /** "Aparecer no Google". Sem a chave nada muda: uma aba aberta antes do deploy não a manda. */
  aparecer: z.boolean().optional(),
});

/** PUT /api/site/paginas/[id]/busca — título, descrição e imagem da busca e do link, e se a página
 * aparece na busca (`seo.indexar`: só o `false` é escrito). Vale na hora. */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  const pedido = await pedidoDeEscrita(req, id, corpoDoPut, 4 * 1024);
  if (pedido instanceof Response) return pedido;
  const { tenantId, corpo: { rev, titulo, descricao, imagem, aparecer } } = pedido;
  try {
    const pagina = await paginaDaLoja(tenantId, id);
    if (!pagina) return naoAchou();
    if (imagem && !(await midiasPublicasDaLoja(tenantId, [imagem])).has(imagem)) {
      return recusa("Essa imagem não está na sua loja. Envie de novo.", 400, { campo: "imagem" });
    }
    // O que o pedido não traz é preservado: `indexar`, o dia em que o artigo foi ao ar e os minutos de leitura.
    const { publicado_em, minutos } = pagina.busca;
    const indexar = aparecer === undefined ? pagina.busca.indexar : aparecer ? undefined : false;
    let salvo;
    try {
      salvo = await salvarPagina(tenantId, id, rev, {
        busca: {
          titulo, descricao, imagem,
          ...(indexar === undefined ? {} : { indexar }),
          ...(publicado_em === undefined ? {} : { publicado_em }),
          ...(minutos === undefined ? {} : { minutos }),
        },
      });
    } finally {
      if (pagina.versao !== null) invalidar(tenantId, [pagina.caminho]);
    }
    if (!salvo.ok) return conflito();
    if (pagina.situacao === "no_ar") avisarDaMudanca(tenantId, pagina);
    return resposta({ rev: salvo.rev } satisfies RespostaDaBusca, 200);
  } catch (e) {
    return falhou("api/site/paginas/[id]/busca PUT", tenantId, e, "Não deu pra salvar a busca.");
  }
}
