import assert from "node:assert/strict";
import { test } from "node:test";

import { avisoSemDado, haQuanto, situacaoDasFontes, type FatosDasFontes } from "./fontes";

const AGORA = new Date("2026-12-24T12:00:00Z");
const antes = (min: number) => new Date(AGORA.getTime() - min * 60_000).toISOString();
const HORA = 60;
const DIA = 24 * HORA;

const tudoCerto = (): FatosDasFontes => ({
  visitas: { ultimas: { site: antes(3), bio: antes(2 * DIA), link: antes(HORA), instagram: antes(5 * HORA) }, maisAntiga: antes(9 * DIA), cheia: false },
  chat: { temChat: true, ultimaConversa: antes(40) },
  numeros: [
    { uso: "privado", status: "connected", conectadoEm: antes(3 * DIA), caiuEm: null },
    { uso: "grupos", status: "connected", conectadoEm: antes(DIA), caiuEm: null },
  ],
  tarefas: [
    { fonte: "bling", lidoEm: antes(3), novidadeEm: antes(2 * HORA), erro: null },
    { fonte: "yampi", lidoEm: antes(4), novidadeEm: null, erro: null },
  ],
  yampi: { status: "ativa", avisoEm: antes(30) },
  bling: { status: "ativa" },
  instagram: { status: "active" },
  google: { status: "ativa", temConta: true, contas: [] },
  busca: null,
});

const linhas = (f: FatosDasFontes) => Object.fromEntries(situacaoDasFontes(f, AGORA).map((l) => [l.id, l]));

test("haQuanto escreve por extenso", () => {
  assert.equal(haQuanto(antes(0), AGORA), "há menos de 1 minuto");
  assert.equal(haQuanto(antes(1), AGORA), "há 1 minuto");
  assert.equal(haQuanto(antes(3), AGORA), "há 3 minutos");
  assert.equal(haQuanto(antes(HORA), AGORA), "há 1 hora");
  assert.equal(haQuanto(antes(47 * HORA), AGORA), "há 47 horas");
  assert.equal(haQuanto(antes(48 * HORA), AGORA), "há 2 dias");
});

test("dez linhas, na ordem, e tudo certo não pede nada", () => {
  const todas = situacaoDasFontes(tudoCerto(), AGORA);
  assert.deepEqual(todas.map((l) => l.id), ["site", "bio", "links", "chat", "whatsapp", "yampi", "bling", "grupos", "instagram", "google"]);
  assert.deepEqual(todas.filter((l) => l.situacao !== "ok" || l.acao), []);
  const l = linhas(tudoCerto());
  assert.equal(l.site.sinal, "última visita há 3 minutos");
  assert.equal(l.site.sinalEm, antes(3));
  assert.equal(l.chat.sinal, "última conversa há 40 minutos");
  assert.equal(l.bling.sinal, "lido há 3 minutos");
  assert.match(l.bling.detalhe!, /há 2 horas/);
  assert.match(l.yampi.detalhe!, /há 30 minutos/);
  assert.match(l.instagram.sinal, /há 5 horas/);
});

test("site para com 24 h; bio, links e chat só com 7 dias; a página da Girumo conta como site", () => {
  const f = tudoCerto();
  f.visitas = { ultimas: { site: antes(25 * HORA), pagina: antes(30 * HORA), bio: antes(6 * DIA), link: antes(8 * DIA) }, maisAntiga: antes(9 * DIA), cheia: false };
  f.chat = { temChat: true, ultimaConversa: antes(8 * DIA) };
  let l = linhas(f);
  assert.equal(l.site.situacao, "parada");
  assert.ok(l.site.acao);
  assert.equal(l.bio.situacao, "ok");
  assert.equal(l.links.situacao, "parada");
  assert.equal(l.chat.situacao, "parada");
  f.visitas.ultimas.pagina = antes(HORA);
  l = linhas(f);
  assert.equal(l.site.situacao, "ok");
  assert.equal(l.site.sinalEm, antes(HORA));
});

test("nunca visto é não ligada; com a amostra cheia a tela não diz 'nunca'", () => {
  const f = tudoCerto();
  f.visitas = { ultimas: {}, maisAntiga: null, cheia: false };
  f.chat = { temChat: false, ultimaConversa: null };
  let l = linhas(f);
  for (const id of ["site", "bio", "links", "chat"] as const) assert.equal(l[id].situacao, "nao_ligada", id);
  assert.equal(l.site.sinal, "nenhuma visita ainda");
  f.visitas = { ultimas: { site: antes(1) }, maisAntiga: antes(3 * DIA), cheia: true };
  l = linhas(f);
  assert.equal(l.bio.sinal, "sem visita há mais de 3 dias");
  // Dentro do prazo de 7 dias não se sabe: nem "não ligada" nem ação.
  assert.equal(l.bio.situacao, "sem_sinal");
  assert.equal(l.bio.acao, null);
  f.visitas = { ultimas: {}, maisAntiga: antes(8 * DIA), cheia: true };
  l = linhas(f);
  for (const id of ["site", "bio", "links"] as const) assert.equal(l[id].situacao, "parada", id);
});

test("chat: vale o mais novo entre a visita e a conversa", () => {
  const f = tudoCerto();
  f.visitas = { ultimas: { chat: antes(5) }, maisAntiga: antes(5), cheia: false };
  assert.equal(linhas(f).chat.sinalEm, antes(5));
});

test("Bling e Yampi: sem conexão, conexão caída, leitura atrasada e primeira leitura", () => {
  const f = tudoCerto();
  f.bling = null;
  f.yampi = { status: "credencial_invalida", avisoEm: null };
  let l = linhas(f);
  assert.equal(l.bling.situacao, "nao_ligada");
  assert.equal(l.yampi.situacao, "parada");
  assert.ok(l.yampi.acao?.href);
  f.bling = { status: "ativa" };
  f.yampi = { status: "ativa", avisoEm: null };
  f.tarefas = [{ fonte: "bling", lidoEm: antes(31), novidadeEm: null, erro: null }];
  l = linhas(f);
  assert.equal(l.bling.situacao, "parada");
  assert.match(l.bling.detalhe!, /não está conseguindo ler/);
  assert.equal(l.yampi.situacao, "ok");
  assert.equal(l.yampi.sinal, "aguardando a primeira leitura");
});

test("o erro do detalhe do pedido aparece na linha do Bling", () => {
  const f = tudoCerto();
  f.tarefas = [
    { fonte: "bling", lidoEm: antes(3), novidadeEm: null, erro: null },
    { fonte: "detalhe", lidoEm: antes(3), novidadeEm: null, erro: "1 pedido não pôde ser lido." },
  ];
  assert.match(linhas(f).bling.detalhe!, /1 pedido não pôde ser lido/);
});

test("o erro nunca mostra dado de pessoa nem código de banco", () => {
  for (const sujo of [
    "falhou para ana@loja.test", "telefone +55 (11) 9.0000-0000 recusado", "cpf 12345678901",
    "bling_orders: 42501", "erro inesperado", "x".repeat(400),
  ]) {
    const limpo = avisoSemDado(sujo)!;
    assert.match(limpo, /A última leitura teve um problema/, sujo);
    const f = tudoCerto();
    f.tarefas = [{ fonte: "bling", lidoEm: antes(3), novidadeEm: null, erro: sujo }];
    assert.ok(!JSON.stringify(situacaoDasFontes(f, AGORA)).includes(sujo.slice(0, 20)), sujo);
  }
  assert.equal(avisoSemDado("2 vendas não puderam ser lidas."), "2 vendas não puderam ser lidas.");
  assert.equal(avisoSemDado(null), null);
});

test("WhatsApp e grupos: nunca conectado, caído e um de dois caído", () => {
  const f = tudoCerto();
  f.numeros = [];
  let l = linhas(f);
  assert.equal(l.whatsapp.situacao, "nao_ligada");
  assert.equal(l.grupos.situacao, "nao_ligada");
  f.numeros = [
    { uso: "privado", status: "disconnected", conectadoEm: null, caiuEm: antes(2 * DIA) },
    { uso: "grupos", status: "connected", conectadoEm: antes(DIA), caiuEm: antes(9 * DIA) },
    { uso: "grupos", status: "disconnected", conectadoEm: antes(9 * DIA), caiuEm: antes(5 * HORA) },
  ];
  l = linhas(f);
  assert.equal(l.whatsapp.situacao, "parada");
  assert.equal(l.whatsapp.sinal, "desconectado há 2 dias");
  assert.equal(l.grupos.situacao, "ok");
  assert.equal(l.grupos.sinal, "conectado");
  assert.equal(l.grupos.sinalEm, null);
  assert.match(l.grupos.detalhe!, /1 número desconectado há 5 horas/);
  f.numeros = [{ uso: "grupos", status: "qr", conectadoEm: null, caiuEm: null }];
  assert.equal(linhas(f).grupos.situacao, "nao_ligada");
});

test("Instagram e Google pela conexão de cada um", () => {
  const f = tudoCerto();
  f.instagram = { status: "expired" };
  f.google = { status: "reautorizar", temConta: true, contas: [] };
  let l = linhas(f);
  assert.equal(l.instagram.situacao, "parada");
  assert.equal(l.google.situacao, "parada");
  f.instagram = null;
  f.google = { status: "ativa", temConta: false, contas: [] };
  l = linhas(f);
  assert.equal(l.instagram.situacao, "nao_ligada");
  assert.equal(l.google.situacao, "nao_ligada");
});

test("Google: leitura do gasto, leitura parada e conta fora da soma", () => {
  const f = tudoCerto();
  const conta = { status: "ativa", ultimaLeitura: antes(5 * HORA), incluida: true, aviso: null as string | null };
  f.google = { status: "ativa", temConta: true, contas: [conta, { ...conta, ultimaLeitura: antes(2 * HORA) }] };
  let g = linhas(f).google;
  assert.equal(g.situacao, "ok");
  assert.equal(g.sinal, "gasto lido há 2 horas");
  assert.equal(g.sinalEm, antes(2 * HORA));
  f.google.contas = [{ ...conta, ultimaLeitura: antes(3 * DIA) }];
  assert.equal(linhas(f).google.situacao, "parada");
  f.google.contas = [{ ...conta, status: "erro" }];
  assert.equal(linhas(f).google.situacao, "parada");
  f.google.contas = [{ ...conta, aviso: "Esta conta está em USD. O gasto dela fica guardado e não entra na soma." }];
  g = linhas(f).google;
  assert.equal(g.situacao, "ok");
  assert.match(g.detalhe ?? "", /não entra na soma/);
  // Conta que a loja tirou da soma não para a fonte.
  f.google.contas = [conta, { ...conta, incluida: false, status: "erro", aviso: "Esta conta está fora da soma." }];
  assert.equal(linhas(f).google.situacao, "ok");
  assert.equal(linhas(f).google.detalhe, null);
});

test("uma leitura que falha só estraga as linhas que dependem dela", () => {
  const erradas = (muda: Partial<FatosDasFontes>) =>
    situacaoDasFontes({ ...tudoCerto(), ...muda }, AGORA).filter((l) => l.situacao === "erro").map((l) => l.id);
  assert.deepEqual(erradas({ visitas: "falhou" }), ["site", "bio", "links", "chat"]);
  assert.deepEqual(erradas({ chat: "falhou" }), ["chat"]);
  assert.deepEqual(erradas({ tarefas: "falhou" }), ["yampi", "bling"]);
  assert.deepEqual(erradas({ numeros: "falhou" }), ["whatsapp", "grupos"]);
  assert.deepEqual(erradas({ bling: "falhou" }), ["bling"]);
  assert.deepEqual(erradas({ google: "falhou" }), ["google"]);
});

test("etiqueta do site calada com página da Girumo recebendo visita: a linha diz", () => {
  const agora = new Date("2026-12-23T12:00:00Z");
  const ha = (h: number) => new Date(agora.getTime() - h * 3_600_000).toISOString();
  const fatos = {
    visitas: { ultimas: { site: ha(30), pagina: ha(1) }, maisAntiga: ha(100), cheia: false },
    chat: "falhou", numeros: "falhou", tarefas: "falhou", yampi: "falhou", bling: "falhou", instagram: "falhou", google: "falhou", busca: "falhou",
  } as const;
  const site = situacaoDasFontes(fatos, agora).find((l) => l.id === "site")!;
  assert.equal(site.situacao, "ok");
  assert.match(site.detalhe ?? "", /etiqueta do seu site está sem visita há 30 horas/);
  assert.ok(site.acao);
});

test("a busca de graça entra no detalhe do Google sem mudar a situação do Ads", () => {
  const f = tudoCerto();
  const semBusca = linhas(f).google;
  f.busca = "falhou";
  assert.deepEqual(linhas(f).google, semBusca);
  f.busca = { status: "ativa", lidaEm: antes(3 * HORA), aviso: null };
  assert.deepEqual(linhas(f).google, { ...semBusca, detalhe: "Busca de graça: lida há 3 horas." });
  f.busca = { status: "ativa", lidaEm: null, aviso: null };
  assert.equal(linhas(f).google.detalhe, "Busca de graça: aguardando a primeira leitura.");
  f.busca = { status: "erro", lidaEm: antes(DIA), aviso: "O Google não respondeu. A leitura tenta de novo sozinha." };
  assert.equal(linhas(f).google.detalhe, "Busca de graça: O Google não respondeu. A leitura tenta de novo sozinha.");
  assert.equal(linhas(f).google.situacao, "ok");
  f.google = null;
  f.busca = { status: "ativa", lidaEm: antes(HORA), aviso: null };
  const l = linhas(f).google;
  assert.deepEqual([l.nome, l.situacao, l.sinal, l.detalhe], ["Google Ads", "nao_ligada", "não conectado", "Busca de graça: lida há 1 hora."]);
});

test("acesso à busca perdido: a linha do Google para e leva ao cartão, depois do aviso do Ads", () => {
  const f = tudoCerto();
  f.google = { status: "ativa", temConta: true, contas: [{ status: "ativa", ultimaLeitura: antes(HORA), incluida: true, aviso: "Conta em USD." }] };
  f.busca = { status: "reautorizar", lidaEm: antes(3 * DIA), aviso: "A Girumo perdeu o acesso no Search Console. Adicione o e-mail de novo." };
  const l = linhas(f).google;
  assert.equal(l.situacao, "parada");
  assert.equal(l.detalhe, "Conta em USD. Busca de graça: A Girumo perdeu o acesso no Search Console. Adicione o e-mail de novo.");
  assert.deepEqual(l.acao, {
    texto: "Adicione de novo o e-mail da Girumo no Search Console.", href: "/painel/resultados/rastreamento#busca-de-graca",
  });
});
