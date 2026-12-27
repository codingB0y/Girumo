import "server-only";

import { randomBytes } from "node:crypto";

import { after } from "next/server";

import { getPublicSiteUrl } from "@/lib/brand";
import { hostnameFromHostHeader, isFirstPartyHost } from "@/lib/custom-domains/host";
import { isBotUserAgent } from "@/lib/pages/analytics";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { enderecosDaLoja, jornadaLigada, lerSite, marcaDaLoja, type EnderecosDaLoja } from "@/lib/stores/jornada-sites";
import type { CorpoDaIngestao, Identificacao, VisitaGravada } from "@/lib/stores/jornada-visitas";
import { USE_SUPABASE } from "@/lib/stores/use-supabase";

import { podeAnuncio } from "./aviso";
import { caminhoLimpo } from "./caminho";
import { lerGv, montarGv, novaChave } from "./codigo";
import { dominioDoCookie, lerChave, lerCookie, lerResposta, sufixoDaLoja, type Armario } from "./medidor/chave";
import { aparelho, comCookiesDaMeta } from "./medidor/fila";
import { lerLink, textoLimpo } from "./medidor/links";
import { chegar } from "./medidor/visita";
import type { Aparelho, ChaveDePessoa, FunilPronto, Superficie, TipoDeEvento, ViaDaLigacao } from "./tipos";

/**
 * A visita nas páginas que a própria Girumo serve (bio, `/r/`, `/c/`): o servidor põe os mesmos cookies e grava o mesmo
 * corpo que a etiqueta (índice, "Superfícies da Girumo (J5)"). Nada daqui segura nem derruba a página: a loja tem
 * 150 ms para ser lida, a gravação corre em `after()`, e falhou qualquer coisa a resposta sai como sem Jornada.
 */

const DEPS = {
  comBanco: (): boolean => USE_SUPABASE,
  agora: (): Date => new Date(),
  jornadaLigada,
  lerSite,
  enderecosDaLoja,
  /** `true` = bloqueado. */
  limitar: (id: string, max: number, janelaMs: number): Promise<boolean> => checkRateLimit(id, max, janelaMs),
  // Só depois da resposta: não pesam em quem abre a página.
  gravarPacote: async (tenantId: string, corpo: CorpoDaIngestao): Promise<VisitaGravada> =>
    (await import("@/lib/stores/jornada-visitas")).gravarPacote(tenantId, corpo),
  identificar: async (tenantId: string, i: Identificacao): Promise<string | null> =>
    (await import("@/lib/stores/jornada-visitas")).identificar(tenantId, i),
  /** Roda depois da resposta. */
  depois: (tarefa: () => Promise<unknown>): void => after(tarefa),
};
export type DepsDoServidor = typeof DEPS;

const PRAZO_MS = 150;
/** O aviso corre junto com as leituras da rota, e errar para menos solta o pixel sem permissão: espera mais. */
const PRAZO_DO_AVISO_MS = 1500;
/** Loja cuja leitura falhou ou não voltou vale desligada por este tempo. */
const DESCANSO_MS = 30_000;
/** Curto: `jornadaLigada` e `enderecosDaLoja` já guardam por 5 min, e um prazo soma ao outro. */
const CACHE_MS = 60_000;
/** Quanto um aviso vencido ainda serve enquanto é relido. */
const AVISO_VELHO_MS = 5 * 60_000;
const MAX_ENTRADAS = 1000;
const MINUTO = 60_000;
const CHAVE_S = 400 * 24 * 3600;
const VISITA_S = 30 * 60;
const ROTULO_MAX = 120;
const PRODUTO_MAX = 80;

const APARELHOS: Record<ReturnType<typeof aparelho>, Aparelho> = { c: "celular", p: "computador", t: "tablet" };

export type EventoDoServidor = { tipo: TipoDeEvento; rotulo?: string | null; produto?: string | null; valor?: number | null };
/** De quem é o visitante, e por onde se soube. */
export type DonoDaVisita = { chaves: ChaveDePessoa[]; via: ViaDaLigacao };
export type VisitaDoServidor = {
  visitante: string;
  visita: string;
  /** Prontos para `set-cookie` (ver `comCookies`). */
  cookies: string[];
  enderecos: EnderecosDaLoja;
  /** `marcaDaLoja`. */
  loja: string;
  /** Em `after()`. `quem` corre depois da gravação; se ela não aconteceu, não corre. */
  registrar(eventos: EventoDoServidor[], quem?: () => Promise<DonoDaVisita | null>): void;
};
export type PedidoDeVisita = {
  tenantId: string;
  superficie: Superficie;
  funil: FunilPronto | null;
  /** O da página, sem query. */
  caminho: string;
  /** Aceita `POST` (o aviso do toque) e nunca cria visitante. */
  soQuemJaVeio?: boolean;
};

/** Texto fixo e a loja: mensagem de erro pode trazer a chave do visitante. */
function avisar(tenantId: string, texto: string): void {
  console.error(`[jornada] servidor ${tenantId}: ${texto}`);
}

// --- A loja, dentro do prazo --------------------------------------------------------------------

/** `null` = loja sem aviso de cookies; `undefined` = não deu para saber. */
export type Aviso = { versao: number } | null | undefined;
type Contexto = { etiqueta: string; enderecos: EnderecosDaLoja };
/** Ninguém pode: loja ligada cujo aviso não deu para ler. */
const FECHADO = { versao: -1 };
/** A última resposta de cada loja, `null` = desligada. Vencida, ainda serve enquanto a nova é lida por trás. */
const contextos = new Map<string, { ate: number; valor: Contexto | null }>();
/** O aviso de cada loja, guardado assim que ela é lida: não espera os endereços. */
const avisos = new Map<string, { ate: number; valor: Aviso; etiqueta: string | null }>();
type Pendente = {
  ate: number;
  resposta: Promise<Contexto | null>;
  /** A leitura em si, sem o prazo. */
  leitura: Promise<Contexto | null>;
  /** A liberação voltou ligada: daqui em diante, falhar é não saber do aviso. */
  ligada: boolean;
  /** `undefined` = não saiu no prazo, ou a leitura falhou antes dele. */
  aviso: Promise<Aviso | undefined>;
};
/** A leitura que ainda não voltou, ou que falhou: até `ate`, é esta a resposta da loja. */
const pendentes = new Map<string, Pendente>();

function guardar<V>(mapa: Map<string, V>, chave: string, valor: V): void {
  if (!mapa.has(chave) && mapa.size >= MAX_ENTRADAS) mapa.delete(mapa.keys().next().value as string);
  mapa.set(chave, valor);
}

type Marcos = { ligou(): void; aviso(aviso: Aviso): void };

async function lerContexto(tenantId: string, deps: DepsDoServidor, marcos: Marcos): Promise<Contexto | null> {
  const saber = (valor: Aviso, etiqueta: string | null): void => {
    guardar(avisos, tenantId, { ate: deps.agora().getTime() + CACHE_MS, valor, etiqueta });
    marcos.aviso(valor);
  };
  // Antes de tudo: `lerSite` cria a linha, e loja desligada não ganha uma.
  let valor: Contexto | null = null;
  if (await deps.jornadaLigada(tenantId)) {
    marcos.ligou();
    const site = await deps.lerSite(tenantId);
    saber(site.aviso?.modo === "aviso" ? { versao: site.aviso.versao } : null, site.chave);
    valor = { etiqueta: site.chave, enderecos: await deps.enderecosDaLoja(site) };
  } else saber(null, null);
  guardar(contextos, tenantId, { ate: deps.agora().getTime() + CACHE_MS, valor });
  return valor;
}

/**
 * `null` = desligada, ou não deu para saber no prazo. Só espera quem pede uma loja que esta instância nunca leu: link
 * comum não tem outra leitura com que correr junto, e pagaria esta em série a cada vencimento.
 */
function contextoDaLoja(tenantId: string, deps: DepsDoServidor): Promise<Contexto | null> {
  const lido = contextos.get(tenantId);
  if (!lido) return lerNoPrazo(tenantId, deps);
  if (lido.ate <= deps.agora().getTime()) void lerNoPrazo(tenantId, deps);
  return Promise.resolve(lido.valor);
}

/** O prazo é da leitura: quem chega no meio espera só o resto. */
function lerNoPrazo(tenantId: string, deps: DepsDoServidor): Promise<Contexto | null> {
  const agora = deps.agora().getTime();
  const pendente = pendentes.get(tenantId);
  if (pendente && pendente.ate > agora) return pendente.resposta;
  let ligada = false;
  let saber: (aviso: Aviso) => void = () => {};
  const sabido = new Promise<Aviso>((ok) => {
    saber = ok;
  });
  const leitura = lerContexto(tenantId, deps, {
    ligou: () => {
      ligada = true;
    },
    aviso: (a) => saber(a),
  });
  const aviso = new Promise<Aviso | undefined>((responder) => {
    const acabar = (a: Aviso | undefined): void => {
      clearTimeout(liberacao);
      clearTimeout(teto);
      responder(a);
    };
    // Sem a liberação no prazo da visita não se espera mais; ligada, errar para menos soltaria o pixel.
    const liberacao = setTimeout(() => {
      if (!ligada) acabar(undefined);
    }, PRAZO_MS);
    const teto = setTimeout(() => acabar(undefined), PRAZO_DO_AVISO_MS);
    void sabido.then(acabar);
    leitura.catch(() => acabar(undefined));
  });
  const esta: Pendente = {
    ate: agora + DESCANSO_MS,
    leitura,
    aviso,
    get ligada() {
      return ligada;
    },
    resposta: new Promise<Contexto | null>((responder) => {
      const prazo = setTimeout(() => {
        avisar(tenantId, "loja não lida no prazo");
        responder(null);
      }, PRAZO_MS);
      leitura.then(
        (contexto) => {
          clearTimeout(prazo);
          if (pendentes.get(tenantId) === esta) pendentes.delete(tenantId);
          responder(contexto);
        },
        () => {
          clearTimeout(prazo);
          esta.ate = deps.agora().getTime() + DESCANSO_MS;
          avisar(tenantId, "loja não lida");
          responder(null);
        },
      );
    }),
  };
  guardar(pendentes, tenantId, esta);
  return esta.resposta;
}

/** A chave `gs_…` da etiqueta, só de loja ligada. Nunca lança; o mesmo prazo da visita. */
export async function chaveDaEtiqueta(tenantId: string, deps: DepsDoServidor = DEPS): Promise<string | null> {
  return deps.comBanco() ? ((await contextoDaLoja(tenantId, deps))?.etiqueta ?? null) : null;
}

// --- O aviso de cookies -------------------------------------------------------------------------

/** A mesma chave, para quem já esperou o `avisoDaLoja`: ela veio na mesma leitura, antes dos endereços. */
export async function etiquetaDoAviso(tenantId: string, deps: DepsDoServidor = DEPS): Promise<string | null> {
  return avisos.get(tenantId)?.etiqueta ?? chaveDaEtiqueta(tenantId, deps);
}

/** Relê em `after()`, para a instância não congelar com a leitura no meio. */
function relerPorTras(tenantId: string, deps: DepsDoServidor): void {
  void lerNoPrazo(tenantId, deps);
  const leitura = pendentes.get(tenantId)?.leitura;
  if (!leitura) return;
  try {
    deps.depois(async () => {
      let relogio: NodeJS.Timeout | undefined;
      const teto = new Promise((ok) => {
        relogio = setTimeout(ok, DESCANSO_MS);
      });
      // A falha já foi para o log em `lerNoPrazo`.
      await Promise.race([leitura, teto]).catch(() => undefined);
      clearTimeout(relogio);
    });
  } catch {
    avisar(tenantId, "releitura do aviso não agendada");
  }
}

/**
 * O aviso da loja, `null` = sem aviso. Chame sem `await`, junto com as leituras da rota. Sai assim que a loja é lida, sem
 * depender dos endereços. Lido há pouco, vale o anterior com a releitura por trás; mais velho que isso, é como nunca lido.
 * Sem saber se a loja está ligada em 150 ms, `undefined` (a página sai como a de quem não tem aviso, e ninguém a guarda);
 * ligada, espera até 1,5 s e, sem resposta, `FECHADO`. O prazo é da leitura: estourado uma vez, ninguém espera de novo.
 * Nunca lança.
 */
export async function avisoDaLoja(tenantId: string, deps: DepsDoServidor = DEPS): Promise<Aviso> {
  try {
    if (!deps.comBanco()) return null;
    const agora = deps.agora().getTime();
    const sabido = avisos.get(tenantId);
    if (sabido && agora < sabido.ate + AVISO_VELHO_MS) {
      if (sabido.ate <= agora) relerPorTras(tenantId, deps);
      return sabido.valor;
    }
    void lerNoPrazo(tenantId, deps);
    const pendente = pendentes.get(tenantId);
    if (!pendente) return undefined;
    const aviso = await pendente.aviso;
    if (aviso !== undefined) return aviso;
    avisar(tenantId, "aviso não lido");
    return pendente.ligada ? FECHADO : undefined;
  } catch {
    avisar(tenantId, "aviso não lido");
    return undefined;
  }
}

/** A resposta ao aviso guardada nos cookies, como a etiqueta a escreve. */
export function respostaDoAviso(cookies: string, sufixo: string): string | null {
  return lerResposta(armarioDoPedido(cookies, sufixo));
}

/** Quem é este navegador para a loja, e se disse "só medir", só pelos cookies do pedido. */
export function navegadorNoCookie(req: Pick<Request, "headers">, tenantId: string, host: string): { chave: string | null; soMedir: boolean } {
  const sufixo = isFirstPartyHost(host) ? sufixoDaLoja(host, true, marcaDaLoja(tenantId)) : "";
  const cookies = req.headers.get("cookie") ?? "";
  return { chave: lerChave(armarioDoPedido(cookies, sufixo)), soMedir: respostaDoAviso(cookies, sufixo)?.[0] === "2" };
}

/** A hora guardada na resposta. Sem ela, a mais velha que existe, como na etiqueta: não passa na frente de um "só medir" com hora. */
export function horaDaResposta(dita: string | null, agora: Date): Date {
  return new Date(Math.min((parseInt(dita?.split(".")[2] ?? "", 36) || 1) * 1000, agora.getTime()));
}

/**
 * Loja com aviso e sem "pode" na versão atual: nada de anúncio. O "não me rastreie" do navegador vale sobre o cookie, e
 * com o `?gv=` de outro visitante o "pode" guardado aqui era de outra pessoa.
 */
export function semPermissao(req: Pick<Request, "headers" | "url">, tenantId: string, aviso: Aviso, host: string): boolean {
  if (!aviso) return false;
  if (req.headers.get("sec-gpc") === "1") return true;
  const loja = marcaDaLoja(tenantId);
  const sufixo = isFirstPartyHost(host) ? sufixoDaLoja(host, true, loja) : "";
  const cookies = req.headers.get("cookie") ?? "";
  if (!podeAnuncio(respostaDoAviso(cookies, sufixo), aviso.versao)) return true;
  const gv = lerGv(new URL(req.url).searchParams.get("gv") ?? "", loja, new Date());
  return gv !== null && gv.visitante !== lerChave(armarioDoPedido(cookies, sufixo));
}

/** Para as páginas que a Girumo serve: `undefined` = loja sem aviso, e a página sai como sempre. */
export function permissaoDaPagina(req: Pick<Request, "headers" | "url">, tenantId: string, aviso: Aviso): { pode: boolean } | undefined {
  return aviso ? { pode: !semPermissao(req, tenantId, aviso, hostnameFromHostHeader(req.headers.get("host"))) } : undefined;
}

/** O endereço que `semPermissao` lê numa página sem `req.url`; `gv` repetido vale o primeiro. */
export function urlComGv(caminho: string, gv: string | string[] | undefined): string {
  const url = new URL(caminho, "https://girumo.invalid");
  const um = Array.isArray(gv) ? gv[0] : gv;
  if (um) url.searchParams.set("gv", um);
  return url.href;
}

// --- A visita -----------------------------------------------------------------------------------

/** A regra de `ehVisita` da bio, mais o `POST` do toque. */
function deGente(req: Request, aceitaPost: boolean): boolean {
  if (req.method !== "GET" && !(aceitaPost && req.method === "POST")) return false;
  if (/prefetch/i.test(`${req.headers.get("sec-purpose") ?? ""} ${req.headers.get("purpose") ?? ""}`)) return false;
  return !isBotUserAgent(req.headers.get("user-agent"));
}

/** Os cookies do pedido como a etiqueta os lê; gravar é com a resposta. */
function armarioDoPedido(cookies: string, sufixo: string): Armario {
  return {
    ler: () => null,
    gravar: () => {},
    lerCookie: (nome) => lerCookie(cookies, `_gj${nome}${sufixo}`),
    gravarCookie: () => {},
  };
}

/** O endereço que fica gravado, e onde os cookies valem. `null` = host que não é desta loja. */
function enderecoDaVisita(req: Request, loja: string, { dominios }: EnderecosDaLoja) {
  const host = hostnameFromHostHeader(req.headers.get("host"));
  if (isFirstPartyHost(host)) return { host: new URL(getPublicSiteUrl()).hostname, sufixo: sufixoDaLoja(host, true, loja), dominio: null };
  return dominios.includes(host) ? { host, sufixo: "", dominio: dominioDoCookie(host, dominios) } : null;
}

/** Sem HttpOnly: a etiqueta, na página seguinte, lê os dois. */
function cookie(nome: string, valor: string, segundos: number, dominio: string | null): string {
  return `${nome}=${valor}; Path=/; Max-Age=${segundos}; ${dominio ? `Domain=${dominio}; ` : ""}SameSite=Lax; Secure`;
}

/** "Não me rastreie" do navegador vale sobre a resposta guardada (`<1|2>.<versão>.<segundos em base 36>`). */
function consentimentoDe(resposta: string | null, gpc: boolean, agora: number): Pick<CorpoDaIngestao, "consent" | "consent_version" | "consent_at"> {
  if (gpc) return { consent: "so_medir", consent_version: null };
  if (!resposta) return { consent: "sem_resposta", consent_version: null };
  const [dita, versao, hora] = resposta.split(".");
  const segundos = parseInt(hora ?? "0", 36);
  return {
    consent: dita === "1" ? "pode" : "so_medir",
    consent_version: Number(versao),
    // Sem ela, um "pode" repetido aqui passaria na frente de um "só medir" dito num aparelho atrasado.
    ...(segundos > 0 ? { consent_at: new Date(Math.min(segundos * 1000, agora)).toISOString() } : {}),
  };
}

function montarVisita(req: Request, o: PedidoDeVisita, enderecos: EnderecosDaLoja, deps: DepsDoServidor): VisitaDoServidor | null {
  const { tenantId } = o;
  const loja = marcaDaLoja(tenantId);
  const onde = enderecoDaVisita(req, loja, enderecos);
  if (!onde) return null;
  const { sufixo } = onde;
  const cookies = req.headers.get("cookie") ?? "";
  const armario = armarioDoPedido(cookies, sufixo);
  const conhecido = lerChave(armario);
  if (o.soQuemJaVeio && !conhecido) return null;

  const agora = deps.agora();
  const { search, searchParams } = new URL(req.url);
  const href = `https://${onde.host}${o.caminho}${search}`;
  const pagina = caminhoLimpo(href);
  if (!pagina) return null;
  let abriu = false;
  const v = chegar({
    armario,
    href,
    referrer: req.headers.get("referer") ?? "",
    superficie: o.superficie,
    recarga: false,
    hosts: [...enderecos.dominios, ...enderecos.checkout],
    gv: lerGv(searchParams.get("gv") ?? "", loja, agora),
    g: conhecido ?? novaChave(randomBytes),
    agora: agora.getTime(),
    nova: () => {
      abriu = true;
      return novaChave(randomBytes);
    },
  });
  // Veio do cookie, que qualquer um escreve, e volta num cabeçalho.
  const marca = /^[0-9a-f]{8}$/.test(v.marca) ? v.marca : "";

  // Só de quem abriu: o banco guarda a primeira entrada, e um "direto" daqui tomaria o lugar da verdadeira.
  const entrada = abriu && v.o ? comCookiesDaMeta(v.o, cookies).entrada : null;
  const resposta = lerResposta(armario);
  // Visitante trocado pelo `gv`: o "pode" guardado aqui era de outro, e o deste pode ter sido "só medir".
  const podeDeOutro = resposta?.[0] === "1" && v.g !== conhecido;
  const ua = req.headers.get("user-agent") ?? "";
  const doVisitante = { device: APARELHOS[aparelho(ua, 0)], ...consentimentoDe(podeDeOutro ? null : resposta, req.headers.get("sec-gpc") === "1", agora.getTime()) };
  // O que `doPedido` lê: depois da resposta o pedido já não é nosso.
  const rede = new Headers();
  for (const nome of ["x-forwarded-for", "x-vercel-ip-city", "x-vercel-ip-country-region"]) {
    const valor = req.headers.get(nome);
    if (valor) rede.set(nome, valor);
  }

  const gravar = async (eventos: EventoDoServidor[]): Promise<boolean> => {
    const { doPedido, entradaDaLoja, semContato } = await import("./coletor");
    const de = doPedido(new Request("https://girumo.invalid/", { headers: rede }));
    // Os tetos do coletor, na mesma conta: por pessoa antes do da loja.
    if (await deps.limitar(`jornada-ip:${tenantId}:${de.ip}`, 60, MINUTO)) return false;
    if (await deps.limitar(`jornada:${tenantId}`, 3_000, MINUTO)) return false;
    const at = agora.toISOString();
    // Limpa antes de cortar: telefone partido no corte não seria reconhecido.
    const rotulo = (t: string) => textoLimpo(semContato(textoLimpo(t, 1000)), ROTULO_MAX);
    const gravada = await deps.gravarPacote(tenantId, {
      visitor_key: v.g,
      visit_key: v.chave,
      at,
      ...doVisitante,
      origin: "servidor",
      surface: o.superficie,
      entry: entrada && entradaDaLoja(entrada, enderecos),
      city: de.cidade,
      region: de.estado,
      events: eventos.map((e) => ({
        event_key: randomBytes(12).toString("base64url"),
        kind: e.tipo,
        at,
        host: pagina.host,
        path: pagina.caminho,
        label: e.rotulo ? rotulo(e.rotulo) || null : null,
        product: e.produto ? textoLimpo(e.produto, PRODUTO_MAX) || null : null,
        value: e.valor ?? null,
      })),
      pages: [{ host: pagina.host, path: pagina.caminho, funnel: o.funil, source: "auto" }],
    });
    // Nulo: a visita é de outro visitante (cookie forjado), e ninguém é ligado a ela.
    return gravada.visitaId !== null;
  };

  return {
    visitante: v.g,
    visita: v.chave,
    cookies: [
      cookie(`_gj${sufixo}`, v.g, CHAVE_S, onde.dominio),
      cookie(`_gjv${sufixo}`, `${v.chave}.${marca}`, VISITA_S, onde.dominio),
      // "0", e não vazio: sem o cookie, a etiqueta voltaria a ler a resposta do `localStorage`.
      ...(podeDeOutro ? [cookie(`_gjc${sufixo}`, "0", CHAVE_S, onde.dominio)] : []),
    ],
    enderecos,
    loja,
    registrar(eventos, quem) {
      try {
        deps.depois(async () => {
          try {
            if (!(await gravar(eventos))) return;
            const dono = await quem?.();
            if (!dono || dono.chaves.length === 0) return;
            await deps.identificar(tenantId, {
              visitante: v.g,
              visita: v.chave,
              chaves: dono.chaves,
              via: dono.via,
              leadId: null,
              quando: agora,
            });
          } catch {
            avisar(tenantId, "visita não gravada");
          }
        });
      } catch {
        avisar(tenantId, "visita não agendada");
      }
    },
  };
}

/**
 * A visita de quem abriu esta página: a do `?gv=`, a dos cookies, ou uma nova. `null` = loja desligada, robô, `HEAD`,
 * prefetch, host que não é da loja, ou loja que não respondeu no prazo. Nunca lança: chame sem `await`, junto com as
 * leituras da rota.
 */
export async function visitaDoServidor(req: Request, o: PedidoDeVisita, deps: DepsDoServidor = DEPS): Promise<VisitaDoServidor | null> {
  try {
    if (!deps.comBanco() || !deGente(req, o.soQuemJaVeio === true)) return null;
    const contexto = await contextoDaLoja(o.tenantId, deps);
    return contexto && montarVisita(req, o, contexto.enderecos, deps);
  } catch {
    avisar(o.tenantId, "visita não aberta");
    return null;
  }
}

/**
 * O destino de um redirecionamento: site da própria loja em outro host leva `?gv=`. O cookie daqui não vale lá, e a compra
 * ficaria sem o anúncio que trouxe a pessoa. O resto sai como a loja escreveu.
 */
export function destinoComVisita(url: string, host: string, visita: VisitaDoServidor | null): string {
  if (!visita) return url;
  try {
    const gv = montarGv(visita.visitante, visita.visita, visita.loja, new Date());
    const lido = lerLink(url, { ...visita.enderecos, base: url, aqui: host, visitante: "", gv });
    return (lido?.daLoja && lido.href) || url;
  } catch {
    return url;
  }
}

/** A resposta com os cookies da visita depois dos que ela já tem. Sem visita, a mesma resposta. */
export function comCookies(res: Response, visita: VisitaDoServidor | null): Response {
  if (!visita) return res;
  // Cópia: os cabeçalhos de `Response.redirect` são trancados.
  const headers = new Headers(res.headers);
  for (const c of visita.cookies) headers.append("set-cookie", c);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}
