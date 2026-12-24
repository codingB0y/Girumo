/**
 * O contato que a pessoa digitou num formulário que a loja ligou: telefone, e-mail e nome, e nenhum outro campo. Só lê:
 * não muda valor, foco nem envio.
 *
 * Na dúvida, não lê. CPF e celular têm os dois 11 números, então o campo precisa dizer que é de telefone, e um que também
 * cite documento, cartão, senha, código ou outra pessoa fica de fora, digam o que disserem os outros sinais dele.
 */
import type { EntradaDaVisita, PacoteDeContato } from "../pacote";
import type { LeitorDeFormulario } from "./index";
import { textoLimpo } from "./links";

/** Um campo visível e editável de texto, `tel` ou `email`. */
export type Campo = {
  tipo: string;
  /** Nome, id, rótulos, `placeholder`, `autocomplete`: tudo o que o descreve, junto. */
  sinais: string;
  valor: string;
  /** O texto em volta: o rótulo que o site não ligou ao campo. */
  perto: () => string;
  /** O que dá nome ao grupo do campo: as `legend` em volta e o último título antes dele. */
  titulos: () => string[];
};

const BYTES_MAX = 8192;
const EMAIL_MAX = 254;
const NOME_MAX = 100;
const TEXTO_MAX = 300;

// Tudo em `palavras()`: minúsculas, sem acento, separadas por um espaço. Entre espaços vale a palavra inteira; solto, o
// pedaço, porque nome de campo vem colado ("numcpf", "creditcard").
/** Documento, cartão e senha. Vale nos sinais do campo e no texto em volta. */
const DOCUMENTO_RE =
  /cpf|cnpj|renach|document|identidade|passaport|passport|cartao|credito|creditcard|cardn|card n|cvv|cvc|senha|passw|pwd|renavam|habilitacao|convenio|carteirinha|registro geral|cc(num|name|exp)| cc (num|name|exp|type|csc)| (rg|cnh|pis|nis|nit|doc|csc|credit) /;
/** A família. No texto em volta basta a palavra. */
const FAMILIA_RE = / (mae|pai|mother|father|filh[oa]|marido|esposa|husband|wife|conjuge|noiv[oa]|namorad[oa]|irma|irmao) /;
/** Os outros: no texto em volta só como dono do campo ("da vendedora"), porque "nossa vendedora te chama" é convite. */
const OUTROS = "parente|bebe|crianca|alun[oa]|paciente|responsavel|titular|vendedora?|consultora?|soci[oa]|empresa|company|amig[oa]|recado|emergencia|avo|madrinha|padrinho|sogr[oa]|tutora?|cuidadora?|familiar|convidad[oa]|dependente|acompanhante|fiador|avalista";
const OUTRO_RE = new RegExp(` (${OUTROS}|filh[oa]s|amig[oa]s|referencia|friend|gift|presente) |emergenc|destinat|indic(ou|a[cdr])|indique`);
const DE_OUTRO_RE = new RegExp(` (d[eoa]|para) (seu |sua |um |uma )?(${OUTROS}) `);
/**
 * "Telefone da avó", "nome de quem vai receber": depois do "de" só passa o que é da própria pessoa. A lista acima não
 * tem fim; esta tem.
 */
const DONO_RE =
  /(fones?|phone|whats( app)?|zap|celular| cel| tel| numero|mail| nome)( (completo|fixo|principal|alternativo|celular|telefone|whats app))? d(o|a|os|as|e) (?!((seu|sua) )?(contato(?! [2-9] )|cliente|compradora?|whats|zap|tele|celular|usuari[oa]|trabalho|casa|residencia|preferencia|interessad[oa]|participante|inscrit[oa]|assinante|visitante|solicitante|cadastro|acesso|login|batismo|e ?mail|ddd))/;
/** O título de um grupo é curto e diz a pessoa: "Responsável", "Dados da mãe". Frase de campanha não é título de grupo. */
const GRUPO_RE = new RegExp(
  `^ (\\d+ )?((dados|informac[a-z]+|contatos?|identificacao|cadastro|sobre|ficha|telefones?|nome)( [a-z]+){0,3} (d?[oa]s?|de) |[oa] )?(${OUTROS.replace("empresa|company|", "")}|mae|pai|mother|father|filh[oa]|marido|esposa|husband|wife|conjuge|noiv[oa]|namorad[oa]|irma|irmao|pais|maes|filhos|alunos)( [a-z]+){0,2} $`,
);
/** O resto que nunca é contato. */
const NUNCA_RE =
  /validade|expir|token|codigo|cupom|coupon|captcha|verific|nascimento|birth|honeypot|nao preench|inscricao (estad|munic)| (card|pin|otp|code|sms|pix|conta|account|agencia|iban|bday|pedido|order|protocolo|matricula|beneficio|em branco) /;
/** Endereço também tem número. "Email address" é e-mail. */
const LUGAR_RE = /endereco|address|bairro|cidade|postal|complemento|logradouro| (rua|street|city|cep|zip|numero da casa) /;
/** Só contra o nome: `user_phone` e `user_email` são dela. */
const NAO_E_O_NOME_RE = /usuario|username|organiza|razao social|fantasia|sobrenome|surname|lastname|produto|product| (user|login|last|family) /;
const CELULAR_RE = /whats|celular|mobile| (cel|zap) /;
const TELEFONE_RE = /telefone|phone| (tel|fone|fones) /;
const EMAIL_RE = /email| e mail /;
const NOME_RE = /nomecompleto|fullname|firstname| (nome|name|fname) /;
/** O DDD pedido no próprio campo do telefone não é código de nada. */
const DDD_RE = /codigo d[eo] (area|pais)|(area|country) code/g;
/** `order[phone]`, `account_email`: o prefixo é o nome do formulário. */
const PREFIXO_RE = / (account|order|card) (?=((customer|contact|billing|shipping) )?(phone|e ?mail|tel|telefone|fone|celular|whats))/g;
/** A máscara de CPF, RG ou CNPJ escrita como exemplo. */
const MASCARA_RE = /[\dx_#]{2,3}\.[\dx_#]{3}\.[\dx_#]{3}/i;
/** `cc` solto. Pelo texto cru: em `palavras()`, um id como "3cc81b2" também o deixaria solto. */
const CC_RE = /(^|[^a-z\d])cc([^a-z\d]|$)/i;

const VALOR_DE_EMAIL_RE = /^[^\s@<>"(),;:]+@[^\s@<>"(),;:]+\.[^\s@<>"(),;:.]{2,}$/;

export function palavras(texto: string): string {
  const t = texto
    .replace(/\b[a-z](\.[a-z])+\b/gi, (sigla) => sigla.replace(/\./g, ""))
    .replace(/([a-z\d])([A-Z])|([A-Z])(?=[A-Z][a-z])/g, "$1$3 $2")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/([a-z])(?=\d)|(\d)(?=[a-z])/g, "$1$2 ")
    .replace(/[^a-z0-9]+/g, " ");
  return ` ${t.trim()} `.replace(DDD_RE, "ddd").replace(PREFIXO_RE, " ");
}

/** Os sinais (ou o texto em volta) dizem que o número, o e-mail ou o nome é de outra coisa ou de outra pessoa. */
function deOutraCoisa(cru: string, p: string): boolean {
  // "WhatsApp para receber seu cupom" pede o WhatsApp.
  const semOferta = /receber|receba|ganhar|ganhe|receive|get /.test(p) ? p.replace(/cupom|coupon/g, "") : p;
  return [DOCUMENTO_RE, FAMILIA_RE, OUTRO_RE, NUNCA_RE].some((re) => re.test(semOferta)) || MASCARA_RE.test(cru) || CC_RE.test(cru) || cru.split("|").some((s) => DONO_RE.test(palavras(s)));
}

/** Os dois dígitos de conferência. */
function pareceCpf(d: string): boolean {
  const confere = (ate: number): boolean => {
    let soma = 0;
    for (let i = 0; i < ate; i++) soma += Number(d[i]) * (ate + 1 - i);
    return ((soma * 10) % 11) % 10 === Number(d[ate]);
  };
  return d.length === 11 && confere(9) && confere(10);
}

/**
 * DDD e número do Brasil, só os dígitos; `null` para qualquer outra coisa. Um celular em cada cem também passa na
 * conferência de CPF: aí só vale escrito como telefone, com o DDD entre parênteses ou o +55.
 */
export function telefoneDoValor(valor: string): string | null {
  if (!/^[\d\s()+./\u2010-\u2015-]+$/.test(valor) || /\d{3}\.\d{3}\.\d{3}/.test(valor)) return null;
  const digitos = valor.replace(/\D/g, "");
  if (pareceCpf(digitos) && !/\(\s*0?\d\d\s*\)/.test(valor)) return null;
  let d = digitos.replace(/^0/, "");
  if (valor.includes("+") || d.length > 11) {
    if (d.slice(0, 2) !== "55") return null;
    d = d.slice(2).replace(/^0/, "");
  }
  return /^[1-9][1-9](9\d{8}|[2-9]\d{7})$/.test(d) ? d : null;
}

/** Quanto o campo se parece com o do telefone dela: 3 WhatsApp ou celular, 2 telefone, 1 só o texto em volta diz, 0 não é. */
function forcaDoTelefone(c: Campo, p: string, volta: string): number {
  if (LUGAR_RE.test(p)) return 0;
  if (CELULAR_RE.test(p)) return 3;
  if (TELEFONE_RE.test(p)) return 2;
  const diz = c.tipo === "tel" && (CELULAR_RE.test(volta) || TELEFONE_RE.test(volta));
  return diz && !deOutraCoisa(c.perto(), volta) && !LUGAR_RE.test(volta) ? 1 : 0;
}

export function contatoDosCampos(campos: readonly Campo[]): { t?: string; m?: string; n?: string } {
  const achado: { t?: string; m?: string; n?: string } = {};
  let forca = 0;
  campos.forEach((c) => {
    const p = palavras(c.sinais);
    const valor = c.valor.trim();
    if (!valor || deOutraCoisa(c.sinais, p)) return;
    const volta = palavras(c.perto());
    if (DOCUMENTO_RE.test(volta) || FAMILIA_RE.test(volta) || DE_OUTRO_RE.test(volta) || MASCARA_RE.test(c.perto())) return;
    if (c.titulos().some((t) => GRUPO_RE.test(palavras(t)))) return;
    const numero = telefoneDoValor(valor);
    if (numero) {
      const f = forcaDoTelefone(c, p, volta);
      if (f > forca) {
        forca = f;
        achado.t = `+55${numero}`;
      }
    } else if (valor.length <= EMAIL_MAX && VALOR_DE_EMAIL_RE.test(valor)) {
      if (!achado.m && (c.tipo === "email" || EMAIL_RE.test(p))) achado.m = valor;
    } else if (!achado.n && c.tipo === "text" && NOME_RE.test(p) && !NAO_E_O_NOME_RE.test(p) && !LUGAR_RE.test(p) && !/[\d@]/.test(valor)) {
      achado.n = textoLimpo(valor, NOME_MAX) || undefined;
    }
  });
  return achado;
}

function fnv(texto: string, semente: number): string {
  let h = semente;
  for (let i = 0; i < texto.length; i++) h = Math.imul(h ^ texto.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, "0");
}

/**
 * O id do envio, 16 caracteres: o mesmo contato, na mesma página e visita, dá o mesmo id, até depois de recarregar. É o
 * caso do site que recusa o formulário e a pessoa corrige outro campo: o banco conta um cadastro só.
 */
export function idDoEnvio(visita: string, pagina: string, contato: string): string {
  const texto = `${contato}|${pagina}|${visita}`;
  return fnv(texto, 0x811c9dc5) + fnv(Array.from(texto).reverse().join(""), 0x2f0b4c47);
}

/** Quem disse "só medir" (ou GPC) não manda o que liga o contato ao anúncio. */
function semMeta(o: EntradaDaVisita): EntradaDaVisita {
  const x = Object.assign({}, o.x);
  delete x.fbclid;
  delete x.fbc;
  delete x.fbp;
  return Object.assign({}, o, { x: Object.keys(x).length ? x : undefined });
}

export function corpoDoContato(campos: readonly Campo[], base: Parameters<LeitorDeFormulario>[1]): string | null {
  const contato = contatoDosCampos(campos);
  const quem = contato.t || contato.m;
  if (!quem) return null;
  const corpo: PacoteDeContato = Object.assign({}, base, contato, { i: idDoEnvio(base.s, base.h + base.p, quem.toLowerCase()) });
  if (corpo.o && corpo.c === 2) corpo.o = semMeta(corpo.o);
  const texto = JSON.stringify(corpo);
  // Sem a entrada, ela ainda vai no pacote da etiqueta; grande demais, o coletor recusaria o contato.
  return new TextEncoder().encode(texto).length > BYTES_MAX ? JSON.stringify(Object.assign(corpo, { o: undefined })) : texto;
}

// --- A página -------------------------------------------------------------------------------------

type ComVisibilidade = HTMLInputElement & { checkVisibility?: () => boolean };

/** Menos que isto à vista não é campo para gente. */
const LADO_MIN = 4;

/** `clip-path` que não deixa nada: metade ou mais de um lado, ou um desenho sem área. */
function recortado(clip: string): boolean {
  if (/^(circle|ellipse)\(0/.test(clip)) return true;
  if (clip.startsWith("inset")) return (clip.split("round")[0].match(/[\d.]+(?=%)/g) || []).some((n) => Number(n) >= 50);
  if (!clip.startsWith("polygon")) return false;
  const pontos = clip.slice(8, -1).replace(/^\w+,/, "").split(",").map((p) => p.trim().split(/\s+/));
  return [0, 1].some((eixo) => pontos.every((p) => p[eixo] === pontos[0][eixo]));
}

/** Campo que a pessoa não vê é armadilha de robô ou coisa do site: o preenchimento automático pode ter escrito nele. */
function aVista(el: ComVisibilidade): boolean {
  if (el.getAttribute("tabindex") === "-1" || el.closest('[aria-hidden="true"]') || (el.checkVisibility && !el.checkVisibility())) return false;
  if (getComputedStyle(el).visibility !== "visible") return false;
  let { left, right, top, bottom } = el.getBoundingClientRect();
  let opaco = 1;
  /** `absolute` e `fixed` escapam da caixa que não é a de referência deles. */
  let solto = "";
  let fixo = false;
  for (let e: Element | null = el; e; e = e.parentElement) {
    const css = getComputedStyle(e);
    opaco *= Number(css.opacity) * Number((/opacity\(([\d.]+)\)/.exec(css.filter) || [0, 1])[1]);
    if ((css.clip && css.clip !== "auto") || recortado(css.clipPath)) return false;
    if (css.transform !== "none" || (solto === "absolute" && css.position !== "static")) solto = "";
    // O `overflow` do `body` vale para a janela, não para ele.
    if (e !== el && !solto && e !== document.body && e !== document.documentElement && css.display !== "contents") {
      const caixa = e.getBoundingClientRect();
      // Na caixa que rola, o campo pode ter ficado para cima: vale o tamanho dela.
      const rola = (o: string) => /auto|scroll/.test(o);
      if (css.overflowX !== "visible") {
        left = rola(css.overflowX) ? caixa.left : Math.max(left, caixa.left);
        right = rola(css.overflowX) ? caixa.right : Math.min(right, caixa.right);
      }
      if (css.overflowY !== "visible") {
        top = rola(css.overflowY) ? caixa.top : Math.max(top, caixa.top);
        bottom = rola(css.overflowY) ? caixa.bottom : Math.min(bottom, caixa.bottom);
      }
    }
    if (/absolute|fixed/.test(css.position)) solto = css.position;
    if (css.position === "fixed") fixo = true;
  }
  if (opaco < 0.1 || right - left < LADO_MIN || bottom - top < LADO_MIN) return false;
  return right + scrollX > 0 && left < innerWidth && bottom + (fixo ? 0 : scrollY) > 0;
}

const cortado = (n: Node | null): string => ((n && n.textContent) || "").slice(0, TEXTO_MAX);

function sinaisDe(el: HTMLInputElement): string {
  const partes = ["name", "id", "placeholder", "aria-label", "title", "autocomplete"].map((a) => el.getAttribute(a) || "");
  (el.getAttribute("aria-labelledby") || "").split(/\s+/).forEach((id) => {
    if (id) partes.push(cortado(el.ownerDocument.getElementById(id)));
  });
  if (el.labels) Array.from(el.labels).forEach((l) => partes.push(cortado(l)));
  return partes.join(" | ");
}

const CAMPOS = 'input:not([type="hidden"])';

/**
 * O rótulo que o site só pôs ao lado: o texto dos elementos em volta, enquanto eles têm só este campo, e o do que vem logo
 * antes de cada um. O texto do formulário inteiro é dos outros campos também.
 */
function emVolta(el: HTMLInputElement, form: HTMLFormElement): string {
  const partes: string[] = [];
  let e: Element | null = el;
  while (e && e !== form && e !== document.body && (e === el || e.querySelectorAll(CAMPOS).length === 1)) {
    if (e !== el) partes.push(cortado(e));
    let antes: Node | null = e.previousSibling;
    const outroCampo = (n: Node): boolean => n instanceof Element && (n.matches(`${CAMPOS},script,style`) || !!n.querySelector(CAMPOS));
    while (antes && !cortado(antes).trim() && !outroCampo(antes)) antes = antes.previousSibling;
    if (antes && !outroCampo(antes)) partes.push(cortado(antes));
    e = e.parentElement;
  }
  return partes.join(" | ");
}

/** Do primeiro ao último, na ordem da página. A `legend` só vale dentro do `fieldset` dela. */
function titulosDe(el: HTMLInputElement, form: HTMLFormElement): string[] {
  const antes = Array.from(document.querySelectorAll("h1,h2,h3,h4,h5,h6,legend")).filter(
    (t) => t.closest("form") === form && t.compareDocumentPosition(el) & 4 && (t.tagName !== "LEGEND" || (t.parentElement as Element).contains(el)),
  );
  return antes.filter((t, i) => t.tagName === "LEGEND" || i === antes.length - 1).map(cortado);
}

export const lerFormulario: LeitorDeFormulario = (form, base) => {
  const campos: Campo[] = [];
  // Nada de `form.elements` nem `form.ownerDocument`: um campo com esse `name` toma o lugar da propriedade.
  document.querySelectorAll("input").forEach((el) => {
    if (el.form !== form || !/^(text|tel|email)$/.test(el.type) || el.disabled || el.readOnly || !aVista(el)) return;
    campos.push({ tipo: el.type, sinais: sinaisDe(el), valor: el.value, perto: () => emVolta(el, form), titulos: () => titulosDe(el, form) });
  });
  return corpoDoContato(campos, base);
};
