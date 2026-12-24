import "server-only";

/**
 * A conferência dos números ligados, na rodada do gasto (4 vezes por dia): uma leitura do endereço de aviso para todas as
 * lojas e duas por número. Acha o que nenhum aviso conta: a conta apagada no painel da Zernio, o número solto no
 * aplicativo, a conexão que ficou no meio, o desligar que falhou e a loja que perdeu a liberação.
 */
import { getAppUrl } from "@/lib/environment";
import { connectStateSecret, zernioApiKey } from "@/lib/ig/segredos";
import { girar } from "@/lib/jornada/gasto/ritmo";
import type { ResumoDaRodada } from "@/lib/jornada/vendas/rodada";
import {
  apagarCancelada, cancelarNumero, chavesDaLoja, marcarHistoricoApagado, marcarQueda, marcarVolta, numeroPeloId, todosOsNumeros,
  type NumeroLigado,
} from "@/lib/stores/jornada-whatsapp";

import { apagarHistoricoSeVeio, CAMINHO_DO_AVISO, garantirEnderecoDeAviso, motivoDaSaude, motivoDoErro } from "./acertar";
import { desligarWhatsapp } from "./desligar";
import { segredoDoAviso } from "./estado";
import { clienteDoWhatsapp, type ClienteDoWhatsapp } from "./zernio";

/** A página da Zernio vale 60 min, e o `state` da volta, 90. */
const PENDENTE_VENCE_MS = 2 * 3_600_000;
const CANCELADA_SAI_MS = 24 * 3_600_000;

export const DEPS = {
  cliente: (): Omit<ClienteDoWhatsapp, "perfil" | "urlDeConexao"> => clienteDoWhatsapp({ apiKey: zernioApiKey() }),
  numeros: todosOsNumeros,
  chaves: chavesDaLoja,
  desligar: (tenantId: string) => desligarWhatsapp(tenantId),
  numero: numeroPeloId,
  cancelar: cancelarNumero,
  apagarCancelada,
  queda: marcarQueda,
  volta: marcarVolta,
  historicoApagado: marcarHistoricoApagado,
  url: () => `${getAppUrl()}${CAMINHO_DO_AVISO}`,
  segredo: () => segredoDoAviso(connectStateSecret()),
  agora: () => new Date(),
};
export type DepsDaConferencia = typeof DEPS;

type Api = ReturnType<DepsDaConferencia["cliente"]>;

/** Repete o desligar até passar o prazo em que a Zernio ainda pode terminar um cadastro, e só então solta a linha. */
async function limparCancelada(n: NumeroLigado, api: Api, deps: DepsDaConferencia): Promise<void> {
  // A lista é do começo da rodada: se a loja voltou a conectar, o perfil é o mesmo, e apagaria a conta nova.
  if ((await deps.numero(n.tenantId, n.id))?.situacaoEm !== n.situacaoEm) return;
  await api.desligar(n.perfil);
  if (deps.agora().getTime() - Date.parse(n.situacaoEm) > CANCELADA_SAI_MS) await deps.apagarCancelada(n.tenantId, n.id, n.situacaoEm);
}

async function conferir(n: NumeroLigado, api: Api, deps: DepsDaConferencia): Promise<void> {
  // A hora de antes da pergunta: quem conectou no meio tem uma mais nova, e não é derrubado pela resposta velha.
  const em = deps.agora();
  if (n.situacao === "pendente") {
    // Quem liga é só a volta, com a sessão de quem começou. O cron ligar sozinho deixaria uma loja ficar com o número de
    // quem terminou o cadastro por um link que recebeu.
    if (em.getTime() - Date.parse(n.situacaoEm) <= PENDENTE_VENCE_MS) return;
    if ((await deps.numero(n.tenantId, n.id))?.situacaoEm !== n.situacaoEm) return;
    await deps.cancelar(n.tenantId, n.id);
    await api.desligar(n.perfil);
    return;
  }
  const contas = await api.contas(n.perfil);
  const conta = contas.find((c) => c.id === n.conta);
  if (!conta || !conta.sadia) {
    await deps.queda(n.tenantId, n.id, conta ? "desconectou" : "removida", em);
    return;
  }
  const saude = await api.saude(conta.id);
  const motivo = motivoDaSaude(saude);
  if (motivo) await deps.queda(n.tenantId, n.id, motivo, em);
  // "Não sei" não levanta quem caiu.
  else if (n.situacao === "caiu" && saude.conexao === "ligada") await deps.volta(n.tenantId, n.id, em);
  await apagarHistoricoSeVeio(n, conta.id, saude.historicoVeio, api, deps.historicoApagado);
}

/** Nunca lança por causa de uma loja; sem número nenhum, custa uma leitura do banco. */
export async function conferirWhatsapps(acabou: () => boolean = () => false, deps: DepsDaConferencia = DEPS): Promise<ResumoDaRodada> {
  const numeros = await deps.numeros();
  const resumo: ResumoDaRodada = { lojas: 0, feitas: {}, limpos: null, erros: 0 };
  if (!numeros.length) return resumo;
  const api = deps.cliente();
  const porLoja = new Map<string, NumeroLigado[]>();
  // Quem vem primeiro muda a cada rodada: com a Zernio lenta, o corte não cai sempre nos mesmos.
  const ids = girar(numeros.map((n) => n.id), deps.agora().getTime());
  const vez = new Map(ids.map((id, i) => [id, i]));
  const naVez = [...numeros].sort((a, b) => vez.get(a.id)! - vez.get(b.id)!);
  for (const n of naVez) {
    if (n.situacao !== "cancelada") continue;
    if (acabou()) break;
    try {
      await limparCancelada(n, api, deps);
    } catch (e) {
      resumo.erros += 1;
      console.error(`[jornada/whatsapp] ${n.tenantId}: cancelado ${n.id}: ${motivoDoErro(e)}`);
    }
  }
  for (const n of naVez) if (n.situacao !== "cancelada") porLoja.set(n.tenantId, [...(porLoja.get(n.tenantId) ?? []), n]);
  const daLiberada: NumeroLigado[] = [];
  for (const [tenantId, dela] of porLoja) {
    try {
      if ((await deps.chaves(tenantId)).whatsapp) daLiberada.push(...dela);
      else if (!(await deps.desligar(tenantId))) resumo.erros += 1;
    } catch (e) {
      resumo.erros += 1;
      console.error(`[jornada/whatsapp] ${tenantId}: ${motivoDoErro(e)}`);
    }
  }
  resumo.lojas = new Set(daLiberada.map((n) => n.tenantId)).size;
  if (!daLiberada.length) return resumo;
  resumo.feitas.whatsapp = 0;
  try {
    const feito = await garantirEnderecoDeAviso(daLiberada.map((n) => n.perfil), { url: deps.url(), segredo: deps.segredo() }, api);
    if (feito !== "igual") console.warn(`[jornada/whatsapp] endereço de aviso ${feito} pela conferência`);
  } catch (e) {
    resumo.erros += 1;
    console.error(`[jornada/whatsapp] endereço de aviso: ${motivoDoErro(e)}`);
  }
  for (const n of daLiberada) {
    if (acabou()) break;
    try {
      await conferir(n, api, deps);
      resumo.feitas.whatsapp += 1;
    } catch (e) {
      resumo.erros += 1;
      console.error(`[jornada/whatsapp] ${n.tenantId}: número ${n.id}: ${motivoDoErro(e)}`);
    }
  }
  return resumo;
}
