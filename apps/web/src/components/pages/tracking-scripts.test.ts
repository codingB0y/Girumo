import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { montarGv } from "@/lib/jornada/codigo";

import { porEtiqueta, porRastreadores, semGvNaUrl } from "./tracking-scripts";

type Falso = { src?: string; async?: boolean; nonce?: string; dataset: Record<string, string> };

function documentoFalso() {
  const postos: Falso[] = [];
  const doc = {
    createElement: (): Falso => ({ dataset: {} }),
    querySelector: (s: string) => (s === "script[data-girumo]" && postos.find((p) => p.dataset.girumo)) || null,
    head: { appendChild: (s: Falso) => postos.push(s) },
  };
  return { doc: doc as unknown as Document, postos };
}

test("etiqueta: um script só, com a chave da loja e o nonce, por mais que o efeito rode de novo", () => {
  const { doc, postos } = documentoFalso();
  porEtiqueta(doc, "gs_abcdefghij012345", "bm9uY2U=");
  porEtiqueta(doc, "gs_abcdefghij012345", "bm9uY2U=");
  assert.deepEqual(postos, [{ src: "/j/t.js", async: true, nonce: "bm9uY2U=", dataset: { girumo: "gs_abcdefghij012345" } }]);
});

test("etiqueta: sem chave, nenhum script; sem nonce, sem o atributo", () => {
  const { doc, postos } = documentoFalso();
  porEtiqueta(doc, undefined, "bm9uY2U=");
  assert.deepEqual(postos, []);
  porEtiqueta(doc, "gs_abcdefghij012345", null);
  assert.equal("nonce" in postos[0], false);
});

test("a página lê a chave junto com o dono do host, e só passa a prop quando ela existe", () => {
  const pagina = readFileSync(path.join(process.cwd(), "src/app/p/[slug]/page.tsx"), "utf8");
  assert.match(pagina, /Promise\.all\(\[\s*hostServesTenant\([^;]+chaveDaEtiqueta\(page\.tenant_id\),?\s*\]\)/);
  assert.match(pagina, /const daJornada = etiqueta \? \{ etiqueta \} : null;[\s\S]+<TrackingScripts[^>]+\{\.\.\.daJornada\}/);
});

function janelaFalsa(busca: string) {
  const ouvintes: Record<string, () => void> = {};
  const prazos: (() => void)[] = [];
  const w = {
    location: { href: `https://www.girumo.com.br/p/kits${busca}` },
    history: { state: { do: "next" }, replaceState: (_e: unknown, _t: string, url: string) => void (w.location.href = url) },
    setTimeout: (f: () => void) => prazos.push(f),
  };
  const etiqueta = { addEventListener: (tipo: string, f: () => void) => void (ouvintes[tipo] = f) } as unknown as HTMLScriptElement;
  const vistos: string[] = [];
  return { w: w as unknown as Window, etiqueta, ouvintes, prazos, vistos, seguir: () => void vistos.push(w.location.href) };
}
const GV = montarGv("7k3f2".padEnd(26, "a"), "8m4g3".padEnd(26, "b"), "0a1b2c3d", new Date());
const LIMPA = "https://www.girumo.com.br/p/kits?utm_source=ig&q=a%20b";

test("Pixel: sem gv, na hora e com a URL como veio, com ou sem etiqueta", () => {
  for (const busca of ["", "?gv=promo", "?utm_source=ig&q=a%20b"]) {
    const j = janelaFalsa(busca);
    semGvNaUrl(j.w, j.etiqueta, j.seguir);
    assert.deepEqual(j.vistos, [`https://www.girumo.com.br/p/kits${busca}`]);
    assert.equal(j.prazos.length, 0);
  }
});

test("Pixel: com gv, espera a etiqueta executar (ou falhar, ou o prazo) e vê a URL sem ele, uma vez", () => {
  for (const fim of ["load", "error", "prazo"]) {
    const j = janelaFalsa(`?utm_source=ig&gv=${GV}&q=a%20b`);
    semGvNaUrl(j.w, j.etiqueta, j.seguir);
    assert.deepEqual(j.vistos, [], "a etiqueta ainda não leu o gv");
    assert.match(j.w.location.href, /gv=/);
    if (fim !== "prazo") j.ouvintes[fim]();
    j.prazos[0]();
    assert.deepEqual(j.vistos, [LIMPA]);
  }
});

test("Pixel: com gv e sem etiqueta (loja desligada ou não lida), tira na hora", () => {
  const j = janelaFalsa(`?utm_source=ig&gv=${GV}&q=a%20b`);
  semGvNaUrl(j.w, null, j.seguir);
  assert.deepEqual(j.vistos, [LIMPA]);
});

// --- O aviso de cookies -------------------------------------------------------------------------

/** `window` e `document` de mentira para o que `porRastreadores` toca. */
function rastreadores(aviso?: { pode: boolean }) {
  const postos: { textContent?: string; src?: string }[] = [];
  const janela: { dataLayer?: ArrayLike<unknown>[] } = {};
  const antes = { window: globalThis.window, document: globalThis.document };
  Object.assign(globalThis, {
    window: janela,
    document: { createElement: () => ({}), head: { appendChild: (s: { src?: string }) => postos.push(s) } },
  });
  try {
    porRastreadores("123456789012345", "G-ABC123DEF4", null, aviso);
  } finally {
    Object.assign(globalThis, antes);
  }
  const fila = janela.dataLayer ?? [];
  return { pixel: postos[0].textContent ?? "", fila, comandos: fila.map((a) => Array.from(a)[0]) };
}

test("sem aviso, o Pixel e o GA4 entram como antes", () => {
  const r = rastreadores();
  assert.ok(r.pixel.includes("'https://connect.facebook.net/en_US/fbevents.js');fbq('init','123456789012345');fbq('track','PageView');"));
  assert.doesNotMatch(r.pixel, /consent/);
  assert.deepEqual(r.comandos, ["js", "config"]);
});

test("GA4: todo comando vai como `arguments`, com ou sem aviso; array o gtag.js descarta calado", () => {
  for (const aviso of [undefined, { pode: true }, { pode: false }]) {
    for (const comando of rastreadores(aviso).fila) assert.equal(Object.prototype.toString.call(comando), "[object Arguments]");
  }
});

test("com aviso sem 'pode', revoga antes do init e nega o GA4 antes do config, como `arguments`", () => {
  const r = rastreadores({ pode: false });
  assert.ok(r.pixel.includes("fbq('consent','revoke');fbq('init',"));
  assert.deepEqual(r.comandos, ["consent", "js", "config"]);
});

test("com aviso e 'pode', nada negado, e o gtag aceita o update da etiqueta", () => {
  const r = rastreadores({ pode: true });
  assert.doesNotMatch(r.pixel, /consent/);
  assert.deepEqual(r.comandos, ["js", "config"]);
});
