/**
 * Página de texto: privacidade, trocas, entrega, termos. Uma faixa com a marca, o texto da loja e o rodapé. Sem produto,
 * sem sacola e sem script.
 *
 * O texto cita os dados da loja por marcas (`{razao}`, `{cnpj}`…). Aqui a frase nunca some por falta de dado: publicar
 * trava dizendo o que falta (`faltasDoTexto`).
 */
import { urlDaImagem } from "@/lib/bio/render/partes";
import { mascaraDoCnpj } from "@/lib/bio/editor-perfil";
import { escapeHtml } from "@/lib/campaigns/entry-page";

import { destinoNoTexto } from "../blog/blocos";
import { valorDe } from "../campos";
import { logoSobre } from "../marca";
import { ancora, logoDoInicio, parte, textoCru } from "../partes";
import { textosDoBloco } from "../rico/blocos";
import { escaparMarcas, marcasEmHtml } from "../rico/marcas";
import type { BlocoRico, Conteudo, ContextoDaPagina, FaltaDoTexto, ItemDeLista, Marca, Modelo, ValorDeLink } from "../tipos";
import { CSS } from "./css";
import { EXEMPLO } from "./exemplo";

/** `{loja}` não entra aqui: `montarContexto` já a troca, e sem nome cadastrado ela vale "nossa loja". */
const MARCA_RE = /\{(razao|cnpj|endereco|contato|data)\}/g;
type NomeDaMarca = "razao" | "cnpj" | "endereco" | "contato" | "data";

const dia = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Sao_Paulo" });

const enderecoEmUmaLinha = (marca: Marca): string => (marca.endereco ?? "").split(/[,\s]*[\r\n]+\s*/).filter(Boolean).join(", ");

const semBarraNoFim = (p: string) => (p.length > 1 && p.endsWith("/") ? p.slice(0, -1) : p);

/** A política é esta própria página: o mesmo caminho, ou o endereço inteiro no domínio em que ela está aberta. */
function daPropriaPagina(c: ContextoDaPagina, url: string): boolean {
  if (url.startsWith("/")) return semBarraNoFim(url) === c.caminho;
  if (!c.url || !URL.canParse(url)) return false;
  const [u, aqui] = [new URL(url), new URL(c.url)];
  const semWww = (h: string) => h.replace(/^www\./, "");
  const caminho = semBarraNoFim(u.pathname);
  return semWww(u.host) === semWww(aqui.host) && (caminho === c.caminho || caminho === semBarraNoFim(aqui.pathname));
}

/** O que cada marca vale agora; "" = a loja ainda não preencheu. `data`: a última publicação, ou hoje na prévia. */
function valores(conteudo: Conteudo | ItemDeLista, marca: Marca, publicadaEm: string | null): Record<NomeDaMarca, string> {
  return {
    razao: textoCru(conteudo, "razao_social").trim(),
    cnpj: marca.cnpj ? mascaraDoCnpj(marca.cnpj) : "",
    // O texto pronto põe o ponto depois do endereço.
    endereco: enderecoEmUmaLinha(marca).replace(/\.+$/, ""),
    contato: textoCru(conteudo, "contato").trim(),
    data: dia.format(publicadaEm ? new Date(publicadaEm) : new Date()),
  };
}

type Trocar = (texto: string) => string;

const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;

/** A posição está no texto de um link que a loja escreveu? */
const dentroDeLink = (t: string, i: number): boolean => t.lastIndexOf("[", i) > t.lastIndexOf("]", i);

/** Sem o dado, a prévia deixa a marca à vista; no ar (a loja apagou o dado depois) fica escrito que falta. */
function trocador(c: ContextoDaPagina, escapar: (v: string, nome: NomeDaMarca, solta: boolean) => string): Trocar {
  const v = valores(c.conteudo, c.marca, c.datas?.atualizadoEm ?? null);
  return (texto) => texto.replace(MARCA_RE, (marca, nome: NomeDaMarca, onde: number) =>
    v[nome] ? escapar(v[nome], nome, !dentroDeLink(texto, onde)) : c.modo === "previa" ? marca : "(não informado)");
}

function blocoEmHtml(c: ContextoDaPagina, b: BlocoRico, trocar: Trocar): string {
  const t = (texto: string) => marcasEmHtml(trocar(texto), (d) => destinoNoTexto(c, d));
  const linhas = (texto: string) => t(texto).replace(/\n/g, "<br>");
  switch (b.tipo) {
    case "paragrafo":
      return b.texto.trim() ? `<p>${linhas(b.texto)}</p>` : "";
    case "subtitulo":
      return !b.texto.trim() ? "" : b.nivel === 3 ? `<h3>${t(b.texto)}</h3>` : `<h2>${t(b.texto)}</h2>`;
    case "citacao":
      return b.texto.trim() ? `<blockquote>${linhas(b.texto)}${b.autor ? `<cite>${t(b.autor)}</cite>` : ""}</blockquote>` : "";
    case "lista": {
      const itens = b.itens.filter((i) => i.trim()).map((i) => `<li>${t(i)}</li>`).join("");
      const tag = b.ordenada ? "ol" : "ul";
      return itens ? `<${tag}>${itens}</${tag}>` : "";
    }
    case "tabela": {
      if (![...b.cabecalho, ...b.linhas.flat()].some((x) => x.trim())) return "";
      const cabeca = b.cabecalho.length ? `<thead><tr>${b.cabecalho.map((x) => `<th>${t(x)}</th>`).join("")}</tr></thead>` : "";
      const miolo = b.linhas.map((l) => `<tr>${l.map((x) => `<td>${t(x)}</td>`).join("")}</tr>`).join("");
      return `<div class="tabela"><table>${cabeca}<tbody>${miolo}</tbody></table></div>`;
    }
    case "pergunta":
      return b.pergunta.trim() ? `<h3>${t(b.pergunta)}</h3><p>${linhas(b.resposta)}</p>` : "";
    default:
      return "";
  }
}

function topo(c: ContextoDaPagina): string {
  const logo = logoSobre(c.marca, "claro");
  const src = logo ? urlDaImagem(logo, 384) : null;
  const nome = escapeHtml(c.marca.nome || "nossa loja");
  const dentro = src ? `<img src="${escapeHtml(src)}" alt="${nome}">` : nome;
  const escolhido = valorDe(c.conteudo, "topo_destino") as ValorDeLink | null;
  const link = escolhido
    ? ancora(c, escolhido, { classe: "marca" }, dentro) || `<span class="marca">${dentro}</span>`
    : logoDoInicio(c, "marca", dentro);
  return parte(c, "topo", { tag: "header" }, `<div class="col">${link}</div>`);
}

function rodape(c: ContextoDaPagina): string {
  const { marca, conteudo } = c;
  const razao = escapeHtml(textoCru(conteudo, "razao_social").trim() || marca.nome || "nossa loja");
  const cnpj = marca.cnpj ? `CNPJ ${escapeHtml(mascaraDoCnpj(marca.cnpj))}` : "";
  const endereco = escapeHtml(enderecoEmUmaLinha(marca));
  const escolhido = textoCru(conteudo, "rodape_texto")
    ? ancora(c, "rodape_destino", {}, escapeHtml(textoCru(conteudo, "rodape_texto")))
    : "";
  const politicas = marca.politicas.filter((p) => !daPropriaPagina(c, p.url)).map((p) =>
    ancora(c, p.url.startsWith("/") ? { tipo: "pagina", caminho: p.url } : { tipo: "url", url: p.url }, {}, escapeHtml(p.nome)));
  const links = [escolhido, ...politicas].filter(Boolean).join(" · ");
  return parte(c, "rodape", { tag: "footer" },
    `<div class="col"><p>${[`<b>${razao}</b>`, cnpj].filter(Boolean).join(" · ")}</p>${endereco ? `<p>${endereco}</p>` : ""}${links ? `<p>${links}</p>` : ""}</div>`);
}

function corpo(c: ContextoDaPagina): string {
  // No título e na data o valor é texto puro; no texto em blocos ele não pode virar negrito nem link.
  const simples = trocador(c, (v) => v);
  const nosBlocos = trocador(c, (v, nome, solta) =>
    nome === "contato" && solta && EMAIL_RE.test(v) ? `[${escaparMarcas(v)}](mailto:${v})` : escaparMarcas(v));
  const atualizada = escapeHtml(simples(textoCru(c.conteudo, "atualizada")));
  const blocos = valorDe(c.conteudo, "corpo");
  const texto = (Array.isArray(blocos) ? (blocos as BlocoRico[]) : []).map((b) => blocoEmHtml(c, b, nosBlocos)).join("");
  return (
    `${topo(c)}<main class="col">` +
    parte(c, "titulo", { tag: "div" }, `<h1>${escapeHtml(simples(textoCru(c.conteudo, "titulo")))}</h1>${atualizada ? `<p class="data">${atualizada}</p>` : ""}`) +
    parte(c, "texto", { tag: "div" }, texto) +
    `</main>${rodape(c)}`
  );
}

const NOMES: Record<"cnpj" | "endereco", string> = { cnpj: "o CNPJ", endereco: "o endereço" };

/** Os dados que o título, a data e o texto citam e a loja não preencheu, cada um no campo que a tela deve abrir. */
function faltasDoTexto(conteudo: Conteudo, marca: Marca): FaltaDoTexto[] {
  const v = valores(conteudo, marca, null);
  const blocos = valorDe(conteudo, "corpo");
  const lugares = [
    { parte: "titulo", campo: "titulo", nome: "Título", textos: [textoCru(conteudo, "titulo")] },
    { parte: "titulo", campo: "atualizada", nome: "Data", textos: [textoCru(conteudo, "atualizada")] },
    ...(Array.isArray(blocos) ? (blocos as BlocoRico[]) : []).map((b, i) =>
      ({ parte: "texto", campo: `corpo.${i}`, nome: "Texto", textos: textosDoBloco(b) })),
  ];
  const citadas = lugares.map((l) => ({
    ...l, vazias: [...new Set(l.textos.flatMap((t) => [...t.matchAll(MARCA_RE)].map((m) => m[1] as NomeDaMarca)))].filter((m) => !v[m]),
  }));
  const tem = (marcaCitada: NomeDaMarca) => citadas.some((l) => l.vazias.includes(marcaCitada));
  const faltas: FaltaDoTexto[] = [];
  if (tem("contato")) faltas.push({ parte: "texto", campo: "contato", nome: "Contato", aviso: "Preencha o contato: o texto usa {contato}." });
  if (tem("razao")) faltas.push({ parte: "rodape", campo: "razao_social", nome: "Razão social", aviso: "Preencha a razão social: o texto usa {razao}." });
  // CNPJ e endereço são de "Dados da loja": a falta aponta o primeiro lugar que os cita.
  const ditas = new Set<NomeDaMarca>();
  for (const l of citadas) {
    const daLoja = l.vazias.filter((m): m is "cnpj" | "endereco" => (m === "cnpj" || m === "endereco") && !ditas.has(m));
    if (!daLoja.length) continue;
    daLoja.forEach((m) => ditas.add(m));
    faltas.push({
      parte: l.parte, campo: l.campo, nome: l.nome,
      aviso: `Preencha ${daLoja.map((m) => NOMES[m]).join(" e ")} em Dados da loja: o texto usa ${daLoja.map((m) => `{${m}}`).join(" e ")}.`,
    });
  }
  return faltas;
}

export const modeloTexto: Modelo = {
  id: "texto",
  versao: 1,
  nome: "Página de texto",
  descricao: "Privacidade, trocas, entrega ou termos: o seu texto numa página com a cara da loja.",
  funil: "todos",
  semSacola: true,
  textoComMarcas: true,
  comData: true,
  viraPolitica: true,
  partes: [
    {
      id: "topo", nome: "Topo", campos: [
        { id: "topo_destino", nome: "O logo leva para", tipo: "link", opcional: true, ajuda: "Vazio: o Início da loja." },
      ],
    },
    {
      id: "titulo", nome: "Título", campos: [
        { id: "titulo", nome: "Título", tipo: "texto", max: 120 },
        { id: "atualizada", nome: "Data", tipo: "texto", max: 60, opcional: true, ajuda: "{data} vira o dia da última publicação." },
      ],
    },
    {
      id: "texto", nome: "Texto", campos: [
        { id: "contato", nome: "E-mail ou WhatsApp para falar dos dados", tipo: "texto", max: 120, opcional: true },
        {
          id: "corpo", nome: "Texto", tipo: "rico", max: 80,
          blocos: ["paragrafo", "subtitulo", "lista", "tabela", "citacao", "pergunta"],
          promessa: "É isto mesmo que a minha loja faz",
          ajuda: "É um ponto de partida. Tire o que a sua loja não faz e confira com quem cuida da parte jurídica. " +
            "{loja}, {razao}, {cnpj}, {endereco}, {contato} e {data} viram os dados da loja.",
        },
      ],
    },
    {
      id: "rodape", nome: "Rodapé", campos: [
        { id: "razao_social", nome: "Razão social", tipo: "texto", max: 120, opcional: true },
        { id: "rodape_texto", nome: "Nome do link no rodapé", tipo: "texto", max: 40, opcional: true },
        { id: "rodape_destino", nome: "O link leva para", tipo: "link", opcional: true },
      ],
    },
  ],
  exemplo: EXEMPLO,
  css: CSS,
  script: null,
  corpo,
  faltasDoTexto,
};
