/**
 * Texto que veio do site de fora (UTM, produto, caminho) antes de aparecer para quem vende: sem telefone, CPF nem
 * e-mail, e curto. Qualquer visitante escreve o que quiser ali.
 */

const MAXIMO = 60;
const EMAIL = /[^\s/?&=]+@[^\s/?&=]+\.[a-z]{2,}/gi;
/** 8 dígitos ou mais, com os separadores de telefone e documento. "/" fica de fora: é caminho e data. */
const NUMERO_LONGO = /\+?\(?\d(?:[\s().+_-]{0,3}\d){7,}/g;

const decodificado = (texto: string) =>
  texto.replace(/(?:%[0-9a-f]{2})+/gi, (trecho) => {
    try {
      return decodeURIComponent(trecho);
    } catch {
      return trecho;
    }
  });

export function semContato<T extends string | null>(texto: T): T {
  if (texto === null) return texto;
  return decodificado(texto).replace(EMAIL, "…").replace(NUMERO_LONGO, "…").slice(0, MAXIMO) as T;
}

/** O texto tem telefone, CPF ou e-mail? (`search` não depende do `lastIndex` das expressões com `g`.) */
export function temContato(texto: string): boolean {
  const lido = decodificado(texto);
  return lido.search(EMAIL) >= 0 || lido.search(NUMERO_LONGO) >= 0;
}
