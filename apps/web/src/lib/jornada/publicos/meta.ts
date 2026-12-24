import "server-only";

import { randomUUID } from "node:crypto";

import { zernioApiKey } from "@/lib/ig/segredos";
import { ZernioError } from "@/lib/ig/transport/types";
import { conexaoDaMeta, marcarEscrita } from "@/lib/stores/jornada-gasto-meta";
import { telefonesDosHashes } from "@/lib/stores/jornada-publicos";

import { abrirContato } from "./contato-selado";
import type { Acesso, Destino, FalhaDoDestino, Medida } from "./destino";
import { FORMA, hashesParaMeta, linhasDaZernio, numerosPorHash, type Forma } from "./meta-forma";
import { clienteDePublicos, type ClienteDePublicos, type FalhaDaZernio } from "./meta-zernio";
import type { Liberada } from "./regra";

/**
 * Públicos personalizados da Meta, pela Zernio. Ela aceita o pedido e a Meta o aplica depois, sem dar um resultado por pedido:
 * quem diz que acabou é a leitura da própria lista, uma hora depois (`medir`).
 */

const DIA_MS = 24 * 3_600_000;
const MAX_LINHAS = 10_000;
/** Dez contatos por pessoa: mil pessoas sempre cabem num pedido. */
const PESSOAS_POR_PEDIDO = 1_000;
/** A lista de clientes não vence na Meta. Mandar de novo alcança quem criou conta lá depois. */
const RENOVAR_DIAS = 180;
const MINIMO = 100;
/** Abaixo disto a Meta arredonda para cima ("menos de 1.000"), e uma porcentagem seria inventada. */
const PISO_DA_CONTAGEM = 1_000;
/** No fim do id de um pedido de saída em que a Meta não leu alguma linha. */
const INCOMPLETO = "incompleto";
const ID = /^[\w-]{1,64}$/;

/** "Pare": a cota da chave da Girumo na Zernio, de todas as lojas. O limite da Meta é por conta, e para só a loja. */
export type FreioDaZernio = { parado: boolean };
export type AcessoAMeta = Acesso & { tenantId: string; conexao: string; medidas: Map<string, Promise<Leitura>> };
/** `null`: a Meta respondeu, e não dá para dizer. */
type Leitura = Medida | "sumiu" | FalhaDoDestino | null;
const ehFalha = (l: Leitura): l is FalhaDoDestino => typeof l === "object" && l !== null && "tipo" in l;

export const DEPS_DA_META = {
  conexao: conexaoDaMeta,
  cliente: (): Omit<ClienteDePublicos, "urlDeConexao"> | null => {
    const apiKey = zernioApiKey();
    return apiKey ? clienteDePublicos({ apiKey }) : null;
  },
  soLeitura: (tenantId: string) => marcarEscrita(tenantId, false),
  telefones: telefonesDosHashes,
  abrirContato,
  forma: FORMA as Forma,
};
export type DepsDaMeta = typeof DEPS_DA_META;

const falha = (tipo: FalhaDoDestino["tipo"], codigo: string): FalhaDoDestino => ({ ok: false, tipo, codigo });

/** Limite da Meta, que pode vir dentro de um 400. */
const LIMITE = new Set([4, 17, 32, 613]);
const ehLimite = (c: number | null) => c !== null && (LIMITE.has(c) || (c >= 80_000 && c <= 80_014));
const TERMOS = new Set([1870034, 1870090]);
const SEM_GERENCIADOR = 1870050;
/** A lista ainda está recebendo o pedido anterior. */
const OCUPADA = 1870145;
const RECONECTAR = new Set(["reconnect_required", "token_expired", "account_not_found", "ads_connection_required", "account_parked"]);

/** Puro: o que a recusa quer dizer para a rodada. */
export function lerFalha(f: FalhaDaZernio): FalhaDoDestino {
  const { status, codigo, meta } = f;
  if (codigo === "custom_audience_terms_not_accepted" || (meta && (TERMOS.has(meta.sub ?? 0) || meta.codigo === 2663))) return falha("recusa", "meta termos");
  if (meta?.sub === SEM_GERENCIADOR) return falha("recusa", "meta sem_gerenciador");
  if (codigo === "ads_connection_read_only") return falha("conexao", "meta so_leitura");
  if (codigo === "ad_account_not_selected") return falha("conexao", "meta sem conta");
  if (status === 429 || ehLimite(meta?.codigo ?? null) || meta?.sub === OCUPADA) return falha("espera", "meta limite");
  if (RECONECTAR.has(codigo) || meta?.codigo === 190) return falha("conexao", "meta sem conexao");
  if (codigo === "insufficient_permissions" || meta?.codigo === 200 || meta?.codigo === 294 || meta?.codigo === 10) return falha("recusa", "meta sem_permissao");
  // A lista continua entre as da conta (quem chama confere antes): falta acesso a ela, ou a Zernio perdeu o id.
  if (semObjeto(meta)) return falha("recusa", "meta sem_permissao");
  if (codigo === "audience_not_found") return falha("recusa", "meta sem id");
  // 401 e 402 são da chave e da conta da Girumo na Zernio: a loja não tem o que fazer.
  if (status === 0 || status === 401 || status === 402 || status === 408 || status >= 500) return falha("espera", "meta sem resposta");
  return falha("recusa", `meta ${meta?.codigo ? `${meta.codigo}${meta.sub ? `/${meta.sub}` : ""}` : codigo}`);
}

/** "Não existe, ou você não tem acesso": sozinho não prova que a lista foi apagada. */
const semObjeto = (m: FalhaDaZernio["meta"]) => (m?.codigo === 100 && m.sub === 33) || m?.codigo === 803;
const talvezApagada = (f: FalhaDaZernio) => f.codigo === "audience_not_found" || semObjeto(f.meta);
const NOSSA = "Girumo · ";

type Objeto = Record<string, unknown>;
const objeto = (v: unknown): Objeto | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Objeto) : null);
const numero = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null);

/** A lista como a Zernio a lê na Meta. Puro. 300 e 441: ainda processando; `delivery_status` 300: pequena demais para uso. */
export function lerMedida(json: unknown): Medida {
  const { audience, platformData } = (json ?? {}) as { audience?: unknown; platformData?: unknown };
  const [guardada, daMeta] = [objeto(audience), objeto(platformData)];
  const operacao = objeto(daMeta?.operation_status)?.code;
  const reconhecidas = numero(daMeta?.approximate_count_lower_bound) ?? numero(guardada?.size);
  return {
    enchendo: operacao === 300 || operacao === 441,
    // Zero também é o que ela diz antes de contar: aí quem decide é a situação.
    pequena: objeto(daMeta?.delivery_status)?.code === 300 || (reconhecidas !== null && reconhecidas > 0 && reconhecidas < MINIMO),
    reconhecidas: reconhecidas !== null && reconhecidas > PISO_DA_CONTAGEM ? reconhecidas : null,
  };
}

const comPrefixo = (conta: string) => (conta.startsWith("act_") ? conta : `act_${conta}`);

export function destinoMeta(freio: FreioDaZernio, deps: DepsDaMeta = DEPS_DA_META): Destino<AcessoAMeta> {
  /** O que falhou, com o registro e o que muda na conexão. */
  async function recusar(tenantId: string, f: FalhaDaZernio): Promise<FalhaDoDestino> {
    if (f.status === 429 && !f.meta) freio.parado = true;
    const r = lerFalha(f);
    console.warn(`[jornada/publicos] loja ${tenantId}: ${r.codigo} (${f.status} ${f.codigo}${f.meta ? ` ${f.meta.codigo ?? ""}/${f.meta.sub ?? ""}` : ""})`);
    if (r.codigo === "meta so_leitura") await deps.soLeitura(tenantId).catch(() => console.warn(`[jornada/publicos] loja ${tenantId}: não marcou só leitura`));
    return r;
  }
  const api = () => {
    const c = freio.parado ? null : deps.cliente();
    return c ?? falha("espera", freio.parado ? "meta limite" : "meta sem resposta");
  };

  type Achada = { id: string | null };
  /** `truncada`: a conta tem mais de mil públicos, e a Zernio só traz mil. */
  async function procurar(a: AcessoAMeta, serve: (l: Objeto) => boolean): Promise<{ ok: true; achada: Achada | null; truncada: boolean } | FalhaDaZernio> {
    const c = deps.cliente();
    if (!c) return { ok: false, status: 0, codigo: "config_error", meta: null };
    const r = await c.listar(a.conexao, a.conta);
    if (!r.ok) return r;
    const { audiences, truncated } = (r.json ?? {}) as { audiences?: unknown; truncated?: unknown };
    if (!Array.isArray(audiences)) return { ok: false, status: 502, codigo: "audiences_missing", meta: null };
    const linhas = audiences.map(objeto).filter((l): l is Objeto => l !== null && serve(l));
    const id = linhas.map((l) => l.id).find((x): x is string => typeof x === "string" && ID.test(x)) ?? null;
    return { ok: true, achada: linhas.length > 0 ? { id } : null, truncada: truncated === true };
  }

  /**
   * Só diz "sumiu" com prova: ela não está mais entre as da conta, numa listagem inteira. Dizer isso à toa daria por feita a
   * saída de quem ainda está lá. Uma lista nossa sem id na Zernio pode ser ela: aí não dá para dizer.
   */
  async function lerLista(a: AcessoAMeta, lista: string): Promise<Leitura> {
    const c = api();
    if ("ok" in c) return c;
    const r = await c.ler(lista);
    if (r.ok) {
      if (objeto((r.json as { platformData?: unknown } | null)?.platformData)) return lerMedida(r.json);
    } else if (!talvezApagada(r)) {
      const f = await recusar(a.tenantId, r);
      return f.tipo === "recusa" ? null : f;
    }
    const p = await procurar(a, (l) => l.id === lista || (typeof l.id !== "string" && typeof l.name === "string" && l.name.startsWith(NOSSA)));
    if (!p.ok) {
      const f = await recusar(a.tenantId, p);
      return f.tipo === "recusa" ? null : f;
    }
    return !p.truncada && p.achada === null ? "sumiu" : null;
  }
  /** Uma leitura por lista em cada rodada. */
  function medir(a: AcessoAMeta, lista: string) {
    const feita = a.medidas.get(lista) ?? lerLista(a, lista);
    a.medidas.set(lista, feita);
    return feita;
  }

  /** Aceito: a Meta aplica depois. O pedido leva a lista, que é por onde se confere. */
  async function mandar(a: AcessoAMeta, lista: string, verbo: "incluir" | "tirar", hashes: readonly string[], numeros: ReadonlyMap<string, string>) {
    const linhas = linhasDaZernio(hashes, numeros, deps.forma);
    let total = 0;
    let ruins = 0;
    for (let i = 0; i < linhas.length; i += MAX_LINHAS) {
      const c = api();
      if ("ok" in c) return c;
      const r = await c[verbo](lista, linhas.slice(i, i + MAX_LINHAS));
      if (!r.ok) return recusar(a.tenantId, r);
      const n = (r.json ?? {}) as { numReceived?: unknown; numInvalid?: unknown };
      const mandadas = Math.min(MAX_LINHAS, linhas.length - i);
      total += mandadas;
      ruins += Math.max(numero(n.numInvalid) ?? 0, mandadas - (numero(n.numReceived) ?? mandadas));
    }
    if (ruins > 0) console.warn(`[jornada/publicos] loja ${a.tenantId}: a Meta não leu ${ruins} de ${total} linhas (${verbo})`);
    // Na entrada, uma linha que ela não leu é gente que não casa.
    if (verbo === "incluir" && ruins >= total && total > 0) return falha("recusa", "meta linhas");
    // Na saída, pode ser alguém que ficou: vai tudo de novo, contando a tentativa para não prender a fila das outras.
    return { ok: true as const, pedido: `meta/${lista}/${randomUUID()}${ruins > 0 && verbo === "tirar" ? `/${INCOMPLETO}` : ""}` };
  }

  return {
    plataforma: "meta",
    minimo: MINIMO,
    renovarDepoisDeMs: RENOVAR_DIAS * DIA_MS,
    lote: PESSOAS_POR_PEDIDO,
    recriaUmaVez: true,
    hashes: hashesParaMeta,

    async abrir(tenantId) {
      const conexao = await deps.conexao(tenantId);
      if (!conexao || conexao.status === "pendente") return falha("conexao", "meta sem conexao");
      if (!conexao.escreve) return falha("conexao", "meta so_leitura");
      const conta = conexao.contaDosPublicos;
      if (!conta) return falha("conexao", "meta sem conta");
      const c = api();
      if ("ok" in c) return c;
      try {
        const sadias = (await c.conexoes(conexao.perfil)).filter((x) => x.sadia);
        if (sadias.length === 0) return falha("conexao", "meta sem conexao");
        for (const x of sadias) {
          if ((await c.contas(x.id)).some((k) => k.id === conta)) return { ok: true, tenantId, conta: comPrefixo(conta), conexao: x.id, medidas: new Map() };
        }
        return falha("conexao", "meta sem conta");
      } catch (e) {
        if (!(e instanceof ZernioError)) throw e;
        return recusar(tenantId, { ok: false, status: e.status, codigo: e.code, meta: null });
      }
    },

    /** Criar não se repete às cegas: sem poder procurar antes, a lista espera a próxima rodada. */
    async criar(a, { nome, chave }) {
      const marca = chave.replace(/[^0-9a-f]/g, "").slice(0, 12);
      const p = await procurar(a, (l) => typeof l.name === "string" && l.name.includes(`(${marca})`));
      if (!p.ok) return recusar(a.tenantId, p);
      if (p.achada) return p.achada.id ? { ok: true, lista: p.achada.id } : falha("recusa", "meta sem id");
      if (p.truncada) return falha("recusa", "meta listas demais");
      const c = api();
      if ("ok" in c) return c;
      const r = await c.criar(a.conexao, a.conta, `${NOSSA}${nome} (${marca})`);
      if (!r.ok) return recusar(a.tenantId, r);
      const id = objeto((r.json as { audience?: unknown } | null)?.audience)?.id;
      // Nasceu, e não sabemos qual é: a próxima rodada a acha pelo nome.
      return typeof id === "string" && ID.test(id) ? { ok: true, lista: id } : falha("espera", "meta sem resposta");
    },

    async incluir(a, lista, pessoas: readonly Liberada[]) {
      return mandar(a, lista, "incluir", pessoas.flatMap((p) => hashesParaMeta(p).vao), numerosPorHash(pessoas.flatMap((p) => p.telefones)));
    },

    async tirar(a, lista, hashes, selados = []) {
      const todos = [...new Set(hashes.flat())];
      let numeros = new Map<string, string>();
      if (deps.forma === "texto") {
        // Quem ainda está na loja, e o contato selado de quem pediu para ser esquecida. Sem nenhum dos dois, vai o hash.
        const chaves = [...Object.values(await deps.telefones(a.tenantId, todos.filter((h) => h.startsWith("ph:")))), ...selados.flatMap((s) => (s ? deps.abrirContato(a.tenantId, s) : []))];
        numeros = numerosPorHash(chaves);
      }
      return mandar(a, lista, "tirar", todos, numeros);
    },

    async conferir(a, pedido) {
      const [, lista = "", , fim] = pedido.split("/");
      if (fim === INCOMPLETO) return { ok: true, pronto: true, valeu: false, recusados: [], motivo: "meta linhas", faixa: null };
      const m = ID.test(lista) ? await medir(a, lista) : "sumiu";
      if (ehFalha(m)) return m;
      // Não dá para dizer: quem chama desiste pelo tempo.
      if (m === null) return { ok: true, pronto: false };
      // A lista não existe mais: vai de novo, e quem manda descobre e recomeça.
      if (m === "sumiu") return { ok: true, pronto: true, valeu: false, recusados: [], motivo: "meta lista sumiu", faixa: null };
      if (m.enchendo) return { ok: true, pronto: false };
      return { ok: true, pronto: true, valeu: true, recusados: [], motivo: null, faixa: null, medida: m };
    },

    existe: async (a, lista) => (await medir(a, lista)) !== "sumiu",
    medir,
    // A Meta não diz o que a conta pode fazer com a lista.
    uso: async () => null,
  };
}
