/**
 * O que pode sair num relatório de erro.
 *
 * É uma lista do que sai, e não do que não sai: o SDK muda de versão e põe campo novo sem avisar, e o que não está aqui fica
 * em casa. O relatório é montado do zero, em vez de apagado aos pedaços.
 *
 * Sai o que acha o defeito: tipo do erro, pilha, rota, método, status, ambiente e navegador. Nunca o corpo do pedido, os
 * cookies, a busca do endereço nem quem é a pessoa.
 */

import { FILTRADO, NOME_DE_ERRO, ehCampoSensivel, limparArquivo, limparEndereco, mascararTexto } from "./mascara";

type Registro = Record<string, unknown>;

const ehRegistro = (valor: unknown): valor is Registro => typeof valor === "object" && valor !== null && !Array.isArray(valor);
const lista = (valor: unknown): unknown[] => (Array.isArray(valor) ? valor : []);

/** Copia só os campos da lista, cada um pela sua regra. O que a regra devolve `undefined` não entra. */
function escolher(origem: unknown, regras: Record<string, (valor: unknown) => unknown>): Registro | undefined {
  if (!ehRegistro(origem)) return undefined;
  const saida: Registro = {};
  for (const [campo, regra] of Object.entries(regras)) {
    const valor = origem[campo];
    const limpo = valor === undefined || valor === null ? undefined : regra(valor);
    if (limpo !== undefined) saida[campo] = limpo;
  }
  return Object.keys(saida).length > 0 ? saida : undefined;
}

const texto = (valor: unknown) => (typeof valor === "string" ? mascararTexto(valor) : undefined);
const linha = (valor: unknown) => (typeof valor === "string" ? mascararTexto(valor, { maximo: 300 }) : undefined);
const funcao = (valor: unknown) => (typeof valor === "string" ? mascararTexto(valor, { maximo: 300, nomes: true }) : undefined);
const linhas = (valor: unknown) => (Array.isArray(valor) ? valor.slice(0, 10).map((l) => linha(l) ?? "") : undefined);
const versao = (valor: unknown) => (typeof valor === "string" ? mascararTexto(valor, { maximo: 500, versoes: true }) : undefined);
const endereco = (valor: unknown) => (typeof valor === "string" ? limparEndereco(valor) : undefined);
const arquivo = (valor: unknown) => (typeof valor === "string" ? limparArquivo(valor) : undefined);
const numero = (valor: unknown) => (typeof valor === "number" ? valor : undefined);
const simNao = (valor: unknown) => (typeof valor === "boolean" ? valor : undefined);
/** Valor nosso ou do SDK, sem dado de ninguém: o id do relatório, o ambiente, a versão do deploy. */
const nosso = (valor: unknown) => (typeof valor === "string" ? valor.slice(0, 200) : numero(valor));
const metodo = (valor: unknown) => (typeof valor === "string" && /^[A-Za-z]{1,10}$/.test(valor) ? valor : undefined);
const hex = (valor: unknown) => (typeof valor === "string" && /^[0-9a-f]{16,32}$/.test(valor) ? valor : undefined);

/** Campos de um objeto lançado que contam o que quebrou. O texto de qualquer outro campo não sai. */
const CAMPO_DE_ERRO = /^(code|message|details?|hint|status|statusCode|statusText|type|digest|stack|cause|error|error_code|error_description|reason|method)$/;

/** Objeto indexado por e-mail, telefone ou nome de gente: o nome do campo também é dado. */
const nomeDeCampo = (nome: string) => (/^[\w$.-]{1,60}$/.test(nome) ? mascararTexto(nome) : FILTRADO);

const FUNDO = 6;
const LARGURA = 50;

/** Desce em objeto e lista. `conhecido`: o contexto é do SDK, e o texto dos campos dele sai mascarado. */
function descer(valor: unknown, campo: string, conhecido: boolean, nivel = 0): unknown {
  if (valor === null || typeof valor === "boolean") return valor;
  if (ehCampoSensivel(campo)) return FILTRADO;
  if (typeof valor === "number") return conhecido || mascararTexto(String(valor)) === String(valor) ? valor : FILTRADO;
  if (typeof valor === "string") {
    if (conhecido) return versao(valor);
    if (CAMPO_DE_ERRO.test(campo) || (campo === "name" && NOME_DE_ERRO.test(valor))) return mascararTexto(valor);
    return FILTRADO;
  }
  if (typeof valor !== "object" || nivel >= FUNDO) return undefined;
  if (Array.isArray(valor)) return valor.slice(0, LARGURA).map((v) => descer(v, campo, conhecido, nivel + 1) ?? null);
  const saida: Registro = {};
  for (const [nome, v] of Object.entries(valor).slice(0, LARGURA)) {
    const limpo = descer(v, nome, conhecido, nivel + 1);
    if (limpo !== undefined && nome !== "__proto__") saida[nomeDeCampo(nome)] = limpo;
  }
  return saida;
}

const contexto = (valor: unknown) => (ehRegistro(valor) ? descer(valor, "", true) : undefined);

const CONTEXTOS: Record<string, (valor: unknown) => unknown> = {
  trace: (v) => escolher(v, { trace_id: hex, span_id: hex, parent_span_id: hex }),
  nextjs: (v) => escolher(v, { request_path: endereco, router_path: endereco, router_kind: linha, route_type: linha }),
  react: (v) => escolher(v, { version: versao, componentStack: texto }),
  runtime: contexto,
  os: contexto,
  device: contexto,
  app: contexto,
  browser: contexto,
  culture: contexto,
  cloud_resource: contexto,
};

const CABECALHOS: Record<string, (valor: unknown) => unknown> = {
  "content-type": linha,
  "content-length": linha,
  accept: linha,
  "user-agent": versao,
  host: linha,
  "x-tenant-id": linha,
  "x-vercel-id": nosso,
};

function cabecalhos(valor: unknown): unknown {
  if (!ehRegistro(valor)) return undefined;
  return escolher(Object.fromEntries(Object.entries(valor).map(([nome, v]) => [nome.toLowerCase(), v])), CABECALHOS);
}

const QUADRO: Record<string, (valor: unknown) => unknown> = {
  filename: arquivo,
  abs_path: arquivo,
  module: arquivo,
  function: funcao,
  lineno: numero,
  colno: numero,
  in_app: simNao,
  platform: nosso,
  debug_id: nosso,
  context_line: linha,
  pre_context: linhas,
  post_context: linhas,
};
const pilha = (valor: unknown) => (ehRegistro(valor) ? { frames: lista(valor.frames).map((q) => escolher(q, QUADRO) ?? {}) } : undefined);

const ERRO: Record<string, (valor: unknown) => unknown> = {
  type: linha,
  value: texto,
  module: arquivo,
  thread_id: nosso,
  stacktrace: pilha,
  mechanism: (v) => escolher(v, { type: nosso, handled: simNao, synthetic: simNao, source: nosso, exception_id: numero, parent_id: numero, is_exception_group: simNao }),
};
const erros = (valor: unknown) => (ehRegistro(valor) ? { values: lista(valor.values).map((e) => escolher(e, ERRO) ?? {}) } : undefined);

const DADOS_DO_PASSO: Record<string, (valor: unknown) => unknown> = {
  method: metodo,
  "http.method": metodo,
  url: endereco,
  from: endereco,
  to: endereco,
  status_code: numero,
  request_body_size: numero,
  response_body_size: numero,
};
/** O clique leva o `aria-label` e o título do que foi clicado, que podem ter o nome de alguém. */
const ROTULO = /\[(?:aria-label|type|name|title|alt)="(?:[^]*"\]|[^]*$)/g;

function passo(valor: unknown): Registro | undefined {
  const clique = ehRegistro(valor) && String(valor.category).startsWith("ui.");
  return escolher(valor, {
    timestamp: nosso,
    type: nosso,
    category: linha,
    level: nosso,
    event_id: nosso,
    message: (m) => (typeof m === "string" ? texto(clique ? m.slice(0, 1000).replace(ROTULO, "[…]") : m) : undefined),
    data: (d) => escolher(d, DADOS_DO_PASSO),
  });
}

/** O mapa do código-fonte é achado por aqui. */
const mapas = (valor: unknown) =>
  ehRegistro(valor) ? { images: lista(valor.images).map((i) => escolher(i, { type: nosso, code_file: arquivo, debug_id: nosso }) ?? {}) } : undefined;

const etiquetas = (valor: unknown) => {
  if (!ehRegistro(valor)) return undefined;
  const pares = Object.entries(valor).slice(0, LARGURA).filter(([, v]) => ["string", "number", "boolean"].includes(typeof v));
  return Object.fromEntries(pares.map(([nome, v]) => [nomeDeCampo(nome), ehCampoSensivel(nome) ? FILTRADO : mascararTexto(String(v), { maximo: 300 })]));
};

/** Manda o Sentry não guardar o IP de quem mandou: sem isto ele anota o de quem abriu a página. */
export const SEM_IP = { infer_ip: "never" } as const;

const RELATORIO: Record<string, (valor: unknown) => unknown> = {
  event_id: nosso,
  timestamp: nosso,
  platform: nosso,
  level: nosso,
  environment: nosso,
  release: nosso,
  dist: nosso,
  server_name: linha,
  transaction: endereco,
  message: texto,
  logentry: (v) => escolher(v, { message: texto }),
  fingerprint: (v) => lista(v).map((f) => linha(f) ?? ""),
  tags: etiquetas,
  exception: erros,
  request: (v) => escolher(v, { method: metodo, url: endereco, headers: cabecalhos }),
  breadcrumbs: (v) => lista(v).flatMap((p) => passo(p) ?? []),
  contexts: (v) => escolher(v, CONTEXTOS),
  extra: (v) => (ehRegistro(v) ? descer(v, "", false) : undefined),
  modules: contexto,
  debug_meta: mapas,
  sdk: (v) => ({ ...escolher(v, { name: nosso, version: nosso, integrations: (i) => lista(i).map(nosso), packages: (p) => lista(p).map((q) => escolher(q, { name: nosso, version: nosso })) }), settings: SEM_IP }),
};

const tentar = <T>(ler: () => T): T | undefined => {
  try {
    return ler();
  } catch {
    return undefined;
  }
};

/** O filtro quebrou: sai o tipo do erro, a pilha e a rota, sem texto nenhum. Cada pedaço por si, porque o próprio relatório pode ser o que quebra. */
function minimo(evento: unknown): Registro {
  const e = evento as Registro;
  const identificador = (valor: unknown) => (typeof valor === "string" && /^[\w$.-]{1,100}$/.test(valor) ? valor : undefined);
  const quadro = { filename: arquivo, function: (v: unknown) => (typeof v === "string" && /^[\w$.<>\[\] ]{1,200}$/.test(v) ? v : undefined), lineno: numero, colno: numero, in_app: simNao, debug_id: identificador };
  const saida: Registro = { tags: { filtro: "quebrou" } };
  const pedacos: Record<string, () => unknown> = {
    ...Object.fromEntries(["event_id", "platform", "level", "environment", "release"].map((campo) => [campo, () => identificador(e[campo])])),
    timestamp: () => numero(e.timestamp),
    transaction: () => endereco(e.transaction),
    exception: () =>
      ehRegistro(e.exception)
        ? { values: lista(e.exception.values).map((v) => tentar(() => escolher(v, { type: identificador, stacktrace: (p) => ({ frames: lista((p as Registro).frames).map((q) => tentar(() => escolher(q, quadro)) ?? {}) }) })) ?? {}) }
        : undefined,
    debug_meta: () => mapas(e.debug_meta),
  };
  for (const [campo, ler] of Object.entries(pedacos)) {
    const valor = tentar(ler);
    if (valor !== undefined) saida[campo] = valor;
  }
  return saida;
}

/** Nunca lança: roda no caminho do erro, e se estourasse o erro original sumiria. */
export function limparRelatorio(evento: unknown): Registro {
  try {
    return escolher(evento, RELATORIO) ?? {};
  } catch {
    return minimo(evento);
  }
}
