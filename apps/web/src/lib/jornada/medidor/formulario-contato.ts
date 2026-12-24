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
  /** O texto em volta, lido só quando os sinais não bastam. */
  perto: () => string;
};

const BYTES_MAX = 8192;
const EMAIL_MAX = 254;
const NOME_MAX = 100;
const TEXTO_MAX = 300;

// Tudo em `palavras()`: minúsculas, sem acento, separadas por um espaço. Entre espaços vale a palavra inteira; solto, o
// pedaço, porque nome de campo vem colado ("numcpf", "creditcard").
/** Documento, dinheiro, senha, código e outra pessoa: vale para os três. */
const NUNCA_RE =
  /cpf|cnpj|document|identidade|passaport|passport|cartao|credit|cardn|cvv|cvc|validade|expir|senha|passw|pwd|token|codigo|cupom|coupon|captcha|verific|nascimento|birth|amig[oa]|indic|indiq|emergenc|destinat|conjuge|inscricao|honeypot|nao preench| (rg|cnh|pis|nis|card|cc|csc|pin|otp|code|sms|pix|conta|account|agencia|iban|bday|pedido|order|protocolo|matricula|recado|presente|gift|friend|em branco) /;
/** Endereço também tem número. "Email address" é e-mail. */
const LUGAR_RE = /endereco|address|bairro|cidade|postal|complemento|logradouro| (rua|street|city|cep|zip|numero da casa) /;
const NAO_E_DA_PESSOA_RE =
  /usuario|username|empresa|company|organiza|razao social|fantasia|sobrenome|surname|lastname|produto|product| (user|login|mae|mother|pai|father|last|family) /;
const CELULAR_RE = /whats|celular|mobile| (cel|zap) /;
const TELEFONE_RE = /telefone|phone| (tel|fone|fones) /;
const EMAIL_RE = /email| e mail /;
const NOME_RE = /nomecompleto|fullname|firstname| (nome|name|fname) /;
/** O DDD pedido no próprio campo do telefone não é código de nada. */
const DDD_RE = /codigo d[eo] (area|pais)|(area|country) code/g;

const VALOR_DE_EMAIL_RE = /^[^\s@<>"(),;:]+@[^\s@<>"(),;:]+\.[^\s@<>"(),;:.]{2,}$/;

export function palavras(texto: string): string {
  const t = texto
    .replace(/([a-z\d])([A-Z])|([A-Z])(?=[A-Z][a-z])/g, "$1$3 $2")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/([a-z])(?=\d)|(\d)(?=[a-z])/g, "$1$2 ")
    .replace(/[^a-z0-9]+/g, " ");
  return ` ${t.trim()} `.replace(DDD_RE, "ddd");
}

/** Os dois dígitos de conferência. Um celular em cada cem também passa: só serve onde o campo não se explica. */
function pareceCpf(d: string): boolean {
  const confere = (ate: number): boolean => {
    let soma = 0;
    for (let i = 0; i < ate; i++) soma += Number(d[i]) * (ate + 1 - i);
    return ((soma * 10) % 11) % 10 === Number(d[ate]);
  };
  return d.length === 11 && confere(9) && confere(10);
}

/** DDD e número do Brasil, só os dígitos; `null` para qualquer outra coisa. */
export function telefoneDoValor(valor: string): string | null {
  if (!/^[\d\s()+./\u2010-\u2015-]+$/.test(valor) || /\d{3}\.\d{3}\.\d{3}/.test(valor)) return null;
  let d = valor.replace(/\D/g, "");
  if (valor.includes("+") || d.length > 11) {
    if (d.slice(0, 2) !== "55") return null;
    d = d.slice(2);
  }
  return /^[1-9][1-9](9\d{8}|[2-9]\d{7})$/.test(d) ? d : null;
}

/** Quanto o campo se parece com o do telefone dela: 3 WhatsApp ou celular, 2 telefone, 1 só o teclado de números, 0 não é. */
function forcaDoTelefone(c: Campo, p: string, numero: string): number {
  if (LUGAR_RE.test(p)) return 0;
  if (CELULAR_RE.test(p)) return 3;
  if (TELEFONE_RE.test(p)) return 2;
  if (c.tipo !== "tel" || pareceCpf(numero)) return 0;
  const volta = palavras(c.perto());
  return NUNCA_RE.test(volta) || LUGAR_RE.test(volta) ? 0 : 1;
}

export function contatoDosCampos(campos: readonly Campo[]): { t?: string; m?: string; n?: string } {
  const achado: { t?: string; m?: string; n?: string } = {};
  let forca = 0;
  campos.forEach((c) => {
    const p = palavras(c.sinais);
    const valor = c.valor.trim();
    if (!valor || NUNCA_RE.test(p)) return;
    const numero = telefoneDoValor(valor);
    if (numero) {
      const f = forcaDoTelefone(c, p, numero);
      if (f > forca) {
        forca = f;
        achado.t = `+55${numero}`;
      }
    } else if (valor.length <= EMAIL_MAX && VALOR_DE_EMAIL_RE.test(valor)) {
      if (!achado.m && (c.tipo === "email" || EMAIL_RE.test(p))) achado.m = valor;
    } else if (!achado.n && c.tipo === "text" && NOME_RE.test(p) && !NAO_E_DA_PESSOA_RE.test(p) && !LUGAR_RE.test(p) && !/[\d@]/.test(valor)) {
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

type ComVisibilidade = HTMLInputElement & { checkVisibility?: (o: Record<string, boolean>) => boolean };

/** Campo que a pessoa não vê é armadilha de robô ou coisa do site: o preenchimento automático pode ter escrito nele. */
function aVista(el: ComVisibilidade, w: Window): boolean {
  if (el.getAttribute("tabindex") === "-1" || el.closest('[aria-hidden="true"]')) return false;
  const r = el.getBoundingClientRect();
  // Para cima há folga: dentro de uma janela que rola, o campo do começo também fica acima da página.
  if (r.width < 2 || r.height < 2 || r.right + w.scrollX <= 0 || r.bottom + w.scrollY < -3000) return false;
  const css = w.getComputedStyle(el);
  if (css.visibility !== "visible" || css.opacity === "0") return false;
  return !el.checkVisibility || el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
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

/** O texto de até três elementos em volta, sem passar do formulário. */
function emVolta(el: HTMLInputElement, form: HTMLFormElement): string {
  let texto = "";
  let pai: Element = el;
  for (let i = 0; i < 3 && pai !== form && pai.parentElement; i++) {
    pai = pai.parentElement;
    texto += ` | ${pai.textContent || ""}`;
  }
  return texto;
}

export const lerFormulario: LeitorDeFormulario = (form, base) => {
  const campos: Campo[] = [];
  // Nada de `form.elements` nem `form.ownerDocument`: um campo com esse `name` toma o lugar da propriedade.
  document.querySelectorAll("input").forEach((el) => {
    if (el.form !== form || !/^(text|tel|email)$/.test(el.type) || el.disabled || el.readOnly || !aVista(el, window)) return;
    campos.push({ tipo: el.type, sinais: sinaisDe(el), valor: el.value, perto: () => emVolta(el, form) });
  });
  return corpoDoContato(campos, base);
};
