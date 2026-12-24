/** Os vídeos tocam quando a janela abre e param quando fecha; a barra do celular some enquanto as opções estão na tela. */
export const SCRIPT = `(function () {
  var d = document;
  d.addEventListener("toggle", function (e) {
    var caixa = e.target;
    if (!caixa.classList || !caixa.classList.contains("player")) return;
    var v = caixa.querySelector("video"), f = caixa.querySelector("iframe");
    if (e.newState === "open") { if (v) v.play().catch(function () {}); return; }
    if (v) v.pause();
    if (f) f.src = f.src;
  }, true);
  [].forEach.call(d.querySelectorAll("[data-tocar]"), function (botao) {
    var caixa = botao.parentNode, v = caixa.querySelector("video");
    botao.hidden = false;
    botao.addEventListener("click", function () { botao.hidden = true; v.play().catch(function () {}); });
  });
  var barra = d.querySelector(".barra"), alvos = [d.getElementById("kits"), d.querySelector("[data-some-barra]")];
  if (!barra || !("IntersectionObserver" in window)) return;
  var naTela = [false, false];
  var olho = new IntersectionObserver(function (vistos) {
    vistos.forEach(function (v) { naTela[alvos.indexOf(v.target)] = v.isIntersecting; });
    barra.classList.toggle("off", naTela[0] || naTela[1]);
    barra.inert = naTela[0] || naTela[1];
  }, { threshold: 0.05 });
  alvos.forEach(function (a) { if (a) olho.observe(a); });
})();`.replace(/^ +/gm, "");
