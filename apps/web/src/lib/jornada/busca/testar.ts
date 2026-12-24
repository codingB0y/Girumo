import "server-only";

import { contaDeServico, tokenDaBusca } from "@/lib/google/conta-de-servico";
import {
  apagarAvisoDaBusca, conferirEndereco, dominiosDaLoja, lerBusca, ligarBusca, type ConferenciaDoEndereco, type SituacaoDaBusca,
} from "@/lib/stores/jornada-busca";

import { candidatas, ErroDaBusca, lerPropriedade } from "./api";

/**
 * A busca de graça na tela: o que mostrar e o "Testar". Os endereços vêm SÓ dos sites da loja, e o Google só é
 * consultado para o que o banco já disse que pode ser dela.
 */

const MAXIMO_DE_SITES = 5;

export type TipoDaPropriedade = "dominio" | "prefixo";
export type RespostaDaBusca = {
  disponivel: boolean;
  /** Só para quem pode ligar. */
  email: string | null;
  podeMudar: boolean;
  sites: string[];
  conexao: { endereco: string; tipo: TipoDaPropriedade; status: SituacaoDaBusca; lidaEm: string | null; aviso: string | null } | null;
};
export type MotivoDoTeste =
  | "api_desligada" | "limite" | "google_fora" | "sem_acesso" | "outra_loja" | "sem_visita" | "sem_site" | "indisponivel";
export type ResultadoDoTeste =
  | { ok: true; endereco: string; tipo: TipoDaPropriedade }
  | { ok: false; motivo: MotivoDoTeste; texto: string };

const TEXTOS: Record<MotivoDoTeste, (host: string) => string> = {
  api_desligada: () => "A Girumo ainda precisa ligar essa leitura. Não há nada para você fazer na loja.",
  limite: () => "O Google pediu para esperar. Tente de novo em alguns minutos.",
  google_fora: () => "O Google não respondeu agora. Tente de novo em alguns minutos.",
  sem_acesso: (host) =>
    `Ainda não há acesso a ${host}. Confira se o e-mail da Girumo foi adicionado como usuário "Restrito" na propriedade desse site.`,
  outra_loja: () => "Esse endereço já está em outra loja. Se é seu, fale com o suporte.",
  sem_visita: (host) => `A etiqueta ainda não mediu uma visita em ${host}. Abra o site com a etiqueta instalada e teste de novo.`,
  sem_site: () => 'Cadastre o endereço do site em "Endereços", nesta página.',
  indisponivel: () => "Ainda não disponível.",
};
/** Com mais de um site, o motivo que a loja ouve: o que está mais perto de dar certo. */
const PRIORIDADE = ["sem_acesso", "outra_loja", "sem_visita", "sem_site"] as const;

const nao = (motivo: MotivoDoTeste, host = ""): ResultadoDoTeste => ({ ok: false, motivo, texto: TEXTOS[motivo](host) });
const tipoDa = (propriedade: string): TipoDaPropriedade => (propriedade.startsWith("sc-domain:") ? "dominio" : "prefixo");
const semWww = (dominios: string[]) => [...new Set(dominios.map((d) => d.toLowerCase().replace(/^www\./, "")))];

export async function buscaDaTela(tenantId: string, podeMudar: boolean): Promise<RespostaDaBusca> {
  const conta = contaDeServico();
  const [dominios, busca] = await Promise.all([dominiosDaLoja(tenantId), lerBusca(tenantId)]);
  return {
    disponivel: conta !== null,
    email: podeMudar && conta ? conta.email : null,
    podeMudar,
    sites: semWww(dominios),
    conexao: busca && { endereco: busca.host, tipo: tipoDa(busca.propriedade), status: busca.status, lidaEm: busca.lidaEm, aviso: busca.aviso },
  };
}

/** A primeira candidata que a conta de serviço consegue ler, na ordem (domínio antes). */
async function propriedadeDe(token: string, host: string): Promise<string | null> {
  for (const propriedade of candidatas(host)) {
    if (await lerPropriedade(token, propriedade)) return propriedade;
  }
  return null;
}

export async function testarBusca(tenantId: string): Promise<ResultadoDoTeste> {
  if (!contaDeServico()) return nao("indisponivel");
  const [dominios, busca] = await Promise.all([dominiosDaLoja(tenantId), lerBusca(tenantId)]);
  const sites = semWww(dominios);
  // O que já está ligado vai na frente: não sai da lista pelo corte, e é o primeiro a voltar.
  const hosts = [...sites.filter((s) => s === busca?.host), ...sites.filter((s) => s !== busca?.host)].slice(0, MAXIMO_DE_SITES);

  const falhas = new Map<ConferenciaDoEndereco | "sem_acesso", string>();
  const falhou = (motivo: ConferenciaDoEndereco | "sem_acesso", host: string) => {
    if (!falhas.has(motivo)) falhas.set(motivo, host);
  };
  for (const host of hosts) {
    const situacao = await conferirEndereco(tenantId, host);
    if (situacao !== "ok") {
      falhou(situacao, host);
      continue;
    }
    const token = await tokenDaBusca();
    if (!token) return nao("indisponivel");
    let propriedade: string | null;
    try {
      propriedade = await propriedadeDe(token, host);
    } catch (e) {
      if (!(e instanceof ErroDaBusca)) throw e;
      return nao(e.tipo === "api_desligada" || e.tipo === "limite" ? e.tipo : "google_fora");
    }
    if (!propriedade) {
      falhou("sem_acesso", host);
      continue;
    }
    const ligou = await ligarBusca(tenantId, propriedade, host);
    if (ligou !== "ok") {
      falhou(ligou, host);
      continue;
    }
    await apagarAvisoDaBusca(tenantId);
    return { ok: true, endereco: host, tipo: tipoDa(propriedade) };
  }
  const motivo = PRIORIDADE.find((m) => falhas.has(m)) ?? "sem_site";
  return nao(motivo, falhas.get(motivo));
}
