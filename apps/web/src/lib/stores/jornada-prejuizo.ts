import "server-only";

import {
  anunciosDoGasto, calados, comAvisoCalado, destinoDoAnuncio, diasFechados, esgotados, freteAcima, gastoRelevante, gastouOsTresDias, hrefDoAviso,
  inicioDoDia, jaPodeAvisar, lerHref, paradoSemVisita, quedaForte, textoDoAviso, trazConversa, virouContato,
  CONTATOS_DE_ANUNCIO_MINIMOS, FRETE_MINIMO, GASTO_MINIMO, GASTO_PARA_FICAR, VENDAS_DE_ANUNCIO_MINIMAS,
  type Anuncio, type Conteudo, type LinhaDeGasto, type Objeto, type Plataforma, type ProdutoDoCatalogo, type TipoDeAviso,
  type VisitaDeAnuncio,
} from "@/lib/jornada/avisos-prejuizo";
import { caminhoLimpo } from "@/lib/jornada/caminho";
import { HREF_DA_FONTE } from "@/lib/jornada/fonte-parada";
import { somarDias } from "@/lib/resultados/periodo-anuncios";
import { abrir, chaveDeIntegracoes, selar } from "@/lib/security/secret-box";
import { getCustomDomain } from "@/lib/stores/custom-domains";
import { lerSite, salvarSite } from "@/lib/stores/jornada-sites";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * Os avisos que evitam prejuízo (X2), chamados só para loja com a Jornada ligada. Service-role passa por cima do RLS: o
 * `tenant_id` de cada consulta é a proteção real. Há uma linha de `notifications` por tipo, reconhecida pelo `href`.
 * Leitura que falha (ou que não dá para julgar) não abre nem apaga o aviso daquele tipo. Erro sobe só com o código.
 */

const DIA = 86_400_000;
const HORA = 3_600_000;
const TIPO = "warning";
/** O PostgREST corta em 1.000 linhas sem erro. */
const PAGINA = 1000;
/** Passou disso, a leitura não serve: julgar com metade dos dados apagaria aviso certo. */
const MAX_PAGINAS = 100;
const CATALOGO_VELHO_MS = 48 * HORA;
/** O mesmo recorte de `journey_rel_sales`: `adset` também guarda nome de conjunto. */
const NUMERO_DE_CONJUNTO = /^\d{10,25}$/;

type Resposta<T> = { data: T[] | null; count?: number | null; error: { code?: string } | null };

const falha = (codigo?: string) => new Error(codigo || "sem código");

async function linhas<T>(consulta: PromiseLike<unknown>): Promise<T[]> {
  const { data, error } = (await consulta) as Resposta<T>;
  if (error) throw falha(error.code);
  return data ?? [];
}

/** `pagina` recebe o intervalo e devolve a consulta com ordem estável. */
async function todas<T>(pagina: (de: number, ate: number) => PromiseLike<unknown>): Promise<T[]> {
  const lidas: T[] = [];
  for (let i = 0; i < MAX_PAGINAS; i++) {
    const parte = await linhas<T>(pagina(i * PAGINA, (i + 1) * PAGINA - 1));
    lidas.push(...parte);
    if (parte.length < PAGINA) return lidas;
  }
  throw falha("paginas_demais");
}

async function contar(consulta: PromiseLike<unknown>): Promise<number> {
  const { count, error } = (await consulta) as Resposta<never>;
  if (error || typeof count !== "number") throw falha(error?.code);
  return count;
}

const em = (ms: number) => new Date(ms).toISOString();

/** Uma leitura só, na primeira vez que alguém pedir. */
function umaVez<T>(ler: () => Promise<T>): () => Promise<T> {
  let guardada: Promise<T> | undefined;
  return () => (guardada ??= ler());
}

type Aberto = { id: string; title: string; body: string | null; href: string };
type Visita = {
  ad_id: string | null; started_at: string; surface: string; origin: string; did: string[] | null; contact_at: string | null; whatsapp_at: string | null;
  landing_host: string | null; landing_path: string | null; products: string[] | null;
};
type Venda = {
  id: string; sold_at: string; credited_at: string | null;
  journey_sale_credits: { ad_id: string | null; adset: string | null; campaign: string | null }[] | null;
};
type PaginaDaLoja = { host: string; path: string; funnel: string | null; source: string; ignored: boolean };

/** O que as regras leem, cada coisa no máximo uma vez. */
function fontesDe(tenantId: string, agora: Date) {
  const banco = getSupabaseAdmin();
  const dias = diasFechados(agora);
  const janela = inicioDoDia(dias.d3);
  /** D-33: os 30 dias antes da janela de três. */
  const desde = janela - 30 * DIA;

  const visitas = umaVez(async (): Promise<VisitaDeAnuncio[]> => {
    const lidas = await todas<Visita>((de, ate) =>
      banco
        .from("journey_visits")
        .select("ad_id, started_at, surface, origin, did, contact_at, whatsapp_at, landing_host, landing_path, products")
        .eq("tenant_id", tenantId)
        .gte("started_at", em(desde))
        .or("kind.eq.pago,ad_id.not.is.null")
        .order("started_at")
        .order("id")
        .range(de, ate),
    );
    return lidas.map((v) => ({
      adId: v.ad_id, em: Date.parse(v.started_at), superficie: v.surface, origem: v.origin, did: v.did ?? [],
      contato: !!(v.contact_at || v.whatsapp_at), host: v.landing_host, caminho: v.landing_path, produtos: v.products ?? [],
    }));
  });

  const paginas = umaVez(() =>
    linhas<PaginaDaLoja>(
      banco.from("journey_pages").select("host, path, funnel, source, ignored").eq("tenant_id", tenantId).limit(PAGINA),
    ),
  );

  /** `journey_spend` dos três dias fechados, um por chamada. Lançamento à mão não entra. */
  const anuncios = umaVez(async () => {
    const porDia = await Promise.all(
      [dias.d1, dias.d2, dias.d3].map((dia) =>
        todas<LinhaDeGasto>((de, ate) =>
          banco
            .rpc("journey_spend", { p_tenant: tenantId, p_de: dia, p_ate: dia })
            .order("platform")
            .order("campaign_id")
            .order("adset_id")
            .order("ad_id")
            .range(de, ate),
        ),
      ),
    );
    return anunciosDoGasto(porDia);
  });

  /** Conversas que a Meta informa nos três dias fechados, por `meta-<ad_id>`. A linha do resto da campanha fica de fora. */
  const conversas = umaVez(async () => {
    const lidas = await todas<{ platform: string; ad_id: string | null; conversations: number | string }>((de, ate) =>
      banco
        .rpc("journey_spend_conversations", { p_tenant: tenantId, p_de: dias.d3, p_ate: dias.d1 })
        .order("platform")
        .order("campaign_id")
        .order("ad_id")
        .range(de, ate),
    );
    const porAnuncio = new Map<string, number>();
    for (const l of lidas) {
      if (!l.ad_id) continue;
      const id = `${l.platform}-${l.ad_id}`;
      porAnuncio.set(id, (porAnuncio.get(id) ?? 0) + Number(l.conversations));
    }
    return porAnuncio;
  });

  /**
   * Plataformas cujo gasto não se julga, pelas contas que entram na soma. `atrasadas`: leitura de um ou dois dias atrás,
   * o aviso fica como está. `paradas`: nenhuma conta lida desde D-3, os anúncios saem do aviso. Conta velha assim não
   * conta quando outra da plataforma foi lida hoje.
   */
  const semLeitura = umaVez(async () => {
    const contas = await linhas<{ platform: Plataforma; counts: boolean; last_sync_at: string | null }>(
      banco.from("ad_accounts").select("platform, counts, last_sync_at").eq("tenant_id", tenantId).limit(PAGINA),
    );
    const hoje = inicioDoDia(dias.hoje);
    const lidaEm = (c: { last_sync_at: string | null }) => (c.last_sync_at ? Date.parse(c.last_sync_at) : 0);
    const atrasadas = new Set<Plataforma>();
    const paradas = new Set<Plataforma>();
    for (const plataforma of ["google", "meta"] as const) {
      const lidas = contas.filter((c) => c.counts && c.platform === plataforma).map(lidaEm);
      if (!lidas.length) continue;
      const vivas = lidas.filter((em) => em >= janela);
      if (!vivas.length) paradas.add(plataforma);
      else if ((lidas.some((em) => em >= hoje) ? vivas : lidas).some((em) => em < hoje)) atrasadas.add(plataforma);
    }
    return { atrasadas, paradas };
  });

  /** Anúncios da Meta com dia sem contagem (formato que não se leu): não é zero conversa. */
  const semContagem = umaVez(async () => {
    const lidas = await todas<{ ad_id: string }>((de, ate) =>
      banco
        .from("ad_spend_daily")
        .select("ad_id")
        .eq("tenant_id", tenantId)
        .eq("platform", "meta")
        .gte("day", dias.d3)
        .lte("day", dias.d1)
        .neq("ad_id", "")
        .is("conversations", null)
        .order("day")
        .order("campaign_id")
        .order("adset_id")
        .order("ad_id")
        .range(de, ate),
    );
    return new Set(lidas.map((l) => `meta-${l.ad_id}`));
  });

  return { banco, dias, janela, desde, visitas, paginas, anuncios, conversas, semContagem, semLeitura };
}
type Fontes = ReturnType<typeof fontesDe>;

type Julgado = "nao_julga" | { objetos: Objeto[]; conteudo: (ficam: Objeto[]) => Conteudo };

type TipoDeAnuncio = "gasto_sem_venda" | "gasto_sem_contato" | "gasto_pagina_pausada" | "pagina_sem_visita";
const DE_ANUNCIO: readonly TipoDeAnuncio[] = ["gasto_pagina_pausada", "pagina_sem_visita", "gasto_sem_venda", "gasto_sem_contato"];

const listar = (tipo: Exclude<TipoDeAviso, "queda_visita" | "frete">, objetos: Objeto[]): Julgado => ({
  objetos, conteudo: (ficam) => ({ tipo, objetos: ficam }),
});

const doAnuncio = (a: Anuncio, valor = a.total): Objeto => ({ id: a.id, nome: a.nome, peso: a.total, valor });

/** As visitas do anúncio nos últimos 30 dias. */
const recentes = (visitas: VisitaDeAnuncio[], a: Anuncio, agora: Date) =>
  visitas.filter((v) => v.adId === a.adId && v.em >= agora.getTime() - 30 * DIA);

// ── Página fora do ar ──────────────────────────────────────────────────────

/** Diz se o endereço de entrada de uma visita é de uma página da Girumo que saiu do ar. `null` = não há nenhuma. */
async function foraDoAr(tenantId: string, f: Fontes): Promise<((v: VisitaDeAnuncio) => boolean) | null> {
  const paradas = await linhas<{ path: string }>(
    f.banco.from("site_pages").select("path").eq("tenant_id", tenantId).neq("status", "no_ar").not("published", "is", null).limit(PAGINA),
  );
  if (!paradas.length) return null;
  const [lojas, dominio, site, paginas] = await Promise.all([
    linhas<{ slug: string }>(f.banco.from("site_settings").select("slug").eq("tenant_id", tenantId).limit(1)),
    getCustomDomain(tenantId, "links"),
    getCustomDomain(tenantId, "site"),
    f.paginas(),
  ]);
  // Com o site da loja na frente, a página parada sai da lista que ele busca: no domínio dele responde a página dele.
  const doSiteDaLoja = site?.frontPaths ? [site.hostname, site.aliasHostname] : [];
  const slug = lojas[0]?.slug;
  const doLink = dominio?.status === "active" ? [dominio.hostname, dominio.aliasHostname] : [];
  const dosModelos = new Set(paginas.filter((p) => p.source === "modelo").map((p) => p.host));
  /** A visita guarda o endereço já limpo (id longo vira ":id"). */
  const limpo = (caminho: string) => caminhoLimpo(`https://x${caminho}`)?.caminho ?? caminho;
  const naGirumo = new Set(slug ? paradas.map((p) => limpo(`/s/${slug}${p.path === "/" ? "" : p.path}`)) : []);
  const noLink = new Set(paradas.filter((p) => p.path !== "/").map((p) => limpo(`/s${p.path}`)));
  const noModelo = new Set(paradas.map((p) => limpo(p.path)));
  return (v) =>
    !!v.caminho &&
    !(v.host && doSiteDaLoja.includes(v.host)) &&
    (naGirumo.has(v.caminho) ||
      (!!v.host && ((doLink.includes(v.host) && noLink.has(v.caminho)) || (dosModelos.has(v.host) && noModelo.has(v.caminho)))));
}

async function paginaPausada(tenantId: string, f: Fontes, anuncios: Anuncio[], agora: Date): Promise<Anuncio[]> {
  const candidatos = anuncios.filter((a) => a.porDia[0] > 0 && gastoRelevante(a));
  if (!candidatos.length) return [];
  const fora = await foraDoAr(tenantId, f);
  if (!fora) return [];
  const visitas = await f.visitas();
  // A visita mais recente diz para onde o anúncio leva hoje: a maioria do mês ainda apontaria para o link antigo.
  return candidatos.filter((a) => {
    const ultima = recentes(visitas, a, agora).reduce<VisitaDeAnuncio | null>((u, v) => (!u || v.em > u.em ? v : u), null);
    return !!ultima && fora(ultima);
  });
}

// ── Clique sem visita ──────────────────────────────────────────────────────

async function semVisita(tenantId: string, f: Fontes, anuncios: Anuncio[], citados: ReadonlySet<string>): Promise<Objeto[]> {
  if (!anuncios.length) return [];
  // Conversa não abre página: com o número desligado ela some, e a página não tem culpa.
  const visitas = (await f.visitas()).filter((v) => v.superficie !== "whatsapp");
  const ontem = inicioDoDia(f.dias.d1);
  const candidatos = anuncios.map((a) => {
    const dele = visitas.filter((v) => v.adId === a.adId);
    return {
      a,
      visitasOntemEHoje: dele.filter((v) => v.em >= ontem).length,
      visitasNaSemana: dele.filter((v) => v.em >= ontem - 7 * DIA && v.em < ontem).length,
    };
  }).filter((c) => paradoSemVisita({ ...c, cliques: Infinity }, citados.has(c.a.id)));
  if (!candidatos.length) return [];
  const lidas = await todas<{ platform: string; ad_id: string; clicks: number | string }>((de, ate) =>
    f.banco
      .from("ad_spend_daily")
      .select("platform, ad_id, clicks")
      .eq("tenant_id", tenantId)
      .eq("day", f.dias.d1)
      .neq("ad_id", "")
      .order("platform")
      .order("campaign_id")
      .order("adset_id")
      .order("ad_id")
      .range(de, ate),
  );
  const cliques = new Map<string, number>();
  for (const l of lidas) cliques.set(`${l.platform}-${l.ad_id}`, (cliques.get(`${l.platform}-${l.ad_id}`) ?? 0) + Number(l.clicks));
  return candidatos
    .filter((c) => paradoSemVisita({ ...c, cliques: cliques.get(c.a.id) ?? 0 }, citados.has(c.a.id)))
    .map((c) => doAnuncio(c.a, cliques.get(c.a.id)));
}

// ── Gasto sem venda e sem contato ──────────────────────────────────────────

/** Gastou os três dias, tem visita desde D-3 para medir, o destino dele é o pedido e a conversa não explica o gasto. */
async function medidos(
  f: Fontes, anuncios: Anuncio[], destino: "venda" | "contato", citados: ReadonlySet<string>, agora: Date,
): Promise<Anuncio[]> {
  const candidatos = anuncios.filter((a) => gastouOsTresDias(a, citados.has(a.id) ? GASTO_PARA_FICAR : GASTO_MINIMO));
  if (!candidatos.length) return [];
  const visitas = await f.visitas();
  const comVisita = candidatos
    .map((a) => ({ a, dele: recentes(visitas, a, agora) }))
    .filter((c) => c.dele.some((v) => v.em >= f.janela));
  if (!comVisita.length) return [];
  const funis = new Map((await f.paginas()).filter((p) => !p.ignored).map((p) => [p.host + p.path, p.funnel]));
  const doDestino = comVisita.filter((c) => destinoDoAnuncio(c.dele, (h, p) => funis.get(h + p)) === destino);
  // Só a Meta informa conversa: sem candidato dela, não há o que ler.
  if (!doDestino.some((c) => c.a.plataforma === "meta")) return doDestino.map((c) => c.a);
  const [conversas, semContagem] = await Promise.all([f.conversas(), f.semContagem()]);
  const hoje = inicioDoDia(f.dias.hoje);
  return doDestino
    .filter((c) => !trazConversa(conversas.get(c.a.id) ?? 0, c.dele.filter((v) => v.em >= f.janela && v.em < hoje).length))
    // Sem contagem não abre aviso; o que já está aberto segue como estava.
    .filter((c) => !semContagem.has(c.a.id) || citados.has(c.a.id))
    .map((c) => c.a);
}

async function semContato(f: Fontes, anuncios: Anuncio[], citados: ReadonlySet<string>, agora: Date): Promise<Objeto[]> {
  const candidatos = await medidos(f, anuncios, "contato", citados, agora);
  if (!candidatos.length) return [];
  const visitas = await f.visitas();
  const antes = visitas.filter((v) => v.adId && v.em < f.janela && virouContato(v)).length;
  if (antes < CONTATOS_DE_ANUNCIO_MINIMOS) return [];
  const comContato = new Set(visitas.filter((v) => v.em >= f.janela && virouContato(v)).map((v) => v.adId));
  return candidatos.filter((a) => !comContato.has(a.adId)).map((a) => doAnuncio(a));
}

async function semVenda(
  tenantId: string, f: Fontes, anuncios: Anuncio[], citados: ReadonlySet<string>, agora: Date,
): Promise<Objeto[] | "nao_julga"> {
  const candidatos = await medidos(f, anuncios, "venda", citados, agora);
  if (!candidatos.length) return [];
  const vendas = await todas<Venda>((de, ate) =>
    f.banco
      .from("journey_sales")
      .select("id, sold_at, credited_at, journey_sale_credits(ad_id, adset, campaign)")
      .eq("tenant_id", tenantId)
      .eq("journey_sale_credits.tenant_id", tenantId)
      .neq("status", "cancelada")
      .gte("sold_at", em(f.desde))
      .order("sold_at")
      .order("id")
      .range(de, ate),
  );
  const naJanela = vendas.filter((v) => Date.parse(v.sold_at) >= f.janela);
  // Nenhuma venda de origem nenhuma desde D-3: pode ser que elas não estejam chegando.
  if (!naJanela.length) return "nao_julga";
  // Venda sem crédito calculado pode ser de um destes anúncios.
  if (naJanela.some((v) => !v.credited_at)) return "nao_julga";
  const deAnuncio = (v: Venda) => (v.journey_sale_credits ?? []).some((c) => c.ad_id);
  if (vendas.filter((v) => Date.parse(v.sold_at) < f.janela && deAnuncio(v)).length < VENDAS_DE_ANUNCIO_MINIMAS) return [];
  const creditos = naJanela.flatMap((v) => v.journey_sale_credits ?? []);
  const ligados = new Set(creditos.map((c) => c.ad_id));
  const pares = {
    p_tenant: tenantId,
    p_numeros: creditos.map((c) => [c.ad_id, NUMERO_DE_CONJUNTO.test(c.adset ?? "") ? c.adset : null].filter(Boolean).join("|")),
    p_textos: creditos.map((c) => c.campaign ?? ""),
  };
  const achados = creditos.length
    ? await todas<{ numero: string; campanha: string | null }>((de, ate) =>
        f.banco.rpc("journey_rel_match", pares).order("numeros").order("texto").range(de, ate),
      )
    : [];
  // Só o conjunto ou o texto decidiu: não se sabe de qual anúncio da campanha a venda é.
  const campanhas = new Set(achados.filter((a) => !ligados.has(a.numero)).map((a) => a.campanha));
  return candidatos
    .filter((a) => !ligados.has(a.adId) && !(a.campanha && campanhas.has(a.campanha)))
    .map((a) => doAnuncio(a));
}

// ── Loja ───────────────────────────────────────────────────────────────────

/** Entra pela visita das últimas 24h; quem já está no aviso só sai com estoque de volta ou 7 dias sem visita. */
async function semEstoque(tenantId: string, f: Fontes, citados: ReadonlySet<string>, agora: Date): Promise<Julgado> {
  const naSemana = (await f.visitas()).filter((v) => v.em >= agora.getTime() - 7 * DIA && v.produtos.length);
  const noDia = naSemana.filter((v) => v.em >= agora.getTime() - DIA);
  if (!naSemana.length || (!noDia.length && !citados.size)) return listar("sem_estoque", []);
  const [estado] = await linhas<{ completed_at: string | null }>(
    f.banco.from("store_product_sync").select("completed_at").eq("tenant_id", tenantId).limit(1),
  );
  if (!estado?.completed_at || agora.getTime() - Date.parse(estado.completed_at) > CATALOGO_VELHO_MS) return "nao_julga";
  const skus = await todas<{ sku_id: number | string; product_id: number | string; name: string; stock: number | null; active: boolean }>(
    (de, ate) =>
      f.banco
        .from("store_products")
        .select("sku_id, product_id, name, stock, active")
        .eq("tenant_id", tenantId)
        .order("sku_id")
        .range(de, ate),
  );
  const catalogo: ProdutoDoCatalogo[] = skus.map((s) => ({
    sku: String(s.sku_id), produto: String(s.product_id), nome: s.name, estoque: s.stock, ativo: s.active,
  }));
  const novos = new Set(esgotados(catalogo, noDia).map((o) => o.id));
  return listar("sem_estoque", esgotados(catalogo, naSemana).filter((o) => novos.has(o.id) || citados.has(o.id)));
}

/** Visitas medidas (ou, no frete, as que calcularam) entre o começo de um dia e o de outro. Só a contagem. */
function contagem(tenantId: string, f: Fontes, de: string, ate: string) {
  return f.banco
    .from("journey_visits")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", tenantId)
    .neq("surface", "whatsapp")
    .gte("started_at", em(inicioDoDia(de)))
    .lt("started_at", em(inicioDoDia(ate)));
}

const daLoja = (conteudo: Conteudo | null): Julgado => ({
  objetos: conteudo ? [{ id: "loja", nome: "", peso: 0 }] : [],
  conteudo: () => conteudo!,
});

async function queda(tenantId: string, f: Fontes): Promise<Julgado> {
  const [ontem, ...semanas] = await Promise.all(
    [0, 7, 14, 21, 28].map((atras) => {
      const dia = somarDias(f.dias.d1, -atras);
      return contar(contagem(tenantId, f, dia, somarDias(dia, 1)).in("origin", ["etiqueta", "servidor"]));
    }),
  );
  if (!quedaForte(ontem, semanas)) return daLoja(null);
  // Etiqueta muda hoje depois de uma semana com visita: pode ter caído, e o aviso dela ainda não abriu.
  const daEtiqueta = (de: string, ate: string) => contar(contagem(tenantId, f, de, ate).eq("origin", "etiqueta"));
  const [hoje, semana] = await Promise.all([
    daEtiqueta(f.dias.hoje, somarDias(f.dias.hoje, 1)), daEtiqueta(somarDias(f.dias.d1, -6), f.dias.hoje),
  ]);
  if (hoje === 0 && semana > 0) return "nao_julga";
  const media = Math.round(semanas.reduce((s, n) => s + n, 0) / 4);
  return daLoja({ tipo: "queda_visita", ontem, media, dia: f.dias.d1 });
}

async function frete(tenantId: string, f: Fontes): Promise<Julgado> {
  const conta = async (de: string, ate: string) => {
    const calcularam = () => contagem(tenantId, f, de, ate).contains("did", ["frete"]);
    const [total, abandonou] = await Promise.all([contar(calcularam()), contar(calcularam().is("checkout_at", null))]);
    return { total, abandonou };
  };
  const ontem = await conta(f.dias.d1, f.dias.hoje);
  if (ontem.total < FRETE_MINIMO) return daLoja(null);
  const normal = await conta(somarDias(f.dias.d1, -28), f.dias.d1);
  return daLoja(freteAcima(ontem, normal) ? { tipo: "frete", ontem, normal } : null);
}

// ── As linhas do sino ──────────────────────────────────────────────────────

const SELADOS: ReadonlySet<TipoDeAviso> = new Set(["gasto_sem_venda", "gasto_sem_contato"]);
const contexto = (tenantId: string, tipo: TipoDeAviso) => `aviso:${tenantId}:${tipo}`;

/**
 * Título e corpo a gravar. Todo membro da loja lê `notifications` direto no banco: o corpo com valor em reais vai selado,
 * e sem a chave de cifra vai sem valor. `mesmo` compara pelo texto aberto (cada selagem sai diferente).
 */
function redigir(tenantId: string, tipo: TipoDeAviso, conteudo: Conteudo) {
  const chave = SELADOS.has(tipo) ? chaveDeIntegracoes() : null;
  const { title, body } = textoDoAviso(conteudo, !SELADOS.has(tipo) || !!chave);
  return {
    title,
    gravar: () => (chave ? selar(body, contexto(tenantId, tipo), chave) : body),
    mesmo: (guardado: string | null) => {
      if (!chave) return guardado === body;
      try {
        return abrir(guardado ?? "", contexto(tenantId, tipo), chave) === body;
      } catch {
        return false;
      }
    },
  };
}

async function apagar(tenantId: string, linhasAbertas: Pick<Aberto, "id">[]): Promise<void> {
  if (!linhasAbertas.length) return;
  const { error } = await getSupabaseAdmin()
    .from("notifications")
    .delete()
    .eq("tenant_id", tenantId)
    .in("id", linhasAbertas.map((n) => n.id));
  if (error) throw falha(error.code);
}

/** Leva a linha do tipo ao que se quer dizer agora. Devolve 1 quando avisa (linha nova). */
async function gravar(tenantId: string, tipo: TipoDeAviso, julgado: Exclude<Julgado, "nao_julga">, abertas: Aberto[],
  mapa: Record<string, unknown>, agora: Date): Promise<number> {
  const calado = calados(mapa, tipo, agora);
  const ficam = julgado.objetos.filter((o) => !calado(o.id));
  if (!ficam.length) {
    await apagar(tenantId, abertas);
    return 0;
  }
  const banco = getSupabaseAdmin();
  const texto = redigir(tenantId, tipo, julgado.conteudo(ficam));
  const href = hrefDoAviso(tipo, ficam.map((o) => o.id));
  const [atual, ...sobras] = abertas;
  const jaDitos = new Set(lerHref(atual?.href)?.ids);
  if (!atual || ficam.some((o) => !jaDitos.has(o.id))) {
    await apagar(tenantId, abertas);
    const { error } = await banco
      .from("notifications")
      .insert({ tenant_id: tenantId, type: TIPO, title: texto.title, body: texto.gravar(), href });
    if (error) throw falha(error.code);
    return 1;
  }
  await apagar(tenantId, sobras);
  if (atual.title !== texto.title || atual.href !== href || !texto.mesmo(atual.body)) {
    const { error } = await banco
      .from("notifications")
      .update({ title: texto.title, body: texto.gravar(), href })
      .eq("tenant_id", tenantId)
      .eq("id", atual.id);
    if (error) throw falha(error.code);
  }
  return 0;
}

/** O corpo como a tela o mostra: o selado sai aberto, e o que não abrir sai nulo, nunca a cifra. */
export function corpoAberto(tenantId: string, href: string | null, body: string | null): string | null {
  const tipo = lerHref(href)?.tipo;
  if (!tipo || !SELADOS.has(tipo) || !body?.startsWith("v1.")) return body;
  const chave = chaveDeIntegracoes();
  try {
    return chave ? abrir(body, contexto(tenantId, tipo), chave) : null;
  } catch {
    return null;
  }
}

/** Cala por 7 dias os objetos que o aviso cita (`journey_sites.muted_alerts`) e apaga a linha dele. */
export async function calarAviso(
  tenantId: string, id: string, veGasto: boolean, agora: Date = new Date(),
): Promise<"ok" | "nao_achado" | "sem_permissao"> {
  const [aviso] = await linhas<{ href: string | null }>(
    getSupabaseAdmin().from("notifications").select("href").eq("tenant_id", tenantId).eq("type", TIPO).eq("id", id).limit(1),
  );
  const lido = lerHref(aviso?.href);
  if (!lido) return "nao_achado";
  if (lido.tipo.startsWith("gasto_") && !veGasto) return "sem_permissao";
  const site = await lerSite(tenantId);
  await salvarSite(tenantId, { avisosCalados: comAvisoCalado(site.avisosCalados, lido.tipo, lido.ids, agora) });
  await apagar(tenantId, [{ id }]);
  return "ok";
}

// ── A rodada ───────────────────────────────────────────────────────────────

/** Cria, atualiza e tira os avisos de prejuízo da loja. Devolve quantos criou. Nunca lança: cada regra cai sozinha. */
export async function avisarPrejuizos(tenantId: string, agora: Date = new Date()): Promise<number> {
  const banco = getSupabaseAdmin();
  const log = (onde: string, e: unknown) => console.error(`[jornada/prejuizo] ${onde} loja ${tenantId}: ${(e as Error).message}`);

  let abertos: Aberto[];
  let calar: Record<string, unknown>;
  try {
    const [lidos, sites, primeiras] = await Promise.all([
      linhas<Aberto>(
        banco
          .from("notifications")
          .select("id, title, body, href")
          .eq("tenant_id", tenantId)
          .eq("type", TIPO)
          .or("href.like.*aviso=*,href.like.*#fonte-*"),
      ),
      linhas<{ created_at: string; muted_alerts: Record<string, unknown> | null }>(
        banco.from("journey_sites").select("created_at, muted_alerts").eq("tenant_id", tenantId).limit(1),
      ),
      linhas<{ started_at: string }>(
        banco
          .from("journey_visits")
          .select("started_at")
          .eq("tenant_id", tenantId)
          .in("origin", ["etiqueta", "servidor"])
          .order("started_at")
          .limit(1),
      ),
    ]);
    if (!sites[0] || !jaPodeAvisar(sites[0].created_at, primeiras[0]?.started_at ?? null, agora)) return 0;
    abertos = lidos;
    calar = sites[0].muted_alerts ?? {};
  } catch (e) {
    log("inicio", e);
    return 0;
  }

  const f = fontesDe(tenantId, agora);
  const abertasDo = (tipo: TipoDeAviso) => abertos.filter((n) => lerHref(n.href)?.tipo === tipo);
  const idsDitos = (tipo: TipoDeAviso) => abertasDo(tipo).flatMap((n) => lerHref(n.href)!.ids);
  const fontes = new Set(abertos.map((n) => n.href));
  const etiquetaParada = fontes.has(HREF_DA_FONTE.site);
  const algumaFonteParada = Object.values(HREF_DA_FONTE).some((href) => fontes.has(href));

  const julgados = new Map<TipoDeAviso, Julgado>();
  const julgar = async (tipo: TipoDeAviso, regra: () => Promise<Julgado>) => {
    try {
      julgados.set(tipo, await regra());
    } catch (e) {
      log(tipo, e);
      julgados.set(tipo, "nao_julga");
    }
  };

  /**
   * Um aviso por problema: o anúncio já dito por uma regra anterior não entra nas seguintes. Regra que não julgou segura
   * os anúncios que o aviso aberto dela já cita.
   */
  const ditos = new Set<string>();
  const doAnuncioNaOrdem = async () => {
    const haAviso = DE_ANUNCIO.some((t) => abertasDo(t).length);
    for (const tipo of DE_ANUNCIO) {
      await julgar(tipo, async () => {
        const anuncios = await f.anuncios();
        // Loja sem anúncio e sem aviso aberto não custa mais nenhuma consulta aqui.
        if (!anuncios.length && !haAviso) return listar(tipo, []);
        const { atrasadas, paradas } = await f.semLeitura();
        const citados = new Set(idsDitos(tipo));
        // O aviso cita anúncio cujo gasto está um ou dois dias atrasado: fica como está.
        if ([...citados].some((id) => atrasadas.has(id.split("-")[0] as Plataforma))) return "nao_julga";
        if (tipo === "pagina_sem_visita" && etiquetaParada) return "nao_julga";
        if (tipo === "gasto_sem_venda" && algumaFonteParada) return "nao_julga";
        let livres = anuncios.filter((a) => !atrasadas.has(a.plataforma) && !paradas.has(a.plataforma) && !ditos.has(a.id));
        // Com a etiqueta calada, o contato de quem entra pelo site da loja não chega: esses não se julgam.
        if (tipo === "gasto_sem_contato" && etiquetaParada) {
          const peloSite = new Set(
            (await f.visitas()).filter((v) => v.origem === "etiqueta" && v.superficie === "site").map((v) => v.adId),
          );
          if ([...citados].some((id) => peloSite.has(id.slice(id.indexOf("-") + 1)))) return "nao_julga";
          livres = livres.filter((a) => !peloSite.has(a.adId));
        }
        if (tipo === "gasto_pagina_pausada") {
          return listar(tipo, (await paginaPausada(tenantId, f, livres, agora)).map((a) => doAnuncio(a)));
        }
        if (tipo === "pagina_sem_visita") return listar(tipo, await semVisita(tenantId, f, livres, citados));
        if (tipo === "gasto_sem_contato") return listar(tipo, await semContato(f, livres, citados, agora));
        const achados = await semVenda(tenantId, f, livres, citados, agora);
        return achados === "nao_julga" ? achados : listar(tipo, achados);
      });
      const julgado = julgados.get(tipo)!;
      for (const id of julgado === "nao_julga" ? idsDitos(tipo) : julgado.objetos.map((o) => o.id)) ditos.add(id);
    }
  };

  await Promise.all([
    doAnuncioNaOrdem(),
    julgar("sem_estoque", () => semEstoque(tenantId, f, new Set(idsDitos("sem_estoque")), agora)),
    // Etiqueta parada é a causa conhecida da queda: o aviso dela já diz, e este sai.
    julgar("queda_visita", async () => (etiquetaParada ? daLoja(null) : queda(tenantId, f))),
    julgar("frete", () => frete(tenantId, f)),
  ]);

  const criados = await Promise.all(
    [...julgados].map(async ([tipo, julgado]) => {
      if (julgado === "nao_julga") return 0;
      try {
        return await gravar(tenantId, tipo, julgado, abertasDo(tipo), calar, agora);
      } catch (e) {
        log(tipo, e);
        return 0;
      }
    }),
  );
  return criados.reduce<number>((s, n) => s + n, 0);
}
