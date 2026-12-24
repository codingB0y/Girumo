// apps/web/src/lib/modelos/painel-api.ts
import "server-only";

import { resposta } from "@/lib/bio/painel-api";
import type { CampanhaDoPainel } from "@/lib/bio/painel-api";
import type { FunilPronto } from "@/lib/jornada/tipos";
import { getRouteTenantContext } from "@/lib/route-tenant-context";
import type { PaginaDoEditor, SituacaoDaPagina } from "@/lib/stores/site-paginas";
import { getSiteEnabled } from "@/lib/stores/tenant-settings";

import type { FormDaLoja, Rastreio, Sugestoes } from "./dados-da-loja";
import type { Conteudo, IdDoModelo, Marca } from "./tipos";

/**
 * O que as rotas de `app/api/site` repartem (API_CONTRACTS.md, "Páginas-modelo: galeria e editor").
 * O painel importa daqui só os tipos, com `import type`: o `server-only` não vai junto.
 */

export type ModeloDaGaleria = { id: IdDoModelo; nome: string; descricao: string; funil: FunilPronto };
export type PaginaDaLista = {
  id: string;
  caminho: string;
  nome: string;
  modelo: string;
  situacao: SituacaoDaPagina;
  atualizadaEm: string;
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
  paginas: { caminho: string; nome: string }[];
};

/** Corpo de `PATCH /api/site/paginas/[id]`. */
export type CorpoDoPatchSite = { rev: number; rascunho: Conteudo; escondidas: string[] };

export type ErroDoSite = { error: string; campo?: string; motivo?: "rev"; ligado?: true };

export function recusa(error: string, status: number, extra: Omit<ErroDoSite, "error"> = {}): Response {
  return resposta({ error, ...extra } satisfies ErroDoSite, status);
}

export const naoAchou = (): Response => recusa("Não encontrado.", 404);

/**
 * Sessão, loja e liberação das páginas prontas. A vendedora para no guard de módulo do `getTenantContext`
 * (`/api/site` não está em `lib/auth/modulos.ts`). Loja com `site_enabled` desligado recebe 404.
 */
export async function lojaDoSite(req: Request): Promise<{ tenantId: string } | Response> {
  try {
    const { tenantId } = await getRouteTenantContext(req, { allowEngine: false });
    return (await getSiteEnabled(tenantId)) ? { tenantId } : naoAchou();
  } catch (e) {
    if (e instanceof Response) return e;
    console.error(`[api/site] sessão: ${(e as Error).message}`);
    return recusa("Não deu pra abrir as páginas.", 500);
  }
}
