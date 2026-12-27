/**
 * O script da página: menu, o chat encaixado, a entrada dos blocos ao rolar, a barra do celular e os vídeos, que só são
 * pedidos no toque. Sem ele, os botões são links de WhatsApp e o texto aparece inteiro. Estático, sem dado de loja.
 */
import { SCRIPT_DO_CHAT, scriptDaBarra } from "../chat-na-pagina-script";
import { SCRIPT_DO_MENU } from "../loja/menu";
import { SCRIPT_DO_VIDEO } from "../video-no-toque";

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

${SCRIPT_DO_VIDEO}
})();`.replace(/^ +/gm, "");
