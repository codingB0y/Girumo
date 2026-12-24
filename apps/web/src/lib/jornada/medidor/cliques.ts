/**
 * Cliques. O link é decorado no `pointerdown` e no `click`, na captura, e de novo se o script da loja reescrever o
 * `href` no mesmo toque. Nada aqui segura o clique, e de campo não se lê nada: só `href`, `data-*` e o texto do botão.
 */
import { TIPOS_DE_EVENTO } from "../tipos";
import { lerLink, rotuloLimpo, tipoDoTexto, type ContextoDoLink, type LinkLido } from "./links";
import { ATRIBUTOS_DO_PRODUTO } from "./produto";
import { tentar } from "./tentar";
import type { Ouvir, Registrar } from "./index";

const CLICAVEL = "a,button,[role=button],[type=button],[type=submit],[data-girumo-evento]";
const CAMPOS = "input,textarea,select,[contenteditable]";
/** Quanto tempo o link continua vigiado depois do toque. */
const VIGIA_MS = 1500;
/** Dois scripts trocando o mesmo `href` sem parar: um deles tem de desistir. */
const VIGIA_VEZES = 5;
/** Fora destes, o produto só conta quando está em volta do botão. */
const DE_COMPRA = ["whatsapp", "sacola", "frete", "checkout"];

/** O tipo que o nome diz; nome que não é tipo vira `clique` com o nome no rótulo. */
export function peloNome(nome: string, rotulo?: string): { t: Parameters<Registrar>[0]; l?: string } {
  const t = nome as (typeof TIPOS_DE_EVENTO)[number];
  return TIPOS_DE_EVENTO.indexOf(t) >= 0 ? { t, l: rotulo } : { t: "clique", l: nome };
}

function alvoDe(e: Event): Element | null {
  const alvo = ((e.composedPath && e.composedPath()[0]) || e.target) as Element | null;
  return alvo && typeof alvo.closest === "function" ? alvo : null;
}

function rotuloDe(el: Element): string {
  const dito = el.getAttribute("aria-label");
  if (dito) return rotuloLimpo(dito);
  if (el.matches(CAMPOS) || el.querySelector(CAMPOS) || (el as HTMLElement).isContentEditable) return "";
  // `innerText` separa os blocos: no `textContent`, o preço do cartão gruda no nome do produto.
  return rotuloLimpo((el as HTMLElement).innerText || el.textContent || "");
}

function produtoPerto(el: Element): string {
  for (const nome of ATRIBUTOS_DO_PRODUTO) {
    const dono = el.closest(`[${nome}]`);
    const v = dono && dono.getAttribute(nome);
    if (v) return v;
  }
  return "";
}

/** Devolve quem conta já o clique que ainda espera os scripts da página. */
export function ouvirCliques(ouvir: Ouvir, registrar: Registrar, contexto: () => ContextoDoLink, daPagina: () => string): () => void {
  function decorar(a: Element): LinkLido | null {
    const link = lerLink(a.getAttribute("href") || "", contexto());
    if (link && link.href) a.setAttribute("href", link.href);
    return link;
  }

  function vigiar(a: Element): void {
    let vezes = 0;
    const v = new MutationObserver(() =>
      tentar(() => {
        if (vezes++ >= VIGIA_VEZES) return v.disconnect();
        decorar(a);
      }),
    );
    v.observe(a, { attributes: true, attributeFilter: ["href"] });
    setTimeout(() => v.disconnect(), VIGIA_MS);
  }

  let contar = (): void => undefined;
  function clicou(e: Event): void {
    const el = alvoDe(e);
    const clicado = el && el.closest(CLICAVEL);
    if (!el || !clicado) return;
    const a = el.closest("a");
    const marcado = el.closest("[data-girumo-evento]");
    const rotulo = rotuloDe(clicado);
    const perto = produtoPerto(el);
    let contou = false;

    // Só depois dos scripts da loja, que podem trocar o destino no próprio clique.
    contar = (): void => {
      if (contou) return;
      contou = true;
      const link = a && decorar(a);
      // O botão que abre o nosso chat pode dizer "WhatsApp", mas ainda não leva para lá. Se é um link e o chat não
      // segurou o toque (não carregou ou desistiu), vale o destino dele.
      const abreChat = clicado.hasAttribute("data-girumo-chat-abrir") && (e.defaultPrevented || !link);
      const tipo = abreChat ? "clique" : link ? link.tipo : tipoDoTexto(rotulo);
      const nome = marcado && (marcado === clicado || tipo === "clique") ? marcado.getAttribute("data-girumo-evento") : "";
      const { t, l } = nome ? peloNome(nome, rotulo) : { t: tipo, l: rotulo };
      registrar(t, { rotulo: l, produto: perto || (DE_COMPRA.indexOf(t) >= 0 ? daPagina() : "") }, !!link && link.daLoja);
    };

    if (a) {
      decorar(a);
      vigiar(a);
    }
    // Se um script segurar o clique antes de ele chegar à janela.
    const deste = contar;
    setTimeout(() => tentar(deste), 0);
  }

  ouvir("pointerdown", (e) => {
    const el = (e as PointerEvent).button > 1 ? null : alvoDe(e);
    const a = el && el.closest("a");
    if (!a) return;
    decorar(a);
    vigiar(a);
  });
  ouvir("click", clicou);
  ouvir("click", () => contar(), true);
  return () => contar();
}
