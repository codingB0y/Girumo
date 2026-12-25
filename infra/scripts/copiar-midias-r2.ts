/**
 * Copia a mídia de prod do Supabase Storage (bucket `uploads`) para o Cloudflare R2, no mesmo
 * caminho — o id da mídia não muda. Passo 2 do plano de custo: com o Supabase no plano Free
 * (1 GB de Storage, 5 GB de saída), a mídia sai de lá e o app passa a ler do R2
 * (apps/web/src/lib/media-storage.ts, MEDIA_STORAGE=r2).
 *
 * Modos:
 *  --modo conferir            (padrão) só conta: quantos já estão no R2, quantos faltam.
 *  --modo copiar              copia o que falta. Repetir é seguro: o que já está no R2 com o
 *                             mesmo tamanho é pulado, e o R2 nunca tem um caminho sobrescrito.
 *  --modo apagar-do-supabase  apaga do Supabase o que está no R2 com o mesmo tamanho. Exige
 *                             `--esperado N` igual ao número achado agora. Só depois de a Vercel
 *                             e o worker estarem com MEDIA_STORAGE=r2 — antes disso eles ainda
 *                             leem do Supabase.
 *
 * O log do Actions é público: só contagens, nunca caminho nem id de loja.
 */

import { promises as fs } from "node:fs";
import { pathToFileURL } from "node:url";

import { r2Head, r2Put, type R2Config } from "../../apps/web/src/lib/r2.ts";
import { clienteManagementApi, mensagemDeErro } from "./apply-migrations.ts";
import { lerProjetos } from "./check-advisors.ts";
import { buscarChave, emLotes, mb } from "./limpar-midias-postadas.ts";

export type Objeto = { name: string; tamanho: number };
type NoR2 = Map<string, number | null>;

/** Mesmo formato de `decodeMediaId` (apps/web/src/lib/media-store.ts). */
const CAMINHO_MIDIA = /^[0-9a-f-]{36}\/media\/[0-9a-f-]+\.[a-z0-9]{2,5}$/i;

export const SQL_OBJETOS = `
select name, coalesce((metadata->>'size')::bigint, -1) as tamanho
from storage.objects
where bucket_id = 'uploads'
order by name;
`;

/** Só caminho de mídia com tamanho conhecido; o resto é contado e deixado onde está. */
export function lerObjetos(linhas: Array<Record<string, unknown>>): { objetos: Objeto[]; ignorados: number } {
  const objetos: Objeto[] = [];
  let ignorados = 0;
  for (const l of linhas) {
    const name = String(l.name);
    const tamanho = Number(l.tamanho);
    if (CAMINHO_MIDIA.test(name) && !name.includes("..") && Number.isFinite(tamanho) && tamanho >= 0) {
      objetos.push({ name, tamanho });
    } else {
      ignorados++;
    }
  }
  return { objetos, ignorados };
}

/** Já no R2 com o mesmo tamanho, falta copiar, ou está no R2 com outro tamanho (não mexe). */
export function planejar(objetos: Objeto[], noR2: NoR2) {
  const copiados: Objeto[] = [];
  const faltam: Objeto[] = [];
  const divergentes: Objeto[] = [];
  for (const o of objetos) {
    const t = noR2.get(o.name);
    if (t === undefined || t === null) faltam.push(o);
    else if (t === o.tamanho) copiados.push(o);
    else divergentes.push(o);
  }
  return { copiados, faltam, divergentes };
}

export function resumo(p: ReturnType<typeof planejar>, ignorados: number): string[] {
  const soma = (os: Objeto[]) => mb(os.reduce((s, o) => s + o.tamanho, 0));
  return [
    `- já no R2: ${p.copiados.length} arquivo(s), ${soma(p.copiados)}`,
    `- faltam copiar: ${p.faltam.length} arquivo(s), ${soma(p.faltam)}`,
    `- no R2 com outro tamanho (não mexo): ${p.divergentes.length}`,
    `- fora do formato de mídia (não mexo): ${ignorados}`,
  ];
}

function urlStorage(ref: string, caminho: string): string {
  return `https://${ref}.supabase.co/storage/v1/object/uploads/${caminho.split("/").map(encodeURIComponent).join("/")}`;
}

async function baixarDoSupabase(ref: string, chave: string, caminho: string): Promise<{ corpo: Buffer; mime: string }> {
  const r = await fetch(urlStorage(ref, caminho), { headers: { apikey: chave, Authorization: `Bearer ${chave}` } });
  if (!r.ok) throw new Error(`Storage GET respondeu ${r.status}: ${mensagemDeErro(await r.text())}`);
  return { corpo: Buffer.from(await r.arrayBuffer()), mime: r.headers.get("content-type") ?? "application/octet-stream" };
}

async function apagarDoSupabase(ref: string, chave: string, caminhos: string[]): Promise<number> {
  let apagados = 0;
  for (const lote of emLotes(caminhos, 50)) {
    const r = await fetch(`https://${ref}.supabase.co/storage/v1/object/uploads`, {
      method: "DELETE",
      headers: { apikey: chave, Authorization: `Bearer ${chave}`, "Content-Type": "application/json" },
      body: JSON.stringify({ prefixes: lote }),
    });
    const corpo = await r.text();
    if (!r.ok) throw new Error(`Storage DELETE respondeu ${r.status}: ${mensagemDeErro(corpo)}`);
    apagados += (JSON.parse(corpo) as unknown[]).length;
  }
  return apagados;
}

function argumento(nome: string): string | undefined {
  const i = process.argv.indexOf(nome);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function configR2(): R2Config {
  const accountId = process.env.R2_ACCOUNT_ID?.trim();
  const bucket = process.env.R2_BUCKET?.trim() || "girumo-media";
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
  if (!accountId || !accessKeyId || !secretAccessKey) {
    throw new Error("Faltam R2_ACCOUNT_ID, R2_ACCESS_KEY_ID ou R2_SECRET_ACCESS_KEY (secrets do repositório).");
  }
  return { accountId, bucket, accessKeyId, secretAccessKey };
}

async function principal(): Promise<number> {
  const modo = argumento("--modo") ?? "conferir";
  const token = process.env.SUPABASE_ACCESS_TOKEN;
  const ref = lerProjetos(process.env.ADVISOR_PROJECT_REFS).find((p) => p.rotulo === "prod")?.ref;
  if (!["conferir", "copiar", "apagar-do-supabase"].includes(modo) || !token || !ref) {
    console.error("Uso: copiar-midias-r2.ts --modo <conferir|copiar|apagar-do-supabase> [--esperado N]");
    return 1;
  }
  const r2 = configR2();
  const { objetos, ignorados } = lerObjetos(await clienteManagementApi(ref, token)(SQL_OBJETOS));

  const noR2: NoR2 = new Map();
  for (const o of objetos) noR2.set(o.name, (await r2Head(r2, o.name))?.size ?? null);
  const plano = planejar(objetos, noR2);
  const linhas = [`### Mídia de prod: Supabase → R2 (${modo})`, ...resumo(plano, ignorados)];
  console.log(linhas.join("\n"));

  let codigo = 0;
  if (modo === "copiar" && plano.faltam.length > 0) {
    const chave = await buscarChave(ref, token);
    console.log(`::add-mask::${chave}`);
    let copiados = 0;
    for (const o of plano.faltam) {
      const { corpo, mime } = await baixarDoSupabase(ref, chave, o.name);
      if (corpo.length !== o.tamanho) throw new Error(`Download com tamanho diferente do registro (arquivo ${copiados + 1}).`);
      await r2Put(r2, o.name, corpo, mime);
      if ((await r2Head(r2, o.name))?.size !== o.tamanho) throw new Error(`R2 não confirmou o arquivo ${copiados + 1}.`);
      copiados++;
    }
    linhas.push("", `Copiados agora: ${copiados} de ${plano.faltam.length}, conferidos por tamanho no R2.`);
  }

  if (modo === "apagar-do-supabase") {
    const esperado = Number(argumento("--esperado"));
    if (!Number.isInteger(esperado) || esperado !== plano.copiados.length) {
      console.error(`--esperado diferente dos ${plano.copiados.length} arquivo(s) já no R2: recuso apagar.`);
      return 1;
    }
    if (plano.copiados.length > 0) {
      const chave = await buscarChave(ref, token);
      console.log(`::add-mask::${chave}`);
      const apagados = await apagarDoSupabase(ref, chave, plano.copiados.map((o) => o.name));
      linhas.push("", `Apagados do Supabase: ${apagados} de ${plano.copiados.length} (todos com cópia conferida no R2).`);
      if (apagados !== plano.copiados.length) codigo = 1;
    }
  }

  if (modo === "conferir" && plano.faltam.length + plano.divergentes.length === 0) {
    linhas.push("", `Tudo copiado. Para liberar o Supabase: modo apagar-do-supabase com esperado=${plano.copiados.length}.`);
  }
  const arquivoResumo = process.env.GITHUB_STEP_SUMMARY;
  if (arquivoResumo) await fs.appendFile(arquivoResumo, `${linhas.join("\n")}\n`);
  console.log(linhas.slice(5).join("\n"));
  return codigo;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  principal().then(
    (codigo) => process.exit(codigo),
    (erro: unknown) => {
      console.error(erro instanceof Error ? erro.message : erro);
      process.exit(1);
    },
  );
}
