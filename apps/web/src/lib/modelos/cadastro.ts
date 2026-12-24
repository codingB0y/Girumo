import "server-only";

import { createHash } from "node:crypto";
import { after } from "next/server";

import { buildCapiPayload, sendCapiEvent } from "@/lib/campaigns/meta-capi";
import { readIntegracoes, type Integracoes } from "@/lib/campaigns/settings";
import { lerCadastro, type CadastroDoSite } from "@/lib/integracoes/cadastro-do-site";
import { CHAVE_RE } from "@/lib/jornada/codigo";
import { readCookie } from "@/lib/links/deep-link";
import { urlSemRef } from "@/lib/links/ig-ref";
import { isFirstPartyHost } from "@/lib/custom-domains/host";
import { chaveDoTelefone } from "@/lib/pages/phone";
import { isBotUserAgent } from "@/lib/pages/analytics";
import { getCampaignGroupById } from "@/lib/stores/campaign-groups";
import { jornadaLigada, lerSite, marcaDaLoja } from "@/lib/stores/jornada-sites";
import { gravarPacote, identificar, origemParaCadastro, respostaDoVisitante, type OrigemParaCadastro } from "@/lib/stores/jornada-visitas";
import { gravarCadastroDaPagina } from "@/lib/stores/site-captures";
import { getTrackedLinkBySlug } from "@/lib/stores/tracked-links";

/**
 * O cadastro de quem deixa o WhatsApp numa página-modelo (grupo VIP; o quiz usa o mesmo). Quem chama já achou a loja,
 * a campanha publicada e conferiu o telefone: daqui sai a linha em `site_captures`, a pessoa na Jornada, UM Lead e o
 * link do grupo com o `cid`.
 *
 * O grupo não espera a Jornada: a origem dela tem prazo, e identificar roda depois da resposta.
 */
const DEPS = {
  linkPeloSlug: getTrackedLinkBySlug,
  campanha: getCampaignGroupById,
  gravar: gravarCadastroDaPagina,
  jornadaLigada,
  lerSite,
  respostaDoVisitante,
  origemParaCadastro,
  gravarPacote,
  identificar,
  enviarCapi: sendCapiEvent,
  depois: (tarefa: () => Promise<unknown>): void => after(tarefa),
  prazoMs: 600,
};
export type DepsDoCadastro = typeof DEPS;

export type PedidoDeCadastro = {
  tenantId: string;
  campanhaId: string;
  /** O slug do link da campanha, lido da página publicada. */
  grupoSlug: string;
  /** A página em que o formulário está. */
  pagina: URL;
  /** `document.referrer`, quando há JavaScript. */
  referrer: string | null;
  /** E.164, já conferido. */
  whatsapp: string;
  eventId: string;
  cookie: string | null;
  userAgent: string;
  ip: string | null;
  host: string;
};

export type Cadastrado = { redirect: string; pixel: string | null; evento: string; eventId: string };

const EVENT_ID_RE = /^[A-Za-z0-9_-]{8,100}$/;
/** O formato dos cookies do Meta (o mesmo de `cadastro-do-site.ts`). */
const COOKIE_DO_META = /^fb\.\d\.\d+\.[A-Za-z0-9_.-]{1,200}$/;

export const sha256 = (texto: string): string => createHash("sha256").update(texto).digest("hex");

export function eventIdValido(v: unknown): v is string {
  return typeof v === "string" && EVENT_ID_RE.test(v);
}

type Cookies = { chave: string | null; visita: string | null; resposta: { c: 1 | 2; versao: number } | null; fbc: string | null; fbp: string | null };

/** No host da Girumo, que é o mesmo para todas as lojas, os cookies da Jornada levam a marca da loja. */
function lerCookies(cabecalho: string | null, host: string, tenantId: string): Cookies {
  const sufixo = isFirstPartyHost(host) ? `_${marcaDaLoja(tenantId)}` : "";
  const chave = readCookie(cabecalho, `_gj${sufixo}`);
  const visita = readCookie(cabecalho, `_gjv${sufixo}`)?.split(".", 1)[0] ?? null;
  const resposta = /^([12])\.(\d{1,9})$/.exec(readCookie(cabecalho, `_gjc${sufixo}`) ?? "");
  const meta = (nome: string) => {
    const v = readCookie(cabecalho, nome);
    return v && COOKIE_DO_META.test(v) ? v : null;
  };
  return {
    chave: chave && CHAVE_RE.test(chave) ? chave : null,
    visita: visita && CHAVE_RE.test(visita) ? visita : null,
    resposta: resposta ? { c: resposta[1] === "1" ? 1 : 2, versao: Number(resposta[2]) } : null,
    fbc: meta("_fbc"),
    fbp: meta("_fbp"),
  };
}

/** `lerCadastro` recusa o corpo inteiro por um campo torto: a página longa demais vai sem a query. */
function daUrl(p: PedidoDeCadastro, c: Cookies): CadastroDoSite {
  const href = p.pagina.href.length <= 2048 ? p.pagina.href : `${p.pagina.origin}/`;
  const lido = lerCadastro({
    whatsapp: p.whatsapp,
    page_url: href,
    event_id: p.eventId,
    ...(c.fbc ? { fbc: c.fbc } : {}),
    ...(c.fbp ? { fbp: c.fbp } : {}),
    referrer: p.referrer ?? undefined,
  });
  if (!lido.ok) throw new Error("cadastro fora do formato");
  return lido.cadastro;
}

type Jornada = { origem: OrigemParaCadastro | null; podeIrAoMeta: boolean; visitante: string | null };

/** null = desligada. O mesmo aviso de `lib/jornada/coletor.ts` (`podeIrAoMeta`). */
async function lerJornada(p: PedidoDeCadastro, c: Cookies, deps: DepsDoCadastro): Promise<Jornada | null> {
  if (!(await deps.jornadaLigada(p.tenantId))) return null;
  const [site, guardada, origem] = await Promise.all([
    deps.lerSite(p.tenantId),
    c.chave ? deps.respostaDoVisitante(p.tenantId, c.chave) : ("sem_resposta" as const),
    c.chave ? deps.origemParaCadastro(p.tenantId, c.chave, { whatsapp: p.whatsapp }) : null,
  ]);
  const podeIrAoMeta = guardada !== "so_medir" && (site.aviso.modo !== "aviso" || c.resposta?.c === 1);
  return { origem, podeIrAoMeta, visitante: c.chave };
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

/** A linha: a origem da Jornada vale sobre a da URL. O `fbc` é de um clique: o do cookie não entra num clique novo. */
function linha(url: CadastroDoSite, o: OrigemParaCadastro | null, podeIrAoMeta: boolean): CadastroDoSite {
  const cadastro = o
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

/** Liga a pessoa ao navegador. `journey_identify` não cria visitante: a visita vai antes, sem evento. */
async function identificarNaJornada(p: PedidoDeCadastro, c: Cookies, deps: DepsDoCadastro): Promise<void> {
  const telefone = chaveDoTelefone(p.whatsapp);
  if (!telefone) return;
  const agora = new Date();
  let visitante: string | null = null;
  let visita: string | null = null;
  if (c.chave && c.visita) {
    const gravada = await deps.gravarPacote(p.tenantId, {
      visitor_key: c.chave,
      visit_key: c.visita,
      at: agora.toISOString(),
      device: null,
      consent: c.resposta?.c === 2 ? "so_medir" : "sem_resposta",
      consent_version: c.resposta?.c === 2 ? c.resposta.versao : null,
      origin: "etiqueta",
      surface: "pagina",
      entry: null,
      city: null,
      region: null,
      events: [],
      pages: [],
    });
    // Visita que é de outro visitante: cookie forjado.
    if (!gravada.visitaId) return;
    visitante = c.chave;
    visita = c.visita;
  }
  await deps.identificar(p.tenantId, {
    visitante,
    visita,
    chaves: [{ tipo: "telefone", valor: telefone }],
    via: "formulario",
    leadId: null,
    quando: agora,
  });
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

async function mandarLead(
  p: PedidoDeCadastro,
  meta: Integracoes["meta"],
  cadastro: CadastroDoSite,
  podeIrAoMeta: boolean,
  campanha: string,
  eventId: string,
  deps: DepsDoCadastro,
): Promise<void> {
  const payload = buildCapiPayload({
    eventName: meta.evento,
    eventId,
    eventTimeMs: Date.now(),
    sourceUrl: podeIrAoMeta ? urlSemRef(p.pagina) : `${p.pagina.origin}${p.pagina.pathname}`,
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

/** null = o link do grupo não é desta loja (ou sumiu). */
export async function cadastrar(p: PedidoDeCadastro, deps: DepsDoCadastro = DEPS): Promise<Cadastrado | null> {
  const [link, campanha] = await Promise.all([deps.linkPeloSlug(p.grupoSlug), deps.campanha(p.tenantId, p.campanhaId)]);
  if (!link || link.tenant_id !== p.tenantId || !campanha) return null;
  const { meta } = readIntegracoes(campanha.metadata);

  const robo = isBotUserAgent(p.userAgent);
  const cookies = lerCookies(p.cookie, p.host, p.tenantId);
  const lendo = robo ? Promise.resolve(null) : lerJornada(p, cookies, deps);
  const jornada = await comPrazo(lendo, deps.prazoMs);
  // Sem resposta a tempo, o "só medir" do cookie já basta para tirar os cliques.
  const podeIrAoMeta = cookies.resposta?.c !== 2 && (jornada?.podeIrAoMeta ?? true);
  const cadastro = linha(daUrl(p, cookies), jornada?.origem ?? null, podeIrAoMeta);

  const gravado = await deps.gravar(p.tenantId, link.id, cadastro);

  if (!robo) {
    agendar("jornada", p, deps, async () => {
      if (await lendo.catch(() => null)) await identificarNaJornada(p, cookies, deps);
    });
  }
  const pixel = !robo && meta.pixel_id ? meta.pixel_id : null;
  if (gravado.novo && pixel && meta.capi_token) {
    agendar("Lead", p, deps, () => mandarLead(p, meta, cadastro, podeIrAoMeta, campanha.name, gravado.eventId, deps));
  }

  return { redirect: `/r/${link.slug}?cid=${gravado.id}`, pixel, evento: meta.evento, eventId: gravado.eventId };
}
