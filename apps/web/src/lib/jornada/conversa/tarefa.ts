import "server-only";

/**
 * A conferência dos números ligados, na rodada do gasto (4 vezes por dia): uma leitura do endereço de aviso para todas as
 * lojas e duas por número. Acha o que nenhum aviso conta: a conta apagada no painel da Zernio, o número solto no
 * aplicativo, a conexão que terminou sem a volta e a loja que perdeu a liberação.
 */
import { getAppUrl } from "@/lib/environment";
import { connectStateSecret, zernioApiKey } from "@/lib/ig/segredos";
import type { ResumoDaRodada } from "@/lib/jornada/vendas/rodada";
import {
  apagarNumero, chavesDaLoja, ligarNumero, marcarHistoricoApagado, marcarQueda, marcarVolta, todosOsNumeros,
  type MotivoDaQueda, type NumeroLigado,
} from "@/lib/stores/jornada-whatsapp";

import { apagarHistoricoSeVeio, CAMINHO_DO_AVISO, ehDoNumero, garantirEnderecoDeAviso, ligarPelaZernio, motivoDoErro } from "./acertar";
import { desligarWhatsapp } from "./desligar";
import { segredoDoAviso } from "./estado";
import { clienteDoWhatsapp, type ClienteDoWhatsapp, type SaudeDaConta } from "./zernio";

/** A página da Zernio vale 60 min, e ela ainda pode terminar o cadastro depois de o navegador fechar. */
const PENDENTE_VENCE_MS = 24 * 3_600_000;

export const DEPS = {
  cliente: (): Omit<ClienteDoWhatsapp, "perfil" | "urlDeConexao"> => clienteDoWhatsapp({ apiKey: zernioApiKey() }),
  numeros: todosOsNumeros,
  chaves: chavesDaLoja,
  desligar: (tenantId: string) => desligarWhatsapp(tenantId),
  ligar: ligarNumero,
  apagar: apagarNumero,
  queda: marcarQueda,
  volta: marcarVolta,
  historicoApagado: marcarHistoricoApagado,
  url: () => `${getAppUrl()}${CAMINHO_DO_AVISO}`,
  segredo: () => segredoDoAviso(connectStateSecret()),
  agora: () => new Date(),
};
export type DepsDaConferencia = typeof DEPS;

function motivoDaSaude(s: SaudeDaConta): MotivoDaQueda | null {
  if (s.outroProvedor) return "outro_provedor";
  if (s.conexao === "desligada") return "app_desconectado";
  return s.semAviso ? "sem_aviso" : null;
}

async function conferir(n: NumeroLigado, api: ReturnType<DepsDaConferencia["cliente"]>, deps: DepsDaConferencia): Promise<void> {
  // A hora de antes da pergunta: quem conectou no meio tem uma mais nova, e não é derrubado pela resposta velha.
  const em = deps.agora();
  if (n.situacao === "pendente") {
    const { como } = await ligarPelaZernio(n, api, deps.ligar);
    const venceu = em.getTime() - Date.parse(n.situacaoEm) > PENDENTE_VENCE_MS;
    if (como === "outra_loja" || (como !== "ligou" && venceu)) await deps.apagar(n.tenantId, n.id);
    return;
  }
  const contas = await api.contas(n.perfil);
  const conta = contas.find((c) => c.id === n.conta);
  if (!conta && contas.some((c) => c.sadia && ehDoNumero(c, n.chave))) {
    // Conectou de novo e a Zernio deu outro id.
    if ((await ligarPelaZernio(n, api, deps.ligar)).como !== "ligou") await deps.queda(n.tenantId, n.id, "removida", em);
    return;
  }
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
  for (const n of numeros) porLoja.set(n.tenantId, [...(porLoja.get(n.tenantId) ?? []), n]);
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
