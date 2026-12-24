/**
 * O que a lista e o artigo fazem no navegador. A classe `js` no `<html>` é o que deixa o CSS esconder para revelar:
 * sem script (prévia, leitor) o texto aparece inteiro.
 */
export const SCRIPT = `(function () {
  var d = document, raiz = d.documentElement, olhar = "IntersectionObserver" in window;
  if (olhar) {
    raiz.classList.add("js");
    var rev = new IntersectionObserver(function (vistos) {
      vistos.forEach(function (v) {
        if (!v.isIntersecting) return;
        v.target.classList.add("visto");
        rev.unobserve(v.target);
      });
    }, { rootMargin: "0px 0px -8% 0px" });
    [].forEach.call(d.querySelectorAll(".rv"), function (el) { rev.observe(el); });
  }
  var barra = d.getElementById("barra"), topo = d.querySelector(".p-hero, .b-hero");
  if (barra && topo && olhar) {
    new IntersectionObserver(function (v) { barra.classList.toggle("off", v[0].isIntersecting); }).observe(topo);
  }
  var indice = d.querySelector(".indice details");
  if (indice && window.matchMedia && matchMedia("(min-width:1000px)").matches) indice.open = true;
  var copiar = d.querySelector("[data-copiar]");
  if (copiar) copiar.addEventListener("click", function () {
    var rotulo = copiar.querySelector("span"), antes = rotulo.getAttribute("data-antes") || rotulo.textContent;
    rotulo.setAttribute("data-antes", antes);
    function avisar(ok) {
      rotulo.textContent = ok ? "Link copiado" : "Não deu para copiar";
      setTimeout(function () { rotulo.textContent = antes; }, 2600);
    }
    if (!navigator.clipboard) return avisar(false);
    navigator.clipboard.writeText(location.origin + location.pathname).then(function () { avisar(true); }, function () { avisar(false); });
  });
  var texto = d.querySelector(".artigo"), linha = d.getElementById("progresso");
  if (!texto || !linha) return;
  function medir() {
    var r = texto.getBoundingClientRect(), total = r.height - innerHeight * 0.6;
    linha.style.width = (Math.min(1, Math.max(0, -r.top / (total > 0 ? total : 1))) * 100).toFixed(1) + "%";
  }
  addEventListener("scroll", medir, { passive: true });
  medir();
  var itens = [].slice.call(d.querySelectorAll(".indice a"));
  if (!olhar || !itens.length) return;
  var atual = new IntersectionObserver(function (vistos) {
    vistos.forEach(function (v) {
      if (!v.isIntersecting) return;
      itens.forEach(function (a) {
        if (a.getAttribute("href") === "#" + v.target.id) a.setAttribute("aria-current", "true");
        else a.removeAttribute("aria-current");
      });
    });
  }, { rootMargin: "-18% 0px -72% 0px" });
  [].forEach.call(texto.querySelectorAll("h2[id]"), function (h) { atual.observe(h); });
})();`.replace(/^ +/gm, "");
