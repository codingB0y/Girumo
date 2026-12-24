/** Onde cada produto aparece: as páginas prontas da loja que o usam (M8). Puro; o servidor é quem chama. */

import { conteudoSeguro, skusDoModelo, camposDoModelo } from "@/lib/modelos/campos";
import type { Campo, Conteudo, ItemDeLista, Modelo } from "@/lib/modelos/tipos";

export type PaginaQueUsa = { id: string; nome: string; caminho: string; noAr: boolean; skus: string[]; todos: boolean };

export type PaginaComConteudo = {
  id: string;
  nome: string;
  caminho: string;
  modelo: string;
  situacao: string;
  rascunho: unknown;
  publicada: { conteudo: unknown; escondidas: string[] } | null;
  /** As partes escondidas no rascunho. */
  escondidas: string[];
};

/** Os slugs dos links que apontam para um produto, também os de dentro de lista. */
function slugsDosLinks(campos: readonly Campo[], dono: Conteudo | ItemDeLista, achados: Set<string>): void {
  for (const campo of campos) {
    const v = dono[campo.id] as unknown;
    if (campo.tipo === "link") {
      const link = v as { tipo?: string; slug?: string } | null | undefined;
      if (link?.tipo === "produto" && link.slug) achados.add(link.slug);
    }
    if (campo.tipo === "lista" && Array.isArray(v)) (v as ItemDeLista[]).forEach((item) => slugsDosLinks(campo.item, item, achados));
  }
}

/** O que está no ar, se há; senão o rascunho. Parte escondida não conta. */
export function paginasQueUsam(
  paginas: readonly PaginaComConteudo[],
  produtos: readonly { sku: string; slug: string }[],
  modelo: (id: string) => Modelo | null,
): PaginaQueUsa[] {
  return paginas.flatMap((p) => {
    const m = modelo(p.modelo);
    if (!m) return [];
    const escondidas = p.publicada ? p.publicada.escondidas : p.escondidas;
    const visivel = { ...m, partes: m.partes.filter((parte) => !(parte.podeEsconder && escondidas.includes(parte.id))) };
    const conteudo = conteudoSeguro(m, p.publicada ? p.publicada.conteudo : p.rascunho);
    const slugs = new Set<string>();
    slugsDosLinks(camposDoModelo(visivel), conteudo, slugs);
    const skus = [...new Set([...skusDoModelo(visivel, conteudo), ...produtos.filter((x) => slugs.has(x.slug)).map((x) => x.sku)])];
    const todos = m.filhos === "produto";
    return skus.length || todos ? [{ id: p.id, nome: p.nome, caminho: p.caminho, noAr: p.situacao === "no_ar", skus, todos }] : [];
  });
}
