/** O que a montagem do G entrega, na ordem da tela. Puro: a tela e o servidor leem daqui. */
export type IdDoItem = "numero" | "grupos" | "link" | "pagina" | "post" | "instagram" | "bling" | "google" | "equipe";
export type EstadoDoItem = "pronto" | "falta" | "sem_leitura";
export type ItemDaMontagem = { id: IdDoItem; estado: EstadoDoItem };

/** `titulo`: a linha na tela da dona e na do admin. `ver`: onde ela confere com os próprios olhos. */
export const ITENS_DA_MONTAGEM: readonly { id: IdDoItem; titulo: string; pronto: string; falta: string; ver: string }[] = [
  { id: "numero", titulo: "Número conectado", pronto: "O WhatsApp que posta nos grupos está ligado.", falta: "Falta ligar o WhatsApp que posta nos grupos.", ver: "/painel/conectar" },
  { id: "grupos", titulo: "Grupos no painel", pronto: "Seus grupos já aparecem aqui.", falta: "Falta trazer os seus grupos.", ver: "/painel/grupos" },
  { id: "link", titulo: "Link com vaga", pronto: "Quem clica no link entra num grupo com vaga.", falta: "Falta um link que leve para um grupo com vaga.", ver: "/painel/campanhas" },
  { id: "pagina", titulo: "Página no ar", pronto: "Sua página está publicada.", falta: "Falta publicar a sua página.", ver: "/painel/pages" },
  { id: "post", titulo: "Primeiro post", pronto: "Um post já saiu nos grupos.", falta: "Falta sair o primeiro post.", ver: "/painel/disparos" },
  { id: "instagram", titulo: "Instagram respondendo", pronto: "Sua conta está ligada, com um fluxo respondendo.", falta: "Falta ligar a conta e um fluxo de resposta.", ver: "/painel/instagram" },
  { id: "bling", titulo: "Pedidos do Bling", pronto: "Os pedidos do Bling estão chegando.", falta: "Falta chegar o primeiro pedido do Bling.", ver: "/painel/configuracoes?secao=integracoes" },
  { id: "google", titulo: "Google Ads", pronto: "Sua conta de anúncios está ligada.", falta: "Falta ligar a sua conta de anúncios.", ver: "/painel/chat-do-site" },
  { id: "equipe", titulo: "Equipe", pronto: "Tem mais alguém da loja com acesso.", falta: "Falta alguém da equipe aceitar o convite.", ver: "/painel/configuracoes?secao=equipe" },
];

/** A mensagem que o admin copia para mandar à dona. */
export function mensagemDaMontagem(link: string, prazo: string): string {
  return `Oi! A montagem da sua loja no Girumo está aberta. Confira aqui o que já está pronto: ${link}\n\nVocê pode dar o ok até ${prazo}. A primeira cobrança só vem depois do seu ok. Sem ok até lá, acabou, sem cobrança.`;
}
