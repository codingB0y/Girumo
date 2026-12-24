/**
 * Os números que uma chave (`chaveDoTelefone`: DDD + 8 finais) pode ser, com o 55: com e sem o nono dígito. Os dois sempre, e
 * não como `variantesDoTelefone`: a chave de um celular novo pode ter o final começando em 1 a 5, igual ao de um fixo.
 */
export function numerosDaChave(chave: string): string[] {
  return /^[1-9]\d{9}$/.test(chave) ? [`55${chave}`, `55${chave.slice(0, 2)}9${chave.slice(2)}`] : [];
}
