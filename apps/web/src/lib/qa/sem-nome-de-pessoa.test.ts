import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

/**
 * Gate: nas páginas de venda quem atende é a Girumo, nunca uma pessoa pelo nome (pedido do dono, 26/12/2026). Vale para
 * botão, frase e mensagem pronta do WhatsApp. O painel da loja tem o teste dele.
 */

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const PAGINAS_DE_VENDA = [
  "app/page.tsx",
  "app/lp2",
  "app/lp3",
  "app/automatico",
  "app/44eBras",
  "components/encarte",
  "components/experimente",
  "components/home",
  "components/home-vitrine",
  "components/home-shared",
  "components/lp-shared",
  "components/lp-atacado",
  "components/lp-piloto",
  "components/lp3",
];

function arquivos(relativo: string): string[] {
  const absoluto = path.join(SRC, relativo);
  if (!statSync(absoluto).isDirectory()) return [relativo];
  return readdirSync(absoluto).flatMap((nome) => arquivos(`${relativo}/${nome}`));
}

test("nenhuma página de venda chama a Girumo pelo nome do dono", () => {
  const achados = PAGINAS_DE_VENDA.flatMap(arquivos).filter((arquivo) => /\bIgor\b/.test(readFileSync(path.join(SRC, arquivo), "utf8")));
  assert.deepEqual(achados, []);
});
