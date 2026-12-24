import "server-only";

import { caminhoLimpo } from "@/lib/jornada/caminho";
import { novaChave } from "@/lib/jornada/codigo";
import { classificarEntrada } from "@/lib/jornada/entrada";
import { PROIBIDO_RE, type EntradaDaVisita } from "@/lib/jornada/pacote";
import type { Superficie } from "@/lib/jornada/tipos";
import { sha256Hex } from "@/lib/meta/dados-do-cliente";
import * as fontes from "@/lib/stores/jornada-fontes";
import { vendasDesde, type PontoDaVenda } from "@/lib/stores/jornada-pedidos";
import * as antigos from "@/lib/stores/jornada-reprocessar";
import type { CadastroAntigo, EtapaDeCadastro, LerCadastros, OrigemAntiga } from "@/lib/stores/jornada-reprocessar";
import { enderecosDaLoja, lerSite } from "@/lib/stores/jornada-sites";
import { creditarVendas } from "@/lib/stores/jornada-vendas";
import { gravarPacote, identificar, type CorpoDaIngestao } from "@/lib/stores/jornada-visitas";

import { telefoneDePessoa } from "./bling";
import { motivoSemDado, type FonteAberta } from "./rodada";

/**
 * Os dias antes de a Jornada ligar: cada cadastro e cada conversa que a Girumo já tinha vira uma visita `retroativo`, que
 * vale para o crédito e não conta como visita, e o crédito das vendas é refeito. Pode repetir: as chaves saem da linha
 * lida. Para no prazo e continua na chamada seguinte, do ponto guardado em `journey_sources` (fonte `reprocessar`).
 */

const FONTE = "reprocessar";
const LOTE = 100;
const DIA_MS = 24 * 3_600_000;
const ETAPAS = ["site", "pagina", "chat", "vendas"] as const;
type Etapa = (typeof ETAPAS)[number];

export type DepsDoReprocesso = {
  abrir: (tenantId: string, fonte: string) => Promise<FonteAberta | null>;
  avancar: typeof fontes.avancarFonte;
  fechar: (...a: Parameters<typeof fontes.fecharFonte>) => Promise<void>;
  loja: (tenantId: string) => Promise<{ dominios: string[]; telefones: string[] }>;
  esquecidos: typeof antigos.telefonesEsquecidos;
  ler: Record<EtapaDeCadastro, LerCadastros>;
  medidas: typeof antigos.comVisitaMedida;
  gravarPacote: typeof gravarPacote;
  identificar: typeof identificar;
  vendasDesde: typeof vendasDesde;
  creditar: typeof creditarVendas;
};
export const DEPS_DO_REPROCESSO: DepsDoReprocesso = {
  abrir: (tenantId, fonte) => fontes.abrirFonte(tenantId, fonte),
  avancar: fontes.avancarFonte,
  fechar: fontes.fecharFonte,
  loja: async (tenantId) => {
    const site = await lerSite(tenantId);
    return { dominios: (await enderecosDaLoja(site)).dominios, telefones: site.telefonesDaLoja };
  },
  esquecidos: antigos.telefonesEsquecidos,
  ler: { site: antigos.cadastrosDoSite, pagina: antigos.cadastrosDaPagina, chat: antigos.conversas },
  medidas: antigos.comVisitaMedida,
  gravarPacote,
  identificar,
  vendasDesde,
  creditar: creditarVendas,
};

/** As contas são desta chamada, não da soma delas. `visitas` conta também as que já existiam. */
export type Reprocesso = { terminou: boolean; visitas: number; puladas: number; vendas: number };

/**
 * Onde parou. `ate` é fixo desde a primeira chamada: cadastro que chega no meio é do dia a dia, não daqui. Vale por um dia;
 * depois, recomeça.
 */
type Andamento = { dias: number; desde: string; ate: string; etapa: Etapa | "fim"; depois: PontoDaVenda | null };

function lerAndamento(e: Record<string, unknown>, dias: number, agora: number): Andamento {
  const guardado = e as Partial<Andamento>;
  const recente = agora - Date.parse(guardado.ate ?? "") < DIA_MS;
  if (recente && guardado.dias === dias && ETAPAS.includes(guardado.etapa as Etapa) && guardado.desde && guardado.ate) {
    return { dias, desde: guardado.desde, ate: guardado.ate, etapa: guardado.etapa as Etapa, depois: guardado.depois ?? null };
  }
  return { dias, desde: new Date(agora - dias * DIA_MS).toISOString(), ate: new Date(agora).toISOString(), etapa: "site", depois: null };
}

/** Sempre a mesma para a mesma linha: repetir cai na mesma visita. */
function chaveDaLinha(papel: "visitante" | "visita", tenantId: string, etapa: Etapa, id: string): string {
  let volta = 0;
  return novaChave(() => Buffer.from(sha256Hex(`jornada:retroativo:${papel}:${tenantId}:${etapa}:${id}:${volta++}`), "hex"));
}

function queryDe(url: string | null): URLSearchParams {
  try {
    return new URL(url ?? "").searchParams;
  } catch {
    return new URLSearchParams();
  }
}

/** `?gclid=%00`: o que o banco não guarda faria a linha, e tudo depois dela, parar sempre no mesmo lugar. */
const queServe = (v: string | null | undefined): string | undefined => (v && !PROIBIDO_RE.test(v) ? v : undefined);

/** Coluna antes, URL depois. `null` = nada diz de onde veio. */
function entradaDe(o: OrigemAntiga, w: Superficie, dominios: readonly string[]): CorpoDaIngestao["entry"] {
  const q = queryDe(o.pagina);
  const de = (coluna: string | null | undefined, nome: string) => queServe(coluna) ?? queServe(q.get(nome));
  const u = {
    s: de(o.utm.source, "utm_source"), m: de(o.utm.medium, "utm_medium"), c: de(o.utm.campaign, "utm_campaign"),
    t: de(o.utm.term, "utm_term"), n: de(o.utm.content, "utm_content"),
  };
  const x: NonNullable<EntradaDaVisita["x"]> = { ...o.x };
  for (const k of ["fbclid", "gclid", "gbraid", "wbraid", "ttclid"] as const) x[k] ??= queServe(q.get(k));
  const pagina = o.pagina ? caminhoLimpo(o.pagina) : null;
  const vindoDe = o.referrer ? caminhoLimpo(o.referrer)?.host : undefined;
  const r = vindoDe && !dominios.includes(vindoDe) && vindoDe !== pagina?.host ? vindoDe : undefined;
  const clique = x.fbclid ?? x.gclid ?? x.gbraid ?? x.wbraid ?? x.ttclid;
  if (!pagina && !r && !clique && !Object.values(u).some(Boolean)) return null;
  const anuncio = q.get("ad_id") ?? "";
  const c = classificarEntrada({ w, h: pagina?.host ?? "loja.invalid", p: pagina?.caminho ?? "/", r, u, a: /^\d{1,25}$/.test(anuncio) ? anuncio : undefined, x });
  return {
    landing_host: pagina?.host ?? null, landing_path: pagina?.caminho ?? null, referrer_host: r ?? null,
    utm_source: u.s ?? null, utm_medium: u.m ?? null, utm_campaign: u.c ?? null, utm_term: u.t ?? null, utm_content: u.n ?? null,
    channel: c.canal, kind: c.tipo, campaign: c.campanha, adset: c.conjunto, ad: c.anuncio, ad_id: c.anuncioId, keyword: c.palavra,
    fbclid: x.fbclid ?? null, gclid: x.gclid ?? null, gbraid: x.gbraid ?? null, wbraid: x.wbraid ?? null, ttclid: x.ttclid ?? null,
    fbc: x.fbc ?? null, fbp: x.fbp ?? null,
  };
}

type Loja = { tenantId: string; dominios: string[]; telefones: ReadonlySet<string>; esquecidos: ReadonlyMap<string, number> };

/** `true` = a visita está lá, nova ou de antes. */
async function gravarCadastro(deps: DepsDoReprocesso, loja: Loja, etapa: EtapaDeCadastro, l: CadastroAntigo): Promise<boolean> {
  const chave = telefoneDePessoa(l.telefone, loja.telefones);
  // Conversa que não virou cadastro tem visita, sem pessoa. Cadastro sem telefone que sirva não diz de quem é.
  if (!chave && !(etapa === "chat" && l.telefone === null)) return false;
  const quando = new Date(l.em);
  if (chave && quando.getTime() <= (loja.esquecidos.get(chave) ?? -Infinity)) return false;
  const entry = entradaDe(l.origem, etapa, loja.dominios);
  if (!entry) return false;
  const [visitante, visita] = [chaveDaLinha("visitante", loja.tenantId, etapa, l.id), chaveDaLinha("visita", loja.tenantId, etapa, l.id)];
  const gravada = await deps.gravarPacote(loja.tenantId, {
    visitor_key: visitante, visit_key: visita, at: l.em, device: null, consent: "sem_resposta", consent_version: null,
    origin: "retroativo", surface: etapa, entry, city: null, region: null, events: [], pages: [],
  });
  // A visita trocou de visitante: a pessoa pediu para ser esquecida depois do primeiro reprocessamento.
  if (!gravada.visitanteId) return false;
  // Só o telefone. O e-mail foi digitado, pode ser de outra pessoa, e por esta via juntaria as duas.
  if (chave) {
    await deps.identificar(loja.tenantId, { visitante, visita, chaves: [{ tipo: "telefone", valor: chave }], via: "retroativo", leadId: null, quando });
  }
  return true;
}

/** O banco recusou o dado desta linha, e recusaria sempre. `22P0x` = nem virou jsonb. */
const recusado = (e: unknown): boolean => e instanceof Error && /^journey_(?:ingest|identify): (?:P0001|22P0[25])$/.test(e.message);

export async function reprocessar(
  tenantId: string,
  dias: number,
  { agora, acabou }: { agora: () => number; acabou: () => boolean },
  deps: DepsDoReprocesso = DEPS_DO_REPROCESSO,
): Promise<Reprocesso | { ocupado: true }> {
  const aberta = await deps.abrir(tenantId, FONTE);
  if (!aberta) return { ocupado: true };
  const conta: Reprocesso = { terminou: false, visitas: 0, puladas: 0, vendas: 0 };
  let a = lerAndamento(aberta.estado, dias, agora());
  const avancar = async (muda: Partial<Andamento>) => {
    const novo = { ...a, ...muda };
    await deps.avancar(aberta, null, novo);
    a = novo;
  };
  try {
    let loja: Loja | null = null;
    while (a.etapa !== "fim" && !acabou()) {
      const etapa: Etapa = a.etapa;
      const ultimaDaEtapa = { etapa: ETAPAS[ETAPAS.indexOf(etapa) + 1] ?? ("fim" as const), depois: null };
      if (etapa === "vendas") {
        const vendas = await deps.vendasDesde(tenantId, new Date(a.desde), a.depois, LOTE);
        if (vendas.length > 0) await deps.creditar(tenantId, vendas.map((v) => v.id));
        conta.vendas += vendas.length;
        await avancar(vendas.length < LOTE ? ultimaDaEtapa : { depois: vendas[vendas.length - 1] });
        continue;
      }
      loja ??= await abrirLoja(deps, tenantId);
      // A cada lote: quem pede para ser esquecida no meio não pode voltar pelo lote seguinte.
      loja.esquecidos = await deps.esquecidos(tenantId);
      const linhas = await deps.ler[etapa](tenantId, a, a.depois, LOTE);
      const medidas = await deps.medidas(tenantId, etapa, linhas);
      let ultima: CadastroAntigo | null = null;
      try {
        for (const l of linhas) {
          if (acabou()) break;
          let entrou = false;
          try {
            entrou = !l.esquecido && !l.daConversa && !medidas.has(l.id) && (await gravarCadastro(deps, loja, etapa, l));
          } catch (e) {
            if (!recusado(e)) throw e;
            console.warn(`[jornada/reprocessar] loja ${tenantId}: ${etapa} ${l.id} recusado`);
          }
          if (entrou) conta.visitas += 1;
          else conta.puladas += 1;
          ultima = l;
        }
      } finally {
        const acabaram = linhas.length < LOTE && ultima === (linhas.at(-1) ?? null);
        if (acabaram) await avancar(ultimaDaEtapa);
        else if (ultima) await avancar({ depois: { id: ultima.id, em: ultima.em } });
      }
    }
    conta.terminou = a.etapa === "fim";
    await deps.fechar({ ...aberta, estado: a }, { ok: true, aviso: null, feitas: conta.visitas });
    return conta;
  } catch (e) {
    // Sem fechar, a trava vence sozinha; o erro que importa é o de cima.
    await deps.fechar({ ...aberta, estado: a }, { ok: false, aviso: motivoSemDado(e), feitas: 0 }).catch(() => {});
    throw e;
  }
}

async function abrirLoja(deps: DepsDoReprocesso, tenantId: string): Promise<Loja> {
  const { dominios, telefones } = await deps.loja(tenantId);
  return { tenantId, dominios, telefones: new Set(telefones), esquecidos: new Map() };
}
