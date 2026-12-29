/**
 * A máscara do texto livre que vai no relatório de erro: a mensagem do erro, o `console` de antes dele, o endereço.
 *
 * Texto livre não tem campo para filtrar, então o que sai é o que não parece dado de alguém nem credencial. UUID fica: é por
 * ele que se acha a loja. O texto é cortado ANTES de mascarar, porque isto roda no caminho do erro, inclusive no navegador
 * de quem visita.
 */

export const FILTRADO = "[Filtrado]";

const MAXIMO = 3700;
/** Sobra lida além do máximo e jogada fora: um segredo partido pelo corte cai aqui dentro, e não na ponta do texto. */
const SOBRA = 300;

const SEGREDO = "senha|password|passwd|passphrase|pwd|token|secret(?!-box)|segredo|api[_-]?key|chave|credential|credencia|signature|hmac|authorization|code_verifier";
const PESSOA = "nome|sobrenome|(?:first|last|full|display|push|customer|contact|profile|user|owner|lead|client|sender|recipient|buyer)[_-]?name|endere[cç]o|address|logradouro|bairro|zip[_-]?code|postal[_-]?code|nascimento|birth[_-]?(?:day|date)";
/** Só mascaram o que vem entre aspas ou em objeto: em frase solta são palavras comuns. */
const CONTEUDO =
  "cliente|pessoa|destinat[aá]rio|recipient|comprador|buyer|usu[aá]rio|sender|raz[aã]o[_-]?social|e-?mail|telefone|phone|celular|fone|whatsapp|cpf|cnpj|cidade|city|street|complemento|anivers[aá]rio|cart[aã]o|card[_-]?number|cvv|assinatura|session|(?:remote[_-]?)?jid|text|texto|body|corpo|content|conte[uú]do|caption|legenda|mensagem|payload|resposta|observa[cç][aã]o|conversa|(?:tel|rua|cep|otp|pin|c[oó]digo)(?![a-zA-Z])";

const CAMPO_SENSIVEL = new RegExp(`${SEGREDO}|cookie|(?:^|[^a-z])(?:${PESSOA}|${CONTEUDO})s?(?:[^a-z]|$)`, "i");
/** Nome de campo que nunca leva o valor junto, seja qual for o tipo dele. */
export const ehCampoSensivel = (campo: string): boolean => CAMPO_SENSIVEL.test(campo.replace(/([a-z])([A-Z])/g, "$1_$2"));

const COOKIE = /(cookie[\w-]{0,10}\\*["'`]?\s{0,3}(?:=>|[:=]))[^\n]+/gi;
const CAMPO = new RegExp(`(?:(${SEGREDO})|(?:(${PESSOA})|(${CONTEUDO}))|name)[\\w-]{0,40}\\\\*["'\`]?\\]?\\s{0,3}(?:=>|[:=])[^\\S\\n]{0,3}`, "gi");
const JA_FILTRADO = /[[({\s]{0,10}\[Filtrado\]/y;
const ABERTURA = /[[({\s]{0,10}/y;
const ASPAS = /\\*["'`]/y;
const EMENDA = /\s{1,5}\+\n\s{0,80}["'`]/y;
const ATE_O_ESPACO = /[^\s,;&"'}\])]*/y;
const ATE_A_VIRGULA = /[^,;&\n}\]]*/y;
const NUMERO_LONGO = /[+(]?\d[\d\s().-]{6,40}\d/y;
/** `chave: permission denied`, `senha: falhou:`: depois de dois pontos e espaço, palavra seguida de palavra é a frase do erro. */
const FRASE = /\p{L}+(?::|\s\p{L})/uy;
/** `name` também é o nome do erro, que é o que interessa. */
export const NOME_DE_ERRO = /^\w{0,60}(?:Error|Exception)$/;

const ler = (padrao: RegExp, texto: string, onde: number): string => {
  padrao.lastIndex = onde;
  return padrao.exec(texto)?.[0] ?? "";
};

/**
 * Onde fecham as aspas abertas antes de `onde`; sem fecho, o fim do texto. `aspas` pode vir com barras (JSON dentro de JSON), e
 * a conta das barras diz se a aspa achada fecha ou é parte do valor: `C:\\"` fecha, `\"` não.
 */
function fimDasAspas(texto: string, aspas: string, onde: number): number {
  const nivel = aspas.length - 1;
  for (let i = texto.indexOf(aspas[nivel], onde); i >= 0; i = texto.indexOf(aspas[nivel], i + 1)) {
    let barras = 0;
    while (i - barras > onde && texto[i - barras - 1] === "\\") barras += 1;
    if (barras % (2 * nivel + 2) === nivel) return i - nivel;
  }
  return texto.length;
}

/** Onde fecha o objeto ou a lista, pulando o que está entre aspas. */
function fimDoBloco(texto: string, onde: number, abertos: number): number {
  for (let i = onde; i < texto.length; i += 1) {
    const aspas = ler(ASPAS, texto, i);
    if (aspas) i = fimDasAspas(texto, aspas, i + aspas.length) + aspas.length - 1;
    else if (texto[i] === "{" || texto[i] === "[") abertos += 1;
    else if (texto[i] === "}" || texto[i] === "]") {
      abertos -= 1;
      if (abertos === 0) return i;
    }
  }
  return texto.length;
}

/** `senha=x`, `"password":"x"`, `{ nome: 'x' }`: troca o valor, inteiro mesmo se for objeto, e deixa o nome do campo. */
function semValorDeCampo(texto: string): string {
  let saida = "";
  let feito = 0;
  CAMPO.lastIndex = 0;
  for (let achado = CAMPO.exec(texto); achado; achado = CAMPO.exec(texto)) {
    const antes = achado.index > 0 ? texto[achado.index - 1] : "";
    const [tudo, segredo, pessoa, conteudo] = achado;
    // `shippingAddress` e `homePhone` contam; `context` não é `text`.
    const camelo = /[a-z]/.test(antes) && /^[A-Z]/.test(tudo) && (pessoa || conteudo);
    if (!segredo && !camelo && (pessoa || conteudo ? /[A-Za-z]/ : /\w/).test(antes)) {
      CAMPO.lastIndex = achado.index + 1;
      continue;
    }
    let inicio = CAMPO.lastIndex;
    if (ler(JA_FILTRADO, texto, inicio)) continue;
    const abertura = ler(ABERTURA, texto, inicio);
    inicio += abertura.length;
    const blocos = abertura.replace(/[^[{]/g, "").length;
    const aspas = ler(ASPAS, texto, inicio);
    let fim: number;
    if (blocos > 0) {
      if (!segredo && !pessoa && !conteudo) continue;
      fim = fimDoBloco(texto, inicio, blocos);
    } else if (aspas) {
      inicio += aspas.length;
      fim = fimDasAspas(texto, aspas, inicio);
      if (!segredo && !pessoa && !conteudo && NOME_DE_ERRO.test(texto.slice(inicio, fim))) continue;
      // `util.inspect` quebra texto longo em pedaços somados.
      for (let mais = ler(EMENDA, texto, fim + aspas.length); mais; mais = ler(EMENDA, texto, fim + 1)) fim = fimDasAspas(texto, mais.slice(-1), fim + aspas.length + mais.length);
    } else if (segredo) {
      if (/:\s$/.test(tudo) && ler(FRASE, texto, inicio)) continue;
      fim = inicio + ler(ATE_O_ESPACO, texto, inicio).length;
    } else if (pessoa) {
      fim = inicio + ler(ATE_A_VIRGULA, texto, inicio).length;
    } else {
      fim = inicio + ler(NUMERO_LONGO, texto, inicio).length;
    }
    if (fim > inicio) {
      saida += texto.slice(feito, inicio) + FILTRADO;
      feito = fim;
    }
    CAMPO.lastIndex = Math.max(fim, CAMPO.lastIndex);
  }
  return saida + texto.slice(feito);
}

/** Frases do banco, do `fetch` e do `JSON.parse` que repetem o valor recebido. */
const FRASES: [RegExp, string][] = [
  [/(Failing row contains )(?!\[Filtrado)[^]*$/g, `$1${FILTRADO}`],
  [/((?:invalid input [^:\n]{0,80}|out of range|malformed [^:\n]{0,40}): |at or near |\b(?:value|Token) )(\\*")(?!\[Filtrado)(?:[^\n]*"|[^]*$)/g, `$1$2${FILTRADO}$2`],
  [/(failed to parse [^(\n]{0,60}\()(?!\[Filtrado)(?:[^\n]*\)|[^]*$)/g, `$1${FILTRADO})`],
  [/(CONTEXT: |JSON Parse error: )(?!\[Filtrado)[^]*$/g, `$1${FILTRADO}`],
];
/** O que vem entre aspas antes destas frases é o que foi recebido. */
const DEPOIS_DO_VALOR = [" is not valid JSON", " is an invalid header value"];

function semValorAntes(texto: string, frase: string): string {
  const fim = texto.lastIndexOf(frase);
  if (fim < 0) return texto;
  const inicio = texto.indexOf('"');
  return inicio < 0 || inicio > fim ? texto : `${texto.slice(0, inicio)}"${FILTRADO}"${texto.slice(fim)}`;
}

/** `Key (email)=(x)`: o valor some, e o UUID fica. */
const VALOR_DA_CHAVE = /\)=\(([^]*\)|[^]*$)/g;
function semValorDaChave(texto: string): string {
  return texto.replace(VALOR_DA_CHAVE, (_tudo, valor: string) => {
    const uuids = valor.match(SO_UUID) ?? [];
    const sobra = valor.replace(SO_UUID, "").replace(/[\s,)]/g, "");
    return `)=(${[...uuids, ...(sobra ? [FILTRADO] : [])].join(", ")})`;
  });
}

const URL_NO_TEXTO = /([a-z][a-z0-9+.-]{1,20}:\/\/)([^\s"<>`]+)/gi;
/** Começo da busca ou do `#`, também quando o endereço vem codificado dentro de outro. */
const CORTE = /[?#]|%(?:25){0,3}(?:3F|23)/i;
const BUSCA_NO_TEXTO = /(\?|%(?:25){0,3}3F)(?!\[Filtrado)(?=[^\s"<>`=]{0,200}(?:=|%3D))[^\s"<>`]+/gi;
/** Trecho do caminho que abre o pedido de uma pessoa, a origem de uma venda ou um grupo. Arquivo, API e nome de rota ficam. */
const CAMINHO_SECRETO = /((?:api|lib|components|painel|admin)\/rastreio\/)|(\/rastreio\/|\/api\/jornada\/codigo\/|chat\.whatsapp\.com\/)([^\s"'<>`?#]+)/gi;
const ARQUIVO_DE_CODIGO = /\.[cm]?[jt]sx?(?:\W|$)/;

const semCaminhoSecreto = (texto: string) =>
  texto.replace(CAMINHO_SECRETO, (tudo: string, fica: string | undefined, comeco: string, resto: string) =>
    fica || resto.startsWith("[") || (/rastreio/i.test(comeco) && ARQUIVO_DE_CODIGO.test(resto)) ? tudo : comeco + FILTRADO,
  );

/** O primeiro grupo é o que vem antes e fica. */
const CREDENCIAIS: RegExp[] = [
  /()-----BEGIN [^-\n]{1,40}-----(?:[^]*?-----END [^-\n]{1,40}-----|[^]*$)/g,
  /()eyJ[\w-]{5,}(?:\.[\w-]*)*/g,
  /(\bBearer\s{1,3})(?!\[Filtrado|\s)[^\s"',;]+/gi,
  /(\bBasic\s{1,3})(?=[^\s]{0,200}[\dA-Z=])[A-Za-z0-9+/_-]{8,}={0,2}/g,
  /(^|[^A-Za-z0-9])(?:(?:sk|pk|rk|whsec|sb|sbp|gh[a-z]|github_pat|shp[a-z]{2}|xox[a-z]|GOCSPX)[_-][\w-]{4,}|re_[\w-]{8,}|EAA[A-Za-z0-9]{10,}|AIza[\w-]{10,}|AKIA[A-Z0-9]{8,}|ya29\.[\w-]+)/g,
  /(^|[^A-Za-z0-9+/])[A-Za-z0-9+/]{20,}={1,2}/g,
];
const BASE64 = /[A-Za-z0-9+/]{24,}/g;
const EMAIL = /[\p{L}\p{N}._%+'*-]{1,64}(?:@|%(?:25){0,3}40)[\p{L}\p{N}-]{1,63}(?:\.[\p{L}\p{N}-]{1,63}){1,6}/giu;
const IPV4 = /(^|[^\d.])(?!127\.0\.0\.1(?!\d))(?:\d{1,3}\.){3}\d{1,3}(?!\.?\d)/g;
const IPV6 = /(^|\W)[0-9a-f]{1,4}(?::[0-9a-f]{0,4}){3,7}(?!\w)/gi;

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?![0-9a-f])";
const ARQUIVO_NOSSO = "_next\\/static\\/[\\w\\/.\\-\\[\\]()%]{1,200}\\.(?:js|css)";
const DATA = "(?:19|20)\\d\\d-[01]\\d-[0-3]\\d(?!\\d)(?:[T ]\\d\\d:\\d\\d(?::\\d\\d(?:[.,]\\d{1,9})?)?)?";
const SO_UUID = new RegExp(UUID, "gi");
const LONGOS = new RegExp(`(${ARQUIVO_NOSSO}|${UUID})|[A-Za-z0-9_-]{16,}`, "gi");
const numeros = (separador: string) =>
  new RegExp(`(${ARQUIVO_NOSSO}|${UUID}|${DATA})|[+(]{0,2}\\d(?:${separador}{0,3}\\d){9,}|\\d{4,5}-\\d{4}(?!\\d)|\\d{5}-\\d{3}(?!\\d)|9\\d{4}[ _]?\\d{4}(?!\\d)`, "gi");
const NUMEROS = numeros("[\\s().\\/_\\-\\u2010-\\u2015]");
const NUMEROS_CORRIDOS = numeros("[\\s()]");

/** Quanto o trecho troca entre minúscula, maiúscula e número. Texto escrito por gente troca pouco. */
function mistura(trecho: string): number {
  const classe = (c: string) => (c >= "a" ? 0 : c >= "A" ? 1 : 2);
  let trocas = 0;
  for (let i = 1; i < trecho.length; i += 1) if (classe(trecho[i]) !== classe(trecho[i - 1])) trocas += 1;
  return trocas / trecho.length;
}

/** Sequência que ninguém escreveu à mão: chave, hash, código. Nome de coluna, de função e de índice não é. */
function ehAleatorio(trecho: string): boolean {
  const digitos = trecho.replace(/\D/g, "").length;
  if (digitos === 0) return mistura(trecho) >= 0.5;
  if (/[a-f]/i.test(trecho) && /^[0-9a-f]+$/i.test(trecho)) return true;
  const junto = trecho.replace(/[_-]/g, "");
  const proporcao = mistura(junto);
  const maior = Math.max(...trecho.split(/[_-]/).map((p) => p.length));
  if (maior >= 16 && digitos >= 2 && proporcao >= 0.2) return true;
  return proporcao >= (digitos >= 3 && !/[A-Z]/.test(junto) ? 0.25 : 0.4);
}

function semAleatorio(texto: string): string {
  return texto.replace(LONGOS, (achado: string, fica: string | undefined) => {
    if (fica) return achado;
    const uuids = achado.match(SO_UUID) ?? [];
    return achado.split(SO_UUID).map((parte, i) => (parte.length >= 16 && ehAleatorio(parte) ? FILTRADO : parte) + (uuids[i] ?? "")).join("");
  });
}

/** `versoes`: texto cheio de versão, em que "131.0.6778.205" não é IP nem telefone. `nomes`: nome de função, que não é chave. */
export function mascararTexto(bruto: string, { maximo = MAXIMO, versoes = false, nomes = false }: { maximo?: number; versoes?: boolean; nomes?: boolean } = {}): string {
  const cortou = bruto.length > maximo + SOBRA;
  let texto = cortou ? bruto.slice(0, maximo + SOBRA) : bruto;

  texto = texto.replace(URL_NO_TEXTO, (_tudo, esquema: string, resto: string) => {
    const corte = resto.search(CORTE);
    const base = (corte < 0 ? resto : resto.slice(0, corte)).replace(/^[^/]*@/, `${FILTRADO}@`);
    return esquema + base + (corte < 0 ? "" : `${resto[corte]}${FILTRADO}`);
  });
  texto = semCaminhoSecreto(texto.replace(BUSCA_NO_TEXTO, `$1${FILTRADO}`));
  for (const frase of DEPOIS_DO_VALOR) texto = semValorAntes(texto, frase);
  texto = semValorDaChave(texto);
  for (const [frase, troca] of FRASES) texto = texto.replace(frase, troca);
  texto = texto.replace(COOKIE, `$1 ${FILTRADO}`);
  for (const credencial of CREDENCIAIS) texto = texto.replace(credencial, `$1${FILTRADO}`);
  texto = semValorDeCampo(texto).replace(EMAIL, FILTRADO);
  if (!versoes) texto = texto.replace(IPV4, `$1${FILTRADO}`);
  texto = texto.replace(IPV6, `$1${FILTRADO}`);
  if (!nomes) {
    texto = texto.replace(BASE64, (trecho) => (/[+/]/.test(trecho) && /\d/.test(trecho) && mistura(trecho.replace(/[+/]/g, "")) >= 0.4 ? FILTRADO : trecho));
    texto = semAleatorio(texto);
  }
  texto = texto.replace(versoes ? NUMEROS_CORRIDOS : NUMEROS, (achado: string, fica: string | undefined) => (fica ? achado : FILTRADO));

  return cortou ? `${texto.slice(0, -SOBRA)}… [cortado]` : texto;
}

const semBusca = (endereco: string) => endereco.slice(0, MAXIMO).split(CORTE, 1)[0].replace(/^([a-z][a-z0-9+.-]{1,20}:)?\/\/[^/]*@/i, "$1//");

/** Endereço: sem busca, sem `#`, sem usuário e senha, e com o trecho secreto do caminho trocado. */
export function limparEndereco(endereco: string): string {
  if (/^\s*(?:data|javascript):/i.test(endereco)) return `data:${FILTRADO}`;
  return mascararTexto(semBusca(endereco));
}

/** Arquivo da pilha: o hash do nome fica (é ele que acha a linha), e a página que serviu de arquivo perde a busca. */
export function limparArquivo(arquivo: string): string {
  if (/^\s*(?:data|javascript):/i.test(arquivo)) return `data:${FILTRADO}`;
  return semCaminhoSecreto(semBusca(arquivo)).replace(EMAIL, FILTRADO);
}
