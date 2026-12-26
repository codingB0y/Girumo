import { expect, test, type Browser, type BrowserContext } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

import { ehBancoDeTeste } from "./banco-de-teste";
import { BASE_URL } from "./caminhos";

/**
 * As páginas de venda gravam a visita, as seções vistas, as dúvidas abertas e os toques. Confere as linhas no
 * banco de teste (dev ou local). O `utm_source` único separa as linhas desta rodada.
 */

/** A home, a `/lp2` e a `/lp3`, com o nome que cada uma dá à primeira seção, ao botão do plano M e ao WhatsApp do fim. */
const PAGINAS = [
  { rota: "/", topo: "heroi", planoM: "planos-recomendado", zap: "rodape" },
  { rota: "/lp2", topo: "topo", planoM: "tamanho-m", zap: "fecho" },
  { rota: "/lp3", topo: "topo", planoM: "tamanho-m", zap: "fecho" },
] as const;

const URL_SUPABASE = process.env.E2E_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
const CHAVE_SERVICE_ROLE = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const PODE = Boolean(CHAVE_SERVICE_ROLE) && ehBancoDeTeste(URL_SUPABASE);

test.use({ storageState: { cookies: [], origins: [] } });

type Linha = {
  event_name: string;
  source_path: string;
  placement: string | null;
  plan: string | null;
  visit_id: string | null;
};

async function linhasDe(origem: string): Promise<Linha[]> {
  const banco = createClient(URL_SUPABASE, CHAVE_SERVICE_ROLE, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data, error } = await banco.from("acquisition_events").select("*").eq("utm_source", origem);
  if (error) throw new Error(error.message);
  return data as Linha[];
}

const nomes = (linhas: Linha[]) => linhas.map((l) => [l.event_name, l.placement].filter(Boolean).join(":")).sort();

/** Navegador de gente: o do robô (`webdriver`, "HeadlessChrome") não conta. */
async function abrir(browser: Browser, gente: boolean): Promise<BrowserContext> {
  const contexto = await browser.newContext({
    baseURL: BASE_URL,
    viewport: { width: 1280, height: 800 },
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
  });
  if (gente) {
    await contexto.addInitScript(() => Object.defineProperty(Navigator.prototype, "webdriver", { get: () => false }));
  }
  // O toque é o que se mede: a navegação para fora não precisa acontecer.
  await contexto.addInitScript(() => document.addEventListener("click", (e) => {
    if ((e.target as Element).closest("a")) e.preventDefault();
  }));
  return contexto;
}

for (const { rota, topo, planoM, zap } of PAGINAS) {
  test(`${rota} grava visita, seções, dúvida e toques, sem nada digitado`, async ({ browser }) => {
    test.skip(!PODE, "Precisa da service role do banco de teste, dev ou local.");
    const origem = `e2e-medicao-${Date.now()}`;
    const contexto = await abrir(browser, true);
    const pagina = await contexto.newPage();

    await pagina.goto(`${rota}?utm_source=${origem}&email=alguem@exemplo.com.br`);
    await expect.poll(async () => nomes(await linhasDe(origem))).toEqual(expect.arrayContaining(["page_view", `section_view:${topo}`]));

    await pagina.locator('[data-secao="planos"]').evaluate((el) => el.scrollIntoView({ block: "start" }));
    await expect.poll(async () => nomes(await linhasDe(origem))).toContain("section_view:planos");

    await pagina.locator(`[data-onde="${planoM}"]`).click();
    // Abrir, fechar e abrir de novo conta uma vez; as que nascem abertas não contam.
    const duvida = pagina.locator("details[data-duvida]:not([open])").first();
    const chave = await duvida.getAttribute("data-duvida");
    const pergunta = pagina.locator(`details[data-duvida="${chave}"] summary`);
    await pergunta.click();
    await pergunta.click();
    await pergunta.click();
    await pagina.locator(`[data-outbound="whatsapp_click"][data-onde="${zap}"]`).click();

    await expect.poll(async () => nomes(await linhasDe(origem))).toEqual(
      expect.arrayContaining([`signup_click:${planoM}`, `whatsapp_click:${zap}`, `faq_open:${chave}`]),
    );
    const linhas = await linhasDe(origem);
    expect(nomes(linhas).filter((n) => n === "page_view")).toHaveLength(1);
    expect(linhas.find((l) => l.placement === planoM)?.plan).toBe("m");
    expect(nomes(linhas).filter((n) => n.startsWith("faq_open:"))).toHaveLength(1);
    expect(new Set(linhas.map((l) => l.visit_id)).size).toBe(1);
    expect(linhas[0].visit_id).toBeTruthy();
    expect(linhas.every((l) => l.source_path === rota)).toBe(true);
    expect(JSON.stringify(linhas)).not.toContain("exemplo.com.br");
    expect(await contexto.cookies()).toEqual(expect.not.arrayContaining([expect.objectContaining({ name: "girumo.visit" })]));
    await contexto.close();
  });
}

test("navegador de robô não grava nada", async ({ browser }) => {
  test.skip(!PODE, "Precisa da service role do banco de teste, dev ou local.");
  const origem = `e2e-robo-${Date.now()}`;
  const contexto = await abrir(browser, false);
  const pagina = await contexto.newPage();
  const enviados: string[] = [];
  pagina.on("request", (r) => {
    if (r.url().includes("/api/track/")) enviados.push(r.url());
  });

  await pagina.goto(`/?utm_source=${origem}`);
  await pagina.locator('[data-outbound="whatsapp_click"][data-onde="rodape"]').click();
  // O tempo de uma seção virar "vista", para provar que nada sai.
  await pagina.waitForTimeout(1500);

  expect(enviados).toEqual([]);
  expect(await linhasDe(origem)).toEqual([]);
  await contexto.close();
});
