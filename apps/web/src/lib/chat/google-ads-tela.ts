// apps/web/src/lib/chat/google-ads-tela.ts
import { contaDoGoogleNaTela } from "@/lib/chat/instalar";
import type { EstadoDoGoogleAds, MotivoDoRetornoGoogle } from "@/lib/google-ads/contrato";

/** Regra pura do bloco "Google Ads" da aba Instalar: qual situação a tela mostra. Sem React, sem `server-only`. */

export type SituacaoDoGoogleAds =
  | "carregando"
  | "oculto"
  | "so_manual"
  | "conectar"
  | "reconectar"
  | "escolher_conta"
  | "aguardando_conta"
  | "ligar"
  | "ligado";

export function situacaoDoGoogleAds(p: {
  estado: EstadoDoGoogleAds | null;
  contaDeServico: string | null;
  googleAdsDoChat: { conta: string | null; conversao: string | null };
  /** Primeira leitura do estado ainda em curso: o bloco mostra só o título e "Carregando…". */
  carregando?: boolean;
}): SituacaoDoGoogleAds {
  const { estado, contaDeServico, googleAdsDoChat } = p;
  if (p.carregando) return "carregando";
  const conexao = estado?.conexao ?? null;
  if (!conexao) {
    if (estado?.disponivel) return "conectar";
    return contaDeServico !== null ? "so_manual" : "oculto";
  }
  if (conexao.status === "reautorizar") return "reconectar";
  if (!conexao.conta) return conexao.conectadaPorMim ? "escolher_conta" : "aguardando_conta";
  return googleAdsDoChat.conta === conexao.conta.id && googleAdsDoChat.conversao !== null ? "ligado" : "ligar";
}

/** A conta como o Google mostra, com hífen que não quebra linha (só para texto na tela; campo de digitar usa hífen comum). */
export function contaSemQuebra(id: string): string {
  return contaDoGoogleNaTela(id).replace(/-/g, "\u2011");
}

/** `Nome (123‑456‑7890)`; sem nome, `Conta sem nome (…)`. O número não quebra entre linhas. */
export function rotuloDaConta(c: { id: string; nome: string | null }): string {
  const nome = c.nome?.trim() ? c.nome.trim() : "Conta sem nome";
  return `${nome} (${contaSemQuebra(c.id)})`;
}

export const TEXTO_DO_GOOGLE_ADS = {
  titulo: "Google Ads",
  intro:
    "Quando a conversa termina com um contato aprovado e a pessoa veio de um anúncio do Google, o Girumo avisa o Google Ads pelo servidor. Funciona mesmo quando o navegador bloqueia a tag do site.",
  erroPadrao: "Não deu para falar com o Google agora. Tente de novo em alguns minutos.",
  conectarIntro: "Conecte o Google Ads da loja com um clique. Você entra com o Google que usa nos anúncios e autoriza o Girumo.",
  oQueFaz:
    "O Girumo avisa o Google dos contatos aprovados que vieram de anúncio. Nas lojas com a Jornada, também lê campanhas, palavras e gasto, para mostrar o que trouxe venda, e, se você ligar, avisa as vendas e mantém listas de clientes. Não muda campanha, lance nem orçamento.",
  comoTratamos: "Como tratamos os dados do Google",
  conectar: "Conectar Google Ads",
  conectarDeNovo: "Conectar de novo",
  conectarOutro: "Conectar com outro Google",
  deixeMarcadas: "Na tela do Google, deixe as duas permissões marcadas.",
  salveAntesDeConectar: "Salve as mudanças antes de conectar.",
  salveAntesDeLigar: "Salve as mudanças antes de ligar.",
  salveAntesDeDesligar: "Salve as mudanças antes de desligar.",
  pecaAoDono: "Peça para o dono ou um administrador da loja conectar o Google Ads.",
  reautorizar: "O Google pediu para conectar de novo. Enquanto isso, o Girumo não consegue avisar o Google Ads.",
  buscando: "Buscando as contas de anúncios…",
  semContas: "Este login do Google não tem conta de anúncios ativa. Conecte com o Google que você usa no Google Ads.",
  qualConta: "Qual conta de anúncios é a desta loja?",
  usarConta: "Usar esta conta",
  truncado: "Mostrando só as primeiras contas. Se a sua não aparece, conecte com um Google que tenha acesso direto a ela.",
  tentarDeNovo: "Tentar de novo",
  carregando: "Carregando…",
  cancelar: "Cancelar",
  depoisDeTrocar: "Depois de trocar, ligue de novo em cada chat que avisa o Google Ads.",
  soUmaConta: "Este login do Google só tem esta conta de anúncios.",
  googleConectado: "Google conectado.",
  faltaLigar: 'Falta ligar este chat. O Girumo cria no Google Ads a conversão "Girumo: conversa do chat" e passa a avisar por ela.',
  ligar: "Ligar neste chat",
  ligado: "Ligado",
  ligadoAviso: "O Girumo avisa o Google Ads quando uma conversa deste chat termina com contato aprovado.",
  secundaria:
    "A conversão entra como secundária: aparece nos relatórios e não muda os lances. Para o Google otimizar por ela, marque como principal no Google Ads.",
  seisHoras: "O Google leva até 6 horas para aceitar conversões de uma ação nova.",
  testar: "Testar conexão",
  desligar: "Desligar neste chat",
  trocarConta: "Trocar de conta",
  desconectar: "Desconectar",
  confirmarDesconectar: "Os chats desta loja param de avisar o Google Ads.",
  conectarMeuGoogle: "Conectar com o meu Google",
  rev: "Outra pessoa mexeu neste chat. Recarregue a página e tente de novo.",
  aMao: "Configurar à mão (avançado)",
  integracoesNaoTerminou: "A conexão com o Google Ads não terminou. Abra o Chat do site, vá na aba Instalar e tente de novo.",
  integracoesConectado: "Google conectado. Abra o Chat do site, na aba Instalar, para terminar.",
} as const;

export const conectadoComo = (email: string | null): string => (email ? `Conectado como ${email}.` : "Google conectado.");
export const aguardandoConta = (email: string | null): string =>
  `${conectadoComo(email)} Falta escolher a conta de anúncios, e só quem conectou pode escolher.`;
export const contaDeAnuncios = (rotulo: string): string => `Conta de anúncios: ${rotulo}.`;
export const outraContaNoChat = (conta: string): string =>
  `Este chat está apontando para outra conta (${contaSemQuebra(conta)}). Ao ligar, ele passa a usar a conta conectada.`;

const SEM_QUEM_TIRE =
  "não conseguimos mais tirar ninguém delas, e cada pessoa só sai em até 180 dias. Para apagar, use o Google Ads: Ferramentas, Gerenciador de públicos-alvo.";

type OQueDependeDaConexao = Pick<NonNullable<EstadoDoGoogleAds["conexao"]>, "leGasto" | "contasComListas">;

/** A pergunta antes de desconectar: o que para, e o que fica no Google. */
export function perguntaAoDesconectar({ leGasto, contasComListas: contas }: OQueDependeDaConexao): string {
  const listas = contas === null ? "Se a loja já mandou listas de clientes ao Google, elas continuam lá" : "As listas de clientes que já estão no Google continuam lá";
  const resultados =
    " Resultados deixa de ler o gasto, as campanhas e as palavras, e os avisos de venda também param, se estiverem ligados. O que já foi lido continua guardado.";
  return [
    TEXTO_DO_GOOGLE_ADS.confirmarDesconectar + (leGasto ? resultados : ""),
    ...(contas?.length === 0 ? [] : [`${listas}: ${SEM_QUEM_TIRE} Se você conectar de novo a mesma conta, elas voltam a ser atualizadas.`]),
  ].join("\n\n");
}

/** Na escolha da conta: em qual estão as listas da loja, e o que acontece em outra. `null` = não há lista. */
export function avisoDasListas(contas: string[] | null): string | null {
  if (contas?.length === 0) return null;
  const onde = contas === null
    ? "Se a loja já mandou listas de clientes ao Google, elas ficam na conta em que foram criadas."
    : `As listas de clientes da loja estão na conta ${contas.map(contaSemQuebra).join(" e na conta ")}.`;
  return `${onde} Se você escolher outra, ${SEM_QUEM_TIRE} As listas ligadas são criadas de novo na conta nova.`;
}

/** Login com uma conta só é gravado sem perguntar, a não ser que a loja tenha listas em outra. */
export function gravaSemPerguntar(contas: readonly { id: string }[], contasComListas: string[] | null): boolean {
  return contas.length === 1 && contasComListas !== null && contasComListas.every((c) => c === contas[0].id);
}

/** O chat já tem conta ou conversão preenchida à mão: o "Configurar à mão" nasce aberto. */
export function manualPreenchido(g: { conta: string | null; conversao: string | null }): boolean {
  return g.conta !== null || g.conversao !== null;
}

/** Códigos de erro que mostram que a tela está com a situação velha: recarregar o estado do Google. */
export function pedeRecarregarEstado(codigo: unknown): boolean {
  return codigo === "reautorizar" || codigo === "sem_conexao" || codigo === "sem_conta" || codigo === "outra_pessoa";
}

/** O texto do erro de qualquer rota: `error` do servidor, com o código do Google quando vier. */
export function textoDoErro(corpo: unknown): string {
  const c = (typeof corpo === "object" && corpo !== null ? corpo : {}) as { error?: unknown; detalhe?: unknown };
  if (typeof c.error !== "string" || !c.error.trim()) return TEXTO_DO_GOOGLE_ADS.erroPadrao;
  return typeof c.detalhe === "string" && c.detalhe ? `${c.error} Código do Google: ${c.detalhe}` : c.error;
}

const VOLTAS: Record<MotivoDoRetornoGoogle, string> = {
  conectado: "Google conectado.",
  recusado: "Você cancelou a conexão com o Google. Nada mudou.",
  faltou_permissao: "Faltou marcar as duas permissões na tela do Google. Conecte de novo e deixe as duas marcadas.",
  sessao: "A conexão demorou demais e expirou. Tente de novo.",
  erro: "Não deu para conectar com o Google agora. Tente de novo em alguns minutos.",
  indisponivel: "O Google Ads ainda não está disponível.",
};

/** `?googleads=` da volta do Google: o texto da mensagem, ou `null` para valor desconhecido. */
export function motivoDaVolta(valor: string | null | undefined): { motivo: MotivoDoRetornoGoogle; texto: string } | null {
  if (!valor || !Object.prototype.hasOwnProperty.call(VOLTAS, valor)) return null;
  const motivo = valor as MotivoDoRetornoGoogle;
  return { motivo, texto: VOLTAS[motivo] };
}
