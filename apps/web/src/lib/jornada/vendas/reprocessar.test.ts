import assert from "node:assert/strict";
import { test } from "node:test";

import type { CadastroAntigo } from "@/lib/stores/jornada-reprocessar";
import type { CorpoDaIngestao, Identificacao } from "@/lib/stores/jornada-visitas";
import { CHAVE_RE_DE_TESTE } from "@/test/jornada-chave";

import { percorrer, reprocessar, type DepsDoReprocesso } from "./reprocessar";
import type { FimDaTarefa } from "./rodada";

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const AGORA = Date.parse("2026-12-24T12:00:00Z");
const TELEFONE = "+5511900000001";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const VAZIA = { source: null, medium: null, campaign: null, content: null, term: null };

const cadastro = (n: number, muda: Partial<CadastroAntigo> = {}): CadastroAntigo => ({
  id: id(n), em: `2026-12-01T10:00:${String(n % 60).padStart(2, "0")}.000001+00:00`, telefone: TELEFONE, fbp: null, daConversa: false, esquecido: false,
  origem: { pagina: "https://loja-exemplo.com.br/kit?gclid=abc&utm_term=vestido", referrer: "https://www.google.com/", utm: { ...VAZIA, source: "google", medium: "cpc" }, x: {} },
  ...muda,
});

function mundo(o: Partial<Record<"site" | "pagina" | "chat", CadastroAntigo[]>> & {
  medidas?: string[]; esquecidos?: [string, number][]; esquecidaAntes?: string[]; recusa?: string[]; quebra?: string; vendas?: number; codigoDaRecusa?: string;
} = {}) {
  const pacotes: CorpoDaIngestao[] = [];
  const pessoas: Identificacao[] = [];
  const creditadas: string[] = [];
  const fins: FimDaTarefa[] = [];
  const lojas = new Set<string>();
  let estado: Record<string, unknown> = {};
  let ocupada = false;
  let passos = Infinity;
  /** Chave do visitante -> a pessoa dele. */
  const navegadores = new Map<string, string | null>();
  const esquecidas: string[] = [];
  const leituras: string[] = [];
  const pagina = (etapa: string, lista: CadastroAntigo[] = []): DepsDoReprocesso["ler"]["site"] => async (t, janela, depois, limite) => {
    lojas.add(t);
    leituras.push(etapa);
    // Cópia: o que o banco devolveu não muda depois, mesmo que a linha mude.
    return structuredClone(lista.filter((l) => l.em <= janela.ate && l.em >= janela.desde && (!depois || l.em > depois.em || (l.em === depois.em && l.id > depois.id))).slice(0, limite));
  };
  const vendas = Array.from({ length: o.vendas ?? 0 }, (_, i) => ({ id: id(i), em: `2026-12-02T10:00:00.${String(i).padStart(6, "0")}+00:00` }));
  let ligada: () => boolean = () => true;
  const deps: DepsDoReprocesso = {
    ligada: async () => ligada(),
    abrir: async (tenantId, fonte) => (ocupada ? null : { tenantId, fonte, trava: "t", cursor: null, estado: structuredClone(estado) }),
    avancar: async (_f, _c, novo) => { estado = JSON.parse(JSON.stringify(novo)); },
    fechar: async (f, fim) => { estado = JSON.parse(JSON.stringify(f.estado)); fins.push(fim); },
    loja: async () => ({ dominios: ["loja-exemplo.com.br", "www.loja-exemplo.com.br"], telefones: ["1133330000"] }),
    esquecidos: async () => new Map(o.esquecidos ?? []),
    ler: { site: pagina("site", o.site), pagina: pagina("pagina", o.pagina), chat: pagina("chat", o.chat) },
    visitantes: async (_t, chaves) => chaves.filter((c) => navegadores.has(c)).map((c) => ({ chave: c, pessoaId: navegadores.get(c) ?? null })),
    // Como `journey_forget`: os visitantes dela ganham outra chave.
    esquecer: async (_t, pessoa) => {
      esquecidas.push(pessoa);
      for (const [c, p] of navegadores) if (p === pessoa) navegadores.delete(c);
      return true;
    },
    conversasMarcadas: async () => (o.chat ?? []).filter((l) => l.esquecido && l.telefone === null).map((l) => l.id),
    apagarSemPessoa: async (_t, chaves) => { for (const c of chaves) if (navegadores.get(c) === null) navegadores.delete(c); },
    medidas: async (_t, _e, linhas) => new Set(linhas.map((l) => l.id).filter((x) => o.medidas?.includes(x))),
    gravarPacote: async (_t, p) => {
      if (o.quebra && pacotes.length === 3 && o.quebra === "banco") throw new Error("journey_ingest: 57014");
      pacotes.push(p);
      if (!o.recusa?.includes(p.at) && !o.esquecidaAntes?.includes(p.at) && !navegadores.has(p.visitor_key)) navegadores.set(p.visitor_key, null);
      if (o.recusa?.includes(p.at)) throw new Error(`journey_ingest: ${o.codigoDaRecusa ?? "P0001"}`);
      return o.esquecidaAntes?.includes(p.at) ? { visitaId: null, visitanteId: null, pessoaId: null } : { visitaId: "v", visitanteId: "g", pessoaId: null };
    },
    identificar: async (_t, i) => {
      pessoas.push(i);
      const pessoa = `pessoa ${i.chaves[0].valor}`;
      navegadores.set(i.visitante!, pessoa);
      return pessoa;
    },
    vendasDesde: async (_t, _d, depois, limite) => vendas.filter((v) => !depois || v.em > depois.em).slice(0, limite),
    creditar: async (_t, ids) => { creditadas.push(...ids); return 0; },
  };
  const rodar = (dias = 90, limite = Infinity, agora = AGORA) => {
    passos = limite;
    return reprocessar(LOJA, dias, { agora: () => agora, acabou: () => passos-- <= 0 }, deps);
  };
  /** A chamada do cron: o núcleo, sem a trava. */
  const automatico = (limite = Infinity, agora = AGORA) => {
    passos = limite;
    return percorrer(LOJA, {
      estado, dias: 90, automatico: true, agora: () => agora, acabou: () => passos-- <= 0,
      avancar: async (novo) => { estado = JSON.parse(JSON.stringify(novo)); },
    }, deps);
  };
  return {
    rodar, automatico, deps, navegadores, esquecidas, leituras, pacotes, pessoas, creditadas, fins, lojas, ocupar: () => { ocupada = true; }, consertar: () => { o.quebra = undefined; },
    estado: () => estado, guardar: (e: Record<string, unknown>) => { estado = e; }, desligarQuando: (f: () => boolean) => { ligada = () => !f(); },
  };
}
const conta = (r: Awaited<ReturnType<typeof reprocessar>>) => ("ocupado" in r ? r : [r.terminou, r.visitas, r.puladas, r.vendas]);

test("cadastro do site vira visita retroativa com a origem, e a pessoa só pelo telefone", async () => {
  const m = mundo({ site: [cadastro(1)], vendas: 2 });
  assert.deepEqual(conta(await m.rodar()), [true, 1, 0, 2]);
  const [p] = m.pacotes;
  assert.match(p.visitor_key, CHAVE_RE_DE_TESTE);
  assert.match(p.visit_key, CHAVE_RE_DE_TESTE);
  assert.notEqual(p.visitor_key, p.visit_key);
  assert.deepEqual([p.origin, p.surface, p.consent, p.device, p.events, p.pages, p.at], ["retroativo", "site", "sem_resposta", null, [], [], cadastro(1).em]);
  const e = p.entry!;
  assert.deepEqual([e.landing_host, e.landing_path, e.referrer_host, e.channel, e.kind, e.gclid, e.keyword], ["loja-exemplo.com.br", "/kit", "www.google.com", "Google", "pago", "abc", "vestido"]);
  assert.deepEqual(m.pessoas, [{
    visitante: p.visitor_key, visita: p.visit_key, chaves: [{ tipo: "telefone", valor: "1100000001" }], via: "retroativo", leadId: null, quando: new Date(cadastro(1).em),
  }]);
  assert.deepEqual(m.creditadas, [id(0), id(1)]);
  assert.deepEqual([...m.lojas], [LOJA]);
  assert.doesNotMatch(JSON.stringify([m.estado(), m.fins]), /0000001"|9000/);
});

test("página da Girumo e conversa entram, cada uma na sua superfície; conversa sem telefone não tem pessoa", async () => {
  const m = mundo({ pagina: [cadastro(1)], chat: [cadastro(2), cadastro(3, { telefone: null })] });
  assert.deepEqual(conta(await m.rodar()), [true, 3, 0, 0]);
  assert.deepEqual(m.pacotes.map((p) => p.surface), ["pagina", "chat", "chat"]);
  assert.equal(m.pessoas.length, 2);
});

test("pula: veio do chat, já tem visita medida, sem origem, sem telefone que sirva, esquecida e o que o banco recusa", async () => {
  const semOrigem = { pagina: null, referrer: "https://www.loja-exemplo.com.br/x", utm: VAZIA, x: {} };
  const m = mundo({
    site: [
      cadastro(1, { daConversa: true }), cadastro(2), cadastro(3, { origem: semOrigem }), cadastro(4, { telefone: "+551133330000" }),
      cadastro(5, { telefone: "+5511999999999" }), cadastro(6, { telefone: "+5511900000006" }), cadastro(7), cadastro(8), cadastro(9),
      cadastro(10, { esquecido: true }),
    ],
    medidas: [id(2)],
    esquecidos: [["1100000006", Date.parse(cadastro(6).em) + 1]],
    recusa: [cadastro(7).em],
    esquecidaAntes: [cadastro(8).em],
  });
  assert.deepEqual(conta(await m.rodar()), [true, 1, 9, 0]);
  assert.equal(m.pacotes.some((p) => p.at === cadastro(10).em), false, "do marcado, nem a visita sem pessoa");
  assert.deepEqual(m.pessoas.map((p) => p.quando.toISOString()), [new Date(cadastro(9).em).toISOString()]);
});

test("cadastro feito depois de pedir para ser esquecida é outra história", async () => {
  const m = mundo({ site: [cadastro(6)], esquecidos: [["1100000001", Date.parse(cadastro(6).em) - 1000]] });
  assert.deepEqual(conta(await m.rodar()), [true, 1, 0, 0]);
});

test("o referrer da própria loja não é origem; o clique que só está na URL conta", async () => {
  const origem = { pagina: "https://loja-exemplo.com.br/?utm_source=ig&utm_campaign=verao&fbclid=f1&ad_id=120", referrer: "https://loja-exemplo.com.br/a", utm: VAZIA, x: { fbp: "fb.1.2.3" } };
  const m = mundo({ site: [cadastro(1, { origem })] });
  await m.rodar();
  const e = m.pacotes[0].entry!;
  assert.deepEqual([e.referrer_host, e.utm_source, e.utm_campaign, e.fbclid, e.ad_id, e.fbp], [null, "ig", "verao", "f1", "120", "fb.1.2.3"]);
});

test("duas vezes seguidas: as mesmas visitas, com as mesmas chaves", async () => {
  const m = mundo({ site: [cadastro(1), cadastro(2)], chat: [cadastro(1)], vendas: 1 });
  const primeira = await m.rodar();
  const n = m.pacotes.length;
  assert.deepEqual(await m.rodar(), primeira);
  assert.deepEqual(m.pacotes.slice(n), m.pacotes.slice(0, n));
  assert.equal(new Set(m.pacotes.map((p) => p.visit_key)).size, 3, "o mesmo id em tabelas diferentes não é a mesma visita");
});

test("para em qualquer ponto e continua: cada linha uma vez, na mesma janela", async () => {
  const linhas = (de: number) => Array.from({ length: 130 }, (_, i) => cadastro(de + i, { em: `2026-12-01T10:00:00.${String(Math.floor(i / 2)).padStart(6, "0")}+00:00` }));
  const m = mundo({ site: linhas(1000), pagina: linhas(2000), chat: linhas(3000), vendas: 250 });
  let voltas = 0;
  for (;;) {
    const r = await m.rodar(90, 37);
    voltas += 1;
    if ("ocupado" in r || r.terminou) break;
    assert.ok(voltas < 60);
  }
  assert.ok(voltas > 5);
  assert.equal(m.pacotes.length, 390);
  assert.equal(new Set(m.pacotes.map((p) => p.visit_key)).size, 390);
  assert.equal(m.creditadas.length, 250);
  assert.equal(new Set(m.creditadas).size, 250);
});

test("erro do banco no meio: fecha com o motivo, sobe, e a próxima continua de onde gravou", async () => {
  const m = mundo({ site: Array.from({ length: 6 }, (_, i) => cadastro(i + 1)), quebra: "banco" });
  await assert.rejects(m.rodar(), { message: "journey_ingest: 57014" });
  assert.deepEqual(m.fins, [{ ok: false, aviso: "journey_ingest: 57014", feitas: 0 }]);
  m.consertar();
  assert.deepEqual(conta(await m.rodar()), [true, 3, 0, 0]);
  assert.equal(new Set(m.pacotes.map((p) => p.visit_key)).size, 6);
});

test("outro período recomeça; fora da janela não entra; outra rodada no ar é avisada", async () => {
  const m = mundo({ site: [cadastro(1), cadastro(2)] });
  await m.rodar(90, 1);
  assert.deepEqual(conta(await m.rodar(7)), [true, 0, 0, 0]);
  assert.deepEqual(conta(await m.rodar(30)), [true, 2, 0, 0]);
  m.ocupar();
  assert.deepEqual(await m.rodar(), { ocupado: true });
});

test("parado há mais de um dia: recomeça, para não deixar os dias novos de fora", async () => {
  const m = mundo({ site: [cadastro(1), cadastro(2, { em: "2026-12-25T10:00:00+00:00" })] });
  await m.rodar(90, 2);
  assert.deepEqual(conta(await m.rodar(90, Infinity, AGORA + 2 * 24 * 3_600_000)), [true, 2, 0, 0]);
});

test("caractere que o banco não guarda, escondido na URL, some; a linha e as seguintes entram", async () => {
  const origem = { pagina: "https://loja-exemplo.com.br/kit?gclid=%00&utm_source=ig%00&utm_medium=bio", referrer: null, utm: VAZIA, x: {} };
  const m = mundo({ site: [cadastro(1, { origem }), cadastro(2)] });
  assert.deepEqual(conta(await m.rodar()), [true, 2, 0, 0]);
  const e = m.pacotes[0].entry!;
  assert.deepEqual([e.gclid, e.utm_source, e.utm_medium], [null, null, "bio"]);
});

test("dado que o banco não converte é da linha, não do lote", async () => {
  const m = mundo({ site: [cadastro(1), cadastro(2)], recusa: [cadastro(1).em], codigoDaRecusa: "22P05" });
  assert.deepEqual(conta(await m.rodar()), [true, 1, 1, 0]);
});

test("esquecida no meio do reprocessamento: o lote seguinte já não a traz", async () => {
  const m = mundo({ site: Array.from({ length: 101 }, (_, i) => cadastro(i, { em: `2026-12-01T10:00:00.${String(i).padStart(6, "0")}+00:00` })) });
  let lidas = 0;
  m.deps.esquecidos = async () => new Map((lidas++ === 0 ? [] : [["1100000001", AGORA]]) as [string, number][]);
  assert.deepEqual(conta(await m.rodar()), [true, 100, 1, 0]);
});

const totais = (e: Record<string, unknown>) => [e.etapa, e.rodadas, e.visitas, e.puladas, e.vendas];

test("o andamento soma a volta inteira, sem passar dos números, e zera na volta nova", async () => {
  const m = mundo({ site: [cadastro(1), cadastro(2), cadastro(3, { daConversa: true })], vendas: 2 });
  let t = AGORA;
  await percorrer(LOJA, { estado: {}, dias: 90, automatico: true, agora: () => (t += 10), acabou: (() => { let n = 2; return () => n-- <= 0; })(), avancar: async (novo) => m.guardar({ ...novo }) }, m.deps);
  assert.deepEqual(totais(m.estado()), ["site", 1, 1, 0, 0]);
  assert.ok((m.estado().ms as number) > 0);
  await m.automatico();
  assert.deepEqual(totais(m.estado()), ["fim", 2, 2, 1, 2]);
  await m.rodar();
  assert.deepEqual(totais(m.estado()), ["fim", 1, 2, 1, 2]);
});

test("sozinho: continua a volta de qualquer idade; terminada ou parada, não grava nada", async () => {
  const m = mundo({ site: [cadastro(1), cadastro(2, { em: "2026-12-25T10:00:00+00:00" })] });
  await m.automatico(2);
  const r = await m.automatico(Infinity, AGORA + 9 * 24 * 3_600_000);
  assert.deepEqual([r.terminou, r.visitas, m.pacotes.length], [true, 0, 1], "a janela continua a mesma: o cadastro de depois dela não entra");
  for (const guardado of [m.estado(), { ...m.estado(), etapa: "site", parou: true }]) {
    m.guardar(guardado);
    const nada = await percorrer(LOJA, { estado: guardado, dias: 90, automatico: true, agora: () => AGORA, acabou: () => false, avancar: async () => assert.fail("gravou") }, m.deps);
    assert.deepEqual([nada.visitas, nada.vendas], [0, 0]);
  }
});

test("sozinho: andamento de outro período ou incompleto começa uma volta nova de 90 dias", async () => {
  for (const guardado of [{ dias: 7, etapa: "vendas", desde: "2026-12-17T00:00:00.000Z", ate: "2026-12-24T00:00:00.000Z" }, { falhas: 3 }]) {
    const m = mundo({ site: [cadastro(1)] });
    m.guardar(guardado);
    await m.automatico();
    assert.deepEqual([m.estado().dias, m.estado().ate, m.estado().visitas, "falhas" in m.estado()], [90, new Date(AGORA).toISOString(), 1, false]);
  }
});

test("desligada no meio: para antes do lote seguinte, guarda o ponto e continua depois", async () => {
  const m = mundo({ site: Array.from({ length: 101 }, (_, i) => cadastro(i, { em: `2026-12-01T10:00:00.${String(i).padStart(6, "0")}+00:00` })), vendas: 1 });
  m.desligarQuando(() => m.pacotes.length >= 100);
  assert.deepEqual(conta(await m.rodar()), [false, 100, 0, 0]);
  assert.equal(m.estado().etapa, "site");
  const parada = await m.automatico();
  assert.deepEqual([parada.terminou, parada.visitas, m.pacotes.length], [false, 0, 100]);
  m.desligarQuando(() => false);
  assert.deepEqual(conta(await m.rodar()), [true, 1, 0, 1]);
});

test("o botão zera a conta de falhas e o parado, mesmo caindo antes de andar", async () => {
  const m = mundo({ site: [cadastro(1)] });
  await m.rodar(90, 0);
  m.guardar({ dias: 90, desde: "2026-09-25T12:00:00.000Z", ate: new Date(AGORA).toISOString(), etapa: "site", depois: null, falhas: 12, parou: true });
  m.deps.ler.site = async () => { throw new Error("site_captures: 57014"); };
  await assert.rejects(m.rodar());
  assert.deepEqual(["falhas" in m.estado(), "parou" in m.estado(), m.estado().etapa], [false, false, "site"]);
});

test("o banco recusa linhas: o log só conta, sem id nem dado", async (t) => {
  const log = t.mock.method(console, "warn", () => {});
  const m = mundo({ site: [cadastro(1), cadastro(2), cadastro(3)], recusa: [cadastro(1).em, cadastro(2).em] });
  await m.rodar();
  assert.deepEqual(log.mock.calls.map((c) => c.arguments), [[`[jornada/reprocessar] loja ${LOJA}: site: 2 recusadas`]]);
});

const trio = () => ({
  site: [cadastro(1), cadastro(2, { telefone: "+5511900000002" })],
  pagina: [cadastro(3), cadastro(4, { telefone: "+5511900000002" })],
  chat: [cadastro(5), cadastro(6, { telefone: null }), cadastro(7, { telefone: "+5511900000002" }), cadastro(8, { telefone: null })],
});
/** De quem sobrou navegador: as superfícies das linhas cujo visitante ainda está sob a chave delas. */
const sobraram = (m: ReturnType<typeof mundo>) => m.pacotes.filter((p) => m.navegadores.has(p.visitor_key)).map((p) => Number(p.at.slice(17, 19))).sort();

test("esquecida entre a leitura e a gravação: nas três etapas, o que foi gravado sai, e o das outras fica", async () => {
  const linhas = trio();
  const m = mundo(linhas);
  const gravar = m.deps.gravarPacote;
  m.deps.gravarPacote = async (t, p) => {
    // Na primeira gravação de cada etapa, `journey_forget` marca as linhas dela e a conversa sem telefone do navegador dela.
    for (const l of linhas[p.surface as "site" | "pagina" | "chat"]) if ([1, 3, 5, 6].includes(Number(l.id.slice(-2)))) l.esquecido = true;
    return gravar(t, p);
  };
  assert.deepEqual(conta(await m.rodar()), [true, 8, 0, 0]);
  assert.deepEqual(sobraram(m), [2, 4, 7, 8]);
  assert.deepEqual(m.esquecidas, ["pessoa 1100000001", "pessoa 1100000001", "pessoa 1100000001"], "uma vez por pessoa em cada lote");
});

test("esquecida só pelo telefone (contato do Bling) no meio do lote: a varredura também pega, e o das outras fica", async () => {
  const m = mundo({ site: [cadastro(1), cadastro(2, { telefone: "+5511900000002" }), cadastro(3)] });
  let leituras = 0;
  m.deps.esquecidos = async () => new Map((leituras++ === 0 ? [] : [["1100000001", AGORA]]) as [string, number][]);
  await m.rodar();
  assert.deepEqual(sobraram(m), [2]);
});

test("morreu entre gravar e varrer: a volta seguinte acha a linha marcada e varre", async () => {
  const linhas = [cadastro(1), cadastro(2, { telefone: "+5511900000002" })];
  const m = mundo({ site: linhas });
  const avancar = m.deps.avancar;
  m.deps.avancar = async () => { throw new Error("journey_sources: 57014"); };
  await assert.rejects(m.rodar());
  linhas[0].esquecido = true;
  m.deps.avancar = avancar;
  m.pacotes.length = 0;
  const chaves = [...m.navegadores.keys()];
  assert.equal(chaves.length, 2);
  assert.deepEqual(conta(await m.rodar()), [true, 1, 1, 0]);
  assert.deepEqual([...m.navegadores.keys()], [chaves[1]]);
});

test("a linha que caiu no meio da gravação também é varrida, e o erro sobe", async () => {
  const linhas = [cadastro(1)];
  const m = mundo({ site: linhas });
  m.deps.identificar = async () => {
    linhas[0].esquecido = true;
    throw new Error("journey_identify: 57014");
  };
  await assert.rejects(m.rodar(), { message: "journey_identify: 57014" });
  assert.equal(m.navegadores.size, 0);
});

test("varredura que falha não deixa o ponto andar; a volta seguinte termina o serviço", async () => {
  const linhas = [cadastro(1), cadastro(2, { telefone: "+5511900000002" })];
  const m = mundo({ site: linhas });
  const [gravar, esquecer] = [m.deps.gravarPacote, m.deps.esquecer];
  m.deps.gravarPacote = async (t, p) => { linhas[0].esquecido = true; return gravar(t, p); };
  m.deps.esquecer = async () => { throw new Error("journey_forget: 57014"); };
  await assert.rejects(m.rodar(), { message: "journey_forget: 57014" });
  assert.equal(m.estado().etapa, "site");
  assert.equal(m.estado().depois, null);
  m.deps.esquecer = esquecer;
  await m.rodar();
  assert.equal(m.navegadores.size, 1);
  assert.deepEqual(m.esquecidas, ["pessoa 1100000001"]);
});

test("nada gravado no lote: não relê", async () => {
  const m = mundo({ site: [cadastro(1, { daConversa: true })] });
  await m.rodar();
  assert.deepEqual(m.leituras, ["site", "pagina", "chat"]);
});

test("voltou por vontade própria e o pedido antigo foi pago depois: refazer não a esquece de novo", async () => {
  const m = mundo({ site: [cadastro(1)] });
  await m.automatico();
  // Da venda em `orders` não se sabe a hora: o telefone passa a valer para sempre.
  m.deps.esquecidos = async () => new Map([["1100000001", Infinity]]);
  assert.deepEqual(conta(await m.rodar()), [true, 0, 1, 0]);
  assert.deepEqual([m.esquecidas, m.navegadores.size], [[], 1]);
});

test("esquecer que ainda corria quando o lote foi relido: a conversa sem telefone sai antes do fim", async () => {
  const linhas = [cadastro(6, { telefone: null }), cadastro(8, { telefone: null })];
  const m = mundo({ chat: linhas, vendas: 1 });
  const creditar = m.deps.creditar;
  m.deps.creditar = async (t, ids) => {
    linhas[0].esquecido = true;
    return creditar(t, ids);
  };
  await m.rodar();
  assert.deepEqual([m.estado().etapa, sobraram(m)], ["fim", [8]]);
});

test("volta terminada de menos de 90 dias não vale: o cron faz a de 90", async () => {
  const m = mundo({ site: [cadastro(1)] });
  await m.rodar(7);
  await m.automatico();
  assert.deepEqual([m.estado().dias, m.estado().etapa], [90, "fim"]);
});

test("o utm_id que só está na URL conta, como na visita medida", async () => {
  const origem = { pagina: "https://loja-exemplo.com.br/?utm_source=ig&utm_medium=feed&utm_id=120210000000000001&fbclid=f1", referrer: null, utm: VAZIA, x: {} };
  const m = mundo({ site: [cadastro(1, { origem })] });
  await m.rodar();
  assert.equal(m.pacotes[0].entry?.kind, "pago");
});
