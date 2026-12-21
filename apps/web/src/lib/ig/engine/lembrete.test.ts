import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import type { FlowDef, MessageNode } from "@/lib/ig/flow/types";
import { createFakeTransport } from "@/lib/ig/transport/fake";
import { ZernioError } from "@/lib/ig/transport/types";
import type { DestinoDoLembrete, RunComLembrete } from "@/lib/stores/ig-runs";
import { criarConversasFalsas } from "./conversas-falsas";
import { horaDeLembrar, lembrar, lembrarVencidos, type AmbienteDoLembrete } from "./lembrete";

const AGORA = new Date("2026-12-15T17:00:00Z");
const antes = (min: number) => new Date(AGORA.getTime() - min * 60_000).toISOString();
const pergunta: MessageNode = { id: "q", type: "message", text: "A roupa é pra quê?", button: null, wait: { minutes: 1380 }, buttons: [{ label: "Quero começar", action: { kind: "goto" } }], reminder: { minutes: 120, text: "Ainda quer o kit certo?" } };
const fluxo = (no: MessageNode = pergunta): FlowDef => ({ v: 1, nodes: [{ id: "g", type: "trigger", on: "dm", keywords: ["kit"], postId: null, publicReply: null, storyReplies: false }, no], edges: [{ from: "g", out: "next", to: "q" }] });
const run = { id: "run-1", tenant_id: "loja-a", ig_account_id: "a1", flow_id: "f", node_id: "q", ig_user_id: "u1", ref: "ref-1", status: "active", waiting: "reply", updated_at: antes(0), remind_at: antes(1), wake_at: antes(-1000) } as RunComLembrete;

const dela = { id: "m1", direction: "incoming" as const, createdAt: antes(121), message: "oi", attachments: [] };
const doRobo = { id: "r1", direction: "outgoing" as const, createdAt: antes(120), message: "A roupa é pra quê?", attachments: [] };

function montar(o: { mensagens?: () => Promise<Array<typeof dela | typeof doRobo>>; no?: MessageNode | null; conversa?: Record<string, unknown>; conta?: Partial<{ id: string; status: string }>; liberada?: boolean; levou?: boolean; idsDoRobo?: string[]; erro?: ZernioError; jaClicou?: boolean } = {}) {
  const { transport, chamadas } = createFakeTransport({ falhar: o.erro ? { sendMessage: o.erro } : undefined });
  const indice = criarConversasFalsas({ inicial: { ig_user_id: "u1", ...(o.conversa ?? {}) } });
  const levados: Array<[string, DestinoDoLembrete]> = [];
  const amb: AmbienteDoLembrete = {
    transport,
    now: () => AGORA,
    lojaLiberada: async () => o.liberada ?? true,
    fluxosNoAr: async () => (o.no === null ? [] : [{ id: "f", version: 2, published: fluxo(o.no) }]),
    link: async (_t, slug, ref) => `https://app/r/${slug}?ig=${ref}`,
    conversas: indice.conversas,
    conta: async () => ({ id: "a1", status: "active", provider_account_id: "z1", ...o.conta }) as never,
    mensagens: o.mensagens ?? (async () => [dela, doRobo]),
    mensagensDoRobo: async () => new Set(o.idsDoRobo ?? ["r1"]),
    jaClicou: async () => o.jaClicou ?? false,
    reivindicar: async (r, destino) => { levados.push([r.id, destino]); return o.levou ?? true; },
  };
  return { amb, chamadas, levados, indice };
}

const erros: unknown[][] = [];
beforeEach(() => { erros.length = 0; console.error = (...l: unknown[]) => { erros.push(l); }; });

test("quem não respondeu recebe o lembrete uma vez, com os mesmos botões, e o envio fica registrado sem texto", async () => {
  const a = montar();
  assert.equal(await lembrar(run, a.amb), "enviado");
  assert.deepEqual(a.levados, [["run-1", { enviar: true }]]);
  assert.equal(a.chamadas.length, 1);
  const envio = a.chamadas[0].args as { message: string; buttons: unknown; idempotencyKey: string; conversationId: string; accountId: string };
  assert.deepEqual([envio.message, envio.idempotencyKey, envio.conversationId, envio.accountId], ["Ainda quer o kit certo?", "run-1:q:lembrete", "conv-1", "z1"]);
  assert.deepEqual(envio.buttons, [{ type: "postback", title: "Quero começar", payload: "run-1:q:b0" }], "o toque no lembrete vale como o da pergunta");
  assert.deepEqual(a.indice.eventos.map((e) => [e.kind, e.detail, e.runId]), [["bot_message", "reminder", "run-1"]]);
});

test("ela respondeu ou outra execução levou entre a conferência e o envio: nada sai", async () => {
  const a = montar({ levou: false });
  assert.equal(await lembrar(run, a.amb), "desistiu");
  assert.equal(a.chamadas.length, 0);
});

test("não lembra quando ela já escreveu de novo, quando a loja falou, nem fora da janela de 24 h", async () => {
  const casos: Array<[string, Parameters<typeof montar>[0]]> = [
    ["escreveu depois da pergunta", { mensagens: async () => [dela, doRobo, { ...dela, id: "m2", createdAt: antes(60) }] }],
    ["loja escreveu pelo app", { mensagens: async () => [dela, doRobo, { ...doRobo, id: "loja", createdAt: antes(30), message: "Oi, posso ajudar?" }] }],
    ["última mensagem dela há 24 h", { mensagens: async () => [{ ...dela, createdAt: antes(24 * 60) }, doRobo] }],
    ["pergunta que não aparece na conversa", { mensagens: async () => [dela], idsDoRobo: [] }],
    ["nunca escreveu (só comentou)", { mensagens: async () => [doRobo] }],
    ["conversa aguardando a loja", { conversa: { status: "waiting" } }],
    ["robô pausado", { conversa: { bot_paused_until: antes(-60) } }],
    ["fluxo fora do ar", { no: null }],
    ["lembrete tirado do bloco", { no: { ...pergunta, reminder: null } }],
    ["conta trocada", { conta: { id: "outra" } }],
    ["conta desconectada", { conta: { status: "disconnected" } }],
    ["loja sem Instagram", { liberada: false }],
  ];
  for (const [nome, o] of casos) {
    const a = montar(o);
    assert.equal(await lembrar(run, a.amb), "desistiu", nome);
    assert.equal(a.chamadas.length, 0, nome);
    assert.deepEqual(a.levados, [["run-1", { enviar: false, voltaEm: null }]], `${nome}: sai da fila sem contar como lembrado`);
  }
});

test("vídeo que o robô mandou não é a loja falando; o mesmo vídeo sem registro é", async () => {
  const video = { ...doRobo, id: "v1", message: null as unknown as string, attachments: [{ type: "video" }] as never[] };
  assert.equal(await lembrar(run, montar({ mensagens: async () => [dela, video, doRobo], idsDoRobo: ["r1", "v1"] }).amb), "enviado");
  assert.equal(await lembrar(run, montar({ mensagens: async () => [dela, { ...video, createdAt: antes(90) }, doRobo] }).amb), "desistiu");
});

test("run gravado depois de ela responder (Zernio lenta) não engana: vale a hora da pergunta na conversa", async () => {
  const a = montar({ mensagens: async () => [dela, doRobo, { ...dela, id: "m2", createdAt: antes(119) }], idsDoRobo: [] });
  assert.equal(await lembrar({ ...run, updated_at: antes(100) }, a.amb), "desistiu");
  assert.equal(a.chamadas.length, 0);
});

test("perto do fim da espera não lembra: o toque dela chegaria tarde", async () => {
  const a = montar();
  assert.equal(await lembrar({ ...run, wake_at: antes(-29) }, a.amb), "desistiu");
  assert.equal(a.chamadas.length, 0);
});

test("Zernio fora na leitura: vai para trás na fila; recusa que se repete desiste; no envio é uma tentativa só, sem dado da pessoa no log", async () => {
  const fora = montar({ mensagens: async () => { throw new Error("segredo"); } });
  assert.equal(await lembrar(run, fora.amb), "adiado");
  assert.deepEqual(fora.levados, [["run-1", { enviar: false, voltaEm: antes(-15) }]]);
  const recusa = montar({ mensagens: async () => { throw new ZernioError(403, "permission_error", "forbidden", null, "segredo"); } });
  assert.equal(await lembrar(run, recusa.amb), "desistiu");
  assert.deepEqual(recusa.levados, [["run-1", { enviar: false, voltaEm: null }]]);
  const cai = montar({ erro: new ZernioError(0, "network_error", "network_error", null, "segredo") });
  assert.equal(await lembrar(run, cai.amb), "falhou");
  assert.equal(cai.chamadas.length, 1);
  assert.equal(JSON.stringify(erros).includes("segredo"), false);
});

test("o lote soma os desfechos, o erro de uma loja não para as outras, e o prazo corta o resto", async () => {
  const a = montar();
  const { fluxosNoAr } = a.amb;
  a.amb.fluxosNoAr = async (t) => { if (t === "loja-quebrada") throw new Error("banco"); return fluxosNoAr(t); };
  const seis = [{ ...run, id: "x", tenant_id: "loja-quebrada" }, ...Array.from({ length: 5 }, (_, i) => ({ ...run, id: `r${i}` }))];
  assert.deepEqual(await lembrarVencidos(seis, a.amb, 1_000, () => 0), { enviado: 5, desistiu: 0, adiado: 1, falhou: 0 });
  assert.deepEqual(a.levados.find(([id]) => id === "x"), ["x", { enviar: false, voltaEm: antes(-15) }], "a loja com problema sai da frente");
  const noite = montar();
  noite.amb.now = () => new Date("2026-12-15T21:30:00-03:00");
  assert.equal((await lembrarVencidos(seis, noite.amb, 1_000, () => 0)).enviado, 0, "deu 21h no meio da execução");
  let t = 0;
  const b = montar();
  assert.equal((await lembrarVencidos(seis.slice(1).concat(seis.slice(1)), b.amb, 1_000, () => (t += 600))).enviado, 5, "o segundo lote não começa depois do prazo");
});

test("das 21h às 8h de Brasília ninguém é lembrado", () => {
  const brasilia = (hhmm: string) => horaDeLembrar(new Date(`2026-12-15T${hhmm}:00-03:00`));
  assert.deepEqual(["07:59", "08:00", "20:59", "21:00", "00:30"].map(brasilia), [false, true, true, false, false]);
});

const kit: MessageNode = { id: "q", type: "message", text: "Seu kit está pronto!", button: null, wait: null, buttons: [{ label: "Entrar no grupo VIP", action: { kind: "group", campaignSlug: "vip" } }], reminder: { minutes: 120, text: "Ainda não entrou no grupo?" } };
const terminado = { ...run, status: "done", waiting: null, wake_at: null, finished_at: antes(119) } as RunComLembrete;

test("quem recebeu o link do grupo e não clicou recebe o lembrete, com o botão do grupo e o mesmo código", async () => {
  const a = montar({ no: kit });
  assert.equal(await lembrar(terminado, a.amb), "enviado");
  assert.deepEqual(a.levados, [["run-1", { enviar: true }]]);
  const envio = a.chamadas[0].args as { message: string; buttons: unknown };
  assert.equal(envio.message, "Ainda não entrou no grupo?");
  assert.deepEqual(envio.buttons, [{ type: "url", title: "Entrar no grupo VIP", url: "https://app/r/vip?ig=ref-1" }], "o clique no lembrete conta no mesmo atendimento");
});

test("não cobra o clique de quem já clicou antes, voltou a escrever, ou quando o bloco mudou", async () => {
  const casos: Array<[string, Parameters<typeof montar>[0]]> = [
    ["já clicou em outro atendimento", { no: kit, jaClicou: true }],
    ["escreveu de novo e o robô já respondeu", { no: kit, mensagens: async () => [dela, doRobo, { ...dela, id: "m2", createdAt: antes(60) }, { ...doRobo, createdAt: antes(59) }] }],
    ["loja escreveu", { no: kit, mensagens: async () => [dela, doRobo, { ...doRobo, id: "loja", createdAt: antes(30), message: "Oi, posso ajudar?" }] }],
    ["última mensagem dela há 24 h", { no: kit, mensagens: async () => [{ ...dela, createdAt: antes(24 * 60) }, doRobo] }],
    ["o bloco virou pergunta", {}],
    ["tiraram o botão do grupo", { no: { ...kit, buttons: [{ label: "Site", action: { kind: "url", url: "https://loja.test" } }] } }],
    ["lembrete desligado", { no: { ...kit, reminder: null } }],
  ];
  for (const [nome, o] of casos) {
    const a = montar(o);
    assert.equal(await lembrar(terminado, a.amb), "desistiu", nome);
    assert.equal(a.chamadas.length, 0, nome);
    assert.deepEqual(a.levados, [["run-1", { enviar: false, voltaEm: null }]], nome);
  }
  const virouLink = montar({ no: kit });
  assert.equal(await lembrar(run, virouLink.amb), "desistiu", "esperava resposta e o bloco virou só link");
});
