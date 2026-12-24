/**
 * A etiqueta sozinha (`/j/t.js`), para a loja sem chat e para as páginas da Girumo:
 * `<script async src="https://www.girumo.com.br/j/t.js" data-girumo="gs_…"></script>`.
 */
import { medir } from "./index";
import { tentar } from "./tentar";

// Navegador antigo ou página estranha: o site do cliente segue sem a etiqueta.
tentar(() => {
  const script = document.querySelector<HTMLScriptElement>("script[data-girumo]");
  if (script) medir(window, new URL(script.src).origin, script.getAttribute("data-girumo") || "");
});
