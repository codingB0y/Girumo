/**
 * Roda `tarefa` em cada item, no máximo `concorrencia` de cada vez, sem começar outra depois que `aindaDa` disser que
 * não. Uma que falha não para as outras. Devolve quantos ficaram sem rodar.
 */
export async function emParalelo<T>(
  itens: readonly T[], concorrencia: number, aindaDa: () => boolean, tarefa: (item: T) => Promise<void>,
): Promise<number> {
  let proximo = 0;
  const fila = async () => {
    while (proximo < itens.length && aindaDa()) {
      await tarefa(itens[proximo++]).catch((e: Error) => console.error("[jornada/rodada]", e.message));
    }
  };
  await Promise.all(Array.from({ length: concorrencia }, fila));
  return itens.length - proximo;
}
