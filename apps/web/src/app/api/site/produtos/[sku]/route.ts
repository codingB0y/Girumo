import { midiasPublicasDaLoja } from "@/lib/media-store";
import type { Vitrine } from "@/lib/modelos/tipos";
import { esquemaDaVitrine, lerVitrineDoSku, salvarVitrine, salvarVitrineSemOrdem } from "@/lib/stores/store-products";
import { lojaDosProdutos } from "@/lib/yampi/produtos-rota";
import { respostaYampi } from "@/lib/yampi/rota";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * PATCH /api/site/produtos/<sku> — grava a vitrine do SKU. O corpo é estrito: preço, estoque ou qualquer campo que não
 * é da vitrine recusa o pedido todo. Sem a chave `ordem`, a do banco fica (a tela grava a ordem em `../ordem`); com
 * ela (aba aberta antes da troca de versão), grava a vitrine inteira. `nome`, `fotos`, `descricaoDasFotos` e `tituloNaBusca`
 * ausentes também ficam.
 */
export async function PATCH(req: Request, { params }: { params: Promise<{ sku: string }> }): Promise<Response> {
  const loja = await lojaDosProdutos(req, "campaign:edit");
  if (loja instanceof Response) return loja;
  const corpo: unknown = await req.json().catch(() => null);
  const lida = esquemaDaVitrine.safeParse(corpo);
  if (!lida.success) return respostaYampi({ error: "Dados inválidos. Aqui só se edita o que é da vitrine." }, 400);
  const veio = (chave: keyof Vitrine) => Object.hasOwn(corpo as object, chave);
  try {
    const { sku } = await params;
    const vitrine = lida.data;
    // Aba aberta antes do deploy não manda o campo novo: o que está salvo fica, como já é com `ordem`.
    if (!veio("nome") || !veio("fotos") || !veio("descricaoDasFotos") || !veio("tituloNaBusca") || vitrine.fotos.length) {
      const salva = await lerVitrineDoSku(loja.tenantId, sku);
      if (!salva) return respostaYampi({ error: "Produto não encontrado." }, 404);
      if (!veio("nome")) vitrine.nome = salva.nome;
      if (!veio("fotos")) vitrine.fotos = salva.fotos;
      if (!veio("descricaoDasFotos")) vitrine.descricaoDasFotos = { ...salva.descricaoDasFotos };
      if (!veio("tituloNaBusca")) vitrine.tituloNaBusca = salva.tituloNaBusca ?? null;
      // Só a foto que ainda não estava no produto é conferida: a apagada da biblioteca não trava os outros textos.
      const novas = vitrine.fotos.filter((id) => !salva.fotos.includes(id));
      if (novas.length && (await midiasPublicasDaLoja(loja.tenantId, novas)).size !== novas.length) {
        return respostaYampi({ error: "Essa foto não está na biblioteca da sua loja. Envie de novo." }, 400);
      }
    }
    // A descrição da foto que saiu sai junto.
    vitrine.descricaoDasFotos = Object.fromEntries(Object.entries(vitrine.descricaoDasFotos).filter(([id]) => vitrine.fotos.includes(id)));
    let gravada: Vitrine | null;
    if (veio("ordem")) {
      gravada = (await salvarVitrine(loja.tenantId, sku, vitrine)) ? vitrine : null;
    } else {
      // A `ordem: null` que o esquema preencheu não vale: a função do banco põe a dele por cima.
      gravada = await salvarVitrineSemOrdem(loja.tenantId, sku, vitrine);
    }
    return gravada ? respostaYampi({ vitrine: gravada }, 200) : respostaYampi({ error: "Produto não encontrado." }, 404);
  } catch (e) {
    console.error(`[site/produtos] vitrine, loja ${loja.tenantId}: ${e instanceof Error ? e.name : "erro"}`);
    return respostaYampi({ error: "Não foi possível salvar." }, 500);
  }
}
