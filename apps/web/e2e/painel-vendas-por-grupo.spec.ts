import { randomInt } from "node:crypto";

import { expect, request as novoRequest, test, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { ehBancoDeTeste } from "./banco-de-teste";
import { BASE_URL, ESTADO_LOGADO } from "./caminhos";
import { TEM_CREDENCIAIS } from "./sessao-helpers";

/**
 * "Quanto cada grupo vendeu" em Resultados, com a conta de verdade (`sales_by_group`): vendas e membros criados pela
 * service-role na loja de QA, em dois meses de 2024 em que nenhum outro teste vende. Tudo sai no afterAll; o que uma
 * execução morta deixou sai no começo da próxima. Duas execuções ao mesmo tempo no
 * mesmo banco se atrapalham; no CI cada uma tem o seu. A vendedora sem acesso está em vendas-vendedora.spec.ts.
 */

const URL_SUPABASE = process.env.E2E_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
const CHAVE_SERVICE_ROLE = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const TEM_BANCO = Boolean(URL_SUPABASE && CHAVE_SERVICE_ROLE) && ehBancoDeTeste(URL_SUPABASE);

const MARCA = "e2e-por-grupo";
const GRUPO_A = `${MARCA}-a@g.us`;
const GRUPO_B = `${MARCA}-b@g.us`;

async function lojaDeQa(): Promise<string> {
  const api = await novoRequest.newContext({ baseURL: BASE_URL, storageState: ESTADO_LOGADO });
  try {
    const res = await api.get("/api/auth/me");
    const me = (await res.json()) as { tenantId?: string | null };
    if (!me.tenantId) throw new Error("o usuário de QA não tem loja");
    return me.tenantId;
  } finally {
    await api.dispose();
  }
}

test.describe("quanto cada grupo vendeu", () => {
  test.describe.configure({ mode: "serial" });
  test.skip(!TEM_CREDENCIAIS || !TEM_BANCO, "Precisa do usuário de QA e da service role do banco de teste.");

  let banco: SupabaseClient;
  let loja = "";

  async function certo(consulta: PromiseLike<{ error: { message: string } | null }>) {
    const { error } = await consulta;
    if (error) throw new Error(error.message);
  }
  async function limpar() {
    await certo(banco.from("orders").delete().eq("tenant_id", loja).eq("group_name", MARCA));
    await certo(banco.from("group_participants").delete().eq("tenant_id", loja).in("whatsapp_group_id", [GRUPO_A, GRUPO_B]));
    await certo(banco.from("groups").delete().eq("tenant_id", loja).in("whatsapp_group_id", [GRUPO_A, GRUPO_B]));
  }

  test.beforeAll(async () => {
    banco = createClient(URL_SUPABASE, CHAVE_SERVICE_ROLE, { auth: { autoRefreshToken: false, persistSession: false } });
    loja = await lojaDeQa();
    await limpar();
    const base = randomInt(10_000_000, 90_000_000);
    const fone = (n: number) => `55119${base + n}`;
    await certo(banco.from("groups").insert([
      { tenant_id: loja, whatsapp_group_id: GRUPO_A, name: "Grupo Exemplo Um", is_admin: true },
      { tenant_id: loja, whatsapp_group_id: GRUPO_B, name: "Grupo Exemplo Dois", is_admin: true },
    ]));
    const membro = (grupo: string, n: number, desde: string) => ({
      tenant_id: loja, whatsapp_group_id: grupo, participant_lid: `${MARCA}-${n}`, phone: fone(n), first_seen_at: desde,
      last_seen_at: new Date().toISOString(),
    });
    // A cliente 1 está nos dois: o Um viu primeiro.
    await certo(banco.from("group_participants").insert([
      membro(GRUPO_A, 1, "2024-01-05T10:00:00Z"), membro(GRUPO_B, 1, "2024-01-20T10:00:00Z"), membro(GRUPO_B, 2, "2024-01-20T10:00:00Z"),
    ]));
    const venda = (n: number, value: number, created_at: string) => ({ tenant_id: loja, phone: fone(n), value, created_at, group_name: MARCA });
    await certo(banco.from("orders").insert([
      venda(1, 300.5, "2024-03-10T15:00:00Z"), venda(2, 120, "2024-03-11T15:00:00Z"), venda(3, 80.25, "2024-03-12T15:00:00Z"),
      // 23h30 de 31/03 em Brasília: já é abril em Greenwich.
      venda(2, 30, "2024-04-01T02:30:00Z"), venda(2, 45, "2024-04-10T15:00:00Z"),
    ]));
  });
  test.afterAll(async () => {
    if (loja) await limpar();
  });

  const bloco = (page: Page) => page.getByRole("region", { name: "Quanto cada grupo vendeu" });
  async function conferirMarco(page: Page) {
    await bloco(page).getByLabel("Mês das vendas").selectOption("2024-03");
    const linhas = bloco(page).getByRole("listitem");
    await expect(linhas).toHaveCount(2);
    await expect(linhas.nth(0)).toHaveText(/Grupo Exemplo Um\s*R\$\s300,50/);
    await expect(linhas.nth(1)).toHaveText(/Grupo Exemplo Dois\s*R\$\s150,00/);
    await expect(bloco(page)).toContainText(/Fora dos grupos\s*R\$\s80,25\s*Comprou e não está em grupo seu/);
  }

  test("Resultados de sempre: o bloco vem logo abaixo dos números, e trocar o mês troca a conta", async ({ page }) => {
    await page.route("**/api/jornada/status", (r) => r.fulfill({ json: { enabled: false } }));
    await page.goto("/painel/resultados", { waitUntil: "load" });
    await conferirMarco(page);
    const topo = async (texto: string) => (await page.getByText(texto, { exact: true }).boundingBox())!.y;
    expect(await topo("Vendas desde o início")).toBeLessThan(await topo("Quanto cada grupo vendeu"));
    expect(await topo("Quanto cada grupo vendeu")).toBeLessThan(await topo("O caminho até a venda"));

    for (const width of [390, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const sobra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(sobra, `${width} px`).toBeLessThanOrEqual(0);
      await test.info().attach(`por-grupo-${width}`, { body: await bloco(page).screenshot(), contentType: "image/png" });
    }

    await bloco(page).getByLabel("Mês das vendas").selectOption("2024-04");
    await expect(bloco(page).getByRole("listitem")).toHaveCount(1);
    await expect(bloco(page).getByRole("listitem")).toHaveText(/Grupo Exemplo Dois\s*R\$\s45,00/);
  });

  test("com a Jornada ligada, o mesmo bloco aparece na visão geral", async ({ page }) => {
    await page.route("**/api/jornada/**", (r) =>
      r.request().url().includes("/status") ? r.fulfill({ json: { enabled: true, temVisita: false } }) : r.fulfill({ status: 500, json: {} }),
    );
    await page.goto("/painel/resultados", { waitUntil: "load" });
    await expect(page.getByRole("heading", { name: "Visão geral" })).toBeVisible();
    await conferirMarco(page);
  });

  test("mês sem venda ensina a anotar", async ({ page }) => {
    await page.route("**/api/resultados/por-grupo?*", (r) => r.fulfill({
      json: { mes: "2026-12", total: 0, vendas: 0, grupos: [], fora: { total: 0, vendas: 0 }, meses: [] },
    }));
    await page.goto("/painel/resultados", { waitUntil: "load" });
    await expect(bloco(page)).toContainText("Nenhuma venda anotada em dezembro. Anote pelo número da cliente e a Girumo acha o grupo dela.");
    await expect(bloco(page).getByRole("link", { name: "Anotar uma venda" })).toHaveAttribute("href", "/painel/vendas");
  });
});
