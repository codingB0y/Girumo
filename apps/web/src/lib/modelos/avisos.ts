/**
 * O que a loja precisa saber antes de divulgar a página, sem travar a publicação: botão que a página vai esconder ou que
 * não leva a nada, e produto que não vai aparecer ou não dá para comprar. Puro: o campo do editor e a publicação dizem a mesma frase.
 */
import type { SituacaoDaPagina } from "@/lib/stores/site-paginas";

import { escondidasDoModelo, partesEmUso, valorDe } from "./campos";
import { nomeDoProduto } from "./catalogo/produtos";
import { modeloPronto } from "./registro";
import type { BlocoRico, Campo, Conteudo, ItemDeLista, Modelo, ValorDeLink } from "./tipos";

/** `aparece`: está no catálogo e a loja não escondeu. `temLink`: tem link de pagamento. */
/** `grupo`: o produto de que o SKU é um tamanho. */
export type SituacaoDoProduto = { nome: string; aparece: boolean; temEstoque: boolean; temLink: boolean; grupo?: string };
export type ProdutosDosAvisos = ReadonlyMap<string, SituacaoDoProduto>;

/** O que há no endereço de um produto. `aparece` false = a página dele é 404; `noCatalogo` false = ela diz "acabou". */
export type ProdutosDoLink = ReadonlyMap<string, { nome: string; aparece: boolean; noCatalogo: boolean }>;

/** De uma linha por SKU ao que a página do produto faz (`lerProdutoPorSlug`): valem as variações à venda, se houver. */
export function produtosPorSlug(skus: readonly { slug: string; nome: string; ativo: boolean; visivel: boolean }[]): ProdutosDoLink {
  const porSlug = new Map<string, (typeof skus)[number][]>();
  for (const s of skus) porSlug.set(s.slug, [...(porSlug.get(s.slug) ?? []), s]);
  return new Map([...porSlug].map(([slug, todos]) => {
    const ativos = todos.filter((s) => s.ativo);
    const vistos = (ativos.length ? ativos : todos).filter((s) => s.visivel);
    return [slug, {
      nome: nomeDoProduto((vistos.length ? vistos : todos).map((s) => s.nome)),
      aparece: vistos.length > 0,
      noCatalogo: ativos.length > 0,
    }];
  }));
}

/** Os produtos que os botões do conteúdo citam, onde estiverem. */
export function slugsDosLinks(conteudo: unknown): string[] {
  const slugs = new Set<string>();
  const anda = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(anda);
    if (typeof v !== "object" || v === null) return;
    const o = v as Record<string, unknown>;
    if (o.tipo === "produto" && typeof o.slug === "string") slugs.add(o.slug);
    Object.values(o).forEach(anda);
  };
  anda(conteudo);
  return [...slugs];
}

export type DadosDosAvisos = {
  /** A página que está sendo publicada entra como `no_ar`. */
  paginas: readonly { caminho: string; nome: string; modelo: string; situacao: SituacaoDaPagina }[];
  /** Endereço antigo → novo. */
  redirecionamentos: Readonly<Record<string, string>>;
  /** Por SKU. SKU fora daqui não existe na loja. `null` = não lidos: nada a dizer. */
  produtos: ProdutosDosAvisos | null;
  /** Por slug, os produtos dos botões. Slug fora daqui não existe na loja. `null` = não lidos: nada a dizer. */
  produtosDoLink: ProdutosDoLink | null;
  whatsapp: boolean;
  /** O caminho da página publicada, os links de política da loja e se falta o pedido de teste do frete. Só a publicação os passa. */
  pagina?: string;
  politicas?: readonly string[];
  freteParado?: boolean;
};

/** Com `link`, o que resolve está noutra tela, e não num campo desta página. */
export type Aviso = { parte: string; campo: string; nome: string; texto: string; link?: { rotulo: string; href: string } };

/** A página que não existe em lugar nenhum é pendência (`faltaParaPublicar`): aqui não repete. */
function avisoDaPagina(caminho: string, d: DadosDosAvisos): string | null {
  const achar = (c: string) => d.paginas.find((p) => p.caminho === c);
  const eraOutra = Object.hasOwn(d.redirecionamentos, caminho);
  const nova = eraOutra ? achar(d.redirecionamentos[caminho]) : undefined;
  const p = achar(caminho) ?? nova;
  if (!p) return eraOutra ? `${caminho} não leva mais a uma página da loja, e este botão não aparece. Escolha outra página.` : null;
  if (p.situacao === "pausada") return `“${p.nome}” está pausada. Este botão só aparece quando ela voltar ao ar.`;
  if (p.situacao === "no_ar") return null;
  // O rascunho só toma o endereço ao ir ao ar. Até lá, quem clica segue para a página que mudou dali.
  return nova?.situacao === "no_ar"
    ? `“${p.nome}” ainda não está no ar. Até você publicar essa página, este botão leva a “${nova.nome}”.`
    : `“${p.nome}” ainda não está no ar. Este botão só aparece depois que você publicar essa página.`;
}

/** A página que atende `/produto/<slug>`: a de `/produto`, ou aquela para onde ela mudou. */
function avisoDaPaginaDeProduto(d: DadosDosAvisos): string | null {
  const achar = (c: string) => d.paginas.find((p) => p.caminho === c);
  const nela = achar("/produto");
  const nova = Object.hasOwn(d.redirecionamentos, "/produto") ? achar(d.redirecionamentos["/produto"]) : undefined;
  // Rascunho não toma o endereço: até ir ao ar, vale a que mudou dali.
  const vale = nela && nela.situacao !== "rascunho" ? nela : (nova ?? nela);
  if (!vale) return "A loja não tem página de produto, e este botão não aparece. Crie uma com o modelo Produto no endereço /produto.";
  if (modeloPronto(vale.modelo)?.modelo.filhos !== "produto") {
    return `“${vale.nome}”, no endereço /produto, não é do modelo Produto, e este botão não aparece.`;
  }
  return avisoDaPagina("/produto", d);
}

/** Primeiro a página de produto: sem ela o botão nem aparece. Depois o produto escolhido. */
function avisoDoProduto(slug: string, d: DadosDosAvisos): string | null {
  const daPagina = avisoDaPaginaDeProduto(d);
  if (daPagina || !d.produtosDoLink) return daPagina;
  const p = d.produtosDoLink.get(slug);
  if (!p) return "O produto deste botão não existe na loja. Escolha outro.";
  if (!p.aparece) return `“${p.nome}” está escondido na loja: este botão leva a uma página que não abre.`;
  return p.noCatalogo ? null : `“${p.nome}” saiu do catálogo: a página dele avisa que acabou.`;
}

function avisoDoLink(link: ValorDeLink, d: DadosDosAvisos): string | null {
  if (link.tipo === "pagina") return avisoDaPagina(link.caminho, d);
  return link.tipo === "produto" ? avisoDoProduto(link.slug, d) : null;
}

/** O bloco do blog completa sozinho: aqui o que não vale não some, é trocado. */
function avisoDoArtigo(link: ValorDeLink, d: DadosDosAvisos): string | null {
  if (link.tipo !== "pagina") return null;
  const atual = Object.hasOwn(d.redirecionamentos, link.caminho) ? d.redirecionamentos[link.caminho] : null;
  const p = d.paginas.find((q) => q.caminho === link.caminho) ?? d.paginas.find((q) => q.caminho === atual);
  // Página que não existe é pendência (`faltaParaPublicar`): aqui não repete.
  if (!p || (p.modelo === "artigo" && p.situacao === "no_ar")) return null;
  return "Esse artigo não está no ar. No lugar dele entra o mais novo.";
}

const NOMES_NA_FRASE = 3;

/** `“A”, “B” e mais 2`. */
function nomes(lista: readonly string[]): string {
  const citados = lista.slice(0, NOMES_NA_FRASE).map((n) => `“${n}”`);
  const resto = lista.length - citados.length;
  if (resto) return `${citados.join(", ")} e mais ${resto}`;
  return citados.length > 1 ? `${citados.slice(0, -1).join(", ")} e ${citados[citados.length - 1]}` : citados.join("");
}

type Papel = Extract<Campo, { tipo: "produtos" }>["papel"];

/** Sem link de pagamento e sem WhatsApp, num cartão por produto: o botão do chat, se a página tiver um. */
const SEM_ZAP_NO_CARTAO = "o botão abre o chat da página ou, sem chat, aparece como “Indisponível”";

function avisoDosProdutos(papel: Papel, skus: readonly string[], d: DadosDosAvisos, porProduto = false): string | null {
  const { produtos } = d;
  if (!produtos || papel === "dados") return null;
  const lidos = skus.map((sku) => ({ nome: sku, aparece: false, temEstoque: false, temLink: false, ...produtos.get(sku) }));
  const quais = (passa: (p: SituacaoDoProduto) => boolean) => lidos.filter(passa).map((p) => p.nome);
  const fora = quais((p) => !p.aparece);
  const semEstoque = quais((p) => p.aparece && !p.temEstoque);
  // Vários tamanhos num cartão só: o botão leva à página do produto; sem ela no ar, à conversa.
  const grupos = new Map<string, SituacaoDoProduto[]>();
  if (porProduto) {
    for (const p of lidos as SituacaoDoProduto[]) if (p.aparece && p.grupo) grupos.set(p.grupo, [...(grupos.get(p.grupo) ?? []), p]);
  }
  const juntos = [...grupos.values()].filter((g) => g.length > 1);
  const agrupados = new Set<SituacaoDoProduto>(juntos.flat());
  const semPagina = juntos.length && avisoDaPaginaDeProduto(d) ? juntos.filter((g) => g.some((p) => p.temEstoque)) : [];
  const semLink = lidos.filter((p) => p.aparece && p.temEstoque && !p.temLink && !agrupados.has(p)).map((p) => p.nome);

  const muitos = fora.length > 1;
  const foraDoCatalogo = `${nomes(fora)}: ${muitos ? "escondidos" : "escondido"} ou fora do catálogo.`;
  const faltaEstoque = `Sem estoque agora: ${nomes(semEstoque)}.`;
  const faltaLink = `Sem link de pagamento: ${nomes(semLink)}. ` +
    (d.whatsapp ? "O botão leva ao WhatsApp da loja."
      : porProduto ? `Sem o WhatsApp da loja cadastrado, ${SEM_ZAP_NO_CARTAO}.`
        : "Sem o WhatsApp da loja cadastrado, o botão aparece como “Indisponível”.");

  // Um botão para todos: só vale o que acontece com a opção inteira.
  if (papel === "compra_junta") {
    if (fora.length) return `${foraDoCatalogo} Esta opção não aparece na página.`;
    if (semEstoque.length) return `${faltaEstoque} Esta opção fica sem botão de comprar até o estoque voltar.`;
    return semLink.length ? faltaLink : null;
  }
  const frases: string[] = [];
  if (fora.length) frases.push(`${foraDoCatalogo} ${muitos ? "Não aparecem" : "Não aparece"} na página.`);
  if (semEstoque.length && papel === "compra") frases.push(`${faltaEstoque} Não dá para comprar até o estoque voltar.`);
  if (semEstoque.length && papel === "indica") frases.push(`${faltaEstoque} ${semEstoque.length > 1 ? "Não aparecem" : "Não aparece"} na página até o estoque voltar.`);
  if (semLink.length && papel === "compra") frases.push(faltaLink);
  for (const g of semPagina) {
    frases.push(`${nomes(g.map((p) => p.nome))} são do mesmo produto e a loja não tem página de produto no ar: ` +
      (d.whatsapp ? "o botão leva ao WhatsApp da loja." : `sem o WhatsApp da loja cadastrado, ${SEM_ZAP_NO_CARTAO}.`));
  }
  return frases.join(" ") || null;
}

/** A frase de um campo, ou null. */
export function avisoDoCampo(campo: Campo, valor: unknown, d: DadosDosAvisos): string | null {
  if (!valor) return null;
  if (campo.tipo === "link") return (campo.so === "artigo" ? avisoDoArtigo : avisoDoLink)(valor as ValorDeLink, d);
  if (campo.tipo === "produtos" && Array.isArray(valor)) return avisoDosProdutos(campo.papel, valor as string[], d, campo.porProduto);
  // No texto do artigo cada bloco de produto é um botão de comprar.
  if (campo.tipo === "rico" && Array.isArray(valor)) {
    const skus = (valor as BlocoRico[]).flatMap((b) => (b.tipo === "produto" && b.sku ? [b.sku] : []));
    return skus.length ? avisoDosProdutos("compra", skus, d) : null;
  }
  return null;
}

/** A frase de um item que, do jeito que está, não aparece na página. */
export function avisoDoItem(campo: Campo, item: ItemDeLista): string | null {
  if (campo.tipo !== "lista" || !campo.precisaDeUm) return null;
  const vazio = (v: ItemDeLista[string] | undefined) => (Array.isArray(v) ? !v.length : typeof v !== "string" || !v.trim());
  return campo.precisaDeUm.campos.every((id) => vazio(item[id])) ? campo.precisaDeUm.aviso : null;
}

/** A política pode apontar para o caminho, para um endereço antigo dele ou para o endereço inteiro. */
function avisoDaPolitica({ pagina, politicas, redirecionamentos }: DadosDosAvisos): Aviso | null {
  if (!pagina || !politicas) return null;
  const leva = (url: string): boolean => {
    if (url.startsWith("/")) return url === pagina || (Object.hasOwn(redirecionamentos, url) && redirecionamentos[url] === pagina);
    return URL.canParse(url) && new URL(url).pathname.endsWith(pagina);
  };
  if (politicas.some(leva)) return null;
  return {
    parte: "", campo: "politica", nome: "Política da loja",
    texto: `Nenhuma política da loja leva a esta página. Para ela aparecer no rodapé das páginas, abra Dados da loja > Políticas, ` +
      `toque em Adicionar política e escreva ${pagina} no link.`,
    link: { rotulo: "Abrir Dados da loja", href: "/painel/pages/site/dados" },
  };
}

/** A página pede o CEP mesmo sem ter como calcular: sem este aviso, a loja só descobre testando a página dela. */
const FRETE_PARADO: Aviso = {
  parte: "", campo: "frete", nome: "Cálculo do frete",
  // "Quem administra": operação também publica, e o cartão da Yampi só aparece para dono e administração.
  texto: "Por enquanto, quem informa o CEP lê que o frete aparece na tela de pagamento. Para a página mostrar o valor, quem administra a " +
    "loja informa um pedido de teste, já cancelado, em Integrações › Yampi.",
  link: { rotulo: "Informar o pedido de teste", href: "/painel/configuracoes?secao=integracoes#yampi-frete" },
};

/** Os avisos das partes que aparecem, na ordem da tela, também os de dentro de lista. */
export function avisosDaPublicacao(
  { modelo, conteudo, escondidas }: { modelo: Modelo; conteudo: Conteudo; escondidas: readonly string[] },
  d: DadosDosAvisos,
): Aviso[] {
  const andar = (parte: string, campos: readonly Campo[], dono: Conteudo | ItemDeLista, onde: string): Aviso[] =>
    campos.flatMap((campo) => {
      const caminho = onde + campo.id;
      const valor = valorDe(dono, campo.id);
      if (campo.tipo === "lista" && Array.isArray(valor)) {
        return (valor as ItemDeLista[]).flatMap((item, i): Aviso[] => {
          const doItem = avisoDoItem(campo, item);
          return [
            // O aviso leva ao primeiro campo que resolve: é nele que o editor põe o foco.
            ...(doItem ? [{ parte, campo: `${caminho}.${i}.${campo.precisaDeUm!.campos[0]}`, nome: campo.nome, texto: doItem }] : []),
            ...andar(parte, campo.item, item, `${caminho}.${i}.`),
          ];
        });
      }
      const texto = avisoDoCampo(campo, valor, d);
      return texto ? [{ parte, campo: caminho, nome: campo.nome, texto }] : [];
    });
  const fora = escondidasDoModelo(modelo, escondidas);
  const dosCampos = partesEmUso(modelo, conteudo).filter((p) => !fora.includes(p.id)).flatMap((p) => andar(p.id, p.campos, conteudo, ""));
  const semPolitica = modelo.viraPolitica ? avisoDaPolitica(d) : null;
  const semFrete = modelo.mostraFrete && d.freteParado ? FRETE_PARADO : null;
  return [...dosCampos, ...(semPolitica ? [semPolitica] : []), ...(semFrete ? [semFrete] : [])];
}
