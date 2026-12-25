/**
 * A confirmação de apagar: o nome da loja digitado por inteiro. O botão e o servidor conferem com a mesma conta. Compara o
 * nome como a tela mostra: espaço dobrado, que ela junta, e acento gravado em duas partes não podem travar o botão.
 */
export function mesmoNome(digitado: string, nome: string): boolean {
  const limpo = (s: string) => s.normalize("NFC").trim().replace(/\s+/g, " ");
  return limpo(digitado) !== "" && limpo(digitado) === limpo(nome);
}
