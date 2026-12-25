import assert from "node:assert/strict";
import { createServer, request, type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import { buscarFoto, type DepsDeBusca } from "./buscar";

const FOTO = Buffer.alloc(3000, 9);
let tratar: (req: IncomingMessage, res: ServerResponse) => void;
let conexoes = 0;
let pedidos: { url: string; headers: IncomingHttpHeaders }[] = [];
let fechouNoServidor: Promise<void>;
const servidor = createServer((req, res) => {
  pedidos.push({ url: req.url ?? "", headers: req.headers });
  fechouNoServidor = new Promise((ok) => res.on("close", () => ok()));
  tratar(req, res);
});
servidor.on("connection", () => conexoes++);
before(() => new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", ok)));
after(() => {
  servidor.closeAllConnections();
  servidor.close();
});
beforeEach(() => {
  [conexoes, pedidos] = [0, []];
  tratar = (_req, res) => res.writeHead(200, { "content-length": String(FOTO.length) }).end(FOTO);
});

/** http puro num servidor local; a conferência de IP é trocada só onde o 127.0.0.1 precisa passar. */
const deps = (troca: Partial<DepsDeBusca> = {}): Partial<DepsDeBusca> => ({
  resolver: async () => [{ address: "127.0.0.1", family: 4 }],
  pedir: request,
  porta: (servidor.address() as AddressInfo).port,
  publico: () => true,
  ...troca,
});
const buscar = (troca: Partial<DepsDeBusca> = {}, opcoes: { tetoBytes?: number; prazoMs?: number } = {}) =>
  buscarFoto(new URL("https://loja-exemplo.com.br/fotos/a.jpg?v=2"), { tetoBytes: 10_000, ext: "jpg", prazoMs: 5_000, ...opcoes }, deps(troca));

test("foto boa: os bytes, o host da loja e nenhum cabeçalho a mais", async () => {
  const r = await buscar();
  assert.ok(r.ok && r.bytes.equals(FOTO));
  assert.equal(pedidos[0].url, "/fotos/a.jpg?v=2");
  const h = pedidos[0].headers;
  assert.equal(h.host?.split(":")[0], "loja-exemplo.com.br");
  assert.equal(h.accept, "image/jpeg, */*;q=0.1");
  assert.equal(h["accept-encoding"], "identity");
  for (const nome of ["cookie", "authorization", "user-agent", "referer"]) assert.equal(h[nome], undefined, nome);
});

test("content-length acima do teto: nada é lido", async () => {
  tratar = (_req, res) => {
    res.writeHead(200, { "content-length": "20000" });
    res.write(Buffer.alloc(10));
  };
  assert.deepEqual(await buscar(), { ok: false, erro: "grande_demais", repetir: false });
  await fechouNoServidor;
});

test("passou do teto sem content-length: a conexão é cortada", async () => {
  tratar = (_req, res) => {
    res.writeHead(200);
    const mandar = setInterval(() => res.write(Buffer.alloc(4000)), 5);
    res.on("close", () => clearInterval(mandar));
  };
  assert.deepEqual(await buscar(), { ok: false, erro: "grande_demais", repetir: false });
  await fechouNoServidor;
});

test("corpo em pedaços de 1 byte: a memória não passa do teto, e os bytes chegam certos", async (t) => {
  const corpo = Buffer.from(Array.from({ length: 200_000 }, (_, i) => i % 251));
  // Um chunk de HTTP por byte, com a escrita de verdade junta: é o que faz cada byte virar um Buffer.
  const emBytes = Buffer.concat([...corpo].map((b) => Buffer.from([0x31, 13, 10, b, 13, 10])));
  tratar = (_req, res) => {
    res.socket?.write("HTTP/1.1 200 OK\r\ntransfer-encoding: chunked\r\nconnection: close\r\n\r\n");
    res.socket?.write(emBytes);
    res.socket?.end("0\r\n\r\n");
  };
  const juntar = t.mock.method(Buffer, "concat");
  const r = await buscar({}, { tetoBytes: 300_000 });
  assert.ok(r.ok && r.bytes.equals(corpo));
  assert.ok(juntar.mock.calls.every((c) => (c.arguments[0] as readonly unknown[]).length < 1000), "guardou um Buffer por pedaço");
});

test("redirecionamento nunca é seguido", async () => {
  for (const status of [301, 302, 307]) {
    tratar = (_req, res) => res.writeHead(status, { location: "/segredo" }).end();
    assert.deepEqual(await buscar(), { ok: false, erro: "redirecionamento", repetir: false });
  }
  assert.deepEqual(pedidos.map((p) => p.url), Array(3).fill("/fotos/a.jpg?v=2"));
});

test("os outros status, com ou sem nova tentativa", async () => {
  for (const [status, repetir] of [[404, false], [403, false], [206, false], [408, true], [425, true], [429, true], [500, true], [503, true]] as const) {
    tratar = (_req, res) => res.writeHead(status).end("Loja Exemplo");
    assert.deepEqual(await buscar(), { ok: false, erro: `http_${status}`, repetir }, String(status));
  }
});

test("resposta que não acaba, ou que nem começa: demora", async () => {
  tratar = (_req, res) => {
    res.writeHead(200);
    res.write(Buffer.alloc(10));
  };
  assert.deepEqual(await buscar({}, { prazoMs: 150 }), { ok: false, erro: "demora", repetir: true });
  await fechouNoServidor;
  tratar = () => {};
  assert.deepEqual(await buscar({}, { prazoMs: 150 }), { ok: false, erro: "demora", repetir: true });
  await fechouNoServidor;
});

test("o DNS também está dentro do prazo, e a resposta atrasada não abre conexão", async () => {
  let soltar = () => {};
  const resolver = () => new Promise<{ address: string; family: number }[]>((ok) => (soltar = () => ok([{ address: "127.0.0.1", family: 4 }])));
  assert.deepEqual(await buscar({ resolver }, { prazoMs: 50 }), { ok: false, erro: "demora", repetir: true });
  soltar();
  await new Promise((ok) => setTimeout(ok, 30));
  assert.equal(conexoes, 0);
});

test("conexão que cai no meio do corpo", async () => {
  for (const cabecalhos of [{ "content-length": "5000" }, {}] as Record<string, string>[]) {
    tratar = (_req, res) => {
      res.writeHead(200, cabecalhos);
      res.write(Buffer.alloc(100), () => res.socket?.destroy());
    };
    assert.deepEqual(await buscar(), { ok: false, erro: "conexao", repetir: true });
  }
  tratar = (req) => req.socket.destroy();
  assert.deepEqual(await buscar(), { ok: false, erro: "conexao", repetir: true });
});

test("nome que aponta para dentro: nenhuma conexão", async () => {
  assert.deepEqual(await buscar({ publico: undefined }), { ok: false, erro: "host_interno", repetir: false });
  const misto = async () => [{ address: "8.8.8.8", family: 4 }, { address: "10.0.0.5", family: 4 }];
  assert.deepEqual(await buscar({ publico: undefined, resolver: misto }), { ok: false, erro: "host_interno", repetir: false });
  assert.equal(conexoes, 0);
});

test("DNS que falha ou volta vazio", async () => {
  const falha = async () => {
    throw new Error("ENOTFOUND loja-exemplo.com.br");
  };
  assert.deepEqual(await buscar({ resolver: falha }), { ok: false, erro: "dns", repetir: true });
  assert.deepEqual(await buscar({ resolver: async () => [] }), { ok: false, erro: "dns", repetir: true });
});

test("a conexão usa só os endereços conferidos, nas duas formas do lookup", async () => {
  for (const all of [true, false]) {
    let visto: unknown;
    const pedir = ((opcoes: Parameters<typeof request>[0], aoResponder: (r: IncomingMessage) => void) => {
      const { lookup, host } = opcoes as unknown as { lookup: (h: string, o: object, cb: (...a: unknown[]) => void) => void; host?: string; hostname?: string };
      lookup(host ?? "", { all }, (...a) => (visto = a));
      return request(opcoes as object, aoResponder);
    }) as DepsDeBusca["pedir"];
    assert.ok((await buscar({ pedir })).ok);
    assert.deepEqual(visto, all ? [null, [{ address: "127.0.0.1", family: 4 }]] : [null, "127.0.0.1", 4]);
  }
});
