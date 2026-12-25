import assert from "node:assert/strict";
import { test } from "node:test";

import { EXEMPLO as POLITICA_PRONTA } from "@/lib/modelos/texto/exemplo";

import {
  contagemDaLista, envioNaCelula, faixaDoConsentimento, googlePronto, motivoDeVazia, ninguemPodeIr, ordenar, recomendacoes,
  quantasPodemIr, regraDoFormulario, regraMudou, soExcluir, textoDaRegra, textoDaMudanca, type PublicoDaTela,
  avisoAoDesconectar, AVISO_LISTAS_NA_META, faltaNaCelulaDaMeta, frasePendenteDoEnvioNaMeta, painelDaMeta, perguntaAoDesligar, recadoDeLigada, voltaDaMeta, avisoDoMinimo, perguntaDaConta, problemaNaCelula, textoParaAPolitica,
} from "./tela";

const envio = (m: object = {}) => ({ ligado: true, situacao: null, uso: null, casadosAPartirDe: null, ultimoEnvio: null, erro: null, ...m });
const publico = (id: string, pronta: string | null, m: Partial<PublicoDaTela> = {}): PublicoDaTela => ({
  id, pronta, nome: id, regra: { base: "pagou", dias: 30 }, uso: "fora", ativa: true, achadas: 10, liberadas: 8, contadaEm: "2026-12-23T12:00:00Z",
  google: null, ...m,
}) as PublicoDaTela;

test("exclusões primeiro, prontas na ordem, montadas e as vazias por último", () => {
  const lista = [
    publico("minha", null), publico("sumiu", "sumiu"), publico("vazia", "sacola", { achadas: 0 }), publico("agora", "comprou_agora"),
    publico("pagou", "pagou", { achadas: null }), publico("grupo", "no_grupo"), publico("minha-vazia", null, { achadas: 0 }),
  ];
  assert.deepEqual(ordenar(lista).map((p) => p.id), ["grupo", "agora", "pagou", "sumiu", "minha", "vazia", "minha-vazia"]);
});

test("fora do perfil só aparece com gente", () => {
  assert.deepEqual(ordenar([publico("f", "fora_do_perfil", { achadas: 0 }), publico("g", "fora_do_perfil", { achadas: null })]), []);
  assert.equal(ordenar([publico("h", "fora_do_perfil", { achadas: 3 })]).length, 1);
});

test("cada base vazia tem um motivo", () => {
  assert.equal(motivoDeVazia({ base: "no_grupo", dias: 1 }), "Nenhum grupo administrado pela loja foi lido.");
  assert.equal(motivoDeVazia({ base: "sacola", dias: 14 }), "Ninguém largou a sacola no período.");
  for (const base of ["pagou", "acima_de", "contato_sem_compra", "sumiu", "fora_do_perfil", "viu_produto", "frete"] as const) {
    assert.ok(motivoDeVazia({ base, dias: 30 }).length > 10, base);
  }
});

test("a regra em palavras", () => {
  assert.equal(textoDaRegra({ base: "pagou", dias: 30 }), "Pagou nos últimos 30 dias");
  assert.equal(textoDaRegra({ base: "acima_de", dias: 365, valor: 500 }), "Pedido de R$ 500 ou mais nos últimos 365 dias");
  assert.equal(textoDaRegra({ base: "no_grupo", dias: 1 }), "Quem está nos grupos hoje");
  assert.equal(textoDaRegra({ base: "sacola", dias: 1, produto: "kit", funil: "vip" }), "Largou a sacola no último dia · produto “kit” · funil Grupo VIP");
});

test("contagem: os três números e a data de São Paulo", () => {
  assert.deepEqual(contagemDaLista(publico("a", null, { achadas: null, liberadas: null, contadaEm: null })), ["ainda não contada (sai na próxima hora)"]);
  const p = publico("b", null, { achadas: 1200, liberadas: 1, contadaEm: "2026-12-23T02:00:00Z", google: envio({ casadosAPartirDe: 40 }) });
  assert.deepEqual(contagemDaLista(p), ["1.200 cumprem a regra", "1 pode ir", "o Google reconheceu pelo menos 40%", "contada em 22/12"]);
});

const aviso = (m: object = {}) => ({ ligado: false, vendaSemVisita: true, listaDeclaradaEm: "2026-12-01T00:00:00Z", respostas: null, ...m });

test("ninguém pode ir: diz por quê", () => {
  const p = publico("a", null, { liberadas: 0 });
  assert.equal(ninguemPodeIr(publico("b", null), aviso()), null);
  assert.equal(ninguemPodeIr(publico("c", null, { achadas: 0, liberadas: 0 }), aviso()), null);
  assert.match(ninguemPodeIr(p, aviso({ listaDeclaradaEm: null }))!, /declarar/);
  assert.match(ninguemPodeIr(p, aviso({ ligado: true, vendaSemVisita: false }))!, /nunca abriu o site/);
  assert.match(ninguemPodeIr(p, aviso())!, /telefone ou e-mail/);
  assert.match(ninguemPodeIr(p, null)!, /telefone ou e-mail/);
});

test("faixa do consentimento", () => {
  assert.equal(
    faixaDoConsentimento(aviso({ ligado: true, vendaSemVisita: false, respostas: { pode: 2, soMedir: 1, semResposta: 0 } })),
    "Só vai para a Meta e para o Google quem aceitou. Dos visitantes dos últimos 30 dias, 67% tocaram em Pode.",
  );
  const zero = { pode: 0, soMedir: 0, semResposta: 0 };
  assert.equal(faixaDoConsentimento(aviso({ ligado: true, vendaSemVisita: false, respostas: zero })), "Só vai para a Meta e para o Google quem aceitou.");
  assert.equal(
    faixaDoConsentimento(aviso({ ligado: true, respostas: zero })),
    "De quem visitou o site, só vai quem tocou em Pode. Quem nunca visitou também vai: nas listas, só com a declaração da loja.",
  );
  assert.match(faixaDoConsentimento(aviso()), /^O aviso de cookies está desligado/);
});

test("o Google pode receber? sem leitura, a chave fica", () => {
  assert.equal(googlePronto(null), null);
  assert.equal(googlePronto({ conexao: "ativa", temConta: true }), null);
  assert.equal(googlePronto({ conexao: "sem_conexao", temConta: false }), "falta conectar o Google Ads");
  assert.equal(googlePronto({ conexao: "reautorizar", temConta: true }), "o Google precisa ser conectado de novo");
  assert.equal(googlePronto({ conexao: "ativa", temConta: false }), "falta escolher a conta do Google Ads");
});

test("a célula da plataforma", () => {
  assert.equal(envioNaCelula(null, 10, "google"), null);
  assert.equal(envioNaCelula(envio({ ligado: false, situacao: "pronta" }), 10, "google"), null);
  assert.equal(envioNaCelula(envio(), 100, "google"), "vai na próxima rodada");
  assert.equal(envioNaCelula(envio(), null, "google"), "vai na próxima rodada");
  assert.equal(envioNaCelula(envio({ situacao: "pequena" }), 30, "google"), "esperando crescer: faltam 70");
  assert.equal(envioNaCelula(envio({ situacao: "enviando" }), 300, "google"), "mandada, o Google ainda processa");
  assert.equal(envioNaCelula(envio({ situacao: "enviando" }), 300, "meta"), "Mandado. A Meta está processando.");
  assert.equal(envioNaCelula(envio({ situacao: "pronta", casadosAPartirDe: 60 }), 300, "google"), "no Google, reconheceu pelo menos 60%");
  assert.equal(envioNaCelula(envio({ situacao: "erro", erro: "O Google não respondeu." }), 300, "google"), "O Google não respondeu.");
});

test("conta que só exclui", () => {
  assert.equal(soExcluir([publico("a", null)]), false);
  assert.equal(soExcluir([publico("a", null, { google: envio({ uso: "so_excluir", ligado: false }) })]), true);
});

test("recomendações só com gente e com a lista desligada", () => {
  const r = recomendacoes([
    publico("g", "no_grupo", { achadas: 42 }),
    publico("c", "comprou_agora", { achadas: 5, google: envio() }),
    publico("p", "pagou", { achadas: 9 }),
  ], ["google"]);
  assert.deepEqual(r.map((x) => [x.publico.id, x.titulo]), [["g", "Pare de pagar por quem já está no grupo"]]);
  assert.match(r[0].texto, /42 pessoas/);
  assert.deepEqual(recomendacoes([publico("c", "comprou_agora", { achadas: 0 })], ["google"]), []);
});

test("o formulário vira a regra, ou diz o que falta", () => {
  const vazio = { base: "pagou" as const, dias: "30", valor: "", produto: "", funil: "todos" };
  assert.deepEqual(regraDoFormulario(vazio), { regra: { base: "pagou", dias: 30 } });
  assert.deepEqual(regraDoFormulario({ ...vazio, base: "no_grupo", dias: "90", funil: "vip" }), { regra: { base: "no_grupo", dias: 1 } });
  assert.deepEqual(regraDoFormulario({ ...vazio, base: "acima_de", valor: "1.250,50" }), { regra: { base: "acima_de", dias: 30, valor: 1250.5 } });
  assert.deepEqual(regraDoFormulario({ ...vazio, base: "sacola", produto: " kit ", funil: "quiz" }), { regra: { base: "sacola", dias: 30, produto: "kit" } });
  assert.deepEqual(regraDoFormulario({ ...vazio, funil: "quiz" }), { regra: { base: "pagou", dias: 30, funil: "quiz" } });
  assert.ok("falta" in regraDoFormulario({ ...vazio, dias: "0" }));
  assert.ok("falta" in regraDoFormulario({ ...vazio, dias: "366" }));
  assert.ok("falta" in regraDoFormulario({ ...vazio, base: "acima_de" }));
});

test("o erro aparece junto da situação, em qualquer uma", () => {
  const erro = "O Google não respondeu.";
  assert.equal(envioNaCelula(envio({ erro }), 300, "google"), `vai na próxima rodada · ${erro}`);
  assert.equal(envioNaCelula(envio({ erro, situacao: "pequena" }), 30, "google"), `esperando crescer: faltam 70 · ${erro}`);
  assert.equal(envioNaCelula(envio({ erro, situacao: "enviando" }), 300, "google"), `mandada, o Google ainda processa · ${erro}`);
  assert.equal(envioNaCelula(envio({ erro, situacao: "pronta" }), 300, "google"), `no Google · ${erro}`);
});

test("lista parada: ninguém entra, em vez de prometer a rodada", () => {
  assert.equal(envioNaCelula(envio(), 300, "google", false), "parada: ninguém entra");
  assert.equal(envioNaCelula(envio({ situacao: "pequena" }), 30, "google", false), "parada: ninguém entra");
  assert.equal(envioNaCelula(envio({ situacao: "pronta" }), 300, "google", false), "no Google");
  assert.deepEqual(contagemDaLista(publico("a", null, { ativa: false, achadas: null, liberadas: null, contadaEm: null })), ["parada: ninguém entra"]);
});

test("pequena sem contagem de quem pode ir, e reconhecidos em 0%", () => {
  assert.equal(envioNaCelula(envio({ situacao: "pequena" }), null, "google"), "esperando a contagem");
  assert.equal(envioNaCelula(envio({ situacao: "pronta", casadosAPartirDe: 0 }), 300, "google"), "no Google, reconheceu menos de 20%");
  assert.ok(contagemDaLista(publico("a", null, { google: envio({ casadosAPartirDe: 0 }) })).includes("o Google reconheceu menos de 20%"));
});

test("contagem de antes da declaração: diz que refaz", () => {
  const p = publico("a", null, { liberadas: 0, contadaEm: "2026-11-30T12:00:00Z" });
  assert.equal(ninguemPodeIr(p, aviso()), "A contagem é de antes da declaração; refaz sozinha em até um dia.");
});

test("na folha de ligar, sem declaração o total de quem pode ir ainda não existe", () => {
  const p = publico("a", null, { achadas: 1200, liberadas: 0 });
  assert.equal(quantasPodemIr(p, null), "Até 1.200 pessoas cumprem a regra. Quantas podem ir é contado depois desta declaração.");
  assert.equal(quantasPodemIr({ ...p, liberadas: 8 }, "2026-12-01T00:00:00Z"), "8 pessoas podem ir.");
  assert.equal(quantasPodemIr(p, "2026-12-24T00:00:00Z"), "Até 1.200 pessoas cumprem a regra. Na próxima rodada contamos de novo e, com 100 ou mais, ela já vai.");
  assert.equal(quantasPodemIr({ ...p, liberadas: null, contadaEm: null }, "2026-12-01T00:00:00Z"), "Até 1.200 pessoas cumprem a regra. Na próxima rodada contamos de novo e, com 100 ou mais, ela já vai.");
  assert.equal(quantasPodemIr(publico("b", null, { achadas: null, liberadas: null, contadaEm: null }), null), "A contagem sai na próxima rodada.");
});

test("valor em reais: ponto com 1 ou 2 dígitos no fim é decimal", () => {
  const f = { base: "acima_de" as const, dias: "30", produto: "", funil: "todos" };
  for (const [texto, valor] of [["99.90", 99.9], ["99.9", 99.9], ["1.250", 1250], ["1.250,50", 1250.5], ["1.250.90", 1250.9]] as const) {
    assert.deepEqual(regraDoFormulario({ ...f, valor: texto }), { regra: { base: "acima_de", dias: 30, valor } }, texto);
  }
});

test("mudar a regra de uma lista ligada: o que confirmar", () => {
  assert.equal(regraMudou({ base: "pagou", dias: 30 }, { dias: 30, base: "pagou", funil: "todos" }), false);
  assert.equal(regraMudou({ base: "pagou", dias: 30 }, { base: "pagou", dias: 31 }), true);
  const ligada = publico("a", null, { google: envio() });
  assert.equal(textoDaMudanca(publico("b", null), 5), null);
  assert.equal(textoDaMudanca(publico("c", null, { google: envio({ ligado: false }) }), 5), null);
  assert.equal(
    textoDaMudanca(ligada, 1200),
    "Esta lista está ligada no Google: na próxima rodada entram as pessoas novas e saem as que não cumprem mais. 1.200 cumprem a regra hoje.",
  );
  assert.match(textoDaMudanca({ ...ligada, ativa: false }, 1)!, /saem as que não cumprem mais; parada, ninguém entra\. 1 cumpre a regra hoje\.$/);
});

// --- A coluna da Meta (C5b) ----------------------------------------------------------------------

const envioMeta = (m: object = {}) => ({ ...envio(), pendencia: null, link: null, poucasReconhecidas: false, jaExisteLa: false, ...m });

test("antes da primeira rodada, lista com menos de 100 espera crescer, no Google e na Meta", () => {
  for (const plataforma of ["google", "meta"] as const) {
    assert.equal(envioNaCelula(envio(), 40, plataforma), "esperando crescer: faltam 60");
    assert.equal(envioNaCelula(envio(), 0, plataforma), "esperando crescer: faltam 100");
    assert.equal(envioNaCelula(envio(), 40, plataforma, false), "parada: ninguém entra");
  }
  // Contagem de antes da declaração não vale: não diz quantas faltam nem promete a rodada.
  assert.equal(envioNaCelula(envio(), 0, "meta", true, true), "esperando a contagem");
});

test("a célula da Meta usa as frases do C4", () => {
  assert.equal(envioNaCelula(envioMeta({ situacao: "pronta" }), 300, "meta"), "Atualizado");
  assert.equal(envioNaCelula(envioMeta({ situacao: "pronta", casadosAPartirDe: 40 }), 3000, "meta"), "Atualizado, a Meta reconheceu pelo menos 40%");
  assert.equal(
    envioNaCelula(envioMeta({ situacao: "pequena" }), 30, "meta"),
    "Faltam pessoas: a Meta só usa listas com 100 ou mais. Entra sozinha quando crescer.",
  );
  assert.equal(
    envioNaCelula(envioMeta({ situacao: "pequena", poucasReconhecidas: true }), 300, "meta"),
    "A Meta reconheceu menos de 100 pessoas desta lista, e ainda não a usa. Continua crescendo sozinha.",
  );
  assert.equal(envioNaCelula(envioMeta({ situacao: "pequena" }), 30, "meta", false), "parada: ninguém entra");
});

test("o que só a loja resolve aparece sozinho, sem prometer a rodada", () => {
  const e = envioMeta({ pendencia: "termos", erro: "Aceite os termos.", link: "https://business.facebook.com/x" });
  assert.equal(envioNaCelula(e, 40, "meta"), "Aceite os termos.");
  assert.equal(envioNaCelula({ ...e, situacao: "pequena" }, 40, "meta"), "Aceite os termos.");
});

test("o painel da Meta: uma etapa por vez, conforme a conexão", () => {
  const meta = (conexao: Parameters<typeof painelDaMeta>[0]["conexao"], m: object = {}) => ({ conexao, conta: null, contas: [], ...m });
  assert.deepEqual(painelDaMeta(meta("nao_liberada"), true), { frase: "Os anúncios da Meta não estão liberados para esta loja. Fale com o suporte.", botao: null, escolher: false });
  assert.deepEqual(painelDaMeta(meta("sem_conexao"), true), { frase: "Conecte a Meta para mandar seus públicos.", botao: "Conectar a Meta", escolher: false });
  assert.deepEqual(painelDaMeta(meta("so_leitura"), true), { frase: "A conexão de hoje só lê o gasto. Conecte de novo para ligar públicos.", botao: "Conectar de novo", escolher: false });
  assert.deepEqual(painelDaMeta(meta("reconectar"), true), { frase: "A Meta pediu para conectar de novo. O que falta sai sozinho depois disso.", botao: "Conectar de novo", escolher: false });
  const contas = [{ id: "act_1", nome: "Conta Exemplo" }];
  assert.deepEqual(painelDaMeta(meta("sem_conta", { contas }), true), { frase: "Escolha a conta de anúncios que recebe os públicos.", botao: null, escolher: true });
  assert.deepEqual(painelDaMeta(meta("sem_conta"), true), {
    frase: "Ainda não vimos nenhuma conta de anúncios nesta conexão. Confira se quem conectou tem acesso a uma.", botao: "Conectar de novo", escolher: false,
  });
  assert.deepEqual(painelDaMeta(meta("pronta", { conta: contas[0], contas }), true), { frase: "Os públicos vão para a conta Conta Exemplo.", botao: null, escolher: false });
  // Quem não muda não recebe a lista de contas, e não vê botão.
  assert.deepEqual(painelDaMeta(meta("sem_conta"), false), { frase: "Escolha a conta de anúncios que recebe os públicos.", botao: null, escolher: false });
  assert.equal(painelDaMeta(meta("sem_conexao"), false)!.botao, null);
  assert.equal(painelDaMeta(meta("pronta"), false), null);
});

test("na célula sem conexão pronta: o que falta, em poucas palavras", () => {
  assert.equal(faltaNaCelulaDaMeta("sem_conexao"), "falta conectar a Meta");
  assert.equal(faltaNaCelulaDaMeta("so_leitura"), "falta conectar a Meta de novo");
  assert.equal(faltaNaCelulaDaMeta("reconectar"), "falta conectar a Meta de novo");
  assert.equal(faltaNaCelulaDaMeta("sem_conta"), "falta escolher a conta de anúncios");
  assert.equal(faltaNaCelulaDaMeta("nao_liberada"), "Meta não liberada");
  assert.equal(faltaNaCelulaDaMeta("pronta"), null);
});

test("a volta da conexão da Meta", () => {
  assert.equal(voltaDaMeta("conectado"), "Meta conectada.");
  assert.equal(voltaDaMeta("erro_cancelado"), "Você saiu antes de terminar. Nada mudou.");
  for (const r of ["erro_estado", "erro_conta", "erro_liberacao", "erro_zernio", "erro_sessao"]) {
    assert.equal(voltaDaMeta(r), "Não deu para conectar a Meta. Tente de novo.");
  }
  assert.equal(voltaDaMeta(null), null);
  assert.equal(voltaDaMeta("<script>"), null);
});

test("na folha da Meta, a frase em hash do C4 com o número de pessoas", () => {
  const frase = (n: string) =>
    `Vamos mandar à Meta ${n} de clientes, embaralhados: ela só reconhece quem já tem conta. Quem se descadastra ou pede para ser esquecida sai sozinho. Se você desconectar a Meta, a lista fica lá até você apagar.`;
  const p = publico("a", null, { achadas: 1200, liberadas: 1100 });
  assert.equal(frasePendenteDoEnvioNaMeta(p, "2026-12-01T00:00:00Z"), frase("1.100 contatos"));
  assert.equal(frasePendenteDoEnvioNaMeta({ ...p, liberadas: 1 }, "2026-12-01T00:00:00Z"), frase("1 contato"));
  assert.equal(frasePendenteDoEnvioNaMeta(p, null), frase("até 1.200 contatos"));
  assert.equal(frasePendenteDoEnvioNaMeta(publico("b", null, { achadas: null, liberadas: null }), null), frase("os contatos"));
});

test("desligar: a pergunta de cada plataforma", () => {
  const p = publico("a", null, { google: envio(), meta: envioMeta() });
  assert.equal(perguntaAoDesligar(p, "google"), "“a”: ninguém mais entra; quem deixa de cumprir a regra ou de permitir ainda sai; o que sobrar no Google vence em 180 dias.");
  assert.equal(perguntaAoDesligar(p, "meta"), "“a”: ninguém mais entra, e quem se descadastra ainda sai. A lista ainda não foi criada na Meta.");
  assert.equal(
    perguntaAoDesligar({ ...p, meta: envioMeta({ jaExisteLa: true }) }, "meta"),
    "Ninguém mais entra, e quem se descadastra ainda sai. A lista continua na Meta: para apagar, abra Públicos no Gerenciador de Anúncios.",
  );
});

test("antes de desconectar: avisa quando há lista na Meta, ou quando não deu para saber", () => {
  assert.equal(
    AVISO_LISTAS_NA_META,
    "As listas que já estão na Meta continuam lá, e não conseguimos mais tirar ninguém delas. Se não quiser isso, apague-as antes no Gerenciador de Anúncios, em Públicos.",
  );
  const com = { publicos: [publico("a", null, { meta: envioMeta({ jaExisteLa: true }) })] };
  assert.equal(avisoAoDesconectar(200, com), AVISO_LISTAS_NA_META);
  assert.equal(avisoAoDesconectar(200, { publicos: [publico("a", null, { meta: envioMeta() })] }), null);
  assert.equal(avisoAoDesconectar(403, null), null);
  assert.equal(avisoAoDesconectar(404, null), null);
  for (const [status, corpo] of [[500, null], [null, null], [200, {}]] as const) {
    assert.match(avisoAoDesconectar(status, corpo)!, /Se a loja mandou listas para a Meta/);
  }
});

test("o recado depois de ligar", () => {
  const p = publico("a", null, { liberadas: 40 });
  assert.equal(recadoDeLigada(p, "2026-12-01T00:00:00Z", "meta"), "Lista ligada. A Meta só usa com 100 pessoas ou mais: ela sai quando chegar lá.");
  assert.equal(recadoDeLigada(p, "2026-12-01T00:00:00Z", "google"), "Lista ligada. O Google só usa com 100 pessoas ou mais: ela sai quando chegar lá.");
  assert.equal(recadoDeLigada({ ...p, liberadas: 300 }, "2026-12-01T00:00:00Z", "meta"), "Lista ligada. Ela vai na próxima rodada.");
  assert.equal(recadoDeLigada(p, "2026-12-24T00:00:00Z", "meta"), "Lista ligada. Na próxima rodada contamos de novo e, com 100 ou mais, ela já vai.");
  assert.equal(recadoDeLigada({ ...p, liberadas: null }, "2026-12-01T00:00:00Z", "google"), "Lista ligada. Na próxima rodada contamos de novo e, com 100 ou mais, ela já vai.");
});

test("recomendações valem para a plataforma disponível e ainda desligada", () => {
  const g = publico("g", "no_grupo", { achadas: 42 });
  assert.deepEqual(recomendacoes([g], ["meta", "google"])[0].onde, ["meta", "google"]);
  assert.deepEqual(recomendacoes([{ ...g, google: envio() }], ["meta", "google"])[0].onde, ["meta"]);
  assert.deepEqual(recomendacoes([{ ...g, meta: envioMeta() }], ["meta"]), []);
  // Sem plataforma disponível, o cartão fica, para a loja conectar; ligada em alguma, sai.
  assert.deepEqual(recomendacoes([g], [])[0].onde, []);
  assert.deepEqual(recomendacoes([{ ...g, meta: envioMeta() }], []), []);
});

test("contagem velha numa lista já ligada: não fala em um dia", () => {
  const p = publico("a", null, { liberadas: 0, contadaEm: "2026-11-30T12:00:00Z", google: envio() });
  assert.equal(ninguemPodeIr(p, aviso()), "A contagem é de antes da declaração. Na próxima rodada contamos de novo e, com 100 ou mais, ela já vai.");
});

test("lista que já está na Meta: não diz que abaixo de 100 ela espera", () => {
  const p = publico("a", null, { liberadas: 40, meta: envioMeta({ jaExisteLa: true }) });
  const ja = "A lista já está na Meta: quem entrou de novo vai na próxima rodada. A Meta só a usa com 100 ou mais.";
  assert.equal(avisoDoMinimo(p, "meta"), ja);
  assert.equal(recadoDeLigada(p, "2026-12-01T00:00:00Z", "meta"), `Lista ligada. ${ja}`);
  assert.equal(avisoDoMinimo(p, "google"), "O Google só usa lista com 100 pessoas ou mais: abaixo disso ela espera e sai sozinha quando chegar lá.");
  assert.equal(avisoDoMinimo(publico("b", null), "meta"), "A Meta só usa lista com 100 pessoas ou mais: abaixo disso ela espera e sai sozinha quando chegar lá.");
  assert.equal(quantasPodemIr(p, "2026-12-24T00:00:00Z", "meta"), "Até 10 pessoas cumprem a regra. Na próxima rodada contamos de novo.");
});

test("a frase em hash sem quem pode ir contado usa o teto", () => {
  const p = publico("a", null, { achadas: 1200, liberadas: null, contadaEm: null });
  assert.match(frasePendenteDoEnvioNaMeta(p, "2026-12-01T00:00:00Z"), /até 1\.200 contatos/);
});

test("desligar sem a Meta pronta: as saídas esperam a conexão", () => {
  const p = publico("a", null, { meta: envioMeta({ jaExisteLa: true }) });
  for (const conexao of ["reconectar", "so_leitura", "sem_conexao", "sem_conta", "nao_liberada"] as const) {
    assert.equal(
      perguntaAoDesligar(p, "meta", conexao),
      "Ninguém mais entra. As saídas de quem se descadastra esperam a Meta ser conectada de novo. A lista continua na Meta: para apagar, abra Públicos no Gerenciador de Anúncios.",
    );
  }
  assert.equal(perguntaAoDesligar({ ...p, meta: envioMeta() }, "meta", "reconectar"), "“a”: ninguém mais entra. A lista ainda não foi criada na Meta.");
});

test("Jornada desligada: desconectar avisa do mesmo jeito", () => {
  assert.match(avisoAoDesconectar(403, { code: "jornada_desligada" })!, /Se a loja mandou listas para a Meta/);
});

test("a pergunta antes de escolher ou trocar de conta", () => {
  assert.equal(perguntaDaConta([publico("a", null, { meta: envioMeta({ ligado: false }) })], "Conta Exemplo"), null);
  assert.equal(perguntaDaConta([publico("a", null, { meta: envioMeta() })], "Conta Exemplo"), "1 lista ligada será criada e mandada para a conta Conta Exemplo na próxima rodada.");
  const duas = [publico("a", null, { meta: envioMeta({ jaExisteLa: true }) }), publico("b", null, { meta: envioMeta() })];
  assert.equal(perguntaDaConta(duas, "Conta Exemplo"), `${AVISO_LISTAS_NA_META} As 2 listas ligadas serão criadas e mandadas para a conta Conta Exemplo na próxima rodada.`);
  assert.equal(perguntaDaConta([publico("a", null, { meta: envioMeta({ ligado: false, jaExisteLa: true }) })], "X"), AVISO_LISTAS_NA_META);
});

test("o problema da célula não repete o que o erro já diz", () => {
  assert.equal(problemaNaCelula("falta conectar a Meta de novo", "Conecte a Meta de novo para ligar públicos: a conexão de hoje só lê o gasto."), null);
  assert.equal(problemaNaCelula("falta conectar o Google Ads", "O Google Ads não está conectado."), null);
  assert.equal(problemaNaCelula("falta escolher a conta de anúncios", "Escolha a conta de anúncios que recebe os públicos."), null);
  assert.equal(problemaNaCelula("falta conectar a Meta", "A Meta não respondeu. Tentamos de novo na próxima hora."), "falta conectar a Meta");
  assert.equal(problemaNaCelula(null, null), null);
});

test("o texto da política diz para onde vai, o que vai e como sair", () => {
  const google = textoParaAPolitica("google");
  const meta = textoParaAPolitica("meta");
  assert.match(google, /anúncios da loja no Google\. /);
  assert.match(google, /o seu telefone e o seu e-mail vão para o Google trocados por um código, sem o seu nome\./);
  assert.doesNotMatch(google, /Meta|Facebook|Instagram/);
  assert.match(meta, /anúncios da loja no Facebook e no Instagram\. /);
  assert.match(meta, /vão para a Meta trocados por um código, sem o seu nome\./);
  assert.doesNotMatch(meta, /Google/);
  for (const texto of [google, meta]) {
    assert.match(texto, /Se você pedir, tiramos você dessas listas\./);
    assert.match(texto, /Vale o legítimo interesse da loja\.$/);
  }
});

test("a política pronta das páginas já conta as listas: é o que a folha de ligar promete", () => {
  const pronta = JSON.stringify(POLITICA_PRONTA);
  assert.match(pronta, /para escolher quem vê os anúncios\. Vale o legítimo interesse da loja\./);
  assert.match(pronta, /Meta \(Facebook, Instagram e WhatsApp\) e Google, para medir e direcionar os anúncios\./);
  assert.match(pronta, /Para a Meta e o Google, o telefone e o e-mail vão trocados por um código\./);
});
