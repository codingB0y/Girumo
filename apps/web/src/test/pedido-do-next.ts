/** Um pedido como o Next o abre, para rota e resolvedor: `cookies`, `headers` e `after`. */
import { AsyncLocalStorage } from "node:async_hooks";

import type { WorkStore } from "next/dist/server/app-render/work-async-storage.external";
import type { WorkUnitStore } from "next/dist/server/app-render/work-unit-async-storage.external";

// O Next lê este global uma vez, quando carrega: o que usa o Next entra no teste por `import()`.
(globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage = AsyncLocalStorage;

/** `depois` roda o que ficou para depois da resposta. */
export async function noPedido<T>(headers: Headers, fn: () => Promise<T>): Promise<{ r: T; depois: () => Promise<void> }> {
  const { workAsyncStorage } = await import("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = await import("next/dist/server/app-render/work-unit-async-storage.external");
  const { RequestCookies } = await import("next/dist/server/web/spec-extension/cookies");
  const tarefas: (() => unknown)[] = [];
  const cookies = new RequestCookies(headers);
  const trabalho = { route: "/teste", incrementalCache: {}, afterContext: { after: (tarefa: () => unknown) => tarefas.push(tarefa) } } as unknown as WorkStore;
  const requisicao = { type: "request", phase: "action", headers, cookies, userspaceMutableCookies: cookies } as unknown as WorkUnitStore;
  const r = await workAsyncStorage.run(trabalho, () => workUnitAsyncStorage.run(requisicao, fn));
  return { r, depois: async () => void (await Promise.all(tarefas.map((tarefa) => tarefa()))) };
}
