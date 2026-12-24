/** A permissão e o aviso de cookies (`/j/p.js`). Quem põe esta linha na página é a etiqueta, só em loja com aviso. */
import { ligarAviso, type LigarAviso } from "./aviso";
import type { ScriptDaPeca } from "./index";
import { tentar } from "./tentar";

tentar(() => {
  const s = document.currentScript as ScriptDaPeca<LigarAviso> | null;
  if (s && s.girumo) s.girumo(ligarAviso);
});
