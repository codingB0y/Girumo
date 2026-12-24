/** O leitor de formulário (`/j/f.js`). Quem põe esta linha na página é a etiqueta, só onde a loja ligou a leitura. */
import { lerFormulario } from "./formulario-contato";
import type { ScriptDoLeitor } from "./index";
import { tentar } from "./tentar";

tentar(() => {
  const s = document.currentScript as ScriptDoLeitor | null;
  if (s && s.girumo) s.girumo(lerFormulario);
});
