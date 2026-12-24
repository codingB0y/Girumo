import "server-only";

import { randomBytes } from "node:crypto";
import { z } from "zod";

import { limiteDaLoja, recusa, resposta } from "@/lib/jornada/painel-api";
import { hasPermission } from "@/lib/permissions";
import { getRouteTenantContext } from "@/lib/route-tenant-context";
import * as store from "@/lib/stores/jornada-anuncios-codigos";
import { getJourneyEnabled } from "@/lib/stores/tenant-settings";

import {
  CODIGOS_POR_LOJA, LIMITE_DA_MENSAGEM, LIMITE_DO_NOME, PLATAFORMAS, type ListaDeCodigos,
} from "./anuncio-codigo";
import { codigoCurto, novaChave } from "./codigo";

/** O que as rotas `app/api/jornada/codigos-de-anuncio` fazem: `ads:manage`, com a Jornada ligada. */

const POR_MINUTO = 120;
const ANUNCIOS_NA_LISTA = 30;
const BUSCA_MAX = 100;
const SORTEIOS = 20;
const NAO_ENCONTRADO = "Não encontrado.";

/** Letras, e não unidades UTF-16: é como o banco conta. O Postgres não aceita o caractere nulo. */
const texto = (max: number) =>
  z.string().transform((v) => v.trim()).refine((v) => [...v].length <= max && !v.includes("\0"), { message: "longo" });
const opcional = (max: number) => texto(max).nullish().transform((v) => v || null);

/** O nome que a plataforma guarda: `journey_spend_save` aceita até 500 letras. */
const NOME_LIDO = 500;

const doAnuncio = {
  plataforma: z.enum(PLATAFORMAS),
  campanha: texto(NOME_LIDO).refine((v) => v.length > 0),
  conjunto: opcional(NOME_LIDO),
  anuncio: opcional(NOME_LIDO),
  anuncioId: z.string().regex(/^[0-9]{1,25}$/).nullish().transform((v) => v ?? null),
};
const cortado = (v: string) => [...v].slice(0, LIMITE_DO_NOME).join("").trimEnd();

/**
 * Nome maior que o da tabela: o escolhido da lista é cortado, porque o gasto casa pelo id; o digitado é recusado,
 * porque é pelo nome que ele casa.
 */
function nomesNoTeto<T extends { campanha: string; conjunto: string | null; anuncio: string | null; anuncioId: string | null }>(
  a: T, ctx: z.RefinementCtx,
): T {
  const longo = [a.campanha, a.conjunto, a.anuncio].some((v) => v !== null && [...v].length > LIMITE_DO_NOME);
  if (!longo) return a;
  if (a.anuncioId === null) {
    ctx.addIssue({ code: "custom", message: "longo" });
    return z.NEVER;
  }
  return { ...a, campanha: cortado(a.campanha), conjunto: a.conjunto && cortado(a.conjunto), anuncio: a.anuncio && cortado(a.anuncio) };
}

const novo = z.strictObject({ ...doAnuncio, mensagem: opcional(LIMITE_DA_MENSAGEM) }).transform(nomesNoTeto);
/** O anúncio troca inteiro (os cinco campos juntos); a mensagem e o arquivo, cada um por si. */
const mudanca = z
  .strictObject({
    anuncioDoCodigo: z.strictObject(doAnuncio).transform(nomesNoTeto).optional(),
    mensagem: texto(LIMITE_DA_MENSAGEM).nullish(),
    arquivado: z.boolean().optional(),
  })
  .refine((c) => c.anuncioDoCodigo !== undefined || c.mensagem !== undefined || c.arquivado !== undefined);

const ERRO_DO_CORPO = "Confira a campanha (até 200 letras) e a mensagem (até 300).";

type Loja = { tenantId: string; userId: string | null };

async function loja(req: Request): Promise<Loja | Response> {
  const ctx = await getRouteTenantContext(req, { allowEngine: false });
  if (!ctx.role) return recusa("Sem permissão para esta ação.", 403);
  if (!(await getJourneyEnabled(ctx.tenantId))) return recusa(NAO_ENCONTRADO, 404);
  if (!hasPermission(ctx.role, "ads:manage")) return recusa("Sem permissão para esta ação.", 403);
  const limitado = await limiteDaLoja("jornada", ctx.tenantId, POR_MINUTO);
  return limitado ?? { tenantId: ctx.tenantId, userId: ctx.authUserId };
}

async function comLoja(req: Request, onde: string, mensagem: string, faz: (l: Loja) => Promise<Response>): Promise<Response> {
  let tenantId = "?";
  try {
    const l = await loja(req);
    if (l instanceof Response) return l;
    tenantId = l.tenantId;
    return await faz(l);
  } catch (e) {
    if (e instanceof Response) return e;
    console.error(`[api/jornada/codigos-de-anuncio ${onde}] ${tenantId}: ${(e as Error).message}`);
    return recusa(mensagem, 500);
  }
}

export function listar(req: Request): Promise<Response> {
  return comLoja(req, "GET", "Não deu para ler os códigos.", async ({ tenantId }) => {
    const busca = (new URL(req.url).searchParams.get("busca") ?? "").trim().slice(0, BUSCA_MAX).replaceAll("\0", "");
    const [codigos, vendas, anuncios] = await Promise.all([
      store.codigosDaLoja(tenantId),
      store.vendasDosCodigos(tenantId, new Date()),
      store.anunciosLidos(tenantId, busca, ANUNCIOS_NA_LISTA),
    ]);
    const corpo: ListaDeCodigos = {
      codigos: codigos.map((c) => ({ ...c, ...(vendas.get(c.code) ?? { vendas30: 0, valor30: 0, vendas90: 0, valor90: 0 }) })),
      anuncios,
    };
    return resposta(corpo, 200);
  });
}

export function criar(req: Request): Promise<Response> {
  return comLoja(req, "POST", "Não deu para criar o código.", async ({ tenantId, userId }) => {
    const lido = novo.safeParse(await req.json().catch(() => null));
    if (!lido.success) return recusa(ERRO_DO_CORPO);
    if ((await store.codigosDaLoja(tenantId)).length >= CODIGOS_POR_LOJA) {
      return recusa(`A loja chegou ao teto de ${CODIGOS_POR_LOJA} códigos. Troque o anúncio de um que não usa mais.`, 409);
    }
    const { plataforma, campanha, conjunto, anuncio, anuncioId, mensagem } = lido.data;
    const dados = { platform: plataforma, campaign: campanha, adset: conjunto, ad: anuncio, ad_id: anuncioId, message: mensagem };
    for (let i = 0; i < SORTEIOS; i++) {
      const codigo = codigoCurto(novaChave((n) => randomBytes(n)));
      if (await store.codigoDeVisitante(tenantId, codigo)) continue;
      if (await store.inserirCodigo(tenantId, codigo, dados, userId)) return resposta({ codigo }, 201);
    }
    throw new Error("sem código livre");
  });
}

export function mudar(req: Request, codigo: string): Promise<Response> {
  return comLoja(req, "PATCH", "Não deu para salvar.", async ({ tenantId }) => {
    const lido = mudanca.safeParse(await req.json().catch(() => null));
    if (!lido.success) return recusa(ERRO_DO_CORPO);
    const atual = await store.codigoDoAnuncio(tenantId, codigo);
    if (!atual) return recusa(NAO_ENCONTRADO, 404);
    const { anuncioDoCodigo: a, mensagem, arquivado } = lido.data;
    await store.mudarCodigo(tenantId, codigo, {
      ...(a && { platform: a.plataforma, campaign: a.campanha, adset: a.conjunto, ad: a.anuncio, ad_id: a.anuncioId }),
      ...(mensagem !== undefined && { message: mensagem || null }),
      ...(arquivado !== undefined && { archived_at: arquivado ? (atual.archived_at ?? new Date().toISOString()) : null }),
    });
    // O anúncio do código mudou: as vendas dele voltam para a fila do crédito.
    if (a) await store.recreditarDoCodigo(tenantId, codigo);
    return resposta({ ok: true }, 200);
  });
}
