import assert from "node:assert/strict";
import { test } from "node:test";

import { creditos, creditosDaPessoa, pedidoFeitoAte, type Credito, type VendaDaPessoa, type VendaParaCredito, type VisitaParaCredito } from "./credito";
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
  return {
    em: PEDIDO, pagaEm: null, primeiraCompra: true, visitas: [], entradaNoGrupo: null, estavaNoGrupo: false, declarada: null, daPrimeira: null, anuncioDoPedido: null, ...mais,
  };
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

test("comprou pelo Instagram e voltou pelo grupo no mesmo dia: a venda é do Instagram", () => {
  const bio = visita("comprou", "2026-12-10T14:47:00-03:00", "organico", { via: "yampi" });
  const grupo = visita("voltou", "2026-12-10T15:22:00-03:00", "grupo", { canal: "WhatsApp" });
  assert.deepEqual(ids(venda({ visitas: [bio, grupo] })), ["comprou", "comprou"]);
  // Só com a volta, ninguém viu de onde a compra veio: segue a escada de quem não tem visita, nos dois modelos.
  assert.deepEqual(vias(venda({ visitas: [grupo] })), ["nenhuma", "nenhuma"]);
  assert.deepEqual(vias(venda({ visitas: [grupo], declarada: "google" })), ["declarada", "declarada"]);
});

test("a visita conta até a hora do pedido, mais os 5 minutos do relógio do navegador", () => {
  assert.deepEqual(ids(venda({ visitas: [visita("junto", "2026-12-10T15:00:00-03:00", "pago")] })), ["junto", "junto"]);
  assert.deepEqual(ids(venda({ visitas: [visita("limite", "2026-12-10T15:05:00.000-03:00", "pago")] })), ["limite", "limite"]);
  assert.deepEqual(vias(venda({ visitas: [visita("depois", "2026-12-10T15:05:00.001-03:00", "pago")] })), ["nenhuma", "nenhuma"]);
});

test("pago antes da hora do pedido (o Bling viu depois): vale a do pagamento; pago depois, vale a do pedido", () => {
  const visitas = [visita("comprou", "2026-12-10T13:19:00-03:00", "organico"), visita("voltou", "2026-12-10T13:53:00-03:00", "grupo")];
  assert.deepEqual(ids(venda({ visitas })), ["voltou", "comprou"], "sem o pagamento, a hora em que o Bling viu é a que há");
  assert.deepEqual(ids(venda({ visitas, pagaEm: new Date("2026-12-10T13:31:00-03:00") })), ["comprou", "comprou"]);
  // Pix gerado às 15h e pago às 18h: a visita das 17h voltou para pagar um pedido que já existia.
  const pix = venda({ pagaEm: new Date("2026-12-10T18:00:00-03:00"), visitas: [visita("comprou", "2026-12-10T14:50:00-03:00", "organico"), visita("pagou", "2026-12-10T17:00:00-03:00", "grupo")] });
  assert.deepEqual(ids(pix), ["comprou", "comprou"]);
  // A visita feita do aviso da compra nasce com a hora dele, segundos depois do pagamento.
  const doAviso = venda({ pagaEm: new Date("2026-12-10T13:31:00-03:00"), visitas: [visita("aviso", "2026-12-10T13:31:39-03:00", "pago", { via: "retroativo" })] });
  assert.deepEqual(ids(doAviso), ["aviso", "aviso"]);
});

test("venda que só tem o dia (12:00 em ponto de São Paulo): vale até o fim dele; com pagamento, até o pagamento", () => {
  const soODia = { em: new Date("2026-12-10T12:00:00-03:00") };
  assert.deepEqual(ids(venda({ ...soODia, visitas: [visita("noite", "2026-12-10T23:59:59-03:00", "pago")] })), ["noite", "noite"]);
  assert.deepEqual(vias(venda({ ...soODia, visitas: [visita("amanha", "2026-12-11T00:05:00-03:00", "pago")] })), ["nenhuma", "nenhuma"]);
  assert.deepEqual(vias(venda({ ...soODia, pagaEm: new Date("2026-12-10T16:00:00-03:00"), visitas: [visita("noite", "2026-12-10T20:00:00-03:00", "pago")] })), ["nenhuma", "nenhuma"]);
  // Um segundo depois do meio-dia já é hora de verdade.
  assert.deepEqual(vias(venda({ em: new Date("2026-12-10T12:00:01-03:00"), visitas: [visita("tarde", "2026-12-10T12:10:00-03:00", "pago")] })), ["nenhuma", "nenhuma"]);
});

test("até quando o pedido já existia, sem a folga: a hora dele, a do pagamento ou o fim do dia de São Paulo", () => {
  const ate = (em: string, pagaEm: string | null = null) => pedidoFeitoAte(new Date(em), pagaEm === null ? null : new Date(pagaEm)).toISOString();
  assert.equal(ate("2026-12-10T15:00:00-03:00"), "2026-12-10T18:00:00.000Z");
  assert.equal(ate("2026-12-10T15:00:00-03:00", "2026-12-10T13:31:15-03:00"), "2026-12-10T16:31:15.000Z");
  assert.equal(ate("2026-12-10T15:00:00-03:00", "2026-12-11T09:00:00-03:00"), "2026-12-10T18:00:00.000Z");
  assert.equal(ate("2026-12-10T12:00:00-03:00"), "2026-12-11T02:59:59.999Z");
  assert.equal(ate("2026-12-10T12:00:00-03:00", "2026-12-10T11:00:00-03:00"), "2026-12-10T14:00:00.000Z");
  // 23h de São Paulo já é o dia seguinte em UTC, e 12:00 de UTC não é meio-dia de lá.
  assert.equal(ate("2026-12-10T23:00:00-03:00"), "2026-12-11T02:00:00.000Z");
  assert.equal(ate("2026-12-10T12:00:00Z"), "2026-12-10T12:00:00.000Z");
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

test("já estava no grupo quando comprou: só onde a venda ficaria sem origem", () => {
  const c = creditos(venda({ estavaNoGrupo: true }), JANELA);
  assert.deepEqual([c.ultimo.via, c.ultimo.tipo, c.ultimo.canal, c.ultimo.certeza], ["grupo", "grupo", "WhatsApp", "telefone"]);
  assert.deepEqual(c.primeiro, c.ultimo);
  // Visita, primeira compra com origem e o que a cliente contou valem mais.
  assert.deepEqual(ids(venda({ estavaNoGrupo: true, visitas: [visita("a", "2026-12-01T10:00:00-03:00", "direto")] })), ["a", "a"]);
  assert.deepEqual(vias(venda({ estavaNoGrupo: true, primeiraCompra: false, daPrimeira: daVisita })), ["recompra", "recompra"]);
  assert.deepEqual(vias(venda({ estavaNoGrupo: true, declarada: "loja_fisica" })), ["declarada", "declarada"]);
  assert.deepEqual(vias(venda({ estavaNoGrupo: true, primeiraCompra: false, daPrimeira: semOrigem })), ["grupo", "grupo"]);
});

test("a recompra de quem estava no grupo na primeira vez herda o grupo, mesmo tendo saído dele", () => {
  const r = creditosDaPessoa([daPessoa("1", "2026-11-02", { estavaNoGrupo: true }), daPessoa("2", "2026-12-10")], JANELA);
  assert.deepEqual(r.map((v) => [v.id, v.ultimo.via, v.ultimo.tipo]), [["1", "grupo", "grupo"], ["2", "recompra", "grupo"]]);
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
  assert.deepEqual(lido("ja_era_cliente"), ["declarada", "Já era cliente", "indefinido", "declarada"]);
  assert.deepEqual(lido("outro"), ["declarada", "Outro", "indefinido", "declarada"]);
});

function daPessoa(id: string, dia: string, mais: Partial<VendaDaPessoa> = {}): VendaDaPessoa {
  return { id, em: new Date(`${dia}T12:00:00-03:00`), pagaEm: null, conta: true, visitas: [], entradaNoGrupo: null, estavaNoGrupo: false, declarada: null, anuncioDoPedido: null, gravado: null, ...mais };
}

test("as vendas de uma pessoa: a segunda herda da primeira, em qualquer ordem de entrada", () => {
  const visitas = [visita("a", "2026-06-01T10:00:00-03:00", "pago")];
  const r = creditosDaPessoa([daPessoa("2", "2026-12-10", { visitas }), daPessoa("1", "2026-06-02", { visitas })], JANELA);
  assert.deepEqual(r.map((v) => [v.id, v.primeiraCompra, v.ultimo.via, v.primeiro.via]), [["1", true, "visita", "visita"], ["2", false, "recompra", "visita"]]);
});

test("já era cliente: da venda marcada em diante nenhuma é a primeira compra, e as seguintes herdam a resposta", () => {
  const marcada = { declarada: "ja_era_cliente" };
  const lidas = (vendas: VendaDaPessoa[]) => creditosDaPessoa(vendas, JANELA).map((v) => [v.id, v.primeiraCompra, v.ultimo.via, v.ultimo.canal]);
  assert.deepEqual(lidas([daPessoa("1", "2026-11-02", marcada), daPessoa("2", "2026-12-10")]), [
    ["1", false, "declarada", "Já era cliente"], ["2", false, "recompra", "Já era cliente"],
  ]);
  // Marcada só na segunda, a primeira que a Girumo viu continua sendo a primeira.
  assert.deepEqual(lidas([daPessoa("1", "2026-11-02"), daPessoa("2", "2026-12-10", marcada)]), [
    ["1", true, "nenhuma", null], ["2", false, "declarada", "Já era cliente"],
  ]);
  // Cancelada, a venda sai da conta. O que a cliente contou continua verdade.
  assert.deepEqual(lidas([daPessoa("1", "2026-11-02", { ...marcada, conta: false }), daPessoa("2", "2026-12-10")]), [
    ["1", false, "declarada", "Já era cliente"], ["2", false, "nenhuma", null],
  ]);
  // Uma visita na janela segue valendo mais que a resposta, e a venda segue sem ser a primeira.
  const visitas = [visita("a", "2026-12-08T10:00:00-03:00", "pago")];
  assert.deepEqual(lidas([daPessoa("1", "2026-12-10", { ...marcada, visitas })]), [["1", false, "visita", visitas[0].canal]]);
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

test("propriedade: toda venda tem um crédito por modelo, a soma por tipo é o total, e nenhum é de visita de depois do pedido", () => {
  let semente = 7;
  const sorteia = (n: number) => (semente = (semente * 48271) % 2147483647) % n;
  const tipos: TipoDaEntrada[] = ["pago", "organico", "grupo", "direto", "indefinido"];
  // 15h30 de São Paulo e de hora em hora: nunca 12:00 em ponto, que valeria o dia todo.
  const quando = () => new Date(PEDIDO.getTime() + 30 * 60_000 - sorteia(200 * 24) * 3_600_000 + 5 * 24 * 3_600_000);
  let deVisita = 0;
  for (let rodada = 0; rodada < 300; rodada += 1) {
    const visitas = Array.from({ length: sorteia(5) }, (_, i) => ({ ...visita(String(i), "2026-01-01T00:00:00Z", tipos[sorteia(5)]), em: quando() }));
    const vendas = Array.from({ length: 1 + sorteia(5) }, (_, i) => ({
      ...daPessoa(String(i), "2026-01-01", { conta: sorteia(4) > 0, visitas, declarada: sorteia(3) ? null : "outro" }),
      em: quando(), pagaEm: sorteia(2) ? null : quando(), entradaNoGrupo: sorteia(3) ? null : { em: quando(), grupo: "Grupo Exemplo" }, estavaNoGrupo: sorteia(2) === 0,
      centavos: 1 + sorteia(100_000),
    }));
    const r = creditosDaPessoa(vendas, JANELA);
    for (const c of r) {
      const { em, pagaEm } = vendas.find((v) => v.id === c.id)!;
      const existia = [em, ...(pagaEm ? [pagaEm] : [])].map((d) => d.getTime() + 5 * 60_000);
      for (const { visitaId } of [c.ultimo, c.primeiro]) {
        const comecou = visitas.find((x) => x.id === visitaId)?.em.getTime();
        if (comecou !== undefined) { deVisita += 1; assert.ok(existia.every((limite) => comecou <= limite)); }
      }
    }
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
  assert.ok(deVisita > 500, `o sorteio quase não creditou visita: ${deVisita}`);
});

// --- código do anúncio que abre o WhatsApp (W0) ---

const DO_ANUNCIO = { canal: "Meta", campanha: "Inverno", conjunto: "Amplo", anuncio: "Carrossel", anuncioId: "987" };
const CREDITO_DO_ANUNCIO: Credito = {
  via: "anuncio", certeza: "confirmada", visitaId: null, tipo: "pago", canal: "Meta", campanha: "Inverno", conjunto: "Amplo",
  anuncio: "Carrossel", anuncioId: "987", palavra: null, pagina: null,
};

test("código do anúncio sem visita: o anúncio nos dois modelos", () => {
  assert.deepEqual(creditos(venda({ anuncioDoPedido: DO_ANUNCIO }), JANELA), { ultimo: CREDITO_DO_ANUNCIO, primeiro: CREDITO_DO_ANUNCIO });
});

test("código do anúncio ganha de qualquer visita no último, mesmo no dia do pedido", () => {
  const c = creditos(venda({ anuncioDoPedido: DO_ANUNCIO, visitas: [visita("hoje", "2026-12-10T12:00:00-03:00", "pago")] }), JANELA);
  assert.deepEqual(c.ultimo, CREDITO_DO_ANUNCIO);
  assert.deepEqual(c.primeiro, CREDITO_DO_ANUNCIO);
});

test("primeiro é a visita não direta mais antiga de antes do dia do pedido; direta e do dia não contam", () => {
  const c = creditos(venda({ anuncioDoPedido: DO_ANUNCIO, visitas: [
    visita("direta", "2026-10-01T10:00:00-03:00", "direto"), visita("velha", "2026-01-05T10:00:00-03:00", "organico"),
    visita("nova", "2026-12-09T23:59:59-03:00", "pago"), visita("hoje", "2026-12-10T00:00:00-03:00", "pago"),
  ] }), JANELA);
  assert.equal(c.ultimo.via, "anuncio");
  assert.equal(c.primeiro.visitaId, "velha");
  const sem = creditos(venda({ anuncioDoPedido: DO_ANUNCIO, visitas: [visita("direta", "2026-12-01T10:00:00-03:00", "direto")] }), JANELA);
  assert.deepEqual(sem.primeiro, CREDITO_DO_ANUNCIO);
});

function vendaDaPessoa(id: string, em: string, mais: Partial<VendaDaPessoa> = {}): VendaDaPessoa {
  return { id, em: new Date(em), pagaEm: null, visitas: [], entradaNoGrupo: null, estavaNoGrupo: false, declarada: null, anuncioDoPedido: null, conta: true, gravado: null, ...mais };
}

test("recompra sem código herda o anúncio da primeira; a segunda compra com código próprio vale o dela", () => {
  const outro = { ...DO_ANUNCIO, campanha: "Primavera", anuncioId: "555" };
  const [primeira, segunda, terceira] = creditosDaPessoa([
    vendaDaPessoa("1", "2026-12-01T10:00:00-03:00", { anuncioDoPedido: DO_ANUNCIO }),
    vendaDaPessoa("2", "2026-12-05T10:00:00-03:00"),
    vendaDaPessoa("3", "2026-12-08T10:00:00-03:00", { anuncioDoPedido: outro }),
  ], JANELA);
  assert.equal(primeira.ultimo.via, "anuncio");
  assert.deepEqual([segunda.ultimo.via, segunda.ultimo.campanha, segunda.primeiro.via], ["recompra", "Inverno", "recompra"]);
  assert.deepEqual([terceira.ultimo.via, terceira.ultimo.campanha, terceira.primeiro.campanha], ["anuncio", "Primavera", "Primavera"]);
});

test("crédito de visita vencida não segura o último quando o pedido tem código; no primeiro a vencida continua valendo", () => {
  const vencida: Credito = {
    via: "visita", certeza: "telefone", visitaId: null, tipo: "pago", canal: "Google", campanha: "Antiga", conjunto: null,
    anuncio: null, anuncioId: null, palavra: null, pagina: "loja-exemplo.com.br/",
  };
  const roda = (gravado: Credito) => creditosDaPessoa([
    vendaDaPessoa("1", "2026-12-01T10:00:00-03:00", { anuncioDoPedido: DO_ANUNCIO, gravado: { ultimo: gravado, primeiro: gravado } }),
  ], JANELA)[0];
  assert.deepEqual(roda(vencida).ultimo, CREDITO_DO_ANUNCIO);
  assert.deepEqual(roda(vencida).primeiro, vencida);
  // A vencida direta não é "visita não direta": o anúncio passa na frente nos dois.
  assert.deepEqual(roda({ ...vencida, tipo: "direto", canal: "Direto" }).primeiro, CREDITO_DO_ANUNCIO);
});

test("tirar o código (ligaram a visita à mão) desfaz o crédito do anúncio", () => {
  const [v] = creditosDaPessoa([vendaDaPessoa("1", "2026-12-10T10:00:00-03:00", {
    visitas: [visita("v", "2026-12-09T10:00:00-03:00", "organico")],
    gravado: { ultimo: CREDITO_DO_ANUNCIO, primeiro: CREDITO_DO_ANUNCIO },
  })], JANELA);
  assert.deepEqual([v.ultimo.visitaId, v.primeiro.visitaId], ["v", "v"]);
});

test("conversa e código do mesmo anúncio: um crédito só, o do código; de outro anúncio, cada um é um", () => {
  const anuncioDoPedido = { canal: "Meta", campanha: "Natal", conjunto: null, anuncio: "Vídeo", anuncioId: null };
  const conversa = visita("w", "2026-12-08T10:00:00-03:00", "pago", { canal: "Meta", via: "conversa", campanha: "Natal", anuncio: "Vídeo", anuncioId: "120", pagina: null, conversa: true });
  assert.deepEqual(vias(venda({ visitas: [conversa], anuncioDoPedido })), ["anuncio", "anuncio"]);
  assert.deepEqual(vias(venda({ visitas: [conversa], anuncioDoPedido: { ...anuncioDoPedido, anuncioId: "120" } })), ["anuncio", "anuncio"]);
  // Outro anúncio: o primeiro é a conversa, que veio antes.
  assert.deepEqual(ids(venda({ visitas: [conversa], anuncioDoPedido: { ...anuncioDoPedido, anuncioId: "999" } })), [null, "w"]);
  assert.deepEqual(ids(venda({ visitas: [{ ...conversa, conversa: false }], anuncioDoPedido })), [null, "w"], "visita ao site não é a conversa");
  // Sem código no pedido, a conversa dá o crédito dela.
  assert.deepEqual(ids(venda({ visitas: [conversa] })), ["w", "w"]);
  assert.equal(creditos(venda({ visitas: [conversa] }), JANELA).ultimo.certeza, "confirmada");
});
