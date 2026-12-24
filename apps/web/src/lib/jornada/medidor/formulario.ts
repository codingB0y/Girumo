/** Formulário: começou a preencher (uma vez por formulário) e enviou. O que a pessoa escreveu não é lido aqui (`f.js` lê). */
import type { Ouvir, Registrar } from "./index";
import { tentar } from "./tentar";

const DIGITADOS = "textarea,input:not([type=hidden],[type=button],[type=submit])";
const DO_CEP = "[autocomplete^=postal],[name*=cep i],[id*=cep i]";

/** Um campo só para escrever, e é o do CEP: é a conta do frete, não um cadastro. Pelo nome do campo, nunca pelo escrito. */
function ehFrete(form: Element): boolean {
  // Um campo chamado "querySelectorAll" tapa o método do formulário: aí é formulário comum.
  return !!tentar(() => {
    const [campo, outro] = form.querySelectorAll(DIGITADOS);
    return !outro && campo.matches(DO_CEP);
  });
}

export function ouvirFormularios(ouvir: Ouvir, registrar: Registrar, aoEnviar: (form: HTMLFormElement) => void): void {
  const comecados = new WeakSet<object>();
  ouvir("input", (e) => {
    const form = (e.target as HTMLInputElement | null)?.form;
    if (!form || comecados.has(form)) return;
    comecados.add(form);
    if (!ehFrete(form)) registrar("form_inicio");
  });
  ouvir("submit", (e) => {
    const form = e.target as HTMLFormElement;
    registrar(ehFrete(form) ? "frete" : "form");
    aoEnviar(form);
  });
}
