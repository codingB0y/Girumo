import "server-only";

import { after } from "next/server";

import { textoAte } from "@/lib/chat/api-publica";
import { validarCampo } from "@/lib/chat/campos";
import { getPublicSiteUrl } from "@/lib/brand";
import { sha256Hex } from "@/lib/meta/dados-do-cliente";
import { hashIp, isBotUserAgent } from "@/lib/pages/analytics";
import { chaveDoTelefone } from "@/lib/pages/phone";
import { checkRateLimit } from "@/lib/security/rate-limit";
import {
  enderecosDaLoja,
  formulariosLigados,
  lojaPelaChave,
  marcaDaLoja,
  origemAutorizadaNaLoja,
  type EnderecosDaLoja,
  type SiteDaJornada,
} from "@/lib/stores/jornada-sites";
import {
  gravarCadastroDoFormulario,
  gravarPacote,
  identificar,
  juntarCadastroRepetido,
  navegadorPelaChave,
  origemParaCadastro,
  respostaDoVisitante,
  type CorpoDaIngestao,
  type OrigemParaCadastro,
} from "@/lib/stores/jornada-visitas";
import { USE_SUPABASE } from "@/lib/stores/use-supabase";

import { caminhoLimpo } from "./caminho";
import { conversaoNaHora } from "./conversoes/na-hora";
import { classificarEntrada } from "./entrada";
import { funilDoCaminho } from "./funis";
import { podeIrAoMeta } from "./ir-ao-meta";
import { BYTES_MAX, lerContato, lerPacote, tempoDoEvento, type EntradaDaVisita, type Pacote, type PacoteDeContato } from "./pacote";
import type { Aparelho, ChaveDePessoa, Consentimento, Superficie } from "./tipos";

/**
 * As três rotas públicas da Jornada (índice, "Coletor (J3)"): `POST /api/p/j`, `POST /api/p/j/contato` e
 * `GET /api/p/j/c/<chave>`. Quem chama é a etiqueta, no site da loja, por `sendBeacon`.
 *
 * As duas de escrita respondem sempre a mesma coisa: 204, corpo vazio. Só o que não toca o banco (robô, tamanho e
 * formato) é decidido antes da resposta; loja, `Origin`, teto e gravação correm em `after()`, nesta ordem. Assim o banco
 * lento não segura o site da loja, e nem o tempo da resposta diz por que um pacote foi recusado.
 *
 * `/api/p/` fica fora do middleware no host da Girumo: o teto é o daqui. IP só entra em hash na chave do teto; IP e
 * user-agent nunca são gravados. No log vão a rota, a loja e um texto fixo.
 */

const DEPS = {
  comBanco: (): boolean => USE_SUPABASE,
  agora: (): Date => new Date(),
  /** `true` = bloqueado. */
  limitar: (id: string, max: number, janelaMs: number): Promise<boolean> => checkRateLimit(id, max, janelaMs),
  lojaPelaChave,
  origemAutorizadaNaLoja,
  enderecosDaLoja,
  formulariosLigados,
  /** `null` = o banco ainda não conhece este visitante. */
  navegadorPelaChave,
  gravarPacote,
  respostaDoVisitante,
  identificar,
  origemParaCadastro,
  gravarCadastroDoFormulario,
  juntarCadastroRepetido,
  /** O contato bom, na hora. Nunca lança. */
  conversaoNaHora,
  /** Roda depois da resposta. */
  depois: (tarefa: () => Promise<unknown>): void => after(tarefa),
};
export type DepsDoColetor = typeof DEPS;

const MINUTO = 60_000;
/** Chave que não está no cache custa uma ida ao banco. */
const TETO_DE_CHAVE_NOVA = 120;
/**
 * Visitante novo por IP e loja, a cada meia hora. A chave dele quem manda é o navegador, e a página do produto mostra
 * quantas pessoas viram: sem este teto, um computador sozinho inventava uma multidão.
 */
const NOVOS_POR_IP = 40;
const CIDADE_MAX = 120;

const APARELHOS: Record<Pacote["d"], Aparelho> = { c: "celular", p: "computador", t: "tablet" };
const CONSENTIMENTOS: Record<Pacote["c"], Consentimento> = { 0: "sem_resposta", 1: "pode", 2: "so_medir" };

// --- Respostas e guardas ------------------------------------------------------------------------

/** Aceito ou recusado, é sempre esta. */
function vazio(): Response {
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
}

/** Só a rota, a loja (quando já se sabe) e o texto fixo das stores: nada do corpo vai para o log. */
function registrar(rota: string, tenantId: string | null, e: unknown): void {
  console.error(`[jornada] ${rota}${tenantId ? ` ${tenantId}` : ""}: ${e instanceof Error ? e.message : "erro"}`);
}

/** `null` = robô, sem banco, grande demais ou conexão que caiu no meio. */
async function corpoDe(req: Request, deps: DepsDoColetor): Promise<string | null> {
  if (isBotUserAgent(req.headers.get("user-agent")) || !deps.comBanco()) return null;
  const declarado = Number(req.headers.get("content-length") ?? "0");
  if (!Number.isFinite(declarado) || declarado > BYTES_MAX) return null;
  return textoAte(req, BYTES_MAX).catch(() => null);
}

type Admitido = { site: SiteDaJornada; enderecos: EnderecosDaLoja };

/** Loja pela chave (ligada) → `Origin` autorizado → teto por IP e loja → teto da loja. `null` = recusado. */
async function admitir(
  de: { chave: string; origin: string | null; ip: string },
  teto: { nome: string; porIp: number; porLoja: number },
  deps: DepsDoColetor,
): Promise<Admitido | null> {
  const site = await deps.lojaPelaChave(de.chave, async () => !(await deps.limitar(`jornada-chave:${de.ip}`, TETO_DE_CHAVE_NOVA, MINUTO)));
  if (!site) return null;
  if (!(await deps.origemAutorizadaNaLoja(site, de.origin))) return null;
  // Por pessoa antes do teto da loja: um IP sozinho não esgota a loja para as outras visitas.
  if (await deps.limitar(`${teto.nome}-ip:${site.tenantId}:${de.ip}`, teto.porIp, MINUTO)) return null;
  if (await deps.limitar(`${teto.nome}:${site.tenantId}`, teto.porLoja, MINUTO)) return null;
  return { site, enderecos: await deps.enderecosDaLoja(site) };
}

/** O que se tira do pedido antes da resposta. O IP já sai em hash. */
export function doPedido(req: Request) {
  return {
    origin: req.headers.get("origin"),
    ip: hashIp(req) ?? "sem-ip",
    cidade: cidadeDe(req.headers.get("x-vercel-ip-city")),
    estado: cidadeDe(req.headers.get("x-vercel-ip-country-region")),
  };
}

/** A Vercel manda codificado em URL ("S%C3%A3o%20Paulo"). */
function cidadeDe(bruto: string | null): string | null {
  if (!bruto) return null;
  try {
    const texto = decodeURIComponent(bruto).trim();
    return texto && !/[\u0000-\u001f\u007f]/.test(texto) ? texto.slice(0, CIDADE_MAX) : null;
  } catch {
    return null;
  }
}

/** Depois da resposta, sem nunca lançar para fora. */
function agendar(rota: string, deps: DepsDoColetor, tarefa: (loja: (tenantId: string) => void) => Promise<void>): void {
  let tenantId: string | null = null;
  try {
    deps.depois(async () => {
      try {
        await tarefa((id) => {
          tenantId = id;
        });
      } catch (e) {
        registrar(rota, tenantId, e);
      }
    });
  } catch (e) {
    registrar(rota, tenantId, e);
  }
}

// --- O pacote -----------------------------------------------------------------------------------

type Endereco = { host: string; caminho: string };

/** Host da loja, com o caminho limpo de novo: a etiqueta já limpa, mas quem manda é a internet. */
function enderecoDaLoja(host: string, caminho: string, dominios: readonly string[]): Endereco | null {
  const limpo = caminhoLimpo(`https://${host}${caminho}`);
  return limpo && dominios.includes(limpo.host) ? limpo : null;
}

const EMAIL_RE = /[^\s@|:;,<>()]+@[^\s@|:;,<>()]+\.[a-z]{2,}/gi;
const CPF_RE = /(?<!\d)\d{3}\.\d{3}\.\d{3}-\d{2}(?!\d)/g;
/** Com ou sem +55, parênteses, espaço e traço. Colado em mais dígitos é outro número. */
const TELEFONE_RE = /(?<!\d)(?:\+?55[\s-]?)?(?:\(\d{2}\)|\d{2})[\s.-]?9?\d{4}[\s.-]?\d{4}(?!\d)/g;

/** Texto livre que pode trazer contato: a UTM do e-mail marketing, o botão com o telefone escrito. */
const semEmail = (texto: string) => texto.replace(EMAIL_RE, ":id");
/** Só no rótulo: em UTM e em produto, dez ou onze dígitos são id de campanha ou código. */
export const semContato = (texto: string) => semEmail(texto).replace(CPF_RE, ":id").replace(TELEFONE_RE, ":id");

function utmLimpa(u: EntradaDaVisita["u"]): NonNullable<EntradaDaVisita["u"]> {
  return Object.fromEntries(Object.entries(u ?? {}).map(([nome, valor]) => [nome, valor === undefined ? valor : semEmail(valor)]));
}

const semWww = (host: string) => host.replace(/^www\./, "");

export function entradaDaLoja(o: EntradaDaVisita, e: EnderecosDaLoja): CorpoDaIngestao["entry"] {
  const chegada = enderecoDaLoja(o.h, o.p, e.dominios);
  if (!chegada) return null;
  const daLoja = [...e.dominios, ...e.checkout].map(semWww);
  const referrer = o.r && !daLoja.includes(semWww(o.r)) ? o.r : undefined;
  const u = utmLimpa(o.u);
  const c = classificarEntrada({ ...o, u, h: chegada.host, p: chegada.caminho, r: referrer });
  const x = o.x ?? {};
  return {
    landing_host: chegada.host,
    landing_path: chegada.caminho,
    referrer_host: referrer ?? null,
    utm_source: u.s ?? null,
    utm_medium: u.m ?? null,
    utm_campaign: u.c ?? null,
    utm_term: u.t ?? null,
    utm_content: u.n ?? null,
    channel: c.canal,
    kind: c.tipo,
    campaign: c.campanha,
    adset: c.conjunto,
    ad: c.anuncio,
    ad_id: c.anuncioId,
    keyword: c.palavra,
    fbclid: x.fbclid ?? null,
    gclid: x.gclid ?? null,
    gbraid: x.gbraid ?? null,
    wbraid: x.wbraid ?? null,
    ttclid: x.ttclid ?? null,
    fbc: x.fbc ?? null,
    fbp: x.fbp ?? null,
  };
}

/** Quando a etiqueta não disse (o primeiro pacote se perdeu): no host da Girumo, o caminho diz. */
function superficieDe({ host, caminho }: Endereco): Superficie {
  if (host !== new URL(getPublicSiteUrl()).hostname) return "site";
  if (caminho.startsWith("/bio/")) return "bio";
  if (caminho.startsWith("/p/")) return "pagina";
  if (caminho.startsWith("/r/") || caminho.startsWith("/c/")) return "link";
  return caminho.startsWith("/chat/") ? "chat" : "site";
}

/** A hora em que o aviso foi respondido, no corpo da ingestão. Sem ela, o banco usa a do pacote. */
function horaDaResposta(ct: number | undefined, agora: number): Pick<CorpoDaIngestao, "consent_at"> {
  return ct === undefined ? {} : { consent_at: new Date(Math.min(ct * 1000, agora)).toISOString() };
}

type DoPedido = ReturnType<typeof doPedido>;

/** `null` = nenhum evento é de um endereço da loja: não há visita. */
function corpoDoPacote(p: Pacote, e: EnderecosDaLoja, de: DoPedido, agora: number): CorpoDaIngestao | null {
  const eventos = p.e.flatMap((ev) => {
    const endereco = enderecoDaLoja(ev.h, ev.p, e.dominios);
    return endereco ? [{ ev, endereco, quando: tempoDoEvento(ev.a, agora) }] : [];
  });
  if (eventos.length === 0) return null;
  const paginas = new Map(eventos.map(({ endereco }) => [endereco.host + endereco.caminho, endereco]));
  return {
    visitor_key: p.g,
    visit_key: p.s,
    at: new Date(Math.max(...eventos.map((x) => x.quando))).toISOString(),
    device: APARELHOS[p.d],
    consent: CONSENTIMENTOS[p.c],
    consent_version: p.cv ?? null,
    ...(p.c === 0 ? {} : horaDaResposta(p.ct, agora)),
    origin: "etiqueta",
    surface: p.o?.w ?? superficieDe(eventos[0].endereco),
    entry: p.o ? entradaDaLoja(p.o, e) : null,
    city: de.cidade,
    region: de.estado,
    events: eventos.map(({ ev, endereco, quando }) => ({
      event_key: ev.i,
      kind: ev.t,
      at: new Date(quando).toISOString(),
      host: endereco.host,
      path: endereco.caminho,
      label: ev.l === undefined ? null : semContato(ev.l),
      product: ev.r === undefined ? null : semEmail(ev.r),
      value: ev.n ?? null,
    })),
    pages: [...paginas.values()].map(({ host, caminho }) => ({ host, path: caminho, funnel: funilDoCaminho(caminho), source: "auto" as const })),
  };
}

/** `POST /api/p/j`: o que a pessoa fez, sem nada que diga quem ela é. */
export async function receberPacote(req: Request, deps: DepsDoColetor = DEPS): Promise<Response> {
  const texto = await corpoDe(req, deps);
  const lido = texto === null ? null : lerPacote(texto);
  if (!lido?.ok) return vazio();
  const { pacote } = lido;
  const de = doPedido(req);
  agendar("pacote", deps, async (loja) => {
    const admitido = await admitir({ chave: pacote.k, ...de }, { nome: "jornada", porIp: 60, porLoja: 3_000 }, deps);
    if (!admitido) return;
    const { tenantId } = admitido.site;
    loja(tenantId);
    const corpo = corpoDoPacote(pacote, admitido.enderecos, de, deps.agora().getTime());
    if (!corpo) return;
    // O recusado não chega ao banco: no pacote seguinte ele ainda é novo, e passa pelo teto outra vez.
    const novo = (await deps.navegadorPelaChave(tenantId, pacote.g)) === null;
    if (novo && (await deps.limitar(`jornada-novo-ip:${tenantId}:${de.ip}`, NOVOS_POR_IP, 30 * MINUTO))) return;
    const { pessoaId } = await deps.gravarPacote(tenantId, corpo);
    if (corpo.events.some((e) => e.kind === "sacola" || e.kind === "frete")) await deps.conversaoNaHora(tenantId, pessoaId);
  });
  return vazio();
}

// --- O contato ----------------------------------------------------------------------------------

/** Telefone e e-mail que não valem ficam de fora, sem erro. O e-mail só sai daqui em hash; o nome não é usado. */
function contatoValido(c: PacoteDeContato): { whatsapp: string | null; chaves: ChaveDePessoa[] } {
  const numero = c.t ? validarCampo("whatsapp", c.t) : null;
  const email = c.m ? validarCampo("email", c.m) : null;
  const telefone = numero?.ok ? chaveDoTelefone(numero.valor) : null;
  const chaves: ChaveDePessoa[] = [];
  if (telefone) chaves.push({ tipo: "telefone", valor: telefone });
  if (email?.ok) chaves.push({ tipo: "email", valor: sha256Hex(email.valor) });
  return { whatsapp: numero?.ok && telefone ? numero.valor : null, chaves };
}

/** A UTM fica: é o que os relatórios da loja usam. */
function semCliques(o: OrigemParaCadastro | null): OrigemParaCadastro | null {
  return o && { ...o, pagina: o.pagina?.split("?", 1)[0] ?? null, fbclid: null, fbc: null, fbp: null };
}

/** `POST /api/p/j/contato`: o único com dado pessoal, e só de página que a loja ligou na tela Rastreamento. */
export async function receberContato(req: Request, deps: DepsDoColetor = DEPS): Promise<Response> {
  const texto = await corpoDe(req, deps);
  const lido = texto === null ? null : lerContato(texto);
  if (!lido?.ok) return vazio();
  const { contato } = lido;
  const de = doPedido(req);
  agendar("contato", deps, async (loja) => {
    const admitido = await admitir({ chave: contato.k, ...de }, { nome: "jornada-contato", porIp: 6, porLoja: 300 }, deps);
    if (!admitido) return;
    const { tenantId } = admitido.site;
    loja(tenantId);
    const pagina = enderecoDaLoja(contato.h, contato.p, admitido.enderecos.dominios);
    if (!pagina || !(await deps.formulariosLigados(tenantId)).includes(pagina.host + pagina.caminho)) return;
    const { whatsapp, chaves } = contatoValido(contato);
    if (chaves.length === 0) return;

    // O cadastro mais novo leva o crédito da venda: ninguém troca o de um telefone à vontade. Por chave, em hash.
    const telefone = chaves.find((c) => c.tipo === "telefone")?.valor;
    if (telefone && (await deps.limitar(`jornada-contato-tel:${tenantId}:${sha256Hex(telefone).slice(0, 32)}`, 5, 60 * MINUTO))) return;

    const agora = deps.agora();
    // `journey_identify` não cria visitante: a visita antes, sem evento (o `form` vem no pacote da etiqueta).
    const visita = await deps.gravarPacote(tenantId, {
      visitor_key: contato.g,
      visit_key: contato.s,
      at: agora.toISOString(),
      device: null,
      // O "pode" vai no pacote da etiqueta, com a hora do navegador: gravado aqui sem `ct`, com a do servidor, ele poderia
      // vencer um "só medir" dito logo depois num aparelho atrasado.
      consent: contato.c === 2 ? "so_medir" : "sem_resposta",
      consent_version: contato.c === 2 ? (contato.cv ?? null) : null,
      ...(contato.c === 2 ? horaDaResposta(contato.ct, agora.getTime()) : {}),
      origin: "etiqueta",
      surface: contato.o?.w ?? superficieDe(pagina),
      entry: contato.o ? entradaDaLoja(contato.o, admitido.enderecos) : null,
      city: de.cidade,
      region: de.estado,
      events: [],
      pages: [],
    });
    // Visita que é de outro visitante: pedido forjado.
    if (!visita.visitaId) return;

    let vaiAoMeta = false;
    if (whatsapp) {
      const emailHash = chaves.find((c) => c.tipo === "email")?.valor;
      const [origem, guardada] = await Promise.all([
        deps.origemParaCadastro(tenantId, contato.g, { whatsapp, emailHash }),
        deps.respostaDoVisitante(tenantId, contato.g),
      ]);
      vaiAoMeta = podeIrAoMeta(admitido.site.aviso.modo, {
        soMedir: contato.c === 2 || guardada === "so_medir",
        // "Pode" a um texto antigo não vale.
        pode: contato.c === 1 && contato.cv === admitido.site.aviso.versao,
      });
      await deps.gravarCadastroDoFormulario(tenantId, {
        eventId: contato.i,
        whatsapp,
        pagina: `https://${pagina.host}${pagina.caminho}`,
        origem: vaiAoMeta ? origem : semCliques(origem),
      });
    }
    // Juntos: a falha de um não impede o outro.
    const [pessoaId] = await Promise.all([
      deps.identificar(tenantId, {
        visitante: contato.g,
        visita: contato.s,
        chaves,
        via: "formulario",
        leadId: null,
        quando: agora,
      }),
      whatsapp && deps.juntarCadastroRepetido(tenantId, whatsapp, async () => !vaiAoMeta),
    ]);
    // Pôs na sacola primeiro e só agora disse quem é.
    await deps.conversaoNaHora(tenantId, pessoaId);
  });
  return vazio();
}

// --- A configuração pública ---------------------------------------------------------------------

function publica(corpo: unknown, cache: string): Response {
  return Response.json(corpo, { headers: { "access-control-allow-origin": "*", "cache-control": cache } });
}

const NA_CDN = "public, max-age=0, s-maxage=300";

/**
 * `GET /api/p/j/c/<chave>`: o que a etiqueta precisa antes de medir. Chave torta, desconhecida e loja desligada dão a
 * mesma resposta. Falha nossa também diz desligado, mas não fica na CDN.
 */
export async function configuracao(req: Request, chave: string, deps: DepsDoColetor = DEPS): Promise<Response> {
  const desligado = { ligado: false };
  try {
    if (!deps.comBanco()) return publica(desligado, "no-store");
    // Só conta o que passou da CDN: chave ou query inventada.
    if (await deps.limitar(`jornada-config:${hashIp(req) ?? "sem-ip"}`, 120, MINUTO)) return publica(desligado, "no-store");
    const site = await deps.lojaPelaChave(chave);
    if (!site) return publica(desligado, NA_CDN);
    const [{ dominios, checkout }, forms] = await Promise.all([deps.enderecosDaLoja(site), deps.formulariosLigados(site.tenantId)]);
    const { modo, versao, texto, link } = site.aviso;
    return publica(
      { ligado: true, loja: marcaDaLoja(site.tenantId), dominios, aviso: modo === "aviso" ? { versao, texto, link } : null, forms, checkout },
      NA_CDN,
    );
  } catch (e) {
    registrar("configuracao", null, e);
    return publica(desligado, "no-store");
  }
}
