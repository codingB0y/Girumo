import { expect, test } from "@playwright/test";

import { exigeCredenciais, semErroDeRuntime } from "./sessao-helpers";

type Fluxo = { draft: { nodes: { id: string }[] }; published: unknown; status: string };

/** Números por pergunta no roteiro e no mapa. O fluxo é um rascunho de verdade; a publicação e as contagens são simuladas. */
test.describe("Fluxos do Instagram: números por pergunta", () => {
  test.beforeEach(() => exigeCredenciais());

  test("mostra quem chegou e por onde saiu, e troca o período", async ({ page }) => {
    const status = await page.request.get("/api/ig/status");
    const liberado = status.ok() && ((await status.json()) as { enabled?: boolean }).enabled === true;
    test.skip(!liberado, "A loja de QA nao tem instagram_enabled; libere em tenant_settings para rodar.");

    let id: string | undefined;
    const pedidos: string[] = [];
    try {
      await page.goto("/painel/instagram/novo", { waitUntil: "domcontentloaded" });
      await page.getByRole("radio", { name: /Respondeu qualquer direct/ }).click();
      await page.getByRole("button", { name: "Criar rascunho" }).click();
      await expect(page).toHaveURL(/\/painel\/instagram\/[0-9a-f-]{36}/);
      id = page.url().match(/instagram\/([0-9a-f-]{36})/)?.[1];

      await page.route(`**/api/ig/flows/${id}`, async (rota) => {
        if (rota.request().method() !== "GET") return rota.continue();
        const r = await rota.fetch();
        const { flow } = (await r.json()) as { flow: Fluxo };
        await rota.fulfill({ response: r, json: { flow: { ...flow, published: flow.draft, status: "live" } } });
      });
      await page.route(`**/api/ig/flows/${id}/numeros?*`, async (rota) => {
        const dias = new URL(rota.request().url()).searchParams.get("dias") ?? "";
        pedidos.push(dias);
        const vazio = { dias: Number(dias), chamaram: 0, terminaram: 0, pararam: 0, andando: 0, interrompidos: 0, blocos: {}, saidas: {} };
        const cheio = { ...vazio, chamaram: 56, terminaram: 20, pararam: 34, andando: 2, clicaram: 9, blocos: { pergunta: { chegaram: 56, pararam: 21, andando: 2, clicaram: 9 }, convite: { chegaram: 14, pararam: 0, andando: 0, clicaram: 9 } }, saidas: { "pergunta:v0": 14 } };
        await rota.fulfill({ json: dias === "7" ? vazio : cheio });
      });
      await page.reload({ waitUntil: "domcontentloaded" });

      const faixa = page.getByRole("region", { name: "Números do fluxo" });
      await expect(faixa).toContainText("56 chamaram");
      await expect(faixa).toContainText("34 pararam no meio");
      await expect(faixa).toContainText("9 clicaram no link do grupo");
      await expect(page.getByText("56 chegaram · 21 não responderam · 2 ainda respondendo", { exact: true })).toBeVisible();
      await expect(page.getByText("14 chegaram · desses, 9 clicaram no link do grupo")).toBeVisible();
      await expect(page.getByRole("list", { name: "Por onde saíram" }).first()).toContainText("14 · 25%");

      await page.getByRole("button", { name: "Mapa", exact: true }).click();
      await expect(page.getByTestId("ig-mapa").getByText("56 chegaram")).toBeVisible();

      await faixa.getByRole("combobox", { name: "Período" }).selectOption({ label: "Últimos 7 dias" });
      await expect(faixa).toContainText("Ninguém chamou neste período");
      expect(pedidos).toContain("30");
      expect(pedidos.at(-1)).toBe("7");
      await semErroDeRuntime(page);
    } finally {
      if (id) await page.request.delete(`/api/ig/flows/${id}`);
    }
  });
});
