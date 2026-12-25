import "server-only";
/**
 * Solta cada parceiro da loja que vai ser apagada: depois dela não sobra linha nenhuma para tentar de novo. Repetir é
 * seguro, porque o que já saiu responde que não existe. A cobrança e o WhatsApp oficial saem antes, em encerrarLoja.
 */
import { desconectarBling } from "@/lib/bling/desconectar";
import { removeFromVercel } from "@/lib/custom-domains/removal";
import { deleteInstance, EvolutionError, logoutInstance, providerInstanceId } from "@/lib/evolution/client";
import { desconectar as desconectarGoogle } from "@/lib/google-ads/conexao";
import { zernioApiKey } from "@/lib/ig/segredos";
import { createZernioTransport } from "@/lib/ig/transport/zernio";
import { desligarMeta } from "@/lib/jornada/gasto/meta-desligar";
import { getCustomDomain } from "@/lib/stores/custom-domains";
import { getAccount } from "@/lib/stores/ig-accounts";
import { listInstances } from "@/lib/stores/instances";
import { desconectarYampi } from "@/lib/yampi/conectar";

async function sairDaEvolution(tenantId: string): Promise<void> {
  for (const instancia of await listInstances(tenantId)) {
    const nome = instancia.provider_instance_id || providerInstanceId(instancia.id);
    // Tira o aparelho do celular do lojista. Sem sessão aberta a Evolution recusa, e é o caso normal.
    await logoutInstance(nome).catch(() => undefined);
    try {
      await deleteInstance(nome);
    } catch (e) {
      if (!(e instanceof EvolutionError && e.status === 404)) throw e;
    }
  }
}

async function sairDoInstagram(tenantId: string): Promise<void> {
  const conta = await getAccount(tenantId);
  if (conta?.provider_account_id) await createZernioTransport({ apiKey: zernioApiKey() }).deleteAccount(conta.provider_account_id, true);
}

async function sairDaMeta(tenantId: string): Promise<void> {
  if (!(await desligarMeta(tenantId))) throw new Error("a conexão continua na Zernio");
}

/** O token já saiu do banco quando a revogação falha: só dá para dizer agora que o acesso ficou lá. */
async function sairDoGoogle(tenantId: string): Promise<void> {
  if (!(await desconectarGoogle(tenantId))) throw new Error("o acesso não foi revogado lá");
}

async function sairDoBling(tenantId: string): Promise<void> {
  const saida = await desconectarBling(tenantId);
  if (saida && !saida.revogada) throw new Error("o acesso não foi revogado lá");
}

async function sairDaYampi(tenantId: string): Promise<void> {
  const saida = await desconectarYampi(tenantId);
  if (saida && !saida.avisoApagado) throw new Error("o aviso de pedidos continua ligado lá");
}

async function sairDaVercel(tenantId: string): Promise<void> {
  const ficaram: string[] = [];
  for (const uso of ["links", "site"] as const) {
    const dominio = await getCustomDomain(tenantId, uso);
    if (dominio) ficaram.push(...(await removeFromVercel(dominio)));
  }
  if (ficaram.length) throw new Error(`${ficaram.join(", ")} continua no projeto`);
}

type Saidas = Record<string, (tenantId: string) => Promise<unknown>>;

export const SAIDAS: { travam: Saidas; tentam: Saidas } = {
  /** Seguiriam recebendo dado, ou cobrando a Girumo, de uma loja que não existe mais. */
  travam: { "o número do WhatsApp": sairDaEvolution, "o Instagram": sairDoInstagram, "os anúncios da Meta": sairDaMeta },
  /** Sem a loja, o acesso que ficar lá não serve para nada aqui. É o mesmo melhor esforço do botão de desconectar. */
  tentam: { "o Google Ads": sairDoGoogle, "a Yampi": sairDaYampi, "o Bling": sairDoBling, "o domínio na Vercel": sairDaVercel },
};

/** Tenta todas, mesmo que uma falhe. Devolve o nome das que falharam. */
async function sairDe(tenantId: string, saidas: Saidas): Promise<string[]> {
  const nomes = Object.keys(saidas);
  const resultados = await Promise.allSettled(nomes.map((nome) => saidas[nome](tenantId)));
  return nomes.filter((nome, i) => {
    const r = resultados[i];
    if (r.status === "rejected") console.error(`[encerramentos] ${tenantId}: ${nome} não saiu: ${r.reason instanceof Error ? r.reason.message : String(r.reason)}`);
    return r.status === "rejected";
  });
}

/** `presos` travam: com um só que seja, a loja não pode ser apagada, e os outros nem são tentados. `faltaram` não travam. */
export async function soltarParceiros(tenantId: string, saidas = SAIDAS): Promise<{ presos: string[]; faltaram: string[] }> {
  const presos = await sairDe(tenantId, saidas.travam);
  return { presos, faltaram: presos.length ? [] : await sairDe(tenantId, saidas.tentam) };
}
