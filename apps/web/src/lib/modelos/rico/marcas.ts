/**
 * As marcas dentro do texto de um bloco: `**negrito**`, `*itálico*`, `[texto](destino)` e `\` para escapar. Puro: roda
 * no navegador e no servidor. HTML nunca é guardado; ele só sai daqui, todo escapado.
 */
import { escapeHtml } from "@/lib/campaigns/entry-page";

export type No =
  | { tipo: "texto"; texto: string }
  | { tipo: "negrito" | "italico"; filhos: No[] }
  | { tipo: "link"; destino: string; filhos: No[] };

const DESTINO_MAX = 500;

/** O WhatsApp da loja como destino de um link no texto: o número não é escrito, só a mensagem, codificada. */
export const ZAP_DA_LOJA = "whatsapp:";

/** `(` e `)` também são codificados: o destino de uma marca acaba no primeiro `)`. */
export const destinoDoZapDaLoja = (mensagem: string): string =>
  ZAP_DA_LOJA + encodeURIComponent(mensagem.trim().toWellFormed()).replaceAll("(", "%28").replaceAll(")", "%29");

/** O destino como veio, se for de um tipo aceito; senão null. */
export function linkSeguro(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > DESTINO_MAX) return null;
  // Espaço, controle e caractere invisível em qualquer lugar; barra invertida vira `/` no navegador.
  if (/[\s\p{C}\\]/u.test(raw)) return null;
  if (raw.startsWith("/")) return raw.startsWith("//") ? null : raw;
  if (/^https:\/\/[^/]/i.test(raw)) {
    try {
      const u = new URL(raw);
      return u.username || u.password ? null : raw;
    } catch {
      return null;
    }
  }
  if (/^mailto:[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+(?:\?[^#]*)?$/i.test(raw)) return raw;
  return /^whatsapp:[A-Za-z0-9%._~!'*-]*$/.test(raw) || /^whatsapp:\/\/send\?./i.test(raw) ? raw : null;
}

type Ficha =
  | { t: "texto"; v: string }
  | { t: "estrelas"; n: number; abre: boolean; fecha: boolean }
  | { t: "abre" }
  | { t: "fecha"; destino: string };

const ESPACO = /\s/;

/** Passo único. Só o `]` que fecha um `[` vira link, e um link não tem outro dentro. */
function fichas(s: string): Ficha[] {
  const saida: Ficha[] = [];
  let colchetes: number[] = [];
  let solto = "";
  const despejar = () => {
    if (solto) saida.push({ t: "texto", v: solto });
    solto = "";
  };
  // O próximo `)`, procurado só para a frente: mantém a leitura linear.
  let parentese = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "\\" && i + 1 < s.length && "*[]\\".includes(s[i + 1])) {
      solto += s[++i];
    } else if (ch === "*") {
      let fim = i + 1;
      while (s[fim] === "*") fim++;
      const n = fim - i;
      // Mais de três seguidos não é marca.
      if (n > 3) solto += s.slice(i, fim);
      else {
        despejar();
        saida.push({ t: "estrelas", n, abre: fim < s.length && !ESPACO.test(s[fim]), fecha: i > 0 && !ESPACO.test(s[i - 1]) });
      }
      i = fim - 1;
    } else if (ch === "[") {
      despejar();
      colchetes.push(saida.length);
      saida.push({ t: "texto", v: "[" });
    } else if (ch === "]" && s[i + 1] === "(" && colchetes.length) {
      if (parentese !== -1 && parentese < i + 2) parentese = s.indexOf(")", i + 2);
      if (parentese === -1) {
        solto += ch;
        continue;
      }
      despejar();
      saida[colchetes.pop()!] = { t: "abre" };
      saida.push({ t: "fecha", destino: s.slice(i + 2, parentese) });
      colchetes = [];
      i = parentese;
    } else {
      solto += ch;
    }
  }
  despejar();
  return saida;
}

/** Teto de marcas abertas ao mesmo tempo: a árvore nunca fica funda a ponto de estourar a pilha. */
const FUNDO_MAX = 32;
/** `resto` = asteriscos ainda abertos; 0 = o `[` de um link. */
type Quadro = { resto: number; filhos: No[] };

function juntar(para: No[], nos: readonly No[]): void {
  for (const n of nos) para.push(n);
}

export function lerMarcas(texto: string): No[] {
  const raiz: No[] = [];
  const pilha: Quadro[] = [];
  let link = -1;
  const topo = () => pilha[pilha.length - 1]?.filhos ?? raiz;
  const escrever = (v: string) => {
    if (v) topo().push({ tipo: "texto", texto: v });
  };
  /** Marca sem par vira texto, e o que estava dentro fica no lugar. */
  const desfazer = (ate: number) => {
    const sobra = pilha.splice(ate);
    for (const q of sobra) {
      escrever("*".repeat(q.resto));
      juntar(topo(), q.filhos);
    }
  };

  for (const f of fichas(texto)) {
    if (f.t === "texto") escrever(f.v);
    else if (f.t === "abre") {
      link = pilha.length;
      pilha.push({ resto: 0, filhos: [] });
    } else if (f.t === "fecha") {
      desfazer(link + 1);
      const { filhos } = pilha.pop()!;
      const destino = linkSeguro(f.destino);
      if (destino === null) juntar(topo(), filhos);
      else topo().push({ tipo: "link", destino, filhos });
    } else {
      let n = f.n;
      while (n && f.fecha) {
        const q = pilha[pilha.length - 1];
        // `*a**b**`: os dois asteriscos abrem um negrito dentro do itálico, não o fecham.
        if (!q?.resto || (q.resto === 1 && n === 2 && f.abre)) break;
        const usa = q.resto >= 2 && n >= 2 ? 2 : 1;
        const no: No = { tipo: usa === 2 ? "negrito" : "italico", filhos: q.filhos };
        n -= usa;
        q.resto -= usa;
        if (q.resto) q.filhos = [no];
        else {
          pilha.pop();
          topo().push(no);
        }
      }
      if (n && f.abre && pilha.length < FUNDO_MAX) pilha.push({ resto: n, filhos: [] });
      else escrever("*".repeat(n));
    }
  }
  desfazer(0);
  return raiz;
}

const puro = (nos: readonly No[], borda = ""): string =>
  nos.map((n) => (n.tipo === "texto" ? n.texto : borda + puro(n.filhos, borda) + borda)).join("");

export const textoPuro = (texto: string): string => puro(lerMarcas(texto));
/** `textoPuro` com um espaço onde cada marca abre e fecha: `**kit**.` → `kit .`. Só para contar palavras. */
export const textoComEspacoNasMarcas = (texto: string): string => puro(lerMarcas(texto), " ");

export const escaparMarcas = (plain: string): string => plain.replace(/[\\*[\]]/g, "\\$&");

/** Os destinos como foram escritos, também os recusados: é o que o esquema confere. */
export function linksDoTexto(texto: string): string[] {
  return fichas(texto).flatMap((f) => (f.t === "fecha" ? [f.destino] : []));
}

export function marcasEmHtml(texto: string, hrefDe: (destino: string) => string | null): string {
  const desenhar = (nos: readonly No[]): string =>
    nos.map((n) => {
      if (n.tipo === "texto") return escapeHtml(n.texto);
      const dentro = desenhar(n.filhos);
      if (n.tipo !== "link") {
        const tag = n.tipo === "negrito" ? "strong" : "em";
        return `<${tag}>${dentro}</${tag}>`;
      }
      const href = hrefDe(n.destino);
      if (href === null) return dentro;
      return `<a href="${escapeHtml(href)}"${/^https:/i.test(href) ? ' rel="noopener"' : ""}>${dentro}</a>`;
    }).join("");
  return desenhar(lerMarcas(texto));
}
