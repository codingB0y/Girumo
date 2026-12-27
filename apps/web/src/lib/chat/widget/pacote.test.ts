// apps/web/src/lib/chat/widget/pacote.test.ts
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import {
  AVISO,
  CARREGADOR,
  CONVERSA,
  ETIQUETA,
  FOLHA,
  FORMULARIO,
  ORCAMENTO_GZIP,
  PERMISSAO,
  SACOLA, CONTADOR,
  VERSAO,
  conferirPacote,
  gravarPacote,
  montarPacote,
  tamanhoGzip,
} from "../../../../scripts/build-chat-widget.mjs";
import { VERSAO_DO_WIDGET } from "./versao.gerada";

/**
 * O que o navegador baixa (`public/chat/*`) está commitado, e o build da Vercel não roda o
 * empacotador. Este teste refaz o pacote a partir do fonte e compara: fonte alterado sem
 * `npm run chat:build` deixa o `npm test` vermelho.
 */
const pacote = montarPacote();

/** O medidor e as peças puras dele; `pacote.ts` e `entrada.ts` são do servidor (dali só vêm tipos). */
const DA_JORNADA_RE = /^src\/lib\/jornada\/(medidor\/(?!falsos)[a-z-]+|aviso|caminho|codigo|tipos|visita)\.ts$/;

/** De fora de `lib/chat` só entram estes, puros e sem import. */
const DE_FORA = ["src/lib/pages/phone.ts", "src/lib/custom-domains/host.ts", "src/lib/origem/fonte.ts"];

test("o pacote commitado é exatamente o que o fonte gera, dentro do orçamento", async () => {
  assert.deepEqual(conferirPacote(await pacote), []);
});

test("orçamento em gzip: carregador até 11,5 KB, conversa até 30 KB, etiqueta até 8 KB, aviso, permissão e leitor de formulário até 4 KB", async () => {
  const { arquivos } = await pacote;
  assert.equal(ORCAMENTO_GZIP[CARREGADOR], 11.5 * 1024);
  assert.equal(ORCAMENTO_GZIP[ETIQUETA], 8 * 1024);
  assert.equal(ORCAMENTO_GZIP[AVISO], 4 * 1024);
  assert.equal(ORCAMENTO_GZIP[FORMULARIO], 4 * 1024);
  assert.equal(ORCAMENTO_GZIP[PERMISSAO], 4 * 1024);
  assert.ok(tamanhoGzip(arquivos[PERMISSAO]) <= ORCAMENTO_GZIP[PERMISSAO], `p.js: ${tamanhoGzip(arquivos[PERMISSAO])}`);
  assert.ok(tamanhoGzip(arquivos[AVISO]) <= ORCAMENTO_GZIP[AVISO], `a.js: ${tamanhoGzip(arquivos[AVISO])}`);
  assert.ok(tamanhoGzip(arquivos[FORMULARIO]) <= ORCAMENTO_GZIP[FORMULARIO], `f.js: ${tamanhoGzip(arquivos[FORMULARIO])}`);
  assert.ok(tamanhoGzip(arquivos[ETIQUETA]) <= ORCAMENTO_GZIP[ETIQUETA], `t.js: ${tamanhoGzip(arquivos[ETIQUETA])}`);
  assert.equal(ORCAMENTO_GZIP[SACOLA], 6 * 1024);
  assert.ok(tamanhoGzip(arquivos[SACOLA]) <= ORCAMENTO_GZIP[SACOLA], `sacola: ${tamanhoGzip(arquivos[SACOLA])}`);
  assert.equal(ORCAMENTO_GZIP[CONVERSA], 30 * 1024);
  assert.ok(tamanhoGzip(arquivos[CARREGADOR]) <= ORCAMENTO_GZIP[CARREGADOR], `w.js: ${tamanhoGzip(arquivos[CARREGADOR])}`);
  assert.ok(tamanhoGzip(arquivos[CONVERSA]) <= ORCAMENTO_GZIP[CONVERSA], `c.js: ${tamanhoGzip(arquivos[CONVERSA])}`);
});

test("em tela cheia, a conversa sai de baixo do recorte da câmera e do risco do sistema", async () => {
  const folha = (await pacote).arquivos[FOLHA].toString("utf8");
  assert.match(folha, /\.gw-modo-tela \.gw-painel\{padding-right:env\(safe-area-inset-right,\s*0px\);padding-left:env\(safe-area-inset-left,\s*0px\)\}/);
  // Encaixado na página ou no painel do computador, ela não encosta no pé da tela.
  assert.deepEqual([...folha.matchAll(/\}([^{}]*)\{[^}]*safe-area-inset-bottom/g)].map((m) => m[1]), [".gw-modo-tela .gw-entrada,.gw-modo-pagina .gw-entrada"]);
});

test("a versão é o sha256 de c.js + c.css (10 hex) e é a que o documento usa", async () => {
  const { versao, arquivos } = await pacote;
  assert.match(versao, /^[0-9a-f]{10}$/);
  assert.equal(VERSAO_DO_WIDGET, versao);
  assert.ok(arquivos[VERSAO].toString("utf8").includes(`export const VERSAO_DO_WIDGET = "${versao}";`));
});

test("só entra no pacote o que é do navegador: nada de zod, schema, validar, server-only ou node_modules", async () => {
  const { entradas } = await pacote;
  for (const saida of [CARREGADOR, CONVERSA, ETIQUETA, AVISO, PERMISSAO, FORMULARIO]) {
    assert.ok(entradas[saida].length > 0, saida);
    for (const fonte of entradas[saida]) {
      const daPasta = /^src\/lib\/chat\/[a-z0-9./-]+\.ts$/.test(fonte) && !/\/(schema|validar)\.ts$/.test(fonte);
      const daJornada = saida !== CONVERSA && DA_JORNADA_RE.test(fonte);
      assert.ok(daPasta || daJornada || DE_FORA.includes(fonte), `${saida} empacota ${fonte}`);
    }
  }
  // Quem lê campo é só o arquivo à parte.
  for (const saida of [CARREGADOR, ETIQUETA]) assert.ok(!entradas[saida].some((f) => /formulario-contato/.test(f)), saida);
  assert.deepEqual(entradas[SACOLA], ["frete/navegador", "sacola/guardada", "sacola/link", "sacola/navegador"].map((f) => `src/lib/modelos/${f}.ts`));
  assert.deepEqual(entradas[CONTADOR], ["contador", "guardada"].map((f) => `src/lib/modelos/sacola/${f}.ts`));
  for (const fonte of entradas[FOLHA]) assert.match(fonte, /^src\/lib\/chat\/widget\/[a-z0-9.-]+\.css$/);
});

test("arquivos do navegador: IIFE, só ASCII, sem eval, sem sourcemap e sem import em tempo de execução", async () => {
  const { arquivos } = await pacote;
  for (const saida of [CARREGADOR, CONVERSA, ETIQUETA, AVISO, PERMISSAO, FORMULARIO]) {
    const texto = arquivos[saida].toString("utf8");
    assert.ok(texto.startsWith("(()=>{"), `${saida} não é IIFE`);
    // ASCII: o w.js roda em página de cliente com qualquer codificação.
    assert.equal(arquivos[saida].every((b) => b < 128), true, `${saida} tem byte fora do ASCII`);
    for (const proibido of ["eval(", "new Function", "sourceMappingURL", "import(", "require("]) {
      assert.equal(texto.includes(proibido), false, `${saida}: ${proibido}`);
    }
  }
});

test("a conferência acusa arquivo que falta, arquivo diferente e pacote acima do orçamento", async () => {
  const p = await pacote;
  const raiz = mkdtempSync(path.join(tmpdir(), "chat-pacote-"));
  try {
    const faltando = conferirPacote(p, { raiz });
    assert.equal(faltando.length, 10);
    assert.ok(faltando.every((f) => f.includes("não existe")));

    gravarPacote(p, raiz);
    assert.deepEqual(conferirPacote(p, { raiz }), []);

    // O fonte mudou (um byte a mais no carregador) e ninguém rodou o chat:build.
    const mudou = { arquivos: { ...p.arquivos, [CARREGADOR]: Buffer.concat([p.arquivos[CARREGADOR], Buffer.from(";")]) } };
    const diferente = conferirPacote(mudou, { raiz });
    assert.equal(diferente.length, 1);
    assert.ok(diferente[0].startsWith(`${CARREGADOR}: diferente do que o fonte gera`));

    const estourou = conferirPacote(p, { raiz, orcamento: { [CARREGADOR]: 10 } });
    assert.equal(estourou.length, 1);
    assert.match(estourou[0], /w\.js: \d+ bytes em gzip, acima do orçamento de 10\./);
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});
