/**
 * As contas de cor da página, feitas aqui e não no celular de quem visita. Os modelos escrevem os tons a partir das cores da
 * marca, com `color-mix()` e com cor relativa (`oklch(from …)`), e celular sem atualização erra nas duas:
 *
 * - até o iOS 16.1 e o Chrome 110 não existe `color-mix()`, e a declaração inteira some (o fundo da barra fixa, a borda);
 * - do iOS 16.4 ao 17.6 e do Chrome 119 ao 121 a cor relativa segue uma versão antiga da regra. O `@supports` responde que
 *   sim, `calc(h - 2)` não vale, e todo lugar que usa a variável fica sem cor.
 *
 * A página sai com a cor pronta. Fica para o navegador só o que depende de onde o elemento está (`currentColor`, variável que
 * muda no meio da página). Puro: roda no servidor e na prévia.
 */

/** Vermelho, verde e azul de 0 a 255, e a opacidade de 0 a 1. */
type Cor = readonly [number, number, number, number];

/** `naRaiz`: definida direto em `:root`, e não num bloco da página, em `@media` ou em `@supports`. */
type Definicao = { naRaiz: boolean; valor: string };

/** Uma conta de cor e, quando ela é o valor inteiro de uma variável, o nome da variável. */
const CONTA = /(?:(--[\w-]+)\s*:\s*)?(color-mix\(|(?:oklch|rgb)\(from )/g;
const PROTECAO = /@supports \(color:(?:oklch|rgb)\(from [a-z ]+\)\)\{/;
const NUMERO = /^\d*\.?\d+$/;

/** O índice logo depois do sinal que fecha o que abre em `i`, ou -1. */
function fim(css: string, i: number, abre: string, fecha: string): number {
  let fundo = 0;
  for (; i < css.length; i++) {
    if (css[i] === abre) fundo++;
    if (css[i] === fecha && !--fundo) return i + 1;
  }
  return -1;
}

/** Separa pelo que está fora de parênteses. */
function partes(texto: string, separa: RegExp): string[] {
  const lista = [""];
  let fundo = 0;
  for (const letra of texto) {
    if (letra === "(") fundo++;
    if (letra === ")") fundo--;
    if (!fundo && separa.test(letra)) lista.push("");
    else lista[lista.length - 1] += letra;
  }
  return lista.map((p) => p.trim()).filter(Boolean);
}

/** Com a conta feita aqui, o que estava dentro do `@supports` da cor relativa vale em qualquer navegador. */
function semProtecao(css: string): string {
  for (let m = PROTECAO.exec(css); m; m = PROTECAO.exec(css)) {
    const dentro = m.index + m[0].length;
    const ate = fim(css, dentro - 1, "{", "}");
    if (ate < 0) return css;
    css = css.slice(0, m.index) + css.slice(dentro, ate - 1) + css.slice(ate);
  }
  return css;
}

/** Cada variável do CSS, na ordem em que é definida. */
function definicoes(css: string): Map<string, Definicao[]> {
  const lista = new Map<string, Definicao[]>();
  const blocos: string[] = [];
  let trecho = "";
  for (const [peca] of css.matchAll(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[{};]|[^{};"']+|["']/g)) {
    if (!/^[{};]$/.test(peca)) {
      trecho += peca;
      continue;
    }
    const [, nome, valor] = /^\s*(--[\w-]+)\s*:([\s\S]*)$/.exec(trecho) ?? [];
    if (nome && peca !== "{") lista.set(nome, [...(lista.get(nome) ?? []), { naRaiz: blocos.length === 1 && blocos[0]!.split(/\s*,\s*/).includes(":root"), valor: valor!.trim() }]);
    if (peca === "{") blocos.push(trecho.trim());
    if (peca === "}") blocos.pop();
    trecho = "";
  }
  return lista;
}

function emHex(texto: string): Cor | null {
  const breve = /^#([0-9a-f]{3,4})$/i.exec(texto)?.[1];
  const longo = breve ? [...breve].map((l) => l + l).join("") : /^#([0-9a-f]{6}(?:[0-9a-f]{2})?)$/i.exec(texto)?.[1];
  if (!longo) return null;
  const [r, g, b, a = 255] = longo.match(/../g)!.map((par) => parseInt(par, 16)) as [number, number, number, number?];
  return [r, g, b, a / 255];
}

const curto = (n: number, casas: number): string => String(Number(n.toFixed(casas))).replace(/^0\./, ".");

const opacidade = (texto: string): number => (texto.endsWith("%") ? Number(texto.slice(0, -1)) / 100 : Number(texto));

function emRgb(texto: string): Cor | null {
  const [r, g, b, a = "1", ...resto] = /^rgba?\(([^()]*)\)$/i.exec(texto)?.[1]?.split(/[\s,/]+/).filter(Boolean) ?? [];
  if (!b || resto.length || ![r, g, b, a.replace(/%$/, "")].every((n) => NUMERO.test(n!))) return null;
  return [Number(r), Number(g), Number(b), opacidade(a)];
}

function escrever([r, g, b, a]: Cor): string {
  const canais = [r, g, b].map((n) => Math.round(Math.min(255, Math.max(0, n))));
  if (a >= 0.9995) return `#${canais.map((n) => n.toString(16).padStart(2, "0")).join("")}`;
  return `rgb(${canais.join(" ")}/${curto(a, 3)})`;
}

/** Em `oklch()`: guarda o tom que passa do alcance do hexadecimal, e o degradê passa pelos mesmos meios-tons. */
function escreverEmOklch(cor: Cor): string {
  const { l, c, h } = paraOklch(cor);
  return `oklch(${curto(l!, 4)} ${curto(c!, 4)} ${curto((h! + 360) % 360, 2)}${cor[3] < 0.9995 ? `/${curto(cor[3], 3)}` : ""})`;
}

/** A conta da CSS Color 5: pesos que somam 100%, cor pesada pela opacidade, e o que faltar para 100% vira transparência. */
function misturar([a, pa]: [Cor, number | null], [b, pb]: [Cor, number | null]): Cor | null {
  const p1 = pa ?? (pb === null ? 0.5 : 1 - pb);
  const p2 = pb ?? 1 - p1;
  const soma = p1 + p2;
  if (!(soma > 0) || Math.min(p1, p2) < 0 || Math.max(p1, p2) > 1) return null;
  const opaco = (a[3] * p1 + b[3] * p2) / soma;
  const canal = (i: 0 | 1 | 2) => (opaco ? (a[i] * a[3] * p1 + b[i] * b[3] * p2) / soma / opaco : 0);
  return [canal(0), canal(1), canal(2), opaco * Math.min(1, soma)];
}

const linear = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const gama = (v: number): number => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** Claridade (0 a 1), croma e matiz em graus. Cinza não tem matiz: vale 0, como no navegador. */
function paraOklch(cor: Cor): Record<string, number> {
  const [r, g, b] = [linear(cor[0] / 255), linear(cor[1] / 255), linear(cor[2] / 255)];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const x = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const c = Math.hypot(x, y);
  return { l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, c, h: c < 4e-6 ? 0 : (Math.atan2(y, x) * 180) / Math.PI };
}

function deOklch(claridade: number, croma: number, matiz: number, a: number): Cor {
  const luz = Math.min(1, Math.max(0, claridade));
  const x = Math.max(0, croma) * Math.cos((matiz * Math.PI) / 180);
  const y = Math.max(0, croma) * Math.sin((matiz * Math.PI) / 180);
  const l = (luz + 0.3963377774 * x + 0.2158037573 * y) ** 3;
  const m = (luz - 0.1055613458 * x - 0.0638541728 * y) ** 3;
  const s = (luz - 0.0894841775 * x - 1.291485548 * y) ** 3;
  return [
    gama(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s) * 255,
    gama(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s) * 255,
    gama(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s) * 255,
    a,
  ];
}

function emOklch(texto: string): Cor | null {
  const [l, c, h, a = "1", ...resto] = /^oklch\(([^()]*)\)$/.exec(texto)?.[1]?.split(/[\s/]+/).filter(Boolean) ?? [];
  if (!h || resto.length || ![l, c, h, a].every((n) => NUMERO.test(n!))) return null;
  return deOklch(Number(l), Number(c), Number(h), Number(a));
}

/** `h`, `.512` ou `calc(l + .15)`: o canal da cor de partida, com no máximo uma conta. */
function canalDe(texto: string, partida: Record<string, number>): number | null {
  if (NUMERO.test(texto)) return Number(texto);
  const [, nome, conta, numero] = /^(?:calc\()?([a-z]+)(?:\s*([*+-])\s*(\d*\.?\d+)\))?$/.exec(texto) ?? [];
  const valor = nome ? partida[nome] : undefined;
  if (valor === undefined) return null;
  if (!conta) return valor;
  return conta === "*" ? valor * Number(numero) : valor + Number(conta + numero);
}

function calcular(css: string): string {
  const todas = definicoes(css);

  /** `vindo`: as variáveis já abertas até aqui, para uma que chama a outra em círculo não rodar para sempre. */
  const ler = (texto: string, vindo: readonly string[]): Cor | null => {
    if (texto === "transparent") return [0, 0, 0, 0];
    const nome = /^var\((--[\w-]+)\)$/.exec(texto)?.[1];
    if (nome) return vindo.includes(nome) ? null : valorDe(nome, [...vindo, nome]);

    const [, espaco, dentro] = /^(oklch|rgb)\(from ([\s\S]*)\)$/.exec(texto) ?? [];
    if (espaco && dentro) {
      const [de, ...canais] = partes(dentro, /[\s/]/);
      const base = ler(de!, vindo);
      if (!base || canais.length < 3 || canais.length > 4) return null;
      const partida = espaco === "oklch" ? paraOklch(base) : { r: base[0], g: base[1], b: base[2] };
      const [a, b, c, opaco] = [canais[0]!, canais[1]!, canais[2]!, canais[3] ?? String(base[3])].map((t) => canalDe(t, partida));
      if (a == null || b == null || c == null || opaco == null) return null;
      return espaco === "oklch" ? deOklch(a, b, c, opaco) : [a, b, c, opaco];
    }

    if (!texto.startsWith("color-mix(")) return emHex(texto) ?? emRgb(texto) ?? emOklch(texto);
    const [modo, ...lados] = partes(texto.slice("color-mix(".length, -1), /,/);
    const [um, dois, ...resto] = lados.map((lado): [Cor, number | null] | null => {
      const pedacos = partes(lado, /\s/);
      const peso = pedacos.find((p) => /^\d*\.?\d+%$/.test(p));
      const cor = pedacos.filter((p) => p !== peso);
      const lida = cor.length === 1 ? ler(cor[0]!, vindo) : null;
      return lida && [lida, peso ? opacidade(peso) : null];
    });
    return modo === "in srgb" && um && dois && !resto.length ? misturar(um, dois) : null;
  };

  /** A cor da variável na página inteira; `null` se ela muda no caminho ou se não dá para ler daqui. */
  const valorDe = (nome: string, vindo: readonly string[]): Cor | null => {
    const lista = todas.get(nome) ?? [];
    const daRaiz = lista.filter((d) => d.naRaiz).at(-1);
    const cor = daRaiz ? ler(daRaiz.valor, vindo) : null;
    if (!cor) return null;
    const locais = lista.filter((d) => !d.naRaiz).map((d) => ler(d.valor, vindo));
    return locais.every((local) => local && escrever(local) === escrever(cor)) ? cor : null;
  };

  let pronto = "";
  let i = 0;
  for (const achado of css.matchAll(CONTA)) {
    const inicio = achado.index + achado[0].length - achado[2]!.length;
    if (inicio < i) continue;
    const ate = fim(css, css.indexOf("(", inicio), "(", ")");
    if (ate < 0) break;
    const cor = ler(css.slice(inicio, ate), []);
    if (!cor) continue;
    // O modelo desenhado em `oklch()` continua nele: a cor de reserva da variável diz qual é o caso.
    const emTomLargo = (todas.get(achado[1] ?? "") ?? []).some((d) => emOklch(d.valor));
    pronto += css.slice(i, inicio) + (emTomLargo ? escreverEmOklch(cor) : escrever(cor));
    i = ate;
  }
  return pronto + css.slice(i);
}

export function comCoresProntas(css: string): string {
  const limpo = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const solto = calcular(semProtecao(limpo));
  // Sobrou cor relativa que daqui não dá para ler: ela continua atrás da proteção.
  return solto.includes("(from ") ? calcular(limpo) : solto;
}
