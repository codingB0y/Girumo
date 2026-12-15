import assert from "node:assert/strict";
import { test } from "node:test";

import {
  AJUSTES_PADRAO,
  APARENCIA_PADRAO,
  ID_PUBLICO_RE,
  LETRAS_DO_CHAT,
  LIMITES,
  ajustesSchema,
  aparenciaSchema,
  bytesDoRoteiro,
  roteiroSchema,
} from "./schema";
import type { ChatFlow } from "./tipos";

function roteiro(): ChatFlow {
  return {
    v: 1,
    start: "oi",
    nodes: [
      { id: "oi", type: "mensagem", text: "Oi!" },
      {
        id: "uso",
        type: "pergunta",
        text: "Você compra pra quê?",
        label: "Pra quê",
        options: [
          { id: "loja", text: "Tenho loja física" },
          { id: "familia", text: "É pra minha família" },
        ],
      },
      { id: "zap", type: "campo", field: "whatsapp", text: "Qual o seu WhatsApp?", label: "WhatsApp" },
      { id: "regra", type: "se", when: { all: [{ any: [{ node: "uso", in: ["loja"] }] }] } },
      { id: "quente", type: "fim", result: "qualificado", name: "Lead quente", text: "Pronto, {nome}!", tag: "quente", code: "AT-Q" },
      { id: "morna", type: "fim", result: "qualificado", name: "Lead morno", text: "Pronto!" },
      {
        id: "parou",
        type: "fim",
        result: "desqualificado",
        name: "Só pra família",
        text: "Por aqui é só pra quem revende.",
        exit: { label: "Entrar no grupo VIP", url: "https://loja-exemplo.com.br/vip" },
      },
    ],
    edges: [
      { from: "oi", out: "next", to: "uso" },
      { from: "uso", out: "loja", to: "zap" },
      { from: "uso", out: "familia", to: "parou" },
      { from: "zap", out: "next", to: "regra" },
      { from: "regra", out: "sim", to: "quente" },
      { from: "regra", out: "nao", to: "morna" },
    ],
  };
}

/**
 * Cópia do roteiro com um valor trocado no caminho dado. O teste mexe no JSON como o painel
 * mandaria, inclusive com o que o tipo proíbe. Índice igual ao tamanho da lista acrescenta.
 */
function mudado(caminho: (string | number)[], valor: unknown): unknown {
  const copia: unknown = JSON.parse(JSON.stringify(roteiro()));
  let alvo = copia as Record<string | number, unknown>;
  for (const passo of caminho.slice(0, -1)) alvo = alvo[passo] as Record<string | number, unknown>;
  alvo[caminho[caminho.length - 1]] = valor;
  return copia;
}

test("o roteiro completo passa e volta igual", () => {
  const lido = roteiroSchema.safeParse(roteiro());
  assert.equal(lido.success, true);
  if (lido.success) assert.deepEqual(lido.data, roteiro());
});

test("chave a mais é erro em todo nível", () => {
  assert.equal(roteiroSchema.safeParse(mudado(["extra"], 1)).success, false);
  assert.equal(roteiroSchema.safeParse(mudado(["nodes", 0, "cor"], "red")).success, false);
  assert.equal(roteiroSchema.safeParse(mudado(["nodes", 1, "options", 0, "peso"], 2)).success, false);
  assert.equal(roteiroSchema.safeParse(mudado(["edges", 0, "rotulo"], "x")).success, false);
  assert.equal(roteiroSchema.safeParse(mudado(["nodes", 6, "exit", "alvo"], "_blank")).success, false);
});

test("versão, tipo de nó e tipo de campo desconhecidos são erro", () => {
  assert.equal(roteiroSchema.safeParse(mudado(["v"], 2)).success, false);
  assert.equal(roteiroSchema.safeParse(mudado(["nodes", 0, "type"], "audio")).success, false);
  assert.equal(roteiroSchema.safeParse(mudado(["nodes", 2, "field"], "cpf")).success, false);
  assert.equal(roteiroSchema.safeParse(mudado(["nodes", 4, "result"], "talvez")).success, false);
});

test("id: formato, repetido, reservado e chave de Object.prototype", () => {
  for (const ruim of ["", "Oi", "com-hifen", "com espaço", "a".repeat(25), "__proto__", "constructor"]) {
    assert.equal(roteiroSchema.safeParse(mudado(["nodes", 0, "id"], ruim)).success, false, JSON.stringify(ruim));
  }
  assert.equal(roteiroSchema.safeParse(mudado(["nodes", 2, "id"], "oi")).success, false, "nó repetido");
  assert.equal(roteiroSchema.safeParse(mudado(["nodes", 1, "options", 1, "id"], "loja")).success, false, "opção repetida");
  for (const reservado of ["next", "sim", "nao"]) {
    assert.equal(roteiroSchema.safeParse(mudado(["nodes", 1, "options", 0, "id"], reservado)).success, false, reservado);
  }
  // A mesma opção em perguntas diferentes pode: o id só precisa ser único dentro da pergunta.
  assert.equal(
    roteiroSchema.safeParse(
      mudado(["nodes", 7], { id: "outra", type: "pergunta", text: "", label: "", options: [{ id: "loja", text: "" }] }),
    ).success,
    true,
  );
});

test("rascunho incompleto salva: texto vazio, pergunta sem opção, início que não existe", () => {
  assert.equal(roteiroSchema.safeParse(mudado(["nodes", 0, "text"], "")).success, true);
  assert.equal(roteiroSchema.safeParse(mudado(["nodes", 1, "options"], [])).success, true);
  assert.equal(roteiroSchema.safeParse(mudado(["start"], "sumiu")).success, true);
  assert.equal(roteiroSchema.safeParse(mudado(["nodes", 6, "exit"], { label: "", url: "" })).success, true);
  assert.equal(roteiroSchema.safeParse({ v: 1, start: "a", nodes: [], edges: [] }).success, true);
});

test("acima do limite salva (vira pendência), acima do dobro não", () => {
  const texto = (n: number) => mudado(["nodes", 0, "text"], "x".repeat(n));
  assert.equal(roteiroSchema.safeParse(texto(LIMITES.textoDoNo + 1)).success, true);
  assert.equal(roteiroSchema.safeParse(texto(LIMITES.textoDoNo * 2 + 1)).success, false);

  const opcoes = (n: number) =>
    mudado(["nodes", 1, "options"], Array.from({ length: n }, (_, i) => ({ id: `o${i}`, text: "x" })));
  assert.equal(roteiroSchema.safeParse(opcoes(LIMITES.opcoes + 1)).success, true);
  assert.equal(roteiroSchema.safeParse(opcoes(LIMITES.opcoes * 2 + 1)).success, false);

  const nos = (n: number) => ({
    v: 1,
    start: "n0",
    nodes: Array.from({ length: n }, (_, i) => ({ id: `n${i}`, type: "mensagem", text: "x" })),
    edges: [],
  });
  assert.equal(roteiroSchema.safeParse(nos(LIMITES.nos + 1)).success, true);
  assert.equal(roteiroSchema.safeParse(nos(LIMITES.nos * 2 + 1)).success, false);
});

test("roteiro acima de 128 KB não salva; os bytes contam em UTF-8", () => {
  assert.equal(bytesDoRoteiro({ a: "é" }), 10); // {"a":"é"}: 9 caracteres, e o "é" ocupa 2 bytes
  const grande = {
    v: 1,
    start: "n0",
    nodes: Array.from({ length: 120 }, (_, i) => ({ id: `n${i}`, type: "mensagem", text: "ã".repeat(600) })),
    edges: [],
  };
  assert.ok(bytesDoRoteiro(grande) > LIMITES.bytesDoRoteiro * 2);
  assert.equal(roteiroSchema.safeParse(grande).success, false);
});

test("botão de saída: só https, ou vazio enquanto edita", () => {
  const com = (url: string) => roteiroSchema.safeParse(mudado(["nodes", 6, "exit", "url"], url)).success;
  assert.equal(com("https://www.instagram.com/lojaexemplo"), true);
  assert.equal(com(""), true);
  for (const ruim of ["javascript:alert(1)", "http://loja-exemplo.com.br", "//loja-exemplo.com.br", "loja-exemplo.com.br", "https://"]) {
    assert.equal(com(ruim), false, ruim);
  }
});

test("regra do `se`: grupos e testes vazios são erro de forma", () => {
  assert.equal(roteiroSchema.safeParse(mudado(["nodes", 3, "when"], { all: [] })).success, false);
  assert.equal(roteiroSchema.safeParse(mudado(["nodes", 3, "when"], { all: [{ any: [] }] })).success, false);
  assert.equal(roteiroSchema.safeParse(mudado(["nodes", 3, "when", "all", 0, "any", 0, "in"], [])).success, false);
});

test("campo que dá para pular: `opcional` é booleano e nunca vale no campo do WhatsApp", () => {
  const noLugarDoOi = (campo: Record<string, unknown>) =>
    roteiroSchema.safeParse(mudado(["nodes", 0], { id: "oi", type: "campo", text: "E o seu e-mail?", label: "E-mail", ...campo }));

  const pulavel = noLugarDoOi({ field: "email", opcional: true });
  assert.equal(pulavel.success, true);
  if (pulavel.success) assert.deepEqual(pulavel.data.nodes[0], { id: "oi", type: "campo", field: "email", text: "E o seu e-mail?", label: "E-mail", opcional: true });

  // Sem a chave continua sem a chave: o JSON guardado não ganha `opcional` sozinho.
  const obrigatorio = noLugarDoOi({ field: "email" });
  assert.equal(obrigatorio.success && "opcional" in obrigatorio.data.nodes[0], false);

  assert.equal(noLugarDoOi({ field: "email", opcional: false }).success, true);
  assert.equal(noLugarDoOi({ field: "nome", opcional: true }).success, true);
  assert.equal(noLugarDoOi({ field: "texto", opcional: true }).success, true);
  assert.equal(noLugarDoOi({ field: "email", opcional: "sim" }).success, false);

  // O nó 2 é o campo do WhatsApp: pular ele seria lead sem número.
  const zapPulavel = roteiroSchema.safeParse(mudado(["nodes", 2, "opcional"], true));
  assert.equal(zapPulavel.success, false);
  if (!zapPulavel.success) assert.deepEqual(zapPulavel.error.issues.map((i) => i.path), [["nodes", 2, "opcional"]]);
  assert.equal(noLugarDoOi({ field: "whatsapp", opcional: true }).success, false);
  assert.equal(roteiroSchema.safeParse(mudado(["nodes", 2, "opcional"], false)).success, true);

  // Só o nó de campo tem a chave.
  assert.equal(roteiroSchema.safeParse(mudado(["nodes", 0, "opcional"], true)).success, false);
});

test("aparência: {} devolve os padrões do mockup genérico", () => {
  assert.deepEqual(aparenciaSchema.parse({}), {
    nome: "",
    linha: "Atendimento",
    foto: null,
    cores: { topo: "#173F68", botoes: "#E98B2B", respostas: "#D6E6F6" },
    letra: "sistema",
    balao: { ligado: true, texto: "Fale com a gente", lado: "direita", abrirSozinhoSeg: null, telaCheiaNoCelular: true },
  });
  assert.deepEqual(aparenciaSchema.parse({}), APARENCIA_PADRAO);
  assert.deepEqual([...LETRAS_DO_CHAT], ["sistema", "lexend", "manrope", "jost"]);
});

test("aparência: o que veio fica, o resto ganha o padrão", () => {
  const lida = aparenciaSchema.parse({ nome: "Loja Exemplo", cores: { topo: "#000000" }, balao: { lado: "esquerda", abrirSozinhoSeg: 20 } });
  assert.equal(lida.nome, "Loja Exemplo");
  assert.deepEqual(lida.cores, { topo: "#000000", botoes: "#E98B2B", respostas: "#D6E6F6" });
  assert.deepEqual(lida.balao, { ligado: true, texto: "Fale com a gente", lado: "esquerda", abrirSozinhoSeg: 20, telaCheiaNoCelular: true });
});

test("aparência: cor só #RRGGBB, foto só https, letra da lista, chave a mais é erro", () => {
  for (const ruim of ["red", "#fff", "#12345G", "#173F68;}body{display:none", "rgb(0,0,0)"]) {
    assert.equal(aparenciaSchema.safeParse({ cores: { topo: ruim } }).success, false, ruim);
  }
  assert.equal(aparenciaSchema.safeParse({ foto: "https://abc.supabase.co/storage/v1/object/public/chat/foto.png" }).success, true);
  assert.equal(aparenciaSchema.safeParse({ foto: "http://loja-exemplo.com.br/foto.png" }).success, false);
  assert.equal(aparenciaSchema.safeParse({ foto: "data:image/png;base64,AAAA" }).success, false);
  assert.equal(aparenciaSchema.safeParse({ letra: "comic" }).success, false);
  assert.equal(aparenciaSchema.safeParse({ tema: "escuro" }).success, false);
  assert.equal(aparenciaSchema.safeParse({ balao: { abrirSozinhoSeg: 1 } }).success, false);
  assert.equal(aparenciaSchema.safeParse({ balao: { abrirSozinhoSeg: 2.5 } }).success, false);
});

test("ajustes: {} devolve os padrões", () => {
  assert.deepEqual(ajustesSchema.parse({}), {
    destino: { tipo: "mensagem" },
    deepLink: true,
    abrirWhatsappSozinho: true,
    reconhecerRetorno: true,
    horario: "",
    pixel: { navegador: true, servidor: true },
    googleAds: { conta: null, conversao: null },
    privacidadeUrl: null,
  });
  assert.deepEqual(ajustesSchema.parse({}), AJUSTES_PADRAO);
  assert.deepEqual(ajustesSchema.parse({ pixel: { servidor: false } }).pixel, { navegador: true, servidor: false });
});

test("ajustes: googleAds tem padrão, ajuste antigo sem a chave continua válido, conta e conversão têm formato", () => {
  const antigo = { destino: { tipo: "mensagem" }, pixel: { navegador: true, servidor: true }, privacidadeUrl: null };
  assert.deepEqual(ajustesSchema.parse(antigo).googleAds, { conta: null, conversao: null });
  assert.deepEqual(ajustesSchema.parse({ googleAds: { conta: "1234567890" } }).googleAds, { conta: "1234567890", conversao: null });
  const g = (googleAds: unknown) => ajustesSchema.safeParse({ googleAds }).success;
  assert.equal(g({ conta: "1234567890", conversao: "987654321" }), true);
  assert.equal(g({ conta: "123-456-7890" }), false);
  assert.equal(g({ conta: "123456789" }), false);
  assert.equal(g({ conta: "12345678901" }), false);
  assert.equal(g({ conversao: "abc" }), false);
  assert.equal(g({ conversao: "" }), false);
  assert.equal(g({ conversao: "9".repeat(21) }), false);
  assert.equal(g({ conta: "1234567890", extra: 1 }), false);
});

test("ajustes: destino com número em dígitos (ou vazio) e link de campanha em uuid (ou vazio)", () => {
  const destino = (d: unknown) => ajustesSchema.safeParse({ destino: d }).success;
  assert.equal(destino({ tipo: "whatsapp", numero: "+5511900000000" }), true);
  assert.equal(destino({ tipo: "whatsapp", numero: "5511900000000" }), true);
  assert.equal(destino({ tipo: "whatsapp", numero: "" }), true);
  assert.equal(destino({ tipo: "whatsapp", numero: "(11) 90000-0000" }), false);
  assert.equal(destino({ tipo: "whatsapp" }), false);
  assert.equal(destino({ tipo: "grupo", trackedLinkId: "8d0f7d58-3b6f-4c4e-9d3a-1f2e3a4b5c6d" }), true);
  assert.equal(destino({ tipo: "grupo", trackedLinkId: "" }), true);
  assert.equal(destino({ tipo: "grupo", trackedLinkId: "vip" }), false);
  assert.equal(destino({ tipo: "mensagem" }), true);
  assert.equal(destino({ tipo: "mensagem", numero: "+5511900000000" }), false);
  assert.equal(destino({ tipo: "url", url: "https://loja-exemplo.com.br" }), false);
});

test("ajustes: política de privacidade só https; chave a mais é erro", () => {
  assert.equal(ajustesSchema.safeParse({ privacidadeUrl: "https://loja-exemplo.com.br/privacidade" }).success, true);
  assert.equal(ajustesSchema.safeParse({ privacidadeUrl: "javascript:alert(1)" }).success, false);
  assert.equal(ajustesSchema.safeParse({ horario: "x".repeat(161) }).success, false);
  assert.equal(ajustesSchema.safeParse({ pixelId: "000000000000000" }).success, false);
});

test("id público: gw_ e 16 caracteres minúsculos", () => {
  assert.equal(ID_PUBLICO_RE.test("gw_0123456789abcdef"), true);
  for (const ruim of ["gw_0123456789abcde", "gw_0123456789abcdefg", "gw_0123456789ABCDEF", "gk_0123456789abcdef", " gw_0123456789abcdef"]) {
    assert.equal(ID_PUBLICO_RE.test(ruim), false, ruim);
  }
});
