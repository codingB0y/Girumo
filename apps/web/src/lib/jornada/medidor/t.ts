/**
 * A etiqueta sozinha (`/j/t.js`), para a loja sem chat e para as páginas da Girumo:
 * `<script async src="https://www.girumo.com.br/j/t.js" data-girumo="gs_…"></script>`.
 * Com `data-so="aviso"`, só a entrada, a visita e o aviso de cookies.
 */
import { medir } from "./index";
import { tentar } from "./tentar";

// Navegador antigo ou página estranha: o site do cliente segue sem a etiqueta.
tentar(() => {
  const script = document.querySelector<HTMLScriptElement>("script[data-girumo]");
  if (!script) return;
  // `data-so="aviso"`: a bio, que o servidor já mede.
  medir(window, new URL(script.src).origin, script.getAttribute("data-girumo") || "", undefined, script.getAttribute("data-so") === "aviso");
});
