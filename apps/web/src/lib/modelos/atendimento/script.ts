/**
 * O script da página: o chat encaixado, o visor dos vídeos e a barra do celular. Estático, sem dado de loja: tudo que
 * varia vem em `data-*` que o renderizador escapou. Sem ele, os botões são links de WhatsApp de verdade.
 */
import { SCRIPT_DO_CHAT, scriptDaBarra } from "../chat-na-pagina-script";
import { SCRIPT_DO_LACO } from "../laco";

export const SCRIPT = `(function () {
  var raiz = document.documentElement;
  var icone = function (nome) { return '<svg class="ico" aria-hidden="true"><use href="#' + nome + '"/></svg>'; };

${SCRIPT_DO_CHAT}

${scriptDaBarra(".at-hero .btn-l")}

${SCRIPT_DO_LACO}

  // O visor: o vídeo só é pedido no toque, e sai da página quando fecha.
  var visor = document.querySelector(".player");
  if (!visor || !visor.showModal) return;
  var tela = visor.querySelector(".player-tela"), fim = visor.querySelector(".player-fim"), quem = null;
  function soltar() {
    var v = tela.querySelector("video,iframe");
    if (v) v.remove();
  }
  function tocar(v) {
    var p = v.play();
    if (p && p.catch) p.catch(function () {});
  }
  document.addEventListener("click", function (ev) {
    var b = ev.target.closest && ev.target.closest("[data-video]");
    if (!b) return;
    quem = b;
    fim.hidden = true;
    soltar();
    var titulo = b.getAttribute("data-titulo") || "";
    var arquivo = b.getAttribute("data-tipo") === "arquivo";
    var v = document.createElement(arquivo ? "video" : "iframe");
    if (arquivo) {
      v.controls = true;
      v.playsInline = true;
      v.disablePictureInPicture = true;
      v.setAttribute("controlslist", "nodownload noplaybackrate");
      v.poster = b.getAttribute("data-poster") || "";
      v.addEventListener("ended", function () { fim.hidden = false; });
    } else {
      v.title = titulo;
      v.allow = "autoplay; fullscreen; encrypted-media; picture-in-picture";
      v.referrerPolicy = "strict-origin-when-cross-origin";
    }
    v.setAttribute("aria-label", titulo);
    var src = b.getAttribute("data-video");
    // O player de fora só toca sozinho se o endereço pedir; o toque já foi dado.
    v.src = arquivo ? src : src + (src.indexOf("?") < 0 ? "?" : "&") + "autoplay=1";
    tela.appendChild(v);
    visor.showModal();
    // O arquivo é medido pela etiqueta; o player de fora ela não enxerga.
    if (arquivo) tocar(v);
    else if (window.Girumo && window.Girumo.evento) window.Girumo.evento("video", { rotulo: titulo });
  });
  visor.addEventListener("click", function (ev) {
    if (ev.target === visor || ev.target.closest(".fecha") || ev.target.closest(".btn-l")) return visor.close();
    if (!ev.target.closest("[data-de-novo]")) return;
    fim.hidden = true;
    var v = tela.querySelector("video");
    if (v) { v.currentTime = 0; tocar(v); }
  });
  visor.addEventListener("close", function () {
    soltar();
    if (quem) quem.focus({ preventScroll: true });
  });
})();`.replace(/^ +/gm, "");
