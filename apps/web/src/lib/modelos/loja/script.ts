/**
 * O script da página: menu (Tab preso, Esc e toque fora), os pontos e o giro dos destaques no celular, a pergunta que um
 * destaque abre, os vídeos, a janela de tamanhos e a contagem do produto visto. Sem ele, links, janelas e botões
 * funcionam. Estático, sem dado de loja.
 */
export const SCRIPT = `(function () {
  var d = document, calmo = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  function todos(s, de) { return [].slice.call((de || d).querySelectorAll(s)); }

  var menu = d.querySelector(".cab-menu");
  if (menu) {
    var resumo = menu.querySelector("summary");
    menu.addEventListener("click", function (e) { if (e.target.closest("a")) menu.open = false; });
    d.addEventListener("click", function (e) { if (menu.open && !menu.contains(e.target)) menu.open = false; });
    d.addEventListener("keydown", function (e) {
      // Na tela larga o menu some e o Tab é o da página.
      if (!menu.open || !resumo.getClientRects().length) return;
      if (e.key === "Escape") { menu.open = false; resumo.focus(); return; }
      if (e.key !== "Tab") return;
      var f = [resumo].concat(todos("a[href]", menu)), i = f.indexOf(d.activeElement);
      var novo = e.shiftKey ? (i <= 0 ? f.length - 1 : i - 1) : (i < 0 || i === f.length - 1 ? 0 : i + 1);
      e.preventDefault();
      f[novo].focus();
    });
  }

  var trilho = d.querySelector("[data-trilho]"), pontos = todos("[data-pontos] i");
  if (trilho && pontos.length) {
    var fotos = [].slice.call(trilho.children), atual = 0;
    if ("IntersectionObserver" in window) {
      var olho = new IntersectionObserver(function (es) {
        es.forEach(function (x) {
          if (!x.isIntersecting) return;
          atual = fotos.indexOf(x.target);
          pontos.forEach(function (p, i) { p.className = i === atual ? "on" : ""; });
        });
      }, { root: trilho, threshold: 0.6 });
      fotos.forEach(function (f) { olho.observe(f); });
    }
    // Gira sozinho só no celular, e nunca mais depois do primeiro toque, clique, foco ou rolagem da pessoa.
    if (!calmo && window.matchMedia("(max-width: 599px)").matches) {
      var giro = setInterval(function () {
        var caixa = trilho.getBoundingClientRect();
        if (d.hidden || caixa.bottom < 0 || caixa.top > window.innerHeight) return;
        var proximo = fotos[(atual + 1) % fotos.length];
        trilho.scrollTo({ left: proximo.offsetLeft - fotos[0].offsetLeft, behavior: "smooth" });
      }, 6000);
      var parar = function () { clearInterval(giro); };
      ["pointerdown", "touchstart", "focusin", "wheel", "keydown"].forEach(function (t) {
        d.addEventListener(t, parar, { capture: true, passive: true, once: true });
      });
    }
  }

  d.addEventListener("click", function (e) {
    var a = e.target.closest("[data-abre]"), alvo = a && d.getElementById(a.getAttribute("data-abre"));
    if (alvo) alvo.open = true;
  });

  // Com um produto só a etiqueta conta a visita a ele; com vários, é aqui, uma vez por produto, ao abrir a janela dele.
  var skus = todos("[data-girumo-produto]").map(function (e) { return e.getAttribute("data-girumo-produto"); });
  var varios = skus.some(function (s) { return s !== skus[0]; }), vistos = {};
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
    var j = e.target;
    if (!j.matches || !j.matches(".player,.escolha")) return;
    var v = j.querySelector("video"), q = j.querySelector("iframe");
    if (e.newState !== "open") {
      // Escondido, o vídeo continuaria tocando.
      if (v) v.pause();
      if (q) q.src = q.src;
      return;
    }
    if (v) v.play().catch(function () {});
    var sku = j.getAttribute("data-ver");
    if (sku && varios) contar(sku, 0);
  }, true);
  // A janela cobre a página: o Tab não sai de dentro dela.
  d.addEventListener("focusin", function (e) {
    var j;
    try { j = d.querySelector(".player:popover-open,.escolha:popover-open"); } catch (x) { return; }
    if (j && !j.contains(e.target) && !e.target.closest("dialog")) j.querySelector(".x").focus();
  });

  // Pôr na sacola de dentro da janela de tamanhos: ela fecha, e o foco volta ao botão do cartão quando a sacola fechar.
  var voltar = null, abriu = null;
  d.addEventListener("click", function (e) {
    // O cartão tem dois botões para a mesma janela: vale o que a pessoa usou.
    var b = e.target.closest("[popovertarget]:not([popovertargetaction])");
    if (b && !b.closest(".player,.escolha")) abriu = b;
    var a = e.target.closest("[data-sacola-por]"), j = a && a.closest(".escolha,.player");
    if (!j || !j.hidePopover) return;
    voltar = abriu;
    setTimeout(function () { try { j.hidePopover(); } catch (x) {} }, 0);
  });
  var gaveta = d.querySelector("dialog.gs");
  if (gaveta) gaveta.addEventListener("close", function () {
    if (voltar) voltar.focus();
    voltar = null;
  });
})();`.replace(/^ +/gm, "");
