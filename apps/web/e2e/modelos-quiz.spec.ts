import { randomInt, randomUUID } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { modeloQuiz } from "../src/lib/modelos/quiz";
import type { ItemDeLista } from "../src/lib/modelos/tipos";
import { ehBancoDeTeste } from "./banco-de-teste";

/**
 * O quiz de verdade, com banco (Jornada, M16): publicar, responder no celular, deixar o WhatsApp, ver o produto indicado
 * e, depois que ele sai do catálogo, a próxima melhor opção. Loja FIXA própria, sem campanha. Dado todo inventado.
 */

const URL_SUPABASE = process.env.E2E_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
const CHAVE_SERVICE_ROLE = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const TEM_BANCO = Boolean(URL_SUPABASE && CHAVE_SERVICE_ROLE) && ehBancoDeTeste(URL_SUPABASE);

const LOJA = "e2e-quiz-fixa";
const ENDERECO = "e2e-quiz";
const PAGINA = `/s/${ENDERECO}/quiz`;
const SKUS = [990001, 990002, 990003] as const;

test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 390, height: 800 } });
test.describe.configure({ mode: "serial" });

let banco: SupabaseClient;
let loja = "";
const numeros: string[] = [];

function ok<T>(r: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (r.error) throw new Error(r.error.message);
  return r.data as NonNullable<T>;
}

async function semear(): Promise<void> {
  const existente = ok(await banco.from("organizations").select("id").eq("slug", LOJA).limit(1));
  loja = existente[0]?.id ?? randomUUID();
  if (!existente[0]) {
    ok(await banco.from("organizations").insert({ id: loja, tenant_id: loja, name: "Loja Exemplo Quiz", slug: LOJA, status: "active" }).select("id"));
  }
  ok(await banco.from("tenant_settings").upsert({ tenant_id: loja, site_enabled: true }, { onConflict: "tenant_id" }).select("tenant_id"));
  ok(
    await banco
      .from("site_settings")
      .upsert({ tenant_id: loja, slug: ENDERECO, brand: { nome: "Loja Exemplo", whatsapp: "21900000000" } }, { onConflict: "tenant_id" })
      .select("tenant_id"),
  );
  ok(
    await banco
      .from("store_products")
      .upsert(
        SKUS.map((sku, i) => ({ tenant_id: loja, sku_id: sku, product_id: sku, name: `Kit Exemplo ${i + 1}`, slug: `kit-exemplo-${i + 1}`, price: (i + 1) * 100, active: true })),
        { onConflict: "tenant_id,sku_id" },
      )
      .select("sku_id"),
  );

  const paginas = ok(await banco.from("site_pages").select("id, rev").eq("tenant_id", loja).eq("path", "/quiz").limit(1));
  const pagina =
    paginas[0] ??
    ok(await banco.from("site_pages").insert({ tenant_id: loja, path: "/quiz", name: "Quiz", model: "quiz", model_version: 1 }).select("id, rev").single());
  const indicados = (modeloQuiz.exemplo.indicados as ItemDeLista[]).map((item, i) => ({ ...item, produto: [String(SKUS[i])] }));
  ok(
    await banco
      .from("site_pages")
      .update({ draft: { ...modeloQuiz.exemplo, indicados }, rev: pagina.rev + 1 })
      .eq("tenant_id", loja)
      .eq("id", pagina.id)
      .select("id"),
  );
  ok(await banco.rpc("site_publish", { p_tenant: loja, p_page: pagina.id, p_rev: pagina.rev + 1, p_por: null }));
}

test.beforeAll(async () => {
  if (!TEM_BANCO) return;
  banco = createClient(URL_SUPABASE, CHAVE_SERVICE_ROLE, { auth: { autoRefreshToken: false, persistSession: false } });
  await semear();
});

test.afterAll(async () => {
  if (!TEM_BANCO || !numeros.length) return;
  ok(await banco.from("site_captures").delete().eq("tenant_id", loja).in("whatsapp", numeros).select("id"));
});

test.beforeEach(() => test.skip(!TEM_BANCO, "precisa do banco de teste (E2E_SUPABASE_URL e a chave service_role)"));

const tela = (page: Page, id: string) => page.locator(`[data-passo="${id}"]`);

/** Anota o que a página manda para a Jornada, sem precisar dela ligada na loja. */
async function espiarJornada(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const guardados = () => JSON.parse(sessionStorage.getItem("e2e_eventos") ?? "[]") as string[];
    (window as unknown as { Girumo: unknown }).Girumo = {
      evento: (nome: string, dados?: { rotulo?: string }) =>
        sessionStorage.setItem("e2e_eventos", JSON.stringify([...guardados(), `${nome}:${dados?.rotulo ?? ""}`])),
    };
  });
}

/** Responde a pergunta `q` com a resposta de posição `i`. */
async function responder(page: Page, q: number, i: number): Promise<void> {
  await tela(page, `p${q}`).locator(`.op[data-i="${i}"]`).click();
}

test("responder tudo no celular: volta uma pergunta, cadastra com as respostas e mostra o produto", async ({ page }) => {
  await espiarJornada(page);
  const erros: string[] = [];
  page.on("console", (m) => m.type() === "error" && erros.push(m.text()));
  expect((await page.goto(PAGINA))?.status()).toBe(200);
  await expect(page.locator(".passo-n")).toHaveText("1 de 9");

  await responder(page, 1, 1);
  await responder(page, 2, 1);
  await page.locator(".voltar").click();
  await expect(tela(page, "p2")).toBeVisible();
  await responder(page, 2, 0);
  await responder(page, 3, 1);
  await responder(page, 4, 0);
  await tela(page, "m4").getByRole("button", { name: "Continuar" }).click();
  await responder(page, 5, 0);
  await responder(page, 6, 1);
  await responder(page, 7, 2);
  await tela(page, "m7").getByRole("button", { name: "Continuar" }).click();
  // De R$ 700 a R$ 1.300: o orçamento deixa indicar até o 2º produto.
  await responder(page, 8, 2);
  await responder(page, 9, 2);
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "90");

  const campo = page.locator("#wpp");
  await campo.fill("119999");
  await page.locator("#btn-zap").click();
  // O exemplo leva o DDD da loja.
  await expect(page.locator("#wpp-msg")).toHaveText("Confira o número: DDD + 9 dígitos, como (21) 99999-9999.");
  await expect(campo).toBeFocused();

  const digitos = `119${String(randomInt(100_000_000)).padStart(8, "0")}`;
  numeros.push(`+55${digitos}`);
  await campo.fill(digitos);
  await page.locator("#btn-zap").click();
  await expect(page.getByRole("heading", { name: "Seu kit é o Kit Exemplo 2" })).toBeVisible();
  expect(page.url()).toContain(PAGINA);

  const linhas = ok(await banco.from("site_captures").select("source, tags, tracked_link_id").eq("tenant_id", loja).eq("whatsapp", `+55${digitos}`));
  expect(linhas).toHaveLength(1);
  expect(linhas[0]).toMatchObject({ source: "pagina", tracked_link_id: null });
  expect(linhas[0].tags).toHaveLength(9);
  expect(linhas[0].tags[0]).toBe("Já revendo, de casa");
  expect(linhas[0].tags[1]).toBe("A cliente pedir um tamanho e eu não ter");

  const eventos = await page.evaluate(() => JSON.parse(sessionStorage.getItem("e2e_eventos") ?? "[]") as string[]);
  expect(eventos).toEqual([...Array.from({ length: 9 }, (_, i) => `clique:pergunta:${i + 1}`), "form:"]);
  expect(erros.filter((e) => /Content Security Policy/i.test(e))).toEqual([]);

  // O produto indicado sai do catálogo: recarregando, entra a próxima melhor opção.
  ok(await banco.from("store_products").update({ active: false }).eq("tenant_id", loja).eq("sku_id", SKUS[1]).select("sku_id"));
  await page.reload();
  await expect(page.getByRole("heading", { name: "Seu kit é o Kit Exemplo 1" })).toBeVisible();
});

test("resposta inventada pelo navegador não vira etiqueta; página de outra loja não grava", async ({ page }) => {
  await page.goto(PAGINA);
  const digitos = `119${String(randomInt(100_000_000)).padStart(8, "0")}`;
  numeros.push(`+55${digitos}`);
  const enviar = (pagina: string) =>
    page.evaluate(
      async ([whatsapp, page_url]) =>
        (
          await fetch("/api/p/site/cadastro", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ whatsapp, page_url, event_id: crypto.randomUUID(), respostas: "Tenho loja\n<b>inventada</b>" }),
          })
        ).status,
      [digitos, pagina],
    );
  expect(await enviar(new URL("/s/loja-que-nao-existe/quiz", page.url()).href)).toBe(404);
  expect(await enviar(page.url())).toBe(200);
  const linhas = ok(await banco.from("site_captures").select("tags").eq("tenant_id", loja).eq("whatsapp", `+55${digitos}`));
  expect(linhas).toEqual([{ tags: ["Tenho loja"] }]);
});

test("sem JavaScript aparece o WhatsApp da loja", async ({ browser }) => {
  const contexto = await browser.newContext({ javaScriptEnabled: false, storageState: { cookies: [], origins: [] } });
  const page = await contexto.newPage();
  await page.goto(PAGINA);
  await expect(page.getByRole("link", { name: "Falar no WhatsApp" })).toHaveAttribute("href", "https://wa.me/5521900000000");
  await contexto.close();
});
