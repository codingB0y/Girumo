import "server-only";

/**
 * Tarefa `meta_ads`: o gasto diário das contas de anúncios que a loja conectou pela Zernio, por anúncio. Relê os últimos
 * 7 dias em toda rodada e, na primeira vez, 90 dias em fatias (`ritmo.ts`), trocando a janela inteira. Erro nunca apaga
 * gasto guardado. Nada do provedor (mensagem, id de conexão ou de conta) vai para log ou tela.
 */
import { dayBR } from "@/lib/date-br";
import { zernioApiKey } from "@/lib/ig/segredos";
import { ZernioError } from "@/lib/ig/transport/types";
import type { ContextoDaTarefa, ResultadoDaTarefa, Tarefa } from "@/lib/jornada/vendas/rodada";
import { bancoGuardaConversas, contasDeAnuncio, gravarGasto, marcarConta, marcarLeitura, salvarConta } from "@/lib/stores/jornada-gasto";
import { ativarConexaoPendente, conexaoDaMeta, marcarCaida, marcarSadia } from "@/lib/stores/jornada-gasto-meta";

import { somarDias } from "@/lib/resultados/periodo-anuncios";

import type { LinhaDeGasto } from "./casar";
import { linhaDaCampanha, linhaDaConta, linhaDoAnuncio, LinhaRuim, linhasDaMeta } from "./meta-linhas";
import { clienteDeAnuncios, Interrompido, type ClienteDeAnuncios, type ContaDaMeta } from "./meta-zernio";
import { fatias, lerEstado, type EstadoDoGasto, type Fatia } from "./ritmo";

export const RECONECTAR_META = "A Meta pediu para conectar de novo.";
const ERRO_NA_CONTA = "Não deu para ler esta conta. A leitura tenta de novo sozinha.";
const SUMIU = "A Meta não mostra mais esta conta.";
/** Acima disso, uma gravação por dia: o banco corta em 8 s. */
const MAXIMO_POR_GRAVACAO = 3000;
/** Centavos de arredondamento entre o total da conta e a soma das campanhas. */
const SOBRA_DA_CONTA_MICROS = 50_000;
const SEM_CONTA = "A conexão não liberou nenhuma conta de anúncios.";
/** Sobe quando a leitura passa a trazer um dado novo: o estado de outra versão relê o histórico. */
const VERSAO = 2;

/** O formato que `motivoSemDado` deixa passar para a tela. */
const semCodigo = () => new Error("meta_ads: sem código");

export const DEPS = {
  conexao: conexaoDaMeta,
  /** As contas da Meta já guardadas da loja. */
  guardadas: async (tenantId: string): Promise<string[]> => (await contasDeAnuncio(tenantId)).filter((c) => c.plataforma === "meta").map((c) => c.id),
  cliente: (): Pick<ClienteDeAnuncios, "conexoes" | "contas" | "insights"> => clienteDeAnuncios({ apiKey: zernioApiKey() }),
  ativar: ativarConexaoPendente,
  marcarCaida,
  marcarSadia,
  salvarConta,
  marcarConta,
  marcarLeitura,
  gravarGasto,
  guardaConversas: bancoGuardaConversas,
};
export type DepsDaMeta = typeof DEPS;

/** 403 de plano ou complemento é da conta da Girumo na Zernio: reconectar não resolve. */
const DE_PLANO = /addon|add_on|plan|upgrade|billing|subscription|payment/i;
const semAcesso = (e: unknown) =>
  e instanceof ZernioError && (/^(reconnect_required|token_expired)$/i.test(e.code) || ((e.status === 401 || e.status === 403) && !DE_PLANO.test(e.code)));
/** Cota: para a loja inteira, e a próxima rodada tenta. */
const cota = (e: unknown) => e instanceof ZernioError && e.status === 429;
const daLeitura = (e: unknown): e is ZernioError | LinhaRuim => e instanceof ZernioError || e instanceof LinhaRuim;

function registrar(tenantId: string, e: ZernioError | LinhaRuim) {
  const o = e instanceof ZernioError ? `${e.status} ${e.code}` : `campos: ${e.campos.join(",")}`;
  console.error(`[jornada/meta] ${tenantId}: ${o}`);
}

/** O que a fonte guarda: o estado de cada conta, cada uma com a sua janela. */
function estadoDasContas(guardado: Record<string, unknown>): Record<string, Record<string, unknown>> {
  const c = guardado.contas;
  return typeof c === "object" && c !== null ? { ...(c as Record<string, Record<string, unknown>>) } : {};
}

type Conta = ContaDaMeta & { conexao: string };
/** O estado guardado de uma conta. `curto`: a janela de 7 dias não coube no prazo; daí em diante, dia a dia. */
type Guardado = EstadoDoGasto & { versao?: number; curto?: boolean; releitura?: boolean };

/** A fatia em dias, cada um com o estado a guardar depois dele, sem deixar buraco se parar no meio. */
function porDia(f: Fatia, antes: EstadoDoGasto): Fatia[] {
  const dias: string[] = [];
  for (let d = f.de; d <= f.ate; d = somarDias(d, 1)) dias.push(d);
  const primeira = antes.ultimo === null;
  const historico = !primeira && f.depois.historico !== antes.historico;
  if (primeira || historico) dias.reverse();
  return dias.map((d) => {
    const depois =
      primeira || historico
        ? { ...f.depois, historico: d }
        : { ...f.depois, ultimo: antes.ultimo! > d ? antes.ultimo : d };
    return { de: d, ate: d, depois };
  });
}

/** Lê a janela e grava. Devolve quantas linhas gravou. */
async function lerJanela(deps: DepsDaMeta, api: Api, c: ContextoDaTarefa, conta: Conta, f: Fatia, parar: () => boolean): Promise<number> {
  const pedido = { conexao: conta.conexao, conta: conta.id, de: f.de, ate: f.ate, parar };
  // A conta primeiro e os anúncios antes das campanhas: o gasto que cair entre uma consulta e outra não vira sobra da
  // conta nem valor negativo na linha da campanha.
  const daConta = (await api.insights({ ...pedido, nivel: "account" })).map(linhaDaConta);
  const estranhos = new Set<string>();
  const estranho = (campos: string[]) => campos.forEach((k) => estranhos.add(k));
  const anuncios = (await api.insights({ ...pedido, nivel: "ad" })).map((l) => linhaDoAnuncio(l, estranho));
  const campanhas = (await api.insights({ ...pedido, nivel: "campaign" })).map((l) => linhaDaCampanha(l, estranho));
  if (estranhos.size) console.error(`[jornada/meta] ${c.tenantId}: conversas em formato inesperado, campos: ${[...estranhos].join(",")}`);
  const linhas = linhasDaMeta(anuncios, campanhas);

  // Campanha apagada que a Meta deixou de listar: trocar a janela apagaria o gasto dela. Só grava por cima.
  const soma = new Map<string, number>();
  for (const l of campanhas) soma.set(l.dia, (soma.get(l.dia) ?? 0) + l.custoMicros);
  const sobra = daConta.some((d) => d.custoMicros - (soma.get(d.dia) ?? 0) > SOBRA_DA_CONTA_MICROS);
  if (sobra) console.error(`[jornada/meta] ${c.tenantId}: a conta gastou mais que as campanhas; a janela não foi trocada`);

  const gravar = (l: LinhaDeGasto[], de: string, ate: string) =>
    deps.gravarGasto(c.tenantId, "meta", l, { contaId: conta.id, de: sobra ? null : de, ate: sobra ? null : ate });
  if (linhas.length <= MAXIMO_POR_GRAVACAO) await gravar(linhas, f.de, f.ate);
  else {
    for (let d = f.de; d <= f.ate; d = somarDias(d, 1)) await gravar(linhas.filter((l) => l.dia === d), d, d);
  }
  return linhas.length;
}

type Api = ReturnType<DepsDaMeta["cliente"]>;

const completo = (e: EstadoDoGasto) => e.historico !== null && e.alvo !== null && e.historico <= e.alvo;

async function rodar(deps: DepsDaMeta, c: ContextoDaTarefa, parar: () => boolean): Promise<ResultadoDaTarefa> {
  const { tenantId } = c;
  const conexao = await deps.conexao(tenantId);
  if (!conexao) return { feitas: 0, aviso: null };
  const api = deps.cliente();

  const contas = new Map<string, Conta>();
  let caida = false;
  let falhou = false;
  try {
    const todas = await api.conexoes(conexao.perfil);
    const sadias = todas.filter((x) => x.sadia);
    // Começou a conectar e não voltou: só importa se a conexão nasceu na Zernio. Sem ela, nem sino nem marca.
    if (conexao.status === "pendente") {
      if (!sadias.length) return { feitas: 0, aviso: null };
      await deps.ativar(tenantId);
    }
    // Uma conexão caída já pede para reconectar; as sadias são lidas assim mesmo.
    caida = sadias.length === 0 || sadias.length < todas.length;
    for (const x of sadias) {
      try {
        for (const conta of await api.contas(x.id)) if (!contas.has(conta.id)) contas.set(conta.id, { ...conta, conexao: x.id });
      } catch (e) {
        if (!daLeitura(e)) throw e;
        registrar(tenantId, e);
        if (cota(e)) throw semCodigo();
        if (semAcesso(e)) caida = true;
        else falhou = true;
      }
    }
  } catch (e) {
    // A lista falhou: pode ser a nossa chave, e não dá para dizer que a loja caiu.
    if (!daLeitura(e)) throw e;
    registrar(tenantId, e);
    throw semCodigo();
  }
  if (caida) await deps.marcarCaida(tenantId);
  if (caida && contas.size === 0) {
    await deps.marcarConta(tenantId, "meta", null, { status: "reautorizar", erro: RECONECTAR_META });
    if (falhou) throw semCodigo();
    return { feitas: 0, aviso: RECONECTAR_META };
  }
  // Com tudo lido, conta guardada que não veio foi tirada da conexão ou da Meta: o gasto fica, e a tela diz.
  if (!caida && !falhou) {
    for (const id of await deps.guardadas(tenantId)) {
      if (!contas.has(id)) await deps.marcarConta(tenantId, "meta", id, { status: "erro", erro: SUMIU });
    }
  }

  const hoje = dayBR(c.agora);
  const estados = estadoDasContas(c.estado);
  let feitas = 0;
  let comColuna: boolean | undefined;
  /** Parou antes de tentar todas as contas. */
  let cortada = false;
  for (const conta of contas.values()) {
    if (c.acabou() || parar()) {
      cortada = true;
      break;
    }
    await deps.salvarConta(tenantId, "meta", { id: conta.id, nome: conta.nome, moeda: conta.moeda, fuso: conta.fuso });
    const guardado = estados[conta.id] ?? {};
    const curto = guardado.curto === true;
    // `trinta` já feito: a Meta relê só os 7 dias.
    // A releitura do histórico só se gasta quando o banco já guarda as conversas.
    const atual = guardado.versao === VERSAO || (comColuna ??= await deps.guardaConversas(tenantId));
    const versao = atual ? { versao: VERSAO } : {};
    const antigo = lerEstado(guardado, conta.id);
    const reler = atual && guardado.versao !== VERSAO;
    // Quem já tinha o histórico inteiro continua "lido" enquanto ele é relido.
    const jaLido = guardado.releitura === true || (reler && completo(antigo));
    const marcas = () => ({ ...versao, ...(curto ? { curto } : {}), ...(jaLido ? { releitura: true } : {}) });
    let estado: Guardado = { ...(reler ? lerEstado({}, conta.id) : antigo), trinta: hoje, ...marcas() };
    try {
      const janelas = fatias(estado, hoje);
      let antes: EstadoDoGasto = estado;
      const passos = janelas.flatMap((f) => {
        const feitos = curto ? porDia(f, antes) : [f];
        antes = f.depois;
        return feitos;
      });
      for (const f of passos) {
        if (c.acabou() || parar()) {
          cortada = true;
          break;
        }
        feitas += await lerJanela(deps, api, c, conta, f, parar);
        estado = { ...f.depois, ...marcas() };
        if (completo(f.depois)) delete estado.releitura;
        estados[conta.id] = estado;
        await c.avancar(hoje, { contas: estados });
        if (f.depois.ultimo === hoje && (jaLido || completo(f.depois))) {
          await deps.marcarLeitura(tenantId, "meta", conta.id, c.agora);
        }
      }
    } catch (e) {
      if (e instanceof Interrompido) {
        estados[conta.id] = { ...estado, curto: true };
        await c.avancar(hoje, { contas: estados });
        cortada = true;
        break;
      }
      if (!daLeitura(e)) throw e;
      registrar(tenantId, e);
      if (cota(e)) {
        if (caida) await deps.marcarCaida(tenantId);
        throw semCodigo();
      }
      const reautorizar = semAcesso(e);
      if (reautorizar) caida = true;
      else falhou = true;
      await deps.marcarConta(tenantId, "meta", conta.id, reautorizar ? { status: "reautorizar", erro: RECONECTAR_META } : { status: "erro", erro: ERRO_NA_CONTA });
    }
  }
  if (caida) await deps.marcarCaida(tenantId);
  else if (!cortada) await deps.marcarSadia(tenantId);
  if (falhou) throw semCodigo();
  return { feitas, aviso: caida ? RECONECTAR_META : contas.size === 0 ? SEM_CONTA : null };
}

/** `parar`: o prazo duro, dado por quem roda (a função da rota morre aos 300 s). */
export function criarTarefaMeta(deps: DepsDaMeta = DEPS, parar: () => boolean = () => false): Tarefa {
  return { fonte: "meta_ads", prazoMs: 200_000, rodar: (c) => rodar(deps, c, parar) };
}
