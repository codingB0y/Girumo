/**
 * O título e a descrição de `<página>/<slug>` na busca. Puro: a página pública e o cartão do editor usam o mesmo.
 *
 * O título que a loja escreveu no produto vem primeiro. O da página só vale com marca do produto (`{produto}`): sem ela,
 * seria o mesmo em todos. Sai sem escapar, porque quem escreve o `<head>` escapa.
 */
import { enderecoDaFoto, MIDIA_DA_LOJA, nomeDoProduto } from "../catalogo/produtos";
import type { Busca, ContextoDaPagina } from "../tipos";
import { capaEnviada, produtoDaPagina, resumo, valoresDasMarcas } from "./index";
import { MARCA_RE } from "./marcas";

/** Iguais em todo produto: sozinhas, não fazem um modelo. */
const DA_LOJA: ReadonlySet<string> = new Set(["loja", "cnpj"]);

/** Corta no fim de uma palavra e nunca no meio de um dos trechos `inteiros` (um preço, um nome): esse sai todo. */
function cortar(texto: string, max: number, inteiros: readonly (readonly [number, number])[]): string {
  if (texto.length <= max) return texto;
  const espaco = texto.lastIndexOf(" ", max);
  let fim = espaco > 0 ? espaco : max;
  fim = inteiros.find(([de, ate]) => de < fim && fim < ate)?.[0] ?? fim;
  return texto.slice(0, fim).replace(/[\uD800-\uDBFF]$/, "").trim();
}

/**
 * "" = vale a regra de sempre: texto sem marca do produto (a não ser que seja `soDele`), com marca que este produto não
 * tem, com chave sobrando, ou em que o corte não deixaria nada.
 */
export function doModelo(escrito: unknown, marcas: Record<string, string>, max: number, soDele = false): string {
  if (typeof escrito !== "string") return "";
  // Nas posições ímpares ficam as marcas.
  const pedacos = escrito.trim().split(MARCA_RE);
  if (!soDele && !pedacos.some((t, i) => i % 2 === 1 && !DA_LOJA.has(t.slice(1, -1)))) return "";
  let pronto = "";
  const inteiros: [number, number][] = [];
  for (const [i, pedaco] of pedacos.entries()) {
    // O `R$ 537` da página não quebra no meio; num título, é um espaço como os outros.
    if (i % 2 === 0) {
      if (/[{}]/.test(pedaco)) return "";
      pronto += pedaco.replace(/\s+/g, " ");
      continue;
    }
    const nome = pedaco.slice(1, -1);
    const valor = (Object.hasOwn(marcas, nome) ? marcas[nome]! : "").replace(/\s+/g, " ").trim();
    if (!valor) return "";
    // O resumo é um texto corrido: pode ser cortado entre palavras.
    if (nome !== "resumo") inteiros.push([pronto.length, pronto.length + valor.length]);
    pronto += valor;
  }
  return cortar(pronto, max, inteiros);
}

/** `escrita` = o `seo` da página, como foi gravado. Sem produto no contexto, devolve `busca` como veio. */
export function buscaDoProduto(busca: Busca, c: ContextoDaPagina, escrita: Record<string, unknown>): Busca {
  const p = produtoDaPagina(c);
  if (!p) return busca;
  const nome = p.skus.map((s) => s.vitrine.nome).find(Boolean) ?? nomeDoProduto(p.skus.map((s) => s.nome));
  const loja = c.marca.nome || "nossa loja";
  const doCatalogo = p.skus.map((s) => s.vitrine.resumo).find(Boolean);
  const proprio = p.skus.map((s) => s.vitrine.tituloNaBusca).find(Boolean);
  const marcas = { ...valoresDasMarcas(c, p, p.marcado), resumo: resumo(p, p.marcado) };
  // O link mostra a foto que abre a página.
  const capa = capaEnviada(c, p);
  const foto = capa && "midia" in capa ? `${MIDIA_DA_LOJA}${capa.midia}` : p.skus.flatMap((s) => s.fotos)[0]?.url;
  return {
    ...busca,
    titulo: doModelo(proprio, marcas, 120, true) || doModelo(escrita.titulo, marcas, 120) || `${nome} · ${loja}`.slice(0, 120),
    descricao: doModelo(escrita.descricao, marcas, 300) || (doCatalogo || `${nome}: fotos, preço e como comprar na ${loja}.`).slice(0, 300),
    imagem: enderecoDaFoto(foto, c.url) ?? busca.imagem,
  };
}
