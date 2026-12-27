// apps/web/src/lib/modelos/publicacao.ts
import "server-only";

import { after } from "next/server";

import { campanhasDaLoja, resposta } from "@/lib/bio/painel-api";
import { getPublicSiteUrl } from "@/lib/brand";
import { isProduction } from "@/lib/environment";
import { listarChats } from "@/lib/stores/chat-flows";
import { getCustomDomain } from "@/lib/stores/custom-domains";
import { registrarPaginasDoModelo } from "@/lib/stores/jornada-paginas-do-modelo";
import { ajustesDoSite } from "@/lib/stores/site-ajustes";
import {
  listarEnderecosAntigos, listarPaginas, listarRedirecionamentos, paginaDaLoja, publicadaDaPagina, publicarPagina, salvarPagina, type PaginaDoEditor,
} from "@/lib/stores/site-paginas";
import { situacaoDosProdutos, situacaoDosSlugs } from "@/lib/stores/store-products";
import { getChatEnabled } from "@/lib/stores/tenant-settings";
import { faltaPedidoDeFrete } from "@/lib/stores/yampi-conexoes";

import { avisosDaPublicacao, slugsDosLinks } from "./avisos";
import { ehCaminhoDeRascunho, minutosDoArtigo, slugDoTitulo } from "./blog/artigos";
import { avisarBuscadores } from "./buscadores";
import { invalidarPaginaDoSite } from "./cache";
import { conteudoSeguro, skusDoModelo } from "./campos";
import { trocarLoja } from "./contexto";
import { garantirEnderecoDaLoja } from "./endereco-da-loja";
import { lerMarca } from "./marca";
import { conflito, naoAchou, recusa, semModelo, type RespostaDaPublicacao } from "./painel-api";
import { recusaDoModelo } from "./plano";
import { enderecoPublico, faltaParaPublicar, mesmaFoto, paginasDoFunil, type DominiosAtivos } from "./publicar";
import { conteudoNaVersao, modeloPronto } from "./registro";

/** Pôr uma página no ar. Publicar e voltar versão passam por aqui. */

/** Os domínios próprios ativos da loja; pendente não conta. */
export async function dominiosAtivos(tenantId: string): Promise<DominiosAtivos> {
  const [links, site] = await Promise.all([getCustomDomain(tenantId, "links"), getCustomDomain(tenantId, "site")]);
  const ativo = (d: typeof links) => (d?.status === "active" ? d.hostname : null);
  return { links: ativo(links), site: ativo(site), frente: site?.frontPaths };
}

/** O cache alcança em 5 min: falha aqui não desfaz o que já está gravado. */
export function invalidar(tenantId: string, caminhos: readonly string[]): void {
  try {
    invalidarPaginaDoSite(tenantId, caminhos);
  } catch (e) {
    console.error(`[site] invalidar ${tenantId}: ${(e as Error).message}`);
  }
}

/** Os endereços vivos da página entram no funil da Jornada. Nunca derruba quem chamou. */
export async function registrarNoFunil(tenantId: string, pagina: { modelo: string; caminho: string }): Promise<void> {
  try {
    const funil = modeloPronto(pagina.modelo)?.modelo.funil;
    const [ajustes, dominios] = await Promise.all([ajustesDoSite(tenantId), dominiosAtivos(tenantId)]);
    if (!funil || !ajustes) return;
    const enderecos = paginasDoFunil({
      site: getPublicSiteUrl(), loja: ajustes.endereco, dominios, caminho: pagina.caminho,
    });
    await registrarPaginasDoModelo(tenantId, enderecos, funil);
  } catch (e) {
    console.error(`[site] jornada ${tenantId}: ${(e as Error).message}`);
  }
}

/**
 * Os buscadores ficam sabendo da mudança depois da resposta, e só em produção. `antes` = a página como estava. Nunca derruba
 * quem chamou.
 */
export function avisarDaMudanca(tenantId: string, antes: PaginaDoEditor, caminho = antes.caminho): void {
  if (!isProduction()) return;
  const falhou = (e: unknown) => console.error(`[site] buscadores ${tenantId}: ${(e as Error).message}`);
  try {
    after(async () => {
      try {
        await avisarBuscadores(tenantId, await dominiosAtivos(tenantId), antes, caminho);
      } catch (e) {
        falhou(e);
      }
    });
  } catch (e) {
    falhou(e);
  }
}

/** O que falta e o que avisar, com o que a loja tem agora: marca, campanhas com link, chats que atendem, páginas e produtos. */
async function conferir(tenantId: string, pagina: PaginaDoEditor) {
  const pronto = modeloPronto(pagina.modelo);
  const trazido = pronto && conteudoNaVersao(pronto, pagina.rascunho, pagina.versaoDoModelo);
  if (!pronto || !trazido) return null;
  const { modelo } = pronto;
  const conteudo = conteudoSeguro(modelo, trazido);
  const [ajustes, campanhas, chats, chatLigado, paginas, redirecionamentos, produtos, produtosDoLink, freteParado] = await Promise.all([
    ajustesDoSite(tenantId),
    campanhasDaLoja(tenantId),
    listarChats(tenantId),
    getChatEnabled(tenantId),
    listarPaginas(tenantId),
    listarRedirecionamentos(tenantId),
    situacaoDosProdutos(tenantId, skusDoModelo(modelo, conteudo)),
    situacaoDosSlugs(tenantId, slugsDosLinks(conteudo)),
    modelo.mostraFrete ? faltaPedidoDeFrete(tenantId) : false,
  ]);
  const marca = lerMarca(ajustes?.marca);
  const base = {
    modelo,
    conteudo,
    escondidas: pagina.escondidas,
    marca,
    grupos: Object.fromEntries(campanhas.flatMap((c) => (c.slug ? [[c.id, c.slug]] : []))),
    chats: chatLigado
      ? chats.filter((c) => c.situacao === "published" && c.versaoPublicada !== null).map((c) => c.publicId)
      : [],
    // Endereço antigo que redireciona também leva a uma página.
    caminhos: [...paginas.map((p) => p.caminho), ...Object.keys(redirecionamentos)],
  };
  return {
    faltasCom: (confirmadas: readonly string[]) => faltaParaPublicar({ ...base, confirmadas }),
    avisos: avisosDaPublicacao(base, {
      // Publicar põe esta página no ar: botão dela para ela mesma funciona.
      paginas: paginas.map((p) => (p.id === pagina.id ? { ...p, situacao: "no_ar" as const } : p)),
      redirecionamentos,
      produtos,
      produtosDoLink,
      whatsapp: marca.whatsapp !== null,
      pagina: pagina.caminho,
      politicas: marca.politicas.map((p) => p.url),
      freteParado,
    }),
  };
}

/** Endereços tentados quando dois artigos têm o mesmo título. */
const TENTATIVAS = 20;

/**
 * O que um artigo grava em `seo` a cada publicação: os minutos de leitura (a lista do blog não lê o texto) e, enquanto
 * ele nunca foi ao ar, o dia. Uma publicação que não terminou não congela a data.
 */
function buscaDoArtigo(pagina: PaginaDoEditor): PaginaDoEditor["busca"] {
  const pronto = modeloPronto(pagina.modelo)!;
  const trazido = conteudoNaVersao(pronto, pagina.rascunho, pagina.versaoDoModelo) ?? pagina.rascunho;
  return {
    ...pagina.busca,
    minutos: minutosDoArtigo(conteudoSeguro(pronto.modelo, trazido)),
    ...(pagina.versao === null ? { publicado_em: new Date().toISOString() } : {}),
  };
}

/**
 * Antes do primeiro publicar de um artigo: grava `busca` e, se o endereço ainda é o de rascunho, troca pelo do título.
 * A página nunca esteve no ar, então não há o que redirecionar. null = `rev` velho.
 */
async function estrearArtigo(
  tenantId: string, pagina: PaginaDoEditor, rev: number, busca: PaginaDoEditor["busca"],
): Promise<{ rev: number; caminho: string } | null> {
  const titulo = pagina.rascunho.titulo;
  const marca = lerMarca((await ajustesDoSite(tenantId))?.marca);
  const slug = ehCaminhoDeRascunho(pagina.caminho) && typeof titulo === "string" ? slugDoTitulo(trocarLoja(titulo, marca)) : "";
  // Endereço antigo, que redireciona ou que continua abrindo, também está tomado: o artigo novo o roubaria.
  const [paginas, antigos] = slug ? await Promise.all([listarPaginas(tenantId), listarEnderecosAntigos(tenantId)]) : [[], null];
  const usados = new Set([...paginas.map((p) => p.caminho), ...Object.keys({ ...antigos?.redirecionamentos, ...antigos?.mantidos })]);

  for (let n = 1, tentativas = 0; tentativas < TENTATIVAS; n++) {
    const caminho = !slug ? pagina.caminho : `/blog/${slug}${n === 1 ? "" : `-${n}`}`;
    if (slug && usados.has(caminho)) continue;
    tentativas++;
    const salvo = await salvarPagina(tenantId, pagina.id, rev, { busca, ...(caminho === pagina.caminho ? {} : { caminho }) });
    if (salvo.ok) return { rev: salvo.rev, caminho };
    if (salvo.motivo === "rev") return null;
    // Tomado por outra aba no meio do caminho: tenta o próximo.
    if (salvo.motivo !== "caminho_em_uso") throw new Error(`endereço do artigo: ${salvo.motivo}`);
  }
  throw new Error("nenhum endereço livre para o artigo");
}

export async function publicarAPagina(o: {
  tenantId: string;
  userId: string | null;
  id: string;
  rev: number;
  confirmar: readonly string[];
  /** Só o "parar" do teste A/B: as opções já estão no ar, e parar nunca trava pelo plano. */
  escolhaDoTeste?: true;
}): Promise<Response> {
  const { tenantId, id } = o;
  const pagina = await paginaDaLoja(tenantId, id);
  if (!pagina) return naoAchou();
  if (pagina.rev !== o.rev) return conflito();
  const fora = o.escolhaDoTeste ? null : await recusaDoModelo(tenantId, pagina.modelo);
  if (fora) return fora;
  const conferida = await conferir(tenantId, pagina);
  if (!conferida) return semModelo();
  const { faltasCom, avisos } = conferida;

  // Só entra em `confirmed` a promessa que estava mesmo esperando.
  const novas = faltasCom(pagina.confirmadas).flatMap((f) => (f.confirmar && o.confirmar.includes(f.confirmar) ? [f.confirmar] : []));
  const confirmadas = [...new Set([...pagina.confirmadas, ...novas])];
  const faltas = faltasCom(confirmadas);
  if (faltas.length) return recusa("Ainda falta preencher.", 422, { motivo: "pendencias", faltas, rev: pagina.rev });

  const loja = await garantirEnderecoDaLoja(tenantId);
  const dominios = await dominiosAtivos(tenantId);
  let rev = pagina.rev;
  let caminho = pagina.caminho;
  if (novas.length) {
    const salvo = await salvarPagina(tenantId, id, rev, { confirmadas });
    if (!salvo.ok) return conflito();
    rev = salvo.rev;
  }
  if (pagina.modelo === "artigo") {
    const busca = buscaDoArtigo(pagina);
    if (pagina.versao === null) {
      const estreia = await estrearArtigo(tenantId, pagina, rev, busca);
      if (!estreia) return conflito();
      ({ rev, caminho } = estreia);
    } else if (busca.minutos !== pagina.busca.minutos) {
      const salvo = await salvarPagina(tenantId, id, rev, { busca });
      if (!salvo.ok) return conflito();
      rev = salvo.rev;
    }
  }

  const publicada = pagina.versao === null ? null : await publicadaDaPagina(tenantId, id);
  const rascunho = { conteudo: pagina.rascunho, escondidas: pagina.escondidas, versaoDoModelo: pagina.versaoDoModelo };
  let versao = pagina.versao ?? 0;
  try {
    if (publicada && mesmaFoto(publicada, rascunho)) {
      if (pagina.situacao === "pausada") {
        const religada = await salvarPagina(tenantId, id, rev, { situacao: "no_ar" });
        if (!religada.ok) return conflito();
        rev = religada.rev;
      } else if ((await paginaDaLoja(tenantId, id))?.rev !== rev) {
        // Outra publicação gravou depois da conferência: o `rev` daqui já não vale.
        return conflito();
      }
    } else {
      const feita = await publicarPagina(tenantId, id, rev, o.userId);
      if (!feita.ok) return feita.motivo === "rev" ? conflito() : naoAchou();
      ({ versao, rev } = feita);
    }
  } finally {
    // Mesmo com erro ou conflito: a gravação pode ter acontecido.
    invalidar(tenantId, [pagina.caminho, caminho]);
  }

  await registrarNoFunil(tenantId, { modelo: pagina.modelo, caminho });
  // Publicar de novo o que já está no ar não muda nada para ninguém.
  if (versao !== pagina.versao || pagina.situacao !== "no_ar") avisarDaMudanca(tenantId, pagina, caminho);
  const url = enderecoPublico({ site: getPublicSiteUrl(), loja, dominios, caminho });
  const mudou = caminho === pagina.caminho ? {} : { caminho };
  return resposta({ rev, versao, url, situacao: "no_ar", avisos, ...mudou } satisfies RespostaDaPublicacao, 200);
}
