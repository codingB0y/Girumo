import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { test } from "node:test";

import { ElementoFalso, G, janelaFalsa } from "./falsos";
import { ligarAviso } from "./aviso";
import { medir, type JanelaDaGirumo, type ScriptDaPeca } from "./index";

const BASE = "https://www.girumo.com.br";
const CHROME = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/129.0 Mobile Safari/537.36";
const TEXTO = "Usamos cookies.";
const LOJA = { ligado: true, loja: "abc123", dominios: ["loja-exemplo.com.br"], checkout: [], forms: [] };
const AVISO = { versao: 3, texto: TEXTO, link: "https://loja-exemplo.com.br/privacidade" };

type Escolher = (v: "pode" | "so_medir") => void;
type Opcoes = { aviso?: typeof AVISO | null; cookie?: string; ua?: string; gpc?: boolean; soAviso?: boolean; antes?: "pode" | "so_medir"; semP?: boolean };

async function pagina(o: Opcoes = {}) {
  const guarda = janelaFalsa();
  // Com a chave ao lado: "pode" sem ela não é deste visitante, e a etiqueta o descarta.
  if (o.cookie) Object.assign(guarda.potes, { _gj: G, _gjc: o.cookie });
  const body = new ElementoFalso("body");
  const head = new ElementoFalso("head");
  const ouvintes: Record<string, ((e: unknown) => void)[]> = {};
  const escutar = (tipo: string, fn: (e: unknown) => void) => void (ouvintes[tipo] ||= []).push(fn);
  const fbq: unknown[][] = [];
  const prazos: { fn: () => void; ms: number }[] = [];
  const gtag: unknown[][] = [];
  const corpos: { c: number; cv?: number; e: { t: string }[] }[] = [];
  const abertos: { texto: string; link: string | null; escolher: Escolher; voltar?: unknown }[] = [];
  let fechados = 0;
  const doc = Object.assign(guarda.document, {
    body,
    head,
    readyState: "complete",
    referrer: "",
    baseURI: "https://loja-exemplo.com.br/",
    createElement: (tag: string) => new ElementoFalso(tag),
    querySelectorAll: () => [],
    addEventListener: escutar,
  });
  const history = { state: null, pushState: () => {}, replaceState: () => {} };
  const original = history.pushState;
  const w = {
    document: doc,
    localStorage: guarda.localStorage,
    location: new URL("https://loja-exemplo.com.br/produto"),
    navigator: {
      userAgent: o.ua ?? CHROME,
      maxTouchPoints: 0,
      globalPrivacyControl: o.gpc,
      sendBeacon: (_u: string, corpo: string) => (corpos.push(JSON.parse(corpo)), true),
    },
    history,
    performance: { getEntriesByType: () => [] },
    crypto: webcrypto,
    fetch: async () => ({ ok: true, json: async () => ({ ...LOJA, aviso: o.aviso === undefined ? AVISO : o.aviso }) }),
    setTimeout: (fn: () => void, ms: number) => (prazos.push({ fn, ms }), 1),
    clearTimeout: () => {},
    addEventListener: escutar,
    fbq: (...a: unknown[]) => void fbq.push(a),
    gtag: (...a: unknown[]) => void gtag.push(a),
    Girumo: undefined as JanelaDaGirumo["Girumo"],
    GirumoAviso: undefined as unknown,
  };
  medir(w as unknown as JanelaDaGirumo, BASE, "gs_abcdefghij012345", undefined, o.soAviso);
  if (o.antes) w.Girumo!.consentimento(o.antes);
  await new Promise(setImmediate);
  /** O `p.js` chega como no navegador: entrega-se pela linha de script dele. */
  const chegarP = () => (head.filhos as unknown as ScriptDaPeca<typeof ligarAviso>[]).forEach((s) => s.src.endsWith("/j/p.js") && s.girumo!(ligarAviso));
  if (!o.semP) chegarP();

  const scripts = () => body.filhos.filter((f) => f.tag === "script");
  /** O `a.js` chegou: põe o `GirumoAviso` de mentira e dispara o `onload`. */
  const carregar = () => {
    w.GirumoAviso = (texto: string, link: string | null, escolher: Escolher, voltar?: unknown) => {
      abertos.push({ texto, link, escolher, voltar });
      return () => void fechados++;
    };
    scripts().forEach((s) => s.onload?.());
  };
  const botoes = () => body.filhos.filter((f) => f.tag === "button");
  const disparar = (tipo: string) => (ouvintes[tipo] || []).forEach((fn) => fn({ target: null }));
  const pode = () => [fbq.at(-1)?.[1], (gtag.at(-1)?.[2] as Record<string, string> | undefined)?.ad_storage];
  return { prazos, chegarP, w, guarda, body, head, ouvintes, fbq, gtag, corpos, abertos, scripts, carregar, botoes, disparar, pode, original, fechados: () => fechados };
}

const NEGADO = ["revoke", "denied"];
const DADO = ["grant", "granted"];

test("loja sem aviso: nenhum elemento, nenhuma chamada a fbq ou gtag, a.js não baixa", async () => {
  const p = await pagina({ aviso: null });
  p.disparar("load");
  p.w.Girumo!.consentimento("so_medir");
  assert.deepEqual([p.fbq, p.gtag, p.head.filhos.length, p.body.filhos.length], [[], [], 0, 0]);
});

test("sem resposta: nega, baixa o a.js e abre o aviso; 'pode' concede, grava e põe o botão", async () => {
  const p = await pagina();
  assert.deepEqual(p.pode(), NEGADO);
  assert.deepEqual(p.gtag.at(-1), ["consent", "update", { ad_storage: "denied", analytics_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" }]);
  assert.deepEqual(p.scripts().map((s) => s.src), [`${BASE}/j/a.js`]);
  p.carregar();
  assert.deepEqual([p.abertos.length, p.abertos[0].texto, p.abertos[0].link], [1, TEXTO, AVISO.link]);
  assert.equal(p.botoes().length, 0);

  p.abertos[0].escolher("pode");
  assert.deepEqual(p.pode(), DADO);
  assert.match(p.guarda.potes._gjc, /^1\.3\.[0-9a-z]+$/);
  assert.deepEqual(p.botoes().map((b) => [b.type, b.textContent]), [["button", "Preferências de cookies"]]);
  p.disparar("pagehide");
  assert.deepEqual([p.corpos.at(-1)!.c, p.corpos.at(-1)!.cv], [1, 3]);
});

test("já respondeu a versão atual: sem a.js até clicar no botão, que baixa uma vez e reabre", async () => {
  const p = await pagina({ cookie: "1.3.abc" });
  assert.deepEqual(p.pode(), DADO);
  assert.equal(p.scripts().length, 0);
  const [botao] = p.botoes();
  botao.onclick!();
  botao.onclick!();
  assert.equal(p.scripts().length, 1);
  p.carregar();
  botao.onclick!();
  assert.equal(p.scripts().length, 1);
  assert.equal(p.abertos.length, 2);
  p.abertos[1].escolher("so_medir");
  assert.deepEqual(p.pode(), NEGADO);
  assert.equal(p.botoes().length, 1);
});

test("'só medir' na versão atual nega; 'pode' a um texto antigo nega e pergunta de novo", async () => {
  const so = await pagina({ cookie: "2.3.abc" });
  assert.deepEqual([so.pode(), so.scripts().length, so.botoes().length], [NEGADO, 0, 1]);
  const antigo = await pagina({ cookie: "1.2.abc" });
  assert.deepEqual([antigo.pode(), antigo.scripts().length, antigo.botoes().length], [NEGADO, 1, 0]);
});

test("pixel que chega depois recebe a permissão no load", async () => {
  const p = await pagina({ cookie: "1.3.abc" });
  const antes = p.fbq.length;
  p.disparar("load");
  assert.equal(p.fbq.length, antes + 1);
  assert.deepEqual(p.pode(), DADO);
});

test("fbq ou gtag que lançam ou não existem não derrubam o aviso", async () => {
  const p = await pagina();
  p.w.fbq = undefined as never;
  p.w.gtag = () => {
    throw new Error("da loja");
  };
  p.disparar("load");
  p.carregar();
  p.abertos[0].escolher("pode");
  assert.equal(p.botoes().length, 1);
});

test("a.js que não define o aviso não derruba nada", async () => {
  const p = await pagina();
  p.scripts()[0].onload!();
  assert.equal(p.botoes().length, 0);
});

test("GPC e robô: sem banner nem botão, e GPC nega mesmo com 'pode' guardado", async () => {
  for (const o of [{ gpc: true }, { gpc: true, cookie: "1.3.abc" }, { ua: "Googlebot/2.1" }, { ua: "Chrome-Lighthouse" }]) {
    const p = await pagina(o);
    assert.deepEqual([p.pode(), p.scripts().length, p.botoes().length], [NEGADO, 0, 0], JSON.stringify(o));
  }
});

test("site com aviso próprio, antes da configuração: nada nosso, e a resposta vale", async () => {
  const p = await pagina({ antes: "pode" });
  assert.deepEqual([p.pode(), p.scripts().length, p.botoes().length], [DADO, 0, 0]);
  const so = await pagina({ antes: "so_medir" });
  assert.deepEqual([so.pode(), so.scripts().length, so.botoes().length], [NEGADO, 0, 0]);
});

test("site com aviso próprio, depois: o nosso fecha ou não abre, o botão sai e os eventos param na hora", async () => {
  const aberto = await pagina();
  aberto.carregar();
  aberto.w.Girumo!.consentimento("so_medir");
  assert.deepEqual([aberto.fechados(), aberto.botoes().length, aberto.pode()], [1, 0, NEGADO]);

  const baixando = await pagina();
  baixando.w.Girumo!.consentimento("pode");
  baixando.carregar();
  assert.deepEqual([baixando.abertos.length, baixando.botoes().length, baixando.pode()], [0, 0, DADO]);

  const respondido = await pagina({ cookie: "1.3.abc" });
  respondido.w.Girumo!.consentimento("so_medir");
  assert.deepEqual([respondido.botoes().length, respondido.pode()], [0, NEGADO]);
});

test("o p.js só em loja com aviso; antes dele chegar nada é tocado, e depois vale a resposta de agora", async () => {
  const p = await pagina({ semP: true });
  assert.deepEqual(p.head.filhos.map((s) => s.src), [`${BASE}/j/p.js`]);
  assert.deepEqual([p.fbq, p.scripts().length, p.botoes().length], [[], 0, 0]);
  p.chegarP();
  assert.deepEqual([p.pode(), p.scripts().length], [NEGADO, 1]);
});

test("consentimento antes de o p.js chegar não se perde e conta como aviso próprio", async () => {
  for (const [antes, esperado] of [["pode", DADO], ["so_medir", NEGADO]] as const) {
    for (const depois of [false, true]) {
      const p = await pagina({ semP: true, antes: depois ? undefined : antes });
      // `depois`: com a configuração já aqui, só o p.js a caminho.
      if (depois) p.w.Girumo!.consentimento(antes);
      assert.match(p.guarda.potes._gjc, /^[12]\.3\./);
      p.chegarP();
      assert.deepEqual([p.pode(), p.scripts().length, p.botoes().length], [esperado, 0, 0], `${antes} ${depois}`);
    }
  }
});

test("data-so='aviso': entrada, visita e aviso, sem ouvir cliques, vídeo ou formulário nem vigiar o history", async () => {
  const p = await pagina({ soAviso: true });
  for (const tipo of ["pointerdown", "input", "submit", "timeupdate", "ended", "popstate"]) {
    assert.equal(p.ouvintes[tipo], undefined, tipo);
  }
  assert.equal(p.w.history.pushState, p.original);
  // No toque, só a permissão que vai de novo: nenhum evento.
  assert.equal(p.ouvintes.click.length, 1);
  p.disparar("click");
  assert.equal(p.scripts().length, 1);
  p.disparar("pagehide");
  assert.deepEqual(p.corpos.flatMap((c) => c.e.map((e) => e.t)), ["pagina"]);

  const inteira = await pagina();
  assert.ok(inteira.ouvintes.click);
  assert.notEqual(inteira.w.history.pushState, inteira.original);
});

/** Outra aba deste navegador respondeu: o cookie é o mesmo. */
const outraAba = (p: Awaited<ReturnType<typeof pagina>>, resposta: string) => void (p.guarda.potes._gjc = resposta);

test("o 'só medir' de outra aba revoga nesta: no storage, na volta à aba, no foco e no toque", async () => {
  for (const tipo of ["storage", "pageshow", "visibilitychange", "focus", "click"]) {
    const p = await pagina({ cookie: "1.3.abc" });
    assert.deepEqual(p.pode(), DADO);
    outraAba(p, "2.3.zzzzzz");
    p.disparar(tipo);
    assert.deepEqual(p.pode(), NEGADO, tipo);
  }
});

test("pixel tardio: a permissão vai de novo uns 3 s depois do load", async () => {
  const p = await pagina({ cookie: "1.3.abc" });
  p.disparar("load");
  const depois = p.prazos.filter((x) => x.ms === 3000);
  assert.ok(depois.length > 0);
  const antes = p.fbq.length;
  depois.forEach((x) => x.fn());
  assert.ok(p.fbq.length > antes);
});

test("visita que troca de visitante zera a resposta e reaplica", async () => {
  const p = await pagina({ cookie: "1.3.abc" });
  assert.deepEqual(p.pode(), DADO);
  // Outro endereço da loja trocou o visitante no cookie: o "pode" daqui era do anterior.
  Object.assign(p.guarda.potes, { _gj: "9n5h4abcdefghjkmnpqrstvwxy", _gjc: "0" });
  p.w.Girumo!.evento("whatsapp");
  assert.deepEqual(p.pode(), NEGADO);
});

test("reaberto pelo botão, o a.js recebe quem devolve o foco; aberto sozinho, não", async () => {
  const sozinho = await pagina();
  sozinho.carregar();
  assert.equal(sozinho.abertos[0].voltar, undefined);
  const respondido = await pagina({ cookie: "1.3.abc" });
  const [botao] = respondido.botoes();
  botao.onclick!();
  respondido.carregar();
  botao.onclick!();
  assert.deepEqual(respondido.abertos.map((a) => a.voltar === botao), [true, true]);
});
