/**
 * As três rotas públicas do chat (PR 3), vistas da conversa. Mesma origem do documento: `fetch`
 * relativo, sem CORS.
 *
 * - `sessao` na primeira resposta; `passo` nas seguintes e nos eventos (`whatsapp`, `pixel`). Os dois
 *   levam só IDS dos campos, nunca o valor (Global Constraints, "Dado pessoal").
 * - `concluir` no fim qualificado: o único pedido com o que a visita digitou.
 *
 * O canal (`criarCanal`) põe `sessao` e `passo` numa fila: a sessão nasce uma vez só, o `passo` leva
 * sempre as respostas inteiras (o último vale) e, se a rede cair, tenta de novo em 1, 3, 10 e 30 s.
 * Decide pelo status HTTP: o 429 do middleware não tem o corpo das rotas.
 */
import type { LinhaDoResumo, OrigemDaVisita, Respostas } from "../tipos";
import type { Conclusao, DestinoFinal } from "./estado";
import type { JornadaDaVisita } from "./mensagens";

export type Rota = "sessao" | "passo" | "concluir";
/** `null`: a rede falhou (sem resposta). */
export type Resposta = { status: number; corpo: unknown } | null;
export type Enviar = (rota: Rota, corpo: object, manter: boolean) => Promise<Resposta>;

/** O que a conversa sabe da visita. Objeto vivo: `origem`, `contexto` e `site` mudam com o `ola` e o `abrir`. */
export type Visita = {
  chat: string;
  token: string;
  teste: boolean;
  origem: OrigemDaVisita;
  contexto: string | null;
  site: string | null;
  /** A visita da Jornada, se a loja a tem ligada: vai no `sessao` e no `concluir`. */
  jornada?: JornadaDaVisita;
  /** Valor do campo-isca (gente não vê, robô preenche). */
  hp: () => string;
};

export const ESPERAS_MS = [1000, 3000, 10000, 30000];
/** Tetos do corpo do `sessao` (PR 3: `hp` até 200; o contexto do banco até 120). */
const HP_MAX = 200;
const RESUMO_MAX = 30;

type Solto = Record<string, unknown>;
const objeto = (v: unknown): Solto | null => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Solto) : null);
const texto = (v: unknown, max: number): string | null => (typeof v === "string" && v !== "" && v.length <= max ? v : null);

/** Ids dos campos por onde a visita passou, preenchendo ou pulando. Valor nenhum. */
export function idsDosCampos(r: Respostas): string[] {
  return Object.keys(r.campos);
}

export function corpoDaSessao(v: Visita, r: Respostas): object {
  const corpo: Solto = {
    chat: v.chat,
    token: v.token,
    escolhas: r.escolhas,
    campos: idsDosCampos(r),
    origem: v.origem,
    site: v.site,
    hp: v.hp().slice(0, HP_MAX),
  };
  if (v.contexto) corpo.contexto = v.contexto;
  if (v.jornada) corpo.jornada = v.jornada;
  return corpo;
}

export function corpoDoPasso(sessao: string, r: Respostas, evento?: "whatsapp" | "pixel"): object {
  const corpo: Solto = { sessao, escolhas: r.escolhas, campos: idsDosCampos(r) };
  if (evento) corpo.evento = evento;
  return corpo;
}

/** `campos[id] = ""` é "pulou". O `token` só vai na conversa de teste (o servidor não tem sessão para achar o chat). */
export function corpoDoConcluir(sessao: string, r: Respostas, v: Visita): object {
  const campos: Record<string, string> = {};
  for (const id of Object.keys(r.campos)) {
    const valor = r.campos[id];
    campos[id] = typeof valor === "string" ? valor : "";
  }
  const corpo: Solto = { sessao, escolhas: r.escolhas, campos };
  if (v.teste) corpo.token = v.token;
  if (v.jornada) corpo.jornada = v.jornada;
  return corpo;
}

export type Abertura = { tipo: "ok"; sessao: string } | { tipo: "token" } | { tipo: "tentar" } | { tipo: "falhou" };

const vale = (r: Resposta): boolean => r === null || r.status === 429 || r.status >= 500;

export function lerAbertura(r: Resposta): Abertura {
  if (vale(r)) return { tipo: "tentar" };
  if (r && r.status === 401) return { tipo: "token" };
  const corpo = objeto(r && r.corpo);
  const sessao = corpo && texto(corpo.sessao, 64);
  return r && r.status === 200 && sessao ? { tipo: "ok", sessao } : { tipo: "falhou" };
}

function destinoDe(bruto: unknown): DestinoFinal {
  const d = objeto(bruto);
  if (!d || (d.tipo !== "whatsapp" && d.tipo !== "grupo")) return { tipo: "mensagem" };
  const https = texto(d.https, 4096);
  if (!https || https.indexOf("https://") !== 0) return { tipo: "mensagem" };
  const deep = texto(d.deep, 4096);
  return { tipo: d.tipo, https, deep: deep && deep.indexOf("whatsapp://send?") === 0 ? deep : null };
}

function resumoDe(bruto: unknown): LinhaDoResumo[] {
  const linhas: LinhaDoResumo[] = [];
  if (!Array.isArray(bruto)) return linhas;
  for (const item of bruto.slice(0, RESUMO_MAX)) {
    const l = objeto(item);
    const rotulo = l && texto(l.rotulo, 200);
    const valor = l && texto(l.valor, 1000);
    if (rotulo && valor) linhas.push({ rotulo, valor });
  }
  return linhas;
}

export function lerConclusao(r: Resposta): Conclusao {
  if (vale(r) || !r) return { tipo: "tentar" };
  const corpo = objeto(r.corpo) || {};
  if (r.status === 422 && corpo.error === "campo" && typeof corpo.no === "string") {
    return { tipo: "campo", no: corpo.no, motivo: typeof corpo.motivo === "string" ? corpo.motivo : "formato" };
  }
  if (r.status !== 200) return { tipo: "falhou" };
  if (corpo.estado === "desqualificado") return { tipo: "desqualificado" };
  // `-` = sem evento: nada a avisar ao site (sem pixel). A conversa segue igual.
  const evento = texto(corpo.evento, 64);
  if (corpo.estado !== "qualificado" || !evento) return { tipo: "falhou" };
  return {
    tipo: "qualificado",
    evento: evento === "-" ? "" : evento,
    etiqueta: texto(corpo.etiqueta, 24),
    codigo: texto(corpo.codigo, 12),
    resumo: resumoDe(corpo.resumo),
    destino: destinoDe(corpo.destino),
  };
}

export type DepsDoCanal = {
  enviar: Enviar;
  /** Agendar a nova tentativa (`setTimeout` no navegador). */
  depois: (ms: number, f: () => void) => void;
  /** 401: o token do documento venceu. Quem chama recarrega o documento (uma vez). */
  tokenVencido: () => void;
  /** A sessão nasceu: guardar, para a próxima página continuar nela. */
  aoAbrirSessao: (sessao: string) => void;
};

export type Canal = {
  sessao(): string | null;
  /** Respostas novas (`sessao` ou `passo`). O último estado vale: dois seguidos viram um pedido. */
  registrar(r: Respostas): void;
  evento(evento: "whatsapp" | "pixel", r: Respostas): void;
  concluir(r: Respostas): Promise<Conclusao>;
  /** "Começar de novo": a próxima resposta abre outra sessão. */
  reiniciar(): void;
  /** `pagehide`: o que ainda está na fila sai por `sendBeacon`. */
  despejar(beacon: (url: string, corpo: string) => boolean): void;
};

type Pendente = { r: Respostas; evento?: "whatsapp" | "pixel" };

export function criarCanal(visita: Visita, deps: DepsDoCanal, sessaoGuardada: string | null = null): Canal {
  let sessao = sessaoGuardada;
  let ultimo: Respostas | null = null;
  const eventos: Pendente[] = [];
  let ocupado = false;
  let falhas = 0;
  let geracao = 0;
  let abrindo: Promise<Abertura["tipo"]> | null = null;
  /** `concluir` que deu certo: não se reenvia com dados alterados (o servidor revalidaria o corpo novo). */
  let concluida: Conclusao | null = null;

  function garantirSessao(r: Respostas): Promise<Abertura["tipo"]> {
    if (sessao) return Promise.resolve("ok");
    if (!abrindo) {
      const g = geracao;
      const p: Promise<Abertura["tipo"]> = deps.enviar("sessao", corpoDaSessao(visita, r), false).then((resp) => {
        if (abrindo === p) abrindo = null;
        if (g !== geracao) return "falhou";
        const a = lerAbertura(resp);
        if (a.tipo === "ok") {
          sessao = a.sessao;
          deps.aoAbrirSessao(a.sessao);
        } else if (a.tipo === "token") deps.tokenVencido();
        return a.tipo;
      });
      abrindo = p;
    }
    return abrindo;
  }

  function agendar(): void {
    if (falhas >= ESPERAS_MS.length) return; // desiste até a próxima resposta
    deps.depois(ESPERAS_MS[falhas++], () => void drenar());
  }

  async function drenar(): Promise<void> {
    if (ocupado) return;
    ocupado = true;
    try {
      while (ultimo || eventos.length) {
        const g = geracao;
        const item: Pendente = ultimo ? { r: ultimo } : eventos[0];
        if (!sessao) {
          const a = await garantirSessao(item.r);
          if (g !== geracao) continue;
          if (a === "tentar") return agendar();
          if (a !== "ok") {
            ultimo = null;
            eventos.length = 0;
            return;
          }
          // A sessão já levou estas respostas.
          if (!item.evento && ultimo === item.r) ultimo = null;
          falhas = 0;
          continue;
        }
        const resp = await deps.enviar("passo", corpoDoPasso(sessao, item.r, item.evento), true);
        if (g !== geracao) continue;
        if (vale(resp)) return agendar();
        falhas = 0;
        if (item.evento) eventos.shift();
        else if (ultimo === item.r) ultimo = null;
      }
    } finally {
      ocupado = false;
    }
  }

  return {
    sessao: () => sessao,
    registrar(r) {
      ultimo = r;
      falhas = 0;
      void drenar();
    },
    evento(evento, r) {
      eventos.push({ r, evento });
      falhas = 0;
      void drenar();
    },
    async concluir(r) {
      if (concluida) return concluida;
      ultimo = null; // o concluir leva tudo
      const a = await garantirSessao(r);
      if (a !== "ok") return { tipo: a === "tentar" ? "tentar" : "falhou" };
      const resp = await deps.enviar("concluir", corpoDoConcluir(sessao as string, r, visita), true);
      if (resp && resp.status === 401) deps.tokenVencido();
      const lida = lerConclusao(resp);
      if (lida.tipo === "qualificado" || lida.tipo === "desqualificado") concluida = lida;
      return lida;
    },
    reiniciar() {
      geracao++;
      sessao = null;
      concluida = null;
      ultimo = null;
      eventos.length = 0;
      falhas = 0;
      abrindo = null;
    },
    despejar(beacon) {
      if (!sessao) return;
      const fila: Pendente[] = (ultimo ? [{ r: ultimo }] : []).concat(eventos);
      for (const item of fila) beacon("/api/chat/passo", JSON.stringify(corpoDoPasso(sessao, item.r, item.evento)));
      ultimo = null;
      eventos.length = 0;
    },
  };
}

/** O `Enviar` de verdade: `fetch` relativo, JSON, `keepalive` quando pedido. */
export function enviarPorFetch(f: typeof fetch): Enviar {
  return async (rota, corpo, manter) => {
    try {
      const r = await f(`/api/chat/${rota}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(corpo),
        keepalive: manter,
        credentials: "same-origin",
      });
      let dado: unknown = null;
      try {
        dado = await r.json();
      } catch {
        dado = null;
      }
      return { status: r.status, corpo: dado };
    } catch {
      return null;
    }
  };
}

/** `sendBeacon` com corpo JSON (Blob com o tipo, para o servidor ler como JSON). */
export function beaconDe(n: Navigator): (url: string, corpo: string) => boolean {
  return (url, corpo) => {
    try {
      return n.sendBeacon(url, new Blob([corpo], { type: "application/json" }));
    } catch {
      return false;
    }
  };
}
