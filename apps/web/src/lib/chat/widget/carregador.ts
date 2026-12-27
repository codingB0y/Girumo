/**
 * Carregador (`/chat/w.js`), PR 6. Roda na página do cliente, pela linha
 * `<script async src="https://www.girumo.com.br/chat/w.js" data-girumo-chat="gw_…"></script>`.
 *
 * Convivência com um site que não é nosso:
 * - nada lança para fora (tudo em `try/catch`); as globais são `window.GirumoChat` e, da Jornada, `window.Girumo`;
 * - estilo só no iframe, por CSSOM (`style.setProperty` com `important`): a CSP do site não barra CSSOM e
 *   o `!important` do nosso estilo em linha vence o CSS do site;
 * - o iframe fica sem tamanho e invisível até o `pronto`. Site fora da lista: o navegador barra o documento
 *   (`frame-ancestors`), o `pronto` nunca chega e o iframe sai depois de `DESISTE_MS`;
 * - `postMessage` só para a origem do script, e só obedece mensagem do nosso iframe e dessa origem.
 */
import { medir, type JanelaDaGirumo } from "../../jornada/medidor";
import { abrirWhatsapp, ehCelular } from "./abrir-whatsapp";
import { ID_DO_CHAT_RE, LIMITES_DA_MENSAGEM, jornadaDaVisita, type DaConversa, type DoCarregador } from "./mensagens";
import { chaveDaOrigem, cookiesDaVisita, lerGuardada, origemDaVisita, proximaOrigem, type OrigemGuardada } from "./origem";
import { avisarContato, avisarLead, avisarParada, type JanelaDoPixel } from "./pixel";
import {
  ATRIBUTO_DO_QUADRO,
  CAMADA,
  DESISTE_MS,
  abrirEmAba,
  aberturaPedida,
  alturaDoEncaixe,
  baseDoScript,
  estiloDoQuadro,
  mensagemDoQuadro,
  type Estilo,
  type Tamanho,
} from "./quadro";

type GirumoChat = { abrir(contexto?: string): void; fechar(): void };
type Janela = JanelaDaGirumo & { GirumoChat?: GirumoChat };

/** O que não muda com o modo. */
const FIXO: Estilo = {
  border: "0",
  margin: "0",
  padding: "0",
  display: "block",
  "max-width": "none",
  "max-height": "none",
  "min-width": "0",
  "min-height": "0",
  background: "transparent",
  // Mesmo esquema do documento do chat: com esquemas diferentes o navegador pinta o fundo do iframe.
  "color-scheme": "normal",
  "z-index": String(CAMADA),
  // CSS do site não deixa o chat transparente, deslocado ou recortado (e ainda clicável).
  opacity: "1",
  transform: "none",
  filter: "none",
  "clip-path": "none",
  transition: "none",
};

function pintar(el: HTMLElement, estilo: Estilo): void {
  for (const k in estilo) el.style.setProperty(k, estilo[k], "important");
}

/** Lê e regrava a origem guardada. `localStorage` cheio ou negado: fica só a URL de agora. */
function origemGuardada(chave: string, agora: number): OrigemGuardada {
  let guardada: OrigemGuardada | null = null;
  try {
    guardada = lerGuardada(localStorage.getItem(chave), agora);
  } catch {
    // Sem acesso: segue sem.
  }
  const r = proximaOrigem(guardada, { href: location.href, referrer: document.referrer, agora });
  if (r.gravar) {
    try {
      localStorage.setItem(chave, JSON.stringify(r.origem));
    } catch {
      // Cheio ou negado.
    }
  }
  return r.origem;
}

function acharScript(): HTMLScriptElement | null {
  const atual = document.currentScript;
  if (atual && atual.hasAttribute("data-girumo-chat")) return atual as HTMLScriptElement;
  return document.querySelector<HTMLScriptElement>("script[data-girumo-chat]");
}

function acharEncaixe(): HTMLElement | null {
  return document.querySelector<HTMLElement>("[data-girumo-chat-inline]");
}

function iniciar(w: Janela): void {
  if (w.GirumoChat) return; // segunda linha de instalação ou script carregado duas vezes: um chat só
  const script = acharScript();
  if (!script) return;
  const id = script.getAttribute("data-girumo-chat") || "";
  const base = baseDoScript(script.src, location.href);
  if (!base || !ID_DO_CHAT_RE.test(id)) return;

  // Isolado do chat: o que der errado de um lado não alcança o outro. Se a visita só existir depois do `pronto`, vai num
  // segundo `ola`, de que a conversa lê só ela.
  try {
    medir(w, base, id, cumprimentar);
  } catch {
    // O chat segue sem a Jornada.
  }

  const semBalao = script.getAttribute("data-girumo-chat-balao") === "nao";
  const celular = ehCelular(navigator.userAgent);
  // Carregador da mesma origem da página = página pronta, num host da Girumo que todas as lojas dividem.
  const naGirumo = base === location.origin;
  const origem = origemGuardada(chaveDaOrigem(id, naGirumo), Date.now());

  let quadro: HTMLIFrameElement | null = null;
  let encaixe: HTMLElement | null = null;
  let pronto = false;
  let desistiu = false;
  let espera = 0;
  let pedido: Tamanho | null = null;
  let pendente: { contexto: string | null } | null = null;
  let overflowAntes: string | null = null;
  let pixelLigado = false;
  let contatoAvisado = false;
  let jornadaDita = "";
  let saida = "";
  const leads: string[] = [];

  function enviar(m: DoCarregador): void {
    const janela = quadro && quadro.contentWindow;
    if (janela && pronto) janela.postMessage(m, base as string);
  }

  /** Trava a rolagem do `body` enquanto a conversa cobre a tela do celular. */
  function travar(sim: boolean): void {
    const corpo = document.body;
    if (!corpo) return;
    if (sim && overflowAntes === null) {
      overflowAntes = corpo.style.getPropertyValue("overflow");
      corpo.style.setProperty("overflow", "hidden");
    } else if (!sim && overflowAntes !== null) {
      if (overflowAntes) corpo.style.setProperty("overflow", overflowAntes);
      else corpo.style.removeProperty("overflow");
      overflowAntes = null;
    }
  }

  function aplicar(): void {
    if (!quadro) return;
    const vv = w.visualViewport;
    const vista = { largura: w.innerWidth, altura: vv ? vv.height : w.innerHeight, topo: vv ? vv.offsetTop : 0 };
    const altura = encaixe ? alturaDoEncaixe(encaixe.getAttribute("data-altura")) : null;
    // Só há pedido depois do `pronto`.
    pintar(quadro, estiloDoQuadro(pedido, vista, altura, semBalao));
    // O modo, para o CSS da página: o balão pode dar lugar a uma barra dela, e a conversa aberta não.
    quadro.setAttribute(ATRIBUTO_DO_QUADRO, pedido ? pedido.modo : "");
    // Encaixado fica no fluxo da página: sem camada por cima do cabeçalho fixo e dos modais do site.
    if (encaixe) quadro.style.setProperty("z-index", "auto", "important");
    travar(!encaixe && pedido !== null && pedido.modo === "tela");
  }

  /** Cria o iframe se não há um na página, e troca o flutuante pelo encaixado se o bloco apareceu depois (SPA). */
  function montar(): void {
    if (desistiu || !document.body) return;
    const lugar = acharEncaixe();
    if (quadro && document.contains(quadro) && (encaixe || !lugar)) return;
    if (quadro && quadro.parentNode) quadro.parentNode.removeChild(quadro);
    w.clearTimeout(espera);
    travar(false);
    encaixe = lugar;
    pronto = false;
    pedido = null;
    const q = document.createElement("iframe");
    q.title = "Chat";
    // Sem query: é a chave do cache da CDN. Tudo o que é da visita vai no `ola`.
    q.src = `${base}/chat/${id}`;
    pintar(q, FIXO);
    quadro = q;
    aplicar();
    (lugar || document.body).appendChild(q);
    espera = w.setTimeout(() => {
      try {
        if (pronto || quadro !== q) return;
        desistiu = true;
        if (q.parentNode) q.parentNode.removeChild(q);
        quadro = null;
      } catch {
        // Nada escapa para o site.
      }
    }, DESISTE_MS);
  }

  /** "" sem a Jornada. `window.Girumo` pode ser da própria loja, e aí não tem `visita`. */
  function visitaDaJornada(): string {
    try {
      return w.Girumo!.visita();
    } catch {
      return "";
    }
  }

  /** A saída do chat na Jornada. O link `/r/` da campanha não entra: ele registra no servidor. */
  function contarSaida(https: string): void {
    const destino = /^https:\/\/(wa\.me|chat\.whatsapp\.com)\//.exec(https);
    // A conversa abre sozinha e, se o app não veio, a pessoa toca no botão: é a mesma saída.
    if (!destino || https === saida) return;
    saida = https;
    try {
      w.Girumo!.evento(destino[1] === "wa.me" ? "whatsapp" : "grupo", { rotulo: "Chat" });
    } catch {
      // Sem a Jornada, ou `window.Girumo` da própria loja.
    }
  }

  /** A visita nasceu depois do primeiro `ola` (ligada pelo `t.js`) ou trocou (30 minutos parada). */
  function atualizarJornada(): void {
    if (pronto && visitaDaJornada() !== jornadaDita) cumprimentar();
  }

  /** Com a Jornada desligada, ou antes de ela responder, o `ola` é o de sempre. */
  function cumprimentar(): void {
    jornadaDita = visitaDaJornada();
    const jornada = jornadaDaVisita(jornadaDita);
    const ola: DoCarregador = {
      girumoChat: 1,
      tipo: "ola",
      origem: origemDaVisita(origem, { pagina: location.href, cookies: cookiesDaVisita(document.cookie, naGirumo) }),
      celular,
      inline: encaixe !== null,
      largura: w.innerWidth,
    };
    if (jornada) ola.jornada = jornada;
    enviar(ola);
  }

  function receber(m: DaConversa): void {
    if (m.tipo === "pronto") {
      // Também depois de uma recarga do iframe: a conversa nova pede outro `ola`.
      pronto = true;
      pedido = null;
      w.clearTimeout(espera);
      cumprimentar();
      if (pendente) {
        enviar({ girumoChat: 1, tipo: "abrir", contexto: pendente.contexto });
        pendente = null;
      }
      aplicar();
      return;
    }
    if (!pronto) return;
    atualizarJornada();
    if (m.tipo === "tamanho") {
      pedido = m;
      aplicar();
    } else if (m.tipo === "qualificado") {
      if (leads.indexOf(m.evento) >= 0) return;
      leads.push(m.evento);
      pixelLigado = m.pixel;
      enviar({ girumoChat: 1, tipo: "pixel", lead: avisarLead(w as unknown as JanelaDoPixel, m) });
    } else if (m.tipo === "parou") {
      avisarParada(w as unknown as JanelaDoPixel, m.fim);
    } else if (m.tipo === "whatsapp") {
      const plano = aberturaPedida(m, navigator.userAgent);
      if (!plano) return;
      contarSaida(m.https);
      if (pixelLigado && !contatoAvisado) {
        contatoAvisado = true;
        avisarContato(w as unknown as JanelaDoPixel);
      }
      if (plano.novaAba) abrirEmAba(w, plano.primeiro);
      else abrirWhatsapp({ https: m.https, deep: m.deep }, w);
    }
  }

  const api: GirumoChat = {
    abrir(contexto?: string): void {
      try {
        montar();
        atualizarJornada();
        const c = typeof contexto === "string" && contexto ? contexto.slice(0, LIMITES_DA_MENSAGEM.contexto) : null;
        // Antes do DOM pronto não há iframe ainda: o pedido espera o `pronto` (depois de desistir, fica parado).
        if (quadro && pronto) enviar({ girumoChat: 1, tipo: "abrir", contexto: c });
        else pendente = { contexto: c };
      } catch {
        // O site segue.
      }
    },
    fechar(): void {
      try {
        // `abrir()` seguido de `fechar()` antes do `pronto`: o chat não abre depois.
        pendente = null;
        enviar({ girumoChat: 1, tipo: "fechar" });
      } catch {
        // Idem.
      }
    },
  };
  w.GirumoChat = api;

  w.addEventListener("message", (e: MessageEvent) => {
    try {
      const m = mensagemDoQuadro(e, { janela: quadro ? quadro.contentWindow : null, base });
      if (m) receber(m);
    } catch {
      // Nada escapa para o site.
    }
  });

  // Delegado no `document`: botão que a SPA desenha depois também abre.
  document.addEventListener("click", (e: MouseEvent) => {
    try {
      const alvo = e.target as Element | null;
      const botao = alvo && typeof alvo.closest === "function" ? alvo.closest("[data-girumo-chat-abrir]") : null;
      // Depois de desistir (site fora da lista), o link de reserva do botão continua valendo.
      if (!botao || desistiu) return;
      e.preventDefault();
      api.abrir(botao.getAttribute("data-girumo-chat-contexto") || undefined);
    } catch {
      // Idem.
    }
  });

  const reaplicar = (): void => {
    try {
      aplicar();
    } catch {
      // Idem.
    }
  };
  w.addEventListener("resize", reaplicar);
  if (w.visualViewport) {
    w.visualViewport.addEventListener("resize", reaplicar);
    w.visualViewport.addEventListener("scroll", reaplicar);
  }

  const comecar = (): void => {
    try {
      montar();
    } catch {
      // Idem.
    }
  };
  // `async` pode rodar antes do fim do HTML: espera o DOM para achar o bloco encaixado.
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", comecar);
  else comecar();
}

try {
  iniciar(window as Janela);
} catch {
  // Navegador antigo ou página estranha: o site do cliente segue sem o chat.
}
