/**
 * O DOM da conversa. Sem framework e sem `innerHTML`: todo texto (do roteiro, do servidor, da visita)
 * entra por `textContent`, todo atributo por `setAttribute`, e nenhum `style` é escrito aqui (a CSP do
 * documento é `style-src 'self'`; cor e letra entram por variável CSS, em `conversa.ts`).
 *
 * Desenho dos quadros `Main`, `Chat-parou`, `Chat-passou` e `Chat-desktop` do mockup; as classes estão
 * em `conversa.css`. A lista de mensagens só cresce: item novo da loja entra depois de um "digitando…"
 * curto; voltar ao começo (ou outro desenho) limpa e redesenha sem animação.
 */
import type { SaidaDoFim, TipoDeCampo } from "../tipos";
import type { Esperando, Fase, Final, Item } from "./estado";

export const TEXTOS = {
  entradaVazia: "Toque em uma das opções",
  escreva: "Escreva aqui",
  pular: "Pular",
  cartao: "Vai assim pro WhatsApp da vendedora",
  botaoWhatsapp: "Abrir o WhatsApp da vendedora",
  botaoGrupo: "Entrar no grupo",
  contagem: "Abrindo o WhatsApp em 3 s…",
  naoAbriu: "Não abriu? Toque no botão.",
  semPedir: "Sem pedir o seu WhatsApp. Mudou de ideia? É só voltar aqui.",
  comecarDeNovo: "Começar de novo",
  teste: "Conversa de teste: nada é gravado.",
  privacidade: "Política de privacidade",
  falhou: "Não deu pra continuar agora. Tente de novo em instantes.",
  tentar: "Tentar de novo",
  abrirChat: "Abrir o chat",
  fecharChat: "Fechar o chat",
  fecharConversa: "Fechar a conversa",
  enviar: "Enviar",
  mensagem: "Mensagem",
  digitando: "digitando",
} as const;

/** "pagina" = aberto direto, fora de iframe. */
export type Modo = "oculto" | "balao" | "painel" | "tela" | "inline" | "pagina";

export type Vista = {
  topo: string;
  barra: { total: number; cheios: number } | null;
  itens: Item[];
  esperando: Esperando;
  erro: string | null;
  fase: Fase;
  final: Final | null;
  retorno: boolean;
  /** Botão de saída do fim desqualificado. */
  saida: SaidaDoFim | null;
  podeTentar: boolean;
};

export type Fixos = {
  nome: string;
  foto: string | null;
  teste: boolean;
  balaoTexto: string;
  horario: string;
  privacidadeUrl: string | null;
};

export type Acoes = {
  abrir(): void;
  fechar(): void;
  escolher(opcao: string): void;
  enviar(texto: string): void;
  pular(): void;
  recomecar(): void;
  tentar(): void;
  /** Clique no botão do fim qualificado (WhatsApp ou grupo). Quem decide se cancela é `conversa.ts`. */
  destino(e: MouseEvent): void;
  /** O campo ganhou foco (o teclado do celular vai abrir). */
  foco(): void;
};

export type Tela = {
  modo(m: Modo, lado: "direita" | "esquerda"): void;
  desenhar(v: Vista, animar: boolean): void;
  /** A linha embaixo do botão do WhatsApp (`null` apaga). */
  dica(texto: string | null): void;
  /** Largura e altura do balão fechado, com o texto ao lado. */
  balao(): { largura: number; altura: number };
  rolar(): void;
  focarCampo(): void;
  hp(): string;
};

export const DIGITANDO_MS = 650;

const SVG = "http://www.w3.org/2000/svg";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, classe: string, texto?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
}

function icone(caminhos: string[], classe: string): SVGSVGElement {
  const s = document.createElementNS(SVG, "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("aria-hidden", "true");
  s.setAttribute("focusable", "false");
  s.setAttribute("class", `gw-icone ${classe}`);
  for (const d of caminhos) {
    const p = document.createElementNS(SVG, "path");
    p.setAttribute("d", d);
    s.appendChild(p);
  }
  return s;
}

const BALAO = ["M21 11.5a8.4 8.4 0 0 1-12.3 7.4L3 21l2.1-5.7A8.4 8.4 0 1 1 21 11.5z"];
const XIS = ["M6 6l12 12", "M18 6L6 18"];
const VOLTAR = ["M15 18l-6-6 6-6"];
const MENOS = ["M6 12h12"];
const ENVIAR = ["M22 2L11 13", "M22 2l-7 20-4-9-9-4 20-7z"];
const SETA = ["M5 12h14", "M13 6l6 6-6 6"];

function botao(classe: string, texto: string | null, rotulo: string | null): HTMLButtonElement {
  const b = el("button", classe);
  b.type = "button";
  if (texto !== null) b.textContent = texto;
  if (rotulo) b.setAttribute("aria-label", rotulo);
  return b;
}

function link(classe: string, texto: string, href: string): HTMLAnchorElement {
  const a = el("a", classe, texto);
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener";
  return a;
}

function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter((p) => p !== "");
  return partes
    .slice(0, 2)
    .map((p) => p.charAt(0).toUpperCase())
    .join("");
}

/** Teclado e preenchimento automático certos por tipo de campo. */
const TECLADO: Record<TipoDeCampo, { type: string; inputmode: string; autocomplete: string; max: number }> = {
  nome: { type: "text", inputmode: "text", autocomplete: "name", max: 80 },
  whatsapp: { type: "tel", inputmode: "tel", autocomplete: "tel", max: 20 },
  email: { type: "email", inputmode: "email", autocomplete: "email", max: 254 },
  texto: { type: "text", inputmode: "text", autocomplete: "off", max: 500 },
};

const mesmoItem = (a: Item, b: Item): boolean => a.tipo === b.tipo && a.texto === b.texto;

export function criarTela(raiz: HTMLElement, fixos: Fixos, acoes: Acoes): Tela {
  // --- Balão (fechado) -------------------------------------------------------------------------
  const balao = el("div", "gw-balao");
  if (fixos.balaoTexto) {
    const texto = botao("gw-balao-texto", fixos.balaoTexto, null);
    texto.addEventListener("click", () => acoes.abrir());
    balao.appendChild(texto);
  }
  const circulo = botao("gw-balao-botao", null, TEXTOS.abrirChat);
  circulo.appendChild(icone(BALAO, "gw-i-balao"));
  circulo.appendChild(icone(XIS, "gw-i-xis"));
  circulo.addEventListener("click", () => (raiz.classList.contains("gw-aberto") ? acoes.fechar() : acoes.abrir()));
  balao.appendChild(circulo);

  // --- Painel ----------------------------------------------------------------------------------
  const painel = el("section", "gw-painel");
  painel.setAttribute("aria-label", fixos.nome);
  const topo = el("header", "gw-topo");
  const linhaDoTopo = el("div", "gw-topo-linha");
  const fechar = botao("gw-fechar", null, TEXTOS.fecharConversa);
  fechar.appendChild(icone(VOLTAR, "gw-i-voltar"));
  fechar.appendChild(icone(MENOS, "gw-i-menos"));
  fechar.addEventListener("click", () => acoes.fechar());
  const avatar = el("div", "gw-avatar");
  if (fixos.foto) {
    const img = el("img", "");
    img.src = fixos.foto;
    img.alt = "";
    avatar.appendChild(img);
  } else avatar.textContent = iniciais(fixos.nome);
  const titulos = el("div", "gw-titulos");
  titulos.appendChild(el("h1", "gw-nome", fixos.nome));
  const sub = el("p", "gw-sub");
  titulos.appendChild(sub);
  linhaDoTopo.appendChild(fechar);
  linhaDoTopo.appendChild(avatar);
  linhaDoTopo.appendChild(titulos);
  topo.appendChild(linhaDoTopo);
  const barra = el("div", "gw-barra");
  barra.setAttribute("aria-hidden", "true");
  topo.appendChild(barra);
  painel.appendChild(topo);
  if (fixos.teste) painel.appendChild(el("p", "gw-teste", TEXTOS.teste));

  const lista = el("div", "gw-lista");
  lista.setAttribute("role", "log");
  lista.setAttribute("aria-live", "polite");
  const mensagens = el("div", "gw-mensagens");
  const depois = el("div", "gw-depois");
  lista.appendChild(mensagens);
  lista.appendChild(depois);
  painel.appendChild(lista);

  const erro = el("p", "gw-erro");
  erro.setAttribute("role", "alert");
  painel.appendChild(erro);

  const entrada = el("form", "gw-entrada");
  entrada.setAttribute("novalidate", "");
  const rotulo = el("label", "gw-escondido", TEXTOS.mensagem);
  rotulo.htmlFor = "gw-campo";
  const campo = el("input", "gw-campo");
  campo.id = "gw-campo";
  campo.setAttribute("enterkeyhint", "send");
  campo.addEventListener("focus", () => acoes.foco());
  const pular = botao("gw-pular", TEXTOS.pular, null);
  pular.addEventListener("click", () => acoes.pular());
  const enviar = el("button", "gw-enviar");
  enviar.type = "submit";
  enviar.setAttribute("aria-label", TEXTOS.enviar);
  enviar.appendChild(icone(ENVIAR, "gw-i-enviar"));
  // Campo-isca: fora da tela e fora do Tab. Gente não preenche; robô preenche.
  const isca = el("input", "gw-isca");
  isca.name = "site";
  isca.tabIndex = -1;
  isca.setAttribute("autocomplete", "off");
  isca.setAttribute("aria-hidden", "true");
  entrada.appendChild(rotulo);
  entrada.appendChild(campo);
  entrada.appendChild(pular);
  entrada.appendChild(enviar);
  entrada.appendChild(isca);
  entrada.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!campo.disabled) acoes.enviar(campo.value);
  });
  painel.appendChild(entrada);

  raiz.appendChild(painel);
  raiz.appendChild(balao);

  // --- Estado do desenho -----------------------------------------------------------------------
  let desenhados: Item[] = [];
  let fila: Promise<void> = Promise.resolve();
  let geracao = 0;
  let dicaAtual: HTMLElement | null = null;
  /** A dica pedida antes de o fim estar desenhado (o desenho espera a fila): entra quando o fim aparece. */
  let dicaPendente: string | null = null;
  let campoAtual = "";

  const rolar = (): void => {
    lista.scrollTop = lista.scrollHeight;
  };

  function itemEl(i: Item): HTMLElement {
    if (i.tipo === "aviso") {
      const p = el("p", "gw-aviso", i.texto);
      if (i.campo === "whatsapp" && fixos.privacidadeUrl) {
        p.appendChild(document.createTextNode(" "));
        p.appendChild(link("gw-aviso-link", TEXTOS.privacidade, fixos.privacidadeUrl));
      }
      return p;
    }
    return el("p", i.tipo === "loja" ? "gw-msg gw-loja" : "gw-msg gw-visita", i.texto);
  }

  function digitando(): HTMLElement {
    const d = el("p", "gw-msg gw-loja gw-digitando");
    d.setAttribute("aria-label", TEXTOS.digitando);
    for (let k = 0; k < 3; k++) d.appendChild(el("span", "gw-ponto"));
    return d;
  }

  const esperar = (ms: number): Promise<void> => new Promise((ok) => setTimeout(ok, ms));

  function fimQualificado(v: Vista, f: Final): void {
    const d = f.destino;
    if (d.tipo === "mensagem") {
      if (fixos.horario) depois.appendChild(el("p", "gw-dica", fixos.horario));
      return;
    }
    const caixa = el("div", "gw-cartao");
    if (d.tipo === "whatsapp" && f.resumo.length > 0) {
      const titulo = el("p", "gw-cartao-titulo");
      titulo.appendChild(icone(BALAO, "gw-i-zap"));
      titulo.appendChild(document.createTextNode(TEXTOS.cartao));
      caixa.appendChild(titulo);
      const resumo = el("div", "gw-resumo");
      for (const l of f.resumo) resumo.appendChild(el("p", "gw-resumo-linha", `${l.rotulo}: ${l.valor}`));
      caixa.appendChild(resumo);
    }
    const acao = link("gw-acao", d.tipo === "whatsapp" ? TEXTOS.botaoWhatsapp : TEXTOS.botaoGrupo, d.https);
    const bola = el("span", "gw-acao-bola");
    bola.appendChild(icone(BALAO, "gw-i-zap"));
    acao.insertBefore(bola, acao.firstChild);
    acao.addEventListener("click", (e) => acoes.destino(e));
    caixa.appendChild(acao);
    dicaAtual = el("p", "gw-dica");
    if (dicaPendente) dicaAtual.textContent = dicaPendente;
    caixa.appendChild(dicaAtual);
    if (fixos.horario) caixa.appendChild(el("p", "gw-dica", fixos.horario));
    depois.appendChild(caixa);
    if (v.retorno) depois.appendChild(botao("gw-link", TEXTOS.comecarDeNovo, null)).addEventListener("click", () => acoes.recomecar());
  }

  function fimDesqualificado(v: Vista): void {
    const caixa = el("div", "gw-parou");
    if (v.saida && v.saida.url.indexOf("https://") === 0 && v.saida.label) {
      const a = link("gw-acao", v.saida.label, v.saida.url);
      a.appendChild(icone(SETA, "gw-i-seta"));
      caixa.appendChild(a);
    }
    caixa.appendChild(el("p", "gw-dica", TEXTOS.semPedir));
    const de = botao("gw-link", TEXTOS.comecarDeNovo, null);
    de.addEventListener("click", () => acoes.recomecar());
    caixa.appendChild(de);
    depois.appendChild(caixa);
  }

  function desenharDepois(v: Vista): void {
    depois.textContent = "";
    dicaAtual = null;
    const e = v.esperando;
    if (e.tipo === "opcoes") {
      const grupo = el("div", "gw-opcoes");
      for (const o of e.opcoes) {
        const b = botao("gw-opcao", o.text, null);
        b.addEventListener("click", () => acoes.escolher(o.id));
        grupo.appendChild(b);
      }
      depois.appendChild(grupo);
    } else if (v.fase === "enviando") depois.appendChild(digitando());
    else if (v.fase === "qualificado" && v.final) fimQualificado(v, v.final);
    else if (v.fase === "desqualificado") fimDesqualificado(v);
    else if (v.fase === "erro") {
      depois.appendChild(el("p", "gw-msg gw-loja", TEXTOS.falhou));
      if (v.podeTentar) depois.appendChild(botao("gw-link", TEXTOS.tentar, null)).addEventListener("click", () => acoes.tentar());
    }

    // Campo de texto: só quando um campo espera.
    if (e.tipo === "campo") {
      const t = TECLADO[e.field];
      entrada.classList.remove("gw-sem-campo");
      campo.disabled = false;
      enviar.disabled = false;
      campo.type = t.type;
      campo.setAttribute("inputmode", t.inputmode);
      campo.setAttribute("autocomplete", t.autocomplete);
      campo.setAttribute("autocapitalize", e.field === "nome" ? "words" : e.field === "texto" ? "sentences" : "off");
      campo.maxLength = t.max;
      campo.placeholder = TEXTOS.escreva;
      campo.setAttribute("aria-label", e.label);
      if (campoAtual !== e.no) campo.value = "";
      campoAtual = e.no;
      pular.hidden = !e.opcional;
    } else {
      campoAtual = "";
      campo.value = "";
      campo.disabled = true;
      enviar.disabled = true;
      pular.hidden = true;
      campo.type = "text";
      campo.placeholder = TEXTOS.entradaVazia;
      campo.removeAttribute("aria-label");
      entrada.classList.toggle("gw-sem-campo", e.tipo !== "opcoes");
    }
    erro.textContent = v.erro || "";
    rolar();
  }

  return {
    modo(m, lado) {
      raiz.className = `gw-modo-${m}${lado === "esquerda" ? " gw-esquerda" : ""}${m === "painel" || m === "tela" ? " gw-aberto" : ""}`;
      circulo.setAttribute("aria-label", m === "painel" ? TEXTOS.fecharChat : TEXTOS.abrirChat);
      circulo.setAttribute("aria-expanded", m === "painel" ? "true" : "false");
      if (m === "painel" || m === "tela") setTimeout(rolar, 0);
    },

    desenhar(v, animar) {
      sub.textContent = v.topo;
      barra.textContent = "";
      if (v.barra && v.barra.total > 1) {
        for (let k = 0; k < Math.min(v.barra.total, 12); k++) barra.appendChild(el("span", k < v.barra.cheios ? "gw-passo gw-cheio" : "gw-passo"));
      }

      if (v.fase !== "qualificado") dicaPendente = null;
      const g = ++geracao;
      const continua = v.itens.length >= desenhados.length && desenhados.every((d, k) => mesmoItem(d, v.itens[k]));
      if (!continua) {
        mensagens.textContent = "";
        desenhados = [];
        animar = false;
      }
      const novos = v.itens.slice(desenhados.length);
      desenhados = v.itens.slice();
      depois.textContent = "";
      fila = fila.then(async () => {
        for (const i of novos) {
          if (g !== geracao) return;
          if (animar && i.tipo === "loja") {
            const d = digitando();
            mensagens.appendChild(d);
            rolar();
            await esperar(DIGITANDO_MS);
            d.remove();
            if (g !== geracao) return;
          }
          mensagens.appendChild(itemEl(i));
        }
        if (g === geracao) desenharDepois(v);
      });
    },

    dica(texto) {
      dicaPendente = texto;
      if (dicaAtual) dicaAtual.textContent = texto || "";
    },

    balao() {
      const r = balao.getBoundingClientRect();
      if (r.width > 0) return { largura: Math.ceil(r.width), altura: Math.ceil(r.height) };
      // Iframe ainda sem layout: estimativa (60 px do círculo, texto a ~8,5 px por letra).
      const texto = fixos.balaoTexto ? Math.min(260, 28 + fixos.balaoTexto.length * 8.5) + 10 : 0;
      return { largura: Math.ceil(60 + texto), altura: 60 };
    },

    rolar,

    focarCampo() {
      if (!campo.disabled) campo.focus();
    },

    hp: () => isca.value,
  };
}
