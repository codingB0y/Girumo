import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

import { montarContexto, type EntradaDoContexto } from "../contexto";
import { lerMarca } from "../marca";
import { modeloInicio } from "../inicio";
import { blocos } from "../partes";
import type { BlocoRico } from "../tipos";
import { modeloArtigo } from "./artigo";
import { blocosDoArtigo, destinoNoTexto } from "./blocos";
import { EXEMPLO_DO_ARTIGO } from "./exemplo";
import { modeloBlog } from "./lista";
import { autor } from "./moldura";

const marca = lerMarca({ nome: "Loja Exemplo", whatsapp: "11900000001" });

function contexto(o: Partial<EntradaDoContexto> = {}) {
  return montarContexto({
    modelo: modeloArtigo, modo: "publica", conteudo: EXEMPLO_DO_ARTIGO, marca, lugar: { uso: "principal", loja: "loja-exemplo" },
    escondidas: [], caminho: "/blog/atual", moldura: { conteudo: modeloBlog.exemplo, escondidas: [] },
    ...o,
  });
}

/** O texto do exemplo e a caixa de quem escreve, como saem. O tema e o cabeçalho ficam de fora de propósito. */
const marcaDoTexto = (modo: "publica" | "previa") => {
  const c = contexto({ modo });
  const html = blocosDoArtigo(c, c.conteudo.corpo as BlocoRico[]).html + autor(c.moldura);
  return createHash("sha256").update(html).digest("hex");
};

test("o artigo de exemplo sai byte a byte como antes", () => {
  assert.equal(marcaDoTexto("publica"), "4e9dfc8e5d45893610427ae9c66b0201eb43bdfd199e7391ae1d1a49cd22cde4");
  assert.equal(marcaDoTexto("previa"), "a05622622f0e1b4e9b1a20f70c4c2f280a154aeb5e3b135e7658e5e98a024d74");
});

const p = (texto: string): BlocoRico => ({ tipo: "paragrafo", texto });
const desenharBlocos = (lista: BlocoRico[], o: Partial<EntradaDoContexto> = {}) => blocosDoArtigo(contexto(o), lista).html;

test("link para o WhatsApp da loja: o número vem de Dados da loja", () => {
  assert.equal(
    desenharBlocos([p("[Fale](whatsapp:Ol%C3%A1%20%28oi%29) e [já](whatsapp:)")]),
    '<p><a href="https://wa.me/5511900000001?text=Ol%C3%A1%20(oi)" rel="noopener">Fale</a> e <a href="https://wa.me/5511900000001" rel="noopener">já</a></p>',
  );
  // Codificação quebrada vira link sem mensagem; sem número na loja, só o texto.
  assert.equal(destinoNoTexto(contexto(), "whatsapp:%E0%A4"), "https://wa.me/5511900000001");
  assert.equal(desenharBlocos([p("[Fale](whatsapp:oi)")], { marca: lerMarca({ nome: "Loja Exemplo" }) }), "<p>Fale</p>");
  // O formato antigo segue como estava.
  assert.match(desenharBlocos([p("[x](whatsapp://send?phone=5511900000001)")]), /href="whatsapp:\/\/send\?phone=5511900000001"/);
});

test("fora do artigo o destino do WhatsApp da loja nunca vira href", () => {
  assert.equal(blocos({ t: [p("[Fale](whatsapp:oi)")] }, "t"), "<p>Fale</p>");
  const conteudo = Object.fromEntries(
    Object.entries(modeloInicio.exemplo).map(([id, v]) => [id, typeof v === "string" ? `${v} [Fale](whatsapp:oi)` : v]),
  );
  const c = contexto({ modelo: modeloInicio, conteudo, moldura: null, caminho: "/" });
  const html = modeloInicio.corpo(c);
  assert.match(html, / Fale</, "o texto com marcas perde o link e fica");
  assert.doesNotMatch(html, /href="whatsapp:/);
});
