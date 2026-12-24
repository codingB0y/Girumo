/**
 * O script da página: entrada dos blocos ao rolar, fechar o menu, e contar a ficha aberta. Sem ele, filtro, ficha e
 * botão funcionam. Estático, sem dado de loja.
 *
 * `whatsapp` com o SKU quem conta é a etiqueta. `produto` também, quando a página tem um produto só; com vários, ela não
 * sabe qual foi aberto, e é aqui que se conta, uma vez por produto.
 */
export const SCRIPT = `(function () {
  var d = document;
  if ("IntersectionObserver" in window && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (x) {
        if (!x.isIntersecting) return;
        x.target.classList.add("visto");
        io.unobserve(x.target);
      });
    }, { rootMargin: "0px 0px -8% 0px" });
    d.documentElement.classList.add("anima");
    d.querySelectorAll(".rv,.jornada").forEach(function (el) { io.observe(el); });
  }

  var varios = d.querySelectorAll("[data-girumo-produto]").length > 1;
  var vistos = {};
  // A etiqueta é assíncrona: quem abre a ficha antes dela chegar ainda é contado.
  function contar(sku, vez) {
    if (vistos[sku]) return;
    if (!window.Girumo) {
      if (vez < 20) setTimeout(function () { contar(sku, vez + 1); }, 500);
      return;
    }
    vistos[sku] = 1;
    window.Girumo.evento("produto", { produto: sku });
  }
  d.addEventListener("toggle", function (e) {
    var f = e.target;
    var sku = f.getAttribute && f.getAttribute("data-girumo-produto");
    if (!sku) return;
    if (e.newState === "open") {
      if (varios) contar(sku, 0);
      return;
    }
    // Fechar a ficha cala o vídeo: escondido ele continuaria tocando.
    f.querySelectorAll("video").forEach(function (v) { v.pause(); });
    f.querySelectorAll("iframe").forEach(function (q) { q.src = q.src; });
  }, true);
  // A ficha cobre a página: o Tab não sai de dentro dela.
  d.addEventListener("focusin", function (e) {
    var f;
    try { f = d.querySelector(".ficha:popover-open"); } catch (x) { return; }
    if (f && !f.contains(e.target)) f.querySelector(".x").focus();
  });
  // Na categoria do fim da lista, o filtro marcado nasce fora da tela.
  var atual = d.querySelector(".chip[aria-current]");
  if (atual) {
    var trilho = atual.parentNode;
    var sobra = atual.getBoundingClientRect().right - trilho.getBoundingClientRect().right;
    if (sobra > 0) trilho.scrollLeft += sobra + 20;
  }

  var m = d.querySelector(".cab-menu");
  if (m) {
    m.addEventListener("click", function (e) { if (e.target.closest("a")) m.open = false; });
    d.addEventListener("keydown", function (e) { if (e.key === "Escape") m.open = false; });
    d.addEventListener("click", function (e) { if (m.open && !m.contains(e.target)) m.open = false; });
  }
})();`.replace(/^ +/gm, "");
