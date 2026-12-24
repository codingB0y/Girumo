/**
 * O que a loja precisa saber antes de divulgar a página, sem travar a publicação: botão que a página vai esconder e
 * produto que não vai aparecer ou não dá para comprar. Puro: o campo do editor e a publicação dizem a mesma frase.
 */
import type { SituacaoDaPagina } from "@/lib/stores/site-paginas";

import { escondidasDoModelo, valorDe } from "./campos";
import type { BlocoRico, Campo, Conteudo, ItemDeLista, Modelo, ValorDeLink } from "./tipos";

/** `aparece`: está no catálogo e a loja não escondeu. `temLink`: tem link de pagamento. */
export type SituacaoDoProduto = { nome: string; aparece: boolean; temEstoque: boolean; temLink: boolean };
export type ProdutosDosAvisos = ReadonlyMap<string, SituacaoDoProduto>;

export type DadosDosAvisos = {
  /** A página que está sendo publicada entra como `no_ar`. */
  paginas: readonly { caminho: string; nome: string; situacao: SituacaoDaPagina }[];
  /** Endereço antigo → novo. */
  redirecionamentos: Readonly<Record<string, string>>;
  /** Por SKU. SKU fora daqui não existe na loja. `null` = não lidos: nada a dizer. */
  produtos: ProdutosDosAvisos | null;
  whatsapp: boolean;
};

export type Aviso = { parte: string; campo: string; nome: string; texto: string };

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

function avisoDoLink(link: ValorDeLink, d: DadosDosAvisos): string | null {
  if (link.tipo === "pagina") return avisoDaPagina(link.caminho, d);
  // Nenhum modelo de hoje abre `/produto/<slug>`.
  return link.tipo === "produto" ? "Botão para produto ainda não funciona. Escolha outro destino." : null;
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

function avisoDosProdutos(papel: Papel, skus: readonly string[], d: DadosDosAvisos): string | null {
  const { produtos } = d;
  if (!produtos || papel === "dados") return null;
  const lidos = skus.map((sku) => ({ nome: sku, aparece: false, temEstoque: false, temLink: false, ...produtos.get(sku) }));
  const quais = (passa: (p: SituacaoDoProduto) => boolean) => lidos.filter(passa).map((p) => p.nome);
  const fora = quais((p) => !p.aparece);
  const semEstoque = quais((p) => p.aparece && !p.temEstoque);
  const semLink = quais((p) => p.aparece && p.temEstoque && !p.temLink);

  const muitos = fora.length > 1;
  const foraDoCatalogo = `${nomes(fora)}: ${muitos ? "escondidos" : "escondido"} ou fora do catálogo.`;
  const faltaEstoque = `Sem estoque agora: ${nomes(semEstoque)}.`;
  const faltaLink = `Sem link de pagamento: ${nomes(semLink)}. ` +
    (d.whatsapp ? "O botão leva ao WhatsApp da loja." : "Sem o WhatsApp da loja cadastrado, o botão aparece como “Indisponível”.");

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
  return frases.join(" ") || null;
}

/** A frase de um campo, ou null. */
export function avisoDoCampo(campo: Campo, valor: unknown, d: DadosDosAvisos): string | null {
  if (!valor) return null;
  if (campo.tipo === "link") return avisoDoLink(valor as ValorDeLink, d);
  if (campo.tipo === "produtos" && Array.isArray(valor)) return avisoDosProdutos(campo.papel, valor as string[], d);
  // No texto do artigo cada bloco de produto é um botão de comprar.
  if (campo.tipo === "rico" && Array.isArray(valor)) {
    const skus = (valor as BlocoRico[]).flatMap((b) => (b.tipo === "produto" && b.sku ? [b.sku] : []));
    return skus.length ? avisoDosProdutos("compra", skus, d) : null;
  }
  return null;
}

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
        return (valor as ItemDeLista[]).flatMap((item, i) => andar(parte, campo.item, item, `${caminho}.${i}.`));
      }
      const texto = avisoDoCampo(campo, valor, d);
      return texto ? [{ parte, campo: caminho, nome: campo.nome, texto }] : [];
    });
  const fora = escondidasDoModelo(modelo, escondidas);
  return modelo.partes.filter((p) => !fora.includes(p.id)).flatMap((p) => andar(p.id, p.campos, conteudo, ""));
}
