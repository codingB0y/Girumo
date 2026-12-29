import { expect, type Page, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { BASE_URL } from "./caminhos";
import { ehBancoDeTeste } from "./banco-de-teste";
import { CREDENCIAIS, CREDENCIAIS_SESSAO, ESTADO_LOGADO, TEM_CREDENCIAIS, TEM_CREDENCIAIS_SESSAO } from "./sessao-helpers";

/**
 * A sessão que vem pronta no endereço (a volta do Google e o link de "esqueci a senha") contra o Auth de verdade: só entra a que
 * este navegador pediu. O Google não participa: os tokens são os de um login por senha, no formato em que o Supabase devolve.
 */

const URL_SUPABASE = process.env.E2E_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
const CHAVE_SERVICE_ROLE = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const TEM_BANCO = Boolean(URL_SUPABASE && CHAVE_SERVICE_ROLE) && ehBancoDeTeste(URL_SUPABASE);
const MARCA = "hubflow_oauth_started_at";
const MINUTO = 60_000;

const banco = () => createClient(URL_SUPABASE, CHAVE_SERVICE_ROLE, { auth: { autoRefreshToken: false, persistSession: false } });

/** `#access_token=...`, como na volta do Google. */
async function fragmentoDe({ email, senha }: { email: string; senha: string }): Promise<string> {
  const { data, error } = await banco().auth.signInWithPassword({ email, password: senha });
  if (error || !data.session) throw new Error(`sem sessão de teste: ${error?.message}`);
  const { access_token, refresh_token, token_type, expires_in, expires_at } = data.session;
  return `#${new URLSearchParams({ access_token, refresh_token, token_type, expires_in: String(expires_in), expires_at: String(expires_at) })}`;
}

const guardado = (page: Page) => page.evaluate(() => Object.fromEntries(Object.entries(window.localStorage)));
const sessaoGuardada = async (page: Page) => Object.entries(await guardado(page)).filter(([chave]) => chave.startsWith("sb-"));
const cookieDaSessao = async (page: Page) => (await page.context().cookies()).find((c) => c.name === "dz_session")?.value;

/** Deixa a marca de quem saiu para o Google há `idadeMs`. */
async function sairParaOGoogle(page: Page, idadeMs: number) {
  await page.goto("/login");
  await page.evaluate(([chave, hora]) => window.localStorage.setItem(chave, hora), [MARCA, String(Date.now() - idadeMs)]);
}

test.describe("sessão no endereço, sem ninguém logado", () => {
  test.skip(!TEM_BANCO || !TEM_CREDENCIAIS_SESSAO, "Sem o banco de teste e o usuário dele não há sessão para pôr no endereço.");
  test.use({ storageState: { cookies: [], origins: [] } });

  for (const [nome, idadeMs] of [["sem a marca", null], ["com a marca vencida", 11 * MINUTO]] as const) {
    test(`volta do Google ${nome}: recusada, e nada fica no navegador`, async ({ page }) => {
      const conferidas: string[] = [];
      page.on("request", (r) => r.url().includes("/auth/v1/user") && conferidas.push(r.url()));
      if (idadeMs !== null) await sairParaOGoogle(page, idadeMs);
      await page.goto(`/auth/callback${await fragmentoDe(CREDENCIAIS_SESSAO)}`);
      await expect(page).toHaveURL(`${BASE_URL}/login?error=oauth_failed`);
      await expect(page.getByText("Não foi possível entrar com o Google. Tente de novo.")).toBeVisible();
      expect(await cookieDaSessao(page)).toBeUndefined();
      expect(await sessaoGuardada(page)).toEqual([]);
      expect(await guardado(page)).not.toHaveProperty(MARCA);
      expect(conferidas).toEqual([]);
    });
  }

  test("volta do Google com a marca: entra no painel, e a marca some", async ({ page }) => {
    await sairParaOGoogle(page, MINUTO);
    await page.goto(`/auth/callback${await fragmentoDe(CREDENCIAIS_SESSAO)}`);
    await expect(page.getByTestId("painel-root")).toBeVisible({ timeout: 30_000 });
    await expect(page).toHaveURL(/\/painel/);
    expect(await cookieDaSessao(page)).toBeTruthy();
    expect(await sessaoGuardada(page)).toHaveLength(1);
    expect(await guardado(page)).not.toHaveProperty(MARCA);
  });

  // Conta aberta com senha, e a pessoa dona do e-mail chega pelo Google. Quem decide é o servidor, provado em
  // `senha-antiga.banco-local.test.ts`: aqui a resposta dele ganha o que ele manda nesse caso.
  for (const [nome, comSessao] of [["com a sessão nova", true], ["sem a sessão nova", false]] as const) {
    test(`senha antiga cancelada, ${nome}: um aviso, e o botão leva aonde a pessoa ia`, async ({ page }, info) => {
      await page.setViewportSize({ width: 360, height: 740 });
      await sairParaOGoogle(page, MINUTO);
      await page.evaluate(() => window.sessionStorage.setItem("hubflow_oauth_next", "/painel/grupos"));
      const nova = new URLSearchParams((await fragmentoDe(CREDENCIAIS_SESSAO)).slice(1));
      await page.route("**/api/auth/oauth-complete", async (rota) => {
        const resposta = await rota.fetch();
        const sessao = { accessToken: comSessao ? nova.get("access_token") : null, refreshToken: comSessao ? nova.get("refresh_token") : null };
        await rota.fulfill({ response: resposta, json: { ...(await resposta.json()), passwordCancelled: true, ...sessao } });
      });
      await page.goto(`/auth/callback${await fragmentoDe(CREDENCIAIS_SESSAO)}`);
      await expect(page.getByRole("heading", { name: "Sua senha antiga não vale mais" })).toBeVisible();
      await expect(page).toHaveURL(/\/auth\/callback#?$/);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
      const guardadas = (await sessaoGuardada(page)).map(([, valor]) => (JSON.parse(valor) as { access_token?: string }).access_token);
      expect(guardadas).toEqual(comSessao ? [nova.get("access_token")] : []);
      await info.attach("aviso", { body: await page.screenshot({ fullPage: true }), contentType: "image/png" });

      await page.getByRole("button", { name: "Ir para o painel" }).click();
      await expect(page.getByTestId("painel-root")).toBeVisible({ timeout: 30_000 });
      await expect(page).toHaveURL(/\/painel\/grupos/);
      // Uma vez só: voltar ao endereço não mostra o aviso de novo.
      await page.goto("/auth/callback");
      await expect(page.getByTestId("painel-root")).toBeVisible({ timeout: 30_000 });
    });
  }

  test("parou no meio do cancelamento: diz para entrar de novo, e a sessão morta não fica no navegador", async ({ page }) => {
    await sairParaOGoogle(page, MINUTO);
    const error = "Não foi possível concluir seu acesso. Entre com o Google de novo.";
    await page.evaluate(() => window.sessionStorage.setItem("hubflow_oauth_next", "/painel/grupos"));
    await page.route("**/api/auth/oauth-complete", (rota) => rota.fulfill({ status: 503, json: { error } }));
    await page.goto(`/auth/callback${await fragmentoDe(CREDENCIAIS_SESSAO)}`);
    await expect(page.getByText(error)).toBeVisible();
    await expect(page.getByRole("link", { name: "Voltar para o login" })).toHaveAttribute("href", "/login?next=%2Fpainel%2Fgrupos");
    expect(await sessaoGuardada(page)).toEqual([]);
    expect(await cookieDaSessao(page)).toBeUndefined();
  });

  test("link de recuperação aberto em aparelho novo: mostra o formulário da senha nova", async ({ page }) => {
    const { data, error } = await banco().auth.admin.generateLink({
      type: "recovery",
      email: CREDENCIAIS_SESSAO.email,
      options: { redirectTo: `${BASE_URL}/reset-password` },
    });
    if (error) throw error;
    await page.goto(data.properties.action_link);
    await expect(page).toHaveURL(/\/reset-password/);
    await page.getByPlaceholder("Minimo 6 caracteres").fill("senha-que-nao-vai");
    await page.getByPlaceholder("Repita a nova senha").fill("senha-que-nao-vai");
    // Habilitado = a página achou a sessão do link. Não salva: a conta é dos outros specs também.
    await expect(page.getByRole("button", { name: "Salvar nova senha" })).toBeEnabled();
  });
});

test.describe("sessão no endereço, com alguém logado", () => {
  test.skip(!TEM_BANCO || !TEM_CREDENCIAIS || !TEM_CREDENCIAIS_SESSAO, "Precisa dos dois usuários do banco de teste.");
  test.use({ storageState: ESTADO_LOGADO });

  test("no painel, a sessão do endereço não troca a de quem está logado", async ({ page }) => {
    // O sino abre o tempo real quando o cliente do Supabase já nasceu e leu o endereço: antes disso não há o que provar.
    const aoVivo = page.waitForEvent("websocket", { predicate: (ws) => ws.url().includes("/realtime/v1"), timeout: 30_000 });
    await page.goto(`/painel${await fragmentoDe(CREDENCIAIS_SESSAO)}`);
    await aoVivo;
    const donos = (await sessaoGuardada(page)).map(([, valor]) => (JSON.parse(valor) as { user?: { email?: string } }).user?.email);
    expect(donos).toEqual([CREDENCIAIS.email]);
  });

  test("na volta do Google sem a marca, quem já está logado segue no painel com a própria conta", async ({ page }) => {
    await page.goto(`/auth/callback${await fragmentoDe(CREDENCIAIS_SESSAO)}`);
    await expect(page.getByTestId("painel-root")).toBeVisible({ timeout: 30_000 });
    const eu = await page.request.get("/api/auth/me");
    expect(await eu.text()).toContain(CREDENCIAIS.email);
  });
});
