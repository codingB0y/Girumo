// apps/web/src/components/painel/configuracoes/melhor-envio-painel.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { CartaoMelhorEnvio } from "@/lib/melhor-envio/cartao";
import type { MotivoDoRetorno } from "@/lib/melhor-envio/conexao";
import { ConviteParaConectar, PainelDoMelhorEnvio, type PropsDoMelhorEnvio } from "./melhor-envio-painel";
import { convidarAConectar, faixaDoRetorno, mensagemDoRetornoMe, textoDoErro } from "./melhor-envio-painel-texto";

const noop = () => {};
/** 14:52 em Brasília. */
const AGORA = new Date("2026-10-29T17:52:00.000Z");

const SEM_CONEXAO: CartaoMelhorEnvio = { liberado: true, disponivel: true, conexao: null, entreguesEm7Dias: 0 };
const ATIVA: CartaoMelhorEnvio = {
  liberado: true,
  disponivel: true,
  conexao: {
    status: "ativa", contaNome: "Ana Souza", contaEmail: "ana@exemplo.test", temEtiqueta: true,
    primeiraPassadaFeita: true, ultimaConsultaEm: "2026-10-29T17:30:00.000Z", ultimoErro: null,
  },
  entreguesEm7Dias: 3,
};
const comConexao = (c: Partial<NonNullable<CartaoMelhorEnvio["conexao"]>>, entreguesEm7Dias = 3): CartaoMelhorEnvio => ({
  ...ATIVA, conexao: { ...ATIVA.conexao!, ...c }, entreguesEm7Dias,
});

function html(cartao: CartaoMelhorEnvio, over: Partial<PropsDoMelhorEnvio> = {}): string {
  return renderToStaticMarkup(
    createElement(PainelDoMelhorEnvio, { cartao, agora: AGORA, ocupado: null, onConectar: noop, onDesconectar: noop, ...over }),
  );
}
/** O texto que o leitor de tela lê: sem as tags. */
const texto = (h: string) => h.replace(/<[^>]+>/g, "");

// ── tradução de `last_error` ────────────────────────────────────────────────

test("textoDoErro: cada código que a passada grava vira frase com o que fazer", () => {
  const casos: Array<[string, RegExp]> = [
    ["chave_recusada", /recusou o acesso da Girumo\. Vamos pedir um acesso novo.*desconecte e conecte de novo/],
    ["renovacao_vencida", /venceu antes de ser renovado.*Reconecte/],
    ["renovacao_recusada", /recusou a renovação do acesso.*Reconecte/],
    ["renovacao_concessao_invalida", /recusou a renovação do acesso.*Reconecte/],
    ["renovacao_limite", /pediu uma pausa.*até 30 min/],
    ["renovacao_transitorio", /instável ou fora do ar.*até 30 min/],
    ["renovacao_cliente_invalido", /do lado da Girumo, não da sua conta.*Não precisa reconectar/],
    ["renovacao_outro", /não aceitou renovar o acesso.*desconecte e conecte de novo/],
    ["sem_resposta", /não respondeu.*até 30 min/],
    ["erro", /algo deu errado do nosso lado.*até 30 min.*desconecte e conecte de novo/],
  ];
  for (const [codigo, esperado] of casos) assert.match(textoDoErro(codigo), esperado, codigo);
});

test("textoDoErro: http_<status> por faixa, sem número na tela", () => {
  assert.match(textoDoErro("http_429"), /pediu uma pausa/);
  for (const s of ["500", "502", "503", "504"]) assert.match(textoDoErro(`http_${s}`), /instável ou fora do ar/, s);
  for (const s of ["401", "403"]) assert.equal(textoDoErro(`http_${s}`), "o Melhor Envio negou acesso às etiquetas. Desconecte e conecte de novo.", s);
  // 200 com corpo inesperado (página de manutenção): culpa da resposta, não "do nosso lado".
  assert.match(textoDoErro("http_200"), /resposta inesperada.*até 30 min/);
  for (const s of ["400", "404", "422"]) {
    const t = textoDoErro(`http_${s}`);
    assert.match(t, /devolveu um erro.*até 30 min/, s);
    assert.doesNotMatch(t, new RegExp(s), "o status não aparece");
  }
});

test("textoDoErro: código desconhecido vira o texto genérico, nunca o código cru", () => {
  const generico = textoDoErro("erro");
  for (const codigo of ["algo_novo", "renovacao_nova", "http_abc", "http_9999", "HTTP_500", ""]) {
    assert.equal(textoDoErro(codigo), generico, codigo);
    if (codigo) assert.ok(!textoDoErro(codigo).includes(codigo), codigo);
  }
});

test("mensagemDoRetornoMe: os seis motivos com o texto do plano; valor desconhecido não vira mensagem", () => {
  const esperado: Record<MotivoDoRetorno, string> = {
    conectado: "Melhor Envio conectado.",
    conta_vazia: "Conectado, mas esta conta não tem nenhuma etiqueta.",
    recusado: "A autorização foi recusada no Melhor Envio.",
    sessao: "A conexão expirou ou começou em outra sessão. Tente de novo.",
    erro: "Não foi possível conectar o Melhor Envio. Tente de novo.",
    indisponivel: "Integração indisponível no momento",
  };
  for (const [motivo, frase] of Object.entries(esperado)) assert.equal(mensagemDoRetornoMe(motivo)?.texto, frase, motivo);
  assert.equal(mensagemDoRetornoMe("toString"), null);
  assert.equal(mensagemDoRetornoMe("<script>"), null);
  assert.equal(mensagemDoRetornoMe(null), null);
});

test("convidarAConectar: só liberado, disponível e sem conexão", () => {
  assert.equal(convidarAConectar(SEM_CONEXAO), true);
  assert.equal(convidarAConectar(ATIVA), false);
  assert.equal(convidarAConectar({ ...SEM_CONEXAO, disponivel: false }), false);
  assert.equal(convidarAConectar({ ...SEM_CONEXAO, liberado: false }), false);
});

// ── desenho do cartão ───────────────────────────────────────────────────────

test("não liberado: nada", () => {
  assert.equal(html({ ...SEM_CONEXAO, liberado: false }), "");
});

test("indisponível: o recado e nenhum botão", () => {
  const h = html({ ...ATIVA, disponivel: false });
  assert.match(h, /<h2 id="melhor-envio-titulo"[^>]*>Melhor Envio<\/h2>/);
  assert.match(h, /<section[^>]*aria-labelledby="melhor-envio-titulo"/);
  assert.match(texto(h), /Integração indisponível no momento/);
  assert.doesNotMatch(h, /<button/);
});

test("sem conexão: a promessa, Conectar Melhor Envio e a dica da janela anônima", () => {
  const h = texto(html(SEM_CONEXAO));
  for (const t of [
    "Melhor Envio · não conectado",
    "Avise “entregue” e “não entregue” sozinho: a Girumo lê o andamento das etiquetas da sua conta do Melhor Envio. Só leitura: não compra nem altera etiqueta.",
    "Conectar Melhor Envio",
    "Entre com a conta do Melhor Envio que compra as etiquetas da loja. Se o navegador já estiver nela com outra conta, use uma janela anônima.",
  ]) {
    assert.ok(h.includes(t), t);
  }
});

test("conectada: conta, entregas em 7 dias, hora da última consulta em Brasília e Desconectar", () => {
  const h = html(ATIVA);
  for (const t of ["Conectado", "Conectado à conta Ana Souza · ana@exemplo.test", "3 entregas confirmadas pelo Melhor Envio em 7 dias", "Última consulta às 14:30", "Desconectar"]) {
    assert.ok(texto(h).includes(t), t);
  }
  assert.doesNotMatch(texto(h), /Conectar Melhor Envio|falhou|não tem nenhuma etiqueta/);
});

test("conectada: 1 entrega no singular; consulta de outro dia leva a data", () => {
  const h = texto(html(comConexao({ ultimaConsultaEm: "2026-10-27T13:05:00.000Z" }, 1)));
  assert.ok(h.includes("1 entrega confirmada pelo Melhor Envio em 7 dias"));
  assert.ok(h.includes("Última consulta em 27/10 às 10:05"));
});

test("conectada sem etiqueta nenhuma (conta errada): o e-mail da conta e o aviso", () => {
  const h = texto(html(comConexao({ temEtiqueta: false })));
  assert.ok(h.includes("Conectado à conta Ana Souza · ana@exemplo.test"));
  assert.ok(
    h.includes("Esta conta não tem nenhuma etiqueta. Se as etiquetas da loja saem por outra conta do Melhor Envio, desconecte e conecte com ela."),
  );
});

test("antes da primeira passada: o recado da primeira consulta, sem contagem", () => {
  const h = texto(html(comConexao({ primeiraPassadaFeita: false, ultimaConsultaEm: null }, 0)));
  assert.ok(h.includes("Primeira consulta em até 30 min. Ela só grava: entrega antiga não vira aviso."));
  assert.doesNotMatch(h, /entregas? confirmadas?|Última consulta/);
});

test("consultou sem pedido a caminho (a primeira passada não conta): não promete 'em até 30 min'", () => {
  const h = texto(html(comConexao({ primeiraPassadaFeita: false }, 0)));
  assert.ok(h.includes("Ainda não há pedido enviado com código de rastreio para conferir."));
  assert.ok(h.includes("Última consulta às 14:30"));
  assert.doesNotMatch(h, /Primeira consulta em até 30 min|entregas? confirmadas?/);
});

test("primeira passada que falhou: só a linha da falha explica", () => {
  const h = texto(html(comConexao({ primeiraPassadaFeita: false, ultimoErro: "sem_resposta" }, 0)));
  assert.match(h, /A última consulta falhou: o Melhor Envio não respondeu\./);
  assert.doesNotMatch(h, /Primeira consulta em até 30 min|Ainda não há pedido/);
});

test("conta sem nome nem e-mail: a linha não fica pela metade", () => {
  assert.ok(texto(html(comConexao({ contaNome: null, contaEmail: null }))).includes("Conectado ao Melhor Envio"));
  assert.ok(texto(html(comConexao({ contaNome: null }))).includes("Conectado à conta ana@exemplo.test"));
});

test("última consulta falhou: chip de alerta e a frase traduzida, nunca o código", () => {
  const h = html(comConexao({ ultimoErro: "http_503" }));
  assert.ok(texto(h).includes("Consulta falhou"));
  assert.match(texto(h), /A última consulta falhou: o Melhor Envio está instável ou fora do ar\./);
  assert.doesNotMatch(h, /http_503/);
});

test("reautorizar: o recado, Reconectar (o mesmo onConectar) e Desconectar; sem a linha de falha", () => {
  let conectou = 0;
  const h = html(comConexao({ status: "reautorizar", ultimoErro: "renovacao_recusada" }), { onConectar: () => conectou++ });
  assert.ok(texto(h).includes("Precisa reconectar"));
  assert.match(h, /role="alert"[^>]*>.*O Melhor Envio recusou a renovação do acesso\. Os avisos de entrega voltaram a depender da Yampi\./);
  assert.match(texto(h), /Reconectar/);
  assert.match(texto(h), /Desconectar/);
  assert.match(texto(h), /Última conta conectada: Ana Souza · ana@exemplo\.test/);
  assert.doesNotMatch(texto(h), /A última consulta falhou/);
  assert.equal(conectou, 0);
});

test("reautorizar por renovação vencida: diz que venceu, não que foi recusada", () => {
  const h = texto(html(comConexao({ status: "reautorizar", ultimoErro: "renovacao_vencida" })));
  assert.ok(h.includes("O acesso ao Melhor Envio venceu antes de ser renovado. Os avisos de entrega voltaram a depender da Yampi."));
  assert.doesNotMatch(h, /recusou a renovação/);
});

test("faixaDoRetorno: 'conectado' e 'conta vazia' só com a conexão no cartão; o resto mesmo antes do cartão", () => {
  for (const motivo of ["conectado", "conta_vazia"] as const) {
    assert.equal(faixaDoRetorno(motivo, ATIVA)?.texto, mensagemDoRetornoMe(motivo)!.texto, motivo);
    assert.equal(faixaDoRetorno(motivo, SEM_CONEXAO), null, `${motivo}: link forjado sem conexão`);
    assert.equal(faixaDoRetorno(motivo, null), null, `${motivo}: espera o cartão`);
  }
  const motivos: MotivoDoRetorno[] = ["recusado", "sessao", "erro", "indisponivel"];
  for (const motivo of motivos) {
    assert.equal(faixaDoRetorno(motivo, SEM_CONEXAO)?.texto, mensagemDoRetornoMe(motivo)!.texto, motivo);
    assert.equal(faixaDoRetorno(motivo, null)?.texto, mensagemDoRetornoMe(motivo)!.texto, motivo);
  }
  assert.equal(faixaDoRetorno("recusado", { ...SEM_CONEXAO, liberado: false }), null);
  assert.equal(faixaDoRetorno("qualquer", ATIVA), null);
  assert.equal(faixaDoRetorno(null, ATIVA), null);
});

test("Conectar avisa que sai para o Melhor Envio e aponta a dica", () => {
  const h = html(SEM_CONEXAO);
  assert.match(h, /<button[^>]*aria-describedby="melhor-envio-ajuda"/);
  assert.match(h, /<p id="melhor-envio-ajuda"/);
  assert.match(texto(h), /Conectar Melhor Envio \(abre o Melhor Envio\)/);
});

test("ocupado: os botões ficam desabilitados", () => {
  for (const [cartao, ocupado] of [[SEM_CONEXAO, "conectar"], [ATIVA, "desconectar"], [comConexao({ status: "reautorizar" }), "conectar"]] as const) {
    const botoes = html(cartao, { ocupado }).match(/<button[^>]*>/g) ?? [];
    assert.ok(botoes.length >= 1 && botoes.every((b) => /disabled/.test(b)), ocupado);
  }
});

test("ConviteParaConectar: a frase com link para Integrações", () => {
  const h = renderToStaticMarkup(createElement(ConviteParaConectar));
  assert.match(h, /href="\/painel\/configuracoes\?secao=integracoes"/);
  assert.ok(texto(h).includes("Para avisar “entregue” e “não entregue” sozinho, conecte o Melhor Envio."));
});
