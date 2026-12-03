import { expect, test } from "@playwright/test";

import { exigeCredenciais, semErroDeRuntime } from "./sessao-helpers";

type Botao = { label: string; action: { kind: string } };
type Rascunho = { nodes: { id: string; buttons?: Botao[] }[]; edges: { from: string; out: string; to: string }[] };

/**
 * Blocos livres do Instagram: "+ Novo bloco" em qualquer saída e mensagem com botões. Prova que o
 * rascunho com saída de botão (b0…) passa pelo PATCH e volta igual depois de recarregar.
 * Como o spec irmão, se pula enquanto a loja de QA não tiver o Instagram liberado.
 */
test.describe("Fluxos do Instagram: blocos livres", () => {
  test.beforeEach(() => exigeCredenciais());

  test("cria uma mensagem com botões, liga um botão a WhatsApp e um bloco na Outra resposta, e o rascunho salva", async ({ page }) => {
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
      await expect(page.getByRole("heading", { name: "Roteiro" })).toBeVisible();

      // Entre o gatilho e o convite: o convite passa a vir depois do 1º botão.
      await page.getByRole("button", { name: "Novo bloco depois do passo Quando alguém manda a palavra no direct (gatilho)" }).click();
      await page.getByRole("group", { name: /^Escolher o bloco novo depois do passo Quando alguém/ }).getByRole("button", { name: /^Mensagem com botões/ }).click();

      const nome = (campo: string) => `${campo}: Mensagem com botões (botoes)`;
      await page.getByLabel(nome("Mensagem"), { exact: true }).fill("Oi! Como posso te ajudar?");
      await page.getByLabel(nome("Texto do botão 1"), { exact: true }).fill("Quero o grupo");
      await page.getByRole("button", { name: nome("Adicionar botão"), exact: true }).click();

      const botao2 = page.getByRole("group", { name: "Botão 2", exact: true });
      await botao2.getByLabel(nome("Texto do botão 2"), { exact: true }).fill("Falar com vendedora");
      await botao2.getByRole("radio", { name: /^Abre um link/ }).click();
      await botao2.getByRole("radio", { name: /^WhatsApp/ }).click();
      await botao2.getByLabel(nome("Número do WhatsApp do botão 2"), { exact: true }).fill("5511912345678");
      await expect(botao2.getByText(/wa\.me\/5511912345678\?text=/)).toBeVisible();

      // Virar link soltaria o convite: a tela pergunta antes, e Cancelar deixa como estava.
      const botao1 = page.getByRole("group", { name: "Botão 1", exact: true });
      await botao1.getByRole("radio", { name: /^Abre um link/ }).click();
      const folha = page.getByTestId("painel-confirmacao");
      await expect(folha).toBeVisible();
      await expect(folha).toContainText("Convite pro grupo");
      await folha.getByRole("button", { name: "Cancelar", exact: true }).click();
      await expect(folha).toHaveCount(0);
      await expect(botao1.getByRole("radio", { name: /^Leva a outro bloco/ })).toBeChecked();

      // Saída solta: o bloco novo já entra ligado ali.
      await page.getByRole("button", { name: "Novo bloco em “Outra resposta” de Mensagem com botões (botoes)" }).click();
      await page.getByRole("group", { name: /^Escolher o bloco novo em “Outra resposta”/ }).getByRole("button", { name: /^Passar pra loja/ }).click();

      const salvo = async () => {
        const r = await page.request.get(`/api/ig/flows/${id}`);
        if (!r.ok()) return null;
        const { flow } = (await r.json()) as { flow: { draft: Rascunho } };
        const menu = flow.draft.nodes.find((n) => n.id === "botoes");
        return {
          botoes: menu?.buttons?.map((b) => [b.label, b.action.kind]),
          saidas: flow.draft.edges.filter((e) => e.from === "botoes").map((e) => `${e.out}>${e.to}`).sort(),
        };
      };
      await expect.poll(salvo, { timeout: 20_000, message: "o rascunho com botões não chegou salvo na API" }).toEqual({
        botoes: [["Quero o grupo", "goto"], ["Falar com vendedora", "whatsapp"]],
        saidas: ["b0>convite", "other>loja"],
      });
      await expect(page.getByText("Não deu pra salvar")).toHaveCount(0);

      // Como a cliente vê: os botões como no Instagram, e ela toca no que segue a trilha.
      const previa = page.getByRole("region", { name: "Como a cliente vê" });
      await expect(previa.getByRole("list", { name: "Botões da mensagem" }).getByRole("listitem")).toHaveText(["Quero o grupo", "Falar com vendedora"]);
      // No mapa o botão de link aparece no bloco, sem ligação.
      await page.getByRole("button", { name: "Mapa", exact: true }).click();
      await expect(page.getByTestId("ig-mapa").getByRole("listitem").filter({ hasText: "Falar com vendedora" })).toContainText("abre um link");
      await page.getByRole("button", { name: "Passo a passo", exact: true }).click();

      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(page.getByLabel(nome("Texto do botão 2"), { exact: true })).toHaveValue("Falar com vendedora");
      await expect(page.getByLabel(nome("Número do WhatsApp do botão 2"), { exact: true })).toHaveValue("5511912345678");
      await semErroDeRuntime(page);
    } finally {
      // Sem isto cada rerun deixaria um rascunho na loja de QA.
      if (id) await page.request.delete(`/api/ig/flows/${id}`);
    }
  });
});
