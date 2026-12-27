/**
 * As janelas da página (vídeo, foto, tamanhos, ficha do produto) são `popover`. Aqui mora o que falta para cada uma se
 * portar como janela em qualquer navegador:
 *
 * - o escuro em volta é parte dela. O toque ali fecha a janela e para por aí: sozinho, o navegador fecha e ainda entrega o
 *   toque ao que está atrás (um link leva a pessoa embora), e o iPhone do iOS 17 ao 18.2 nem fecha;
 * - sem `popover` (iPhone até o iOS 16, Chrome até o 113), ela vira um `<dialog>`, que avisa ao abrir e ao fechar do mesmo
 *   jeito. Quem não tem nem um nem outro não vê a janela, em vez de ver todas soltas no fim da página.
 *
 * `data-toque-fecha`: qualquer toque fecha, também dentro dela (a foto ampliada).
 */
const CSS =
  '[popover]::before{content:"";position:fixed;inset:0;z-index:-1}' +
  // O iPhone pisca por inteiro o que ouve o toque: aqui, só os botões.
  "[popover]{-webkit-tap-highlight-color:transparent}[popover] :is(a,button,input,select){-webkit-tap-highlight-color:initial}" +
  "@supports not selector(:popover-open){[popover]:not([open]){display:none}" +
  ":where(dialog[popover]){position:fixed;inset:0;width:fit-content;height:fit-content;max-width:none;max-height:100vh;margin:auto;overflow:auto}}";

/** `:is()` perdoa o que o navegador não conhece: a regra da janela aberta vale também para o `<dialog>`. */
export const comJanelas = (css: string): string => css.replaceAll(":popover-open", ":is(:popover-open,[open])") + CSS;

/** Vem antes do script do modelo, que já encontra a janela trocada. Estático, sem dado de loja. */
export const SCRIPT_DAS_JANELAS = `(function () {
  var d = document, aberta = null;
  function cada(seletor, f) { [].forEach.call(d.querySelectorAll(seletor), f); }

  function emDialogo(j) {
    var g = d.createElement("dialog");
    if (!g.showModal) return void (j.style.display = "none");
    [].forEach.call(j.attributes, function (a) { g.setAttribute(a.name, a.value); });
    while (j.firstChild) g.appendChild(j.firstChild);
    j.parentNode.replaceChild(g, j);
    function avisar(estado) {
      var e = new Event("toggle");
      e.newState = estado;
      g.dispatchEvent(e);
    }
    g.hidePopover = function () { g.close(); };
    g.addEventListener("close", function () {
      if (aberta === g) aberta = null;
      avisar("closed");
    });
    cada('[popovertarget="' + g.id + '"]', function (b) {
      b.addEventListener("click", function () {
        if (g.open) return g.close();
        // A de tamanhos abre de dentro da do vídeo: uma por vez.
        if (aberta) aberta.close();
        aberta = g;
        g.showModal();
        avisar("open");
      });
    });
    return g;
  }

  cada("[popover]", function (j) {
    if (!("popover" in j)) j = emDialogo(j);
    if (!j) return;
    var tudo = j.hasAttribute("data-toque-fecha"), comecou = false;
    function noEscuro(e) {
      var r = j.getBoundingClientRect();
      return e.target === j && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
    }
    // Quem arrasta a barra do vídeo e solta fora não quis fechar. E o foco fica na janela, para voltar a quem a abriu.
    j.addEventListener("mousedown", function (e) {
      comecou = noEscuro(e);
      if (tudo || comecou) e.preventDefault();
    });
    j.addEventListener("click", function (e) { if (tudo || (comecou && noEscuro(e))) j.hidePopover(); });
  });
})();`.replace(/^ +/gm, "");
