import assert from "node:assert/strict";
import { test } from "node:test";

import { creditos, creditosDaPessoa, type Credito, type VendaDaPessoa, type VendaParaCredito, type VisitaParaCredito } from "./credito";
import type { TipoDaEntrada } from "./tipos";

const PEDIDO = new Date("2026-12-10T15:00:00-03:00");
const JANELA = 90;

function visita(id: string, em: string, tipo: TipoDaEntrada, mais: Partial<VisitaParaCredito> = {}): VisitaParaCredito {
  return {
    id, em: new Date(em), tipo, canal: tipo === "direto" ? "Direto" : "Instagram", via: "cadastro", campanha: null, conjunto: null,
    anuncio: null, anuncioId: null, palavra: null, pagina: "loja-exemplo.com.br/", ...mais,
  };
}
function venda(mais: Partial<VendaParaCredito> = {}): VendaParaCredito {
  return { em: PEDIDO, primeiraCompra: true, visitas: [], entradaNoGrupo: null, declarada: null, daPrimeira: null, ...mais };
}
const ids = (v: VendaParaCredito) => {
  const c = creditos(v, JANELA);
  return [c.ultimo.visitaId, c.primeiro.visitaId];
};
const vias = (v: VendaParaCredito) => {
  const c = creditos(v, JANELA);
  return [c.ultimo.via, c.primeiro.via];
};

test("anúncio e depois visita direta: o anúncio, com tudo o que ele diz", () => {
  const anuncio = visita("a", "2026-12-01T10:00:00-03:00", "pago", {
    via: "codigo", campanha: "Verão", conjunto: "Frio", anuncio: "Vídeo", anuncioId: "123", palavra: "vestido",
  });
  const c = creditos(venda({ visitas: [visita("d", "2026-12-09T10:00:00-03:00", "direto"), anuncio] }), JANELA);
  const esperado: Credito = {
    via: "visita", certeza: "confirmada", visitaId: "a", tipo: "pago", canal: "Instagram", campanha: "Verão", conjunto: "Frio",
    anuncio: "Vídeo", anuncioId: "123", palavra: "vestido", pagina: "loja-exemplo.com.br/",
  };
  assert.deepEqual(c, { ultimo: esperado, primeiro: esperado });
});

test("último é a mais nova que não é direta, primeiro a mais antiga", () => {
  assert.deepEqual(ids(venda({ visitas: [
    visita("2", "2026-12-02T10:00:00-03:00", "organico"), visita("0", "2026-11-01T10:00:00-03:00", "direto"),
    visita("3", "2026-12-03T10:00:00-03:00", "indefinido"), visita("1", "2026-12-01T10:00:00-03:00", "pago"),
  ] })), ["3", "1"]);
});

test("só direta: a mais nova no último e a mais antiga no primeiro", () => {
  assert.deepEqual(ids(venda({ visitas: [
    visita("1", "2026-12-01T10:00:00-03:00", "direto"), visita("2", "2026-12-02T10:00:00-03:00", "direto"),
  ] })), ["2", "1"]);
});

test("visita no mesmo dia do pedido conta até a meia-noite de São Paulo; depois, não", () => {
  assert.deepEqual(ids(venda({ visitas: [visita("noite", "2026-12-10T23:59:59-03:00", "pago")] })), ["noite", "noite"]);
  assert.deepEqual(vias(venda({ visitas: [visita("depois", "2026-12-11T00:00:00-03:00", "pago")] })), ["nenhuma", "nenhuma"]);
  // Pedido às 23h de São Paulo: em UTC já é o dia seguinte, e o dia que vale é o de lá.
  const noite = venda({ em: new Date("2026-12-10T23:00:00-03:00"), visitas: [visita("depois", "2026-12-11T01:00:00-03:00", "pago")] });
  assert.deepEqual(vias(noite), ["nenhuma", "nenhuma"]);
});

test("fora da janela não conta para o último e conta para o primeiro", () => {
  assert.deepEqual(ids(venda({ visitas: [visita("no-limite", "2026-09-11T00:00:00-03:00", "pago")] })), ["no-limite", "no-limite"]);
  const v = venda({ visitas: [visita("velha", "2026-09-10T23:59:59-03:00", "pago")], declarada: "google" });
  assert.deepEqual(ids(v), [null, "velha"]);
  assert.deepEqual(vias(v), ["declarada", "visita"]);
});

test("a certeza vem de como a visita foi ligada", () => {
  const certeza = (via: VisitaParaCredito["via"]) =>
    creditos(venda({ visitas: [visita("a", "2026-12-01T10:00:00-03:00", "pago", { via })] }), JANELA).ultimo.certeza;
  assert.deepEqual([certeza("yampi"), certeza("chat"), certeza(null)], ["confirmada", "telefone", "nenhuma"]);
});

const daVisita = creditos(venda({ visitas: [visita("a", "2026-12-01T10:00:00-03:00", "pago", { via: "codigo", campanha: "Verão" })] }), JANELA);
const semOrigem = creditos(venda(), JANELA);
const grupo = { em: new Date("2026-12-01T10:00:00-03:00"), grupo: "Grupo Exemplo" };

test("sem visita: a recompra herda origem e certeza da primeira", () => {
  const c = creditos(venda({ primeiraCompra: false, daPrimeira: daVisita, entradaNoGrupo: grupo, declarada: "google" }), JANELA);
  assert.deepEqual(c.ultimo, { ...daVisita.ultimo, via: "recompra", visitaId: null });
  assert.deepEqual([c.ultimo.certeza, c.ultimo.campanha], ["confirmada", "Verão"]);
});

test("recompra com visita nova credita a visita; a primeira compra nunca é recompra", () => {
  const nova = [visita("nova", "2026-12-09T10:00:00-03:00", "organico")];
  assert.deepEqual(ids(venda({ primeiraCompra: false, daPrimeira: daVisita, visitas: nova })), ["nova", "nova"]);
  assert.deepEqual(vias(venda({ primeiraCompra: true, daPrimeira: daVisita })), ["nenhuma", "nenhuma"]);
});

test("recompra cuja primeira não tem origem cai para o grupo", () => {
  assert.deepEqual(vias(venda({ primeiraCompra: false, daPrimeira: semOrigem, entradaNoGrupo: grupo })), ["grupo", "grupo"]);
});

test("grupo só antes do pedido; depois dele, o que a cliente contou; nada, nenhuma", () => {
  const c = creditos(venda({ entradaNoGrupo: grupo, declarada: "google" }), JANELA).ultimo;
  assert.deepEqual([c.via, c.tipo, c.canal, c.certeza], ["grupo", "grupo", "WhatsApp", "telefone"]);
  assert.deepEqual(vias(venda({ entradaNoGrupo: { ...grupo, em: new Date("2026-12-11T10:00:00-03:00") }, declarada: "google" })), ["declarada", "declarada"]);
  assert.deepEqual([semOrigem.ultimo.via, semOrigem.ultimo.tipo, semOrigem.ultimo.canal, semOrigem.ultimo.certeza], ["nenhuma", null, null, "nenhuma"]);
});

test("declarada: o canal é o que ela contou, e só o grupo tem tipo", () => {
  const lido = (declarada: string) => {
    const c = creditos(venda({ declarada }), JANELA).ultimo;
    return [c.via, c.canal, c.tipo, c.certeza];
  };
  assert.deepEqual(lido("instagram"), ["declarada", "Instagram", "indefinido", "declarada"]);
  assert.deepEqual(lido("google"), ["declarada", "Google", "indefinido", "declarada"]);
  assert.deepEqual(lido("grupo"), ["declarada", "WhatsApp", "grupo", "declarada"]);
  assert.deepEqual(lido("indicacao"), ["declarada", "Indicação", "indefinido", "declarada"]);
  assert.deepEqual(lido("loja_fisica"), ["declarada", "Loja física", "indefinido", "declarada"]);
  assert.deepEqual(lido("outro"), ["declarada", "Outro", "indefinido", "declarada"]);
});

function daPessoa(id: string, dia: string, mais: Partial<VendaDaPessoa> = {}): VendaDaPessoa {
  return { id, em: new Date(`${dia}T12:00:00-03:00`), conta: true, visitas: [], entradaNoGrupo: null, declarada: null, gravado: null, ...mais };
}

test("as vendas de uma pessoa: a segunda herda da primeira, em qualquer ordem de entrada", () => {
  const visitas = [visita("a", "2026-06-01T10:00:00-03:00", "pago")];
  const r = creditosDaPessoa([daPessoa("2", "2026-12-10", { visitas }), daPessoa("1", "2026-06-02", { visitas })], JANELA);
  assert.deepEqual(r.map((v) => [v.id, v.primeiraCompra, v.ultimo.via, v.primeiro.via]), [["1", true, "visita", "visita"], ["2", false, "recompra", "visita"]]);
});

test("cancelar a primeira compra faz da segunda a primeira", () => {
  const r = creditosDaPessoa([daPessoa("1", "2026-06-02", { conta: false, declarada: "google" }), daPessoa("2", "2026-12-10")], JANELA);
  assert.deepEqual(r.map((v) => [v.id, v.primeiraCompra, v.ultimo.via]), [["1", true, "declarada"], ["2", true, "nenhuma"]]);
});

test("a visita venceu (400 dias): o crédito gravado fica, e só uma visita melhor o troca", () => {
  const vencido = (tipo: TipoDaEntrada) => {
    const c = creditos(venda({ visitas: [visita("x", "2026-12-01T10:00:00-03:00", tipo)] }), JANELA).ultimo;
    return { ultimo: { ...c, visitaId: null }, primeiro: { ...c, visitaId: null } };
  };
  const calcula = (gravado: VendaDaPessoa["gravado"], visitas: VisitaParaCredito[]) => {
    const [v] = creditosDaPessoa([daPessoa("1", "2026-12-10", { gravado, visitas, declarada: "google" })], JANELA);
    return [v.ultimo.tipo, v.primeiro.tipo];
  };
  const direta = [visita("d", "2026-12-05T10:00:00-03:00", "direto")];
  const organica = [visita("o", "2026-12-05T10:00:00-03:00", "organico")];
  assert.deepEqual(calcula(vencido("pago"), []), ["pago", "pago"]);
  assert.deepEqual(calcula(vencido("pago"), direta), ["pago", "pago"]);
  assert.deepEqual(calcula(vencido("pago"), organica), ["organico", "pago"]);
  assert.deepEqual(calcula(vencido("direto"), []), ["direto", "direto"]);
  assert.deepEqual(calcula(vencido("direto"), organica), ["organico", "organico"]);
  // Crédito que não era de visita, ou de visita que ainda existe, é refeito.
  assert.deepEqual(calcula(semOrigem, organica), ["organico", "organico"]);
  assert.deepEqual(calcula(daVisita, []), ["indefinido", "indefinido"]);
});

test("propriedade: toda venda tem um crédito por modelo, e a soma por tipo é o total", () => {
  let semente = 7;
  const sorteia = (n: number) => (semente = (semente * 48271) % 2147483647) % n;
  const tipos: TipoDaEntrada[] = ["pago", "organico", "grupo", "direto", "indefinido"];
  const quando = () => new Date(PEDIDO.getTime() - sorteia(200 * 24) * 3_600_000 + 5 * 24 * 3_600_000);
  for (let rodada = 0; rodada < 300; rodada += 1) {
    const visitas = Array.from({ length: sorteia(5) }, (_, i) => ({ ...visita(String(i), "2026-01-01T00:00:00Z", tipos[sorteia(5)]), em: quando() }));
    const vendas = Array.from({ length: 1 + sorteia(5) }, (_, i) => ({
      ...daPessoa(String(i), "2026-01-01", { conta: sorteia(4) > 0, visitas, declarada: sorteia(3) ? null : "outro" }),
      em: quando(), entradaNoGrupo: sorteia(3) ? null : { em: quando(), grupo: "Grupo Exemplo" }, centavos: 1 + sorteia(100_000),
    }));
    const r = creditosDaPessoa(vendas, JANELA);
    const total = vendas.reduce((s, v) => s + v.centavos, 0);
    for (const modelo of ["ultimo", "primeiro"] as const) {
      const porTipo = new Map<string, number>();
      for (const c of r) {
        const chave = c[modelo].tipo ?? "sem";
        porTipo.set(chave, (porTipo.get(chave) ?? 0) + (vendas.find((v) => v.id === c.id)?.centavos ?? NaN));
        assert.equal(c[modelo].tipo === null, c[modelo].via === "nenhuma");
      }
      assert.equal([...porTipo.values()].reduce((s, n) => s + n, 0), total);
    }
    const contam = r.filter((c) => vendas.find((v) => v.id === c.id)?.conta);
    assert.equal(contam.filter((c) => c.primeiraCompra).length, Math.min(contam.length, 1));
  }
});
