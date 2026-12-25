// apps/web/e2e/jornada-etiqueta.spec.ts
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";

import { expect, test, type BrowserContext, type Page } from "@playwright/test";

import { codigoCurto, montarGv } from "../src/lib/jornada/codigo";
import { lerContato, lerPacote, type Pacote, type PacoteDeContato } from "../src/lib/jornada/pacote";
import { buildCsp } from "../src/lib/security/csp";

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
  contatos: PacoteDeContato[] = [];
  /** Tudo o que saiu da página para a Girumo: endereço e corpo, por `sendBeacon` ou não. */
  rede: string[] = [];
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

  receber(corpo: string, url = "/api/p/j"): void {
    if (url.endsWith("/api/p/j/contato")) {
      const lido = lerContato(corpo);
      if (lido.ok) this.contatos.push(lido.contato);
      else this.erros.push(`contato recusado: ${corpo}`);
      return;
    }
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
    await context.exposeBinding("__beacon", (_f, url: string, corpo: string) => {
      this.rede.push(`${url} ${corpo}`);
      this.receber(corpo, url);
    });
    await context.addInitScript(() => {
      if (location.hostname === "localhost") return;
      const w = window as unknown as { __beacon(u: string, c: string): Promise<void> };
      Object.defineProperty(navigator, "sendBeacon", {
        configurable: true,
        writable: true,
        value: (u: string, corpo: string) => {
          void w.__beacon(u, corpo);
          return true;
        },
      });
    });
    context.on("page", (p) => this.vigiar(p));
    await context.route("**/*", async (rota) => {
      const pedido = rota.request();
      const u = new URL(pedido.url());
      if (u.hostname === "localhost") return rota.continue();
      if (u.origin === GIRUMO) this.rede.push(`${pedido.url()} ${pedido.postData() ?? ""}`);
      if (u.pathname === "/j/f.js") {
        // O fim do arquivo avisa o teste que o leitor já está na página.
        return rota.fulfill({ contentType: "application/javascript", body: `${readFileSync(`${PUBLICO}/j/f.js`, "utf8")};window.__leitor=1` });
      }
      if (u.origin === GIRUMO || u.pathname === "/j/t.js" || u.pathname === "/j/a.js" || u.pathname === "/j/p.js" || u.pathname.startsWith("/api/p/j")) {
        if (u.pathname === "/j/t.js" || u.pathname === "/j/a.js" || u.pathname === "/j/p.js" || u.pathname === "/chat/w.js") {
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
        if (u.pathname === "/api/p/j" || u.pathname === "/api/p/j/contato") {
          this.receber(pedido.postData() ?? "", u.pathname);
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
     <a id="cartao" href="#kit"><div>R$ 17,90</div><div>conjunto e vestido</div><h3>Kit 30 peças</h3></a>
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
  for (const id of ["menu", "cartao", "zap", "grupo", "pagar", "sacola", "frete", "abre", "medida"]) await page.locator(`#${id}`).click();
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
    "clique|R$ 17,90 conjunto e vestido Kit 30 peças||/kit",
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

test("o formulário que só pede o CEP é a conta do frete, não um cadastro", async ({ page }) => {
  c.por(
    `${LOJA}/kit`,
    `<form id="a"><input id="kit-cep" inputmode="numeric" maxlength="9"><button>Calcular</button></form>
     <form id="b"><select><option>30 peças</option><option>60 peças</option></select><input type="hidden" name="loja" value="1">
       <input type="tel" autocomplete="postal-code"><input type="submit" value="Ver"></form>
     <form id="c"><input name="cep"><input name="nome"><button>Enviar</button></form>
     <form id="d"><input type="tel" name="celular"><input type="hidden" name="cep"><button>Entrar</button></form>
     <script>document.addEventListener("submit", function (e) { e.preventDefault(); });</script>`,
  );
  await page.goto(`${LOJA}/kit`);
  await ligada(page);
  await page.locator("#a input").fill("01310-100");
  await page.locator("#a button").click();
  await page.locator("#b select").selectOption("60 peças");
  await page.locator("#b [type=tel]").fill("01310-100");
  await page.locator("#b [type=submit]").click();
  await page.locator("#c [name=cep]").fill("01310-100");
  await page.locator("#c [name=nome]").fill("Maria Segredo");
  await page.locator("#c button").click();
  await page.locator("#d [type=tel]").fill("11900000000");
  await page.locator("#d button").click();
  await soltar(page);
  await expect.poll(() => c.tipos().filter((t) => t === "form")).toHaveLength(2);
  expect(c.eventos.map((e) => [e.t, e.l ?? ""].join("|"))).toEqual([
    "pagina|",
    "clique|Calcular", "frete|",
    "clique|", "frete|",
    "form_inicio|", "clique|Enviar", "form|",
    "form_inicio|", "clique|Entrar", "form|",
  ]);
  for (const cru of c.crus) for (const proibido of ["01310", "Segredo", "11900000000"]) expect(cru).not.toContain(proibido);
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
  c.por(`${LOJA}/video`, `<video id="v"></video><video id="fundo" autoplay muted loop></video><video id="laco" muted loop></video>`);
  await page.goto(`${LOJA}/video`);
  await ligada(page);
  await page.evaluate(() => {
    for (const id of ["fundo", "laco", "v"]) {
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
  // Com a hora em que respondeu, em segundos: a mesma guardada e no pacote.
  const guardada = await page.evaluate(() => localStorage.getItem("girumo_c") ?? "");
  expect(guardada).toMatch(/^1\.4\.[0-9a-z]{6}$/);
  expect(Math.abs(parseInt(guardada.split(".")[2], 36) - Date.now() / 1000)).toBeLessThan(60);
  expect((await context.cookies(LOJA)).find((k) => k.name === "_gjc")?.value).toBe(guardada);
  expect(c.pacotes[0].ct).toBe(parseInt(guardada.split(".")[2], 36));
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
  // GPC não é resposta ao aviso: nem versão nem hora.
  expect([c.pacotes[2].cv, c.pacotes[2].ct]).toEqual([undefined, undefined]);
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

/** As CSPs das páginas da Girumo, com a linha da etiqueta como cada uma a põe: relativa na bio e no `/p/`, absoluta no `/s/`. */
for (const [superficie, origem, src] of [
  ["bio", LOJA, "/j/t.js"],
  ["bio", GIRUMO, "/j/t.js"],
  ["public-lp", LOJA, "/j/t.js"],
  ["site", LOJA, `${GIRUMO}/j/t.js`],
  ["site", GIRUMO, `${GIRUMO}/j/t.js`],
] as const) {
  test(`CSP ${superficie} em ${new URL(origem).host}: t.js, p.js, a.js, a configuração e o coletor passam`, async ({ page }) => {
    // O Chromium sem tela se diz `HeadlessChrome`, que a etiqueta trata como robô; e aqui o `sendBeacon` é o de verdade,
    // para o `connect-src` valer.
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "userAgent", { value: "Mozilla/5.0 Chrome/129.0 Mobile Safari/537.36" });
      delete (navigator as { sendBeacon?: unknown }).sendBeacon;
      const w = window as unknown as { __barrados: string[] };
      w.__barrados = [];
      document.addEventListener("securitypolicyviolation", (e) => w.__barrados.push(`${e.violatedDirective} ${e.blockedURI}`));
    });
    c.config = { ...CONFIG, aviso: { versao: 4, texto: "Aviso", link: null } };
    const nonce = "bm9uY2UtZG8tdGVzdGUtMTIz";
    await page.route(`${origem}/csp`, (rota) =>
      rota.fulfill({
        contentType: "text/html; charset=utf-8",
        headers: { "content-security-policy": buildCsp(superficie, nonce, false) },
        body: `<!doctype html><meta charset="utf-8"><body><h1>Loja</h1><script async src="${src}" data-girumo="${CHAVE}" nonce="${nonce}"></script>`,
      }),
    );
    await page.goto(`${origem}/csp`);

    const barra = page.getByRole("region", { name: "Aviso de cookies" });
    await expect(barra).toBeVisible();
    // O estilo posto por `cssText` vale mesmo com `style-src` só por nonce.
    expect(await barra.evaluate((el) => getComputedStyle(el).position)).toBe("fixed");
    await barra.getByRole("button", { name: "Pode" }).click();
    await expect(page.getByRole("button", { name: "Preferências de cookies" })).toBeVisible();
    await soltar(page);
    await expect.poll(() => c.pacotes.some((p) => p.c === 1)).toBe(true);
    expect(await page.evaluate(() => (window as unknown as { __barrados: string[] }).__barrados)).toEqual([]);
  });
}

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

test.describe("contato do formulário", () => {
  const CEL = "(11) 90000-0000";
  const E164 = "+5511900000000";
  const PAGINA = "loja-exemplo.com.br/contato";
  /** Põe o formulário na página, liga a leitura dela e espera o `f.js`. */
  async function abrir(page: Page, corpo: string, busca = "", config = {}): Promise<void> {
    c.config = { ...CONFIG, forms: [PAGINA], ...config };
    c.por(`${LOJA}/contato`, corpo);
    await page.goto(`${LOJA}/contato${busca}`);
    await ligada(page);
    await leitor(page);
  }
  const leitor = (page: Page) => expect.poll(() => page.evaluate(() => (window as unknown as { __leitor?: number }).__leitor)).toBe(1);
  const pediuLeitor = () => c.rede.filter((r) => r.includes("/j/f.js")).length;
  /** O site que manda por script, como quase todos. */
  const PRENDE = `<script>document.addEventListener("submit", function (e) { e.preventDefault(); });</script>`;
  const campos = (p: PacoteDeContato) => ({ t: p.t, m: p.m, n: p.n });
  const nadaDe = (segredos: string[]) => {
    for (const r of c.rede) for (const s of segredos) for (const forma of [s, encodeURIComponent(s)]) expect(r).not.toContain(forma);
  };

  test("só telefone, e-mail e nome saem do navegador: os outros campos não aparecem em pedido nenhum", async ({ page }) => {
    const armadilhas: [string, string][] = [
      [`<input type="password" name="telefone_senha">`, "Senha#Muito9"],
      [`<label>Senha à mostra<input type="text" name="senha"></label>`, "Senha#Aberta8"],
      [`<label>CPF<input type="tel" name="campo_1"></label>`, "123.456.789-09"],
      [`<div><span>CPF</span><input type="tel" name="campo_2"></div>`, "11900000083"],
      [`<div><span>CPF</span><input type="tel" name="telefone"></div>`, "(11) 91234-5678"],
      [`<div>CPF</div><div><input type="tel" name="phone3"></div>`, "(11) 91234-8765"],
      [`<label>WhatsApp do marido<input type="tel" name="whats3"></label>`, "(11) 93456-7890"],
      [`<div><span>Celular da mãe</span><input type="tel" name="celular"></div>`, "(11) 93456-0987"],
      [`<input type="tel" name="campo_3">`, "(11) 95678-1234"],
      [`<label>CPF ou telefone<input type="tel" name="contato"></label>`, "11 91111-1111"],
      [`<input type="text" name="cnpj" placeholder="CNPJ">`, "12.345.678/0001-95"],
      [`<input type="tel" name="cartao" autocomplete="cc-number">`, "4111 1111 1111 1111"],
      [`<label>Nome no cartão<input name="holder"></label>`, "ANA DO CARTAO"],
      [`<input type="tel" name="cvv">`, "CVV-987"],
      [`<label>Código que chegou no celular<input type="tel" name="celular_codigo" autocomplete="one-time-code"></label>`, "SMS-739251"],
      [`<label>Endereço<input name="endereco"></label>`, "Rua das Flores, 77"],
      [`<label>CEP<input type="tel" name="cep"></label>`, "01310-100"],
      [`<label>WhatsApp de um amigo<input type="tel" name="whats2"></label>`, "11 92222-2222"],
      [`<label>Nascimento<input name="nascimento"></label>`, "01/02/1990"],
      [`<textarea name="telefone_obs"></textarea>`, "Segredo da mensagem 11 93333-3333"],
      [`<label>Documento do comprador<input name="doc"></label>`, "MG-12.345.678"],
    ];
    const escondidos: [string, string][] = [
      [`<input type="hidden" name="telefone" value="11 94444-4444">`, "94444-4444"],
      [`<input type="tel" name="phone" style="display:none" value="11 95555-5555">`, "95555-5555"],
      [`<div style="position:absolute;left:-9999px"><input type="email" name="email2" value="robo@exemplo.com.br"></div>`, "robo@"],
      [`<div style="opacity:0"><input type="tel" name="celular2" value="11 96666-6666"></div>`, "96666-6666"],
      [`<div style="visibility:hidden"><input type="tel" name="celular3" value="11 97777-7777"></div>`, "97777-7777"],
      [`<div style="height:0;overflow:hidden" aria-hidden="true"><input type="tel" name="celular4" value="11 98888-8888"></div>`, "98888-8888"],
      [`<div style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)"><input type="tel" name="whatsapp4" value="11 92345-6789"></div>`, "92345-6789"],
      [`<div style="height:0;overflow:hidden"><input type="tel" name="whatsapp5" value="11 92345-9876"></div>`, "92345-9876"],
      [`<div style="clip-path:inset(50%)"><input type="tel" name="whatsapp6" value="11 92345-1111"></div>`, "92345-1111"],
      [`<div style="clip-path:polygon(0 0,0 0,0 0)"><input type="tel" name="whatsapp10" value="11 92346-0001"></div>`, "92346-0001"],
      [`<div style="clip-path:inset(0 99% 0 0)"><input type="tel" name="whatsapp11" value="11 92346-0002"></div>`, "92346-0002"],
      [`<div style="filter:opacity(0)"><input type="tel" name="whatsapp12" value="11 92346-0003"></div>`, "92346-0003"],
      [`<div style="height:2px;overflow:hidden"><input type="tel" name="whatsapp13" value="11 92346-0004"></div>`, "92346-0004"],
      [`<div style="overflow:hidden;height:20px"><div style="height:40px"></div><input type="tel" name="whatsapp14" value="11 92346-0005"></div>`, "92346-0005"],
      [`<div style="overflow:clip;width:200px;height:30px;position:relative"><input type="tel" style="position:absolute;top:-300px" name="whatsapp15" value="11 92346-0006"></div>`, "92346-0006"],
      [`<div style="height:0;overflow:auto"><input type="tel" name="whatsapp16" value="11 92346-0007"></div>`, "92346-0007"],
      [`<div style="opacity:.2"><div style="opacity:.2"><input type="tel" name="whatsapp7" value="11 92345-2222"></div></div>`, "92345-2222"],
      [`<div style="position:absolute;top:-500px"><input type="tel" name="whatsapp8" value="11 92345-3333"></div>`, "92345-3333"],
      [`<div style="position:fixed;left:200vw"><input type="tel" name="whatsapp9" value="11 92345-4444"></div>`, "92345-4444"],
      [`<input type="tel" name="celular5" value="11 99999-9999" readonly>`, "99999-9999"],
      [`<input type="tel" name="celular6" value="11 98989-8989" disabled>`, "98989-8989"],
    ];
    await abrir(
      page,
      `<form id="f">${armadilhas.map(([h]) => h).join("")}${escondidos.map(([h]) => h).join("")}
        <label>Seu nome<input name="nome" id="nome"></label><label for="zap">WhatsApp</label><input type="tel" id="zap" name="campo_9">
        <input type="email" name="email" id="email"><button id="ir">Enviar</button></form>${PRENDE}`,
    );
    await page.evaluate((valores) => {
      const visiveis = [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("#f input, #f textarea")];
      valores.forEach((v, i) => {
        visiveis[i].value = v;
        visiveis[i].dispatchEvent(new Event("input", { bubbles: true }));
      });
    }, armadilhas.map(([, v]) => v));
    await page.locator("#nome").fill("Ana Exemplo");
    await page.locator("#zap").fill(CEL);
    await page.locator("#email").fill("ana@exemplo.com.br");
    await page.locator("#ir").click();
    await soltar(page);
    await expect.poll(() => c.contatos.length).toBe(1);
    await expect.poll(() => c.tipos()).toContain("form");
    expect(campos(c.contatos[0])).toEqual({ t: E164, m: "ana@exemplo.com.br", n: "Ana Exemplo" });
    expect(Object.keys(c.contatos[0]).sort()).toEqual(["c", "g", "h", "i", "k", "m", "n", "o", "p", "s", "t", "v"]);
    nadaDe([...armadilhas, ...escondidos].map(([, v]) => v));
    nadaDe(["911111111", "922222222", "933333333", "944444444", "955555555", "966666666", "977777777", "988888888", "4111111111", "12345678909", "0001-95"]);
    // O contato só está no pedido do contato: nem no pacote, nem em endereço.
    for (const r of c.rede.filter((x) => !x.startsWith(`${GIRUMO}/api/p/j/contato `))) for (const s of ["0000-0000", "900000000", "ana@", "Ana Exemplo"]) expect(r).not.toContain(s);
    expect(c.rede.filter((r) => r.startsWith(`${GIRUMO}/api/p/j/contato `))).toHaveLength(1);
  });

  test("campo normal continua lido: abaixo da dobra, numa janela que rola e com o rótulo só ao lado", async ({ page }) => {
    const form = (id: string, campo: string) => `<form id="${id}">${campo}<button>Enviar</button></form>`;
    await abrir(
      page,
      `<style>body{overflow-x:hidden}</style>
       <div style="position:fixed;top:0;left:0;height:200px;width:300px;overflow:auto" id="janela">${form("a", `<label>Celular<input type="tel" name="x"></label><div style="height:1500px"></div>`)}</div>
       <div style="height:3000px"></div>${form("b", `<div><span>Seu WhatsApp</span><input type="tel" name="field_3"></div><div><span>CPF</span><input type="tel" name="field_4"></div>`)}
       ${form("c", `<table><tr><td>CPF</td><td><input name="doc1"></td><td>Telefone</td><td><input type="tel" name="field_7"></td></tr></table>`)}${PRENDE}`,
    );
    await page.evaluate(() => {
      const por = (n: string, v: string) => ((document.querySelector(`[name="${n}"]`) as HTMLInputElement).value = v);
      por("x", "(11) 90000-0001");
      por("field_3", "(11) 90000-0002");
      por("field_4", "(11) 90000-0009");
      por("doc1", "(11) 90000-0009");
      por("field_7", "(11) 90000-0003");
      document.getElementById("janela")!.scrollTop = 1400;
      for (const id of ["a", "b", "c"]) (document.getElementById(id) as HTMLFormElement).requestSubmit();
    });
    await expect.poll(() => c.contatos.map((x) => x.t)).toEqual(["+5511900000001", "+5511900000002", "+5511900000003"]);
  });

  test("cartão arredondado, menu que sai da caixa e grupo de outra pessoa", async ({ page }) => {
    await abrir(
      page,
      `<form id="a"><div style="overflow:hidden;border-radius:16px;clip-path:inset(0 round 50%);filter:opacity(1)"><label>Telefone<input type="tel" name="x1" value="(11) 90000-0001"></label></div></form>
       <form id="b"><div style="overflow:hidden;height:20px"><div style="position:absolute;top:300px"><label>Telefone<input type="tel" name="x2" value="(11) 90000-0002"></label></div></div></form>
       <form id="c"><fieldset><legend>Responsável</legend><input name="nome" value="Joana"><input type="tel" name="telefone" value="(11) 90000-0009"></fieldset>
         <div><h4>Dados da mãe</h4><div><label>Celular<input type="tel" name="x4" value="(11) 90000-0009"></label></div></div>
         <h4>Seus dados</h4><span>CPF</span><input name="doc"> <input type="email" name="email" value="ana@exemplo.com.br"><label>Telefone<input type="tel" name="x3" value="(11) 90000-0003"></label></form>${PRENDE}`,
    );
    await page.evaluate(() => {
      for (const id of ["a", "b", "c"]) (document.getElementById(id) as HTMLFormElement).requestSubmit();
    });
    await expect.poll(() => c.contatos.map((x) => [x.t, x.m, x.n])).toEqual([
      ["+5511900000001", undefined, undefined],
      ["+5511900000002", undefined, undefined],
      // O rótulo do campo de antes não é o deste.
      ["+5511900000003", "ana@exemplo.com.br", undefined],
    ]);
  });

  test("máscara, +55 e espaços; Enter e botão; dois formulários na mesma página", async ({ page }) => {
    await abrir(
      page,
      `<form id="a"><input type="email" name="news" id="news"><button>Assinar</button></form>
       <form id="b"><input type="tel" name="telefone" id="tel"><input name="elements"><input name="ownerDocument"><button id="ir">Enviar</button></form>
       <input form="b" name="nome" id="fora">${PRENDE}`,
    );
    await page.locator("#news").fill("ana@exemplo.com.br");
    await page.locator("#fora").fill("Ana");
    await page.locator("#tel").fill("+55 11 90000 0000");
    await page.locator("#tel").press("Enter");
    await expect.poll(() => c.contatos.length).toBe(1);
    expect(campos(c.contatos[0])).toEqual({ t: E164, m: undefined, n: "Ana" });
    for (const jeito of ["(11) 90000-0000", " 11 90000 0000 ", "5511900000000"]) {
      await page.locator("#tel").fill(jeito);
      await page.locator("#ir").click();
    }
    await page.locator("#news").press("Enter");
    await expect.poll(() => c.contatos.length).toBe(5);
    expect(c.contatos.slice(0, 4).map((x) => x.t)).toEqual(Array(4).fill(E164));
    expect(new Set(c.contatos.slice(0, 4).map((x) => x.i)).size).toBe(1);
    expect(campos(c.contatos[4])).toEqual({ t: undefined, m: "ana@exemplo.com.br", n: undefined });
    expect(c.contatos[4].i).not.toBe(c.contatos[0].i);
  });

  test("o site recusa e a pessoa corrige: o mesmo id, no script do site e na página que o servidor devolve", async ({ page }) => {
    const FORM = `<form id="f" action="/contato"><input type="tel" name="telefone" id="tel"><input name="cidade" id="cidade"><button id="ir">Enviar</button></form>`;
    await abrir(
      page,
      `${FORM}<script>document.getElementById("f").onsubmit = function (e) { if (!document.getElementById("cidade").value) { e.preventDefault(); e.stopImmediatePropagation(); } };</script>`,
    );
    const enviar = async (tel: string) => {
      await page.locator("#tel").fill(tel);
      await page.locator("#ir").click();
    };
    // Telefone pela metade não é contato.
    await enviar("11 9000");
    await enviar(CEL);
    await page.locator("#cidade").fill("Campinas");
    await enviar(CEL);
    await page.waitForURL(/cidade=Campinas/);
    await ligada(page);
    await leitor(page);
    await enviar("11900000000");
    await expect.poll(() => c.contatos.length).toBe(3);
    expect(c.contatos.map((x) => x.t)).toEqual([E164, E164, E164]);
    expect(new Set(c.contatos.map((x) => x.i)).size).toBe(1);
    nadaDe(["Campinas"]);
  });

  test("nada muda para o site: envio, foco, valor e padrão do evento", async ({ page }) => {
    await abrir(
      page,
      `<form id="f"><input type="tel" name="telefone" id="tel"><button id="ir">Enviar</button></form>
       <script>
         window.visto = [];
         addEventListener("submit", function (e) {
           visto.push(e.defaultPrevented, document.activeElement.id, document.getElementById("tel").value, document.getElementById("f").outerHTML);
           e.preventDefault();
         });
       </script>`,
    );
    const antes = await page.evaluate(() => document.getElementById("f")!.outerHTML);
    await page.locator("#tel").fill(CEL);
    await page.locator("#tel").press("Enter");
    await expect.poll(() => c.contatos.length).toBe(1);
    expect(await page.evaluate(() => (window as unknown as { visto: unknown[] }).visto)).toEqual([false, "tel", CEL, antes]);
    expect(await page.locator("#tel").inputValue()).toBe(CEL);
  });

  test("página fora da lista não baixa o `f.js`; trocar de página sem recarregar entra e sai na hora", async ({ page }) => {
    c.config = { ...CONFIG, forms: [PAGINA] };
    c.por(`${LOJA}/`, `<form id="f"><input type="tel" name="telefone" id="tel"><button id="ir">Enviar</button></form>${PRENDE}`);
    await page.goto(`${LOJA}/`);
    await ligada(page);
    const enviar = async (tel: string) => {
      await page.locator("#tel").fill(tel);
      await page.locator("#ir").click();
    };
    await enviar("11 90000-0001");
    await page.waitForTimeout(200);
    expect(pediuLeitor()).toBe(0);
    await page.evaluate(() => history.pushState({}, "", "/contato?x=1"));
    await leitor(page);
    await enviar("11 90000-0002");
    await expect.poll(() => c.contatos.length).toBe(1);
    await page.evaluate(() => history.pushState({}, "", "/obrigada"));
    await enviar("11 90000-0003");
    await page.evaluate(() => history.back());
    await page.waitForURL(/contato/);
    await enviar("11 90000-0004");
    await expect.poll(() => c.contatos.length).toBe(2);
    expect(c.contatos.map((x) => [x.t, x.h + x.p])).toEqual([["+5511900000002", PAGINA], ["+5511900000004", PAGINA]]);
    expect(pediuLeitor()).toBe(1);
    await soltar(page);
    await expect.poll(() => c.tipos().filter((t) => t === "form").length).toBe(4);
    nadaDe(["900000001", "900000003", "90000-0001", "90000-0003"]);
  });

  test("sem formulário ligado, sem a lista ou no host da Girumo: nem o arquivo nem o contato", async ({ page }) => {
    const form = `<form id="f"><input type="tel" name="telefone" id="tel"><button id="ir">Enviar</button></form>${PRENDE}`;
    c.por(`${LOJA}/contato`, form);
    c.por(`${GIRUMO}/p/a`, form, `<script async src="/j/t.js" data-girumo="${CHAVE}"></script>`);
    for (const [endereco, forms] of [[`${LOJA}/contato`, []], [`${LOJA}/contato`, undefined], [`${LOJA}/contato`, PAGINA], [`${GIRUMO}/p/a`, ["www.girumo.com.br/p/a"]]] as const) {
      c.config = { ...CONFIG, forms };
      await page.goto(endereco);
      await ligada(page);
      await page.locator("#tel").fill(CEL);
      await page.locator("#ir").click();
      await page.waitForTimeout(200);
      await soltar(page);
    }
    await expect.poll(() => c.tipos().filter((t) => t === "form").length).toBe(4);
    expect(pediuLeitor()).toBe(0);
    expect(c.contatos).toEqual([]);
    nadaDe(["0000-0000", "900000000"]);
  });

  test("`iframe` de outro endereço e `shadow DOM`: não lê e não quebra", async ({ page }) => {
    c.por("https://outro-exemplo.com.br/form", `<form><input type="tel" name="telefone" id="tel"><button id="ir">Enviar</button></form>${PRENDE}`, "");
    await abrir(
      page,
      `<iframe src="https://outro-exemplo.com.br/form"></iframe><div id="casa"></div>
       <script>
         var s = document.getElementById("casa").attachShadow({ mode: "open" });
         s.innerHTML = '<form><input type="tel" name="telefone" id="tel2"><button id="ir2">Enviar</button></form>';
         s.addEventListener("submit", function (e) { e.preventDefault(); });
       </script>`,
    );
    const quadro = page.frameLocator("iframe");
    await quadro.locator("#tel").fill(CEL);
    await quadro.locator("#ir").click();
    await page.locator("#tel2").fill(CEL);
    await page.locator("#ir2").click();
    await page.waitForTimeout(200);
    await soltar(page);
    await expect.poll(() => c.tipos()).toContain("pagina");
    expect(c.contatos).toEqual([]);
    nadaDe(["0000-0000", "900000000"]);
  });

  test("site que bloqueia o `f.js` por CSP: a etiqueta segue sem ele", async ({ page }) => {
    c.config = { ...CONFIG, forms: [PAGINA] };
    c.paginas[`${LOJA}/contato`] = `<!doctype html><head><meta http-equiv="Content-Security-Policy" content="script-src 'unsafe-inline' ${GIRUMO}/j/t.js"></head>
      <form id="f"><input type="tel" name="telefone" id="tel"><button id="ir">Enviar</button></form>${PRENDE}${TJS}`;
    await page.goto(`${LOJA}/contato`);
    await ligada(page);
    await page.locator("#tel").fill(CEL);
    await page.locator("#ir").click();
    await soltar(page);
    await expect.poll(() => c.tipos()).toContain("form");
    expect(c.contatos).toEqual([]);
    // O aviso do navegador sobre a CSP é dele; erro da etiqueta, nenhum.
    c.erros = c.erros.filter((e) => !/Content.Security.Policy|j\/f\.js/i.test(e));
  });

  test("a origem vai junto enquanto o primeiro pacote não saiu; depois, não", async ({ page, context }) => {
    await context.addCookies([{ name: "_fbp", value: "fb.1.1700000000000.123", url: LOJA }]);
    await abrir(page, `<form><input type="tel" name="telefone" id="tel"><button id="ir">Enviar</button></form>${PRENDE}`, `?${ANUNCIO}`);
    await page.locator("#tel").fill(CEL);
    await page.locator("#ir").click();
    await expect.poll(() => c.contatos.length).toBe(1);
    expect(c.contatos[0].o).toMatchObject({ w: "site", p: "/contato", u: { s: "ig", c: "verao" }, x: { fbclid: "Abc", fbp: "fb.1.1700000000000.123" } });
    await soltar(page);
    await expect.poll(() => c.pacotes.length).toBe(1);
    // O contato não toma o lugar do pacote: a entrada vai nele também, da mesma visita.
    expect(c.pacotes[0].o).toEqual(c.contatos[0].o);
    expect([c.pacotes[0].g, c.pacotes[0].s]).toEqual([c.contatos[0].g, c.contatos[0].s]);
    await page.locator("#ir").click();
    await expect.poll(() => c.contatos.length).toBe(2);
    expect(c.contatos[1].o).toBeUndefined();
  });

  test("a resposta do aviso vai no contato, com a hora; `só medir` manda sem fbclid, fbc e fbp", async ({ page, context }) => {
    const FORM = `<form><input type="tel" name="telefone" id="tel"><button id="ir">Enviar</button></form>${PRENDE}`;
    const dizer = (v: string) => page.evaluate((r) => (window as unknown as { Girumo: { consentimento(v: string): void } }).Girumo.consentimento(r), v);
    const enviar = async () => {
      const antes = c.contatos.length;
      await page.locator("#tel").fill(CEL);
      await page.locator("#ir").click();
      await expect.poll(() => c.contatos.length).toBe(antes + 1);
      return c.contatos[antes];
    };
    await context.addCookies([{ name: "_fbp", value: "fb.1.1.123", url: LOJA }, { name: "_fbc", value: "fb.1.1.Abc", url: LOJA }]);
    await abrir(page, FORM, `?${ANUNCIO}&gclid=G1`, { aviso: { versao: 4, texto: "Aviso", link: null } });
    await dizer("so_medir");
    const agora = Date.now() / 1000;
    const so = await enviar();
    expect(so).toMatchObject({ c: 2, cv: 4, o: { u: { s: "ig" }, x: { gclid: "G1" } } });
    expect(Object.keys(so.o!.x!)).toEqual(["gclid"]);
    expect(Math.abs(so.ct! - agora)).toBeLessThan(60);
    await dizer("pode");
    const pode = await enviar();
    expect(pode).toMatchObject({ c: 1, cv: 4, o: { x: { fbclid: "Abc", fbp: "fb.1.1.123", fbc: "fb.1.1.Abc" } } });

    // "Pode" guardado antes de a hora existir: a mais velha, para nunca passar na frente de um "só medir".
    await soltar(page);
    await context.clearCookies({ name: "_gjc" });
    await page.evaluate(() => localStorage.setItem("girumo_c", "1.4"));
    expect(await enviar()).toMatchObject({ c: 1, cv: 4, ct: 1 });

    await context.clearCookies();
    await page.evaluate(() => localStorage.clear());
    await page.addInitScript(() => Object.defineProperty(navigator, "globalPrivacyControl", { value: true, configurable: true }));
    await page.goto(`${LOJA}/contato?${ANUNCIO}`);
    await ligada(page);
    await leitor(page);
    const gpc = await enviar();
    expect([gpc.c, gpc.cv, gpc.ct, gpc.o?.x]).toEqual([2, undefined, undefined, undefined]);
  });

  test("dentro do `w.js` também lê, com a chave do chat", async ({ page }) => {
    c.config = { ...CONFIG, forms: [PAGINA] };
    c.por(`${LOJA}/contato`, `<form><input type="tel" name="telefone" id="tel"><button id="ir">Enviar</button></form>${PRENDE}`, WJS);
    await page.goto(`${LOJA}/contato`);
    await ligada(page);
    await leitor(page);
    await page.locator("#tel").fill(CEL);
    await page.locator("#ir").click();
    await expect.poll(() => c.contatos.map((x) => [x.k, x.t])).toEqual([[CHAT, E164]]);
  });

  test("site hostil: o contato sai por `fetch`, com os protótipos mexidos", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, "localStorage", { get: () => { throw new Error("negado"); }, configurable: true });
      Object.defineProperty(navigator, "sendBeacon", { value: undefined, configurable: true });
      (Object.prototype as unknown as Record<string, unknown>).extend = 1;
      (Array.prototype as unknown as Record<string, unknown>).toJSON = function () { return "estragado"; };
    });
    await abrir(page, `<form><input type="tel" name="telefone" id="tel"><button id="ir">Enviar</button></form>${PRENDE}`);
    await page.locator("#tel").fill(CEL);
    await page.locator("#ir").click();
    await expect.poll(() => c.contatos.map((x) => x.t)).toEqual([E164]);
  });

  test("envio de verdade, que troca de página, com o `sendBeacon` do navegador e o coletor travado", async ({ page, context }) => {
    await context.unrouteAll();
    const recebidos: { url: string; corpo: string; tipo?: string }[] = [];
    const girumo = createServer((req, res) => {
      res.setHeader("access-control-allow-origin", "*");
      if (/^\/j\/[tf]\.js$/.test(req.url ?? "")) {
        const fim = req.url === "/j/f.js" ? ";window.__leitor=1" : "";
        return res.setHeader("content-type", "application/javascript").end(readFileSync(PUBLICO + req.url, "utf8") + fim);
      }
      if (req.url?.startsWith("/api/p/j/c/")) return res.setHeader("content-type", "application/json").end(JSON.stringify({ ...CONFIG, forms: ["localhost/contato"] }));
      let corpo = "";
      req.on("data", (d) => (corpo += d));
      // Sem resposta: coletor travado não segura a página.
      req.on("end", () => recebidos.push({ url: req.url ?? "", corpo, tipo: req.headers["content-type"] }));
    });
    const loja = createServer((_req, res) => {
      const porta = (girumo.address() as AddressInfo).port;
      res.setHeader("content-type", "text/html").end(
        `<form action="/obrigada"><input type="tel" name="telefone" id="tel"><input type="password" name="senha" id="senha"><button id="ir">Enviar</button></form><script async src="http://localhost:${porta}/j/t.js" data-girumo="${CHAVE}"></script>`,
      );
    });
    for (const s of [girumo, loja]) await new Promise<void>((pronto) => s.listen(0, "localhost", pronto));
    try {
      await page.goto(`http://localhost:${(loja.address() as AddressInfo).port}/contato`);
      await ligada(page);
      await leitor(page);
      await page.locator("#tel").fill(CEL);
      await page.locator("#senha").fill("Senha#Muito9");
      await page.locator("#ir").click();
      await page.waitForURL("**/obrigada?**");
      const contatos = () => recebidos.filter((r) => r.url === "/api/p/j/contato");
      await expect.poll(() => contatos().length).toBe(1);
      expect(contatos()[0].tipo).toMatch(/^text\/plain/);
      c.receber(contatos()[0].corpo, contatos()[0].url);
      expect(campos(c.contatos[0])).toEqual({ t: E164, m: undefined, n: undefined });
      await expect.poll(() => recebidos.map((r) => r.corpo).join()).toContain('"t":"form"');
      expect(JSON.stringify(recebidos)).not.toContain("Senha#");
    } finally {
      for (const s of [girumo, loja]) {
        s.closeAllConnections();
        s.close();
      }
    }
  });
});
