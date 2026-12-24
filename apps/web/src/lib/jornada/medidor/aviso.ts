/**
 * O aviso de cookies na etiqueta (`/j/p.js`, baixado só quando a loja tem aviso): diz ao pixel e ao gtag da página o que a pessoa permitiu, abre o aviso (`/j/a.js`, só
 * para quem falta responder) e deixa o botão que reabre. Entra no `w.js`
 * e no `t.js` só como tipo.
 */
import { tentar } from "./tentar";

export type AvisoDaConfiguracao = { versao: number; texto: string; link: string | null };
export type Escolha = "pode" | "so_medir";
export type JanelaDoAviso = Window & {
  /** O do `a.js`: abre e devolve quem fecha. */
  GirumoAviso?: (texto: string, link: string | null, escolher: (v: Escolha) => void, voltar?: HTMLElement) => () => void;
  fbq?: (...a: unknown[]) => void;
  gtag?: (...a: unknown[]) => void;
};

const ROBO_RE = /bot|crawl|spider|slurp|lighthouse|headless/i;

export type LigarAviso = typeof ligarAviso;

/**
 * `dita`: a resposta que vale, já conferida (`<0|1|2>.<versão>.<hora>`, "2" só com GPC); como `podeAnuncio`, o "pode" só
 * vale à versão atual. `calado`: o site já respondeu pelo aviso dele. Devolve quem reaplica a permissão; com `true`, tira o nosso da
 * página de vez.
 */
export function ligarAviso(
  w: JanelaDoAviso,
  base: string,
  aviso: AvisoDaConfiguracao,
  dita: () => string,
  calado: boolean,
  escolher: (v: Escolha) => void,
): (calar?: boolean) => void {
  const doc = w.document;
  let fechar: (() => void) | undefined;
  let botao: HTMLButtonElement | undefined;
  let baixando: boolean | undefined;

  const atual = (d: string): boolean => +d.split(".")[1] === aviso.versao;

  function aplicar(): void {
    const d = dita();
    const pode = d[0] === "1" && atual(d);
    const v = pode ? "granted" : "denied";
    // Sem o pixel ou o gtag na página, a chamada falha e fica por isso.
    tentar(() => w.fbq!("consent", pode ? "grant" : "revoke"));
    tentar(() => w.gtag!("consent", "update", { ad_storage: v, analytics_storage: v, ad_user_data: v, ad_personalization: v }));
  }

  /** `voltar`: o botão que reabriu; o foco vai para a barra e volta para ele. */
  function mostrar(voltar?: HTMLElement): void {
    // `a.js` bloqueado ou trocado no caminho não vira erro na página.
    tentar(() => {
      if (calado) return;
      fechar = w.GirumoAviso!(
        aviso.texto,
        aviso.link,
        (v) => {
          escolher(v);
          porBotao();
        },
        voltar,
      );
    });
  }

  function abrir(voltar?: HTMLElement): void {
    if (w.GirumoAviso) return mostrar(voltar);
    if (baixando) return;
    baixando = true;
    const s = doc.createElement("script");
    s.src = `${base}/j/a.js`;
    s.onload = () => mostrar(voltar);
    doc.body.appendChild(s);
  }

  function porBotao(): void {
    if (botao) return;
    botao = doc.createElement("button");
    botao.type = "button";
    botao.textContent = "Preferências de cookies";
    botao.style.cssText = "display:block;font-size:12px";
    botao.onclick = () => abrir(botao);
    doc.body.appendChild(botao);
  }

  function tela(): void {
    const d = dita();
    if (calado || d === "2" || ROBO_RE.test(w.navigator.userAgent)) return;
    if (atual(d)) porBotao();
    else abrir();
  }

  aplicar();
  // Outra aba pode ter respondido, e a página volta a ser vista.
  ["storage", "pageshow", "focus", "visibilitychange"].forEach((t) => w.addEventListener(t, aplicar));
  // No toque, antes dos handlers da página.
  w.addEventListener("click", aplicar, true);
  // O pixel que chega depois da etiqueta, no `load` ou um pouco depois dele.
  const tardio = () => w.setTimeout(aplicar, 3000);
  w.addEventListener("load", () => {
    aplicar();
    tardio();
  });
  if (doc.readyState === "complete") tardio();
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", () => tentar(tela));
  else tentar(tela);

  return (calar) => {
    if (!calar) return aplicar();
    calado = true;
    if (fechar) fechar();
    if (botao) botao.remove();
  };
}
