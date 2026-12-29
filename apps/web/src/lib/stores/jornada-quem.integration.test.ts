import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

import { paraChamarHoje, quemPeloCodigo, quemPeloTelefone } from "@/lib/jornada/quem-servidor";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { esquecerPessoa } from "./jornada-relatorio";

/**
 * "Quem é essa pessoa?" e "Para chamar hoje" pelo PostgREST de verdade: filtros, mais de 1.000 linhas, `journey_person`
 * e o esquecimento (`journey_forget`). Duas lojas criadas aqui e apagadas no fim, com o mesmo telefone e o mesmo código.
 * Loja A: 50 pessoas que tocaram no WhatsApp, 2.000 visitas. Dados inventados.
 */

const EM_PRODUCAO = (process.env.SUPABASE_URL ?? "").includes("nidoatbxaylrkcgbszns");
const PULAR = EM_PRODUCAO || !process.env.E2E_TENANT_ID;
const RUN = randomUUID().slice(0, 8);
const PESSOAS = 50;
const VISITAS_POR_PESSOA = 40;
const lojaA = randomUUID();
const lojaB = randomUUID();

const agora = Date.now();
const atras = (minutos: number) => new Date(agora - minutos * 60_000).toISOString();
const fone = (i: number) => `11${String(90000001 + i)}`;
const chave = (i: number) => `q${String(i).padStart(2, "0")}a${"0".repeat(22)}`;
const pessoas = Array.from({ length: PESSOAS }, () => randomUUID());
const navegadores = Array.from({ length: PESSOAS }, () => randomUUID());
const daB = { pessoa: randomUUID(), navegador: randomUUID() };

async function inserir(tabela: string, linhas: Record<string, unknown>[]): Promise<void> {
  for (let i = 0; i < linhas.length; i += 500) {
    const { error } = await getSupabaseAdmin().from(tabela).insert(linhas.slice(i, i + 500));
    if (error) throw new Error(`${tabela}: ${error.message}`);
  }
}

const visita = {
  surface: "site", landing_host: "loja-exemplo.com.br", landing_path: "/vestidos", kind: "pago", channel: "Instagram",
  did: ["produto"], products: ["VE-1"], pages: ["loja-exemplo.com.br/vestidos"], origin: "etiqueta",
};

before(async () => {
  if (PULAR) return;
  await inserir("organizations", [
    { id: lojaA, name: `quem ${RUN}`, slug: `jornada-quem-a-${RUN}` }, { id: lojaB, name: `quem ${RUN}`, slug: `jornada-quem-b-${RUN}` },
  ]);
  await inserir("journey_people", [...pessoas.map((id) => ({ id, tenant_id: lojaA })), { id: daB.pessoa, tenant_id: lojaB }]);
  const k = { kind: "telefone", source: "cadastro" };
  await inserir("journey_keys", [
    ...pessoas.map((person_id, i) => ({ ...k, tenant_id: lojaA, value: fone(i), person_id })),
    { ...k, tenant_id: lojaB, value: fone(0), person_id: daB.pessoa },
  ]);
  const navegador = { consent: "pode", first_seen_at: atras(60 * 24 * 20), last_seen_at: atras(1) };
  await inserir("journey_visitors", [
    ...navegadores.map((id, i) => ({ ...navegador, id, tenant_id: lojaA, visitor_key: chave(i), person_id: pessoas[i] })),
    { ...navegador, id: daB.navegador, tenant_id: lojaB, visitor_key: chave(0), person_id: daB.pessoa },
  ]);
  await inserir("journey_visits", [
    ...navegadores.flatMap((visitor_id, i) => Array.from({ length: VISITAS_POR_PESSOA }, (_, j) => {
      const em = atras(60 * 3 * j + i + 1);
      return {
        ...visita, tenant_id: lojaA, visitor_id, person_id: pessoas[i], person_via: "cadastro",
        visit_key: `v${String(i).padStart(2, "0")}${String(j).padStart(2, "0")}${"0".repeat(21)}`,
        started_at: em, last_at: em, whatsapp_at: j === 0 ? em : null,
      };
    })),
    {
      ...visita, tenant_id: lojaB, visitor_id: daB.navegador, person_id: daB.pessoa, person_via: "cadastro", visit_key: chave(0),
      channel: "Facebook", kind: "grupo", utm_source: "facebook", utm_medium: "grupo", started_at: atras(5), last_at: atras(5), whatsapp_at: atras(5),
    },
  ]);
  // A pessoa 1 comprou depois de tocar; a 2, antes.
  const venda = { tenant_id: lojaA, status: "paga", value: 10 };
  await inserir("journey_sales", [
    { ...venda, person_id: pessoas[1], yampi_order_id: `y1-${RUN}`, sold_at: atras(0) },
    { ...venda, person_id: pessoas[2], yampi_order_id: `y2-${RUN}`, sold_at: atras(60 * 24 * 40) },
  ]);
});

after(async () => {
  if (PULAR) return;
  const { error } = await getSupabaseAdmin().from("organizations").delete().in("id", [lojaA, lojaB]);
  if (error) throw new Error(`limpeza: ${error.message}`);
});

test("a lista lê as 2.000 visitas, tira quem comprou depois e não vê a outra loja", { skip: PULAR }, async (t) => {
  const chamadas = t.mock.method(globalThis, "fetch");
  const inicio = performance.now();
  const linhas = await paraChamarHoje(lojaA, true);
  const ms = Math.round(performance.now() - inicio);
  const leituras = chamadas.mock.callCount();
  chamadas.mock.restore();
  t.diagnostic(`lista de ${PESSOAS} pessoas e ${PESSOAS * VISITAS_POR_PESSOA} visitas: ${leituras} leituras, ${ms} ms`);
  // Em lote: nenhuma consulta por pessoa. As 2.000 visitas vêm em páginas, também na conferência do aparelho dividido.
  assert.ok(leituras > 0 && leituras < 20, `${leituras} leituras`);
  assert.equal(linhas.length, PESSOAS - 1);
  assert.ok(!linhas.some((l) => l.ficha === pessoas[1] || l.ficha === daB.pessoa));
  assert.equal(linhas[0].ficha, pessoas[2]); // já comprou: a mais quente
  assert.match(linhas[0].motivo, /voltou \d+ vezes, já comprou/);
  assert.deepEqual((await paraChamarHoje(lojaB, false)).map((l) => [l.origem, l.ficha]), [["Veio de um grupo do Facebook", null]]);
});

test("código e telefone repetidos nas duas lojas abrem cada um o seu", { skip: PULAR }, async () => {
  const codigo = chave(0).slice(0, 5).toUpperCase();
  assert.equal((await quemPeloCodigo(lojaA, codigo, true))?.ficha, pessoas[0]);
  assert.equal((await quemPeloCodigo(lojaB, codigo, true))?.ficha, daB.pessoa);
  assert.equal((await quemPeloTelefone(lojaA, fone(0), true))?.ficha, pessoas[0]);
  assert.equal((await quemPeloTelefone(lojaB, fone(0), true))?.ficha, daB.pessoa);
  assert.deepEqual([(await quemPeloCodigo(lojaA, codigo, true))?.ultima?.deGrupo, (await quemPeloCodigo(lojaB, codigo, true))?.ultima?.deGrupo], [false, true]);
  assert.equal(await quemPeloTelefone(lojaB, fone(3), true), null);
});

test("quem foi esquecida não volta pelo código velho, pelo telefone nem pela lista", { skip: PULAR }, async () => {
  const codigo = chave(3).slice(0, 5).toUpperCase();
  assert.equal((await quemPeloCodigo(lojaA, codigo, true))?.ficha, pessoas[3]);
  assert.equal(await esquecerPessoa(lojaA, pessoas[3]), true);
  assert.equal(await quemPeloCodigo(lojaA, codigo, true), null);
  assert.equal(await quemPeloTelefone(lojaA, fone(3), true), null);
  const linhas = await paraChamarHoje(lojaA, true);
  assert.ok(!linhas.some((l) => l.codigo === codigo || l.ficha === pessoas[3]));
  assert.equal(linhas.length, PESSOAS - 2);
  // Nem pelo código que o navegador ganhou ao ser esquecido.
  const { data } = await getSupabaseAdmin().from("journey_visitors").select("code").eq("tenant_id", lojaA).eq("id", navegadores[3]);
  const novo = (data as { code: string }[])[0].code;
  assert.notEqual(novo, codigo);
  assert.equal(await quemPeloCodigo(lojaA, novo, true), null);
});
