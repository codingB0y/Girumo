import { createHash, randomInt, randomUUID } from "node:crypto";
import { request as pedirHttp } from "node:http";

import { expect, test, type Browser, type BrowserContext, type Page, type Route } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { caminhoLimpo } from "../src/lib/jornada/caminho";
import { modeloGrupoVip } from "../src/lib/modelos/grupo-vip";
import { opcaoDoSorteio } from "../src/lib/modelos/teste-ab/sorteio";
import { ehBancoDeTeste } from "./banco-de-teste";
import { BASE_URL } from "./caminhos";
import { comFotosDaLoja } from "./modelos-fotos";
import { ESTADO_LOGADO, exigeCredenciais, semErroDeRuntime, TEM_CREDENCIAIS } from "./sessao-helpers";

/**
 * Teste A/B de título e botão (Jornada X4) no app de verdade, com banco.
 *
 * 1. O sorteio no navegador: endereço da Girumo, domínio de links e domínio do site. O navegador visita os hosts como
 *    em produção e o Playwright leva cada pedido ao servidor local; a etiqueta é a de verdade. Loja própria e nova a
 *    cada rodada, para nenhum cache ter lido outra coisa dela.
 * 2. A tela, na loja do usuário de teste: começar, acompanhar, parar escolhendo e voltar pela tela de versões.
 *
 * Tudo inventado; o que o teste cria é apagado no fim.
 */

const URL_SUPABASE = process.env.E2E_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
const CHAVE_SERVICE_ROLE = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const TEM_BANCO = Boolean(URL_SUPABASE && CHAVE_SERVICE_ROLE) && ehBancoDeTeste(URL_SUPABASE);

const SORTE = randomInt(1_000_000);
const GIRUMO = "https://www.girumo.com.br";
const SLUG = `e2e-ab-${SORTE}`;
const SITE = `e2e-ab-${SORTE}.test`;
const LINKS = `links.e2e-ab-${SORTE}.test`;
/** Sem "Headless" no nome: robô não entra no sorteio. */
const NAVEGADOR = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const PUBLICADO = `Coleção Exemplo ${SORTE}`;
const VARIACAO = `Reposição Exemplo ${SORTE}`;
const OPCOES = [PUBLICADO, VARIACAO];
const CHAVE_RE = /^[0-9a-hjkmnp-tv-z]{26}$/;

test.describe.configure({ mode: "serial" });

let banco: SupabaseClient;

function ok<T>(r: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (r.error) throw new Error(r.error.message);
  return r.data as NonNullable<T>;
}

test.beforeAll(() => {
  if (TEM_BANCO) banco = createClient(URL_SUPABASE, CHAVE_SERVICE_ROLE, { auth: { autoRefreshToken: false, persistSession: false } });
});

test.beforeEach(() => {
  test.skip(!TEM_BANCO, "precisa do banco de teste (E2E_SUPABASE_URL e a chave service_role)");
});

// --- O navegador --------------------------------------------------------------------------------

/** O pedido ao servidor local com o host de verdade. `semCookie` = o navegador que joga fora o que o servidor põe. */
async function servirDoLocal(rota: Route, semCookie: boolean): Promise<void> {
  const pedido = rota.request();
  const url = new URL(pedido.url());
  const local = new URL(BASE_URL);
  const cabecalhos = Object.fromEntries(
    Object.entries(await pedido.allHeaders()).filter(([n]) => !n.startsWith(":") && n !== "accept-encoding" && !(semCookie && n === "cookie")),
  );
  await new Promise<void>((pronto) => {
    const saida = pedirHttp(
      { hostname: local.hostname, port: local.port, method: pedido.method(), path: url.pathname + url.search, headers: { ...cabecalhos, host: url.host } },
      (res) => {
        const partes: Buffer[] = [];
        res.on("data", (p: Buffer) => partes.push(p));
        res.on("end", () => {
          const headers: Record<string, string> = {};
          for (const [nome, valor] of Object.entries(res.headers)) {
            if (valor === undefined || /^(content-length|transfer-encoding|connection)$/.test(nome) || (semCookie && nome === "set-cookie")) continue;
            headers[nome] = Array.isArray(valor) ? valor.join("\n") : valor;
          }
          rota.fulfill({ status: res.statusCode ?? 502, headers, body: Buffer.concat(partes) }).then(pronto, () => pronto());
        });
      },
    );
    saida.on("error", () => void rota.abort().then(pronto, () => pronto()));
    saida.end(pedido.postDataBuffer() ?? undefined);
  });
}

type Navegador = { contexto: BrowserContext; page: Page; pedidos: string[] };

async function novoNavegador(browser: Browser, semCookie = false): Promise<Navegador> {
  const contexto = await browser.newContext({ userAgent: NAVEGADOR, storageState: { cookies: [], origins: [] } });
  const pedidos: string[] = [];
  contexto.on("request", (r) => pedidos.push(r.url()));
  await contexto.route("**/*", (rota) => {
    const host = new URL(rota.request().url()).host;
    if (host === "www.girumo.com.br" || host === SITE || host === LINKS) return servirDoLocal(rota, semCookie);
    return rota.fulfill({ status: 200, contentType: "text/javascript", body: "" });
  });
  if (semCookie) {
    // O navegador que bloqueia cookies e armazenamento, como o "bloquear tudo" faz.
    await contexto.addInitScript(() => {
      Object.defineProperty(Document.prototype, "cookie", { configurable: true, get: () => "", set: () => {} });
      Object.defineProperty(window, "localStorage", {
        configurable: true,
        get: () => {
          throw new DOMException("bloqueado", "SecurityError");
        },
      });
    });
  }
  return { contexto, page: await contexto.newPage(), pedidos };
}

const titulo = (page: Page) => page.getByRole("heading", { level: 1 });

// --- 1) O sorteio no navegador ------------------------------------------------------------------

let loja = "";
let paginaPropria = "";
let testeProprio = "";
let marca = "";

async function visitasDe(chave: string): Promise<number> {
  const visitantes = ok(await banco.from("journey_visitors").select("id").eq("tenant_id", loja).eq("visitor_key", chave)) as { id: string }[];
  if (!visitantes[0]) return 0;
  return ok(await banco.from("journey_visits").select("id").eq("tenant_id", loja).eq("visitor_id", visitantes[0].id)).length;
}

const visitantesDaLoja = async (): Promise<number> => ok(await banco.from("journey_visitors").select("id").eq("tenant_id", loja)).length;

test.describe("no navegador", () => {
  test.beforeAll(async () => {
    if (!TEM_BANCO) return;
    loja = randomUUID();
    // `marcaDaLoja`, que mora num módulo de servidor.
    marca = createHash("sha256").update(loja).digest("hex").slice(0, 8);
    ok(await banco.from("organizations").insert({ id: loja, tenant_id: loja, name: "Loja Exemplo AB", slug: SLUG, status: "active" }).select("id"));
    ok(await banco.from("tenant_settings").upsert({ tenant_id: loja, site_enabled: true, journey_enabled: true }, { onConflict: "tenant_id" }).select("tenant_id"));
    ok(await banco.from("journey_sites").insert({ tenant_id: loja, site_key: `gs_e2eab${String(SORTE).padStart(11, "0")}` }).select("tenant_id"));
    ok(await banco.from("site_settings").insert({ tenant_id: loja, slug: SLUG, brand: { nome: "Loja Exemplo" } }).select("tenant_id"));
    ok(
      await banco
        .from("custom_domains")
        .insert([
          { tenant_id: loja, purpose: "site", hostname: SITE, alias_hostname: `www.${SITE}`, status: "active", verification_token: "e2e-ab" },
          { tenant_id: loja, purpose: "links", hostname: LINKS, alias_hostname: null, status: "active", verification_token: "e2e-ab" },
        ])
        .select("id"),
    );
    const pagina = ok(
      await banco
        .from("site_pages")
        .insert({ tenant_id: loja, path: "/vip", name: "Grupo VIP", model: "grupo-vip", model_version: 1, draft: { ...modeloGrupoVip.exemplo, titulo: PUBLICADO } })
        .select("id, rev")
        .single(),
    ) as { id: string; rev: number };
    paginaPropria = pagina.id;
    ok(await banco.rpc("site_publish", { p_tenant: loja, p_page: paginaPropria, p_rev: pagina.rev, p_por: null }));
    testeProprio = ok(
      await banco.rpc("site_test_start", {
        p_tenant: loja,
        p_page: paginaPropria,
        p_field: "titulo",
        p_part: "chamada",
        p_options: OPCOES,
        // Como a rota monta: o mesmo `caminhoLimpo` da visita (número longo no endereço vira ":id").
        p_addresses: [`${GIRUMO}/s/${SLUG}/vip`, `https://${SITE}/vip`, `https://${LINKS}/s/vip`].map((u) => {
          const { host, caminho } = caminhoLimpo(u)!;
          return `${host}${caminho}`;
        }),
        p_por: null,
      }),
    ) as string;
  });

  test.afterAll(async () => {
    if (!loja) return;
    for (const tabela of ["site_pages", "custom_domains", "journey_visits", "journey_visitors", "journey_pages", "journey_sites", "site_settings"]) {
      await banco.from(tabela).delete().eq("tenant_id", loja);
    }
    await banco.from("tenant_settings").update({ journey_enabled: false, site_enabled: false }).eq("tenant_id", loja);
  });

  for (const [onde, url, sufixo] of [
    ["no endereço da Girumo", `${GIRUMO}/s/${SLUG}/vip`, "da loja"],
    ["no domínio do site", `https://${SITE}/vip`, ""],
    ["no domínio de links", `https://${LINKS}/s/vip`, ""],
  ] as const) {
    test(`a primeira visita já vem sorteada e a etiqueta adota a chave, ${onde}`, async ({ browser }) => {
      test.setTimeout(150_000);
      const vistas = new Set<number>();
      // Até ver as duas opções: 2^-12 de chance de 12 chaves caírem na mesma.
      for (let n = 0; n < 12 && vistas.size < 2; n++) {
        const { contexto, page } = await novoNavegador(browser);
        const resposta = await page.goto(url);
        expect(resposta?.status()).toBe(200);
        const nomeDoCookie = sufixo ? `_gj_${marca}` : "_gj";
        const cookie = (await contexto.cookies()).find((c) => c.name === nomeDoCookie);
        expect(cookie?.value, "o servidor pôs a chave").toMatch(CHAVE_RE);
        const chave = cookie!.value;
        const opcao = opcaoDoSorteio(chave, testeProprio, OPCOES.length);
        // Sem piscar: o HTML servido já é o da opção.
        expect(await resposta!.text()).toContain(OPCOES[opcao]);
        expect(await resposta!.text()).not.toContain(OPCOES[1 - opcao]);
        await expect(titulo(page)).toContainText(OPCOES[opcao]);

        // A visita gravada pela etiqueta é da mesma chave, e o armário dela guardou a mesma.
        await expect.poll(() => visitasDe(chave), { message: "visita gravada com a chave do sorteio", timeout: 20_000 }).toBeGreaterThan(0);
        const guardada = await page.evaluate((s) => localStorage.getItem(`girumo_g${s}`), sufixo ? `_${marca}` : "");
        expect(guardada).toBe(chave);
        expect((await contexto.cookies()).filter((c) => c.name === nomeDoCookie).map((c) => c.value)).toEqual([chave]);

        await page.reload();
        await expect(titulo(page)).toContainText(OPCOES[opcao]);
        expect((await contexto.cookies()).find((c) => c.name === nomeDoCookie)?.value).toBe(chave);
        vistas.add(opcao);
        await contexto.close();
      }
      expect([...vistas].sort()).toEqual([0, 1]);
    });
  }

  test("cookie vencido com a chave ainda no localStorage: a chave volta antes de pintar", async ({ browser }) => {
    test.setTimeout(90_000);
    const { contexto, page } = await novoNavegador(browser);
    await page.goto(`${GIRUMO}/s/${SLUG}/vip`);
    const nome = `_gj_${marca}`;
    const doCookie = async () => (await contexto.cookies()).find((c) => c.name === nome)?.value;
    const chave = (await doCookie())!;
    await expect.poll(() => visitasDe(chave), { timeout: 20_000 }).toBeGreaterThan(0);
    const antes = await visitantesDaLoja();
    // O Safari vence o cookie escrito por script antes do `localStorage`. Várias vezes, para a chave sorteada cair nas duas.
    for (let n = 0; n < 4; n++) {
      await contexto.clearCookies();
      await page.goto(`${GIRUMO}/s/${SLUG}/vip`, { waitUntil: "commit" });
      await expect.poll(doCookie, { timeout: 15_000 }).toBe(chave);
      await expect(titulo(page)).toContainText(OPCOES[opcaoDoSorteio(chave, testeProprio, OPCOES.length)]);
      // Tempo de a etiqueta mandar o pacote.
      await page.waitForTimeout(6_000);
    }
    expect(await visitantesDaLoja()).toBe(antes);
    await contexto.close();
  });

  test("quem nega cookie vê sempre a publicada e não é contado", async ({ browser }) => {
    test.setTimeout(90_000);
    const antes = await visitantesDaLoja();
    for (let n = 0; n < 3; n++) {
      const { contexto, page, pedidos } = await novoNavegador(browser, true);
      await page.goto(`${GIRUMO}/s/${SLUG}/vip?utm_source=e2e`);
      await page.waitForURL(/[?&]gsem=1/);
      await expect(titulo(page)).toContainText(PUBLICADO);
      expect(new URL(page.url()).searchParams.get("utm_source")).toBe("e2e");
      // Tempo de sobra para a etiqueta mandar um pacote, se tivesse começado.
      await page.waitForTimeout(7_000);
      await page.goto("about:blank");
      expect(pedidos.filter((u) => u.includes("/api/p/j"))).toEqual([]);
      await contexto.close();
    }
    expect(await visitantesDaLoja()).toBe(antes);
  });

  test("o banco conta quem a etiqueta mediu", async () => {
    const lido = ok(await banco.rpc("site_test_results", { p_tenant: loja, p_test: testeProprio })) as { opcoes: { pessoas: number }[]; fora: number };
    expect(lido.opcoes[0].pessoas).toBeGreaterThan(0);
    expect(lido.opcoes[1].pessoas).toBeGreaterThan(0);
    expect(lido.opcoes[0].pessoas + lido.opcoes[1].pessoas).toBe(await visitantesDaLoja());
    expect(lido.fora).toBe(0);
  });
});

// --- 2) A tela ----------------------------------------------------------------------------------

test.describe("no painel", () => {
  let daQa = "";
  let campanha = "";
  let paginaId = "";
  let antes: { site_enabled: boolean; journey_enabled: boolean } | null = null;
  let tinhaEndereco = false;
  let tinhaJornada = false;
  const visitantes: string[] = [];
  const LINK = `e2e-ab-link-${SORTE}`;

  test.beforeAll(async ({ playwright }, info) => {
    if (!TEM_BANCO || !TEM_CREDENCIAIS) return;
    const api = await playwright.request.newContext({ baseURL: info.project.use.baseURL, storageState: ESTADO_LOGADO });
    const eu = (await (await api.get("/api/auth/me")).json()) as { tenantId?: string };
    expect(eu.tenantId, "loja do usuário de teste").toBeTruthy();
    daQa = eu.tenantId!;
    const ajustes = ok(await banco.from("tenant_settings").select("site_enabled, journey_enabled").eq("tenant_id", daQa).limit(1)) as { site_enabled: boolean; journey_enabled: boolean }[];
    antes = ajustes[0] ?? null;
    ok(await banco.from("tenant_settings").upsert({ tenant_id: daQa, site_enabled: true, journey_enabled: true }, { onConflict: "tenant_id" }).select("tenant_id"));
    tinhaEndereco = ok(await banco.from("site_settings").select("tenant_id").eq("tenant_id", daQa).limit(1)).length > 0;
    tinhaJornada = ok(await banco.from("journey_sites").select("tenant_id").eq("tenant_id", daQa).limit(1)).length > 0;

    campanha = randomUUID();
    ok(await banco.from("campaign_groups").insert({ id: campanha, tenant_id: daQa, name: `Grupo AB ${SORTE}`, slug: LINK, group_ids: [], created_at: "2020-01-01T00:00:00Z" }).select("id"));
    ok(await banco.from("tracked_links").insert({ tenant_id: daQa, campaign_group_id: campanha, slug: LINK, target_url: "https://chat.whatsapp.com/E2ELojaExemplo0010" }).select("id"));
    const draft = comFotosDaLoja({ ...modeloGrupoVip.exemplo, titulo: PUBLICADO, campanha });
    paginaId = (ok(await banco.from("site_pages").insert({ tenant_id: daQa, path: `/ab-${SORTE}`, name: "Página AB", model: "grupo-vip", model_version: 1, draft }).select("id").single()) as { id: string }).id;

    // Publica pela rota, confirmando as promessas que ela pedir.
    const publicar = async (confirmar: string[]) => {
      const { pagina } = (await (await api.get(`/api/site/paginas/${paginaId}`)).json()) as { pagina: { rev: number } };
      return api.post(`/api/site/paginas/${paginaId}/publicar`, { data: { rev: pagina.rev, confirmar } });
    };
    let r = await publicar([]);
    if (r.status() === 422) {
      const { faltas } = (await r.json()) as { faltas: { confirmar?: string }[] };
      r = await publicar(faltas.flatMap((f) => (f.confirmar ? [f.confirmar] : [])));
    }
    expect(r.status(), await r.text()).toBe(200);
    await api.dispose();
  });

  test.afterAll(async () => {
    if (!daQa) return;
    if (visitantes.length) await banco.from("journey_visitors").delete().eq("tenant_id", daQa).in("id", visitantes);
    await banco.from("journey_pages").delete().eq("tenant_id", daQa).like("path", `%/ab-${SORTE}`);
    if (paginaId) await banco.from("site_pages").delete().eq("tenant_id", daQa).eq("id", paginaId);
    await banco.from("tracked_links").delete().eq("tenant_id", daQa).eq("slug", LINK);
    await banco.from("campaign_groups").delete().eq("tenant_id", daQa).eq("id", campanha);
    if (!tinhaEndereco) await banco.from("site_settings").delete().eq("tenant_id", daQa);
    if (!tinhaJornada) await banco.from("journey_sites").delete().eq("tenant_id", daQa);
    await banco
      .from("tenant_settings")
      .update({ site_enabled: antes?.site_enabled ?? false, journey_enabled: antes?.journey_enabled ?? false })
      .eq("tenant_id", daQa);
  });

  test("começar, acompanhar, parar escolhendo e voltar pela tela de versões", async ({ page, browser }) => {
    exigeCredenciais();
    test.setTimeout(120_000);
    const cartao = page.getByRole("region", { name: "Teste A/B" });
    await page.goto(`/painel/pages/site/${paginaId}`);

    await test.step("cria o teste, vendo cada texto na prévia", async () => {
      await cartao.getByRole("button", { name: "Criar teste" }).click({ timeout: 30_000 });
      await cartao.getByLabel("O que testar").selectOption("titulo");
      await cartao.getByLabel("Opção 1", { exact: true }).fill(VARIACAO);
      await cartao.getByRole("button", { name: "Ver na prévia" }).click();
      const previa = cartao.frameLocator("iframe");
      await expect(previa.getByRole("heading", { level: 1 })).toContainText(PUBLICADO);
      await cartao.getByRole("group", { name: "Qual texto ver na prévia" }).getByRole("button", { name: "Opção 1" }).click();
      await expect(previa.getByRole("heading", { level: 1 })).toContainText(VARIACAO);
      await cartao.getByRole("button", { name: "Começar o teste" }).click();
      await expect(cartao.getByText(/^Rodando desde/)).toBeVisible();
      await expect(cartao.getByText("Ainda não dá para dizer. Faltam 200 pessoas.")).toBeVisible();
    });

    await test.step("os números aparecem, com contato ou venda", async () => {
      const [linha] = ok(await banco.from("site_tests").select("id, addresses").eq("tenant_id", daQa).eq("page_id", paginaId)) as { id: string; addresses: string[] }[];
      // Uma visita de cada opção, como a etiqueta grava.
      for (const quer of [0, 1]) {
        let chave = "";
        do chave = Array.from({ length: 26 }, () => "0123456789abcdefghjkmnpqrstvwxyz"[randomInt(32)]).join("");
        while (opcaoDoSorteio(chave, linha.id, 2) !== quer);
        const { id } = ok(await banco.from("journey_visitors").insert({ tenant_id: daQa, visitor_key: chave }).select("id").single()) as { id: string };
        visitantes.push(id);
        const visita = ok(
          await banco
            .from("journey_visits")
            .insert({ tenant_id: daQa, visitor_id: id, visit_key: chave.split("").reverse().join(""), surface: "pagina", origin: "etiqueta", pages: [linha.addresses[0]] })
            .select("id")
            .single(),
        ) as { id: string };
        const barra = linha.addresses[0].indexOf("/");
        ok(
          await banco
            .from("journey_events")
            .insert({
              tenant_id: daQa, visit_id: visita.id, event_key: `e2e-ab-${chave}`, kind: "pagina", at: new Date().toISOString(),
              host: linha.addresses[0].slice(0, barra), path: linha.addresses[0].slice(barra),
            })
            .select("id"),
        );
      }
      await cartao.getByRole("button", { name: "Atualizar números" }).click();
      await expect(cartao.getByText("1 pessoa · 0 com contato ou venda (0%)")).toHaveCount(2);
      await expect(cartao.getByText("Faltam 198 pessoas.", { exact: false })).toBeVisible();
    });

    for (const [largura, altura] of [[390, 844], [768, 1024], [1280, 800]] as const) {
      await page.setViewportSize({ width: largura, height: altura });
      await expect(cartao).toBeVisible();
      await cartao.screenshot({ path: test.info().outputPath(`teste-ab-rodando-${largura}.png`) });
      if (process.env.FOTOS) await cartao.screenshot({ path: `${process.env.FOTOS}/teste-ab-rodando-${largura}.png` });
    }
    await page.setViewportSize({ width: 360, height: 740 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await page.setViewportSize({ width: 1280, height: 800 });

    await test.step("parar escolhendo a opção 1 publica uma versão nova", async () => {
      await cartao.getByRole("radio", { name: `Opção 1: ${VARIACAO}` }).check();
      await cartao.getByRole("button", { name: "Parar o teste" }).click();
      await page.getByRole("dialog", { name: "Parar o teste?" }).getByRole("button", { name: "Parar o teste" }).click();
      await expect(cartao.getByText(/Você parou o teste e escolheu/)).toBeVisible({ timeout: 30_000 });
      if (process.env.FOTOS) await cartao.screenshot({ path: `${process.env.FOTOS}/teste-ab-parado-1280.png` });
    });

    const { slug } = ok(await banco.from("site_settings").select("slug").eq("tenant_id", daQa).single()) as { slug: string };
    const contexto = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const tela = await contexto.newPage();
    for (let n = 0; n < 3; n++) {
      await contexto.clearCookies();
      await tela.goto(`/s/${slug}/ab-${SORTE}`);
      await expect(titulo(tela)).toContainText(VARIACAO);
    }

    await test.step("voltar à versão anterior pela tela de versões", async () => {
      await page.getByRole("button", { name: "Versões", exact: true }).click();
      const versoes = page.getByRole("dialog", { name: "Versões publicadas" });
      await versoes.getByRole("button", { name: "Voltar para a versão 1" }).click();
      await versoes.getByRole("button", { name: "Voltar para esta", exact: true }).click();
      await expect(page.getByRole("dialog", { name: "Sua página está no ar" })).toBeVisible({ timeout: 30_000 });
      await tela.goto(`/s/${slug}/ab-${SORTE}`);
      await expect(titulo(tela)).toContainText(PUBLICADO);
    });
    await contexto.close();
    await semErroDeRuntime(page);
  });

  test("com a Jornada desligada não há botão de teste, e o motivo está escrito", async ({ page }) => {
    exigeCredenciais();
    ok(await banco.from("tenant_settings").update({ journey_enabled: false }).eq("tenant_id", daQa).select("tenant_id"));
    await page.goto(`/painel/pages/site/${paginaId}`);
    const cartao = page.getByRole("region", { name: "Teste A/B" });
    await expect(cartao.getByText(/A Jornada está desligada nesta loja/)).toBeVisible({ timeout: 30_000 });
    await expect(cartao.getByRole("button", { name: /teste/i })).toHaveCount(0);
  });
});
