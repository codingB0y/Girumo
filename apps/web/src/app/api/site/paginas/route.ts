// apps/web/src/app/api/site/paginas/route.ts
import { z } from "zod";

import { falhou, limiteDaLoja, resposta } from "@/lib/bio/painel-api";
import { textoAte } from "@/lib/chat/api-publica";
import { CAMINHO_DE_RASCUNHO } from "@/lib/modelos/blog/artigos";
import { lojaDoSite, recusa } from "@/lib/modelos/painel-api";
import { recusaDoModelo } from "@/lib/modelos/plano";
import { modeloPronto } from "@/lib/modelos/registro";
import { criarPagina, listarPaginas } from "@/lib/stores/site-paginas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CRIAR_POR_MINUTO = 20;
const MAX_PAGINAS = 500;
/** Caminhos tentados quando o banco diz que o escolhido já foi tomado (dois cliques ao mesmo tempo). */
const TENTATIVAS = 5;
const CORPO_MAX = 1024;
const corpoDoPost = z.strictObject({ modelo: z.string() });

function lerJson(bruto: string): unknown {
  try {
    return JSON.parse(bruto);
  } catch {
    return undefined;
  }
}

/** POST /api/site/paginas — rascunho novo com o exemplo do modelo, no primeiro caminho livre. */
export async function POST(req: Request): Promise<Response> {
  const loja = await lojaDoSite(req);
  if (loja instanceof Response) return loja;
  const { tenantId } = loja;
  const limitado = await limiteDaLoja("site-criar", tenantId, CRIAR_POR_MINUTO);
  if (limitado) return limitado;

  const bruto = await textoAte(req, CORPO_MAX);
  if (bruto === null) return recusa("Pedido grande demais.", 413);
  const lido = corpoDoPost.safeParse(lerJson(bruto));
  const pronto = lido.success ? modeloPronto(lido.data.modelo) : null;
  if (!pronto) return recusa("Modelo desconhecido.", 400, { campo: "modelo" });
  const { id, nome, versao, exemplo } = pronto.modelo;

  try {
    const fora = await recusaDoModelo(tenantId, id);
    if (fora) return fora;
    const paginas = await listarPaginas(tenantId);
    if (paginas.length >= MAX_PAGINAS) return recusa(`A loja já tem ${MAX_PAGINAS} páginas. Exclua um rascunho para criar outra.`, 409);
    const usados = new Set(paginas.map((p) => p.caminho));
    for (let n = 1, tentativas = 0; tentativas < TENTATIVAS; n++) {
      // Artigo nasce debaixo do blog; o endereço dele sai do título quando for publicado.
      const base = id === "artigo" ? CAMINHO_DE_RASCUNHO : `/${id}`;
      const caminho = n === 1 ? base : `${base}-${n}`;
      if (usados.has(caminho)) continue;
      tentativas++;
      const criada = await criarPagina(tenantId, {
        caminho,
        nome: n === 1 ? nome : `${nome} ${n}`,
        modelo: id,
        versaoDoModelo: versao,
        rascunho: exemplo,
      });
      if (criada.ok) return resposta({ id: criada.id }, 201);
      if (criada.motivo !== "caminho_em_uso") throw new Error(`caminho ${caminho}: ${criada.motivo}`);
    }
    throw new Error("nenhum caminho livre");
  } catch (e) {
    return falhou("api/site/paginas POST", tenantId, e, "Não deu pra criar a página.");
  }
}
