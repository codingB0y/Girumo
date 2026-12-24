import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { getPublicSiteUrl } from "@/lib/brand";
import type { AvisoGuardado, EsquecidosDaYampi, VisitanteDoLink } from "@/lib/stores/jornada-avisos";
import type { VendaParaGravar } from "@/lib/stores/jornada-vendas";
import type { CorpoDaIngestao, Identificacao } from "@/lib/stores/jornada-visitas";
import { CONSUMIDORES } from "@/lib/yampi/consumidores";
import type { StatusYampi } from "@/lib/yampi/tipos";

import { criarTarefaYampi, type DepsDaYampi } from "./yampi";

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const AGORA = new Date("2026-08-25T12:00:00Z");
const GJ = "7k3f2abcdefghjkmnpqrstvwxy";
const VISITA = "8m4g3abcdefghjkmnpqrstvwxy";
const SEM_ORIGEM = { utm_source: null, utm_medium: null, utm_campaign: null, utm_term: null, utm_content: null };

const fixture = (nome: string): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL(`../../yampi/__fixtures__/${nome}.json`, import.meta.url), "utf8")).resource;
const meta = (m: Record<string, unknown>) => ({ data: Object.entries(m).map(([key, value]) => ({ key, value })) });
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const aviso = (n: number, evento: string, resource: unknown, chegouEm = `2026-08-25T10:00:00.${String(n).padStart(6, "0")}+00:00`): AvisoGuardado =>
  ({ id: uuid(n), evento, payload: { resource }, chegouEm });
const pedido = (n: number, muda: Record<string, unknown> = {}, chegouEm?: string) =>
  aviso(n, "order.status.updated", { ...fixture("aviso-order-created"), ...SEM_ORIGEM, metadata: { data: [] }, ...muda }, chegouEm);
const carrinho = (n: number, muda: Record<string, unknown> = {}) =>
  aviso(n, "cart.reminder", { ...fixture("aviso-cart-reminder"), ...SEM_ORIGEM, metadata: { data: [] }, ...muda });
const situacao = (alias: string) => ({ status: { data: { alias } } });

function mundo(avisos: AvisoGuardado[], o: {
  visitante?: VisitanteDoLink | null; telefones?: string[]; esquecidos?: Partial<EsquecidosDaYampi>; status?: StatusYampi | null; dominios?: string[];
  host?: string; prazo?: number; falhaNo?: Record<number, Error>; semVisita?: boolean; loja?: string; estado?: Record<string, unknown>;
} = {}) {
  const vendas: VendaParaGravar[] = [];
  const pessoas: Identificacao[] = [];
  const pacotes: CorpoDaIngestao[] = [];
  const passos: { cursor: string | null; estado: Record<string, unknown> }[] = [];
  const buscas: { depois: unknown; ate: Date }[] = [];
  let gravacoes = 0;
  const deps: DepsDaYampi = {
    conexao: async () => (o.status === null ? null : { status: o.status ?? "ativa" }),
    loja: async () => ({ dominios: o.dominios ?? ["loja-exemplo.com.br"], telefones: o.telefones ?? [] }),
    avisosDepois: async (_t, depois, ate, limite) => {
      buscas.push({ depois, ate });
      return avisos.filter((a) => !depois || a.chegouEm > depois.em || (a.chegouEm === depois.em && a.id > depois.id)).slice(0, limite);
    },
    esquecidos: async () => ({ pedidos: new Set(), clientes: new Map(), ...o.esquecidos }),
    visitanteDoLink: async (_t, chave) => (chave === GJ ? (o.visitante ?? null) : null),
    hostDaPagina: async () => o.host ?? null,
    gravarPacote: async (_t, corpo) => {
      pacotes.push(corpo);
      return o.semVisita ? { visitaId: null, visitanteId: null, pessoaId: null } : { visitaId: "va", visitanteId: "ga", pessoaId: null };
    },
    identificar: async (_t, i) => { pessoas.push(i); return "p1"; },
    gravarVenda: async (_t, v) => {
      const erro = o.falhaNo?.[++gravacoes];
      if (erro) throw erro;
      vendas.push(v);
      return "s1";
    },
  };
  const rodar = (cursor: string | null = null, prazo = o.prazo) => {
    let n = 0;
    return criarTarefaYampi(deps).rodar({
      tenantId: o.loja ?? LOJA, agora: AGORA, cursor, estado: o.estado ?? {}, acabou: () => prazo !== undefined && n++ >= prazo,
      avancar: async (c, estado = {}) => void passos.push({ cursor: c, estado }),
    });
  };
  return { rodar, vendas, pessoas, pacotes, passos, buscas };
}
const VISITANTE: VisitanteDoLink = { visitanteId: "g1", visita: { chave: VISITA, host: "loja-exemplo.com.br", caminho: "/kit-azul" } };

test("a Jornada não é consumidora do aviso da Yampi", () => {
  assert.deepEqual(CONSUMIDORES.map((c) => c.nome), ["rastreio"]);
});

test("carrinho com o código do link: contato e sacola na visita que tocou no link", async () => {
  const m = mundo([carrinho(1, { metadata: meta({ gj: GJ, pagina: "outra" }) })], { visitante: VISITANTE });
  assert.deepEqual(await m.rodar(), { feitas: 1, aviso: null });
  assert.deepEqual([m.pessoas[0].visitante, m.pessoas[0].visita, m.pessoas[0].via, m.pessoas[0].leadId], [GJ, VISITA, "yampi", null]);
  assert.equal(m.pacotes.length, 1);
  const [p] = m.pacotes;
  assert.deepEqual([p.visitor_key, p.visit_key, p.entry, p.pages], [GJ, VISITA, null, []]);
  assert.equal(p.events.length, 3);
  assert.ok(p.events.every((e) => e.kind === "sacola" && e.host === "loja-exemplo.com.br" && e.path === "/kit-azul" && e.product));
  assert.equal(new Set(p.events.map((e) => e.event_key)).size, 3);
  assert.deepEqual(m.vendas, []);
});

test("carrinho sem código: visita retroativa com UTM, gclid ou pagina; sem nada, só o contato", async () => {
  for (const [muda, tipo] of [
    [{ utm_source: "ig", utm_medium: "paid", utm_campaign: "natal" }, "pago"], [{ metadata: meta({ gclid: "g1" }) }, "pago"],
    [{ metadata: meta({ pagina: "kit-azul" }) }, "direto"], [{ metadata: meta({ gj: GJ, pagina: "kit-azul" }) }, "direto"],
  ] as const) {
    const m = mundo([carrinho(1, muda)]);
    await m.rodar();
    assert.deepEqual([m.pacotes[0].origin, m.pacotes[0].entry?.kind, m.pacotes[0].pages], ["retroativo", tipo, []]);
    assert.ok(m.pacotes[0].events.length > 0);
    assert.deepEqual([m.pessoas[0].via, m.pessoas[0].visitante, m.pessoas[0].visita], ["retroativo", m.pacotes[0].visitor_key, m.pacotes[0].visit_key]);
  }
  const m = mundo([carrinho(1)]);
  await m.rodar();
  assert.deepEqual([m.pacotes.length, m.pessoas[0].visitante, m.pessoas[0].via], [0, null, "yampi"]);
});

test("a página do link vira endereço da loja; URL de fora não", async () => {
  const chegada = async (pagina: string, o: Parameters<typeof mundo>[1] = {}) => {
    const m = mundo([pedido(1, { metadata: meta({ pagina }) })], o);
    await m.rodar();
    return [m.pacotes[0].entry?.landing_host, m.pacotes[0].entry?.landing_path];
  };
  assert.deepEqual(await chegada("kit-azul"), ["loja-exemplo.com.br", "/kit-azul"]);
  assert.deepEqual(await chegada("/kit-azul/", { host: "www.loja-exemplo.com.br" }), ["www.loja-exemplo.com.br", "/kit-azul"]);
  assert.deepEqual(await chegada("https://loja-exemplo.com.br/kit?cpf=1"), ["loja-exemplo.com.br", "/kit"]);
  assert.deepEqual(await chegada("https://outra.example/kit"), [null, null]);
  assert.deepEqual(await chegada("kit-azul", { dominios: [new URL(getPublicSiteUrl()).hostname] }), [null, null], "só o host da Girumo: não se sabe onde é");
});

test("pedido: a venda com valor, itens, pessoa e o visitante do link", async () => {
  const m = mundo([pedido(1, { ...situacao("paid"), metadata: meta({ gj: GJ }) })], { visitante: VISITANTE });
  await m.rodar();
  const [v] = m.vendas;
  assert.deepEqual(v.fonte, { yampiOrderId: "760528335", numero: "3939242869975355", em: new Date("2026-08-24T21:46:46Z") });
  assert.deepEqual([v.situacao, v.valor, v.pessoaId, v.visitante, v.itens?.length], ["paga", 537, "p1", { id: "g1", via: "yampi" }, 2]);
  assert.equal(v.em?.toISOString(), "2026-08-24T21:46:46.000Z");
  assert.deepEqual(m.pacotes, [], "a visita medida já existe: o pedido não mexe nela");
});

test("carrinho e pedido da mesma compra caem na mesma visita; de outra loja ou de outra compra, não", async () => {
  const origem = { metadata: meta({ pagina: "kit" }) };
  const m = mundo([carrinho(1, origem), pedido(2, origem), pedido(3, { ...origem, cart_token: "outro" })]);
  await m.rodar();
  const chaves = m.pacotes.map((p) => `${p.visitor_key}.${p.visit_key}`);
  assert.equal(chaves[0], chaves[1]);
  assert.notEqual(chaves[1], chaves[2]);
  assert.notEqual(m.pacotes[0].visitor_key, m.pacotes[0].visit_key);
  const outra = mundo([carrinho(1, origem)], { loja: LOJA.replace("1", "2") });
  await outra.rodar();
  assert.notEqual(outra.pacotes[0].visitor_key, m.pacotes[0].visitor_key);
});

test("situações da tabela do índice; a desconhecida fica aberta e à vista por uma semana", async () => {
  const mapa = {
    paid: "paga", handling_products: "paga", invoiced: "paga", ready_for_shipping: "paga", on_carriage: "paga", ready_for_pickup: "paga",
    shipment_exception: "paga", delivered: "paga", created: "aberta", waiting_payment: "aberta", authorized: "aberta", cancelled: "cancelada", refused: "cancelada",
  };
  const m = mundo(Object.keys(mapa).map((a, i) => pedido(i + 1, situacao(a))));
  assert.equal((await m.rodar()).aviso, null);
  assert.deepEqual(m.vendas.map((v) => v.situacao), Object.values(mapa));

  const nova = mundo([pedido(1, situacao("on_hold")), pedido(2, situacao("Ana 11900000000"))]);
  const r = await nova.rodar();
  assert.deepEqual(nova.vendas.map((v) => v.situacao), ["aberta", "aberta"]);
  assert.equal(r.aviso, "Situação de pedido da Yampi que a Girumo não conhece: on_hold, sem nome.");
  const { estado } = nova.passos.at(-1)!;
  assert.match((await mundo([], { estado }).rodar()).aviso ?? "", /on_hold/, "continua na rodada seguinte, sem aviso novo");
  assert.equal((await mundo([], { estado: { desconhecidas: { on_hold: "2026-08-17T11:00:00Z" } } }).rodar()).aviso, null);
});

test("pedido sem valor só muda a situação da linha que houver", async () => {
  const m = mundo([pedido(1, { value_total: 0, ...situacao("paid") })]);
  await m.rodar();
  assert.deepEqual(Object.keys(m.vendas[0]), ["fonte", "situacao"]);
  assert.deepEqual(m.pessoas, []);
});

test("telefone da própria loja não vira pessoa; a venda entra", async () => {
  const m = mundo([pedido(1), carrinho(2)], { telefones: ["1199990002"] });
  assert.equal((await m.rodar()).feitas, 2);
  assert.deepEqual([m.pessoas.length, m.vendas[0].pessoaId], [0, null]);
});

test("esquecida: o pedido dela não recria pessoa nem visita, e o carrinho antigo também não", async () => {
  const origem = { metadata: meta({ pagina: "kit" }) };
  const m = mundo([pedido(1, origem)], { esquecidos: { pedidos: new Set(["760528335"]) } });
  await m.rodar();
  assert.deepEqual([m.pessoas.length, m.pacotes.length], [0, 0]);
  assert.deepEqual([m.vendas[0].telefone, m.vendas[0].pessoaId, m.vendas[0].visitante], [null, null, null]);
  const c = mundo([carrinho(1, origem)], { semVisita: true });
  await c.rodar();
  assert.deepEqual(c.pessoas, []);
});

test("o que é de antes do esquecimento não traz a cliente de volta; compra nova é de uma pessoa nova", async () => {
  const origem = { metadata: meta({ gj: GJ, pagina: "kit" }) };
  const todos = [carrinho(1, origem), pedido(2, origem), aviso(3, "transaction.payment.refused", { ...fixture("aviso-order-created"), ...origem }), carrinho(4)];
  const depois = mundo(todos, { esquecidos: { clientes: new Map([["446973491", "2026-08-25T00:00:00+00:00"]]) } });
  assert.equal((await depois.rodar()).feitas, 4);
  assert.deepEqual([depois.pessoas.length, depois.pacotes.length, depois.vendas.length], [0, 0, 1]);
  assert.deepEqual([depois.vendas[0].telefone, depois.vendas[0].pessoaId], [null, null]);
  const antes = mundo([pedido(1)], { esquecidos: { clientes: new Map([["446973491", "2026-08-20T00:00:00+00:00"]]) } });
  await antes.rodar();
  assert.equal(antes.pessoas.length, 1);
});

test("telefone de enfeite não junta ninguém: some da pessoa e da venda; sobra o e-mail, se houver", async () => {
  const cliente = (muda: object) => ({ customer: { data: { id: 9, phone: { full_number: "11999999999" }, ...muda } } });
  const com = mundo([pedido(1, cliente({ email: "cliente.teste@example.com" }))]);
  await com.rodar();
  assert.deepEqual(com.pessoas[0].chaves.map((k) => k.tipo), ["email", "yampi"]);
  assert.equal(com.vendas[0].telefone, null);
  const sem = mundo([pedido(1, cliente({}))]);
  await sem.rodar();
  assert.deepEqual([sem.pessoas.length, sem.vendas[0].pessoaId, sem.vendas[0].telefone], [0, null, null]);
});

test("pagamento recusado: só o contato, nunca uma visita nova", async () => {
  const r = { ...fixture("aviso-order-created"), metadata: meta({ pagina: "kit", gj: GJ }) };
  const sem = mundo([aviso(1, "transaction.payment.refused", r)]);
  await sem.rodar();
  assert.deepEqual([sem.pacotes.length, sem.vendas.length, sem.pessoas[0].visitante], [0, 0, null]);
  const com = mundo([aviso(1, "transaction.payment.refused", r)], { visitante: VISITANTE });
  await com.rodar();
  assert.deepEqual([com.pacotes.length, com.pessoas[0].visitante], [0, GJ]);
});

test("nada de documento, endereço, IP, nome ou e-mail chega ao banco", async () => {
  const origem = { metadata: meta({ pagina: "kit" }) };
  const m = mundo([carrinho(1, origem), pedido(2, origem)]);
  const r = await m.rodar();
  const { cpf, ip, name, first_name, email, token } = (fixture("aviso-order-created").customer as { data: Record<string, string> }).data;
  const { street, zipcode, neighborhood, city, full_address } = (fixture("aviso-order-created").shipping_address as { data: Record<string, string> }).data;
  const tudo = JSON.stringify([m.vendas, m.pessoas, m.pacotes, m.passos, r]);
  for (const p of [cpf, ip, name, first_name, email, token, street, zipcode, neighborhood, city, full_address, String(fixture("aviso-order-created").ip)]) {
    assert.ok(!tudo.includes(p), "dado de pessoa a caminho do banco");
  }
});

test("trinta dias de uma vez, com pausas no meio e empate de hora: cada aviso uma vez, em ordem", async () => {
  const todos = Array.from({ length: 230 }, (_, i) => pedido(i + 1, { id: 1000 + i }, `2026-08-2${Math.floor(i / 60)}T10:00:00.000001+00:00`));
  const m = mundo(todos);
  let cursor: string | null = null;
  for (let rodada = 0; rodada < 50; rodada++) {
    const antes = m.passos.length;
    await m.rodar(cursor, 38);
    if (m.passos.length === antes) break;
    cursor = m.passos.at(-1)!.cursor;
  }
  assert.deepEqual(m.vendas.map((v) => "yampiOrderId" in v.fonte && v.fonte.yampiOrderId), todos.map((_, i) => String(1000 + i)));
});

test("cai no meio: o cursor cobre só o que foi gravado, e o erro sobe", async () => {
  const m = mundo([pedido(1), pedido(2), pedido(3)], { falhaNo: { 2: new Error("canceling statement due to statement timeout") } });
  await assert.rejects(m.rodar());
  assert.deepEqual(m.passos.map((p) => p.cursor), [`${pedido(1).chegouEm}|${uuid(1)}`]);
});

test("aviso que não se lê, ou que o banco recusa, não trava a fila", async () => {
  const m = mundo([aviso(1, "order.paid", { id: 1 }), pedido(2), pedido(3), pedido(4)], { falhaNo: { 1: new Error("venda_invalida"), 2: new Error("journey_ingest: P0001") } });
  assert.deepEqual(await m.rodar(), { feitas: 1, aviso: "3 avisos da Yampi não puderam ser lidos." });
  assert.equal(m.passos.at(-1)?.cursor, `${pedido(4).chegouEm}|${uuid(4)}`);
});

test("conexão: sem Yampi não lê nada; com problema, anota e segue", async () => {
  const sem = mundo([pedido(1)], { status: null });
  assert.deepEqual([await sem.rodar(), sem.buscas.length], [{ feitas: 0, aviso: null }, 0]);
  assert.deepEqual(await mundo([pedido(1)], { status: "credencial_invalida" }).rodar(), { feitas: 1, aviso: "A Yampi precisa ser conectada de novo." });
  assert.match((await mundo([], { status: "aviso_desativado" }).rodar()).aviso ?? "", /parou de avisar/);
});

test("deixa assentar 2 minutos, e cursor torto recomeça do início", async () => {
  const m = mundo([]);
  await m.rodar("lixo");
  assert.deepEqual(m.buscas[0], { depois: null, ate: new Date(AGORA.getTime() - 120_000) });
});
