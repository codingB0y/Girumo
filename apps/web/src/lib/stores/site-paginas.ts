import "server-only";

import type { PaginaComConteudo } from "@/lib/produtos/uso";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { semTabelaDeTeste, TESTE_DA_PAGINA, testeNoAr, type TesteNoAr } from "./site-testes";

/**
 * Páginas prontas da loja (`site_pages`, `site_page_versions`, `site_redirects`; M1 da Jornada). Service-role passa
 * por cima do RLS: o filtro `tenant_id` é a proteção real, e toda query leva o seu. Nada aqui olha `site_enabled`:
 * quem confere a liberação é a rota (`getSiteEnabled`).
 */

const PAGINAS = "site_pages";
const VERSOES = "site_page_versions";
const REDIRECIONAMENTOS = "site_redirects";
const COLUNAS_DA_LISTA = "id, path, name, model, status, published_version, published_at, rev, created_at, updated_at, seo";
const COLUNAS_DO_EDITOR = `${COLUNAS_DA_LISTA}, model_version, draft, hidden, confirmed`;
const POR_LEITURA = 1000;

export type SituacaoDaPagina = "rascunho" | "no_ar" | "pausada";

/** Como está no banco: quem lê passa pelo esquema do modelo (`lib/modelos/campos.ts`, M2). */
type Conteudo = Record<string, unknown>;

export type ResumoDaPagina = {
  id: string;
  caminho: string;
  nome: string;
  modelo: string;
  situacao: SituacaoDaPagina;
  versao: number | null;
  publicadaEm: string | null;
  rev: number;
  criadaEm: string;
  atualizadaEm: string;
  /** A loja desligou "Aparecer no Google"; ausente = aparece. */
  foraDoGoogle?: true;
};

export type PaginaDoEditor = ResumoDaPagina & {
  versaoDoModelo: number;
  rascunho: Conteudo;
  /** Partes escondidas no rascunho. As que valem no ar estão na versão publicada. */
  escondidas: string[];
  /** Promessas que a loja disse serem verdade. */
  confirmadas: string[];
  busca: Conteudo;
};

/** O que `site_publish` congelou: conteúdo, partes escondidas e a versão do modelo daquele dia. */
export type FotoPublicada = { conteudo: Conteudo; escondidas: string[]; versaoDoModelo: number };

export type PaginaNoAr = {
  id: string;
  caminho: string;
  modelo: string;
  versao: number;
  publicada: FotoPublicada;
  /** Quando a versão no ar foi publicada. */
  publicadaEm: string | null;
  busca: Conteudo;
  /** O teste A/B rodando nesta página; null = nenhum. */
  teste: TesteNoAr | null;
};

export type MotivoDoCaminho = "caminho_em_uso" | "caminho_reservado" | "caminho_invalido";

type LinhaDaLista = {
  id: string;
  path: string;
  name: string;
  model: string;
  status: SituacaoDaPagina;
  published_version: number | null;
  published_at: string | null;
  rev: number;
  created_at: string;
  updated_at: string;
  seo: Conteudo | null;
};
type LinhaDoEditor = LinhaDaLista & {
  model_version: number;
  draft: Conteudo;
  hidden: string[];
  confirmed: string[];
  seo: Conteudo;
};
type LinhaDoConteudo = {
  id: string; path: string; name: string; model: string; status: SituacaoDaPagina;
  draft: Conteudo; published: LinhaDaFoto | null; hidden: string[] | null;
};
type LinhaDaFoto = { conteudo: Conteudo; escondidas: string[]; versao_do_modelo: number };

function paraResumo(l: LinhaDaLista): ResumoDaPagina {
  return {
    id: l.id,
    caminho: l.path,
    nome: l.name,
    modelo: l.model,
    situacao: l.status,
    versao: l.published_version,
    publicadaEm: l.published_at,
    rev: l.rev,
    criadaEm: l.created_at,
    atualizadaEm: l.updated_at,
    ...(podeIndexar(l.seo ?? {}) ? {} : { foraDoGoogle: true as const }),
  };
}

const paraFoto = (f: LinhaDaFoto): FotoPublicada => ({
  conteudo: f.conteudo,
  escondidas: f.escondidas,
  versaoDoModelo: f.versao_do_modelo,
});

/** A regra do endereço mora no banco (CHECK e unique de `site_pages`); aqui só vira motivo. */
function motivoDoCaminho(mensagem: string): MotivoDoCaminho | null {
  if (mensagem.includes("site_pages_tenant_path_key")) return "caminho_em_uso";
  if (mensagem.includes("site_pages_path_reservado")) return "caminho_reservado";
  if (mensagem.includes("site_pages_path_formato")) return "caminho_invalido";
  return null;
}

export async function listarPaginas(tenantId: string): Promise<ResumoDaPagina[]> {
  const paginas: ResumoDaPagina[] = [];
  for (let de = 0; ; de += POR_LEITURA) {
    const { data, error } = await getSupabaseAdmin()
      .from(PAGINAS)
      .select(COLUNAS_DA_LISTA)
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: false })
      .order("path")
      .range(de, de + POR_LEITURA - 1);
    if (error) throw new Error(error.message);
    const linhas = (data ?? []) as LinhaDaLista[];
    paginas.push(...linhas.map(paraResumo));
    if (linhas.length < POR_LEITURA) return paginas;
  }
}

/** O conteúdo de todas as páginas da loja, para saber onde cada produto aparece (M8). */
export async function listarConteudoDasPaginas(tenantId: string): Promise<PaginaComConteudo[]> {
  const paginas: PaginaComConteudo[] = [];
  for (let de = 0; ; de += POR_LEITURA) {
    const { data, error } = await getSupabaseAdmin()
      .from(PAGINAS)
      .select("id, path, name, model, status, draft, published, hidden")
      .eq("tenant_id", tenantId)
      .order("path")
      .order("id")
      .range(de, de + POR_LEITURA - 1);
    if (error) throw new Error(error.message);
    const linhas = (data ?? []) as unknown as LinhaDoConteudo[];
    paginas.push(
      ...linhas.map((l) => ({
        id: l.id,
        nome: l.name,
        caminho: l.path,
        modelo: l.model,
        situacao: l.status,
        rascunho: l.draft,
        publicada: l.published ? paraFoto(l.published) : null,
        escondidas: l.hidden ?? [],
      })),
    );
    if (linhas.length < POR_LEITURA) return paginas;
  }
}

/** A página inteira para o editor. `null` = não existe ou é de outra loja. */
export async function paginaDaLoja(tenantId: string, id: string): Promise<PaginaDoEditor | null> {
  const { data, error } = await getSupabaseAdmin()
    .from(PAGINAS)
    .select(COLUNAS_DO_EDITOR)
    .eq("tenant_id", tenantId)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const l = data as LinhaDoEditor;
  return {
    ...paraResumo(l),
    versaoDoModelo: l.model_version,
    rascunho: l.draft,
    escondidas: l.hidden,
    confirmadas: l.confirmed,
    busca: l.seo,
  };
}

/**
 * As páginas no ar da loja cujo conteúdo publicado cita `trecho` (o id de um chat). É um filtro grosso, para não trazer
 * todas as páginas: quem lê confere o campo.
 */
export async function paginasNoArDaLoja(
  tenantId: string,
  trecho: string,
): Promise<{ modelo: string; conteudo: Conteudo; escondidas: string[] }[]> {
  const paginas: { modelo: string; conteudo: Conteudo; escondidas: string[] }[] = [];
  for (let de = 0; ; de += POR_LEITURA) {
    const { data, error } = await getSupabaseAdmin()
      .from(PAGINAS)
      .select("id, model, published")
      .eq("tenant_id", tenantId)
      .eq("status", "no_ar")
      .like("published->>conteudo", `%${trecho}%`)
      .order("id")
      .range(de, de + POR_LEITURA - 1);
    if (error) throw new Error(error.message);
    const linhas = (data ?? []) as { model: string; published: LinhaDaFoto }[];
    paginas.push(...linhas.map((l) => ({ modelo: l.model, conteudo: l.published.conteudo, escondidas: l.published.escondidas })));
    if (linhas.length < POR_LEITURA) return paginas;
  }
}

/** O que a visita vê neste caminho exato. Rascunho e página pausada não saem daqui. */
export async function paginaNoAr(tenantId: string, caminho: string): Promise<PaginaNoAr | null> {
  const consulta = (colunas: string) =>
    getSupabaseAdmin().from(PAGINAS).select(colunas).eq("tenant_id", tenantId).eq("path", caminho).eq("status", "no_ar");
  // O teste vem junto: sem teste rodando, a página não faz nenhuma consulta a mais.
  const colunas = "id, path, model, published, published_version, published_at, seo";
  let lida = await consulta(`${colunas}, ${TESTE_DA_PAGINA}`)
    .eq("site_tests.tenant_id", tenantId)
    .eq("site_tests.status", "rodando")
    .maybeSingle();
  if (lida.error && semTabelaDeTeste(lida.error.code)) lida = await consulta(colunas).maybeSingle();
  if (lida.error) throw new Error(lida.error.message);
  if (!lida.data) return null;
  const l = lida.data as unknown as {
    id: string; path: string; model: string; published: LinhaDaFoto; published_version: number; published_at: string | null; seo: Conteudo; site_tests?: unknown;
  };
  const publicada = paraFoto(l.published);
  return {
    id: l.id, caminho: l.path, modelo: l.model, versao: l.published_version, publicada, publicadaEm: l.published_at, busca: l.seo,
    teste: testeNoAr(l.site_tests, publicada.escondidas),
  };
}

/** Os campos do cartão do artigo: o texto dele nunca é lido para montar a lista. */
const CAMPOS_DO_RESUMO = ["titulo", "texto", "categoria", "autor", "autor_foto", "data", "capa"] as const;
const COLUNAS_DO_RESUMO = [
  "path", "published_at", "seo", "versao_do_modelo:published->versao_do_modelo",
  ...CAMPOS_DO_RESUMO.map((c) => `${c}:published->conteudo->${c}`),
].join(", ");

/** Os artigos no ar da loja, para a lista do blog e o "continue lendo". */
export async function artigosNoAr(
  tenantId: string,
): Promise<{ caminho: string; campos: Conteudo; versaoDoModelo: number; publicadaEm: string | null; busca: Conteudo }[]> {
  const artigos: { caminho: string; campos: Conteudo; versaoDoModelo: number; publicadaEm: string | null; busca: Conteudo }[] = [];
  for (let de = 0; ; de += POR_LEITURA) {
    const { data, error } = await getSupabaseAdmin()
      .from(PAGINAS)
      .select(COLUNAS_DO_RESUMO)
      .eq("tenant_id", tenantId)
      .eq("model", "artigo")
      .eq("status", "no_ar")
      .order("path")
      .range(de, de + POR_LEITURA - 1);
    if (error) throw new Error(error.message);
    const linhas = (data ?? []) as unknown as ({ path: string; published_at: string | null; seo: Conteudo; versao_do_modelo: number } & Conteudo)[];
    artigos.push(...linhas.map((l) => ({
      caminho: l.path,
      campos: Object.fromEntries(CAMPOS_DO_RESUMO.map((c) => [c, l[c]])),
      versaoDoModelo: l.versao_do_modelo,
      publicadaEm: l.published_at,
      busca: l.seo,
    })));
    if (linhas.length < POR_LEITURA) return artigos;
  }
}

/** A página do blog que está no ar, de onde sai a moldura de cada artigo. */
export async function blogNoAr(tenantId: string): Promise<FotoPublicada | null> {
  const { data, error } = await getSupabaseAdmin()
    .from(PAGINAS)
    .select("published")
    .eq("tenant_id", tenantId)
    .eq("model", "blog")
    .eq("status", "no_ar")
    .order("path")
    .limit(1);
  if (error) throw new Error(error.message);
  const foto = ((data ?? []) as { published: LinhaDaFoto }[])[0]?.published;
  return foto ? paraFoto(foto) : null;
}

/** Os campos das prateleiras da Loja: o resto da página nunca é lido para listá-las. */
const CAMPOS_DAS_PRATELEIRAS = ["destaque_bolha", "destaque_menu", "destaque_titulo", "destaque_produtos", "prateleiras"] as const;
const COLUNAS_DAS_PRATELEIRAS = [
  "path", "escondidas:published->escondidas", "versao_do_modelo:published->versao_do_modelo",
  ...CAMPOS_DAS_PRATELEIRAS.map((c) => `${c}:published->conteudo->${c}`),
].join(", ");

/** A Loja no ar (a primeira pelo caminho, como o blog), para quem lista as prateleiras dela. */
export async function lojaNoAr(tenantId: string): Promise<{ caminho: string; conteudo: Conteudo; escondidas: string[]; versaoDoModelo: number } | null> {
  const { data, error } = await getSupabaseAdmin()
    .from(PAGINAS)
    .select(COLUNAS_DAS_PRATELEIRAS)
    .eq("tenant_id", tenantId)
    .eq("model", "loja")
    .eq("status", "no_ar")
    .order("path")
    .limit(1);
  if (error) throw new Error(error.message);
  const l = ((data ?? []) as unknown as (Conteudo & { path: string; escondidas: string[] | null; versao_do_modelo: number })[])[0];
  if (!l) return null;
  const conteudo = Object.fromEntries(CAMPOS_DAS_PRATELEIRAS.flatMap((c) => (l[c] === null || l[c] === undefined ? [] : [[c, l[c]]])));
  return { caminho: l.path, conteudo, escondidas: l.escondidas ?? [], versaoDoModelo: l.versao_do_modelo };
}

/** As páginas no ar que a loja deixa ir para a busca, para o `sitemap.xml`. `seo.indexar` ausente vale sim. */
export async function paginasParaABusca(tenantId: string): Promise<{ caminho: string; publicadaEm: string | null }[]> {
  const paginas: { caminho: string; publicadaEm: string | null }[] = [];
  for (let de = 0; ; de += POR_LEITURA) {
    const { data, error } = await getSupabaseAdmin()
      .from(PAGINAS)
      .select("path, published_at, seo")
      .eq("tenant_id", tenantId)
      .eq("status", "no_ar")
      .order("path")
      .range(de, de + POR_LEITURA - 1);
    if (error) throw new Error(error.message);
    const linhas = (data ?? []) as { path: string; published_at: string | null; seo: Conteudo }[];
    paginas.push(...linhas.filter((l) => podeIndexar(l.seo)).map((l) => ({ caminho: l.path, publicadaEm: l.published_at })));
    if (linhas.length < POR_LEITURA) return paginas;
  }
}

/** `site_pages.seo.indexar`: só o `false` escrito tira a página da busca. */
export const podeIndexar = (busca: Record<string, unknown>): boolean => busca.indexar !== false;

export async function criarPagina(
  tenantId: string,
  n: { caminho: string; nome: string; modelo: string; versaoDoModelo: number; rascunho: Conteudo },
): Promise<{ ok: true; id: string } | { ok: false; motivo: MotivoDoCaminho }> {
  const { data, error } = await getSupabaseAdmin()
    .from(PAGINAS)
    .insert({
      tenant_id: tenantId,
      path: n.caminho,
      name: n.nome,
      model: n.modelo,
      model_version: n.versaoDoModelo,
      draft: n.rascunho,
    })
    .select("id")
    .single();
  if (error) {
    const motivo = motivoDoCaminho(error.message);
    if (motivo) return { ok: false, motivo };
    throw new Error(error.message);
  }
  return { ok: true, id: (data as { id: string }).id };
}

export type MudancaDaPagina = {
  caminho?: string;
  nome?: string;
  rascunho?: Conteudo;
  versaoDoModelo?: number;
  escondidas?: string[];
  confirmadas?: string[];
  busca?: Conteudo;
  /** Só em página já publicada. Pôr no ar conteúdo novo é `publicarPagina`. */
  situacao?: "no_ar" | "pausada";
};

/**
 * Trava otimista: o `UPDATE` leva `rev=eq.<lido>` e grava `rev + 1`. Nenhuma linha = `rev` (outra pessoa salvou, a
 * página sumiu, ou é situação em página nunca publicada). `caminho`, `nome`, `busca` e `situacao` valem na hora; o
 * resto, só ao publicar. Mudar o caminho de página no ar pede `gravarRedirecionamento` ANTES: se ele falhar (teto), o
 * endereço velho continua servindo.
 */
export async function salvarPagina(
  tenantId: string,
  id: string,
  rev: number,
  m: MudancaDaPagina,
): Promise<{ ok: true; rev: number } | { ok: false; motivo: "rev" | MotivoDoCaminho }> {
  const campos: Record<string, unknown> = { rev: rev + 1, updated_at: new Date().toISOString() };
  if (m.caminho !== undefined) campos.path = m.caminho;
  if (m.nome !== undefined) campos.name = m.nome;
  if (m.rascunho !== undefined) campos.draft = m.rascunho;
  if (m.versaoDoModelo !== undefined) campos.model_version = m.versaoDoModelo;
  if (m.escondidas !== undefined) campos.hidden = m.escondidas;
  if (m.confirmadas !== undefined) campos.confirmed = m.confirmadas;
  if (m.busca !== undefined) campos.seo = m.busca;
  if (m.situacao !== undefined) campos.status = m.situacao;
  let q = getSupabaseAdmin().from(PAGINAS).update(campos).eq("tenant_id", tenantId).eq("id", id).eq("rev", rev);
  if (m.situacao !== undefined) q = q.not("published_version", "is", null);
  const { data, error } = await q.select("rev").maybeSingle();
  if (error) {
    const motivo = motivoDoCaminho(error.message);
    if (motivo) return { ok: false, motivo };
    throw new Error(error.message);
  }
  return data ? { ok: true, rev: (data as { rev: number }).rev } : { ok: false, motivo: "rev" };
}

/**
 * Publica o rascunho salvo. O `rev` é conferido dentro da RPC, sob a trava da linha. O que falta para publicar (foto
 * de exemplo, promessa sem confirmar) é conferido antes, por quem chama (M5b).
 */
export async function publicarPagina(
  tenantId: string,
  id: string,
  rev: number,
  por: string | null,
): Promise<{ ok: true; versao: number; rev: number } | { ok: false; motivo: "rev" | "nao_encontrada" }> {
  const { data, error } = await getSupabaseAdmin().rpc("site_publish", { p_tenant: tenantId, p_page: id, p_rev: rev, p_por: por });
  if (error) {
    if (error.message === "versao") return { ok: false, motivo: "rev" };
    if (error.message === "pagina_nao_encontrada") return { ok: false, motivo: "nao_encontrada" };
    throw new Error(error.message);
  }
  return { ok: true, versao: Number(data), rev: rev + 1 };
}

/** Só a que nunca foi ao ar: a publicada tem versões, visitas e talvez anúncio apontando para ela. */
export async function excluirPagina(tenantId: string, id: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin()
    .from(PAGINAS)
    .delete()
    .eq("tenant_id", tenantId)
    .eq("id", id)
    .is("published_version", null)
    .select("id");
  if (error) throw new Error(error.message);
  return (data ?? []).length > 0;
}

/** A foto do que foi publicado, esteja no ar ou pausada. `null` = nunca publicada ou é de outra loja. */
export async function publicadaDaPagina(tenantId: string, id: string): Promise<FotoPublicada | null> {
  const { data, error } = await getSupabaseAdmin().from(PAGINAS).select("published").eq("tenant_id", tenantId).eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  const foto = (data as { published: LinhaDaFoto | null } | null)?.published;
  return foto ? paraFoto(foto) : null;
}

/** Da mais nova para a mais velha; o banco guarda as 20 últimas. */
export async function listarVersoes(tenantId: string, paginaId: string): Promise<{ versao: number; publicadaEm: string }[]> {
  const { data, error } = await getSupabaseAdmin()
    .from(VERSOES)
    .select("version, published_at")
    .eq("tenant_id", tenantId)
    .eq("page_id", paginaId)
    .order("version", { ascending: false });
  if (error) throw new Error(error.message);
  return ((data ?? []) as { version: number; published_at: string }[]).map((v) => ({ versao: v.version, publicadaEm: v.published_at }));
}

export async function versaoDaPagina(tenantId: string, paginaId: string, versao: number): Promise<FotoPublicada | null> {
  const { data, error } = await getSupabaseAdmin()
    .from(VERSOES)
    .select("content")
    .eq("tenant_id", tenantId)
    .eq("page_id", paginaId)
    .eq("version", versao)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? paraFoto((data as { content: LinhaDaFoto }).content) : null;
}

/**
 * Linha de `site_redirects` lida com `select("*")`: o código pode chegar ao ar antes da coluna `keep` (F16), e citar coluna que
 * falta, no `select` ou no filtro, derrubaria todas as páginas de todas as lojas.
 */
type LinhaDoEndereco = { from_path: string; to_path: string; keep?: boolean | null };

/** Para onde vai este endereço antigo. Sempre um caminho da própria loja (CHECK de `site_redirects`). null também no mantido. */
export async function redirecionamentoDe(tenantId: string, caminho: string): Promise<string | null> {
  const { data, error } = await getSupabaseAdmin()
    .from(REDIRECIONAMENTOS)
    .select("*")
    .eq("tenant_id", tenantId)
    .eq("from_path", caminho)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const linha = data as LinhaDoEndereco | null;
  return linha && !(linha.keep ?? false) ? linha.to_path : null;
}

/**
 * Todos os endereços antigos da loja: os que levam a outro (velho → novo) e os mantidos, que continuam abrindo (mantido → o
 * caminho de dentro). O teto do banco é 500 somando os dois: cabe numa leitura.
 */
export async function listarEnderecosAntigos(
  tenantId: string,
): Promise<{ redirecionamentos: Record<string, string>; mantidos: Record<string, string> }> {
  const { data, error } = await getSupabaseAdmin()
    .from(REDIRECIONAMENTOS)
    .select("*")
    .eq("tenant_id", tenantId)
    .order("from_path")
    .limit(500);
  if (error) throw new Error(error.message);
  const linhas = (data ?? []) as LinhaDoEndereco[];
  const mapa = (mantido: boolean) => Object.fromEntries(linhas.filter((r) => (r.keep ?? false) === mantido).map((r) => [r.from_path, r.to_path]));
  return { redirecionamentos: mapa(false), mantidos: mapa(true) };
}

/** Só os que redirecionam, velho → novo. */
export async function listarRedirecionamentos(tenantId: string): Promise<Record<string, string>> {
  return (await listarEnderecosAntigos(tenantId)).redirecionamentos;
}

/** A mesma recusa do banco, dita de um jeito só para quem grava um endereço e para quem importa a lista. */
function motivoDoRedirecionamento(mensagem: string): MotivoDoRedirecionamento | null {
  if (mensagem === "limite_de_redirecionamentos") return "limite";
  if (mensagem === "redirecionamento_em_circulo") return "circulo";
  if (mensagem.includes("site_redirects_to_reservado")) return "caminho_reservado";
  return /site_redirects_(from|to)_formato/.test(mensagem) ? "caminho_invalido" : null;
}

type MotivoDoRedirecionamento = "limite" | "circulo" | "caminho_invalido" | "caminho_reservado";

/**
 * Grava a lista num comando só: ou entra inteira, ou nada. Quem monta os destinos finais é `planejarEnderecos`. `apagar` sai
 * antes: são endereços que uma página no ar encobre, e o gatilho do banco os contaria como círculo.
 */
export async function gravarRedirecionamentos(
  tenantId: string,
  novos: readonly { de: string; para: string }[],
  apagar: readonly string[] = [],
): Promise<{ ok: true } | { ok: false; motivo: MotivoDoRedirecionamento }> {
  if (!novos.length) return { ok: true };
  for (const de of apagar) {
    const apagado = await getSupabaseAdmin().from(REDIRECIONAMENTOS).delete().eq("tenant_id", tenantId).eq("from_path", de);
    if (apagado.error) throw new Error(apagado.error.message);
  }
  const { error } = await getSupabaseAdmin()
    .from(REDIRECIONAMENTOS)
    .upsert(novos.map(({ de, para }) => ({ tenant_id: tenantId, from_path: de, to_path: para })), { onConflict: "tenant_id,from_path" });
  if (!error) return { ok: true };
  const motivo = motivoDoRedirecionamento(error.message);
  if (motivo) return { ok: false, motivo };
  throw new Error(error.message);
}

export type ResultadoDoRedirecionamento =
  | { ok: true }
  | { ok: false; motivo: "mesmo_caminho" | MotivoDoRedirecionamento };

/**
 * A página que está em `de` vai morar em `para`. Quem já apontava para `de` passa a apontar direto para `para`
 * (nunca dois saltos), e o que saía de `para` é apagado: ele volta a ser página. Tudo por upsert, que pega a trava
 * da loja antes das linhas (`site_redirects_guard`).
 */
export async function gravarRedirecionamento(tenantId: string, de: string, para: string): Promise<ResultadoDoRedirecionamento> {
  if (de === para) return { ok: false, motivo: "mesmo_caminho" };
  // O teto do banco é 500 por loja: cabe numa leitura.
  const antigos = await getSupabaseAdmin().from(REDIRECIONAMENTOS).select("from_path").eq("tenant_id", tenantId).eq("to_path", de);
  if (antigos.error) throw new Error(antigos.error.message);
  const apagado = await getSupabaseAdmin().from(REDIRECIONAMENTOS).delete().eq("tenant_id", tenantId).eq("from_path", para);
  if (apagado.error) throw new Error(apagado.error.message);

  const origens = ((antigos.data ?? []) as { from_path: string }[]).map((r) => r.from_path).filter((o) => o !== para);
  return gravarRedirecionamentos(tenantId, [...origens, de].map((origem) => ({ de: origem, para })));
}
