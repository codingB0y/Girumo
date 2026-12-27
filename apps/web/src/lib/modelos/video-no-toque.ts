/**
 * O vídeo que só é pedido no toque: o botão de `.phone` com os dados de `dadosDoVideo` vira o player no mesmo quadro. O
 * script da página traz `d` (o documento) e `todos(seletor)`. Estático, sem dado de loja.
 */
export const SCRIPT_DO_VIDEO = `  d.addEventListener("click", function (e) {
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
  });`;
