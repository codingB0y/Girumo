import assert from "node:assert/strict";
import { test } from "node:test";

import { FUNIS_PRONTOS } from "./funis";
import {
  cortesSemGasto, faixasDoFunil, lerCortes, lerPedidoDoRelatorio, lerRelatorio, relatorioSemGasto,
} from "./relatorio";

const BRUTO = {
  vendido: "300.50", pagos: 3, abertos: 1, gasto: 100,
  anterior: { vendido: 0, pagos: 0 },
  certeza: { confirmada: 200, telefone: 0, declarada: 0, nenhuma: 100.5 },
  tipos: [{ tipo: "pago", valor: 200, pedidos: 2 }, { tipo: "sem", valor: "100.5", pedidos: 2 }],
  dias: [{ dia: "2026-12-01", tipo: "pago", valor: 200 }],
  funis: [{ chave: "todos", nome: null, vendido: 200 }, { chave: "f_natal", nome: "Natal", vendido: 0 }],
  doFunil: { vendido: 200, pedidos: 2, gasto: 100 },
  faixas: [10, 6, 4, 3, 2],
  fora: { pedidos: 2, valor: 100.5 },
};
const LINHA = {
  chave: "pago:Instagram", nome: "Instagram", detalhe: null, tipo: "pago", estimado: false, visitas: 9, contatos: 3,
  pedidos: 2, vendido: "200.00", viram: null, naSacola: null, gasto: 50, retorno: 4,
};
const todos = FUNIS_PRONTOS[0];

test("o relatório ganha os nomes das faixas e dos funis, e numeric em texto vira número", () => {
  const r = lerRelatorio(BRUTO, todos);
  assert.equal(r.vendido, 300.5);
  assert.deepEqual(r.faixas[1], { nome: "mostraram interesse", pessoas: 6 });
  assert.deepEqual(r.funis, [{ chave: "todos", nome: "Loja toda", vendido: 200 }, { chave: "f_natal", nome: "Natal", vendido: 0 }]);
});

test("formato quebrado é erro com o nome do campo, nunca zero", () => {
  assert.throws(() => lerRelatorio({ ...BRUTO, pagos: null }, todos), /pagos/);
  assert.throws(() => lerRelatorio({ ...BRUTO, vendido: "abc" }, todos), /vendido/);
  assert.throws(() => lerRelatorio({ ...BRUTO, faixas: [10, 6] }, todos), /faixas/);
  assert.throws(() => lerCortes({ linhas: [{ ...LINHA, tipo: "outro" }], total: 1 }, "origem"), /tipo/);
});

test("sem ads:manage: gasto e retorno nulos, e some a linha que só existe pelo gasto", () => {
  const r = relatorioSemGasto(lerRelatorio(BRUTO, todos));
  assert.equal(r.gasto, null);
  assert.equal(r.doFunil.gasto, null);
  assert.equal(r.vendido, 300.5);
  const soGasto = { ...LINHA, chave: "c9", visitas: 0, contatos: 0, pedidos: 0, vendido: 0, retorno: 0 };
  const c = cortesSemGasto(lerCortes({ linhas: [LINHA, soGasto], total: 2 }, "campanha"));
  assert.deepEqual(c.linhas.map((l) => [l.chave, l.gasto, l.retorno]), [["pago:Instagram", null, null]]);
  assert.equal(c.total, 1);
  // Com mais linhas do que as que vieram, o resto do total entregaria quantas campanhas só têm gasto.
  assert.equal(cortesSemGasto(lerCortes({ linhas: [LINHA, soGasto], total: 600 }, "campanha")).total, 1);
});

test("o nome do funil entra no servidor, no corte por funil e no detalhe da página", () => {
  const ler = (por: "funil" | "pagina", l: object) => lerCortes({ linhas: [{ ...LINHA, tipo: null, ...l }], total: 1 }, por).linhas[0];
  assert.equal(ler("funil", { chave: "vip", nome: "vip" }).nome, "Grupo VIP");
  assert.equal(ler("funil", { chave: "f_natal", nome: "Natal" }).nome, "Natal");
  assert.equal(ler("pagina", { chave: "h/x", nome: "h/x", detalhe: "bio" }).detalhe, "Link da bio");
  assert.equal(ler("pagina", { chave: "h/x", nome: "h/x" }).detalhe, null);
});

test("funil da loja usa as faixas da loja toda", () => {
  assert.deepEqual(faixasDoFunil("f_natal").faixas, todos.faixas);
});

test("parâmetros: padrões, valores errados e período", () => {
  const agora = new Date("2026-12-24T12:00:00Z");
  const ler = (q: string) => lerPedidoDoRelatorio(new URLSearchParams(q), agora);
  assert.deepEqual(ler(""), {
    ok: true,
    pedido: { periodo: { de: "2026-11-25", ate: "2026-12-24" }, funil: "todos", credito: "ultimo", compras: "todas" },
  });
  assert.equal(ler("funil=f_natal&credito=primeiro&compras=recompra").ok, true);
  for (const q of ["funil=xis", "funil=f_", "funil=f_A'b", "credito=meio", "compras=x", "de=2026-02-30&ate=2026-03-01"]) {
    assert.equal(ler(q).ok, false, q);
  }
  assert.deepEqual(ler("de=2024-01-01&ate=2026-01-01"), { ok: false, erro: "Escolha um período de até 400 dias." });
});
