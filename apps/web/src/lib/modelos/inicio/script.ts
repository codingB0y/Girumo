/**
 * O script da página: menu, o chat encaixado, a entrada dos blocos ao rolar, a barra do celular e os vídeos, que só são
 * pedidos no toque. Sem ele, os botões são links de WhatsApp e o texto aparece inteiro. Estático, sem dado de loja.
 */
import { SCRIPT_DO_CHAT, scriptDaBarra } from "../chat-na-pagina-script";
import { SCRIPT_DO_MENU } from "../loja/menu";

export const SCRIPT = `(function () {
  var d = document;
  function todos(s, de) { return [].slice.call((de || d).querySelectorAll(s)); }

${SCRIPT_DO_MENU}

${SCRIPT_DO_CHAT}

${scriptDaBarra(".h-hero .ctas", ".h-hero h1")}

  if ("IntersectionObserver" in window) {
    d.documentElement.classList.add("anima");
    var rev = new IntersectionObserver(function (vistos) {
      vistos.forEach(function (v) {
        if (!v.isIntersecting) return;
        v.target.classList.add("visto");
        rev.unobserve(v.target);
      });
    }, { rootMargin: "0px 0px -8% 0px" });
    todos(".rv").forEach(function (el) { rev.observe(el); });
  }

  d.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest(".phone [data-video]");
    if (!b) return;
    var quadro = b.closest(".phone"), titulo = b.getAttribute("data-titulo") || "";
    var arquivo = b.getAttribute("data-tipo") === "arquivo";
    var v = d.createElement(arquivo ? "video" : "iframe");
    var src = b.getAttribute("data-video");
    v.setAttribute("aria-label", titulo);
    if (arquivo) {
      v.controls = true;
      v.playsInline = true;
      v.src = src;
    } else {
      v.title = titulo;
      v.allow = "autoplay; fullscreen; encrypted-media; picture-in-picture";
      v.referrerPolicy = "strict-origin-when-cross-origin";
      v.src = src + (src.indexOf("?") < 0 ? "?" : "&") + "autoplay=1";
    }
    // Um vídeo por vez.
    todos(".phone video").forEach(function (o) { o.pause(); });
    quadro.appendChild(v);
    quadro.classList.add("on");
    v.focus({ preventScroll: true });
    if (arquivo) { var p = v.play(); if (p && p.catch) p.catch(function () {}); }
    else if (window.Girumo && window.Girumo.evento) window.Girumo.evento("video", { rotulo: titulo });
  });
})();`.replace(/^ +/gm, "");
