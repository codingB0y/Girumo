// apps/web/scripts/build-chat-widget.mjs
/**
 * Pacote do widget do chat do site: o TypeScript de `src/lib/chat/widget/` vira os três arquivos
 * estáticos que o navegador baixa, mais a versão que o documento `/chat/<id>` põe no `?v=`. A etiqueta
 * da Jornada (`src/lib/jornada/medidor/`) entra no carregador e sai também sozinha, em `/j/t.js`. A permissão do aviso de
 * cookies (`/j/p.js`), a barra dele (`/j/a.js`) e o leitor de formulário (`/j/f.js`) saem à parte: a etiqueta só os baixa
 * quando precisa. A sacola das páginas-modelo (`src/lib/modelos/sacola/navegador.ts`) sai como texto num módulo: o modelo
 * a põe na página com nonce.
 *
 *   npm run chat:build   empacota e GRAVA os nove arquivos (commitar junto com o fonte)
 *   npm run chat:check   empacota em memória e compara com o que está commitado; confere o orçamento
 *
 * Os gerados entram no git de propósito: o build da Vercel não roda este script. Quem garante que
 * eles são o que o fonte gera é a comparação byte a byte (aqui e em `widget/pacote.test.ts`), e por
 * isso a versão do esbuild em `package.json` é exata e o `.gitattributes` fixa `eol=lf` nos gerados.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

import { build } from "esbuild";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FONTE = "src/lib/chat/widget";
const FONTE_DA_ETIQUETA = "src/lib/jornada/medidor";

/** Caminhos dos gerados, relativos a `apps/web`. */
export const CARREGADOR = "public/chat/w.js";
export const CONVERSA = "public/chat/c.js";
export const FOLHA = "public/chat/c.css";
export const ETIQUETA = "public/j/t.js";
export const AVISO = "public/j/a.js";
export const PERMISSAO = "public/j/p.js";
export const FORMULARIO = "public/j/f.js";
export const SACOLA = "src/lib/modelos/sacola/script.gerado.ts";
/** O contador do atalho do carrinho (`sacola/contador.ts`). */
export const CONTADOR = "src/lib/modelos/sacola/contador.gerado.ts";
export const VERSAO = "src/lib/chat/widget/versao.gerada.ts";

/** Teto de cada arquivo depois do gzip (nível 9), em bytes. */
export const ORCAMENTO_GZIP = {
  [CARREGADOR]: 11.5 * 1024, [CONVERSA]: 30 * 1024, [ETIQUETA]: 8 * 1024, [AVISO]: 4 * 1024, [PERMISSAO]: 4 * 1024,
  [FORMULARIO]: 4 * 1024, [SACOLA]: 6 * 1024, [CONTADOR]: 1024,
};

/** @param {Uint8Array} bytes */
export function tamanhoGzip(bytes) {
  return gzipSync(bytes, { level: 9 }).length;
}

/**
 * Um arquivo de entrada, um de saída, nada gravado em disco.
 * @param {string} raiz
 * @param {string} entrada
 * @param {import("esbuild").BuildOptions} extra
 */
async function empacotar(raiz, entrada, extra) {
  const resultado = await build({
    absWorkingDir: raiz,
    entryPoints: [entrada],
    bundle: true,
    write: false,
    minify: true,
    sourcemap: false,
    legalComments: "none",
    metafile: true,
    logLevel: "silent",
    // O alias do app (`@/` = `src/`), escrito aqui: `lib/chat/campos.ts` e `dominios.ts` importam por ele.
    // `tsconfigRaw` vazio: o pacote não muda quando o tsconfig do app muda.
    alias: { "@": path.join(raiz, "src") },
    tsconfigRaw: "{}",
    ...extra,
  });
  return {
    bytes: Buffer.from(resultado.outputFiles[0].contents),
    // Os fontes que entraram no arquivo, relativos a `apps/web`.
    entradas: Object.keys(resultado.metafile.inputs).sort(),
  };
}

/**
 * Empacota tudo em memória.
 * @param {string} [raiz] pasta do app (`apps/web`)
 */
export async function montarPacote(raiz = RAIZ) {
  const navegador = { format: /** @type {const} */ ("iife"), platform: /** @type {const} */ ("browser"), target: "es2017" };
  const carregador = await empacotar(raiz, `${FONTE}/carregador.ts`, { ...navegador, define: { SEM_SO_AVISO: "true" } });
  const etiqueta = await empacotar(raiz, `${FONTE_DA_ETIQUETA}/t.ts`, navegador);
  const aviso = await empacotar(raiz, `${FONTE_DA_ETIQUETA}/a.ts`, navegador);
  const permissao = await empacotar(raiz, `${FONTE_DA_ETIQUETA}/p.ts`, navegador);
  const formulario = await empacotar(raiz, `${FONTE_DA_ETIQUETA}/f.ts`, navegador);
  const conversa = await empacotar(raiz, `${FONTE}/conversa.ts`, navegador);
  const sacola = await empacotar(raiz, "src/lib/modelos/sacola/navegador.ts", navegador);
  const moduloDaSacola = Buffer.from(
    [
      "// Gerado por `npm run chat:build` (scripts/build-chat-widget.mjs). Não editar à mão.",
      "/** `sacola/navegador.ts` empacotado, para o `script` do modelo. */",
      `export const SCRIPT_DA_SACOLA = ${JSON.stringify(sacola.bytes.toString("utf8").trim())};`,
      "",
    ].join("\n"),
    "utf8",
  );
  const contador = await empacotar(raiz, "src/lib/modelos/sacola/contador.ts", navegador);
  const moduloDoContador = Buffer.from(
    [
      "// Gerado por `npm run chat:build` (scripts/build-chat-widget.mjs). Não editar à mão.",
      "/** `sacola/contador.ts` empacotado, para o `script` do modelo. */",
      `export const SCRIPT_DO_CONTADOR = ${JSON.stringify(contador.bytes.toString("utf8").trim())};`,
      "",
    ].join("\n"),
    "utf8",
  );
  // Endereço absoluto (`url(/fonts/...)`) fica como está: quem serve é o próprio site.
  const folha = await empacotar(raiz, `${FONTE}/conversa.css`, { external: ["/*"] });

  const versao = createHash("sha256").update(conversa.bytes).update(folha.bytes).digest("hex").slice(0, 10);
  const moduloDaVersao = Buffer.from(
    [
      "// Gerado por `npm run chat:build` (scripts/build-chat-widget.mjs). Não editar à mão.",
      "/** 10 primeiros caracteres do sha256 de `public/chat/c.js` seguido de `public/chat/c.css`. */",
      `export const VERSAO_DO_WIDGET = "${versao}";`,
      "",
    ].join("\n"),
    "utf8",
  );

  return {
    versao,
    /** @type {Record<string, Buffer>} */
    arquivos: {
      [CARREGADOR]: carregador.bytes,
      [CONVERSA]: conversa.bytes,
      [FOLHA]: folha.bytes,
      [ETIQUETA]: etiqueta.bytes,
      [AVISO]: aviso.bytes,
      [PERMISSAO]: permissao.bytes,
      [FORMULARIO]: formulario.bytes,
      [SACOLA]: moduloDaSacola,
      [CONTADOR]: moduloDoContador,
      [VERSAO]: moduloDaVersao,
    },
    /** @type {Record<string, string[]>} */
    entradas: {
      [CARREGADOR]: carregador.entradas,
      [CONVERSA]: conversa.entradas,
      [FOLHA]: folha.entradas,
      [ETIQUETA]: etiqueta.entradas,
      [AVISO]: aviso.entradas,
      [PERMISSAO]: permissao.entradas,
      [FORMULARIO]: formulario.entradas,
      [SACOLA]: sacola.entradas,
      [CONTADOR]: contador.entradas,
    },
  };
}

/**
 * O que está errado, uma frase por problema. Lista vazia = pacote em dia e dentro do orçamento.
 * @param {{ arquivos: Record<string, Buffer> }} pacote
 * @param {{ raiz?: string, orcamento?: Record<string, number> }} [opcoes]
 * @returns {string[]}
 */
export function conferirPacote(pacote, { raiz = RAIZ, orcamento = ORCAMENTO_GZIP } = {}) {
  const problemas = [];
  for (const [caminho, bytes] of Object.entries(pacote.arquivos)) {
    const noDisco = path.join(raiz, caminho);
    if (!existsSync(noDisco)) problemas.push(`${caminho}: não existe. Rode npm run chat:build e commite.`);
    else if (!readFileSync(noDisco).equals(bytes)) {
      problemas.push(`${caminho}: diferente do que o fonte gera. Rode npm run chat:build e commite.`);
    }
    const teto = orcamento[caminho];
    if (teto !== undefined && tamanhoGzip(bytes) > teto) {
      problemas.push(`${caminho}: ${tamanhoGzip(bytes)} bytes em gzip, acima do orçamento de ${teto}.`);
    }
  }
  return problemas;
}

/**
 * @param {{ arquivos: Record<string, Buffer> }} pacote
 * @param {string} [raiz]
 */
export function gravarPacote(pacote, raiz = RAIZ) {
  for (const [caminho, bytes] of Object.entries(pacote.arquivos)) {
    const noDisco = path.join(raiz, caminho);
    mkdirSync(path.dirname(noDisco), { recursive: true });
    writeFileSync(noDisco, bytes);
  }
}

async function principal() {
  const conferir = process.argv.includes("--check");
  const pacote = await montarPacote();
  if (!conferir) gravarPacote(pacote);
  for (const [caminho, bytes] of Object.entries(pacote.arquivos)) {
    if (caminho === VERSAO) continue;
    const teto = ORCAMENTO_GZIP[caminho];
    console.log(`${caminho}  ${bytes.length} bytes, ${tamanhoGzip(bytes)} em gzip${teto ? ` (teto ${teto})` : ""}`);
  }
  console.log(`VERSAO_DO_WIDGET  ${pacote.versao}`);
  const problemas = conferirPacote(pacote);
  for (const problema of problemas) console.error(problema);
  process.exitCode = problemas.length === 0 ? 0 : 1;
}

// Só roda quando chamado direto (`node scripts/build-chat-widget.mjs`), não quando o teste importa.
// Sem `await` no topo do arquivo: o tsx carrega este módulo como CommonJS quando o teste o importa.
if (process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) {
  principal().catch((erro) => {
    console.error(erro);
    process.exitCode = 1;
  });
}
