/**
 * Compara um modelo de página com a página original, ponto a ponto, em quatro larguras.
 *
 *   node infra/scripts/comparar-modelo.mjs --modelo <id> --original <url> --conteudo <arquivo.json> [--saida <pasta>]
 *
 * O modelo é desenhado direto por `renderPagina`, sem banco. O conteúdo e as fotos reais ficam FORA do repositório,
 * assim como as imagens geradas. O arquivo de conteúdo:
 *   { "conteudo": {…}, "marca": {…}, "escondidas": [], "grupos": {}, "midias": { "<id de mídia>": "<arquivo, relativo a ele>" },
 *     "produtos": [], "venda": { "sacola": "…", "links": { "<sku>": "https://…" } },
 *     "caminho": "/blog/…", "artigos": [], "blog": { <conteúdo da página do blog, a moldura do artigo> }, "url": "https://…",
 *     "datas": { "publicadoEm": "…", "atualizadoEm": "…" }, "arquivos": { "/<caminho>": "<arquivo>" }, "telas": { "<nome>": { "original": {…}, "modelo": {…} } } }
 * `telas` é para a página com mais de uma tela (quiz): cada lado diz como chegar nela, sem a página publicada ter nada
 * para isso. Por lado: `sessao` ({ chave: valor } no sessionStorage antes de abrir), `clicar` (seletores, em ordem),
 * `avancar` (ms de relógio depois dos cliques) e `esconder` (seletores fora da foto nos dois lados, como um elemento
 * fixo que está fora da tela de quem visita). Sem `telas`, a página é fotografada como abre.
 * Sai com 1 se alguma largura tiver 0,5% ou mais de pontos diferentes, e com 2 se a comparação não vale: página que não
 * respondeu, imagem que não abriu ou mídia que faltou (dois buracos iguais dariam 0%).
 */
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { chromium } from "@playwright/test";
import { register } from "tsx/cjs/api";

const LARGURAS = [360, 390, 768, 1280];
const LIMITE = 0.5;
/** Folga por canal (0..255) para o arredondamento de cor e de reamostragem. */
const FOLGA = 8;
const ORIGEM = "https://modelo.comparador.test";
const NONCE = "Y29tcGFyYWRvci1kZS1tb2RlbG8=";
const REPO = realpathSync(fileURLToPath(new URL("../..", import.meta.url)));
const WEB = join(REPO, "apps/web");
const TIPOS = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".avif": "image/avif",
  ".svg": "image/svg+xml", ".woff2": "font/woff2",
};

function sair(mensagem) {
  console.error(mensagem);
  process.exit(2);
}

function foraDoRepo(caminho, oQue) {
  let real = resolve(caminho);
  try {
    real = realpathSync(real);
  } catch {
    // Ainda não existe.
  }
  if (real === REPO || real.startsWith(REPO + sep)) sair(`${oQue} tem de ficar fora do repositório: ${real}`);
  return real;
}

const { values: op } = parseArgs({
  options: { modelo: { type: "string" }, original: { type: "string" }, conteudo: { type: "string" }, saida: { type: "string" } },
});
if (!op.modelo || !op.original || !op.conteudo) sair("Uso: --modelo <id> --original <url> --conteudo <arquivo> [--saida <pasta>]");

const arquivo = foraDoRepo(op.conteudo, "O conteúdo");
const saida = foraDoRepo(op.saida ?? join(tmpdir(), `comparar-${op.modelo}`), "A saída");
mkdirSync(saida, { recursive: true });
const dados = JSON.parse(readFileSync(arquivo, "utf8"));

// Os módulos do app são TypeScript com o alias `@/`, resolvido pelo tsconfig dele.
process.env.TSX_TSCONFIG_PATH = join(WEB, "tsconfig.json");
register();
const importar = createRequire(join(WEB, "src/lib/modelos/registro.ts"));
const [{ modeloPronto }, { montarContexto }, { lerMarca }, { renderPagina }] =
  ["./registro.ts", "./contexto.ts", "./marca.ts", "./render.ts"].map((m) => importar(m));

const modelo = modeloPronto(op.modelo)?.modelo;
if (!modelo) sair(`Modelo desconhecido: ${op.modelo}`);
const marca = lerMarca(dados.marca);
const contexto = montarContexto({
  modelo, modo: "publica", conteudo: dados.conteudo, marca, lugar: { uso: "principal", loja: "loja-exemplo" },
  escondidas: dados.escondidas ?? [], grupos: dados.grupos ?? {}, produtos: dados.produtos ?? [], venda: dados.venda ?? null, filho: dados.filho ?? null,
  // Blog e artigo: a moldura, a lista, o endereço e as datas, que na página pública vêm do banco.
  moldura: dados.blog ? { conteudo: dados.blog, escondidas: [] } : null,
  artigos: dados.artigos ?? [], url: dados.url ?? null, datas: dados.datas ?? null, caminho: dados.caminho,
});
const html = renderPagina(
  {
    modelo, contexto, medidor: null, rastreio: { pixel: null, ga4: null },
    busca: { titulo: marca.nome, descricao: "", imagem: null, indexar: false, canonica: null },
  },
  { modo: "publica", nonce: NONCE },
);

const bloqueados = new Set();
const faltando = new Set();

function doDisco(rota, caminho) {
  try {
    return rota.fulfill({ body: readFileSync(caminho), contentType: TIPOS[extname(caminho).toLowerCase()] ?? "application/octet-stream" });
  } catch {
    faltando.add(caminho);
    return rota.fulfill({ status: 404, body: "" });
  }
}

function servirModelo(rota) {
  const url = new URL(rota.request().url());
  if (url.origin !== ORIGEM) return rota.abort();
  if (url.pathname === "/") return rota.fulfill({ body: html, contentType: "text/html; charset=utf-8" });
  if (Object.hasOwn(dados.arquivos ?? {}, url.pathname)) return doDisco(rota, resolve(dirname(arquivo), dados.arquivos[url.pathname]));
  const daMidia = url.pathname === "/_next/image" ? url.searchParams.get("url") : url.pathname;
  const id = /^\/api\/p\/media\/([A-Za-z0-9_-]+)$/.exec(daMidia ?? "")?.[1];
  if (id) return doDisco(rota, resolve(dirname(arquivo), dados.midias?.[id] ?? `sem-midia-${id}`));
  const publico = resolve(WEB, "public", `.${url.pathname}`);
  return publico.startsWith(join(WEB, "public") + sep) ? doDisco(rota, publico) : rota.abort();
}

/**
 * A original no ar só se lê: só GET e HEAD da própria origem, e nada de `/api/`. Medição, contagem e formulário dela
 * ficariam nas métricas da loja; widget e pixel de fora não são desenho da página.
 */
function soDaOrigem(origem) {
  return (rota) => {
    const de = new URL(rota.request().url());
    const leitura = ["GET", "HEAD"].includes(rota.request().method()) && !de.pathname.startsWith("/api/");
    if (de.origin === origem && leitura) return rota.continue();
    bloqueados.add(de.origin === origem ? `${de.host}${de.pathname}` : de.host);
    return rota.abort();
  };
}

const avisoDosBloqueados = () => (bloqueados.size ? `\nBloqueados (fora da origem da original): ${[...bloqueados].join(", ")}` : "");

/**
 * O que a página manda ao fechar (`sendBeacon`, `fetch` com `keepalive`) escapa do `route` do navegador. Na original o
 * envio é desligado dentro dela: rodado contra um servidor local, nenhum POST chega.
 */
function semEnvio() {
  navigator.sendBeacon = () => true;
  const buscar = window.fetch;
  window.fetch = (alvo, opcoes) => {
    const pedido = new Request(alvo, opcoes);
    return ["GET", "HEAD"].includes(pedido.method) ? buscar(pedido) : Promise.reject(new TypeError("envio desligado"));
  };
}

async function fotografar(navegador, endereco, largura, rotas, passos = {}) {
  const contexto = await navegador.newContext({
    viewport: { width: largura, height: 800 }, deviceScaleFactor: 1, reducedMotion: "reduce", bypassCSP: true,
    ...(process.env.HTTPS_PROXY && endereco.startsWith("http") && !endereco.startsWith(ORIGEM)
      ? { proxy: { server: process.env.HTTPS_PROXY, bypass: "localhost,127.0.0.1" } }
      : {}),
  });
  const pagina = await contexto.newPage();
  await pagina.route("**/*", rotas);
  if (!endereco.startsWith(ORIGEM)) await pagina.addInitScript(semEnvio);
  if (passos.sessao) {
    await pagina.addInitScript((s) => Object.entries(s).forEach(([k, v]) => sessionStorage.setItem(k, v)), passos.sessao);
  }
  if (passos.avancar) await pagina.clock.install();
  const resposta = await pagina.goto(endereco, { waitUntil: "load" });
  if (!resposta?.ok()) sair(`A página respondeu ${resposta?.status() ?? "nada"}: ${endereco}`);
  await pagina.addStyleTag({ content: "*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}" });
  // Parado antes do clique: senão o relógio segue sozinho e a tela passa antes da foto.
  if (passos.avancar) await pagina.clock.pauseAt(Date.now() + 60_000);
  for (const seletor of passos.clicar ?? []) await pagina.click(seletor);
  if (passos.avancar) await pagina.clock.runFor(passos.avancar);
  if (passos.esconder) await pagina.addStyleTag({ content: `${passos.esconder.join(",")}{display:none!important}` });
  await pagina.evaluate(async () => {
    // Imagem sem endereço (a moldura vazia de uma janela) não é imagem da página.
    const imagens = [...document.images].filter((i) => i.getAttribute("src"));
    imagens.forEach((i) => Object.assign(i, { loading: "eager", decoding: "sync" }));
    await Promise.all(imagens.map((i) => i.decode().catch(() => {})));
    await document.fonts.ready;
  });
  await pagina.waitForLoadState("networkidle");
  await pagina.waitForTimeout(500);
  const quebradas = await pagina.evaluate(() =>
    [...document.images].filter((i) => i.getAttribute("src") && !i.naturalWidth).map((i) => i.currentSrc || i.src));
  if (quebradas.length) sair(`Imagem que não abriu em ${largura}px: ${quebradas.join(", ")}${avisoDosBloqueados()}`);
  if (faltando.size) sair(`Faltou arquivo: ${[...faltando].join(", ")}`);
  const png = await pagina.screenshot({ fullPage: true, animations: "disabled" });
  await contexto.close();
  return png;
}

/** A conta é feita num canvas do próprio navegador: nada de dependência nova. */
async function comparar(pagina, a, b) {
  return pagina.evaluate(
    async ({ a, b, folga }) => {
      const abrir = async (dado) => createImageBitmap(await (await fetch(`data:image/png;base64,${dado}`)).blob());
      const [ia, ib] = await Promise.all([abrir(a), abrir(b)]);
      const l = Math.max(ia.width, ib.width);
      const h = Math.max(ia.height, ib.height);
      const ler = (i) => {
        const x = new OffscreenCanvas(l, h).getContext("2d", { willReadFrequently: true });
        x.drawImage(i, 0, 0);
        return x.getImageData(0, 0, l, h).data;
      };
      const da = ler(ia);
      const db = ler(ib);
      const tela = new OffscreenCanvas(l, h);
      const x = tela.getContext("2d");
      const dif = x.createImageData(l, h);
      let diferentes = 0;
      for (let p = 0; p < da.length; p += 4) {
        const outro = [0, 1, 2, 3].some((c) => Math.abs(da[p + c] - db[p + c]) > folga);
        if (outro) diferentes++;
        dif.data.set(outro ? [255, 0, 0, 255] : [da[p] >> 2, da[p + 1] >> 2, da[p + 2] >> 2, 255], p);
      }
      x.putImageData(dif, 0, 0);
      const bytes = new Uint8Array(await (await tela.convertToBlob({ type: "image/png" })).arrayBuffer());
      let texto = "";
      for (let i = 0; i < bytes.length; i += 32768) texto += String.fromCharCode(...bytes.subarray(i, i + 32768));
      return { porcento: (100 * diferentes) / (l * h), alturas: [ia.height, ib.height], png: btoa(texto) };
    },
    { a: a.toString("base64"), b: b.toString("base64"), folga: FOLGA },
  );
}

// CHROMIUM_PATH: para quem tem um Chromium instalado de outra versão.
const navegador = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const conta = await navegador.newPage();
const origem = new URL(op.original).origin;
const linhas = [];
let passou = true;
const telas = Object.entries(dados.telas ?? { "": {} });
for (const [tela, lados] of telas) {
  for (const largura of LARGURAS) {
    const esconder = [...(lados.original?.esconder ?? []), ...(lados.modelo?.esconder ?? [])];
    const passos = (lado) => (esconder.length ? { ...lado, esconder } : (lado ?? {}));
    const original = await fotografar(navegador, op.original, largura, soDaOrigem(origem), passos(lados.original));
    const nosso = await fotografar(navegador, `${ORIGEM}/`, largura, servirModelo, passos(lados.modelo));
    const r = await comparar(conta, original, nosso);
    const nome = tela ? `${tela}-${largura}` : `${largura}`;
    writeFileSync(join(saida, `${nome}-original.png`), original);
    writeFileSync(join(saida, `${nome}-modelo.png`), nosso);
    writeFileSync(join(saida, `${nome}-diferenca.png`), Buffer.from(r.png, "base64"));
    passou &&= r.porcento < LIMITE;
    linhas.push(`| ${tela ? `${tela} | ` : ""}${largura} | ${r.porcento.toFixed(3)}% | ${r.alturas[0]} | ${r.alturas[1]} |`);
  }
}
await navegador.close();

const comTela = Boolean(dados.telas);
console.log(`| ${comTela ? "Tela | " : ""}Largura | Pontos diferentes (folga ${FOLGA}/255) | Altura original | Altura modelo |\n|${comTela ? "---|" : ""}---|---|---|---|\n${linhas.join("\n")}`);
console.log(`\nImagens em ${saida}${avisoDosBloqueados()}`);
process.exit(passou ? 0 : 1);
