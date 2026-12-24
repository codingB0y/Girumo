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
import { gravarGasto, marcarConta, marcarLeitura, salvarConta } from "@/lib/stores/jornada-gasto";
import { ativarConexaoPendente, conexaoDaMeta, marcarCaida, marcarSadia } from "@/lib/stores/jornada-gasto-meta";

import { linhaDaCampanha, linhaDoAnuncio, LinhaRuim, linhasDaMeta } from "./meta-linhas";
import { clienteDeAnuncios, type ClienteDeAnuncios, type ContaDaMeta } from "./meta-zernio";
import { fatias, lerEstado, type EstadoDoGasto } from "./ritmo";

export const RECONECTAR_META = "A Meta pediu para conectar de novo.";
const ERRO_NA_CONTA = "Não deu para ler esta conta. A leitura tenta de novo sozinha.";
const SEM_CONTA = "A conexão não liberou nenhuma conta de anúncios.";

/** O formato que `motivoSemDado` deixa passar para a tela. */
const semCodigo = () => new Error("meta_ads: sem código");

export const DEPS = {
  conexao: conexaoDaMeta,
  cliente: (): Pick<ClienteDeAnuncios, "conexoes" | "contas" | "insights"> => clienteDeAnuncios({ apiKey: zernioApiKey() }),
  ativar: ativarConexaoPendente,
  marcarCaida,
  marcarSadia,
  salvarConta,
  marcarConta,
  marcarLeitura,
  gravarGasto,
};
export type DepsDaMeta = typeof DEPS;

const semAcesso = (e: unknown) => e instanceof ZernioError && (e.status === 401 || e.status === 403);
/** Cota, demora ou provedor fora: a próxima rodada tenta, e nada é marcado. */
const passageiro = (e: unknown) => e instanceof ZernioError && (e.status === 429 || e.status === 0 || e.status >= 500);

function registrar(tenantId: string, e: ZernioError | LinhaRuim) {
  const o = e instanceof ZernioError ? `${e.status} ${e.code}` : `campos: ${e.campos.join(",")}`;
  console.error(`[jornada/meta] ${tenantId}: ${o}`);
}

/** O que a fonte guarda: o estado de cada conta, cada uma com a sua janela. */
function estadoDasContas(guardado: Record<string, unknown>): Record<string, Record<string, unknown>> {
  const c = guardado.contas;
  return typeof c === "object" && c !== null ? { ...(c as Record<string, Record<string, unknown>>) } : {};
}

async function rodar(deps: DepsDaMeta, c: ContextoDaTarefa): Promise<ResultadoDaTarefa> {
  const { tenantId } = c;
  const conexao = await deps.conexao(tenantId);
  if (!conexao) return { feitas: 0, aviso: null };
  const api = deps.cliente();

  const contas = new Map<string, ContaDaMeta & { conexao: string }>();
  let caida = false;
  try {
    const sadias = (await api.conexoes(conexao.perfil)).filter((x) => x.sadia);
    // Começou a conectar e não voltou: só importa se a conexão nasceu na Zernio. Sem ela, nem sino nem marca.
    if (conexao.status === "pendente") {
      if (!sadias.length) return { feitas: 0, aviso: null };
      await deps.ativar(tenantId);
    }
    caida = sadias.length === 0;
    for (const x of sadias) {
      try {
        for (const conta of await api.contas(x.id)) if (!contas.has(conta.id)) contas.set(conta.id, { ...conta, conexao: x.id });
      } catch (e) {
        if (!semAcesso(e)) throw e;
        registrar(tenantId, e as ZernioError);
        caida = true;
      }
    }
  } catch (e) {
    if (!(e instanceof ZernioError) && !(e instanceof LinhaRuim)) throw e;
    registrar(tenantId, e);
    throw semCodigo();
  }
  if (caida && contas.size === 0) {
    await deps.marcarCaida(tenantId);
    await deps.marcarConta(tenantId, "meta", null, { status: "reautorizar", erro: RECONECTAR_META });
    return { feitas: 0, aviso: RECONECTAR_META };
  }

  const hoje = dayBR(c.agora);
  const estados = estadoDasContas(c.estado);
  let feitas = 0;
  let falhou = false;
  for (const conta of contas.values()) {
    if (c.acabou()) break;
    await deps.salvarConta(tenantId, "meta", { id: conta.id, nome: conta.nome, moeda: conta.moeda, fuso: conta.fuso });
    // `trinta` já feito: a Meta relê só os 7 dias.
    const estado: EstadoDoGasto = { ...lerEstado(estados[conta.id] ?? {}, conta.id), trinta: hoje };
    try {
      for (const f of fatias(estado, hoje)) {
        if (c.acabou()) break;
        const pedido = { conexao: conta.conexao, conta: conta.id, de: f.de, ate: f.ate };
        // Os anúncios antes: o gasto que cair entre uma consulta e outra fica na linha da campanha, e não negativo nela.
        const anuncios = (await api.insights({ ...pedido, nivel: "ad" })).map(linhaDoAnuncio);
        const campanhas = (await api.insights({ ...pedido, nivel: "campaign" })).map(linhaDaCampanha);
        const linhas = linhasDaMeta(anuncios, campanhas);
        await deps.gravarGasto(tenantId, "meta", linhas, { contaId: conta.id, de: f.de, ate: f.ate });
        estados[conta.id] = f.depois;
        await c.avancar(hoje, { contas: estados });
        const { ultimo, historico, alvo } = f.depois;
        if (ultimo === hoje && historico !== null && alvo !== null && historico <= alvo) {
          await deps.marcarLeitura(tenantId, "meta", conta.id, c.agora);
        }
        feitas += linhas.length;
      }
    } catch (e) {
      if (!(e instanceof ZernioError) && !(e instanceof LinhaRuim)) throw e;
      registrar(tenantId, e);
      if (passageiro(e)) throw semCodigo();
      const reautorizar = semAcesso(e);
      if (reautorizar) caida = true;
      else falhou = true;
      await deps.marcarConta(tenantId, "meta", conta.id, reautorizar ? { status: "reautorizar", erro: RECONECTAR_META } : { status: "erro", erro: ERRO_NA_CONTA });
    }
  }
  if (caida) await deps.marcarCaida(tenantId);
  else await deps.marcarSadia(tenantId);
  if (falhou) throw semCodigo();
  return { feitas, aviso: caida ? RECONECTAR_META : contas.size === 0 ? SEM_CONTA : null };
}

export function criarTarefaMeta(deps: DepsDaMeta = DEPS): Tarefa {
  return { fonte: "meta_ads", prazoMs: 200_000, rodar: (c) => rodar(deps, c) };
}
