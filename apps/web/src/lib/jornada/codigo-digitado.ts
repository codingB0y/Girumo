/**
 * O código que a vendedora digita ou cola ("(7K3F2)", "CAT·7K3F2", "Código 7K3F2"). Puro e sem import: a tela usa
 * o mesmo leitor antes de chamar a rota.
 */

const CODIGO_RE = /^[0-9A-HJKMNP-TV-Z]{5}$/;

/** O código no alfabeto dele (O→0, I e L→1), ou `null`. Vale o que vem depois do último "·" ou da palavra "Código". */
export function lerCodigoDigitado(texto: string): string | null {
  const t = texto.normalize("NFC");
  const semEtiqueta = t.slice(t.lastIndexOf("·") + 1).split(/c[oó]digo/i).at(-1) ?? "";
  const codigo = semEtiqueta.replace(/[\s():]/g, "").toUpperCase().replace(/O/g, "0").replace(/[IL]/g, "1");
  return CODIGO_RE.test(codigo) ? codigo : null;
}
