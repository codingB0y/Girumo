/**
 * A mesma palavra nos três lados: a que o Google manda no custo, a que ficou na visita e a que foi digitada na busca de
 * graça só se encontram por esta chave (minúscula, sem acento, um espaço só, sem +, aspas e colchetes). Espelho de
 * `journey_word_key` no banco: mudou uma, mude a outra (`jornada-palavras-check.sql` compara as duas). Puro.
 */
export function chaveDaPalavra(texto: string): string {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\s+"[\]\u201c\u201d]+/g, " ")
    .trim();
}
