import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mock, test } from "node:test";

import { connectStateSecret } from "@/lib/ig/segredos";
import type { CodigoDeAnuncio } from "@/lib/jornada/anuncio-codigo";
import type { MensagemParaLigar } from "@/lib/stores/jornada-whatsapp";
import { mensagem } from "@/test/aviso-whatsapp";

import { segredoDoAviso } from "./estado";
import { ligarConversa, type DepsDeLigar } from "./ligar";
import { receberAviso } from "./receber";
import type { AvisoDeConversa } from "./tipos";

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const EM = new Date("2026-12-24T12:00:00Z");
const aviso = (muda: Partial<AvisoDeConversa> = {}): AvisoDeConversa => ({
  tenantId: LOJA, direcao: "chegou", contato: "c1", telefone: "+5511900000001", em: EM, codigos: [], anuncio: null, ...muda,
});
const doCodigo = (muda: Partial<CodigoDeAnuncio> = {}): CodigoDeAnuncio => ({
  code: "4N7C1", platform: "meta", campaign: "Natal", adset: null, ad: "Vídeo", ad_id: null, message: null, created_at: "", archived_at: null, ...muda,
});

function deps(muda: Partial<DepsDeLigar> = {}) {
  const ligadas: MensagemParaLigar[] = [];
  const procurados: string[] = [];
  const esperas: number[] = [];
  const d: DepsDeLigar = {
    anuncios: async () => new Map(),
    nomes: async () => null,
    visitante: async (_t, codigo) => {
      procurados.push(codigo);
      return codigo === "7K3F2" ? { visitanteId: "g", visitante: "chave-g", visitaId: "v", visita: "chave-v", pessoaId: null } : null;
    },
    ligar: async (_t, m) => {
      ligadas.push(m);
      return "telefone";
    },
    esperar: async (ms) => void esperas.push(ms),
    ...muda,
  };
  return { d, ligadas, procurados, esperas };
}

test("código de anúncio vem antes e nunca é procurado como visitante; o que sobra é", async () => {
  const x = deps({ anuncios: async () => new Map([["4N7C1", doCodigo()]]) });
  await ligarConversa(aviso({ codigos: ["4N7C1", "8M4G3", "7K3F2", "9N5H4"] }), x.d);
  assert.deepEqual(x.procurados, ["8M4G3", "7K3F2"]);
  assert.deepEqual(x.ligadas, [{
    contato: "c1", em: EM, telefone: "1100000001", clique: null, visitante: { visitante: "chave-g", visita: "chave-v" },
    anuncio: { canal: "Meta", campanha: "Natal", conjunto: null, anuncio: "Vídeo", anuncioId: null },
  }]);
});

test("código e origem do mesmo anúncio são um só; número da Meta não completa código de outra plataforma", async () => {
  const origem = { adId: "120000000000000001", clique: "ARx" };
  const daMeta = deps({ anuncios: async () => new Map([["4N7C1", doCodigo()]]) });
  await ligarConversa(aviso({ codigos: ["4N7C1"], anuncio: origem }), daMeta.d);
  assert.deepEqual([daMeta.ligadas[0].anuncio?.campanha, daMeta.ligadas[0].anuncio?.anuncioId, daMeta.ligadas[0].clique], ["Natal", origem.adId, "ARx"]);
  const doGoogle = deps({ anuncios: async () => new Map([["4N7C1", doCodigo({ platform: "google" })]]) });
  await ligarConversa(aviso({ codigos: ["4N7C1"], anuncio: origem }), doGoogle.d);
  assert.deepEqual([doGoogle.ligadas[0].anuncio?.canal, doGoogle.ligadas[0].anuncio?.anuncioId], ["Google", null]);
});

test("só origem: os nomes que a loja leu, ou só o número; clique sem anúncio não vira anúncio", async () => {
  const lido = deps({ nomes: async () => ({ campanha: "Inverno", conjunto: "Mulheres", anuncio: "Foto" }) });
  await ligarConversa(aviso({ anuncio: { adId: "1200000000", clique: null } }), lido.d);
  assert.deepEqual(lido.ligadas[0].anuncio, { canal: "Meta", campanha: "Inverno", conjunto: "Mulheres", anuncio: "Foto", anuncioId: "1200000000" });
  const novo = deps();
  await ligarConversa(aviso({ anuncio: { adId: "1200000000", clique: null } }), novo.d);
  assert.deepEqual(novo.ligadas[0].anuncio, { canal: "Meta", campanha: null, conjunto: null, anuncio: null, anuncioId: "1200000000" });
  const clique = deps();
  await ligarConversa(aviso({ anuncio: { adId: null, clique: "ARx" } }), clique.d);
  assert.deepEqual([clique.ligadas[0].anuncio, clique.ligadas[0].clique], [null, "ARx"]);
});

test("mensagem da loja não liga ninguém; telefone de enfeite e de fora do Brasil não viram chave", async () => {
  const x = deps();
  assert.equal(await ligarConversa(aviso({ direcao: "saiu", codigos: ["7K3F2"] }), x.d), null);
  assert.equal(x.ligadas.length, 0);
  for (const telefone of [null, "+5511999999999", "+14155550100"]) await ligarConversa(aviso({ telefone }), x.d);
  assert.deepEqual(x.ligadas.map((m) => m.telefone), [null, null, null]);
});

test("o banco engasgou: tenta três vezes e desiste com o erro", async () => {
  let vezes = 0;
  const volta = deps({ ligar: async () => { vezes += 1; if (vezes < 3) throw new Error("journey_talk_link: 40P01"); return "codigo"; } });
  assert.equal(await ligarConversa(aviso(), volta.d), "codigo");
  assert.deepEqual(volta.esperas, [500, 2_000]);
  await assert.rejects(ligarConversa(aviso(), deps({ ligar: async () => { throw new Error("journey_talk_link: 57014"); } }).d), /57014/);
});

test("a rota responde antes de ligar, e falhar ao ligar não muda a resposta nem escreve a mensagem", async (t) => {
  const guardado = process.env.AUTH_SECRET;
  process.env.AUTH_SECRET ??= "segredo-de-teste-com-tamanho-suficiente-000000";
  t.after(() => { if (guardado === undefined) delete process.env.AUTH_SECRET; });
  const escrito: string[] = [];
  const warn = mock.method(console, "warn", (...a: unknown[]) => void escrito.push(a.join(" ")));
  t.after(() => warn.mock.restore());
  const mandar = async (evento: "message.received" | "message.sent", ligar: () => Promise<unknown>, depois?: () => never) => {
    const corpo = JSON.stringify(mensagem(evento, "abacaxi roxo (7K3F2)", EM.toISOString()));
    const tarefas: (() => Promise<void>)[] = [];
    const r = await receberAviso(
      new Request("https://x.test", { method: "POST", body: corpo, headers: { "x-zernio-signature": createHmac("sha256", segredoDoAviso(connectStateSecret())).update(corpo).digest("hex") } }),
      { numero: async () => ({ tenantId: LOJA, id: "n1" }), contar: async () => true, ligar, depois: depois ?? ((x) => void tarefas.push(x)) },
    );
    return { status: r.status, tarefas };
  };
  let ligou = 0;
  const boa = await mandar("message.received", async () => { ligou += 1; });
  assert.deepEqual([boa.status, boa.tarefas.length, ligou], [202, 1, 0], "a resposta sai antes de ligar");
  await boa.tarefas[0]();
  assert.equal(ligou, 1);
  assert.equal((await mandar("message.sent", async () => {})).tarefas.length, 0);
  const ruim = await mandar("message.received", async () => { throw new Error("abacaxi roxo"); });
  await ruim.tarefas[0]();
  assert.equal((await mandar("message.received", async () => {}, () => { throw new Error("fora de um pedido"); })).status, 202);
  assert.equal(escrito.length, 2);
  assert.doesNotMatch(escrito.join(), /abacaxi|7K3F2|5511/);
});
