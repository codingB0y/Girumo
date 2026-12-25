import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, request as novoRequest, test, type Page } from "@playwright/test";

import { PRONTOS } from "../src/lib/jornada/publicos/regra";
import { ehBancoDeTeste } from "./banco-de-teste";
import { BASE_URL, ESTADO_LOGADO } from "./caminhos";
import { TEM_CREDENCIAIS } from "./sessao-helpers";

/**
 * Resultados › Públicos (Jornada C5), com o app e o banco de verdade na loja de QA: listas, ligar, montar, avisos de venda.
 * O Google e a Meta conectados são linhas inventadas; só as rotas que falariam com eles (ou com a Zernio) são simuladas,
 * no navegador. A Jornada e a liberação da Meta da loja de QA são ligadas aqui e devolvidas no fim. Dado todo inventado.
 */

const URL_SUPABASE = process.env.E2E_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
const CHAVE = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const TEM_BANCO = Boolean(URL_SUPABASE && CHAVE) && ehBancoDeTeste(URL_SUPABASE);
const FOTOS = process.env.E2E_FOTOS ?? "test-results";

test.describe.configure({ mode: "serial" });
test.skip(!TEM_CREDENCIAIS || !TEM_BANCO, "Precisa de E2E_EMAIL e do banco de dev ou local.");

let banco: SupabaseClient;
let loja = "";
let usuario = "";
let jornadaAntes = false;
let metaAntes = false;
const CONTAS = [
  { tenant_id: "", platform: "meta", account_id: "act_e2e_publicos_1", account_name: "Conta Exemplo A" },
  { tenant_id: "", platform: "meta", account_id: "act_e2e_publicos_2", account_name: "Conta Exemplo B" },
];
let consentimentoAntes: unknown = null;
let criouSite = false;

function ok<T>(onde: string, r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(`${onde}: ${r.error.message}`);
  return r.data;
}

async function lojaDeQa(): Promise<{ loja: string; usuario: string }> {
  const api = await novoRequest.newContext({ baseURL: BASE_URL, storageState: ESTADO_LOGADO });
  try {
    const me = (await (await api.get("/api/auth/me")).json()) as { tenantId?: string | null; userId?: string | null };
    if (!me.tenantId || !me.userId) throw new Error("o usuário de QA não tem loja");
    return { loja: me.tenantId, usuario: me.userId };
  } finally {
    await api.dispose();
  }
}

const CONSENTIMENTO = {
  modo: "sem_aviso", versao: 1, texto: null, link: null, sem_visita: true,
  declarado_em: null, declarado_por: null, termos_google_em: null, termos_google_por: null,
};
const consentimento = async (m: object) =>
  ok("consent", await banco.from("journey_sites").update({ consent: { ...CONSENTIMENTO, ...m } }).eq("tenant_id", loja).select("tenant_id"));

/** Quantas cumprem a regra e quantas podem ir, por lista pronta. */
const CONTAGENS: Record<string, [number, number]> = {
  no_grupo: [42, 40], comprou_agora: [5, 0], pagou: [130, 120], acima_de: [0, 0], contato_sem_compra: [8, 8], sacola: [0, 0], sumiu: [3, 3], fora_do_perfil: [0, 0],
};

const liberarMeta = async (meta_ads_enabled: boolean) =>
  ok("meta", await banco.from("tenant_settings").update({ meta_ads_enabled }).eq("tenant_id", loja).select("tenant_id"));

async function limpar() {
  ok("meta_conexao", await banco.from("meta_ads_connections").delete().eq("tenant_id", loja).select("tenant_id"));
  ok("contas", await banco.from("ad_accounts").delete().eq("tenant_id", loja).in("account_id", CONTAS.map((c) => c.account_id)).select("tenant_id"));
  for (const tabela of ["audience_removals", "audience_members", "audience_syncs", "audiences", "conversion_outbox", "googleads_connections"]) {
    ok(tabela, await banco.from(tabela).delete().eq("tenant_id", loja).select("tenant_id"));
  }
}

test.beforeAll(async () => {
  if (!TEM_CREDENCIAIS || !TEM_BANCO) return;
  banco = createClient(URL_SUPABASE, CHAVE, { auth: { autoRefreshToken: false, persistSession: false } });
  ({ loja, usuario } = await lojaDeQa());
  const ajustes = ok("tenant_settings", await banco.from("tenant_settings").select("journey_enabled, meta_ads_enabled").eq("tenant_id", loja).maybeSingle());
  jornadaAntes = ajustes?.journey_enabled === true;
  metaAntes = ajustes?.meta_ads_enabled === true;
  ok("ligar", await banco.from("tenant_settings").upsert({ tenant_id: loja, journey_enabled: true, meta_ads_enabled: false }, { onConflict: "tenant_id" }).select("tenant_id"));
  const site = ok("journey_sites", await banco.from("journey_sites").select("consent").eq("tenant_id", loja).maybeSingle());
  consentimentoAntes = site?.consent ?? null;
  criouSite = !site;
  if (!site) ok("site", await banco.from("journey_sites").insert({ tenant_id: loja, site_key: "gs_e2epublicos00000", consent: CONSENTIMENTO }).select("tenant_id"));
  await consentimento({});
  await limpar();
  ok(
    "listas",
    await banco.from("audiences").insert(
      PRONTOS.map((p) => ({
        tenant_id: loja, preset: p.chave, name: p.nome, rule: p.regra, use: p.uso,
        people_count: CONTAGENS[p.chave][0], allowed_count: CONTAGENS[p.chave][1], counted_at: new Date().toISOString(),
      })),
    ).select("id"),
  );
});

test.afterAll(async () => {
  if (!loja) return;
  await limpar();
  if (criouSite) ok("site", await banco.from("journey_sites").delete().eq("tenant_id", loja).select("tenant_id"));
  else ok("consent", await banco.from("journey_sites").update({ consent: consentimentoAntes }).eq("tenant_id", loja).select("tenant_id"));
  ok("jornada", await banco.from("tenant_settings").update({ journey_enabled: jornadaAntes, meta_ads_enabled: metaAntes }).eq("tenant_id", loja).select("tenant_id"));
});

async function abrir(page: Page, largura = 1280) {
  await page.setViewportSize({ width: largura, height: 900 });
  await page.goto("/painel/resultados/publicos", { waitUntil: "load" });
  // A faixa "Local Dev Mode" só existe fora de produção e cobre botões.
  await page.addStyleTag({ content: '[class*="bg-green-950"] { display: none !important }' });
  await expect(page.getByRole("region", { name: "Públicos prontos" })).toBeVisible();
  await expect(page.getByRole("region", { name: "O que a Girumo avisa para o anúncio" })).toBeVisible();
}

const linha = (page: Page, nome: string) => page.getByRole("row", { name: new RegExp(nome) });
const semRolagem = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test("sem conta conectada: a ordem, as vazias no fim e nenhuma chave", async ({ page }) => {
  await abrir(page);
  await expect(page.getByRole("link", { name: "Públicos", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("O aviso de cookies está desligado", { exact: false })).toBeVisible();

  const nomes = await page.getByRole("region", { name: "Públicos prontos" }).locator("tbody th p:first-child").allInnerTexts();
  expect(nomes.slice(0, 2)).toEqual(["Já está no grupo", "Comprou nos últimos 30 dias"]);
  expect(nomes.slice(-2).sort()).toEqual(["Largou a sacola, 14 dias", "Pedido acima de R$ 500"]);
  expect(nomes).not.toContain("Fora do perfil");
  await expect(linha(page, "Largou a sacola")).toContainText("Ninguém largou a sacola no período.");
  await expect(linha(page, "Já está no grupo")).toContainText("falta conectar o Google Ads");
  await expect(linha(page, "Já está no grupo")).toContainText("Meta não liberada");
  await expect(page.getByText("Os anúncios da Meta não estão liberados para esta loja. Fale com o suporte.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Conectar a Meta|Conectar de novo/ })).toHaveCount(0);
  await expect(linha(page, "Comprou nos últimos 30 dias")).toContainText("falta a loja declarar");
  await expect(page.getByRole("switch")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Conectar o Google Ads" }).first()).toBeVisible();
  await semRolagem(page);

  // A volta da conexão da Meta cai no cartão das listas.
  await page.setViewportSize({ width: 390, height: 600 });
  await page.goto("/painel/resultados/publicos#publicos-meta", { waitUntil: "load" });
  await expect(page.getByRole("heading", { name: "Públicos prontos" })).toBeInViewport();
});

test("ligar pede a confirmação em palavras, grava; desligar também pergunta", async ({ page }) => {
  ok(
    "google",
    await banco.from("googleads_connections").insert({
      tenant_id: loja, status: "ativa", refresh_token_enc: "token-inventado", customer_id: "1234567890",
    }).select("tenant_id"),
  );
  await abrir(page);
  await page.getByRole("button", { name: "Tirar do anúncio" }).first().click();
  const folha = page.getByRole("dialog", { name: "Mandar para o Google" });
  await expect(folha).toContainText("Até 42 pessoas cumprem a regra. Quantas podem ir é contado depois desta declaração.");
  await expect(folha).toContainText("O Google só usa lista com 100 pessoas ou mais");
  await expect(folha).toContainText("aos 43 minutos de cada hora");
  await expect(folha).toContainText("Conta nova ou com pouco gasto só pode observar e excluir.");
  // O texto para a política da loja fica fechado, e abre com a cópia ao lado.
  const daPolitica = folha.getByText("Escolhemos quem vê os anúncios da loja no Google.", { exact: false });
  await expect(daPolitica).toBeHidden();
  await folha.getByText("A política de privacidade da loja precisa contar isto", { exact: false }).click();
  await expect(daPolitica).toBeVisible();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await folha.getByRole("button", { name: "Copiar o texto para a política" }).click();
  await expect(folha.getByRole("button", { name: "Copiar o texto para a política" })).toHaveText("Copiado");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await daPolitica.innerText());
  await page.screenshot({ path: `${FOTOS}/google-folha-politica.png` });
  const ligar = folha.getByRole("button", { name: "Ligar a lista" });
  await expect(ligar).toBeDisabled();
  await folha.getByRole("checkbox", { name: /termos do Google/ }).check();
  await folha.getByRole("checkbox", { name: /declara que pode usar/ }).check();
  await ligar.click();
  await expect(folha).toBeHidden();
  const chave = page.getByRole("switch", { name: "Mandar “Já está no grupo” para o Google" });
  await expect(chave).toHaveAttribute("aria-checked", "true");
  // A contagem gravada é de antes da declaração: não promete a rodada.
  await expect(linha(page, "Já está no grupo")).toContainText("esperando a contagem");

  const gravado = ok("syncs", await banco.from("audience_syncs").select("platform, enabled").eq("tenant_id", loja));
  expect(gravado).toEqual([{ platform: "google", enabled: true }]);
  const site = ok("consent", await banco.from("journey_sites").select("consent").eq("tenant_id", loja).single());
  expect(site!.consent.declarado_em).toBeTruthy();
  expect(site!.consent.termos_google_em).toBeTruthy();

  await chave.click();
  const pergunta = page.getByRole("dialog", { name: "Desligar a lista" });
  await expect(pergunta).toContainText("vence em 180 dias");
  await pergunta.getByRole("button", { name: "Desligar" }).click();
  await expect(chave).toHaveAttribute("aria-checked", "false");
});

test("montar um público: contar, salvar, nome repetido, parar e apagar", async ({ page }) => {
  await abrir(page);
  const abrirFolha = async () => {
    await page.getByRole("button", { name: "Montar um público" }).click();
    return page.getByRole("dialog", { name: "Montar um público" });
  };
  let folha = await abrirFolha();
  await folha.getByLabel("Nome").fill("Sacola de exemplo");
  await folha.getByLabel("Quem entra").selectOption("sacola");
  await folha.getByLabel("Período em dias").fill("7");
  await folha.getByRole("button", { name: "Contar" }).click();
  await expect(folha.getByRole("status").filter({ hasText: "a regra hoje" })).toContainText(/\d+ cumprem? a regra hoje/);
  await folha.getByRole("button", { name: "Salvar" }).click();
  await expect(folha).toBeHidden();
  await expect(linha(page, "Sacola de exemplo")).toContainText("ainda não contada");

  folha = await abrirFolha();
  await folha.getByLabel("Nome").fill("sacola de exemplo");
  await folha.getByRole("button", { name: "Salvar" }).click();
  await expect(folha.getByRole("alert")).toHaveText("Já existe um público com esse nome.");
  await folha.getByRole("button", { name: "Fechar" }).click();

  // Lista ligada: mudar a regra pergunta antes, e apagar manda desligar.
  const criada = ok("lista", await banco.from("audiences").select("id").eq("tenant_id", loja).eq("name", "Sacola de exemplo").single());
  ok("sync", await banco.from("audience_syncs").insert({ tenant_id: loja, audience_id: criada!.id, platform: "google", enabled: true }).select("tenant_id"));
  await abrir(page);
  await page.getByRole("button", { name: "Editar “Sacola de exemplo”" }).click();
  const edicao = page.getByRole("dialog", { name: "Editar público" });
  await edicao.getByLabel("Período em dias").fill("8");
  await edicao.getByRole("button", { name: "Salvar" }).click();
  const pergunta = page.getByRole("dialog", { name: "Mudar a regra" });
  await expect(pergunta).toContainText(/ligada no Google: na próxima rodada entram as pessoas novas .* a regra hoje\./);
  await pergunta.getByRole("button", { name: "Salvar a regra nova" }).click();
  await expect(edicao).toBeHidden();
  await expect(linha(page, "Sacola de exemplo")).toContainText("8 dias");
  await page.getByRole("button", { name: "Apagar “Sacola de exemplo”" }).click();
  await page.getByRole("dialog", { name: "Apagar público" }).getByRole("button", { name: "Apagar" }).click();
  await expect(page.getByText("Desligue a lista antes de apagar.")).toBeVisible();
  ok("sync", await banco.from("audience_syncs").delete().eq("tenant_id", loja).eq("audience_id", criada!.id).select("tenant_id"));
  await abrir(page);

  await page.getByRole("button", { name: "Parar “Sacola de exemplo”" }).click();
  await expect(linha(page, "Sacola de exemplo")).toContainText("parada");
  await page.getByRole("button", { name: "Apagar “Sacola de exemplo”" }).click();
  await page.getByRole("dialog", { name: "Apagar público" }).getByRole("button", { name: "Apagar" }).click();
  await expect(linha(page, "Sacola de exemplo")).toHaveCount(0);
});

test("o que falhou ou foi pulado aparece com o motivo, e o aviso ligado muda a faixa", async ({ page }) => {
  const agora = new Date().toISOString();
  const aviso = (event_key: string, m: object) => ({
    tenant_id: loja, event: "venda", platform: "meta", event_key, occurred_at: agora, value: 199.9, status: "enviado", reason: null, last_error: null, next_at: null, ...m,
  });
  ok(
    "fila",
    await banco.from("conversion_outbox").insert([
      aviso("e2e-publicos-1", {}),
      aviso("e2e-publicos-2", { status: "pulado", reason: "sem_permissao" }),
      aviso("e2e-publicos-3", { platform: "google", status: "falhou", last_error: "google EVENT_TOO_OLD" }),
    ]).select("id"),
  );
  await consentimento({ modo: "aviso", link: "https://loja-exemplo.com.br/privacidade" });
  await abrir(page);
  await expect(page.getByText("De quem visitou o site, só vai quem tocou em Pode.", { exact: false })).toBeVisible();
  await expect(page.getByRole("link", { name: "Ver o aviso de cookies" })).toHaveAttribute("href", "/painel/resultados/rastreamento");
  const avisos = page.getByRole("region", { name: "O que a Girumo avisa para o anúncio" });
  await expect(avisos).toContainText("A pessoa não permitiu.");
  await expect(avisos).toContainText("O Google recusou (google EVENT_TOO_OLD).");
  await expect(avisos.getByRole("row", { name: /Venda paga/ })).toContainText("1 não foram");
  await expect(avisos.getByRole("row", { name: /Pedido aberto/ })).toContainText("não envia");
  await avisos.getByText("Os últimos 3 avisos").click();
  await expect(avisos).toContainText("R$ 199,90");
});

test("escolher para onde vai: ligar só depois do teste, com a confirmação", async ({ page }) => {
  await page.route("**/api/jornada/conversoes/opcoes", (r) =>
    r.fulfill({
      json: {
        pixels: [{ campanhaId: "11111111-1111-4111-8111-111111111111", nome: "Campanha Exemplo", pixelId: "123456789012345", temCodigoDeTeste: false }],
        google: { situacao: "ok", conta: "1234567890", acoes: [{ id: "22", nome: "Compra de exemplo" }] },
      },
    }),
  );
  await page.route("**/api/jornada/conversoes/testar", (r) =>
    r.fulfill({ json: { meta: { ok: true, frase: "A Meta recebeu o teste." }, google: { ok: true, frase: "O Google aceitou o teste." } } }),
  );
  const gravados: unknown[] = [];
  await page.route("**/api/jornada/ajustes", async (r) => {
    if (r.request().method() !== "PATCH") return r.fallback();
    gravados.push(r.request().postDataJSON());
    return r.fulfill({ json: {} });
  });
  await abrir(page);
  await page.getByRole("button", { name: "Escolher para onde vai" }).click();
  const folha = page.getByRole("dialog", { name: "Escolher para onde vai" });
  await folha.getByRole("combobox", { name: "Google", exact: true }).selectOption("conta");
  await folha.getByLabel("Ação de conversão da Venda paga").selectOption("22");
  const ligar = folha.getByRole("button", { name: "Ligar o envio" });
  await folha.getByRole("button", { name: "Testar" }).click();
  await expect(folha.getByRole("alert")).toHaveText("Responda as duas perguntas sobre a Yampi.");
  await folha.getByRole("group", { name: /pixel da Meta/ }).getByLabel("Sim").check();
  await folha.getByRole("group", { name: /Google Ads está configurado/ }).getByLabel("Não").check();
  await expect(ligar).toBeDisabled();
  await folha.getByLabel(/Código de teste/).fill("TEST123");
  await folha.getByRole("button", { name: "Testar" }).click();
  await expect(folha).toContainText("Meta: A Meta recebeu o teste.");
  await expect(ligar).toBeEnabled();
  // Mudou um campo: testa de novo.
  await folha.getByRole("group", { name: /pixel da Meta/ }).getByLabel("Não").check();
  await expect(ligar).toBeDisabled();
  await folha.getByRole("button", { name: "Testar" }).click();
  await ligar.click();
  await expect(folha).toContainText("para o Google, na conta 1234567890");
  expect(gravados).toEqual([]);
  await folha.getByRole("button", { name: "Confirmar e ligar" }).click();
  await expect(folha).toBeHidden();
  expect(gravados).toEqual([
    { conversoes: { yampi_ja_avisa: { meta: false, google: false }, meta_campaign_id: null, google: { account_id: "1234567890", contato_bom: null, venda: "22" } } },
  ]);
});

const celulaDaMeta = (page: Page, nome: string) => linha(page, nome).locator("td").nth(2);
const painelDaMeta = (page: Page) => page.getByRole("group", { name: "Meta", exact: true });
const conexao = async (m: object) =>
  ok("meta_conexao", await banco.from("meta_ads_connections").upsert({ tenant_id: loja, profile_id: "perfil-inventado", status: "ativa", can_write: true, ...m }, { onConflict: "tenant_id" }).select("tenant_id"));
const envioDaMeta = async (m: object) => {
  const lista = ok("lista", await banco.from("audiences").select("id").eq("tenant_id", loja).eq("preset", "no_grupo").single());
  ok("sync", await banco.from("audience_syncs").update(m).eq("tenant_id", loja).eq("audience_id", lista!.id).eq("platform", "meta").select("tenant_id"));
};

test("Meta: conectar uma etapa por vez, voltar da Zernio e escolher a conta", async ({ page }) => {
  await liberarMeta(true);
  const pedidos: unknown[] = [];
  await page.route("**/api/anuncios/meta/conectar", (r) => {
    pedidos.push(r.request().postDataJSON());
    return r.fulfill({ json: { authUrl: `${BASE_URL}/painel/resultados/publicos?meta=erro_cancelado#publicos-meta` } });
  });
  await abrir(page);
  await expect(painelDaMeta(page)).toContainText("Conecte a Meta para mandar seus públicos.");
  await expect(celulaDaMeta(page, "Já está no grupo")).toHaveText("falta conectar a Meta");
  await painelDaMeta(page).getByRole("button", { name: "Conectar a Meta" }).click();
  await expect(painelDaMeta(page).getByRole("status")).toHaveText("Você saiu antes de terminar. Nada mudou.");
  await expect(page).not.toHaveURL(/meta=/);
  await expect(page.getByRole("heading", { name: "Públicos prontos" })).toBeInViewport();
  expect(pedidos).toEqual([{ publicos: true }]);

  await conexao({ can_write: false });
  await abrir(page);
  await expect(painelDaMeta(page)).toContainText("A conexão de hoje só lê o gasto. Conecte de novo para ligar públicos.");
  await expect(painelDaMeta(page).getByRole("button", { name: "Conectar de novo" })).toBeVisible();

  await conexao({ status: "reautorizar" });
  await abrir(page);
  await expect(painelDaMeta(page)).toContainText("A Meta pediu para conectar de novo. O que falta sai sozinho depois disso.");

  await conexao({});
  await abrir(page);
  await expect(painelDaMeta(page)).toContainText("Ainda não vimos nenhuma conta de anúncios nesta conexão.");
  await expect(painelDaMeta(page).getByRole("button", { name: "Conectar de novo" })).toBeVisible();

  ok("contas", await banco.from("ad_accounts").insert(CONTAS.map((c) => ({ ...c, tenant_id: loja }))).select("tenant_id"));
  await abrir(page);
  await expect(painelDaMeta(page)).toContainText("Escolha a conta de anúncios que recebe os públicos.");
  await expect(page.getByRole("switch", { name: /para a Meta/ })).toHaveCount(0);
  await painelDaMeta(page).getByRole("button", { name: "Usar a conta Conta Exemplo A" }).press("Enter");
  await expect(painelDaMeta(page)).toContainText("Os públicos vão para a conta Conta Exemplo A.");
  await expect(page.getByRole("switch", { name: "Mandar “Já está no grupo” para a Meta" })).toBeVisible();
  await expect(painelDaMeta(page).getByText("Os públicos vão para a conta Conta Exemplo A.")).toBeFocused();
});

test("Meta: ligar com os termos, cada situação na célula e os avisos antes de largar a lista", async ({ page }) => {
  await abrir(page);
  const chave = page.getByRole("switch", { name: "Mandar “Já está no grupo” para a Meta" });
  await chave.click();
  const folha = page.getByRole("dialog", { name: "Mandar para a Meta" });
  await expect(folha).toContainText("Vai para a conta de anúncios Conta Exemplo A da Meta.");
  await expect(folha).toContainText("Vamos mandar à Meta até 42 contatos de clientes, embaralhados: ela só reconhece quem já tem conta.");
  await expect(folha).toContainText("Se você desconectar a Meta, a lista fica lá até você apagar.");
  await expect(folha).not.toContainText("observar e excluir");
  await folha.getByText("A política de privacidade da loja precisa contar isto", { exact: false }).click();
  await expect(folha.getByText("Escolhemos quem vê os anúncios da loja no Facebook e no Instagram.", { exact: false })).toBeVisible();
  const ligar = folha.getByRole("button", { name: "Ligar a lista" });
  await expect(ligar).toBeDisabled();
  await folha.getByRole("checkbox", { name: "A loja aceitou os termos de Públicos Personalizados da Meta." }).check();
  // Um teste acima regrava o consentimento sem a declaração: aqui ela vai junto dos termos.
  await folha.getByRole("checkbox", { name: /declara que pode usar/ }).check();
  await page.screenshot({ path: `${FOTOS}/meta-folha-ligar.png` });
  await ligar.click();
  await expect(folha).toBeHidden();
  await expect(chave).toHaveAttribute("aria-checked", "true");
  const site = ok("consent", await banco.from("journey_sites").select("consent").eq("tenant_id", loja).single());
  expect(site!.consent.termos_meta_em).toBeTruthy();

  // Recontada depois da declaração, com menos de 100: não promete a rodada.
  ok("contagem", await banco.from("audiences").update({ counted_at: new Date(Date.now() + 60_000).toISOString() }).eq("tenant_id", loja).eq("preset", "no_grupo").select("id"));
  await abrir(page);
  await expect(celulaDaMeta(page, "Já está no grupo")).toContainText("esperando crescer: faltam 60");

  await envioDaMeta({ status: "erro", last_error: "meta termos" });
  await abrir(page);
  await expect(celulaDaMeta(page, "Já está no grupo")).toContainText("aceite os termos de Públicos Personalizados");
  await expect(celulaDaMeta(page, "Já está no grupo").getByRole("link", { name: /Abrir na Meta/ })).toHaveAttribute(
    "href", "https://business.facebook.com/ads/manage/customaudiences/tos/?act=e2e_publicos_1",
  );

  await envioDaMeta({ status: "pronta", last_error: null, external_id: "lista-inventada", matched_pct: 40 });
  for (const largura of [390, 1280]) {
    await abrir(page, largura);
    await expect(chave).toBeVisible();
    await semRolagem(page);
    await page.screenshot({ path: `${FOTOS}/meta-pronta-${largura}.png`, fullPage: true });
  }
  await expect(celulaDaMeta(page, "Já está no grupo")).toContainText("Atualizado, a Meta reconheceu pelo menos 40%");

  await painelDaMeta(page).getByRole("button", { name: "Trocar de conta" }).click();
  await painelDaMeta(page).getByRole("button", { name: "Usar a conta Conta Exemplo B" }).click();
  const troca = page.getByRole("dialog", { name: "Trocar de conta" });
  await expect(troca).toContainText("As listas que já estão na Meta continuam lá, e não conseguimos mais tirar ninguém delas.");
  await expect(troca).toContainText("1 lista ligada será criada e mandada para a conta Conta Exemplo B na próxima rodada.");
  await troca.getByRole("button", { name: "Cancelar" }).click();
  await expect(painelDaMeta(page)).toContainText("Os públicos vão para a conta Conta Exemplo A.");

  await chave.click();
  const pergunta = page.getByRole("dialog", { name: "Desligar a lista" });
  await expect(pergunta).toContainText("A lista continua na Meta: para apagar, abra Públicos no Gerenciador de Anúncios.");
  await expect(pergunta).not.toContainText("180 dias");
  await pergunta.getByRole("button", { name: "Desligar" }).click();
  await expect(chave).toHaveAttribute("aria-checked", "false");
});

test("Meta: desconectar em Anúncios avisa das listas que ficam lá", async ({ page }) => {
  const escritas: string[] = [];
  await page.route(/\/api\/anuncios\/meta(\?.*)?$/, (r) => {
    if (r.request().method() !== "GET") escritas.push(r.request().method());
    return r.fulfill({ json: { liberada: true, conectada: true, reautorizar: false, contas: [], impostoSugerido: 13.83, campanhas: [], trocados: [] } });
  });
  await page.goto("/painel/resultados/anuncios", { waitUntil: "load" });
  await page.getByRole("button", { name: "Desconectar", exact: true }).click();
  const pergunta = page.getByRole("dialog", { name: "Desconectar a Meta" });
  await expect(pergunta).toContainText("As listas que já estão na Meta continuam lá, e não conseguimos mais tirar ninguém delas.");
  await pergunta.getByRole("button", { name: "Cancelar" }).click();
  expect(escritas).toEqual([]);
});

test("Google: trocar de conta e desconectar, no chat, dizem o que acontece com as listas", async ({ page, request }) => {
  const LISTAS = "As listas de clientes da loja estão na conta 123\u2011456\u20117890.";
  const NAO_SAI = "não conseguimos mais tirar ninguém delas, e cada pessoa só sai em até 180 dias.";
  const conexao = { tenant_id: loja, status: "ativa", refresh_token_enc: "token-inventado", customer_id: "1234567890", customer_name: "Loja Exemplo", connected_by: usuario };
  const gravarConexao = async (m: object) =>
    ok("google", await banco.from("googleads_connections").upsert({ ...conexao, ...m }, { onConflict: "tenant_id" }).select("tenant_id"));
  const daLista = () => banco.from("audience_syncs");
  const antes = ok("chat", await banco.from("tenant_settings").select("chat_enabled").eq("tenant_id", loja).single())?.chat_enabled === true;
  ok("chat", await banco.from("tenant_settings").update({ chat_enabled: true }).eq("tenant_id", loja).select("tenant_id"));
  const noGrupo = ok("lista", await banco.from("audiences").select("id").eq("tenant_id", loja).eq("preset", "no_grupo").single())!.id;
  ok("envio", await daLista().upsert(
    { tenant_id: loja, audience_id: noGrupo, platform: "google", enabled: true, external_id: "77", account_ref: "1234567890", status: "pronta" }, { onConflict: "audience_id,platform" },
  ).select("tenant_id"));
  await gravarConexao({});
  const criado = await request.post("/api/chat-do-site", { data: { modelo: "simples", nome: `E2E listas do Google ${Date.now().toString(36)}` } });
  expect(criado.status()).toBe(201);
  const { id: chat } = (await criado.json()) as { id: string };

  // As duas rotas que falariam com o Google.
  let contas = [{ id: "1234567890", nome: "Loja Exemplo", viaGerente: null }, { id: "0987654321", nome: "Outra Conta", viaGerente: null }];
  const escolhidas: string[] = [];
  await page.route("**/api/integracoes/google-ads/contas", (r) => r.fulfill({ json: { contas, truncado: false } }));
  await page.route("**/api/integracoes/google-ads/conta", (r) => {
    escolhidas.push((r.request().postDataJSON() as { conta: string }).conta);
    return r.fulfill({ status: 502, json: { error: "Conta de exemplo recusada.", code: "google" } });
  });
  const abrirInstalar = async (largura = 1280) => {
    await page.setViewportSize({ width: largura, height: 900 });
    await page.goto(`/painel/chat-do-site/${chat}?aba=instalar`, { waitUntil: "load" });
    await page.addStyleTag({ content: '[class*="bg-green-950"] { display: none !important }' });
  };

  try {
    await abrirInstalar();
    await page.getByRole("button", { name: "Trocar de conta" }).click();
    await expect(page.getByLabel("Qual conta de anúncios é a desta loja?")).toBeVisible();
    await expect(page.getByText(LISTAS, { exact: false })).toContainText(NAO_SAI);
    await page.screenshot({ path: `${FOTOS}/google-trocar-de-conta.png` });
    await page.getByRole("button", { name: "Cancelar" }).click();

    // Login com uma conta só, e as listas em outra: não escolhe sozinho. Na mesma conta, escolhe.
    await gravarConexao({ customer_id: null, customer_name: null });
    contas = [{ id: "0987654321", nome: "Outra Conta", viaGerente: null }];
    await abrirInstalar();
    await expect(page.getByText(LISTAS, { exact: false })).toBeVisible();
    expect(escolhidas).toEqual([]);
    await page.getByRole("button", { name: "Usar esta conta" }).click();
    await expect(page.getByText("Conta de exemplo recusada.")).toBeVisible();
    expect(escolhidas).toEqual(["0987654321"]);
    contas = [{ id: "1234567890", nome: "Loja Exemplo", viaGerente: null }];
    await abrirInstalar();
    await expect.poll(() => escolhidas).toEqual(["0987654321", "1234567890"]);

    await gravarConexao({});
    for (const largura of [390, 1280]) {
      await abrirInstalar(largura);
      await page.getByRole("button", { name: "Desconectar", exact: true }).click();
      const pergunta = page.getByRole("dialog", { name: "Desconectar o Google Ads" });
      await expect(pergunta).toContainText("Os chats desta loja param de avisar o Google Ads. Resultados deixa de ler o gasto, as campanhas e as palavras");
      await expect(pergunta).toContainText(`As listas de clientes que já estão no Google continuam lá: ${NAO_SAI}`);
      await expect(pergunta).toContainText("Se você conectar de novo a mesma conta, elas voltam a ser atualizadas.");
      await semRolagem(page);
      await page.screenshot({ path: `${FOTOS}/google-desconectar-${largura}.png`, animations: "disabled" });
      await pergunta.getByRole("button", { name: largura === 1280 ? "Desconectar" : "Cancelar" }).click();
      await expect(pergunta).toBeHidden();
    }
    // Desconectou de verdade, e a lista continua anotada: é por ela que, na mesma conta, tudo volta.
    await expect.poll(async () => (await banco.from("googleads_connections").select("tenant_id").eq("tenant_id", loja)).data?.length).toBe(0);
    expect(ok("envio", await daLista().select("external_id").eq("tenant_id", loja).eq("audience_id", noGrupo).eq("platform", "google").single())?.external_id).toBe("77");
  } finally {
    await request.delete(`/api/chat-do-site/${chat}`);
    ok("chat", await banco.from("tenant_settings").update({ chat_enabled: antes }).eq("tenant_id", loja).select("tenant_id"));
    await gravarConexao({});
  }
});

test("quem só opera vê tudo, sem chave nem botão", async ({ page }) => {
  for (const rota of ["**/api/jornada/publicos", "**/api/jornada/ajustes"]) {
    await page.route(rota, async (r) => {
      const resposta = await r.fetch();
      return r.fulfill({ response: resposta, json: { ...(await resposta.json()), podeMudar: false } });
    });
  }
  await abrir(page);
  await expect(page.getByText("Só o dono ou a administração pode mudar.", { exact: false })).toBeVisible();
  await expect(linha(page, "Já está no grupo")).toContainText("Desligada");
  await expect(page.getByRole("switch")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Montar um público|Tirar do anúncio|Escolher para onde vai/ })).toHaveCount(0);
});

test("em 390 px vira cartões, sem rolagem lateral; fotos nas três larguras", async ({ page }) => {
  for (const largura of [390, 768, 1280]) {
    await abrir(page, largura);
    await expect(page.getByRole("switch", { name: "Mandar “Já está no grupo” para o Google" })).toBeVisible();
    await semRolagem(page);
    await page.screenshot({ path: `${FOTOS}/publicos-${largura}.png`, fullPage: true });
  }
  await abrir(page, 360);
  await semRolagem(page);
  await page.getByRole("button", { name: "Montar um público" }).click();
  await semRolagem(page);
});
