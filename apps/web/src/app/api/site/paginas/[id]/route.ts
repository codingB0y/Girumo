// apps/web/src/app/api/site/paginas/[id]/route.ts
import { z } from "zod";

import { campanhasDaLoja, falhou, limiteDaLoja, resposta } from "@/lib/bio/painel-api";
import { textoAte } from "@/lib/chat/api-publica";
import { naFrente } from "@/lib/custom-domains/frente";
import { midiasPublicasDaLoja } from "@/lib/media-store";
import {
  camposDoModelo, escondidasDoModelo, esquemaDoModelo, fotosDoConteudo, midiasGravadas, UUID_RE,
} from "@/lib/modelos/campos";
import { blogDaLoja, lojaPublicada } from "@/lib/modelos/cache";
import { lerMarca } from "@/lib/modelos/marca";
import { lojaDoSite, naoAchou, recusa, type RespostaDoEditor } from "@/lib/modelos/painel-api";
import { faltaParaOModelo } from "@/lib/modelos/plano";
import { dominiosAtivos } from "@/lib/modelos/publicacao";
import { frasesDaPromessa } from "@/lib/modelos/publicar";
import { modeloPronto } from "@/lib/modelos/registro";
import type { Conteudo } from "@/lib/modelos/tipos";
import { listarChats } from "@/lib/stores/chat-flows";
import { ajustesDoSite } from "@/lib/stores/site-ajustes";
import {
  excluirPagina, listarPaginas, listarRedirecionamentos, paginaDaLoja, publicadaDaPagina, salvarPagina,
} from "@/lib/stores/site-paginas";
import { lerBrindeDaLoja, lerMotivoSemBrinde } from "@/lib/stores/store-product-sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Contexto = { params: Promise<{ id: string }> };

/** Salvamentos por minuto por loja: o editor salva sozinho, 800 ms depois da última mudança. */
const SALVAR_POR_MINUTO = 120;
const CORPO_MAX = 200 * 1024;
/** Modelo com texto em blocos: 300 blocos colados passam de 200 KB, e o rascunho ficaria sem salvar. */
const CORPO_MAX_DO_TEXTO = 1024 * 1024;

const corpoDoPatch = z.strictObject({
  // `site_pages.rev` é integer e a store grava `rev + 1`: acima disso o Postgres daria 22003 (500).
  rev: z.number().int().positive().max(2147483646),
  rascunho: z.unknown(),
  escondidas: z.array(z.string()).max(40),
});

function lerJson(bruto: string): unknown {
  try {
    return JSON.parse(bruto);
  } catch {
    return undefined;
  }
}

/** GET /api/site/paginas/[id] — a página (rascunho cru) e as listas que o formulário usa. */
export async function GET(req: Request, { params }: Contexto): Promise<Response> {
  const loja = await lojaDoSite(req);
  if (loja instanceof Response) return loja;
  const { tenantId } = loja;
  const { id } = await params;
  if (!UUID_RE.test(id)) return naoAchou();
  try {
    const pagina = await paginaDaLoja(tenantId, id);
    if (!pagina) return naoAchou();
    const modelo = modeloPronto(pagina.modelo)?.modelo;
    const doBlog = modelo?.blog;
    const [ajustes, campanhas, chats, paginas, redirecionamentos, publicada, dominios, blog, lojaNoAr, brinde, brindeRecusado, foraDoPlano] = await Promise.all([
      ajustesDoSite(tenantId),
      campanhasDaLoja(tenantId),
      listarChats(tenantId),
      listarPaginas(tenantId),
      listarRedirecionamentos(tenantId),
      publicadaDaPagina(tenantId, id),
      dominiosAtivos(tenantId),
      // Do cache das páginas públicas: a lista de artigos não é relida a cada abertura do editor.
      doBlog ? blogDaLoja(tenantId).then(({ artigos, moldura }) => ({ artigos, moldura })) : undefined,
      // Como na página pública: sem a Loja, o editor abre e a prévia mostra o que mostrava antes dela.
      modelo?.prateleirasDaLoja
        ? lojaPublicada(tenantId).catch(() => {
            console.error("[site] prateleiras da Loja não lidas no editor");
            return null;
          })
        : null,
      // Brinde fora não impede de editar: a prévia só fica sem ele.
      modelo?.mostraBrinde ? lerBrindeDaLoja(tenantId).catch(() => null) : null,
      modelo?.mostraBrinde ? lerMotivoSemBrinde(tenantId).catch(() => null) : null,
      faltaParaOModelo(tenantId, pagina.modelo),
    ]);
    const corpo: RespostaDoEditor = {
      pagina,
      marca: lerMarca(ajustes?.marca),
      endereco: ajustes?.endereco ?? null,
      campanhas,
      chats: chats.map((c) => ({ id: c.publicId, nome: c.nome })),
      paginas: paginas.map(({ caminho, nome, modelo, situacao }) => ({ caminho, nome, modelo, situacao })),
      redirecionamentos,
      publicada,
      dominio: dominios.links,
      // Com o site da loja na frente, o endereço dela só é o desta página se o site a busca.
      dominioDoSite: dominios.frente && !naFrente(dominios.frente, pagina.caminho) ? null : dominios.site,
      ...(blog ? { blog } : {}),
      ...(lojaNoAr ? { loja: lojaNoAr } : {}),
      ...(foraDoPlano ? { foraDoPlano } : {}),
      ...(brinde ? { brinde } : brindeRecusado ? { brindeRecusado } : {}),
    };
    return resposta(corpo, 200);
  } catch (e) {
    return falhou("api/site/paginas/[id] GET", tenantId, e, "Não deu pra abrir a página.");
  }
}

/** PATCH /api/site/paginas/[id] — salva o rascunho, com trava por `rev`. Nada muda no ar. */
export async function PATCH(req: Request, { params }: Contexto): Promise<Response> {
  const loja = await lojaDoSite(req);
  if (loja instanceof Response) return loja;
  const { tenantId } = loja;
  const { id } = await params;
  if (!UUID_RE.test(id)) return naoAchou();
  const limitado = await limiteDaLoja("site-salvar", tenantId, SALVAR_POR_MINUTO);
  if (limitado) return limitado;

  const bruto = await textoAte(req, CORPO_MAX_DO_TEXTO);
  if (bruto === null) return recusa("Pedido grande demais.", 413);
  const envelope = corpoDoPatch.safeParse(lerJson(bruto));
  if (!envelope.success) return recusa("Pedido inválido.", 400, { campo: envelope.error.issues[0]?.path.join(".") || undefined });
  const { rev, rascunho, escondidas } = envelope.data;

  try {
    const pagina = await paginaDaLoja(tenantId, id);
    if (!pagina) return naoAchou();
    const modelo = modeloPronto(pagina.modelo)?.modelo;
    if (!modelo) return recusa("O modelo desta página não está mais disponível.", 409);
    const temTexto = camposDoModelo(modelo).some((c) => c.tipo === "rico");
    if (!temTexto && Buffer.byteLength(bruto) > CORPO_MAX) return recusa("Pedido grande demais.", 413);
    const lido = esquemaDoModelo(modelo).safeParse(rascunho);
    if (!lido.success) {
      const problema = lido.error.issues[0];
      return recusa(problema?.message ?? "Conteúdo inválido.", 400, { campo: problema?.path.join(".") || "rascunho" });
    }
    // A confirmação é por chave: frase que não estava no rascunho anterior pede confirmação de novo.
    const confirmadas = pagina.confirmadas.filter((chave) => {
      const antes = new Set(frasesDaPromessa(pagina.rascunho as Conteudo, chave));
      return frasesDaPromessa(lido.data, chave).every((frase) => antes.has(frase));
    });
    // Só a foto que entrou agora é conferida: uma já gravada e depois apagada não trava o resto.
    const gravadas = midiasGravadas(pagina.rascunho);
    const novas = fotosDoConteudo(camposDoModelo(modelo), lido.data).filter((f) => !gravadas.has(f.midia));
    if (novas.length) {
      const daLoja = await midiasPublicasDaLoja(tenantId, novas.map((f) => f.midia));
      const alheia = novas.find((f) => !daLoja.has(f.midia));
      if (alheia) return recusa("Essa foto não é desta loja. Envie de novo.", 400, { campo: alheia.campo });
    }
    const salvo = await salvarPagina(tenantId, id, rev, {
      ...(confirmadas.length < pagina.confirmadas.length ? { confirmadas } : {}),
      rascunho: lido.data,
      escondidas: escondidasDoModelo(modelo, escondidas),
      versaoDoModelo: modelo.versao,
    });
    if (!salvo.ok) return recusa("Outra pessoa salvou antes.", 409, { motivo: "rev" });
    return resposta({ rev: salvo.rev }, 200);
  } catch (e) {
    return falhou("api/site/paginas/[id] PATCH", tenantId, e, "Não deu pra salvar a página.");
  }
}

/** DELETE /api/site/paginas/[id] — só o rascunho que nunca foi publicado. */
export async function DELETE(req: Request, { params }: Contexto): Promise<Response> {
  const loja = await lojaDoSite(req);
  if (loja instanceof Response) return loja;
  const { tenantId } = loja;
  const { id } = await params;
  if (!UUID_RE.test(id)) return naoAchou();
  try {
    if (await excluirPagina(tenantId, id)) return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
    if (!(await paginaDaLoja(tenantId, id))) return naoAchou();
    return recusa("Só dá para excluir página que nunca foi publicada.", 409);
  } catch (e) {
    return falhou("api/site/paginas/[id] DELETE", tenantId, e, "Não deu pra excluir a página.");
  }
}
