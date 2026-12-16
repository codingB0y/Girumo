// apps/web/src/lib/chat/instalar.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";

import type { Ajustes } from "@/lib/chat/tipos";

import {
  avisoDeLeadEmDobro,
  avisoDoDestino,
  avisoDoGoogleAds,
  avisoDoPixelDoServidor,
  contaDoGoogleNaTela,
  lerContaDoGoogle,
  lerConversaDoGoogle,
  lerSiteNovo,
  linhaDeInstalacao,
  linksParaMandar,
  numeroDaVendedora,
  numeroNaTela,
  sitesComConversa,
  sitesPorSalvar,
  situacaoDoSite,
  situacaoDoTeste,
  TEXTO_DA_INSTALACAO,
  textoParaQuemCuidaDoSite,
  type LinkDeCampanha,
} from "./instalar";

const AGORA = new Date("2026-12-07T15:00:00.000Z");
const ID = "gw_abcdefgh12345678";
const LINK = "7a6b5c4d-3e2f-4a1b-9c8d-7e6f5a4b3c2d";
const CAMPANHA = "3f0c9a2e-1b4d-4c6e-8a7f-0d1e2f3a4b5c";
const AJUSTES: Ajustes = {
  destino: { tipo: "mensagem" },
  deepLink: true,
  abrirWhatsappSozinho: true,
  reconhecerRetorno: true,
  horario: "",
  pixel: { navegador: true, servidor: true },
  googleAds: { conta: null, conversao: null },
  privacidadeUrl: null,
};
const grupo = (trackedLinkId: string, pixel = AJUSTES.pixel): Ajustes => ({ ...AJUSTES, destino: { tipo: "grupo", trackedLinkId }, pixel });

test("linhaDeInstalacao: o www, o w.js e o id público", () => {
  assert.equal(
    linhaDeInstalacao(ID, "https://www.girumo.com.br"),
    '<script async src="https://www.girumo.com.br/chat/w.js" data-girumo-chat="gw_abcdefgh12345678"></script>',
  );
});

test("texto para quem cuida do site: a linha inteira e os sites; sem site, pede o endereço", () => {
  const linha = linhaDeInstalacao(ID, "https://www.girumo.com.br");
  const com = textoParaQuemCuidaDoSite(linha, ["loja-exemplo.com.br", "www.loja-exemplo.com.br"]);
  assert.ok(com.includes(`\n${linha}\n`));
  assert.ok(com.includes("O chat só abre nestes endereços: loja-exemplo.com.br, www.loja-exemplo.com.br."));
  assert.ok(com.startsWith("Oi! Preciso colocar o chat da loja no site."));
  assert.ok(textoParaQuemCuidaDoSite(linha, []).includes("Me avise o endereço do site"));
  const { whatsapp, email } = linksParaMandar(com);
  assert.equal(whatsapp, `https://wa.me/?text=${encodeURIComponent(com)}`);
  assert.equal(decodeURIComponent(email.split("&body=")[1]), com);
  assert.ok(email.startsWith("mailto:?subject=Chat%20da%20loja%20no%20site&body="));
});

test("lerSiteNovo: normaliza, recusa repetido, Girumo, lixo e o 11º", () => {
  assert.deepEqual(lerSiteNovo("https://WWW.Loja-Exemplo.com.br/kits?x=1", []), { ok: true, dominio: "www.loja-exemplo.com.br" });
  assert.deepEqual(lerSiteNovo("loja-exemplo.com.br", ["loja-exemplo.com.br"]), { ok: false, erro: TEXTO_DA_INSTALACAO.siteRepetido });
  for (const lixo of ["", "não é site", "localhost", "192.168.0.1", "www.girumo.com.br", "loja-exemplo.vercel.app"]) {
    assert.deepEqual(lerSiteNovo(lixo, []), { ok: false, erro: TEXTO_DA_INSTALACAO.siteInvalido }, lixo);
  }
  const dez = Array.from({ length: 10 }, (_, i) => `s${i}.loja-exemplo.com.br`);
  assert.deepEqual(lerSiteNovo("loja-exemplo.com.br", dez), { ok: false, erro: TEXTO_DA_INSTALACAO.sitesDemais });
});

test("número da vendedora: vazio vale, guarda dígitos com 55, recusa o que não é do Brasil", () => {
  assert.deepEqual(numeroDaVendedora("  "), { ok: true, numero: "" });
  assert.deepEqual(numeroDaVendedora("(11) 90000-0000"), { ok: true, numero: "5511900000000" });
  assert.deepEqual(numeroDaVendedora("+55 11 90000-0000"), { ok: true, numero: "5511900000000" });
  assert.deepEqual(numeroDaVendedora("1190000000"), { ok: true, numero: "551190000000" });
  for (const ruim of ["123", "(05) 90000-0000", "abc"]) {
    assert.deepEqual(numeroDaVendedora(ruim), { ok: false, erro: TEXTO_DA_INSTALACAO.numeroInvalido }, ruim);
  }
  assert.equal(numeroNaTela("5511900000000"), "(11) 90000-0000");
  assert.equal(numeroNaTela("551190000000"), "(11) 9000-0000");
  assert.equal(numeroNaTela(""), "");
  assert.equal(numeroNaTela("447700900000"), "447700900000");
});

test("situação por site e do teste", () => {
  assert.equal(situacaoDoSite("2026-12-07T14:56:00.000Z", AGORA), "Conversa recebida · há 4 min");
  assert.equal(situacaoDoSite(null, AGORA), "Sem conversa ainda");
  const sites = sitesComConversa(
    ["loja-exemplo.com.br", "www.loja-exemplo.com.br", "novo.loja-exemplo.com.br"],
    [
      { dominio: "loja-exemplo.com.br", ultimaConversa: "2026-12-07T12:00:00.000Z" },
      { dominio: "www.loja-exemplo.com.br", ultimaConversa: "2026-12-07T14:56:00.000Z" },
      { dominio: "removido.loja-exemplo.com.br", ultimaConversa: "2026-12-07T14:59:00.000Z" },
    ],
  );
  assert.deepEqual(sites[2], { dominio: "novo.loja-exemplo.com.br", ultimaConversa: null });
  assert.deepEqual(situacaoDoTeste(sites, AGORA), {
    instalado: true,
    titulo: "Instalado",
    texto: "Última conversa há 4 min, em www.loja-exemplo.com.br.",
  });
  assert.deepEqual(situacaoDoTeste([{ dominio: "loja-exemplo.com.br", ultimaConversa: null }], AGORA), {
    instalado: false,
    titulo: "Ainda sem conversa",
    texto: TEXTO_DA_INSTALACAO.semConversaNoTeste,
  });
  assert.equal(situacaoDoTeste([], AGORA).instalado, false);
});

test("avisos do destino e do pixel", () => {
  const links: LinkDeCampanha[] = [{ id: LINK, campanhaId: CAMPANHA, nome: "Campanha Exemplo", mandaLeadNoLink: true }];
  assert.equal(avisoDoDestino({ ...AJUSTES, destino: { tipo: "whatsapp", numero: "" } }, links), TEXTO_DA_INSTALACAO.semNumero);
  assert.equal(avisoDoDestino({ ...AJUSTES, destino: { tipo: "whatsapp", numero: "5511900000000" } }, links), null);
  assert.equal(avisoDoDestino(grupo(""), links), TEXTO_DA_INSTALACAO.semLink);
  assert.equal(avisoDoDestino(grupo(""), []), TEXTO_DA_INSTALACAO.semLinksNaLoja);
  assert.equal(avisoDoDestino(AJUSTES, []), null);

  assert.equal(avisoDeLeadEmDobro(grupo(LINK), links), TEXTO_DA_INSTALACAO.leadEmDobro);
  assert.equal(avisoDeLeadEmDobro(grupo(LINK, { navegador: false, servidor: true }), links), TEXTO_DA_INSTALACAO.leadEmDobro);
  assert.equal(avisoDeLeadEmDobro(grupo(LINK, { navegador: false, servidor: false }), links), null);
  assert.equal(avisoDeLeadEmDobro(grupo(LINK), [{ ...links[0], mandaLeadNoLink: false }]), null);
  assert.equal(avisoDeLeadEmDobro(AJUSTES, links), null);

  const campanhas = [{ id: CAMPANHA, nome: "Campanha Exemplo" }];
  assert.equal(avisoDoPixelDoServidor(AJUSTES, CAMPANHA, campanhas), null);
  assert.equal(avisoDoPixelDoServidor(AJUSTES, null, campanhas), TEXTO_DA_INSTALACAO.escolhaACampanha);
  assert.equal(avisoDoPixelDoServidor(AJUSTES, "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b", campanhas), TEXTO_DA_INSTALACAO.campanhaSemPixel);
  assert.equal(avisoDoPixelDoServidor(AJUSTES, null, []), TEXTO_DA_INSTALACAO.semCampanhaComPixel);
  assert.equal(avisoDoPixelDoServidor({ ...AJUSTES, pixel: { navegador: true, servidor: false } }, null, []), null);
});

test("sitesPorSalvar: o que a edição tem de novo e o que tirou do salvo", () => {
  const a = "loja-exemplo.com.br";
  const b = "outra-loja-exemplo.com.br";
  assert.deepEqual(sitesPorSalvar([a], [a]), { novos: [], removidos: [] });
  assert.deepEqual(sitesPorSalvar([a], [a, b]), { novos: [b], removidos: [] });
  assert.deepEqual(sitesPorSalvar([a, b], [a]), { novos: [], removidos: [b] });
  assert.deepEqual(sitesPorSalvar([a], [b]), { novos: [b], removidos: [a] });
  assert.deepEqual(sitesPorSalvar([a], ["HTTPS://Loja-Exemplo.com.br/"]), { novos: [], removidos: [] });
  assert.deepEqual(sitesPorSalvar([], ["z.loja-exemplo.com.br", a]), { novos: ["z.loja-exemplo.com.br", a], removidos: [] });
});

test("lerContaDoGoogle: aceita os traços e guarda só os dígitos; vazio vira null", () => {
  assert.equal(lerContaDoGoogle("123-456-7890"), "1234567890");
  assert.equal(lerContaDoGoogle(" 1234567890 "), "1234567890");
  assert.equal(lerContaDoGoogle(""), null);
  assert.equal(lerContaDoGoogle("  "), null);
  assert.equal(lerContaDoGoogle("12345"), "invalida");
  assert.equal(lerContaDoGoogle("abc-def-ghij"), "invalida");
  assert.equal(contaDoGoogleNaTela("1234567890"), "123-456-7890");
  assert.equal(contaDoGoogleNaTela(null), "");
});

test("lerConversaDoGoogle: só dígitos; vazio vira null", () => {
  assert.equal(lerConversaDoGoogle("987654321"), "987654321");
  assert.equal(lerConversaDoGoogle(" 987654321 "), "987654321");
  assert.equal(lerConversaDoGoogle(""), null);
  assert.equal(lerConversaDoGoogle("98 76"), "invalida");
  assert.equal(lerConversaDoGoogle("x1"), "invalida");
});

test("avisoDoGoogleAds: campo preenchido e o outro vazio pede os dois", () => {
  const com = (conta: string | null, conversao: string | null): Ajustes => ({ ...AJUSTES, googleAds: { conta, conversao } });
  assert.equal(avisoDoGoogleAds(com(null, null)), null);
  assert.equal(avisoDoGoogleAds(com("1234567890", "987654321")), null);
  assert.equal(avisoDoGoogleAds(com("1234567890", null)), TEXTO_DA_INSTALACAO.googleAdsPelaMetade);
  assert.equal(avisoDoGoogleAds(com(null, "987654321")), TEXTO_DA_INSTALACAO.googleAdsPelaMetade);
  assert.equal(TEXTO_DA_INSTALACAO.googleAdsPelaMetade, "Preencha os dois campos para o envio funcionar.");
});
