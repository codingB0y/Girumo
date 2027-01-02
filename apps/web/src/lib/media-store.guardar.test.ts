import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

import { arquivoExiste, encodeMediaId, fotoJaGuardada, guardarFotoDoSite } from "@/lib/media-store";
import { caminhoDaMidia } from "@/lib/media-mime";

const LOJA = "aaaaaaaa-0000-4000-8000-000000000001";
const ARQUIVO = "bbbbbbbb-0000-4000-8000-000000000001";
const CAMINHO = `${LOJA}/media/${ARQUIVO}.jpg`;
const FOTO = Buffer.from("foto da Loja Exemplo");

let objetos = new Map<string, Buffer>();
let linhas: Record<string, unknown>[] = [];
let chamadas: string[] = [];
/** O que o falso faz com o INSERT: grava, falha, ou falha porque outra rodada gravou antes. */
let aoInserir: "grava" | "falha" | "outra_gravou" = "grava";
let leituraCai = false;
let envioCai = false;

/** PostgREST e Storage de mentira: só a tabela `uploads` e um bucket. */
const servidor = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  const partes: Buffer[] = [];
  req.on("data", (p: Buffer) => partes.push(p)).on("end", () => {
    const corpo = Buffer.concat(partes);
    const responder = (status: number, dados: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(dados));
    if (url.pathname === "/rest/v1/uploads") {
      chamadas.push(`${req.method} uploads`);
      if (req.method === "GET") {
        if (leituraCai) return responder(500, { message: "caiu" });
        const eq = (c: string) => url.searchParams.get(c)?.replace("eq.", "");
        return responder(200, linhas.filter((l) => ["tenant_id", "bucket", "path"].every((c) => l[c] === eq(c))));
      }
      const linha = JSON.parse(corpo.toString());
      if (aoInserir === "grava") {
        linhas.push(linha);
        return responder(201, []);
      }
      if (aoInserir === "outra_gravou") linhas.push(linha);
      return responder(409, { code: "23505", message: "duplicate key" });
    }
    const rota = url.pathname.replace("/storage/v1/object/", "");
    if (req.method === "GET") {
      chamadas.push("download");
      const guardado = objetos.get(rota.replace("uploads/", ""));
      return guardado && !leituraCai ? res.writeHead(200).end(guardado) : responder(400, { statusCode: "404", message: "not found" });
    }
    if (req.method === "DELETE") {
      chamadas.push("remove");
      for (const c of (JSON.parse(corpo.toString()) as { prefixes: string[] }).prefixes) objetos.delete(c);
      return responder(200, []);
    }
    chamadas.push(`upload upsert=${req.headers["x-upsert"]}`);
    const caminho = rota.replace("uploads/", "");
    if (envioCai) return responder(500, { message: "caiu" });
    if (objetos.has(caminho)) return responder(400, { statusCode: "409", error: "Duplicate", message: "The resource already exists" });
    objetos.set(caminho, corpo);
    return responder(200, { Key: caminho });
  });
});
before(async () => {
  await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", ok));
  process.env.SUPABASE_URL = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-de-teste";
});
after(() => {
  servidor.closeAllConnections();
  servidor.close();
});
beforeEach(() => {
  [objetos, linhas, chamadas, aoInserir, leituraCai] = [new Map(), [], [], "grava", false];
  envioCai = false;
});

const foto = { tenantId: LOJA, fileId: ARQUIVO, ext: "jpg", kind: "lp-media", buffer: FOTO, mime: "image/jpeg" } as const;

test("o caminho da mídia é o mesmo do id público", () => {
  assert.equal(caminhoDaMidia(LOJA, ARQUIVO, "jpg"), CAMINHO);
  assert.equal(Buffer.from(encodeMediaId(CAMINHO), "base64url").toString(), CAMINHO);
});

test("foto nova: objeto sem upsert e uma linha sem autor", async () => {
  assert.equal(await guardarFotoDoSite(foto), "guardada");
  assert.ok(objetos.has(CAMINHO));
  assert.deepEqual(linhas, [{
    tenant_id: LOJA, kind: "lp-media", bucket: "uploads", path: `uploads/${CAMINHO}`, mime_type: "image/jpeg", size: FOTO.length,
    created_by: null, metadata: { storage_path: CAMINHO },
  }]);
  assert.deepEqual(chamadas, ["upload upsert=false", "POST uploads"]);
});

test("já guardada: a mesma, com outro uso, ou nada", async () => {
  assert.equal(await fotoJaGuardada(foto), "nao");
  await guardarFotoDoSite(foto);
  assert.equal(await fotoJaGuardada(foto), "ja_estava");
  assert.equal(await fotoJaGuardada({ ...foto, kind: "lp-logo" }), "id_em_uso");
  assert.equal(await fotoJaGuardada({ ...foto, tenantId: "aaaaaaaa-0000-4000-8000-000000000002" }), "nao");
  leituraCai = true;
  await assert.rejects(fotoJaGuardada(foto));
});

test("o arquivo existe com a linha desta loja, e só com ela", async () => {
  const id = encodeMediaId(CAMINHO);
  assert.equal(await arquivoExiste(id, LOJA), false);
  await guardarFotoDoSite(foto);
  assert.equal(await arquivoExiste(id, LOJA), true);
  assert.equal(await arquivoExiste(id, "aaaaaaaa-0000-4000-8000-000000000002"), false);
  assert.equal(await arquivoExiste("isto-nao-e-um-arquivo", LOJA), false);
  // Banco fora do ar não é "foi apagado".
  leituraCai = true;
  await assert.rejects(arquivoExiste(id, LOJA));
});

test("a linha falha e não existe: o objeto sai", async () => {
  aoInserir = "falha";
  await assert.rejects(guardarFotoDoSite(foto));
  assert.equal(objetos.size, 0);
  assert.equal(chamadas.at(-1), "remove");
});

test("outra rodada gravou a linha primeiro: o objeto fica", async () => {
  aoInserir = "outra_gravou";
  assert.equal(await guardarFotoDoSite(foto), "ja_estava");
  assert.ok(objetos.has(CAMINHO));
  assert.ok(!chamadas.includes("remove"));
});

test("a linha falha e a releitura também: o objeto fica para a próxima", async () => {
  aoInserir = "falha";
  leituraCai = true;
  await assert.rejects(guardarFotoDoSite(foto));
  assert.ok(objetos.has(CAMINHO));
  assert.ok(!chamadas.includes("remove"));
});

test("objeto órfão com os mesmos bytes é adotado", async () => {
  objetos.set(CAMINHO, FOTO);
  assert.equal(await guardarFotoDoSite(foto), "guardada");
  assert.deepEqual([linhas[0].size, linhas[0].mime_type], [FOTO.length, "image/jpeg"]);
});

test("objeto que não é a foto conferida: nem adotado, nem trocado, nem apagado", async () => {
  const outro = Buffer.from("<html>outra coisa</html>");
  objetos.set(CAMINHO, outro);
  assert.equal(await guardarFotoDoSite(foto), "id_em_uso");
  assert.deepEqual([objetos.get(CAMINHO), linhas], [outro, []]);
});

test("a linha falha depois de adotar: o objeto, que não foi enviado agora, fica", async () => {
  objetos.set(CAMINHO, FOTO);
  aoInserir = "falha";
  await assert.rejects(guardarFotoDoSite(foto));
  assert.ok(objetos.has(CAMINHO));
});

test("o envio falha e não há objeto: erro e nenhuma linha", async () => {
  envioCai = true;
  await assert.rejects(guardarFotoDoSite(foto));
  assert.deepEqual(linhas, []);
});
