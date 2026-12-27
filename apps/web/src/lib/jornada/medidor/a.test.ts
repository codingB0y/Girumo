import assert from "node:assert/strict";
import { before, test } from "node:test";

import type { JanelaDoAviso } from "./aviso";
import { ElementoFalso } from "./falsos";

const body = new ElementoFalso("body");
const conteudo = body.appendChild(new ElementoFalso("main"));
const janela = {} as JanelaDoAviso;

before(async () => {
  Object.assign(globalThis, {
    window: janela,
    document: { body, createElement: (tag: string) => new ElementoFalso(tag) },
    getComputedStyle: () => ({ paddingTop: "8px" }),
  });
  await import("./a");
});

const abrir = (link: string | null = "https://loja-exemplo.com.br/privacidade", escolhas: string[] = []) =>
  janela.GirumoAviso!("<b>Usamos</b> cookies.", link, (v) => void escolhas.push(v));
const achar = (tag: string) => body.todos().filter((e) => e.tag === tag);

test("barra no topo, primeiro filho do body, com os dois botões iguais e o texto como texto", () => {
  body.style.paddingTop = "1em";
  const fechar = abrir();
  const [host, depois] = body.filhos;
  assert.equal(depois, conteudo);
  const barra = host.sombra!.filhos[0];
  assert.deepEqual([barra.atributos.role, barra.atributos["aria-label"]], ["region", "Aviso de cookies"]);
  const recorte = "padding:12px max(12px,env(safe-area-inset-right,0px)) 12px max(12px,env(safe-area-inset-left,0px))";
  for (const regra of ["position:fixed", "top:0", "max-height:60vh", "overflow:auto", "font-size:14px", recorte]) assert.ok(barra.style.cssText.includes(regra), regra);
  assert.equal(body.style.paddingTop, "128px");
  assert.ok(body.todos().some((e) => e.textContent === "<b>Usamos</b> cookies."));
  const [pode, so] = achar("button");
  assert.deepEqual([pode.textContent, so.textContent, pode.type, so.type], ["Pode", "Só medir a visita", "button", "button"]);
  assert.equal(pode.style.cssText, so.style.cssText);
  for (const regra of ["min-height:44px", "flex:1 1 0", "background:#fff"]) assert.ok(pode.style.cssText.includes(regra), regra);
  const [a] = achar("a");
  assert.deepEqual([a.textContent, a.href, a.target, a.rel], ["Política de privacidade", "https://loja-exemplo.com.br/privacidade", "_blank", "noopener noreferrer"]);

  assert.equal(abrir(), fechar);
  assert.equal(body.filhos.length, 2);
  fechar();
  fechar();
  assert.deepEqual([body.filhos.length, body.style.paddingTop], [1, "1em"]);
});

test("sem link https não há link", () => {
  for (const link of [null, "", "http://loja-exemplo.com.br", "javascript:alert(1)"]) {
    const fechar = abrir(link);
    assert.equal(achar("a").length, 0, String(link));
    fechar();
  }
});

test("cada botão responde e fecha; Esc fecha sem responder", () => {
  for (const [i, resposta] of ["pode", "so_medir"].entries()) {
    const escolhas: string[] = [];
    abrir(null, escolhas);
    achar("button")[i].onclick!();
    assert.deepEqual([escolhas, body.filhos.length], [[resposta], 1]);
  }
  const escolhas: string[] = [];
  abrir(null, escolhas);
  const barra = body.filhos[0].sombra!.filhos[0];
  barra.onkeydown!({ key: "Enter" });
  assert.equal(body.filhos.length, 2);
  barra.onkeydown!({ key: "Escape" });
  assert.deepEqual([escolhas, body.filhos.length], [[], 1]);
});

test("abaixo do chat e da sacola", () => {
  const fechar = abrir();
  assert.ok(body.filhos[0].sombra!.filhos[0].style.cssText.includes("z-index:2147482999;"));
  fechar();
});

test("foco: só quando reaberto pelo botão, e volta para ele ao fechar", () => {
  const doc = document as unknown as { activeElement: unknown };
  const focados: string[] = [];
  ElementoFalso.prototype.focus = function (this: ElementoFalso) {
    focados.push(this.atributos.role ?? this.tag);
    // Foco dentro da sombra: o documento vê o host.
    doc.activeElement = this.atributos.role ? body.filhos[0] : this;
  };
  abrir()();
  assert.deepEqual(focados, []);

  const botao = new ElementoFalso("preferencias");
  const reabrir = () => janela.GirumoAviso!("Cookies.", null, () => {}, botao as unknown as HTMLElement);
  reabrir();
  assert.deepEqual([focados, body.filhos[0].sombra!.filhos[0].atributos.tabindex], [["region"], "-1"]);
  achar("button")[0].onclick!();
  assert.deepEqual(focados, ["region", "preferencias"]);

  // Quem já saiu do aviso não é puxado de volta.
  const fechar = reabrir();
  doc.activeElement = conteudo;
  fechar();
  assert.deepEqual(focados, ["region", "preferencias", "region"]);
});
