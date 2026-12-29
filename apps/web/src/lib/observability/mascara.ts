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

const SEGREDO = "senha|password|passwd|passphrase|pwd|token|secret|segredo|api[_-]?key|chave|credential|credencia|signature|assinatura|hmac|authorization";
const PESSOA = "nome|sobrenome|(?:first|last|full|display|push|customer|contact|profile|user|owner|lead|client)[_-]?name|endere[cç]o|address|logradouro|bairro|cep|zip[_-]?code|postal[_-]?code|nascimento|birth[_-]?(?:day|date)";
/** Só mascaram o que vem entre aspas: em frase solta são palavras comuns. */
const CONTEUDO = "cliente|e-?mail|telefone|phone|celular|fone|whatsapp|cpf|cnpj|cart[aã]o|card[_-]?number|cvv|(?:remote[_-]?)?jid|text|texto|body|corpo|content|conte[uú]do|caption|legenda|mensagem|payload";

/** Nome de campo que nunca leva o valor junto, seja qual for o tipo dele. */
const CAMPO_SENSIVEL = new RegExp(`${SEGREDO}|cookie|${PESSOA}|${CONTEUDO}`, "i");
export const ehCampoSensivel = (campo: string): boolean => CAMPO_SENSIVEL.test(campo);

const COOKIE = /(cookie[\w-]{0,10}\\*["'`]?\s{0,3}(?:=>|[:=]))[^\n]+/gi;
const CAMPO = new RegExp(`(?:(${SEGREDO})|(?<![A-Za-z])(?:(${PESSOA})|${CONTEUDO})|(?<!\\w)name)[\\w-]{0,40}\\\\*["'\`]?\\]?\\s{0,3}(?:=>|[:=])[^\\S\\n]{0,3}`, "gi");
const ABERTURA = /[[({\s]{0,10}/y;
const ASPAS = /\\*["'`]/y;
const ATE_O_ESPACO = /[^\s,;&"'}\])]*/y;
const ATE_A_VIRGULA = /[^,;&\n}\]]*/y;
/** `name` também é o nome do erro, que é o que interessa. */
export const NOME_DE_ERRO = /^\w{0,60}(?:Error|Exception)$/;

const ler = (padrao: RegExp, texto: string, onde: number): string => {
  padrao.lastIndex = onde;
  return padrao.exec(texto)?.[0] ?? "";
};

/** `senha=x`, `"password":"x"`, `{ nome: 'x' }`: troca o valor e deixa o nome do campo. Aspas que não fecham levam o resto. */
function semValorDeCampo(texto: string): string {
  let saida = "";
  let feito = 0;
  CAMPO.lastIndex = 0;
  for (let achado = CAMPO.exec(texto); achado; achado = CAMPO.exec(texto)) {
    let inicio = CAMPO.lastIndex;
    if (texto.startsWith(FILTRADO, inicio)) continue;
    inicio += ler(ABERTURA, texto, inicio).length;
    const aspas = ler(ASPAS, texto, inicio);
    let fim: number;
    if (aspas) {
      inicio += aspas.length;
      fim = texto.indexOf(aspas, inicio);
      while (fim > 0 && texto[fim - 1] === "\\") fim = texto.indexOf(aspas, fim + 1);
      if (fim < 0) fim = texto.length;
      if (/^name/i.test(achado[0]) && NOME_DE_ERRO.test(texto.slice(inicio, fim))) continue;
    } else if (achado[1] || achado[2]) {
      fim = inicio + ler(achado[1] ? ATE_O_ESPACO : ATE_A_VIRGULA, texto, inicio).length;
    } else continue;
    if (fim > inicio) {
      saida += texto.slice(feito, inicio) + FILTRADO;
      feito = fim;
    }
    CAMPO.lastIndex = fim;
  }
  return saida + texto.slice(feito);
}

/** Frases do banco e do `JSON.parse` que repetem o valor recebido. */
const FRASES: [RegExp, string][] = [
  [/\)=\((?!\[Filtrado\]\))(?:[^]*\)|[^]*$)/g, `)=(${FILTRADO})`],
  [/(Failing row contains )(?!\[Filtrado)[^]*$/g, `$1${FILTRADO}`],
  [/((?:invalid input [^:\n]{0,80}|out of range|malformed [^:\n]{0,40}): )(?!"\[Filtrado)"(?:[^\n]*"|[^]*$)/g, `$1"${FILTRADO}"`],
  [/(JSON Parse error: )(?!\[Filtrado)[^]*$/g, `$1${FILTRADO}`],
];
const NAO_E_JSON = " is not valid JSON";

const URL_NO_TEXTO = /(?<![a-z0-9+.-])([a-z][a-z0-9+.-]{1,20}:\/\/)([^\s"<>`]+)/gi;
const BUSCA_NO_TEXTO = /\?(?!\[Filtrado)(?=[^\s"<>`=]{0,200}=)[^\s"<>`]+/g;
/** Trecho do caminho que abre o pedido de uma pessoa, a origem de uma venda ou um grupo. Arquivo e nome de rota ficam. */
const CAMINHO_SECRETO =
  /((?<!\/(?:api|lib|components|painel|admin))\/rastreio\/|\/api\/jornada\/codigo\/|chat\.whatsapp\.com\/)(?!\[)(?![^\s"'<>?#]{0,200}\.[cm]?[jt]sx?(?![\w]))[^\s"'<>`?#]+/gi;

const CREDENCIAIS: RegExp[] = [
  /eyJ[\w-]{5,}(?:\.[\w-]*)*/g,
  /(?<=\bBearer\s{1,3})(?!\[Filtrado|\s)[^\s"',;]+/gi,
  /(?<=\bBasic\s{1,3})(?=[^\s]{0,200}[\dA-Z=])[A-Za-z0-9+/_-]{8,}={0,2}/g,
  /(?<![A-Za-z0-9])(?:(?:sk|pk|rk|whsec|sb|sbp|gh[a-z]|github_pat|shp[a-z]{2}|xox[a-z])[_-][\w-]{4,}|re_[\w-]{8,}|EAA[A-Za-z0-9]{10,}|AIza[\w-]{10,}|ya29\.[\w-]+)/g,
  /(?<![A-Za-z0-9+/])[A-Za-z0-9+/]{20,}={1,2}/g,
];
const EMAIL = /[\p{L}\p{N}._%+'-]{1,64}(?:@|%40)[\p{L}\p{N}-]{1,63}(?:\.[\p{L}\p{N}-]{1,63}){1,6}/giu;
const IPV4 = /(?<![\d.])(?!127\.0\.0\.1(?!\d))(?:\d{1,3}\.){3}\d{1,3}(?!\.?\d)/g;
const IPV6 = /(?<![\w:])[0-9a-f]{1,4}(?::[0-9a-f]{0,4}){3,7}(?![\w:])/gi;

const UUID = "(?<![0-9a-f])[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?![0-9a-f])";
const ARQUIVO_NOSSO = "_next\\/static\\/[\\w\\/.\\-\\[\\]()%]{1,200}\\.(?:js|css)";
const DATA = "(?<!\\d)(?:19|20)\\d\\d-[01]\\d-[0-3]\\d(?!\\d)(?:[T ]\\d\\d:\\d\\d(?::\\d\\d(?:[.,]\\d{1,9})?)?)?";
const SO_UUID = new RegExp(UUID, "gi");
const LONGOS = new RegExp(`(${ARQUIVO_NOSSO}|${UUID})|[A-Za-z0-9_-]{16,}`, "gi");
const numeros = (separador: string) =>
  new RegExp(`(${ARQUIVO_NOSSO}|${UUID}|${DATA})|[+(]{0,2}\\d(?:${separador}{0,3}\\d){9,}|(?<!\\d)\\d{4,5}-\\d{4}(?!\\d)|(?<!\\d)9\\d{8}(?!\\d)`, "gi");
const NUMEROS = numeros("[\\s().\\/\\-\\u2010-\\u2015]");
const NUMEROS_CORRIDOS = numeros("[\\s()]");

/** Sequência que ninguém escreveu à mão: chave, hash, código. Nome de coluna, de função e de índice não é. */
function ehAleatorio(trecho: string): boolean {
  const digitos = trecho.replace(/\D/g, "").length;
  const letras = trecho.replace(/[^A-Za-z]/g, "");
  if (digitos > 0 && letras !== "" && /^[0-9a-f]+$/i.test(trecho)) return true;
  const junto = trecho.replace(/[_-]/g, "");
  let trocas = 0;
  const classe = (c: string) => (c >= "a" ? 0 : c >= "A" ? 1 : 2);
  for (let i = 1; i < junto.length; i += 1) if (classe(junto[i]) !== classe(junto[i - 1])) trocas += 1;
  const proporcao = trocas / junto.length;
  const maior = Math.max(...trecho.split(/[_-]/).map((p) => p.length));
  if (maior >= 16 && digitos >= 2 && proporcao >= 0.2) return true;
  if (digitos >= 3 && !/[A-Z]/.test(junto)) return proporcao >= 0.25;
  return proporcao >= 0.4;
}

function semAleatorio(texto: string): string {
  return texto.replace(LONGOS, (achado: string, fica: string | undefined) => {
    if (fica) return achado;
    const uuids = achado.match(SO_UUID) ?? [];
    return achado.split(SO_UUID).map((parte, i) => (parte.length >= 16 && ehAleatorio(parte) ? FILTRADO : parte) + (uuids[i] ?? "")).join("");
  });
}

function semJson(texto: string): string {
  const fim = texto.lastIndexOf(NAO_E_JSON);
  if (fim < 0) return texto;
  const inicio = texto.indexOf('"');
  return inicio < 0 || inicio > fim ? texto : `${texto.slice(0, inicio)}"${FILTRADO}"${texto.slice(fim)}`;
}

const semCaminhoSecreto = (texto: string) => texto.replace(CAMINHO_SECRETO, (tudo: string, comeco: string) => (tudo === comeco + FILTRADO ? tudo : comeco + FILTRADO));

/** `versoes` é para o texto cheio de versão (navegador, sistema): "131.0.6778.205" não é IP nem telefone. */
export function mascararTexto(bruto: string, { maximo = MAXIMO, versoes = false }: { maximo?: number; versoes?: boolean } = {}): string {
  const cortou = bruto.length > maximo + SOBRA;
  let texto = cortou ? bruto.slice(0, maximo + SOBRA) : bruto;

  texto = texto.replace(URL_NO_TEXTO, (_tudo, esquema: string, resto: string) => {
    const corte = resto.search(/[?#]/);
    const base = (corte < 0 ? resto : resto.slice(0, corte)).replace(/^[^/@]*@/, `${FILTRADO}@`);
    return esquema + base + (corte < 0 ? "" : `${resto[corte]}${FILTRADO}`);
  });
  texto = semCaminhoSecreto(texto.replace(BUSCA_NO_TEXTO, `?${FILTRADO}`));
  texto = semJson(texto);
  for (const [frase, troca] of FRASES) texto = texto.replace(frase, troca);
  texto = texto.replace(COOKIE, `$1 ${FILTRADO}`);
  for (const credencial of CREDENCIAIS) texto = texto.replace(credencial, FILTRADO);
  texto = semValorDeCampo(texto).replace(EMAIL, FILTRADO);
  if (!versoes) texto = texto.replace(IPV4, FILTRADO);
  texto = semAleatorio(texto.replace(IPV6, FILTRADO));
  texto = texto.replace(versoes ? NUMEROS_CORRIDOS : NUMEROS, (achado: string, fica: string | undefined) => (fica ? achado : FILTRADO));

  return cortou ? `${texto.slice(0, -SOBRA)}… [cortado]` : texto;
}

const semBusca = (endereco: string) => endereco.slice(0, MAXIMO).split(/[?#]/, 1)[0].replace(/^([a-z][a-z0-9+.-]{1,20}:)?\/\/[^/@]*@/i, "$1//");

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
