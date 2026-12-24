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
  GirumoAviso?: (texto: string, link: string | null, escolher: (v: Escolha) => void) => () => void;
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

  function mostrar(): void {
    // `a.js` bloqueado ou trocado no caminho não vira erro na página.
    tentar(() => {
      if (calado) return;
      fechar = w.GirumoAviso!(aviso.texto, aviso.link, (v) => {
        escolher(v);
        porBotao();
      });
    });
  }

  function abrir(): void {
    if (w.GirumoAviso) return mostrar();
    if (baixando) return;
    baixando = true;
    const s = doc.createElement("script");
    s.src = `${base}/j/a.js`;
    s.onload = mostrar;
    doc.body.appendChild(s);
  }

  function porBotao(): void {
    if (botao) return;
    botao = doc.createElement("button");
    botao.type = "button";
    botao.textContent = "Preferências de cookies";
    botao.style.cssText = "display:block;font-size:12px";
    botao.onclick = abrir;
    doc.body.appendChild(botao);
  }

  function tela(): void {
    const d = dita();
    if (calado || d === "2" || ROBO_RE.test(w.navigator.userAgent)) return;
    if (atual(d)) porBotao();
    else abrir();
  }

  aplicar();
  // O pixel que chega depois da etiqueta.
  w.addEventListener("load", aplicar);
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", () => tentar(tela));
  else tentar(tela);

  return (calar) => {
    if (!calar) return aplicar();
    calado = true;
    if (fechar) fechar();
    if (botao) botao.remove();
  };
}
