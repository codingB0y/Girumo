import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import test, { type TestContext } from "node:test";

import {
  createEvolutionSender,
  EvolutionSendError,
  INSTANCE_CALL_TIMEOUT_MS,
  RESTART_COOLDOWN_MS,
  SEND_TIMEOUT_MS,
  STUCK_AFTER_MS,
} from "./evolution-sender.js";

type Captured = { url: string; init: RequestInit };

function fakeFetch(response: Response, captured?: Captured[]) {
  return async (url: string, init: RequestInit): Promise<Response> => {
    captured?.push({ url, init });
    return response;
  };
}

function ok(): Response {
  return new Response(JSON.stringify({ key: { id: "abc" } }), { status: 201 });
}

test("sendText: POST /message/sendText/{instance} com { number, text } e apikey", async () => {
  const captured: Captured[] = [];
  const sender = createEvolutionSender({
    baseUrl: "https://wa.example.com/",
    apiKey: "secret-key",
    fetchImpl: fakeFetch(ok(), captured),
  });

  await sender.sendText("gr_abc", "5511999990002", "olá");

  assert.equal(captured.length, 1);
  assert.equal(captured[0].url, "https://wa.example.com/message/sendText/gr_abc");
  assert.equal(captured[0].init.method, "POST");
  const headers = captured[0].init.headers as Record<string, string>;
  assert.equal(headers.apikey, "secret-key");
  assert.deepEqual(JSON.parse(captured[0].init.body as string), { number: "5511999990002", text: "olá" });
});

test("sendText: baseUrl sem barra final também funciona (encodeURIComponent no instanceName)", async () => {
  const captured: Captured[] = [];
  const sender = createEvolutionSender({
    baseUrl: "https://wa.example.com",
    apiKey: "k",
    fetchImpl: fakeFetch(ok(), captured),
  });
  await sender.sendText("gr a/b", "551199", "x");
  assert.equal(captured[0].url, "https://wa.example.com/message/sendText/gr%20a%2Fb");
});

test("sendText: HTTP não-ok vira EvolutionSendError com o status", async () => {
  const sender = createEvolutionSender({
    baseUrl: "https://wa.example.com",
    apiKey: "k",
    fetchImpl: fakeFetch(new Response("bad number", { status: 400 })),
  });
  await assert.rejects(
    () => sender.sendText("gr_abc", "x", "y"),
    (err: unknown) => err instanceof EvolutionSendError && err.status === 400,
  );
});

test("sendText: erro de rede vira EvolutionSendError status 0", async () => {
  const sender = createEvolutionSender({
    baseUrl: "https://wa.example.com",
    apiKey: "k",
    fetchImpl: async () => {
      throw new Error("boom");
    },
  });
  await assert.rejects(
    () => sender.sendText("gr_abc", "x", "y"),
    (err: unknown) => err instanceof EvolutionSendError && err.status === 0,
  );
});

test("sendMedia: documento leva fileName e mimetype pra Evolution", async () => {
  const captured: Captured[] = [];
  const sender = createEvolutionSender({
    baseUrl: "https://wa.example.com",
    apiKey: "k",
    fetchImpl: fakeFetch(ok(), captured),
  });

  await sender.sendMedia("gr_abc", "12036@g.us", {
    media: "https://signed.example/c.pdf",
    mediatype: "document",
    caption: "Catálogo",
    fileName: "Catalogo.pdf",
    mimetype: "application/pdf",
  });

  assert.equal(captured[0].url, "https://wa.example.com/message/sendMedia/gr_abc");
  assert.deepEqual(JSON.parse(captured[0].init.body as string), {
    number: "12036@g.us",
    mediatype: "document",
    media: "https://signed.example/c.pdf",
    caption: "Catálogo",
    fileName: "Catalogo.pdf",
    mimetype: "application/pdf",
  });
});

test("sendAudio: POST /message/sendWhatsAppAudio/{instance} com encoding pra sair como nota de voz", async () => {
  const captured: Captured[] = [];
  const sender = createEvolutionSender({
    baseUrl: "https://wa.example.com",
    apiKey: "k",
    fetchImpl: fakeFetch(ok(), captured),
  });

  await sender.sendAudio("gr_abc", "12036@g.us", { audio: "https://signed.example/a.mp3" });

  assert.equal(captured[0].url, "https://wa.example.com/message/sendWhatsAppAudio/gr_abc");
  assert.deepEqual(JSON.parse(captured[0].init.body as string), {
    number: "12036@g.us",
    audio: "https://signed.example/a.mp3",
    encoding: true,
  });
});

// --- saiu ou não saiu? (só quem tem certeza de que não saiu pode tentar de novo) ---

/** Servidor local de verdade: o nome do erro de uma conexão que cai é o do Node, não um inventado aqui. */
async function withServer(
  handler: http.RequestListener,
  run: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const server = http.createServer(handler);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  try {
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
}

async function sendErrorOf(config: Partial<Parameters<typeof createEvolutionSender>[0]>): Promise<EvolutionSendError> {
  const sender = createEvolutionSender({ baseUrl: "http://127.0.0.1:1", apiKey: "k", ...config });
  try {
    await sender.sendMedia("gr_abc", "12036@g.us", { media: "https://signed.example/v.mp4", mediatype: "video" });
  } catch (err) {
    assert.ok(err instanceof EvolutionSendError);
    return err;
  }
  throw new Error("o envio deveria ter falhado");
}

test("a Evolution não respondeu no prazo: sem confirmação, pode ter saído", async () => {
  await withServer(
    () => {}, // recebe o pedido e nunca responde
    async (baseUrl) => {
      const err = await sendErrorOf({ baseUrl, timeoutMs: 50 });
      assert.equal(err.status, 0);
      assert.equal(err.unconfirmed, true);
      assert.match(err.message, /TimeoutError/);
    },
  );
});

test("a conexão caiu depois de a Evolution receber o pedido: sem confirmação", async () => {
  await withServer(
    (req) => req.resume().on("end", () => req.socket.destroy()),
    async (baseUrl) => {
      const err = await sendErrorOf({ baseUrl });
      assert.equal(err.status, 0);
      assert.equal(err.unconfirmed, true);
    },
  );
});

test("a Evolution nem estava no ar (porta fechada, nome que não resolve): não saiu, dá para tentar de novo", async () => {
  let closedUrl = "";
  await withServer(() => {}, async (baseUrl) => {
    closedUrl = baseUrl;
  });
  const refused = await sendErrorOf({ baseUrl: closedUrl });
  assert.equal(refused.unconfirmed, false);
  assert.match(refused.message, /ECONNREFUSED/);

  const noDns = await sendErrorOf({ baseUrl: "http://evolution.invalid" });
  assert.equal(noDns.unconfirmed, false);
});

/** Resposta de erro que chega depois de `ms` (relógio falso: o teste não espera de verdade). */
function respondsAfter(t: TestContext, ms: number, status: number): () => Promise<Response> {
  return async () => {
    t.mock.timers.setTime(Date.now() + ms);
    return new Response("boom", { status });
  };
}

test("a Evolution respondeu com erro, na hora ou depois de um minuto: não saiu, dá para tentar de novo", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 0 });
  for (const status of [400, 429, 500]) {
    for (const ms of [40, 60_000]) {
      const err = await sendErrorOf({ fetchImpl: respondsAfter(t, ms, status) });
      assert.equal(err.status, status);
      assert.equal(err.unconfirmed, false, `${status} depois de ${ms} ms`);
    }
  }
});

test("a Evolution mandou e não conseguiu gravar no banco dela: pode ter saído; banco fora antes de mandar, não", async () => {
  // Os dois corpos são da v2.3.7 com o banco derrubado de propósito, depois e antes de o post sair.
  const depois =
    '{"status":400,"error":"Bad Request","response":{"message":["PrismaClientKnownRequestError: \\nInvalid `this.prismaRepository.contact.findMany()` invocation in"]}}';
  const antes =
    '{"status":500,"error":"Internal Server Error","response":{"message":"\\nInvalid `this.prismaRepository.contact.findMany()` invocation in"}}';
  assert.equal((await sendErrorOf({ fetchImpl: fakeFetch(new Response(depois, { status: 400 })) })).unconfirmed, true);
  assert.equal((await sendErrorOf({ fetchImpl: fakeFetch(new Response(antes, { status: 500 })) })).unconfirmed, false);
});

test("502/504 do gateway: na hora é a Evolution reiniciando (tenta de novo); depois de segundos, ela caiu no meio", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 0 });
  for (const status of [502, 504]) {
    assert.equal((await sendErrorOf({ fetchImpl: respondsAfter(t, 40, status) })).unconfirmed, false, `${status} na hora`);
    assert.equal((await sendErrorOf({ fetchImpl: respondsAfter(t, 9_300, status) })).unconfirmed, true, `${status} tarde`);
  }
});

test("os prazos: depois de religar, o envio preso tem os 60 s do Baileys para voltar, e tudo cabe nos 2 min do lease", async (t) => {
  assert.ok(STUCK_AFTER_MS + 60_000 < SEND_TIMEOUT_MS);
  assert.ok(SEND_TIMEOUT_MS <= 110_000);
  const prazo = t.mock.method(AbortSignal, "timeout");
  const alarme = t.mock.method(globalThis, "setTimeout");
  await sendErrorOf({ fetchImpl: fakeFetch(new Response("boom", { status: 500 })) });
  assert.deepEqual(prazo.mock.calls.map((c) => c.arguments), [[SEND_TIMEOUT_MS]]);
  assert.deepEqual(alarme.mock.calls.map((c) => c.arguments[1]), [STUCK_AFTER_MS]);
});

test("os prazos: conferir o post preso e mandar de novo também cabe nos 2 min do lease", async (t) => {
  const prazo = t.mock.method(AbortSignal, "timeout");
  const sender = createEvolutionSender({
    baseUrl: "https://wa.example.com",
    apiKey: "k",
    fetchImpl: fakeFetch(new Response('{"messages":{"records":[]}}')),
  });
  await sender.lastFromUs("gr_abc", "12036@g.us");
  assert.deepEqual(prazo.mock.calls.map((c) => c.arguments), [[INSTANCE_CALL_TIMEOUT_MS]]);
  assert.ok(INSTANCE_CALL_TIMEOUT_MS + SEND_TIMEOUT_MS < 120_000);
});

// --- número travado: a Evolution diz `open` e o envio não volta ---

/**
 * Evolution com a conexão travada, como a v2.3.7 inteira se comportou no laboratório de 28/12/2026: o envio
 * fica sem resposta até religarem o número, e aí volta 400 "Connection Closed" (ou não volta mais, quando o que
 * travou foi o download da sincronização). As recusas também são as dela: status 200, com `null` quando o banco
 * não responde e `error: true` quando não deu para religar.
 */
async function withStuckEvolution(
  evolution: { state: string; databaseDown?: boolean; refusesRestart?: boolean; afterRestart?: "never" | "cut" },
  run: (baseUrl: string, calls: string[]) => Promise<void>,
): Promise<void> {
  const calls: string[] = [];
  const waiting: http.ServerResponse[] = [];
  await withServer(
    (req, res) => {
      req.resume();
      calls.push(`${req.method} ${req.url} ${req.headers.apikey}`);
      if (req.url!.startsWith("/message/")) return void waiting.push(res);
      const reply = (body: unknown) => res.writeHead(200).end(JSON.stringify(body));
      if (req.url!.startsWith("/settings/find/")) return void reply(evolution.databaseDown ? null : { groupsIgnore: false });
      if (req.url!.startsWith("/instance/connectionState/")) return void reply({ instance: { state: evolution.state } });
      if (evolution.refusesRestart) return void reply({ error: true, message: "Error: boom" });
      reply({ instance: { state: "open" } });
      if (evolution.afterRestart === "never") return;
      for (const stuck of waiting.splice(0)) {
        if (evolution.afterRestart === "cut") setTimeout(() => stuck.destroy(), 20);
        else stuck.writeHead(400).end('{"message":["Error: Connection Closed"]}');
      }
    },
    (baseUrl) => run(baseUrl, calls),
  );
}

const SEND = "POST /message/sendMedia/gr_abc k";
const STATE = "GET /instance/connectionState/gr_abc k";
const DATABASE = "GET /settings/find/gr_abc k";
const RESTART = "POST /instance/restart/gr_abc k";

test("envio calado com o número `open`: religa sem largar o envio, e o preso volta como erro que dá para repetir", async () => {
  await withStuckEvolution({ state: "open" }, async (baseUrl, calls) => {
    const err = await sendErrorOf({ baseUrl, stuckAfterMs: 20, timeoutMs: 5_000 });
    assert.deepEqual(calls, [SEND, STATE, DATABASE, RESTART]);
    assert.equal(err.status, 400);
    assert.equal(err.unconfirmed, false);
    assert.equal(err.stuck, false);
  });
});

test("religou e o envio não voltou mais: ficou preso na conexão morta", async () => {
  await withStuckEvolution({ state: "open", afterRestart: "never" }, async (baseUrl, calls) => {
    const err = await sendErrorOf({ baseUrl, stuckAfterMs: 20, timeoutMs: 200 });
    assert.deepEqual(calls, [SEND, STATE, DATABASE, RESTART]);
    assert.equal(err.unconfirmed, true);
    assert.equal(err.stuck, true);
  });
});

test("religou e a conexão com a Evolution foi cortada: não é post preso, ela pode ter caído logo depois de mandar", async () => {
  await withStuckEvolution({ state: "open", afterRestart: "cut" }, async (baseUrl) => {
    const err = await sendErrorOf({ baseUrl, stuckAfterMs: 20, timeoutMs: 5_000 });
    assert.equal(err.unconfirmed, true);
    assert.equal(err.stuck, false);
  });
});

test("número que já está religando, ou esperando o QR Code: não mexe", async () => {
  for (const state of ["connecting", "close"]) {
    await withStuckEvolution({ state }, async (baseUrl, calls) => {
      const err = await sendErrorOf({ baseUrl, stuckAfterMs: 20, timeoutMs: 200 });
      assert.deepEqual(calls, [SEND, STATE], state);
      assert.equal(err.unconfirmed, true);
      assert.equal(err.stuck, false);
    });
  }
});

test("banco da Evolution fora: não religa, porque ela perderia a reconexão e o número ficaria morto", async () => {
  await withStuckEvolution({ state: "open", databaseDown: true }, async (baseUrl, calls) => {
    const err = await sendErrorOf({ baseUrl, stuckAfterMs: 20, timeoutMs: 200 });
    assert.deepEqual(calls, [SEND, STATE, DATABASE]);
    assert.equal(err.unconfirmed, true);
    assert.equal(err.stuck, false);
  });
});

test("envio que responde a tempo não pergunta nem religa nada", async () => {
  const calls: string[] = [];
  await withServer(
    (req, res) => {
      calls.push(req.url!);
      req.resume();
      res.writeHead(201).end("{}");
    },
    async (baseUrl) => {
      const sender = createEvolutionSender({ baseUrl, apiKey: "k", stuckAfterMs: 50 });
      await sender.sendText("gr_abc", "12036@g.us", "oi");
      await new Promise((r) => setTimeout(r, 120));
      assert.deepEqual(calls, ["/message/sendText/gr_abc"]);
    },
  );
});

test("depois de religar, só religa de novo passado o intervalo; cada número conta o seu, e tentativa que não religou não conta", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  const evolution = { state: "connecting", databaseDown: true };
  await withStuckEvolution(evolution, async (baseUrl, calls) => {
    const sender = createEvolutionSender({ baseUrl, apiKey: "k", stuckAfterMs: 20, timeoutMs: 200 });
    const restarts = async (instanceName: string) => {
      calls.length = 0;
      await assert.rejects(() => sender.sendText(instanceName, "12036@g.us", "oi"));
      return calls.filter((c) => c.includes("/restart/")).length;
    };
    assert.equal(await restarts("gr_abc"), 0);
    evolution.state = "open";
    assert.equal(await restarts("gr_abc"), 0);
    evolution.databaseDown = false;
    assert.equal(await restarts("gr_abc"), 1);
    assert.equal(await restarts("gr_abc"), 0);
    assert.equal(await restarts("gr_outro"), 1);
    t.mock.timers.setTime(1_000 + RESTART_COOLDOWN_MS);
    assert.equal(await restarts("gr_abc"), 1);
  });
});

test("a Evolution recusou religar: o envio segue sem confirmação, e o log não diz que religou", async (t) => {
  const logged = t.mock.method(console, "log", () => {});
  await withStuckEvolution({ state: "open", refusesRestart: true }, async (baseUrl, calls) => {
    const err = await sendErrorOf({ baseUrl, stuckAfterMs: 20, timeoutMs: 200 });
    assert.deepEqual(calls, [SEND, STATE, DATABASE, RESTART]);
    assert.equal(err.unconfirmed, true);
    assert.equal(err.stuck, false);
  });
  assert.deepEqual(logged.mock.calls.map((c) => JSON.parse(String(c.arguments[0])).msg), ["não deu para religar o número"]);
});

test("dentro do intervalo de religar, o próximo envio sem resposta não é dado como preso: ninguém trocou a conexão dele", async () => {
  await withStuckEvolution({ state: "open", afterRestart: "never" }, async (baseUrl) => {
    const sender = createEvolutionSender({ baseUrl, apiKey: "k", stuckAfterMs: 20, timeoutMs: 200 });
    const stuck = async () => {
      const err: unknown = await sender.sendText("gr_abc", "12036@g.us", "oi").catch((e: unknown) => e);
      assert.ok(err instanceof EvolutionSendError);
      return err.stuck;
    };
    assert.equal(await stuck(), true);
    assert.equal(await stuck(), false);
  });
});

// --- registro da Evolution: o que ela já mandou no grupo ---

test("lastFromUs: pede a última mensagem nossa no grupo e devolve a hora em ms", async () => {
  const captured: Captured[] = [];
  // Corpo da v2.3.7, com os campos que não usamos cortados.
  const body = {
    messages: {
      total: 2,
      pages: 2,
      currentPage: 1,
      records: [{ key: { id: "3EB0", fromMe: true, remoteJid: "12036@g.us" }, messageTimestamp: 1_798_552_711 }],
    },
  };
  const sender = createEvolutionSender({
    baseUrl: "https://wa.example.com",
    apiKey: "k",
    fetchImpl: fakeFetch(new Response(JSON.stringify(body)), captured),
  });

  assert.equal(await sender.lastFromUs("gr_abc", "12036@g.us"), 1_798_552_711_000);
  assert.equal(captured[0].url, "https://wa.example.com/chat/findMessages/gr_abc");
  assert.equal(captured[0].init.method, "POST");
  assert.deepEqual(captured[0].init.headers, { apikey: "k", "Content-Type": "application/json" });
  assert.deepEqual(JSON.parse(captured[0].init.body as string), {
    where: { key: { remoteJid: "12036@g.us", fromMe: true } },
    offset: 1,
  });
});

test("lastFromUs: grupo sem registro nosso devolve null; Evolution que recusa ou responde outra coisa lança", async () => {
  const ask = (response: Response) =>
    createEvolutionSender({ baseUrl: "https://wa.example.com", apiKey: "k", fetchImpl: fakeFetch(response) }).lastFromUs(
      "gr_abc",
      "12036@g.us",
    );
  assert.equal(await ask(new Response('{"messages":{"total":0,"pages":0,"currentPage":1,"records":[]}}')), null);
  await assert.rejects(ask(new Response("{}")), /sem registro/);
  await assert.rejects(ask(new Response("null")), /recusado \(200\)/);
  await assert.rejects(ask(new Response("boom", { status: 500 })), /recusado \(500\)/);
});
