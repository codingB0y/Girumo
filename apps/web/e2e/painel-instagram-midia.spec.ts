import { expect, test } from "@playwright/test";

import { exigeCredenciais, semErroDeRuntime } from "./sessao-helpers";

type Rascunho = { nodes: { id: string; type: string; mediaId?: string | null; kind?: string | null; name?: string }[]; edges: { from: string; out: string; to: string }[] };

const PNG_1PX = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

/**
 * Bloco "Foto ou vídeo": sobe o arquivo de verdade pro Storage, o rascunho guarda id, tipo e nome, e a prévia
 * carrega pelo link assinado (prova a rota do 302 e a CSP). Como os specs irmãos, se pula sem o Instagram liberado.
 */
test.describe("Fluxos do Instagram: foto ou vídeo", () => {
  test.beforeEach(() => exigeCredenciais());

  test("põe uma foto no fluxo, recusa arquivo que o Instagram não aceita, e a prévia volta depois de recarregar", async ({ page }) => {
    const status = await page.request.get("/api/ig/status");
    const liberado = status.ok() && ((await status.json()) as { enabled?: boolean }).enabled === true;
    test.skip(!liberado, "A loja de QA nao tem instagram_enabled; libere em tenant_settings para rodar.");

    let id: string | undefined;
    try {
      await page.goto("/painel/instagram/novo", { waitUntil: "domcontentloaded" });
      await page.getByRole("radio", { name: /Pediu no direct/ }).click();
      await page.getByRole("button", { name: "Criar rascunho" }).click();
      await expect(page).toHaveURL(/\/painel\/instagram\/[0-9a-f-]{36}/);
      id = page.url().match(/instagram\/([0-9a-f-]{36})/)?.[1];

      await page.getByRole("button", { name: "Novo bloco depois do passo Quando alguém manda a palavra no direct (gatilho)" }).click();
      await page.getByRole("group", { name: /^Escolher o bloco novo depois do passo Quando alguém/ }).getByRole("button", { name: /^Foto ou vídeo/ }).click();

      const arquivo = page.locator('input[type="file"]');
      await arquivo.setInputFiles({ name: "animado.gif", mimeType: "image/gif", buffer: Buffer.from("GIF89a") });
      await expect(page.getByRole("status").filter({ hasText: /PNG|JPEG/ })).toBeVisible();

      await arquivo.setInputFiles({ name: "fachada.png", mimeType: "image/png", buffer: PNG_1PX });
      const salvo = async () => {
        const r = await page.request.get(`/api/ig/flows/${id}`);
        if (!r.ok()) return null;
        const { flow } = (await r.json()) as { flow: { draft: Rascunho } };
        const midia = flow.draft.nodes.find((n) => n.type === "media");
        return { temArquivo: !!midia?.mediaId, kind: midia?.kind, name: midia?.name, saidas: flow.draft.edges.filter((e) => e.from === midia?.id).map((e) => `${e.out}>${e.to}`) };
      };
      await expect.poll(salvo, { timeout: 30_000, message: "a foto não chegou salva no rascunho" }).toEqual({ temArquivo: true, kind: "image", name: "fachada.png", saidas: ["next>convite"] });

      await page.reload({ waitUntil: "domcontentloaded" });
      const previa = page.getByRole("img", { name: "Prévia de fachada.png" });
      await expect(previa).toBeVisible();
      await expect.poll(() => previa.evaluate((img: HTMLImageElement) => img.naturalWidth), { message: "a prévia não carregou do Storage" }).toBe(1);
      await semErroDeRuntime(page);
    } finally {
      // ponytail: o arquivo de 70 bytes fica na loja de QA (não há rota de apagar mídia); o fluxo não.
      if (id) await page.request.delete(`/api/ig/flows/${id}`);
    }
  });
});
