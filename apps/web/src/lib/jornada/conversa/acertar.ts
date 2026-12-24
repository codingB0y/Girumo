import "server-only";

/**
 * O que a volta da conexão e a conferência do cron têm em comum: achar a conta deste número na Zernio, ligar, apagar o
 * histórico que tiver vindo, e manter o endereço de aviso de pé.
 */
import { ZernioError } from "@/lib/ig/transport/types";
import type { NumeroLigado } from "@/lib/stores/jornada-whatsapp";

import { EVENTOS_DO_AVISO, type ClienteDoWhatsapp, type ContaDoWhatsapp } from "./zernio";

export const CAMINHO_DO_AVISO = "/api/whatsapp/aviso";
const NOME_DO_AVISO = "Girumo: WhatsApp do atendimento";

/** Só status e código: a mensagem do provedor nunca vai para o log. */
export function motivoDoErro(e: unknown): string {
  return e instanceof ZernioError ? `${e.status} ${e.code}` : e instanceof Error ? e.message : "erro";
}

/** Chave que a Zernio não disse passa: ela mesma já travou o número esperado (`expectedPhoneNumber`). */
export const ehDoNumero = (c: ContaDoWhatsapp, chave: string) => c.chave === null || c.chave === chave;

export type Ligou = "ligou" | "sem_conta" | "outro_numero" | "outra_loja";

export async function ligarPelaZernio(
  numero: NumeroLigado,
  api: Pick<ClienteDoWhatsapp, "contas" | "apagarConta">,
  ligar: (tenantId: string, id: string, conta: string) => Promise<boolean>,
): Promise<{ como: Ligou; conta: string | null }> {
  const sadias = (await api.contas(numero.perfil)).filter((c) => c.sadia);
  const conta = sadias.find((c) => ehDoNumero(c, numero.chave));
  if (!conta) {
    // Entrou outro número: seria cobrado e ouvido sem ninguém ter pedido.
    for (const c of sadias) await api.apagarConta(c.id);
    return { como: sadias.length ? "outro_numero" : "sem_conta", conta: null };
  }
  if (await ligar(numero.tenantId, numero.id, conta.id)) return { como: "ligou", conta: conta.id };
  await api.apagarConta(conta.id);
  return { como: "outra_loja", conta: null };
}

/** Uma vez por conexão: apagar de novo a cada rodada tiraria também as conversas novas da Zernio, e com elas o id. */
export async function apagarHistoricoSeVeio(
  numero: Pick<NumeroLigado, "tenantId" | "id" | "historicoApagadoEm">,
  conta: string,
  historicoVeio: boolean,
  api: Pick<ClienteDoWhatsapp, "apagarHistorico">,
  marcar: (tenantId: string, id: string) => Promise<void>,
): Promise<void> {
  if (!historicoVeio || numero.historicoApagadoEm) return;
  await api.apagarHistorico(conta, `girumo-historico-${conta}-${numero.id}`);
  await marcar(numero.tenantId, numero.id);
}

/**
 * Cria o endereço de aviso, ou acerta o que saiu do lugar: desligado (a Zernio desliga o que falha por 3 dias), sem um
 * evento, sem um perfil ou com o segredo velho. Os perfis que já estavam lá ficam: outra loja pode ter entrado agora.
 */
export async function garantirEnderecoDeAviso(
  perfis: readonly string[],
  o: { url: string; segredo: string },
  api: Pick<ClienteDoWhatsapp, "enderecosDeAviso" | "criarEnderecoDeAviso" | "acertarEnderecoDeAviso">,
): Promise<"igual" | "criado" | "acertado"> {
  const daqui = [...new Set(perfis)];
  const pedido = { nome: NOME_DO_AVISO, url: o.url, segredo: o.segredo, perfis: daqui };
  const atual = (await api.enderecosDeAviso()).find((w) => w.url === o.url);
  if (!atual) {
    await api.criarEnderecoDeAviso(pedido);
    return "criado";
  }
  const certo =
    atual.ativo &&
    atual.perfis.length > 0 &&
    daqui.every((p) => atual.perfis.includes(p)) &&
    atual.eventos.length === EVENTOS_DO_AVISO.length &&
    EVENTOS_DO_AVISO.every((e) => atual.eventos.includes(e)) &&
    // A Zernio pode mostrar o segredo mascarado: só o texto inteiro, no formato do nosso, prova que mudou.
    (atual.segredo === null || !/^[0-9a-f]{64}$/.test(atual.segredo) || atual.segredo === o.segredo);
  if (certo) return "igual";
  try {
    await api.acertarEnderecoDeAviso(atual.id, { ...pedido, perfis: [...new Set([...atual.perfis, ...daqui])] });
  } catch (e) {
    // Um perfil velho que não existe mais derruba a lista toda: fica só a de hoje.
    if (!(e instanceof ZernioError) || e.status !== 404) throw e;
    await api.acertarEnderecoDeAviso(atual.id, pedido);
  }
  return "acertado";
}
