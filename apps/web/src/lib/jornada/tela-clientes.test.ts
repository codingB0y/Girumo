import assert from "node:assert/strict";
import { test } from "node:test";

import { FUNIS_PRONTOS } from "./funis";
import { lerBuscaDePessoas, lerFicha, lerPaginaDePessoas } from "./pessoas";
import {
  AVISO_DE_ESQUECER, AVISO_DE_UNIR, chipsDeClientes, comoSabeQueEAMesma, confirmouEsquecer, corpoDaLista, enderecoDeClientes,
  enderecoDeQuemParou, enderecoDosSemOrigem, FILTRO_DA_SACOLA, lerFiltrosDeClientes, linhaDaLista, linhaDoTempo, nomeDaPessoa, PALAVRA_DA_CERTEZA,
  porQueDaVia, resumoDaPessoa,
  achadasParaUnir, avisoDoTeto,
} from "./tela-clientes";

const agora = new Date("2026-12-24T12:00:00Z");
const ID = "30a70000-0000-4000-8000-0000000000a1";
const ler = (q: string) => lerFiltrosDeClientes(new URLSearchParams(q));

test("URL: padrão, valores ruins voltam ao padrão, e a busca nunca entra", () => {
  assert.deepEqual(ler(""), { atalho: "30d", funil: "todos", filtro: "todos", pessoa: null });
  assert.deepEqual(ler("periodo=xis&funil=xis&filtro=parou_9&pessoa=torto&q=Ana"), ler(""));
  const cheio = ler(`periodo=7d&funil=vip&filtro=comprou&pessoa=${ID}`);
  assert.deepEqual(cheio, { atalho: "7d", funil: "vip", filtro: "comprou", pessoa: ID });
  assert.equal(enderecoDeClientes(ler("")), "/painel/resultados/clientes");
  assert.equal(enderecoDeClientes(cheio), `/painel/resultados/clientes?periodo=7d&funil=vip&filtro=comprou&pessoa=${ID}`);
});

test("o corpo do POST é o que a rota lê, com a busca só nele", () => {
  const corpo = corpoDaLista(ler("periodo=7d&filtro=voltou"), agora, " Ana ", null);
  assert.deepEqual(corpo, { de: "2026-12-18", ate: "2026-12-24", funil: "todos", filtro: "voltou", depois: null, q: " Ana " });
  const lido = lerBuscaDePessoas(corpo, agora);
  assert.ok(lido.ok);
  assert.equal(lido.pedido.busca, "Ana");
});

test("a sacola sai das faixas do funil da loja", () => {
  const loja = FUNIS_PRONTOS.find((f) => f.chave === "loja")!;
  assert.equal(FILTRO_DA_SACOLA, `parou_${loja.faixas.findIndex((f) => f.quando === "sacola") + 1}`);
});

test("chips: os cinco de sempre, o da sacola leva ao funil da loja e o do cone ganha nome", () => {
  const padrao = chipsDeClientes(ler(""));
  assert.deepEqual(padrao.map((c) => c.rotulo), ["Todos", "Sem origem", "Compraram", "Voltaram", "Pararam na sacola"]);
  assert.deepEqual(padrao.map((c) => c.ativo), [true, false, false, false, false]);
  assert.deepEqual(padrao[4].muda, { funil: "loja", filtro: FILTRO_DA_SACOLA });
  assert.equal(chipsDeClientes(ler("funil=vip"))[2].muda.funil, "vip");

  const sacola = chipsDeClientes(ler(`funil=loja&filtro=${FILTRO_DA_SACOLA}`));
  assert.equal(sacola.length, 5);
  assert.equal(sacola[4].ativo, true);
  assert.equal(sacola[0].muda.funil, "todos");

  const cone = chipsDeClientes(ler("funil=vip&filtro=parou_3"));
  assert.deepEqual([cone[5].rotulo, cone[5].ativo, cone[5].muda.funil], ["Pararam em “foram para o grupo”", true, "vip"]);
  assert.equal(chipsDeClientes(ler("funil=f_meu&filtro=parou_1"))[5].rotulo, "Pararam em “visitaram”");
  assert.equal(enderecoDeQuemParou("30d", "vip", 2), "/painel/resultados/clientes?funil=vip&filtro=parou_3");
  assert.equal(enderecoDosSemOrigem("30d"), "/painel/resultados/clientes?filtro=sem_origem");
  assert.equal(enderecoDosSemOrigem("7d"), "/painel/resultados/clientes?periodo=7d&filtro=sem_origem");
});

const PESSOA = {
  id: ID, anonima: false, nome: "<b>Cliente Exemplo</b>", telefone: "+5511900000000", codigo: "7K3F2", tipo: "pago",
  canal: "Instagram", campanha: "Natal", via: "cadastro", faixa: 3, visitas: 2, primeira: "2026-12-01T12:00:00+00:00",
  ultima: "2026-12-20T12:00:00+00:00", pedidos: 1, vendido: 100,
};
const pessoa = (muda: Record<string, unknown> = {}) => lerPaginaDePessoas({ pessoas: [{ ...PESSOA, ...muda }], proxima: null }).pessoas[0];

test("linha da lista: nome, origem, valor e situação, tudo texto puro", () => {
  assert.deepEqual(linhaDaLista(pessoa(), "todos"), {
    nome: "<b>Cliente Exemplo</b>", origem: "Instagram · Natal · Pago", valor: "R$\u00a0100,00", situacao: "Comprou",
  });
  // Clique da Meta sem dizer se era anúncio: o canal basta. Sem canal, sobra o tipo.
  assert.equal(linhaDaLista(pessoa({ tipo: "indefinido", canal: "Meta" }), "todos").origem, "Meta · Natal");
  assert.equal(linhaDaLista(pessoa({ tipo: "indefinido", canal: null, campanha: null }), "todos").origem, "Outras origens");
  assert.equal(nomeDaPessoa(pessoa({ nome: " " })), "+55 11 90000-0000");
  assert.equal(nomeDaPessoa(pessoa({ nome: null, telefone: null })), "Visitante sem nome · 7K3F2");
  assert.equal(nomeDaPessoa(pessoa({ nome: null, telefone: null, codigo: null })), "Visitante sem nome");
  const parada = linhaDaLista(pessoa({ tipo: null, canal: null, campanha: null, pedidos: 0, vendido: 0 }), "loja");
  assert.deepEqual([parada.origem, parada.valor, parada.situacao], ["Direto", "—", "Parou em “puseram na sacola”"]);
  assert.equal(linhaDaLista(pessoa({ vendido: 0 }), "todos").situacao, "Pedido em aberto");
  const sem = linhaDaLista(pessoa({ tipo: null, canal: null, campanha: null, visitas: 0, faixa: null, pedidos: 0, vendido: 0 }), "todos");
  assert.deepEqual([sem.origem, sem.situacao], ["Sem visita medida", "Sem visita no período"]);
});

const V1 = "30a70000-0000-4000-8000-0000000000c1";
const visita = (muda: Record<string, unknown> = {}) => ({
  id: V1, em: "2026-12-02T10:00:00+00:00", ate: "2026-12-02T10:20:00+00:00", medida: true, superficie: "site",
  entrada: "loja-exemplo.com.br/vip", tipo: "pago", canal: "Instagram", campanha: "Natal", conjunto: null, anuncio: "Vídeo 1",
  palavra: null, via: "codigo", fez: ["pagina", "clique", "produto", "sacola", "whatsapp"], paginas: ["loja-exemplo.com.br/vip"],
  produtos: ["Kit Exemplo"], contato: null, whatsapp: "2026-12-02T10:10:00+00:00", sacola: "2026-12-02T10:05:00+00:00",
  pagamento: null, cidade: null, estado: null, ...muda,
});
const credito = (muda: Record<string, unknown> = {}) => ({
  via: "visita", certeza: "confirmada", visitaId: V1, tipo: "pago", canal: "Instagram", campanha: "Natal", conjunto: null,
  anuncio: null, palavra: null, pagina: null, ...muda,
});
const pedido = (muda: Record<string, unknown> = {}) => ({
  id: "30a70000-0000-4000-8000-0000000000d1", pedidoId: "30a70000-0000-4000-8000-0000000000e1", em: "2026-12-03T10:00:00+00:00",
  valor: 100.1, situacao: "paga", origem: "bling", primeira: true, contada: null,
  itens: [{ nome: "Kit Exemplo", sku: null, quantidade: 2, preco: 50.05 }], ultimo: credito(), primeiro: null, ...muda,
});
const ficha = (muda: Record<string, unknown> = {}) =>
  lerFicha({
    id: ID, anonima: false, nome: "Cliente Exemplo", telefone: null, temEmail: false, codigos: ["7K3F2"], aparelhos: [],
    desde: "2026-11-01T12:00:00+00:00", visitas: [visita()], grupos: [{ em: "2026-12-02T12:00:00+00:00", grupo: "Grupo Exemplo" }],
    pedidos: [pedido()], ...muda,
  })!;

test("linha do tempo: da mais antiga para a mais nova, com os momentos dentro da visita", () => {
  const e = linhaDoTempo(ficha());
  assert.deepEqual(e.map((x) => [x.tipo, x.titulo]), [
    ["visita", "Visitou o site"], ["pedido", "Pôs na sacola"], ["contato", "Tocou no WhatsApp"],
    ["contato", "Entrou no grupo"], ["pago", "Pedido pago"],
  ]);
  assert.equal(new Set(e.map((x) => x.chave)).size, e.length);
  assert.deepEqual(e[0].linhas, [
    "Instagram · Natal · anúncio “Vídeo 1” · Pago", "Entrou por loja-exemplo.com.br/vip", "Páginas: loja-exemplo.com.br/vip",
    "Produtos: Kit Exemplo", "Tocou num botão", "Abriu um produto",
  ]);
  assert.deepEqual([e[0].certeza, e[0].porQue], ["confirmada", "ligado pelo código da mensagem"]);
  assert.deepEqual(e[3].linhas, ["Grupo Exemplo"]);
  assert.deepEqual(e[4].linhas, [
    "R$\u00a0100,10 · pedido do Bling · primeira compra", "2× Kit Exemplo", "Origem: Instagram · Natal",
  ]);
  assert.deepEqual([e[4].certeza, e[4].porQue, e[4].ligarAVenda], ["confirmada", "ligado pelo código da mensagem", null]);
});

test("conversas: quando chamou, em que número da loja e em quanto tempo responderam; nunca o texto", () => {
  const conversa = (muda: object) => ({ em: "2026-12-02T12:00:00+00:00", numero: "1100000009", resposta: null, semResposta: false, ...muda });
  const linhas = (muda: object) => linhaDoTempo(ficha({ visitas: [], grupos: [], pedidos: [], conversas: [conversa(muda)] }))[0];
  assert.deepEqual(linhas({ resposta: 720 }).linhas, ["No (11) 0000-0009 da loja", "Primeira resposta em 12 min"]);
  assert.equal(linhas({ resposta: 720 }).titulo, "Chamou no WhatsApp do atendimento");
  assert.equal(linhas({ semResposta: true }).linhas[1], "Sem resposta em 24 horas");
  assert.equal(linhas({}).linhas[1], "Ainda sem resposta");
  // A visita que nasceu do anúncio é a própria conversa: não a repete.
  const [v] = linhaDoTempo(ficha({ visitas: [visita({ superficie: "whatsapp", via: "conversa", fez: ["conversa"], entrada: null, paginas: [], produtos: [], whatsapp: null, sacola: null })], grupos: [], pedidos: [] }));
  assert.equal(v.titulo, "Chegou pelo WhatsApp");
  assert.doesNotMatch(v.linhas.join(), /Conversou/);
  assert.equal(v.certeza, "confirmada");
});

test("registro montado depois nunca parece visita", () => {
  const [e] = linhaDoTempo(ficha({
    visitas: [visita({ medida: false, via: "retroativo", whatsapp: null, sacola: null })], grupos: [], pedidos: [],
  }));
  assert.deepEqual([e.titulo, e.tipo, e.montado], ["Registro montado depois", "contato", true]);
  assert.equal(e.linhas[0], "Criado a partir de um cadastro ou aviso. Não é uma visita medida no site.");
  assert.doesNotMatch(e.linhas.join(" "), /Entrou por|Páginas/);
  assert.equal(e.porQue, "pelo telefone ou e-mail de um registro antigo");
});

test("pedido: a origem em cada tipo de crédito, e sem origem pode ligar à venda", () => {
  const um = (muda: Record<string, unknown>) => linhaDoTempo(ficha({ visitas: [], grupos: [], pedidos: [pedido(muda)] }))[0];
  assert.equal(um({ ultimo: credito({ via: "recompra" }) }).linhas.at(-1), "Origem: Instagram · Natal (origem da primeira compra)");
  assert.equal(um({ ultimo: credito({ via: "grupo", certeza: "telefone" }) }).linhas.at(-1), "Origem: entrou num grupo antes do pedido");
  const contada = um({ contada: "loja_fisica", ultimo: credito({ via: "declarada", certeza: "declarada", visitaId: null }) });
  assert.deepEqual([contada.linhas.at(-1), contada.certeza, contada.porQue], ["Origem: Loja física", "declarada", null]);
  for (const ultimo of [null, credito({ via: "nenhuma", certeza: "nenhuma", canal: null, campanha: null })]) {
    const e = um({ ultimo, situacao: "aberta", origem: "manual", primeira: null, itens: null });
    assert.deepEqual([e.titulo, e.tipo, e.certeza, e.ligarAVenda], ["Pedido em aberto", "pedido", "nenhuma", pedido().pedidoId]);
    assert.deepEqual(e.linhas, ["R$\u00a0100,10 · lançado à mão", "Sem origem"]);
  }
  const cancelado = um({ situacao: "cancelada", origem: "yampi", ultimo: null });
  assert.deepEqual([cancelado.titulo, cancelado.ligarAVenda], ["Pedido cancelado", null]);
  assert.match(cancelado.linhas[0], /pedido da Yampi/);
});

test("pedido com origem de um navegador sem pessoa: não diz \"Certeza: Sem origem\"", () => {
  const [e] = linhaDoTempo(ficha({
    visitas: [], grupos: [], pedidos: [pedido({ ultimo: credito({ certeza: "nenhuma" }) })],
  }));
  assert.deepEqual([e.certeza, e.porQue, e.ligarAVenda], [null, null, null]);
  assert.deepEqual(e.linhas.slice(-2), ["Origem: Instagram · Natal", "Mesmo navegador, sem saber quem é."]);
});

test("unir: fala das 10 primeiras, e não diz que ninguém existe quando só veio quem não serve", () => {
  const de = (n: number, muda: Record<string, unknown> = {}) =>
    pessoa({ id: `30a70000-0000-4000-8000-0000000000f${n}`, ...muda });
  const texto = (vieram: ReturnType<typeof pessoa>[], proxima: string | null = null) =>
    achadasParaUnir(vieram, ID, proxima).texto;
  assert.equal(texto([]), "Ninguém encontrado.");
  assert.equal(texto([de(1)]), "1 pessoa encontrada");
  assert.equal(texto([pessoa()]), "Só apareceu esta mesma pessoa.");
  assert.equal(texto([de(1, { anonima: true })]), "Só apareceu visitante sem nome, que não dá para unir.");
  assert.equal(texto([pessoa(), de(1, { anonima: true })]), "Só apareceu esta mesma pessoa ou visitante sem nome, que não dá para unir.");
  const dez = Array.from({ length: 10 }, (_, i) => de(i));
  assert.equal(texto(dez, "1_x"), "Mostrando as 10 primeiras. Escreva mais do nome ou o telefone inteiro.");
  assert.equal(texto([pessoa()], "1_x"), "Só apareceu esta mesma pessoa. Escreva mais do nome ou o telefone inteiro.");
  assert.deepEqual(achadasParaUnir([pessoa(), de(1)], ID, null).pessoas.map((p) => p.id), [de(1).id]);
});

test("a ficha avisa quando bateu no teto de 200", () => {
  assert.equal(avisoDoTeto(ficha()), null);
  const muitos = (n: number) => Array.from({ length: n }, () => pedido());
  assert.equal(avisoDoTeto(ficha({ pedidos: muitos(199) })), null);
  assert.match(avisoDoTeto(ficha({ pedidos: muitos(200) }))!, /200 visitas e os 200 pedidos mais novos/);
  assert.match(avisoDoTeto(ficha({ visitas: Array.from({ length: 200 }, () => visita()) }))!, /mais novos/);
});

test("resumo: conheceu pela visita medida mais antiga, chegou pelo pedido mais novo, e a soma dos pagos", () => {
  const r = resumoDaPessoa(ficha({
    visitas: [visita({ id: "v3", em: "2026-12-10T10:00:00+00:00" }), visita({ canal: "Google", campanha: null }),
      visita({ id: "v0", em: "2026-11-01T10:00:00+00:00", medida: false, canal: "Bling" })],
    pedidos: [pedido({ em: "2026-12-12T10:00:00+00:00", situacao: "aberta", ultimo: null }),
      pedido({ valor: 0.2 }), pedido({ valor: 0.1 })],
  }));
  assert.deepEqual(r.conheceu, { valor: "Google", em: "2026-12-02T10:00:00+00:00" });
  assert.deepEqual(r.chegou, { valor: "Não sabemos", em: "2026-12-12T10:00:00+00:00" });
  assert.deepEqual(r.comprou, { valor: "R$\u00a00,30", nota: "2 pedidos pagos" });
  const nada = resumoDaPessoa(ficha({ visitas: [], pedidos: [] }));
  assert.deepEqual([nada.conheceu.valor, nada.chegou.valor, nada.comprou.valor], ["Não sabemos", "Não sabemos", "Ainda não"]);
});

test("resumo: o que a cliente contou responde como ela conheceu a loja, se a compra é de antes da primeira visita", () => {
  const em = (dia: string) => `2026-12-${dia}T10:00:00+00:00`;
  const conheceu = (visitas: unknown[], ...pedidos: Record<string, unknown>[]) =>
    resumoDaPessoa(ficha({ visitas, pedidos: pedidos.map((p) => pedido(p)) })).conheceu;
  const indicada = { em: em("01"), contada: "indicacao" };
  assert.deepEqual(conheceu([], { em: em("09") }, { em: em("05"), contada: "outro" }, indicada), { valor: "Indicação", em: null, contada: true });
  assert.equal(conheceu([visita({ em: em("02") })], indicada).valor, "Indicação");
  assert.equal(conheceu([visita({ em: em("02") })], { ...indicada, em: em("08") }).valor, "Instagram · Natal");
  assert.equal(conheceu([], { em: em("01"), contada: "ja_era_cliente" }).valor, "Já era cliente");
  assert.equal(conheceu([], { em: em("01"), contada: "constructor" }).valor, "Não sabemos");
});

test("como sabe que é a mesma pessoa: sem repetir, e visita sem ligação não entra", () => {
  assert.deepEqual(comoSabeQueEAMesma(ficha({ visitas: [visita(), visita(), visita({ via: "chat" }), visita({ via: null })] })), [
    { porQue: "ligado pelo código da mensagem", certeza: "confirmada" },
    { porQue: "pelo telefone ou e-mail do chat", certeza: "telefone" },
  ]);
  assert.equal(porQueDaVia(null), null);
  assert.equal(porQueDaVia("yampi"), "ligado pelo código no link de pagamento da Yampi");
  assert.deepEqual(Object.values(PALAVRA_DA_CERTEZA), ["Confirmada", "Pelo telefone", "Contada pela cliente", "Sem origem"]);
});

test("esquecer e unir: os textos e a palavra", () => {
  assert.ok(confirmouEsquecer(" esquecer "));
  assert.ok(!confirmouEsquecer("esquece"));
  assert.match(AVISO_DE_ESQUECER.apaga.join(" "), /telefone[\s\S]*e-mail[\s\S]*cidade[\s\S]*clique/i);
  assert.match(AVISO_DE_ESQUECER.naoApaga.join(" "), /cadastro[\s\S]*conversa[\s\S]*Site/i);
  assert.match(AVISO_DE_ESQUECER.naoApaga.join(" "), /valor[\s\S]*origem[\s\S]*Bling[\s\S]*Yampi[\s\S]*grupo[\s\S]*Contatos/i);
  assert.match(AVISO_DE_UNIR, /não dá para desfazer/i);
});
