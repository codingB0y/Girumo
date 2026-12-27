import { createHash, randomUUID } from "node:crypto";
import { request as pedir } from "node:http";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { documentoPadrao } from "../src/lib/bio/documento";
import { modeloArtigo } from "../src/lib/modelos/blog/artigo";
import { modeloBlog } from "../src/lib/modelos/blog/lista";
import { modeloGrupoVip } from "../src/lib/modelos/grupo-vip";
import type { Conteudo, Modelo } from "../src/lib/modelos/tipos";
import { gravarAvisoDesligado } from "../src/test/aviso-desligado";
import { ehBancoDeTeste } from "./banco-de-teste";
import { BASE_URL } from "./caminhos";

/**
 * Duas lojas inventadas com domínio próprio, para `dominio-de-links.spec.ts` e `dominio-do-site.spec.ts` (Jornada, M14b).
 * Loja FIXA, como a do link da bio: o primeiro run cria, os outros regravam o estado.
 */

const URL_SUPABASE = process.env.E2E_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
const CHAVE = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
export const TEM_BANCO = Boolean(URL_SUPABASE && CHAVE) && ehBancoDeTeste(URL_SUPABASE);

/** TLD `.test`: nunca é host de verdade. */
export const LINKS_DA_A = "links.e2e-dominio-a.test";
export const SITE_DA_A = "e2e-dominio-a.test";
export const SITE_DA_B = "www.e2e-dominio-b.test";
export const SITE_PENDENTE = "e2e-dominio-pendente.test";
export const ARTIGO_DA_A = "/blog/e2e-dom-artigo";
/** O que o buscador confere quando a loja avisa que uma página mudou: o arquivo, no domínio dela, e o texto exato. */
export function chaveDaLoja(tenantId: string): { arquivo: string; texto: string } {
  const texto = createHash("sha256").update(`indexnow:${tenantId}`).digest("hex").slice(0, 32);
  return { arquivo: `/${texto}.txt`, texto };
}

export const GENTE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
export const COMPUTADOR = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
export const ROBO = "facebookexternalhit/1.1";

function ok<T>(r: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (r.error) throw new Error(r.error.message);
  return r.data as NonNullable<T>;
}

export function abrirBanco(): SupabaseClient {
  return createClient(URL_SUPABASE, CHAVE, { auth: { autoRefreshToken: false, persistSession: false } });
}

async function acharOuCriar(banco: SupabaseClient, tabela: string, chave: Record<string, string>, resto: Record<string, unknown>): Promise<string> {
  const achado = ok(await banco.from(tabela).select("id").match(chave).limit(1)) as { id: string }[];
  if (achado[0]) {
    if (Object.keys(resto).length) ok(await banco.from(tabela).update(resto).eq("id", achado[0].id).select("id"));
    return achado[0].id;
  }
  return (ok(await banco.from(tabela).insert({ ...chave, ...resto }).select("id").single()) as { id: string }).id;
}

async function loja(banco: SupabaseClient, letra: "a" | "b"): Promise<string> {
  const slug = `e2e-dominio-${letra}`;
  const achada = ok(await banco.from("organizations").select("id").eq("slug", slug).limit(1)) as { id: string }[];
  const id = achada[0]?.id ?? randomUUID();
  const nome = `Loja Exemplo ${letra.toUpperCase()}`;
  if (!achada[0]) ok(await banco.from("organizations").insert({ id, tenant_id: id, name: nome, slug, status: "active" }).select("id"));
  ok(await banco.from("tenant_settings").upsert({ tenant_id: id, site_enabled: true, journey_enabled: letra === "a" }, { onConflict: "tenant_id" }).select("tenant_id"));
  // As respostas gravadas são de antes de a loja nova nascer com o aviso ligado.
  if (letra === "a") await gravarAvisoDesligado(banco, id);
  ok(await banco.from("site_settings").upsert({ tenant_id: id, slug, brand: { nome } }, { onConflict: "tenant_id" }).select("tenant_id"));
  return id;
}

const GRUPO_DE: Record<string, string> = { "e2e-dom-pixel": "120363000000000091", "e2e-dom-vip": "120363000000000092", "e2e-dom-vip-b": "120363000000000093" };

async function campanha(banco: SupabaseClient, tenantId: string, slug: string, settings: Record<string, unknown>): Promise<string> {
  // Com grupo aberto: sem ele o link mostra "ainda não está aberta", e a tela do pixel nunca sai.
  const grupo = `${GRUPO_DE[slug]}@g.us`;
  await acharOuCriar(banco, "groups", { tenant_id: tenantId, whatsapp_group_id: grupo }, {
    name: `Grupo ${slug}`, members: 10, capacity: 1024, is_admin: true, send_state: "open", invite_url: "https://chat.whatsapp.com/E2ELojaExemplo0010",
  });
  const id = await acharOuCriar(banco, "campaign_groups", { tenant_id: tenantId, slug }, { name: `Campanha ${slug}`, group_ids: [grupo], metadata: { loja: "Loja Exemplo", settings } });
  await link(banco, tenantId, slug, { campaign_group_id: id });
  return id;
}

const link = (banco: SupabaseClient, tenantId: string, slug: string, resto: Record<string, unknown> = {}) =>
  acharOuCriar(banco, "tracked_links", { tenant_id: tenantId, slug }, { target_url: "https://chat.whatsapp.com/E2ELojaExemplo0009", ...resto });

async function porNoAr(banco: SupabaseClient, tenantId: string, path: string, modelo: Modelo, conteudo: Conteudo, seo: Record<string, unknown> = {}): Promise<void> {
  const id = await acharOuCriar(banco, "site_pages", { tenant_id: tenantId, path }, { name: String(conteudo.titulo), model: modelo.id, model_version: modelo.versao, seo });
  const { rev } = ok(await banco.from("site_pages").select("rev").eq("id", id).single()) as { rev: number };
  ok(await banco.from("site_pages").update({ draft: { ...modelo.exemplo, ...conteudo }, rev: rev + 1 }).eq("id", id).select("id"));
  ok(await banco.rpc("site_publish", { p_tenant: tenantId, p_page: id, p_rev: rev + 1, p_por: null }));
}

const publicar = (banco: SupabaseClient, tenantId: string, path: string, titulo: string, campanha: string, seo: Record<string, unknown> = {}) =>
  porNoAr(banco, tenantId, path, modeloGrupoVip, { titulo, campanha }, seo);

export async function semearDominios(banco: SupabaseClient): Promise<{ a: string; b: string }> {
  const [a, b] = [await loja(banco, "a"), await loja(banco, "b")];

  const pixel = { meta: { pixel_id: "1234567890", evento: "Lead", capi_token: "", test_code: "", enviar_no_link: true }, ga4: { id: "" }, google_ads: { id: "", label: "" } };
  await campanha(banco, a, "e2e-dom-pixel", { integracoes: pixel });
  const vip = await campanha(banco, a, "e2e-dom-vip", {});
  await link(banco, a, "e2e-dom-direto");
  // Mesmo endereço de uma página do site: a página ganha no domínio do site, o link no de links.
  await link(banco, a, "e2e-dom-dobrado");
  await link(banco, b, "e2e-dom-da-b");
  const daB = await campanha(banco, b, "e2e-dom-vip-b", {});

  await publicar(banco, a, "/", "Início da loja A", vip);
  await publicar(banco, a, "/vip", "Página VIP da loja A", vip, { titulo: "VIP A", descricao: "Grupo da loja A" });
  await publicar(banco, a, "/e2e-dom-dobrado", "Página dobrada", vip);
  await publicar(banco, a, "/escondida", "Fora da busca", vip, { indexar: false });
  await porNoAr(banco, a, "/blog", modeloBlog, { titulo: "Dicas da {loja}", titulo_destaque: null }, { descricao: "Guias da loja A" });
  // Veio de outro site: o dia é o que ela escreveu, e não o da estreia aqui.
  await porNoAr(banco, a, ARTIGO_DA_A, modeloArtigo, { titulo: "Peças & medidas", texto: "Resumo do artigo", data: "05/03/2026" }, { publicado_em: new Date().toISOString() });
  await publicar(banco, b, "/so-da-b", "Página da loja B", daB);

  ok(await banco.from("site_redirects").delete().eq("tenant_id", a).select("from_path"));
  ok(
    await banco
      .from("site_redirects")
      .upsert(
        [["/index.php", "/"], ["/produtos/Grupo%20VIP", "/vip"], ["/antiga", "/vip"], ["/e2e-dom-direto", "/vip"]].map(([from_path, to_path]) => ({ tenant_id: a, from_path, to_path })),
        { onConflict: "tenant_id,from_path" },
      )
      .select("from_path"),
  );

  const modelos = ok(await banco.from("landing_page_templates").select("id").limit(1)) as { id: string }[];
  if (!modelos[0]) throw new Error("banco de teste sem landing_page_templates");
  await acharOuCriar(banco, "landing_pages", { tenant_id: a, slug: "e2e-dom-lp" }, {
    template_id: modelos[0].id,
    status: "published",
    published_at: new Date().toISOString(),
    target_group_url: "https://wa.me/0000000000000",
    content: { description: "Peças inventadas", group_topic: "Moda", headline: "Grade do dia", photo_url: "/grupo-lotado.jpg", primary_color: "emerald", store_name: "Loja Exemplo A" },
  });

  const documento = documentoPadrao({ nome: "Loja Exemplo A", campanhaId: null });
  await acharOuCriar(banco, "bio_pages", { tenant_id: a }, { slug: "e2e-dominio-a", publicada: true, documento });

  const dominios = [
    { tenant_id: a, purpose: "links", hostname: LINKS_DA_A, alias_hostname: null, status: "active" },
    { tenant_id: a, purpose: "site", hostname: SITE_DA_A, alias_hostname: `www.${SITE_DA_A}`, status: "active" },
    { tenant_id: b, purpose: "site", hostname: SITE_DA_B, alias_hostname: SITE_DA_B.slice(4), status: "active" },
  ].map((d) => ({ ...d, verification_token: "e2e-dominio" }));
  ok(await banco.from("custom_domains").upsert(dominios, { onConflict: "tenant_id,purpose" }).select("id"));
  return { a, b };
}

export type Resposta = { status: number; headers: [string, string][]; corpo: string };

/** `http` puro: o `fetch` não deixa escolher o `Host` nem mostra cabeçalho repetido. */
export function abrir(host: string, caminho: string, o: { metodo?: string; ua?: string; cabecalhos?: Record<string, string>; corpo?: string } = {}): Promise<Resposta> {
  const alvo = new URL(BASE_URL);
  return new Promise((pronto, falhou) => {
    const req = pedir(
      {
        hostname: alvo.hostname,
        port: alvo.port,
        path: caminho,
        method: o.metodo ?? "GET",
        headers: { "user-agent": o.ua ?? ROBO, ...o.cabecalhos, host },
      },
      (res) => {
        const partes: Buffer[] = [];
        res.on("data", (p: Buffer) => partes.push(p));
        res.on("end", () => {
          const headers: [string, string][] = [];
          for (let i = 0; i < res.rawHeaders.length; i += 2) headers.push([res.rawHeaders[i].toLowerCase(), res.rawHeaders[i + 1]]);
          pronto({ status: res.statusCode ?? 0, headers, corpo: Buffer.concat(partes).toString("utf8") });
        });
      },
    );
    req.on("error", falhou);
    req.end(o.corpo);
  });
}

export const cabecalho = (r: Resposta, nome: string): string[] => r.headers.filter(([n]) => n === nome).map(([, v]) => v);
