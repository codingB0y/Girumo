/**
 * Os avisos que evitam prejuízo (X2): limites, regras, textos, chaves de calar e o `href`. PURO: a store
 * (`jornada-prejuizo.ts`) traz os fatos. Dias são sempre dias fechados de São Paulo; "ontem" é D-1.
 */
import { dayBR } from "@/lib/date-br";
import { somarDias } from "@/lib/resultados/periodo-anuncios";

export const DIAS_SEM_ALARME = 14;
/** Soma dos três dias fechados; e cada um deles com gasto. */
export const GASTO_MINIMO = 50;
/** Quem já está no aviso fica até a soma cair deste valor: sem isso, R$ 49 num dia e R$ 51 no outro avisaria sem parar. */
export const GASTO_PARA_FICAR = 40;
/** A loja precisa ter este tanto, nos 30 dias antes, para a falta de venda ou de contato dizer alguma coisa. */
export const VENDAS_DE_ANUNCIO_MINIMAS = 5;
export const CONTATOS_DE_ANUNCIO_MINIMOS = 5;
export const CLIQUES_MINIMOS = 30;
export const VISITAS_NA_SEMANA_MINIMAS = 5;
export const MEDIA_DE_VISITAS_MINIMA = 100;
export const FRETE_MINIMO = 30;
export const DIAS_CALADO = 7;

const DIA_MS = 86_400_000;

export const TIPOS_DE_AVISO = [
  "gasto_sem_venda", "gasto_sem_contato", "gasto_pagina_pausada", "pagina_sem_visita", "sem_estoque", "queda_visita", "frete",
] as const;
export type TipoDeAviso = (typeof TIPOS_DE_AVISO)[number];

// ── Dias ───────────────────────────────────────────────────────────────────

/** O começo do dia `AAAA-MM-DD` em São Paulo (sem horário de verão desde 2019). */
export const inicioDoDia = (dia: string): number => Date.parse(`${dia}T00:00:00-03:00`);

export function diasFechados(agora: Date): { hoje: string; d1: string; d2: string; d3: string } {
  const hoje = dayBR(agora);
  return { hoje, d1: somarDias(hoje, -1), d2: somarDias(hoje, -2), d3: somarDias(hoje, -3) };
}

/** A Jornada começa no mais novo entre o cadastro dela e a primeira visita medida. Sem visita, não começou. */
export function jaPodeAvisar(criadaEm: string, primeiraVisita: string | null, agora: Date): boolean {
  if (!primeiraVisita) return false;
  const inicio = Math.max(Date.parse(criadaEm), Date.parse(primeiraVisita));
  return agora.getTime() - inicio >= DIAS_SEM_ALARME * DIA_MS;
}

// ── Anúncios ───────────────────────────────────────────────────────────────

/** Uma linha de `journey_spend`. `cost` é `numeric`: pode chegar como texto. */
export type LinhaDeGasto = { platform: string; campaign: string | null; ad_id: string | null; ad: string | null; cost: number | string };
export type Plataforma = "google" | "meta";
export type Anuncio = {
  /** `<plataforma>-<ad_id>`: é o que vai no `href` e na chave de calar. */
  id: string;
  plataforma: Plataforma;
  adId: string;
  nome: string;
  campanha: string | null;
  /** D-1, D-2, D-3. */
  porDia: number[];
  total: number;
};

const centavos = (v: number) => Math.round(v * 100);

/** `porDia[i]` são as linhas do dia D-(i+1). Lançamento à mão e linha sem anúncio ficam de fora. */
export function anunciosDoGasto(porDia: readonly (readonly LinhaDeGasto[])[]): Anuncio[] {
  const anuncios = new Map<string, Anuncio>();
  porDia.forEach((linhas, i) => {
    for (const l of linhas) {
      if ((l.platform !== "google" && l.platform !== "meta") || !l.ad_id || l.ad_id.includes(",")) continue;
      const id = `${l.platform}-${l.ad_id}`;
      const a = anuncios.get(id) ?? {
        id, plataforma: l.platform, adId: l.ad_id, nome: l.ad || l.campaign || l.ad_id, campanha: l.campaign,
        porDia: porDia.map(() => 0), total: 0,
      };
      a.porDia[i] += Number(l.cost) || 0;
      a.total += Number(l.cost) || 0;
      anuncios.set(id, a);
    }
  });
  return [...anuncios.values()];
}

export const gastoRelevante = (a: Anuncio, minimo = GASTO_MINIMO): boolean => centavos(a.total) >= minimo * 100;
export const gastouOsTresDias = (a: Anuncio, minimo = GASTO_MINIMO): boolean =>
  a.porDia.every((v) => v > 0) && gastoRelevante(a, minimo);

/**
 * O anúncio que abre o WhatsApp ou o Direct não deixa visita: com tantas conversas quantas visitas (ou mais) nos três
 * dias fechados, "sem venda" e "sem contato" não valem para ele.
 */
export const trazConversa = (conversas: number, visitas: number): boolean => conversas > 0 && conversas >= visitas;

export type VisitaDeAnuncio = {
  adId: string | null;
  em: number;
  superficie: string;
  /** `etiqueta`, `servidor` ou `retroativo`. */
  origem: string;
  did: string[];
  /** Tem `contact_at` ou `whatsapp_at`. */
  contato: boolean;
  host: string | null;
  caminho: string | null;
  produtos: string[];
};

export const virouContato = (v: VisitaDeAnuncio): boolean =>
  v.contato || v.did.some((d) => d === "grupo" || d === "form" || d === "conversa");

const FUNIS_DE_CONTATO = new Set(["vip", "x1", "quiz"]);

/** Anúncio que pede contato (grupo, chat, quiz, WhatsApp) não se mede por venda. */
export function destinoDoAnuncio(
  visitas: readonly VisitaDeAnuncio[],
  funil: (host: string, caminho: string) => string | null | undefined,
): "contato" | "venda" {
  const deContato = visitas.filter((v) =>
    v.superficie === "link" || v.superficie === "chat" || v.superficie === "whatsapp" || v.did.includes("grupo") ||
    FUNIS_DE_CONTATO.has((v.host && v.caminho && funil(v.host, v.caminho)) || ""),
  ).length;
  return visitas.length > 0 && deContato * 2 >= visitas.length ? "contato" : "venda";
}

/** Quem já está no aviso não precisa de novo das visitas da semana: uma semana parada apagaria o aviso sozinha. */
export function paradoSemVisita(
  f: { cliques: number; visitasOntemEHoje: number; visitasNaSemana: number }, jaDito = false,
): boolean {
  return f.cliques >= CLIQUES_MINIMOS && f.visitasOntemEHoje === 0 && (jaDito || f.visitasNaSemana >= VISITAS_NA_SEMANA_MINIMAS);
}

// ── Loja ───────────────────────────────────────────────────────────────────

/** `semanas`: o mesmo dia da semana 1, 2, 3 e 4 semanas antes de ontem. */
export function quedaForte(ontem: number, semanas: readonly number[]): boolean {
  if (semanas.length !== 4 || semanas.some((n) => n <= 0)) return false;
  const soma = semanas.reduce((s, n) => s + n, 0);
  return soma >= MEDIA_DE_VISITAS_MINIMA * 4 && ontem * 8 <= soma;
}

export type ContaDoFrete = { total: number; abandonou: number };

/** 1,5 vez o normal e 20 pontos a mais. Contas em inteiros: 0,4 + 0,2 não é 0,6 em ponto flutuante. */
export function freteAcima(ontem: ContaDoFrete, normal: ContaDoFrete): boolean {
  if (ontem.total < FRETE_MINIMO || normal.total < FRETE_MINIMO) return false;
  const [a, t, b, n] = [ontem.abandonou, ontem.total, normal.abandonou, normal.total];
  return 2 * a * n >= 3 * b * t && 5 * a * n >= 5 * b * t + t * n;
}

export type ProdutoDoCatalogo = { sku: string; produto: string; nome: string; estoque: number | null; ativo: boolean };
export type Objeto = { id: string; nome: string; peso: number; valor?: number };

const semCaixa = (s: string) => s.trim().toLowerCase();

/**
 * Produtos vistos nas visitas com todos os SKUs ativos zerados. A visita guarda o id do SKU ou o nome; `estoque: null`
 * é a Yampi não controlando, e não falta.
 */
export function esgotados(catalogo: readonly ProdutoDoCatalogo[], visitas: readonly VisitaDeAnuncio[]): Objeto[] {
  const porTexto = new Map<string, Set<string>>();
  const porProduto = new Map<string, ProdutoDoCatalogo[]>();
  for (const sku of catalogo) {
    porProduto.set(sku.produto, [...(porProduto.get(sku.produto) ?? []), sku]);
    for (const texto of [sku.sku, semCaixa(sku.nome)]) porTexto.set(texto, (porTexto.get(texto) ?? new Set()).add(sku.produto));
  }
  const vistas = new Map<string, number>();
  for (const v of visitas) {
    const daVisita = new Set(v.produtos.flatMap((p) => [...(porTexto.get(p) ?? porTexto.get(semCaixa(p)) ?? [])]));
    for (const produto of daVisita) vistas.set(produto, (vistas.get(produto) ?? 0) + 1);
  }
  return [...vistas].flatMap(([produto, peso]) => {
    const ativos = porProduto.get(produto)!.filter((s) => s.ativo);
    return ativos.length && ativos.every((s) => s.estoque === 0) ? [{ id: produto, nome: ativos[0].nome, peso }] : [];
  }).sort(porPeso);
}

// ── Href e calar ───────────────────────────────────────────────────────────

const TELA: Record<TipoDeAviso, string> = {
  gasto_sem_venda: "/painel/resultados?periodo=7d&por=campanha&",
  gasto_sem_contato: "/painel/resultados?periodo=7d&por=campanha&",
  pagina_sem_visita: "/painel/resultados?periodo=7d&por=campanha&",
  gasto_pagina_pausada: "/painel/pages?",
  sem_estoque: "/painel/resultados?periodo=7d&por=produto&",
  queda_visita: "/painel/resultados?periodo=7d&",
  frete: "/painel/resultados?periodo=7d&",
};

/** Só tipo e ids: o `href` é legível por todo membro da loja, então nunca leva dinheiro nem nome. */
export const hrefDoAviso = (tipo: TipoDeAviso, ids: readonly string[]): string =>
  `${TELA[tipo]}aviso=${tipo}&obj=${[...ids].sort().map(encodeURIComponent).join(",")}`;

export function lerHref(href: string | null | undefined): { tipo: TipoDeAviso; ids: string[] } | null {
  if (!href) return null;
  const busca = new URLSearchParams(href.split("?")[1] ?? "");
  const tipo = TIPOS_DE_AVISO.find((t) => t === busca.get("aviso"));
  const ids = busca.get("obj")?.split(",").filter(Boolean) ?? [];
  return tipo && ids.length ? { tipo, ids } : null;
}

const chave = (tipo: TipoDeAviso, id: string) => `${tipo}:${id}`;
const vale = (ate: unknown, agora: Date): boolean => typeof ate === "string" && Date.parse(ate) > agora.getTime();

/** O objeto deste tipo está calado? */
export const calados = (mapa: Record<string, unknown>, tipo: TipoDeAviso, agora: Date) => (id: string): boolean =>
  vale(mapa[chave(tipo, id)], agora);

/** `journey_sites.muted_alerts` com os objetos calados por 7 dias, já sem as chaves vencidas. */
export function comAvisoCalado(
  mapa: Record<string, unknown>, tipo: TipoDeAviso, ids: readonly string[], agora: Date,
): Record<string, string> {
  const ate = new Date(agora.getTime() + DIAS_CALADO * DIA_MS).toISOString();
  return Object.fromEntries([
    ...Object.entries(mapa).filter((e): e is [string, string] => vale(e[1], agora)),
    ...ids.map((id) => [chave(tipo, id), ate] as const),
  ]);
}

// ── Textos ─────────────────────────────────────────────────────────────────

export type Conteudo =
  | { tipo: "gasto_sem_venda" | "gasto_sem_contato" | "gasto_pagina_pausada" | "pagina_sem_visita" | "sem_estoque"; objetos: Objeto[] }
  /** `dia` é D-1, `AAAA-MM-DD`. */
  | { tipo: "queda_visita"; ontem: number; media: number; dia: string }
  | { tipo: "frete"; ontem: ContaDoFrete; normal: ContaDoFrete };

function porPeso(a: Objeto, b: Objeto): number {
  return b.peso - a.peso || a.id.localeCompare(b.id);
}

const inteiro = (n: number) => Math.round(n).toLocaleString("pt-BR");

/** "R$ 132", com centavos só quando houver. */
function reais(v: number): string {
  const casas = centavos(v) % 100 ? 2 : 0;
  return `R$ ${(centavos(v) / 100).toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas })}`;
}

const nomes = (objetos: readonly Objeto[]) => [...objetos].sort(porPeso).slice(0, 3).map((o) => o.nome.slice(0, 60)).join(", ");
const soma = (objetos: readonly Objeto[]) => objetos.reduce((s, o) => s + (o.valor ?? 0), 0);

const DIAS_DA_SEMANA = [
  "dos últimos 4 domingos", "das últimas 4 segundas-feiras", "das últimas 4 terças-feiras", "das últimas 4 quartas-feiras",
  "das últimas 4 quintas-feiras", "das últimas 4 sextas-feiras", "dos últimos 4 sábados",
];

/** `comValor: false` é o texto que se grava quando não há como selar: nenhum valor em reais. */
export function textoDoAviso(c: Conteudo, comValor = true): { title: string; body: string } {
  if (c.tipo === "queda_visita") {
    const foram = c.ontem === 1 ? "foi 1 visita" : `foram ${inteiro(c.ontem)} visitas`;
    const dia = DIAS_DA_SEMANA[new Date(`${c.dia}T12:00:00Z`).getUTCDay()];
    return { title: "Menos visitas ontem", body: `Ontem ${foram}; a média ${dia} foi ${inteiro(c.media)}.` };
  }
  if (c.tipo === "frete") {
    const pct = (f: ContaDoFrete) => `${Math.round((f.abandonou / f.total) * 100)}%`;
    return {
      title: "Mais gente parando no frete",
      body: `Ontem, ${inteiro(c.ontem.abandonou)} de ${inteiro(c.ontem.total)} que calcularam o frete não foram para o pagamento (${pct(c.ontem)}). O normal da loja é ${pct(c.normal)}.`,
    };
  }
  const n = c.objetos.length;
  const um = n === 1;
  const nome = c.objetos[0].nome.slice(0, 60);
  const lista = nomes(c.objetos);
  const titulo = (singular: string, plural: string) => (um ? singular : `${n} ${plural}`);
  switch (c.tipo) {
    case "gasto_sem_venda":
    case "gasto_sem_contato": {
      const venda = c.tipo === "gasto_sem_venda";
      const falta = venda ? "nenhuma venda foi ligada" : "nenhum contato novo foi ligado";
      const gasto = comValor ? `${reais(soma(c.objetos))} em 3 dias` : "nos últimos 3 dias";
      const fim = venda ? "sem venda" : "sem contato novo";
      return {
        title: titulo(`Anúncio gastando ${fim}`, `anúncios gastando ${fim}`),
        body: um ? `${nome} gastou ${gasto} e ${falta} a ele.` : `${n} anúncios gastaram ${gasto} e ${falta} a eles: ${lista}.`,
      };
    }
    case "pagina_sem_visita": {
      const porque = "a página pode estar fora do ar ou o link mudou.";
      const cliques = `${inteiro(soma(c.objetos))} cliques e nenhuma visita chegou`;
      return {
        title: titulo("Anúncio com clique e sem visita", "anúncios com clique e sem visita"),
        body: um ? `${nome} teve ${cliques}: ${porque}` : `${n} anúncios tiveram ${cliques}: ${lista}. A ${porque.slice(2)}`,
      };
    }
    case "gasto_pagina_pausada":
      return {
        title: titulo("Anúncio gastando em página fora do ar", "anúncios gastando em página fora do ar"),
        body: um
          ? `${nome} leva para uma página pausada ou fora do ar na Girumo.`
          : `${n} anúncios levam para uma página pausada ou fora do ar na Girumo: ${lista}.`,
      };
    case "sem_estoque":
      return {
        title: titulo("Produto sem estoque com visita de anúncio", "produtos sem estoque com visita de anúncio"),
        body: um
          ? `${nome} está sem estoque na Yampi e teve visita de anúncio nos últimos 7 dias.`
          : `${n} produtos estão sem estoque na Yampi e tiveram visita de anúncio nos últimos 7 dias: ${lista}.`,
      };
  }
}
