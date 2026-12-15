import { expect, test } from "@playwright/test";

import { exigeCredenciais, semErroDeRuntime } from "./sessao-helpers";

type Rascunho = { nodes: { id: string; type: string; reminder?: { minutes: number; text: string } | null }[] };

/** Opção "Lembrar quem não responder" da pergunta: liga, edita, salva no rascunho e sobrevive ao recarregar. */
test.describe("Fluxos do Instagram: lembrete de quem não respondeu", () => {
  test.beforeEach(() => exigeCredenciais());

  test("liga o lembrete na pergunta, troca o prazo e o texto, e desliga", async ({ page }) => {
    const status = await page.request.get("/api/ig/status");
    const liberado = status.ok() && ((await status.json()) as { enabled?: boolean }).enabled === true;
    test.skip(!liberado, "A loja de QA nao tem instagram_enabled; libere em tenant_settings para rodar.");

    let id: string | undefined;
    const salvo = async () => {
      const r = await page.request.get(`/api/ig/flows/${id}`);
      if (!r.ok()) return "sem resposta";
      const { flow } = (await r.json()) as { flow: { draft: Rascunho } };
      return flow.draft.nodes.find((n) => n.id === "pergunta")?.reminder ?? null;
    };
    try {
      await page.goto("/painel/instagram/novo", { waitUntil: "domcontentloaded" });
      await page.getByRole("radio", { name: /Respondeu qualquer direct/ }).click();
      await page.getByRole("button", { name: "Criar rascunho" }).click();
      await expect(page).toHaveURL(/\/painel\/instagram\/[0-9a-f-]{36}/);
      id = page.url().match(/instagram\/([0-9a-f-]{36})/)?.[1];

      const ligar = page.getByRole("switch", { name: /^Lembrar quem não responder: .*\(pergunta\)$/ });
      await ligar.click();
      await page.getByRole("combobox", { name: /^Lembrar depois de: .*\(pergunta\)$/ }).selectOption({ label: "3 h" });
      await page.getByRole("textbox", { name: /^Mensagem do lembrete: .*\(pergunta\)$/ }).fill("Ainda quer ajuda?");
      await expect.poll(salvo, { timeout: 20_000, message: "o lembrete não chegou salvo no rascunho" }).toEqual({ minutes: 180, text: "Ainda quer ajuda?" });

      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(ligar).toBeChecked();
      await ligar.click();
      await expect.poll(salvo, { timeout: 20_000, message: "o lembrete não saiu do rascunho" }).toBeNull();
      await semErroDeRuntime(page);
    } finally {
      if (id) await page.request.delete(`/api/ig/flows/${id}`);
    }
  });
});
