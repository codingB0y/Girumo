/**
 * O que as páginas com o chat encaixado têm em comum (atendimento e início): o chat desta visita, o botão de falar com a
 * loja e os dados de um vídeo que só carrega no toque. Puro.
 */
import { lerVideo } from "@/lib/bio/video";
import { escapeHtml } from "@/lib/campaigns/entry-page";

import { destinoDoLink, textoCru } from "./partes";
import type { ContextoDaPagina } from "./tipos";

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
