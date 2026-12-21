import "server-only";

import { z } from "zod";

import { ErroGoogleAds, ID_DE_CONTA, listarAcessiveis, pesquisar, type OpcoesApi } from "./api";
import type { ContaDoGoogleAds } from "./contrato";

/**
 * As contas de anúncios que o login da loja alcança, direto ou por conta gerente. Quem diz o que o login
 * alcança é sempre o Google: a tela manda só ids.
 */

const MAXIMO_DE_ACESSIVEIS = 20;
const EM_PARALELO = 5;
const MAXIMO_DE_CONTAS = 300;
const MAXIMO_DO_NOME = 200;

const CONSULTA_DA_CONTA =
  "SELECT customer.id, customer.descriptive_name, customer.manager, customer.status FROM customer LIMIT 1";
const CONSULTA_DOS_CLIENTES =
  "SELECT customer_client.id, customer_client.descriptive_name, customer_client.manager, customer_client.status, " +
  "customer_client.level FROM customer_client WHERE customer_client.status = 'ENABLED' AND customer_client.manager = FALSE";

/** O JSON do Google omite `false`: `manager` ausente é conta comum. */
const dadosDaConta = z.object({
  id: z.string().regex(ID_DE_CONTA),
  descriptiveName: z.string().optional(),
  manager: z.boolean().optional(),
  status: z.string().optional(),
});
type DadosDaConta = z.infer<typeof dadosDaConta>;
const linhaDaConta = z.object({ customer: dadosDaConta });
const linhaDoCliente = z.object({ customerClient: dadosDaConta });

const ativa = (c: DadosDaConta) => c.status === undefined || c.status === "ENABLED";
const nomeDe = (c: DadosDaConta) => c.descriptiveName?.trim().slice(0, MAXIMO_DO_NOME) || null;

async function lerConta(token: string, id: string, loginConta: string, opcoes: OpcoesApi): Promise<DadosDaConta | null> {
  const linhas = await pesquisar(token, { conta: id, loginConta, query: CONSULTA_DA_CONTA }, opcoes);
  const lida = linhaDaConta.safeParse(linhas[0]);
  return lida.success && lida.data.customer.id === id ? lida.data.customer : null;
}

/** As contas que um id alcançável representa: ele mesmo, ou os clientes dele quando é gerente. */
async function contasDe(token: string, id: string, opcoes: OpcoesApi): Promise<ContaDoGoogleAds[]> {
  const conta = await lerConta(token, id, id, opcoes);
  if (!conta || !ativa(conta)) return [];
  if (!conta.manager) return [{ id, nome: nomeDe(conta), viaGerente: null }];
  const linhas = await pesquisar(token, { conta: id, loginConta: id, query: CONSULTA_DOS_CLIENTES }, opcoes);
  return linhas.flatMap((linha) => {
    const lida = linhaDoCliente.safeParse(linha);
    if (!lida.success) return [];
    const c = lida.data.customerClient;
    return ativa(c) && !c.manager ? [{ id: c.id, nome: nomeDe(c), viaGerente: id }] : [];
  });
}

/** Estes valem para o login inteiro (ou para o Girumo): não adianta pular a conta. */
const derruba = (e: unknown) =>
  !(e instanceof ErroGoogleAds) || e.tipo === "acesso_pendente" || e.tipo === "nao_autenticado" || e.tipo === "limite";

const porNome = (a: ContaDoGoogleAds, b: ContaDoGoogleAds) => {
  if (a.nome === null || b.nome === null) return Number(a.nome === null) - Number(b.nome === null);
  return a.nome.localeCompare(b.nome, "pt-BR");
};

export async function contasDoLogin(
  token: string,
  opcoes: OpcoesApi = {},
): Promise<{ contas: ContaDoGoogleAds[]; truncado: boolean }> {
  const todos = await listarAcessiveis(token, opcoes);
  const ids = todos.slice(0, MAXIMO_DE_ACESSIVEIS);
  let truncado = todos.length > ids.length;
  let instabilidade: ErroGoogleAds | null = null;
  const achadas: ContaDoGoogleAds[] = [];
  for (let i = 0; i < ids.length; i += EM_PARALELO) {
    const lote = ids.slice(i, i + EM_PARALELO).map(async (id) => {
      try {
        return await contasDe(token, id, opcoes);
      } catch (e) {
        if (derruba(e)) throw e;
        // Sem permissão, desativada ou cancelada é pulada em silêncio; falha do Google deixa a lista incompleta.
        if ((e as ErroGoogleAds).tipo !== "sem_permissao") instabilidade = e as ErroGoogleAds;
        return [];
      }
    });
    achadas.push(...(await Promise.all(lote)).flat());
  }
  if (instabilidade) {
    if (achadas.length === 0) throw instabilidade;
    truncado = true;
  }

  const porId = new Map<string, ContaDoGoogleAds>();
  for (const conta of achadas) {
    const atual = porId.get(conta.id);
    // Acesso direto ganha do acesso por gerente.
    if (!atual || (atual.viaGerente !== null && conta.viaGerente === null)) porId.set(conta.id, conta);
  }
  const contas = [...porId.values()].sort(porNome);
  return { contas: contas.slice(0, MAXIMO_DE_CONTAS), truncado: truncado || contas.length > MAXIMO_DE_CONTAS };
}

/** A conta que a tela mandou, conferida no Google. `null` se o login não a alcança ou se ela é gerente. */
export async function conferirConta(
  token: string,
  p: { conta: string; viaGerente: string | null },
  opcoes: OpcoesApi = {},
): Promise<{ id: string; nome: string | null } | null> {
  try {
    const c = await lerConta(token, p.conta, p.viaGerente ?? p.conta, opcoes);
    return c && ativa(c) && !c.manager ? { id: c.id, nome: nomeDe(c) } : null;
  } catch (e) {
    // Só recusa do Google (4xx) vira "conta inválida"; resposta ilegível dele é erro dele.
    const recusou = e instanceof ErroGoogleAds && (e.tipo === "sem_permissao" || (e.tipo === "outro" && (e.status ?? 0) >= 400));
    if (recusou) return null;
    throw e;
  }
}
