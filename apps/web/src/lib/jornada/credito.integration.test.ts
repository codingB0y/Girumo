import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";

import { getSupabaseAdmin } from "@/lib/supabase/server";

import { creditos, pedidoFeitoAte } from "./credito";

/**
 * O crédito decide em TypeScript qual visita trouxe a venda; o funil decide em SQL (`journey_rel_sale_visits`) quais
 * visitas vêm antes dela. As duas contas têm que ser a mesma, senão a venda aparece num funil e com a origem de outro.
 * Aqui cada venda sorteada ganha visitas em volta de cada limite, e as duas respostas são comparadas uma a uma. Uma loja
 * criada aqui e apagada no fim.
 */

const EM_PRODUCAO = (process.env.SUPABASE_URL ?? "").includes("nidoatbxaylrkcgbszns");
const PULAR = EM_PRODUCAO || !process.env.E2E_TENANT_ID;
const LOJA = randomUUID();
const JANELA = 90;
const DIA_MS = 24 * 3_600_000;
const HORA_MS = 3_600_000;
const MINUTO_MS = 60_000;

async function inserir(tabela: string, linhas: Record<string, unknown>[]): Promise<void> {
  const { error } = await getSupabaseAdmin().from(tabela).insert(linhas);
  if (error) throw new Error(`${tabela}: ${error.message}`);
}

after(async () => {
  if (!PULAR) await getSupabaseAdmin().from("organizations").delete().eq("id", LOJA);
});

test("a visita que o crédito aceita é a mesma que o funil liga à venda", { skip: PULAR }, async () => {
  let semente = 11;
  const sorteia = (n: number) => (semente = (semente * 48271) % 2147483647) % n;
  const vendas = Array.from({ length: 60 }, (_, i) => {
    // Dezembro inteiro em São Paulo; uma em cada três só tem o dia, uma em cada duas tem o pagamento.
    const meiaNoite = Date.parse("2026-12-01T00:00:00-03:00") + sorteia(31) * DIA_MS;
    const em = new Date(meiaNoite + (i % 3 === 0 ? 12 * HORA_MS : sorteia(DIA_MS)));
    const pagaEm = i % 2 === 0 ? null : new Date(em.getTime() + sorteia(8 * HORA_MS) - 4 * HORA_MS);
    const limite = pedidoFeitoAte(em, pagaEm).getTime() + 5 * MINUTO_MS;
    const comeco = meiaNoite - JANELA * DIA_MS;
    const quando = [
      limite - 1, limite, limite + 1, em.getTime(), em.getTime() + 5 * MINUTO_MS, meiaNoite + DIA_MS - 1, meiaNoite + DIA_MS, comeco - 1, comeco,
      ...Array.from({ length: 4 }, () => em.getTime() + sorteia(2 * DIA_MS) - DIA_MS),
    ];
    return { id: randomUUID(), pessoa: randomUUID(), visitante: randomUUID(), em, pagaEm, visitas: quando.map((ms) => ({ id: randomUUID(), em: new Date(ms) })) };
  });

  const loja = { tenant_id: LOJA };
  await inserir("organizations", [{ id: LOJA, name: "jornada credito", slug: `jornada-credito-${LOJA.slice(0, 8)}` }]);
  await inserir("journey_people", vendas.map((v) => ({ ...loja, id: v.pessoa })));
  await inserir("journey_visitors", vendas.map((v, i) => ({ ...loja, id: v.visitante, visitor_key: String(i).padStart(26, "0"), person_id: v.pessoa })));
  await inserir("journey_visits", vendas.flatMap((v, i) => v.visitas.map((x, n) => ({
    ...loja, id: x.id, visitor_id: v.visitante, visit_key: `${i}v${n}`.padStart(26, "0"), person_id: v.pessoa, person_via: "cadastro",
    started_at: x.em.toISOString(), surface: "site", landing_host: "loja-exemplo.com.br", landing_path: "/", kind: "organico", channel: "Instagram", origin: "etiqueta",
  }))));
  await inserir("journey_sales", vendas.map((v, i) => ({
    ...loja, id: v.id, yampi_order_id: `y${i}`, person_id: v.pessoa, status: "aberta", sold_at: v.em.toISOString(), paid_at: v.pagaEm?.toISOString() ?? null, value: 10,
  })));

  const doFunil = new Set<string>();
  for (let de = 0; ; de += 1000) {
    const { data, error } = await getSupabaseAdmin()
      .rpc("journey_rel_sale_visits", { p_tenant: LOJA, p_ini: "2026-12-01T00:00:00-03:00", p_fim: "2027-01-01T00:00:00-03:00", p_compras: "todas" })
      .order("visita").range(de, de + 999);
    if (error) throw new Error(error.message);
    for (const l of data as { venda: string; visita: string }[]) doFunil.add(`${l.venda} ${l.visita}`);
    if (data.length < 1000) break;
  }

  const doCredito = new Set<string>();
  for (const v of vendas) {
    for (const x of v.visitas) {
      const sozinha = {
        id: x.id, em: x.em, tipo: "organico" as const, canal: "Instagram", via: "cadastro" as const, campanha: null, conjunto: null, anuncio: null,
        anuncioId: null, palavra: null, pagina: null,
      };
      const { ultimo } = creditos({
        em: v.em, pagaEm: v.pagaEm, primeiraCompra: true, visitas: [sozinha], entradaNoGrupo: null, estavaNoGrupo: false, declarada: null, anuncioDoPedido: null, daPrimeira: null,
      }, JANELA);
      if (ultimo.visitaId === x.id) doCredito.add(`${v.id} ${x.id}`);
    }
  }

  const total = vendas.length * vendas[0].visitas.length;
  assert.ok(doCredito.size > total / 4 && doCredito.size < (total * 3) / 4, `o sorteio não tem os dois lados: ${doCredito.size} de ${total}`);
  assert.deepEqual([...doFunil].filter((p) => !doCredito.has(p)), [], "só o funil aceita");
  assert.deepEqual([...doCredito].filter((p) => !doFunil.has(p)), [], "só o crédito aceita");
});
