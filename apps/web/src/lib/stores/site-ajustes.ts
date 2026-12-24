import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * Dados da loja para as páginas prontas (`site_settings`, M1 da Jornada). Service-role passa por cima do RLS: o
 * filtro `tenant_id` é a proteção real. A única leitura sem loja é `ajustesPorEndereco`, a entrada pública por
 * `/s/<endereço>`: o endereço é único no banco, e o `tenantId` da linha vale dali em diante.
 */

const TABELA = "site_settings";
const COLUNAS = "tenant_id, slug, brand, menu, tracking, updated_at";
const ENDERECO_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export type AjustesDoSite = {
  tenantId: string;
  /** O `<loja>` de `/s/<loja>/<caminho>`. */
  endereco: string;
  /** Como está no banco: quem lê passa pelo esquema de `Marca` (`lib/modelos/tipos.ts`, M2). */
  marca: Record<string, unknown>;
  menu: unknown[];
  /** Só ids públicos: o banco recusa qualquer outra chave. */
  rastreio: { pixel: string | null; ga4: string | null };
  atualizadoEm: string;
};

export type MudancaDosAjustes = {
  endereco?: string;
  marca?: Record<string, unknown>;
  menu?: unknown[];
  rastreio?: { pixel: string | null; ga4: string | null };
  /** Trava de quem edita: o `atualizadoEm` lido, ou `null` se a loja não tinha linha. Sem a chave, grava por cima. */
  seAtualizadoEm?: string | null;
};

export type ResultadoDosAjustes =
  | { ok: true }
  | { ok: false; motivo: "sem_endereco" | "endereco_invalido" | "endereco_em_uso" | "mudou" };

type Linha = {
  tenant_id: string;
  slug: string;
  brand: Record<string, unknown>;
  menu: unknown[];
  tracking: { pixel?: string | null; ga4?: string | null };
  updated_at: string;
};

function paraAjustes(l: Linha): AjustesDoSite {
  return {
    tenantId: l.tenant_id,
    endereco: l.slug,
    marca: l.brand,
    menu: l.menu,
    rastreio: { pixel: l.tracking.pixel ?? null, ga4: l.tracking.ga4 ?? null },
    atualizadoEm: l.updated_at,
  };
}

const enderecoValido = (e: string) => e.length >= 3 && e.length <= 40 && ENDERECO_RE.test(e);

export async function ajustesDoSite(tenantId: string): Promise<AjustesDoSite | null> {
  const { data, error } = await getSupabaseAdmin().from(TABELA).select(COLUNAS).eq("tenant_id", tenantId).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? paraAjustes(data as Linha) : null;
}

/** Não olha `site_enabled`: quem serve a página confere a liberação (`getSiteEnabled`). */
export async function ajustesPorEndereco(endereco: string): Promise<AjustesDoSite | null> {
  if (!enderecoValido(endereco)) return null;
  const { data, error } = await getSupabaseAdmin().from(TABELA).select(COLUNAS).eq("slug", endereco).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? paraAjustes(data as Linha) : null;
}

/**
 * Só insere: diferente de `salvarAjustesDoSite`, nunca troca o endereço de uma linha que outra aba acabou de criar
 * (o `<loja>` já pode estar num anúncio).
 */
export async function criarAjustesDoSite(tenantId: string, endereco: string): Promise<"criado" | "ja_existe" | "endereco_em_uso"> {
  const { error } = await getSupabaseAdmin().from(TABELA).insert({ tenant_id: tenantId, slug: endereco });
  if (!error) return "criado";
  if (error.message.includes("site_settings_slug_key")) return "endereco_em_uso";
  if (error.message.includes("site_settings_pkey")) return "ja_existe";
  throw new Error(error.message);
}

/** Muda só o que veio. Na primeira vez da loja a linha é criada, e aí o endereço é obrigatório. */
export async function salvarAjustesDoSite(tenantId: string, m: MudancaDosAjustes): Promise<ResultadoDosAjustes> {
  if (m.endereco !== undefined && !enderecoValido(m.endereco)) return { ok: false, motivo: "endereco_invalido" };
  const campos: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (m.endereco !== undefined) campos.slug = m.endereco;
  if (m.marca !== undefined) campos.brand = m.marca;
  if (m.menu !== undefined) campos.menu = m.menu;
  if (m.rastreio !== undefined) campos.tracking = m.rastreio;

  const lida = m.seAtualizadoEm;
  // Duas voltas: se outra aba criar a linha entre o UPDATE e o INSERT, a segunda acha a linha.
  for (let volta = 0; volta < 2; volta++) {
    if (lida !== null) {
      let mudanca = getSupabaseAdmin().from(TABELA).update(campos).eq("tenant_id", tenantId);
      if (lida !== undefined) mudanca = mudanca.eq("updated_at", lida);
      const mudou = await mudanca.select("tenant_id");
      if (mudou.error) {
        if (mudou.error.message.includes("site_settings_slug_key")) return { ok: false, motivo: "endereco_em_uso" };
        throw new Error(mudou.error.message);
      }
      if ((mudou.data ?? []).length > 0) return { ok: true };
      if (lida !== undefined) return { ok: false, motivo: "mudou" };
    }
    if (m.endereco === undefined) return { ok: false, motivo: "sem_endereco" };

    const { error } = await getSupabaseAdmin().from(TABELA).insert({ tenant_id: tenantId, ...campos });
    if (!error) return { ok: true };
    if (error.message.includes("site_settings_slug_key")) return { ok: false, motivo: "endereco_em_uso" };
    if (!error.message.includes("site_settings_pkey")) throw new Error(error.message);
    if (lida === null) return { ok: false, motivo: "mudou" };
  }
  throw new Error("site_settings: a linha da loja não apareceu depois de criada");
}
