/**
 * Vídeo curto e sem som que passa sozinho no lugar de uma foto, em volta. Só arquivo: o player de fora tem botões e marca.
 * Sem JavaScript, com menos movimento ou com economia de dados, fica a foto. Puro.
 */
import { lerVideo } from "@/lib/bio/video";
import { escapeHtml } from "@/lib/campaigns/entry-page";

import type { ContextoDaPagina } from "./tipos";

/** O atributo da caixa da foto (`position:relative`); "" na prévia do painel, que não toca vídeo, e sem arquivo. */
export function dadosDoLaco(c: ContextoDaPagina, endereco: string): string {
  const lido = lerVideo(endereco);
  return lido?.video.tipo === "arquivo" && c.modo !== "previa" ? ` data-laco="${escapeHtml(lido.video.src)}"` : "";
}

export const CSS_DO_LACO = ".laco{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}";

/**
 * Um trecho do script da página. O vídeo entra debaixo do botão da caixa e só anda enquanto ela aparece na tela, sem
 * nenhuma janela `.player` por cima. Com um botão `data-pausa` na caixa, o toque para e volta.
 */
export const SCRIPT_DO_LACO = `  // Mudo e em volta: a etiqueta não conta como vídeo assistido.
  function passar(caixa) {
    var calmo = window.matchMedia("(prefers-reduced-motion: reduce)").matches || !!(navigator.connection && navigator.connection.saveData);
    var pausa = caixa.querySelector("[data-pausa]"), parado = calmo, naTela = false, coberto = false, v = null;
    if (calmo && !pausa) return;
    function acertar() {
      var anda = naTela && !parado && !coberto;
      if (pausa) pausa.setAttribute("aria-pressed", String(parado));
      if (anda && !v) {
        v = document.createElement("video");
        v.className = "laco";
        v.muted = v.defaultMuted = v.loop = v.playsInline = true;
        v.setAttribute("aria-hidden", "true");
        v.src = caixa.getAttribute("data-laco");
        // O mesmo recorte que a loja escolheu para a foto.
        v.style.objectPosition = getComputedStyle(caixa.querySelector("img")).objectPosition;
        caixa.insertBefore(v, caixa.querySelector("button,.play"));
      }
      if (v && anda) v.play().catch(function () {});
      else if (v) v.pause();
    }
    new IntersectionObserver(function (es) { naTela = es[es.length - 1].isIntersecting; acertar(); }, { threshold: 0.2 }).observe(caixa);
    document.addEventListener("toggle", function (e) {
      if (!e.target.matches || !e.target.matches(".player")) return;
      coberto = e.newState === "open";
      acertar();
    }, true);
    if (!pausa) return;
    pausa.hidden = false;
    pausa.addEventListener("click", function () { parado = !parado; acertar(); });
  }
  function passarTodos() { [].forEach.call(document.querySelectorAll("[data-laco]"), passar); }
  // Só depois da página inteira: o vídeo não disputa a rede com a foto que ele cobre.
  if (document.readyState === "complete") passarTodos();
  else window.addEventListener("load", passarTodos);`;
