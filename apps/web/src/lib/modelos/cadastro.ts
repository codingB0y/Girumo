import "server-only";

import { createHash } from "node:crypto";
import { after } from "next/server";

import { buildCapiPayload, sendCapiEvent } from "@/lib/campaigns/meta-capi";
import { readIntegracoes, type Integracoes } from "@/lib/campaigns/settings";
import { lerCadastro, type CadastroDoSite } from "@/lib/integracoes/cadastro-do-site";
import { podeAnuncio } from "@/lib/jornada/aviso";
import { CHAVE_RE } from "@/lib/jornada/codigo";
import { conversaoNaHora } from "@/lib/jornada/conversoes/na-hora";
import { caminhoSeguro, insistir, mandarPelaFila, obedeceAoAviso, podeMandar, type Caminho } from "@/lib/jornada/conversoes/troca";
import { respostaDoAviso } from "@/lib/jornada/servidor";
import { BOT_UA } from "@/lib/links/bot-ua";
import { readCookie } from "@/lib/links/deep-link";
import { urlSemRef } from "@/lib/links/ig-ref";
import { isFirstPartyHost } from "@/lib/custom-domains/host";
import { chaveDoTelefone } from "@/lib/pages/phone";
import { getPublicSiteUrl } from "@/lib/brand";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { getCampaignGroupById } from "@/lib/stores/campaign-groups";
import { jornadaLigada, lerSite, marcaDaLoja } from "@/lib/stores/jornada-sites";
import { gravarPacote, guardarResposta, identificar, origemParaCadastro, respostaDoVisitante, type OrigemParaCadastro } from "@/lib/stores/jornada-visitas";
import { gravarCadastroDaPagina } from "@/lib/stores/site-captures";
import { telefoneEmOptout } from "@/lib/stores/optouts";
import { getTrackedLinkBySlug } from "@/lib/stores/tracked-links";

/**
 * O cadastro de quem deixa o WhatsApp numa página-modelo (grupo VIP; o quiz usa o mesmo). Quem chama já achou a loja,
 * a campanha publicada e conferiu o telefone: daqui sai a linha em `site_captures`, a pessoa na Jornada, UM Lead e o
 * link do grupo com o `cid`. A página que segue nela mesma (quiz) vale sem campanha e nunca leva o link.
 *
 * O grupo não espera a Jornada: a origem dela tem prazo, e identificar roda depois da resposta.
 */
export const DEPS = {
  linkPeloSlug: getTrackedLinkBySlug,
  campanha: getCampaignGroupById,
  gravar: gravarCadastroDaPagina,
  jornadaLigada,
  lerSite,
  respostaDoVisitante,
  origemParaCadastro,
  gravarPacote,
  identificar,
  guardarResposta,
  /** O contato bom (terminou o quiz), na hora. Nunca lança. */
  conversaoNaHora,
  /** Por onde o Lead do servidor sai nesta loja, e se pode. */
  caminho: (tenantId: string): Promise<Caminho> => caminhoSeguro(tenantId),
  pode: podeMandar,
  pelaFila: mandarPelaFila,
  /** Quem pediu para sair não vira evento nem no navegador. */
  naLista: telefoneEmOptout,
  /** O caminho antigo: sai quando todas as lojas trocarem para a fila. */
  enviarCapi: sendCapiEvent,
  limitar: checkRateLimit,
  depois: (tarefa: () => Promise<unknown>): void => after(tarefa),
  prazoMs: 600,
};
export type DepsDoCadastro = typeof DEPS;

export type PedidoDeCadastro = {
  tenantId: string;
  /** `grupoSlug`: o slug do link da campanha, lido da página publicada. null só com `naPagina`. */
  campanha: { id: string; grupoSlug: string } | null;
  /** Só no modelo com `cadastro`: a pessoa segue na página. `pixel` = o da loja, para quando não há campanha. */
  naPagina: { paginaId: string; pixel: string | null; etiquetas: readonly string[] } | null;
  /** A página em que o formulário está. */
  pagina: URL;
  /** `document.referrer`, quando há JavaScript. */
  referrer: string | null;
  /** E.164, já conferido. */
  whatsapp: string;
  eventId: string;
  cookie: string | null;
  /** `sec-gpc: 1`: o navegador pede para não ser rastreado. */
  gpc: boolean;
  userAgent: string;
  ip: string | null;
  host: string;
};

export type Cadastrado = { redirect: string | null; pixel: string | null; evento: string; eventId: string };

const EVENT_ID_RE = /^[A-Za-z0-9_-]{8,100}$/;
/** O formato dos cookies do Meta (o mesmo de `cadastro-do-site.ts`). */
const COOKIE_DO_META = /^fb\.\d\.\d+\.[A-Za-z0-9_.-]{1,200}$/;
const PIXEL_RE = /^\d{5,20}$/;
const DIA_MS = 24 * 3_600_000;
/** Os tetos de `site_captures.tags`. */
const ETIQUETAS_MAX = 12;
const ETIQUETA_LETRAS = 40;

export const sha256 = (texto: string): string => createHash("sha256").update(texto).digest("hex");

export function eventIdValido(v: unknown): v is string {
  return typeof v === "string" && EVENT_ID_RE.test(v);
}

type Cookies = {
  chave: string | null;
  visita: string | null;
  /** A resposta ao aviso como está no cookie. */
  dita: string | null;
  resposta: { c: 1 | 2; versao: number } | null;
  fbc: string | null;
  fbp: string | null;
};

/** No host da Girumo, que é o mesmo para todas as lojas, os cookies da Jornada levam a marca da loja. */
function lerCookies(cabecalho: string | null, host: string, tenantId: string): Cookies {
  const sufixo = isFirstPartyHost(host) ? `_${marcaDaLoja(tenantId)}` : "";
  const chave = readCookie(cabecalho, `_gj${sufixo}`);
  const visita = readCookie(cabecalho, `_gjv${sufixo}`)?.split(".", 1)[0] ?? null;
  const dita = respostaDoAviso(cabecalho ?? "", sufixo);
  const [qual, versao] = dita?.split(".") ?? [];
  const meta = (nome: string) => {
    const v = readCookie(cabecalho, nome);
    return v && COOKIE_DO_META.test(v) ? v : null;
  };
  return {
    chave: chave && CHAVE_RE.test(chave) ? chave : null,
    visita: visita && CHAVE_RE.test(visita) ? visita : null,
    dita,
    resposta: dita ? { c: qual === "1" ? 1 : 2, versao: Number(versao) } : null,
    fbc: meta("_fbc"),
    fbp: meta("_fbp"),
  };
}

/** `lerCadastro` recusa o corpo inteiro por um campo torto: a página longa demais vai sem a query. */
function daUrl(p: PedidoDeCadastro, c: Cookies): CadastroDoSite {
  const href = p.pagina.href.length <= 2048 ? p.pagina.href : `${p.pagina.origin}/`;
  // O `_fbc` é de um clique: só o do clique desta URL. Sem clique na URL, só no domínio da loja: o da Girumo é de
  // todas as lojas.
  const fbclid = p.pagina.searchParams.get("fbclid");
  const fbc = c.fbc && (fbclid ? c.fbc.endsWith(`.${fbclid}`) : !isFirstPartyHost(p.host)) ? c.fbc : null;
  const lido = lerCadastro({
    whatsapp: p.whatsapp,
    page_url: href,
    event_id: p.eventId,
    ...(fbc ? { fbc } : {}),
    ...(c.fbp ? { fbp: c.fbp } : {}),
    referrer: p.referrer ?? undefined,
  });
  if (!lido.ok) throw new Error("cadastro fora do formato");
  return lido.cadastro;
}

/** `recusou`: "só medir" no cookie, ou GPC com o aviso ligado. `disse`: o aviso está ligado, e o cookie diz "pode" à versão atual. */
type Jornada = { origem: OrigemParaCadastro | null; podeIrAoMeta: boolean; aviso: boolean; recusou: boolean; disse: boolean };
const DESLIGADA = "desligada" as const;

/** O mesmo aviso de `lib/jornada/coletor.ts` (`podeIrAoMeta`). */
async function lerJornada(p: PedidoDeCadastro, c: Cookies, deps: DepsDoCadastro): Promise<Jornada | typeof DESLIGADA> {
  if (!(await deps.jornadaLigada(p.tenantId))) return DESLIGADA;
  const [site, guardada, origem] = await Promise.all([
    deps.lerSite(p.tenantId),
    c.chave ? deps.respostaDoVisitante(p.tenantId, c.chave) : ("sem_resposta" as const),
    // Sem visitante a busca é só pela pessoa: o anúncio do cadastro anterior dela não some.
    deps.origemParaCadastro(p.tenantId, c.chave ?? "", { whatsapp: p.whatsapp }),
  ]);
  // Com o aviso ligado, o "não me rastreie" do navegador vale sobre o "pode", como nas páginas.
  const aviso = site.aviso.modo === "aviso";
  const disse = aviso && !p.gpc && podeAnuncio(c.dita, site.aviso.versao);
  return { origem, podeIrAoMeta: guardada !== "so_medir" && (!aviso || disse), aviso, recusou: c.resposta?.c === 2 || (aviso && p.gpc), disse };
}

function comPrazo<T>(promessa: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const relogio = setTimeout(() => resolve(null), ms);
    void promessa.then(
      (v) => {
        clearTimeout(relogio);
        resolve(v);
      },
      () => {
        clearTimeout(relogio);
        resolve(null);
      },
    );
  });
}

/** Link de dentro (botão da bio, chat) tem UTM própria, e ela não toma o crédito do anúncio que trouxe a pessoa. */
function vemDeDentro(p: PedidoDeCadastro): boolean {
  try {
    const host = new URL(p.referrer ?? "").host;
    return host === p.pagina.host || host === new URL(getPublicSiteUrl()).host;
  } catch {
    return false;
  }
}

/**
 * A linha: a origem da Jornada vale sobre a da URL, menos quando a URL traz uma campanha que ela ainda não sabe (sem
 * visitante, ou anúncio recém-clicado que a etiqueta ainda não gravou). O `fbc` do cookie não entra num clique novo.
 */
function linha(p: PedidoDeCadastro, c: Cookies, url: CadastroDoSite, o: OrigemParaCadastro | null, podeIrAoMeta: boolean): CadastroDoSite {
  const daUrlGanha = !!url.utm.campaign && (!c.chave || !!url.fbclid || !vemDeDentro(p));
  const cadastro =
    o && !daUrlGanha
      ? {
          ...url,
          pageUrl: o.pagina ?? url.pageUrl,
          referrer: o.referrer,
          utm: o.utm,
          fbclid: o.fbclid,
          fbc: o.fbc ?? (o.fbclid ? null : url.fbc),
          fbp: o.fbp ?? url.fbp,
        }
      : url;
  return podeIrAoMeta ? cadastro : { ...cadastro, pageUrl: cadastro.pageUrl.split("?", 1)[0], fbclid: null, fbc: null, fbp: null };
}

/** A hora guardada no cookie. Sem ela, a mais velha que existe, como na etiqueta: não passa na frente de um "só medir" com hora. */
function horaDoPode(dita: string | null, agora: Date): string {
  const segundos = parseInt(dita?.split(".")[2] ?? "", 36) || 1;
  return new Date(Math.min(segundos * 1000, agora.getTime())).toISOString();
}

/**
 * Liga a pessoa ao navegador, e devolve quem ela é. `journey_identify` não cria visitante: a visita vai antes, sem evento.
 */
async function identificarNaJornada(p: PedidoDeCadastro, c: Cookies, j: Jornada, deps: DepsDoCadastro): Promise<string | null> {
  const telefone = chaveDoTelefone(p.whatsapp);
  if (!telefone) return null;
  const agora = new Date();
  // Cookie da visita vencido: liga só o navegador, sem inventar visita.
  const visitante = c.chave;
  let visita: string | null = null;
  // O pacote da etiqueta pode não ter chegado, ou nunca chegar: a resposta vai junto, com a hora em que foi dada, como iria nele.
  const daResposta = c.resposta?.c === 2 ? { consent: "so_medir" as const, consent_version: c.resposta.versao }
    : j.disse && c.resposta ? { consent: "pode" as const, consent_version: c.resposta.versao, consent_at: horaDoPode(c.dita, agora) }
    : { consent: "sem_resposta" as const, consent_version: null };
  if (c.chave && c.visita) {
    const gravada = await deps.gravarPacote(p.tenantId, {
      visitor_key: c.chave,
      visit_key: c.visita,
      at: agora.toISOString(),
      device: null,
      ...daResposta,
      origin: "etiqueta",
      surface: "pagina",
      entry: null,
      city: null,
      region: null,
      events: [],
      pages: [],
    });
    // Visita que é de outro visitante: cookie forjado.
    if (!gravada.visitaId) return null;
    visita = c.visita;
  }
  const pessoaId = await deps.identificar(p.tenantId, {
    visitante,
    visita,
    chaves: [{ tipo: "telefone", valor: telefone }],
    via: "formulario",
    leadId: null,
    quando: agora,
  });
  // Sem a visita, a resposta (ou a falta dela) não chegaria à pessoa.
  if (pessoaId && (j.recusou || (j.aviso && !visita))) {
    const resposta = j.recusou ? "so_medir" : j.disse ? "pode" : "sem_resposta";
    await deps.guardarResposta(p.tenantId, pessoaId, { resposta, versao: resposta === "sem_resposta" ? null : (c.resposta?.versao ?? null), quando: agora });
  }
  return pessoaId;
}

/** Roda depois da resposta e nunca lança: o log não leva telefone nem endereço. */
function agendar(oque: string, p: PedidoDeCadastro, deps: DepsDoCadastro, tarefa: () => Promise<void>): void {
  const falhou = () => console.error(`[cadastro da página] ${oque} ${p.tenantId}: falhou`);
  try {
    deps.depois(() => tarefa().catch(falhou));
  } catch {
    falhou();
  }
}

type LeadDaPagina = {
  meta: Integracoes["meta"];
  cadastro: CadastroDoSite;
  campanha: string;
  eventId: string;
  cadastroId: string;
  /** O "pode" no cookie deste pedido. */
  podeNaVersao: number | null;
  /** O cookie e a Jornada deixaram, no prazo da resposta. Sem isso, só a fila pode mandar, quando souber que pode. */
  liberado: boolean;
  /** Um Lead por número e campanha em 24 h: `true` = já teve. */
  repetido: () => Promise<boolean>;
  /** Resolve quando a pessoa foi ligada ao navegador. */
  identificada: () => Promise<string | null>;
};

/** O Lead do servidor: pela fila na loja que trocou, direto nas outras. */
async function leadPeloCaminho(p: PedidoDeCadastro, l: LeadDaPagina, deps: DepsDoCadastro): Promise<void> {
  const quando = new Date();
  const caminho = await deps.caminho(p.tenantId);
  if (!caminho.conversoes) {
    if (!l.liberado || !(await podeIrDireto(p, l, caminho, quando, deps))) return;
    return mandarLead(p, l.meta, l.cadastro, l.campanha, l.eventId, quando, deps);
  }
  // A falha vai para o log da outra tarefa.
  const pessoaId = await l.identificada().catch(() => null);
  // A recusa deste navegador só chega à fila pela pessoa: sem ela ligada, um "pode" antigo valeria no lugar.
  if (!l.liberado && (!pessoaId || (await l.repetido()))) return;
  await deps.pelaFila(
    p.tenantId, caminho.conversoes,
    [{ evento: "contato", plataforma: "meta", chave: l.eventId, em: quando, destino: l.meta.pixel_id, cadastroId: l.cadastroId }],
    { ip: p.ip, userAgent: p.userAgent, ...(l.liberado ? { pagina: urlSemRef(p.pagina) } : {}) },
  );
}

async function podeIrDireto(p: PedidoDeCadastro, l: LeadDaPagina, caminho: Caminho, em: Date, deps: DepsDoCadastro): Promise<boolean> {
  const obedece = obedeceAoAviso(caminho);
  if (obedece) await l.identificada().catch(() => undefined);
  try {
    return await insistir(() => deps.pode(p.tenantId, caminho, { evento: "contato", plataforma: "meta", em, telefone: p.whatsapp, cadastroId: l.cadastroId, podeNaVersao: l.podeNaVersao }));
  } catch {
    console.warn(`[cadastro da página] Lead ${p.tenantId}: permissão não lida`);
    // Sem aviso, não saber não muda o que sempre saiu.
    return !obedece;
  }
}

async function mandarLead(
  p: PedidoDeCadastro,
  meta: Integracoes["meta"],
  cadastro: CadastroDoSite,
  campanha: string,
  eventId: string,
  quando: Date,
  deps: DepsDoCadastro,
): Promise<void> {
  const payload = buildCapiPayload({
    eventName: meta.evento,
    eventId,
    eventTimeMs: quando.getTime(),
    sourceUrl: urlSemRef(p.pagina),
    clientIp: p.ip,
    userAgent: p.userAgent,
    fbclid: cadastro.fbclid,
    fbp: cadastro.fbp,
    campaignName: campanha,
    groupId: null,
    testCode: meta.test_code || undefined,
  });
  // O cookie guarda a hora do clique de verdade: vale mais que o montado agora.
  if (cadastro.fbc) payload.data[0].user_data.fbc = cadastro.fbc;
  const r = await deps.enviarCapi({ pixelId: meta.pixel_id, token: meta.capi_token, payload });
  if (!r.ok) console.warn(`[cadastro da página] Lead ${p.tenantId}: ${r.error}`);
}

/** Segunda porta depois do modelo: o banco recusa a linha inteira por uma etiqueta fora do teto. */
function aparadas(etiquetas: readonly string[]): string[] {
  return etiquetas
    .map((e) => [...e.replace(/[\u0000\u001f]/g, "")].slice(0, ETIQUETA_LETRAS).join(""))
    .filter((e) => e.trim())
    .slice(0, ETIQUETAS_MAX);
}

/** O link e a campanha, se os dois são desta loja. */
async function daCampanha(p: PedidoDeCadastro, deps: DepsDoCadastro) {
  if (!p.campanha) return null;
  const [link, campanha] = await Promise.all([deps.linkPeloSlug(p.campanha.grupoSlug), deps.campanha(p.tenantId, p.campanha.id)]);
  if (!link || link.tenant_id !== p.tenantId || !campanha) return null;
  return { link, campanha, meta: readIntegracoes(campanha.metadata).meta };
}

/** null = o link do grupo não é desta loja (ou sumiu), numa página que precisa dele. */
export async function cadastrar(p: PedidoDeCadastro, deps: DepsDoCadastro = DEPS): Promise<Cadastrado | null> {
  const c = await daCampanha(p, deps);
  if (!c && !p.naPagina) return null;

  const robo = !p.userAgent || BOT_UA.test(p.userAgent);
  const cookies = lerCookies(p.cookie, p.host, p.tenantId);
  const lendo = robo ? Promise.resolve(DESLIGADA) : lerJornada(p, cookies, deps);
  const perguntando = robo ? Promise.resolve(false) : comPrazo(deps.naLista(p.tenantId, p.whatsapp), deps.prazoMs);
  const jornada = await comPrazo(lendo, deps.prazoMs);
  // "Só medir" nunca sai para o Meta; sem resposta da Jornada a tempo (ou com erro), também não.
  const podeIrAoMeta = cookies.resposta?.c !== 2 && (jornada === DESLIGADA || jornada?.podeIrAoMeta === true);
  const origem = jornada && jornada !== DESLIGADA ? jornada.origem : null;
  const cadastro = linha(p, cookies, daUrl(p, cookies), origem, podeIrAoMeta);

  const gravado = await deps.gravar(p.tenantId, c?.link.id ?? null, cadastro, aparadas(p.naPagina?.etiquetas ?? []));

  // Duas tarefas precisam dela, e quem chegar primeiro começa.
  let identificando: Promise<string | null> | null = null;
  const identificada = (): Promise<string | null> => (identificando ??= (async () => {
    const lida = await lendo.catch((): typeof DESLIGADA => DESLIGADA);
    return lida === DESLIGADA ? null : identificarNaJornada(p, cookies, lida, deps);
  })());
  if (!robo) {
    agendar("jornada", p, deps, async () => {
      const pessoaId = await identificada();
      if (pessoaId) await deps.conversaoNaHora(p.tenantId, pessoaId);
    });
  }

  // O da campanha ganha; sem ele, o do link, como no /r/ (que vai calar). Só o da campanha tem token para o servidor.
  // No quiz, sem pixel na campanha (ou sem campanha), o da loja: escolher campanha não pode calar o Lead.
  const reserva = [String(c?.link.metadata?.pixelId ?? ""), p.naPagina?.pixel ?? ""].find((id) => PIXEL_RE.test(id));
  let pixel = !robo && podeIrAoMeta ? c?.meta.pixel_id || reserva || null : null;
  // Um Lead por número e campanha (ou página, sem ela) em 24 h. O reenvio (mesmo id) passa: a Meta junta os dois.
  const repetido = () => deps.limitar(`cadastro-lead:${p.tenantId}:${c ? p.campanha?.id : p.naPagina?.paginaId}:${sha256(p.whatsapp).slice(0, 32)}`, 1, DIA_MS);
  if (pixel && gravado.novo && (await repetido())) pixel = null;
  if (!robo && (pixel || !podeIrAoMeta) && gravado.novo && c?.meta.pixel_id && c.meta.capi_token) {
    const lead: LeadDaPagina = {
      meta: c.meta, cadastro, campanha: c.campanha.name, eventId: gravado.eventId, cadastroId: gravado.id,
      podeNaVersao: cookies.resposta?.c === 1 && !p.gpc ? cookies.resposta.versao : null, liberado: pixel !== null, repetido, identificada,
    };
    agendar("Lead", p, deps, () => leadPeloCaminho(p, lead, deps));
  }

  // Saiu da lista: o do servidor pergunta sozinho, com tempo. Sem saber, só a loja com aviso cala a tela.
  const naLista = await perguntando;
  if (naLista ?? (jornada !== DESLIGADA && jornada?.aviso !== false)) pixel = null;

  const redirect = c && !p.naPagina ? `/r/${c.link.slug}?cid=${gravado.id}` : null;
  return { redirect, pixel, evento: c?.meta.evento ?? "Lead", eventId: gravado.eventId };
}
