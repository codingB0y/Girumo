/** As respostas das rotas de `/api/jornada/whatsapp`. Sem "server-only": a tela importa daqui. Nunca leva id do provedor. */

export type SituacaoNaTela = "nao_ligado" | "conectando" | "ligado" | "caiu";

export type NumeroNaTela = {
  /** DDD + 8 finais: é o que o `POST conectar` recebe. */
  chave: string;
  /** "(11) 3333-4444" */
  texto: string;
  /** O id da ligação, para desligar; `null` se nunca foi ligado. */
  id: string | null;
  situacao: SituacaoNaTela;
  desde: string | null;
  ultimoSinal: string | null;
  /** Por que caiu e o que fazer. */
  motivo: string | null;
  hoje: number;
  sete: number;
};

export type EstadoDoWhatsappNaTela = { liberada: false } | { liberada: true; podeMudar: boolean; numeros: NumeroNaTela[] };

export const MOTIVO_NA_TELA = {
  desconectou: "A Meta desligou a conexão. Isso acontece quando o aplicativo fica cerca de 14 dias sem abrir no celular. Abra o WhatsApp Business nele e conecte de novo.",
  app_desconectado: "O número foi solto no aplicativo, em Plataforma comercial, ou ficou muitos dias sem abrir. Se não foi de propósito, abra o WhatsApp Business no celular e conecte de novo.",
  outro_provedor: "Outro serviço assumiu este número, e os avisos vão para ele. Para voltar para a Girumo, conecte de novo.",
  sem_aviso: "O número está ligado, mas as mensagens não estão chegando à Girumo. Conecte de novo.",
  removida: "A conexão deste número foi apagada. Conecte de novo.",
} as const;

/** O que a volta põe em `?whatsapp=`, e a frase de cada um. */
export const VOLTA = {
  conectado: { erro: false, texto: "Pronto, o número está ligado. As conversas novas passam a contar daqui em diante." },
  erro_estado: { erro: true, texto: "A conexão demorou demais ou começou em outra conta. Tente conectar de novo." },
  erro_sessao: { erro: true, texto: "Sua conta não pode conectar o WhatsApp. Peça a quem administra a loja." },
  erro_liberacao: { erro: true, texto: "O WhatsApp do atendimento não está liberado para esta loja." },
  erro_cancelado: { erro: true, texto: "A janela da Meta foi fechada antes do fim, e nada mudou no número. Tente de novo quando quiser." },
  erro_prazo: { erro: true, texto: "A página ficou aberta mais de 60 minutos e venceu. Toque em Conectar para começar de novo." },
  erro_pouco_uso: { erro: true, texto: "A Meta ainda não aceita este número: ele tem pouco uso no WhatsApp Business. Continue atendendo por ele no aplicativo e tente em algumas semanas, ou conecte outro número." },
  erro_espere_minutos: { erro: true, texto: "A Meta pediu um tempo antes de tentar outra vez. Espere 15 minutos e conecte de novo." },
  erro_espere_um_dia: { erro: true, texto: "A Meta ainda está preparando este número. Leva de alguns minutos a mais de um dia: tente de novo amanhã." },
  erro_outro_numero: { erro: true, texto: "O número escolhido na Meta não é o que você pediu para conectar. Tente de novo e escolha o mesmo número." },
  erro_outra_loja: { erro: true, texto: "Este número já está ligado em outro lugar. Desligue lá primeiro, ou fale com o suporte." },
  erro_aplicativo: { erro: true, texto: "A Meta não achou este número no WhatsApp Business. Confira se o aplicativo está atualizado e aberto no celular e tente de novo." },
  erro_sem_mensagens: { erro: true, texto: "O número entrou, mas as mensagens ainda não estão chegando à Girumo. Ela confere de novo em até 6 horas; se continuar assim, conecte de novo." },
  erro_conta: { erro: true, texto: "Nenhum número veio da Meta. Conecte de novo e vá até o fim." },
  erro_servico: { erro: true, texto: "Não deu para concluir a conexão agora. Tente de novo." },
} as const satisfies Record<string, { erro: boolean; texto: string }>;
export type RetornoDoWhatsapp = keyof typeof VOLTA;

const DA_META: Record<string, RetornoDoWhatsapp> = {
  "3441077": "erro_pouco_uso",
  "3441045": "erro_pouco_uso",
  "3441049": "erro_espere_minutos",
  "3441093": "erro_espere_um_dia",
};
const DA_ZERNIO: Record<string, RetornoDoWhatsapp> = {
  connection_cancelled: "erro_cancelado",
  oauth_denied: "erro_cancelado",
  session_expired: "erro_prazo",
  number_mismatch: "erro_outro_numero",
  account_mismatch: "erro_outro_numero",
  whatsapp_number_already_connected: "erro_outra_loja",
  whatsapp_number_pinned_to_profile: "erro_outra_loja",
  one_whatsapp_per_profile: "erro_outra_loja",
  whatsapp_coexistence_not_registered: "erro_aplicativo",
};

/** A recusa que veio na volta, em `error` e nos parâmetros ao lado: o número da Meta diz mais que o nome da Zernio. */
export function lerRecusa(query: URLSearchParams): RetornoDoWhatsapp | null {
  const erro = query.get("error");
  if (!erro) return null;
  const tudo = [...query.entries()].filter(([k]) => /^(error|platform_error|reason)/.test(k)).map(([, v]) => v).join(" ");
  const daMeta = /\b3441\d{3}\b/.exec(tudo)?.[0];
  if (daMeta && Object.hasOwn(DA_META, daMeta)) return DA_META[daMeta];
  const nome = erro.toLowerCase();
  return Object.hasOwn(DA_ZERNIO, nome) ? DA_ZERNIO[nome] : "erro_servico";
}

/** Antes de conectar, sem suavizar: é o que muda no aplicativo daquele número. */
export const O_QUE_MUDA: readonly string[] = [
  "As listas de transmissão deste número param. As antigas ficam só para ler.",
  "O WhatsApp para Windows deixa de funcionar com ele. O WhatsApp Web e o do Mac continuam.",
  "Os aparelhos conectados caem uma vez: é só entrar de novo.",
  "Mensagem temporária, de visualização única e localização ao vivo param nas conversas de um para um.",
  "É preciso abrir o aplicativo no celular pelo menos a cada 14 dias. Se não, a Meta desliga a conexão.",
];
export const O_QUE_FICA: readonly string[] = [
  "Grupos e ligações ficam iguais.",
  "O que a loja manda pelo aplicativo continua de graça.",
  "A Girumo não manda mensagem por este número.",
];
export const O_QUE_LE =
  "De cada mensagem, a Girumo grava a hora e se foi a cliente ou a loja que escreveu. Quando a mensagem traz o código da visita, vem de um anúncio ou é de quem a loja já conhece, a conversa é ligada a essa pessoa pelo telefone. De quem é desconhecido, o telefone não é guardado. O texto nunca é.";
export const HISTORICO = "Na página da Meta vai aparecer a opção de enviar o histórico de conversas. Recuse: a Girumo não usa.";
export const ENTENDI_AS_LISTAS = "Entendi que as listas de transmissão deste número param";
export const PRECISA_DE = "Precisa do WhatsApp Business 2.24.17 ou mais novo, num número que já é usado há um tempo. A Meta recusa número novo.";
export const COMO_SOLTAR = "No celular: Configurações › Conta › Plataforma comercial › Desconectar.";
