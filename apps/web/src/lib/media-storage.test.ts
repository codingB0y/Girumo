import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

import { baixarObjeto, infoDoObjeto, linkDeLeitura, prepararEnvioDireto, removerObjeto, subirObjeto } from "./media-storage";

const CAMINHO = "11111111-1111-4111-8111-111111111111/media/22222222-2222-4222-8222-222222222222.mp4";

/** R2 de mentira: responde pelo `fetch` global, guardado por chave. */
let noR2 = new Map<string, Buffer>();
let chamadasR2: string[] = [];
const fetchOriginal = globalThis.fetch;

/** Supabase de mentira: só o que `media-storage` usa. */
let noSupabase = new Map<string, Buffer>();
let chamadasSupabase: string[] = [];
const supabase = {
  storage: {
    from: () => ({
      download: async (c: string) => {
        chamadasSupabase.push(`download ${c}`);
        const b = noSupabase.get(c);
        return b ? { data: new Blob([new Uint8Array(b)]), error: null } : { data: null, error: { message: "not found" } };
      },
      createSignedUrl: async (c: string) => {
        chamadasSupabase.push(`sign ${c}`);
        return { data: { signedUrl: `https://supabase.test/${c}` }, error: null };
      },
      remove: async (cs: string[]) => {
        chamadasSupabase.push(`remove ${cs.join(",")}`);
        for (const c of cs) noSupabase.delete(c);
        return { data: [], error: null };
      },
      createSignedUploadUrl: async () => {
        throw new Error("não devia chamar o Supabase com o R2 ligado");
      },
    }),
  },
} as unknown as Parameters<typeof baixarObjeto>[0];

beforeEach(() => {
  Object.assign(process.env, {
    MEDIA_STORAGE: "r2",
    R2_ACCOUNT_ID: "conta",
    R2_BUCKET: "girumo-media",
    R2_ACCESS_KEY_ID: "chave",
    R2_SECRET_ACCESS_KEY: "segredo",
  });
  [noR2, chamadasR2, noSupabase, chamadasSupabase] = [new Map(), [], new Map(), []];
  globalThis.fetch = (async (entrada: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(entrada));
    assert.equal(url.host, "conta.r2.cloudflarestorage.com");
    assert.ok(url.searchParams.get("X-Amz-Signature"));
    const chave = decodeURIComponent(url.pathname.replace("/girumo-media/", ""));
    const metodo = init?.method ?? "GET";
    chamadasR2.push(`${metodo} ${chave}`);
    const guardado = noR2.get(chave);
    if (metodo === "PUT") {
      if (guardado && (init?.headers as Record<string, string>)["if-none-match"] === "*") return new Response(null, { status: 412 });
      noR2.set(chave, Buffer.from(init?.body as Uint8Array));
      return new Response(null, { status: 200 });
    }
    if (metodo === "DELETE") {
      noR2.delete(chave);
      return new Response(null, { status: 204 });
    }
    if (!guardado) return new Response(null, { status: 404 });
    if (metodo === "HEAD") {
      return new Response(null, { status: 200, headers: { "content-length": String(guardado.length), "content-type": "video/mp4" } });
    }
    return new Response(new Uint8Array(guardado), { status: 200 });
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = fetchOriginal;
  delete process.env.MEDIA_STORAGE;
});

test("envio direto com R2: URL de PUT pré-assinada com o tipo do arquivo, sem token do Supabase", async () => {
  const r = await prepararEnvioDireto(supabase, CAMINHO, "video/mp4");
  assert.ok("uploadUrl" in r && r.uploadUrl);
  assert.equal(r.token, "");
  assert.match(r.uploadUrl, /^https:\/\/conta\.r2\.cloudflarestorage\.com\/girumo-media\//);
  assert.match(r.uploadUrl, /X-Amz-SignedHeaders=content-type%3Bhost/);
});

test("subir grava no R2 e nunca troca os bytes de um caminho ocupado", async () => {
  assert.deepEqual(await subirObjeto(supabase, CAMINHO, Buffer.from("um"), "video/mp4"), { error: null });
  const segunda = await subirObjeto(supabase, CAMINHO, Buffer.from("dois"), "video/mp4");
  assert.match(segunda.error?.message ?? "", /already exists/);
  assert.equal(noR2.get(CAMINHO)?.toString(), "um");
  assert.deepEqual(chamadasSupabase, []);
});

test("ler: R2 primeiro; arquivo antigo, que só está no Supabase, ainda abre", async () => {
  noR2.set(CAMINHO, Buffer.from("novo"));
  assert.equal((await baixarObjeto(supabase, CAMINHO))?.toString(), "novo");
  assert.deepEqual(chamadasSupabase, []);

  noR2.clear();
  noSupabase.set(CAMINHO, Buffer.from("antigo"));
  assert.equal((await baixarObjeto(supabase, CAMINHO))?.toString(), "antigo");
});

test("link de leitura: do R2 se o arquivo está lá, senão assinado no Supabase", async () => {
  noR2.set(CAMINHO, Buffer.from("novo"));
  assert.match((await linkDeLeitura(supabase, CAMINHO, 3600)) ?? "", /^https:\/\/conta\.r2\.cloudflarestorage\.com\/.*X-Amz-Expires=3600/);

  noR2.clear();
  assert.equal(await linkDeLeitura(supabase, CAMINHO, 3600), `https://supabase.test/${CAMINHO}`);
});

test("info vem do HEAD do R2; ausente = null", async () => {
  assert.equal(await infoDoObjeto(supabase, CAMINHO), null);
  noR2.set(CAMINHO, Buffer.from("12345"));
  assert.deepEqual(await infoDoObjeto(supabase, CAMINHO), { size: 5, mime: "video/mp4" });
});

test("remover apaga nos dois lugares", async () => {
  noR2.set(CAMINHO, Buffer.from("x"));
  noSupabase.set(CAMINHO, Buffer.from("x"));
  await removerObjeto(supabase, CAMINHO);
  assert.equal(noR2.size + noSupabase.size, 0);
});
