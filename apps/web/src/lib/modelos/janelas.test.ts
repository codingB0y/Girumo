import assert from "node:assert/strict";
import { test } from "node:test";

import { montarContexto } from "./contexto";
import { comJanelas, SCRIPT_DAS_JANELAS } from "./janelas";
import { lerMarca } from "./marca";
import { MODELOS_PRONTOS } from "./registro";
import { renderPagina } from "./render";
import { problemasDoHtml } from "./teste/conferir";
import { modeloDeTeste } from "./teste/modelo-de-teste";
import type { Modelo, ModoDaPagina } from "./tipos";

const NONCE = "bm9uY2UtZG8tdGVzdGUtMTIz";
const JANELA = '<button type="button" popovertarget="j">Abrir</button><div class="player" id="j" popover role="dialog">Oi</div>';

function pagina(o: Partial<Modelo>, modo: ModoDaPagina = "publica"): string {
  const modelo = { ...modeloDeTeste, ...o };
  const contexto = montarContexto({ modelo, modo, conteudo: modelo.exemplo, marca: lerMarca({ nome: "Loja Exemplo" }), lugar: { uso: "girumo", loja: "loja-exemplo" }, escondidas: [] });
  const busca = { titulo: "", descricao: "", imagem: null, indexar: false, canonica: null };
  return renderPagina({ modelo, contexto, busca, medidor: null, rastreio: { pixel: null, ga4: null } }, { modo, nonce: modo === "publica" ? NONCE : null });
}

test("a regra da janela aberta vale também para o <dialog> que toma o lugar dela", () => {
  const css = comJanelas(".player:popover-open{display:flex}html:has(.player:popover-open),html:has(.lb:popover-open){overflow:hidden}");
  assert.ok(css.startsWith(".player:is(:popover-open,[open]){display:flex}html:has(.player:is(:popover-open,[open])),html:has(.lb:is(:popover-open,[open])){overflow:hidden}"));
  // O escuro é da janela, e quem não tem `popover` não vê nenhuma solta na página.
  assert.match(css, /\[popover\]::before\{content:"";position:fixed;inset:0;z-index:-1\}/);
  assert.match(css, /@supports not selector\(:popover-open\)\{\[popover\]:not\(\[open\]\)\{display:none\}/);
});

test("a página com janela leva o script dela antes do script do modelo; a sem janela e a prévia não levam", () => {
  const css = ".player:popover-open{display:flex}";
  const com = pagina({ corpo: () => JANELA, css });
  assert.ok(com.includes(`<script nonce="${NONCE}">${SCRIPT_DAS_JANELAS}</script><script nonce="${NONCE}">${modeloDeTeste.script}</script>`));
  assert.ok(com.includes(`<style nonce="${NONCE}">${comJanelas(css)}</style>`));
  assert.deepEqual(problemasDoHtml(com), []);
  for (const html of [pagina({ css }), pagina({ corpo: () => JANELA, css }, "previa")]) {
    assert.equal(html.includes(SCRIPT_DAS_JANELAS), false);
    assert.equal(html.includes("::before{content:\"\";position:fixed"), false);
  }
});

test("o script é um só, sem dado de loja, e não quebra a página", () => {
  assert.doesNotThrow(() => new Function(SCRIPT_DAS_JANELAS));
  assert.doesNotMatch(SCRIPT_DAS_JANELAS, /<\/?script|^ /m);
});

/** Um pseudo-elemento só: se um modelo usasse o `::before` da janela, tiraria o escuro dela. */
test("nenhum modelo usa o ::before de uma janela", () => {
  for (const [id, pronto] of Object.entries(MODELOS_PRONTOS)) {
    assert.doesNotMatch(pronto!.modelo.css, /\.(?:player|lb|escolha|ficha)(?::[\w-]+(?:\([^)]*\))?)*::before/, id);
  }
});
