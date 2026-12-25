import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";

import sharp from "sharp";

import { GET } from "@/app/api/p/media/[id]/route";
import { encodeMediaId, midiasPublicasDaLoja } from "@/lib/media-store";
import { fecharFoto, pegarLote } from "@/lib/stores/site-photo-imports";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { buscarFoto } from "./buscar";
import { trazerFotos, type DepsDaRodada } from "./rodada";

/**
 * A fila inteira contra o Supabase de teste, em lojas descartáveis: reserva de verdade com duas rodadas juntas, Storage,
 * `uploads` e a rota pública da mídia. Trocada só a rede: o "site da loja" é um servidor local.
 */

const LIGADO = Boolean(process.env.E2E_TENANT_ID);
const EM_PRODUCAO = (process.env.SUPABASE_URL ?? "").includes("nidoatbxaylrkcgbszns");
const pular = EM_PRODUCAO ? "SUPABASE_URL é de produção" : LIGADO ? false : "E2E_TENANT_ID ausente";
const RUN = randomUUID().slice(0, 8);
const lojas = { a: randomUUID(), b: randomUUID(), suspensa: randomUUID(), desligada: randomUUID() };
type Qual = keyof typeof lojas;
const dominio = (q: Qual) => `${q}-${RUN}.loja-exemplo.com.br`;
const minhas = new Set<string>(Object.values(lojas));

type Ext = "jpg" | "png" | "webp";
type Pedida = { loja: Qual; host: string; ext: Ext; kind: "lp-media" | "lp-logo"; file_id: string; caminho: string };
const EXTS: Ext[] = ["jpg", "png", "webp"];
const pedida = (loja: Qual, n: number, host = `links.${dominio(loja)}`): Pedida => ({
  loja, host, ext: EXTS[n % 3], kind: n % 4 === 0 ? "lp-logo" : "lp-media", file_id: randomUUID(), caminho: `/fotos/${loja}-${n}.${EXTS[n % 3]}`,
});
// O pelo de cima e o `www.` dele também são da loja.
const boas = [
  ...[0, 1, 2, 3, 4, 5].map((n) => pedida("a", n, n === 1 ? dominio("a") : n === 2 ? `www.${dominio("a")}` : undefined)),
  ...[0, 1, 2, 3, 4].map((n) => pedida("b", n)),
];
const intrusa = pedida("a", 9, `links.${dominio("b")}`);
const paradas = [pedida("suspensa", 0), pedida("desligada", 0)];

const fotos = new Map<Ext, Buffer>();
const buscas: string[] = [];
const servidor = createServer((req, res) => {
  buscas.push(`${req.headers.host?.split(":")[0]}${req.url}`);
  res.writeHead(200).end(fotos.get((req.url ?? "").split(".").pop() as Ext));
});

const deps: Partial<DepsDaRodada> = {
  // Só as linhas deste teste: vencem em 2000, então saem antes de qualquer outra. A de outra loja volta sem gastar a tentativa.
  pegarLote: async (n) => {
    const lote = await pegarLote(n);
    for (const l of lote) if (!minhas.has(l.tenant_id)) await fecharFoto(l, { tries: l.tries - 1, next_try_at: new Date().toISOString() });
    return lote.filter((l) => minhas.has(l.tenant_id));
  },
  buscar: (url, opcoes) =>
    buscarFoto(url, opcoes, {
      resolver: async () => [{ address: "127.0.0.1", family: 4 }],
      pedir: request,
      porta: (servidor.address() as AddressInfo).port,
      publico: () => true,
    }),
};

type Linha = Record<string, unknown>;
async function inserir(tabela: string, linhas: Linha[]): Promise<void> {
  const { error } = await getSupabaseAdmin().from(tabela).insert(linhas);
  if (error) throw new Error(`${tabela}: ${error.message}`);
}

async function criar(qual: Qual, planoId: string): Promise<void> {
  const id = lojas[qual];
  await inserir("organizations", [
    { id, tenant_id: id, name: "Loja Exemplo", slug: `fotos-${qual}-${RUN}`, status: qual === "suspensa" ? "suspended" : "active" },
  ]);
  const ajuste = await getSupabaseAdmin().from("tenant_settings").upsert({ tenant_id: id, site_enabled: qual !== "desligada" }, { onConflict: "tenant_id" });
  if (ajuste.error) throw new Error(ajuste.error.message);
  await inserir("subscriptions", [{ tenant_id: id, plan_id: planoId, status: "active" }]);
  await inserir("custom_domains", [{ tenant_id: id, hostname: `links.${dominio(qual)}`, verification_token: `t-${qual}-${RUN}`, status: "active" }]);
}

async function fila(): Promise<Linha[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("site_photo_imports")
    .select("tenant_id, file_id, status, error, tries, next_try_at, done_at")
    .in("tenant_id", [...minhas])
    .order("file_id");
  if (error) throw new Error(error.message);
  return data as Linha[];
}

const caminhoDe = (p: Pedida) => `${lojas[p.loja]}/media/${p.file_id}.${p.ext}`;

before(async () => {
  if (pular) return;
  const base = sharp({ create: { width: 8, height: 8, channels: 3, background: "#c33" } });
  fotos.set("jpg", await base.clone().jpeg().toBuffer()).set("png", await base.clone().png().toBuffer()).set("webp", await base.clone().webp().toBuffer());
  await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", ok));
  const { data: plano, error } = await getSupabaseAdmin().from("plans").select("id").limit(1).single();
  if (error) throw new Error(`plans: ${error.message}`);
  for (const qual of Object.keys(lojas) as Qual[]) await criar(qual, plano.id);
  await inserir("site_photo_imports", [...boas, intrusa, ...paradas].map((p) => ({
    tenant_id: lojas[p.loja], url: `https://${p.host}${p.caminho}`, kind: p.kind, file_id: p.file_id, ext: p.ext, next_try_at: "2000-01-01T00:00:00Z",
  })));
});

after(async () => {
  if (pular) return;
  servidor.closeAllConnections();
  servidor.close();
  const db = getSupabaseAdmin();
  for (const id of minhas) {
    const { data } = await db.storage.from("uploads").list(`${id}/media`);
    if (data?.length) await db.storage.from("uploads").remove(data.map((o) => `${id}/media/${o.name}`));
  }
  const { error } = await db.from("organizations").delete().in("id", [...minhas]);
  if (error) throw new Error(error.message);
});

test("duas rodadas juntas: cada foto é buscada e guardada uma vez", { skip: pular }, async () => {
  const [um, dois] = await Promise.all([trazerFotos(deps), trazerFotos(deps)]);
  assert.deepEqual([um.prontas + dois.prontas, um.recusadas + dois.recusadas, um.erros + dois.erros], [boas.length, 1, 0]);
  assert.deepEqual([...buscas].sort(), boas.map((p) => `${p.host}${p.caminho}`).sort());

  const linhas = await fila();
  for (const p of boas) {
    const l = linhas.find((x) => x.file_id === p.file_id);
    assert.deepEqual([l?.status, l?.error, l?.tries], ["pronta", null, 1], p.caminho);
  }
  const { data: uploads, error } = await getSupabaseAdmin().from("uploads").select("tenant_id, path, kind").in("tenant_id", [...minhas]);
  assert.equal(error, null);
  assert.deepEqual(
    (uploads ?? []).map((u) => `${u.tenant_id} ${u.kind} ${u.path}`).sort(),
    boas.map((p) => `${lojas[p.loja]} ${p.kind} uploads/${caminhoDe(p)}`).sort(),
  );
  for (const loja of ["a", "b"] as const) {
    const { data: objetos } = await getSupabaseAdmin().storage.from("uploads").list(`${lojas[loja]}/media`);
    assert.equal(objetos?.length, boas.filter((p) => p.loja === loja).length);
  }
});

test("o id calculado antes abre a foto, e só a loja dela a aceita", { skip: pular }, async () => {
  for (const p of boas) {
    const id = encodeMediaId(caminhoDe(p));
    const res = await GET(new Request(`https://loja-exemplo.com.br/api/p/media/${id}`), { params: Promise.resolve({ id }) });
    assert.equal(res.status, 200, p.caminho);
    assert.ok(Buffer.from(await res.arrayBuffer()).equals(fotos.get(p.ext)!), p.caminho);
    assert.ok((await midiasPublicasDaLoja(lojas[p.loja], [id])).has(id));
    assert.equal((await midiasPublicasDaLoja(lojas[p.loja === "a" ? "b" : "a"], [id])).size, 0);
  }
});

test("host de outra loja é recusado; loja suspensa ou com o site desligado nem é tocada", { skip: pular }, async () => {
  const linhas = await fila();
  const recusada = linhas.find((l) => l.file_id === intrusa.file_id);
  assert.deepEqual([recusada?.status, recusada?.error], ["recusada", "host_de_fora"]);
  for (const p of paradas) {
    const l = linhas.find((x) => x.file_id === p.file_id);
    assert.deepEqual([l?.status, l?.tries, l?.done_at], ["na_fila", 0, null], p.loja);
  }
});

test("outra rodada inteira não faz nada", { skip: pular }, async () => {
  const antes = await fila();
  buscas.length = 0;
  assert.deepEqual(await trazerFotos(deps), { prontas: 0, recusadas: 0, adiadas: 0, erros: 0 });
  assert.deepEqual(buscas, []);
  assert.deepEqual(await fila(), antes);
});
