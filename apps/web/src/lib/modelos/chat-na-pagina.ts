/**
 * O que as páginas com chat têm em comum (atendimento e início): o chat desta visita, o lugar dele, o botão de falar com
 * a loja e os dados de um vídeo que só carrega no toque. Puro.
 */
import { lerVideo } from "@/lib/bio/video";
import { escapeHtml } from "@/lib/campaigns/entry-page";

import { destinoDoLink, textoCru } from "./partes";
import type { Campo, ContextoDaPagina } from "./tipos";

const ALTURA_DO_CHAT = 640;

/** Vem logo depois do campo do chat, nos dois modelos. */
export const COMO_O_CHAT_ABRE: Campo = {
  id: "chat_abre", nome: "Como o chat aparece", tipo: "escolha", opcional: true, padrao: true,
  opcoes: [{ valor: "pagina", nome: "Já aberto na página" }, { valor: "botao", nome: "Só quando tocam no botão" }],
  ajuda: "No botão, a conversa abre por cima da página, e o chat também fica no canto da tela.",
};

/**
 * O balão em toda largura que tem a barra do pé (até o tablet): acima dela, e fora da tela enquanto ela está fora (no alto,
 * onde a página já tem o botão). Só `translate` funciona: o carregador escreve o resto em linha, com `!important`. A
 * conversa aberta não sai do lugar.
 * `--barra` é a altura dela, que o script da página mede: o texto do botão pode quebrar em duas linhas.
 */
export const CSS_DO_BALAO = `
@media (max-width:899px){
body:has(.barra)>iframe[data-girumo-chat-quadro=balao]{translate:0 calc(-1*var(--barra,71px))}
body:has(.barra.off)>iframe[data-girumo-chat-quadro=balao]{translate:0 200%}
}
`;

/** O chat abre no toque do botão, e não já aberto no bloco. */
export const chatNoBotao = (c: ContextoDaPagina): boolean => textoCru(c.conteudo, "chat_abre") === "botao";

/** O lugar do chat no bloco e de onde o script da página carrega. "" sem chat no ar. */
export function blocoDoChat(c: ContextoDaPagina): string {
  // Na prévia o chat não abre (a CSP do painel não deixa): fica o lugar dele.
  if (c.modo === "previa") {
    return textoCru(c.conteudo, "chat") && !chatNoBotao(c) ? '<div class="chat" data-chat-aqui=""><p class="lead">O chat da loja abre aqui.</p></div>' : "";
  }
  const chat = chatDaPagina(c);
  if (!chat) return "";
  const dados = `data-chat="${escapeHtml(chat.id)}" data-src="${escapeHtml(chat.src)}"`;
  return chatNoBotao(c)
    ? `<div hidden ${dados}></div>`
    : `<div class="chat" data-girumo-chat-inline="" data-altura="${ALTURA_DO_CHAT}" ${dados}></div>`;
}

export function chatDaPagina(c: ContextoDaPagina): { id: string; src: string } | null {
  const id = textoCru(c.conteudo, "chat");
  const src = id ? c.srcDoChat(id) : null;
  return src ? { id, src } : null;
}

/**
 * O botão de falar com a loja. Sempre um `<a>` de WhatsApp (a etiqueta põe o código no toque); com o chat no ar, o
 * carregador segura o clique e abre o chat com o assunto. Sem os dois, some. `produto` = o que a pessoa quer saber.
 */
export function botao(c: ContextoDaPagina, o: { classe: string; produto?: string; mensagem?: string }, html: string): string {
  const mensagem = o.mensagem ?? [textoCru(c.conteudo, "mensagem"), o.produto ? textoCru(c.conteudo, "mensagem_produto").replace("{produto}", () => o.produto!) : ""]
    .filter(Boolean)
    .join(" ");
  if (c.modo === "previa") return `<a class="${o.classe}">${html}</a>`;
  const zap = destinoDoLink(c, { tipo: "whatsapp", mensagem });
  const chat = chatDaPagina(c);
  if (!zap && !chat) return "";
  const abre = chat ? ` data-girumo-chat-abrir="" data-girumo-chat-contexto="${escapeHtml(o.produto ?? "")}"` : "";
  return `<a class="${o.classe}" href="${escapeHtml(zap ?? "#atendimento")}"${abre}>${html}</a>`;
}

/** O que o toque abre no visor; "" na prévia ou sem vídeo. */
export function dadosDoVideo(c: ContextoDaPagina, endereco: string, titulo: string, poster: string): string {
  const lido = lerVideo(endereco);
  if (!lido || c.modo === "previa") return "";
  return ` data-video="${escapeHtml(lido.video.src)}" data-tipo="${lido.video.tipo}" data-titulo="${escapeHtml(titulo)}" data-poster="${escapeHtml(poster)}"`;
}
