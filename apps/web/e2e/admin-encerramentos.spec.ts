import { randomUUID } from "node:crypto";

import { expect, test, type Locator, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { ehBancoDeTeste } from "./banco-de-teste";
import { coletarFalhasDeApi, exigeCredenciaisAdmin } from "./sessao-helpers";

/**
 * /admin/encerramentos de ponta a ponta, com lojas descartáveis. A que o dono encerrou há 95 dias aparece com a contagem, só sai
 * com o nome certo, e some do banco, do Storage e do Auth; o registro fica. Reativada com a tela aberta, não sai. A sem dono, que
 * está no ar, sai pelo mesmo botão, e o que restou de uma que já saiu termina com um toque.
 */

const URL_SUPABASE = process.env.E2E_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
const CHAVE_SERVICE_ROLE = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const TEM_BANCO = Boolean(URL_SUPABASE && CHAVE_SERVICE_ROLE) && ehBancoDeTeste(URL_SUPABASE);
/** A chave e os registros de acesso valem para o banco inteiro: só no que o job sobe, que ninguém divide. */
const SO_NOSSO = TEM_BANCO && new URL(URL_SUPABASE).hostname === "127.0.0.1";

const [LOJA, SEM_DONO, JA_SAIU] = [randomUUID(), randomUUID(), randomUUID()];
const nomeDa = (loja: string) => `Loja Descartável ${loja.slice(0, 8)}`;
const ARQUIVO = `${LOJA}/media/foto.png`;
const haDias = (dias: number) => new Date(Date.now() - dias * 86_400_000).toISOString();
const ENCERRADA_EM = haDias(95);
let banco: SupabaseClient;
let login = "";

function ok<T>(r: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (r.error) throw new Error(r.error.message);
  return r.data as NonNullable<T>;
}
const criar = async (id: string, extra: object) =>
  ok(await banco.from("organizations").insert({ id, tenant_id: id, name: nomeDa(id), slug: `e2e-encerrada-${id.slice(0, 8)}`, ...extra }).select("id"));
const quantos = async (tabela: string, coluna: string, loja = LOJA) => ok(await banco.from(tabela).select(coluna).eq(coluna, loja)).length;
const mudar = async (loja: object) => ok(await banco.from("organizations").update(loja).eq("id", LOJA).select("id"));
const chaveNoBanco = async () => ok(await banco.from("store_deletion_settings").select("automatic")).some((c) => c.automatic);

/** A loja na lista dela: pelo link do nome ou, se ela já saiu do banco, pelo começo do código. */
function naLista(page: Page, titulo: RegExp, loja: string): Locator {
  const lista = page.locator("section").filter({ has: page.getByRole("heading", { name: titulo }) });
  return lista.getByRole("listitem").filter({ has: page.getByRole("link", { name: nomeDa(loja) }).or(page.getByText(loja.slice(0, 8), { exact: true })) });
}
const resposta = (page: Page, texto: string | RegExp) => page.getByRole("status").filter({ hasText: texto });

async function apagarPeloNome(loja: Locator, nome: string): Promise<void> {
  await loja.getByRole("textbox", { name: /digite o nome da loja/ }).fill(nome);
  await loja.getByRole("button", { name: "Apagar para sempre" }).click();
}

test.describe("tela Encerramentos", () => {
  exigeCredenciaisAdmin();
  test.skip(!TEM_BANCO, "Sem o banco de teste não há loja descartável para apagar.");

  test.beforeAll(async () => {
    if (!TEM_BANCO) return;
    banco = createClient(URL_SUPABASE, CHAVE_SERVICE_ROLE, { auth: { autoRefreshToken: false, persistSession: false } });
    await criar(LOJA, { status: "canceled", closed_at: ENCERRADA_EM });
    const { data, error } = await banco.auth.admin.createUser({ email: `e2e-encerrada-${LOJA.slice(0, 8)}@girumo.test`, password: randomUUID(), email_confirm: true });
    if (error) throw error;
    login = data.user.id;
    ok(await banco.from("memberships").insert({ tenant_id: LOJA, user_id: login, role: "owner", accepted_at: ENCERRADA_EM }).select("tenant_id"));
    ok(await banco.from("leads").insert([{ tenant_id: LOJA }, { tenant_id: LOJA }, { tenant_id: LOJA }]).select("id"));
    ok(await banco.storage.from("uploads").upload(ARQUIVO, Buffer.from("foto"), { contentType: "image/png" }));
  });

  test.afterAll(async () => {
    if (!TEM_BANCO) return;
    // Só sobra algo se um teste parou antes do fim.
    await banco.storage.from("uploads").remove([ARQUIVO]);
    await banco.from("organizations").delete().in("id", [LOJA, SEM_DONO, JA_SAIU]);
    await banco.from("group_participants").delete().eq("tenant_id", JA_SAIU);
    await banco.from("access_records").delete().eq("tenant_id", LOJA);
    if (login) await banco.auth.admin.deleteUser(login);
    if (SO_NOSSO) await banco.from("store_deletion_settings").update({ automatic: false }).eq("only_row", true);
  });

  test("a loja reativada depois que a tela abriu não sai", async ({ page }) => {
    await page.goto("/admin/encerramentos", { waitUntil: "load" });
    const loja = naLista(page, /^Vencidas/, LOJA);
    await loja.getByRole("button", { name: "Excluir" }).click();
    await mudar({ status: "active" });
    await apagarPeloNome(loja, nomeDa(LOJA));
    await expect(resposta(page, "Atualize a página e confira. Nada foi apagado.")).toBeVisible();
    expect([await quantos("organizations", "id"), await quantos("leads", "tenant_id"), await quantos("memberships", "tenant_id")]).toEqual([1, 3, 1]);
    await mudar({ status: "canceled" });
    await mudar({ closed_at: ENCERRADA_EM });
  });

  test("a loja vencida só sai com o nome certo, e sai inteira", async ({ page }) => {
    const falhasDeApi = coletarFalhasDeApi(page);
    await page.goto("/admin/encerramentos", { waitUntil: "load" });

    const loja = naLista(page, /^Vencidas/, LOJA);
    await expect(loja).toContainText("O prazo venceu em");
    await loja.getByText(/^Sai: 5 linhas em 3 tabelas, 1 arquivo \(1 KB\) e 1 login$/).click();
    await expect(loja.getByRole("listitem").filter({ hasText: "leads" })).toHaveText("leads3");

    await loja.getByRole("button", { name: "Excluir" }).click();
    const apagar = loja.getByRole("button", { name: "Apagar para sempre" });
    await expect(apagar).toBeDisabled();
    await loja.getByRole("textbox", { name: /digite o nome da loja/ }).fill(nomeDa(LOJA).toUpperCase());
    await expect(apagar).toBeDisabled();
    await apagarPeloNome(loja, nomeDa(LOJA));

    await expect(resposta(page, "Loja apagada")).toHaveText("Loja apagada: 5 linha(s), 1 arquivo(s) e 1 login(s).", { timeout: 30_000 });
    await expect(page.getByRole("link", { name: nomeDa(LOJA) })).toHaveCount(0);
    await expect(naLista(page, /^Últimas exclusões/, LOJA)).toContainText("5 linhas em 3 tabelas, 1 arquivo (1 KB) e 1 login");
    expect(falhasDeApi).toEqual([]);

    expect([await quantos("organizations", "id"), await quantos("leads", "tenant_id"), await quantos("memberships", "tenant_id")]).toEqual([0, 0, 0]);
    expect((await banco.auth.admin.getUserById(login)).data.user).toBeNull();
    expect((await banco.storage.from("uploads").download(ARQUIVO)).error).not.toBeNull();
    const [registro] = ok(await banco.from("store_deletions").select("finished_at, automatic, requested_by, row_counts, file_count, login_count").eq("tenant_id", LOJA));
    expect(registro).toMatchObject({ automatic: false, row_counts: { leads: 3, memberships: 1, organizations: 1 }, file_count: 1, login_count: 1 });
    expect([registro.finished_at, registro.requested_by]).not.toContain(null);
    expect(JSON.stringify(registro)).not.toContain(nomeDa(LOJA));
  });

  test("a loja sem dono, que ainda está no ar, sai pelo mesmo botão", async ({ page }) => {
    await criar(SEM_DONO, { status: "active" });
    await page.goto("/admin/encerramentos", { waitUntil: "load" });
    const loja = naLista(page, /^Sem dono/, SEM_DONO);
    await loja.getByRole("button", { name: "Excluir" }).click();
    await apagarPeloNome(loja, nomeDa(SEM_DONO));
    await expect(resposta(page, "Loja apagada")).toBeVisible({ timeout: 30_000 });
    expect(await quantos("organizations", "id", SEM_DONO)).toBe(0);
  });

  test("o dado que chegou depois de a loja sair termina de sair com um toque", async ({ page }) => {
    await criar(JA_SAIU, { status: "canceled" });
    ok(await banco.from("store_deletions").insert({ tenant_id: JA_SAIU }).select("id"));
    ok(await banco.from("organizations").delete().eq("id", JA_SAIU).select("id"));
    ok(await banco.from("group_participants").insert({ tenant_id: JA_SAIU, whatsapp_group_id: "1@g.us", participant_lid: "1@lid" }).select("tenant_id"));

    await page.goto("/admin/encerramentos", { waitUntil: "load" });
    const loja = naLista(page, /^Por terminar/, JA_SAIU);
    await expect(loja).toContainText("A loja já saiu, e falta terminar.");
    await expect(loja).toContainText("Sai: 1 linha em 1 tabela, 0 arquivos e 0 logins");
    await loja.getByRole("button", { name: "Terminar de apagar" }).click();
    await expect(resposta(page, "Loja apagada")).toBeVisible({ timeout: 30_000 });
    expect(await quantos("group_participants", "tenant_id", JA_SAIU)).toBe(0);
    const [registro] = ok(await banco.from("store_deletions").select("finished_at").eq("tenant_id", JA_SAIU));
    expect(registro.finished_at).not.toBeNull();
  });

  test("os registros de acesso com mais de 6 meses saem com um toque; os outros ficam, e a chave não muda", async ({ page }) => {
    test.skip(!SO_NOSSO, "Apagaria os registros do banco inteiro.");
    ok(await banco.from("access_records").insert([200, 10].map((dias) => ({ tenant_id: LOJA, auth_user_id: randomUUID(), ip: "203.0.113.9", accessed_at: haDias(dias), source: "sessao" }))).select("id"));
    await page.goto("/admin/encerramentos", { waitUntil: "load" });
    const apagar = page.getByRole("button", { name: "Apagar os registros vencidos" });
    await apagar.click();
    await expect(resposta(page, /registros? de acesso apagados?\.$/)).toBeVisible();
    await expect(apagar).toHaveCount(0);
    expect(await quantos("access_records", "tenant_id")).toBe(1);
    expect(await chaveNoBanco()).toBe(false);
  });

  test("a chave nasce desligada: ligar pede confirmação, e desligar é um toque só", async ({ page }) => {
    test.skip(!SO_NOSSO, "A chave vale para o banco inteiro.");
    await page.goto("/admin/encerramentos", { waitUntil: "load" });
    const chave = page.getByRole("switch", { name: "Apagar sem o toque" });
    const confirmacao = page.getByText("Não entram: loja suspensa");
    await expect(chave).toHaveAttribute("aria-checked", "false");
    await chave.click();
    await expect(confirmacao).toBeVisible();
    await page.getByRole("button", { name: "Cancelar" }).click();
    await expect(confirmacao).toBeHidden();
    expect(await chaveNoBanco()).toBe(false);

    await chave.click();
    await page.getByRole("button", { name: "Ligar a chave" }).click();
    await expect(chave).toHaveAttribute("aria-checked", "true");
    await expect(page.getByText(/^Ligada em .* por /)).toBeVisible();
    expect(await chaveNoBanco()).toBe(true);

    await chave.click();
    await expect(chave).toHaveAttribute("aria-checked", "false");
    await expect(resposta(page, "Chave desligada.")).toBeVisible();
    expect(await chaveNoBanco()).toBe(false);
  });
});
