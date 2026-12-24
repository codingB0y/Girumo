// apps/web/e2e/chat-carregador.spec.ts
import { randomInt } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { ehBancoDeTeste } from "./banco-de-teste";
import { BASE_URL } from "./caminhos";

/**
 * Chat do site, carregador (PR 6), sem sessão, contra o banco de teste (dev ou local).
 *
 * Dois sites falsos servidos pelo próprio Playwright (`page.route`, nada sai para a internet):
 * `https://loja-exemplo.com.br` está nos sites autorizados do chat; `https://outro-site.com.br` não está.
 * Os dois colam a mesma linha de instalação, apontando para o servidor do teste.
 *
 * Loja e chat FIXOS (criados no primeiro run, conferidos nos outros), como a loja do rastreio; nunca a loja
 * de QA. As SESSÕES são por run: a UTM leva o carimbo do run, e o afterAll apaga as sessões do chat.
 * Dado todo inventado. O que este arquivo NÃO prova: aparelho de verdade (deep link, teclado, navegador do
 * Instagram) — isso é a prova do PR 10.
 */

const URL_SUPABASE = process.env.E2E_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
const CHAVE_SERVICE_ROLE = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const TEM_BANCO = Boolean(URL_SUPABASE && CHAVE_SERVICE_ROLE);
/** Allowlist, não denylist: ver banco-de-teste.ts. */
const NO_BANCO_DE_TESTE = ehBancoDeTeste(URL_SUPABASE);

const LOJA_SLUG = "e2e-chat-fixa";
const NOME = "Loja Exemplo E2E";
const CHAT = "gw_e2ecarregador001";
const AUTORIZADO = "https://loja-exemplo.com.br";
const FORA = "https://outro-site.com.br";
const RUN = `${Date.now().toString(36)}${randomInt(0, 1_000_000).toString(36)}`;
const QUADRO = "iframe[data-girumo-chat-quadro]";
/** Balão ligado de propósito: o teste não depende do padrão da aparência. */
const APARENCIA = {
  balao: { ligado: true, texto: "Fale com a loja", lado: "direita", abrirSozinhoSeg: null, telaCheiaNoCelular: true },
};
const AJUSTES = { destino: { tipo: "mensagem" } };

const ROTEIRO = {
  v: 1,
  start: "p1",
  nodes: [
    {
      id: "p1",
      type: "pergunta",
      text: "Pra que você quer o kit?",
      label: "Pra quê",
      options: [
        { id: "revenda", text: "Pra revender" },
        { id: "uso", text: "Pra usar" },
      ],
    },
    { id: "w1", type: "campo", field: "whatsapp", text: "Qual o seu WhatsApp?", label: "WhatsApp" },
    { id: "f1", type: "fim", result: "qualificado", name: "Revenda", text: "Já te chamo!", tag: "quente", code: "E2E" },
    { id: "f2", type: "fim", result: "desqualificado", name: "Uso próprio", text: "Obrigado!" },
  ],
  edges: [
    { from: "p1", out: "revenda", to: "w1" },
    { from: "p1", out: "uso", to: "f2" },
    { from: "w1", out: "next", to: "f1" },
  ],
};

/** O HTML mínimo de um site de loja com a linha de instalação e um botão com contexto. */
function siteDaLoja(): string {
  return [
    "<!doctype html><html><head><meta charset=\"utf-8\"><title>Loja Exemplo</title></head><body>",
    "<h1>Kit Verão</h1>",
    "<button type=\"button\" data-girumo-chat-abrir data-girumo-chat-contexto=\"Kit Verão\">Quero o kit</button>",
    `<script async src="${BASE_URL}/chat/w.js" data-girumo-chat="${CHAT}"></script>`,
    "</body></html>",
  ].join("");
}

async function servirSite(page: Page, origem: string): Promise<void> {
  await page.route(`${origem}/**`, (rota) =>
    rota.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: siteDaLoja() }),
  );
}

// O Chromium barra pedido de site público (`https://loja-exemplo.com.br`) para `localhost` (Local Network
// Access): sem esta permissão o `w.js` do servidor do teste nem carrega. Em produção os dois são públicos.
test.use({ storageState: { cookies: [], origins: [] }, permissions: ["local-network-access"] });

test.describe("chat do site: carregador", () => {
  test.skip(!TEM_BANCO || !NO_BANCO_DE_TESTE, "Precisa da service role do banco de teste (dev ou local).");

  let banco: SupabaseClient;
  let lojaId = "";
  let chatId = "";

  async function ok(r: PromiseLike<{ error: { message: string } | null }>): Promise<void> {
    const { error } = await r;
    if (error) throw new Error(error.message);
  }
  async function idDaLoja(): Promise<string> {
    const { data, error } = await banco.from("organizations").select("id").eq("slug", LOJA_SLUG).maybeSingle();
    if (error) throw new Error(`organizations: ${error.message}`);
    return (data as { id: string } | null)?.id ?? "";
  }
  async function chatDaLoja(): Promise<{ id: string; published_version: number | null } | null> {
    const { data, error } = await banco
      .from("chat_flows")
      .select("id, published_version")
      .eq("tenant_id", lojaId)
      .eq("public_id", CHAT)
      .maybeSingle();
    if (error) throw new Error(`chat_flows: ${error.message}`);
    return data as { id: string; published_version: number | null } | null;
  }

  test.beforeAll(async () => {
    banco = createClient(URL_SUPABASE, CHAVE_SERVICE_ROLE, { auth: { autoRefreshToken: false, persistSession: false } });

    lojaId = await idDaLoja();
    if (!lojaId) {
      const { error } = await banco.from("organizations").insert({ name: NOME, slug: LOJA_SLUG });
      if (error && error.code !== "23505") throw new Error(`loja do e2e: ${error.message}`);
      lojaId = await idDaLoja();
      if (!lojaId) throw new Error("loja do e2e não existe depois do insert");
    }
    await ok(banco.from("tenant_settings").upsert({ tenant_id: lojaId, chat_enabled: true }, { onConflict: "tenant_id" }));

    let chat = await chatDaLoja();
    if (!chat) {
      await ok(
        banco.from("chat_flows").insert({
          tenant_id: lojaId,
          public_id: CHAT,
          name: "Chat do carregador (e2e)",
          draft: ROTEIRO,
          appearance: APARENCIA,
          settings: AJUSTES,
          allowed_domains: ["loja-exemplo.com.br"],
        }),
      );
      chat = await chatDaLoja();
      if (!chat) throw new Error("chat do e2e não existe depois do insert");
    }
    chatId = chat.id;
    // Sites e status regravados a cada run: alguém pode ter mexido no chat fixo pelo painel de dev.
    await ok(
      banco
        .from("chat_flows")
        .update({ allowed_domains: ["loja-exemplo.com.br"], appearance: APARENCIA, settings: AJUSTES })
        .eq("tenant_id", lojaId)
        .eq("id", chatId),
    );
    if (chat.published_version === null) {
      await ok(banco.rpc("chat_publicar", { p_tenant: lojaId, p_flow: chatId, p_roteiro: ROTEIRO, p_por: null }));
    } else {
      await ok(banco.from("chat_flows").update({ status: "published" }).eq("tenant_id", lojaId).eq("id", chatId));
    }
  });

  test.afterAll(async () => {
    if (!banco || !lojaId || !chatId) return;
    await ok(banco.from("chat_sessions").delete().eq("tenant_id", lojaId).eq("flow_id", chatId));
  });

  test("site autorizado: o balão aparece, o botão abre com o contexto e a origem chega na sessão", async ({ page }) => {
    await servirSite(page, AUTORIZADO);
    await page.goto(`${AUTORIZADO}/kit?utm_source=e2e-${RUN}&utm_campaign=carregador&fbclid=E2e${RUN}`);

    const quadro = page.locator(QUADRO);
    await expect(quadro).toHaveCount(1);
    // Depois do `pronto` e do `tamanho` do balão.
    await expect(quadro).toHaveCSS("visibility", "visible");
    const balao = await quadro.boundingBox();
    expect(balao && balao.width > 0 && balao.height > 0).toBe(true);
    expect(await page.evaluate(() => typeof (window as unknown as { GirumoChat?: unknown }).GirumoChat)).toBe("object");
    expect(await page.evaluate(() => localStorage.getItem("girumo_chat_origem"))).toContain(`e2e-${RUN}`);

    await page.getByRole("button", { name: "Quero o kit" }).click();
    await expect.poll(async () => (await quadro.boundingBox())?.height ?? 0).toBeGreaterThan(300);

    await page.frameLocator(QUADRO).getByRole("button", { name: "Pra revender" }).click();

    await expect
      .poll(
        async () => {
          const { data, error } = await banco
            .from("chat_sessions")
            .select("status, context, embed_origin, utm_source, utm_campaign, fbclid, fbc, entry_url")
            .eq("tenant_id", lojaId)
            .eq("flow_id", chatId)
            .eq("utm_source", `e2e-${RUN}`);
          if (error) throw new Error(error.message);
          return data ?? [];
        },
        { timeout: 15_000 },
      )
      .toEqual([
        {
          status: "aberta",
          context: "Kit Verão",
          embed_origin: AUTORIZADO,
          utm_source: `e2e-${RUN}`,
          utm_campaign: "carregador",
          fbclid: `E2e${RUN}`,
          fbc: expect.stringMatching(new RegExp(`^fb\\.1\\.\\d+\\.E2e${RUN}$`)),
          // O servidor guarda só origem e caminho (`urlOuNulo` em `lib/chat/api-publica.ts`): os UTMs e o
          // `fbclid` já chegaram nas colunas próprias acima.
          entry_url: `${AUTORIZADO}/kit`,
        },
      ]);
  });

  test("site fora da lista: o navegador barra o iframe e nada aparece", async ({ page }) => {
    const barrado: string[] = [];
    page.on("console", (m) => {
      if (m.text().includes("frame-ancestors")) barrado.push(m.text());
    });
    await servirSite(page, FORA);
    await page.goto(`${FORA}/kit?utm_source=e2e-${RUN}-fora`);

    const quadro = page.locator(QUADRO);
    await expect(quadro).toHaveCount(1);
    await expect(quadro).toHaveCSS("visibility", "hidden");
    const caixa = await quadro.boundingBox();
    expect(caixa === null || (caixa.width === 0 && caixa.height === 0)).toBe(true);
    await expect.poll(() => barrado.length).toBeGreaterThan(0);

    // O botão não mostra nada; depois de `DESISTE_MS` (15 s) o iframe sai da página.
    await page.getByRole("button", { name: "Quero o kit" }).click();
    await expect(quadro).toHaveCSS("visibility", "hidden");
    await expect(quadro).toHaveCount(0, { timeout: 20_000 });

    const { count, error } = await banco
      .from("chat_sessions")
      .select("*", { count: "exact", head: true })
      .eq("tenant_id", lojaId)
      .eq("utm_source", `e2e-${RUN}-fora`);
    if (error) throw new Error(error.message);
    expect(count).toBe(0);
  });

  test("duas linhas de instalação: um chat só", async ({ page }) => {
    await page.route(`${AUTORIZADO}/**`, (rota) =>
      rota.fulfill({
        status: 200,
        contentType: "text/html; charset=utf-8",
        body: siteDaLoja().replace("</body>", `<script async src="${BASE_URL}/chat/w.js" data-girumo-chat="${CHAT}"></script></body>`),
      }),
    );
    await page.goto(`${AUTORIZADO}/`);
    await expect(page.locator(QUADRO)).toHaveCSS("visibility", "visible");
    await expect(page.locator(QUADRO)).toHaveCount(1);
  });
});
