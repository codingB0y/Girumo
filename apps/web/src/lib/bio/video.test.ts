import assert from "node:assert/strict";
import { test } from "node:test";

import { documentoBio, type DadosRender, type LinkBio, MODELOS, PALETAS } from "@/lib/bio/documento";
import { validarLink } from "@/lib/bio/editor";
import { IDS, dadosFalsos, dadosPiorCaso } from "@/test/bio-dados-falsos";
import { renderPaginaBio } from "./render";
import { scriptDaPagina } from "./render/script";
import { lerVideo } from "./video";

const MP4 = "https://loja.exemplo.com.br/video/caminho.mp4";
const YT = "dQw4w9WgXcQ";
const ID_VIDEO = "f6a7b8c9-d0e1-4f2a-9b3c-5d6e7f809102";

function comVideo(video: string, foto: { id: string; foco: null } | null = { id: "fachada-falsa", foco: null }): DadosRender {
  const d = dadosFalsos();
  const links: LinkBio[] = d.documento.links.map((l) => (l.tipo === "endereco" ? { ...l, video, foto } : l));
  return { ...d, documento: { ...d.documento, links } };
}
const pagina = (d: DadosRender, modo: "publica" | "previa" = "publica") =>
  renderPaginaBio(d, { modo, nonce: null, animarEntrada: false });

test("lerVideo: YouTube, Shorts, Vimeo e arquivo; sem esquema e http viram https", () => {
  assert.deepEqual(lerVideo(`https://www.youtube.com/watch?v=${YT}`)?.video, { tipo: "player", src: `https://www.youtube-nocookie.com/embed/${YT}?rel=0`, emPe: false });
  assert.deepEqual(lerVideo(`youtube.com/shorts/${YT}?feature=share`)?.video, { tipo: "player", src: `https://www.youtube-nocookie.com/embed/${YT}?rel=0`, emPe: true });
  assert.deepEqual(lerVideo("https://vimeo.com/123456")?.video, { tipo: "player", src: "https://player.vimeo.com/video/123456?dnt=1", emPe: false });
  for (const bruto of [MP4, MP4.replace("https://", ""), MP4.replace("https", "http"), `  ${MP4} `]) {
    assert.deepEqual(lerVideo(bruto), { href: MP4, video: { tipo: "arquivo", src: MP4 } }, bruto);
  }
});

test("lerVideo recusa o que a página não toca ou não deve abrir", () => {
  for (const ruim of [
    "", "   ", null, undefined, 3, "video", "https://www.instagram.com/reel/abc/", "https://loja.exemplo.com.br/video",
    "javascript:alert(1)//x.mp4", "data:video/mp4;base64,AAAA", "https://a:b@loja.exemplo.com.br/x.mp4", "https://localhost/x.mp4",
    `https://loja.exemplo.com.br/${"a".repeat(300)}.mp4`,
  ]) {
    assert.equal(lerVideo(ruim), null, String(ruim));
  }
});

test("documento: endereço salvo antes do campo segue igual; vídeo inválido aponta o campo; botão de vídeo exige o link", () => {
  const antigo = dadosFalsos().documento;
  assert.deepEqual(documentoBio.parse(antigo), antigo);
  const r = documentoBio.safeParse(comVideo("https://www.instagram.com/reel/abc/").documento);
  assert.equal(r.success, false);
  assert.equal(r.error?.issues[0].path.join("."), "links.3.video");
  const botao: LinkBio = { id: ID_VIDEO, tipo: "video", titulo: "Conheça a loja", sub: "", icone: "video", ativo: true, video: "" };
  assert.deepEqual(validarLink(botao), { ok: false, erros: { video: "Cole um link do YouTube, do Vimeo ou de um arquivo .mp4." } });
  assert.deepEqual(validarLink({ ...botao, video: "loja.exemplo.com.br/video/caminho.mp4" }), { ok: true, link: { ...botao, video: MP4 } });
});

for (const modelo of MODELOS) {
  const no = (d: DadosRender): DadosRender => ({ ...d, documento: { ...d.documento, modelo, paleta: PALETAS[modelo][0] } });

  test(`${modelo}: arquivo no Como chegar usa a foto de capa; sem foto, mostra o primeiro quadro`, () => {
    const html = pagina(no(comVideo(MP4)));
    assert.match(html, new RegExp(`-caminho"><video class="lk-video" src="${MP4}" poster="[^"]*fachada-falsa[^"]*" preload="none" controls playsinline aria-label="Como chegar na loja"></video><address><b>Rua Exemplo, 100</b>\nCentro`));
    assert.equal(html.match(/fachada-falsa/g)?.length, 1, "a foto não sai de novo em cima do vídeo");
    assert.match(pagina(no(comVideo(MP4, null))), new RegExp(`src="${MP4}#t=0\\.1" preload="metadata"`));
  });

  test(`${modelo}: YouTube vira player preguiçoso e a foto continua; botão de vídeo abre ali mesmo, sem mapa`, () => {
    const html = pagina(no(comVideo(`https://youtu.be/${YT}`)));
    assert.match(html, new RegExp(`<iframe class="lk-video lk-video--deitado" src="https://www\\.youtube-nocookie\\.com/embed/${YT}\\?rel=0" title="Como chegar na loja" loading="lazy"`));
    assert.match(html, /<img [^>]*fachada-falsa/);
    const d = dadosFalsos();
    const botao: LinkBio = { id: ID_VIDEO, tipo: "video", titulo: `"><b>x</b>`, sub: "", icone: "video", ativo: true, video: `https://www.youtube.com/shorts/${YT}` };
    const so = pagina(no({ ...d, documento: { ...d.documento, links: [botao] } }));
    assert.match(so, new RegExp(`<summary class="[a-z-]+" data-link="${ID_VIDEO}" data-tipo="video">`));
    assert.match(so, /<iframe class="lk-video" /);
    assert.doesNotMatch(so, /Google Maps|<b>x<\/b>/);
  });

  test(`${modelo}: a prévia não carrega player nem arquivo; link inválido some sem derrubar o endereço`, () => {
    for (const v of [MP4, `https://youtu.be/${YT}`]) {
      const previa = pagina(no(comVideo(v)), "previa");
      assert.doesNotMatch(previa, /<iframe|<video|<script/);
      assert.match(previa, / class="lk-video/);
    }
    const html = pagina(no(comVideo("javascript:alert(1)")));
    assert.doesNotMatch(html, /lk-video|javascript:/);
    assert.match(html, /<address>/);
  });

  test(`${modelo}: pior caso com vídeo, Pixel e GA4 cabe em 40 KB`, () => {
    const d = no(dadosPiorCaso());
    const links = d.documento.links.map((l) => (l.tipo === "endereco" ? { ...l, video: `https://loja.exemplo.com.br/${"a".repeat(80)}.mp4` } : l));
    const rastreio = { metaPixelId: "1".repeat(20), ga4Id: "G-" + "A".repeat(28) };
    const bytes = Buffer.byteLength(pagina({ ...d, documento: { ...d.documento, links, rastreio } }));
    assert.ok(bytes <= 40 * 1024, `${bytes} bytes`);
  });
}

test("página sem vídeo não leva o CSS nem o JS do vídeo", () => {
  const html = pagina(dadosFalsos());
  assert.doesNotMatch(html, /lk-video|"toggle"/);
  assert.ok(html.includes(IDS.endereco));
});

test("fechar o <details> pausa o arquivo e recarrega o player; abrir não mexe", () => {
  const ouvintes: Record<string, (e: unknown) => void> = {};
  const document = { getElementById: () => null, addEventListener: (n: string, f: (e: unknown) => void) => (ouvintes[n] = f) };
  new Function("document", "addEventListener", scriptDaPagina({ rastreio: null, video: true }))(document, () => {});
  let pausas = 0;
  let recargas = 0;
  const player = { get src() { return "x"; }, set src(_v: string) { recargas++; } };
  const alvo = (open: boolean, tem: "video" | "iframe") => ({
    target: { open, querySelector: (s: string) => (s !== tem ? null : tem === "video" ? { pause: () => pausas++ } : player) },
  });
  ouvintes.toggle(alvo(true, "video"));
  ouvintes.toggle(alvo(true, "iframe"));
  assert.deepEqual([pausas, recargas], [0, 0]);
  ouvintes.toggle(alvo(false, "video"));
  ouvintes.toggle(alvo(false, "iframe"));
  assert.deepEqual([pausas, recargas], [1, 1]);
});
