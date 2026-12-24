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
import { esquecer, gravarPacote, identificar, type CorpoDaIngestao } from "@/lib/stores/jornada-visitas";
import { getJourneyEnabled } from "@/lib/stores/tenant-settings";

import { telefoneDePessoa } from "./bling";
import { motivoSemDado, type FonteAberta } from "./rodada";

/**
 * Os dias antes de a Jornada ligar: cada cadastro e cada conversa que a Girumo já tinha vira uma visita `retroativo`, que
 * vale para o crédito e não conta como visita, e o crédito das vendas é refeito. Pode repetir: as chaves saem da linha
 * lida. Para no prazo e continua na chamada seguinte, do ponto guardado em `journey_sources` (fonte `reprocessar`).
 *
 * `percorrer` é o trabalho numa fonte já aberta: o botão do admin (`reprocessar`) e a tarefa do cron (`noventa-dias.ts`)
 * abrem e fecham a trava em volta dele.
 */

export const FONTE_DO_REPROCESSO = "reprocessar";
const LOTE = 100;
const DIA_MS = 24 * 3_600_000;
const ETAPAS = ["site", "pagina", "chat", "vendas"] as const;
type Etapa = (typeof ETAPAS)[number];
/** A volta que o cron faz sozinho. */
export const DIAS_AUTOMATICOS = 90;

export type DepsDoReprocesso = {
  abrir: (tenantId: string, fonte: string) => Promise<FonteAberta | null>;
  avancar: typeof fontes.avancarFonte;
  fechar: (...a: Parameters<typeof fontes.fecharFonte>) => Promise<void>;
  /** A Jornada da loja, lida antes de cada lote: desligada no meio, a volta para. */
  ligada: (tenantId: string) => Promise<boolean>;
  loja: (tenantId: string) => Promise<{ dominios: string[]; telefones: string[] }>;
  esquecidos: typeof antigos.telefonesEsquecidos;
  ler: Record<EtapaDeCadastro, LerCadastros>;
  medidas: typeof antigos.comVisitaMedida;
  gravarPacote: typeof gravarPacote;
  identificar: typeof identificar;
  visitantes: typeof antigos.visitantesDasChaves;
  esquecer: typeof esquecer;
  conversasMarcadas: typeof antigos.conversasMarcadasSemCadastro;
  apagarSemPessoa: typeof antigos.apagarVisitantesSemPessoa;
  vendasDesde: typeof vendasDesde;
  creditar: typeof creditarVendas;
};
export const DEPS_DO_REPROCESSO: DepsDoReprocesso = {
  abrir: (tenantId, fonte) => fontes.abrirFonte(tenantId, fonte),
  avancar: fontes.avancarFonte,
  fechar: fontes.fecharFonte,
  ligada: getJourneyEnabled,
  loja: async (tenantId) => {
    const site = await lerSite(tenantId);
    return { dominios: (await enderecosDaLoja(site)).dominios, telefones: site.telefonesDaLoja };
  },
  esquecidos: antigos.telefonesEsquecidos,
  ler: { site: antigos.cadastrosDoSite, pagina: antigos.cadastrosDaPagina, chat: antigos.conversas },
  medidas: antigos.comVisitaMedida,
  gravarPacote,
  identificar,
  visitantes: antigos.visitantesDasChaves,
  esquecer,
  conversasMarcadas: antigos.conversasMarcadasSemCadastro,
  apagarSemPessoa: antigos.apagarVisitantesSemPessoa,
  vendasDesde,
  creditar: creditarVendas,
};

/** As contas são desta chamada, não da soma delas. `visitas` conta também as que já existiam. */
export type Reprocesso = { terminou: boolean; visitas: number; puladas: number; vendas: number };

/**
 * Onde parou. `ate` é fixo desde a primeira chamada: cadastro que chega no meio é do dia a dia, não daqui. Os cinco
 * últimos são a soma da volta inteira, só números, e zeram na volta nova (`ms` = o tempo gasto nela). `falhas` e `parou`
 * (`noventa-dias.ts`) não passam por aqui: qualquer gravação do andamento os apaga.
 */
export type Andamento = {
  dias: number; desde: string; ate: string; etapa: Etapa | "fim"; depois: PontoDaVenda | null;
  rodadas: number; visitas: number; puladas: number; vendas: number; ms: number;
};

const numero = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** No botão, o ponto vale por um dia; depois, recomeça. No automático, vale enquanto a volta não acabar. */
function lerAndamento(e: Record<string, unknown>, dias: number, agora: number, automatico: boolean): Andamento {
  const g = e as Partial<Andamento>;
  const serve = automatico || agora - Date.parse(g.ate ?? "") < DIA_MS;
  if (serve && g.dias === dias && ETAPAS.includes(g.etapa as Etapa) && g.desde && g.ate) {
    return {
      dias, desde: g.desde, ate: g.ate, etapa: g.etapa as Etapa, depois: g.depois ?? null,
      rodadas: numero(g.rodadas), visitas: numero(g.visitas), puladas: numero(g.puladas), vendas: numero(g.vendas), ms: numero(g.ms),
    };
  }
  return {
    dias, desde: new Date(agora - dias * DIA_MS).toISOString(), ate: new Date(agora).toISOString(), etapa: "site", depois: null,
    rodadas: 0, visitas: 0, puladas: 0, vendas: 0, ms: 0,
  };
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
    t: de(o.utm.term, "utm_term"), n: de(o.utm.content, "utm_content"), i: queServe(q.get("utm_id")),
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

/** A pessoa deste telefone pediu para ser esquecida depois do cadastro. */
const esquecidaPeloTelefone = (chave: string, l: CadastroAntigo, esquecidos: Loja["esquecidos"]): boolean =>
  Date.parse(l.em) <= (esquecidos.get(chave) ?? -Infinity);

/** `true` = a visita está lá, nova ou de antes. `vaiGravar` é chamada antes da primeira escrita. */
async function gravarCadastro(deps: DepsDoReprocesso, loja: Loja, etapa: EtapaDeCadastro, l: CadastroAntigo, vaiGravar: () => void): Promise<boolean> {
  const chave = telefoneDePessoa(l.telefone, loja.telefones);
  // Conversa que não virou cadastro tem visita, sem pessoa. Cadastro sem telefone que sirva não diz de quem é.
  if (!chave && !(etapa === "chat" && l.telefone === null)) return false;
  const quando = new Date(l.em);
  if (chave && esquecidaPeloTelefone(chave, l, loja.esquecidos)) return false;
  const entry = entradaDe(l.origem, etapa, loja.dominios);
  if (!entry) return false;
  const [visitante, visita] = [chaveDaLinha("visitante", loja.tenantId, etapa, l.id), chaveDaLinha("visita", loja.tenantId, etapa, l.id)];
  vaiGravar();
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

/**
 * `journey_forget` pode rodar entre a leitura do lote e a gravação, e a linha recriaria a pessoa. Depois de gravar, o lote é
 * relido: do que foi percorrido e está esquecido, o navegador com a chave da linha foi escrito depois do esquecimento
 * (`journey_forget` troca a chave dos dela). Com pessoa, esquece de novo; sem pessoa, apaga. A marca vale em qualquer
 * tempo: é o que recupera a volta que morreu entre gravar e varrer. O telefone só vale se entrou na lista durante o lote:
 * o que já estava nela pode ser de quem voltou por vontade própria (venda em `orders` não diz a hora). Lança = o ponto
 * não anda.
 */
async function varrer(
  deps: DepsDoReprocesso,
  loja: Loja,
  etapa: EtapaDeCadastro,
  a: Andamento,
  percorridas: readonly CadastroAntigo[],
  gravou: boolean,
): Promise<void> {
  if (percorridas.length === 0) return;
  let frescas = new Map<string, CadastroAntigo>();
  let esquecidos = loja.esquecidos;
  if (gravou) {
    const [linhas, depois] = await Promise.all([deps.ler[etapa](loja.tenantId, a, a.depois, LOTE), deps.esquecidos(loja.tenantId)]);
    frescas = new Map(linhas.map((l) => [l.id, l]));
    esquecidos = depois;
  }
  const chaves = percorridas
    .filter((l) => {
      const agora = frescas.get(l.id) ?? l;
      const chave = telefoneDePessoa(agora.telefone, loja.telefones);
      const noMeio = chave !== null && esquecidaPeloTelefone(chave, agora, esquecidos) && !esquecidaPeloTelefone(chave, agora, loja.esquecidos);
      return agora.esquecido || noMeio;
    })
    .map((l) => chaveDaLinha("visitante", loja.tenantId, etapa, l.id));
  if (chaves.length === 0) return;
  const achados = await deps.visitantes(loja.tenantId, chaves);
  for (const pessoa of new Set(achados.flatMap((g) => g.pessoaId ?? []))) await deps.esquecer(loja.tenantId, pessoa);
  const soltos = achados.filter((g) => g.pessoaId === null).map((g) => g.chave);
  if (soltos.length > 0) await deps.apagarSemPessoa(loja.tenantId, soltos);
}

/**
 * Antes do fim: um esquecer que ainda corria quando o lote foi relido deixa a conversa sem cadastro com o navegador dela
 * na visita. Só sai visitante sem pessoa.
 */
async function varrerConversas(deps: DepsDoReprocesso, tenantId: string, a: Andamento): Promise<void> {
  const ids = await deps.conversasMarcadas(tenantId, a);
  if (ids.length > 0) await deps.apagarSemPessoa(tenantId, ids.map((id) => chaveDaLinha("visitante", tenantId, "chat", id)));
}

/** O banco recusou o dado desta linha, e recusaria sempre. `22P0x` = nem virou jsonb. */
const recusado = (e: unknown): boolean => e instanceof Error && /^journey_(?:ingest|identify): (?:P0001|22P0[25])$/.test(e.message);

export type Volta = {
  /** O `state` da fonte aberta. */
  estado: Record<string, unknown>;
  dias: number;
  /** `true` = o cron: continua a volta de qualquer idade, e não mexe na terminada nem na parada. */
  automatico: boolean;
  agora: () => number;
  acabou: () => boolean;
  /** Grava o andamento na fonte. Só depois de gravado o que ele cobre. */
  avancar: (novo: Andamento) => Promise<void>;
};

/** `andamento: null` = não havia o que fazer, e nada foi gravado. */
export async function percorrer(
  tenantId: string,
  { estado, dias, automatico, agora, acabou, avancar: gravar }: Volta,
  deps: DepsDoReprocesso = DEPS_DO_REPROCESSO,
): Promise<Reprocesso & { andamento: Andamento | null }> {
  const conta: Reprocesso = { terminou: false, visitas: 0, puladas: 0, vendas: 0 };
  const feita = estado.etapa === "fim" && estado.dias === dias;
  if (automatico && (feita || estado.parou === true)) {
    return { ...conta, terminou: feita, andamento: null };
  }
  let a = lerAndamento(estado, dias, agora(), automatico);
  const antes = a;
  let marca = agora();
  const avancar = async (muda: Partial<Andamento>) => {
    const em = agora();
    const novo: Andamento = {
      ...a, ...muda,
      rodadas: antes.rodadas + 1, visitas: antes.visitas + conta.visitas, puladas: antes.puladas + conta.puladas,
      vendas: antes.vendas + conta.vendas, ms: a.ms + Math.max(0, em - marca),
    };
    await gravar(novo);
    a = novo;
    marca = em;
  };
  let loja: Loja | null = null;
  while (a.etapa !== "fim" && !acabou()) {
    if (!(await deps.ligada(tenantId))) break;
    const etapa: Etapa = a.etapa;
    const ultimaDaEtapa = { etapa: ETAPAS[ETAPAS.indexOf(etapa) + 1] ?? ("fim" as const), depois: null };
    if (etapa === "vendas") {
      const vendas = await deps.vendasDesde(tenantId, new Date(a.desde), a.depois, LOTE);
      if (vendas.length > 0) await deps.creditar(tenantId, vendas.map((v) => v.id));
      conta.vendas += vendas.length;
      if (vendas.length < LOTE) await varrerConversas(deps, tenantId, a);
      await avancar(vendas.length < LOTE ? ultimaDaEtapa : { depois: vendas[vendas.length - 1] });
      continue;
    }
    loja ??= await abrirLoja(deps, tenantId);
    // A cada lote: quem pede para ser esquecida no meio não pode voltar pelo lote seguinte.
    loja.esquecidos = await deps.esquecidos(tenantId);
    const linhas = await deps.ler[etapa](tenantId, a, a.depois, LOTE);
    const medidas = await deps.medidas(tenantId, etapa, linhas);
    let ultima: CadastroAntigo | null = null;
    let recusadas = 0;
    /** Com a que caiu no meio da gravação, se houve. */
    const percorridas: CadastroAntigo[] = [];
    let gravou = false;
    try {
      for (const l of linhas) {
        if (acabou()) break;
        percorridas.push(l);
        let entrou = false;
        try {
          entrou = !l.esquecido && !l.daConversa && !medidas.has(l.id) && (await gravarCadastro(deps, loja, etapa, l, () => { gravou = true; }));
        } catch (e) {
          if (!recusado(e)) throw e;
          recusadas += 1;
        }
        if (entrou) conta.visitas += 1;
        else conta.puladas += 1;
        ultima = l;
      }
    } finally {
      if (recusadas > 0) console.warn(`[jornada/reprocessar] loja ${tenantId}: ${etapa}: ${recusadas} recusadas`);
      // Antes de o ponto andar: se a varredura falha, o lote é lido de novo.
      await varrer(deps, loja, etapa, a, percorridas, gravou);
      const acabaram = linhas.length < LOTE && ultima === (linhas.at(-1) ?? null);
      if (acabaram) await avancar(ultimaDaEtapa);
      else if (ultima) await avancar({ depois: { id: ultima.id, em: ultima.em } });
    }
  }
  return { ...conta, terminou: a.etapa === "fim", andamento: a };
}

/** O botão do admin: abre a trava, percorre e fecha. */
export async function reprocessar(
  tenantId: string,
  dias: number,
  { agora, acabou }: { agora: () => number; acabou: () => boolean },
  deps: DepsDoReprocesso = DEPS_DO_REPROCESSO,
): Promise<Reprocesso | { ocupado: true }> {
  const aberta = await deps.abrir(tenantId, FONTE_DO_REPROCESSO);
  if (!aberta) return { ocupado: true };
  // Lido aqui para o fechamento: caindo antes de andar, o que fica já não traz `falhas` nem `parou`.
  let a = lerAndamento(aberta.estado, dias, agora(), false);
  try {
    const avancar = async (novo: Andamento) => {
      await deps.avancar(aberta, null, novo);
      a = novo;
    };
    const { andamento, ...conta } = await percorrer(tenantId, { estado: a, dias, automatico: false, agora, acabou, avancar }, deps);
    await deps.fechar({ ...aberta, estado: andamento ?? a }, { ok: true, aviso: null, feitas: conta.visitas });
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
