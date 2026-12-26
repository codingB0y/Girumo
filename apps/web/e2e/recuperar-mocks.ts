import type { Page } from "@playwright/test";

/** O que a rota simulada devolve. `status: 500` derruba a leitura do status. */
export type EstadoMock = {
  status: { enabled: boolean; precisaDeVoce: number } | 500;
};

/**
 * Simula o status do Recuperar sem tocar no banco. Lê `estado` a cada requisição: o teste
 * muda o objeto no meio do caminho (ex.: o webhook liberou).
 */
export async function moca(page: Page, estado: EstadoMock): Promise<void> {
  await page.route("**/api/recuperar/status", (rota) =>
    estado.status === 500 ? rota.fulfill({ status: 500, json: { error: "x" } }) : rota.fulfill({ json: estado.status }),
  );
}
