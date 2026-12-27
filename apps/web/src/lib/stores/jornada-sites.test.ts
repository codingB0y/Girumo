import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import { TEXTO_PADRAO } from "@/lib/jornada/aviso";
import type * as Store from "./jornada-sites";

/**
 * O cliente real do Supabase contra um PostgREST de mentira que guarda `journey_sites` de verdade (com o
 * unique de `tenant_id` e o de `site_key`): a corrida da primeira leitura precisa de estado.
 */

type Linha = Record<string, unknown>;
type Pedido = { metodo: string; tabela: string; url: URL; corpo: Linha | undefined };
const pedidos: Pedido[] = [];
let sites: Linha[] = [];
let ligadas = new Set<string>();
let chats: Linha[] = [];
let dominios: Linha[] = [];
let marcas: Linha[] = [];
let paginas: Linha[] = [];
let fora = false;
/** Quantos inserts seguintes batem no unique de `site_key`. */
let colisoes = 0;

const igual = (url: URL, coluna: string) => url.searchParams.get(coluna)?.replace(/^eq\./, "");
const casa = (l: Linha, url: URL, colunas: string[]) => colunas.every((c) => igual(url, c) === undefined || igual(url, c) === l[c]);

function responder(p: Pedido): { status: number; corpo?: unknown } {
  if (fora) return { status: 500, corpo: { message: "Failing row contains (segredo)" } };
  if (p.tabela === "tenant_settings") {
    return { status: 200, corpo: ligadas.has(igual(p.url, "tenant_id") ?? "") ? [{ journey_enabled: true, site_enabled: true }] : [] };
  }
  if (p.tabela === "site_pages") return { status: 200, corpo: paginas.filter((l) => casa(l, p.url, ["tenant_id"])) };
  if (p.tabela === "chat_flows") return { status: 200, corpo: chats.filter((l) => casa(l, p.url, ["tenant_id", "public_id"])) };
  if (p.tabela === "site_settings") return { status: 200, corpo: marcas.filter((l) => casa(l, p.url, ["tenant_id"])) };
  if (p.tabela === "custom_domains") return { status: 200, corpo: dominios.filter((l) => casa(l, p.url, ["tenant_id", "status"])) };
  if (p.metodo === "GET") return { status: 200, corpo: sites.filter((l) => casa(l, p.url, ["tenant_id", "site_key"])) };
  const corpo = p.corpo ?? {};
  if (p.metodo === "PATCH") {
    const alvo = sites.filter((l) => casa(l, p.url, ["tenant_id"]));
    for (const l of alvo) Object.assign(l, corpo);
    return { status: 200, corpo: alvo[0] };
  }
  if (sites.some((l) => l.tenant_id === corpo.tenant_id)) return { status: 201 };
  if (colisoes > 0) {
    colisoes--;
    return { status: 409, corpo: { code: "23505", message: "duplicate key" } };
  }
  sites.push(linha(String(corpo.tenant_id), String(corpo.site_key), corpo.consent ? { consent: corpo.consent } : {}));
  return { status: 201 };
}

const postgrest = createServer((req, res) => {
  let bruto = "";
  req.on("data", (parte: Buffer) => (bruto += parte));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://postgrest.falso");
    const pedido: Pedido = {
      metodo: req.method ?? "",
      tabela: url.pathname.replace("/rest/v1/", ""),
      url,
      corpo: bruto ? (JSON.parse(bruto) as Linha) : undefined,
    };
    pedidos.push(pedido);
    const { status, corpo } = responder(pedido);
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json");
    res.end(corpo === undefined ? undefined : JSON.stringify(corpo));
  });
});

const CONSENT = { modo: "sem_aviso", versao: 1, texto: null, link: null, sem_visita: true, declarado_em: null, declarado_por: null };

function linha(tenant: string, chave: string, muda: Linha = {}): Linha {
  return {
    tenant_id: tenant,
    site_key: chave,
    allowed_domains: [],
    checkout_hosts: [],
    consent: CONSENT,
    own_keys: [],
    window_days: 90,
    custom_funnels: [],
    muted_alerts: {},
    ...muda,
  };
}

let store: typeof Store;
let vez = 0;
/** Loja e chave novas em cada teste: os caches do módulo atravessam os testes. */
function nova(muda: Linha = {}): { loja: string; chave: string } {
  vez++;
  const loja = `loja-${vez}`;
  const chave = `gs_${String(vez).padStart(16, "0")}`;
  sites.push(linha(loja, chave, muda));
  ligadas.add(loja);
  return { loja, chave };
}

before(async () => {
  await new Promise<void>((pronto) => postgrest.listen(0, "127.0.0.1", pronto));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(postgrest.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-do-postgrest-falso";
  process.env.NEXT_PUBLIC_SITE_URL = "https://www.girumo.com.br";
  store = await import("./jornada-sites");
});
after(() => {
  postgrest.close();
});
beforeEach(() => {
  pedidos.length = 0;
  sites = [];
  ligadas = new Set();
  chats = [];
  dominios = [];
  marcas = [];
  paginas = [];
  fora = false;
  colisoes = 0;
});

test("lerSite cria na primeira vez; duas chamadas ao mesmo tempo dão a mesma chave", async () => {
  const [a, b] = await Promise.all([store.lerSite("loja-nova"), store.lerSite("loja-nova")]);
  assert.match(a.chave, /^gs_[a-z0-9]{16}$/);
  assert.equal(a.chave, b.chave);
  assert.equal(sites.length, 1);
  assert.equal((await store.lerSite("loja-nova")).chave, a.chave);
  assert.ok(pedidos.filter((p) => p.metodo === "GET").every((p) => igual(p.url, "tenant_id") === "loja-nova"));
});

test("lerSite sorteia de novo quando a chave já é de outra loja", async () => {
  colisoes = 2;
  assert.match((await store.lerSite("loja-azarada")).chave, /^gs_/);
  colisoes = 99;
  await assert.rejects(store.lerSite("loja-mais-azarada"), /journey_sites/);
});

test("lojaPelaChave: gs_ e gw_ dão a mesma loja; desligada, desconhecida e torta dão null", async () => {
  const { loja, chave } = nova();
  chats = [{ tenant_id: loja, public_id: "gw_aaaaaaaaaaaaaaaa", allowed_domains: [] }];
  assert.equal((await store.lojaPelaChave(chave))?.tenantId, loja);
  assert.equal((await store.lojaPelaChave("gw_aaaaaaaaaaaaaaaa"))?.chave, chave);

  const desligada = nova();
  ligadas.delete(desligada.loja);
  assert.equal(await store.lojaPelaChave(desligada.chave), null);
  assert.equal(await store.lojaPelaChave("gs_zzzzzzzzzzzzzzzz"), null);

  pedidos.length = 0;
  assert.equal(await store.lojaPelaChave("gs_CURTA"), null);
  assert.equal(pedidos.length, 0);
});

test("chat de loja desligada não cria linha em journey_sites", async () => {
  chats = [{ tenant_id: "loja-so-chat", public_id: "gw_bbbbbbbbbbbbbbbb", allowed_domains: [] }];
  assert.equal(await store.lojaPelaChave("gw_bbbbbbbbbbbbbbbb"), null);
  assert.equal(sites.length, 0);
});

test("lojaPelaChave guarda o achado e o não achado; esquecerJornada solta os dois", async () => {
  const { loja, chave } = nova();
  await store.lojaPelaChave(chave);
  await store.lojaPelaChave("gs_yyyyyyyyyyyyyyyy");
  pedidos.length = 0;
  await store.lojaPelaChave(chave);
  await store.lojaPelaChave("gs_yyyyyyyyyyyyyyyy");
  assert.equal(pedidos.length, 0);

  ligadas.delete(loja);
  store.esquecerJornada(loja);
  assert.equal(await store.lojaPelaChave(chave), null);
  ligadas.add(loja);
  store.esquecerJornada(loja);
  assert.equal((await store.lojaPelaChave(chave))?.tenantId, loja);
});

test("chave inventada em massa não expulsa do cache a loja de verdade", async () => {
  const { chave } = nova();
  await store.lojaPelaChave(chave);
  for (let i = 0; i < 1100; i++) await store.lojaPelaChave(`gs_x${String(i).padStart(15, "0")}`);
  pedidos.length = 0;
  await store.lojaPelaChave(chave);
  assert.equal(pedidos.length, 0);
});

test("erro do banco sobe com texto fixo e não entra no cache", async () => {
  const { loja, chave } = nova();
  fora = true;
  for (const chamada of [() => store.lojaPelaChave(chave), () => store.lerSite(loja), () => store.jornadaLigada(loja)]) {
    await assert.rejects(chamada(), (e: Error) => !/segredo/.test(e.message));
  }
  fora = false;
  assert.equal((await store.lojaPelaChave(chave))?.tenantId, loja);
  assert.equal(await store.jornadaLigada(loja), true);
});

test("jornadaLigada: sem linha é desligada; vale o cache", async () => {
  assert.equal(await store.jornadaLigada("loja-sem-linha"), false);
  ligadas.add("loja-sem-linha");
  assert.equal(await store.jornadaLigada("loja-sem-linha"), false);
  store.esquecerJornada("loja-sem-linha");
  assert.equal(await store.jornadaLigada("loja-sem-linha"), true);
});

test("salvarSite normaliza os endereços, grava só o que mudou e só na loja", async () => {
  const { loja } = nova();
  const outra = nova();
  const salvo = await store.salvarSite(loja, {
    dominios: ["https://www.Loja-Exemplo.com.br/pagina", "loja-exemplo.com.br", "loja-exemplo.com.br", "www.girumo.com.br", "127.0.0.1"],
    checkout: ["pagamento.exemplo.com.br"],
  });
  assert.deepEqual(salvo.dominios, ["www.loja-exemplo.com.br", "loja-exemplo.com.br"]);
  assert.deepEqual(salvo.checkout, ["pagamento.exemplo.com.br"]);
  const patch = pedidos.find((p) => p.metodo === "PATCH");
  assert.equal(igual(patch!.url, "tenant_id"), loja);
  assert.deepEqual(Object.keys(patch!.corpo!).sort(), ["allowed_domains", "checkout_hosts", "updated_at"]);
  assert.deepEqual((await store.lerSite(outra.loja)).dominios, []);
});

test("origem: sites da loja, do chat, domínio próprio ativo e a Girumo; o resto não", async () => {
  const { loja, chave } = nova({ allowed_domains: ["loja-exemplo.com.br"] });
  chats = [
    { tenant_id: loja, public_id: "gw_cccccccccccccccc", allowed_domains: ["chat-exemplo.com.br"] },
    { tenant_id: "loja-vizinha", public_id: "gw_dddddddddddddddd", allowed_domains: ["vizinha.com.br"] },
  ];
  dominios = [
    { tenant_id: loja, hostname: "links.loja-exemplo.com.br", status: "active" },
    { tenant_id: "loja-vizinha", hostname: "links.vizinha.com.br", status: "active" },
  ];
  const site = await store.lerSite(loja);
  assert.equal(site.chave, chave);
  const sim = [
    "https://loja-exemplo.com.br",
    "https://www.loja-exemplo.com.br",
    "https://chat-exemplo.com.br",
    "https://links.loja-exemplo.com.br",
    "https://www.girumo.com.br",
  ];
  const nao = [
    null,
    "",
    "null",
    "http://loja-exemplo.com.br",
    "https://loja-exemplo.com.br:8443",
    "https://outro.loja-exemplo.com.br",
    "https://loja-exemplo.com.br.ataque.com",
    "https://vizinha.com.br",
    "https://links.vizinha.com.br",
    "https://qualquer.vercel.app",
    "http://www.girumo.com.br",
  ];
  for (const o of sim) assert.equal(await store.origemAutorizadaNaLoja(site, o), true, String(o));
  for (const o of nao) assert.equal(await store.origemAutorizadaNaLoja(site, o), false, String(o));

  const { dominios: hosts } = await store.enderecosDaLoja(site);
  assert.deepEqual(hosts, [
    "loja-exemplo.com.br",
    "www.loja-exemplo.com.br",
    "chat-exemplo.com.br",
    "www.chat-exemplo.com.br",
    "links.loja-exemplo.com.br",
    "www.girumo.com.br",
  ]);
});

test("com os dois domínios ativos, mede no de links e no do site, com e sem www", async () => {
  const { loja } = nova();
  const doSite = { tenant_id: loja, purpose: "site", hostname: "loja-exemplo.com.br", alias_hostname: "www.loja-exemplo.com.br" };
  dominios = [{ tenant_id: loja, purpose: "links", hostname: "links.loja-exemplo.com.br", status: "active" }, { ...doSite, status: "active" }];
  assert.deepEqual((await store.enderecosDaLoja(await store.lerSite(loja))).dominios, [
    "links.loja-exemplo.com.br",
    "loja-exemplo.com.br",
    "www.loja-exemplo.com.br",
    "www.girumo.com.br",
  ]);
  const outra = nova().loja;
  dominios = [{ ...doSite, tenant_id: outra, status: "pending" }];
  assert.deepEqual((await store.enderecosDaLoja(await store.lerSite(outra))).dominios, ["www.girumo.com.br"]);
});

test("domínio próprio pendente não autoriza", async () => {
  const { loja } = nova();
  dominios = [{ tenant_id: loja, hostname: "links.loja-exemplo.com.br", status: "pending" }];
  assert.equal(await store.origemAutorizadaNaLoja(await store.lerSite(loja), "https://links.loja-exemplo.com.br"), false);
});

test("marcaDaLoja: 8 caracteres estáveis, sem o id da loja", () => {
  const marca = store.marcaDaLoja("11111111-1111-4111-8111-111111111111");
  assert.match(marca, /^[0-9a-f]{8}$/);
  assert.equal(marca, store.marcaDaLoja("11111111-1111-4111-8111-111111111111"));
  assert.notEqual(marca, store.marcaDaLoja("11111111-1111-4111-8111-111111111112"));
  assert.notEqual(marca, "11111111");
});

test("formulariosLigados devolve host + caminho das páginas ligadas da loja", async () => {
  const { loja } = nova();
  await store.formulariosLigados(loja);
  const p = pedidos.find((x) => x.tabela === "journey_pages")!;
  assert.equal(igual(p.url, "tenant_id"), loja);
  assert.equal(igual(p.url, "form"), "ligado");
});

test("lojaPelaChave: fora do cache pergunta se pode buscar; o não não vai ao banco nem fica no cache", async () => {
  const { loja, chave } = nova();
  assert.equal(await store.lojaPelaChave(chave, async () => false), null);
  assert.equal(pedidos.length, 0);
  assert.equal((await store.lojaPelaChave(chave, async () => true))?.tenantId, loja);
  // No cache, nem pergunta.
  assert.equal((await store.lojaPelaChave(chave, async () => false))?.tenantId, loja);
});

test("a linha que nasce já vem com o aviso ligado e sem link quando a loja não tem política", async () => {
  const { aviso } = await store.lerSite("loja-recem-chegada");
  assert.equal(aviso.modo, "aviso");
  assert.equal(aviso.versao, 1);
  assert.equal(aviso.texto, TEXTO_PADRAO);
  assert.equal(aviso.link, null);
});

test("a linha nasce com o link da política de privacidade da marca", async () => {
  marcas = [{ tenant_id: "loja-com-politica", slug: "loja-exemplo", brand: { politicas: [{ nome: "Privacidade", url: "/privacidade" }] }, menu: [], tracking: {} }];
  ligadas.add("loja-com-politica");
  paginas = [{ tenant_id: "loja-com-politica", path: "/privacidade", status: "no_ar" }];
  assert.equal((await store.lerSite("loja-com-politica")).aviso.link, "https://www.girumo.com.br/s/loja-exemplo/privacidade");
});

test("caminho da loja que não está no ar não vira link: nasce sem, e a tela pede", async () => {
  marcas = [{ tenant_id: "loja-em-rascunho", slug: "loja-exemplo", brand: { politicas: [{ nome: "Privacidade", url: "/privacidade" }] }, menu: [], tracking: {} }];
  ligadas.add("loja-em-rascunho");
  paginas = [{ tenant_id: "loja-em-rascunho", path: "/privacidade", status: "rascunho" }];
  assert.equal((await store.lerSite("loja-em-rascunho")).aviso.link, null);
});

test("com o site da loja na frente, a política só leva o domínio dela se o site busca a página", async () => {
  const casos: [string[] | null, string][] = [
    [null, "https://loja-exemplo.com.br/privacidade"],
    [["/privacidade"], "https://loja-exemplo.com.br/privacidade"],
    [["/comprar"], "https://www.girumo.com.br/s/loja-exemplo/privacidade"],
    [[], "https://www.girumo.com.br/s/loja-exemplo/privacidade"],
  ];
  for (const [i, [front_paths, link]] of casos.entries()) {
    const loja = `loja-na-frente-${i}`;
    marcas = [{ tenant_id: loja, slug: "loja-exemplo", brand: { politicas: [{ nome: "Privacidade", url: "/privacidade" }] }, menu: [], tracking: {} }];
    ligadas.add(loja);
    paginas = [{ tenant_id: loja, path: "/privacidade", status: "no_ar" }];
    dominios = [{ tenant_id: loja, purpose: "site", hostname: "loja-exemplo.com.br", status: "active", front_paths }];
    assert.equal((await store.lerSite(loja)).aviso.link, link, JSON.stringify(front_paths));
  }
});

test("loja que já tem linha não muda: nem ao ler nem ao salvar outra coisa", async () => {
  const { loja } = nova();
  assert.deepEqual((await store.lerSite(loja)).aviso, CONSENT);
  assert.deepEqual((await store.salvarSite(loja, { janelaDias: 30 })).aviso, CONSENT);
  assert.equal(pedidos.filter((p) => p.metodo === "POST" || p.tabela === "site_settings").length, 0);
});
