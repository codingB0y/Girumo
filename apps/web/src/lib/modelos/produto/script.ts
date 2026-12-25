/**
 * O script da página: menu, vídeos, a variação escolhida (mostra o que é dela, sem buscar nada), as setas das fotos e a
 * barra de compra. Sem ele, links, janelas e botões funcionam na primeira variação à venda. Estático, sem dado
 * de loja. Não conta evento: quem conta é a etiqueta.
 */
import { SCRIPT_DO_LACO } from "../laco";
import { SCRIPT_DO_MENU } from "../loja/menu";

export const SCRIPT = `(function () {
  var d = document, anima = window.matchMedia("(prefers-reduced-motion: no-preference)").matches;
  function todos(s, de) { return [].slice.call((de || d).querySelectorAll(s)); }

${SCRIPT_DO_MENU}

  d.addEventListener("click", function (e) {
    var a = e.target.closest("[data-abre]"), alvo = a && d.getElementById(a.getAttribute("data-abre"));
    if (alvo) alvo.open = true;
  });

  d.addEventListener("toggle", function (e) {
    var j = e.target;
    if (!j.matches || !j.matches(".player")) return;
    var v = j.querySelector("video"), q = j.querySelector("iframe");
    if (e.newState === "open") { if (v) v.play().catch(function () {}); return; }
    // Escondido, o vídeo continuaria tocando.
    if (v) v.pause();
    if (q) q.src = q.src;
  }, true);

${SCRIPT_DO_LACO}

  // A janela cobre a página: o Tab não sai de dentro dela.
  d.addEventListener("focusin", function (e) {
    var j;
    try { j = d.querySelector(".player:popover-open,.lb:popover-open"); } catch (x) { return; }
    if (j && !j.contains(e.target) && !e.target.closest("dialog")) j.querySelector(".x").focus();
  });

  var opcoes = d.querySelector(".opcoes");
  function mostrar(sku) {
    todos("g-v[data-v]").forEach(function (g) { g.hidden = g.getAttribute("data-v").split(" ").indexOf(sku) < 0; });
  }
  if (opcoes) {
    opcoes.hidden = false;
    var marcada = function () { var i = opcoes.querySelector("input:checked"); if (i) mostrar(i.value); };
    opcoes.addEventListener("change", function () {
      marcada();
      var i = opcoes.querySelector("input:checked"), aviso = d.querySelector("[data-aviso]");
      if (i && aviso) aviso.textContent = i.getAttribute("data-diz");
      // O frete que acabou de aparecer é cotado com o último CEP (quem cuida é o script da sacola).
      todos("g-v:not([hidden]) > [data-frete-sku]").forEach(function (f) { f.dispatchEvent(new Event("girumo:frete")); });
    });
    // Na volta pelo navegador a escolha vem marcada como ficou.
    window.addEventListener("pageshow", marcada);
  }

  todos("[data-passo]").forEach(function (b) {
    var trilho = b.parentNode.querySelector(".trilho");
    b.hidden = false;
    b.addEventListener("click", function () {
      trilho.scrollBy({ left: Number(b.getAttribute("data-passo")) * trilho.clientWidth * 0.72, behavior: anima ? "smooth" : "auto" });
    });
  });

  // Quantas pessoas viram: um pedido só, depois que a página carregou. Nada espera por ele.
  function contar() {
    var vista = todos(".status[data-agora],.status[data-hoje]").filter(function (l) { return !l.closest("g-v[hidden]"); })[0];
    if (!vista || !window.fetch) return;
    fetch("/api/p/site/vistos?pagina=" + encodeURIComponent(location.origin + location.pathname))
      .then(function (r) { return r.json(); })
      .then(function (n) {
        todos(".status").forEach(function (l) {
          var agora = l.getAttribute("data-agora"), hoje = l.getAttribute("data-hoje"), frase = "", quantos = 0;
          if (agora && n.agora >= 3) { frase = agora; quantos = n.agora; }
          else if (hoje && n.hoje >= 10) { frase = hoje; quantos = n.hoje; }
          if (!frase) return;
          l.querySelector("span").textContent = frase.split("{n}").join(quantos);
          l.classList.add("vivo");
          l.classList.remove("espera");
        });
      })
      .catch(function () {});
  }
  function depois() { setTimeout(contar, 1200); }
  if (d.readyState === "complete") depois(); else window.addEventListener("load", depois);

  var barra = d.querySelector(".barra"), alvos = todos("[data-vigia]");
  if (!barra || !("IntersectionObserver" in window)) return;
  var vis = {};
  var olho = new IntersectionObserver(function (es) {
    es.forEach(function (x) { vis[x.target.getAttribute("data-vigia")] = x.isIntersecting; });
    var on = vis.topo === false && !vis.fim && !vis.rodape;
    barra.classList.toggle("on", on);
    barra.inert = !on;
  });
  alvos.forEach(function (a) { olho.observe(a); });
})();`.replace(/^ +/gm, "");
