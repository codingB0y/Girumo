/**
 * O que a loja precisa saber antes de divulgar a página, sem travar a publicação: botão que a página vai esconder e
 * produto que não vai aparecer. Puro: o campo do editor e a publicação dizem a mesma frase.
 */
import type { SituacaoDaPagina } from "@/lib/stores/site-paginas";

import { escondidasDoModelo, valorDe } from "./campos";
import type { Campo, Conteudo, ItemDeLista, Modelo, ValorDeLink } from "./tipos";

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

const PAGINA_DE_PRODUTO = "/produto";

/** Na ordem da página no ar (`noAr`): a página do caminho manda; sem ela, um passo pelo endereço antigo. */
function paginaDo(caminho: string, d: DadosDosAvisos) {
  const achar = (c: string) => d.paginas.find((p) => p.caminho === c);
  return achar(caminho) ?? (Object.hasOwn(d.redirecionamentos, caminho) ? achar(d.redirecionamentos[caminho]) : undefined);
}

/** A página que não existe em lugar nenhum é pendência (`faltaParaPublicar`): aqui não repete. */
function avisoDaPagina(caminho: string, d: DadosDosAvisos): string | null {
  const p = paginaDo(caminho, d);
  if (!p) {
    return Object.hasOwn(d.redirecionamentos, caminho)
      ? `${caminho} não leva mais a uma página da loja, e este botão não aparece. Escolha outra página.`
      : null;
  }
  if (p.situacao === "rascunho") return `“${p.nome}” ainda não está no ar. Este botão só aparece depois que você publicar essa página.`;
  if (p.situacao === "pausada") return `“${p.nome}” está pausada. Este botão só aparece quando ela voltar ao ar.`;
  return null;
}

function avisoDoLink(link: ValorDeLink, d: DadosDosAvisos): string | null {
  if (link.tipo === "pagina") return avisoDaPagina(link.caminho, d);
  if (link.tipo !== "produto") return null;
  const aviso = avisoDaPagina(PAGINA_DE_PRODUTO, d);
  if (aviso || paginaDo(PAGINA_DE_PRODUTO, d)) return aviso;
  return `A loja ainda não tem a página de produto (${PAGINA_DE_PRODUTO}). Este botão só aparece depois que ela for publicada.`;
}

const NOMES_NA_FRASE = 3;

/** `“A”, “B” e mais 2`. */
function nomes(lista: readonly string[]): string {
  const citados = lista.slice(0, NOMES_NA_FRASE).map((n) => `“${n}”`);
  const resto = lista.length - citados.length;
  if (resto) return `${citados.join(", ")} e mais ${resto}`;
  return citados.length > 1 ? `${citados.slice(0, -1).join(", ")} e ${citados[citados.length - 1]}` : citados.join("");
}

type CampoDeProdutos = Extract<Campo, { tipo: "produtos" }>;

function avisoDosProdutos(campo: CampoDeProdutos, skus: readonly string[], d: DadosDosAvisos): string | null {
  if (!d.produtos || !skus.length || campo.semAviso) return null;
  const { produtos } = d;
  const lidos = skus.map((sku) => ({ nome: sku, aparece: false, temEstoque: false, temLink: false, ...produtos.get(sku) }));
  const fora = lidos.filter((p) => !p.aparece).map((p) => p.nome);
  const naPagina = lidos.filter((p) => p.aparece);
  const frases: string[] = [];
  if (fora.length) {
    frases.push(
      `${nomes(fora)}: ${fora.length > 1 ? "escondidos ou fora" : "escondido ou fora"} do catálogo. ` +
      (campo.compra === "juntos" ? "Esta opção não aparece na página." : fora.length > 1 ? "Não aparecem na página." : "Não aparece na página."),
    );
  }
  // Na compra junta que já saiu da página, estoque e link não mudam nada.
  if (fora.length && campo.compra === "juntos") return frases[0];
  const semEstoque = naPagina.filter((p) => !p.temEstoque).map((p) => p.nome);
  if (semEstoque.length) frases.push(`Sem estoque agora: ${nomes(semEstoque)}.`);
  const semLink = campo.compra ? naPagina.filter((p) => p.temEstoque && !p.temLink).map((p) => p.nome) : [];
  if (semLink.length) {
    frases.push(
      `Sem link de pagamento: ${nomes(semLink)}. ` +
      (d.whatsapp ? "O botão leva ao WhatsApp da loja." : "Sem o WhatsApp da loja cadastrado, o botão aparece como “Indisponível”."),
    );
  }
  return frases.join(" ") || null;
}

/** A frase de um campo, ou null. */
export function avisoDoCampo(campo: Campo, valor: unknown, d: DadosDosAvisos): string | null {
  if (!valor) return null;
  if (campo.tipo === "link") return avisoDoLink(valor as ValorDeLink, d);
  if (campo.tipo === "produtos" && Array.isArray(valor)) return avisoDosProdutos(campo, valor as string[], d);
  return null;
}

type Pagina = { modelo: Modelo; conteudo: Conteudo; escondidas: readonly string[] };

/** `livre`: a página vive sem ele (campo ou lista opcional, ou parte que se pode esconder). */
type NaTela = { parte: string; campo: Campo; caminho: string; valor: unknown; livre: boolean };

const ehLivre = (campo: Campo) => campo.opcional === true || ("min" in campo && campo.min === 0);

/** Os campos das partes que aparecem, na ordem da tela, também os de dentro de lista. */
function camposNaTela({ modelo, conteudo, escondidas }: Pagina): NaTela[] {
  const andar = (parte: string, campos: readonly Campo[], dono: Conteudo | ItemDeLista, onde: string, solto: boolean): NaTela[] =>
    campos.flatMap((campo) => {
      const caminho = onde + campo.id;
      const valor = valorDe(dono, campo.id);
      const livre = solto || ehLivre(campo);
      return campo.tipo === "lista" && Array.isArray(valor)
        ? (valor as ItemDeLista[]).flatMap((item, i) => andar(parte, campo.item, item, `${caminho}.${i}.`, livre))
        : [{ parte, campo, caminho, valor, livre }];
    });
  const fora = escondidasDoModelo(modelo, escondidas);
  return modelo.partes.filter((p) => !fora.includes(p.id)).flatMap((p) => andar(p.id, p.campos, conteudo, "", p.podeEsconder === true));
}

export function avisosDaPublicacao(p: Pagina, d: DadosDosAvisos): Aviso[] {
  return camposNaTela(p).flatMap(({ parte, campo, caminho, valor }) => {
    const texto = avisoDoCampo(campo, valor, d);
    return texto ? [{ parte, campo: caminho, nome: campo.nome, texto }] : [];
  });
}

/**
 * A página que vive de produto e ficou sem nenhum: o caminho do primeiro campo de produtos que ela exige, quando nada do
 * que foi escolhido neles aparece mais. null = sobra pelo menos um, ou o modelo não exige.
 */
export function campoSemProdutoNenhum(p: Pagina, produtos: ProdutosDosAvisos): string | null {
  const exigidos = camposNaTela(p).flatMap(({ campo, caminho, valor, livre }) =>
    campo.tipo === "produtos" && !livre && Array.isArray(valor) && valor.length
      ? [{ caminho, junto: campo.compra === "juntos", aparecem: (valor as string[]).map((sku) => produtos.get(sku)?.aparece === true) }]
      : []);
  const sobra = exigidos.some((c) => (c.junto ? c.aparecem.every(Boolean) : c.aparecem.some(Boolean)));
  return exigidos.length && !sobra ? exigidos[0].caminho : null;
}
