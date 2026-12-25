import { randomUUID } from "node:crypto";

import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { modeloAtendimento } from "../src/lib/modelos/atendimento";
import { ehBancoDeTeste } from "./banco-de-teste";
import { BASE_URL } from "./caminhos";

/**
 * A página pronta "Atendimento" com banco: o chat encaixado abre na Girumo só para a loja dona da página (Jornada, M6).
 *
 * Duas lojas FIXAS próprias, cada uma com chat e página; dado todo inventado. Chats:
 * - A: da loja A, usado pela página dela;
 * - B: da loja B, usado pela página dela;
 * - ALHEIO: da loja B, posto numa página da loja A (não pode abrir);
 * - SOLTO: da loja A, em página nenhuma.
 * Nenhum tem site autorizado: o que abrir, abre só por causa da página.
 */

const URL_SUPABASE = process.env.E2E_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
const CHAVE_SERVICE_ROLE = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const TEM_BANCO = Boolean(URL_SUPABASE && CHAVE_SERVICE_ROLE) && ehBancoDeTeste(URL_SUPABASE);

const LOJAS = { a: "e2e-atendimento-a", b: "e2e-atendimento-b" } as const;
const CHATS = {
  a: "gw_e2eatendimentoa1",
  b: "gw_e2eatendimentob1",
  alheio: "gw_e2eatendimentoc1",
  solto: "gw_e2eatendimentod1",
} as const;
const PAGINA_A = `/s/${LOJAS.a}/atendimento`;
const QUADRO = "iframe[data-girumo-chat-quadro]";
const ORIGEM = new URL(BASE_URL).origin;

const ROTEIRO = {
  v: 1,
  start: "p1",
  nodes: [
    {
      id: "p1",
      type: "pergunta",
      text: "Pra que você quer o kit?",
      label: "Pra quê",
      options: [{ id: "revenda", text: "Pra revender" }],
    },
    { id: "w1", type: "campo", field: "whatsapp", text: "Qual o seu WhatsApp?", label: "WhatsApp" },
    { id: "f1", type: "fim", result: "qualificado", name: "Revenda", text: "Já te chamo!", tag: "quente", code: "E2E" },
  ],
  edges: [
    { from: "p1", out: "revenda", to: "w1" },
    { from: "w1", out: "next", to: "f1" },
  ],
};

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: "serial" });

let banco: SupabaseClient;
const lojas = { a: "", b: "" };

function ok<T>(r: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (r.error) throw new Error(r.error.message);
  return r.data as NonNullable<T>;
}

async function semearLoja(slug: string): Promise<string> {
  const existente = ok(await banco.from("organizations").select("id").eq("slug", slug).limit(1));
  const loja = existente[0]?.id ?? randomUUID();
  if (!existente[0]) {
    ok(await banco.from("organizations").insert({ id: loja, tenant_id: loja, name: "Loja Exemplo E2E", slug, status: "active" }).select("id"));
  }
  ok(await banco.from("tenant_settings").upsert({ tenant_id: loja, site_enabled: true, chat_enabled: true }, { onConflict: "tenant_id" }).select("tenant_id"));
  ok(
    await banco
      .from("site_settings")
      .upsert({ tenant_id: loja, slug, brand: { nome: "Loja Exemplo", whatsapp: "11900000001" } }, { onConflict: "tenant_id" })
      .select("tenant_id"),
  );
  return loja;
}

async function semearChat(loja: string, publico: string): Promise<void> {
  const achado = ok(await banco.from("chat_flows").select("id, published_version").eq("tenant_id", loja).eq("public_id", publico).limit(1));
  const chat = achado[0] ?? ok(
    await banco
      .from("chat_flows")
      .insert({ tenant_id: loja, public_id: publico, name: "Chat do atendimento (e2e)", draft: ROTEIRO, settings: { destino: { tipo: "mensagem" } }, allowed_domains: [] })
      .select("id, published_version")
      .single(),
  );
  if (chat.published_version === null) {
    ok(await banco.rpc("chat_publicar", { p_tenant: loja, p_flow: chat.id, p_roteiro: ROTEIRO, p_por: null }));
  }
}

/** Grava o rascunho e publica a página, como a rota de publicar vai fazer. */
async function publicarPagina(loja: string, caminho: string, chat: string): Promise<void> {
  const conteudo = {
    ...modeloAtendimento.exemplo,
    chat,
    video_topo: "https://loja-exemplo.com.br/loja.mp4",
    videos: [{ video: "https://loja-exemplo.com.br/a.mp4", capa: { exemplo: "video.svg", alt: "" }, titulo: "A loja por dentro", texto: "Os kits", duracao: "0:30" }],
  };
  const achada = ok(await banco.from("site_pages").select("id, rev").eq("tenant_id", loja).eq("path", caminho).limit(1));
  const pagina = achada[0] ?? ok(
    await banco
      .from("site_pages")
      .insert({ tenant_id: loja, path: caminho, name: "Atendimento", model: "atendimento", model_version: 1 })
      .select("id, rev")
      .single(),
  );
  ok(await banco.from("site_pages").update({ draft: conteudo, rev: pagina.rev + 1 }).eq("tenant_id", loja).eq("id", pagina.id).select("id"));
  ok(await banco.rpc("site_publish", { p_tenant: loja, p_page: pagina.id, p_rev: pagina.rev + 1, p_por: null }));
  ok(await banco.from("site_pages").update({ status: "no_ar" }).eq("tenant_id", loja).eq("id", pagina.id).select("id"));
}

test.beforeAll(async () => {
  if (!TEM_BANCO) return;
  banco = createClient(URL_SUPABASE, CHAVE_SERVICE_ROLE, { auth: { autoRefreshToken: false, persistSession: false } });
  lojas.a = await semearLoja(LOJAS.a);
  lojas.b = await semearLoja(LOJAS.b);
  await semearChat(lojas.a, CHATS.a);
  await semearChat(lojas.a, CHATS.solto);
  await semearChat(lojas.b, CHATS.b);
  await semearChat(lojas.b, CHATS.alheio);
  await publicarPagina(lojas.a, "/atendimento", CHATS.a);
  await publicarPagina(lojas.a, "/outro", CHATS.alheio);
  await publicarPagina(lojas.b, "/atendimento", CHATS.b);
});

test.afterAll(async () => {
  if (!TEM_BANCO || !lojas.a) return;
  ok(await banco.from("chat_sessions").delete().in("tenant_id", [lojas.a, lojas.b]).select("id"));
});

test.beforeEach(() => test.skip(!TEM_BANCO, "precisa do banco de teste (E2E_SUPABASE_URL e a chave service_role)"));

async function cspDoChat(request: APIRequestContext, chat: string): Promise<string> {
  const r = await request.get(`/chat/${chat}`);
  expect(r.status()).toBe(200);
  return (r.headers()["content-security-policy"] ?? "").split("; ").find((d) => d.startsWith("frame-ancestors ")) ?? "";
}

/** Uma primeira resposta, como a conversa manda de dentro do iframe numa página desta origem. */
async function abrirSessao(request: APIRequestContext, chat: string): Promise<number> {
  const html = await (await request.get(`/chat/${chat}`)).text();
  const dados = JSON.parse(/<script type="application\/json" id="gw-dados">([\s\S]*?)<\/script>/.exec(html)![1]) as { token: string };
  const r = await request.post("/api/chat/sessao", {
    headers: { origin: ORIGEM },
    data: {
      chat,
      token: dados.token,
      escolhas: { p1: "revenda" },
      campos: [],
      origem: { pagina: null, entrada: null, referrer: null, utm: { source: null, medium: null, campaign: null, content: null, term: null }, fbclid: null, gclid: null, fbc: null, fbp: null },
      site: ORIGEM,
    },
  });
  return r.status();
}

test("o frame-ancestors só ganha a própria origem no chat usado por uma página no ar da mesma loja", async ({ request }) => {
  expect(await cspDoChat(request, CHATS.a)).toBe("frame-ancestors 'self'");
  expect(await cspDoChat(request, CHATS.b)).toBe("frame-ancestors 'self'");
  expect(await cspDoChat(request, CHATS.alheio)).toBe("frame-ancestors 'none'");
  expect(await cspDoChat(request, CHATS.solto)).toBe("frame-ancestors 'none'");
  expect(await abrirSessao(request, CHATS.a)).toBe(200);
  expect(await abrirSessao(request, CHATS.alheio)).toBe(403);
  expect(await abrirSessao(request, CHATS.solto)).toBe(403);
});

async function errosDeCsp(page: Page): Promise<string[]> {
  const erros: string[] = [];
  page.on("console", (m) => m.type() === "error" && /Content Security Policy|frame-ancestors/i.test(m.text()) && erros.push(m.text()));
  return erros;
}

for (const largura of [360, 390, 768, 1280]) {
  test(`o chat abre encaixado na página, em ${largura} px, sem corte para os lados`, async ({ page }) => {
    const erros = await errosDeCsp(page);
    await page.setViewportSize({ width: largura, height: 800 });
    expect((await page.goto(PAGINA_A))?.status()).toBe(200);
    const quadro = page.locator(`[data-girumo-chat-inline] ${QUADRO}`);
    await expect(quadro).toHaveCSS("visibility", "visible");
    await expect.poll(async () => (await quadro.boundingBox())?.height ?? 0).toBeGreaterThan(600);
    await expect(page.locator(".at-atende .reserva")).toBeHidden();
    await expect(page.frameLocator(QUADRO).getByRole("button", { name: "Pra revender" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    expect(erros).toEqual([]);
  });
}

test("o botão do produto leva ao chat com o assunto, e a conversa grava a sessão da loja", async ({ page }) => {
  await page.goto(PAGINA_A);
  await expect(page.locator(QUADRO)).toHaveCSS("visibility", "visible");
  await page.getByRole("link", { name: /Kit Menina/ }).click();
  await expect(page).toHaveURL(new RegExp(`${PAGINA_A}$`));
  await page.frameLocator(QUADRO).getByRole("button", { name: "Pra revender" }).click();
  await expect
    .poll(async () => ok(await banco.from("chat_sessions").select("context, embed_origin").eq("tenant_id", lojas.a).eq("context", "Kit Menina")), { timeout: 15_000 })
    .toEqual([{ context: "Kit Menina", embed_origin: ORIGEM }]);
});

test("página da loja A com o chat da loja B: vira botão de WhatsApp, e a loja B abre o dela", async ({ page }) => {
  await page.goto(`/s/${LOJAS.a}/outro`);
  await expect(page.locator(".at-atende .reserva")).toHaveAttribute("href", /^https:\/\/wa\.me\/5511900000001/);
  await expect(page.locator("[data-girumo-chat-inline], " + QUADRO)).toHaveCount(0);
  expect(await page.content()).not.toContain(CHATS.alheio);

  await page.goto(`/s/${LOJAS.b}/atendimento`);
  await expect(page.locator(QUADRO)).toHaveCSS("visibility", "visible");
});

test("o vídeo só carrega no toque; Esc fecha o visor e devolve o foco", async ({ page }) => {
  const pedidos: string[] = [];
  await page.route("https://loja-exemplo.com.br/**", (r) => {
    pedidos.push(r.request().url());
    return r.fulfill({ status: 200, contentType: "video/mp4", body: "" });
  });
  await page.goto(PAGINA_A);
  expect(await page.locator("video, .player-tela iframe").count()).toBe(0);
  expect(pedidos).toEqual([]);

  const capa = page.getByRole("button", { name: "Assistir: A loja por dentro" });
  await capa.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("dialog.player")).toBeVisible();
  await expect(page.locator(".player-tela video")).toHaveAttribute("src", "https://loja-exemplo.com.br/a.mp4");
  await expect(page.locator(".player-tela video")).toHaveAttribute("controlslist", "nodownload noplaybackrate");
  await expect.poll(() => pedidos.length).toBeGreaterThan(0);

  await page.keyboard.press("Escape");
  await expect(page.locator("dialog.player")).toBeHidden();
  await expect(page.locator("video")).toHaveCount(0);
  await expect(capa).toBeFocused();
});

test("página que sai do ar com o chat aberto: a conversa nova é recusada e o chat deixa de poder ser embutido", async ({ page, request }) => {
  await page.goto(PAGINA_A);
  await expect(page.locator(QUADRO)).toHaveCSS("visibility", "visible");
  ok(await banco.from("site_pages").update({ status: "pausada" }).eq("tenant_id", lojas.a).eq("path", "/atendimento").select("id"));

  await page.frameLocator(QUADRO).getByRole("button", { name: "Pra revender" }).click();
  await expect.poll(async () => abrirSessao(request, CHATS.a)).toBe(403);
  expect(await cspDoChat(request, CHATS.a)).toBe("frame-ancestors 'none'");
  const sessoes = ok(await banco.from("chat_sessions").select("id").eq("tenant_id", lojas.a).is("context", null).gt("created_at", new Date(Date.now() - 5_000).toISOString()));
  expect(sessoes.length).toBeLessThanOrEqual(1);
});
