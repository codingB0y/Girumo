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
  d.addEventListener("toggle", function (e) {
    var sku = e.newState === "open" && e.target.getAttribute && e.target.getAttribute("data-girumo-produto");
    if (!sku || !varios || vistos[sku] || !window.Girumo) return;
    vistos[sku] = 1;
    window.Girumo.evento("produto", { produto: sku });
  }, true);

  var m = d.querySelector(".cab-menu");
  if (m) {
    m.addEventListener("click", function (e) { if (e.target.closest("a")) m.open = false; });
    d.addEventListener("keydown", function (e) { if (e.key === "Escape") m.open = false; });
    d.addEventListener("click", function (e) { if (m.open && !m.contains(e.target)) m.open = false; });
  }
})();`.replace(/^ +/gm, "");
