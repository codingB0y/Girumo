import { AsyncLocalStorage } from "node:async_hooks";

import type { WorkStore } from "next/dist/server/app-render/work-async-storage.external";

// O Next lê este global uma vez, quando carrega: importe este arquivo antes da rota.
(globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage = AsyncLocalStorage;

type Tarefa = () => Promise<unknown> | unknown;

/** Chama a rota onde o `after()` do Next funciona, e devolve o que ela deixou para depois da resposta, sem rodar. */
export async function comDepois<T>(chamar: () => Promise<T>): Promise<{ resposta: T; depois: Tarefa[] }> {
  const depois: Tarefa[] = [];
  const { workAsyncStorage } = await import("next/dist/server/app-render/work-async-storage.external");
  const escopo = { afterContext: { after: (tarefa: Tarefa) => void depois.push(tarefa) } } as unknown as WorkStore;
  return { resposta: await workAsyncStorage.run(escopo, chamar), depois };
}
