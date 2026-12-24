import assert from "node:assert/strict";
import { test } from "node:test";

import type { OrigemDaVisita, Respostas } from "../tipos";
import {
  ESPERAS_MS,
  corpoDaSessao,
  corpoDoConcluir,
  corpoDoPasso,
  criarCanal,
  lerAbertura,
  lerConclusao,
  type Resposta,
  type Rota,
  type Visita,
} from "./api";

const SESSAO = "22222222-2222-4222-8222-222222222222";
const EVENTO = "33333333-3333-4333-8333-333333333333";
const ORIGEM: OrigemDaVisita = {
  pagina: "https://loja-exemplo.com.br/kits",
  entrada: "https://loja-exemplo.com.br/?utm_source=meta",
  referrer: null,
  utm: { source: "meta", medium: null, campaign: null, content: null, term: null },
  fbclid: null,
  gclid: null,
  fbc: null,
  fbp: null,
};

function visita(teste = false): Visita {
  return { chat: "gw_0000000000000000", token: "tok", teste, origem: ORIGEM, contexto: null, site: "https://loja-exemplo.com.br", hp: () => "" };
}

const R1: Respostas = { escolhas: { p1: "loja" }, campos: { n1: "Ana" } };
const R2: Respostas = { escolhas: { p1: "loja", p2: "a1" }, campos: { n1: "Ana", w1: "(11) 90000-0000", e1: "" } };

test("sessao e passo levam só ids de campo, nunca o valor", () => {
  const s = JSON.stringify(corpoDaSessao(visita(), R2));
  const p = JSON.stringify(corpoDoPasso(SESSAO, R2, "whatsapp"));
  for (const corpo of [s, p]) {
    assert.equal(corpo.includes("Ana"), false);
    assert.equal(corpo.includes("90000"), false);
  }
  assert.deepEqual(corpoDaSessao(visita(), R2), {
    chat: "gw_0000000000000000",
    token: "tok",
    escolhas: { p1: "loja", p2: "a1" },
    campos: ["n1", "w1", "e1"],
    origem: ORIGEM,
    site: "https://loja-exemplo.com.br",
    hp: "",
  });
  assert.deepEqual(corpoDoPasso(SESSAO, R1), { sessao: SESSAO, escolhas: { p1: "loja" }, campos: ["n1"] });
});

test("sessao: contexto só quando existe; hp cortado em 200", () => {
  const v = { ...visita(), contexto: "Kit Verão", hp: () => "x".repeat(500) };
  const corpo = corpoDaSessao(v, R1) as { contexto?: string; hp: string };
  assert.equal(corpo.contexto, "Kit Verão");
  assert.equal(corpo.hp.length, 200);
  assert.equal("contexto" in corpoDaSessao(visita(), R1), false);
});

test("concluir: os valores, \"\" no campo pulado, token só no teste", () => {
  assert.deepEqual(corpoDoConcluir(SESSAO, R2, visita()), {
    sessao: SESSAO,
    escolhas: { p1: "loja", p2: "a1" },
    campos: { n1: "Ana", w1: "(11) 90000-0000", e1: "" },
  });
  assert.equal((corpoDoConcluir("teste", R2, visita(true)) as { token?: string }).token, "tok");
});

test("lerAbertura decide pelo status", () => {
  assert.deepEqual(lerAbertura({ status: 200, corpo: { sessao: SESSAO, evento: EVENTO, estado: "aberta" } }), { tipo: "ok", sessao: SESSAO });
  assert.deepEqual(lerAbertura(null), { tipo: "tentar" });
  assert.deepEqual(lerAbertura({ status: 429, corpo: { error: "outra coisa" } }), { tipo: "tentar" });
  assert.deepEqual(lerAbertura({ status: 503, corpo: null }), { tipo: "tentar" });
  assert.deepEqual(lerAbertura({ status: 401, corpo: { error: "token" } }), { tipo: "token" });
  assert.deepEqual(lerAbertura({ status: 404, corpo: { error: "chat" } }), { tipo: "falhou" });
  assert.deepEqual(lerAbertura({ status: 200, corpo: {} }), { tipo: "falhou" });
});

test("lerConclusao: qualificado com destino conferido; 422 campo; desqualificado; o resto", () => {
  const ok = lerConclusao({
    status: 200,
    corpo: {
      estado: "qualificado",
      evento: EVENTO,
      etiqueta: "quente",
      codigo: "AT-Q",
      resumo: [{ rotulo: "Pra quê", valor: "Tenho loja" }, { rotulo: 3 }],
      destino: { tipo: "whatsapp", https: "https://wa.me/5511900000000?text=Oi", deep: "whatsapp://send?phone=5511900000000&text=Oi" },
    },
  });
  assert.deepEqual(ok, {
    tipo: "qualificado",
    evento: EVENTO,
    etiqueta: "quente",
    codigo: "AT-Q",
    resumo: [{ rotulo: "Pra quê", valor: "Tenho loja" }],
    destino: { tipo: "whatsapp", https: "https://wa.me/5511900000000?text=Oi", deep: "whatsapp://send?phone=5511900000000&text=Oi" },
  });
  const torto = lerConclusao({
    status: 200,
    corpo: { estado: "qualificado", evento: EVENTO, etiqueta: null, codigo: null, resumo: [], destino: { tipo: "whatsapp", https: "javascript:alert(1)", deep: null } },
  });
  assert.equal(torto.tipo === "qualificado" && torto.destino.tipo, "mensagem");
  const semDeep = lerConclusao({
    status: 200,
    corpo: { estado: "qualificado", evento: EVENTO, etiqueta: null, codigo: null, resumo: [], destino: { tipo: "grupo", https: "https://www.girumo.com.br/r/vip?cid=1", deep: "intent://x" } },
  });
  assert.deepEqual(semDeep.tipo === "qualificado" && semDeep.destino, { tipo: "grupo", https: "https://www.girumo.com.br/r/vip?cid=1", deep: null });
  assert.deepEqual(lerConclusao({ status: 422, corpo: { error: "campo", no: "w1", motivo: "formato" } }), { tipo: "campo", no: "w1", motivo: "formato" });
  // Sem evento de propósito (`null`): a conversa segue, e nada é avisado ao site. Evento que falta continua sendo resposta torta.
  const calado = { estado: "qualificado", etiqueta: null, codigo: null, resumo: [], destino: { tipo: "mensagem" } };
  const semEvento = lerConclusao({ status: 200, corpo: { ...calado, evento: null } });
  assert.equal(semEvento.tipo === "qualificado" && semEvento.evento, "");
  assert.deepEqual(lerConclusao({ status: 200, corpo: calado }), { tipo: "falhou" });
  assert.deepEqual(lerConclusao({ status: 200, corpo: { estado: "desqualificado" } }), { tipo: "desqualificado" });
  assert.deepEqual(lerConclusao(null), { tipo: "tentar" });
  assert.deepEqual(lerConclusao({ status: 429, corpo: null }), { tipo: "tentar" });
  assert.deepEqual(lerConclusao({ status: 409, corpo: { error: "incompleto" } }), { tipo: "falhou" });
  assert.deepEqual(lerConclusao({ status: 404, corpo: { error: "sessao" } }), { tipo: "falhou" });
});

type Chamada = { rota: Rota; corpo: Record<string, unknown>; manter: boolean };

/** Servidor de mentira: responde na ordem da lista; cada resposta é liberada quando o teste quer. */
function cenario(respostas: Resposta[]) {
  const chamadas: Chamada[] = [];
  const timers: Array<{ ms: number; f: () => void }> = [];
  const guardadas: string[] = [];
  let vencido = 0;
  const canalDeps = {
    enviar: async (rota: Rota, corpo: object, manter: boolean): Promise<Resposta> => {
      chamadas.push({ rota, corpo: corpo as Record<string, unknown>, manter });
      return respostas.length ? (respostas.shift() as Resposta) : { status: 200, corpo: { estado: "aberta" } };
    },
    depois: (ms: number, f: () => void) => void timers.push({ ms, f }),
    tokenVencido: () => void vencido++,
    aoAbrirSessao: (s: string) => void guardadas.push(s),
  };
  return { chamadas, timers, guardadas, vencido: () => vencido, deps: canalDeps };
}

const espera = (): Promise<void> => new Promise((ok) => setTimeout(ok, 0));
const aberta: Resposta = { status: 200, corpo: { sessao: SESSAO, evento: EVENTO, estado: "aberta" } };

test("canal: a primeira resposta abre a sessão; as seguintes vão no passo, com keepalive", async () => {
  const c = cenario([aberta]);
  const canal = criarCanal(visita(), c.deps);
  canal.registrar(R1);
  await espera();
  canal.registrar(R2);
  await espera();
  assert.deepEqual(c.chamadas.map((x) => x.rota), ["sessao", "passo"]);
  assert.equal(c.chamadas[1].manter, true);
  assert.deepEqual(c.chamadas[1].corpo.campos, ["n1", "w1", "e1"]);
  assert.deepEqual(c.guardadas, [SESSAO]);
  assert.equal(canal.sessao(), SESSAO);
});

test("canal: duas respostas enquanto a sessão nasce viram uma sessão e um passo com o último estado", async () => {
  const c = cenario([aberta]);
  const canal = criarCanal(visita(), c.deps);
  canal.registrar(R1);
  canal.registrar(R2);
  await espera();
  await espera();
  assert.deepEqual(c.chamadas.map((x) => x.rota), ["sessao", "passo"]);
  assert.deepEqual(c.chamadas[1].corpo.escolhas, R2.escolhas);
});

test("canal: rede caiu, tenta de novo em 1 s com o estado mais novo; sessão guardada continua", async () => {
  const c = cenario([null]);
  const canal = criarCanal(visita(), c.deps, SESSAO);
  canal.registrar(R1);
  await espera();
  assert.deepEqual(c.timers.map((t) => t.ms), [ESPERAS_MS[0]]);
  canal.registrar(R2);
  await espera();
  c.timers[0].f();
  await espera();
  assert.deepEqual(c.chamadas.map((x) => x.rota), ["passo", "passo"]);
  assert.deepEqual(c.chamadas[1].corpo.escolhas, R2.escolhas);
});

test("canal: 401 na sessão chama tokenVencido e não insiste", async () => {
  const c = cenario([{ status: 401, corpo: { error: "token" } }]);
  const canal = criarCanal(visita(), c.deps);
  canal.registrar(R1);
  await espera();
  assert.equal(c.vencido(), 1);
  assert.equal(c.timers.length, 0);
  assert.equal(canal.sessao(), null);
});

test("canal: evento sai num passo próprio depois das respostas", async () => {
  const c = cenario([]);
  const canal = criarCanal(visita(), c.deps, SESSAO);
  canal.evento("whatsapp", R2);
  await espera();
  assert.deepEqual(c.chamadas.map((x) => [x.rota, x.corpo.evento]), [["passo", "whatsapp"]]);
});

test("canal: concluir sem sessão abre a sessão antes, e leva os valores", async () => {
  const c = cenario([aberta, { status: 200, corpo: { estado: "desqualificado" } }]);
  const canal = criarCanal(visita(), c.deps);
  const r = await canal.concluir(R2);
  assert.deepEqual(r, { tipo: "desqualificado" });
  assert.deepEqual(c.chamadas.map((x) => x.rota), ["sessao", "concluir"]);
  assert.deepEqual(c.chamadas[1].corpo.campos, { n1: "Ana", w1: "(11) 90000-0000", e1: "" });
  assert.equal(c.chamadas[1].corpo.sessao, SESSAO);
});

test("canal: concluir sem rede na sessão devolve 'tentar'", async () => {
  const c = cenario([null]);
  const canal = criarCanal(visita(), c.deps);
  assert.deepEqual(await canal.concluir(R2), { tipo: "tentar" });
});

test("canal: começar de novo abre outra sessão; despejar manda o que sobrou por beacon", async () => {
  const c = cenario([aberta, null]);
  const canal = criarCanal(visita(), c.deps);
  canal.registrar(R1);
  await espera();
  canal.reiniciar();
  assert.equal(canal.sessao(), null);
  canal.registrar(R1);
  await espera();
  assert.deepEqual(c.chamadas.map((x) => x.rota), ["sessao", "sessao"]);

  const d = cenario([null]);
  const outro = criarCanal(visita(), d.deps, SESSAO);
  outro.registrar(R2);
  await espera();
  const beacons: Array<[string, string]> = [];
  outro.despejar((url, corpo) => (beacons.push([url, corpo]), true));
  assert.equal(beacons.length, 1);
  assert.equal(beacons[0][0], "/api/chat/passo");
  assert.deepEqual(JSON.parse(beacons[0][1]), { sessao: SESSAO, escolhas: R2.escolhas, campos: ["n1", "w1", "e1"] });
});

test("jornada: vai no sessao e no concluir só quando a visita é medida; no passo, nunca", () => {
  const jornada = { g: "7k3f2abcdefghjkmnpqrstvwxy", s: "8m4g3abcdefghjkmnpqrstvwxy" };
  const com = { ...visita(), jornada };
  assert.deepEqual((corpoDaSessao(com, R1) as { jornada?: unknown }).jornada, jornada);
  assert.deepEqual((corpoDoConcluir(SESSAO, R2, com) as { jornada?: unknown }).jornada, jornada);
  assert.equal("jornada" in corpoDoPasso(SESSAO, R1), false);
  for (const sem of [visita(), { ...visita(), jornada: undefined }]) {
    assert.equal("jornada" in corpoDaSessao(sem, R1), false);
    assert.equal("jornada" in corpoDoConcluir(SESSAO, R2, sem), false);
  }
});

test("jornada com restrição: o objeto vai inteiro, com o `c`", () => {
  const jornada = { g: "7k3f2abcdefghjkmnpqrstvwxy", s: "8m4g3abcdefghjkmnpqrstvwxy", c: 2 as const };
  const com = { ...visita(), jornada };
  assert.deepEqual((corpoDaSessao(com, R1) as { jornada?: unknown }).jornada, jornada);
  assert.deepEqual((corpoDoConcluir(SESSAO, R2, com) as { jornada?: unknown }).jornada, jornada);
});
