import assert from "node:assert/strict";
import { test } from "node:test";

import { modeloArtigo } from "../blog/artigo";
import { camposDoModelo, conteudoSeguro, fotosDoConteudo, pendencias } from "../campos";
import { mudarCampo } from "../editor";
import { faltaParaPublicar } from "../publicar";
import { lerMarca } from "../marca";
import type { BlocoRico, Conteudo } from "../tipos";
import { BLOCO, blocoVazio, contarPalavras } from "./blocos";
import { blocoNovo, TIPOS_DE_BLOCO } from "./edicao";

type Video = Extract<BlocoRico, { tipo: "video" }>;
const capa = { midia: "abc", alt: "Pessoa mostrando peças" };
const video = (o: Partial<Video> = {}): Video => ({
  tipo: "video", video: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", capa, titulo: "Como separar o pedido", ...o,
});
const com = (...corpo: BlocoRico[]): Conteudo => ({ ...modeloArtigo.exemplo, capa: { midia: "capa", alt: "capa" }, corpo });
const doCorpo = (c: Conteudo) => pendencias(modeloArtigo, c, []).filter((p) => p.campo.startsWith("corpo"));

test("esquema: aceita rascunho e normaliza o link; recusa o que a página não toca e chave a mais", () => {
  assert.ok(BLOCO.safeParse({ tipo: "video", video: "", capa: null, titulo: "" }).success);
  const lido = BLOCO.parse(video({ video: "  youtu.be/dQw4w9WgXcQ ", texto: "1 minuto" }));
  assert.equal((lido as Video).video, "https://youtu.be/dQw4w9WgXcQ");
  assert.equal((BLOCO.parse(video({ video: "http://loja-exemplo.com.br/a.mp4" })) as Video).video, "https://loja-exemplo.com.br/a.mp4");
  for (const ruim of [
    video({ video: "https://loja-exemplo.com.br/pagina" }), video({ video: "javascript:alert(1)" }),
    video({ titulo: "a".repeat(61) }), video({ texto: "a".repeat(81) }), { ...video(), autoplay: true },
    { tipo: "video", video: "", titulo: "" },
  ]) assert.equal(BLOCO.safeParse(ruim).success, false, JSON.stringify(ruim));
});

test("bloco novo de vídeo é conteúdo, e só o que a loja escreveu conta como palavra", () => {
  assert.deepEqual(blocoNovo("video"), { tipo: "video", video: "", capa: null, titulo: "" });
  assert.ok(TIPOS_DE_BLOCO.some((t) => t.tipo === "video" && t.nome === "Vídeo"));
  assert.equal(blocoVazio(blocoNovo("video")), false);
  assert.equal(contarPalavras([video({ texto: "bem curto" })]), 6);
});

test("publicar: falta vídeo ou capa, capa de exemplo, capa sem descrição", () => {
  assert.deepEqual(doCorpo(com(video())), []);
  const motivos = doCorpo(com(
    video({ video: "" }), video({ capa: null }), video({ capa: { exemplo: "capa.svg" } }), video({ capa: { midia: "abc", alt: " " } }),
  )).map((p) => [p.campo, p.motivo]);
  assert.deepEqual(motivos, [["corpo.0", "falta"], ["corpo.1", "falta"], ["corpo.2", "exemplo"], ["corpo.3", "sem_descricao"]]);
  const [falta] = faltaParaPublicar({
    modelo: modeloArtigo, conteudo: com(video({ capa: null })), confirmadas: [], escondidas: [],
    marca: lerMarca({ nome: "Loja Exemplo", whatsapp: "11900000001" }), grupos: {}, chats: [], caminhos: ["/blog"],
  }).filter((f) => f.campo === "corpo.0");
  assert.match(falta.aviso ?? "", /vídeo e a capa/);
});

test("a capa do vídeo entra na conferência de mídia de outra loja", () => {
  const fotos = fotosDoConteudo(camposDoModelo(modeloArtigo), com(video(), video({ capa: null }), video({ capa: { exemplo: "capa.svg" } })));
  assert.deepEqual(fotos.filter((f) => f.campo.startsWith("corpo")), [{ campo: "corpo.0.capa", midia: "abc" }]);
});

test("o editor muda o link e a capa dentro do bloco; o rascunho lido guarda o bloco", () => {
  const antes = com(blocoNovo("video"));
  const depois = mudarCampo(mudarCampo(antes, "corpo.0.video", "https://youtu.be/dQw4w9WgXcQ"), "corpo.0.capa", capa);
  assert.deepEqual((depois.corpo as BlocoRico[])[0], video({ video: "https://youtu.be/dQw4w9WgXcQ", titulo: "" }));
  assert.deepEqual(conteudoSeguro(modeloArtigo, depois).corpo, depois.corpo);
});
