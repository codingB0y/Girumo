// apps/web/e2e/jornada-etiqueta.spec.ts
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";

import { expect, test, type BrowserContext, type Page } from "@playwright/test";

import { codigoCurto, montarGv } from "../src/lib/jornada/codigo";
import { lerPacote, type Pacote } from "../src/lib/jornada/pacote";

/**
 * Etiqueta da Jornada (`/j/t.js`, e dentro do `/chat/w.js`), no navegador de verdade, sem banco e sem servidor.
 *
 * Tudo é servido pelo próprio Playwright (`context.route`): os sites da loja, a Girumo, a configuração e o coletor, que
 * confere cada corpo com o `lerPacote` do servidor. Nada sai para a internet. Dado todo inventado.
 */

const GIRUMO = "https://www.girumo.com.br";
const LOJA = "https://loja-exemplo.com.br";
const LINKS = "https://links.loja-exemplo.com.br";
const PAGAR = "https://pagar.loja-exemplo.com.br";
const CHAVE = "gs_0123456789abcdef";
const CHAT = "gw_0123456789abcdef";
const MARCA = "abcd1234";
const CONFIG = {
  ligado: true,
  loja: MARCA,
  dominios: ["loja-exemplo.com.br", "www.loja-exemplo.com.br", "links.loja-exemplo.com.br", "www.girumo.com.br"],
  aviso: null,
  forms: [],
  checkout: ["pagar.loja-exemplo.com.br"],
};
const PUBLICO = resolve(__dirname, "../public");
const ANUNCIO = "utm_source=ig&utm_medium=paid&utm_campaign=verao&fbclid=Abc";
const TJS = `<script async src="${GIRUMO}/j/t.js" data-girumo="${CHAVE}"></script>`;
const WJS = `<script async src="${GIRUMO}/chat/w.js" data-girumo-chat="${CHAT}"></script>`;

/** A conversa de mentira: diz `pronto` e guarda cada mensagem que chega. */
const CONVERSA =
  "<!doctype html><script>window.recebidas=[];addEventListener('message',function(e){recebidas.push(e.data)});parent.postMessage({girumoChat:1,tipo:'pronto'},'*')</script>";

type Evento = Pacote["e"][number];

class Cenario {
  pacotes: Pacote[] = [];
  crus: string[] = [];
  /** Pedidos à Girumo, menos os arquivos. */
  pedidos: string[] = [];
  erros: string[] = [];
  config: Record<string, unknown> | number | string = CONFIG;
  configs: Record<string, unknown> = {};
  esperaDaConfig = 0;
  paginas: Record<string, string> = {};

  get eventos(): Evento[] {
    return this.pacotes.flatMap((p) => p.e);
  }
  tipos(): string[] {
    return this.eventos.map((e) => e.t);
  }

  receber(corpo: string): void {
    const lido = lerPacote(corpo);
    if (!lido.ok) this.erros.push(`pacote recusado: ${corpo}`);
    else {
      this.crus.push(corpo);
      this.pacotes.push(lido.pacote);
    }
  }

  async ligar(context: BrowserContext): Promise<void> {
    // O Playwright não vê o `sendBeacon` de página que está saindo, nem o corpo dele no WebKit: o corpo sai por aqui, e
    // cada teste solta a fila antes de navegar. O `sendBeacon` de verdade tem teste próprio, com servidor.
    await context.exposeBinding("__beacon", (_f, corpo: string) => this.receber(corpo));
    await context.addInitScript(() => {
      if (location.hostname === "localhost") return;
      const w = window as unknown as { __beacon(c: string): Promise<void> };
      Object.defineProperty(navigator, "sendBeacon", {
        configurable: true,
        writable: true,
        value: (_u: string, corpo: string) => {
          void w.__beacon(corpo);
          return true;
        },
      });
    });
    context.on("page", (p) => this.vigiar(p));
    await context.route("**/*", async (rota) => {
      const pedido = rota.request();
      const u = new URL(pedido.url());
      if (u.hostname === "localhost") return rota.continue();
      if (u.origin === GIRUMO || u.pathname === "/j/t.js" || u.pathname === "/j/a.js" || u.pathname.startsWith("/api/p/j")) {
        if (u.pathname === "/j/t.js" || u.pathname === "/j/a.js" || u.pathname === "/chat/w.js") {
          return rota.fulfill({ contentType: "application/javascript", body: readFileSync(PUBLICO + u.pathname, "utf8") });
        }
        if (u.pathname.startsWith("/api/")) this.pedidos.push(`${pedido.method()} ${u.pathname}`);
        if (u.pathname.startsWith("/api/p/j/c/")) {
          if (this.esperaDaConfig) await new Promise((r) => setTimeout(r, this.esperaDaConfig));
          const c = this.configs[u.pathname.slice("/api/p/j/c/".length)] ?? this.config;
          return rota
            .fulfill({
              status: typeof c === "number" ? c : 200,
              contentType: "application/json",
              headers: { "access-control-allow-origin": "*" },
              body: typeof c === "string" ? c : JSON.stringify(c),
            })
            .catch(() => undefined);
        }
        if (u.pathname === "/api/p/j") {
          this.receber(pedido.postData() ?? "");
          return rota.fulfill({ status: 204 });
        }
        if (u.pathname === `/chat/${CHAT}`) return rota.fulfill({ contentType: "text/html", body: CONVERSA });
      }
      const corpo = this.paginas[u.origin + u.pathname] ?? "<!doctype html><title>Loja Exemplo</title><h1>Chegou</h1>";
      return rota.fulfill({ contentType: "text/html; charset=utf-8", body: corpo });
    });
  }

  vigiar(page: Page): void {
    page.on("pageerror", (e) => this.erros.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") this.erros.push(m.text());
    });
  }

  por(endereco: string, corpo: string, etiqueta = TJS): void {
    this.paginas[endereco] = `<!doctype html><html><head><meta charset="utf-8"><title>Loja Exemplo</title></head><body>${corpo}${etiqueta}</body></html>`;
  }
}

/** Manda o que está na fila, como ao sair da página. */
const soltar = (page: Page) => page.evaluate(() => void window.dispatchEvent(new Event("pagehide")));
const visita = (page: Page) => page.evaluate(() => (window as unknown as { Girumo?: { visita(): string } }).Girumo?.visita() ?? "");
const ligada = (page: Page) => expect.poll(() => visita(page)).not.toBe("");
/** Clica sem sair da página, para ler o `href` que o navegador usaria. */
async function hrefNoToque(page: Page, seletor: string): Promise<string> {
  await page.evaluate(() => {
    const w = window as unknown as { __href: string };
    w.__href = "";
    // Bolha na janela: depois de todo script da página. Só o teste segura o clique.
    window.addEventListener("click", (e) => {
      const a = (e.target as Element).closest("a");
      e.preventDefault();
      setTimeout(() => (w.__href = a ? a.href : ""), 0);
    }, { once: true });
  });
  await page.locator(seletor).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __href: string }).__href)).not.toBe("");
  return page.evaluate(() => (window as unknown as { __href: string }).__href);
}

test.use({ storageState: { cookies: [], origins: [] } });

let c: Cenario;
test.beforeEach(async ({ context }) => {
  c = new Cenario();
  await c.ligar(context);
});
test.afterEach(() => {
  expect(c.erros).toEqual([]);
});

for (const [nome, config] of [
  ["desligada", { ligado: false }],
  ["com erro na configuração", 500],
  ["com configuração torta", "<html>"],
] as const) {
  test(`loja ${nome}: nenhum pedido além da configuração e nada gravado`, async ({ page, context }) => {
    c.config = config as Record<string, unknown>;
    c.por(`${LOJA}/kit`, `<a id="zap" href="https://wa.me/5511900000000?text=Oi">Chamar</a><button id="b">Ver</button>`);
    await page.goto(`${LOJA}/kit?${ANUNCIO}&gv=${montarGv("7k3f2abcdefghjkmnpqrstvwxy", "8m4g3abcdefghjkmnpqrstvwxy", MARCA, new Date())}`);
    await expect.poll(() => c.pedidos).toEqual([`GET /api/p/j/c/${CHAVE}`]);
    await page.waitForTimeout(200);
    await page.locator("#b").click();
    expect(await hrefNoToque(page, "#zap")).toBe("https://wa.me/5511900000000?text=Oi");
    await page.evaluate(() => history.pushState({}, "", "/outra"));
    await soltar(page);
    expect(await visita(page)).toBe("");
    expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
    expect(await context.cookies()).toEqual([]);
    expect(c.pedidos).toEqual([`GET /api/p/j/c/${CHAVE}`]);
    // Um 500 é erro do servidor, e o navegador o escreve no console sozinho.
    c.erros = c.erros.filter((e) => !e.includes("500"));
  });
}

test("página, troca de endereço e cada clique: um evento cada, sem valor de campo", async ({ page }) => {
  c.por(
    `${LOJA}/kit`,
    `<a id="menu" href="#tabela">  Ver
       tabela </a>
     <a id="zap" href="https://wa.me/5511900000000">Chamar</a>
     <a id="grupo" href="https://chat.whatsapp.com/ABCDEFGHIJ">Entrar</a>
     <a id="pagar" href="${PAGAR}/r/ABC123DEF4">Comprar</a>
     <button id="sacola" data-sku="SKU-9"><span>Adicionar à sacola</span></button>
     <button id="frete">Calcular frete</button>
     <button id="abre">Chame no WhatsApp</button>
     <div id="medida" data-girumo-evento="produto" data-girumo-produto="KIT-1">Kit</div>
     <iframe name="saida"></iframe><form id="f" action="/obrigada" target="saida"><input name="nome" id="nome"><input type="submit" id="enviar" value="segredo-do-botao"></form>`,
  );
  await page.goto(`${LOJA}/kit?email=ana@exemplo.com`);
  await ligada(page);
  await page.evaluate(() => window.addEventListener("click", (e) => { if ((e.target as Element).closest("a")) e.preventDefault(); }));
  for (const id of ["menu", "zap", "grupo", "pagar", "sacola", "frete", "abre", "medida"]) await page.locator(`#${id}`).click();
  await page.evaluate(() => {
    history.pushState({}, "", "/kit?cor=azul");
    history.pushState({}, "", "/kit/tabela");
    history.replaceState({}, "", "/kit/tabela#fim");
  });
  await page.locator("#nome").fill("Maria Segredo");
  await page.locator("#enviar").click();
  await expect.poll(() => page.frame("saida")?.url()).toContain("/obrigada?nome=Maria");
  await soltar(page);
  await expect.poll(() => c.tipos()).toContain("form");
  const vistos = c.eventos.map((e) => [e.t, e.l ?? "", e.r ?? "", e.p].join("|"));
  expect(vistos).toEqual([
    "pagina|||/kit",
    "produto||KIT-1|/kit",
    "clique|Ver tabela||/kit",
    "whatsapp|Chamar|KIT-1|/kit",
    "grupo|Entrar||/kit",
    "checkout|Comprar|KIT-1|/kit",
    "sacola|Adicionar à sacola|SKU-9|/kit",
    "frete|Calcular frete|KIT-1|/kit",
    "whatsapp|Chame no WhatsApp|KIT-1|/kit",
    "produto|Kit|KIT-1|/kit",
    "pagina|||/kit/tabela",
    "form_inicio|||/kit/tabela",
    "clique|||/kit/tabela",
    "form|||/kit/tabela",
  ]);
  for (const cru of c.crus) for (const proibido of ["Segredo", "segredo", "ana@"]) expect(cru).not.toContain(proibido);
  // A entrada foi uma vez só, e o pacote diz de que chave é.
  expect(c.pacotes.filter((p) => p.o)).toHaveLength(1);
  expect(c.pacotes[0]).toMatchObject({ k: CHAVE, c: 0, o: { w: "site", h: "loja-exemplo.com.br", p: "/kit" } });
});

test("o tipo do clique é o do destino final, e o que abre o chat não é WhatsApp", async ({ page }) => {
  c.por(
    `${LOJA}/`,
    `<a id="troca" href="/carrinho">Fechar pedido</a>
     <a id="presa" href="/carrinho">Fechar</a>
     <a id="chat" data-girumo-chat-abrir href="https://wa.me/5511900000000">Chame no WhatsApp</a>
     <script>
       addEventListener("click", function (e) { e.preventDefault(); });
       document.getElementById("troca").onclick = function () { this.href = "${PAGAR}/r/ABC123DEF4:2"; };
       document.getElementById("presa").onclick = function (e) { this.href = "${PAGAR}/r/ABC123DEF4"; e.preventDefault(); e.stopPropagation(); };
     </script>`,
  );
  await page.goto(`${LOJA}/`);
  await ligada(page);
  for (const id of ["troca", "presa", "chat"]) await page.locator(`#${id}`).click();
  await soltar(page);
  await expect.poll(() => c.tipos()).toEqual(["pagina", "checkout", "checkout", "clique"]);
});

test("produto que o site desenha depois do carregamento", async ({ page }) => {
  c.por(`${LOJA}/`, `<script>setTimeout(function () { document.body.insertAdjacentHTML("beforeend", '<div data-sku="SKU-7">Kit</div>'); }, 300)</script>`);
  await page.goto(`${LOJA}/`);
  await ligada(page);
  await page.waitForTimeout(1500);
  await soltar(page);
  await expect.poll(() => c.eventos.map((e) => [e.t, e.r])).toEqual([["pagina", undefined], ["produto", "SKU-7"]]);
});

test("vídeo: 3 segundos, metade e fim, uma vez cada; vídeo de fundo não conta", async ({ page }) => {
  c.por(`${LOJA}/video`, `<video id="v"></video><video id="fundo" autoplay muted loop></video>`);
  await page.goto(`${LOJA}/video`);
  await ligada(page);
  await page.evaluate(() => {
    for (const id of ["fundo", "v"]) {
      const v = document.getElementById(id) as HTMLVideoElement;
      let t = 0;
      Object.defineProperty(v, "duration", { get: () => 20 });
      Object.defineProperty(v, "currentTime", { get: () => t });
      for (t of [1, 3.2, 5, 10.1, 15]) v.dispatchEvent(new Event("timeupdate"));
      v.dispatchEvent(new Event("ended"));
      v.dispatchEvent(new Event("ended"));
    }
  });
  await soltar(page);
  await expect.poll(() => c.eventos.filter((e) => e.t === "video").map((e) => e.l)).toEqual(["3s", "50%", "fim"]);
});

test("o link do WhatsApp ganha o código e abre normalmente", async ({ page }) => {
  c.por(
    `${LOJA}/`,
    `<a id="sem" href="https://wa.me/5511900000000">A</a><a id="cat" href="https://wa.me/5511900000000?text=Oi!%20(CAT)">B</a>`,
  );
  await page.goto(`${LOJA}/`);
  await ligada(page);
  const codigo = codigoCurto(await visita(page));
  const texto = (href: string) => new URL(href).searchParams.get("text");
  expect(texto(await hrefNoToque(page, "#cat"))).toBe(`Oi! (CAT·${codigo})`);
  await page.locator("#sem").click();
  await page.waitForURL("https://wa.me/**");
  expect(texto(page.url())).toBe(`Olá! (${codigo})`);
});

test("Yampi: o script da loja reescreve o href no mesmo toque, antes ou depois da etiqueta", async ({ page }) => {
  const novo = `${PAGAR}/r/ABC123DEF4:2,ZYX987WVU6:1?metadata[ref]=a&utm_source=x`;
  c.paginas[`${LOJA}/`] = `<!doctype html><script>
      addEventListener("click", function (e) { if (e.target.id === "antes") e.target.href = "${novo}"; }, true);
      addEventListener("pointerdown", function (e) { if (e.target.id === "dedo") setTimeout(function () { e.target.href = "${novo}"; }); });
    </script><a id="antes" href="#">A</a> <a id="depois" href="#">B</a> <a id="preso" href="${PAGAR}/r/ABC123DEF4">C</a> <a id="dedo" href="#">D</a>
    <script>
      document.getElementById("depois").addEventListener("click", function () { this.href = "${novo}"; });
      document.getElementById("preso").addEventListener("click", function (e) { this.href = "${novo}"; e.stopPropagation(); });
    </script>${TJS}`;
  await page.goto(`${LOJA}/`);
  await ligada(page);
  const g = (await visita(page)).split(".")[0];
  for (const id of ["antes", "depois", "dedo"]) {
    expect(await hrefNoToque(page, `#${id}`), id).toBe(`${novo}&metadata[gj]=${g}`);
  }
  // Este segura a bolha: o clique vai até o pagamento.
  await page.locator("#preso").click();
  await page.waitForURL(`${PAGAR}/**`);
  expect(page.url()).toBe(`${novo}&metadata[gj]=${g}`);
});

test("o envio do formulário segue sem esperar o coletor, e o `sendBeacon` de verdade chega na saída", async ({ page, context }) => {
  // Aqui a rede é a de verdade.
  await context.unrouteAll();
  const recebidos: { corpo: string; tipo?: string }[] = [];
  const servidor = createServer((req, res) => {
    if (req.url === "/j/t.js") return res.setHeader("content-type", "application/javascript").end(readFileSync(`${PUBLICO}/j/t.js`));
    if (req.url?.startsWith("/api/p/j/c/")) return res.setHeader("content-type", "application/json").end(JSON.stringify(CONFIG));
    if (req.method === "POST" && req.url === "/api/p/j") {
      let corpo = "";
      req.on("data", (d) => (corpo += d));
      req.on("end", () => {
        recebidos.push({ corpo, tipo: req.headers["content-type"] });
        // Sem resposta: coletor travado não segura a página.
      });
      return;
    }
    res.setHeader("content-type", "text/html").end(`<form action="/obrigada"><input name="nome" id="nome"><button id="ir">Enviar</button></form><script async src="/j/t.js" data-girumo="${CHAVE}"></script>`);
  });
  await new Promise<void>((pronto) => servidor.listen(0, "localhost", pronto));
  try {
    await page.goto(`http://localhost:${(servidor.address() as AddressInfo).port}/kit`);
    await ligada(page);
    await page.locator("#nome").fill("Ana");
    await page.locator("#ir").click();
    await page.waitForURL("**/obrigada?nome=Ana");
    const corpos = () => recebidos.map((r) => r.corpo).join();
    await expect.poll(corpos).toContain('"t":"form"');
    expect(recebidos[0].tipo).toMatch(/^text\/plain/);
    for (const r of recebidos) c.receber(r.corpo);
    expect(c.eventos.map((e) => [e.t, e.p])).toEqual(["pagina", "form_inicio", "clique", "form"].map((t) => [t, "/kit"]));
    expect(corpos()).not.toContain("Ana");
  } finally {
    servidor.closeAllConnections();
    servidor.close();
  }
});

test("gv: o da loja vale por 2 minutos e some da URL sem recarregar; o de outra loja é jogado fora", async ({ page }) => {
  const g = "7k3f2abcdefghjkmnpqrstvwxy";
  const s = "8m4g3abcdefghjkmnpqrstvwxy";
  c.por(`${LINKS}/a`, "<h1>A</h1>");
  const agora = Date.now();
  await page.goto(`${LINKS}/a?q=a+b&gv=${montarGv(g, s, MARCA, new Date(agora))}&z=1#fim`);
  await ligada(page);
  expect(await visita(page)).toBe(`${g}.${s}`);
  expect(page.url()).toBe(`${LINKS}/a?q=a+b&z=1#fim`);
  expect(await page.evaluate(() => performance.getEntriesByType("navigation").length)).toBe(1);

  const outro = "9n5h4abcdefghjkmnpqrstvwxy";
  for (const ruim of [montarGv(outro, s, "ffffffff", new Date(agora)), montarGv(outro, s, MARCA, new Date(agora - 5 * 60_000))]) {
    await page.goto(`${LINKS}/a?x=1&gv=${ruim}`);
    await ligada(page);
    expect(page.url()).toBe(`${LINKS}/a?x=1`);
    expect(await visita(page)).toBe(`${g}.${s}`);
  }
  // Um `gv` que é da loja fica onde está.
  await page.goto(`${LINKS}/a?gv=5`);
  await ligada(page);
  expect(page.url()).toBe(`${LINKS}/a?gv=5`);
});

test("troca de domínio: o outro endereço da loja continua a mesma visita", async ({ page, context }) => {
  c.config = { ...CONFIG, dominios: [...CONFIG.dominios, "catalogo-exemplo.com.br"] };
  c.por(`${LOJA}/`, `<a id="ir" href="https://catalogo-exemplo.com.br/?gv_da_loja=1">Catálogo</a>`);
  c.por("https://catalogo-exemplo.com.br/", "<h1>Catálogo</h1>");
  await page.goto(`${LOJA}/?${ANUNCIO}`);
  await ligada(page);
  const antes = await visita(page);
  await soltar(page);
  await page.locator("#ir").click();
  await page.waitForURL("https://catalogo-exemplo.com.br/**");
  await ligada(page);
  expect(await visita(page)).toBe(antes);
  expect(page.url()).toBe("https://catalogo-exemplo.com.br/?gv_da_loja=1");
  // No domínio-pai, para os endereços de baixo e para o servidor da loja.
  const cookies = await context.cookies(LOJA);
  expect(cookies.map((k) => [k.name, k.domain, k.secure, k.sameSite]).sort()).toEqual([
    ["_gj", ".loja-exemplo.com.br", true, "Lax"],
    ["_gjv", ".loja-exemplo.com.br", true, "Lax"],
  ]);
  // A origem é a da primeira página.
  await soltar(page);
  await expect.poll(() => c.pacotes.length).toBeGreaterThan(1);
  expect(c.pacotes.filter((p) => p.o).map((p) => p.o?.u?.s)).toEqual(["ig"]);
});

test("link de dentro não muda a origem: o do chat, em aba nova, e o da bio", async ({ page, context }) => {
  c.por(`${LOJA}/`, `<a id="chat" target="_blank" rel="noopener noreferrer" href="/tabela?utm_source=chat-girumo&utm_campaign=chat">Tabela</a>`);
  c.por(`${LOJA}/tabela`, "<h1>Tabela</h1>");
  await page.goto(`${LOJA}/?${ANUNCIO}`, { referer: "https://l.instagram.com/" });
  await ligada(page);
  const antes = await visita(page);
  const [aba] = await Promise.all([context.waitForEvent("page"), page.locator("#chat").click()]);
  await ligada(aba);
  expect(await visita(aba)).toBe(antes);
  await soltar(aba);
  await aba.reload();
  await ligada(aba);
  expect(await visita(aba)).toBe(antes);

  // Da bio, com UTM no botão.
  await soltar(aba);
  await aba.goto(`${LOJA}/tabela?utm_source=bio-loja`, { referer: `${GIRUMO}/` });
  await ligada(aba);
  expect(await visita(aba)).toBe(antes);
  await soltar(page);
  await soltar(aba);
  await expect.poll(() => c.eventos.filter((e) => e.p === "/tabela" && e.t === "pagina").length).toBe(3);
  // As duas abas podem mandar a entrada: tem de ser a mesma.
  expect([...new Set(c.pacotes.filter((p) => p.o).map((p) => p.o?.u?.s))]).toEqual(["ig"]);

  // De fora, com outra campanha, é outra visita da mesma pessoa.
  await aba.goto(`${LOJA}/tabela?utm_source=google&gclid=G1`, { referer: "https://www.google.com/" });
  await ligada(aba);
  const depois = await visita(aba);
  expect(depois).not.toBe(antes);
  expect(depois.split(".")[0]).toBe(antes.split(".")[0]);
});

test("30 minutos parada: a visita nova nasce direto, na mesma página", async ({ page }) => {
  await page.clock.install();
  c.por(`${LOJA}/`, `<button id="b">Ver</button>`);
  await page.goto(`${LOJA}/?${ANUNCIO}`);
  await ligada(page);
  const antes = await visita(page);
  await soltar(page);
  await page.context().clearCookies({ name: "_gjv" });
  await page.clock.fastForward("31:00");
  await page.locator("#b").click();
  const depois = await visita(page);
  expect(depois).not.toBe(antes);
  await soltar(page);
  await expect.poll(() => c.pacotes.length).toBe(2);
  expect(c.pacotes[1]).toMatchObject({ s: depois.split(".")[1], o: { w: "site", h: "loja-exemplo.com.br", p: "/" } });
  expect(c.pacotes[1].o?.u).toBeUndefined();
});

test("no host da Girumo, duas lojas no mesmo navegador não se misturam", async ({ page, context }) => {
  const outra = "gs_fedcba9876543210";
  c.configs[outra] = { ...CONFIG, loja: "99990000" };
  const zap = `<a id="zap" href="https://wa.me/5511900000000">Chamar</a>`;
  c.por(`${GIRUMO}/p/a`, zap, `<script async src="/j/t.js" data-girumo="${CHAVE}"></script>`);
  c.por(`${GIRUMO}/p/b`, zap, `<script async src="/j/t.js" data-girumo="${outra}"></script>`);
  const vistos: string[] = [];
  const codigos: string[] = [];
  for (const p of ["a", "b", "a"]) {
    await page.goto(`${GIRUMO}/p/${p}`);
    await ligada(page);
    vistos.push(await visita(page));
    codigos.push(new URL(await hrefNoToque(page, "#zap")).searchParams.get("text")!);
    await soltar(page);
  }
  expect(vistos[2]).toBe(vistos[0]);
  expect(vistos[1].split(".")).not.toContain(vistos[0].split(".")[0]);
  expect(codigos[1]).not.toBe(codigos[0]);
  expect((await context.cookies()).map((k) => k.name).sort()).toEqual([`_gj_${MARCA}`, "_gj_99990000", `_gjv_${MARCA}`, "_gjv_99990000"].sort());
  expect(await page.evaluate(() => Object.keys(localStorage).sort())).toEqual(
    [`girumo_g_${MARCA}`, "girumo_g_99990000", `girumo_v_${MARCA}`, "girumo_v_99990000"].sort(),
  );
  await expect.poll(() => c.tipos().filter((t) => t === "pagina").length).toBe(3);
  expect(c.pacotes.filter((p) => p.o).map((p) => [p.k, p.o?.w])).toEqual([[CHAVE, "pagina"], [outra, "pagina"]]);
  // Cada pacote leva a chave da loja da página.
  for (const p of c.pacotes) expect(p.g).toBe((p.k === CHAVE ? vistos[0] : vistos[1]).split(".")[0]);
});

test("site hostil: sem armazenamento, sem cookie, sem sendBeacon e com os protótipos mexidos", async ({ page }) => {
  await page.addInitScript(() => {
    const nega = { get: () => { throw new Error("negado"); }, set: () => { throw new Error("negado"); }, configurable: true };
    Object.defineProperty(window, "localStorage", nega);
    Object.defineProperty(window, "sessionStorage", nega);
    Object.defineProperty(Document.prototype, "cookie", nega);
    Object.defineProperty(navigator, "sendBeacon", { value: undefined, configurable: true });
    const o = Object.prototype as unknown as Record<string, unknown>;
    o.cada = function () { return this; };
    o.extend = 1;
    (Array.prototype as unknown as Record<string, unknown>).toJSON = function () { return "estragado"; };
    Object.freeze(history);
  });
  c.por(`${LOJA}/`, `<button id="b">Ver</button><a id="zap" href="https://wa.me/5511900000000">Chamar</a><form id="f"><input name="getAttribute"><input name="closest" id="i"></form>`);
  await page.goto(`${LOJA}/`);
  await ligada(page);
  await page.locator("#b").click();
  // Pela página: com estes nomes de campo, nem o Playwright consegue ler o formulário.
  await page.evaluate(() => document.getElementById("i")!.dispatchEvent(new Event("input", { bubbles: true })));
  expect(await hrefNoToque(page, "#zap")).toContain("text=Ol%C3%A1!%20(");
  await soltar(page);
  await expect.poll(() => c.tipos()).toEqual(["pagina", "clique", "form_inicio", "whatsapp"]);
});

test("GPC ligado manda `só medir`, e a resposta do aviso vai no pacote", async ({ page, context }) => {
  c.config = { ...CONFIG, aviso: { versao: 4, texto: "Aviso", link: null } };
  c.por(`${LOJA}/`, `<button id="b">Ver</button>`);
  await page.goto(`${LOJA}/`);
  await ligada(page);
  await page.evaluate(() => (window as unknown as { Girumo: { consentimento(v: string): void } }).Girumo.consentimento("pode"));
  await soltar(page);
  await expect.poll(() => c.pacotes.length).toBe(1);
  expect(c.pacotes[0]).toMatchObject({ c: 1, cv: 4 });
  // Com a hora em que respondeu, em segundos; ela ainda não vai no pacote.
  const guardada = await page.evaluate(() => localStorage.getItem("girumo_c") ?? "");
  expect(guardada).toMatch(/^1\.4\.[0-9a-z]{6}$/);
  expect(Math.abs(parseInt(guardada.split(".")[2], 36) - Date.now() / 1000)).toBeLessThan(60);
  expect((await context.cookies(LOJA)).find((k) => k.name === "_gjc")?.value).toBe(guardada);
  // A resposta que chega com a fila vazia também vai: repete o último evento, que não conta de novo.
  await page.evaluate(() => (window as unknown as { Girumo: { consentimento(v: string): void } }).Girumo.consentimento("so_medir"));
  await soltar(page);
  await expect.poll(() => c.pacotes.length).toBe(2);
  expect(c.pacotes[1]).toMatchObject({ c: 2, cv: 4, e: [{ i: c.pacotes[0].e[0].i }] });

  await context.clearCookies();
  await page.addInitScript(() => Object.defineProperty(navigator, "globalPrivacyControl", { value: true, configurable: true }));
  await page.evaluate(() => localStorage.clear());
  await page.goto(`${LOJA}/`);
  await ligada(page);
  await soltar(page);
  await expect.poll(() => c.pacotes.length).toBe(3);
  expect(c.pacotes[2].c).toBe(2);
});

test("o aviso abre para quem não respondeu, cabe em 360 px e dá lugar ao botão de preferências", async ({ page, context }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  // O Chromium sem tela se diz `HeadlessChrome`, que a etiqueta trata como robô.
  await page.addInitScript(() => Object.defineProperty(navigator, "userAgent", { value: "Mozilla/5.0 Chrome/129.0 Mobile Safari/537.36" }));
  c.config = { ...CONFIG, aviso: { versao: 4, texto: "Esta loja anota as páginas que você abre.", link: "https://loja-exemplo.com.br/privacidade" } };
  c.por(`${LOJA}/`, "<h1>Loja</h1>");
  await page.goto(`${LOJA}/`);

  const barra = page.getByRole("region", { name: "Aviso de cookies" });
  await expect(barra).toBeVisible();
  const botoes = [barra.getByRole("button", { name: "Pode" }), barra.getByRole("button", { name: "Só medir a visita" })];
  const [pode, soMedir] = await Promise.all(botoes.map(async (b) => (await b.boundingBox())!));
  expect([Math.round(pode.width), Math.round(pode.height)]).toEqual([Math.round(soMedir.width), Math.round(soMedir.height)]);
  expect(pode.height).toBeGreaterThanOrEqual(44);
  expect(soMedir.x + soMedir.width).toBeLessThanOrEqual(360);
  // A barra empurra a página em vez de cobrir o começo dela.
  expect((await page.locator("h1").boundingBox())!.y).toBeGreaterThanOrEqual((await barra.boundingBox())!.height);

  await botoes[0].click();
  await expect(barra).toHaveCount(0);
  expect((await context.cookies(LOJA)).find((k) => k.name === "_gjc")?.value).toMatch(/^1\.4\./);
  await page.getByRole("button", { name: "Preferências de cookies" }).click();
  await expect(barra).toBeVisible();
  await page.getByRole("button", { name: "Pode" }).press("Escape");
  await expect(barra).toHaveCount(0);
});

test("quem disse `só medir` não volta a `pode`: nem pela outra aba, nem no outro domínio da loja", async ({ page, context }) => {
  c.config = { ...CONFIG, dominios: [...CONFIG.dominios, "catalogo-exemplo.com.br"], aviso: { versao: 4, texto: "Aviso", link: null } };
  const outro = "https://catalogo-exemplo.com.br/";
  c.por(`${LOJA}/`, `<button id="b">Ver</button><a id="ir" href="${outro}">Catálogo</a>`);
  c.por(outro, "<h1>Catálogo</h1>");
  const dizer = (p: Page, v: string) =>
    p.evaluate((r) => (window as unknown as { Girumo: { consentimento(v: string): void } }).Girumo.consentimento(r), v);
  await page.goto(outro);
  await ligada(page);
  await dizer(page, "pode");
  await soltar(page);

  await page.goto(`${LOJA}/`);
  await ligada(page);
  await dizer(page, "pode");
  const aba = await context.newPage();
  await aba.goto(`${LOJA}/`);
  await ligada(aba);
  await dizer(aba, "so_medir");
  await page.locator("#b").click();
  await soltar(page);
  await expect.poll(() => c.pacotes.filter((p) => p.e.some((e) => e.t === "clique")).map((p) => p.c)).toEqual([2]);

  await page.locator("#ir").click();
  await page.waitForURL(`${outro}**`);
  await ligada(page);
  const g = (await visita(page)).split(".")[0];
  await soltar(page);
  await expect.poll(() => c.pacotes.filter((p) => p.g === g && p.e.some((e) => e.h === "catalogo-exemplo.com.br")).map((p) => p.c)).toEqual([0]);
});

test("o `pode` de um visitante não passa para o que chegou por `gv`, nem no endereço ao lado nem na aba aberta", async ({ page, context }) => {
  c.config = { ...CONFIG, aviso: { versao: 4, texto: "Aviso", link: null } };
  c.por(`${LOJA}/`, `<button id="b">Ver</button>`);
  c.por(`${LINKS}/`, "<h1>Links</h1>");
  const [g2, s2] = ["9n5h4abcdefghjkmnpqrstvwxy", "8m4g3abcdefghjkmnpqrstvwxy"];
  await page.goto(`${LOJA}/`);
  await ligada(page);
  await page.evaluate(() => (window as unknown as { Girumo: { consentimento(v: string): void } }).Girumo.consentimento("pode"));
  await soltar(page);
  const aba = await context.newPage();
  await aba.goto(`${LINKS}/?gv=${montarGv(g2, s2, MARCA, new Date())}`);
  await ligada(aba);
  await page.locator("#b").click();
  await soltar(page);
  await aba.goto(`${LOJA}/`);
  await ligada(aba);
  await soltar(aba);
  const deles = () => c.pacotes.filter((p) => p.g === g2 && p.e.some((e) => e.h === "loja-exemplo.com.br"));
  await expect.poll(() => deles().length).toBe(2);
  expect(deles().map((p) => p.c)).toEqual([0, 0]);
});

test("a recusa dita em outro endereço da loja dura mais que o cookie", async ({ page, context }) => {
  c.config = { ...CONFIG, aviso: { versao: 4, texto: "Aviso", link: null } };
  c.por(`${LOJA}/`, "<h1>Loja</h1>");
  c.por(`${LINKS}/`, "<h1>Links</h1>");
  for (const [endereco, v] of [[LOJA, "pode"], [LINKS, "so_medir"], [LOJA, ""]]) {
    await page.goto(`${endereco}/`);
    await ligada(page);
    if (v) await page.evaluate((r) => (window as unknown as { Girumo: { consentimento(v: string): void } }).Girumo.consentimento(r), v);
    await page.waitForTimeout(1100);
  }
  await context.clearCookies({ name: "_gjc" });
  await page.goto(`${LOJA}/`);
  await ligada(page);
  expect(await visita(page)).toMatch(/\.2$/);
});

test("site que troca de endereço no próprio clique: o clique fica na página em que foi dado", async ({ page }) => {
  c.por(
    `${LOJA}/lista`,
    `<a id="ir" href="/produto/x">Ver</a><i id="Girumo"></i>
     <script>document.getElementById("ir").onclick = function (e) { e.preventDefault(); history.pushState({}, "", this.href); };</script>`,
  );
  await page.goto(`${LOJA}/lista`);
  await ligada(page);
  await page.locator("#ir").click();
  await soltar(page);
  await expect.poll(() => c.eventos.map((e) => [e.t, e.p])).toEqual([["pagina", "/lista"], ["clique", "/lista"], ["pagina", "/produto/x"]]);
});

test("loja desligada: nem varre a página atrás de produto, nem toca num `window.Girumo` que é dela", async ({ page }) => {
  c.config = { ligado: false };
  await page.addInitScript(() => {
    const w = window as unknown as { __varridas: number };
    w.__varridas = 0;
    const original = Document.prototype.querySelectorAll;
    Document.prototype.querySelectorAll = function (this: Document, s: string) {
      if (/sku|produto|ld\+json/.test(s)) w.__varridas++;
      return original.call(this, s);
    } as typeof original;
  });
  c.por(`${LOJA}/`, `<div data-sku="A">A</div>`);
  c.por(`${LOJA}/dela`, "<script>window.Girumo = { menu: 1 }</script>");
  await page.goto(`${LOJA}/`);
  await expect.poll(() => c.pedidos.length).toBe(1);
  await page.waitForTimeout(1300);
  expect(await page.evaluate(() => (window as unknown as { __varridas: number }).__varridas)).toBe(0);
  await page.goto(`${LOJA}/dela`);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => JSON.stringify((window as unknown as { Girumo: unknown }).Girumo))).toBe('{"menu":1}');
});

test("o `_fbp` que o pixel cria depois vai com a entrada, lido na hora de mandar", async ({ page }) => {
  c.por(`${LOJA}/`, `<button id="b">Ver</button>`);
  await page.goto(`${LOJA}/?${ANUNCIO}`);
  await ligada(page);
  await soltar(page);
  await expect.poll(() => c.pacotes.length).toBe(1);
  expect(c.pacotes[0].o?.x).toEqual({ fbclid: "Abc" });
  await page.evaluate(() => (document.cookie = "_fbp=fb.1.1700000000000.123; path=/"));
  await soltar(page);
  await expect.poll(() => c.pacotes.length).toBe(2);
  expect(c.pacotes[1].o).toMatchObject({ u: { s: "ig" }, x: { fbclid: "Abc", fbp: "fb.1.1700000000000.123" } });
  // Já foi: não repete, nem na página seguinte.
  await page.locator("#b").click();
  await page.goto(`${LOJA}/`);
  await ligada(page);
  await soltar(page);
  await expect.poll(() => c.eventos.filter((e) => e.t === "pagina" && e.p === "/").length).toBeGreaterThan(1);
  expect(c.pacotes.filter((p) => p.o)).toHaveLength(2);
});

test("`Girumo.evento` e o produto do dado estruturado", async ({ page }) => {
  c.por(
    `${LOJA}/produto`,
    `<script type="application/ld+json">{"@graph":[{"@type":"WebPage"},{"@type":["Product"],"sku":"SKU-1","name":"Kit"}]}</script>`,
  );
  await page.goto(`${LOJA}/produto`);
  await ligada(page);
  await page.evaluate(() => {
    const g = (window as unknown as { Girumo: { evento(n: string, d?: unknown): void } }).Girumo;
    g.evento("sacola", { produto: "SKU-2", valor: 99.9, rotulo: "Kit\n2" });
    g.evento("abriu-tabela");
    g.evento("chat");
    (g.evento as (n: unknown, d?: unknown) => void)(null, null);
  });
  await soltar(page);
  await expect.poll(() => c.eventos.map((e) => [e.t, e.l, e.r, e.n])).toEqual([
    ["pagina", undefined, undefined, undefined],
    ["produto", undefined, "SKU-1", undefined],
    ["sacola", "Kit 2", "SKU-2", 99.9],
    ["clique", "abriu-tabela", undefined, undefined],
    ["clique", "chat", undefined, undefined],
  ]);
});

test("a etiqueta sai sozinha a cada 5 segundos, e as duas linhas juntas medem uma vez só", async ({ page }) => {
  c.por(`${LOJA}/`, "<h1>Loja</h1>", TJS + WJS);
  await page.goto(`${LOJA}/`);
  await expect.poll(() => c.tipos(), { timeout: 9000 }).toEqual(["pagina"]);
  expect(c.pedidos.filter((p) => p.startsWith("GET"))).toHaveLength(1);
});

test.describe("dentro do w.js", () => {
  const recebidas = async (page: Page): Promise<Record<string, unknown>[]> =>
    (await page
      .frame({ url: `${GIRUMO}/chat/${CHAT}` })
      ?.evaluate(() => (window as unknown as { recebidas: Record<string, unknown>[] }).recebidas)) ?? [];

  test("o `ola` leva a visita; com a configuração atrasada, ela vai num segundo `ola`", async ({ page }) => {
    c.por(`${LOJA}/`, "<h1>Loja</h1>", WJS);
    c.esperaDaConfig = 800;
    await page.goto(`${LOJA}/`);
    await ligada(page);
    const [g, s] = (await visita(page)).split(".");
    await expect.poll(async () => (await recebidas(page)).filter((m) => m.tipo === "ola").length).toBe(2);
    const olas = (await recebidas(page)).filter((m) => m.tipo === "ola");
    expect(olas[0].jornada).toBeUndefined();
    expect(olas[1]).toEqual({ ...olas[0], jornada: { g, s } });
    await soltar(page);
    await expect.poll(() => c.pacotes[0]?.k).toBe(CHAT);
  });

  test("com a etiqueta ligada pelo `t.js`, a visita chega ao chat quando ele abre", async ({ page }) => {
    c.por(`${LOJA}/`, "<h1>Loja</h1>", TJS + WJS.replace("async ", "defer "));
    c.esperaDaConfig = 800;
    await page.goto(`${LOJA}/`);
    await ligada(page);
    await page.evaluate(() => (window as unknown as { GirumoChat: { abrir(): void } }).GirumoChat.abrir());
    const [g, s] = (await visita(page)).split(".");
    await expect.poll(async () => (await recebidas(page)).map((m) => [m.tipo, m.jornada])).toEqual([
      ["ola", undefined],
      ["ola", { g, s }],
      ["abrir", undefined],
    ]);
  });

  test("a recusa viaja junto da visita, respondida ou por GPC; o `pode` não", async ({ page }) => {
    c.por(`${LOJA}/`, "<h1>Loja</h1>", WJS);
    await page.goto(`${LOJA}/`);
    await ligada(page);
    const [g, s] = (await visita(page)).split(".");
    const dizer = (v: string) =>
      page.evaluate((r) => {
        const w = window as unknown as { Girumo: { consentimento(v: string): void }; GirumoChat: { abrir(): void } };
        w.Girumo.consentimento(r);
        w.GirumoChat.abrir();
      }, v);
    const ultima = async () => (await recebidas(page)).filter((m) => m.tipo === "ola").pop()?.jornada;
    await expect.poll(ultima).toEqual({ g, s });
    await dizer("pode");
    expect(await visita(page)).toBe(`${g}.${s}`);
    await dizer("so_medir");
    expect(await visita(page)).toBe(`${g}.${s}.2`);
    await expect.poll(ultima).toEqual({ g, s, c: 2 });
    await dizer("pode");
    await expect.poll(ultima).toEqual({ g, s });

    await page.addInitScript(() => Object.defineProperty(navigator, "globalPrivacyControl", { value: true, configurable: true }));
    await page.reload();
    await ligada(page);
    expect(await visita(page)).toBe(`${g}.${s}.2`);
    await expect.poll(ultima).toEqual({ g, s, c: 2 });
  });

  test("a pessoa sai do chat para o WhatsApp ou para o grupo: um evento, com o destino certo", async ({ page }) => {
    c.por(`${LOJA}/`, "<h1>Loja</h1>", WJS);
    await page.goto(`${LOJA}/`);
    await ligada(page);
    await expect.poll(async () => (await recebidas(page)).length).toBeGreaterThan(0);
    // O mesmo destino de novo é a mesma saída: o chat abriu sozinho e a pessoa ainda tocou no botão.
    const zap = "https://wa.me/5511900000000?text=Oi";
    for (const https of [zap, zap, "https://chat.whatsapp.com/ABCDEFGHIJ", `${LINKS}/r/grupo`, "http://wa.me/5511900000000"]) {
      await page.frame({ url: `${GIRUMO}/chat/${CHAT}` })!.evaluate(
        (h) => parent.postMessage({ girumoChat: 1, tipo: "whatsapp", https: h, deep: null, sozinho: false }, "*"),
        https,
      );
      await page.waitForTimeout(150);
    }
    await soltar(page);
    // O `/r/` já registra no servidor; endereço recusado não abre nem conta.
    await expect.poll(() => c.eventos.map((e) => [e.t, e.l])).toEqual([["pagina", undefined], ["whatsapp", "Chat"], ["grupo", "Chat"]]);
  });

  test("um `window.Girumo` que é da loja não derruba o chat", async ({ page }) => {
    c.por(`${LOJA}/`, "<script>window.Girumo = 'grupo'</script>", WJS);
    await page.goto(`${LOJA}/`);
    await expect.poll(async () => (await recebidas(page)).map((m) => m.tipo)).toEqual(["ola"]);
  });

  test("Jornada desligada: um `ola` só, igual ao de sempre, e o chat na página", async ({ page }) => {
    c.config = { ligado: false };
    c.por(`${LOJA}/`, "<h1>Loja</h1>", WJS);
    await page.goto(`${LOJA}/`);
    await expect(page.locator("iframe[data-girumo-chat-quadro]")).toHaveCount(1);
    await expect.poll(async () => (await recebidas(page)).length).toBe(1);
    await page.waitForTimeout(300);
    const [ola] = await recebidas(page);
    expect(Object.keys(ola).sort()).toEqual(["celular", "girumoChat", "inline", "largura", "origem", "tipo"]);
    expect(await page.evaluate(() => Object.keys(localStorage))).toEqual(["girumo_chat_origem"]);
    expect(c.pedidos).toEqual([`GET /api/p/j/c/${CHAT}`]);
  });
});
