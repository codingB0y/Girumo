/**
 * O script da página: o chat encaixado, o visor dos vídeos e a barra do celular. Estático, sem dado de loja: tudo que
 * varia vem em `data-*` que o renderizador escapou. Sem ele, os botões são links de WhatsApp de verdade.
 */
export const SCRIPT = `(function () {
  var raiz = document.documentElement;
  var icone = function (nome) { return '<svg class="ico" aria-hidden="true"><use href="#' + nome + '"/></svg>'; };

  // O chat: o carregador da Girumo põe o iframe no bloco e é quem abre no toque dos botões.
  var caixa = document.querySelector("[data-girumo-chat-inline]");
  function chatNoAr() {
    var q = caixa && caixa.querySelector("iframe");
    return !!q && q.style.visibility === "visible";
  }
  if (caixa) {
    var reserva = document.querySelector(".at-atende .reserva");
    new MutationObserver(function () {
      if (reserva) reserva.hidden = chatNoAr();
    }).observe(caixa, { childList: true, subtree: true, attributes: true, attributeFilter: ["style"] });
    var s = document.createElement("script");
    s.async = true;
    s.src = caixa.getAttribute("data-src");
    s.setAttribute("data-girumo-chat", caixa.getAttribute("data-chat"));
    s.setAttribute("data-girumo-chat-balao", "nao");
    document.body.appendChild(s);
    // Na janela, depois do carregador: ele já disse se segurou o clique.
    window.addEventListener("click", function (ev) {
      var botao = ev.target.closest && ev.target.closest("[data-girumo-chat-abrir]");
      if (!botao || !ev.defaultPrevented) return;
      caixa.closest("section").scrollIntoView({ block: "start" });
      // O botão nunca termina em nada: sem o chat em 4 s, abre o WhatsApp.
      setTimeout(function () {
        var destino = botao.getAttribute("href") || "";
        if (chatNoAr() || destino.charAt(0) === "#") return;
        // Saída sem toque em link: a etiqueta não a veria.
        if (window.Girumo && window.Girumo.evento) window.Girumo.evento("whatsapp", { rotulo: "Chat não abriu" });
        location.href = destino;
      }, 4000);
    });
  }

  // A barra do celular aparece quando o botão do topo sai por cima da tela.
  var barra = document.querySelector(".barra"), topo = document.querySelector(".at-hero .btn-l");
  if (barra && topo && "IntersectionObserver" in window) {
    new IntersectionObserver(function (es) {
      var fora = es[0].isIntersecting || es[0].boundingClientRect.top >= 0;
      barra.classList.toggle("off", fora);
      barra.toggleAttribute("inert", fora);
    }).observe(topo);
  }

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
