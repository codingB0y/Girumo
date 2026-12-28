// apps/web/src/lib/modelos/painel-api.ts
import "server-only";

import type { z } from "zod";

import { limiteDaLoja, resposta } from "@/lib/bio/painel-api";
import type { CampanhaDoPainel } from "@/lib/bio/painel-api";
import { textoAte } from "@/lib/chat/api-publica";
import type { TamanhoQueFalta } from "@/lib/billing/fora-do-plano-texto";
import type { FunilPronto } from "@/lib/jornada/tipos";
import { getRouteTenantContext } from "@/lib/route-tenant-context";
import type { FotoPublicada, PaginaDoEditor, SituacaoDaPagina } from "@/lib/stores/site-paginas";
import { getSiteEnabled } from "@/lib/stores/tenant-settings";

import type { MotivoIgnorado } from "@/lib/yampi/brinde";

import type { Aviso } from "./avisos";
import { UUID_RE } from "./campos";
import type { FormDaLoja, Rastreio, Sugestoes } from "./dados-da-loja";
import type { BlogDaLoja } from "./leitura";
import type { Falta } from "./publicar";
import type { Avaliacao, LadoDoTeste } from "./teste-ab/avaliar";
import type { BrindeNaPagina, Conteudo, IdDoModelo, LojaNoAr, Marca } from "./tipos";

/**
 * O que as rotas de `app/api/site` repartem (API_CONTRACTS.md, "Páginas-modelo: galeria e editor").
 * O painel importa daqui só os tipos, com `import type`: o `server-only` não vai junto.
 */

export type ModeloDaGaleria = {
  id: IdDoModelo;
  nome: string;
  descricao: string;
  funil: FunilPronto;
  /** Só quando o plano da loja não dá este modelo. */
  foraDoPlano?: TamanhoQueFalta;
};
export type PaginaDaLista = {
  id: string;
  caminho: string;
  nome: string;
  modelo: string;
  situacao: SituacaoDaPagina;
  atualizadaEm: string;
  foraDoGoogle?: true;
};
/** Corpo de `GET /api/site`. */
export type RespostaDoSite = { modelos: ModeloDaGaleria[]; paginas: PaginaDaLista[]; marca: Marca };

/** Corpo de `GET /api/site/loja`. `atualizadoEm` é `null` enquanto a loja nunca salvou; `modelos`, os das páginas dela. */
export type RespostaDaLoja = { marca: Marca; rastreio: Rastreio; atualizadoEm: string | null; sugestoes: Sugestoes; modelos: string[] };
/** Corpo de `PUT /api/site/loja`. */
export type CorpoDoPutDaLoja = { atualizadoEm: string | null; form: FormDaLoja };
/** `naoSalvos`: campos com erro, que ficaram como estavam. */
export type RespostaDoPutDaLoja = Omit<RespostaDaLoja, "sugestoes" | "modelos"> & { naoSalvos: string[] };

/** Corpo de `GET /api/site/paginas/[id]`. */
export type RespostaDoEditor = {
  pagina: PaginaDoEditor;
  marca: Marca;
  /** O `<loja>` de `/s/<loja>/…`; `null` enquanto a loja não escolheu. */
  endereco: string | null;
  campanhas: CampanhaDoPainel[];
  /** `id` é o público do chat. */
  chats: { id: string; nome: string }[];
  paginas: { caminho: string; nome: string; modelo: string; situacao: SituacaoDaPagina }[];
  /** Endereço antigo → novo. */
  redirecionamentos: Record<string, string>;
  /** O que está publicado (no ar ou pausado); `null` = nunca publicada. */
  publicada: FotoPublicada | null;
  /** Hostname do domínio de links ativo, sem esquema. */
  dominio: string | null;
  /** O domínio do site ativo: quando existe, é o endereço que a loja mostra. */
  dominioDoSite: string | null;
  /** Só nas páginas do blog: a moldura no ar e os artigos, para a prévia mostrar o que a visita vai ver. */
  blog?: BlogDaLoja;
  /** Só onde a página lista as prateleiras da Loja: o que está publicado nela. */
  loja?: LojaNoAr;
  /** Só nos modelos que mostram o brinde: o que a página no ar mostra agora. */
  brinde?: BrindeNaPagina | null;
  /** Só quando o plano não dá o modelo desta página: publicar e voltar versão são recusados. */
  foraDoPlano?: TamanhoQueFalta;
  /** Nos mesmos modelos, sem brinde: por que a regra da Yampi não vale. Só o motivo, nunca os campos dela. */
  brindeRecusado?: MotivoIgnorado;
};

/** Corpo de `PATCH /api/site/paginas/[id]`. */
export type CorpoDoPatchSite = { rev: number; rascunho: Conteudo; escondidas: string[] };

export type ErroDoSite = {
  error: string;
  campo?: string;
  motivo?: "rev" | "pendencias" | "caminho";
  ligado?: true;
  /** Só em `pendencias`. */
  faltas?: Falta[];
  /** Só em `caminho`: um endereço livre parecido. */
  sugestao?: string | null;
  /** Só em `pendencias`: o `rev` da página agora (voltar versão troca o rascunho antes de recusar). */
  rev?: number;
};

/**
 * Corpo de `POST …/publicar` e `POST …/versoes/[versao]`. `avisos` não travam: a página já está no ar. `caminho` só
 * quando o publicar mudou o endereço (o primeiro de um artigo).
 */
export type RespostaDaPublicacao = { rev: number; versao: number; url: string; situacao: "no_ar"; avisos: Aviso[]; caminho?: string };
/** Corpo de `POST …/situacao`. */
export type RespostaDaSituacao = { rev: number; situacao: "no_ar" | "pausada" };
/** Corpo de `PUT …/endereco`. `url` é `null` enquanto a página nunca foi publicada. */
/** `dominioDoSite` só vem com o site da loja na frente: é o do caminho novo. */
export type RespostaDoEndereco = { rev: number; caminho: string; url: string | null; dominioDoSite?: string | null };
/** Corpo de `PUT …/busca`. */
export type RespostaDaBusca = { rev: number };
/** Corpo de `GET …/versoes`. `atual` é a versão publicada. */
export type RespostaDasVersoes = { versoes: { versao: number; publicadaEm: string }[]; atual: number | null };

export function recusa(error: string, status: number, extra: Omit<ErroDoSite, "error"> = {}): Response {
  return resposta({ error, ...extra } satisfies ErroDoSite, status);
}

export const naoAchou = (): Response => recusa("Não encontrado.", 404);
export const conflito = (): Response => recusa("Outra pessoa salvou antes.", 409, { motivo: "rev" });
export const semModelo = (): Response => recusa("O modelo desta página não está mais disponível.", 409);

/**
 * Sessão, loja e liberação das páginas prontas. A vendedora para no guard de módulo do `getTenantContext`
 * (`/api/site` não está em `lib/auth/modulos.ts`). Loja com `site_enabled` desligado recebe 404.
 * `autor` é quem publica ou testa: na troca, o admin da Girumo.
 */
export async function lojaDoSite(req: Request): Promise<{ tenantId: string; autor: string | null } | Response> {
  try {
    const { tenantId, actorUserId } = await getRouteTenantContext(req, { allowEngine: false });
    return (await getSiteEnabled(tenantId)) ? { tenantId, autor: actorUserId } : naoAchou();
  } catch (e) {
    if (e instanceof Response) return e;
    console.error(`[api/site] sessão: ${(e as Error).message}`);
    return recusa("Não deu pra abrir as páginas.", 500);
  }
}

/** Publicar, pausar, endereço, busca e versões dividem um balde por loja. */
const ESCRITAS_POR_MINUTO = 30;
/** `site_pages.rev` é integer e a store grava `rev + 1`: acima disso o Postgres daria 22003 (500). */
export const REV_MAX = 2147483646;

function lerJson(bruto: string): unknown {
  try {
    return JSON.parse(bruto);
  } catch {
    return undefined;
  }
}

/** Liberação, id, limite e corpo, nesta ordem. A loja vem sempre da sessão. */
export async function pedidoDeEscrita<T>(
  req: Request,
  id: string,
  corpo: z.ZodType<T>,
  max: number,
): Promise<{ tenantId: string; autor: string | null; corpo: T } | Response> {
  const loja = await lojaDoSite(req);
  if (loja instanceof Response) return loja;
  if (!UUID_RE.test(id)) return naoAchou();
  const limitado = await limiteDaLoja("site-publicar", loja.tenantId, ESCRITAS_POR_MINUTO);
  if (limitado) return limitado;
  const bruto = await textoAte(req, max);
  if (bruto === null) return recusa("Pedido grande demais.", 413);
  const lido = corpo.safeParse(lerJson(bruto));
  if (!lido.success) return recusa("Pedido inválido.", 400, { campo: lido.error.issues[0]?.path.join(".") || undefined });
  return { ...loja, corpo: lido.data };
}

export type CampoParaTestar = { campo: string; nome: string; nomeDaParte: string; max: number; publicada: string };
export type MotivoDaParada = "escolhida" | "campo_mudou" | "parte_escondida" | "pausada";
export type TesteNoPainel = {
  id: string;
  campo: string;
  nomeDoCampo: string;
  /** `[0]` é a que estava publicada quando o teste começou. */
  opcoes: string[];
  situacao: "rodando" | "parado";
  iniciadoEm: string;
  terminadoEm: string | null;
  vencedorEscolhido: number | null;
  motivoDaParada: MotivoDaParada | null;
  /** `fora` = quem viu duas opções e saiu da conta. null = não deu para calcular agora. */
  resultado: { opcoes: LadoDoTeste[]; fora: number; veredito: Avaliacao } | null;
};
/** Corpo de `GET /api/site/paginas/[id]/teste`. `motivo` = por que não dá para começar um teste agora. */
export type RespostaDoTeste = {
  motivo: string | null;
  jornadaLigada: boolean;
  campos: CampoParaTestar[];
  /** O que está rodando ou o último parado. */
  teste: TesteNoPainel | null;
};
/** Corpo de `POST …/teste`. */
export type RespostaDoInicio = { id: string };
/** Corpo de `POST …/teste/parar`. */
export type RespostaDaParada = { opcao: number };
