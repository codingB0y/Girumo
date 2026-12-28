import assert from "node:assert/strict";
import test from "node:test";
import {
  conviteDaLojaEmail,
  lojaNaContaEmail,
  broadcastFailedEmail,
  nudgeConnectEmail,
  rastreioProblemaEmail,
  senhaNovaEmail,
  trocaDeEmailNoAtual,
  trocaDeEmailNoNovo,
  weeklyReportEmail,
} from "./templates";

// O nome do grupo do WhatsApp é editável por qualquer membro (padrão do
// WhatsApp) e chega cru do banco. Sem escape, vira link de phishing num e-mail
// assinado pela marca.
const NOME_DE_GRUPO_MALICIOSO = 'VIP</strong><a href="https://golpe.x">Sua conta foi suspensa</a>';

const stats = {
  weekLabel: "6 a 12 de out",
  newContacts: 3,
  newContactsChangePct: null,
  ordersCount: 0,
  ordersChangePct: null,
  revenue: 0,
  revenueChangePct: null,
  clicksTotal: 0,
  topGroup: { name: NOME_DE_GRUPO_MALICIOSO, count: 3 },
};

test("relatório semanal escapa o nome do grupo destaque", () => {
  const { html } = weeklyReportEmail("Ana", "https://app.x", stats);
  assert.doesNotMatch(html, /<a href="https:\/\/golpe\.x"/);
  assert.match(html, /VIP&lt;\/strong&gt;&lt;a href=&quot;https:\/\/golpe\.x&quot;&gt;/);
});

test("relatório semanal escapa o primeiro nome do lojista", () => {
  const { html } = weeklyReportEmail("<b>Ana Souza", "https://app.x", { ...stats, topGroup: null });
  assert.doesNotMatch(html, /<b>Ana/);
  assert.match(html, /Oi &lt;b&gt;Ana!/);
});

test("aviso de envio falho escapa nomes das mensagens e o primeiro nome", () => {
  const { html } = broadcastFailedEmail("<i>Bia", "https://app.x/painel", [NOME_DE_GRUPO_MALICIOSO]);
  assert.doesNotMatch(html, /<a href="https:\/\/golpe\.x"/);
  assert.doesNotMatch(html, /<i>Bia/);
  assert.match(html, /Oi &lt;i&gt;Bia!/);
});

test("mensagem sem confirmação: o e-mail manda olhar no grupo, e só a que falhou diz que ninguém recebeu", () => {
  const so = broadcastFailedEmail("Bia", "https://app.x/painel", [], ["Promo <b>"]);
  assert.match(so.html, /Oi Bia!/);
  assert.match(so.html, /não confirmou se esta mensagem chegou: <strong>Promo &lt;b&gt;<\/strong>/);
  assert.match(so.html, /Pode ter chegado\. Olhe no grupo antes de enviar de novo/);
  assert.doesNotMatch(so.html, /Ninguém nos seus grupos recebeu|não saiu/);

  const falhou = broadcastFailedEmail("Bia", "https://app.x/painel", ["Promo"], []);
  assert.match(falhou.html, /Ninguém nos seus grupos recebeu/);
  assert.doesNotMatch(falhou.html, /não confirmou/);

  const as2 = broadcastFailedEmail("Bia", "https://app.x/painel", ["Promo"], ["Oferta", "Vídeo"]);
  assert.match(as2.html, /não saiu\s+pros seus grupos: <strong>Promo<\/strong>/);
  assert.match(as2.html, /não confirmou se estas mensagens chegaram: <strong>Oferta, Vídeo<\/strong>/);
  assert.match(as2.html, /Podem ter chegado\. Olhe no grupo antes de enviar de novo/);
  assert.equal(as2.html.match(/Oi Bia!/g)?.length, 1);
});

test("o assunto leva o primeiro nome como texto puro, sem entidade HTML", () => {
  // Assunto não é HTML: escapar ali mostraria "&#39;" na caixa de entrada.
  const { subject, html } = nudgeConnectEmail("D'Ávila Souza", "https://app.x");
  assert.equal(subject, "D'Ávila, seu WhatsApp ainda não está conectado");
  assert.match(html, /Oi D&#39;Ávila!/);
});

test("aviso de problema na entrega escapa o nome e o número e leva o botão para o pedido", () => {
  const { subject, html } = rastreioProblemaEmail("<b>Ana", "https://app.x/painel/vendas/entregas?pedido=p-1&v=1", "15<3");
  assert.equal(subject, "Pedido nº 15<3: a entrega não foi concluída");
  assert.doesNotMatch(html, /<b>Ana/);
  assert.match(html, /Oi &lt;b&gt;Ana!/);
  assert.match(html, /pedido nº 15&lt;3\./);
  assert.match(html, /href="https:\/\/app\.x\/painel\/vendas\/entregas\?pedido=p-1&amp;v=1"/);
  // O rótulo é o do interruptor em Configurações › Rastreio de pedidos.
  assert.match(html, /Me avisar quando um pedido tiver problema na entrega/);
});

test("o corte do número no assunto não parte um emoji ao meio", () => {
  const { subject } = rastreioProblemaEmail("Ana", "https://app.x", `${"1".repeat(39)}😀😀`);
  assert.equal(subject, `Pedido nº ${"1".repeat(39)}😀: a entrega não foi concluída`);
});

test("o número do pedido no assunto não leva quebra de linha nem passa de 40 caracteres", () => {
  const { subject } = rastreioProblemaEmail("Ana", "https://app.x", `15\r\nBcc: x@y.test${"9".repeat(60)}`);
  assert.doesNotMatch(subject, /[\r\n]/);
  assert.equal(subject, `Pedido nº ${`15 Bcc: x@y.test${"9".repeat(60)}`.slice(0, 40)}: a entrega não foi concluída`);
});

test("esqueci a senha: o link no botão, o prazo, e o que fazer se não foi a pessoa", () => {
  const link = "https://app.x/reset-password#token_hash=abc123";
  const { subject, html } = senhaNovaEmail(link);
  assert.equal(subject, "Crie uma senha nova na Girumo");
  assert.match(html, new RegExp(`<a href="${link}"[^>]*>Criar senha nova</a>`));
  assert.match(html, /vale por 1 hora e funciona uma vez/);
  assert.match(html, /Se não foi você, ignore este e-mail: nada muda\./);
  assert.doesNotMatch(senhaNovaEmail('https://x/"><b>').html, /"><b>/);
});

test("troca de e-mail, no endereço atual: para onde vai, o prazo, e a senha nova se não foi a pessoa", () => {
  const link = "https://app.x/confirm-email#codigo=abc.def";
  const { subject, html } = trocaDeEmailNoAtual("nova@loja.test", link, "https://app.x/forgot-password");
  assert.equal(subject, "Confirme a troca do e-mail da sua conta");
  assert.match(html, /para <strong>nova@loja\.test<\/strong>\. Se foi você, toque no botão\. Ele vale por 1 hora\./);
  assert.match(html, new RegExp(`<a href="${link}"[^>]*>Confirmar a troca</a>`));
  assert.match(html, /alguém sabe a sua senha, então\s+<a href="https:\/\/app\.x\/forgot-password"/);
  // O endereço novo é texto de quem pediu.
  assert.doesNotMatch(trocaDeEmailNoAtual('<img/src="x">@golpe.x', link, "https://x").html, /<img\/src/);
});

test("troca de e-mail, no endereço novo: o botão e o prazo", () => {
  const link = "https://app.x/confirm-email#codigo=abc.def";
  const { subject, html } = trocaDeEmailNoNovo(link);
  assert.equal(subject, "Falta confirmar este e-mail");
  assert.match(html, new RegExp(`<a href="${link}"[^>]*>Confirmar este e-mail</a>`));
  assert.match(html, /Ele vale por 1 hora\./);
  assert.match(html, /Se não foi você, ignore este e-mail: nada muda\./);
});

test("convite da loja: o botão, o prazo, e o nome da loja escapado", () => {
  const link = "https://app.x/accept-invite#codigo=abc.def";
  const { subject, html } = conviteDaLojaEmail("Loja Exemplo", link);
  assert.equal(subject, "Sua loja na Girumo está pronta");
  assert.match(html, /A loja <strong>Loja Exemplo<\/strong> já está na Girumo\. Falta só criar a sua senha\. O botão vale por 7 dias\./);
  assert.match(html, new RegExp(`<a href="${link}"[^>]*>Criar minha senha</a>`));
  assert.match(html, /Não esperava este e-mail\? Pode ignorar: nada acontece\./);
  assert.doesNotMatch(conviteDaLojaEmail(NOME_DE_GRUPO_MALICIOSO, link).html, /<a href="https:\/\/golpe\.x"/);
});

test("loja nova de quem já tem conta: leva ao login, com o nome escapado no corpo e em uma linha no assunto", () => {
  const { subject, html } = lojaNaContaEmail("Loja\r\nBcc: x  &  Cia", "https://app.x");
  assert.equal(subject, "A loja Loja Bcc: x & Cia está na sua conta");
  assert.match(html, /Entre com este e-mail, do jeito de sempre\./);
  assert.match(html, /<a href="https:\/\/app\.x\/login"[^>]*>Entrar<\/a>/);
  assert.doesNotMatch(lojaNaContaEmail(NOME_DE_GRUPO_MALICIOSO, "https://app.x").html, /<a href="https:\/\/golpe\.x"/);
});
