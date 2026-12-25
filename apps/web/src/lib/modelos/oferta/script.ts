/**
 * Os vídeos tocam quando a janela abre e param quando fecha; o da loja leva às opções, e a capa pequena do topo ao vídeo
 * do cliente; as seções entram ao rolar; a barra do celular some enquanto as opções estão na tela. Sem ele, tudo aparece
 * inteiro.
 */
import { SCRIPT_DA_JANELA } from "../janela-do-video";

export const SCRIPT = `(function () {
  var d = document;

${SCRIPT_DA_JANELA}

  function rolar(alvo, onde) {
    var calmo = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    alvo.scrollIntoView({ behavior: calmo ? "auto" : "smooth", block: onde });
  }
  d.addEventListener("click", function (e) {
    var ir = e.target.closest("[data-rolar]"), ver = e.target.closest("[data-ver-video]");
    var alvo = d.getElementById(ir ? ir.getAttribute("data-rolar") : ver ? "video" : "");
    if (!alvo) return;
    // Aberta, a janela segura a rolagem da página.
    if (ir) { ir.closest(".player").hidePopover(); return rolar(alvo, "start"); }
    e.preventDefault();
    rolar(alvo, "center");
    var tocar = alvo.querySelector("[data-tocar]");
    if (tocar) tocar.click();
  });
  [].forEach.call(d.querySelectorAll("[data-tocar]"), function (botao) {
    var caixa = botao.parentNode, v = caixa.querySelector("video");
    botao.hidden = false;
    botao.addEventListener("click", function () { botao.hidden = true; v.play().catch(function () {}); });
  });
  // A quantidade escolhida na ficha vale em todo botão do mesmo produto (topo, vídeo e fecho) e no preço escrito nele.
  function espalhar(campo) {
    var ficha = campo.closest("[data-sacola-ficha]"), origem = ficha && ficha.querySelector("[data-sacola-direto]");
    if (!origem) return;
    var n = Math.min(99, Math.max(1, Math.floor(Number(campo.value)) || 1));
    var sku = origem.getAttribute("data-girumo-produto");
    [].forEach.call(d.querySelectorAll("[data-sacola-direto]"), function (a) {
      if (a.getAttribute("data-girumo-produto") !== sku) return;
      a.setAttribute("href", origem.getAttribute("href"));
      [].forEach.call(a.querySelectorAll("[data-total]"), function (t) {
        var v = Number(t.getAttribute("data-total")) * n;
        t.textContent = "R$ " + (v / 100).toLocaleString("pt-BR", { minimumFractionDigits: v % 100 ? 2 : 0 });
      });
    });
  }
  function aoMudar(e) { if (e.target.matches && e.target.matches("[data-sacola-quantidade]")) espalhar(e.target); }
  d.addEventListener("input", aoMudar);
  d.addEventListener("change", aoMudar);
  window.addEventListener("pageshow", function () { [].forEach.call(d.querySelectorAll("[data-sacola-quantidade]"), espalhar); });
  if ("IntersectionObserver" in window) {
    d.documentElement.classList.add("anima");
    var rev = new IntersectionObserver(function (vistos) {
      vistos.forEach(function (v) {
        if (!v.isIntersecting) return;
        v.target.classList.add("visto");
        rev.unobserve(v.target);
      });
    }, { rootMargin: "0px 0px -8% 0px" });
    [].forEach.call(d.querySelectorAll(".rv"), function (el) { rev.observe(el); });
  }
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
