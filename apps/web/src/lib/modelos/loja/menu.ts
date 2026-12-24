/** O menu do cabeçalho (Tab preso, Esc e toque fora). Pede `d` e `todos` no escopo; serve também à página de produto. */
export const SCRIPT_DO_MENU = `  var menu = d.querySelector(".cab-menu");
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
  }`;
