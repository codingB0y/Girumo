/**
 * O título e a descrição de `<página>/<slug>` na busca. Puro: a página pública e o cartão do editor usam o mesmo.
 *
 * O que a loja escreveu na busca da página só vale com marca (`{produto}`): sem ela, seria o mesmo em todo produto. Sai
 * sem escapar, porque quem escreve o `<head>` escapa.
 */
import { enderecoDaFoto, nomeDoProduto } from "../catalogo/produtos";
import type { Busca, ContextoDaPagina } from "../tipos";
import { produtoDaPagina, resumo, valoresDasMarcas } from "./index";

const TEM_MARCA_RE = /\{[a-z_]+\}/;

/** "" = sem marca, ou com uma que este produto não tem: aí vale a regra de sempre. */
function doModelo(escrito: unknown, marcas: Record<string, string>): string {
  if (typeof escrito !== "string" || !TEM_MARCA_RE.test(escrito)) return "";
  let falta = false;
  const pronto = escrito.replace(/\{([a-z_]+)\}/g, (_t, nome: string) => {
    const valor = Object.hasOwn(marcas, nome) ? marcas[nome]! : "";
    falta ||= !valor;
    return valor;
  });
  // O `R$ 537` da página não quebra no meio; num título, é um espaço como os outros.
  return falta ? "" : pronto.replace(/\s+/g, " ").trim();
}

/** `escrita` = o `seo` da página, como foi gravado. Sem produto no contexto, devolve `busca` como veio. */
export function buscaDoProduto(busca: Busca, c: ContextoDaPagina, escrita: Record<string, unknown>): Busca {
  const p = produtoDaPagina(c);
  if (!p) return busca;
  const nome = p.skus.map((s) => s.vitrine.nome).find(Boolean) ?? nomeDoProduto(p.skus.map((s) => s.nome));
  const loja = c.marca.nome || "nossa loja";
  const doCatalogo = p.skus.map((s) => s.vitrine.resumo).find(Boolean);
  const marcas = { ...valoresDasMarcas(c, p, p.marcado), resumo: resumo(p, p.marcado) };
  return {
    ...busca,
    titulo: (doModelo(escrita.titulo, marcas) || `${nome} · ${loja}`).slice(0, 120),
    descricao: (doModelo(escrita.descricao, marcas) || doCatalogo || `${nome}: fotos, preço e como comprar na ${loja}.`).slice(0, 300),
    imagem: enderecoDaFoto(p.skus.flatMap((s) => s.fotos)[0]?.url) ?? busca.imagem,
  };
}
