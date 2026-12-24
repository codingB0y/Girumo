import assert from "node:assert/strict";
import { test } from "node:test";

import {
  abrirConteudo,
  donoDoCampo,
  trocarSeIgual,
  adicionarItem,
  desfazer,
  errosDoRascunho,
  chaveDoBloco,
  mudarBloco,
  errosPorParte,
  fecharPasso,
  idDoCampo,
  parteDoCampo,
  podeRemover,
  iniciarHistorico,
  moverItem,
  mudarCampo,
  mudarEscondida,
  proximoSalvar,
  registrar,
  removerItem,
  resumoDaParte,
} from "@/lib/modelos/editor";
import { modeloPronto, type ModeloPronto } from "@/lib/modelos/registro";
import { modeloDeTeste } from "@/lib/modelos/teste/modelo-de-teste";
import type { Campo, Conteudo } from "@/lib/modelos/tipos";

const pronto: ModeloPronto = { modelo: modeloDeTeste };
const campoLista = (id: string) =>
  modeloDeTeste.partes.flatMap((p) => p.campos).find((c) => c.id === id) as Extract<Campo, { tipo: "lista" }>;
const beneficios = campoLista("beneficios");
const galeria = campoLista("galeria");

test("abrirConteudo: conteúdo bom passa igual, null não é erro", () => {
  const r = abrirConteudo(pronto, modeloDeTeste.exemplo, 1);
  assert.deepEqual(r.invalidos, []);
  assert.deepEqual(r.conteudo, modeloDeTeste.exemplo);
});

test("abrirConteudo: campo estragado volta ao exemplo e é avisado", () => {
  const r = abrirConteudo(pronto, { titulo: 7, apoio: "Meu texto", desconhecido: "x" }, 1);
  assert.deepEqual(r.conteudo, { titulo: modeloDeTeste.exemplo.titulo, apoio: "Meu texto" });
  assert.deepEqual(r.invalidos, [{ campo: "titulo", nome: "Título" }]);
});

test("abrirConteudo: dentro de lista usa o item de exemplo da posição, senão o primeiro, senão vazio", () => {
  const r = abrirConteudo(
    pronto,
    {
      beneficios: [{ texto: "Meu" }, { texto: 1 }, { texto: 2 }],
      galeria: [{ legenda: 3 }, { foto: "x" }],
    },
    1,
  );
  assert.deepEqual(r.conteudo.beneficios, [{ texto: "Meu" }, { texto: "Entrega em 24 horas" }, { texto: "Troca fácil" }]);
  assert.deepEqual(r.conteudo.galeria, [{ legenda: "Peça nova" }, { foto: { exemplo: "peca.webp" } }]);
  assert.deepEqual(r.invalidos.map((i) => i.campo), ["beneficios.1.texto", "beneficios.2.texto", "galeria.0.legenda", "galeria.1.foto"]);

  const semExemplo = abrirConteudo({ modelo: { ...modeloDeTeste, exemplo: {} } }, { beneficios: [{ texto: 1 }], titulo: 1 }, 1);
  assert.deepEqual(semExemplo.conteudo, { beneficios: [{}] });
  assert.equal(semExemplo.invalidos.length, 2);
});

test("abrirConteudo: lista que não é lista, item que não é objeto e item a mais", () => {
  const r = abrirConteudo(pronto, { beneficios: "x" }, 1);
  assert.deepEqual(r.conteudo.beneficios, modeloDeTeste.exemplo.beneficios);
  assert.deepEqual(r.invalidos, [{ campo: "beneficios", nome: "Benefícios" }]);

  const cinco = Array.from({ length: 5 }, (_, i) => ({ texto: `b${i}` }));
  const demais = abrirConteudo(pronto, { beneficios: [3, ...cinco] }, 1);
  assert.equal((demais.conteudo.beneficios as unknown[]).length, 4);
  assert.deepEqual(demais.invalidos, [{ campo: "beneficios", nome: "Benefícios" }]);
});

test("abrirConteudo: conteúdo antigo passa pela passagem; sem passagem vale o cru; não-objeto vira vazio", () => {
  const novo: ModeloPronto = {
    modelo: { ...modeloDeTeste, versao: 2 },
    passagens: { 1: ({ chamada, ...c }) => ({ ...c, titulo: chamada }) },
  };
  assert.equal(abrirConteudo(novo, { chamada: "Antigo" }, 1).conteudo.titulo, "Antigo");
  assert.equal(abrirConteudo({ modelo: novo.modelo }, { titulo: "Cru" }, 1).conteudo.titulo, "Cru");
  assert.deepEqual(abrirConteudo(pronto, "lixo", 1), { conteudo: {}, invalidos: [] });
});

test("mudarCampo não altera o original; vazio vira null; caminho inexistente não faz nada", () => {
  const c: Conteudo = { titulo: "a", beneficios: [{ texto: "x" }] };
  const d = mudarCampo(c, "beneficios.0.texto", "y");
  assert.deepEqual(d, { titulo: "a", beneficios: [{ texto: "y" }] });
  assert.deepEqual(c.beneficios, [{ texto: "x" }]);
  assert.equal(mudarCampo(c, "titulo", undefined).titulo, null);
  assert.equal(mudarCampo(c, "beneficios.3.texto", "y"), c);
  assert.equal(mudarCampo(c, "titulo", "a"), c);
});

test("listas: adicionar, remover e mover respeitam min e max", () => {
  const c: Conteudo = { beneficios: [{ texto: "1" }] };
  const dois = adicionarItem(c, "beneficios", beneficios);
  assert.deepEqual(dois.beneficios, [{ texto: "1" }, { texto: "" }]);
  assert.deepEqual(adicionarItem({}, "galeria", galeria).galeria, [{ legenda: "" }]);
  const cheio: Conteudo = { beneficios: [{}, {}, {}, {}] };
  assert.equal(adicionarItem(cheio, "beneficios", beneficios), cheio);

  assert.equal(removerItem(c, "beneficios", 0, beneficios), c);
  assert.deepEqual(removerItem(dois, "beneficios", 0, beneficios).beneficios, [{ texto: "" }]);
  assert.equal(removerItem(dois, "beneficios", 9, beneficios), dois);

  assert.deepEqual(moverItem(dois, "beneficios", 0, 1).beneficios, [{ texto: "" }, { texto: "1" }]);
  assert.equal(moverItem(dois, "beneficios", 0, -1), dois);
  assert.equal(moverItem(dois, "beneficios", 1, 1), dois);
});

test("histórico: digitação no mesmo campo é um passo só; mudança de estrutura é sempre um passo", () => {
  const inicio = { conteudo: { titulo: "" }, escondidas: [] as string[] };
  let h = iniciarHistorico(inicio);
  h = registrar(h, { ...h.atual, conteudo: { titulo: "a" } }, "titulo");
  h = registrar(h, { ...h.atual, conteudo: { titulo: "ab" } }, "titulo");
  h = registrar(h, { ...h.atual, escondidas: ["vitrine"] }, null);
  h = registrar(h, { ...h.atual, escondidas: [] }, null);
  assert.equal(h.passado.length, 3);
  h = desfazer(desfazer(h));
  assert.deepEqual(h.atual, { conteudo: { titulo: "ab" }, escondidas: [] });
  h = desfazer(h);
  assert.deepEqual(h.atual, inicio);
  assert.equal(desfazer(h), h);
});

test("histórico: depois de desfazer o mesmo campo abre passo novo; sem mudança não grava; teto de 50", () => {
  let h = iniciarHistorico({ conteudo: { titulo: "" }, escondidas: [] });
  h = registrar(h, { ...h.atual, conteudo: { titulo: "a" } }, "titulo");
  h = registrar(h, { ...h.atual, conteudo: { titulo: "a", apoio: "b" } }, "apoio");
  h = desfazer(h);
  h = registrar(h, { ...h.atual, conteudo: { titulo: "c" } }, "titulo");
  assert.equal(h.passado.length, 2);
  assert.equal(registrar(h, { ...h.atual }, null), h);
  for (let i = 0; i < 60; i++) h = registrar(h, { ...h.atual, conteudo: { titulo: `${i}` } }, null);
  assert.equal(h.passado.length, 50);
});

test("errosDoRascunho: caminho e nome do campo, mensagem em português", () => {
  assert.deepEqual(errosDoRascunho(modeloDeTeste, modeloDeTeste.exemplo), []);
  const erros = errosDoRascunho(modeloDeTeste, {
    titulo: "x".repeat(81),
    botao: { tipo: "url", url: "http://loja-exemplo.com.br" },
    beneficios: [{ texto: "x".repeat(61) }],
    campanha: "",
  });
  assert.deepEqual(erros, [
    { campo: "titulo", nome: "Título", mensagem: "Até 80 caracteres." },
    { campo: "botao", nome: "Botão", mensagem: "Use um endereço que comece com https://." },
    { campo: "beneficios.0.texto", nome: "Benefício", mensagem: "Até 60 caracteres." },
    { campo: "campanha", nome: "Campanha", mensagem: "Confira este campo." },
  ]);
});

test("resumo da parte, esconder e id do campo", () => {
  const [chamada, b] = modeloDeTeste.partes;
  assert.equal(resumoDaParte(chamada, []), "2 textos, 1 foto, 1 link e 2 opções");
  assert.equal(resumoDaParte(b, []), "1 lista");
  assert.equal(resumoDaParte(b, ["beneficios"]), "escondida");
  assert.deepEqual(mudarEscondida([], "vitrine"), ["vitrine"]);
  assert.deepEqual(mudarEscondida(["vitrine", "beneficios"], "vitrine"), ["beneficios"]);
  assert.equal(idDoCampo("beneficios.0.texto"), "campo-beneficios-0-texto");
});

test("situação do salvamento automático", () => {
  assert.equal(proximoSalvar("salvo", { tipo: "mudou", valido: true }), "pendente");
  assert.equal(proximoSalvar("pendente", { tipo: "mudou", valido: false }), "invalido");
  assert.equal(proximoSalvar("invalido", { tipo: "enviar" }), "invalido");
  assert.equal(proximoSalvar("pendente", { tipo: "enviar" }), "salvando");
  assert.equal(proximoSalvar("falhou", { tipo: "enviar" }), "salvando");
  assert.equal(proximoSalvar("salvando", { tipo: "mudou", valido: true }), "salvando");
  assert.equal(proximoSalvar("salvando", { tipo: "salvou", emDia: true, valido: true }), "salvo");
  assert.equal(proximoSalvar("salvando", { tipo: "salvou", emDia: false, valido: true }), "pendente");
  assert.equal(proximoSalvar("salvando", { tipo: "salvou", emDia: false, valido: false }), "invalido");
  assert.equal(proximoSalvar("salvando", { tipo: "falhou" }), "falhou");
  assert.equal(proximoSalvar("salvando", { tipo: "conflito" }), "conflito");
  assert.equal(proximoSalvar("conflito", { tipo: "mudou", valido: true }), "conflito");
});

test("abaixo do mínimo dá para tirar; só trava no mínimo de lista obrigatória", () => {
  assert.equal(podeRemover({ min: 2 }, 3), true);
  assert.equal(podeRemover({ min: 2 }, 2), false);
  assert.equal(podeRemover({ min: 2 }, 1), true);
  assert.equal(podeRemover({ min: 2, opcional: true }, 2), true);
  const tres = { ...beneficios, min: 3 };
  assert.deepEqual(removerItem({ beneficios: [{ texto: "1" }, { texto: "2" }] }, "beneficios", 0, tres).beneficios, [{ texto: "2" }]);
});

test("depois de salvar, voltar a digitar no mesmo campo abre passo novo", () => {
  let h = iniciarHistorico({ conteudo: { titulo: "" }, escondidas: [] });
  h = registrar(h, { ...h.atual, conteudo: { titulo: "a" } }, "titulo");
  h = fecharPasso(h);
  h = registrar(h, { ...h.atual, conteudo: { titulo: "ab" } }, "titulo");
  assert.equal(h.passado.length, 2);
  assert.deepEqual(desfazer(h).atual.conteudo, { titulo: "a" });
});

test("o erro diz em que parte está", () => {
  assert.equal(parteDoCampo(modeloDeTeste, "beneficios.0.texto")?.id, "beneficios");
  assert.equal(parteDoCampo(modeloDeTeste, "titulo")?.id, "chamada");
  assert.equal(parteDoCampo(modeloDeTeste, "nada"), undefined);
  assert.deepEqual(
    [...errosPorParte(modeloDeTeste, [{ campo: "titulo" }, { campo: "beneficios.0.texto" }, { campo: "beneficios.1.texto" }])],
    [["chamada", 1], ["beneficios", 2]],
  );
});

test("envio de foto: só entra se o caminho ainda guarda o que foi visto na hora de escolher", () => {
  const foto = { midia: "antiga", alt: "Antiga" };
  const nova = { midia: "nova", alt: "" };
  const c = { capa: foto, fotos: [{ foto, legenda: "A" }, { foto: { midia: "outra", alt: "" }, legenda: "B" }] };
  const visto = { valor: foto, dono: donoDoCampo(c, "fotos.0.foto") };

  assert.equal(donoDoCampo(c, "capa"), null);
  assert.deepEqual((trocarSeIgual(c, "fotos.0.foto", visto, nova).fotos as { foto: unknown }[])[0].foto, nova);
  // Reordenou: o caminho agora é de outra foto.
  const trocado = moverItem(c, "fotos", 0, 1);
  assert.equal(trocarSeIgual(trocado, "fotos.0.foto", visto, nova), trocado);
  // Outra mudança no resto da página não atrapalha.
  assert.equal(trocarSeIgual({ ...c, titulo: "x" }, "capa", { valor: foto, dono: null }, nova).capa, nova);
});

test("envio de foto em espaço vazio: confere também o item, para não cair no vizinho", () => {
  const c = { fotos: [{ legenda: "A" }, { legenda: "B" }] };
  const visto = { valor: undefined, dono: donoDoCampo(c, "fotos.0.foto") };
  const nova = { midia: "nova", alt: "" };
  const reordenado = moverItem(c, "fotos", 0, 1);
  assert.equal(trocarSeIgual(reordenado, "fotos.0.foto", visto, nova), reordenado);
  assert.notEqual(trocarSeIgual(c, "fotos.0.foto", visto, nova), c);
});

test("envio de foto em item novo: escrever a legenda durante o envio não descarta a foto", () => {
  const c = { fotos: [{ legenda: "A" }, { legenda: "" }] };
  const visto = { valor: undefined, dono: donoDoCampo(c, "fotos.1.foto") };
  const digitado = mudarCampo(mudarCampo(c, "fotos.1.legenda", "B"), "fotos.1.legenda", "Bo");
  const nova = { midia: "nova", alt: "" };
  assert.notEqual(trocarSeIgual(digitado, "fotos.1.foto", visto, nova), digitado);
  // Reordenado ou removido continua recusado.
  for (const mexido of [moverItem(digitado, "fotos", 1, -1), { fotos: [digitado.fotos] as never }]) {
    assert.equal(trocarSeIgual(mexido, "fotos.1.foto", visto, nova), mexido);
  }
});

test("foto pequena: mexer no foco ou na descrição não impede usar a nova", () => {
  const c = { fotos: [{ foto: { midia: "antiga", alt: "A" } }, { foto: { midia: "antiga", alt: "A" } }] };
  const visto = { valor: c.fotos[0].foto, dono: donoDoCampo(c, "fotos.0.foto") };
  const mexido = mudarCampo(c, "fotos.0.foto", { midia: "antiga", foco: null, alt: "Outra descrição" });
  const nova = { midia: "nova", alt: "" };
  assert.notEqual(trocarSeIgual(mexido, "fotos.0.foto", visto, nova), mexido);
  // A mesma foto no vizinho não engana.
  const trocado = moverItem(mexido, "fotos", 0, 1);
  assert.equal(trocarSeIgual(trocado, "fotos.0.foto", visto, nova), trocado);
  const outra = mudarCampo(c, "fotos.0.foto", { midia: "terceira", alt: "" });
  assert.equal(trocarSeIgual(outra, "fotos.0.foto", visto, nova), outra);
});

test("texto em blocos: o erro aponta o bloco, e reescrever o bloco não troca a chave de tela", () => {
  const conteudo = { corpo: [{ tipo: "paragrafo" as const, texto: "a" }, { tipo: "paragrafo" as const, texto: "[x](javascript:alert(1))" }] };
  const modelo = modeloPronto("artigo")!.modelo;
  assert.deepEqual(errosDoRascunho(modelo, conteudo).map((e) => [e.campo, e.nome]), [["corpo.1", "Texto do artigo, bloco 2"]]);

  const chave = chaveDoBloco(conteudo.corpo[0]);
  const novo = mudarBloco(conteudo, "corpo", 0, (b) => ({ ...b, texto: "b" }));
  assert.equal(chaveDoBloco((novo.corpo as object[])[0]), chave);
  assert.notEqual(chaveDoBloco((novo.corpo as object[])[1]), chave);
  assert.equal((novo.corpo as object[])[1], conteudo.corpo[1], "o que não mudou é o mesmo objeto");
  assert.equal(mudarBloco(conteudo, "corpo", 9, (b) => b), conteudo);
});
