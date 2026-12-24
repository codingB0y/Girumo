/** Conferências que valem para todo modelo: `registro.test.ts` roda as duas em cada um da lista. */
import { camposDoModelo, esquemaDoModelo } from "../campos";
import type { Campo, Modelo } from "../tipos";

/** O que a CSP barraria ou que abriria porta para injeção. Vazio = tudo certo. */
export function problemasDoHtml(html: string): string[] {
  const problemas: string[] = [];
  // O texto entre as tags e dentro de <script>/<style> pode ter qualquer coisa: aqui só interessam as tags.
  const semMiolo = html.replace(/(<(script|style)\b[^>]*>)[\s\S]*?(<\/\2>)/g, "$1$3");
  for (const tag of semMiolo.match(/<[a-z][^\s/>]*(?:\s+[^\s=>"']+(?:="[^"]*")?)*\s*\/?>/gi) ?? []) {
    const atributos = tag.replace(/="[^"]*"/g, "=").split(/\s+/).slice(1);
    for (const a of atributos) {
      if (/^on/i.test(a)) problemas.push(`atributo de evento: ${tag}`);
      if (/^style(=|$)/i.test(a)) problemas.push(`style=: ${tag}`);
    }
    if (/(?:href|src|action)="\s*(?:javascript|data:text|vbscript)/i.test(tag)) problemas.push(`endereço perigoso: ${tag}`);
    if (/^<(?:script|style)/i.test(tag) && !/ nonce="/.test(tag)) problemas.push(`sem nonce: ${tag}`);
  }
  // Um "<" que não abriu tag conhecida pela regra acima é aspas ou "<" que escapou do escapeHtml.
  const sobra = semMiolo.replace(/<!doctype html>/i, "").replace(/<\/?[a-z][^\s/>]*(?:\s+[^\s=>"']+(?:="[^"]*")?)*\s*\/?>/gi, "");
  if (/[<>]/.test(sobra)) problemas.push("sobrou < ou > fora de tag");
  return problemas;
}

function idsRepetidos(campos: readonly Campo[]): string[] {
  const ids = campos.map((c) => c.id);
  return ids.filter((id, i) => ids.indexOf(id) !== i);
}

/** Erro de cadastro do modelo. Vazio = tudo certo. */
export function problemasDoModelo(m: Modelo): string[] {
  const problemas: string[] = [];
  const campos = camposDoModelo(m);
  const listas = campos.flatMap((c) => (c.tipo === "lista" ? [c.item] : []));
  for (const grupo of [campos, ...listas]) {
    for (const id of idsRepetidos(grupo)) problemas.push(`campo repetido: ${id}`);
    for (const c of grupo) if (!/^[a-z][a-z0-9_]*$/.test(c.id)) problemas.push(`id de campo: ${c.id}`);
  }
  for (const item of listas) for (const c of item) if (c.tipo === "lista") problemas.push(`lista dentro de lista: ${c.id}`);
  for (const id of m.partes.map((p) => p.id)) if (!/^[a-z][a-z0-9-]*$/.test(id)) problemas.push(`id de parte: ${id}`);
  if (new Set(m.partes.map((p) => p.id)).size !== m.partes.length) problemas.push("parte repetida");
  const exemplo = esquemaDoModelo(m).safeParse(m.exemplo);
  if (!exemplo.success) problemas.push(`exemplo fora do esquema: ${exemplo.error.issues.map((i) => i.path.join(".")).join(", ")}`);
  const conhecidos = new Set(campos.map((c) => c.id));
  for (const id of Object.keys(m.exemplo)) if (!conhecidos.has(id)) problemas.push(`exemplo de campo que não existe: ${id}`);
  if (/<\/style/i.test(m.css) || /<\/script|<!--/i.test(m.script ?? "")) problemas.push("css ou script fecha a própria tag");
  if (/url\(\s*["']?(?:https?:)?\/\//i.test(m.css) || /@import/i.test(m.css)) problemas.push("css busca arquivo de fora");
  for (const cor of ["principal", "destaque", "fundo", "texto", "sobre-principal", "sobre-destaque"]) {
    if (!new RegExp(`--marca-${cor}:#[0-9A-Fa-f]{6}\\b`).test(m.css)) problemas.push(`falta a variável --marca-${cor} no css`);
  }
  return problemas;
}
