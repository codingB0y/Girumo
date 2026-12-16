export type ComAck<T> = { adiantado: false; resultado: T } | { adiantado: true; tarefa: Promise<T> };

/**
 * A Zernio espera o nosso 2xx em 5 s. A tarefa recebe `soltar`: se ela chamar (vai mandar foto ou vídeo), quem
 * espera segue na hora e `tarefa` continua; senão o resultado é o da tarefa inteira, e o erro sobe.
 */
export async function comAckAdiantado<T>(iniciar: (soltar: () => void) => Promise<T>): Promise<ComAck<T>> {
  let soltar!: () => void;
  const solto = new Promise<null>((ok) => { soltar = () => ok(null); });
  const tarefa = iniciar(soltar);
  return Promise.race([solto.then((): ComAck<T> => ({ adiantado: true, tarefa })), tarefa.then((resultado): ComAck<T> => ({ adiantado: false, resultado }))]);
}
