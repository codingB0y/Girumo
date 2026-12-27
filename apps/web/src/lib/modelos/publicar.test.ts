import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { CAMINHO_MAX, caminhoValido } from "./caminho";
import { camposDoModelo } from "./campos";
import { enderecoEmUmaLinha, lerMarca } from "./marca";
import {
  buscaPadrao, conferirCaminho, enderecoPublico, faltaParaPublicar, mesmaFoto, paginasDoFunil,
} from "./publicar";
import { MODELOS_PRONTOS } from "./registro";
import type { ItemDeLista } from "./tipos";
import { modeloAtendimento } from "./atendimento";
import { modeloCatalogo } from "./catalogo";
import { modeloQuiz } from "./quiz";
import { modeloDeTeste as M } from "./teste/modelo-de-teste";
import type { Conteudo, Modelo } from "./tipos";

const CAMPANHA = "0b9a8c7d-6e5f-4a3b-9c2d-1e0f9a8b7c6d";
const CHAT = "gw_0123456789abcdef";
const MARCA = lerMarca({ nome: "Loja A", whatsapp: "11900000000", logo: "logo_1" });
const PRONTO: Conteudo = {
  ...M.exemplo,
  foto_capa: { midia: "capa_1", alt: "Capa" },
  galeria: [],
};
const entrada = {
  modelo: M,
  conteudo: PRONTO,
  confirmadas: ["beneficios.texto"],
  escondidas: [],
  marca: MARCA,
  grupos: { [CAMPANHA]: "vip" } as Record<string, string>,
  chats: [CHAT],
  caminhos: ["/contato"],
};

test("página pronta: nada falta", () => {
  assert.deepEqual(faltaParaPublicar(entrada), []);
});

test("a promessa mostra todas as frases que estão sendo confirmadas, com o nome da loja", () => {
  const conteudo = { ...PRONTO, beneficios: [{ texto: "" }, { texto: "Troca na {loja}" }, { texto: "Entrega em 24 horas" }] };
  const faltas = faltaParaPublicar({ ...entrada, conteudo, confirmadas: [] });
  const promessa = faltas.filter((f) => f.motivo === "promessa");
  assert.equal(promessa.length, 1);
  assert.equal(promessa[0].confirmar, "beneficios.texto");
  assert.deepEqual(promessa[0].frases, ["Troca na Loja A", "Entrega em 24 horas"]);
});

test("destino que não existe: WhatsApp, grupo, chat, campanha e página", () => {
  const um = (conteudo: Conteudo, o: Partial<typeof entrada> = {}) =>
    faltaParaPublicar({ ...entrada, ...o, conteudo: { ...PRONTO, ...conteudo } });
  const casos = [
    um({ botao: { tipo: "whatsapp" } }, { marca: lerMarca({ nome: "Loja A" }) }),
    um({ botao: { tipo: "grupo", campanha: CAMPANHA } }, { grupos: {} }),
    um({ botao: { tipo: "pagina", caminho: "/sumiu" } }),
    um({ chat: CHAT }, { chats: [] }),
    um({ campanha: CAMPANHA }, { grupos: {} }),
  ];
  assert.deepEqual(casos.map((f) => f.map((x) => `${x.parte}:${x.campo}:${x.motivo}`)), [
    ["chamada:botao:sem_destino"],
    ["chamada:botao:sem_destino"],
    ["chamada:botao:sem_destino"],
    ["vitrine:chat:sem_destino"],
    ["vitrine:campanha:sem_destino"],
  ]);
  for (const [f] of casos) assert.ok(f.aviso && f.nome);
  assert.deepEqual(um({ botao: { tipo: "whatsapp" }, chat: CHAT, campanha: CAMPANHA }), []);
});

test("parte escondida não conta; campo com outra pendência não repete", () => {
  const conteudo = { ...PRONTO, campanha: CAMPANHA };
  assert.deepEqual(faltaParaPublicar({ ...entrada, conteudo, grupos: {}, escondidas: ["vitrine"] }), []);
  const torto = faltaParaPublicar({ ...entrada, conteudo: { ...PRONTO, campanha: "x" }, grupos: {} });
  assert.deepEqual(torto.map((f) => f.motivo), ["invalido"]);
});

const COM_LISTA: Modelo = {
  ...M,
  partes: [
    {
      id: "um", nome: "Um",
      campos: [{
        id: "cards", nome: "Cartões", tipo: "lista", min: 1, max: 4,
        item: [{ id: "botao", nome: "Botão", tipo: "link" }, { id: "nome", nome: "Nome", tipo: "texto", max: 20 }],
      }],
    },
    { id: "dois", nome: "Dois", campos: [{ id: "titulo", nome: "Título", tipo: "texto", max: 20 }] },
  ],
};

test("dentro de lista também, e tudo na ordem da tela", () => {
  const conteudo: Conteudo = {
    cards: [
      { botao: { tipo: "pagina", caminho: "/sumiu" }, nome: "" },
      { botao: { tipo: "pagina", caminho: "/outra" }, nome: "B" },
    ],
  };
  const faltas = faltaParaPublicar({ ...entrada, modelo: COM_LISTA, conteudo });
  assert.deepEqual(faltas.map((f) => `${f.campo}:${f.motivo}`), [
    "cards.0.botao:sem_destino", "cards.0.nome:falta", "cards.1.botao:sem_destino", "titulo:falta",
  ]);
});

test("mesmaFoto ignora a ordem das chaves, undefined e a ordem das escondidas", () => {
  const a = { conteudo: { a: "1", b: [{ c: 1, d: undefined }] }, escondidas: ["x", "y"], versaoDoModelo: 1 };
  const b = { versaoDoModelo: 1, escondidas: ["y", "x"], conteudo: { b: [{ c: 1 }], a: "1" } };
  assert.equal(mesmaFoto(a, b), true);
  assert.equal(mesmaFoto(a, { ...b, versaoDoModelo: 2 }), false);
  assert.equal(mesmaFoto(a, { ...b, escondidas: ["x"] }), false);
  assert.equal(mesmaFoto(a, { ...b, conteudo: { b: [{ c: 2 }], a: "1" } }), false);
  assert.equal(mesmaFoto(a, { ...b, conteudo: { b: [{ c: 1 }], a: "1", z: null } }), false);
});

test("caminho: aceita com ou sem barra e apara as pontas", () => {
  for (const [pedido, caminho] of [["vip", "/vip"], ["  /vip/ ", "/vip"], ["/", "/"], ["a/b-2", "/a/b-2"], ["/r-de-roupa", "/r-de-roupa"]]) {
    assert.deepEqual(conferirCaminho(pedido, []), { ok: true, caminho }, pedido);
  }
});

function recusa(pedido: string, usados: string[] = []) {
  const r = conferirCaminho(pedido, usados);
  assert.ok(!r.ok, pedido);
  assert.ok(r.aviso, pedido);
  if (r.sugestao !== null) assert.deepEqual(conferirCaminho(r.sugestao, usados), { ok: true, caminho: r.sugestao }, pedido);
  return [r.motivo, r.sugestao];
}

test("caminho fora do formato não é consertado calado: volta com sugestão", () => {
  assert.deepEqual(recusa("Promoção de Verão"), ["formato", "/promocao-de-verao"]);
  assert.deepEqual(recusa("/VIP"), ["formato", "/vip"]);
  assert.deepEqual(recusa("a//b__c"), ["formato", "/a/b-c"]);
  assert.deepEqual(recusa("!!!"), ["formato", null]);
  assert.deepEqual(recusa("   "), ["formato", null]);
  assert.deepEqual(recusa("API"), ["formato", "/loja-api"]);
  assert.deepEqual(recusa("Vip", ["/vip"]), ["formato", "/vip-2"]);
  const [motivo, sugestao] = recusa("a".repeat(CAMINHO_MAX + 30));
  assert.equal(motivo, "formato");
  assert.equal(sugestao?.length, CAMINHO_MAX);
});

test("caminho reservado: a mesma lista do CHECK da migração", () => {
  const sql = readFileSync(new URL("../../../supabase/migrations/20261224180000_modelos_paginas.sql", import.meta.url), "utf8");
  const nomes = /site_pages_path_reservado\s+check \(path !~ '\^\/\(([^)]+)\)/.exec(sql)?.[1].split("|") ?? [];
  assert.ok(nomes.length > 5);
  for (const n of nomes) {
    assert.deepEqual(recusa(`/${n}`), ["reservado", `/loja-${n}`], n);
    assert.equal(recusa(`/${n}/x`)[0], "reservado", n);
  }
});

test("caminho em uso: tenta -2, -3, sem passar do tamanho", () => {
  assert.deepEqual(recusa("/vip", ["/vip", "/vip-2"]), ["em_uso", "/vip-3"]);
  assert.deepEqual(recusa("/", ["/"]), ["em_uso", "/inicio"]);
  const cheio = `/${"a".repeat(CAMINHO_MAX - 1)}`;
  const [, sugestao] = recusa(cheio, [cheio]);
  assert.ok(sugestao && caminhoValido(sugestao) && sugestao.endsWith("-2"));
});

test("busca padrão: título, texto e a primeira foto da loja", () => {
  const b = buscaPadrao({
    modelo: M,
    conteudo: { titulo: "Moda na {loja}", titulo_destaque: "no atacado", texto: "Kits da {loja}", foto_capa: { exemplo: "capa.webp" }, galeria: [{ foto: { midia: "g_1", alt: "" } }] },
    marca: MARCA,
    escondidas: [],
  });
  assert.deepEqual(b, { titulo: "Moda na Loja A no atacado", descricao: "Kits da Loja A", imagem: "g_1" });
});

test("busca padrão vazia: nome da loja ou do modelo, faixa, logo; corta na palavra", () => {
  assert.deepEqual(buscaPadrao({ modelo: M, conteudo: { faixa: "Entre no grupo" }, marca: MARCA, escondidas: [] }),
    { titulo: "Loja A", descricao: "Entre no grupo", imagem: "logo_1" });
  assert.deepEqual(buscaPadrao({ modelo: M, conteudo: {}, marca: lerMarca({}), escondidas: [] }),
    { titulo: "Modelo de teste", descricao: "", imagem: null });
  const longo = buscaPadrao({ modelo: M, conteudo: { titulo: "palavra ".repeat(20), texto: "palavra ".repeat(40) }, marca: MARCA, escondidas: [] });
  assert.equal(longo.titulo, "palavra ".repeat(7).trim());
  assert.equal(longo.descricao, "palavra ".repeat(19).trim());
});

test("busca padrão: parte escondida não dá título, descrição nem imagem", () => {
  const conteudo = { titulo: "Título", texto: "Texto", galeria: [{ foto: { midia: "g_1", alt: "" } }] };
  const escondidas = M.partes.filter((p) => p.podeEsconder).map((p) => p.id);
  assert.ok(escondidas.includes("vitrine"));
  assert.equal(buscaPadrao({ modelo: M, conteudo, marca: MARCA, escondidas }).imagem, "logo_1");
  // Numa cópia do modelo, a parte dos textos também pode sair.
  const texto = { id: "texto", nome: "Texto", tipo: "texto", max: 80 } as const;
  const modelo: Modelo = {
    ...M,
    partes: [...M.partes, { id: "extra", nome: "Extra", campos: [texto] }].map((p) => ({ ...p, podeEsconder: true })),
  };
  assert.deepEqual(buscaPadrao({ modelo, conteudo, marca: MARCA, escondidas: modelo.partes.map((p) => p.id) }),
    { titulo: "Loja A", descricao: "", imagem: "logo_1" });
});

test("busca padrão da página de produto: a capa que é de um produto não serve à página; a do vídeo da cliente serve", () => {
  const { modelo } = MODELOS_PRONTOS.produto!;
  const imagem = (conteudo: Conteudo) => buscaPadrao({ modelo, conteudo, marca: MARCA, escondidas: [] }).imagem;
  const extras = [{ produto: ["101"], capa: { midia: "de_um", alt: "" } }];
  assert.equal(imagem({ extras }), "logo_1");
  assert.equal(imagem({ extras, cliente_capa: { midia: "da_cliente", alt: "" } }), "da_cliente");
  // Onde a foto do item aparece na própria página, ela continua valendo.
  assert.equal(buscaPadrao({
    modelo: MODELOS_PRONTOS.loja!.modelo, conteudo: { extras: [{ produto: ["101"], foto: { midia: "do_cartao", alt: "" } }] }, marca: MARCA, escondidas: [],
  }).imagem, "do_cartao");
});

test("busca padrão do quiz: título e texto da abertura", () => {
  const b = buscaPadrao({ modelo: modeloQuiz, conteudo: { capa_titulo: "Qual é o seu kit?", capa_texto: "Responda e veja." }, marca: MARCA, escondidas: [] });
  assert.deepEqual([b.titulo, b.descricao], ["Qual é o seu kit?", "Responda e veja."]);
});

test("datas do artigo: dia que não existe ou que não chegou trava, na publicação e na última mudança", () => {
  const { modelo } = MODELOS_PRONTOS.artigo!;
  const falta = (conteudo: Conteudo) =>
    faltaParaPublicar({
      ...entrada, modelo, confirmadas: [], conteudo: { titulo: "Um", texto: "Resumo", corpo: [{ tipo: "paragrafo", texto: "oi" }], ...conteudo },
    }).map((f) => `${f.campo}:${f.motivo}`);
  assert.deepEqual(falta({ data: "29/10/2025", atualizado: "31/10/2025" }), []);
  assert.deepEqual(falta({ data: "31/02/2025", atualizado: "ontem" }), ["data:invalido", "atualizado:invalido"]);
  assert.deepEqual(falta({ atualizado: "01/01/2999" }), ["atualizado:invalido"]);
});

test("quiz sem WhatsApp da loja não publica: o botão do resultado sumiria", () => {
  const de = (marca: typeof MARCA) =>
    faltaParaPublicar({ ...entrada, modelo: modeloQuiz, conteudo: modeloQuiz.exemplo, confirmadas: [], marca })
      .filter((f) => f.motivo === "sem_destino");
  assert.deepEqual(de(lerMarca({ nome: "Loja A" })), [
    { parte: "resultado", campo: "res_botao", nome: "Botão do WhatsApp", motivo: "sem_destino", aviso: "Cadastre o WhatsApp da loja." },
  ]);
  assert.deepEqual(de(MARCA), []);
});

const SITE = "https://www.girumo.com.br";

test("endereço público: o domínio de links quando há, menos a página inicial", () => {
  const de = (caminho: string, links: string | null, site: string | null = null) => enderecoPublico({ site: SITE, loja: "loja-a", dominios: { links, site }, caminho });
  assert.equal(de("/vip", null), `${SITE}/s/loja-a/vip`);
  assert.equal(de("/", null), `${SITE}/s/loja-a`);
  assert.equal(de("/vip", "links.loja-a.test"), "https://links.loja-a.test/s/vip");
  assert.equal(de("/", "links.loja-a.test"), `${SITE}/s/loja-a`);
  // O do site ganha dos dois, e nele a inicial tem endereço.
  assert.equal(de("/vip", "links.loja-a.test", "loja-a.test"), "https://loja-a.test/vip");
  assert.equal(de("/", null, "loja-a.test"), "https://loja-a.test/");
});

test("páginas do funil: todo endereço vivo, como a Jornada grava", () => {
  const de = (caminho: string, links: string | null, site: string | null = null) => paginasDoFunil({ site: SITE, loja: "loja-a", dominios: { links, site }, caminho });
  assert.deepEqual(de("/vip", "Links.Loja-A.test"), [
    { host: "www.girumo.com.br", path: "/s/loja-a/vip" },
    { host: "links.loja-a.test", path: "/s/vip" },
  ]);
  assert.deepEqual(de("/", "links.loja-a.test"), [{ host: "www.girumo.com.br", path: "/s/loja-a" }]);
  assert.deepEqual(de("/", "links.loja-a.test", "loja-a.test"), [
    { host: "www.girumo.com.br", path: "/s/loja-a" },
    { host: "loja-a.test", path: "/" },
  ]);
  assert.deepEqual(de("/kit-1234567", null), [{ host: "www.girumo.com.br", path: "/s/loja-a/kit-:id" }]);
});

test("site da loja na frente: o domínio dele só vale na página que ele busca; sem a lista, em todas", () => {
  const de = (caminho: string, frente: string[] | null, links: string | null = null) => {
    const o = { site: SITE, loja: "loja-a", dominios: { links, site: "loja-a.test", frente }, caminho };
    return [enderecoPublico(o), paginasDoFunil(o).map((p) => p.host)];
  };
  const noSite = (caminho: string) => [`https://loja-a.test${caminho}`, ["www.girumo.com.br", "loja-a.test"]];
  assert.deepEqual(de("/vip", null), noSite("/vip"));
  assert.deepEqual(de("/vip", ["/vip"]), noSite("/vip"));
  assert.deepEqual(de("/vip", ["/*"]), noSite("/vip"));
  const fora = [`${SITE}/s/loja-a/vip`, ["www.girumo.com.br"]];
  assert.deepEqual(de("/vip", []), fora);
  assert.deepEqual(de("/vip", ["/comprar", "/vip/*"]), fora);
  assert.deepEqual(de("/vip", [], "links.loja-a.test"), ["https://links.loja-a.test/s/vip", ["www.girumo.com.br", "links.loja-a.test"]]);
  // `/produto` segue a mesma regra do caminho da página: `/produto/*` não é ele.
  assert.deepEqual(de("/produto", ["/produto/*"]), [`${SITE}/s/loja-a/produto`, ["www.girumo.com.br"]]);
});

test("catálogo sem o WhatsApp da loja não publica: o botão de cada produto sumiria", () => {
  const faltas = faltaParaPublicar({
    modelo: modeloCatalogo,
    conteudo: modeloCatalogo.exemplo,
    confirmadas: [],
    escondidas: [],
    marca: lerMarca({ nome: "Loja Exemplo" }),
    grupos: {},
    chats: [],
    caminhos: ["/catalogo"],
  });
  assert.ok(faltas.some((f) => f.campo === "botao_ficha" && f.motivo === "sem_destino"));
});

test("atendimento sem chat e sem WhatsApp não publica: nenhum botão sobraria", () => {
  const faltam = (marca: Parameters<typeof lerMarca>[0]) =>
    faltaParaPublicar({
      modelo: modeloAtendimento,
      conteudo: modeloAtendimento.exemplo,
      confirmadas: [],
      escondidas: [],
      marca: lerMarca(marca),
      grupos: {},
      chats: [],
      caminhos: ["/atendimento"],
    }).filter((f) => f.campo === "chat");
  assert.equal(faltam({ nome: "Loja Exemplo" })[0]?.motivo, "sem_destino");
  assert.deepEqual(faltam({ nome: "Loja Exemplo", whatsapp: "11900000001" }), []);
});

test("quantidade escrita que não é só o número trava a publicação", () => {
  const de = (quantidade: string) => {
    const [primeiro, ...resto] = modeloQuiz.exemplo.indicados as ItemDeLista[];
    const conteudo = { ...modeloQuiz.exemplo, indicados: [{ ...primeiro, quantidade, mais: [{ produto: ["2"], quantidade }] }, ...resto] };
    return faltaParaPublicar({ ...entrada, modelo: modeloQuiz, conteudo, confirmadas: [] })
      .filter((f) => f.campo.endsWith("quantidade"))
      .map((f) => `${f.campo}:${f.motivo}`);
  };
  assert.deepEqual(de("3x"), ["indicados.0.quantidade:sem_destino", "indicados.0.mais.0.quantidade:sem_destino"]);
  assert.deepEqual(de("99"), []);
  assert.deepEqual(de(""), []);
});

test("só o quiz pede um número na quantidade: nos cartões dos outros modelos ela é uma frase", () => {
  const modelos = Object.values(MODELOS_PRONTOS)
    .map((p) => p.modelo)
    .filter((m) => camposDoModelo(m).some((c) => c.id === "extras" && c.tipo === "lista" && c.item.some((i) => i.id === "quantidade")));
  assert.deepEqual(["inicio", "loja"].filter((id) => !modelos.some((m) => m.id === id)), []);
  for (const modelo of modelos) {
    const conteudo = { ...modelo.exemplo, extras: [{ produto: ["1"], quantidade: "50 conjuntos" }] };
    const faltas = faltaParaPublicar({ ...entrada, modelo, conteudo, confirmadas: [] });
    assert.deepEqual(faltas.filter((f) => f.campo.endsWith("quantidade")), [], modelo.id);
  }
});

test("a promessa sai como quem visita lê: dados da loja no lugar, sem colchete nem asterisco de negrito", () => {
  const marca = lerMarca({ nome: "Loja A", cnpj: "11222333000181", endereco: "Rua Inventada, 10\nCidade Exemplo - SP" });
  const frasesDe = (modelo: Modelo, conteudo: Conteudo, chave: string) =>
    faltaParaPublicar({ ...entrada, modelo, conteudo, marca, confirmadas: [] }).find((f) => f.confirmar === chave)?.frases;
  const oferta = MODELOS_PRONTOS.oferta!.modelo;
  const loja = MODELOS_PRONTOS.loja!.modelo;

  assert.deepEqual(frasesDe(oferta, { ...oferta.exemplo, loja_fatos: [{ texto: "CNPJ {cnpj}, na {endereco}." }] }, "loja_fatos.texto"),
    [`CNPJ 11.222.333/0001-81, na ${enderecoEmUmaLinha(marca)}.`]);
  assert.deepEqual(frasesDe(oferta, { ...oferta.exemplo, fecho_texto: "[Chame no WhatsApp]. Só a **{pix}** recebe." }, "fecho_texto"),
    ["Chame no WhatsApp. Só a {pix} recebe."]);
  // O asterisco sozinho é o da nota de rodapé: quem visita o vê.
  assert.deepEqual(frasesDe(loja, { ...loja.exemplo, oferta_valor: "{menor}*" }, "oferta_valor"), ["{menor}*"]);
  const inicio = MODELOS_PRONTOS.inicio!.modelo;
  assert.deepEqual(frasesDe(inicio, { ...inicio.exemplo, confere_texto: "Veja a [nossa política](/trocas) *antes*." }, "confere_texto"),
    ["Veja a nossa política antes."]);
});

test("sem o dado da loja a marca fica à vista, e campo de texto simples não perde colchete", () => {
  const conteudo = { ...PRONTO, beneficios: [{ texto: "CNPJ {cnpj} [conferido] **agora**" }] };
  const faltas = faltaParaPublicar({ ...entrada, conteudo, confirmadas: [] });
  assert.deepEqual(faltas.find((f) => f.confirmar === "beneficios.texto")?.frases, ["CNPJ {cnpj} [conferido] **agora**"]);
});

const DA_LOJA = lerMarca({ nome: "Loja A", cnpj: "11222333000181", endereco: "Rua Inventada, 10" });
const SEM_DADOS = lerMarca({ nome: "Loja A" });

function promessaDe(id: "oferta" | "loja" | "produto" | "inicio" | "quiz" | "grupo-vip", chave: string, valor: string, marca = DA_LOJA) {
  const modelo = MODELOS_PRONTOS[id]!.modelo;
  const [campo, sub] = chave.split(".");
  const conteudo = { ...modelo.exemplo, [campo]: sub ? [{ [sub]: valor }] : valor };
  return faltaParaPublicar({ ...entrada, modelo, conteudo, marca, confirmadas: [] }).find((f) => f.confirmar === chave);
}

test("CNPJ, endereço e negrito só mudam onde a página pública faz isso", () => {
  const texto = "**CNPJ** {cnpj}, {endereco}";
  const cnpj = "11.222.333/0001-81";
  const lida = (id: Parameters<typeof promessaDe>[0], chave: string) => promessaDe(id, chave, texto)?.frases?.[0];

  assert.equal(lida("oferta", "nota"), `CNPJ ${cnpj}, Rua Inventada, 10`);
  assert.equal(lida("loja", "perguntas.resposta"), `CNPJ ${cnpj}, {endereco}`);
  assert.equal(lida("produto", "nota_compra"), `CNPJ ${cnpj}, {endereco}`);
  // Estes a página escreve como foram digitados.
  for (const [id, chave] of [["loja", "avisos.texto"], ["produto", "status"], ["oferta", "recebedor"], ["oferta", "fardos.legenda"], ["grupo-vip", "texto"]] as const) {
    assert.equal(lida(id, chave), texto, `${id} ${chave}`);
  }
  assert.equal(lida("inicio", "confere_texto"), "CNPJ {cnpj}, {endereco}");
  assert.equal(lida("inicio", "selos.texto"), texto);
  assert.equal(lida("quiz", "capa_texto"), texto);
  assert.equal(lida("quiz", "res_botao_sob_comprar"), "CNPJ {cnpj}, {endereco}");
});

test("a falta diz qual dado da loja a página preencheria e não está cadastrado", () => {
  assert.deepEqual(promessaDe("oferta", "nota", "{cnpj} {endereco}", SEM_DADOS)?.semDado, ["cnpj", "endereco"]);
  assert.deepEqual(promessaDe("loja", "perguntas.resposta", "{cnpj} {endereco}", SEM_DADOS)?.semDado, ["cnpj"]);
  assert.equal(promessaDe("oferta", "nota", "{cnpj} {endereco}")?.semDado, undefined);
  assert.equal(promessaDe("grupo-vip", "texto", "{cnpj}", SEM_DADOS)?.semDado, undefined);
  assert.equal(promessaDe("grupo-vip", "texto", "{cnpj}")?.textoSimples, true);
  assert.equal(promessaDe("oferta", "nota", "{pix}")?.textoSimples, undefined);
});
