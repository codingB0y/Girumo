/**
 * O medidor da Jornada: roda no site do cliente, dentro do `/chat/w.js` ou sozinho no `/j/t.js`.
 *
 * - Nada lança para fora, nada segura clique ou envio, e de campo não se lê valor. A exceção mora em outro arquivo, o
 *   `f.js`, baixado só na página cujo formulário a loja ligou.
 * - Até a configuração chegar, os eventos esperam na memória: nada sai do navegador nem é gravado. Loja desligada ou
 *   erro na configuração: solta tudo e não faz mais nada.
 * - A visita é do navegador, não da aba: a cada evento lê de novo o que está guardado.
 */
import { caminhoLimpo } from "../caminho";
import { lerGv, montarGv, novaChave } from "../codigo";
import type { EventoDoPacote, PacoteDeContato } from "../pacote";
import { abreVisita, type Chegada } from "../visita";
import {
  abrirArmario,
  conferirResposta,
  dominioDoCookie,
  gravarChave,
  gravarResposta,
  lerChave,
  lerResposta,
  respostaNoPacote,
  sufixoDaLoja,
  type Armario,
} from "./chave";
import type { AvisoDaConfiguracao, Escolha, LigarAviso } from "./aviso";
import { ouvirCliques, peloNome } from "./cliques";
import { aparelho, comCookiesDaMeta, montarPacotes } from "./fila";
import { ouvirFormularios } from "./formulario";
import { rotuloLimpo, semGv, textoLimpo } from "./links";
import { produtoDaPagina } from "./produto";
import { tentar } from "./tentar";
import { ouvirVideos } from "./video";
import { chegar, gravarVisita, lerVisita, novaDireta, type Guardada } from "./visita";

export type DadosDoEvento = { rotulo?: string; produto?: string; valor?: number };
export type Girumo = {
  /** `<visitante>.<visita>`, com `.2` no fim para quem disse "só medir" (ou por GPC); "" enquanto a Jornada não está ligada. */
  visita(): string;
  consentimento(v: "pode" | "so_medir"): void;
  /** Um dos `TIPOS_DE_EVENTO`, ou um nome da loja, que vira `clique` com o nome no rótulo. */
  evento(nome: string, dados?: DadosDoEvento): void;
};
export type JanelaDaGirumo = Window & { Girumo?: Girumo };

/** Na captura, ou na bolha (depois dos scripts da página). */
export type Ouvir = (tipo: string, fn: (e: Event) => void, bolha?: boolean) => void;
/** `daLoja`: o toque foi em link da própria loja. */
export type Registrar = (t: EventoDoPacote["t"], dados?: DadosDoEvento, daLoja?: boolean) => void;

/** O `w.js` é montado com `SEM_SO_AVISO` (`build-chat-widget.mjs`): a opção é só do `t.js` e sai do pacote. */
declare const SEM_SO_AVISO: boolean | undefined;
/** O `f.js`: acha telefone, e-mail e nome no formulário e devolve o corpo do contato; `null` se não há o que mandar. */
export type LeitorDeFormulario = (form: HTMLFormElement, corpo: Omit<PacoteDeContato, "i" | "t" | "m" | "n">) => string | null;
/** Os arquivos à parte (`f.js`, `p.js`) entregam a peça pela própria linha de script deles: nada novo em `window`. */
export type ScriptDaPeca<P> = HTMLScriptElement & { girumo?: (peca: P) => void };
export type ScriptDoLeitor = ScriptDaPeca<LeitorDeFormulario>;

const ENVIO_MS = 5000;
/** Página que gera evento sem parar não enche a memória. */
const FILA_MAX = 200;
const PRODUTO_MAX = 80;
/** Bem abaixo do teto do coletor, que recusaria o pacote inteiro. */
const VALOR_MAX = 1e9;
/** O site que desenha no navegador põe o produto na página depois. */
const DESENHO_MS = 1000;

/** `GET /api/p/j/c/<chave>`. O que vier fora disto derruba a etiqueta, não o site. */
type Configuracao = { ligado: true; loja: string; dominios: string[]; checkout: string[]; aviso: AvisoDaConfiguracao | null; forms?: string[] };

/**
 * Liga o medidor. `aoLigar` corre quando a visita já existe. `soAviso` (página que o servidor já mede): só a entrada, a
 * visita, o aviso e o envio, sem ouvir toques, vídeos e formulários nem vigiar o endereço.
 */
export function medir(w: JanelaDaGirumo, base: string, chave: string, aoLigar?: () => void, soAviso?: boolean): void {
  // Duas linhas na mesma página (`w.js` e `t.js`): mede uma vez só. Se o nome já é da loja, fica com ela. Um elemento
  // com `id="Girumo"` também aparece aqui, mas não é nome de ninguém.
  if (w.Girumo && !(w.Girumo as unknown as Node).nodeType) return;
  const { document: doc, location: lugar, navigator: nav } = w;
  const inicio = lugar.href;
  const referrer = doc.referrer;
  const superficie = base === lugar.origin ? "pagina" : "site";
  let fila: EventoDoPacote[] = [];
  let ultimo: EventoDoPacote | null = null;
  let loja: Configuracao | null = null;
  let armario: Armario;
  let visita: Guardada = { g: "", chave: "", marca: "", ultima: 0 };
  /** 1 pode, 2 só medir; "" enquanto o site não disser nada nesta página. */
  let resposta = "";
  let respostaNova = false;
  let desligado = false;
  let aviso: ReturnType<LigarAviso> | undefined;
  /** O site respondeu pelo aviso dele: o nosso não aparece, chegue o `p.js` antes ou depois. */
  let propria = false;
  let relogio = 0;
  let pagina = "";
  let produtoVisto = "";
  let leitor: LeitorDeFormulario | null = null;
  let pediuLeitor = false;
  let contarClique = (): void => undefined;

  const nova = (): string => novaChave((n) => w.crypto.getRandomValues(new Uint8Array(n)));

  const seguro = <A extends unknown[]>(fn: (...a: A) => void) => (...a: A): void => {
    tentar(() => fn(...a));
  };

  const ouvir: Ouvir = (tipo, fn, bolha) => {
    const f = (e: Event): void => {
      if (!desligado) fn(e);
    };
    w.addEventListener(tipo, seguro(f), !bolha);
  };

  /** Confere a visita guardada (outra aba pode ter mudado) e renova os 30 minutos dela. */
  function renovar(agora: number, daLoja?: boolean): void {
    const g = lerChave(armario) || visita.g;
    // Outra aba trocou de visitante: a resposta dada nesta página era do anterior.
    if (g !== visita.g) {
      resposta = "";
      conferirResposta(armario, g);
      if (aviso) aviso();
    }
    let lida = lerVisita(armario, g, agora);
    if (visita.g === g && (!lida || lida.chave === visita.chave)) lida = Object.assign({}, visita, lida);
    // Ninguém chegou de lugar nenhum: só os 30 minutos contam.
    const atual = lida && !abreVisita(lida, { marca: "" } as Chegada, [], agora) ? lida : novaDireta(g, nova(), lugar.href, superficie, agora);
    if (atual.chave !== visita.chave) enviar();
    visita = atual;
    visita.ultima = agora;
    if (daLoja) visita.t = agora;
    gravarVisita(armario, visita);
  }

  function agendar(): void {
    if (loja && !relogio) relogio = w.setTimeout(seguro(enviar), ENVIO_MS);
  }

  const registrar: Registrar = (t, dados, daLoja) => {
    const aqui = caminhoLimpo(lugar.href);
    if (desligado || !aqui) return;
    const agora = Date.now();
    const e: EventoDoPacote = { i: nova().slice(0, 16), t, a: agora, h: aqui.host, p: aqui.caminho };
    const { rotulo, produto, valor } = dados || {};
    if (rotulo) e.l = rotuloLimpo(String(rotulo)) || undefined;
    if (produto) e.r = textoLimpo(String(produto), PRODUTO_MAX) || undefined;
    if (typeof valor === "number" && valor >= 0 && valor <= VALOR_MAX) e.n = valor;
    if (loja) renovar(agora, daLoja);
    if (fila.length < FILA_MAX) fila.push(e);
    ultimo = e;
    agendar();
  };

  function mandar(rota: string, corpo: string): void {
    const url = `${base}/api/p/j${rota}`;
    // Texto puro: sai como `text/plain`, sem consulta prévia de CORS. Sem `sendBeacon`, ou com a fila dele cheia: `fetch`.
    if (tentar(() => nav.sendBeacon(url, corpo))) return;
    w.fetch(url, { method: "POST", body: corpo, mode: "no-cors", keepalive: true }).catch(() => undefined);
  }

  /** `<0|1|2>.<versão>.<hora>`. A guardada vence a desta página: outra aba pode ter respondido depois. */
  const dita = (): string =>
    (nav as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true ? "2" : lerResposta(armario) || resposta || "0";

  const cabeca = () => Object.assign({ v: 1 as const, k: chave, g: visita.g, s: visita.chave }, respostaNoPacote(dita()));

  /** A entrada que o coletor ainda não tem. Os cookies da Meta são lidos agora: o pixel os cria depois da etiqueta. */
  function entradaPendente() {
    const meta = visita.o && comCookiesDaMeta(visita.o, tentar(() => doc.cookie) || "");
    return meta && (visita.m === undefined || (meta.sinal !== "" && meta.sinal !== visita.m)) ? meta : null;
  }

  function enviar(): void {
    w.clearTimeout(relogio);
    relogio = 0;
    if (!loja) return;
    const meta = entradaPendente();
    // Sem evento novo, o cookie ou a resposta que chegou depois vai com o último, que o servidor não conta de novo.
    const eventos = fila.length || !ultimo || !(meta || respostaNova) ? fila : [ultimo];
    if (!eventos.length) return;
    fila = [];
    respostaNova = false;
    const corpos = montarPacotes(
      Object.assign(cabeca(), { d: aparelho(nav.userAgent, nav.maxTouchPoints) }),
      meta ? meta.entrada : undefined,
      eventos,
    );
    if (meta) {
      visita.m = meta.sinal;
      armario.gravar("v", JSON.stringify(visita));
    }
    corpos.forEach((c) => mandar("", c));
  }

  function responder(): void {
    if (!loja || !resposta) return;
    resposta = `${resposta[0]}.${loja.aviso ? loja.aviso.versao : 0}.${Math.floor(Date.now() / 1000).toString(36)}`;
    gravarResposta(armario, resposta);
    respostaNova = true;
    if (aviso) aviso();
    agendar();
  }

  function escolher(v: Escolha): void {
    resposta = v === "pode" ? "1" : "2";
    responder();
  }

  function verProduto(): void {
    // Só com a loja ligada e a página inteira: metade de uma vitrine passaria por página de um produto só.
    const p = !(typeof SEM_SO_AVISO === "undefined" && soAviso) && loja && doc.readyState !== "loading" && produtoDaPagina(doc);
    if (!p || p === produtoVisto) return;
    produtoVisto = p;
    registrar("produto", { produto: p });
  }

  function baixar<P>(nome: string, receber: (peca: P) => void): void {
    const s = doc.createElement("script") as ScriptDaPeca<P>;
    s.async = true;
    s.src = `${base}/j/${nome}.js`;
    s.girumo = receber;
    tentar(() => doc.head.appendChild(s));
  }

  /** A página de agora, se a loja ligou a leitura do formulário dela. Página da Girumo já registra o próprio cadastro. */
  function paginaLida() {
    const aqui = caminhoLimpo(lugar.href);
    return aqui && superficie === "site" && loja && Array.isArray(loja.forms) && loja.forms.includes(aqui.host + aqui.caminho) ? aqui : null;
  }

  function buscarLeitor(): void {
    if (pediuLeitor || !paginaLida()) return;
    pediuLeitor = true;
    baixar<LeitorDeFormulario>("f", (l) => {
      leitor = l;
    });
  }

  /** O envio, já com a visita renovada pelo evento `form`. */
  function lerEnvio(form: HTMLFormElement): void {
    const aqui = paginaLida();
    if (!leitor || !aqui) return;
    const meta = entradaPendente();
    const corpo = leitor(form, Object.assign(cabeca(), { h: aqui.host, p: aqui.caminho, o: meta ? meta.entrada : undefined }));
    if (corpo) mandar("/contato", corpo);
  }

  /** Página nova: na entrada e na troca de endereço sem recarregar. Só a busca ou o fragmento mudou: a mesma. */
  function verPagina(): void {
    const aqui = caminhoLimpo(lugar.href);
    if (!aqui || aqui.host + aqui.caminho === pagina) return;
    pagina = aqui.host + aqui.caminho;
    registrar("pagina");
    buscarLeitor();
    w.setTimeout(seguro(verProduto), DESENHO_MS);
  }

  function vigiarEndereco(): void {
    const mudou = seguro(verPagina);
    (["pushState", "replaceState"] as const).forEach((nome) => {
      // `history` travado pelo site: fica só o `popstate`.
      tentar(() => {
        const original = w.history[nome];
        w.history[nome] = function (this: History, ...a: Parameters<History["pushState"]>) {
          // Troca de endereço dentro do clique: ele é da página de antes.
          tentar(contarClique);
          original.apply(this, a);
          mudou();
        };
      });
    });
    ouvir("popstate", mudou);
    mudou();
  }

  function desligar(): void {
    desligado = true;
    fila = [];
    ultimo = null;
  }

  function ligar(c: Configuracao | null): void {
    if (!c || c.ligado !== true) return desligar();
    const sufixo = sufixoDaLoja(lugar.hostname, base === lugar.origin, c.loja);
    armario = abrirArmario(w, sufixo, sufixo ? null : dominioDoCookie(lugar.hostname, c.dominios));

    const veio = semGv(inicio);
    const naUrl = semGv(lugar.href);
    if (naUrl) tentar(() => w.history.replaceState(w.history.state, "", naUrl.href));
    const navegacao = tentar(() => (w.performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming).type);
    visita = chegar({
      armario,
      href: veio ? veio.href : inicio,
      referrer,
      superficie,
      // "reload" ou "back_forward"; os outros são "navigate" e "prerender".
      recarga: /^[rb]/.test(navegacao || ""),
      hosts: c.dominios.concat(c.checkout),
      gv: veio && lerGv(veio.gv, c.loja, new Date()),
      g: lerChave(armario) || nova(),
      agora: Date.now(),
      nova,
    });
    conferirResposta(armario, visita.g);
    gravarChave(armario, visita.g);
    gravarVisita(armario, visita);
    loja = c;
    responder();
    const doAviso = c.aviso;
    // Só a loja com aviso baixa o `p.js`. Ele lê a resposta de quando chega, não a de agora.
    if (doAviso)
      baixar<LigarAviso>("p", (ligarAviso) => {
        aviso = ligarAviso(w, base, doAviso, dita, propria, escolher);
      });
    if (!(typeof SEM_SO_AVISO === "undefined" && soAviso)) {
      vigiarEndereco();
      buscarLeitor();
    }
    verProduto();
    doc.addEventListener("DOMContentLoaded", seguro(verProduto));
    agendar();
    if (aoLigar) aoLigar();
  }

  w.Girumo = {
    visita: () => (loja ? `${visita.g}.${visita.chave}${dita()[0] === "2" ? ".2" : ""}` : ""),
    consentimento: seguro((v: "pode" | "so_medir") => {
      if (v !== "pode" && v !== "so_medir") return;
      propria = true;
      if (aviso) aviso(true);
      escolher(v);
    }),
    evento: seguro((nome: string, dados?: DadosDoEvento) => {
      if (!nome) return;
      const d = dados || {};
      const { t, l } = peloNome(String(nome), d.rotulo);
      registrar(t, { rotulo: l, produto: d.produto, valor: d.valor });
    }),
  };

  if (!(typeof SEM_SO_AVISO === "undefined" && soAviso)) {
    contarClique = ouvirCliques(
      ouvir,
      registrar,
      () => ({
        base: doc.baseURI,
        aqui: lugar.hostname,
        dominios: loja ? loja.dominios : [],
        checkout: loja ? loja.checkout : [],
        visitante: visita.g,
        gv: loja ? montarGv(visita.g, visita.chave, loja.loja, new Date()) : "",
      }),
      () => produtoDaPagina(doc),
    );
    ouvirVideos(ouvir, registrar);
    ouvirFormularios(ouvir, registrar, lerEnvio);
  }
  ouvir("pagehide", enviar);
  // Ao esconder, porque no celular a página pode morrer escondida. Ao voltar também, sem mal nenhum.
  ouvir("visibilitychange", enviar);
  verPagina();

  // Para outra origem o `fetch` já vai sem cookie.
  w.fetch(`${base}/api/p/j/c/${chave}`)
    .then((r) => (r.ok ? r.json() : null))
    .then(ligar)
    .catch(seguro(desligar));
}
