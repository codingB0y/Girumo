import { dayBR, dayBRAgo } from "@/lib/date-br";

import type { RespostasDoAviso } from "./ajustes";
import type { IdDaFonte, LinhaDaFonte } from "./fontes";
import type { RelatorioDaJornada } from "./relatorio";

/** Textos e contas da tela Rastreamento. PURO. */

export const O_QUE_CONTA: Record<IdDaFonte, string> = {
  site: "Visitas, cliques, vídeo, sacola e formulário",
  bio: "Quem abriu e em qual botão tocou",
  links: "Quem tocou no link antes de ir para o grupo",
  chat: "Respostas, telefone e se é cliente da loja",
  whatsapp: "O número que manda o Recuperar e o Rastreio",
  yampi: "Sacola, pedido e pagamento do site",
  bling: "Pedido que a vendedora digita e o pagamento",
  grupos: "Quem entrou e saiu de cada grupo",
  instagram: "Resposta automática e o toque no link",
  google: "O gasto de cada dia, a venda avisada ao Google Ads e a busca de graça",
};

/** As três coisas que mais mudam o número agora: o que parou antes do que nunca foi ligado. */
export function acoesPrioritarias(fontes: readonly LinhaDaFonte[]): LinhaDaFonte[] {
  return (["parada", "nao_ligada"] as const)
    .flatMap((situacao) => fontes.filter((f) => f.situacao === situacao && f.acao))
    .slice(0, 3);
}

export type OrigemConhecida = {
  conhecida: number; confirmadas: number; ligadas: number;
  /** Tem origem (há visita), mas a visita não está ligada a uma cliente. */
  semLigacao: number;
  sem: number; valorSem: number; valorSemLigacao: number;
};

/**
 * As partes da venda paga, em porcentagem que soma 100. "Sem origem" é o tipo `sem`, como na aba Funil;
 * `certeza.nenhuma` é quem não tem ligação com a cliente, e inclui os sem origem. `null` sem venda: 0% seria inventado.
 */
export function origemConhecida({ certeza: c, tipos }: Pick<RelatorioDaJornada, "certeza" | "tipos">): OrigemConhecida | null {
  const total = c.confirmada + c.telefone + c.declarada + c.nenhuma;
  if (!(total > 0)) return null;
  const valorSem = tipos.find((t) => t.tipo === "sem")?.valor ?? 0;
  const valorSemLigacao = Math.max(0, c.nenhuma - valorSem);
  const sem = Math.min(100, Math.round((valorSem / total) * 100));
  const semLigacao = Math.min(100 - sem, Math.round((valorSemLigacao / total) * 100));
  const confirmadas = Math.min(100 - sem - semLigacao, Math.round((c.confirmada / total) * 100));
  return {
    conhecida: 100 - sem, confirmadas, ligadas: 100 - sem - semLigacao - confirmadas, semLigacao, sem, valorSem, valorSemLigacao,
  };
}

export function consultaDosUltimos30Dias(agora: Date): string {
  return `de=${dayBRAgo(29, agora)}&ate=${dayBR(agora)}`;
}

export function chaveDoFunilNovo(nome: string, usadas: readonly string[]): string {
  const base =
    nome.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
      .replace(/[^a-z0-9_]+/g, "-").slice(0, 36).replace(/^-+|-+$/g, "") || "funil";
  let chave = `f_${base}`;
  for (let n = 2; usadas.includes(chave); n++) chave = `f_${base}-${n}`;
  return chave;
}

/** O texto pronto para mandar a quem cuida de um site que abre o WhatsApp pelo próprio servidor. */
export const TEXTO_DO_COOKIE = [
  "Olá! Nosso site abre o WhatsApp pelo próprio servidor, e a Girumo precisa do código da visita na mensagem.",
  "1. Ao montar o link do WhatsApp, ler o cookie _gj do pedido.",
  "2. Pegar os 5 primeiros caracteres do valor, em letras maiúsculas.",
  "3. Colocar no fim da mensagem, entre parênteses. Exemplo: Olá, quero comprar (7K3F2)",
  "Sem o cookie, a mensagem segue sem nada. Se o servidor gravar ou renovar esse cookie, ele não pode ser HttpOnly.",
].join("\n");

/** A sobra do arredondamento vai para os maiores restos: as três somam 100. */
export function textoDasRespostas({ pode, soMedir, semResposta }: RespostasDoAviso): string {
  const numeros = [pode, soMedir, semResposta];
  const total = pode + soMedir + semResposta;
  if (!total) return "Ainda sem respostas";
  const partes = numeros.map((n) => Math.floor((n * 100) / total));
  const porResto = [0, 1, 2].sort((a, b) => ((numeros[b] * 100) % total) - ((numeros[a] * 100) % total));
  for (const i of porResto.slice(0, 100 - partes[0] - partes[1] - partes[2])) partes[i] += 1;
  return `Últimos 30 dias: ${partes[0]}% escolheram Pode · ${partes[1]}% só medir · ${partes[2]}% sem resposta`;
}
