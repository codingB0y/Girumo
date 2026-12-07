import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

/**
 * O pacote do navegador (`/chat/c.js` e `/chat/w.js`) importa estes arquivos de `lib/chat`.
 * Um import errado aqui leva zod, `server-only` ou código de servidor para a página do
 * cliente, e o pacote tem teto de tamanho. O teste lê os fontes: não depende do empacotador.
 */
const PASTA = dirname(fileURLToPath(import.meta.url));
const DO_NAVEGADOR = ["tipos.ts", "motor.ts", "campos.ts", "resumo.ts", "dominios.ts"];
/** De fora de `lib/chat` só entram estes dois, e eles não importam nada. */
const DE_FORA = ["@/lib/pages/phone", "@/lib/custom-domains/host"];

function importsDe(fonte: string): string[] {
  const achados: string[] = [];
  const re = /\bfrom\s+["']([^"']+)["']|\bimport\s*\(?\s*["']([^"']+)["']|\brequire\(\s*["']([^"']+)["']/g;
  for (let m = re.exec(fonte); m; m = re.exec(fonte)) achados.push(m[1] ?? m[2] ?? m[3]);
  return achados;
}

const ler = (arquivo: string): string => readFileSync(join(PASTA, arquivo), "utf8");

test("os arquivos do navegador só importam uns aos outros e os dois puros de fora", () => {
  const permitidos = [...DO_NAVEGADOR.map((a) => `./${a.replace(/\.ts$/, "")}`), ...DE_FORA];
  for (const arquivo of DO_NAVEGADOR) {
    for (const origem of importsDe(ler(arquivo))) {
      assert.ok(permitidos.includes(origem), `${arquivo} importa ${origem}`);
    }
  }
});

test("nenhum deles cita zod, server-only ou módulo do Node", () => {
  for (const arquivo of DO_NAVEGADOR) {
    const origens = importsDe(ler(arquivo));
    assert.equal(origens.some((o) => o === "zod" || o === "server-only" || o.startsWith("node:")), false, arquivo);
    assert.equal(origens.includes("./schema") || origens.includes("./validar"), false, `${arquivo} puxaria o zod`);
  }
});

test("os dois de fora não importam nada: a cadeia acaba neles", () => {
  for (const origem of DE_FORA) {
    const fonte = readFileSync(join(process.cwd(), "src", `${origem.slice(2)}.ts`), "utf8");
    assert.deepEqual(importsDe(fonte), [], origem);
  }
});

test("schema.ts e validar.ts ficam no servidor e no painel: um importa zod, o outro importa o schema", () => {
  assert.ok(importsDe(ler("schema.ts")).includes("zod"));
  assert.ok(importsDe(ler("validar.ts")).includes("./schema"));
});
