import { expect, test } from "@playwright/test";

import { exigeCredenciais, semErroDeRuntime } from "./sessao-helpers";

type Rascunho = { nodes: { id: string; type: string; reminder?: { minutes: number; text: string; button?: string | null } | null }[] };

/** Opção "Lembrar quem não responder" da pergunta: liga, edita, salva no rascunho e sobrevive ao recarregar. */
test.describe("Fluxos do Instagram: lembretes do direct", () => {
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

      // O botão próprio ganha uma saída para escolher o destino; desligado, ela some.
      const botao = page.getByRole("switch", { name: /^Botão que leva a outro bloco: .*\(pergunta\)$/ });
      await botao.click();
      await page.getByRole("textbox", { name: /^Texto do botão do lembrete: .*\(pergunta\)$/ }).fill("Ver todos os kits");
      await expect.poll(salvo, { timeout: 20_000, message: "o botão do lembrete não chegou salvo" }).toEqual({ minutes: 180, text: "Ainda quer ajuda?", button: "Ver todos os kits" });
      const destino = page.getByRole("combobox", { name: /^Destino de “Ver todos os kits \(no lembrete\)”/ });
      await expect(destino).toBeVisible();
      await botao.click();
      await expect(destino).toHaveCount(0);

      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(ligar).toBeChecked();
      await ligar.click();
      await expect.poll(salvo, { timeout: 20_000, message: "o lembrete não saiu do rascunho" }).toBeNull();
      await semErroDeRuntime(page);
    } finally {
      if (id) await page.request.delete(`/api/ig/flows/${id}`);
    }
  });

  test("a mensagem final com o link do grupo lembra quem não clicar", async ({ page }) => {
    const status = await page.request.get("/api/ig/status");
    const liberado = status.ok() && ((await status.json()) as { enabled?: boolean }).enabled === true;
    test.skip(!liberado, "A loja de QA nao tem instagram_enabled; libere em tenant_settings para rodar.");

    let id: string | undefined;
    const salvo = async () => {
      const r = await page.request.get(`/api/ig/flows/${id}`);
      if (!r.ok()) return "sem resposta";
      const { flow } = (await r.json()) as { flow: { draft: Rascunho } };
      return flow.draft.nodes.find((n) => n.id === "kit")?.reminder ?? null;
    };
    try {
      await page.goto("/painel/instagram/novo", { waitUntil: "domcontentloaded" });
      await page.getByRole("radio", { name: /Pediu no direct/ }).click();
      await page.getByRole("button", { name: "Criar rascunho" }).click();
      await expect(page).toHaveURL(/\/painel\/instagram\/[0-9a-f-]{36}/);
      id = page.url().match(/instagram\/([0-9a-f-]{36})/)?.[1];
      // Fora do editor, para o salvamento automático dele não passar por cima.
      await page.goto("/painel/instagram", { waitUntil: "domcontentloaded" });
      const draft = {
        v: 1,
        nodes: [
          { id: "gatilho", type: "trigger", on: "dm", keywords: ["kit"], postId: null, publicReply: null, storyReplies: false },
          { id: "kit", type: "message", text: "Seu kit está pronto!", button: null, wait: null, buttons: [{ label: "Entrar no grupo", action: { kind: "group", campaignSlug: "vip" } }] },
        ],
        edges: [{ from: "gatilho", out: "next", to: "kit" }],
      };
      const r = await page.request.patch(`/api/ig/flows/${id}`, { data: { draft } });
      expect(r.ok(), await r.text()).toBe(true);

      await page.goto(`/painel/instagram/${id}`, { waitUntil: "domcontentloaded" });
      await page.getByRole("switch", { name: /^Lembrar quem não clicar no link do grupo: .*\(kit\)$/ }).click();
      await page.getByRole("textbox", { name: /^Mensagem do lembrete: .*\(kit\)$/ }).fill("Ainda não entrou no grupo?");
      await expect.poll(salvo, { timeout: 20_000, message: "o lembrete de quem não clicou não chegou salvo" }).toEqual({ minutes: 120, text: "Ainda não entrou no grupo?" });
      await semErroDeRuntime(page);
    } finally {
      if (id) await page.request.delete(`/api/ig/flows/${id}`);
    }
  });
});
