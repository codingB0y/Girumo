import "server-only";

/**
 * O que a volta da conexão e a conferência do cron têm em comum: achar a conta deste número na Zernio, ligar, apagar o
 * histórico que tiver vindo, e manter o endereço de aviso de pé.
 */
import { createHash } from "node:crypto";

import { ZernioError } from "@/lib/ig/transport/types";
import type { Ligacao, MotivoDaQueda, NumeroLigado } from "@/lib/stores/jornada-whatsapp";

import { EVENTOS_DO_AVISO, type ClienteDoWhatsapp, type ContaDoWhatsapp, type SaudeDaConta } from "./zernio";

export const CAMINHO_DO_AVISO = "/api/whatsapp/aviso";

/** Só status e código: a mensagem do provedor nunca vai para o log. */
export function motivoDoErro(e: unknown): string {
  return e instanceof ZernioError ? `${e.status} ${e.code}` : e instanceof Error ? e.message : "erro";
}

/** Chave que a Zernio não disse passa: ela mesma já travou o número esperado (`expectedPhoneNumber`). */
export const ehDoNumero = (c: ContaDoWhatsapp, chave: string) => c.chave === null || c.chave === chave;

/** O que a saúde da conta diz de errado; `null` = nada, ou a Meta não respondeu. */
export function motivoDaSaude(s: SaudeDaConta): MotivoDaQueda | null {
  if (s.outroProvedor) return "outro_provedor";
  if (s.conexao === "desligada") return "app_desconectado";
  return s.semAviso ? "sem_aviso" : null;
}

export type Ligou = Ligacao | "sem_conta" | "outro_numero";

export async function ligarPelaZernio(
  numero: NumeroLigado,
  api: Pick<ClienteDoWhatsapp, "contas" | "apagarConta">,
  ligar: (tenantId: string, id: string, conta: string) => Promise<Ligacao>,
  /** Só esta conta serve; sem isto, a sadia do número certo. */
  soEsta?: string | null,
): Promise<{ como: Ligou; conta: string | null }> {
  const sadias = (await api.contas(numero.perfil)).filter((c) => c.sadia);
  const conta = sadias.find((c) => ehDoNumero(c, numero.chave) && (soEsta === undefined || c.id === soEsta));
  if (!conta) {
    // Entrou outro número: seria cobrado e ouvido sem ninguém ter pedido.
    for (const c of sadias) await api.apagarConta(c.id);
    return { como: sadias.length ? "outro_numero" : "sem_conta", conta: null };
  }
  const como = await ligar(numero.tenantId, numero.id, conta.id);
  if (como === "ligou") return { como, conta: conta.id };
  await api.apagarConta(conta.id);
  return { como, conta: null };
}

/** Uma vez por conexão: apagar de novo a cada rodada tiraria também as conversas novas da Zernio, e com elas o id. */
export async function apagarHistoricoSeVeio(
  numero: Pick<NumeroLigado, "tenantId" | "id" | "historicoApagadoEm" | "ligadoEm">,
  conta: string,
  historicoVeio: boolean,
  api: Pick<ClienteDoWhatsapp, "apagarHistorico">,
  marcar: (tenantId: string, id: string) => Promise<void>,
): Promise<void> {
  if (!historicoVeio || numero.historicoApagadoEm) return;
  await api.apagarHistorico(conta, `girumo-historico-${conta}-${Date.parse(numero.ligadoEm ?? "") || Date.now()}`);
  await marcar(numero.tenantId, numero.id);
}

/** Troca quando o segredo troca: a Zernio pode não mostrar o segredo guardado, e com o velho todo aviso seria recusado, calado. */
export const nomeDoAviso = (segredo: string) => `Girumo WhatsApp ${createHash("sha256").update(segredo).digest("hex").slice(0, 8)}`;

/**
 * Cria o endereço de aviso, ou acerta o que saiu do lugar: desligado (a Zernio desliga o que falha por 3 dias), sem um
 * evento, sem um perfil ou com o segredo velho. Os perfis que já estavam lá ficam: outra loja pode ter entrado agora.
 */
export async function garantirEnderecoDeAviso(
  perfis: readonly string[],
  o: { url: string; segredo: string },
  api: Pick<ClienteDoWhatsapp, "enderecosDeAviso" | "criarEnderecoDeAviso" | "acertarEnderecoDeAviso" | "perfilExiste">,
): Promise<"igual" | "criado" | "acertado"> {
  const nome = nomeDoAviso(o.segredo);
  const daqui = [...new Set(perfis)];
  const atual = (await api.enderecosDeAviso()).find((w) => w.url === o.url);
  const certo =
    atual &&
    atual.ativo &&
    atual.nome === nome &&
    atual.perfis.length > 0 &&
    daqui.every((p) => atual.perfis.includes(p)) &&
    atual.eventos.length === EVENTOS_DO_AVISO.length &&
    EVENTOS_DO_AVISO.every((e) => atual.eventos.includes(e));
  if (certo) return "igual";
  const todos = [...new Set([...(atual?.perfis ?? []), ...daqui])];
  const gravar = (lista: string[]) => {
    const pedido = { nome, url: o.url, segredo: o.segredo, perfis: lista };
    return atual ? api.acertarEnderecoDeAviso(atual.id, pedido) : api.criarEnderecoDeAviso(pedido);
  };
  try {
    await gravar(todos);
  } catch (e) {
    // Um perfil que não existe mais derruba a lista toda, e com ela a conexão de todas as lojas: saem só os mortos.
    if (!(e instanceof ZernioError) || e.status !== 404) throw e;
    const vivos: string[] = [];
    for (const p of todos) if (await api.perfilExiste(p)) vivos.push(p);
    await gravar(vivos);
  }
  return atual ? "acertado" : "criado";
}
