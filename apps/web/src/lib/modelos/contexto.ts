/**
 * O que o `corpo` de um modelo recebe. A rota pública, a prévia do editor e o comparador montam por aqui, então as três
 * mostram a mesma página: conteúdo conferido, `{loja}` e `{mes}` trocados, link do grupo com o endereço de agora. Puro.
 */
import { urlDaImagem } from "@/lib/bio/render/partes";
import { getPublicSiteUrl } from "@/lib/brand";

import { enderecoNoLugar, type Lugar } from "./caminho";
import { conteudoSeguro, escondidasDoModelo, EXEMPLO_RE, valorDe } from "./campos";
import type {
  ArtigoNaLista, BrindeNaPagina, Conteudo, ContextoDaPagina, DatasDoArtigo, Foco, ItemDeLista, LojaNoAr, Marca, ModoDaPagina, Modelo, ProdutoNaPagina, ValorDeCampo, ValorDeFoto,
  VendaDaPagina,
} from "./tipos";

export type EntradaDoContexto = {
  modelo: Modelo;
  modo: ModoDaPagina;
  /** Como veio do banco ou do editor: passa por `conteudoSeguro` aqui dentro. */
  conteudo: unknown;
  marca: Marca;
  lugar: Lugar;
  escondidas: readonly string[];
  produtos?: readonly ProdutoNaPagina[];
  venda?: VendaDaPagina | null;
  brinde?: BrindeNaPagina | null;
  filho?: string | null;
  caminho?: string;
  /** Campanha → slug do link dela agora. Campanha fora daqui não vira botão. */
  grupos?: Readonly<Record<string, string>>;
  /** Os chats desta loja que estão no ar. Chat fora daqui não é desenhado. */
  chats?: readonly string[];
  /**
   * As páginas da loja e os endereços que mudaram. Link para página fora do ar não é desenhado. Sem isto (prévia, galeria,
   * comparador), toda página conta como no ar.
   */
  mapa?: MapaDoContexto;
  /** Só com `modelo.moldura`: o conteúdo publicado da página do blog. null = o blog não está no ar. */
  moldura?: { conteudo: unknown; escondidas: readonly string[] } | null;
  artigos?: readonly ArtigoNaLista[];
  loja?: LojaNoAr | null;
  produtosDaLoja?: readonly ProdutoNaPagina[];
  url?: string | null;
  datas?: DatasDoArtigo | null;
  /** A etiqueta da Jornada está nesta página (loja com ela ligada). */
  contaVisitas?: boolean;
};

/** `produto` = o caminho da página de produto no ar (`paginaDeProdutoDaLoja`). */
export type MapaDoContexto = {
  paginas: Readonly<Record<string, "no_ar" | "pausada">>;
  redirecionamentos: Readonly<Record<string, string>>;
  produto?: string | null;
  /** Caminho de dentro → o endereço mantido, que é o que se escreve (`enderecosMantidos`). */
  vistos?: ReadonlyMap<string, string>;
};

const nomeDaLoja = (m: Marca) => m.nome || "nossa loja";
const MES = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", month: "long", year: "numeric" });
/** `dezembro de 2026`, o que `{mes}` vira: o preço da página é o de agora, e a página é montada a cada visita. */
export const mesDeAgora = (agora = new Date()): string => MES.format(agora);

/** As duas marcas que valem em todo texto de toda página. Função no lugar do texto novo: nome com `$&` não vira padrão do `replaceAll`. */
export const trocarLojaEMes = (texto: string, marca: Marca): string =>
  texto.replaceAll("{loja}", () => nomeDaLoja(marca)).replaceAll("{mes}", () => mesDeAgora());

/** `{loja}` e `{mes}` em todo texto, mais o slug de cada grupo. Não mexe em endereço nem em id. */
function acabamento(valor: ValorDeCampo, marca: Marca, grupos: Readonly<Record<string, string>>): ValorDeCampo {
  const troca = (v: unknown, chave?: string): unknown => {
    if (typeof v === "string") return chave === "url" || chave === "midia" || chave === "exemplo" ? v : trocarLojaEMes(v, marca);
    if (Array.isArray(v)) return v.map((i) => troca(i));
    if (typeof v !== "object" || v === null) return v;
    const novo = Object.fromEntries(Object.entries(v).map(([k, i]) => [k, troca(i, k)]));
    if (novo.tipo === "grupo" && typeof novo.campanha === "string") {
      const slug = Object.hasOwn(grupos, novo.campanha) ? grupos[novo.campanha] : undefined;
      return { tipo: "grupo", campanha: novo.campanha, ...(slug ? { slug } : {}) };
    }
    return novo;
  };
  return troca(valor) as ValorDeCampo;
}

/** `foto_capa` ou `fotos.0.foto`. */
export function valorNoCaminho(c: Conteudo, campo: string): ValorDeCampo {
  let dono: Conteudo | ItemDeLista = c;
  const pedacos = campo.split(".");
  while (pedacos.length > 2) {
    const [lista, posicao] = pedacos.splice(0, 2);
    const itens = valorDe(dono, lista);
    const item = Array.isArray(itens) && /^\d{1,3}$/.test(posicao) ? itens[Number(posicao)] : null;
    if (typeof item !== "object" || item === null) return null;
    dono = item as ItemDeLista;
  }
  return pedacos.length === 1 ? valorDe(dono, pedacos[0]) : null;
}

/** Na ordem da rota: a página do caminho manda; sem ela, o endereço antigo. */
export function caminhoNoAr({ paginas, redirecionamentos }: MapaDoContexto, caminho: string): string | null {
  const atual = !Object.hasOwn(paginas, caminho) && Object.hasOwn(redirecionamentos, caminho) ? redirecionamentos[caminho] : caminho;
  return Object.hasOwn(paginas, atual) && paginas[atual] === "no_ar" ? atual : null;
}

const porcento = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 100);

/** A classe do foco; a regra dela sai de `regrasDoFoco`. */
function classeDoFoco(foco: Foco | null | undefined): string {
  return foco ? `f-${porcento(foco.x)}-${porcento(foco.y)}` : "";
}

/** Uma regra por foco que o HTML usa. Lê a classe pronta, que só tem números. */
export function regrasDoFoco(html: string): string {
  const usadas = new Set<string>();
  /** `fl-`: o foco que só vale a partir de 900 px (a foto que o `<picture>` troca no computador). */
  const largas = new Set<string>();
  for (const [, classes] of html.matchAll(/ class="([^"]*)"/g)) {
    for (const [, larga, x, y] of classes.matchAll(/(?:^| )f(l?)-(\d{1,3})-(\d{1,3})(?= |$)/g)) (larga ? largas : usadas).add(`${x}-${y}`);
  }
  const regras = (focos: Set<string>, prefixo: string) =>
    [...focos].map((f) => `.${prefixo}-${f}{object-position:${f.replace("-", "% ")}%}`).join("");
  return regras(usadas, "f") + (largas.size ? `@media(min-width:900px){${regras(largas, "fl")}}` : "");
}

export function montarContexto(e: EntradaDoContexto): ContextoDaPagina {
  const conteudo = Object.fromEntries(
    Object.entries(conteudoSeguro(e.modelo, e.conteudo)).map(([id, v]) => [id, acabamento(v, e.marca, e.grupos ?? {})]),
  );
  const fotoDoValor = (f: ValorDeFoto | null) => {
    if (!f || typeof f !== "object") return null;
    const foco = classeDoFoco(f.foco);
    if ("midia" in f) {
      const src = urlDaImagem(f.midia, 828);
      return src ? { src, alt: f.alt, foco } : null;
    }
    // Foto de exemplo não vai ao ar: publicar já trava (`pendencias`), e aqui é a segunda porta.
    if (e.modo === "publica" || !EXEMPLO_RE.test(f.exemplo ?? "")) return null;
    return { src: `/modelos/${e.modelo.id}/${f.exemplo}`, alt: f.alt ?? "", foco };
  };
  const contexto: ContextoDaPagina = {
    modo: e.modo,
    conteudo,
    marca: e.marca,
    escondidas: escondidasDoModelo(e.modelo, e.escondidas),
    produtos: e.produtos ?? [],
    venda: e.venda ?? null,
    brinde: e.modelo.mostraBrinde ? (e.brinde ?? null) : null,
    filho: e.filho ?? null,
    caminho: e.caminho ?? "/catalogo",
    endereco: (caminho) => enderecoNoLugar(e.lugar, e.mapa?.vistos?.get(caminho) ?? caminho),
    noAr: (caminho) => (e.mapa ? caminhoNoAr(e.mapa, caminho) : caminho),
    caminhoDoProduto: e.mapa ? (e.mapa.produto ?? null) : "/produto",
    comProduto: Boolean(e.mapa?.produto),
    // Na Girumo o carregador é da própria origem; no domínio da loja só o www serve o chat.
    srcDoChat: (id) => (e.chats?.includes(id) ? `${e.lugar.uso === "girumo" ? "" : getPublicSiteUrl()}/chat/w.js` : null),
    fotoDoValor,
    foto: (campo) => fotoDoValor(valorNoCaminho(conteudo, campo) as ValorDeFoto | null),
    // A moldura é ela mesma até alguém dizer o contrário, logo abaixo.
    moldura: undefined as unknown as ContextoDaPagina,
    artigos: (e.artigos ?? []).map((a) => ({
      ...a,
      titulo: trocarLojaEMes(a.titulo, e.marca),
      texto: trocarLojaEMes(a.texto, e.marca),
      categoria: trocarLojaEMes(a.categoria, e.marca),
      autor: trocarLojaEMes(a.autor, e.marca),
    })),
    loja: e.loja ?? null,
    produtosDaLoja: e.produtosDaLoja,
    url: e.url ?? null,
    datas: e.datas ?? null,
    contaVisitas: e.contaVisitas ?? false,
  };
  contexto.moldura = e.modelo.moldura ? molduraDo(e, e.modelo.moldura) : contexto;
  return contexto;
}

/** O blog publicado; sem ele, a página pública fica sem moldura e a prévia mostra a do exemplo. */
function molduraDo(e: EntradaDoContexto, modelo: Modelo): ContextoDaPagina {
  const { moldura, ...resto } = e;
  const conteudo = moldura ? moldura.conteudo : e.modo === "previa" ? modelo.exemplo : {};
  return montarContexto({ ...resto, modelo, conteudo, escondidas: moldura?.escondidas ?? [], caminho: "/blog" });
}
