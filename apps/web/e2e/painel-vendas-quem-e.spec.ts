import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";

import { expect, type Page, test } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { ehBancoDeTeste } from "./banco-de-teste";
import { BASE_URL } from "./caminhos";
import { entrar, semErroDeRuntime } from "./sessao-helpers";

/**
 * "Quem é essa pessoa?" e "Para chamar hoje" com banco: a loja daqui tem a Jornada ligada (a de QA não, e não muda), com
 * uma dona e uma vendedora criadas por execução e apagadas no fim. Dados inventados.
 */

const URL_SUPABASE = process.env.E2E_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
const CHAVE_SERVICE_ROLE = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const TEM_BANCO = Boolean(URL_SUPABASE && CHAVE_SERVICE_ROLE) && ehBancoDeTeste(URL_SUPABASE);
/** Só para quem quer as fotos fora do relatório do Playwright. */
const PASTA_DAS_FOTOS = process.env.FOTOS_DIR;
const LARGURAS = [390, 768, 1280];

const RUN = randomBytes(3).toString("hex");
const loja = randomUUID();
const ids = { pessoa: randomUUID(), navegador: randomUUID(), anonima: randomUUID(), cadastro: randomUUID(), fluxo: randomUUID() };
const chave = (inicio: string) => (inicio + "0".repeat(26)).slice(0, 26);
const atras = (minutos: number) => new Date(Date.now() - minutos * 60_000).toISOString();
const DIA = 60 * 24;

type Conta = { email: string; senha: string; userId: string };
let banco: SupabaseClient;
let dona: Conta;
let vendedora: Conta;

async function inserir(tabela: string, linhas: Record<string, unknown>[]): Promise<void> {
  const { error } = await banco.from(tabela).insert(linhas);
  if (error) throw new Error(`${tabela}: ${error.message}`);
}

async function criarConta(papel: "owner" | "seller"): Promise<Conta> {
  const email = `e2e-quem-${papel}-${RUN}@girumo.test`;
  const senha = randomBytes(24).toString("base64url");
  const { data, error } = await banco.auth.admin.createUser({ email, password: senha, email_confirm: true });
  if (error) throw new Error(`createUser: ${error.message}`);
  const userId = data.user.id;
  await inserir("memberships", [{ tenant_id: loja, user_id: userId, role: papel, invited_email: email, accepted_at: new Date().toISOString() }]);
  await inserir("users", [{ tenant_id: loja, auth_user_id: userId, email, name: "Loja Exemplo", metadata: { fixture: true } }]);
  return { email, senha, userId };
}

async function semear(): Promise<void> {
  await inserir("organizations", [{ id: loja, tenant_id: loja, name: "Loja Exemplo Jornada", slug: `loja-exemplo-jornada-${RUN}`, status: "active" }]);
  dona = await criarConta("owner");
  vendedora = await criarConta("seller");
  const { error } = await banco.from("tenant_settings").upsert({ tenant_id: loja, journey_enabled: true }, { onConflict: "tenant_id" });
  if (error) throw new Error(`tenant_settings: ${error.message}`);

  await inserir("journey_people", [{ id: ids.pessoa, tenant_id: loja }]);
  await inserir("journey_keys", [{ tenant_id: loja, kind: "telefone", value: "1100000001", person_id: ids.pessoa, source: "cadastro" }]);
  await inserir("leads", [{ tenant_id: loja, phone: "+5511900000001", name: "Cliente Exemplo", entered_at: atras(DIA * 60) }]);
  const navegador = { tenant_id: loja, consent: "pode", first_seen_at: atras(DIA * 10), last_seen_at: atras(30) };
  await inserir("journey_visitors", [
    { ...navegador, id: ids.navegador, visitor_key: chave("7k3f2"), person_id: ids.pessoa },
    { ...navegador, id: ids.anonima, visitor_key: chave("9n5h4"), person_id: null },
  ]);
  const visita = (visitor_id: string, person_id: string | null, minutos: number, muda: Record<string, unknown>) => ({
    tenant_id: loja, visitor_id, person_id, person_via: person_id ? "cadastro" : null,
    visit_key: chave(`v${randomBytes(6).toString("hex")}`), surface: "site", landing_host: "loja-exemplo.com.br",
    landing_path: "/vestidos", kind: "pago", channel: "Instagram", ad: null, products: [], did: [],
    pages: ["loja-exemplo.com.br/vestidos"], origin: "etiqueta", started_at: atras(minutos), last_at: atras(minutos),
    whatsapp_at: null, ...muda,
  });
  await inserir("journey_visits", [
    visita(ids.navegador, ids.pessoa, DIA * 3, { products: ["Saia longa plissada de festa"], kind: "organico", channel: "Google" }),
    visita(ids.navegador, ids.pessoa, 90, {
      ad: "Vestidos de festa", products: ["Vestido midi"], did: ["produto", "frete", "sacola", "whatsapp"], whatsapp_at: atras(90),
    }),
    visita(ids.anonima, null, 45, { kind: "direto", channel: "Direto", did: ["whatsapp"], whatsapp_at: atras(45) }),
  ]);
  await inserir("journey_sales", [{
    tenant_id: loja, person_id: ids.pessoa, yampi_order_id: `e2e-${RUN}`, status: "paga", sold_at: atras(DIA * 60), value: 189.9,
    items: [{ nome: "Cropped canelado", sku: null, quantidade: 1, preco: 189.9 }],
  }]);
  await inserir("site_captures", [{ id: ids.cadastro, tenant_id: loja, whatsapp: "+5511900000001", event_id: `e2e-${RUN}`, tags: ["vestidos"] }]);
  const roteiro = { v: 1, start: "p1", edges: [], nodes: [
    { id: "p1", type: "pergunta", text: "Qual ocasião?", label: "Ocasião", options: [{ id: "festa", text: "Festa" }] },
  ] };
  await inserir("chat_flows", [{ id: ids.fluxo, tenant_id: loja, public_id: `gw_${randomBytes(8).toString("hex")}`, name: "Chat Exemplo", draft: roteiro }]);
  await inserir("chat_flow_versions", [{ flow_id: ids.fluxo, version: 1, tenant_id: loja, flow: roteiro }]);
  await inserir("chat_sessions", [{ tenant_id: loja, flow_id: ids.fluxo, flow_version: 1, status: "qualificado", capture_id: ids.cadastro, answers: { p1: "festa" } }]);
}

/** Fotos nas três larguras, sem nada cortado para o lado. */
async function fotografar(page: Page, nome: string): Promise<void> {
  for (const largura of LARGURAS) {
    await page.setViewportSize({ width: largura, height: 900 });
    const sobra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(sobra, `${nome}: rolagem lateral em ${largura}px`).toBeLessThanOrEqual(0);
    const foto = await page.screenshot({ fullPage: true, scale: "device" });
    await test.info().attach(`${nome}-${largura}`, { body: foto, contentType: "image/png" });
    if (PASTA_DAS_FOTOS) {
      mkdirSync(PASTA_DAS_FOTOS, { recursive: true });
      await page.screenshot({ fullPage: true, scale: "device", path: path.join(PASTA_DAS_FOTOS, `${nome}-${largura}.png`) });
    }
  }
}

async function alturaDeToque(page: Page): Promise<void> {
  const secoes = [page.getByRole("region", { name: "Quem é essa pessoa?" }), page.getByRole("region", { name: "Para chamar hoje" })];
  for (const secao of secoes) {
    for (const alvo of await secao.locator("button, a, input").all()) {
      expect((await alvo.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
  }
}

test.describe("Vendas: quem é essa pessoa", () => {
  test.describe.configure({ mode: "serial", timeout: 90_000 });
  test.skip(!TEM_BANCO, "Precisa da service role do banco de teste, dev ou local.");

  test.beforeAll(async () => {
    banco = createClient(URL_SUPABASE, CHAVE_SERVICE_ROLE, { auth: { autoRefreshToken: false, persistSession: false } });
    await semear();
  });

  test.afterAll(async () => {
    const { error } = await banco.from("organizations").delete().eq("id", loja);
    if (error) throw new Error(`limpeza da loja: ${error.message}`);
    for (const conta of [dona, vendedora]) if (conta) await banco.auth.admin.deleteUser(conta.userId);
  });

  for (const papel of ["owner", "seller"] as const) {
    test(`${papel}: busca por código e por telefone, e a lista de hoje`, async ({ browser }) => {
      const contexto = await browser.newContext({ baseURL: BASE_URL, viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
      const page = await contexto.newPage();
      const urls: string[] = [];
      page.on("request", (r) => urls.push(r.url()));
      await entrar(page, papel === "owner" ? dona : vendedora, "/painel/vendas");
      await page.goto("/painel/vendas");

      const lista = page.getByRole("region", { name: "Para chamar hoje" });
      const linhas = lista.getByRole("listitem");
      await expect(linhas).toHaveCount(2);
      await expect(linhas.first()).toContainText("7K3F2");
      await expect(linhas.first()).toContainText("Veio do anúncio “Vestidos de festa”");
      await expect(linhas.first()).toContainText("Quente: calculou o frete");
      await expect(linhas.last()).toContainText("9N5H4");
      await expect(lista).not.toContainText(/Cliente Exemplo|90000|sem resposta|lead/i);
      await expect(lista.getByRole("link")).toHaveCount(papel === "owner" ? 1 : 0);

      const busca = page.getByRole("region", { name: "Quem é essa pessoa?" });
      const campo = busca.getByLabel("Código ou telefone");
      const cartao = busca.getByTestId("cartao-da-pessoa");
      const conferirCartao = async () => {
        await expect(cartao).toContainText("Quente: calculou o frete");
        await expect(cartao).toContainText("O que olhou");
        await expect(cartao).toContainText("Vestido midi");
        await expect(cartao).toContainText("Calculou o frete");
        await expect(cartao).toContainText("Ocasião: Festa");
        await expect(cartao).toContainText("Cropped canelado");
        await expect(cartao).not.toContainText("189");
        if (papel === "owner") {
          await expect(cartao).toContainText("Cliente Exemplo");
          await expect(cartao.getByRole("link", { name: "Ver ficha completa" })).toHaveAttribute("href", new RegExp(`pessoa=${ids.pessoa}`));
        } else {
          await expect(cartao).not.toContainText(/Cliente Exemplo|90000-0001/);
          await expect(cartao.getByRole("link")).toHaveCount(0);
        }
      };

      await campo.fill("(7k3f2)");
      await campo.press("Enter");
      await conferirCartao();

      await campo.fill("9N5H4");
      await busca.getByRole("button", { name: "Ver" }).click();
      await expect(cartao).toContainText("Veio direto");
      await expect(cartao).not.toContainText("Cropped canelado");

      await campo.fill("(11) 90000-0099");
      await busca.getByRole("button", { name: "Ver" }).click();
      await expect(busca.getByRole("status")).toHaveText("Não achei ninguém com esse número.");

      await campo.fill("(11) 90000-0001");
      await busca.getByRole("button", { name: "Ver" }).click();
      await conferirCartao();
      // O telefone nunca anda em URL.
      expect(urls.filter((u) => u.includes("90000"))).toEqual([]);
      await expect(page.getByRole("region", { name: "Buscar pelo código" })).toHaveCount(0);
      await semErroDeRuntime(page);

      await page.setViewportSize({ width: 390, height: 844 });
      await alturaDeToque(page);
      await fotografar(page, `quem-e-${papel}`);
      await contexto.close();
    });
  }
});
