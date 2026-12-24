import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, request as novoRequest, test, type Page } from "@playwright/test";

import { PRONTOS } from "../src/lib/jornada/publicos/regra";
import { ehBancoDeTeste } from "./banco-de-teste";
import { BASE_URL, ESTADO_LOGADO } from "./caminhos";
import { TEM_CREDENCIAIS } from "./sessao-helpers";

/**
 * Resultados › Públicos (Jornada C5), com o app e o banco de verdade na loja de QA: listas, ligar, montar, avisos de venda.
 * O Google conectado é uma linha inventada; só as rotas que falariam com o Google ou a Meta são simuladas. A Jornada da
 * loja de QA é ligada aqui e devolvida no fim. Dado todo inventado.
 */

const URL_SUPABASE = process.env.E2E_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
const CHAVE = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const TEM_BANCO = Boolean(URL_SUPABASE && CHAVE) && ehBancoDeTeste(URL_SUPABASE);
const FOTOS = process.env.E2E_FOTOS ?? "test-results";

test.describe.configure({ mode: "serial" });
test.skip(!TEM_CREDENCIAIS || !TEM_BANCO, "Precisa de E2E_EMAIL e do banco de dev ou local.");

let banco: SupabaseClient;
let loja = "";
let jornadaAntes = false;
let consentimentoAntes: unknown = null;
let criouSite = false;

function ok<T>(onde: string, r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(`${onde}: ${r.error.message}`);
  return r.data;
}

async function lojaDeQa(): Promise<string> {
  const api = await novoRequest.newContext({ baseURL: BASE_URL, storageState: ESTADO_LOGADO });
  try {
    const me = (await (await api.get("/api/auth/me")).json()) as { tenantId?: string | null };
    if (!me.tenantId) throw new Error("o usuário de QA não tem loja");
    return me.tenantId;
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

async function limpar() {
  for (const tabela of ["audience_removals", "audience_members", "audience_syncs", "audiences", "conversion_outbox", "googleads_connections"]) {
    ok(tabela, await banco.from(tabela).delete().eq("tenant_id", loja).select("tenant_id"));
  }
}

test.beforeAll(async () => {
  if (!TEM_CREDENCIAIS || !TEM_BANCO) return;
  banco = createClient(URL_SUPABASE, CHAVE, { auth: { autoRefreshToken: false, persistSession: false } });
  loja = await lojaDeQa();
  const ajustes = ok("tenant_settings", await banco.from("tenant_settings").select("journey_enabled").eq("tenant_id", loja).maybeSingle());
  jornadaAntes = ajustes?.journey_enabled === true;
  ok("ligar", await banco.from("tenant_settings").upsert({ tenant_id: loja, journey_enabled: true }, { onConflict: "tenant_id" }).select("tenant_id"));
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
  ok("jornada", await banco.from("tenant_settings").update({ journey_enabled: jornadaAntes }).eq("tenant_id", loja).select("tenant_id"));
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
  await expect(linha(page, "Já está no grupo")).toContainText("falta conectar a conta de anúncio");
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
  const ligar = folha.getByRole("button", { name: "Ligar a lista" });
  await expect(ligar).toBeDisabled();
  await folha.getByRole("checkbox", { name: /termos do Google/ }).check();
  await folha.getByRole("checkbox", { name: /declara que pode usar/ }).check();
  await ligar.click();
  await expect(folha).toBeHidden();
  const chave = page.getByRole("switch", { name: "Mandar “Já está no grupo” para o Google" });
  await expect(chave).toHaveAttribute("aria-checked", "true");
  await expect(linha(page, "Já está no grupo")).toContainText("vai na próxima rodada");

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
