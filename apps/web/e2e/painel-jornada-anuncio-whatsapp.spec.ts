import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { ehBancoDeTeste } from "./banco-de-teste";
import { BASE_URL } from "./caminhos";
import { entrar, exigeCredenciais, semErroDeRuntime } from "./sessao-helpers";

/**
 * Anúncio que abre o WhatsApp, com banco e sem rota simulada: cria o código, liga a duas vendas (a segunda com o código
 * arquivado) e vê a venda na campanha do Funil. A loja daqui tem a Jornada ligada e é apagada no fim; a de QA não tem.
 * Dados inventados.
 */

const URL_SUPABASE = process.env.E2E_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
const CHAVE_SERVICE_ROLE = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const TEM_BANCO = Boolean(URL_SUPABASE && CHAVE_SERVICE_ROLE) && ehBancoDeTeste(URL_SUPABASE);
/** Só para quem quer as fotos fora do relatório do Playwright. */
const PASTA_DAS_FOTOS = process.env.FOTOS_DIR;

const RUN = randomBytes(3).toString("hex");
const loja = randomUUID();
const CAMPANHA = `Coleção "Verão" <Exemplo> 🌞 liquidaçãodeestoquesemespaçoparaquebrar_${RUN}`;
const ANUNCIO = "Vestidos de festa";

let banco: SupabaseClient;
let dona: { email: string; senha: string; userId: string };

async function inserir(tabela: string, linhas: Record<string, unknown>[]): Promise<void> {
  const { error } = await banco.from(tabela).insert(linhas);
  if (error) throw new Error(`${tabela}: ${error.message}`);
}

async function semear(): Promise<void> {
  await inserir("organizations", [{ id: loja, tenant_id: loja, name: "Loja Exemplo Anúncio", slug: `loja-exemplo-anuncio-${RUN}`, status: "active" }]);
  const email = `e2e-anuncio-${RUN}@girumo.test`;
  const senha = randomBytes(24).toString("base64url");
  const { data, error } = await banco.auth.admin.createUser({ email, password: senha, email_confirm: true });
  if (error) throw new Error(`createUser: ${error.message}`);
  dona = { email, senha, userId: data.user.id };
  await inserir("memberships", [{ tenant_id: loja, user_id: dona.userId, role: "owner", invited_email: email, accepted_at: new Date().toISOString() }]);
  await inserir("users", [{ tenant_id: loja, auth_user_id: dona.userId, email, name: "Loja Exemplo", metadata: { fixture: true } }]);
  const ajustes = await banco.from("tenant_settings").upsert({ tenant_id: loja, journey_enabled: true }, { onConflict: "tenant_id" });
  if (ajustes.error) throw new Error(`tenant_settings: ${ajustes.error.message}`);
  await inserir("leads", [
    { tenant_id: loja, phone: "+5511900000001", name: "Cliente Exemplo Um" },
    { tenant_id: loja, phone: "+5511900000002", name: "Cliente Exemplo Dois" },
  ]);
  // O Funil só abre depois da primeira visita medida: uma visita qualquer, sem ligação com as vendas.
  const navegador = randomUUID();
  const chave = (inicio: string) => (inicio + "0".repeat(26)).slice(0, 26);
  const agora = new Date().toISOString();
  await inserir("journey_visitors", [{ id: navegador, tenant_id: loja, visitor_key: chave("9n5h4"), consent: "pode", first_seen_at: agora, last_seen_at: agora }]);
  await inserir("journey_visits", [{
    tenant_id: loja, visitor_id: navegador, visit_key: chave(`v${RUN}`), surface: "site", landing_host: "loja-exemplo.com.br", landing_path: "/",
    kind: "direto", channel: "Direto", products: [], did: [], pages: ["loja-exemplo.com.br/"], origin: "etiqueta", started_at: agora, last_at: agora,
  }]);
}

const cartao = (page: Page) => page.getByRole("region", { name: "Anúncio que abre o WhatsApp" });

/** O cartão nas três larguras: sem rolagem lateral, com foto. No celular, alvos de 44 px. */
async function fotografar(page: Page, alvo: Locator, nome: string): Promise<void> {
  for (const largura of [390, 768, 1280]) {
    await page.setViewportSize({ width: largura, height: 900 });
    const sobra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(sobra, `${nome}: rolagem lateral em ${largura}px`).toBeLessThanOrEqual(0);
    const dentro = await alvo.evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(dentro, `${nome}: conteúdo cortado em ${largura}px`).toBeLessThanOrEqual(0);
    if (largura === 390) {
      for (const item of await alvo.locator("button, a, input, select, textarea, summary").all()) {
        if (!(await item.isVisible())) continue;
        expect((await item.boundingBox())!.height, `${nome}: ${await item.innerText()}`).toBeGreaterThanOrEqual(44);
      }
    }
    if (PASTA_DAS_FOTOS) {
      mkdirSync(PASTA_DAS_FOTOS, { recursive: true });
      await alvo.screenshot({ path: path.join(PASTA_DAS_FOTOS, `${nome}-${largura}.png`) });
    }
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}

const colado = (page: Page) => page.evaluate(() => navigator.clipboard.readText());

/** Registra uma venda na tela Vendas; com `codigo`, já no registro. */
async function registrar(page: Page, telefone: string, codigo?: string): Promise<void> {
  await page.goto("/painel/vendas");
  // Antes da hidratação o texto digitado se perde; esta seção só existe depois dela.
  await expect(page.getByRole("region", { name: "Quem é essa pessoa?" })).toBeVisible();
  await page.getByLabel("WhatsApp do cliente").fill(telefone);
  await page.getByRole("button", { name: "Buscar", exact: true }).click();
  if (codigo) {
    await page.locator("#venda-codigo").fill(codigo);
    await expect(page.getByTestId("previa-do-codigo").first()).toContainText(`Veio do anúncio “${ANUNCIO}” (Meta)`);
  }
  await page.getByLabel("Nome do produto").fill("Vestido midi");
  await page.getByLabel("Valor un. (R$)").fill("189,90");
  await page.getByRole("button", { name: /^Registrar venda/ }).click();
  await expect(page.getByTestId("venda-registrada")).toBeVisible();
}

async function vendasNaCampanha(page: Page, quantas: number): Promise<void> {
  await page.goto("/painel/resultados");
  const cortes = page.getByRole("region", { name: "Ver as vendas por" });
  await cortes.getByRole("button", { name: "Campanha" }).click();
  const linha = cortes.getByRole("row").filter({ hasText: CAMPANHA });
  // Visitas, contatos, pedidos e vendido (o Funil arredonda os reais).
  await expect(linha.getByRole("cell")).toHaveText(quantas === 1 ? ["0", "0", "1", /R\$\s190/] : ["0", "0", "2", /R\$\s380/]);
}

test.describe("Anúncio que abre o WhatsApp", () => {
  test.describe.configure({ mode: "serial", timeout: 120_000 });
  test.skip(!TEM_BANCO, "Precisa da service role do banco de teste, dev ou local.");

  test.beforeAll(async () => {
    banco = createClient(URL_SUPABASE, CHAVE_SERVICE_ROLE, { auth: { autoRefreshToken: false, persistSession: false } });
    await semear();
  });

  test.afterAll(async () => {
    const { error } = await banco.from("organizations").delete().eq("id", loja);
    if (error) throw new Error(`limpeza da loja: ${error.message}`);
    if (dona) await banco.auth.admin.deleteUser(dona.userId);
  });

  test("cria o código, liga a uma venda, arquiva e liga a outra", async ({ browser }) => {
    const contexto = await browser.newContext({
      baseURL: BASE_URL, viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1,
      permissions: ["clipboard-read", "clipboard-write"],
    });
    const page = await contexto.newPage();
    await entrar(page, dona, "/painel/resultados/anuncios");
    await page.goto("/painel/resultados/anuncios");
    const secao = cartao(page);
    await expect(secao).toContainText("Nenhum código ainda");
    await expect(secao).toContainText("Só entram na conta as vendas em que quem vende colou o código no pedido.");
    await fotografar(page, secao, "1-vazio");

    await secao.getByRole("button", { name: "Criar código" }).click();
    // Sem anúncio lido da plataforma, só dá para digitar.
    await expect(secao.getByRole("group", { name: "Como informar o anúncio" })).toHaveCount(0);
    await expect(secao.getByLabel("Plataforma")).toHaveValue("meta");
    await secao.getByRole("button", { name: "Criar código" }).click();
    await expect(secao.getByRole("alert").filter({ hasText: "Escreva o nome da campanha." })).toBeVisible();
    await secao.getByLabel("Nome da campanha").fill(CAMPANHA);
    await secao.getByLabel("Nome do anúncio (opcional)").fill(ANUNCIO);
    await fotografar(page, secao, "2-criar");
    await secao.getByRole("button", { name: "Criar código" }).click();

    const criado = secao.getByTestId("codigo-criado");
    await expect(criado).toContainText("criado. Cole a mensagem no anúncio.");
    const codigo = (await criado.getByRole("status").first().innerText()).match(/Código ([0-9A-Z]{5}) criado/)![1];
    const mensagem = `Oi! Vi o anúncio e quero saber mais. (${codigo})`;
    await expect(criado.getByTestId("mensagem-do-anuncio")).toHaveText(mensagem);
    await expect(criado.getByRole("link", { name: /ajuda da Meta/ })).toHaveAttribute("href", "https://www.facebook.com/business/help/687252309996046");
    await criado.getByRole("button", { name: `Copiar a mensagem do código ${codigo}` }).click();
    expect(await colado(page)).toBe(mensagem);
    await secao.getByRole("button", { name: "Copiar lembrete" }).click();
    expect(await colado(page)).toContain("entre parênteses");
    await fotografar(page, secao, "3-criado");

    // "Quem é essa pessoa?": o código de anúncio ainda não é de ninguém.
    await page.goto("/painel/vendas");
    const busca = page.getByRole("region", { name: "Quem é essa pessoa?" });
    await busca.getByLabel("Código ou telefone").fill(codigo);
    await busca.getByRole("button", { name: "Ver" }).click();
    const doAnuncio = busca.getByTestId("cartao-do-anuncio");
    await expect(doAnuncio).toContainText(`Veio do anúncio “${ANUNCIO}” (Meta)`);
    // O servidor corta nome comprido vindo de fora nesta tela: confere o começo.
    await expect(doAnuncio).toContainText(`Campanha: ${CAMPANHA.slice(0, 40)}`);
    await expect(doAnuncio).toContainText("Ainda não abriu nenhuma página");

    // Primeira venda: registrada sem código e ligada depois, pelo botão "Origem".
    await registrar(page, "11900000001");
    await page.goto("/painel/vendas");
    await page.getByRole("button", { name: /^Origem da venda de/ }).click();
    await page.getByLabel("Código da conversa").last().fill(codigo);
    await page.getByRole("button", { name: "Ligar à venda" }).click();
    await expect(page.getByTestId("origem-da-venda")).toContainText(`Veio do anúncio “${ANUNCIO}” (Meta)`);
    await vendasNaCampanha(page, 1);

    await page.goto("/painel/resultados/anuncios");
    const item = secao.getByTestId(`codigo-${codigo}`);
    await expect(item).toContainText(/30 dias:\s*1 venda · R\$\s189,90/);
    await expect(item).toContainText(/90 dias:\s*1 venda · R\$\s189,90/);
    await item.getByRole("button", { name: `Copiar a mensagem com o código ${codigo}` }).click();
    expect(await colado(page)).toBe(mensagem);

    // Editar a mensagem: o código não muda.
    await item.getByRole("button", { name: "Editar" }).click();
    await item.getByLabel(/Mensagem que a cliente/).fill("Quero ver os vestidos!");
    await fotografar(page, secao, "4-editar");
    await item.getByRole("button", { name: "Salvar" }).click();
    await expect(item.getByRole("button", { name: "Editar" })).toBeFocused();
    await item.getByRole("button", { name: `Copiar a mensagem com o código ${codigo}` }).click();
    await expect.poll(() => colado(page)).toBe(`Quero ver os vestidos! (${codigo})`);

    await item.getByRole("button", { name: "Arquivar", exact: true }).click();
    await expect(secao.getByRole("list", { name: "Códigos arquivados" }).getByTestId(`codigo-${codigo}`)).toBeVisible();
    await expect(secao).toContainText("Código arquivado continua valendo");
    await item.locator("summary").click();
    await fotografar(page, secao, "5-arquivado");

    // Segunda venda, com o código arquivado, direto no registro.
    await registrar(page, "11900000002", codigo);
    await vendasNaCampanha(page, 2);
    await page.goto("/painel/resultados/anuncios");
    await expect(item).toContainText(/30 dias:\s*2 vendas · R\$\s379,80/);
    await item.getByRole("button", { name: "Desarquivar" }).click();
    await expect(secao.getByRole("list", { name: "Códigos de anúncio" }).getByTestId(`codigo-${codigo}`)).toBeVisible();
    await semErroDeRuntime(page);
    await contexto.close();
  });

  test("com anúncio já lido da plataforma, escolhe na lista", async ({ browser }) => {
    await inserir("ad_accounts", [{ tenant_id: loja, platform: "meta", account_id: "act_100000000000001", account_name: "Conta Exemplo" }]);
    const entidade = (kind: string, external_id: string, parent_id: string | null, name: string) => ({
      tenant_id: loja, platform: "meta", kind, external_id, parent_id, name, account_id: "act_100000000000001",
    });
    await inserir("ad_entities", [
      entidade("campanha", "100001", null, "Campanha Lida Exemplo"),
      entidade("conjunto", "200001", "100001", "Conjunto Exemplo"),
      entidade("anuncio", "300001", "200001", "Anúncio Lido Exemplo"),
    ]);
    const contexto = await browser.newContext({ baseURL: BASE_URL, viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    const page = await contexto.newPage();
    await entrar(page, dona, "/painel/resultados/anuncios");
    await page.goto("/painel/resultados/anuncios");
    const secao = cartao(page);
    await secao.getByRole("button", { name: "Criar código" }).click();
    const lidos = secao.getByRole("list", { name: "Anúncios já lidos" });
    await secao.getByLabel("Procurar anúncio pelo nome").fill("nada disso");
    await expect(secao.getByText("Nenhum anúncio com esse nome.")).toBeVisible();
    await secao.getByLabel("Procurar anúncio pelo nome").fill("lido");
    await lidos.getByRole("button", { name: /Anúncio Lido Exemplo/ }).click();
    await fotografar(page, secao, "6-escolher");
    await secao.getByRole("button", { name: "Criar código" }).click();
    await expect(secao.getByTestId("codigo-criado")).toBeVisible();
    await expect(secao.getByRole("list", { name: "Códigos de anúncio" }).getByRole("listitem").filter({ hasText: "Campanha Lida Exemplo" })).toContainText(
      "Meta · Conjunto Exemplo · Anúncio Lido Exemplo",
    );
    const { data } = await banco.from("journey_ad_codes").select("ad_id").eq("tenant_id", loja).eq("campaign", "Campanha Lida Exemplo");
    expect(data).toEqual([{ ad_id: "300001" }]);
    await contexto.close();
  });
});

test("loja sem a Jornada não ganha o cartão nem chama a rota dele", async ({ page }) => {
  exigeCredenciais();
  const chamadas: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/jornada/codigos-de-anuncio")) chamadas.push(r.url());
  });
  const status = page.waitForResponse("**/api/jornada/status");
  await page.goto("/painel/resultados/anuncios");
  await status;
  await expect(page.getByText(/Do anúncio à venda|Ainda não chegou nenhum cadastro com origem/).first()).toBeVisible();
  await expect(cartao(page)).toHaveCount(0);
  expect(chamadas).toEqual([]);
});
