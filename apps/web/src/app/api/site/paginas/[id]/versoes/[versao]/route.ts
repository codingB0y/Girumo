// apps/web/src/app/api/site/paginas/[id]/versoes/[versao]/route.ts
import { z } from "zod";

import { falhou } from "@/lib/bio/painel-api";
import { escondidasDoModelo } from "@/lib/modelos/campos";
import { conflito, naoAchou, pedidoDeEscrita, semModelo, REV_MAX } from "@/lib/modelos/painel-api";
import { recusaDoModelo } from "@/lib/modelos/plano";
import { publicarAPagina } from "@/lib/modelos/publicacao";
import { conteudoNaVersao, modeloPronto } from "@/lib/modelos/registro";
import { paginaDaLoja, salvarPagina, versaoDaPagina } from "@/lib/stores/site-paginas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const corpoDoPost = z.strictObject({ rev: z.number().int().positive().max(REV_MAX) });
/** Cabe no integer do banco. */
const VERSAO_RE = /^[1-9]\d{0,8}$/;

/**
 * POST /api/site/paginas/[id]/versoes/[versao] — volta a uma versão: ela vira o rascunho e é publicada. Com
 * pendência (422), o rascunho já é o daquela versão e nada mudou no ar.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string; versao: string }> }): Promise<Response> {
  const { id, versao } = await params;
  const pedido = await pedidoDeEscrita(req, id, corpoDoPost, 1024);
  if (pedido instanceof Response) return pedido;
  const { tenantId, userId, corpo: { rev } } = pedido;
  if (!VERSAO_RE.test(versao)) return naoAchou();
  try {
    const pagina = await paginaDaLoja(tenantId, id);
    if (!pagina) return naoAchou();
    const foto = await versaoDaPagina(tenantId, id, Number(versao));
    if (!foto) return naoAchou();
    const pronto = modeloPronto(pagina.modelo);
    const conteudo = pronto && conteudoNaVersao(pronto, foto.conteudo, foto.versaoDoModelo);
    if (!pronto || !conteudo) return semModelo();
    // Antes de trocar o rascunho: recusada, a página fica como estava.
    const fora = await recusaDoModelo(tenantId, pagina.modelo);
    if (fora) return fora;
    const salvo = await salvarPagina(tenantId, id, rev, {
      rascunho: conteudo,
      escondidas: escondidasDoModelo(pronto.modelo, foto.escondidas),
      versaoDoModelo: pronto.modelo.versao,
    });
    if (!salvo.ok) return conflito();
    return await publicarAPagina({ tenantId, userId, id, rev: salvo.rev, confirmar: [] });
  } catch (e) {
    return falhou("api/site/paginas/[id]/versoes/[versao] POST", tenantId, e, "Não deu pra voltar a essa versão.");
  }
}
