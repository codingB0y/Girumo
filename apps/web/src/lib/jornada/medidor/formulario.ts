/** Formulário: começou a preencher (uma vez por formulário) e enviou. O que a pessoa escreveu não é lido aqui (`f.js` lê). */
import type { Ouvir, Registrar } from "./index";

export function ouvirFormularios(ouvir: Ouvir, registrar: Registrar, aoEnviar: (form: HTMLFormElement) => void): void {
  const comecados = new WeakSet<object>();
  ouvir("input", (e) => {
    const form = (e.target as HTMLInputElement | null)?.form;
    if (!form || comecados.has(form)) return;
    comecados.add(form);
    registrar("form_inicio");
  });
  ouvir("submit", (e) => {
    registrar("form");
    aoEnviar(e.target as HTMLFormElement);
  });
}
